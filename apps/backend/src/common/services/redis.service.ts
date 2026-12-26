import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { env } from '@notifyiq/config';

interface CachedEntry {
  value: any;
  expiresAt: number | null;
}

const MAX_FALLBACK_KEYS = 5000;

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis;
  private isRedisConnected = false;
  private inMemoryCache = new Map<string, CachedEntry>();
  private sweepTimer: NodeJS.Timeout | null = null;

  async onModuleInit() {
    this.client = new Redis(env.REDIS_URL, {
      lazyConnect: true, // Prevent constructor from immediately opening raw sockets
      maxRetriesPerRequest: null, // Required by BullMQ
      enableOfflineQueue: false, // Prevents queries from hanging offline
      connectTimeout: 2000,
      retryStrategy: (times) => {
        // Capped exponential backoff (500ms -> 10s) so Redis can recover after transient restarts
        return Math.min(times * 500, 10000);
      },
    });

    this.client.on('connect', () => {
      this.logger.log('Connected to Redis server.');
      this.isRedisConnected = true;
    });

    this.client.on('error', () => {
      this.isRedisConnected = false;
    });

    this.client.on('close', () => {
      this.isRedisConnected = false;
    });

    // Periodically sweep expired fallback cache entries
    this.sweepTimer = setInterval(() => {
      const now = Date.now();
      for (const [k, entry] of this.inMemoryCache.entries()) {
        if (entry.expiresAt !== null && entry.expiresAt <= now) {
          this.inMemoryCache.delete(k);
        }
      }
    }, 30000);
    if (typeof this.sweepTimer.unref === 'function') {
      this.sweepTimer.unref();
    }

    // Explicitly probe connection with a bounded timeout
    try {
      await Promise.race([
        this.client.connect(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Redis connection probe timed out (2000ms)')), 2000)
        ),
      ]);
      this.isRedisConnected = true;
      this.logger.log('Redis connection verified.');
    } catch {
      this.isRedisConnected = false;
      this.logger.warn(
        'External Redis offline/unavailable. Operating in fallback in-memory mode.'
      );
    }
  }

  public isAvailable(): boolean {
    return this.isRedisConnected;
  }

  private wrapClient(client: Redis): Redis {
    const service = this;

    return new Proxy(client, {
      get(target, prop, receiver) {
        // Intercept duplicate method to handle error event attachment on BullMQ clones
        if (prop === 'duplicate') {
          return function (..._args: any[]) {
            const newClient = target.duplicate();

            newClient.on('error', () => {
              service.isRedisConnected = false;
            });

            newClient.connect().catch(() => {
              service.isRedisConnected = false;
            });

            return service.wrapClient(newClient);
          };
        }

        // If Redis is connected, delegate directly to the real client
        if (service.isRedisConnected) {
          const value = Reflect.get(target, prop, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        }

        // If Redis is disconnected, use in-memory fallback for known commands
        if (prop === 'get') {
          return async (key: string) => {
            const entry = service.inMemoryCache.get(key);
            if (!entry) return null;
            if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
              service.inMemoryCache.delete(key);
              return null;
            }
            return entry.value ?? null;
          };
        }

        if (prop === 'set') {
          return async (key: string, value: any, ...args: any[]) => {
            let expiresAt: number | null = null;
            let onlyIfAbsent = false;
            for (let i = 0; i < args.length; i++) {
              const flag = String(args[i]).toUpperCase();
              if (flag === 'EX' && args[i + 1] !== undefined) {
                expiresAt = Date.now() + Number(args[i + 1]) * 1000;
                i++;
              } else if (flag === 'PX' && args[i + 1] !== undefined) {
                expiresAt = Date.now() + Number(args[i + 1]);
                i++;
              } else if (flag === 'NX') {
                onlyIfAbsent = true;
              }
            }
            if (onlyIfAbsent) {
              const existing = service.inMemoryCache.get(key);
              if (existing && (existing.expiresAt === null || existing.expiresAt > Date.now())) {
                return null;
              }
            }
            if (service.inMemoryCache.size >= MAX_FALLBACK_KEYS) {
              const oldest = service.inMemoryCache.keys().next().value;
              if (oldest) service.inMemoryCache.delete(oldest);
            }
            service.inMemoryCache.set(key, { value, expiresAt });
            return 'OK';
          };
        }

        if (prop === 'expire') {
          return async (key: string, seconds: number) => {
            const entry = service.inMemoryCache.get(key);
            if (!entry) return 0;
            entry.expiresAt = Date.now() + Number(seconds) * 1000;
            return 1;
          };
        }

        if (prop === 'incr') {
          return async (key: string) => {
            const entry = service.inMemoryCache.get(key);
            const current = entry && (entry.expiresAt === null || entry.expiresAt > Date.now())
              ? Number(entry.value) || 0
              : 0;
            const next = current + 1;
            service.inMemoryCache.set(key, {
              value: next,
              expiresAt: entry?.expiresAt ?? null,
            });
            return next;
          };
        }

        if (prop === 'del') {
          return async (key: string) => {
            const existed = service.inMemoryCache.has(key);
            service.inMemoryCache.delete(key);
            return existed ? 1 : 0;
          };
        }

        if (prop === 'rpush') {
          return async (key: string, ...values: any[]) => {
            const entry = service.inMemoryCache.get(key);
            const existing = entry && (entry.expiresAt === null || entry.expiresAt > Date.now()) ? entry.value : undefined;
            if (existing !== undefined && !Array.isArray(existing)) {
              throw new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
            }
            const list = existing ?? [];
            list.push(...values.map((v) => String(v)));
            service.inMemoryCache.set(key, { value: list, expiresAt: entry?.expiresAt ?? null });
            return list.length;
          };
        }

        if (prop === 'lrange') {
          return async (key: string, start: number, stop: number) => {
            const entry = service.inMemoryCache.get(key);
            const existing = entry && (entry.expiresAt === null || entry.expiresAt > Date.now()) ? entry.value : undefined;
            if (existing === undefined) return [];
            if (!Array.isArray(existing)) {
              throw new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
            }

            const len = existing.length;
            let s = Number(start);
            let e = Number(stop);

            if (s < 0) s = Math.max(len + s, 0);
            if (e < 0) e = len + e;

            if (s >= len || e < 0 || s > e) return [];
            return existing.slice(s, e + 1);
          };
        }


        // Catch Lua rate-limiting script evaluation in campaign.worker.ts
        if (prop === 'eval' || prop === 'evalsha') {
          return async (...args: any[]) => {
            const script = args[0];
            if (typeof script === 'string' && script.includes('rate_limit:bucket')) {
              // Parse Lua rate-limiter variables passed as args
              const bucketKey = args[2];
              const lastRefillKey = args[3];
              const limit = parseInt(args[4] || '80', 10);
              const interval = parseInt(args[5] || '1000', 10);
              const now = parseInt(args[6] || Date.now().toString(), 10);

              let tokens = service.inMemoryCache.get(bucketKey)?.value ?? limit;
              let lastRefill = service.inMemoryCache.get(lastRefillKey)?.value ?? now;

              const elapsed = now - lastRefill;
              const tokensToAdd = Math.floor(elapsed * (limit / interval));

              if (tokensToAdd > 0) {
                tokens = Math.min(limit, tokens + tokensToAdd);
                service.inMemoryCache.set(lastRefillKey, { value: now, expiresAt: null });
              }

              if (tokens > 0) {
                service.inMemoryCache.set(bucketKey, { value: tokens - 1, expiresAt: null });
                return 1; // Allow message
              } else {
                return 0; // Rate limit
              }
            }
            return 1; // Default fallback to allow operation
          };
        }

        // Fallback default for other function calls
        const value = Reflect.get(target, prop, receiver);
        if (typeof value === 'function') {
          return async (...args: any[]) => {
            try {
              return await value.apply(target, args);
            } catch {
              return null;
            }
          };
        }
        return value;
      },
    });
  }

  getClient(): Redis {
    return this.wrapClient(this.client);
  }

  async onModuleDestroy() {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        // ignore errors on quit if already disconnected
      }
      console.log('[Redis] Disconnected from Redis');
    }
  }
}
