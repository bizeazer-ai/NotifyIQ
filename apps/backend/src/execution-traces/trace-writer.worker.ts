import { parentPort, workerData } from 'node:worker_threads';
import { mongo } from 'mongoose';
import { sanitizeStringSecrets, sanitizeTracePayload } from './payload-sanitizer.js';

type WorkerCommand =
  | {
      type: 'insert';
      doc: Record<string, any>;
    }
  | {
      type: 'update';
      traceId: string;
      set?: Record<string, any>;
      addTags?: string[];
    }
  | {
      type: 'pushStep';
      traceId: string;
      step: Record<string, any>;
    }
  | {
      type: 'complete';
      traceId: string;
      set: Record<string, any>;
    }
  | {
      type: 'flush';
      requestId: string;
    }
  | {
      type: 'shutdown';
      requestId: string;
    };

const FLUSH_INTERVAL_MS = 250;
const FLUSH_BATCH_SIZE = 50;
const MAX_BUFFER_SIZE = 5000;

const dbUri: string = workerData?.dbUri || process.env.DB_URI || '';
const dbNameFromWorker: string | undefined = workerData?.dbName;

let client: InstanceType<typeof mongo.MongoClient> | null = null;
let collection: ReturnType<ReturnType<InstanceType<typeof mongo.MongoClient>['db']>['collection']> | null = null;
let connectingPromise: Promise<void> | null = null;
let buffer: WorkerCommand[] = [];
let flushing = false;

async function ensureCollection() {
  if (collection) return collection;
  if (!dbUri) return null;
  if (!connectingPromise) {
    connectingPromise = (async () => {
      client = new mongo.MongoClient(dbUri, {
        maxPoolSize: 4,
        minPoolSize: 1,
        maxIdleTimeMS: 30000,
        serverSelectionTimeoutMS: 5000,
      });
      await client.connect();
      const db = dbNameFromWorker ? client.db(dbNameFromWorker) : client.db();
      collection = db.collection('execution_traces');
    })().catch(() => {
      connectingPromise = null;
      collection = null;
    });
  }
  await connectingPromise;
  return collection;
}

function buildBulkOp(cmd: WorkerCommand): any | null {
  switch (cmd.type) {
    case 'insert': {
      const doc = {
        ...cmd.doc,
        requestPayload: sanitizeTracePayload(cmd.doc.requestPayload),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      return { insertOne: { document: doc } };
    }
    case 'update': {
      const setFields: Record<string, any> = { updatedAt: new Date() };
      if (cmd.set) {
        for (const [k, v] of Object.entries(cmd.set)) {
          if (k === 'requestPayload' || k === 'responsePayload') {
            setFields[k] = sanitizeTracePayload(v);
          } else if (k === 'errorMessage') {
            setFields[k] = v ? sanitizeStringSecrets(String(v)) : null;
          } else {
            setFields[k] = v;
          }
        }
      }
      const update: Record<string, any> = { $set: setFields };
      if (cmd.addTags && cmd.addTags.length > 0) {
        update.$addToSet = { tags: { $each: cmd.addTags } };
      }
      return {
        updateOne: {
          filter: { traceId: cmd.traceId },
          update,
        },
      };
    }
    case 'pushStep': {
      const raw = cmd.step;
      const sanitizedStep = {
        ...raw,
        summary: raw.summary ? sanitizeStringSecrets(String(raw.summary)) : null,
        input: sanitizeTracePayload(raw.input),
        output: sanitizeTracePayload(raw.output),
        metadata: raw.metadata ? sanitizeTracePayload(raw.metadata) : null,
        error: raw.error ? sanitizeTracePayload(raw.error) : null,
      };
      return {
        updateOne: {
          filter: { traceId: cmd.traceId },
          update: {
            $push: { steps: sanitizedStep },
            $inc: { stepCount: 1 },
            $set: { updatedAt: new Date() },
          },
        },
      };
    }
    case 'complete': {
      const setFields: Record<string, any> = {
        ...cmd.set,
        updatedAt: new Date(),
      };
      if (setFields.responsePayload !== undefined) {
        setFields.responsePayload = sanitizeTracePayload(setFields.responsePayload);
      }
      if (setFields.errorMessage !== undefined) {
        setFields.errorMessage = setFields.errorMessage
          ? sanitizeStringSecrets(String(setFields.errorMessage))
          : null;
      }
      return {
        updateOne: {
          filter: { traceId: cmd.traceId },
          update: { $set: setFields },
        },
      };
    }
    default:
      return null;
  }
}

async function flushBuffer(): Promise<void> {
  if (flushing || buffer.length === 0) return;
  flushing = true;
  try {
    const col = await ensureCollection();
    if (!col) {
      buffer = [];
      return;
    }
    while (buffer.length > 0) {
      const chunk = buffer.splice(0, FLUSH_BATCH_SIZE);
      const ops = chunk.map(buildBulkOp).filter(Boolean);
      if (ops.length > 0) {
        await col.bulkWrite(ops, { ordered: false }).catch(() => {
          // Swallow transient trace write errors so business pipelines never fail
        });
      }
    }
  } finally {
    flushing = false;
  }
}

const flushTimer = setInterval(() => {
  void flushBuffer();
}, FLUSH_INTERVAL_MS);
if (typeof flushTimer.unref === 'function') {
  flushTimer.unref();
}

if (parentPort) {
  parentPort.on('message', async (msg: WorkerCommand) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'flush') {
      await flushBuffer();
      parentPort?.postMessage({ type: 'flushed', requestId: msg.requestId });
      return;
    }

    if (msg.type === 'shutdown') {
      clearInterval(flushTimer);
      await flushBuffer();
      if (client) {
        await client.close().catch(() => {});
        client = null;
        collection = null;
      }
      parentPort?.postMessage({ type: 'flushed', requestId: msg.requestId });
      return;
    }

    if (buffer.length >= MAX_BUFFER_SIZE) {
      buffer.shift(); // Drop oldest trace event under extreme backpressure
    }
    buffer.push(msg);

    if (buffer.length >= FLUSH_BATCH_SIZE) {
      void flushBuffer();
    }
  });
}
