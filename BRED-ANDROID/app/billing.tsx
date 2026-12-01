import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Decimal } from 'decimal.js';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import type {
  ProjectBillingAgingRow,
  ProjectBillingAdjustmentRow,
  ProjectBillingRetentionReleaseRow,
  RetentionLedgerRow,
} from '../src/types/database';
import { formatPeso } from '../src/utils/financial';
import { ActionButton, Card, ChoiceField, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

type BillingFilter = 'All' | 'Outstanding' | 'Overdue' | 'Paid';

interface BillingCardRow {
  id: string;
  number: string;
  project: string;
  submittedDate: string | null;
  dueDate: string | null;
  status: string;
  grossAmount: Decimal;
  outstanding: Decimal;
  overdue: boolean;
}

interface BillingDashboardData {
  rows: BillingCardRow[];
  gross: Decimal;
  collections: Decimal;
  receivable: Decimal;
  overdueCount: number;
}

interface PageResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

const pageSize = 500;
const filterOptions: { label: string; value: BillingFilter }[] = [
  { label: 'All', value: 'All' },
  { label: 'Outstanding', value: 'Outstanding' },
  { label: 'Overdue', value: 'Overdue' },
  { label: 'Paid', value: 'Paid' },
];
const excludedStatuses = new Set(['Draft', 'Submitted', 'Under Review', 'Cancelled']);

async function readAllPages<T>(
  readPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const result = await readPage(from, from + pageSize - 1);
    if (result.error) throw new Error(result.error.message);
    const page = result.data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

function localDate(): string {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function nonNegative(value: number | string): Decimal {
  const parsed = new Decimal(value || 0);
  return Decimal.max(parsed, 0);
}

function calculateDashboard(
  billingRows: ProjectBillingAgingRow[],
  projects: { id: string; name: string }[],
  adjustments: ProjectBillingAdjustmentRow[],
  releases: ProjectBillingRetentionReleaseRow[],
  legacyRetention: RetentionLedgerRow[],
): BillingDashboardData {
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const included = billingRows.filter((billing) => !excludedStatuses.has(billing.status));
  const billingProjects = new Map(included.map((billing) => [billing.id, billing.project_id]));
  const retentionHeld = new Map<string, Decimal>();
  const retentionReleased = new Map<string, Decimal>();

  for (const adjustment of adjustments) {
    const projectId = billingProjects.get(adjustment.billing_id);
    if (projectId && adjustment.adjustment_type.toLowerCase() === 'retention'
      && adjustment.approval_status === 'Approved') {
      retentionHeld.set(projectId, (retentionHeld.get(projectId) ?? new Decimal(0)).plus(adjustment.amount));
    }
  }
  for (const release of releases) {
    retentionReleased.set(
      release.project_id,
      (retentionReleased.get(release.project_id) ?? new Decimal(0)).plus(release.amount),
    );
  }
  for (const legacy of legacyRetention) {
    retentionHeld.set(
      legacy.project_id,
      (retentionHeld.get(legacy.project_id) ?? new Decimal(0)).plus(legacy.held_amount),
    );
    retentionReleased.set(
      legacy.project_id,
      (retentionReleased.get(legacy.project_id) ?? new Decimal(0)).plus(legacy.released_amount),
    );
  }

  const outstandingByBilling = new Map(billingRows.map((billing) => [
    billing.id,
    nonNegative(billing.outstanding_amount),
  ]));
  const today = localDate();
  const gross = included.reduce((sum, billing) => sum.plus(billing.gross_amount), new Decimal(0));
  let collections = included.reduce((sum, billing) => sum.plus(billing.collected_amount), new Decimal(0));
  let receivable = included.reduce(
    (sum, billing) => sum.plus(outstandingByBilling.get(billing.id) ?? new Decimal(0)),
    new Decimal(0),
  );
  const overdueCount = included.filter((billing) =>
    billing.status === 'Overdue'
    || ((outstandingByBilling.get(billing.id) ?? new Decimal(0)).greaterThan(0)
      && Boolean(billing.due_date && billing.due_date < today))).length;

  const releaseTotal = [...retentionReleased.values()].reduce(
    (sum, amount) => sum.plus(amount),
    new Decimal(0),
  );
  collections = collections.plus(releaseTotal);
  const projectIds = new Set(included.map((billing) => billing.project_id));
  for (const projectId of projectIds) {
    const held = retentionHeld.get(projectId) ?? new Decimal(0);
    const released = retentionReleased.get(projectId) ?? new Decimal(0);
    receivable = receivable.plus(Decimal.max(held.minus(released), 0));
  }

  const rows = billingRows.map((billing) => {
    const outstanding = outstandingByBilling.get(billing.id) ?? new Decimal(0);
    return {
      id: billing.id,
      number: billing.billing_number,
      project: projectNames.get(billing.project_id) ?? 'Project unavailable',
      submittedDate: billing.submitted_date,
      dueDate: billing.due_date,
      status: billing.status,
      grossAmount: new Decimal(billing.gross_amount || 0),
      outstanding,
      overdue: billing.status === 'Overdue'
        || (outstanding.greaterThan(0) && Boolean(billing.due_date && billing.due_date < today)),
    };
  });

  return { rows, gross, collections, receivable, overdueCount };
}

function statusColor(status: string, colors: ReturnType<typeof useAppTheme>): string {
  if (status === 'Overdue') return colors.danger;
  if (status === 'Paid' || status === 'Certified') return colors.success;
  if (status === 'Draft' || status === 'Under Review') return colors.muted;
  return colors.accent;
}

export default function BillingScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const canCreateBilling = profile?.role === 'admin' || profile?.role === 'creator';
  const [data, setData] = useState<BillingDashboardData | null>(null);
  const [filter, setFilter] = useState<BillingFilter>('All');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    const client = supabase;
    if (!client) return;
    setLoading(true);
    setError(null);
    try {
      const [billingRows, projectResult, adjustments, releases, legacyRetention] = await Promise.all([
        readAllPages((from, to) => client
          .from('project_billing_aging')
          .select('id,company_id,project_id,billing_number,submitted_date,due_date,status,gross_amount,net_amount,collected_amount,outstanding_amount')
          .order('billing_number', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)),
        readAllPages((from, to) => client
          .from('projects')
          .select('id,name')
          .order('name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)),
        readAllPages((from, to) => client
          .from('project_billing_adjustments')
          .select('id,company_id,billing_id,adjustment_type,amount,approval_status')
          .order('id', { ascending: true })
          .range(from, to)),
        readAllPages((from, to) => client
          .from('project_billing_retention_releases')
          .select('id,company_id,project_id,amount')
          .order('id', { ascending: true })
          .range(from, to)),
        readAllPages((from, to) => client
          .from('retention_ledger')
          .select('id,company_id,project_id,held_amount,released_amount')
          .order('id', { ascending: true })
          .range(from, to)),
      ]);
      setData(calculateDashboard(
        billingRows,
        projectResult,
        adjustments,
        releases,
        legacyRetention,
      ));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Billing and finance data could not be loaded.');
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
    if (!data) return [];
    const search = query.trim().toLocaleLowerCase();
    return data.rows.filter((billing) => {
      const matchesFilter = filter === 'All'
        || filter === 'Outstanding' && !excludedStatuses.has(billing.status) && billing.outstanding.greaterThan(0)
        || filter === 'Overdue' && billing.overdue
        || filter === 'Paid' && billing.status === 'Paid';
      const matchesSearch = !search
        || billing.number.toLocaleLowerCase().includes(search)
        || billing.project.toLocaleLowerCase().includes(search);
      return matchesFilter && matchesSearch;
    }).sort((left, right) => {
      if (!left.dueDate) return 1;
      if (!right.dueDate) return -1;
      return left.dueDate.localeCompare(right.dueDate);
    });
  }, [data, filter, query]);

  return (
    <Screen>
      <View style={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Text style={[styles.backText, { color: colors.accent }]}>‹ More</Text>
        </Pressable>
        <PageHeading title="Billing & finance" subtitle="Certified billing position, collections, and receivables." />
        {canCreateBilling ? (
          <ActionButton
            title="Create draft billing"
            onPress={() => router.push('/billing-create')}
            secondary
          />
        ) : null}
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Reload billing data" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : data ? (
          <>
            <View style={styles.metrics}>
              <Card style={styles.metricCard}>
                <Text style={[styles.metricLabel, { color: colors.muted }]}>Gross billings</Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>{formatPeso(data.gross)}</Text>
              </Card>
              <Card style={styles.metricCard}>
                <Text style={[styles.metricLabel, { color: colors.muted }]}>Collections</Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>{formatPeso(data.collections)}</Text>
              </Card>
            </View>
            <View style={styles.metrics}>
              <Card style={styles.metricCard}>
                <Text style={[styles.metricLabel, { color: colors.muted }]}>Receivables incl. retention</Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>{formatPeso(data.receivable)}</Text>
              </Card>
              <Card style={styles.metricCard}>
                <Text style={[styles.metricLabel, { color: colors.muted }]}>Overdue billings</Text>
                <Text style={[styles.metricValue, { color: data.overdueCount ? colors.danger : colors.text }]}>{data.overdueCount}</Text>
              </Card>
            </View>
            <View style={[styles.searchWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <Ionicons name="search-outline" size={18} color={colors.muted} />
              <TextInput
                accessibilityLabel="Search billings"
                value={query}
                onChangeText={setQuery}
                placeholder="Billing number or project"
                placeholderTextColor={colors.muted}
                style={[styles.search, { color: colors.text }]}
                returnKeyType="search"
              />
            </View>
            <ChoiceField label="Show billings" value={filter} options={filterOptions} onChange={(value) => {
              const match = filterOptions.find((option) => option.value === value);
              if (match) setFilter(match.value);
            }} />
            <ScrollView contentContainerStyle={styles.list}>
              {visible.length ? visible.map((billing) => (
                <Pressable
                  key={billing.id}
                  accessibilityRole="button"
                  accessibilityLabel={`View billing ${billing.number}`}
                  onPress={() => router.push({ pathname: '/billing-detail', params: { id: billing.id } })}
                >
                <Card>
                  <View style={styles.billingHeading}>
                    <View style={styles.billingCopy}>
                      <Text style={[styles.billingNumber, { color: colors.text }]}>{billing.number}</Text>
                      <Text style={[styles.meta, { color: colors.muted }]}>{billing.project}</Text>
                    </View>
                    <Text style={[styles.status, { color: statusColor(billing.overdue ? 'Overdue' : billing.status, colors) }]}>
                      {billing.overdue && billing.status !== 'Overdue' ? 'Overdue' : billing.status}
                    </Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                  </View>
                  <View style={styles.amountRow}>
                    <View style={styles.amountColumn}>
                      <Text style={[styles.meta, { color: colors.muted }]}>Gross</Text>
                      <Text style={[styles.amount, { color: colors.text }]}>{formatPeso(billing.grossAmount)}</Text>
                    </View>
                    <View style={styles.amountColumn}>
                      <Text style={[styles.meta, { color: colors.muted }]}>Outstanding</Text>
                      <Text style={[styles.amount, { color: billing.outstanding.greaterThan(0) ? colors.danger : colors.text }]}>
                        {formatPeso(billing.outstanding)}
                      </Text>
                    </View>
                  </View>
                  {billing.dueDate ? <Text style={[styles.meta, { color: colors.muted }]}>Due {billing.dueDate}</Text> : null}
                </Card>
                </Pressable>
              )) : (
                <Card>
                  <Text style={[styles.billingNumber, { color: colors.text }]}>{data.rows.length ? 'No matching billings' : 'No billings recorded'}</Text>
                  <Text style={[styles.meta, { color: colors.muted }]}>
                    {data.rows.length ? 'Try another search or status filter.' : 'Billing totals will appear after your company records a project billing.'}
                  </Text>
                </Card>
              )}
            </ScrollView>
          </>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, padding: 20, gap: 12 },
  back: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  metrics: { flexDirection: 'row', gap: 10 },
  metricCard: { flex: 1, minHeight: 88, justifyContent: 'center' },
  metricLabel: { fontSize: 12, lineHeight: 17 },
  metricValue: { fontSize: 17, fontWeight: '700' },
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  list: { gap: 10, paddingBottom: 24 },
  billingHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  billingCopy: { flex: 1, gap: 3 },
  billingNumber: { fontSize: 16, fontWeight: '700' },
  status: { fontSize: 13, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 19 },
  amountRow: { flexDirection: 'row', gap: 16 },
  amountColumn: { flex: 1, gap: 3 },
  amount: { fontSize: 14, fontWeight: '700' },
});
