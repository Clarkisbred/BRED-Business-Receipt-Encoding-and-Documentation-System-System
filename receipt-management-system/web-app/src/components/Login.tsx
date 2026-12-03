import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  Moon,
  Sun,
  UserRound,
} from 'lucide-react';
import { desktopBridgeError, desktopRequest } from '../api/desktop';
import { useAuth } from '../auth/AuthProvider';
import { LoginBackground3D } from './LoginBackground3D';
import { ModalDialog } from './ModalDialog';
import { ModuleSelect } from './ModuleSelect';

interface CompanyOption {
  id: string;
  name: string;
}

type RegistrationRole = 'encoder' | 'admin';
type LoginMode = 'signin' | 'register';

const featureRows = [
  ['01', 'Capture', 'Keep receipts and attachments together'],
  ['02', 'Organize', 'Track suppliers and project spending'],
  ['03', 'Review', 'See totals, VAT, and financial reports'],
];

export function Login() {
  const { signIn, message, configurationError, clearMessage, status } = useAuth();
  const [mode, setMode] = useState<LoginMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetMessage, setResetMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [registrationRole, setRegistrationRole] = useState<RegistrationRole>('encoder');
  const [fullName, setFullName] = useState('');
  const [company, setCompany] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [companiesLoading, setCompaniesLoading] = useState(false);
  const [registrationMessage, setRegistrationMessage] = useState<string | null>(null);
  const [themeMessage, setThemeMessage] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'register' || registrationRole !== 'encoder' || configurationError) return;
    let active = true;
    setCompaniesLoading(true);
    void desktopRequest<CompanyOption[]>('/api/v1/registration/companies').then(
      (available) => {
        if (active) setCompanies(available);
      },
      (error: unknown) => {
        if (active) setRegistrationMessage(error instanceof Error ? error.message : 'Could not load companies.');
      },
    ).finally(() => {
      if (active) setCompaniesLoading(false);
    });
    return () => { active = false; };
  }, [configurationError, mode, registrationRole]);

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearMessage();
    setRegistrationMessage(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResetMessage(null);
    setResetSubmitting(true);
    const normalizedEmail = resetEmail.trim();
    try {
      await desktopRequest<void>('/api/v1/password-reset', {
        method: 'POST',
        body: { email: normalizedEmail },
      });
      setResetMessage({
        type: 'success',
        text: `If an account exists for ${normalizedEmail}, a password reset link will be sent to that address.`,
      });
    } catch (error) {
      setResetMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not request a password reset. Please try again.',
      });
    } finally {
      setResetSubmitting(false);
    }
  }

  async function handleRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearMessage();
    setRegistrationMessage(null);
    if (password.length < 8 || !/[a-z]/i.test(password) || !/\d/.test(password)) {
      setRegistrationMessage('Password must be at least 8 characters and contain a letter and a number.');
      return;
    }
    if (password !== confirmPassword) {
      setRegistrationMessage('The passwords do not match.');
      return;
    }

    const selectedCompany = companies.find((entry) => entry.name.toLowerCase() === company.trim().toLowerCase());
    if (registrationRole === 'encoder' && !selectedCompany) {
      setRegistrationMessage('Choose a company from the available list.');
      return;
    }

    setSubmitting(true);
    try {
      await desktopRequest<void>('/api/v1/registration', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          email: email.trim(),
          role: registrationRole,
          companyId: selectedCompany?.id,
          companyName: registrationRole === 'admin' ? company.trim() : undefined,
          password,
        },
      });
      setMode('signin');
      setPassword('');
      setConfirmPassword('');
      setRegistrationMessage(
        registrationRole === 'admin'
          ? 'Your company and administrator account are ready. You can now sign in.'
          : 'Your application was submitted. An administrator must approve your account.',
      );
    } catch (error) {
      setRegistrationMessage(error instanceof Error ? error.message : 'Registration could not be submitted.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleThemeToggle() {
    setThemeMessage(null);
    try {
      await desktopRequest<void>('/api/v1/theme', { method: 'POST' });
    } catch (error) {
      setThemeMessage(error instanceof Error ? error.message : 'Theme could not be changed.');
    }
  }

  const busy = submitting || status === 'initializing';
  const bridgeUnavailable = Boolean(desktopBridgeError());
  const formMessage = registrationMessage ?? (message === configurationError ? null : message);

  return (
    <main className="login-page">
      <LoginBackground3D />
      <section className="login-card" aria-label="BRED account access">
        <aside className="login-brand-panel">
          <div className="login-brand-mark">BRED</div>
          <p className="login-brand-description">Business Receipt Encoding and Documentation System</p>
          <p className="login-brand-eyebrow">ORGANIZE. TRACK. REPORT.</p>
          <h1>Receipts,<br />made clear.</h1>
          <p className="login-brand-copy">
            Capture purchases, track suppliers, and follow project spending in one place.
          </p>
          <ul className="login-feature-list">
            {featureRows.map(([number, title, detail]) => (
              <li key={number}>
                <span className="login-feature-number">{number}</span>
                <span>
                  <strong>{title}</strong>
                  <small>{detail}</small>
                </span>
              </li>
            ))}
          </ul>
          <span className="login-version">BRED · Desktop workspace</span>
        </aside>

        <div className="login-form-panel">
          <div className="login-form-toolbar">
            {mode === 'register' ? (
              <button
                className="login-back-button"
                type="button"
                onClick={() => {
                  setMode('signin');
                  setRegistrationMessage(null);
                }}
              >
                <ArrowLeft aria-hidden="true" size={16} />
                Back to sign in
              </button>
            ) : <span aria-hidden="true" />}
            <button
              className="login-theme-button"
              type="button"
              onClick={() => void handleThemeToggle()}
              aria-label="Toggle light and dark theme"
            >
              <Sun aria-hidden="true" size={17} />
              <Moon aria-hidden="true" size={17} />
              <span>Theme</span>
            </button>
          </div>

          {configurationError && (
            <div className="login-notice" role="status">
              <strong>Connect to the BRED desktop service</strong>
              <p>{configurationError}</p>
            </div>
          )}

          {mode === 'signin' ? (
            <>
              <header className="login-form-heading">
                <h2>Sign In</h2>
                <p>Enter your account credentials</p>
              </header>
              {formMessage && <p className="login-feedback" role="alert">{formMessage}</p>}
              {themeMessage && <p className="login-feedback" role="status">{themeMessage}</p>}
              <form className="login-form" onSubmit={(event) => void handleSignIn(event)}>
                <label htmlFor="login-email">Email address</label>
                <span className="login-input-wrap">
                  <Mail aria-hidden="true" size={18} />
                  <input
                    autoComplete="username"
                    id="login-email"
                    name="email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </span>

                <label htmlFor="login-password">Password</label>
                <span className="login-input-wrap">
                  <LockKeyhole aria-hidden="true" size={18} />
                  <input
                    autoComplete="current-password"
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <button
                    className="login-password-toggle"
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword
                      ? <EyeOff aria-hidden="true" size={18} />
                      : <Eye aria-hidden="true" size={18} />}
                  </button>
                </span>

                <div className="login-password-help">
                  <button
                    className="login-forgot-link"
                    type="button"
                    disabled={busy || bridgeUnavailable}
                    onClick={() => {
                      setResetEmail(email.trim());
                      setResetMessage(null);
                      setResetDialogOpen(true);
                    }}
                  >
                    Forgot Password?
                  </button>
                </div>

                <div className="login-actions">
                  <button
                    className="login-secondary-button"
                    type="button"
                    disabled={busy || bridgeUnavailable}
                    onClick={() => {
                      clearMessage();
                      setRegistrationMessage(null);
                      setMode('register');
                    }}
                  >
                    Create Account
                  </button>
                  <button
                    className="login-primary-button"
                    type="submit"
                    disabled={busy || bridgeUnavailable}
                  >
                    <LockKeyhole aria-hidden="true" size={17} />
                    {busy ? 'Signing In…' : 'Sign In'}
                  </button>
                </div>
              </form>
              <p className="login-footnote">
                Pending, rejected, and inactive accounts cannot access BRED data.
              </p>
            </>
          ) : (
            <>
              <header className="login-form-heading login-register-heading">
                <p className="login-register-eyebrow">BRED ACCOUNT</p>
                <h2>Apply to join</h2>
                <p>Choose your company and submit a registration request.</p>
              </header>
              {formMessage && <p className="login-feedback" role="alert">{formMessage}</p>}
              <form className="login-form login-register-form" onSubmit={(event) => void handleRegistration(event)}>
                <fieldset className="login-role-field">
                  <legend>Register as</legend>
                  <label>
                    <input
                      type="radio"
                      name="registration-role"
                      value="encoder"
                      checked={registrationRole === 'encoder'}
                      onChange={() => {
                        setRegistrationRole('encoder');
                        setCompany('');
                      }}
                    />
                    Encoder
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="registration-role"
                      value="admin"
                      checked={registrationRole === 'admin'}
                      onChange={() => {
                        setRegistrationRole('admin');
                        setCompany('');
                      }}
                    />
                    Admin
                  </label>
                </fieldset>

                <label htmlFor="register-name">Full name</label>
                <span className="login-input-wrap">
                  <UserRound aria-hidden="true" size={18} />
                  <input
                    autoComplete="name"
                    id="register-name"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    placeholder="Your first and last name"
                    required
                  />
                </span>

                <label htmlFor="register-email">Email address</label>
                <span className="login-input-wrap">
                  <Mail aria-hidden="true" size={18} />
                  <input
                    autoComplete="email"
                    id="register-email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </span>

                <label htmlFor="register-company">
                  {registrationRole === 'admin' ? 'Company to create' : 'Company to join'}
                </label>
                {registrationRole === 'encoder' ? (
                  <span className="login-input-wrap login-company-select-wrap">
                    <Building2 aria-hidden="true" size={18} />
                    <ModuleSelect
                      id="register-company"
                      value={company}
                      placeholder="Choose a company"
                      onChange={(event) => setCompany(event.target.value)}
                      required
                      disabled={companiesLoading}
                    >
                      {companies.map((option) => (
                        <option key={option.id} value={option.name}>{option.name}</option>
                      ))}
                    </ModuleSelect>
                  </span>
                ) : (
                  <span className="login-input-wrap">
                    <Building2 aria-hidden="true" size={18} />
                    <input
                      autoComplete="organization"
                      id="register-company"
                      value={company}
                      onChange={(event) => setCompany(event.target.value)}
                      placeholder="Enter a new company name"
                      required
                    />
                  </span>
                )}
                {registrationRole === 'encoder' && (
                  <p className="login-field-hint">
                    {companiesLoading
                      ? 'Loading available companies…'
                      : companies.length
                        ? `${companies.length} company option(s) available`
                        : 'No companies are currently accepting applications.'}
                  </p>
                )}

                <label htmlFor="register-password">Password</label>
                <span className="login-input-wrap">
                  <LockKeyhole aria-hidden="true" size={18} />
                  <input
                    autoComplete="new-password"
                    id="register-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <button
                    className="login-password-toggle"
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword
                      ? <EyeOff aria-hidden="true" size={18} />
                      : <Eye aria-hidden="true" size={18} />}
                  </button>
                </span>
                <p className="login-field-hint">At least 8 characters, including a letter and a number</p>

                <label htmlFor="register-confirm">Confirm password</label>
                <span className="login-input-wrap">
                  <LockKeyhole aria-hidden="true" size={18} />
                  <input
                    autoComplete="new-password"
                    id="register-confirm"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    required
                  />
                </span>

                <p className="login-registration-note">
                  Encoder accounts need approval. Admin accounts create a company and are ready immediately.
                </p>
                <div className="login-actions">
                  <button
                    className="login-secondary-button"
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setMode('signin');
                      setRegistrationMessage(null);
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    className="login-primary-button"
                    type="submit"
                    disabled={submitting || bridgeUnavailable
                      || (registrationRole === 'encoder' && (companiesLoading || companies.length === 0))}
                  >
                    {submitting
                      ? 'Submitting…'
                      : registrationRole === 'admin' ? 'Create company account' : 'Submit application'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </section>
      {resetDialogOpen && (
        <ModalDialog
          labelledBy="login-reset-title"
          className="login-forgot-dialog"
          onClose={() => setResetDialogOpen(false)}
        >
          <h2 className="login-forgot-title" id="login-reset-title">Reset your password</h2>
          <p className="login-forgot-copy">
            We’ll send a secure reset link to this email if it belongs to a BRED account.
          </p>
          <form className="login-forgot-form" onSubmit={(event) => void handlePasswordReset(event)}>
            <label htmlFor="reset-email">Email address</label>
            <span className="login-input-wrap">
              <Mail aria-hidden="true" size={18} />
              <input
                autoComplete="email"
                id="reset-email"
                name="reset-email"
                type="email"
                value={resetEmail}
                onChange={(event) => setResetEmail(event.target.value)}
                maxLength={254}
                required
              />
            </span>
            {resetMessage && (
              <p
                className={`login-reset-feedback login-reset-feedback-${resetMessage.type}`}
                role={resetMessage.type === 'error' ? 'alert' : 'status'}
              >
                {resetMessage.text}
              </p>
            )}
            <div className="login-actions login-forgot-actions">
              <button
                className="login-secondary-button"
                type="button"
                onClick={() => setResetDialogOpen(false)}
              >
                Cancel
              </button>
              <button className="login-primary-button" type="submit" disabled={resetSubmitting}>
                {resetSubmitting ? 'Sending…' : 'Send reset link'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}
    </main>
  );
}
