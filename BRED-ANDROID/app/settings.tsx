import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { ActionButton, Card, ChoiceField, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';
import { useThemePreference } from '../src/ui/ThemePreferenceProvider';

const themeOptions = [
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' },
];

export default function SettingsScreen() {
  const colors = useAppTheme();
  const { updatePassword } = useAuth();
  const { preference, error: themeError, setPreference } = useThemePreference();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  async function changePassword() {
    if (password.length < 6) {
      setPasswordError('Use a password with at least 6 characters.');
      setPasswordSuccess(null);
      return;
    }
    if (password !== confirmation) {
      setPasswordError('The passwords do not match.');
      setPasswordSuccess(null);
      return;
    }
    setSaving(true);
    setPasswordError(null);
    setPasswordSuccess(null);
    try {
      await updatePassword(password);
      setPassword('');
      setConfirmation('');
      setPasswordSuccess('Password changed.');
    } catch (reason) {
      setPasswordError(reason instanceof Error ? reason.message : 'Password could not be changed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>More</Text>
        </Pressable>
        <PageHeading title="Settings" subtitle="Manage your app appearance and account password." />
        <Card>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Appearance</Text>
          <Text style={[styles.description, { color: colors.muted }]}>Choose how BRED looks on this device.</Text>
          <ChoiceField
            label="Theme"
            value={preference}
            options={themeOptions}
            onChange={(value) => {
              if (value === 'system' || value === 'light' || value === 'dark') void setPreference(value);
            }}
          />
          {themeError ? <Notice message={themeError} error /> : null}
        </Card>
        <Card>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Change password</Text>
          <Text style={[styles.description, { color: colors.muted }]}>
            Set a new password for your BRED account.
          </Text>
          <Field
            label="New password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
          />
          <Field
            label="Repeat new password"
            value={confirmation}
            onChangeText={setConfirmation}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={() => { void changePassword(); }}
          />
          {passwordError ? <Notice message={passwordError} error /> : null}
          {passwordSuccess ? <Notice message={passwordSuccess} /> : null}
          <ActionButton title="Change password" onPress={() => { void changePassword(); }} loading={saving} />
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 16, paddingBottom: 32 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  description: { fontSize: 14, lineHeight: 20 },
});
