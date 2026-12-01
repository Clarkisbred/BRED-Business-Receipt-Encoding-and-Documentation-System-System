import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../src/lib/supabase';
import { useAuth } from '../../src/auth/AuthProvider';
import { Card, LoadingState, Notice, Screen } from '../../src/ui/components';
import { useAppTheme } from '../../src/ui/theme';
import { formatPeso, receiptSubtotal, receiptTotal } from '../../src/utils/financial';

interface RecentReceipt {
  id: string;
  receipt_no: string;
  receipt_date: string;
  discount: number;
  vat: number;
  additional_charges: number;
  supplier_id: string;
  receipt_items: { quantity: number; unit_price: number }[];
}

function monthStart() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
}

export default function DashboardScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const [receiptCount, setReceiptCount] = useState<number | null>(null);
  const [monthReceiptCount, setMonthReceiptCount] = useState(0);
  const [recent, setRecent] = useState<RecentReceipt[]>([]);
  const [supplierNames, setSupplierNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(Boolean(supabase));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');
  const firstName = profile?.fullName.trim().split(/\s+/)[0] || 'there';

  const load = useCallback(async () => {
    if (!supabase) {
      setError('Supabase is not configured.');
      setLoading(false);
      setRefreshing(false);
      return;
    }

    setError(null);
    const [countResult, monthResult, recentResult] = await Promise.all([
      supabase.from('receipts').select('id', { count: 'exact', head: true }),
      supabase
        .from('receipts')
        .select('id', { count: 'exact', head: true })
        .gte('receipt_date', monthStart()),
      supabase
        .from('receipts')
        .select('id,receipt_no,receipt_date,discount,vat,additional_charges,supplier_id')
        .order('receipt_date', { ascending: false })
        .limit(5),
    ]);

    const requestError = countResult.error ?? monthResult.error ?? recentResult.error;
    if (requestError) {
      setError(requestError.message);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const recentReceipts = recentResult.data ?? [];
    const recentIds = recentReceipts.map((receipt) => receipt.id);
    const { data: recentItems, error: itemsError } = recentIds.length
      ? await supabase.from('receipt_items').select('receipt_id,quantity,unit_price').in('receipt_id', recentIds)
      : { data: [], error: null };
    if (itemsError) {
      setError(itemsError.message);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    const itemsByReceipt = new Map<string, { quantity: number; unit_price: number }[]>();
    for (const item of recentItems ?? []) {
      const currentItems = itemsByReceipt.get(item.receipt_id) ?? [];
      currentItems.push({ quantity: item.quantity, unit_price: item.unit_price });
      itemsByReceipt.set(item.receipt_id, currentItems);
    }
    const rows = recentReceipts.map((receipt) => ({
      ...receipt,
      receipt_items: itemsByReceipt.get(receipt.id) ?? [],
    }));
    setReceiptCount(countResult.count ?? 0);
    setMonthReceiptCount(monthResult.count ?? 0);
    setRecent(rows);

    const supplierIds = [...new Set(rows.map((receipt) => receipt.supplier_id))];
    if (supplierIds.length > 0) {
      const { data: suppliers, error: supplierError } = await supabase
        .from('suppliers')
        .select('id,business_name')
        .in('id', supplierIds);
      if (supplierError) {
        setError(supplierError.message);
      } else {
        setSupplierNames(Object.fromEntries((suppliers ?? []).map((supplier) => [supplier.id, supplier.business_name])));
      }
    } else {
      setSupplierNames({});
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  if (loading) {
    return <Screen><LoadingState label="Loading your dashboard…" /></Screen>;
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => {
          setRefreshing(true);
          void load();
        }} tintColor={colors.accent} />}
      >
        <View style={styles.welcome}>
          <Text style={[styles.eyebrow, { color: colors.accent }]}>BRED · {profile?.role ?? 'team'}</Text>
          <Text style={[styles.title, { color: colors.text }]}>Good day, {firstName}</Text>
          <Text style={[styles.subtitle, { color: colors.muted }]}>{profile?.companyName ?? 'Your company'}</Text>
        </View>
        {error ? (
          <View style={styles.error}>
            <Notice message={error} error />
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setLoading(true);
                void load();
              }}
              style={[styles.retry, { borderColor: colors.line }]}
            >
              <Text style={[styles.retryText, { color: colors.accent }]}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
        <Link href="/receipts/new" asChild>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.primaryAction,
              { backgroundColor: colors.accentDark },
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.actionIcon, { backgroundColor: colors.surface }]}>
              <Ionicons name="receipt-outline" size={23} color={colors.accent} />
            </View>
            <View style={styles.actionCopy}>
              <Text style={[styles.actionTitle, { color: colors.background }]}>Record a receipt</Text>
              <Text style={[styles.actionSubtitle, { color: colors.background }]}>
                Add a purchase and its documents
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={21} color={colors.background} />
          </Pressable>
        </Link>

        <View style={styles.metrics}>
          <Card style={styles.metricCard}>
            <Text style={[styles.metricLabel, { color: colors.muted }]}>Receipts this month</Text>
            <Text style={[styles.metricValue, { color: colors.text }]}>{monthReceiptCount}</Text>
          </Card>
          <Card style={styles.metricCard}>
            <Text style={[styles.metricLabel, { color: colors.muted }]}>All receipts</Text>
            <Text style={[styles.metricValue, { color: colors.text }]}>{receiptCount ?? '—'}</Text>
          </Card>
        </View>

        <View style={styles.sectionHeading}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Recent receipts</Text>
          <Link href="/(tabs)/receipts" style={[styles.link, { color: colors.accent }]}>See all</Link>
        </View>
        {recent.length ? recent.map((receipt) => {
          const subtotal = receiptSubtotal(receipt.receipt_items ?? []);
          const total = receiptTotal(subtotal, receipt.discount, receipt.vat, receipt.additional_charges);
          return (
            <Link key={receipt.id} href={{ pathname: '/receipts/[id]', params: { id: receipt.id } }} asChild>
              <Pressable accessibilityRole="button">
                <Card style={styles.receiptCard}>
                  <View style={styles.receiptText}>
                    <Text numberOfLines={1} style={[styles.receiptTitle, { color: colors.text }]}>
                      {supplierNames[receipt.supplier_id] ?? 'Supplier'}
                    </Text>
                    <Text style={[styles.receiptMeta, { color: colors.muted }]}>
                      {receipt.receipt_no} · {receipt.receipt_date}
                    </Text>
                  </View>
                  <Text style={[styles.amount, { color: colors.text }]}>{formatPeso(total)}</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                </Card>
              </Pressable>
            </Link>
          );
        }) : (
          <Card>
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No receipts yet</Text>
            <Text style={[styles.receiptMeta, { color: colors.muted }]}>
              Add your first receipt to start tracking company spending.
            </Text>
            <Link href="/receipts/new" asChild>
              <Pressable accessibilityRole="button" style={StyleSheet.flatten([styles.emptyAction, { borderColor: colors.line }])}>
                <Text style={[styles.link, { color: colors.accent }]}>Add your first receipt</Text>
                <Ionicons name="arrow-forward" size={18} color={colors.accent} />
              </Pressable>
            </Link>
          </Card>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 14, paddingBottom: 28 },
  welcome: { gap: 4, paddingTop: 4, paddingBottom: 2 },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  title: { fontSize: 28, fontWeight: '700' },
  subtitle: { fontSize: 15, lineHeight: 21 },
  error: { gap: 8 },
  retry: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 14 },
  retryText: { fontSize: 14, fontWeight: '600' },
  primaryAction: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 15 },
  actionIcon: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  actionCopy: { flex: 1, gap: 3 },
  actionTitle: { fontSize: 16, fontWeight: '700' },
  actionSubtitle: { fontSize: 13, lineHeight: 18 },
  pressed: { opacity: 0.82 },
  metrics: { flexDirection: 'row', gap: 12 },
  metricCard: { flex: 1, minHeight: 92, justifyContent: 'space-between' },
  metricLabel: { fontSize: 13, fontWeight: '600' },
  metricValue: { fontSize: 22, fontWeight: '700' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  sectionTitle: { fontSize: 19, fontWeight: '700' },
  link: { fontSize: 15, fontWeight: '600', paddingVertical: 8 },
  receiptCard: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 8 },
  receiptText: { flex: 1, gap: 5, paddingRight: 10 },
  receiptTitle: { fontSize: 15, fontWeight: '600' },
  receiptMeta: { fontSize: 13, lineHeight: 19 },
  amount: { fontSize: 14, fontWeight: '700' },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptyAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, marginTop: 2 },
});
