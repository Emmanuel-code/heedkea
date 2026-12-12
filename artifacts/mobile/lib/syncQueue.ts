import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Offline sync queue (audit #11).
 *
 * - All read-modify-write cycles are serialized through a promise chain, so
 *   concurrent enqueues cannot clobber each other.
 * - Enqueueing the same entity again updates the pending op in place
 *   (keeping its id and retry count) instead of piling up duplicates — this
 *   is what lets db.ts enqueue-on-failure compose with the queue processor's
 *   retry counting.
 * - Ops that exhaust retries are kept as `failed` with their last error and
 *   are surfaced via getSyncQueueStatus()/getFailedOperations() instead of
 *   dying silently. retryFailedOperations() re-arms them.
 * - Corrupt queue JSON is backed up to a side key, never silently dropped.
 */

export type SyncOperation = {
  id: string;
  type: "glucose" | "bp" | "symptom" | "alert" | "medication" | "profile";
  action: "insert" | "upsert" | "delete";
  data: any;
  timestamp: number;
  retryCount: number;
  status: "pending" | "failed";
  lastError?: string;
};

export interface SyncQueueStatus {
  pending: number;
  failed: number;
  total: number;
  failedOperations: SyncOperation[];
}

const QUEUE_KEY = "heedkea_sync_queue";
const CORRUPT_BACKUP_KEY = "heedkea_sync_queue_corrupt_backup";
export const MAX_SYNC_RETRIES = 5;

// Serialize every queue mutation.
let chain: Promise<unknown> = Promise.resolve();
function withQueueLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

async function readQueueRaw(): Promise<SyncOperation[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("queue is not an array");
    return parsed.filter(
      (op): op is SyncOperation =>
        Boolean(op) && typeof op === "object" && typeof (op as SyncOperation).id === "string"
    );
  } catch {
    await AsyncStorage.setItem(CORRUPT_BACKUP_KEY, raw).catch(() => {});
    return [];
  }
}

async function writeQueue(queue: SyncOperation[]): Promise<void> {
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

function dedupeKey(op: Pick<SyncOperation, "type" | "action" | "data">): string | null {
  if (op.type === "profile") return "profile";
  const data = op.data as { id?: unknown } | null;
  if (data && typeof data === "object" && typeof data.id === "string") {
    return `${op.type}:${op.action}:${data.id}`;
  }
  return null;
}

export async function addToSyncQueue(
  op: Omit<SyncOperation, "id" | "timestamp" | "retryCount" | "status">
): Promise<SyncOperation> {
  return withQueueLock(async () => {
    const queue = await readQueueRaw();
    const key = dedupeKey(op);
    if (key) {
      const existing = queue.find(
        (queued) => queued.status === "pending" && dedupeKey(queued) === key
      );
      if (existing) {
        // Newest data wins; id/retryCount preserved for the processor.
        existing.data = op.data;
        existing.timestamp = Date.now();
        await writeQueue(queue);
        return existing;
      }
    }
    const newOp: SyncOperation = {
      ...op,
      id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
      timestamp: Date.now(),
      retryCount: 0,
      status: "pending",
    };
    queue.push(newOp);
    await writeQueue(queue);
    return newOp;
  });
}

/** Pending ops that can still be retried (processor view). */
export async function getSyncQueue(): Promise<SyncOperation[]> {
  const queue = await readQueueRaw();
  return queue.filter((op) => op.status === "pending" && (op.retryCount ?? 0) < MAX_SYNC_RETRIES);
}

export async function getSyncQueueStatus(): Promise<SyncQueueStatus> {
  const queue = await readQueueRaw();
  const failedOperations = queue.filter((op) => op.status === "failed");
  const pending = queue.filter((op) => op.status === "pending").length;
  return { pending, failed: failedOperations.length, total: queue.length, failedOperations };
}

export async function removeFromSyncQueue(id: string): Promise<void> {
  return withQueueLock(async () => {
    const queue = await readQueueRaw();
    await writeQueue(queue.filter((op) => op.id !== id));
  });
}

/**
 * Record a failed attempt. Returns the updated op (or null if gone) so the
 * caller can surface permanent failures instead of swallowing them.
 */
export async function incrementRetryCount(
  id: string,
  error?: unknown
): Promise<SyncOperation | null> {
  return withQueueLock(async () => {
    const queue = await readQueueRaw();
    let updated: SyncOperation | null = null;
    const next = queue.map((op) => {
      if (op.id !== id) return op;
      const retryCount = (op.retryCount ?? 0) + 1;
      updated = {
        ...op,
        retryCount,
        status: retryCount >= MAX_SYNC_RETRIES ? "failed" : "pending",
        lastError:
          error instanceof Error ? error.message : error ? String(error) : op.lastError,
      } as SyncOperation;
      return updated;
    });
    await writeQueue(next);
    return updated;
  });
}

export async function getFailedOperations(): Promise<SyncOperation[]> {
  const queue = await readQueueRaw();
  return queue.filter((op) => op.status === "failed");
}

/** Re-arm failed ops (e.g. after connectivity/account is restored). */
export async function retryFailedOperations(): Promise<number> {
  return withQueueLock(async () => {
    const queue = await readQueueRaw();
    let rearmed = 0;
    const next = queue.map((op) => {
      if (op.status !== "failed") return op;
      rearmed += 1;
      return { ...op, status: "pending" as const, retryCount: 0, lastError: undefined };
    });
    await writeQueue(next);
    return rearmed;
  });
}

export async function clearSyncQueue(): Promise<void> {
  return withQueueLock(async () => {
    await AsyncStorage.removeItem(QUEUE_KEY);
  });
}
