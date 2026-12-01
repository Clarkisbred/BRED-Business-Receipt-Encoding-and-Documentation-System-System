import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../src/lib/supabase';
import { Card, Notice, PageHeading, Screen } from '../../src/ui/components';
import { useAppTheme } from '../../src/ui/theme';
import type { ReceiptAttachmentRow, ReceiptItemRow, ReceiptRow } from '../../src/types/database';
import { formatPeso, receiptEwt, receiptSubtotal, receiptTotal } from '../../src/utils/financial';

interface ReceiptDetails extends ReceiptRow {
  receipt_items: ReceiptItemRow[];
  receipt_attachments: ReceiptAttachmentRow[];
}

export default function ReceiptDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useAppTheme();
  const [receipt, setReceipt] = useState<ReceiptDetails | null>(null);
  const [supplierName, setSupplierName] = useState('');
  const [supplierTaxClass, setSupplierTaxClass] = useState('');
  const [projectName, setProjectName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [openingAttachmentId, setOpeningAttachmentId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase || !id) {
        setError('This receipt could not be opened.');
        setLoading(false);
        return;
      }
      const { data: row, error: receiptError } = await supabase
        .from('receipts')
        .select('*')
        .eq('id', id)
        .single();
      if (receiptError) {
        if (active) {
          setError(receiptError.message);
          setLoading(false);
        }
        return;
      }
      const [itemsResult, attachmentsResult, supplierResult, projectResult] = await Promise.all([
        supabase.from('receipt_items').select('*').eq('receipt_id', id).order('line_no'),
        supabase.from('receipt_attachments').select('*').eq('receipt_id', id).order('file_name'),
        supabase.from('suppliers').select('business_name,tax_classification').eq('id', row.supplier_id).single(),
        row.project_id
          ? supabase.from('projects').select('name').eq('id', row.project_id).single()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (!active) return;
      const linkedError = itemsResult.error ?? supplierResult.error ?? projectResult.error ?? attachmentsResult.error;
      if (linkedError) {
        setError(linkedError.message);
      } else {
        setReceipt({
          ...row,
          receipt_items: itemsResult.data ?? [],
          receipt_attachments: attachmentsResult.data ?? [],
        });
        setSupplierName(supplierResult.data?.business_name ?? 'Supplier');
        setSupplierTaxClass(supplierResult.data?.tax_classification ?? 'UNCLASSIFIED');
        setProjectName(projectResult.data?.name ?? '');
      }
      setLoading(false);
    }

    void load();
    return () => { active = false; };
  }, [id]);

  async function openAttachment(attachment: ReceiptAttachmentRow) {
    if (!supabase) {
      setAttachmentError('Supabase is not configured.');
      return;
    }
    setOpeningAttachmentId(attachment.id);
    setAttachmentError(null);
    try {
      const { data, error: signedUrlError } = await supabase.storage
        .from('receipts')
        .createSignedUrl(attachment.storage_path, 120);
      if (signedUrlError) throw signedUrlError;
      await Linking.openURL(data.signedUrl);
    } catch (reason) {
      setAttachmentError(reason instanceof Error ? reason.message : 'Attachment could not be opened.');
    } finally {
      setOpeningAttachmentId(null);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>Receipts</Text>
        </Pressable>
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : null}
        {error ? <Notice message={error} error /> : null}
        {receipt ? (
          <>
            <PageHeading title={receipt.receipt_no} subtitle={`${supplierName} · ${receipt.receipt_date}`} />
            <Card>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Receipt details</Text>
              <Detail label="Type" value={receipt.receipt_type.replaceAll('_', ' ')} />
              {projectName ? <Detail label="Project" value={projectName} /> : null}
              <Detail label="Payment" value={receipt.payment_method} />
              <Detail label="Category" value={receipt.classification} />
              {receipt.notes ? <Detail label="Notes" value={receipt.notes} /> : null}
            </Card>
            {receipt.receipt_attachments.length ? (
              <Card>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Attachments</Text>
                {attachmentError ? <Notice message={attachmentError} error /> : null}
                {receipt.receipt_attachments.map((attachment) => (
                  <Pressable
                    key={attachment.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Open attachment ${attachment.file_name}`}
                    onPress={() => { void openAttachment(attachment); }}
                    disabled={openingAttachmentId !== null}
                    style={[styles.attachmentRow, { borderBottomColor: colors.line }]}
                  >
                    {openingAttachmentId === attachment.id
                      ? <ActivityIndicator size="small" color={colors.accent} />
                      : <Ionicons name="document-attach-outline" size={20} color={colors.accent} />}
                    <Text numberOfLines={2} style={[styles.attachmentName, { color: colors.text }]}>{attachment.file_name}</Text>
                    <Ionicons name="open-outline" size={18} color={colors.muted} />
                  </Pressable>
                ))}
              </Card>
            ) : null}
            <Card>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Items</Text>
              {receipt.receipt_items.map((item) => {
                const lineTotal = receiptSubtotal([{ quantity: item.quantity, unit_price: item.unit_price }]);
                return (
                  <View key={item.id} style={[styles.item, { borderBottomColor: colors.line }]}>
                    <View style={styles.itemText}>
                      <Text style={[styles.itemName, { color: colors.text }]}>{item.description}</Text>
                      <Text style={[styles.meta, { color: colors.muted }]}>
                        {item.quantity} {item.unit} × {formatPeso(item.unit_price)}
                      </Text>
                    </View>
                    <Text style={[styles.itemTotal, { color: colors.text }]}>{formatPeso(lineTotal)}</Text>
                  </View>
                );
              })}
            </Card>
            <Card>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Summary</Text>
              {(() => {
                const subtotal = receiptSubtotal(receipt.receipt_items);
                const total = receiptTotal(subtotal, receipt.discount, receipt.vat, receipt.additional_charges);
                const withholding = receiptEwt(
                  total,
                  receipt.vat,
                  receipt.ewt_rate,
                  supplierTaxClass === 'VAT_REGISTERED',
                );
                return (
                  <>
                    <Detail label="Subtotal" value={formatPeso(subtotal)} />
                    <Detail label="Discount" value={`− ${formatPeso(receipt.discount)}`} />
                    <Detail label="VAT" value={formatPeso(receipt.vat)} />
                    <Detail label="Additional charges" value={formatPeso(receipt.additional_charges)} />
                    <Detail label="EWT withheld" value={`− ${formatPeso(withholding)}`} />
                    <View style={[styles.totalRow, { borderTopColor: colors.line }]}>
                      <Text style={[styles.totalLabel, { color: colors.text }]}>Net payable</Text>
                      <Text style={[styles.totalValue, { color: colors.text }]}>{formatPeso(total.minus(withholding))}</Text>
                    </View>
                  </>
                );
              })()}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  const colors = useAppTheme();
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.meta, { color: colors.muted }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 14, paddingBottom: 30 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  loading: { minHeight: 160, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 2 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 5 },
  detailValue: { flex: 1, textAlign: 'right', fontSize: 14, fontWeight: '500' },
  meta: { fontSize: 14, lineHeight: 20 },
  item: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  itemText: { flex: 1, gap: 4 },
  itemName: { fontSize: 15, fontWeight: '600' },
  itemTotal: { fontSize: 14, fontWeight: '600' },
  attachmentRow: { minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
  attachmentName: { flex: 1, fontSize: 14, lineHeight: 20 },
  totalRow: { borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, marginTop: 4 },
  totalLabel: { fontSize: 16, fontWeight: '700' },
  totalValue: { fontSize: 18, fontWeight: '700' },
});
