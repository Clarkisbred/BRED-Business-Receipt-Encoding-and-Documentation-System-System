import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { ActionButton, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAuth } from '../src/auth/AuthProvider';
import { useAppTheme } from '../src/ui/theme';
import { supabase } from '../src/lib/supabase';

type ResetMode = 'request' | 'sent' | 'change' | 'updated';

export default function ResetPasswordScreen() {
  const colors = useAppTheme();
  const { requestPasswordReset, updatePassword } = useAuth();
  const params = useLocalSearchParams<{ code?: string }>();
  const code = typeof params.code === 'string' ? params.code : '';
  const [mode, setMode] = useState<ResetMode>('request');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code || !supabase) return;
    let active = true;
    async function exchangeRecoveryCode(client: NonNullable<typeof supabase>, authCode: string) {
      setSubmitting(true);
      setError(null);
      try {
        const { error: exchangeError } = await client.auth.exchangeCodeForSession(authCode);
        if (exchangeError) throw exchangeError;
        if (active) setMode('change');
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'The recovery link is invalid or expired.');
      } finally {
        if (active) setSubmitting(false);
      }
    }
    void exchangeRecoveryCode(supabase, code);
    return () => { active = false; };
  }, [code]);

  async function sendResetLink() {
    if (!email.trim()) {
      setError('Enter your account email address.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await requestPasswordReset(email, Linking.createURL('reset-password'));
      setMode('sent');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'A recovery email could not be sent.');
    } finally {
      setSubmitting(false);
    }
  }

  async function saveNewPassword() {
    if (password.length < 8 || !/[a-z]/i.test(password) || !/\d/.test(password)) {
      setError('Use at least 8 characters, including a letter and a number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await updatePassword(password);
      setMode('updated');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Your password could not be updated.');
    } finally {
      setSubmitting(false);
    }
  }

  const title = mode === 'change' ? 'Choose a new password' : mode === 'updated' ? 'Password updated' : 'Reset password';
  return (
    <Screen>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
            <Text style={[styles.backText, { color: colors.accent }]}>‹ Sign in</Text>
          </Pressable>
          <PageHeading
            title={title}
            subtitle={mode === 'change'
              ? 'Choose a secure password for your BRED account.'
              : 'Recover access to the account you use on your PC.'}
          />
          {error ? <Notice message={error} error /> : null}
          {mode === 'request' ? (
            <View style={styles.form}>
              <Field
                label="Email address"
                value={email}
                onChangeText={setEmail}
                placeholder="name@company.com"
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="emailAddress"
              />
              <ActionButton title="Email recovery link" onPress={() => { void sendResetLink(); }} loading={submitting} />
            </View>
          ) : null}
          {mode === 'sent' ? (
            <View style={styles.form}>
              <Notice message={`If an account exists for ${email.trim()}, a password recovery link has been sent.`} />
              <ActionButton title="Back to sign in" onPress={() => router.replace('/sign-in')} secondary />
            </View>
          ) : null}
          {mode === 'change' ? (
            <View style={styles.form}>
              <Field
                label="New password"
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                autoComplete="new-password"
                secureTextEntry
                textContentType="newPassword"
              />
              <Field
                label="Confirm new password"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                autoCapitalize="none"
                autoComplete="new-password"
                secureTextEntry
                textContentType="newPassword"
              />
              <ActionButton title="Update password" onPress={() => { void saveNewPassword(); }} loading={submitting} />
            </View>
          ) : null}
          {mode === 'updated' ? (
            <ActionButton title="Continue to BRED" onPress={() => router.replace('/(tabs)')} />
          ) : null}
          {submitting && mode === 'request' && code ? (
            <Text style={[styles.help, { color: colors.muted }]}>Verifying recovery link…</Text>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 26, paddingVertical: 28, gap: 18 },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { fontSize: 16, fontWeight: '600' },
  form: { gap: 18 },
  help: { textAlign: 'center', fontSize: 14 },
});
