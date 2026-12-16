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
  type: "glucose" | "bp" | "symptom" | "alert" | "medication" | "profile" | "health_event";
  /**
   * Account that owns this op, or "local" for local-mode data. An op is
   * only ever uploaded for its owner — local-mode ops never upload to
   * whichever account signs in next. Legacy ops without an owner are
   * treated as "local" (never uploaded).
   */
  ownerId?: string;
  action: "insert" | "upsert" | "delete";
  data: any;
  timestamp: number;
  retryCount: number;
  status: "pending" | "failed";
  lastError?: string;
  /** Earliest time the next attempt may run (exponential backoff). */
  nextRetryAt?: number;
};

/** Backoff before retry N: 30s, 60s, 120s … capped at 30 minutes. Pure. */
export function syncRetryDelayMs(retryCount: number): number {
  return Math.min(30 * 60 * 1000, 30_000 * Math.pow(2, Math.max(0, retryCount - 1)));
}

export interface SyncQueueStatus {
  pending: number;
  failed: number;
  total: number;
  failedOperations: SyncOperation[];
  /** Earliest backoff expiry among queued ops, for scheduling a retry. */
  nextRetryAt?: number;
}

const QUEUE_KEY = "heedkea_sync_queue";
const OWNER_KEY = "heedkea_sync_queue_owner";
export const LOCAL_OWNER = "local";

/** Tag future enqueues with the signed-in account (null = local mode). */
export async function setSyncQueueOwner(userId: string | null): Promise<void> {
  try {
    if (userId) await AsyncStorage.setItem(OWNER_KEY, userId);
    else await AsyncStorage.removeItem(OWNER_KEY);
  } catch { /* filtering at process time is the hard guard */ }
}

export async function getSyncQueueOwner(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(OWNER_KEY)) || LOCAL_OWNER;
  } catch { return LOCAL_OWNER; }
}

const opOwner = (op: SyncOperation): string => op.ownerId || LOCAL_OWNER;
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
    // Preserve the corrupt blob for recovery; never overwrite an earlier
    // preserved blob with a newer one (both may hold unsynced records).
    const existing = await AsyncStorage.getItem(CORRUPT_BACKUP_KEY).catch(() => null);
    if (existing !== raw) {
      const key = existing ? `${CORRUPT_BACKUP_KEY}_${Date.now()}` : CORRUPT_BACKUP_KEY;
      await AsyncStorage.setItem(key, raw).catch(() => {});
    }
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
  const ownerId = op.ownerId || (await getSyncQueueOwner());
  return withQueueLock(async () => {
    const queue = await readQueueRaw();
    const key = dedupeKey(op);
    if (key) {
      const existing = queue.find(
        (queued) => dedupeKey(queued) === key && opOwner(queued) === ownerId
      );
      if (existing) {
        // Newest data wins; id preserved for the processor. A fresh edit
        // re-arms a failed op (its stale copy must not resurrect later and
        // overwrite this edit when failed ops are retried).
        existing.data = op.data;
        existing.timestamp = Date.now();
        existing.status = "pending";
        existing.nextRetryAt = undefined;
        await writeQueue(queue);
        return existing;
      }
    }
    const newOp: SyncOperation = {
      ...op,
      ownerId,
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

/**
 * Pending ops that can still be retried (processor view).
 * With `ownerId`, only that account's ops — the processor must pass the
 * session user id so another account's/local ops can never upload.
 */
export async function getSyncQueue(ownerId?: string): Promise<SyncOperation[]> {
  const queue = await readQueueRaw();
  const now = Date.now();
  return queue.filter(
    (op) =>
      op.status === "pending" &&
      (op.retryCount ?? 0) < MAX_SYNC_RETRIES &&
      (!op.nextRetryAt || op.nextRetryAt <= now) &&
      (ownerId === undefined || opOwner(op) === ownerId)
  );
}

/** Drop every op not owned by `ownerId` (sign-in/out hygiene). */
export async function clearSyncQueueForOtherOwners(ownerId: string): Promise<number> {
  return withQueueLock(async () => {
    const queue = await readQueueRaw();
    const kept = queue.filter((op) => opOwner(op) === ownerId);
    await writeQueue(kept);
    return queue.length - kept.length;
  });
}

export async function getSyncQueueStatus(): Promise<SyncQueueStatus> {
  const queue = await readQueueRaw();
  const failedOperations = queue.filter((op) => op.status === "failed");
  const pending = queue.filter((op) => op.status === "pending").length;
  const retryTimes = queue.map((op) => op.nextRetryAt).filter((t): t is number => !!t && t > Date.now());
  return {
    pending, failed: failedOperations.length, total: queue.length, failedOperations,
    nextRetryAt: retryTimes.length ? Math.min(...retryTimes) : undefined,
  };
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
        nextRetryAt: Date.now() + syncRetryDelayMs(retryCount),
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

/**
 * Re-arm failed ops whose backoff has elapsed (called on init / back
 * online / sign-in by the queue processor, so failed is never permanently
 * dead). Owner-scoped when `ownerId` is given: another account's failed
 * ops are never re-armed for upload under this account.
 */
export async function retryFailedOperations(ownerId?: string): Promise<number> {
  return withQueueLock(async () => {
    const queue = await readQueueRaw();
    const now = Date.now();
    let rearmed = 0;
    const next = queue.map((op) => {
      if (op.status !== "failed") return op;
      if (ownerId !== undefined && opOwner(op) !== ownerId) return op;
      if (op.nextRetryAt && op.nextRetryAt > now) return op; // still backing off
      rearmed += 1;
      return { ...op, status: "pending" as const, retryCount: 0, lastError: undefined, nextRetryAt: undefined };
    });
    if (rearmed) await writeQueue(next);
    return rearmed;
  });
}

export async function clearSyncQueue(): Promise<void> {
  return withQueueLock(async () => {
    await AsyncStorage.removeItem(QUEUE_KEY);
  });
}
