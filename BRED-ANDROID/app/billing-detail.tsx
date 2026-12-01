import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Decimal } from 'decimal.js';
import * as Crypto from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import type {
  ProjectBillingAdjustmentRow,
  ProjectBillingAgingRow,
  ProjectBillingCollectionRow,
  ProjectBillingRefundRow,
  ProjectBillingWithholdingRemittanceRow,
  ProjectBillingWithholdingRow,
} from '../src/types/database';
import { ActionButton, Card, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';
import { formatPeso } from '../src/utils/financial';

interface BillingDetails {
  billing: ProjectBillingAgingRow;
  withholding: ProjectBillingWithholdingRow;
  projectName: string;
  payments: ProjectBillingCollectionRow[];
  refunds: ProjectBillingRefundRow[];
  remittances: ProjectBillingWithholdingRemittanceRow[];
  adjustments: ProjectBillingAdjustmentRow[];
}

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

const payableStatuses = new Set(['Approved', 'Certified', 'Paid']);

export default function BillingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useAppTheme();
  const { profile } = useAuth();
  const [details, setDetails] = useState<BillingDetails | null>(null);
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [bankReference, setBankReference] = useState('');
  const [documentPath, setDocumentPath] = useState('');
  const [remarks, setRemarks] = useState('');
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundDate, setRefundDate] = useState(new Date());
  const [showRefundDatePicker, setShowRefundDatePicker] = useState(false);
  const [refundReference, setRefundReference] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [showRemittanceForm, setShowRemittanceForm] = useState(false);
  const [remittanceAmount, setRemittanceAmount] = useState('');
  const [remittanceDate, setRemittanceDate] = useState(new Date());
  const [showRemittanceDatePicker, setShowRemittanceDatePicker] = useState(false);
  const [paymentReference, setPaymentReference] = useState('');
  const [proofDocumentPath, setProofDocumentPath] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');
  const [notice, setNotice] = useState<string | null>(null);
  const request = useRef<{ signature: string; key: string } | null>(null);
  const refundRequest = useRef<{ signature: string; key: string } | null>(null);
  const remittanceRequest = useRef<{ signature: string; key: string } | null>(null);

  const load = useCallback(async () => {
    const client = supabase;
    if (!client || !id) {
      setLoading(false);
      setError('This billing record could not be opened.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data: billing, error: billingError } = await client
        .from('project_billing_aging')
        .select('*')
        .eq('id', id)
        .single();
      if (billingError) throw billingError;
      const [
        projectResult,
        paymentsResult,
        adjustmentsResult,
        refundsResult,
        withholdingResult,
        remittancesResult,
      ] = await Promise.all([
        client.from('projects').select('name').eq('id', billing.project_id).single(),
        client.from('project_billing_collections')
          .select('*')
          .eq('billing_id', id)
          .order('collection_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(500),
        client.from('project_billing_adjustments')
          .select('id,company_id,billing_id,adjustment_type,amount,approval_status,approval_note')
          .eq('billing_id', id)
          .order('id', { ascending: true }),
        client.from('project_billing_refunds')
          .select('id,company_id,billing_id,refund_date,amount,reference_number,reason,created_at')
          .eq('billing_id', id)
          .order('refund_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(500),
        client.from('project_billings')
          .select('id,total_withholding,withholding_remitted,withholding_remaining,withholding_status')
          .eq('id', id)
          .single(),
        client.from('project_billing_withholding_remittances')
          .select('id,company_id,billing_id,remittance_date,amount,payment_reference,proof_document_path,created_at')
          .eq('billing_id', id)
          .order('remittance_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(500),
      ]);
      if (projectResult.error) throw projectResult.error;
      if (paymentsResult.error) throw paymentsResult.error;
      if (adjustmentsResult.error) throw adjustmentsResult.error;
      if (refundsResult.error) throw refundsResult.error;
      if (withholdingResult.error) throw withholdingResult.error;
      if (remittancesResult.error) throw remittancesResult.error;
      setDetails({
        billing,
        withholding: withholdingResult.data,
        projectName: projectResult.data.name,
        payments: paymentsResult.data ?? [],
        refunds: refundsResult.data ?? [],
        remittances: remittancesResult.data ?? [],
        adjustments: adjustmentsResult.data ?? [],
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Billing details could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  function onDateChange(event: DateTimePickerEvent, selectedDate?: Date) {
    if (Platform.OS !== 'ios') setShowDatePicker(false);
    if (selectedDate) setPaymentDate(selectedDate);
  }

  function onRefundDateChange(event: DateTimePickerEvent, selectedDate?: Date) {
    if (Platform.OS !== 'ios') setShowRefundDatePicker(false);
    if (selectedDate) setRefundDate(selectedDate);
  }

  function onRemittanceDateChange(event: DateTimePickerEvent, selectedDate?: Date) {
    if (Platform.OS !== 'ios') setShowRemittanceDatePicker(false);
    if (selectedDate) setRemittanceDate(selectedDate);
  }

  async function recordPayment() {
    const client = supabase;
    const billing = details?.billing;
    if (!client || !billing) {
      setError('Billing details are unavailable. Reload and try again.');
      return;
    }
    if (!canRecordPayments) {
      setError('Only a company Admin or Creator from this billing’s company can record a payment.');
      return;
    }
    if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(amount.trim())) {
      setError('Enter a positive payment amount with up to two decimal places.');
      return;
    }
    const paymentAmount = new Decimal(amount.trim());
    const outstanding = new Decimal(billing.outstanding_amount || 0);
    if (!paymentAmount.greaterThan(0)) {
      setError('Enter a positive payment amount.');
      return;
    }
    if (paymentAmount.greaterThan(outstanding)) {
      setError('Payment cannot exceed the outstanding billing balance.');
      return;
    }
    if (!paymentMethod.trim()) {
      setError('Enter the payment method.');
      return;
    }
    const dateKey = localDateKey(paymentDate);
    if (!isValidDateKey(dateKey)) {
      setError('Choose a valid payment date.');
      return;
    }

    const normalizedAmount = paymentAmount.toDecimalPlaces(2).toNumber();
    const signature = JSON.stringify([
      billing.id,
      normalizedAmount,
      dateKey,
      paymentMethod.trim(),
      referenceNumber.trim(),
      bankReference.trim(),
      documentPath.trim(),
      remarks.trim(),
    ]);
    const idempotencyKey = request.current?.signature === signature
      ? request.current.key
      : Crypto.randomUUID();
    request.current = { signature, key: idempotencyKey };

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { error: paymentError } = await client.rpc('record_project_billing_payment', {
        p_billing_id: billing.id,
        p_amount: normalizedAmount,
        p_payment_date: dateKey,
        p_payment_method: paymentMethod.trim(),
        p_reference_number: referenceNumber.trim() || null,
        p_bank_reference: bankReference.trim() || null,
        p_supporting_document_path: documentPath.trim() || null,
        p_remarks: remarks.trim() || null,
        p_idempotency_key: idempotencyKey,
      });
      if (paymentError) throw paymentError;
      request.current = null;
      setAmount('');
      setPaymentMethod('');
      setReferenceNumber('');
      setBankReference('');
      setDocumentPath('');
      setRemarks('');
      setNotice('Payment recorded.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Payment could not be recorded.');
    } finally {
      setSaving(false);
    }
  }

  async function approveBilling() {
    const client = supabase;
    const billing = details?.billing;
    if (!client || !billing || !canRecordPayments) {
      setError('Only a company Admin or Creator from this billing’s company can approve it.');
      return;
    }
    if (details.adjustments.some((adjustment) => adjustment.approval_status === 'Pending')) {
      setError('Review all pending adjustments before approving this billing.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { error: approvalError } = await client.rpc('decide_project_billing', {
        p_billing_id: billing.id,
        p_approve: true,
        p_note: 'Approved in Android billing.',
      });
      if (approvalError) throw approvalError;
      setNotice('Billing approved.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Billing could not be approved.');
    } finally {
      setSaving(false);
    }
  }

  async function recordRefund() {
    const client = supabase;
    const billing = details?.billing;
    if (!client || !billing || !canRecordPayments) {
      setError('Only a company Admin or Creator from this billing’s company can record a refund.');
      return;
    }
    if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(refundAmount.trim())) {
      setError('Enter a positive refund amount with up to two decimal places.');
      return;
    }
    const value = new Decimal(refundAmount.trim());
    if (!value.greaterThan(0)) {
      setError('Enter a positive refund amount.');
      return;
    }
    if (value.greaterThan(new Decimal(billing.collected_amount || 0))) {
      setError('Refund cannot exceed the amount currently collected.');
      return;
    }
    if (refundReason.trim().length < 5) {
      setError('Enter a refund reason with at least five characters.');
      return;
    }
    const dateKey = localDateKey(refundDate);
    if (!isValidDateKey(dateKey)) {
      setError('Choose a valid refund date.');
      return;
    }

    const normalizedAmount = value.toDecimalPlaces(2).toNumber();
    const signature = JSON.stringify([
      billing.id,
      normalizedAmount,
      dateKey,
      refundReference.trim(),
      refundReason.trim(),
    ]);
    const idempotencyKey = refundRequest.current?.signature === signature
      ? refundRequest.current.key
      : Crypto.randomUUID();
    refundRequest.current = { signature, key: idempotencyKey };

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { error: refundError } = await client.rpc('refund_project_billing_payment', {
        p_billing_id: billing.id,
        p_amount: normalizedAmount,
        p_refund_date: dateKey,
        p_reference_number: refundReference.trim() || null,
        p_reason: refundReason.trim(),
        p_idempotency_key: idempotencyKey,
      });
      if (refundError) throw refundError;
      refundRequest.current = null;
      setRefundAmount('');
      setRefundReference('');
      setRefundReason('');
      setShowRefundForm(false);
      setNotice('Refund recorded.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Refund could not be recorded.');
    } finally {
      setSaving(false);
    }
  }

  function confirmRecordRefund() {
    const billing = details?.billing;
    if (!billing) {
      setError('Billing details are unavailable. Reload and try again.');
      return;
    }
    Alert.alert(
      'Record this refund?',
      `${formatPeso(refundAmount)} will be refunded from the amount collected.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Record refund', style: 'destructive', onPress: () => { void recordRefund(); } },
      ],
    );
  }

  async function recordWithholdingRemittance() {
    const client = supabase;
    const billing = details?.billing;
    const withholding = details?.withholding;
    if (!client || !billing || !withholding || !canRecordPayments) {
      setError('Only a company Admin or Creator from this billing’s company can record a withholding remittance.');
      return;
    }
    if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(remittanceAmount.trim())) {
      setError('Enter a positive remittance amount with up to two decimal places.');
      return;
    }
    const value = new Decimal(remittanceAmount.trim());
    const remaining = new Decimal(withholding.withholding_remaining || 0);
    if (!value.greaterThan(0)) {
      setError('Enter a positive remittance amount.');
      return;
    }
    if (value.greaterThan(remaining)) {
      setError('Remittance cannot exceed the remaining withholding balance.');
      return;
    }
    const dateKey = localDateKey(remittanceDate);
    if (!isValidDateKey(dateKey)) {
      setError('Choose a valid remittance date.');
      return;
    }

    const normalizedAmount = value.toDecimalPlaces(2).toNumber();
    const signature = JSON.stringify([
      billing.id,
      normalizedAmount,
      dateKey,
      paymentReference.trim(),
      proofDocumentPath.trim(),
    ]);
    const idempotencyKey = remittanceRequest.current?.signature === signature
      ? remittanceRequest.current.key
      : Crypto.randomUUID();
    remittanceRequest.current = { signature, key: idempotencyKey };

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { error: remittanceError } = await client.rpc(
        'record_project_billing_withholding_remittance',
        {
          p_billing_id: billing.id,
          p_amount: normalizedAmount,
          p_remittance_date: dateKey,
          p_payment_reference: paymentReference.trim() || null,
          p_proof_document_path: proofDocumentPath.trim() || null,
          p_idempotency_key: idempotencyKey,
        },
      );
      if (remittanceError) throw remittanceError;
      remittanceRequest.current = null;
      setRemittanceAmount('');
      setPaymentReference('');
      setProofDocumentPath('');
      setShowRemittanceForm(false);
      setNotice('Withholding remittance recorded.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Withholding remittance could not be recorded.');
    } finally {
      setSaving(false);
    }
  }

  async function decideAdjustment(adjustmentId: string, approve: boolean) {
    const client = supabase;
    if (!client || !canRecordPayments) {
      setError('Only a company Admin or Creator from this billing’s company can review adjustments.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { error: decisionError } = await client.rpc('decide_project_billing_adjustment', {
        p_adjustment_id: adjustmentId,
        p_approve: approve,
        p_note: `${approve ? 'Approved' : 'Rejected'} in Android billing.`,
      });
      if (decisionError) throw decisionError;
      setNotice(`Billing adjustment ${approve ? 'approved' : 'rejected'}.`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Billing adjustment could not be reviewed.');
    } finally {
      setSaving(false);
    }
  }

  function confirmAdjustmentDecision(adjustment: ProjectBillingAdjustmentRow, approve: boolean) {
    Alert.alert(
      `${approve ? 'Approve' : 'Reject'} this adjustment?`,
      `${adjustment.adjustment_type.replaceAll('_', ' ')} · ${formatPeso(adjustment.amount)}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: approve ? 'Approve' : 'Reject',
          style: approve ? 'default' : 'destructive',
          onPress: () => { void decideAdjustment(adjustment.id, approve); },
        },
      ],
    );
  }

  function confirmApproveBilling() {
    Alert.alert(
      'Approve this billing?',
      'Approval makes the billing eligible for payment recording.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Approve', onPress: () => { void approveBilling(); } },
      ],
    );
  }

  const billing = details?.billing;
  const canRecordPayments = Boolean(billing
    && profile
    && billing.company_id === profile.companyId
    && (profile.role === 'admin' || profile.role === 'creator'));
  const pendingAdjustments = details?.adjustments.filter(
    (adjustment) => adjustment.approval_status === 'Pending',
  ).length ?? 0;
  const canApproveBilling = Boolean(canRecordPayments
    && billing
    && ['Draft', 'Submitted', 'Under Review'].includes(billing.status)
    && pendingAdjustments === 0);
  const canReceivePayment = Boolean(billing
    && payableStatuses.has(billing.status)
    && new Decimal(billing.outstanding_amount || 0).greaterThan(0));
  const withholdingRemaining = new Decimal(details?.withholding.withholding_remaining || 0);
  const canRecordWithholding = Boolean(canRecordPayments
    && withholdingRemaining.greaterThan(0));

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>Billing & finance</Text>
        </Pressable>
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : null}
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Reload billing" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {notice ? <Notice message={notice} /> : null}
        {details ? (
          <>
            <PageHeading
              title={details.billing.billing_number}
              subtitle={`${details.projectName} · ${details.billing.status}`}
            />
            <Card>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Billing position</Text>
              <Detail label="Billing/submitted date" value={details.billing.submitted_date ?? 'Not set'} />
              <Detail label="Due date" value={details.billing.due_date ?? 'Not set'} />
              <Detail label="Gross amount" value={formatPeso(details.billing.gross_amount)} />
              <Detail label="Net amount" value={formatPeso(details.billing.net_amount)} />
              <Detail label="Collected" value={formatPeso(details.billing.collected_amount)} />
              <View style={[styles.balanceRow, { borderTopColor: colors.line }]}>
                <Text style={[styles.balanceLabel, { color: colors.text }]}>Outstanding</Text>
                <Text style={[styles.balanceValue, { color: colors.danger }]}>
                  {formatPeso(details.billing.outstanding_amount)}
                </Text>
              </View>
            </Card>
            {details.adjustments.length ? (
              <Card>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Adjustments</Text>
                {pendingAdjustments > 0 ? (
                  <Text style={[styles.help, { color: colors.muted }]}>
                    Some adjustment approvals require supporting documents attached to the billing.
                  </Text>
                ) : null}
                {details.adjustments.map((adjustment) => (
                  <View key={adjustment.id} style={[styles.adjustment, { borderBottomColor: colors.line }]}>
                    <View style={styles.detailRow}>
                      <Text style={[styles.meta, { color: colors.muted }]}>
                        {adjustment.adjustment_type.replaceAll('_', ' ')} · {adjustment.approval_status}
                      </Text>
                      <Text style={[styles.detailValue, { color: colors.text }]}>{formatPeso(adjustment.amount)}</Text>
                    </View>
                    {adjustment.approval_note ? (
                      <Text style={[styles.meta, { color: colors.muted }]}>{adjustment.approval_note}</Text>
                    ) : null}
                    {adjustment.approval_status === 'Pending'
                      && details.billing.status !== 'Cancelled'
                      && canRecordPayments ? (
                      <View style={styles.adjustmentActions}>
                        <Pressable
                          accessibilityRole="button"
                          disabled={saving}
                          onPress={() => confirmAdjustmentDecision(adjustment, false)}
                          style={[styles.adjustmentButton, { borderColor: colors.danger }]}
                        >
                          <Text style={[styles.adjustmentButtonText, { color: colors.danger }]}>Reject</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          disabled={saving}
                          onPress={() => confirmAdjustmentDecision(adjustment, true)}
                          style={[styles.adjustmentButton, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                        >
                          <Text style={[styles.adjustmentButtonText, { color: colors.surface }]}>Approve</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                ))}
              </Card>
            ) : null}
            <Card>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Tax withholding remittance</Text>
              <Detail label="Status" value={details.withholding.withholding_status} />
              <Detail label="Total withheld" value={formatPeso(details.withholding.total_withholding)} />
              <Detail label="Amount remitted" value={formatPeso(details.withholding.withholding_remitted)} />
              <View style={[styles.balanceRow, { borderTopColor: colors.line }]}>
                <Text style={[styles.balanceLabel, { color: colors.text }]}>Remaining balance</Text>
                <Text style={[styles.balanceValue, { color: colors.text }]}>
                  {formatPeso(details.withholding.withholding_remaining)}
                </Text>
              </View>
              {canRecordWithholding ? (
                showRemittanceForm ? (
                  <View style={styles.form}>
                    <Text style={[styles.sectionTitle, { color: colors.text }]}>Record remittance</Text>
                    <Text style={[styles.help, { color: colors.muted }]}>
                      Amount is limited to the remaining withholding balance.
                    </Text>
                    <Field
                      label="Amount (PHP)"
                      value={remittanceAmount}
                      onChangeText={setRemittanceAmount}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      editable={!saving}
                    />
                    <View style={styles.field}>
                      <Text style={[styles.fieldLabel, { color: colors.text }]}>Remittance date</Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remittance date, ${remittanceDate.toLocaleDateString()}`}
                        onPress={() => setShowRemittanceDatePicker(true)}
                        disabled={saving}
                        style={[styles.dateButton, { backgroundColor: colors.surface, borderColor: colors.line }]}
                      >
                        <Ionicons name="calendar-outline" size={19} color={colors.muted} />
                        <Text style={[styles.dateText, { color: colors.text }]}>
                          {remittanceDate.toLocaleDateString()}
                        </Text>
                        <Ionicons name="chevron-down" size={18} color={colors.muted} />
                      </Pressable>
                    </View>
                    {showRemittanceDatePicker ? (
                      <View style={[styles.datePickerWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                        <DateTimePicker
                          value={remittanceDate}
                          mode="date"
                          display="default"
                          onChange={onRemittanceDateChange}
                        />
                        <ActionButton title="Done" onPress={() => setShowRemittanceDatePicker(false)} secondary />
                      </View>
                    ) : null}
                    <Field
                      label="Payment reference"
                      value={paymentReference}
                      onChangeText={setPaymentReference}
                      editable={!saving}
                    />
                    <Field
                      label="Proof document path"
                      value={proofDocumentPath}
                      onChangeText={setProofDocumentPath}
                      editable={!saving}
                    />
                    <ActionButton
                      title="Record remittance"
                      onPress={() => { void recordWithholdingRemittance(); }}
                      loading={saving}
                    />
                    <ActionButton
                      title="Cancel"
                      onPress={() => setShowRemittanceForm(false)}
                      secondary
                      disabled={saving}
                    />
                  </View>
                ) : (
                  <ActionButton
                    title="Record remittance"
                    onPress={() => setShowRemittanceForm(true)}
                    secondary
                  />
                )
              ) : null}
              {details.remittances.length ? (
                <View style={styles.history}>
                  <Text style={[styles.historyTitle, { color: colors.text }]}>Remittance history</Text>
                  {details.remittances.map((remittance) => (
                    <View key={remittance.id} style={[styles.paymentRow, { borderBottomColor: colors.line }]}>
                      <Text style={[styles.paymentAmount, { color: colors.text }]}>
                        {formatPeso(remittance.amount)}
                      </Text>
                      <Text style={[styles.meta, { color: colors.muted }]}>
                        {remittance.remittance_date}
                        {remittance.payment_reference ? ` · ${remittance.payment_reference}` : ''}
                      </Text>
                      {remittance.proof_document_path ? (
                        <Text style={[styles.meta, { color: colors.muted }]}>
                          Proof: {remittance.proof_document_path}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                  {details.remittances.length === 500 ? (
                    <Text style={[styles.help, { color: colors.muted }]}>
                      Showing the 500 most recent remittances.
                    </Text>
                  ) : null}
                </View>
              ) : (
                <Text style={[styles.help, { color: colors.muted }]}>No remittances have been recorded.</Text>
              )}
            </Card>
            {canApproveBilling ? (
              <ActionButton title="Approve billing" onPress={confirmApproveBilling} loading={saving} />
            ) : canRecordPayments && billing && ['Draft', 'Submitted', 'Under Review'].includes(billing.status)
              && pendingAdjustments > 0 ? (
                <Notice message="Review all pending billing adjustments before approving. Use the desktop Construction workspace to review them." />
              ) : null}
            {canReceivePayment && canRecordPayments ? (
              <Card>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Record payment</Text>
                <Text style={[styles.help, { color: colors.muted }]}>
                  Payment amount cannot exceed the current outstanding balance.
                </Text>
                <Field
                  label="Amount (PHP)"
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  editable={!saving}
                />
                <View style={styles.field}>
                  <Text style={[styles.fieldLabel, { color: colors.text }]}>Payment date</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Payment date, ${paymentDate.toLocaleDateString()}`}
                    onPress={() => setShowDatePicker(true)}
                    disabled={saving}
                    style={[styles.dateButton, { backgroundColor: colors.surface, borderColor: colors.line }]}
                  >
                    <Ionicons name="calendar-outline" size={19} color={colors.muted} />
                    <Text style={[styles.dateText, { color: colors.text }]}>{paymentDate.toLocaleDateString()}</Text>
                    <Ionicons name="chevron-down" size={18} color={colors.muted} />
                  </Pressable>
                </View>
                {showDatePicker ? (
                  <View style={[styles.datePickerWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                    <DateTimePicker
                      value={paymentDate}
                      mode="date"
                      display="default"
                      onChange={onDateChange}
                    />
                    <ActionButton title="Done" onPress={() => setShowDatePicker(false)} secondary />
                  </View>
                ) : null}
                <Field
                  label="Payment method"
                  value={paymentMethod}
                  onChangeText={setPaymentMethod}
                  placeholder="e.g. Bank transfer, cheque, cash"
                  autoCapitalize="words"
                  editable={!saving}
                />
                <Field
                  label="Reference number"
                  value={referenceNumber}
                  onChangeText={setReferenceNumber}
                  editable={!saving}
                />
                <Field
                  label="Bank reference"
                  value={bankReference}
                  onChangeText={setBankReference}
                  editable={!saving}
                />
                <Field
                  label="Supporting document path"
                  value={documentPath}
                  onChangeText={setDocumentPath}
                  editable={!saving}
                />
                <Field
                  label="Remarks"
                  value={remarks}
                  onChangeText={setRemarks}
                  multiline
                  editable={!saving}
                />
                <ActionButton title="Record payment" onPress={() => { void recordPayment(); }} loading={saving} />
              </Card>
            ) : canReceivePayment && !canRecordPayments ? (
              <Notice message="Only a company Admin or Creator from this billing’s company can record a payment." />
            ) : null}
            {details.refunds.length ? (
              <Card>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Refund history</Text>
                {details.refunds.map((refund) => (
                  <View key={refund.id} style={[styles.paymentRow, { borderBottomColor: colors.line }]}>
                    <Text style={[styles.paymentAmount, { color: colors.text }]}>{formatPeso(refund.amount)}</Text>
                    <Text style={[styles.meta, { color: colors.muted }]}>
                      {refund.refund_date} · {refund.reason}
                    </Text>
                    {refund.reference_number ? (
                      <Text style={[styles.meta, { color: colors.muted }]}>Reference: {refund.reference_number}</Text>
                    ) : null}
                  </View>
                ))}
                {details.refunds.length === 500 ? (
                  <Text style={[styles.help, { color: colors.muted }]}>Showing the 500 most recent refunds.</Text>
                ) : null}
              </Card>
            ) : null}
            {canRecordPayments && billing && new Decimal(billing.collected_amount || 0).greaterThan(0) ? (
              showRefundForm ? (
                <Card>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>Record refund</Text>
                  <Text style={[styles.help, { color: colors.muted }]}>
                    Refunds cannot exceed the current collected balance of {formatPeso(billing.collected_amount)}.
                  </Text>
                  <Field
                    label="Refund amount (PHP)"
                    value={refundAmount}
                    onChangeText={setRefundAmount}
                    keyboardType="decimal-pad"
                    placeholder="0.00"
                    editable={!saving}
                  />
                  <View style={styles.field}>
                    <Text style={[styles.fieldLabel, { color: colors.text }]}>Refund date</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Refund date, ${refundDate.toLocaleDateString()}`}
                      onPress={() => setShowRefundDatePicker(true)}
                      disabled={saving}
                      style={[styles.dateButton, { backgroundColor: colors.surface, borderColor: colors.line }]}
                    >
                      <Ionicons name="calendar-outline" size={19} color={colors.muted} />
                      <Text style={[styles.dateText, { color: colors.text }]}>{refundDate.toLocaleDateString()}</Text>
                      <Ionicons name="chevron-down" size={18} color={colors.muted} />
                    </Pressable>
                  </View>
                  {showRefundDatePicker ? (
                    <View style={[styles.datePickerWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                      <DateTimePicker
                        value={refundDate}
                        mode="date"
                        display="default"
                        onChange={onRefundDateChange}
                      />
                      <ActionButton title="Done" onPress={() => setShowRefundDatePicker(false)} secondary />
                    </View>
                  ) : null}
                  <Field
                    label="Reference number"
                    value={refundReference}
                    onChangeText={setRefundReference}
                    editable={!saving}
                  />
                  <Field
                    label="Reason"
                    value={refundReason}
                    onChangeText={setRefundReason}
                    multiline
                    editable={!saving}
                  />
                  <ActionButton
                    title="Record refund"
                    onPress={confirmRecordRefund}
                    loading={saving}
                  />
                  <ActionButton
                    title="Cancel"
                    onPress={() => setShowRefundForm(false)}
                    secondary
                    disabled={saving}
                  />
                </Card>
              ) : (
                <ActionButton title="Record refund" onPress={() => setShowRefundForm(true)} secondary />
              )
            ) : null}
            <Card>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Payment history</Text>
              {details.payments.length ? details.payments.map((payment) => (
                <View key={payment.id} style={[styles.paymentRow, { borderBottomColor: colors.line }]}>
                  <View style={styles.paymentCopy}>
                    <Text style={[styles.paymentAmount, { color: colors.text }]}>{formatPeso(payment.amount)}</Text>
                    <Text style={[styles.meta, { color: colors.muted }]}>
                      {payment.collection_date} · {payment.payment_method || 'Method not specified'}
                    </Text>
                    {payment.reference_number ? (
                      <Text style={[styles.meta, { color: colors.muted }]}>Reference: {payment.reference_number}</Text>
                    ) : null}
                    {payment.bank_reference ? (
                      <Text style={[styles.meta, { color: colors.muted }]}>Bank reference: {payment.bank_reference}</Text>
                    ) : null}
                    {payment.remarks ? <Text style={[styles.meta, { color: colors.muted }]}>{payment.remarks}</Text> : null}
                  </View>
                </View>
              )) : (
                <Text style={[styles.help, { color: colors.muted }]}>No payments have been recorded.</Text>
              )}
              {details.payments.length === 500 ? (
                <Text style={[styles.help, { color: colors.muted }]}>Showing the 500 most recent payment records.</Text>
              ) : null}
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
  content: { padding: 20, gap: 14, paddingBottom: 32 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  loading: { minHeight: 120, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  historyTitle: { fontSize: 15, fontWeight: '700', marginTop: 4 },
  help: { fontSize: 14, lineHeight: 20 },
  form: { gap: 12, paddingTop: 6 },
  history: { gap: 4, paddingTop: 4 },
  field: { gap: 7 },
  fieldLabel: { fontSize: 14, fontWeight: '600' },
  dateButton: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10 },
  dateText: { flex: 1, fontSize: 16 },
  datePickerWrap: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 6 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 5 },
  adjustment: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8, gap: 5 },
  adjustmentActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 4 },
  adjustmentButton: { minHeight: 44, minWidth: 86, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  adjustmentButtonText: { fontSize: 14, fontWeight: '700' },
  detailValue: { flex: 1, textAlign: 'right', fontSize: 14, fontWeight: '500' },
  balanceRow: { borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, marginTop: 4 },
  balanceLabel: { fontSize: 16, fontWeight: '700' },
  balanceValue: { fontSize: 18, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 19 },
  paymentRow: { minHeight: 60, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 10 },
  paymentCopy: { gap: 3 },
  paymentAmount: { fontSize: 15, fontWeight: '700' },
});
