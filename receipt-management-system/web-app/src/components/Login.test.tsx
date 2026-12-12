import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { desktopRequest } from '../api/desktop';
import { useAuth } from '../auth/AuthProvider';
import { Login } from './Login';

vi.mock('../api/desktop', () => ({
  desktopBridgeError: () => null,
  desktopRequest: vi.fn(),
}));
vi.mock('../auth/AuthProvider', () => ({ useAuth: vi.fn() }));
vi.mock('./LoginBackground3D', () => ({ LoginBackground3D: () => null }));

describe('React sign-in screen', () => {
  const signIn = vi.fn<(_: string, __: string) => Promise<void>>();

  afterEach(cleanup);

  beforeEach(() => {
    signIn.mockReset();
    vi.mocked(desktopRequest).mockReset();
    window.bredDesktop = {
      getBootstrap: async () => ({ origin: 'http://127.0.0.1:43210', token: 'a'.repeat(43) }),
    };
    vi.mocked(useAuth).mockReturnValue({
      status: 'signed-out',
      profile: null,
      message: null,
      configurationError: null,
      signIn,
      signOut: vi.fn(),
      updateAccountName: vi.fn().mockResolvedValue(undefined),
      clearMessage: vi.fn(),
    });
  });

  it('keeps the Swing sign-in identity and provides an accessible password reveal', () => {
    render(<Login />);

    expect(screen.getByText('ORGANIZE. TRACK. REPORT.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Receipts,made clear.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sign In' })).toBeInTheDocument();

    const password = screen.getByLabelText('Password');
    fireEvent.change(password, { target: { value: 'sample-password' } });
    expect(password).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
  });

  it('submits the credentials through the React auth provider', async () => {
    signIn.mockResolvedValue(undefined);
    render(<Login />);

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'user@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'example-password' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Sign In' }).closest('form')!);

    await waitFor(() => expect(signIn).toHaveBeenCalledWith('user@example.test', 'example-password'));
  });

  it('prefills the reset dialog with the login email and requests a password reset link', async () => {
    vi.mocked(desktopRequest).mockResolvedValue(undefined);
    render(<Login />);

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'user@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Forgot Password?' }));

    const resetEmail = screen.getByRole('dialog').querySelector<HTMLInputElement>('#reset-email');
    expect(resetEmail).toHaveValue('user@example.test');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    await waitFor(() => expect(desktopRequest).toHaveBeenCalledWith('/api/v1/password-reset', {
      method: 'POST',
      body: { email: 'user@example.test' },
    }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'If an account exists for user@example.test, a password reset link will be sent to that address.',
    );
  });

  it('keeps the reset dialog open and explains recovery failures', async () => {
    vi.mocked(desktopRequest).mockRejectedValue(new Error('Password recovery email is only available for Cloud Database accounts.'));
    render(<Login />);

    fireEvent.click(screen.getByRole('button', { name: 'Forgot Password?' }));
    fireEvent.change(screen.getByRole('dialog').querySelector<HTMLInputElement>('#reset-email')!, {
      target: { value: 'local@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Password recovery email is only available for Cloud Database accounts.',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('uses the themed company picker to choose an available company', async () => {
    vi.mocked(desktopRequest).mockImplementation(async <T,>() => [
      { id: 'company-1', name: 'Bred University' },
    ] as T);
    render(<Login />);

    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
    const company = await screen.findByRole('combobox', { name: 'Company to join' });
    expect(company).toHaveAttribute('placeholder', 'Choose a company');

    fireEvent.click(screen.getByRole('button', { name: 'Show options' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Bred University' }));

    expect(company).toHaveValue('Bred University');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
