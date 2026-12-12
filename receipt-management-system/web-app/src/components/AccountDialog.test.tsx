import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountDialog } from './AccountDialog';
import type { UserProfile } from '../types';

const profile: UserProfile = {
  id: 'user-1',
  fullName: 'Clark Hilario',
  email: 'clark@example.test',
  role: 'creator',
  companyName: '',
};

describe('AccountDialog', () => {
  afterEach(() => cleanup());

  it('shows account details and confirms an edited name', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(<AccountDialog profile={profile} onClose={vi.fn()} onConfirm={onConfirm} />);

    expect(screen.getByText('clark@example.test')).toBeInTheDocument();
    expect(screen.getByText('All companies')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Full name' }), {
      target: { value: 'Clark H.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm changes' }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith('Clark H.'));
  });

  it('shows a save error and keeps the dialog open when confirmation fails', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('Could not save your account name.'));
    render(<AccountDialog profile={profile} onClose={vi.fn()} onConfirm={onConfirm} />);

    fireEvent.change(screen.getByRole('textbox', { name: 'Full name' }), {
      target: { value: 'Updated Name' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save your account name.');
    expect(screen.getByRole('dialog', { name: 'Account details' })).toBeInTheDocument();
  });
});
