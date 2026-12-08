import { desktopRequest } from './desktop';

export interface ReceiptSyncStatus {
  idempotencyKey: string;
  operation: string;
  status: 'Queued' | 'Syncing' | 'Synced' | 'Failed' | 'Conflict' | string;
  syncAttempts: number;
  retryable: boolean;
  updatedAt: string;
  lastError: string | null;
  receiptId: string;
  serverRecordId: string | null;
  serverVersion: number | null;
}

export async function loadReceiptSyncStatuses(): Promise<ReceiptSyncStatus[]> {
  return desktopRequest<ReceiptSyncStatus[]>('/api/v1/receipt-sync');
}

export async function enqueueOfflineReceipt(
  id: string | undefined,
  values: Record<string, unknown>,
): Promise<ReceiptSyncStatus> {
  return desktopRequest<ReceiptSyncStatus>('/api/v1/receipt-sync', {
    method: 'POST',
    body: { action: 'enqueue', id, values },
  });
}

export async function retryOfflineReceipt(idempotencyKey: string): Promise<void> {
  await desktopRequest<void>('/api/v1/receipt-sync', {
    method: 'POST',
    body: { action: 'retry', idempotencyKey },
  });
}
