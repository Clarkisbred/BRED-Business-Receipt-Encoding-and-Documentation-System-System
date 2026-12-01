import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Decimal } from 'decimal.js';
import { supabase } from '../src/lib/supabase';
import { formatPeso, receiptSubtotal, receiptTotal } from '../src/utils/financial';
import { ActionButton, Card, ChoiceField, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

type ReportGroup = 'project' | 'supplier' | 'month';

interface ReceiptReportEntry {
  id: string;
  receiptNo: string;
  date: string;
  supplier: string;
  project: string;
  total: string;
}

interface ReceiptReportSource {
  id: string;
  receipt_no: string;
  receipt_date: string;
  supplier_id: string;
  project_id: string | null;
  discount: number;
  vat: number;
  additional_charges: number;
}

interface ReceiptReportItem {
  receipt_id: string;
  quantity: number;
  unit_price: number;
}

interface GroupTotal {
  label: string;
  count: number;
  amount: Decimal;
}

const groupOptions = [
  { label: 'By project', value: 'project' },
  { label: 'By supplier', value: 'supplier' },
  { label: 'By month', value: 'month' },
];

function isOptionalIsoDate(value: string): boolean {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function csvCell(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export default function ReportsScreen() {
  const colors = useAppTheme();
  const [receipts, setReceipts] = useState<ReceiptReportEntry[]>([]);
  const [group, setGroup] = useState<ReportGroup>('project');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [appliedFromDate, setAppliedFromDate] = useState('');
  const [appliedToDate, setAppliedToDate] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    try {
      const sourceReceipts: ReceiptReportSource[] = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error: receiptError } = await supabase
          .from('receipts')
          .select('id,receipt_no,receipt_date,supplier_id,project_id,discount,vat,additional_charges')
          .order('receipt_date', { ascending: true })
          .order('id', { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (receiptError) throw receiptError;
        const page = data ?? [];
        sourceReceipts.push(...page);
        if (page.length < pageSize) break;
      }

      const [supplierResult, projectResult] = await Promise.all([
        supabase.from('suppliers').select('id,business_name').order('business_name').limit(1000),
        supabase.from('projects').select('id,name').order('name').limit(1000),
      ]);
      if (supplierResult.error) throw supplierResult.error;
      if (projectResult.error) throw projectResult.error;
      const supplierNames = new Map((supplierResult.data ?? []).map((supplier) => [supplier.id, supplier.business_name]));
      const projectNames = new Map((projectResult.data ?? []).map((project) => [project.id, project.name]));

      const itemsByReceipt = new Map<string, ReceiptReportItem[]>();
      const receiptIds = sourceReceipts.map((receipt) => receipt.id);
      for (let offset = 0; offset < receiptIds.length; offset += 200) {
        const ids = receiptIds.slice(offset, offset + 200);
        const { data, error: itemsError } = await supabase
          .from('receipt_items')
          .select('receipt_id,quantity,unit_price')
          .in('receipt_id', ids);
        if (itemsError) throw itemsError;
        for (const item of data ?? []) {
          const current = itemsByReceipt.get(item.receipt_id) ?? [];
          current.push(item);
          itemsByReceipt.set(item.receipt_id, current);
        }
      }

      setReceipts(sourceReceipts.map((receipt) => {
        const subtotal = receiptSubtotal(itemsByReceipt.get(receipt.id) ?? []);
        const total = receiptTotal(subtotal, receipt.discount, receipt.vat, receipt.additional_charges);
        return {
          id: receipt.id,
          receiptNo: receipt.receipt_no,
          date: receipt.receipt_date,
          supplier: supplierNames.get(receipt.supplier_id) ?? 'Removed supplier',
          project: receipt.project_id ? projectNames.get(receipt.project_id) ?? 'Removed project' : 'Unassigned',
          total: total.toFixed(2),
        };
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Reports could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]));

  const filtered = useMemo(() => receipts.filter((receipt) =>
    (!appliedFromDate || receipt.date >= appliedFromDate)
      && (!appliedToDate || receipt.date <= appliedToDate)), [appliedFromDate, appliedToDate, receipts]);

  const totals = useMemo(() => {
    const groups = new Map<string, GroupTotal>();
    for (const receipt of filtered) {
      const label = group === 'project'
        ? receipt.project
        : group === 'supplier'
          ? receipt.supplier
          : receipt.date.slice(0, 7);
      const current = groups.get(label) ?? { label, count: 0, amount: new Decimal(0) };
      current.count += 1;
      current.amount = current.amount.plus(receipt.total);
      groups.set(label, current);
    }
    return [...groups.values()].sort((left, right) => group === 'month'
      ? left.label.localeCompare(right.label)
      : right.amount.comparedTo(left.amount) || left.label.localeCompare(right.label));
  }, [filtered, group]);

  const grandTotal = useMemo(
    () => filtered.reduce((sum, receipt) => sum.plus(receipt.total), new Decimal(0)),
    [filtered],
  );

  function applyDateFilter() {
    if (!isOptionalIsoDate(fromDate) || !isOptionalIsoDate(toDate)) {
      setError('Use valid dates in YYYY-MM-DD format.');
    } else if (fromDate && toDate && fromDate > toDate) {
      setError('The start date must be on or before the end date.');
    } else {
      setError(null);
      setAppliedFromDate(fromDate);
      setAppliedToDate(toDate);
    }
  }

  async function shareCsv() {
    if (error) return;
    setSharing(true);
    try {
      const csv = [
        'Report,Group,Receipt count,Total PHP',
        ...totals.map((item) => [
          csvCell(groupOptions.find((option) => option.value === group)?.label ?? group),
          csvCell(item.label),
          String(item.count),
          item.amount.toFixed(2),
        ].join(',')),
      ].join('\r\n');
      await Share.share({ title: 'BRED receipt report', message: csv });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Report could not be shared.');
    } finally {
      setSharing(false);
    }
  }

  return (
    <Screen>
      <View style={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Text style={[styles.backText, { color: colors.accent }]}>‹ More</Text>
        </Pressable>
        <PageHeading title="Reports" subtitle="Review receipt spend by project, supplier, or month." />
        <ChoiceField label="Group totals" value={group} options={groupOptions} onChange={(value) => {
          if (value === 'project' || value === 'supplier' || value === 'month') setGroup(value);
        }} />
        <View style={styles.dateFields}>
          <View style={styles.dateField}><Field label="From (YYYY-MM-DD)" value={fromDate} onChangeText={setFromDate} placeholder="Optional" /></View>
          <View style={styles.dateField}><Field label="To (YYYY-MM-DD)" value={toDate} onChangeText={setToDate} placeholder="Optional" /></View>
        </View>
        <ActionButton title="Apply date range" onPress={applyDateFilter} secondary />
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Reload report" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <>
            <Card>
              <Text style={[styles.metricLabel, { color: colors.muted }]}>
                {appliedFromDate || appliedToDate ? 'Filtered receipts' : 'All receipts'}
              </Text>
              <Text style={[styles.metricValue, { color: colors.text }]}>{filtered.length}</Text>
              <Text style={[styles.metricLabel, { color: colors.muted }]}>Receipt spend</Text>
              <Text style={[styles.total, { color: colors.text }]}>{formatPeso(grandTotal)}</Text>
            </Card>
            <ActionButton title="Share CSV summary" onPress={() => { void shareCsv(); }} loading={sharing} disabled={!totals.length} secondary />
            <ScrollView contentContainerStyle={styles.list}>
              {totals.length ? totals.map((item) => (
                <Card key={item.label}>
                  <View style={styles.row}>
                    <Text style={[styles.label, { color: colors.text }]}>{item.label}</Text>
                    <Text style={[styles.amount, { color: colors.text }]}>{formatPeso(item.amount)}</Text>
                  </View>
                  <Text style={[styles.count, { color: colors.muted }]}>{item.count} {item.count === 1 ? 'receipt' : 'receipts'}</Text>
                </Card>
              )) : (
                <Card><Text style={[styles.count, { color: colors.muted }]}>No receipts match this date range.</Text></Card>
              )}
            </ScrollView>
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, padding: 20, gap: 12 },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  dateFields: { flexDirection: 'row', gap: 10 },
  dateField: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { gap: 10, paddingBottom: 24 },
  metricLabel: { fontSize: 13, fontWeight: '600' },
  metricValue: { fontSize: 24, fontWeight: '700' },
  total: { fontSize: 20, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  label: { flex: 1, fontSize: 15, fontWeight: '600' },
  amount: { fontSize: 15, fontWeight: '700', textAlign: 'right' },
  count: { fontSize: 13, lineHeight: 19 },
});
