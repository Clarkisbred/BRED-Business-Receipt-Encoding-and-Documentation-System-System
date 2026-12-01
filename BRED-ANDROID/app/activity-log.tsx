import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import type { ActivityLogRow } from '../src/types/database';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

export default function ActivityLogScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const canView = profile?.role === 'admin' || profile?.role === 'creator';
  const [entries, setEntries] = useState<ActivityLogRow[]>([]);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: requestError } = await supabase
        .from('activity_log')
        .select('id,at,user_id,user_name,action,detail,company_id')
        .order('at', { ascending: false })
        .limit(200);
      if (requestError) throw requestError;
      setEntries(data ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Activity history could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]));

  if (!canView) {
    return <Screen><View style={styles.content}><Notice message="An administrator account is required to view the activity log." error /><ActionButton title="Back" onPress={() => router.back()} secondary /></View></Screen>;
  }

  return (
    <Screen>
      <View style={styles.content}>
        <PageHeading title="Activity log" subtitle="Recent account and company data changes." />
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Try again" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.list}>
            {entries.length ? entries.map((entry) => (
              <Card key={entry.id}>
                <View style={styles.row}>
                  <Text style={[styles.action, { color: colors.text }]}>{entry.action.replaceAll('.', ' · ')}</Text>
                  <Text style={[styles.date, { color: colors.muted }]}>{new Date(entry.at).toLocaleString()}</Text>
                </View>
                <Text style={[styles.detail, { color: colors.text }]}>{entry.detail || 'No additional details'}</Text>
                <Text style={[styles.meta, { color: colors.muted }]}>{entry.user_name || 'System'}</Text>
              </Card>
            )) : (
              <Card><Text style={[styles.meta, { color: colors.muted }]}>No activity entries are available.</Text></Card>
            )}
          </ScrollView>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, padding: 20, gap: 12 },
  list: { gap: 10, paddingBottom: 24 },
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  row: { gap: 8 },
  action: { fontSize: 15, fontWeight: '700' },
  date: { fontSize: 12 },
  detail: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 13 },
});
