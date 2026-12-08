import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  loadReceiptSyncStatuses,
  retryOfflineReceipt,
  type ReceiptSyncStatus,
} from '../api/receiptSync';

function describeStatus(status: ReceiptSyncStatus): string {
  if (status.status === 'Conflict') {
    return 'Conflict detected. Review the current receipt before entering the change again.';
  }
  if (status.status === 'Failed') {
    return status.lastError || 'BRED could not sync this receipt.';
  }
  if (status.status === 'Syncing') return 'Syncing with the Cloud Database…';
  if (status.status === 'Synced') return 'Synced';
  return status.lastError || 'Waiting for a connection.';
}

export function ReceiptSyncCenter() {
  const [statuses, setStatuses] = useState<ReceiptSyncStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatuses(await loadReceiptSyncStatuses());
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'BRED could not check receipt sync status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function retry(idempotencyKey: string) {
    setRetrying(idempotencyKey);
    setError(null);
    try {
      await retryOfflineReceipt(idempotencyKey);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'BRED could not retry this receipt.');
    } finally {
      setRetrying(null);
    }
  }

  const visibleStatuses = statuses.slice(0, 5);
  if (loading && visibleStatuses.length === 0) {
    return <p className="receipt-sync-loading" role="status">Checking receipt synchronization…</p>;
  }
  if (visibleStatuses.length === 0 && !error) return null;

  return (
    <section className="panel receipt-sync-panel" aria-labelledby="receipt-sync-title">
      <div className="panel-heading">
        <div>
          <h3 id="receipt-sync-title">Receipt synchronization</h3>
          <p>Pending receipt changes are encrypted on this computer until the Cloud Database confirms them.</p>
        </div>
        <button className="button button-secondary" type="button" onClick={() => void refresh()}>
          <RefreshCw aria-hidden="true" size={16} /> Refresh
        </button>
      </div>
      {error && <p className="form-message receipt-sync-error" role="alert">{error}</p>}
      {visibleStatuses.length === 0 && !error ? (
        <p className="module-empty-state">No queued receipt changes are available.</p>
      ) : visibleStatuses.length > 0 ? (
        <ul className="receipt-sync-list">
          {visibleStatuses.map((status) => (
            <li key={status.idempotencyKey}>
              <div>
                <strong>{status.operation === 'update' ? 'Receipt update' : 'New receipt'}</strong>
                <span>{describeStatus(status)}</span>
                {status.syncAttempts > 0 && <small>Attempts: {status.syncAttempts}</small>}
              </div>
              {status.status === 'Failed' && status.retryable && (
                <button
                  className="button button-secondary"
                  type="button"
                  disabled={retrying !== null}
                  onClick={() => void retry(status.idempotencyKey)}
                >
                  {retrying === status.idempotencyKey ? 'Retrying…' : 'Retry'}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
