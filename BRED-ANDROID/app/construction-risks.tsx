import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import type { ProjectRiskRow } from '../src/types/database';
import { ActionButton, Card, ChoiceField, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

type RiskStatus = 'All' | ProjectRiskRow['status'];
type RiskRow = ProjectRiskRow & { project_name: string };

const riskStatuses: { label: string; value: RiskStatus }[] = [
  { label: 'All', value: 'All' },
  { label: 'Open', value: 'Open' },
  { label: 'Monitoring', value: 'Monitoring' },
  { label: 'Mitigating', value: 'Mitigating' },
  { label: 'Escalated', value: 'Escalated' },
  { label: 'Closed', value: 'Closed' },
  { label: 'Accepted', value: 'Accepted' },
];

function levelColor(level: ProjectRiskRow['level']): string {
  if (level === 'Critical') return '#B42318';
  if (level === 'High') return '#B54708';
  if (level === 'Medium') return '#8A6D00';
  return '#218838';
}

export default function ConstructionRisksScreen() {
  const colors = useAppTheme();
  const [risks, setRisks] = useState<RiskRow[]>([]);
  const [status, setStatus] = useState<RiskStatus>('All');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    try {
      const [riskResult, projectResult] = await Promise.all([
        supabase
          .from('project_risks')
          .select('id,company_id,project_id,risk_reference,title,category,description,probability,impact,score,level,owner,target_date,status,residual_probability,residual_impact,residual_score,mitigation,contingency,created_at')
          .order('score', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(1000),
        supabase.from('projects').select('id,name').order('name', { ascending: true }).limit(1000),
      ]);
      if (riskResult.error) throw riskResult.error;
      if (projectResult.error) throw projectResult.error;
      const projectNames = new Map((projectResult.data ?? []).map((project) => [project.id, project.name]));
      setRisks((riskResult.data ?? []).map((risk) => ({
        ...risk,
        project_name: projectNames.get(risk.project_id) ?? 'Project unavailable',
      })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Project risks could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]));

  const visible = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return risks.filter((risk) =>
      (status === 'All' || risk.status === status)
      && (!search
        || risk.risk_reference.toLocaleLowerCase().includes(search)
        || risk.title.toLocaleLowerCase().includes(search)
        || risk.category.toLocaleLowerCase().includes(search)
        || risk.project_name.toLocaleLowerCase().includes(search)));
  }, [query, risks, status]);

  const openCount = risks.filter((risk) => risk.status !== 'Closed' && risk.status !== 'Accepted').length;
  const urgentCount = risks.filter((risk) =>
    (risk.level === 'Critical' || risk.level === 'High')
    && risk.status !== 'Closed' && risk.status !== 'Accepted').length;

  return (
    <Screen>
      <View style={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Text style={[styles.backText, { color: colors.accent }]}>‹ More</Text>
        </Pressable>
        <PageHeading title="Construction risks" subtitle="Project risk register and mitigation plans." />
        <View style={styles.summaryRow}>
          <Card style={styles.summaryCard}>
            <Text style={[styles.summaryValue, { color: colors.text }]}>{openCount}</Text>
            <Text style={[styles.summaryLabel, { color: colors.muted }]}>Open risks</Text>
          </Card>
          <Card style={styles.summaryCard}>
            <Text style={[styles.summaryValue, { color: urgentCount ? colors.danger : colors.text }]}>{urgentCount}</Text>
            <Text style={[styles.summaryLabel, { color: colors.muted }]}>High or critical</Text>
          </Card>
        </View>
        <View style={[styles.searchWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Ionicons name="search-outline" size={18} color={colors.muted} />
          <TextInput
            accessibilityLabel="Search project risks"
            value={query}
            onChangeText={setQuery}
            placeholder="Search title, project, or reference"
            placeholderTextColor={colors.muted}
            style={[styles.search, { color: colors.text }]}
            returnKeyType="search"
          />
        </View>
        <ChoiceField label="Filter by status" value={status} options={riskStatuses} onChange={(value) => {
          const option = riskStatuses.find((candidate) => candidate.value === value);
          if (option) setStatus(option.value);
        }} />
        <ActionButton title="Add project risk" onPress={() => router.push('/risk-edit')} secondary />
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Reload risks" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? (
          <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View>
        ) : (
          <ScrollView contentContainerStyle={styles.list}>
            {visible.length ? visible.map((risk) => (
              <Card key={risk.id}>
                <View style={styles.riskHeader}>
                  <View style={styles.riskTitleWrap}>
                    <Text style={[styles.riskTitle, { color: colors.text }]}>{risk.title}</Text>
                    <Text style={[styles.meta, { color: colors.muted }]}>{risk.risk_reference} · {risk.project_name}</Text>
                  </View>
                  <View style={[styles.scoreBadge, { backgroundColor: colors.surfaceMuted }]}>
                    <Text style={[styles.score, { color: levelColor(risk.level) }]}>{risk.score}</Text>
                    <Text style={[styles.level, { color: levelColor(risk.level) }]}>{risk.level}</Text>
                  </View>
                </View>
                <Text style={[styles.meta, { color: colors.muted }]}>{risk.category} · {risk.status} · P{risk.probability} × I{risk.impact}</Text>
                {risk.target_date ? <Text style={[styles.meta, { color: colors.muted }]}>Target {risk.target_date}</Text> : null}
                {risk.description ? <Text style={[styles.body, { color: colors.text }]}>{risk.description}</Text> : null}
                {risk.mitigation ? <Text style={[styles.body, { color: colors.text }]}><Text style={styles.emphasis}>Mitigation: </Text>{risk.mitigation}</Text> : null}
                {risk.contingency ? <Text style={[styles.body, { color: colors.text }]}><Text style={styles.emphasis}>Contingency: </Text>{risk.contingency}</Text> : null}
              </Card>
            )) : (
              <Card>
                <Text style={[styles.riskTitle, { color: colors.text }]}>{risks.length ? 'No matching risks' : 'No risks recorded'}</Text>
                <Text style={[styles.meta, { color: colors.muted }]}>
                  {risks.length ? 'Try another search or status.' : 'Add a project risk to document its score and mitigation plan.'}
                </Text>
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
  summaryRow: { flexDirection: 'row', gap: 10 },
  summaryCard: { flex: 1 },
  summaryValue: { fontSize: 24, fontWeight: '700' },
  summaryLabel: { fontSize: 13 },
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { gap: 10, paddingBottom: 24 },
  riskHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  riskTitleWrap: { flex: 1, gap: 3 },
  riskTitle: { fontSize: 16, fontWeight: '700' },
  scoreBadge: { minWidth: 58, alignItems: 'center', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 5 },
  score: { fontSize: 17, fontWeight: '800' },
  level: { fontSize: 11, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 19 },
  body: { fontSize: 14, lineHeight: 20 },
  emphasis: { fontWeight: '700' },
});
