import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import type { ProjectRow } from '../src/types/database';
import { ActionButton, ChoiceField, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

const riskStatusValues = ['Open', 'Monitoring', 'Mitigating', 'Escalated', 'Closed', 'Accepted'] as const;
const riskStatuses = riskStatusValues.map((value) => ({ label: value, value }));
const ratings = [1, 2, 3, 4, 5].map((value) => ({ label: String(value), value: String(value) }));
type RiskStatus = typeof riskStatusValues[number];

function isOptionalIsoDate(value: string): boolean {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function riskLevel(score: number): 'Low' | 'Medium' | 'High' | 'Critical' {
  return score >= 20 ? 'Critical' : score >= 12 ? 'High' : score >= 6 ? 'Medium' : 'Low';
}

export default function RiskEditScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const canManage = profile?.role === 'admin' || profile?.role === 'creator';
  const [projects, setProjects] = useState<Pick<ProjectRow, 'id' | 'name'>[]>([]);
  const [projectId, setProjectId] = useState('');
  const [reference, setReference] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [probability, setProbability] = useState('3');
  const [impact, setImpact] = useState('3');
  const [status, setStatus] = useState<RiskStatus>('Open');
  const [targetDate, setTargetDate] = useState('');
  const [mitigation, setMitigation] = useState('');
  const [contingency, setContingency] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  useEffect(() => {
    const client = supabase;
    if (!client || !canManage) return;
    let active = true;
    async function loadProjects(activeClient: NonNullable<typeof supabase>) {
      try {
        const { data, error: requestError } = await activeClient
          .from('projects')
          .select('id,name')
          .order('name', { ascending: true })
          .limit(1000);
        if (requestError) throw requestError;
        if (!active) return;
        const loaded = data ?? [];
        setProjects(loaded);
        if (loaded.length) setProjectId(loaded[0].id);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Projects could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProjects(client);
    return () => { active = false; };
  }, [canManage]);

  async function saveRisk() {
    const likelihood = Number(probability);
    const severity = Number(impact);
    if (!projectId) {
      setError('Choose a project for this risk.');
      return;
    }
    if (!reference.trim() || !title.trim() || !category.trim()) {
      setError('Risk reference, title, and category are required.');
      return;
    }
    if (!Number.isInteger(likelihood) || likelihood < 1 || likelihood > 5
      || !Number.isInteger(severity) || severity < 1 || severity > 5) {
      setError('Probability and impact ratings must be whole numbers from 1 to 5.');
      return;
    }
    if (!isOptionalIsoDate(targetDate)) {
      setError('Enter the target date as YYYY-MM-DD.');
      return;
    }
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    const score = likelihood * severity;
    setSaving(true);
    setError(null);
    try {
      const { error: saveError } = await supabase.from('project_risks').insert({
        project_id: projectId,
        risk_reference: reference.trim(),
        title: title.trim(),
        category: category.trim(),
        description: description.trim() || null,
        probability: likelihood,
        impact: severity,
        score,
        level: riskLevel(score),
        owner: profile?.id ?? null,
        target_date: targetDate || null,
        status,
        mitigation: mitigation.trim() || null,
        contingency: contingency.trim() || null,
      });
      if (saveError) throw saveError;
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Project risk could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>Risk register</Text>
        </Pressable>
        <PageHeading title="Add project risk" subtitle="Score likelihood × impact, then record how it will be handled." />
        {error ? <Notice message={error} error /> : null}
        {!canManage ? (
          <Notice message="Only administrators and Creator accounts can add project risks." error />
        ) : loading ? (
          <Text style={[styles.help, { color: colors.muted }]}>Loading projects…</Text>
        ) : projects.length === 0 ? (
          <Notice message="Create a project before adding a risk." />
        ) : (
          <View style={styles.form}>
            <ChoiceField
              label="Project"
              value={projectId}
              options={projects.map((project) => ({ label: project.name, value: project.id }))}
              onChange={setProjectId}
            />
            <Field label="Risk reference" value={reference} onChangeText={setReference} autoCapitalize="characters" placeholder="e.g. RISK-001" />
            <Field label="Risk title" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
            <Field label="Category" value={category} onChangeText={setCategory} autoCapitalize="words" placeholder="e.g. Safety, Schedule, Cost" />
            <Field label="Description" value={description} onChangeText={setDescription} multiline autoCapitalize="sentences" />
            <ChoiceField label="Probability (1–5)" value={probability} options={ratings} onChange={setProbability} />
            <ChoiceField label="Impact (1–5)" value={impact} options={ratings} onChange={setImpact} />
            <Text style={[styles.scorePreview, { color: colors.muted }]}>
              Score {Number(probability) * Number(impact)} · {riskLevel(Number(probability) * Number(impact))}
            </Text>
            <ChoiceField
              label="Status"
              value={status}
              options={riskStatuses}
              onChange={(value) => {
                const match = riskStatusValues.find((candidate) => candidate === value);
                if (match) setStatus(match);
              }}
            />
            <Field label="Target date (YYYY-MM-DD)" value={targetDate} onChangeText={setTargetDate} placeholder="Optional" />
            <Field label="Mitigation plan" value={mitigation} onChangeText={setMitigation} multiline autoCapitalize="sentences" />
            <Field label="Contingency plan" value={contingency} onChangeText={setContingency} multiline autoCapitalize="sentences" />
            <ActionButton title="Save project risk" onPress={() => { void saveRisk(); }} loading={saving} />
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
  scorePreview: { fontSize: 14, fontWeight: '700' },
});
