import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../../src/auth/AuthProvider';
import { supabase } from '../../../src/lib/supabase';
import type { CustomMessageRow, MessageContactRow } from '../../../src/types/database';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../../../src/ui/components';
import { useAppTheme } from '../../../src/ui/theme';

interface ThreadPreview {
  id: string;
  title: string;
  detail: string;
  sentAt: string;
}

export default function MessagesScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const [contacts, setContacts] = useState<MessageContactRow[]>([]);
  const [messages, setMessages] = useState<CustomMessageRow[]>([]);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase || !profile) return;
    setLoading(true);
    setError(null);
    try {
      const [contactResult, messageResult] = await Promise.all([
        supabase.rpc('message_contacts'),
        supabase
          .from('custom_messages')
          .select('id,sender_id,recipient_id,company_id,body,sent_at,is_urgent,is_broadcast,sender_name,recipient_name')
          .or(`sender_id.eq.${profile.id},recipient_id.eq.${profile.id},company_id.eq.${profile.companyId}`)
          .order('sent_at', { ascending: false })
          .limit(300),
      ]);
      if (contactResult.error) throw contactResult.error;
      if (messageResult.error) throw messageResult.error;
      setContacts((contactResult.data ?? []).filter((contact) => contact.id !== profile.id));
      setMessages(messageResult.data ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Messages could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]));

  const previews = useMemo(() => {
    const contactById = new Map(contacts.map((contact) => [contact.id, contact]));
    const latestByThread = new Map<string, ThreadPreview>();
    for (const message of messages) {
      if (message.recipient_id === null && message.company_id === profile?.companyId) {
        if (!latestByThread.has('company')) {
          latestByThread.set('company', {
            id: 'company',
            title: 'Company chat',
            detail: `${message.sender_name || 'Teammate'}: ${message.body}`,
            sentAt: message.sent_at,
          });
        }
        continue;
      }
      const otherId = message.sender_id === profile?.id ? message.recipient_id : message.sender_id;
      if (!otherId || latestByThread.has(otherId)) continue;
      const contact = contactById.get(otherId);
      latestByThread.set(otherId, {
        id: otherId,
        title: contact?.full_name ?? message.sender_name ?? message.recipient_name ?? 'Teammate',
        detail: `${message.sender_id === profile?.id ? 'You' : message.sender_name || 'Teammate'}: ${message.body}`,
        sentAt: message.sent_at,
      });
    }
    return [...latestByThread.values()].sort((left, right) => right.sentAt.localeCompare(left.sentAt));
  }, [contacts, messages, profile]);

  function openThread(threadId: string) {
    router.push({ pathname: '/(tabs)/messages/[thread]', params: { thread: threadId } });
  }

  return (
    <Screen>
      <View style={styles.content}>
        <PageHeading title="Messages" subtitle="Private messages and company chat." />
        <ActionButton title="Company chat" secondary onPress={() => openThread('company')} />
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Try again" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.list}>
            {previews.map((preview) => (
              <Pressable key={preview.id} accessibilityRole="button" onPress={() => openThread(preview.id)}>
                <Card>
                  <View style={styles.row}>
                    <Text style={[styles.name, { color: colors.text }]}>{preview.title}</Text>
                    <Text style={[styles.date, { color: colors.muted }]}>{new Date(preview.sentAt).toLocaleDateString()}</Text>
                  </View>
                  <Text style={[styles.preview, { color: colors.muted }]} numberOfLines={2}>{preview.detail}</Text>
                </Card>
              </Pressable>
            ))}
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Teammates</Text>
            {contacts.length ? contacts.map((contact) => (
              <Pressable key={contact.id} accessibilityRole="button" onPress={() => openThread(contact.id)}>
                <Card style={styles.contactCard}>
                  <View style={[styles.avatar, { backgroundColor: colors.accentSoft }]}>
                    <Ionicons name="person-outline" size={19} color={colors.accent} />
                  </View>
                  <View style={styles.contactCopy}>
                    <Text style={[styles.name, { color: colors.text }]}>{contact.full_name}</Text>
                    <Text style={[styles.preview, { color: colors.muted }]}>{contact.role} · {contact.company_name || 'BRED'}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                </Card>
              </Pressable>
            )) : (
              <Card>
                <Text style={[styles.preview, { color: colors.muted }]}>No approved teammates are available to message.</Text>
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
  list: { gap: 10, paddingBottom: 24 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '600' },
  date: { fontSize: 12 },
  preview: { fontSize: 14, lineHeight: 20 },
  sectionTitle: { marginTop: 10, fontSize: 17, fontWeight: '700' },
  contactCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  contactCopy: { flex: 1, gap: 3 },
});
