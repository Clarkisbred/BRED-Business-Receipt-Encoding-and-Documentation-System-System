import { useState, type FormEvent } from 'react';
import { Check, X } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import type { UserProfile } from '../types';

interface AccountDialogProps {
  profile: UserProfile;
  onClose: () => void;
  onConfirm: (fullName: string) => Promise<void>;
}

function roleLabel(role: UserProfile['role']): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export function AccountDialog({ profile, onClose, onConfirm }: AccountDialogProps) {
  const [fullName, setFullName] = useState(profile.fullName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const companyName = profile.companyName || (profile.role === 'creator' ? 'All companies' : 'No company assigned');
  const nameChanged = fullName.trim() !== profile.fullName;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedName = fullName.trim();
    if (!normalizedName) {
      setError('Enter your full name.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onConfirm(normalizedName);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Your account name could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  function close() {
    if (!saving) onClose();
  }

  return (
    <ModalDialog
      labelledBy="account-dialog-title"
      className="account-dialog-container"
      onClose={close}
    >
      <section className="panel account-dialog" aria-labelledby="account-dialog-title">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">ACCOUNT</p>
            <h3 id="account-dialog-title">Account details</h3>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close account details"
            onClick={close}
            disabled={saving}
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>
        <form className="module-form account-form" onSubmit={(event) => void submit(event)}>
          <label className="module-field">
            <span>Full name</span>
            <input
              autoComplete="name"
              maxLength={200}
              required
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              disabled={saving}
            />
          </label>
          <dl className="account-details">
            <div>
              <dt>Email</dt>
              <dd>{profile.email}</dd>
            </div>
            <div>
              <dt>Role</dt>
              <dd>{roleLabel(profile.role)}</dd>
            </div>
            <div>
              <dt>Company</dt>
              <dd>{companyName}</dd>
            </div>
          </dl>
          {error && <p className="form-message" role="alert">{error}</p>}
          <div className="module-form-actions account-form-actions">
            <button className="button button-secondary" type="button" onClick={close} disabled={saving}>
              Cancel
            </button>
            <button className="button button-primary" type="submit" disabled={saving || !nameChanged}>
              <Check aria-hidden="true" size={16} /> {saving ? 'Saving…' : 'Confirm changes'}
            </button>
          </div>
        </form>
      </section>
    </ModalDialog>
  );
}
