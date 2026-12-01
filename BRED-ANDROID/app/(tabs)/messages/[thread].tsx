import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../../../src/auth/AuthProvider';
import { supabase } from '../../../src/lib/supabase';
import type { CustomMessageRow, Database, MessageContactRow } from '../../../src/types/database';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../../../src/ui/components';
import { useAppTheme } from '../../../src/ui/theme';

export default function MessageThreadScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ thread?: string }>();
  const threadId = typeof params.thread === 'string' ? params.thread : '';
  const isCompanyChat = threadId === 'company';
  const [contacts, setContacts] = useState<MessageContactRow[]>([]);
  const [messages, setMessages] = useState<CustomMessageRow[]>([]);
  const [body, setBody] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase || !profile || !threadId) return;
    setLoading(true);
    setError(null);
    try {
      const contactResult = await supabase.rpc('message_contacts');
      if (contactResult.error) throw contactResult.error;
      setContacts((contactResult.data ?? []).filter((contact) => contact.id !== profile.id));

      const request = supabase
        .from('custom_messages')
        .select('id,sender_id,recipient_id,company_id,body,sent_at,is_urgent,is_broadcast,sender_name,recipient_name')
        .order('sent_at', { ascending: true })
        .limit(300);
      const messageResult = isCompanyChat
        ? await request.eq('company_id', profile.companyId).is('recipient_id', null)
        : await request.or(`and(sender_id.eq.${profile.id},recipient_id.eq.${threadId}),and(sender_id.eq.${threadId},recipient_id.eq.${profile.id})`);
      if (messageResult.error) throw messageResult.error;
      setMessages(messageResult.data ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This conversation could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [isCompanyChat, profile, threadId]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]));

  const contact = useMemo(() => contacts.find((item) => item.id === threadId), [contacts, threadId]);
  const title = isCompanyChat ? 'Company chat' : contact?.full_name ?? 'Conversation';

  async function sendMessage() {
    const message = body.trim();
    if (!message || message.length > 4000 || !supabase || !profile || !threadId) return;
    setSending(true);
    setError(null);
    try {
      const values: Database['public']['Tables']['custom_messages']['Insert'] = isCompanyChat
        ? { recipient_id: null, company_id: profile.companyId, body: message, is_urgent: urgent }
        : { recipient_id: threadId, body: message };
      const { error: sendError } = await supabase.from('custom_messages').insert(values);
      if (sendError) throw sendError;
      setBody('');
      setUrgent(false);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Message could not be sent.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Screen>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
            <Text style={[styles.backText, { color: colors.accent }]}>‹ Messages</Text>
          </Pressable>
          <PageHeading title={title} subtitle={isCompanyChat ? 'Visible to approved company members.' : contact?.role ?? ''} />
        </View>
        {error ? (
          <View style={styles.noticeWrap}>
            <Notice message={error} error />
            <ActionButton title="Try again" onPress={() => { void load(); }} secondary />
          </View>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.messages} keyboardShouldPersistTaps="handled">
            {messages.length ? messages.map((message) => {
              const isMine = message.sender_id === profile?.id;
              return (
                <Card
                  key={message.id}
                  style={[
                    styles.bubble,
                    isMine ? styles.ownBubble : styles.otherBubble,
                    { backgroundColor: isMine ? colors.accentSoft : colors.surface },
                  ]}
                >
                  <Text style={[styles.sender, { color: colors.text }]}>
                    {isMine ? 'You' : message.sender_name || 'Deleted user'}
                    {message.is_urgent ? ' · Urgent' : ''}
                  </Text>
                  <Text style={[styles.body, { color: colors.text }]}>{message.body}</Text>
                  <Text style={[styles.timestamp, { color: colors.muted }]}>{new Date(message.sent_at).toLocaleString()}</Text>
                </Card>
              );
            }) : (
              <Text style={[styles.empty, { color: colors.muted }]}>No messages yet. Send the first message below.</Text>
            )}
          </ScrollView>
        )}
        <View style={[styles.composer, { backgroundColor: colors.surface, borderTopColor: colors.line }]}>
          {isCompanyChat ? (
            <View style={styles.urgentRow}>
              <Text style={[styles.urgentLabel, { color: colors.text }]}>Mark as urgent</Text>
              <Switch value={urgent} onValueChange={setUrgent} trackColor={{ true: colors.accent }} />
            </View>
          ) : null}
          <TextInput
            accessibilityLabel="Message"
            value={body}
            onChangeText={setBody}
            placeholder="Write a message"
            placeholderTextColor={colors.muted}
            multiline
            maxLength={4000}
            style={[styles.input, { color: colors.text, borderColor: colors.line }]}
            textAlignVertical="top"
          />
          <ActionButton title="Send message" onPress={() => { void sendMessage(); }} loading={sending} disabled={!body.trim()} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 8 },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { fontSize: 16, fontWeight: '600' },
  noticeWrap: { paddingHorizontal: 20, gap: 8 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  messages: { flexGrow: 1, gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  bubble: { maxWidth: '88%' },
  ownBubble: { alignSelf: 'flex-end' },
  otherBubble: { alignSelf: 'flex-start' },
  sender: { fontSize: 12, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 21 },
  timestamp: { fontSize: 11 },
  empty: { alignSelf: 'center', paddingVertical: 24, fontSize: 14 },
  composer: { padding: 14, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  urgentRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  urgentLabel: { fontSize: 14, fontWeight: '600' },
  input: { minHeight: 64, maxHeight: 140, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
});
