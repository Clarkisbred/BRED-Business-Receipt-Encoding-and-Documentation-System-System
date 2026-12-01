import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Decimal } from 'decimal.js';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import type { ProjectPaymentRow, ProjectBillingCollectionRow } from '../src/types/database';
import { ActionButton, Card, ChoiceField, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';
import { formatPeso } from '../src/utils/financial';

type RangeView = 'monthly' | 'quarterly' | 'yearly';

interface CashFlowPeriod {
  key: string;
  collections: Decimal;
  payments: Decimal;
  net: Decimal;
}

interface QueryResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

const pageSize = 500;
const rangeOptions: { label: string; value: RangeView }[] = [
  { label: 'Monthly', value: 'monthly' },
  { label: 'Quarterly', value: 'quarterly' },
  { label: 'Yearly', value: 'yearly' },
];

async function readAllPages<T>(
  readPage: (from: number, to: number) => PromiseLike<QueryResult<T>>,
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

function periodKey(date: string, range: RangeView): string | null {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  if (range === 'yearly') return String(year);
  if (range === 'quarterly') return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
  return `${year}-${String(month).padStart(2, '0')}`;
}

function formatPeriod(value: string, range: RangeView): string {
  if (range === 'yearly') return value;
  if (range === 'quarterly') return value.replace('-', ' · Quarter ');
  const [year, month] = value.split('-').map(Number);
  if (!year || !month) return value;
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function aggregateCashFlow(
  collections: ProjectBillingCollectionRow[],
  payments: ProjectPaymentRow[],
  range: RangeView,
): CashFlowPeriod[] {
  const totals = new Map<string, { collections: Decimal; payments: Decimal }>();
  const ensure = (key: string) => {
    const current = totals.get(key) ?? { collections: new Decimal(0), payments: new Decimal(0) };
    totals.set(key, current);
    return current;
  };
  for (const collection of collections) {
    const key = periodKey(collection.collection_date, range);
    if (!key) continue;
    const current = ensure(key);
    current.collections = current.collections.plus(collection.amount || 0);
  }
  for (const payment of payments) {
    if (!payment.approved) continue;
    const key = periodKey(payment.payment_date, range);
    if (!key) continue;
    const current = ensure(key);
    current.payments = current.payments.plus(payment.amount || 0);
  }
  return [...totals.entries()]
    .map(([key, amount]) => ({
      key,
      collections: amount.collections,
      payments: amount.payments,
      net: amount.collections.minus(amount.payments),
    }))
    .sort((left, right) => right.key.localeCompare(left.key));
}

export default function CashFlowScreen() {
  const colors = useAppTheme();
  const [collections, setCollections] = useState<ProjectBillingCollectionRow[]>([]);
  const [payments, setPayments] = useState<ProjectPaymentRow[]>([]);
  const [range, setRange] = useState<RangeView>('monthly');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    const client = supabase;
    if (!client) {
      setLoading(false);
      setError('Supabase is not configured.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [collectionRows, paymentRows] = await Promise.all([
        readAllPages((from, to) => client
          .from('project_billing_collections')
          .select('id,company_id,billing_id,collection_date,amount,payment_method,reference_number,bank_reference,supporting_document_path,remarks,created_at')
          .order('collection_date', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)),
        readAllPages((from, to) => client
          .from('project_payments')
          .select('id,company_id,payment_date,amount,approved')
          .eq('approved', true)
          .order('payment_date', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)),
      ]);
      setCollections(collectionRows);
      setPayments(paymentRows);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Cash-flow data could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const periods = useMemo(() => aggregateCashFlow(collections, payments, range), [collections, payments, range]);
  const totals = useMemo(() => periods.reduce((result, period) => ({
    collections: result.collections.plus(period.collections),
    payments: result.payments.plus(period.payments),
    net: result.net.plus(period.net),
  }), {
    collections: new Decimal(0),
    payments: new Decimal(0),
    net: new Decimal(0),
  }), [periods]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>More</Text>
        </Pressable>
        <PageHeading title="Cash flow" subtitle="Collections less approved supplier payments." />
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Reload cash flow" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        <ChoiceField
          label="View by"
          value={range}
          options={rangeOptions}
          onChange={(value) => {
            const option = rangeOptions.find((item) => item.value === value);
            if (option) setRange(option.value);
          }}
        />
        {loading ? (
          <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View>
        ) : (
          <>
            <View style={styles.metrics}>
              <Card style={styles.metricCard}>
                <Text style={[styles.metricLabel, { color: colors.muted }]}>Collections</Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>{formatPeso(totals.collections.toNumber())}</Text>
              </Card>
              <Card style={styles.metricCard}>
                <Text style={[styles.metricLabel, { color: colors.muted }]}>Approved payments</Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>{formatPeso(totals.payments.toNumber())}</Text>
              </Card>
            </View>
            <Card style={styles.netCard}>
              <View style={[styles.netIcon, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="swap-vertical-outline" size={20} color={colors.accent} />
              </View>
              <View style={styles.netCopy}>
                <Text style={[styles.metricLabel, { color: colors.muted }]}>Net cash flow · all periods</Text>
                <Text style={[styles.netValue, { color: totals.net.isNegative() ? colors.danger : colors.success }]}>
                  {formatPeso(totals.net.toNumber())}
                </Text>
              </View>
            </Card>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Cash flow by {range.replace('ly', '')}</Text>
            {periods.length ? periods.slice(0, 24).map((period) => (
              <Card key={period.key} style={styles.periodCard}>
                <View style={styles.periodHeading}>
                  <Text style={[styles.periodTitle, { color: colors.text }]}>{formatPeriod(period.key, range)}</Text>
                  <Text style={[
                    styles.periodNet,
                    { color: period.net.isNegative() ? colors.danger : colors.success },
                  ]}>
                    {formatPeso(period.net.toNumber())}
                  </Text>
                </View>
                <View style={styles.periodTotals}>
                  <View style={styles.periodColumn}>
                    <Text style={[styles.rowLabel, { color: colors.muted }]}>Collections</Text>
                    <Text style={[styles.rowValue, { color: colors.text }]}>{formatPeso(period.collections.toNumber())}</Text>
                  </View>
                  <View style={styles.periodColumn}>
                    <Text style={[styles.rowLabel, { color: colors.muted }]}>Approved payments</Text>
                    <Text style={[styles.rowValue, { color: colors.text }]}>{formatPeso(period.payments.toNumber())}</Text>
                  </View>
                </View>
              </Card>
            )) : (
              <Card>
                <Text style={[styles.periodTitle, { color: colors.text }]}>No cash-flow records</Text>
                <Text style={[styles.rowLabel, { color: colors.muted }]}>
                  Cash flow appears after billing collections or approved supplier payments are recorded.
                </Text>
              </Card>
            )}
            {periods.length > 24 ? (
              <Text style={[styles.rowLabel, { color: colors.muted }]}>Showing the 24 most recent periods.</Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 14, paddingBottom: 36 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  loading: { minHeight: 160, alignItems: 'center', justifyContent: 'center' },
  metrics: { flexDirection: 'row', gap: 10 },
  metricCard: { flex: 1, minHeight: 86, justifyContent: 'center', gap: 5 },
  metricLabel: { fontSize: 12, lineHeight: 17 },
  metricValue: { fontSize: 15, fontWeight: '700' },
  netCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  netIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  netCopy: { flex: 1, gap: 3 },
  netValue: { fontSize: 20, fontWeight: '700' },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginTop: 4 },
  periodCard: { gap: 10 },
  periodHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  periodTitle: { fontSize: 15, fontWeight: '700', flex: 1 },
  periodNet: { fontSize: 15, fontWeight: '700' },
  periodTotals: { flexDirection: 'row', gap: 12 },
  periodColumn: { flex: 1, gap: 3 },
  rowLabel: { fontSize: 12, lineHeight: 18 },
  rowValue: { fontSize: 13, fontWeight: '600' },
});
