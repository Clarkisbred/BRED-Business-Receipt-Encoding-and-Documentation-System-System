import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { loadModulePage, type ModuleRecord } from '../api/modules';
import { ProfileAvatar } from './IdentityAvatar';
import { ModalDialog } from './ModalDialog';

const POLL_INTERVAL_MS = 5_000;
const ANNOUNCEMENT_DURATION_MS = 10_000;
const INITIAL_LOOKBACK_MS = 15_000;

interface Announcement {
  id: string;
  body: string;
  sender: string;
  senderEmail: string;
  sentAt: string;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function incomingBroadcast(record: ModuleRecord, userId: string): Announcement | null {
  const values = record.values;
  const sentAt = text(values.sentAt);
  const body = text(values.body).trim();
  if (values.broadcast !== true
    || text(values.recipientId) !== userId
    || !record.id
    || !body
    || !Number.isFinite(Date.parse(sentAt))) {
    return null;
  }
  return {
    id: record.id,
    body,
    sender: text(values.sender) || 'Creator',
    senderEmail: text(values.senderEmail),
    sentAt,
  };
}

export function BroadcastAnnouncement({ userId }: { userId: string }) {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const current = announcements[0];

  useEffect(() => {
    let active = true;
    let initialized = false;
    let requestInFlight = false;
    let errorReported = false;
    const seenIds = new Set<string>();

    async function poll() {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const page = await loadModulePage('MESSAGES');
        if (!active) return;

        const incoming = page.rows
          .map((record) => incomingBroadcast(record, userId))
          .filter((announcement): announcement is Announcement => announcement !== null)
          .sort((left, right) => Date.parse(left.sentAt) - Date.parse(right.sentAt));
        const fresh = incoming.filter((announcement) => !seenIds.has(announcement.id));
        fresh.forEach((announcement) => seenIds.add(announcement.id));

        if (!initialized) {
          initialized = true;
          const recentCutoff = Date.now() - INITIAL_LOOKBACK_MS;
          const recent = fresh.filter((announcement) => Date.parse(announcement.sentAt) >= recentCutoff);
          if (recent.length) setAnnouncements(recent);
        } else if (fresh.length) {
          setAnnouncements((currentAnnouncements) => {
            const queuedIds = new Set(currentAnnouncements.map((announcement) => announcement.id));
            return [
              ...currentAnnouncements,
              ...fresh.filter((announcement) => !queuedIds.has(announcement.id)),
            ];
          });
        }
        errorReported = false;
      } catch (error) {
        if (active && !errorReported) {
          errorReported = true;
          toast.error(error instanceof Error
            ? `Broadcast notifications could not be checked: ${error.message}`
            : 'Broadcast notifications could not be checked.');
        }
      } finally {
        requestInFlight = false;
      }
    }

    setAnnouncements([]);
    void poll();
    const interval = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [userId]);

  const dismiss = useCallback((id: string) => {
    setAnnouncements((currentAnnouncements) => currentAnnouncements.filter((announcement) => announcement.id !== id));
  }, []);

  useEffect(() => {
    if (!current) return;
    const timeout = window.setTimeout(
      () => dismiss(current.id),
      ANNOUNCEMENT_DURATION_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [current?.id, dismiss]);

  if (!current) return null;

  return (
    <ModalDialog
      key={current.id}
      labelledBy="broadcast-announcement-title"
      className="broadcast-announcement-dialog"
      backdropClassName="broadcast-announcement-backdrop"
      onClose={() => dismiss(current.id)}
    >
      <section className="broadcast-announcement-card">
        <button
          className="broadcast-announcement-close"
          type="button"
          aria-label="Dismiss announcement"
          onClick={() => dismiss(current.id)}
        >
          <X size={17} aria-hidden="true" />
        </button>
        <header className="broadcast-announcement-header">
          <ProfileAvatar
            className="broadcast-announcement-avatar"
            name={current.sender}
            email={current.senderEmail}
          />
          <div className="broadcast-announcement-brand">
            <strong>BREDUCK</strong>
            <h2 id="broadcast-announcement-title">
              {current.sender === 'Creator' ? 'BreDuck says…' : `${current.sender} says…`}
            </h2>
          </div>
        </header>
        <p className="broadcast-announcement-message" role="alert">
          {current.body}
        </p>
        <div className="broadcast-announcement-progress" aria-hidden="true">
          <span key={current.id} />
        </div>
      </section>
    </ModalDialog>
  );
}
