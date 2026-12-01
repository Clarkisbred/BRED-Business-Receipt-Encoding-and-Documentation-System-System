import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Appearance } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export type ThemePreference = 'system' | 'light' | 'dark';

interface ThemePreferenceContextValue {
  preference: ThemePreference;
  error: string | null;
  setPreference: (preference: ThemePreference) => Promise<void>;
}

const ThemePreferenceContext = createContext<ThemePreferenceContextValue | null>(null);
const STORAGE_KEY = 'bred.theme-preference';

function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

function applyPreference(preference: ThemePreference) {
  Appearance.setColorScheme(preference === 'system' ? 'auto' : preference);
}

export function ThemePreferenceProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadPreference() {
      try {
        const saved = await SecureStore.getItemAsync(STORAGE_KEY);
        if (!active || !isThemePreference(saved)) return;
        setPreferenceState(saved);
        applyPreference(saved);
      } catch (reason) {
        if (active) {
          setError(reason instanceof Error
            ? `Theme preference could not be loaded: ${reason.message}`
            : 'Theme preference could not be loaded.');
        }
      }
    }
    void loadPreference();
    return () => { active = false; };
  }, []);

  const setPreference = useCallback(async (next: ThemePreference) => {
    setPreferenceState(next);
    applyPreference(next);
    setError(null);
    try {
      await SecureStore.setItemAsync(STORAGE_KEY, next);
    } catch (reason) {
      setError(reason instanceof Error
        ? `Theme changed for this session but could not be saved: ${reason.message}`
        : 'Theme changed for this session but could not be saved.');
    }
  }, []);

  const value = useMemo(() => ({ preference, error, setPreference }), [preference, error, setPreference]);
  return <ThemePreferenceContext.Provider value={value}>{children}</ThemePreferenceContext.Provider>;
}

export function useThemePreference(): ThemePreferenceContextValue {
  const value = useContext(ThemePreferenceContext);
  if (!value) throw new Error('useThemePreference must be used inside ThemePreferenceProvider.');
  return value;
}
