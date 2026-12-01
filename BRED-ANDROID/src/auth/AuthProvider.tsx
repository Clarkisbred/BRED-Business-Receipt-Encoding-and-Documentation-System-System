import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { UserProfile } from '../types/database';

type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

interface AuthContextValue {
  status: AuthStatus;
  profile: UserProfile | null;
  message: string | null;
  configurationError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string, redirectTo: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  clearMessage: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

class AccountAccessError extends Error {}

async function loadProfile(userId: string): Promise<UserProfile> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const { data: account, error } = await supabase
    .from('profiles')
    .select('id,full_name,email,role,company_id,account_status,is_active')
    .eq('id', userId)
    .single();
  if (error) throw error;

  if (account.account_status !== 'APPROVED') {
    throw new AccountAccessError(account.account_status === 'REJECTED'
      ? 'This account application was declined. Contact your company administrator.'
      : 'Your account is waiting for approval from a company administrator.');
  }
  if (!account.is_active) {
    throw new AccountAccessError('This account is inactive. Contact your company administrator.');
  }

  const { data: company, error: companyError } = await supabase
    .from('companies')
    .select('name')
    .eq('id', account.company_id)
    .single();
  if (companyError) throw companyError;

  return {
    id: account.id,
    fullName: account.full_name,
    email: account.email,
    role: account.role,
    companyId: account.company_id,
    companyName: company.name,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(isSupabaseConfigured ? 'loading' : 'signed-out');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const requestId = useRef(0);
  const deniedMessage = useRef<string | null>(null);

  const acceptSession = useCallback(async (session: Session) => {
    const request = ++requestId.current;
    setStatus('loading');
    try {
      const nextProfile = await loadProfile(session.user.id);
      if (request !== requestId.current) return;
      deniedMessage.current = null;
      setProfile(nextProfile);
      setMessage(null);
      setStatus('signed-in');
    } catch (error) {
      if (request !== requestId.current) return;
      setProfile(null);
      const explanation = error instanceof Error ? error.message : 'Account details could not be loaded.';
      setMessage(explanation);
      setStatus('signed-out');
      if (error instanceof AccountAccessError) {
        deniedMessage.current = explanation;
        if (supabase) await supabase.auth.signOut();
      }
    }
  }, []);

  useEffect(() => {
    if (!supabase) return;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session) {
        requestId.current += 1;
        setProfile(null);
        setStatus('signed-out');
        if (!deniedMessage.current) setMessage(null);
        return;
      }

      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY') {
        setTimeout(() => { void acceptSession(session); }, 0);
      }
    });

    return () => {
      requestId.current += 1;
      subscription.unsubscribe();
    };
  }, [acceptSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Add the Supabase URL and public key to BRED-ANDROID/.env, then restart Expo.');
    deniedMessage.current = null;
    setMessage(null);
    setStatus('loading');
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setStatus('signed-out');
      setMessage(error.message);
      throw error;
    }
    if (data.session) await acceptSession(data.session);
  }, [acceptSession]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    setStatus('loading');
    const { error } = await supabase.auth.signOut();
    if (error) {
      setStatus(profile ? 'signed-in' : 'signed-out');
      setMessage(error.message);
      throw error;
    }
    setProfile(null);
    setMessage(null);
    deniedMessage.current = null;
    setStatus('signed-out');
  }, [profile]);

  const requestPasswordReset = useCallback(async (email: string, redirectTo: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
  }, []);

  const clearMessage = useCallback(() => setMessage(null), []);
  const value = useMemo(() => ({
    status,
    profile,
    message,
    configurationError: isSupabaseConfigured
      ? null
      : 'Configure the Supabase URL and public anon key in BRED-ANDROID/.env to connect this app.',
    signIn,
    signOut,
    requestPasswordReset,
    updatePassword,
    clearMessage,
  }), [status, profile, message, signIn, signOut, requestPasswordReset, updatePassword, clearMessage]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
