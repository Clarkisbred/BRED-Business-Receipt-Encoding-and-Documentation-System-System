import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import { ActionButton, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

export default function CompanyEditScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : undefined;
  const canManage = profile?.role === 'creator';
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(Boolean(id && supabase));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  useEffect(() => {
    const client = supabase;
    if (!client || !id || !canManage) return;
    let active = true;
    async function loadCompany(activeClient: NonNullable<typeof supabase>, companyId: string) {
      try {
        const { data, error: requestError } = await activeClient
          .from('companies')
          .select('id,name')
          .eq('id', companyId)
          .single();
        if (requestError) throw requestError;
        if (active) setName(data.name);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Company details could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadCompany(client, id);
    return () => { active = false; };
  }, [canManage, id]);

  async function saveCompany() {
    if (!name.trim()) {
      setError('Company name is required.');
      return;
    }
    if (!id) {
      setError('A company ID is required.');
      return;
    }
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { data, error: updateError } = await supabase
        .from('companies')
        .update({ name: name.trim() })
        .eq('id', id)
        .select('id')
        .single();
      if (updateError) throw updateError;
      if (!data) throw new Error('Company was not found or you do not have permission to change it.');
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Company name could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>Companies</Text>
        </Pressable>
        <PageHeading title="Edit company" subtitle="Company data is visible to the Creator account." />
        {error ? <Notice message={error} error /> : null}
        {!canManage ? (
          <Notice message="Company management is available to the Creator account only." error />
        ) : loading ? (
          <Text style={[styles.help, { color: colors.muted }]}>Loading company…</Text>
        ) : (
          <View style={styles.form}>
            <Field label="Company name" value={name} onChangeText={setName} autoCapitalize="words" />
            <ActionButton title="Save company name" onPress={() => { void saveCompany(); }} loading={saving} />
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
  help: { fontSize: 14 },
});
