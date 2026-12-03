import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModulePageData, ModuleRecord } from '../api/modules';
import { BroadcastAnnouncement } from './BroadcastAnnouncement';

const { loadModulePage, toastError } = vi.hoisted(() => ({
  loadModulePage: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('../api/modules', () => ({ loadModulePage }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));

const userId = 'recipient-1';
const baselineTime = '2026-12-04T10:00:00.000Z';

function message(id: string, sentAt: string, recipient = userId, sender = 'creator-1'): ModuleRecord {
  return {
    id,
    values: {
      broadcast: true,
      senderId: sender,
      recipientId: recipient,
      sender: 'Creator Clark',
      senderEmail: 'clarkhilario.bread@gmail.com',
      sentAt,
      body: `Announcement ${id}`,
    },
  };
}

function messagesPage(rows: ModuleRecord[]): ModulePageData {
  return {
    key: 'MESSAGES',
    title: 'Messages',
    description: '',
    metrics: [],
    columns: [],
    fields: [],
    rows,
    canCreate: false,
    canEdit: false,
    canDelete: false,
    primaryActionLabel: '',
    submitLabel: '',
    createAction: 'send',
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(baselineTime));
  loadModulePage.mockReset();
  toastError.mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('BroadcastAnnouncement', () => {
  it('ignores old broadcasts on startup and shows each new recipient broadcast for ten seconds', async () => {
    const oldBroadcast = message('old', '2026-12-04T09:00:00.000Z');
    const newBroadcast = message('new', '2026-12-04T10:00:01.000Z');
    loadModulePage
      .mockResolvedValueOnce(messagesPage([oldBroadcast]))
      .mockResolvedValue(messagesPage([oldBroadcast, newBroadcast]));

    render(<BroadcastAnnouncement userId={userId} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.getByRole('dialog', { name: 'Creator Clark says…' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Announcement new');

    await act(async () => { await vi.advanceTimersByTimeAsync(9_999); });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lets the recipient dismiss a broadcast immediately and does not show it again', async () => {
    const broadcast = message('one', '2026-12-04T10:00:01.000Z');
    loadModulePage
      .mockResolvedValueOnce(messagesPage([]))
      .mockResolvedValue(messagesPage([broadcast]));

    render(<BroadcastAnnouncement userId={userId} />);
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss announcement' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not display broadcasts addressed to a different recipient', async () => {
    loadModulePage.mockResolvedValue(messagesPage([
      message('other-recipient', '2026-12-04T10:00:01.000Z', 'recipient-2'),
    ]));

    render(<BroadcastAnnouncement userId={userId} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a broadcast sent to the Creator themself with their profile avatar', async () => {
    loadModulePage.mockResolvedValue(messagesPage([
      message('self-copy', '2026-12-04T10:00:01.000Z', userId, userId),
    ]));

    render(<BroadcastAnnouncement userId={userId} />);
    await act(async () => { await Promise.resolve(); });

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Creator Clark profile' }).querySelector('img'))
      .toHaveAttribute('src', '/assets/breducklogo.png');
  });
});
