import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import type { SupplierRow } from '../src/types/database';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

export default function SuppliersScreen() {
  const colors = useAppTheme();
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: requestError } = await supabase
        .from('suppliers')
        .select('id,business_name,tin,address,contact_number,tax_classification,company_id')
        .order('business_name', { ascending: true })
        .limit(200);
      if (requestError) throw requestError;
      setSuppliers(data ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Suppliers could not be loaded.');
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
    return search ? suppliers.filter((supplier) =>
      supplier.business_name.toLocaleLowerCase().includes(search)
      || supplier.tin.toLocaleLowerCase().includes(search)) : suppliers;
  }, [query, suppliers]);

  return (
    <Screen>
      <View style={styles.content}>
        <PageHeading title="Suppliers" subtitle={`${suppliers.length} in your company`} />
        <View style={[styles.searchWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Ionicons name="search-outline" size={18} color={colors.muted} />
          <TextInput
            accessibilityLabel="Search suppliers"
            value={query}
            onChangeText={setQuery}
            placeholder="Supplier name or TIN"
            placeholderTextColor={colors.muted}
            style={[styles.search, { color: colors.text }]}
            returnKeyType="search"
          />
        </View>
        <ActionButton title="Add supplier" onPress={() => router.push('/supplier-edit')} />
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Try again" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.list}>
            {visible.length ? visible.map((supplier) => (
              <Pressable
                key={supplier.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit supplier ${supplier.business_name}`}
                onPress={() => router.push({ pathname: '/supplier-edit', params: { id: supplier.id } })}
              >
                <Card>
                  <View style={styles.row}>
                    <Text style={[styles.name, { color: colors.text }]}>{supplier.business_name}</Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                  </View>
                  <Text style={[styles.meta, { color: colors.muted }]}>TIN {supplier.tin} · {supplier.tax_classification.replaceAll('_', ' ')}</Text>
                  {supplier.address ? <Text style={[styles.meta, { color: colors.muted }]}>{supplier.address}</Text> : null}
                  {supplier.contact_number ? <Text style={[styles.meta, { color: colors.muted }]}>{supplier.contact_number}</Text> : null}
                </Card>
              </Pressable>
            )) : (
              <Card>
                <Text style={[styles.name, { color: colors.text }]}>
                  {query.trim() ? 'No suppliers match' : 'No suppliers yet'}
                </Text>
                <Text style={[styles.meta, { color: colors.muted }]}>
                  {query.trim() ? 'Try another name or TIN.' : 'Add a supplier here or use supplier details already in your company records.'}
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
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  list: { gap: 10, paddingBottom: 20 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 14, lineHeight: 20 },
});
