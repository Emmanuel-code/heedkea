import AsyncStorage from '@react-native-async-storage/async-storage';

export type SyncOperation = {
  id: string;
  type: 'glucose' | 'bp' | 'symptom' | 'alert' | 'medication' | 'profile';
  action: 'insert' | 'upsert' | 'delete';
  data: any;
  timestamp: number;
  retryCount: number;
  status: 'pending' | 'failed';
};

const QUEUE_KEY = 'heedkea_sync_queue';
const MAX_RETRIES = 3;

export async function addToSyncQueue(op: Omit<SyncOperation, 'id' | 'timestamp' | 'retryCount' | 'status'>) {
  const queue = await getSyncQueue();
  const newOp: SyncOperation = {
    ...op,
    id: Math.random().toString(36).substr(2, 9),
    timestamp: Date.now(),
    retryCount: 0,
    status: 'pending',
  };
  queue.push(newOp);
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  return newOp;
}

export async function getSyncQueue(): Promise<SyncOperation[]> {
  const data = await AsyncStorage.getItem(QUEUE_KEY);
  const queue: SyncOperation[] = data ? JSON.parse(data) : [];
  // Only return operations that can still be retried
  return queue.filter(op => op.status === 'pending' && (op.retryCount ?? 0) < MAX_RETRIES);
}

export async function removeFromSyncQueue(id: string) {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  const queue: SyncOperation[] = raw ? JSON.parse(raw) : [];
  const next = queue.filter(op => op.id !== id);
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(next));
}

export async function incrementRetryCount(id: string) {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  const queue: SyncOperation[] = raw ? JSON.parse(raw) : [];
  const next = queue.map(op => {
    if (op.id !== id) return op;
    const retryCount = (op.retryCount ?? 0) + 1;
    return { ...op, retryCount, status: retryCount >= MAX_RETRIES ? 'failed' : 'pending' } as SyncOperation;
  });
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(next));
}

export async function clearSyncQueue() {
  await AsyncStorage.removeItem(QUEUE_KEY);
}

export async function getFailedOperations(): Promise<SyncOperation[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  const queue: SyncOperation[] = raw ? JSON.parse(raw) : [];
  return queue.filter(op => op.status === 'failed');
}
