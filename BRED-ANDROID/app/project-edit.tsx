import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import { ActionButton, ChoiceField, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAuth } from '../src/auth/AuthProvider';
import { useAppTheme } from '../src/ui/theme';

const projectStatuses = ['Planning', 'Active', 'Suspended', 'Completed', 'Closed', 'Cancelled']
  .map((value) => ({ label: value, value }));

function isValidDate(value: string): boolean {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function optionalNumber(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export default function ProjectEditScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : undefined;
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [fundSource, setFundSource] = useState('');
  const [status, setStatus] = useState('Planning');
  const [clientName, setClientName] = useState('');
  const [contractAmount, setContractAmount] = useState('0');
  const [revisedContractAmount, setRevisedContractAmount] = useState('');
  const [startDate, setStartDate] = useState('');
  const [originalCompletionDate, setOriginalCompletionDate] = useState('');
  const [revisedCompletionDate, setRevisedCompletionDate] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(Boolean(id && supabase));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');
  const canDelete = profile?.role === 'admin' || profile?.role === 'creator';

  useEffect(() => {
    const client = supabase;
    if (!id || !client) return;
    const projectId = id;
    let active = true;
    async function loadProject(
      client: NonNullable<typeof supabase>,
      projectId: string,
    ) {
      try {
        const { data, error: requestError } = await client
          .from('projects')
          .select('id,name,code,fund_source,company_id,status,client_name,contract_amount,revised_contract_amount,start_date,original_completion_date,revised_completion_date,latitude,longitude,description')
          .eq('id', projectId)
          .single();
        if (requestError) throw requestError;
        if (!active) return;
        setName(data.name);
        setCode(data.code);
        setFundSource(data.fund_source);
        setStatus(data.status);
        setClientName(data.client_name);
        setContractAmount(String(data.contract_amount));
        setRevisedContractAmount(data.revised_contract_amount ? String(data.revised_contract_amount) : '');
        setStartDate(data.start_date ?? '');
        setOriginalCompletionDate(data.original_completion_date ?? '');
        setRevisedCompletionDate(data.revised_completion_date ?? '');
        setLatitude(data.latitude === null ? '' : String(data.latitude));
        setLongitude(data.longitude === null ? '' : String(data.longitude));
        setDescription(data.description);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Project details could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProject(client, projectId);
    return () => { active = false; };
  }, [id]);

  async function saveProject() {
    if (!name.trim() || !code.trim()) {
      setError('Project name and code are required.');
      return;
    }
    const contract = optionalNumber(contractAmount);
    const revised = optionalNumber(revisedContractAmount);
    const lat = optionalNumber(latitude);
    const lng = optionalNumber(longitude);
    if (contract === null || !Number.isFinite(contract) || contract < 0
      || revised !== null && (!Number.isFinite(revised) || revised < 0)) {
      setError('Enter valid non-negative contract amounts.');
      return;
    }
    if (!isValidDate(startDate) || !isValidDate(originalCompletionDate) || !isValidDate(revisedCompletionDate)) {
      setError('Enter project dates as YYYY-MM-DD.');
      return;
    }
    if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)
      || lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
      setError('Enter a valid latitude and longitude.');
      return;
    }
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const values = {
        name: name.trim(),
        code: code.trim(),
        fund_source: fundSource.trim(),
        status,
        client_name: clientName.trim(),
        contract_amount: contract,
        revised_contract_amount: revised ?? contract,
        start_date: startDate || null,
        original_completion_date: originalCompletionDate || null,
        revised_completion_date: revisedCompletionDate || null,
        latitude: lat,
        longitude: lng,
        description: description.trim(),
      };
      const result = id
        ? await supabase.from('projects').update(values).eq('id', id).select('id').single()
        : await supabase.from('projects').insert(values).select('id').single();
      if (result.error) throw result.error;
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Project could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteProject() {
    if (!supabase || !id) return;
    setDeleting(true);
    setError(null);
    try {
      const { data, error: deleteError } = await supabase.from('projects').delete().eq('id', id).select('id').single();
      if (deleteError) throw deleteError;
      if (!data) throw new Error('Project was not found or you do not have permission to delete it.');
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Project could not be deleted.');
    } finally {
      setDeleting(false);
    }
  }

  function confirmDelete() {
    Alert.alert('Delete project?', `${name} will be removed if no records depend on it.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void deleteProject(); } },
    ]);
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>Projects</Text>
        </Pressable>
        <PageHeading title={id ? 'Edit project' : 'Add project'} subtitle="Project details are shared with your company." />
        {error ? <Notice message={error} error /> : null}
        {loading ? <Text style={[styles.help, { color: colors.muted }]}>Loading project details…</Text> : (
          <View style={styles.form}>
            <Field label="Project name" value={name} onChangeText={setName} autoCapitalize="words" returnKeyType="next" />
            <Field label="Project code" value={code} onChangeText={setCode} autoCapitalize="characters" returnKeyType="next" />
            <ChoiceField label="Status" value={status} options={projectStatuses} onChange={setStatus} />
            <Field label="Fund source" value={fundSource} onChangeText={setFundSource} autoCapitalize="words" />
            <Field label="Client name" value={clientName} onChangeText={setClientName} autoCapitalize="words" />
            <Field label="Contract amount (PHP)" value={contractAmount} onChangeText={setContractAmount} keyboardType="decimal-pad" />
            <Field label="Revised contract amount (PHP)" value={revisedContractAmount} onChangeText={setRevisedContractAmount} keyboardType="decimal-pad" placeholder="Defaults to contract amount" />
            <Field label="Start date (YYYY-MM-DD)" value={startDate} onChangeText={setStartDate} placeholder="Optional" />
            <Field label="Original completion date (YYYY-MM-DD)" value={originalCompletionDate} onChangeText={setOriginalCompletionDate} placeholder="Optional" />
            <Field label="Revised completion date (YYYY-MM-DD)" value={revisedCompletionDate} onChangeText={setRevisedCompletionDate} placeholder="Optional" />
            <Field label="Latitude" value={latitude} onChangeText={setLatitude} keyboardType="numbers-and-punctuation" placeholder="Optional" />
            <Field label="Longitude" value={longitude} onChangeText={setLongitude} keyboardType="numbers-and-punctuation" placeholder="Optional" />
            <Field label="Description" value={description} onChangeText={setDescription} multiline autoCapitalize="sentences" />
            <ActionButton title={id ? 'Save changes' : 'Add project'} onPress={() => { void saveProject(); }} loading={saving} />
            {id && canDelete ? (
              <Pressable accessibilityRole="button" onPress={confirmDelete} disabled={deleting} style={styles.deleteButton}>
                <Text style={[styles.deleteText, { color: colors.danger }]}>{deleting ? 'Deleting…' : 'Delete project'}</Text>
              </Pressable>
            ) : null}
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
  deleteButton: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  deleteText: { fontSize: 15, fontWeight: '600' },
});
