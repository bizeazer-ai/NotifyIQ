import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { env } from '@notifyiq/config';
import {
  ExecutionStep,
  ExecutionTrace,
  ExecutionTraceDocument,
  StepStatus,
  TraceCategory,
  TraceStatus,
} from '../database/schemas/execution-trace.schema.js';
import { sanitizeStringSecrets, sanitizeTracePayload } from './payload-sanitizer.js';

interface TraceStore {
  traceId: string;
  startedAtMs: number;
  parentStepId?: string | null;
}

export interface StartTraceParams {
  category: TraceCategory;
  operation: string;
  title: string;
  correlationId?: string | null;
  workspaceId?: string | null;
  workspaceName?: string | null;
  source?: string | null;
  actorPhone?: string | null;
  messageId?: string | null;
  waMessageId?: string | null;
  conversationId?: string | null;
  flowId?: string | null;
  campaignId?: string | null;
  httpMethod?: string | null;
  endpoint?: string | null;
  requestPayload?: any;
  tags?: string[];
  status?: TraceStatus;
}

export interface TraceMetaPatch {
  title?: string;
  category?: TraceCategory;
  correlationId?: string | null;
  workspaceId?: string | null;
  workspaceName?: string | null;
  actorPhone?: string | null;
  messageId?: string | null;
  waMessageId?: string | null;
  conversationId?: string | null;
  flowId?: string | null;
  campaignId?: string | null;
  requestPayload?: any;
  responsePayload?: any;
  errorMessage?: string | null;
  status?: TraceStatus;
  addTags?: string[];
}

export interface RecordStepParams {
  stage: string;
  name: string;
  component: string;
  status?: StepStatus;
  startedAt?: Date;
  completedAt?: Date | null;
  durationMs?: number | null;
  summary?: string | null;
  input?: any;
  output?: any;
  metadata?: Record<string, any> | null;
  error?: unknown;
  parentStepId?: string | null;
}

export interface RunStepMeta<T = any> {
  stage: string;
  name: string;
  component: string;
  input?: any;
  metadata?: Record<string, any> | null;
  parentStepId?: string | null;
  summarize?: (result: T) => string | undefined;
  formatOutput?: (result: T) => any;
  statusOnResult?: (result: T) => StepStatus;
}

export interface CompleteTraceParams {
  status?: TraceStatus;
  responsePayload?: any;
  errorMessage?: string | null;
  title?: string;
}

const MAX_STEPS_PER_TRACE = 120;
const CORRELATION_CACHE_LIMIT = 2000;

@Injectable()
export class ExecutionTraceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExecutionTraceService.name);
  private readonly als = new AsyncLocalStorage<TraceStore>();
  private readonly correlationCache = new Map<string, string>();
  private readonly traceStartTimes = new Map<string, number>();
  private readonly traceStepCounters = new Map<string, number>();
  private readonly writeQueues = new Map<string, Promise<void>>();
  private worker: Worker | null = null;
  private workerReady = false;
  private pendingFlushResolvers = new Map<string, () => void>();

  constructor(
    @Optional()
    @InjectModel(ExecutionTrace.name)
    private readonly traceModel?: Model<ExecutionTraceDocument>,
  ) {}

  onModuleInit() {
    const isTestEnv =
      process.env.NODE_ENV === 'test' ||
      process.env.JEST_WORKER_ID !== undefined ||
      process.env.DISABLE_TRACE_WORKER === 'true';
    if (isTestEnv || !this.traceModel) {
      return;
    }

    const compiledWorkerPath = path.resolve(__dirname, 'trace-writer.worker.js');
    if (!existsSync(compiledWorkerPath)) {
      this.logger.debug(
        `[ExecutionTrace] Worker script not found at ${compiledWorkerPath}; using async in-process trace writer.`,
      );
      return;
    }

    try {
      this.worker = new Worker(compiledWorkerPath, {
        workerData: {
          dbUri: env.DB_URI,
        },
      });
      this.worker.on('message', (msg: any) => {
        if (msg?.type === 'flushed' && msg.requestId) {
          const resolver = this.pendingFlushResolvers.get(msg.requestId);
          if (resolver) {
            this.pendingFlushResolvers.delete(msg.requestId);
            resolver();
          }
        }
      });
      this.worker.on('error', (err) => {
        this.logger.warn(`[ExecutionTrace] Worker error: ${err.message}. Falling back to in-process writes.`);
        this.workerReady = false;
      });
      this.worker.on('exit', (code) => {
        if (code !== 0) {
          this.logger.warn(`[ExecutionTrace] Worker exited with code ${code}`);
        }
        this.workerReady = false;
        this.worker = null;
      });
      this.workerReady = true;
      this.logger.log('[ExecutionTrace] V8 Worker Thread trace writer initialized (non-blocking mode)');
    } catch (err: any) {
      this.logger.warn(`[ExecutionTrace] Failed to spawn V8 worker: ${err?.message || err}`);
      this.workerReady = false;
      this.worker = null;
    }
  }

  async onModuleDestroy() {
    if (this.worker && this.workerReady) {
      const requestId = `shutdown_${Date.now()}`;
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          this.pendingFlushResolvers.delete(requestId);
          resolve();
        }, 3000);
        this.pendingFlushResolvers.set(requestId, () => {
          clearTimeout(timeout);
          resolve();
        });
        this.worker?.postMessage({ type: 'shutdown', requestId });
      });
      await this.worker.terminate().catch(() => {});
      this.worker = null;
      this.workerReady = false;
    }
  }

  getActiveTraceId(): string | undefined {
    return this.als.getStore()?.traceId;
  }

  getParentStepId(): string | null {
    return this.als.getStore()?.parentStepId ?? null;
  }

  private postToWorker(message: Record<string, any>): boolean {
    if (!this.worker || !this.workerReady) return false;
    try {
      this.worker.postMessage(message);
      return true;
    } catch {
      // Fallback when payload contains non-cloneable Mongoose documents / functions
      try {
        this.worker.postMessage(sanitizeTracePayload(message));
        return true;
      } catch {
        return false;
      }
    }
  }

  private enqueueWrite(traceId: string, task: () => Promise<void>): Promise<void> {
    const prev = this.writeQueues.get(traceId) ?? Promise.resolve();
    const next = prev
      .then(task)
      .catch((err) => {
        this.logger.debug(`[ExecutionTrace] Write error for ${traceId}: ${err?.message || err}`);
      })
      .finally(() => {
        if (this.writeQueues.get(traceId) === next) {
          this.writeQueues.delete(traceId);
        }
      });
    this.writeQueues.set(traceId, next);
    return next;
  }

  private rememberCorrelation(correlationId: string | null | undefined, traceId: string) {
    if (!correlationId) return;
    if (this.correlationCache.size >= CORRELATION_CACHE_LIMIT) {
      const oldest = this.correlationCache.keys().next().value;
      if (oldest) this.correlationCache.delete(oldest);
    }
    this.correlationCache.set(correlationId, traceId);
  }

  private rememberStartTime(traceId: string, startedAtMs: number) {
    if (this.traceStartTimes.size >= CORRELATION_CACHE_LIMIT) {
      const oldest = this.traceStartTimes.keys().next().value;
      if (oldest) {
        this.traceStartTimes.delete(oldest);
        this.traceStepCounters.delete(oldest);
      }
    }
    this.traceStartTimes.set(traceId, startedAtMs);
  }

  private nextStepIndex(traceId: string): number {
    const current = this.traceStepCounters.get(traceId) ?? 0;
    this.traceStepCounters.set(traceId, current + 1);
    return current;
  }

  async startTrace(params: StartTraceParams): Promise<string> {
    const traceId = `tr_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date();
    const startedAtMs = now.getTime();

    this.rememberStartTime(traceId, startedAtMs);
    this.traceStepCounters.set(traceId, 0);
    this.rememberCorrelation(params.correlationId, traceId);

    if (!this.traceModel) {
      return traceId;
    }

    const baseDoc = {
      traceId,
      correlationId: params.correlationId || null,
      workspaceId: params.workspaceId || null,
      workspaceName: params.workspaceName || null,
      category: params.category,
      operation: params.operation,
      title: params.title,
      status: params.status || 'running',
      source: params.source || null,
      actorPhone: params.actorPhone || null,
      messageId: params.messageId || null,
      waMessageId: params.waMessageId || null,
      conversationId: params.conversationId || null,
      flowId: params.flowId || null,
      campaignId: params.campaignId || null,
      httpMethod: params.httpMethod || null,
      endpoint: params.endpoint || null,
      requestPayload: params.requestPayload ?? null,
      responsePayload: null,
      errorMessage: null,
      tags: Array.isArray(params.tags) ? params.tags : [],
      startedAt: now,
      completedAt: null,
      durationMs: null,
      stepCount: 0,
      steps: [],
    };

    if (this.postToWorker({ type: 'insert', doc: baseDoc })) {
      return traceId;
    }

    await this.enqueueWrite(traceId, async () => {
      await this.traceModel!.create({
        ...baseDoc,
        requestPayload: sanitizeTracePayload(params.requestPayload),
      });
    });

    return traceId;
  }

  async runWithTrace<T>(
    traceId: string,
    fn: () => Promise<T>,
    parentStepId?: string | null,
  ): Promise<T> {
    const startedAtMs = this.traceStartTimes.get(traceId) ?? Date.now();
    return this.als.run(
      { traceId, startedAtMs, parentStepId: parentStepId ?? null },
      fn,
    );
  }

  async continueOrStartTrace<T>(
    correlationId: string | null | undefined,
    fallbackParams: StartTraceParams,
    fn: (traceId: string, resumed: boolean) => Promise<T>,
  ): Promise<T> {
    let traceId: string | undefined;
    let resumed = false;

    if (correlationId) {
      traceId = this.correlationCache.get(correlationId);
      if (traceId) {
        resumed = true;
      } else if (this.traceModel) {
        try {
          const existing = await this.traceModel
            .findOne({ correlationId })
            .sort({ startedAt: -1 })
            .select('traceId startedAt stepCount steps')
            .lean();
          if (existing?.traceId) {
            traceId = existing.traceId;
            resumed = true;
            this.rememberCorrelation(correlationId, traceId);
            const startMs = existing.startedAt
              ? new Date(existing.startedAt).getTime()
              : Date.now();
            this.rememberStartTime(traceId, startMs);
            this.traceStepCounters.set(
              traceId,
              existing.stepCount || existing.steps?.length || 0,
            );
          }
        } catch {
          // fallback to starting a new trace
        }
      }
    }

    if (!traceId) {
      traceId = await this.startTrace({
        ...fallbackParams,
        correlationId: correlationId || fallbackParams.correlationId,
      });
    }

    return this.runWithTrace(traceId, () => fn(traceId!, resumed));
  }

  async withTrace<T>(
    params: StartTraceParams,
    fn: (traceId: string, isRoot: boolean) => Promise<T>,
    options?: { completeIfRoot?: boolean },
  ): Promise<T> {
    const existingTraceId = this.getActiveTraceId();
    if (existingTraceId) {
      return fn(existingTraceId, false);
    }

    const traceId = await this.startTrace(params);
    const completeIfRoot = options?.completeIfRoot !== false;
    try {
      const result = await this.runWithTrace(traceId, () => fn(traceId, true));
      if (completeIfRoot) {
        await this.completeTrace(traceId, {
          status: 'success',
          responsePayload: result,
        });
      }
      return result;
    } catch (err: any) {
      if (completeIfRoot) {
        await this.completeTrace(traceId, {
          status: 'failed',
          errorMessage: err?.message || 'Execution failed',
        });
      }
      throw err;
    }
  }

  async updateTraceMeta(traceId: string | undefined, patch: TraceMetaPatch): Promise<void> {
    const targetTraceId = traceId || this.getActiveTraceId();
    if (!targetTraceId) return;

    if (patch.correlationId) {
      this.rememberCorrelation(patch.correlationId, targetTraceId);
    }

    if (!this.traceModel) return;

    const rawSetFields: Record<string, any> = {};
    if (patch.title !== undefined) rawSetFields.title = patch.title;
    if (patch.category !== undefined) rawSetFields.category = patch.category;
    if (patch.correlationId !== undefined) rawSetFields.correlationId = patch.correlationId;
    if (patch.workspaceId !== undefined) rawSetFields.workspaceId = patch.workspaceId;
    if (patch.workspaceName !== undefined) rawSetFields.workspaceName = patch.workspaceName;
    if (patch.actorPhone !== undefined) rawSetFields.actorPhone = patch.actorPhone;
    if (patch.messageId !== undefined) rawSetFields.messageId = patch.messageId;
    if (patch.waMessageId !== undefined) rawSetFields.waMessageId = patch.waMessageId;
    if (patch.conversationId !== undefined) rawSetFields.conversationId = patch.conversationId;
    if (patch.flowId !== undefined) rawSetFields.flowId = patch.flowId;
    if (patch.campaignId !== undefined) rawSetFields.campaignId = patch.campaignId;
    if (patch.status !== undefined) rawSetFields.status = patch.status;
    if (patch.errorMessage !== undefined) rawSetFields.errorMessage = patch.errorMessage;
    if (patch.requestPayload !== undefined) rawSetFields.requestPayload = patch.requestPayload;
    if (patch.responsePayload !== undefined) rawSetFields.responsePayload = patch.responsePayload;

    if (Object.keys(rawSetFields).length === 0 && (!patch.addTags || patch.addTags.length === 0)) {
      return;
    }

    if (
      this.postToWorker({
        type: 'update',
        traceId: targetTraceId,
        set: rawSetFields,
        addTags: patch.addTags,
      })
    ) {
      return;
    }

    const setFields: Record<string, any> = { ...rawSetFields };
    if (setFields.errorMessage !== undefined) {
      setFields.errorMessage = setFields.errorMessage
        ? sanitizeStringSecrets(setFields.errorMessage)
        : null;
    }
    if (setFields.requestPayload !== undefined) {
      setFields.requestPayload = sanitizeTracePayload(setFields.requestPayload);
    }
    if (setFields.responsePayload !== undefined) {
      setFields.responsePayload = sanitizeTracePayload(setFields.responsePayload);
    }

    const updateDoc: Record<string, any> = {};
    if (Object.keys(setFields).length > 0) {
      updateDoc.$set = setFields;
    }
    if (patch.addTags && patch.addTags.length > 0) {
      updateDoc.$addToSet = { tags: { $each: patch.addTags } };
    }

    await this.enqueueWrite(targetTraceId, async () => {
      await this.traceModel!.updateOne({ traceId: targetTraceId }, updateDoc);
    });
  }

  async recordStep(params: RecordStepParams, traceId?: string): Promise<string | null> {
    const targetTraceId = traceId || this.getActiveTraceId();
    if (!targetTraceId) return null;

    const stepIndex = this.nextStepIndex(targetTraceId);
    if (stepIndex >= MAX_STEPS_PER_TRACE) {
      return null;
    }

    const stepId = `st_${stepIndex}_${crypto.randomBytes(3).toString('hex')}`;
    const startedAt = params.startedAt || new Date();
    const completedAt = params.completedAt === undefined ? new Date() : params.completedAt;
    const durationMs =
      params.durationMs !== undefined
        ? params.durationMs
        : completedAt
          ? Math.max(0, completedAt.getTime() - startedAt.getTime())
          : null;

    const formattedError = this.formatError(params.error);

    if (!this.traceModel) return stepId;

    if (
      this.postToWorker({
        type: 'pushStep',
        traceId: targetTraceId,
        step: {
          stepIndex,
          stepId,
          parentStepId: params.parentStepId ?? this.getParentStepId(),
          stage: params.stage,
          name: params.name,
          component: params.component,
          status: params.status || (formattedError ? 'failed' : 'success'),
          startedAt,
          completedAt,
          durationMs,
          summary: params.summary || null,
          input: params.input ?? null,
          output: params.output ?? null,
          metadata: params.metadata ?? null,
          error: formattedError,
        },
      })
    ) {
      return stepId;
    }

    const step: ExecutionStep = {
      stepIndex,
      stepId,
      parentStepId: params.parentStepId ?? this.getParentStepId(),
      stage: params.stage,
      name: params.name,
      component: params.component,
      status: params.status || (formattedError ? 'failed' : 'success'),
      startedAt,
      completedAt,
      durationMs,
      summary: params.summary ? sanitizeStringSecrets(params.summary) : null,
      input: sanitizeTracePayload(params.input),
      output: sanitizeTracePayload(params.output),
      metadata: params.metadata ? sanitizeTracePayload(params.metadata) : null,
      error: formattedError,
    };

    await this.enqueueWrite(targetTraceId, async () => {
      await this.traceModel!.updateOne(
        { traceId: targetTraceId },
        {
          $push: { steps: step },
          $inc: { stepCount: 1 },
        },
      );
    });

    return stepId;
  }

  async runStep<T>(
    meta: RunStepMeta<T>,
    fn: () => Promise<T>,
    traceId?: string,
  ): Promise<T> {
    const targetTraceId = traceId || this.getActiveTraceId();
    if (!targetTraceId) {
      return fn();
    }

    const startedAt = new Date();
    const stepIndex = this.nextStepIndex(targetTraceId);
    const stepId = `st_${stepIndex}_${crypto.randomBytes(3).toString('hex')}`;

    try {
      const store = this.als.getStore();
      const result =
        store && store.traceId === targetTraceId
          ? await this.als.run(
              { ...store, parentStepId: stepId },
              fn,
            )
          : await fn();

      const completedAt = new Date();
      const durationMs = Math.max(0, completedAt.getTime() - startedAt.getTime());
      const status: StepStatus = meta.statusOnResult ? meta.statusOnResult(result) : 'success';
      const output = meta.formatOutput ? meta.formatOutput(result) : result;
      const summary = meta.summarize ? meta.summarize(result) : undefined;

      if (stepIndex < MAX_STEPS_PER_TRACE && this.traceModel) {
        if (
          !this.postToWorker({
            type: 'pushStep',
            traceId: targetTraceId,
            step: {
              stepIndex,
              stepId,
              parentStepId: meta.parentStepId ?? this.getParentStepId(),
              stage: meta.stage,
              name: meta.name,
              component: meta.component,
              status,
              startedAt,
              completedAt,
              durationMs,
              summary: summary || null,
              input: meta.input ?? null,
              output: output ?? null,
              metadata: meta.metadata ?? null,
              error: null,
            },
          })
        ) {
          const step: ExecutionStep = {
            stepIndex,
            stepId,
            parentStepId: meta.parentStepId ?? this.getParentStepId(),
            stage: meta.stage,
            name: meta.name,
            component: meta.component,
            status,
            startedAt,
            completedAt,
            durationMs,
            summary: summary ? sanitizeStringSecrets(summary) : null,
            input: sanitizeTracePayload(meta.input),
            output: sanitizeTracePayload(output),
            metadata: meta.metadata ? sanitizeTracePayload(meta.metadata) : null,
            error: null,
          };
          await this.enqueueWrite(targetTraceId, async () => {
            await this.traceModel!.updateOne(
              { traceId: targetTraceId },
              {
                $push: { steps: step },
                $inc: { stepCount: 1 },
              },
            );
          });
        }
      }

      return result;
    } catch (err: any) {
      const completedAt = new Date();
      const durationMs = Math.max(0, completedAt.getTime() - startedAt.getTime());

      if (stepIndex < MAX_STEPS_PER_TRACE && this.traceModel) {
        const formattedError = this.formatError(err);
        if (
          !this.postToWorker({
            type: 'pushStep',
            traceId: targetTraceId,
            step: {
              stepIndex,
              stepId,
              parentStepId: meta.parentStepId ?? this.getParentStepId(),
              stage: meta.stage,
              name: meta.name,
              component: meta.component,
              status: 'failed',
              startedAt,
              completedAt,
              durationMs,
              summary: formattedError?.message || 'Step failed',
              input: meta.input ?? null,
              output: null,
              metadata: meta.metadata ?? null,
              error: formattedError,
            },
          })
        ) {
          const step: ExecutionStep = {
            stepIndex,
            stepId,
            parentStepId: meta.parentStepId ?? this.getParentStepId(),
            stage: meta.stage,
            name: meta.name,
            component: meta.component,
            status: 'failed',
            startedAt,
            completedAt,
            durationMs,
            summary: formattedError?.message || 'Step failed',
            input: sanitizeTracePayload(meta.input),
            output: null,
            metadata: meta.metadata ? sanitizeTracePayload(meta.metadata) : null,
            error: formattedError,
          };
          await this.enqueueWrite(targetTraceId, async () => {
            await this.traceModel!.updateOne(
              { traceId: targetTraceId },
              {
                $push: { steps: step },
                $inc: { stepCount: 1 },
              },
            );
          });
        }
      }

      throw err;
    }
  }

  async completeTrace(traceId?: string, params?: CompleteTraceParams): Promise<void> {
    const targetTraceId = traceId || this.getActiveTraceId();
    if (!targetTraceId || !this.traceModel) return;

    const completedAt = new Date();
    const startedAtMs = this.traceStartTimes.get(targetTraceId);
    const durationMs =
      startedAtMs !== undefined ? Math.max(0, completedAt.getTime() - startedAtMs) : null;

    const rawSetFields: Record<string, any> = {
      status: params?.status || 'success',
      completedAt,
    };
    if (durationMs !== null) {
      rawSetFields.durationMs = durationMs;
    }
    if (params?.title) {
      rawSetFields.title = params.title;
    }
    if (params?.responsePayload !== undefined) {
      rawSetFields.responsePayload = params.responsePayload;
    }
    if (params?.errorMessage !== undefined) {
      rawSetFields.errorMessage = params.errorMessage;
    }

    this.traceStartTimes.delete(targetTraceId);
    this.traceStepCounters.delete(targetTraceId);

    if (
      this.postToWorker({
        type: 'complete',
        traceId: targetTraceId,
        set: rawSetFields,
      })
    ) {
      return;
    }

    const setFields: Record<string, any> = { ...rawSetFields };
    if (setFields.responsePayload !== undefined) {
      setFields.responsePayload = sanitizeTracePayload(setFields.responsePayload);
    }
    if (setFields.errorMessage !== undefined) {
      setFields.errorMessage = setFields.errorMessage
        ? sanitizeStringSecrets(setFields.errorMessage)
        : null;
    }

    await this.enqueueWrite(targetTraceId, async () => {
      await this.traceModel!.updateOne(
        { traceId: targetTraceId },
        { $set: setFields },
      );
    });
  }

  private formatError(err: unknown) {
    if (!err) return null;
    if (typeof err === 'string') {
      return { message: sanitizeStringSecrets(err), code: null, stack: null, details: null };
    }
    if (err instanceof Error) {
      return {
        message: sanitizeStringSecrets(err.message || err.name),
        code: (err as any).status || (err as any).code || null,
        stack: err.stack ? err.stack.split('\n').slice(0, 6).join('\n') : null,
        details: (err as any).response ? sanitizeTracePayload((err as any).response) : null,
      };
    }
    if (typeof err === 'object') {
      const obj = err as Record<string, any>;
      return {
        message: sanitizeStringSecrets(String(obj.message || 'Unknown error')),
        code: obj.code ?? obj.status ?? null,
        stack: null,
        details: sanitizeTracePayload(obj),
      };
    }
    return { message: String(err), code: null, stack: null, details: null };
  }
}
