import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../src/lib/supabase';
import { Card, Notice, PageHeading, Screen } from '../../src/ui/components';
import { useAppTheme } from '../../src/ui/theme';
import { formatPeso, receiptSubtotal, receiptTotal } from '../../src/utils/financial';

interface ReceiptListRow {
  id: string;
  receipt_no: string;
  receipt_date: string;
  supplier_id: string;
  discount: number;
  vat: number;
  additional_charges: number;
  receipt_items: { quantity: number; unit_price: number }[];
}

export default function ReceiptsScreen() {
  const colors = useAppTheme();
  const [receipts, setReceipts] = useState<ReceiptListRow[]>([]);
  const [supplierNames, setSupplierNames] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase) return;

    const { data, error: receiptError } = await supabase
      .from('receipts')
      .select('id,receipt_no,receipt_date,supplier_id,discount,vat,additional_charges')
      .order('receipt_date', { ascending: false })
      .limit(100);
    if (receiptError) {
      setError(receiptError.message);
    } else {
      const baseRows = data ?? [];
      const receiptIds = baseRows.map((receipt) => receipt.id);
      const { data: itemRows, error: itemError } = receiptIds.length
        ? await supabase.from('receipt_items')
          .select('receipt_id,quantity,unit_price')
          .in('receipt_id', receiptIds)
        : { data: [], error: null };
      if (itemError) {
        setError(itemError.message);
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const itemsByReceipt = new Map<string, { quantity: number; unit_price: number }[]>();
      for (const item of itemRows ?? []) {
        const receiptItems = itemsByReceipt.get(item.receipt_id) ?? [];
        receiptItems.push({ quantity: item.quantity, unit_price: item.unit_price });
        itemsByReceipt.set(item.receipt_id, receiptItems);
      }
      const rows: ReceiptListRow[] = baseRows.map((receipt) => ({
        ...receipt,
        receipt_items: itemsByReceipt.get(receipt.id) ?? [],
      }));
      setReceipts(rows);
      const ids = [...new Set(rows.map((receipt) => receipt.supplier_id))];
      if (ids.length) {
        const { data: suppliers, error: supplierError } = await supabase
          .from('suppliers')
          .select('id,business_name')
          .in('id', ids);
        if (supplierError) setError(supplierError.message);
        else setSupplierNames(Object.fromEntries((suppliers ?? []).map((supplier) => [supplier.id, supplier.business_name])));
      } else {
        setSupplierNames({});
      }
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const visibleReceipts = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return receipts;
    return receipts.filter((receipt) => receipt.receipt_no.toLocaleLowerCase().includes(term)
      || (supplierNames[receipt.supplier_id] ?? '').toLocaleLowerCase().includes(term));
  }, [query, receipts, supplierNames]);

  return (
    <Screen>
      <View style={styles.content}>
        <PageHeading title="Receipts" subtitle="Search and review company receipts." />
        <View style={[styles.searchWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Ionicons name="search-outline" size={18} color={colors.muted} />
          <TextInput
            accessibilityLabel="Search receipts"
            value={query}
            onChangeText={setQuery}
            placeholder="Receipt number or supplier"
            placeholderTextColor={colors.muted}
            style={[styles.search, { color: colors.text }]}
            returnKeyType="search"
          />
        </View>
        {error ? <Notice message={error} error /> : null}
        {loading ? (
          <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => {
              setRefreshing(true);
              void load();
            }} tintColor={colors.accent} />}
          >
            {visibleReceipts.length ? visibleReceipts.map((receipt) => {
              const total = receiptTotal(
                receiptSubtotal(receipt.receipt_items ?? []),
                receipt.discount,
                receipt.vat,
                receipt.additional_charges,
              );
              return (
                <Link key={receipt.id} href={{ pathname: '/receipts/[id]', params: { id: receipt.id } }} asChild>
                  <Pressable accessibilityRole="button">
                    <Card style={styles.receipt}>
                      <View style={styles.receiptInfo}>
                        <Text numberOfLines={1} style={[styles.supplier, { color: colors.text }]}>
                          {supplierNames[receipt.supplier_id] ?? 'Supplier'}
                        </Text>
                        <Text style={[styles.meta, { color: colors.muted }]}>
                          {receipt.receipt_no} · {receipt.receipt_date}
                        </Text>
                      </View>
                      <Text style={[styles.amount, { color: colors.text }]}>{formatPeso(total)}</Text>
                    </Card>
                  </Pressable>
                </Link>
              );
            }) : (
              <Card>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  {query.trim() ? 'No receipts match your search' : 'No receipts yet'}
                </Text>
                <Text style={[styles.meta, { color: colors.muted }]}>
                  {query.trim() ? 'Try another receipt number or supplier name.' : 'Add a receipt to get started.'}
                </Text>
              </Card>
            )}
          </ScrollView>
        )}
        <Link href="/receipts/new" asChild>
          <Pressable accessibilityRole="button" accessibilityLabel="Add receipt" style={StyleSheet.flatten([styles.addButton, { backgroundColor: colors.accent }])}>
            <Ionicons name="add" size={24} color="#FFFFFF" />
            <Text style={styles.addButtonText}>Add receipt</Text>
          </Pressable>
        </Link>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, padding: 20, gap: 12 },
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  list: { gap: 10, paddingBottom: 16 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  receipt: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  receiptInfo: { flex: 1, gap: 5, paddingRight: 10 },
  supplier: { fontSize: 15, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 19 },
  amount: { fontSize: 15, fontWeight: '700' },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  addButton: { minHeight: 50, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  addButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
