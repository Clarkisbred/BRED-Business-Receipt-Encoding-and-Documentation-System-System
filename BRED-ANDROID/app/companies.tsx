import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

interface CompanySummary {
  id: string;
  name: string;
  admins: number;
  encoders: number;
  activeUsers: number;
}

export default function CompaniesScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const canManage = profile?.role === 'creator';
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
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
      const [companyResult, profileRows] = await Promise.all([
        client.from('companies').select('id,name').order('name', { ascending: true }).limit(1000),
        (async () => {
          const rows: { company_id: string; role: string; is_active: boolean }[] = [];
          const pageSize = 500;
          for (let offset = 0; ; offset += pageSize) {
            const { data, error: profileError } = await client
              .from('profiles')
              .select('company_id,role,is_active')
              .order('company_id', { ascending: true })
              .order('id', { ascending: true })
              .range(offset, offset + pageSize - 1);
            if (profileError) throw profileError;
            const page = data ?? [];
            rows.push(...page);
            if (page.length < pageSize) break;
          }
          return rows;
        })(),
      ]);
      if (companyResult.error) throw companyResult.error;
      const counts = new Map<string, { admins: number; encoders: number; activeUsers: number }>();
      for (const user of profileRows) {
        const count = counts.get(user.company_id) ?? { admins: 0, encoders: 0, activeUsers: 0 };
        if (user.is_active) {
          count.activeUsers += 1;
          if (user.role === 'admin') count.admins += 1;
          if (user.role === 'encoder') count.encoders += 1;
        }
        counts.set(user.company_id, count);
      }
      setCompanies((companyResult.data ?? []).map((company) => ({
        id: company.id,
        name: company.name,
        ...(counts.get(company.id) ?? { admins: 0, encoders: 0, activeUsers: 0 }),
      })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Companies could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]));

  const visible = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return search ? companies.filter((company) => company.name.toLocaleLowerCase().includes(search)) : companies;
  }, [companies, query]);

  function confirmDelete(company: CompanySummary) {
    Alert.alert(
      'Delete company?',
      `${company.name} can only be deleted if no accounts or records depend on it.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              if (!supabase) return;
              setBusyId(company.id);
              try {
                const { data, error: deleteError } = await supabase
                  .from('companies')
                  .delete()
                  .eq('id', company.id)
                  .select('id')
                  .single();
                if (deleteError) throw deleteError;
                if (!data) throw new Error('Company was not found or you do not have permission to delete it.');
                await load();
              } catch (reason) {
                Alert.alert('Company could not be deleted', reason instanceof Error ? reason.message : 'Try again.');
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
    return <Screen><View style={styles.content}><Notice message="Company management is available to the Creator account only." error /><ActionButton title="Back" onPress={() => router.back()} secondary /></View></Screen>;
  }

  return (
    <Screen>
      <View style={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Text style={[styles.backText, { color: colors.accent }]}>‹ More</Text>
        </Pressable>
        <PageHeading title="Companies" subtitle="Creator-only company records and active account counts." />
        <View style={[styles.searchWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Ionicons name="search-outline" size={18} color={colors.muted} />
          <TextInput
            accessibilityLabel="Search companies"
            value={query}
            onChangeText={setQuery}
            placeholder="Company name"
            placeholderTextColor={colors.muted}
            style={[styles.search, { color: colors.text }]}
            returnKeyType="search"
          />
        </View>
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Reload companies" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.list}>
            {visible.length ? visible.map((company) => (
              <Card key={company.id}>
                <Text style={[styles.name, { color: colors.text }]}>{company.name}</Text>
                <Text style={[styles.meta, { color: colors.muted }]}>
                  {company.admins} admin{company.admins === 1 ? '' : 's'} · {company.encoders} encoder{company.encoders === 1 ? '' : 's'} · {company.activeUsers} active account{company.activeUsers === 1 ? '' : 's'}
                </Text>
                <ActionButton title="Edit company name" onPress={() => router.push({ pathname: '/company-edit', params: { id: company.id } })} secondary />
                <Pressable accessibilityRole="button" onPress={() => confirmDelete(company)} disabled={busyId === company.id} style={styles.deleteButton}>
                  <Text style={[styles.deleteText, { color: colors.danger }]}>{busyId === company.id ? 'Deleting…' : 'Delete company'}</Text>
                </Pressable>
              </Card>
            )) : (
              <Card><Text style={[styles.name, { color: colors.text }]}>{companies.length ? 'No matching companies' : 'No companies found'}</Text></Card>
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
  name: { fontSize: 16, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 20 },
  deleteButton: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  deleteText: { fontSize: 14, fontWeight: '600' },
});
