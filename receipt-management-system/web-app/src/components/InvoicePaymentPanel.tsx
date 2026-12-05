import { useRef, useState } from 'react';
import { CheckCircle2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { saveModuleRecord, type ModulePageData, type ModuleRecord } from '../api/modules';
import { ModuleSelect } from './ModuleSelect';
import { DeleteConfirmationDialog } from './DeleteConfirmationDialog';
import { toast } from 'sonner';
import { ModalDialog } from './ModalDialog';

interface PaymentRow {
  id: string;
  amount: string;
  paymentDate: string;
  paymentMethod: string;
  otherMethod: string;
  reference: string;
  recordedBy: string;
}

const paymentMethods = [
  'Cash',
  'Bank Transfer',
  'Check',
  "Manager's Check",
  'Credit Card',
  'Debit Card',
  'E-Wallet',
  'Over-the-Counter',
  'Other',
];

function editableMethod(value: string): string {
  if (value === 'Card') return 'Credit Card';
  if (value === 'E-wallet') return 'E-Wallet';
  return value;
}

interface InvoicePaymentPanelProps {
  invoice: ModuleRecord;
  canRecord: boolean;
  canManage: boolean;
  onChanged: (data: ModulePageData) => void;
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function currency(value: unknown): string {
  const parsed = Number(text(value).replace(/[^\d.-]/g, ''));
  return `₱${(Number.isFinite(parsed) ? parsed : 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function paymentRows(value: unknown): PaymentRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const row = entry as Record<string, unknown>;
    return [{
      id: text(row.id),
      amount: text(row.amount),
      paymentDate: text(row.paymentDate),
      paymentMethod: text(row.paymentMethod),
      otherMethod: text(row.otherMethod),
      reference: text(row.reference),
      recordedBy: text(row.recordedBy),
    }];
  });
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function InvoicePaymentPanel({ invoice, canRecord, canManage, onChanged }: InvoicePaymentPanelProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'partial' | 'complete'>('partial');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(today());
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [otherMethod, setOtherMethod] = useState('');
  const [reference, setReference] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PaymentRow | null>(null);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestKey = useRef<string | null>(null);

  const paid = Number(text(invoice.values.totalPaid).replace(/[^\d.-]/g, '')) || 0;
  const balance = Number(text(invoice.values.outstandingBalance).replace(/[^\d.-]/g, '')) || 0;
  const payments = paymentRows(invoice.values.payments);
  const invoiceName = text(invoice.values.receiptNo) || 'invoice';
  const paymentStatus = text(invoice.values.paymentStatus) || 'Unpaid';
  const statusTone = paymentStatus === 'Paid' ? 'success' : paymentStatus === 'Partially Paid' || paymentStatus === 'Unpaid' ? 'warning' : 'neutral';
  const editingPayment = payments.find((payment) => payment.id === editing);
  const payableNow = balance + (editingPayment ? Number(editingPayment.amount) : 0);

  function resetForm() {
    setEditing(null);
    setAmount('');
    setPaymentDate(today());
    setPaymentMethod('Cash');
    setOtherMethod('');
    setReference('');
    setMode('partial');
    setConfirmComplete(false);
    setError(null);
    requestKey.current = null;
  }

  function beginEdit(payment: PaymentRow) {
    setEditing(payment.id);
    setAmount(payment.amount);
    setPaymentDate(payment.paymentDate);
    setPaymentMethod(editableMethod(payment.paymentMethod));
    setOtherMethod(payment.otherMethod);
    setReference(payment.reference);
    setOpen(true);
    setError(null);
  }

  async function savePayment() {
    const entered = Number(amount);
    if (!Number.isFinite(entered) || entered <= 0 || entered > payableNow) {
      setError(`Enter an amount greater than zero and no more than the available balance of ${currency(payableNow)}.`);
      return;
    }
    if (!paymentDate) {
      setError('Payment date is required.');
      return;
    }
    if (!paymentMethods.includes(paymentMethod)) {
      setError('Choose a valid payment method.');
      return;
    }
    if (paymentMethod === 'Other' && (!otherMethod.trim() || otherMethod.trim().length > 100)) {
      setError('Enter an Other payment method (up to 100 characters).');
      return;
    }
    if (mode === 'complete' && entered !== balance) {
      setError('Complete payment must equal the current remaining balance.');
      return;
    }
    const isEditing = editing !== null;
    setBusy(true);
    setError(null);
    const requestKeyValue = editing ? null : requestKey.current ?? crypto.randomUUID();
    if (requestKeyValue) requestKey.current = requestKeyValue;
    try {
      const updated = await saveModuleRecord('RECEIPTS',
        isEditing ? 'invoice-payment-update' : 'invoice-payment-record',
        {
          paymentId: editing ?? undefined,
          amount: entered.toFixed(2),
          paymentDate,
          paymentMethod,
          otherMethod: paymentMethod === 'Other' ? otherMethod.trim() : '',
          reference,
          ...(requestKeyValue ? { requestKey: requestKeyValue } : {}),
        }, invoice.id);
      onChanged(updated);
      resetForm();
      setOpen(false);
      setConfirmComplete(false);
      requestKey.current = null;
      toast.success(isEditing ? 'Invoice payment updated.' : 'Invoice payment recorded.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'BRED could not save this invoice payment.');
    } finally {
      setBusy(false);
    }
  }

  function requestDeletePayment(payment: PaymentRow) {
    setDeleteTarget(payment);
  }

  async function confirmDeletePayment() {
    if (!deleteTarget) return;
    const payment = deleteTarget;
    setDeleteTarget(null);
    setBusy(true);
    setError(null);
    try {
      const updated = await saveModuleRecord('RECEIPTS', 'invoice-payment-delete',
        { paymentId: payment.id }, invoice.id);
      onChanged(updated);
      if (editing === payment.id) resetForm();
      toast.success('Invoice payment deleted.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'BRED could not delete this payment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="invoice-payment-panel" aria-label="Payment information">
      <div className="invoice-payment-heading">
        <div><h4>Payment Information</h4><span className={`module-state-pill is-${statusTone}`}>{paymentStatus}</span></div>
        {canRecord && balance > 0 && (
          <button className="button button-secondary" type="button" onClick={() => { resetForm(); setOpen((value) => !value); }} disabled={busy}>
            <CheckCircle2 aria-hidden="true" size={16} /> Mark as Paid
          </button>
        )}
      </div>
      <dl className="invoice-payment-totals">
        <div><dt>Net Payable</dt><dd>{currency(invoice.values.netTotal)}</dd></div>
        <div><dt>Total Paid</dt><dd>{currency(paid)}</dd></div>
        <div><dt>Remaining Balance</dt><dd>{currency(balance)}</dd></div>
      </dl>

      {open && (balance > 0 || editing !== null) && (
        <div className="invoice-payment-form">
          {!editing && <div className="invoice-payment-options" role="group" aria-label="Payment option">
            <button type="button" className={mode === 'partial' ? 'is-selected' : ''} onClick={() => { setMode('partial'); setAmount(''); setConfirmComplete(false); }}>
              <Plus aria-hidden="true" size={15} /> Record partial payment
            </button>
            <button type="button" className={mode === 'complete' ? 'is-selected' : ''} onClick={() => { setMode('complete'); setAmount(balance.toFixed(2)); setConfirmComplete(false); }}>
              <CheckCircle2 aria-hidden="true" size={15} /> Complete payment
            </button>
          </div>}
          {mode === 'complete' && (
            <p className="invoice-payment-confirm-copy">
              Record {currency(balance)} against invoice {invoiceName} to settle its remaining balance.
            </p>
          )}
          <div className="invoice-payment-fields">
            <label className="module-field"><span>Amount received (₱)</span>
              <input aria-label="Payment amount" type="number" min="0.01" max={payableNow.toFixed(2)} step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} disabled={busy || mode === 'complete'} />
            </label>
            <label className="module-field"><span>Payment method</span>
              <ModuleSelect aria-label="Payment method" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} disabled={busy}>
                {paymentMethods.map((method) => <option key={method} value={method}>{method}</option>)}
              </ModuleSelect>
            </label>
            {paymentMethod === 'Other' && <label className="module-field"><span>Other payment method</span>
              <input aria-label="Other payment method" maxLength={100} required value={otherMethod}
                onChange={(event) => setOtherMethod(event.target.value)} disabled={busy} />
            </label>}
            <label className="module-field"><span>Payment date</span>
              <input aria-label="Payment date" type="date" required value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} disabled={busy} />
            </label>
            <label className="module-field"><span>Reference (optional)</span>
              <input aria-label="Payment reference" maxLength={200} value={reference} onChange={(event) => setReference(event.target.value)} disabled={busy} />
            </label>
          </div>
          {error && <p className="form-message" role="alert">{error}</p>}
          {mode === 'complete' && !confirmComplete ? (
            <div className="module-form-actions">
              <button className="button button-secondary" type="button" onClick={() => { resetForm(); setOpen(false); }} disabled={busy}>Cancel</button>
              <button className="button button-primary" type="button" onClick={() => setConfirmComplete(true)} disabled={busy}>
                Review complete payment
              </button>
            </div>
          ) : (
            <div className="module-form-actions">
              {mode !== 'complete' && <button className="button button-secondary" type="button" onClick={() => { resetForm(); setOpen(false); }} disabled={busy}>Cancel</button>}
              <button className="button button-primary" type="button" onClick={() => void savePayment()} disabled={busy}>
                {busy ? 'Saving…' : editing ? 'Save payment changes' : 'Record partial payment'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="invoice-payment-history">
        <h5>Payment history</h5>
        {payments.length === 0 ? <p className="module-empty-state">No payments have been recorded for this invoice.</p> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Date</th><th>Amount</th><th>Method</th><th>Reference</th>{canManage && <th>Actions</th>}</tr></thead>
              <tbody>{payments.map((payment) => (
                <tr key={payment.id}>
                  <td>{payment.paymentDate}</td><td>{currency(payment.amount)}</td>
                  <td>{payment.paymentMethod === 'Other' && payment.otherMethod
                    ? `Other: ${payment.otherMethod}` : payment.paymentMethod}</td>
                  <td>{payment.reference || '—'}</td>
                  {canManage && <td className="module-row-actions">
                    <button className="text-button" type="button" aria-label={`Edit payment ${payment.paymentDate}`} onClick={() => beginEdit(payment)} disabled={busy}><Pencil aria-hidden="true" size={14} /> Edit</button>
                    <button className="text-button text-button-danger" type="button" aria-label={`Delete payment ${payment.paymentDate}`} onClick={() => requestDeletePayment(payment)} disabled={busy}><Trash2 aria-hidden="true" size={14} /> Delete</button>
                  </td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      {editing && <button className="text-button" type="button" onClick={resetForm}><X aria-hidden="true" size={14} /> Cancel payment edit</button>}
      {confirmComplete && mode === 'complete' && (
        <ModalDialog labelledBy="invoice-payment-confirm-title" onClose={() => setConfirmComplete(false)}>
          <section className="panel invoice-payment-confirm-dialog" aria-labelledby="invoice-payment-confirm-title">
            <h3 id="invoice-payment-confirm-title">Confirm complete payment</h3>
            <dl className="invoice-payment-totals">
              <div><dt>Invoice</dt><dd>{invoiceName}</dd></div>
              <div><dt>Net Payable</dt><dd>{currency(invoice.values.netTotal)}</dd></div>
              <div><dt>Previously Paid</dt><dd>{currency(paid)}</dd></div>
              <div><dt>Remaining Balance</dt><dd>{currency(balance)}</dd></div>
            </dl>
            <p className="invoice-payment-confirm-copy">
              Are you sure you want to mark this invoice as fully paid? This will record a payment of {currency(balance)} against the remaining balance.
            </p>
            {error && <p className="form-message" role="alert">{error}</p>}
            <div className="module-form-actions">
              <button className="button button-secondary" type="button" onClick={() => setConfirmComplete(false)} disabled={busy}>Cancel</button>
              <button className="button button-primary" type="button" onClick={() => void savePayment()} disabled={busy}>
                {busy ? 'Saving…' : 'Confirm Payment'}
              </button>
            </div>
          </section>
        </ModalDialog>
      )}
      {deleteTarget && (
        <DeleteConfirmationDialog
          itemName={`the ${currency(deleteTarget.amount)} payment from ${deleteTarget.paymentDate}`}
          busy={busy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void confirmDeletePayment()}
        />
      )}
    </section>
  );
}
