import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import type { SupplierRow } from '../src/types/database';
import { ActionButton, ChoiceField, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAuth } from '../src/auth/AuthProvider';
import { useAppTheme } from '../src/ui/theme';

const classifications: { label: string; value: SupplierRow['tax_classification'] }[] = [
  { label: 'VAT registered', value: 'VAT_REGISTERED' },
  { label: 'Non-VAT', value: 'NON_VAT' },
  { label: 'VAT exempt', value: 'VAT_EXEMPT' },
  { label: 'Unclassified', value: 'UNCLASSIFIED' },
];

function isSupplierClassification(value: string): value is SupplierRow['tax_classification'] {
  return classifications.some((option) => option.value === value);
}

export default function SupplierEditScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : undefined;
  const [businessName, setBusinessName] = useState('');
  const [tin, setTin] = useState('');
  const [address, setAddress] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [classification, setClassification] = useState<SupplierRow['tax_classification']>('UNCLASSIFIED');
  const [loading, setLoading] = useState(Boolean(id && supabase));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');
  const canDelete = profile?.role === 'admin' || profile?.role === 'creator';

  useEffect(() => {
    const client = supabase;
    if (!id || !client) return;
    const supplierId = id;
    let active = true;
    async function loadSupplier(
      client: NonNullable<typeof supabase>,
      supplierId: string,
    ) {
      try {
        const { data, error: requestError } = await client
          .from('suppliers')
          .select('id,business_name,tin,address,contact_number,tax_classification,company_id')
          .eq('id', supplierId)
          .single();
        if (requestError) throw requestError;
        if (!active) return;
        setBusinessName(data.business_name);
        setTin(data.tin);
        setAddress(data.address);
        setContactNumber(data.contact_number);
        setClassification(data.tax_classification);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Supplier details could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadSupplier(client, supplierId);
    return () => { active = false; };
  }, [id]);

  async function saveSupplier() {
    if (!businessName.trim() || !tin.trim()) {
      setError('Supplier name and TIN are required.');
      return;
    }
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const values = {
        business_name: businessName.trim(),
        tin: tin.trim(),
        address: address.trim(),
        contact_number: contactNumber.trim(),
        tax_classification: classification,
      };
      const result = id
        ? await supabase.from('suppliers').update(values).eq('id', id).select('id').single()
        : await supabase.from('suppliers').insert(values).select('id').single();
      if (result.error) throw result.error;
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Supplier could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteSupplier() {
    if (!supabase || !id) return;
    setDeleting(true);
    setError(null);
    try {
      const { data, error: deleteError } = await supabase.from('suppliers').delete().eq('id', id).select('id').single();
      if (deleteError) throw deleteError;
      if (!data) throw new Error('Supplier was not found or you do not have permission to delete it.');
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Supplier could not be deleted.');
    } finally {
      setDeleting(false);
    }
  }

  function confirmDelete() {
    Alert.alert('Delete supplier?', `${businessName} will be removed if no receipts depend on it.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void deleteSupplier(); } },
    ]);
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>Suppliers</Text>
        </Pressable>
        <PageHeading title={id ? 'Edit supplier' : 'Add supplier'} subtitle="Supplier details are shared with your company." />
        {error ? <Notice message={error} error /> : null}
        {loading ? <Text style={[styles.help, { color: colors.muted }]}>Loading supplier details…</Text> : (
          <View style={styles.form}>
            <Field label="Business name" value={businessName} onChangeText={setBusinessName} autoCapitalize="words" returnKeyType="next" />
            <Field label="TIN" value={tin} onChangeText={setTin} keyboardType="numbers-and-punctuation" returnKeyType="next" />
            <Field label="Address" value={address} onChangeText={setAddress} autoCapitalize="sentences" multiline />
            <Field label="Contact number" value={contactNumber} onChangeText={setContactNumber} keyboardType="phone-pad" />
            <ChoiceField label="Tax classification" value={classification} options={classifications} onChange={(value) => { if (isSupplierClassification(value)) setClassification(value); }} />
            <ActionButton title={id ? 'Save changes' : 'Add supplier'} onPress={() => { void saveSupplier(); }} loading={saving} />
            {id && canDelete ? (
              <Pressable accessibilityRole="button" onPress={confirmDelete} disabled={deleting} style={styles.deleteButton}>
                <Text style={[styles.deleteText, { color: colors.danger }]}>{deleting ? 'Deleting…' : 'Delete supplier'}</Text>
              </Pressable>
            ) : null}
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
  deleteButton: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  deleteText: { fontSize: 15, fontWeight: '600' },
});
