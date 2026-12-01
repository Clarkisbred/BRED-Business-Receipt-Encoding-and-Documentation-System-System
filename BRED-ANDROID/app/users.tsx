import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { functionFailure } from '../src/lib/edgeFunctions';
import { supabase } from '../src/lib/supabase';
import type { ProfileRow } from '../src/types/database';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

type UserStatus = 'Pending' | 'Approved' | 'Inactive' | 'Rejected';
type ManagedUser = ProfileRow & { company_name: string };

function displayStatus(user: ProfileRow): UserStatus {
  if (user.account_status === 'PENDING') return 'Pending';
  if (user.account_status === 'REJECTED') return 'Rejected';
  return user.is_active ? 'Approved' : 'Inactive';
}

function statusColor(status: UserStatus, colors: ReturnType<typeof useAppTheme>): string {
  if (status === 'Pending') return '#B54708';
  if (status === 'Rejected' || status === 'Inactive') return colors.danger;
  return colors.success;
}

async function invokeUserFunction(name: string, body: Record<string, string>) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.functions.invoke(name, { body });
  if (error) throw await functionFailure(error);
}

export default function UsersScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const companyId = profile?.companyId;
  const companyName = profile?.companyName;
  const canManage = profile?.role === 'admin' || profile?.role === 'creator';
  const isCreator = profile?.role === 'creator';
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    const client = supabase;
    if (!client || !canManage) return;
    setLoading(true);
    setError(null);
    try {
      const companyResultPromise = client.from('companies').select('id,name').order('name', { ascending: true }).limit(1000);
      const profileRows: ProfileRow[] = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error: profileError } = await client
          .from('profiles')
          .select('id,full_name,email,role,company_id,account_status,is_active')
          .order('full_name', { ascending: true })
          .order('id', { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (profileError) throw profileError;
        const page = data ?? [];
        profileRows.push(...page);
        if (page.length < pageSize) break;
      }
      const companyResult = await companyResultPromise;
      if (companyResult.error) throw companyResult.error;
      const companyNames = new Map((companyResult.data ?? []).map((company) => [company.id, company.name]));
      if (companyId && !companyNames.has(companyId)) {
        companyNames.set(companyId, companyName ?? 'Company unavailable');
      }
      setUsers(profileRows.map((user) => ({
        ...user,
        company_name: companyNames.get(user.company_id) ?? 'Company unavailable',
      })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Company users could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [canManage, companyId, companyName]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]));

  const visible = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return search ? users.filter((user) =>
      user.full_name.toLocaleLowerCase().includes(search)
      || user.email.toLocaleLowerCase().includes(search)
      || user.company_name.toLocaleLowerCase().includes(search)
      || user.role.toLocaleLowerCase().includes(search)) : users;
  }, [query, users]);

  async function reviewUser(user: ManagedUser, decision: 'APPROVE' | 'REJECT') {
    setBusyId(user.id);
    try {
      await invokeUserFunction('review-account', { account_id: user.id, action: decision });
      await load();
    } catch (reason) {
      Alert.alert('Registration review failed', reason instanceof Error ? reason.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  }

  function confirmReview(user: ManagedUser, decision: 'APPROVE' | 'REJECT') {
    const approve = decision === 'APPROVE';
    Alert.alert(
      approve ? 'Approve registration?' : 'Reject registration?',
      `${user.full_name} (${user.email}) will be ${approve ? 'approved' : 'rejected'} for ${user.company_name}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: approve ? 'Approve' : 'Reject', style: approve ? 'default' : 'destructive', onPress: () => { void reviewUser(user, decision); } },
      ],
    );
  }

  async function toggleActive(user: ManagedUser) {
    if (!supabase) return;
    setBusyId(user.id);
    try {
      const { error: updateError } = await supabase.rpc('admin_update_profile', {
        p_id: user.id,
        p_full_name: user.full_name,
        p_role: user.role,
        p_active: !user.is_active,
      });
      if (updateError) throw updateError;
      await load();
    } catch (reason) {
      Alert.alert('Account status could not be changed', reason instanceof Error ? reason.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  }

  function confirmDelete(user: ManagedUser) {
    Alert.alert(
      'Delete account permanently?',
      `${user.full_name} (${user.email}) will be removed. Existing message text is retained with the sender shown as Deleted user.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyId(user.id);
              try {
                await invokeUserFunction('admin-delete-user', { user_id: user.id });
                await load();
              } catch (reason) {
                Alert.alert('Account could not be deleted', reason instanceof Error ? reason.message : 'Try again.');
              } finally {
                setBusyId(null);
              }
            })();
          },
        },
      ],
    );
  }

  function confirmPasswordReset(user: ManagedUser) {
    Alert.alert(
      'Send password reset link?',
      `A branded password reset email will be sent to ${user.email}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send link',
          onPress: () => {
            void (async () => {
              setBusyId(user.id);
              try {
                await invokeUserFunction('admin-send-password-reset', { user_id: user.id });
                Alert.alert('Reset email sent', `A password reset email was sent to ${user.email}.`);
              } catch (reason) {
                Alert.alert('Password reset could not be sent', reason instanceof Error ? reason.message : 'Try again.');
              } finally {
                setBusyId(null);
              }
            })();
          },
        },
      ],
    );
  }

  if (!canManage) {
    return <Screen><View style={styles.content}><Notice message="An administrator account is required to manage users." error /><ActionButton title="Back" onPress={() => router.back()} secondary /></View></Screen>;
  }

  return (
    <Screen>
      <View style={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Text style={[styles.backText, { color: colors.accent }]}>‹ More</Text>
        </Pressable>
        <PageHeading title="Users" subtitle={`${users.length} account${users.length === 1 ? '' : 's'} visible to your role`} />
        <ActionButton title="Add user" onPress={() => router.push('/user-edit')} />
        <View style={[styles.searchWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Ionicons name="search-outline" size={18} color={colors.muted} />
          <TextInput
            accessibilityLabel="Search users"
            value={query}
            onChangeText={setQuery}
            placeholder="Search name, email, company, or role"
            placeholderTextColor={colors.muted}
            style={[styles.search, { color: colors.text }]}
            returnKeyType="search"
          />
        </View>
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Reload users" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.list}>
            {visible.length ? visible.map((user) => {
              const status = displayStatus(user);
              const busy = busyId === user.id;
              return (
                <Card key={user.id}>
                  <View style={styles.userHeading}>
                    <View style={styles.userIdentity}>
                      <Text style={[styles.name, { color: colors.text }]}>{user.full_name}</Text>
                      <Text style={[styles.meta, { color: colors.muted }]}>{user.email}</Text>
                    </View>
                    <Text style={[styles.status, { color: statusColor(status, colors) }]}>{status}</Text>
                  </View>
                  <Text style={[styles.meta, { color: colors.muted }]}>{user.company_name} · {user.role}</Text>
                  <ActionButton title="Edit account" onPress={() => router.push({ pathname: '/user-edit', params: { id: user.id } })} secondary />
                  {user.account_status === 'PENDING' ? (
                    <View style={styles.actions}>
                      <View style={styles.actionCell}>
                        <ActionButton title="Approve" onPress={() => confirmReview(user, 'APPROVE')} loading={busy} />
                      </View>
                      <View style={styles.actionCell}>
                        <ActionButton title="Reject" onPress={() => confirmReview(user, 'REJECT')} loading={busy} secondary />
                      </View>
                    </View>
                  ) : user.account_status === 'APPROVED' ? (
                    <ActionButton
                      title={user.is_active ? 'Deactivate account' : 'Activate account'}
                      onPress={() => { void toggleActive(user); }}
                      loading={busy}
                      secondary
                    />
                  ) : null}
                  {isCreator && user.id !== profile?.id ? (
                    <>
                      <ActionButton title="Send password reset" onPress={() => confirmPasswordReset(user)} loading={busy} secondary />
                      <Pressable accessibilityRole="button" onPress={() => confirmDelete(user)} disabled={busy} style={styles.deleteButton}>
                        <Text style={[styles.deleteText, { color: colors.danger }]}>Delete account</Text>
                      </Pressable>
                    </>
                  ) : null}
                </Card>
              );
            }) : (
              <Card>
                <Text style={[styles.name, { color: colors.text }]}>{users.length ? 'No matching users' : 'No users found'}</Text>
                <Text style={[styles.meta, { color: colors.muted }]}>Try a different search or add an account.</Text>
              </Card>
            )}
          </ScrollView>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, padding: 20, gap: 12 },
  back: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { gap: 10, paddingBottom: 24 },
  userHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  userIdentity: { flex: 1, gap: 3 },
  name: { fontSize: 16, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 19 },
  status: { fontSize: 13, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10 },
  actionCell: { flex: 1 },
  deleteButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  deleteText: { fontSize: 14, fontWeight: '600' },
});
