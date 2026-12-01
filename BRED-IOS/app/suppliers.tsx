import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

interface SupplierSummary {
  id: string;
  business_name: string;
  tin: string;
  address: string;
  contact_number: string;
  tax_classification: string;
}

export default function SuppliersScreen() {
  const colors = useAppTheme();
  const [suppliers, setSuppliers] = useState<SupplierSummary[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase) return;

    const { data, error: requestError } = await supabase
      .from('suppliers')
      .select('id,business_name,tin,address,contact_number,tax_classification')
      .order('business_name', { ascending: true })
      .limit(200);
    if (requestError) setError(requestError.message);
    else setSuppliers(data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const visible = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return search ? suppliers.filter((supplier) =>
      supplier.business_name.toLocaleLowerCase().includes(search)
      || supplier.tin.toLocaleLowerCase().includes(search)) : suppliers;
  }, [query, suppliers]);

  return (
    <Screen>
      <View style={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>More</Text>
        </Pressable>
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
          />
        </View>
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Try again" onPress={() => {
              setLoading(true);
              void load();
            }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.list}>
            {visible.length ? visible.map((supplier) => (
              <Card key={supplier.id}>
                <Text style={[styles.name, { color: colors.text }]}>{supplier.business_name}</Text>
                <Text style={[styles.meta, { color: colors.muted }]}>TIN {supplier.tin}</Text>
                {supplier.address ? <Text style={[styles.meta, { color: colors.muted }]}>{supplier.address}</Text> : null}
                {supplier.contact_number ? <Text style={[styles.meta, { color: colors.muted }]}>{supplier.contact_number}</Text> : null}
              </Card>
            )) : (
              <Card>
                <Text style={[styles.name, { color: colors.text }]}>
                  {query.trim() ? 'No suppliers match' : 'No suppliers yet'}
                </Text>
                <Text style={[styles.meta, { color: colors.muted }]}>
                  {query.trim() ? 'Try another name or TIN.' : 'Suppliers added on the PC will appear here.'}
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
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  list: { gap: 10, paddingBottom: 20 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 14, lineHeight: 20 },
});
