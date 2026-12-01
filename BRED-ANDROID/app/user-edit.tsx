import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { functionFailure } from '../src/lib/edgeFunctions';
import { supabase } from '../src/lib/supabase';
import type { AppRole, ProfileRow } from '../src/types/database';
import { ActionButton, ChoiceField, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

const ordinaryRoles: { label: string; value: AppRole }[] = [
  { label: 'Company admin', value: 'admin' },
  { label: 'Encoder', value: 'encoder' },
];
const allRoles: { label: string; value: AppRole }[] = [
  ...ordinaryRoles,
  { label: 'Creator', value: 'creator' },
];
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function UserEditScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : undefined;
  const isCreator = profile?.role === 'creator';
  const canManage = isCreator || profile?.role === 'admin';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AppRole>('encoder');
  const [active, setActive] = useState(true);
  const [account, setAccount] = useState<ProfileRow | null>(null);
  const [loading, setLoading] = useState(Boolean(id && supabase));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  useEffect(() => {
    const client = supabase;
    if (!client || !id || !canManage) return;
    let current = true;
    async function loadUser(activeClient: NonNullable<typeof supabase>, userId: string) {
      try {
        const { data, error: requestError } = await activeClient
          .from('profiles')
          .select('id,full_name,email,role,company_id,account_status,is_active')
          .eq('id', userId)
          .single();
        if (requestError) throw requestError;
        if (!current) return;
        setAccount(data);
        setName(data.full_name);
        setEmail(data.email);
        setRole(data.role);
        setActive(data.is_active);
      } catch (reason) {
        if (current) setError(reason instanceof Error ? reason.message : 'Account details could not be loaded.');
      } finally {
        if (current) setLoading(false);
      }
    }
    void loadUser(client, id);
    return () => { current = false; };
  }, [canManage, id]);

  const roleOptions = useMemo(() => isCreator ? allRoles : ordinaryRoles, [isCreator]);
  const canEditAccount = isCreator || account?.role !== 'creator';

  async function saveUser() {
    if (!name.trim()) {
      setError('Full name is required.');
      return;
    }
    if (!id && !emailPattern.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (!id && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (role === 'creator' && !isCreator) {
      setError('Only the Creator can assign the Creator role.');
      return;
    }
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (id) {
        const { error: updateError } = await supabase.rpc('admin_update_profile', {
          p_id: id,
          p_full_name: name.trim(),
          p_role: role,
          p_active: active,
        });
        if (updateError) throw updateError;
      } else {
        const { error: createError } = await supabase.functions.invoke('admin-create-user', {
          body: {
            email: email.trim(),
            password,
            full_name: name.trim(),
            role,
          },
        });
        if (createError) throw await functionFailure(createError);
      }
      setPassword('');
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Account could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>Users</Text>
        </Pressable>
        <PageHeading title={id ? 'Edit account' : 'Add user'} subtitle={id ? 'Changes are protected by your account role.' : 'The new user is added to your company.'} />
        {error ? <Notice message={error} error /> : null}
        {!canManage ? (
          <Notice message="An administrator account is required to manage users." error />
        ) : loading ? (
          <Text style={[styles.help, { color: colors.muted }]}>Loading account…</Text>
        ) : !canEditAccount ? (
          <Notice message="Only the Creator can edit a Creator account." error />
        ) : (
          <View style={styles.form}>
            <Field label="Full name" value={name} onChangeText={setName} autoCapitalize="words" />
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              editable={!id}
            />
            {!id ? (
              <Field
                label="Temporary password (minimum 6 characters)"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="new-password"
                autoCapitalize="none"
              />
            ) : null}
            <ChoiceField
              label="Role"
              value={role}
              options={roleOptions}
              onChange={(value) => {
                const match = roleOptions.find((option) => option.value === value);
                if (match) setRole(match.value);
              }}
            />
            {id ? (
              <View style={[styles.switchRow, { borderColor: colors.line }]}>
                <View style={styles.switchCopy}>
                  <Text style={[styles.switchTitle, { color: colors.text }]}>Account active</Text>
                  <Text style={[styles.help, { color: colors.muted }]}>Inactive users cannot sign in.</Text>
                </View>
                <Switch
                  accessibilityLabel="Account active"
                  value={active}
                  onValueChange={setActive}
                  trackColor={{ false: colors.line, true: colors.accentSoft }}
                  thumbColor={active ? colors.accent : colors.muted}
                />
              </View>
            ) : null}
            {account?.account_status === 'PENDING' ? <Notice message="This account is pending approval. Saving edits does not approve it." /> : null}
            <ActionButton title={id ? 'Save account' : 'Create account'} onPress={() => { void saveUser(); }} loading={saving} />
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 16, paddingBottom: 32 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  form: { gap: 16 },
  help: { fontSize: 14, lineHeight: 20 },
  switchRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, paddingVertical: 8 },
  switchCopy: { flex: 1, gap: 3 },
  switchTitle: { fontSize: 15, fontWeight: '600' },
});
