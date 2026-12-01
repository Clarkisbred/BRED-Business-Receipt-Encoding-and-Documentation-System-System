import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import type { CreatorMessageHistoryRow } from '../src/types/database';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

export default function HistoryScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const canView = profile?.role === 'creator';
  const [messages, setMessages] = useState<CreatorMessageHistoryRow[]>([]);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: requestError } = await supabase.rpc('creator_message_history');
      if (requestError) throw requestError;
      setMessages(data ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Creator message history could not be loaded.');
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
    return <Screen><View style={styles.content}><Notice message="This history is available to the Creator account only." error /><ActionButton title="Back" onPress={() => router.back()} secondary /></View></Screen>;
  }

  return (
    <Screen>
      <View style={styles.content}>
        <PageHeading title="History" subtitle="Cross-company message history." />
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Try again" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.list}>
            {messages.length ? messages.map((message) => (
              <Card key={message.id}>
                <View style={styles.row}>
                  <Text style={[styles.name, { color: colors.text }]}>{message.sender_name} → {message.company_id ? 'Company chat' : message.recipient_name}</Text>
                  <Text style={[styles.date, { color: colors.muted }]}>{new Date(message.sent_at).toLocaleString()}</Text>
                </View>
                <Text style={[styles.meta, { color: colors.accent }]}>
                  {message.company_id ? (message.is_urgent ? 'Company · urgent' : 'Company') : (message.is_broadcast ? 'Broadcast' : 'Direct')}
                </Text>
                <Text style={[styles.body, { color: colors.text }]}>{message.body}</Text>
              </Card>
            )) : (
              <Card><Text style={[styles.body, { color: colors.muted }]}>No messages are available in history.</Text></Card>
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
  row: { gap: 6 },
  name: { fontSize: 15, fontWeight: '700' },
  date: { fontSize: 12 },
  meta: { fontSize: 12, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 20 },
});
