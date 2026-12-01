import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { router, useFocusEffect } from 'expo-router';
import { Decimal } from 'decimal.js';
import * as Crypto from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import type {
  RoyaltyCompanySettingsRow,
  RoyaltyRecordRow,
  RoyaltyReturnRow,
} from '../src/types/database';
import { ActionButton, Card, ChoiceField, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';
import { formatPeso } from '../src/utils/financial';

type VatTreatment = 'VAT_INCLUSIVE' | 'VAT_EXCLUSIVE' | 'NON_VAT' | 'VAT_EXEMPT' | 'UNCLASSIFIED';
type Basis = 'VAT_EXCLUSIVE' | 'BILLING_AMOUNT';

interface RoyaltyWorkspaceData {
  records: RoyaltyRecordRow[];
  returns: RoyaltyReturnRow[];
  settings: RoyaltyCompanySettingsRow | null;
}

interface RoyaltySettingsForm {
  default_vat_rate: string;
  default_royalty_rate: string;
  default_royalty_basis: Basis;
  default_withholding_rate: string;
  default_withholding_basis: Basis;
  default_additional_withholding_rate: string;
  default_additional_withholding_basis: Basis;
  default_ewt_rate: string;
  default_ewt_basis: Basis;
  default_retention_rate: string;
  default_retention_basis: Basis;
  deduction_confirmation_threshold: string;
}

const defaultSettingsForm: RoyaltySettingsForm = {
  default_vat_rate: '',
  default_royalty_rate: '3',
  default_royalty_basis: 'VAT_EXCLUSIVE',
  default_withholding_rate: '2',
  default_withholding_basis: 'VAT_EXCLUSIVE',
  default_additional_withholding_rate: '',
  default_additional_withholding_basis: 'VAT_EXCLUSIVE',
  default_ewt_rate: '',
  default_ewt_basis: 'VAT_EXCLUSIVE',
  default_retention_rate: '',
  default_retention_basis: 'VAT_EXCLUSIVE',
  deduction_confirmation_threshold: '10000',
};

const vatOptions: { label: string; value: VatTreatment }[] = [
  { label: 'VAT inclusive', value: 'VAT_INCLUSIVE' },
  { label: 'VAT exclusive', value: 'VAT_EXCLUSIVE' },
  { label: 'Non-VAT', value: 'NON_VAT' },
  { label: 'VAT exempt', value: 'VAT_EXEMPT' },
  { label: 'Unclassified', value: 'UNCLASSIFIED' },
];
const basisOptions: { label: string; value: Basis }[] = [
  { label: 'VAT-exclusive', value: 'VAT_EXCLUSIVE' },
  { label: 'Billing amount', value: 'BILLING_AMOUNT' },
];

function localDateKey(value: Date): string {
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
}

function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function parseAmount(value: string, label: string): Decimal {
  const normalized = value.trim();
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(normalized)) {
    throw new Error(`Enter a valid ${label} with up to two decimal places.`);
  }
  return new Decimal(normalized);
}

function parseRate(value: string, label: string): Decimal {
  const normalized = value.trim();
  if (!/^(?:\d+(?:\.\d{1,4})?|\.\d{1,4})$/.test(normalized)) {
    throw new Error(`Enter a valid ${label} from 0 to 100.`);
  }
  const rate = new Decimal(normalized);
  if (rate.lessThan(0) || rate.greaterThan(100)) {
    throw new Error(`${label} must be from 0 to 100.`);
  }
  return rate;
}

function rounded(value: Decimal): Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

function settingsFormFromRow(settings: RoyaltyCompanySettingsRow | null): RoyaltySettingsForm {
  if (!settings) return defaultSettingsForm;
  return {
    default_vat_rate: settings.default_vat_rate == null ? '' : String(settings.default_vat_rate),
    default_royalty_rate: String(settings.default_royalty_rate),
    default_royalty_basis: settings.default_royalty_basis === 'BILLING_AMOUNT'
      ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE',
    default_withholding_rate: String(settings.default_withholding_rate),
    default_withholding_basis: settings.default_withholding_basis === 'BILLING_AMOUNT'
      ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE',
    default_additional_withholding_rate: settings.default_additional_withholding_rate == null
      ? '' : String(settings.default_additional_withholding_rate),
    default_additional_withholding_basis: settings.default_additional_withholding_basis === 'BILLING_AMOUNT'
      ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE',
    default_ewt_rate: settings.default_ewt_rate == null ? '' : String(settings.default_ewt_rate),
    default_ewt_basis: settings.default_ewt_basis === 'BILLING_AMOUNT' ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE',
    default_retention_rate: settings.default_retention_rate == null
      ? '' : String(settings.default_retention_rate),
    default_retention_basis: settings.default_retention_basis === 'BILLING_AMOUNT'
      ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE',
    deduction_confirmation_threshold: String(settings.deduction_confirmation_threshold),
  };
}

export default function RoyaltiesScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const canManage = profile?.role === 'admin' || profile?.role === 'creator';
  const [data, setData] = useState<RoyaltyWorkspaceData | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showReturn, setShowReturn] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState<RoyaltySettingsForm>(defaultSettingsForm);
  const [clientName, setClientName] = useState('');
  const [billingAmount, setBillingAmount] = useState('');
  const [vatTreatment, setVatTreatment] = useState<VatTreatment>('UNCLASSIFIED');
  const [vatRate, setVatRate] = useState('');
  const [vatAmount, setVatAmount] = useState('0');
  const [royaltyRate, setRoyaltyRate] = useState('3');
  const [royaltyBasis, setRoyaltyBasis] = useState<Basis>('VAT_EXCLUSIVE');
  const [withholdingRate, setWithholdingRate] = useState('2');
  const [withholdingBasis, setWithholdingBasis] = useState<Basis>('VAT_EXCLUSIVE');
  const [additionalWithholdingRate, setAdditionalWithholdingRate] = useState('');
  const [additionalWithholdingBasis, setAdditionalWithholdingBasis] = useState<Basis>('VAT_EXCLUSIVE');
  const [ewtRate, setEwtRate] = useState('');
  const [ewtBasis, setEwtBasis] = useState<Basis>('VAT_EXCLUSIVE');
  const [retentionRate, setRetentionRate] = useState('');
  const [retentionBasis, setRetentionBasis] = useState<Basis>('VAT_EXCLUSIVE');
  const [remarks, setRemarks] = useState('');
  const [billingDate, setBillingDate] = useState(new Date());
  const [showBillingDatePicker, setShowBillingDatePicker] = useState(false);
  const [returnAmount, setReturnAmount] = useState('');
  const [returnReference, setReturnReference] = useState('');
  const [returnRemarks, setReturnRemarks] = useState('');
  const [returnDate, setReturnDate] = useState(new Date());
  const [showReturnDatePicker, setShowReturnDatePicker] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const createRequest = useRef<{ signature: string; key: string } | null>(null);
  const returnRequest = useRef<{ signature: string; key: string } | null>(null);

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
      const [recordsResult, returnsResult, settingsResult] = await Promise.all([
        client.from('royalty_records')
          .select('*')
          .order('billing_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(500),
        client.from('royalty_returns')
          .select('*')
          .order('return_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(1000),
        client.from('royalty_company_settings')
          .select('*')
          .maybeSingle(),
      ]);
      if (recordsResult.error) throw recordsResult.error;
      if (returnsResult.error) throw returnsResult.error;
      if (settingsResult.error) throw settingsResult.error;
      setData({
        records: recordsResult.data ?? [],
        returns: returnsResult.data ?? [],
        settings: settingsResult.data,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Royalty information could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const selectedRecord = data?.records.find((record) => record.id === selectedId) ?? null;
  const selectedReturns = useMemo(() => (data?.returns ?? [])
    .filter((item) => item.record_id === selectedId)
    .slice()
    .reverse(), [data?.returns, selectedId]);
  const visibleRecords = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    const rows = (data?.records ?? []).filter((record) =>
      !term || record.client_name.toLocaleLowerCase().includes(term)
        || record.billing_date.includes(term)
        || record.status.includes(term));
    return showAll ? rows : rows.slice(0, 100);
  }, [data?.records, query, showAll]);

  const totals = useMemo(() => (data?.records ?? []).reduce((result, record) => ({
    gross: result.gross.plus(record.gross_billing_amount || 0),
    deductions: result.deductions.plus(record.total_deductions || 0),
    outstanding: result.outstanding.plus(record.outstanding_return || 0),
    pending: result.pending + (record.status === 'pending' ? 1 : 0),
  }), {
    gross: new Decimal(0),
    deductions: new Decimal(0),
    outstanding: new Decimal(0),
    pending: 0,
  }), [data?.records]);

  function onDateChange(
    event: DateTimePickerEvent,
    selectedDate: Date | undefined,
    setDate: (date: Date) => void,
    setVisible: (visible: boolean) => void,
  ) {
    if (Platform.OS !== 'ios') setVisible(false);
    if (selectedDate) setDate(selectedDate);
  }

  function openCreate() {
    const settings = data?.settings;
    setClientName('');
    setBillingAmount('');
    setVatTreatment('UNCLASSIFIED');
    setVatRate(settings?.default_vat_rate == null ? '' : String(settings.default_vat_rate));
    setVatAmount('0');
    setRoyaltyRate(String(settings?.default_royalty_rate ?? 3));
    setRoyaltyBasis(settings?.default_royalty_basis === 'BILLING_AMOUNT' ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE');
    setWithholdingRate(String(settings?.default_withholding_rate ?? 2));
    setWithholdingBasis(settings?.default_withholding_basis === 'BILLING_AMOUNT' ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE');
    setAdditionalWithholdingRate(settings?.default_additional_withholding_rate == null
      ? '' : String(settings.default_additional_withholding_rate));
    setAdditionalWithholdingBasis(settings?.default_additional_withholding_basis === 'BILLING_AMOUNT'
      ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE');
    setEwtRate(settings?.default_ewt_rate == null ? '' : String(settings.default_ewt_rate));
    setEwtBasis(settings?.default_ewt_basis === 'BILLING_AMOUNT' ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE');
    setRetentionRate(settings?.default_retention_rate == null ? '' : String(settings.default_retention_rate));
    setRetentionBasis(settings?.default_retention_basis === 'BILLING_AMOUNT'
      ? 'BILLING_AMOUNT' : 'VAT_EXCLUSIVE');
    setRemarks('');
    setBillingDate(new Date());
    setError(null);
    setShowCreate(true);
    setSelectedId(null);
  }

  async function saveRecord(confirmed = false) {
    const client = supabase;
    if (!client || !canManage) {
      setError('Only a company Admin or Creator can save royalty records.');
      return;
    }
    try {
      const amount = parseAmount(billingAmount, 'billing amount');
      const vat = parseAmount(vatAmount || '0', 'VAT amount');
      const vatRateValue = parseRate(vatRate || '0', 'VAT rate');
      const royaltyRateValue = parseRate(royaltyRate, 'royalty rate');
      const withholdingRateValue = parseRate(withholdingRate, 'withholding rate');
      const additionalRate = additionalWithholdingRate.trim()
        ? parseRate(additionalWithholdingRate, 'additional withholding rate') : null;
      const ewtRateValue = ewtRate.trim() ? parseRate(ewtRate, 'EWT rate') : null;
      const retentionRateValue = retentionRate.trim()
        ? parseRate(retentionRate, 'retention rate') : null;
      if (amount.lessThanOrEqualTo(0)) throw new Error('Billing amount must be greater than zero.');
      if (vat.lessThan(0)) throw new Error('VAT amount cannot be negative.');
      if (!clientName.trim() || clientName.trim().length > 200) {
        throw new Error('Enter a client or payee name up to 200 characters.');
      }
      if (remarks.length > 2000) throw new Error('Remarks can be up to 2,000 characters.');
      const dateKey = localDateKey(billingDate);
      if (!isValidDateKey(dateKey)) throw new Error('Choose a valid billing date.');
      if (vatTreatment !== 'VAT_INCLUSIVE' && vatTreatment !== 'VAT_EXCLUSIVE' && vat.greaterThan(0)) {
        throw new Error('VAT amount is only allowed for VAT-inclusive or VAT-exclusive treatment.');
      }

      const billing = rounded(amount);
      const declaredVat = rounded(vat);
      const vatExclusive = vatTreatment === 'VAT_INCLUSIVE'
        ? rounded(billing.div(new Decimal(1).plus(vatRateValue.div(100))))
        : billing;
      const gross = vatTreatment === 'VAT_EXCLUSIVE'
        ? rounded(billing.plus(declaredVat))
        : billing;
      const royaltyBase = royaltyBasis === 'BILLING_AMOUNT' ? billing : vatExclusive;
      const withholdingBase = withholdingBasis === 'BILLING_AMOUNT' ? billing : vatExclusive;
      const royalty = rounded(royaltyBase.mul(royaltyRateValue).div(100));
      const withholding = rounded(withholdingBase.mul(withholdingRateValue).div(100));
      const optionalDeduction = (rate: Decimal | null, basis: Basis) => rate
        ? rounded((basis === 'BILLING_AMOUNT' ? billing : vatExclusive).mul(rate).div(100))
        : new Decimal(0);
      const additional = optionalDeduction(additionalRate, additionalWithholdingBasis);
      const ewt = optionalDeduction(ewtRateValue, ewtBasis);
      const retention = optionalDeduction(retentionRateValue, retentionBasis);
      const deductions = rounded(royalty.plus(withholding).plus(additional).plus(ewt).plus(retention));
      if (deductions.greaterThan(gross)) throw new Error('Total deductions cannot exceed the gross billing amount.');
      const defaultRoyaltyRate = new Decimal(data?.settings?.default_royalty_rate ?? 3);
      const defaultWithholdingRate = new Decimal(data?.settings?.default_withholding_rate ?? 2);
      const threshold = new Decimal(data?.settings?.deduction_confirmation_threshold ?? 10000);
      const needsConfirmation = additional.plus(ewt).plus(retention).greaterThan(0)
        || deductions.greaterThanOrEqualTo(threshold)
        || !royaltyRateValue.equals(defaultRoyaltyRate)
        || !withholdingRateValue.equals(defaultWithholdingRate);
      if (needsConfirmation && !confirmed) {
        Alert.alert(
          'Confirm royalty deductions',
          `Total deductions are ${formatPeso(deductions)}. Review the calculation before saving.`,
          [
            { text: 'Review', style: 'cancel' },
            { text: 'Confirm and save', onPress: () => { void saveRecord(true); } },
          ],
        );
        return;
      }

      const payload: Record<string, unknown> = {
        client_name: clientName.trim(),
        billing_date: dateKey,
        billing_amount: billing.toFixed(2),
        vat_treatment: vatTreatment,
        vat_rate: vatRateValue.toFixed(4),
        vat_amount: declaredVat.toFixed(2),
        royalty_rate: royaltyRateValue.toFixed(4),
        royalty_basis: royaltyBasis,
        withholding_rate: withholdingRateValue.toFixed(4),
        withholding_basis: withholdingBasis,
        additional_withholding_rate: additionalRate?.toFixed(4) ?? null,
        additional_withholding_basis: additionalWithholdingBasis,
        ewt_rate: ewtRateValue?.toFixed(4) ?? null,
        ewt_basis: ewtBasis,
        retention_rate: retentionRateValue?.toFixed(4) ?? null,
        retention_basis: retentionBasis,
        remarks: remarks.trim(),
      };
      const signature = JSON.stringify(payload);
      if (createRequest.current?.signature !== signature) {
        createRequest.current = { signature, key: Crypto.randomUUID() };
      }
      payload.idempotency_key = createRequest.current.key;
      setSaving(true);
      setError(null);
      setNotice(null);
      const { error: saveError } = await client.rpc('save_royalty_record', { p_id: null, p_payload: payload });
      if (saveError) throw saveError;
      createRequest.current = null;
      setShowCreate(false);
      setNotice('Royalty record saved.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Royalty record could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  function openSettings() {
    setSettingsForm(settingsFormFromRow(data?.settings ?? null));
    setShowCreate(false);
    setShowReturn(false);
    setSelectedId(null);
    setError(null);
    setShowSettings(true);
  }

  async function saveSettings() {
    const client = supabase;
    if (!client || !canManage) {
      setError('Only a company Admin or Creator can manage royalty settings.');
      return;
    }
    try {
      const optionalRate = (value: string, label: string) => value.trim()
        ? parseRate(value, label).toFixed(4) : null;
      const requiredRate = (value: string, label: string) => parseRate(value, label).toFixed(4);
      const threshold = parseAmount(settingsForm.deduction_confirmation_threshold, 'confirmation threshold');
      const settings = {
        default_vat_rate: optionalRate(settingsForm.default_vat_rate, 'default VAT rate'),
        default_royalty_rate: requiredRate(settingsForm.default_royalty_rate, 'default royalty rate'),
        default_royalty_basis: settingsForm.default_royalty_basis,
        default_withholding_rate: requiredRate(settingsForm.default_withholding_rate, 'default withholding rate'),
        default_withholding_basis: settingsForm.default_withholding_basis,
        default_additional_withholding_rate: optionalRate(
          settingsForm.default_additional_withholding_rate, 'default additional withholding rate',
        ),
        default_additional_withholding_basis: settingsForm.default_additional_withholding_basis,
        default_ewt_rate: optionalRate(settingsForm.default_ewt_rate, 'default EWT rate'),
        default_ewt_basis: settingsForm.default_ewt_basis,
        default_retention_rate: optionalRate(settingsForm.default_retention_rate, 'default retention rate'),
        default_retention_basis: settingsForm.default_retention_basis,
        deduction_confirmation_threshold: rounded(threshold).toFixed(2),
      };
      setSaving(true);
      setError(null);
      setNotice(null);
      const { error: saveError } = await client.rpc('save_royalty_company_settings', {
        p_settings: settings,
      });
      if (saveError) throw saveError;
      setShowSettings(false);
      setNotice('Company royalty settings saved. Existing records keep their saved rates.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Royalty settings could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function recordReturn() {
    const client = supabase;
    const record = selectedRecord;
    if (!client || !record || !canManage) {
      setError('Only a company Admin or Creator can record withholding returns.');
      return;
    }
    try {
      const amount = parseAmount(returnAmount, 'return amount');
      const outstanding = new Decimal(record.outstanding_return || 0);
      if (amount.lessThanOrEqualTo(0) || amount.greaterThan(outstanding)) {
        throw new Error('Return amount must be greater than zero and cannot exceed the outstanding balance.');
      }
      if (returnReference.trim().length > 120 || returnRemarks.length > 1000) {
        throw new Error('Reference must be within 120 characters and remarks within 1,000 characters.');
      }
      const dateKey = localDateKey(returnDate);
      if (!isValidDateKey(dateKey)) throw new Error('Choose a valid return date.');
      const payload: Record<string, unknown> = {
        amount: rounded(amount).toFixed(2),
        return_date: dateKey,
        reference: returnReference.trim(),
        remarks: returnRemarks.trim(),
        idempotency_key: returnRequest.current?.key ?? Crypto.randomUUID(),
      };
      const signature = JSON.stringify([record.id, payload.amount, dateKey, payload.reference, payload.remarks]);
      if (returnRequest.current?.signature !== signature) {
        returnRequest.current = { signature, key: String(payload.idempotency_key) };
      } else {
        payload.idempotency_key = returnRequest.current.key;
      }
      setSaving(true);
      setError(null);
      setNotice(null);
      const { error: returnError } = await client.rpc('record_royalty_return', {
        p_record_id: record.id,
        p_payload: payload,
      });
      if (returnError) throw returnError;
      returnRequest.current = null;
      setShowReturn(false);
      setReturnAmount('');
      setReturnReference('');
      setReturnRemarks('');
      setNotice('Withholding return recorded.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Withholding return could not be recorded.');
    } finally {
      setSaving(false);
    }
  }

  function confirmReturn() {
    Alert.alert(
      'Record withholding return?',
      `${formatPeso(returnAmount)} will be added to the returned amount.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Record return', onPress: () => { void recordReturn(); } },
      ],
    );
  }

  const isVatEntry = vatTreatment === 'VAT_INCLUSIVE' || vatTreatment === 'VAT_EXCLUSIVE';
  const preview = useMemo(() => {
    try {
      const billing = parseAmount(billingAmount, 'billing amount');
      if (!billing.greaterThan(0)) return null;
      const vat = rounded(parseAmount(vatAmount || '0', 'VAT amount'));
      const vatRateValue = parseRate(vatRate || '0', 'VAT rate');
      const royaltyRateValue = parseRate(royaltyRate, 'royalty rate');
      const withholdingRateValue = parseRate(withholdingRate, 'withholding rate');
      const additionalRate = additionalWithholdingRate.trim()
        ? parseRate(additionalWithholdingRate, 'additional withholding rate') : null;
      const ewtRateValue = ewtRate.trim() ? parseRate(ewtRate, 'EWT rate') : null;
      const retentionRateValue = retentionRate.trim()
        ? parseRate(retentionRate, 'retention rate') : null;
      const vatExclusive = vatTreatment === 'VAT_INCLUSIVE'
        ? rounded(billing.div(new Decimal(1).plus(vatRateValue.div(100))))
        : billing;
      const gross = vatTreatment === 'VAT_EXCLUSIVE' ? rounded(billing.plus(vat)) : rounded(billing);
      const royalty = rounded(
        (royaltyBasis === 'BILLING_AMOUNT' ? billing : vatExclusive)
          .mul(royaltyRateValue).div(100),
      );
      const withholding = rounded(
        (withholdingBasis === 'BILLING_AMOUNT' ? billing : vatExclusive)
          .mul(withholdingRateValue).div(100),
      );
      const optionalDeduction = (rate: Decimal | null, basis: Basis) => rate
        ? rounded((basis === 'BILLING_AMOUNT' ? billing : vatExclusive).mul(rate).div(100))
        : new Decimal(0);
      const additional = optionalDeduction(additionalRate, additionalWithholdingBasis);
      const ewt = optionalDeduction(ewtRateValue, ewtBasis);
      const retention = optionalDeduction(retentionRateValue, retentionBasis);
      const deductions = rounded(royalty.plus(withholding).plus(additional).plus(ewt).plus(retention));
      return {
        gross,
        royalty,
        withholding,
        additional,
        ewt,
        retention,
        deductions,
        net: rounded(gross.minus(deductions)),
        valid: deductions.lessThanOrEqualTo(gross),
      };
    } catch {
      return null;
    }
  }, [
    additionalWithholdingBasis,
    additionalWithholdingRate,
    billingAmount,
    ewtBasis,
    ewtRate,
    retentionBasis,
    retentionRate,
    royaltyBasis,
    royaltyRate,
    vatAmount,
    vatRate,
    vatTreatment,
    withholdingBasis,
    withholdingRate,
  ]);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={undefined}
      >
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>More</Text>
        </Pressable>
        <PageHeading title="Royalties" subtitle="Track billing calculations and actual withholding returns." />
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Reload royalties" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {notice ? <Notice message={notice} /> : null}
        {canManage && !showCreate && !selectedRecord && !showSettings ? (
          <View style={styles.topActions}>
            <ActionButton title="New royalty record" onPress={openCreate} />
            <ActionButton title="Company settings" onPress={openSettings} secondary />
          </View>
        ) : null}
        {data ? (
          <>
            <View style={styles.metrics}>
              <Card style={styles.metricCard}>
                <Text style={[styles.metricLabel, { color: colors.muted }]}>Gross billings</Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>{formatPeso(totals.gross)}</Text>
              </Card>
              <Card style={styles.metricCard}>
                <Text style={[styles.metricLabel, { color: colors.muted }]}>Outstanding returns</Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>{formatPeso(totals.outstanding)}</Text>
                <Text style={[styles.metricNote, { color: colors.muted }]}>{totals.pending} pending records</Text>
              </Card>
            </View>
            <View style={[styles.searchWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <Ionicons name="search-outline" size={18} color={colors.muted} />
              <TextInput
                accessibilityLabel="Search royalty records"
                value={query}
                onChangeText={setQuery}
                placeholder="Search client or date"
                placeholderTextColor={colors.muted}
                style={[styles.search, { color: colors.text }]}
                returnKeyType="search"
              />
            </View>
            {loading ? <ActivityIndicator color={colors.accent} /> : null}
            {selectedRecord ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => { setSelectedId(null); setShowReturn(false); setError(null); }}
                  style={styles.back}
                >
                  <Ionicons name="chevron-back" size={20} color={colors.accent} />
                  <Text style={[styles.backText, { color: colors.accent }]}>All royalty records</Text>
                </Pressable>
                <Card>
                  <Text style={[styles.detailTitle, { color: colors.text }]}>{selectedRecord.client_name}</Text>
                  <Text style={[styles.meta, { color: colors.muted }]}>
                    {selectedRecord.billing_date} · {selectedRecord.status}
                  </Text>
                  <Detail label="Gross billing" value={formatPeso(selectedRecord.gross_billing_amount)} />
                  <Detail label="Royalty" value={formatPeso(selectedRecord.royalty_amount)} />
                  <Detail label="Total deductions" value={formatPeso(selectedRecord.total_deductions)} />
                  <Detail label="Initial net amount" value={formatPeso(selectedRecord.initial_net_amount)} />
                  <Detail label="Returned" value={formatPeso(selectedRecord.returned_amount)} />
                  <View style={[styles.balanceRow, { borderTopColor: colors.line }]}>
                    <Text style={[styles.balanceLabel, { color: colors.text }]}>Outstanding return</Text>
                    <Text style={[styles.balanceValue, { color: colors.text }]}>
                      {formatPeso(selectedRecord.outstanding_return)}
                    </Text>
                  </View>
                  <Detail label="Final net amount" value={formatPeso(selectedRecord.final_net_amount)} />
                  {selectedRecord.remarks ? (
                    <Text style={[styles.meta, { color: colors.muted }]}>{selectedRecord.remarks}</Text>
                  ) : null}
                </Card>
                {canManage && selectedRecord.outstanding_return > 0 ? (
                  showReturn ? (
                    <Card>
                      <Text style={[styles.sectionTitle, { color: colors.text }]}>Record actual return</Text>
                      <Text style={[styles.help, { color: colors.muted }]}>
                        Cannot exceed {formatPeso(selectedRecord.outstanding_return)} outstanding.
                      </Text>
                      <Field
                        label="Amount returned (PHP)"
                        value={returnAmount}
                        onChangeText={setReturnAmount}
                        keyboardType="decimal-pad"
                        placeholder="0.00"
                        editable={!saving}
                      />
                      <DateField
                        label="Return date"
                        date={returnDate}
                        visible={showReturnDatePicker}
                        onOpen={() => setShowReturnDatePicker(true)}
                        onChange={(event, date) => onDateChange(event, date, setReturnDate, setShowReturnDatePicker)}
                        onDone={() => setShowReturnDatePicker(false)}
                        disabled={saving}
                      />
                      <Field label="Reference" value={returnReference} onChangeText={setReturnReference} editable={!saving} />
                      <Field label="Remarks" value={returnRemarks} onChangeText={setReturnRemarks} multiline editable={!saving} />
                      <ActionButton title="Confirm and record return" onPress={confirmReturn} loading={saving} />
                      <ActionButton title="Cancel" onPress={() => setShowReturn(false)} secondary disabled={saving} />
                    </Card>
                  ) : (
                    <ActionButton title="Record actual return" onPress={() => setShowReturn(true)} secondary />
                  )
                ) : null}
                <Card>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>Return history</Text>
                  {selectedReturns.length ? selectedReturns.map((item) => (
                    <View key={item.id} style={[styles.historyRow, { borderBottomColor: colors.line }]}>
                      <Text style={[styles.amount, { color: colors.text }]}>{formatPeso(item.amount)}</Text>
                      <Text style={[styles.meta, { color: colors.muted }]}>
                        {item.return_date}{item.reference ? ` · ${item.reference}` : ''}
                      </Text>
                      {item.remarks ? <Text style={[styles.meta, { color: colors.muted }]}>{item.remarks}</Text> : null}
                    </View>
                  )) : (
                    <Text style={[styles.help, { color: colors.muted }]}>No returns have been recorded.</Text>
                  )}
                </Card>
              </>
            ) : showSettings ? (
              <Card>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Company royalty settings</Text>
                <Text style={[styles.help, { color: colors.muted }]}>
                  These defaults apply to new records only. Existing royalty records retain their saved rates.
                </Text>
                <Field
                  label="Default VAT rate (%) — optional"
                  value={settingsForm.default_vat_rate}
                  onChangeText={(value) => setSettingsForm((current) => ({ ...current, default_vat_rate: value }))}
                  keyboardType="decimal-pad"
                  editable={!saving}
                />
                <Field
                  label="Default royalty rate (%)"
                  value={settingsForm.default_royalty_rate}
                  onChangeText={(value) => setSettingsForm((current) => ({ ...current, default_royalty_rate: value }))}
                  keyboardType="decimal-pad"
                  editable={!saving}
                />
                <ChoiceField
                  label="Default royalty basis"
                  value={settingsForm.default_royalty_basis}
                  options={basisOptions}
                  onChange={(value) => setSettingsForm((current) => ({
                    ...current,
                    default_royalty_basis: value as Basis,
                  }))}
                />
                <Field
                  label="Default standard withholding (%)"
                  value={settingsForm.default_withholding_rate}
                  onChangeText={(value) => setSettingsForm((current) => ({ ...current, default_withholding_rate: value }))}
                  keyboardType="decimal-pad"
                  editable={!saving}
                />
                <ChoiceField
                  label="Default withholding basis"
                  value={settingsForm.default_withholding_basis}
                  options={basisOptions}
                  onChange={(value) => setSettingsForm((current) => ({
                    ...current,
                    default_withholding_basis: value as Basis,
                  }))}
                />
                <Field
                  label="Default additional withholding (%) — optional"
                  value={settingsForm.default_additional_withholding_rate}
                  onChangeText={(value) => setSettingsForm((current) => ({
                    ...current,
                    default_additional_withholding_rate: value,
                  }))}
                  keyboardType="decimal-pad"
                  editable={!saving}
                />
                <ChoiceField
                  label="Default additional withholding basis"
                  value={settingsForm.default_additional_withholding_basis}
                  options={basisOptions}
                  onChange={(value) => setSettingsForm((current) => ({
                    ...current,
                    default_additional_withholding_basis: value as Basis,
                  }))}
                />
                <Field
                  label="Default EWT rate (%) — optional"
                  value={settingsForm.default_ewt_rate}
                  onChangeText={(value) => setSettingsForm((current) => ({ ...current, default_ewt_rate: value }))}
                  keyboardType="decimal-pad"
                  editable={!saving}
                />
                <ChoiceField
                  label="Default EWT basis"
                  value={settingsForm.default_ewt_basis}
                  options={basisOptions}
                  onChange={(value) => setSettingsForm((current) => ({
                    ...current,
                    default_ewt_basis: value as Basis,
                  }))}
                />
                <Field
                  label="Default retention rate (%) — optional"
                  value={settingsForm.default_retention_rate}
                  onChangeText={(value) => setSettingsForm((current) => ({
                    ...current,
                    default_retention_rate: value,
                  }))}
                  keyboardType="decimal-pad"
                  editable={!saving}
                />
                <ChoiceField
                  label="Default retention basis"
                  value={settingsForm.default_retention_basis}
                  options={basisOptions}
                  onChange={(value) => setSettingsForm((current) => ({
                    ...current,
                    default_retention_basis: value as Basis,
                  }))}
                />
                <Field
                  label="Significant deduction confirmation threshold (PHP)"
                  value={settingsForm.deduction_confirmation_threshold}
                  onChangeText={(value) => setSettingsForm((current) => ({
                    ...current,
                    deduction_confirmation_threshold: value,
                  }))}
                  keyboardType="decimal-pad"
                  editable={!saving}
                />
                <ActionButton title="Save company settings" onPress={() => { void saveSettings(); }} loading={saving} />
                <ActionButton title="Cancel" onPress={() => setShowSettings(false)} secondary disabled={saving} />
              </Card>
            ) : showCreate ? (
              <Card>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>New royalty record</Text>
                <Field label="Client or payee" value={clientName} onChangeText={setClientName} autoCapitalize="words" editable={!saving} />
                <Field label="Billing amount (PHP)" value={billingAmount} onChangeText={setBillingAmount} keyboardType="decimal-pad" placeholder="0.00" editable={!saving} />
                <DateField
                  label="Billing date"
                  date={billingDate}
                  visible={showBillingDatePicker}
                  onOpen={() => setShowBillingDatePicker(true)}
                  onChange={(event, date) => onDateChange(event, date, setBillingDate, setShowBillingDatePicker)}
                  onDone={() => setShowBillingDatePicker(false)}
                  disabled={saving}
                />
                <ChoiceField
                  label="VAT treatment"
                  value={vatTreatment}
                  options={vatOptions}
                  onChange={(value) => setVatTreatment(value as VatTreatment)}
                />
                {isVatEntry ? (
                  <>
                    <Field label="VAT rate (%)" value={vatRate} onChangeText={setVatRate} keyboardType="decimal-pad" editable={!saving} />
                    {vatTreatment === 'VAT_EXCLUSIVE' ? (
                      <Field label="VAT amount (PHP)" value={vatAmount} onChangeText={setVatAmount} keyboardType="decimal-pad" editable={!saving} />
                    ) : null}
                  </>
                ) : null}
                <Field label="Royalty rate (%)" value={royaltyRate} onChangeText={setRoyaltyRate} keyboardType="decimal-pad" editable={!saving} />
                <ChoiceField label="Royalty calculation basis" value={royaltyBasis} options={basisOptions} onChange={(value) => setRoyaltyBasis(value as Basis)} />
                <Field label="Withholding rate (%)" value={withholdingRate} onChangeText={setWithholdingRate} keyboardType="decimal-pad" editable={!saving} />
                <ChoiceField label="Withholding calculation basis" value={withholdingBasis} options={basisOptions} onChange={(value) => setWithholdingBasis(value as Basis)} />
                <Field
                  label="Additional withholding rate (%) — optional"
                  value={additionalWithholdingRate}
                  onChangeText={setAdditionalWithholdingRate}
                  keyboardType="decimal-pad"
                  editable={!saving}
                />
                <ChoiceField
                  label="Additional withholding basis"
                  value={additionalWithholdingBasis}
                  options={basisOptions}
                  onChange={(value) => setAdditionalWithholdingBasis(value as Basis)}
                />
                <Field label="EWT rate (%) — optional" value={ewtRate} onChangeText={setEwtRate} keyboardType="decimal-pad" editable={!saving} />
                <ChoiceField label="EWT basis" value={ewtBasis} options={basisOptions} onChange={(value) => setEwtBasis(value as Basis)} />
                <Field
                  label="Retention rate (%) — optional"
                  value={retentionRate}
                  onChangeText={setRetentionRate}
                  keyboardType="decimal-pad"
                  editable={!saving}
                />
                <ChoiceField
                  label="Retention basis"
                  value={retentionBasis}
                  options={basisOptions}
                  onChange={(value) => setRetentionBasis(value as Basis)}
                />
                <Field label="Remarks" value={remarks} onChangeText={setRemarks} multiline editable={!saving} />
                {preview ? (
                  <View style={[styles.preview, { backgroundColor: colors.surfaceMuted, borderColor: colors.line }]}>
                    <Text style={[styles.previewTitle, { color: colors.text }]}>Calculation preview</Text>
                    <Detail label="Gross billing" value={formatPeso(preview.gross)} />
                    <Detail label="Royalty" value={formatPeso(preview.royalty)} />
                    <Detail label="Standard withholding" value={formatPeso(preview.withholding)} />
                    {preview.additional.greaterThan(0) ? (
                      <Detail label="Additional withholding" value={formatPeso(preview.additional)} />
                    ) : null}
                    {preview.ewt.greaterThan(0) ? <Detail label="EWT" value={formatPeso(preview.ewt)} /> : null}
                    {preview.retention.greaterThan(0) ? (
                      <Detail label="Retention" value={formatPeso(preview.retention)} />
                    ) : null}
                    <Detail label="Total deductions" value={formatPeso(preview.deductions)} />
                    <Detail label="Estimated net" value={formatPeso(preview.net)} />
                    {!preview.valid ? (
                      <Text style={[styles.help, { color: colors.danger }]}>
                        Deductions exceed the gross billing amount.
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                <ActionButton title="Save royalty record" onPress={() => { void saveRecord(); }} loading={saving} />
                <ActionButton title="Cancel" onPress={() => setShowCreate(false)} secondary disabled={saving} />
              </Card>
            ) : (
              <View style={styles.list}>
                {visibleRecords.length ? visibleRecords.map((record) => (
                  <Pressable
                    key={record.id}
                    accessibilityRole="button"
                    accessibilityLabel={`View royalty record for ${record.client_name}`}
                    onPress={() => { setSelectedId(record.id); setError(null); }}
                  >
                    <Card style={styles.recordCard}>
                      <View style={styles.recordCopy}>
                        <Text numberOfLines={1} style={[styles.recordTitle, { color: colors.text }]}>{record.client_name}</Text>
                        <Text style={[styles.meta, { color: colors.muted }]}>{record.billing_date} · {record.status}</Text>
                        <Text style={[styles.meta, { color: colors.muted }]}>
                          Outstanding return {formatPeso(record.outstanding_return)}
                        </Text>
                      </View>
                      <Text style={[styles.amount, { color: colors.text }]}>{formatPeso(record.gross_billing_amount)}</Text>
                      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                    </Card>
                  </Pressable>
                )) : (
                  <Card>
                    <Text style={[styles.recordTitle, { color: colors.text }]}>
                      {query.trim() ? 'No matching royalty records' : 'No royalty records yet'}
                    </Text>
                    <Text style={[styles.meta, { color: colors.muted }]}>
                      {query.trim() ? 'Try another client name or billing date.' : 'Create a royalty record to track deductions and returns.'}
                    </Text>
                  </Card>
                )}
                {!showAll && (data.records.length > 100 || query.trim()) ? (
                  <ActionButton title="Show all matching records" onPress={() => setShowAll(true)} secondary />
                ) : null}
                {data.records.length === 500 ? (
                  <Text style={[styles.help, { color: colors.muted }]}>Showing the 500 most recent records.</Text>
                ) : null}
              </View>
            )}
          </>
        ) : loading ? (
          <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View>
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

function DateField({
  label,
  date,
  visible,
  onOpen,
  onChange,
  onDone,
  disabled,
}: {
  label: string;
  date: Date;
  visible: boolean;
  onOpen: () => void;
  onChange: (event: DateTimePickerEvent, date?: Date) => void;
  onDone: () => void;
  disabled: boolean;
}) {
  const colors = useAppTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: colors.text }]}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${date.toLocaleDateString()}`}
        onPress={onOpen}
        disabled={disabled}
        style={[styles.dateButton, { backgroundColor: colors.surface, borderColor: colors.line }]}
      >
        <Ionicons name="calendar-outline" size={19} color={colors.muted} />
        <Text style={[styles.dateText, { color: colors.text }]}>{date.toLocaleDateString()}</Text>
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </Pressable>
      {visible ? (
        <View style={[styles.datePickerWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <DateTimePicker value={date} mode="date" display="default" onChange={onChange} />
          <ActionButton title="Done" onPress={onDone} secondary />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 14, paddingBottom: 36 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  loading: { minHeight: 120, alignItems: 'center', justifyContent: 'center' },
  metrics: { flexDirection: 'row', gap: 10 },
  topActions: { gap: 8 },
  metricCard: { flex: 1, minHeight: 82, justifyContent: 'center', gap: 5 },
  metricLabel: { fontSize: 12, lineHeight: 17 },
  metricValue: { fontSize: 17, fontWeight: '700' },
  metricNote: { fontSize: 12, lineHeight: 16 },
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  list: { gap: 10 },
  recordCard: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  recordCopy: { flex: 1, gap: 3 },
  recordTitle: { fontSize: 16, fontWeight: '700' },
  amount: { fontSize: 14, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 19 },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  preview: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 3 },
  previewTitle: { fontSize: 15, fontWeight: '700' },
  detailTitle: { fontSize: 20, fontWeight: '700' },
  help: { fontSize: 14, lineHeight: 20 },
  field: { gap: 7 },
  fieldLabel: { fontSize: 14, fontWeight: '600' },
  dateButton: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10 },
  dateText: { flex: 1, fontSize: 16 },
  datePickerWrap: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 6 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 5 },
  detailValue: { flex: 1, textAlign: 'right', fontSize: 14, fontWeight: '500' },
  balanceRow: { borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, marginTop: 4 },
  balanceLabel: { fontSize: 16, fontWeight: '700' },
  balanceValue: { fontSize: 17, fontWeight: '700' },
  historyRow: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 9, gap: 3 },
});
