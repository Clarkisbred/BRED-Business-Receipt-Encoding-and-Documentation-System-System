import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Link, Redirect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ActionButton, Field, Notice, Screen } from '../src/ui/components';
import { useAuth } from '../src/auth/AuthProvider';
import { useAppTheme } from '../src/ui/theme';

export default function SignInScreen() {
  const { status, profile, message, configurationError, signIn, clearMessage } = useAuth();
  const colors = useAppTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status === 'loading') return <Screen><View style={styles.center}><Text style={{ color: colors.muted }}>Connecting…</Text></View></Screen>;
  if (profile) return <Redirect href="/(tabs)" />;

  async function submit() {
    setError(null);
    clearMessage();
    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sign-in failed. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.brandMark, { backgroundColor: colors.accent }]}>
            <Text style={styles.brandText}>B</Text>
          </View>
          <Text style={[styles.eyebrow, { color: colors.accent }]}>BRED · BUSINESS RECEIPTS</Text>
          <Text style={[styles.title, { color: colors.text }]}>Receipts, made clear.</Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}>
            Sign in with the same account you use on your PC.
          </Text>

          <View style={styles.form}>
            {configurationError ? <Notice message={configurationError} error /> : null}
            {error || message ? <Notice message={error ?? message ?? ''} error /> : null}
            <Field
              label="Email address"
              labelIcon={<Ionicons name="mail-outline" size={16} color={colors.muted} />}
              value={email}
              onChangeText={setEmail}
              placeholder="name@company.com"
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              returnKeyType="next"
            />
            <Field
              label="Password"
              labelIcon={<Ionicons name="lock-closed-outline" size={16} color={colors.muted} />}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter your password"
              autoCapitalize="none"
              autoComplete="password"
              secureTextEntry
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
            />
            <ActionButton
              title="Sign in"
              onPress={() => void submit()}
              loading={submitting}
              disabled={!email.trim() || !password || Boolean(configurationError)}
            />
            <Link href="/reset-password" asChild>
              <Pressable accessibilityRole="button" style={styles.resetLink}>
                <Ionicons name="key-outline" size={16} color={colors.accent} />
                <Text style={{ color: colors.accent }}>Forgot password?</Text>
              </Pressable>
            </Link>
          </View>
          <Text style={[styles.footnote, { color: colors.muted }]}>
            Your company records stay protected by the same access controls as the desktop app.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 26, paddingVertical: 28 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  brandMark: { width: 52, height: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginBottom: 22 },
  brandText: { color: '#FFFFFF', fontSize: 29, fontWeight: '800' },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, marginBottom: 10 },
  title: { fontSize: 32, fontWeight: '700', lineHeight: 39 },
  subtitle: { fontSize: 16, lineHeight: 23, marginTop: 8, marginBottom: 30 },
  form: { gap: 18 },
  resetLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  footnote: { marginTop: 24, textAlign: 'center', fontSize: 13, lineHeight: 19 },
});
