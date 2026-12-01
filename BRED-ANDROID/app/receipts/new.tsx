import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Decimal } from 'decimal.js';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { supabase } from '../../src/lib/supabase';
import { ActionButton, Card, Field, Notice, PageHeading, Screen } from '../../src/ui/components';
import { useAppTheme } from '../../src/ui/theme';
import type { ProjectRow, ReceiptPayload, SupplierRow } from '../../src/types/database';
import { decimalOrZero, formatPeso, receiptEwt, receiptSubtotal, receiptTotal } from '../../src/utils/financial';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
type PickedAttachment = Pick<DocumentPicker.DocumentPickerAsset, 'uri' | 'name' | 'size'>;
type StoredAttachment = { sourceUri: string; file_name: string; storage_path: string };

type ChoiceKind = 'supplier' | 'project' | 'receiptType' | null;
type ReceiptItemInput = { key: string; description: string; quantity: string; unit: string; unitPrice: string };
type Choice = { id: string; label: string; detail?: string };

const receiptTypes = [
  { id: 'official_receipt', label: 'Official receipt' },
  { id: 'sales_invoice', label: 'Sales invoice' },
  { id: 'cash_invoice', label: 'Cash invoice' },
  { id: 'delivery_receipt', label: 'Delivery receipt' },
  { id: 'other', label: 'Other' },
];

export default function NewReceiptScreen() {
  const colors = useAppTheme();
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [receiptType, setReceiptType] = useState('official_receipt');
  const [receiptNo, setReceiptNo] = useState('');
  const [date, setDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [items, setItems] = useState<ReceiptItemInput[]>([
    { key: 'item-1', description: '', quantity: '1', unit: 'pc', unitPrice: '' },
  ]);
  const [discount, setDiscount] = useState('0');
  const [vat, setVat] = useState('0');
  const [vatAuto, setVatAuto] = useState(true);
  const [charges, setCharges] = useState('0');
  const [ewtRate, setEwtRate] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Card' | 'E-wallet'>('Cash');
  const [classification, setClassification] = useState('UNCLASSIFIED');
  const [notes, setNotes] = useState('');
  const [pickedAttachments, setPickedAttachments] = useState<PickedAttachment[]>([]);
  const [storedAttachments, setStoredAttachments] = useState<StoredAttachment[]>([]);
  const [savedReceiptId, setSavedReceiptId] = useState<string | null>(null);
  const [choice, setChoice] = useState<ChoiceKind>(null);
  const [loadingChoices, setLoadingChoices] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pickAttachments() {
    setError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/png', 'image/jpeg'],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const rejected: string[] = [];
      const accepted = result.assets.filter((asset) => {
        const validType = /\.(pdf|png|jpe?g)$/i.test(asset.name);
        const validSize = asset.size === undefined || asset.size <= MAX_ATTACHMENT_BYTES;
        if (!validType) rejected.push(`${asset.name}: choose a PNG, JPG, or PDF file.`);
        else if (!validSize) rejected.push(`${asset.name}: file exceeds 10 MB.`);
        return validType && validSize;
      });
      setPickedAttachments((current) => [
        ...current,
        ...accepted.filter((asset) => !current.some((existing) => existing.uri === asset.uri)),
      ]);
      if (rejected.length) setError(rejected.join('\n'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Files could not be selected.');
    }
  }

  useEffect(() => {
    let active = true;
    async function loadChoices() {
      if (!supabase) {
        setError('Supabase is not configured.');
        setLoadingChoices(false);
        return;
      }
      const [supplierResult, projectResult] = await Promise.all([
        supabase.from('suppliers').select('*').order('business_name', { ascending: true }),
        supabase.from('projects').select('*').order('name', { ascending: true }),
      ]);
      if (!active) return;
      if (supplierResult.error || projectResult.error) {
        setError(supplierResult.error?.message ?? projectResult.error?.message ?? 'Lookups could not be loaded.');
      } else {
        setSuppliers(supplierResult.data ?? []);
        setProjects(projectResult.data ?? []);
      }
      setLoadingChoices(false);
    }
    void loadChoices();
    return () => { active = false; };
  }, []);

  const subtotal = useMemo(() => receiptSubtotal(items.map((item) => ({
    quantity: item.quantity,
    unit_price: item.unitPrice,
  }))), [items]);
  const selectedSupplier = suppliers.find((supplier) => supplier.id === supplierId);
  const selectedProject = projects.find((project) => project.id === projectId);
  const vatRegistered = selectedSupplier?.tax_classification === 'VAT_REGISTERED';
  const calculatedVat = vatRegistered
    ? Decimal.max(subtotal.minus(decimalOrZero(discount)), 0).mul('0.12')
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
    : '0.00';
  const finalVat = vatAuto ? calculatedVat : vat;
  const total = useMemo(() => receiptTotal(subtotal, discount, finalVat, charges), [subtotal, discount, finalVat, charges]);
  const ewtAmount = receiptEwt(total, finalVat, ewtRate, vatRegistered);

  function updateItem(key: string, field: keyof Omit<ReceiptItemInput, 'key'>, value: string) {
    setItems((current) => current.map((item) => item.key === key ? { ...item, [field]: value } : item));
  }

  function onDateChange(event: DateTimePickerEvent, selectedDate?: Date) {
    if (Platform.OS !== 'ios') setShowDatePicker(false);
    if (event.type === 'set' && selectedDate) setDate(selectedDate);
  }

  function localDateKey(value: Date): string {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
  }

  function optionsForChoice(): Choice[] {
    if (choice === 'supplier') return suppliers.map((supplier) => ({
      id: supplier.id,
      label: supplier.business_name,
      detail: `TIN ${supplier.tin}`,
    }));
    if (choice === 'project') return [
      { id: '', label: 'No project', detail: 'Leave unassigned' },
      ...projects.map((project) => ({ id: project.id, label: project.name, detail: project.code })),
    ];
    if (choice === 'receiptType') return receiptTypes;
    return [];
  }

  async function saveReceipt() {
    setError(null);
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    if (!receiptNo.trim()) return setError('Enter the receipt number.');
    if (!supplierId) return setError('Choose a supplier.');
    if (!items.length || items.some((item) => !item.description.trim()
      || !/^(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/.test(item.quantity)
      || Number(item.quantity) <= 0
      || !/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(item.unitPrice)
      || Number(item.unitPrice) < 0)) {
      return setError('Each item needs a description, a positive quantity, and a valid unit price.');
    }
    if (!/^\d+(?:\.\d{1,2})?$/.test(discount) || !/^\d+(?:\.\d{1,2})?$/.test(vat)
      || !/^\d+(?:\.\d{1,2})?$/.test(charges) || !/^\d+(?:\.\d{2})?$/.test(ewtRate)
      || Number(ewtRate) > 100) {
      return setError('Enter valid amounts and an EWT rate from 0 to 100%.');
    }
    if (Number(discount) > subtotal.toNumber()) return setError('Discount cannot be more than the subtotal.');

    const payload: ReceiptPayload = {
      ...(savedReceiptId ? { id: savedReceiptId } : {}),
      receipt_no: receiptNo.trim(),
      receipt_date: localDateKey(date),
      receipt_type: receiptType,
      supplier_id: supplierId,
      project_id: projectId || null,
      discount: Number(discount),
      vat: Number(finalVat),
      additional_charges: Number(charges),
      notes: notes.trim(),
      payment_method: paymentMethod,
      ewt_rate: Number(ewtRate),
      classification: classification.trim() || 'UNCLASSIFIED',
      items: items.map((item) => ({
        description: item.description.trim(),
        quantity: Number(item.quantity),
        unit: item.unit.trim() || 'pc',
        unit_price: Number(item.unitPrice),
      })),
      attachments: [],
    };

    setSubmitting(true);
    try {
      let receiptId = savedReceiptId;
      if (!receiptId) {
        const { data, error: saveError } = await supabase.rpc('save_receipt', {
          p: { ...payload, attachments: [] },
        });
        if (saveError) {
          setError(saveError.message);
          return;
        }
        receiptId = data;
        setSavedReceiptId(receiptId);
      }

      const failures: string[] = [];
      const allStored = [...storedAttachments];
      for (const asset of pickedAttachments) {
        if (allStored.some((attachment) => attachment.sourceUri === asset.uri)) continue;
        const contentType = attachmentContentType(asset.name);
        if (!contentType) {
          failures.push(`${asset.name}: choose a PNG, JPG, or PDF file.`);
          continue;
        }
        try {
          const file = new File(asset.uri);
          if (!file.exists) throw new Error('The selected file is no longer available.');
          if (file.size <= 0) throw new Error('The selected file is empty.');
          if (file.size > MAX_ATTACHMENT_BYTES) throw new Error('File exceeds 10 MB.');
          const body = await file.arrayBuffer();
          if (body.byteLength > MAX_ATTACHMENT_BYTES) throw new Error('File exceeds 10 MB.');
          const safeName = asset.name.replace(/[^A-Za-z0-9._-]/g, '_');
          const storagePath = `${receiptId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${safeName}`;
          const { error: uploadError } = await supabase.storage
            .from('receipts')
            .upload(storagePath, body, { contentType, upsert: false });
          if (uploadError) throw uploadError;
          allStored.push({ sourceUri: asset.uri, file_name: asset.name, storage_path: storagePath });
        } catch (reason) {
          failures.push(`${asset.name}: ${reason instanceof Error ? reason.message : 'Upload failed.'}`);
        }
      }

      setStoredAttachments(allStored);
      if (allStored.length) {
        const { error: linkError } = await supabase.rpc('save_receipt', {
          p: {
            ...payload,
            id: receiptId,
            attachments: allStored.map(({ file_name, storage_path }) => ({ file_name, storage_path })),
          },
        });
        if (linkError) {
          setError(`Receipt saved, but its attachment records could not be linked: ${linkError.message}. Retry to finish.`);
          return;
        }
      }
      if (failures.length) {
        setError(`Receipt saved. Some attachments were not uploaded; retry to try again:\n${failures.join('\n')}`);
        return;
      }
      router.replace({ pathname: '/receipts/[id]', params: { id: receiptId } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Receipt could not be saved.');
    } finally {
      setSubmitting(false);
    }
  }

  const options = optionsForChoice();

  return (
    <Screen>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
            <Ionicons name="chevron-back" size={22} color={colors.accent} />
            <Text style={[styles.backText, { color: colors.accent }]}>Receipts</Text>
          </Pressable>
          <PageHeading title="Add receipt" subtitle="Enter the receipt details below." />
          {error ? <Notice message={error} error /> : null}
          {loadingChoices ? <Text style={[styles.meta, { color: colors.muted }]}>Loading suppliers and projects…</Text> : null}

          <Field
            label="Receipt number"
            value={receiptNo}
            onChangeText={setReceiptNo}
            placeholder="Enter receipt number"
            autoCapitalize="characters"
            returnKeyType="next"
          />
          <Text style={[styles.label, { color: colors.text }]}>Receipt date</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Receipt date, ${date.toLocaleDateString()}`}
            onPress={() => setShowDatePicker(true)}
            style={[styles.choiceField, { backgroundColor: colors.surface, borderColor: colors.line }]}
          >
            <Ionicons name="calendar-outline" size={19} color={colors.muted} />
            <Text style={[styles.choiceText, { color: colors.text }]}>{date.toLocaleDateString()}</Text>
            <Ionicons name="chevron-down" size={18} color={colors.muted} />
          </Pressable>
          {showDatePicker ? (
            <View style={[styles.datePickerWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <DateTimePicker value={date} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'} onChange={onDateChange} />
              {Platform.OS === 'ios' ? <ActionButton title="Done" onPress={() => setShowDatePicker(false)} secondary /> : null}
            </View>
          ) : null}

          <ChoiceField
            label="Supplier"
            value={selectedSupplier?.business_name ?? 'Choose supplier'}
            onPress={() => setChoice('supplier')}
            required
          />
          <ChoiceField
            label="Project"
            value={selectedProject?.name ?? 'No project'}
            onPress={() => setChoice('project')}
          />
          <ChoiceField
            label="Receipt type"
            value={receiptTypes.find((type) => type.id === receiptType)?.label ?? 'Other'}
            onPress={() => setChoice('receiptType')}
          />

          <View style={styles.sectionHeading}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Items</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setItems((current) => [...current, {
                key: `item-${Date.now()}`,
                description: '',
                quantity: '1',
                unit: 'pc',
                unitPrice: '',
              }])}
              style={[styles.addItem, { backgroundColor: colors.accentSoft }]}
            >
              <Ionicons name="add" size={18} color={colors.accent} />
              <Text style={[styles.addItemText, { color: colors.accent }]}>Add item</Text>
            </Pressable>
          </View>
          {items.map((item, index) => (
            <Card key={item.key} style={styles.itemCard}>
              <View style={styles.itemHeading}>
                <Text style={[styles.itemTitle, { color: colors.text }]}>Item {index + 1}</Text>
                {items.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove item ${index + 1}`}
                    onPress={() => setItems((current) => current.filter((entry) => entry.key !== item.key))}
                    hitSlop={8}
                  >
                    <Ionicons name="close-circle-outline" size={23} color={colors.muted} />
                  </Pressable>
                ) : null}
              </View>
              <Field
                label="Description"
                value={item.description}
                onChangeText={(value) => updateItem(item.key, 'description', value)}
                placeholder="What was purchased?"
                returnKeyType="next"
              />
              <View style={styles.itemNumbers}>
                <View style={styles.quantityField}>
                  <Field
                    label="Quantity"
                    value={item.quantity}
                    onChangeText={(value) => updateItem(item.key, 'quantity', value)}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={styles.quantityField}>
                  <Field
                    label="Unit"
                    value={item.unit}
                    onChangeText={(value) => updateItem(item.key, 'unit', value)}
                    placeholder="pc"
                    autoCapitalize="none"
                  />
                </View>
                <View style={styles.priceField}>
                  <Field
                    label="Unit price"
                    value={item.unitPrice}
                    onChangeText={(value) => updateItem(item.key, 'unitPrice', value)}
                    keyboardType="decimal-pad"
                    placeholder="0.00"
                  />
                </View>
              </View>
              <Text style={[styles.lineTotal, { color: colors.muted }]}>
                Line total {formatPeso(receiptSubtotal([{ quantity: item.quantity, unit_price: item.unitPrice }]))}
              </Text>
            </Card>
          ))}

          <View style={styles.sectionHeading}><Text style={[styles.sectionTitle, { color: colors.text }]}>Payment & totals</Text></View>
          <View style={styles.paymentOptions}>
            {(['Cash', 'Card', 'E-wallet'] as const).map((method) => {
              const active = paymentMethod === method;
              return (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  key={method}
                  onPress={() => setPaymentMethod(method)}
                  style={[styles.paymentChip, {
                    borderColor: active ? colors.accent : colors.line,
                    backgroundColor: active ? colors.accentSoft : colors.surface,
                  }]}
                >
                  <Text style={{ color: active ? colors.accent : colors.text, fontSize: 14, fontWeight: '600' }}>{method}</Text>
                </Pressable>
              );
            })}
          </View>
          <Field label="Category" value={classification} onChangeText={setClassification} placeholder="Unclassified" autoCapitalize="characters" />
          <View style={[styles.switchRow, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <View style={styles.switchText}>
              <Text style={[styles.itemTitle, { color: colors.text }]}>Calculate VAT automatically</Text>
              <Text style={[styles.meta, { color: colors.muted }]}>
                {vatRegistered ? '12% for VAT-registered suppliers' : 'No VAT for this supplier classification'}
              </Text>
            </View>
            <Switch
              accessibilityLabel="Calculate VAT automatically"
              value={vatAuto}
              onValueChange={setVatAuto}
              trackColor={{ true: colors.accent }}
            />
          </View>
          <View style={styles.itemNumbers}>
            <View style={styles.quantityField}><Field label="Discount (₱)" value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" /></View>
            <View style={styles.quantityField}>
              <Field
                label="VAT (₱)"
                value={finalVat}
                onChangeText={(value) => {
                  setVatAuto(false);
                  setVat(value);
                }}
                keyboardType="decimal-pad"
              />
            </View>
            <View style={styles.quantityField}><Field label="Other charges (₱)" value={charges} onChangeText={setCharges} keyboardType="decimal-pad" /></View>
          </View>
          <Field label="EWT rate (%)" value={ewtRate} onChangeText={setEwtRate} keyboardType="decimal-pad" />
          <Field
            label="Notes"
            value={notes}
            onChangeText={setNotes}
            placeholder="Optional notes"
            multiline
            numberOfLines={3}
          />
          <Card style={styles.attachmentCard}>
            <View style={styles.attachmentHeading}>
              <View style={styles.attachmentCopy}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Receipt attachments</Text>
                <Text style={[styles.meta, { color: colors.muted }]}>PNG, JPG, or PDF · up to 10 MB each</Text>
              </View>
              {!savedReceiptId ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Choose receipt attachments"
                  onPress={() => { void pickAttachments(); }}
                  style={[styles.pickButton, { backgroundColor: colors.accentSoft }]}
                >
                  <Ionicons name="attach-outline" size={19} color={colors.accent} />
                  <Text style={[styles.pickButtonText, { color: colors.accent }]}>Add files</Text>
                </Pressable>
              ) : null}
            </View>
            {pickedAttachments.length ? pickedAttachments.map((asset) => (
              <View key={asset.uri} style={[styles.attachmentRow, { borderTopColor: colors.line }]}>
                <Ionicons name={asset.name.toLowerCase().endsWith('.pdf') ? 'document-text-outline' : 'image-outline'} size={19} color={colors.muted} />
                <Text numberOfLines={2} style={[styles.attachmentName, { color: colors.text }]}>{asset.name}</Text>
                {!savedReceiptId ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${asset.name}`}
                    onPress={() => setPickedAttachments((current) => current.filter((item) => item.uri !== asset.uri))}
                    style={styles.removeAttachment}
                  >
                    <Ionicons name="close-circle-outline" size={22} color={colors.muted} />
                  </Pressable>
                ) : null}
              </View>
            )) : (
              <Text style={[styles.meta, { color: colors.muted }]}>No files selected.</Text>
            )}
          </Card>
          <Card style={styles.summary}>
            <SummaryLine label="Subtotal" value={formatPeso(subtotal)} />
            <SummaryLine label="Receipt total" value={formatPeso(total)} />
            <SummaryLine label="EWT withheld" value={`− ${formatPeso(ewtAmount)}`} />
            <SummaryLine label="Net payable" value={formatPeso(total.minus(ewtAmount))} strong />
          </Card>
          <ActionButton
            title={savedReceiptId ? 'Retry receipt attachments' : 'Save receipt'}
            onPress={() => void saveReceipt()}
            loading={submitting}
            disabled={loadingChoices || !suppliers.length || submitting}
          />
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={choice !== null} transparent animationType="slide" onRequestClose={() => setChoice(null)}>
        <View style={styles.modalRoot}>
          <Pressable accessibilityLabel="Close choices" style={styles.modalBackdrop} onPress={() => setChoice(null)} />
          <View style={[styles.modalSheet, { backgroundColor: colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {choice === 'supplier' ? 'Choose supplier' : choice === 'project' ? 'Choose project' : 'Receipt type'}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close choices" onPress={() => setChoice(null)} hitSlop={10}>
                <Ionicons name="close" size={24} color={colors.muted} />
              </Pressable>
            </View>
            {options.length ? (
              <FlatList
                data={options}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => {
                  const selected = choice === 'supplier' ? supplierId === item.id
                    : choice === 'project' ? projectId === item.id
                      : receiptType === item.id;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        if (choice === 'supplier') setSupplierId(item.id);
                        else if (choice === 'project') setProjectId(item.id);
                        else if (choice === 'receiptType') setReceiptType(item.id);
                        setChoice(null);
                      }}
                      style={[styles.option, { borderBottomColor: colors.line }]}
                    >
                      <View style={styles.optionText}>
                        <Text style={[styles.optionLabel, { color: colors.text }]}>{item.label}</Text>
                        {item.detail ? <Text style={[styles.meta, { color: colors.muted }]}>{item.detail}</Text> : null}
                      </View>
                      {selected ? <Ionicons name="checkmark" size={20} color={colors.accent} /> : null}
                    </Pressable>
                  );
                }}
              />
            ) : (
              <Text style={[styles.meta, { color: colors.muted, paddingVertical: 16 }]}>
                {choice === 'supplier' ? 'Add a supplier on the PC before saving a receipt.' : 'No choices available.'}
              </Text>
            )}
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function ChoiceField({
  label,
  value,
  onPress,
  required = false,
}: {
  label: string;
  value: string;
  onPress: () => void;
  required?: boolean;
}) {
  const colors = useAppTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}{required ? ' *' : ''}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        onPress={onPress}
        style={[styles.choiceField, { backgroundColor: colors.surface, borderColor: colors.line }]}
      >
        <Text numberOfLines={1} style={[styles.choiceText, { color: colors.text }]}>{value}</Text>
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

function SummaryLine({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  const colors = useAppTheme();
  return (
    <View style={styles.summaryLine}>
      <Text style={[styles.meta, { color: colors.muted }, strong && styles.summaryStrong]}>{label}</Text>
      <Text style={[styles.meta, { color: colors.text }, strong && styles.summaryStrong]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 20, gap: 14, paddingBottom: 32 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  meta: { fontSize: 14, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: '600' },
  field: { gap: 7 },
  choiceField: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10 },
  choiceText: { flex: 1, fontSize: 16 },
  datePickerWrap: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 6 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 5 },
  sectionTitle: { fontSize: 18, fontWeight: '700' },
  addItem: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, borderRadius: 10 },
  addItemText: { fontSize: 14, fontWeight: '600' },
  itemCard: { gap: 12 },
  itemHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  itemTitle: { fontSize: 15, fontWeight: '700' },
  itemNumbers: { flexDirection: 'row', gap: 9 },
  quantityField: { flex: 1 },
  priceField: { flex: 1.25 },
  lineTotal: { textAlign: 'right', fontSize: 13, fontWeight: '600' },
  paymentOptions: { flexDirection: 'row', gap: 8 },
  paymentChip: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  summary: { gap: 10 },
  summaryLine: { flexDirection: 'row', justifyContent: 'space-between' },
  summaryStrong: { fontSize: 16, fontWeight: '700' },
  switchRow: { minHeight: 62, borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchText: { flex: 1, gap: 3 },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.42)' },
  modalSheet: { maxHeight: '75%', minHeight: 240, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 28 },
  modalHeader: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  option: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  optionText: { flex: 1, gap: 3 },
  optionLabel: { fontSize: 16, fontWeight: '600' },
  attachmentCard: { gap: 10 },
  attachmentHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  attachmentCopy: { flex: 1, gap: 3 },
  pickButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, borderRadius: 9 },
  pickButtonText: { fontSize: 14, fontWeight: '600' },
  attachmentRow: { minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 9, flexDirection: 'row', alignItems: 'center', gap: 9 },
  attachmentName: { flex: 1, fontSize: 14, lineHeight: 19 },
  removeAttachment: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});

function attachmentContentType(fileName: string): string | null {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  return null;
}
