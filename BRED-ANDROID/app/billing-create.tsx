import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Decimal } from 'decimal.js';
import * as Crypto from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import type { ProjectBillingCreatePayload } from '../src/types/database';
import { ActionButton, Card, ChoiceField, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';
import { formatPeso } from '../src/utils/financial';

interface ProjectOption {
  id: string;
  name: string;
  contract_amount: number;
}

type BillingType = ProjectBillingCreatePayload['billing_type'];
type BillingMode = ProjectBillingCreatePayload['billing_mode'];

const billingTypes: { label: BillingType; value: BillingType }[] = [
  { label: 'Progress', value: 'Progress' },
  { label: 'Mobilization', value: 'Mobilization' },
  { label: 'Final', value: 'Final' },
  { label: 'Other', value: 'Other' },
];
const billingModes: { label: string; value: BillingMode }[] = [
  { label: 'Period', value: 'period' },
  { label: 'Cumulative', value: 'cumulative' },
];

function todayKey(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function isOptionalDate(value: string): boolean {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function rateCents(amountCents: number, rate: number): number {
  return Math.round(amountCents * rate / 100);
}

export default function BillingCreateScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const canCreate = profile?.role === 'admin' || profile?.role === 'creator';
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState('');
  const [projectPickerVisible, setProjectPickerVisible] = useState(false);
  const [projectQuery, setProjectQuery] = useState('');
  const [billingType, setBillingType] = useState<BillingType>('Progress');
  const [billingMode, setBillingMode] = useState<BillingMode>('period');
  const [billingDate, setBillingDate] = useState(todayKey());
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [gross, setGross] = useState('');
  const [withholdingVatRate, setWithholdingVatRate] = useState('5');
  const [withholdingIncomeRate, setWithholdingIncomeRate] = useState('2');
  const [loadingProjects, setLoadingProjects] = useState(Boolean(supabase));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');
  const request = useRef<{ signature: string; key: string } | null>(null);

  useEffect(() => {
    let active = true;
    async function loadProjects() {
      if (!supabase || !canCreate || !profile?.companyId) {
        setLoadingProjects(false);
        return;
      }
      const { data, error: projectsError } = await supabase
        .from('projects')
        .select('id,name,contract_amount')
        .eq('company_id', profile.companyId)
        .order('name', { ascending: true })
        .limit(1000);
      if (!active) return;
      if (projectsError) {
        setError(projectsError.message);
      } else {
        const options = data ?? [];
        setProjects(options);
        if (options.length === 1) setProjectId(options[0].id);
      }
      setLoadingProjects(false);
    }
    void loadProjects();
    return () => { active = false; };
  }, [canCreate, profile?.companyId]);

  const selectedProject = projects.find((project) => project.id === projectId);
  const filteredProjects = useMemo(() => {
    const query = projectQuery.trim().toLocaleLowerCase();
    return projects.filter((project) => !query || project.name.toLocaleLowerCase().includes(query));
  }, [projects, projectQuery]);

  const previewNetCents = useMemo(() => {
    if (billingMode !== 'period' || !/^\d+(?:\.\d{1,2})?$/.test(gross.trim())) return null;
    const ratePattern = /^\d+(?:\.\d{1,6})?$/;
    if (!ratePattern.test(withholdingVatRate.trim()) || !ratePattern.test(withholdingIncomeRate.trim())) return null;
    const grossCents = Math.round(Number(gross) * 100);
    const vatRate = Number(withholdingVatRate);
    const incomeRate = Number(withholdingIncomeRate);
    if (grossCents <= 0 || vatRate < 0 || vatRate > 100 || incomeRate < 0 || incomeRate > 100) return null;
    const vatExclusiveBaseCents = Math.round(grossCents * 100 / 112);
    return Math.max(0, grossCents
      - rateCents(vatExclusiveBaseCents, vatRate)
      - rateCents(vatExclusiveBaseCents, incomeRate));
  }, [billingMode, gross, withholdingVatRate, withholdingIncomeRate]);

  async function createBilling() {
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    if (!canCreate) {
      setError('Only a company Admin or Creator can create a billing.');
      return;
    }
    if (!projectId) {
      setError('Choose a project for this billing.');
      return;
    }
    if (!isOptionalDate(billingDate) || !billingDate) {
      setError('Enter the billing date as YYYY-MM-DD.');
      return;
    }
    if (!isOptionalDate(periodStart) || !isOptionalDate(periodEnd) || !isOptionalDate(dueDate)) {
      setError('Enter period and due dates as YYYY-MM-DD.');
      return;
    }
    if (periodStart && periodEnd && periodStart > periodEnd) {
      setError('Period start must be on or before period end.');
      return;
    }
    if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(gross.trim()) || Number(gross) <= 0) {
      setError('Enter a positive gross billing amount with up to two decimal places.');
      return;
    }
    const ratePattern = /^\d+(?:\.\d{1,6})?$/;
    if (!ratePattern.test(withholdingVatRate.trim()) || !ratePattern.test(withholdingIncomeRate.trim())
      || Number(withholdingVatRate) > 100 || Number(withholdingIncomeRate) > 100) {
      setError('Enter withholding rates between 0 and 100%.');
      return;
    }

    const payload: ProjectBillingCreatePayload = {
      project_id: projectId,
      contract_id: null,
      billing_date: billingDate,
      period_start: periodStart || null,
      period_end: periodEnd || null,
      due_date: dueDate || null,
      billing_type: billingType,
      billing_mode: billingMode,
      description: description.trim(),
      gross_amount: new Decimal(gross.trim()).toDecimalPlaces(2).toNumber(),
      withholding_vat_rate: Number(withholdingVatRate),
      withholding_income_tax_rate: Number(withholdingIncomeRate),
      adjustments: [],
      lines: [],
      idempotency_key: '',
    };
    const signature = JSON.stringify(payload);
    const idempotencyKey = request.current?.signature === signature
      ? request.current.key
      : Crypto.randomUUID();
    request.current = { signature, key: idempotencyKey };
    payload.idempotency_key = idempotencyKey;

    setSaving(true);
    setError(null);
    try {
      const { data, error: createError } = await supabase.rpc('create_project_billing', {
        p_payload: payload,
      });
      if (createError) throw createError;
      router.replace({ pathname: '/billing-detail', params: { id: data.id } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Billing could not be created.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>Billing & finance</Text>
        </Pressable>
        <PageHeading title="Create draft billing" subtitle="Create a project-level draft. An Admin or Creator must approve it before payment." />
        {error ? <Notice message={error} error /> : null}
        {!canCreate ? (
          <Notice message="Only a company Admin or Creator can create a billing." error />
        ) : loadingProjects ? (
          <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View>
        ) : projects.length === 0 ? (
          <Notice message="Add a project before creating a billing." />
        ) : (
          <>
            <Card style={styles.form}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Project</Text>
              <View style={styles.field}>
                <Text style={[styles.fieldLabel, { color: colors.text }]}>Project</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Project: ${selectedProject?.name ?? 'Choose project'}`}
                  onPress={() => setProjectPickerVisible(true)}
                  disabled={saving}
                  style={[styles.projectButton, { backgroundColor: colors.surface, borderColor: colors.line }]}
                >
                  <Text numberOfLines={1} style={[styles.projectLabel, { color: selectedProject ? colors.text : colors.muted }]}>
                    {selectedProject?.name ?? 'Choose project'}
                  </Text>
                  <Ionicons name="chevron-down" size={18} color={colors.muted} />
                </Pressable>
              </View>
              <ChoiceField
                label="Billing type"
                value={billingType}
                options={billingTypes}
                onChange={(value) => {
                  const match = billingTypes.find((option) => option.value === value);
                  if (match) setBillingType(match.value);
                }}
              />
              <ChoiceField
                label="Billing mode"
                value={billingMode}
                options={billingModes}
                onChange={(value) => {
                  const match = billingModes.find((option) => option.value === value);
                  if (match) setBillingMode(match.value);
                }}
              />
              <Notice message={billingMode === 'cumulative'
                ? 'Enter the cumulative gross-to-date. Previously approved billings are subtracted by the server.'
                : 'Enter this period’s gross billing. The server tracks cumulative totals separately.'} />
              <Field
                label="Billing date (YYYY-MM-DD)"
                value={billingDate}
                onChangeText={setBillingDate}
                placeholder="2026-01-31"
                autoCapitalize="none"
              />
              <Field
                label="Period start (optional)"
                value={periodStart}
                onChangeText={setPeriodStart}
                placeholder="YYYY-MM-DD"
                autoCapitalize="none"
              />
              <Field
                label="Period end (optional)"
                value={periodEnd}
                onChangeText={setPeriodEnd}
                placeholder="YYYY-MM-DD"
                autoCapitalize="none"
              />
              <Field
                label="Due date (optional)"
                value={dueDate}
                onChangeText={setDueDate}
                placeholder="YYYY-MM-DD"
                autoCapitalize="none"
              />
              <Field
                label="Description"
                value={description}
                onChangeText={setDescription}
                autoCapitalize="sentences"
              />
              <Field
                label="Gross amount (PHP)"
                value={gross}
                onChangeText={setGross}
                keyboardType="decimal-pad"
                placeholder="0.00"
              />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Withholding</Text>
              <Text style={[styles.help, { color: colors.muted }]}>
                Defaults match the desktop billing form. Final amounts are calculated and validated by Supabase.
              </Text>
              <View style={styles.rateRow}>
                <View style={styles.rateField}>
                  <Field
                    label="Final VAT withholding (%)"
                    value={withholdingVatRate}
                    onChangeText={setWithholdingVatRate}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={styles.rateField}>
                  <Field
                    label="Income tax withholding (%)"
                    value={withholdingIncomeRate}
                    onChangeText={setWithholdingIncomeRate}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              {previewNetCents !== null ? (
                <View style={[styles.preview, { backgroundColor: colors.surfaceMuted }]}>
                  <Text style={[styles.help, { color: colors.muted }]}>Estimated net before adjustments</Text>
                  <Text style={[styles.previewValue, { color: colors.text }]}>
                    {formatPeso(new Decimal(previewNetCents).div(100))}
                  </Text>
                </View>
              ) : null}
              <ActionButton
                title="Create draft billing"
                onPress={() => { void createBilling(); }}
                loading={saving}
                disabled={!projectId || loadingProjects}
              />
            </Card>
          </>
        )}
      </ScrollView>

      <Modal
        visible={projectPickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setProjectPickerVisible(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityLabel="Close project picker"
            style={styles.modalBackdrop}
            onPress={() => setProjectPickerVisible(false)}
          />
          <View style={[styles.modalSheet, { backgroundColor: colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Choose project</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close project picker"
                onPress={() => setProjectPickerVisible(false)}
                hitSlop={10}
              >
                <Ionicons name="close" size={24} color={colors.muted} />
              </Pressable>
            </View>
            <TextInput
              accessibilityLabel="Search projects"
              value={projectQuery}
              onChangeText={setProjectQuery}
              placeholder="Search projects"
              placeholderTextColor={colors.muted}
              style={[styles.searchInput, { color: colors.text, borderColor: colors.line }]}
              returnKeyType="search"
            />
            <FlatList
              data={filteredProjects}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={(
                <Text style={[styles.help, { color: colors.muted, padding: 16 }]}>No projects match your search.</Text>
              )}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setProjectId(item.id);
                    setProjectPickerVisible(false);
                  }}
                  style={[styles.projectOption, { borderBottomColor: colors.line }]}
                >
                  <View style={styles.optionCopy}>
                    <Text style={[styles.projectOptionTitle, { color: colors.text }]}>{item.name}</Text>
                    <Text style={[styles.help, { color: colors.muted }]}>
                      Contract amount {formatPeso(item.contract_amount)}
                    </Text>
                  </View>
                  {projectId === item.id ? <Ionicons name="checkmark" size={20} color={colors.accent} /> : null}
                </Pressable>
              )}
            />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 16, paddingBottom: 32 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  loading: { minHeight: 140, alignItems: 'center', justifyContent: 'center' },
  form: { gap: 14 },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  field: { gap: 7 },
  fieldLabel: { fontSize: 14, fontWeight: '600' },
  projectButton: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10 },
  projectLabel: { flex: 1, fontSize: 16 },
  help: { fontSize: 14, lineHeight: 20 },
  rateRow: { flexDirection: 'row', gap: 10 },
  rateField: { flex: 1 },
  preview: { padding: 12, borderRadius: 10, gap: 3 },
  previewValue: { fontSize: 18, fontWeight: '700' },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: '#00000066' },
  modalSheet: { maxHeight: '85%', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 16, paddingHorizontal: 18, paddingBottom: 24 },
  modalHeader: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  searchInput: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16, marginBottom: 8 },
  projectOption: { minHeight: 62, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  optionCopy: { flex: 1, gap: 2 },
  projectOptionTitle: { fontSize: 15, fontWeight: '600' },
});
