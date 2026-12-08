import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, Plus, X } from 'lucide-react';
import Decimal from 'decimal.js';
import { loadModulePage, saveModuleRecord, type ModulePageData, type ModuleRecord } from '../api/modules';
import { DesktopApiError } from '../api/desktop';
import { enqueueOfflineReceipt } from '../api/receiptSync';
import { formatPhilippineTin } from '../utils/tin';
import { ModuleSelect } from './ModuleSelect';
import { InvoicePaymentPanel } from './InvoicePaymentPanel';

interface ReceiptEntryFormProps {
  data: ModulePageData;
  saving: boolean;
  receipt?: ModuleRecord;
  invoiceMode?: boolean;
  onSavingChange: (saving: boolean) => void;
  onCancel: () => void;
  onSaved: (data: ModulePageData) => void;
  onPaymentChanged: (data: ModulePageData) => void;
}

function valueText(value: unknown, fallback = ''): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
}

function receiptItems(receipt?: ModuleRecord): ReceiptLine[] {
  const source = receipt?.values.items;
  if (!Array.isArray(source)) return [{ id: 1, description: '', quantity: '1', unit: 'pc', unitPrice: '' }];
  const items = source.flatMap((value, index) => {
    if (!value || typeof value !== 'object') return [];
    const item = value as Record<string, unknown>;
    return [{
      id: index + 1,
      description: valueText(item.description),
      quantity: valueText(item.quantity, '1'),
      unit: valueText(item.unit, 'pc'),
      unitPrice: valueText(item.unitPrice),
    }];
  });
  return items.length > 0 ? items : [{ id: 1, description: '', quantity: '1', unit: 'pc', unitPrice: '' }];
}

function receiptAttachments(receipt?: ModuleRecord): ExistingAttachment[] {
  const source = receipt?.values.attachments;
  if (!Array.isArray(source)) return [];
  return source.flatMap((value) => {
    if (!value || typeof value !== 'object') return [];
    const attachment = value as Record<string, unknown>;
    const fileName = valueText(attachment.fileName);
    const storagePath = valueText(attachment.storagePath);
    return fileName && storagePath ? [{ fileName, storagePath }] : [];
  });
}

interface ReceiptLine {
  id: number;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

interface NewSupplier {
  businessName: string;
  tin: string;
  address: string;
  contactNumber: string;
  taxClassification: string;
}

interface ExistingAttachment {
  fileName: string;
  storagePath: string;
}

const units = ['pc', 'quarter', 'kg', 'g', 'lb', 'L', 'mL', 'm', 'cm', 'box', 'bag', 'sack', 'set', 'roll'];
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const INVOICE_PAYMENT_METHODS = [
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
const MAX_TOTAL_ATTACHMENT_BYTES = 10 * 1024 * 1024;

function todayValue(): string {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

function amount(value: string): Decimal {
  return new Decimal(value || 0);
}

function pesos(value: Decimal): string {
  return `₱${value.toNumber().toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}. Please choose it again.`));
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(`Could not read ${file.name}. Please choose it again.`));
        return;
      }
      resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

export function ReceiptEntryForm({
  data, saving, receipt, onSavingChange, onCancel, onSaved, onPaymentChanged,
  invoiceMode = false,
}: ReceiptEntryFormProps) {
  const [page, setPage] = useState(data);
  const [receiptNo, setReceiptNo] = useState(() => valueText(receipt?.values.receiptNo));
  const [date, setDate] = useState(() => valueText(receipt?.values.date, todayValue()));
  const [type, setType] = useState(() => valueText(receipt?.values.typeValue,
    invoiceMode ? 'sales_invoice' : 'official_receipt'));
  const [supplierId, setSupplierId] = useState(() => valueText(receipt?.values.supplierId));
  const [supplierTaxClassification, setSupplierTaxClassification] = useState(
    () => valueText(receipt?.values.supplierTaxClassification, 'UNCLASSIFIED').toLocaleUpperCase(),
  );
  const [projectId, setProjectId] = useState(() => valueText(receipt?.values.projectId));
  const [classification, setClassification] = useState(
    () => valueText(receipt?.values.classification).toLocaleUpperCase(),
  );
  const [classificationMenuOpen, setClassificationMenuOpen] = useState(false);
  const [activeClassificationIndex, setActiveClassificationIndex] = useState(-1);
  const [paymentMethod, setPaymentMethod] = useState(() => valueText(receipt?.values.paymentMethod, 'Cash'));
  const [notes, setNotes] = useState(() => valueText(receipt?.values.notes));
  const [discount, setDiscount] = useState(() => valueText(receipt?.values.discountValue, '0'));
  const [vat, setVat] = useState(() => valueText(receipt?.values.vatValue, '0'));
  const [vatAuto, setVatAuto] = useState(!receipt);
  const [additionalCharges, setAdditionalCharges] = useState(() => valueText(receipt?.values.additionalChargesValue, '0'));
  const [ewtRate, setEwtRate] = useState(() => valueText(receipt?.values.ewtRate, '0'));
  const [initialPaymentAmount, setInitialPaymentAmount] = useState('');
  const [initialPaymentDate, setInitialPaymentDate] = useState(todayValue());
  const [initialPaymentMethod, setInitialPaymentMethod] = useState('Cash');
  const [initialPaymentOtherMethod, setInitialPaymentOtherMethod] = useState('');
  const [initialPaymentReference, setInitialPaymentReference] = useState('');
  const [savedInvoiceId, setSavedInvoiceId] = useState<string | null>(null);
  const initialPaymentRequestKey = useRef<string | null>(null);
  const [items, setItems] = useState<ReceiptLine[]>(() => receiptItems(receipt));
  const [existingAttachments, setExistingAttachments] = useState<ExistingAttachment[]>(() => receiptAttachments(receipt));
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [offlineSaveAvailable, setOfflineSaveAvailable] = useState(false);
  const [supplierDialog, setSupplierDialog] = useState(false);
  const [newSupplier, setNewSupplier] = useState<NewSupplier>({
    businessName: '',
    tin: '',
    address: '',
    contactNumber: '',
    taxClassification: 'UNCLASSIFIED',
  });
  const [addingSupplier, setAddingSupplier] = useState(false);

  const supplierOptions = page.fields.find((field) => field.key === 'supplierId')?.options ?? [];
  const projectOptions = page.fields.find((field) => field.key === 'projectId')?.options ?? [];
  const typeOptions = page.fields.find((field) => field.key === 'type')?.options ?? [];
  const classificationOptions = [...new Map(data.rows
    .map((row) => valueText(row.values.classification).trim().toLocaleUpperCase())
    .filter((value) => value && value !== 'UNCLASSIFIED')
    .map((value) => [value.toLocaleLowerCase(), value] as const)).values()]
    .sort((left, right) => left.localeCompare(right));
  const matchingClassifications = classificationOptions.filter((option) => (
    !classification.trim() || option.includes(classification.trim().toLocaleUpperCase())
  ));
  const supplier = supplierOptions.find((option) => option.value === supplierId);
  const subtotal = useMemo(() => items.reduce(
    (sum, item) => sum.plus(amount(item.quantity).mul(amount(item.unitPrice))
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)),
    new Decimal(0),
  ).toDecimalPlaces(2, Decimal.ROUND_HALF_UP), [items]);
  const vatApplicable = supplierTaxClassification === 'VAT_REGISTERED';
  const vatBlocked = supplierTaxClassification === 'NON_VAT' || supplierTaxClassification === 'VAT_EXEMPT';
  const calculatedVat = vatApplicable
    ? Decimal.max(subtotal.minus(amount(discount)), 0).mul('0.12')
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : new Decimal(0);
  const ewtPercent = amount(ewtRate);
  const grandTotal = subtotal.minus(amount(discount)).plus(amount(vat)).plus(amount(additionalCharges))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const ewtBase = vatApplicable ? Decimal.max(grandTotal.minus(amount(vat)), 0) : grandTotal;
  const ewtAmount = ewtBase.mul(ewtPercent).div(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const netTotal = grandTotal.minus(ewtAmount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const isInvoice = type === 'sales_invoice' || type === 'cash_invoice';
  const isNewInvoice = !receipt && isInvoice;
  const hasInvoicePaymentHistory = Boolean(receipt && isInvoice
    && Array.isArray(receipt.values.payments) && receipt.values.payments.length > 0);
  const initialPayment = amount(initialPaymentAmount);
  const previewBalance = Decimal.max(netTotal.minus(initialPayment), 0);
  const previewStatus = initialPayment.greaterThanOrEqualTo(netTotal) && netTotal.greaterThan(0)
    ? 'Paid'
    : initialPayment.greaterThan(0) ? 'Partially Paid' : 'Unpaid';

  useEffect(() => {
    if (vatAuto) setVat(calculatedVat.toFixed(2));
  }, [calculatedVat, vatAuto]);

  function updateItem(id: number, patch: Partial<ReceiptLine>) {
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function addItem() {
    setItems((current) => [...current, {
      id: Math.max(0, ...current.map((item) => item.id)) + 1,
      description: '',
      quantity: '1',
      unit: 'pc',
      unitPrice: '',
    }]);
  }

  function addFiles(fileList: FileList | null) {
    if (!fileList) return;
    setError(null);
    const accepted = [...fileList];
    for (const file of accepted) {
      if (!/\.(png|jpe?g|pdf)$/i.test(file.name)) {
        setError('Attachments must be PNG, JPG, or PDF files.');
        return;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setError(`${file.name} is over 10 MB. Please choose a smaller file.`);
        return;
      }
    }
    const next = [...files, ...accepted];
    if (next.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_ATTACHMENT_BYTES) {
      setError('Receipt attachments must total 10 MB or less.');
      return;
    }
    setFiles(next);
  }

  async function createSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAddingSupplier(true);
    setError(null);
    try {
      const savedSuppliers = await saveModuleRecord('SUPPLIERS', 'save', {
        businessName: newSupplier.businessName,
        tin: newSupplier.tin,
        address: newSupplier.address,
        contactNumber: newSupplier.contactNumber,
        taxClassification: newSupplier.taxClassification,
      });
      const match = savedSuppliers.rows.find((row) => (
        row.values.businessName === newSupplier.businessName.trim()
        && row.values.tin === newSupplier.tin.trim()
      ));
      if (!match) throw new Error('Supplier was saved, but BRED could not select it. Refresh the supplier list.');
      setPage(await loadModulePage('RECEIPTS'));
      setSupplierId(match.id);
      setSupplierTaxClassification(valueText(match.values.taxClassification, 'UNCLASSIFIED').toLocaleUpperCase());
      setSupplierDialog(false);
      setNewSupplier({ businessName: '', tin: '', address: '', contactNumber: '', taxClassification: 'UNCLASSIFIED' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'BRED could not save this supplier.');
    } finally {
      setAddingSupplier(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const queueOffline = submitter instanceof HTMLButtonElement && submitter.value === 'queue-offline';
    if (!receiptNo.trim()) {
      setError('Receipt number is required.');
      return;
    }
    if (!supplierId) {
      setError('Choose a supplier.');
      return;
    }
    if (!classification.trim()) {
      setError('Enter a category.');
      return;
    }
    const enteredItems = items.filter((item) => (
      item.description.trim() || item.unitPrice.trim() || item.quantity !== '1' || item.unit !== 'pc'
    ));
    if (enteredItems.length === 0 || enteredItems.some((item) => (
      !item.description.trim()
      || !amount(item.quantity).greaterThan(0)
      || item.unitPrice.trim() === ''
      || amount(item.unitPrice).lessThan(0)
    ))) {
      setError('Complete each item with a description, positive quantity, and non-negative unit price.');
      return;
    }
    if (ewtPercent.lessThan(0) || ewtPercent.greaterThan(100)) {
      setError('EWT percentage must be from 0 to 100.');
      return;
    }
    if (isNewInvoice && (initialPayment.lessThan(0) || initialPayment.greaterThan(netTotal)
      || initialPayment.decimalPlaces() > 2)) {
      setError('Amount paid must be zero or less than or equal to the invoice Net Payable.');
      return;
    }
    if (isNewInvoice && initialPayment.greaterThan(0) && !initialPaymentDate) {
      setError('Payment date is required when entering an amount paid.');
      return;
    }
    if (isNewInvoice && initialPayment.greaterThan(0)
      && !INVOICE_PAYMENT_METHODS.includes(initialPaymentMethod)) {
      setError('Choose a valid payment method.');
      return;
    }
    if (isNewInvoice && initialPayment.greaterThan(0) && initialPaymentMethod === 'Other'
      && (!initialPaymentOtherMethod.trim() || initialPaymentOtherMethod.trim().length > 100)) {
      setError('Enter an Other payment method (up to 100 characters).');
      return;
    }
    if (vatBlocked && amount(vat).greaterThan(0)) {
      setError('VAT cannot be recorded for a Non-VAT or VAT-exempt supplier.');
      return;
    }
    if (queueOffline && isNewInvoice && initialPayment.greaterThan(0)) {
      setError('An invoice with an initial payment cannot be saved offline. Connect and record the payment separately.');
      return;
    }
    if (queueOffline && hasInvoicePaymentHistory) {
      setError('An invoice with payment history cannot be changed offline. Connect before editing it.');
      return;
    }
    setOfflineSaveAvailable(false);
    onSavingChange(true);
    try {
      const attachments = await Promise.all(files.map(async (file) => ({
        name: file.name,
        data: await fileAsBase64(file),
      })));
      const values = {
        receiptNo,
        date,
        type,
        supplierId,
        supplierTaxClassification,
        projectId,
        classification: classification.trim().toLocaleUpperCase(),
        paymentMethod,
        notes,
        ewtRate: String(ewtPercent),
        discount: discount || '0',
        vat: vat || '0',
        additionalCharges: additionalCharges || '0',
        items: enteredItems.map((item) => ({
          description: item.description.trim(),
          quantity: item.quantity,
          unit: item.unit.trim() || 'pc',
          unitPrice: item.unitPrice || '0',
        })),
        attachments,
        existingAttachmentPaths: existingAttachments.map((attachment) => attachment.storagePath),
        expectedVersion: Number(receipt?.values.syncVersion ?? 0),
        retainedAttachments: existingAttachments,
      };
      if (queueOffline) {
        await enqueueOfflineReceipt(receipt?.id, values);
        onSaved(page);
        return;
      }
      const updated = await saveModuleRecord('RECEIPTS', 'save', values, savedInvoiceId ?? receipt?.id);
      if (isNewInvoice && initialPayment.greaterThan(0)) {
        const savedInvoice = updated.rows.find((row) => (
          valueText(row.values.receiptNo) === receiptNo.trim()
          && valueText(row.values.supplierId) === supplierId
          && valueText(row.values.typeValue) === type
        ));
        const invoiceId = savedInvoiceId ?? savedInvoice?.id;
        if (!invoiceId) {
          setError('The invoice was saved, but BRED could not find it to record the initial payment. Open the invoice and record the payment from its details.');
          return;
        }
        setSavedInvoiceId(invoiceId);
        const requestKey = initialPaymentRequestKey.current ?? crypto.randomUUID();
        initialPaymentRequestKey.current = requestKey;
        const updatedWithPayment = await saveModuleRecord('RECEIPTS', 'invoice-payment-record', {
          amount: initialPayment.toFixed(2),
          paymentMethod: initialPaymentMethod,
          otherMethod: initialPaymentMethod === 'Other' ? initialPaymentOtherMethod.trim() : '',
          paymentDate: initialPaymentDate,
          reference: initialPaymentReference,
          requestKey,
        }, invoiceId);
        onSaved(updatedWithPayment);
      } else {
        onSaved(updated);
      }
    } catch (reason) {
      const canQueue = reason instanceof DesktopApiError
        && reason.status === 503
        && reason.code === 'network_unavailable'
        && !savedInvoiceId
        && !(isNewInvoice && initialPayment.greaterThan(0))
        && !hasInvoicePaymentHistory;
      setOfflineSaveAvailable(canQueue);
      setError(reason instanceof Error
        ? savedInvoiceId
          ? `The invoice is saved, but its initial payment could not be confirmed: ${reason.message} Retry to safely confirm it.`
          : reason.message
        : 'BRED could not save this receipt.');
    } finally {
      onSavingChange(false);
    }
  }

  return (
    <section className="panel module-form-panel receipt-entry-panel" aria-labelledby="receipt-entry-title">
      <div className="panel-heading">
        <div>
          <h3 id="receipt-entry-title">{receipt ? 'Edit receipt' : 'New receipt'}</h3>
          <p>Enter the receipt details, line items, and supporting files.</p>
        </div>
        <button className="icon-button" type="button" aria-label="Close form" onClick={onCancel} disabled={saving}>
          <X aria-hidden="true" size={18} />
        </button>
      </div>
      <form className="receipt-entry-form" onSubmit={(event) => void submit(event)}>
        <div className="receipt-entry-grid">
          <label className="module-field">
            <span>Receipt number <strong aria-hidden="true">*</strong></span>
            <input required value={receiptNo} onChange={(event) => setReceiptNo(event.target.value)} disabled={saving} />
          </label>
          <label className="module-field">
            <span>Category <strong aria-hidden="true">*</strong></span>
            <div
              className={`receipt-category-control${classificationMenuOpen ? ' is-open' : ''}`}
              onBlur={(event) => {
                if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
                  setClassificationMenuOpen(false);
                  setActiveClassificationIndex(-1);
                }
              }}
            >
              <input
                required
                role="combobox"
                aria-label="Category"
                aria-autocomplete="list"
                aria-haspopup="listbox"
                aria-expanded={classificationMenuOpen}
                aria-controls="receipt-classification-options"
                aria-activedescendant={classificationMenuOpen && activeClassificationIndex >= 0
                  ? `receipt-classification-option-${activeClassificationIndex}`
                  : undefined}
                value={classification}
                onFocus={() => setClassificationMenuOpen(true)}
                onChange={(event) => {
                  setClassification(event.target.value.toLocaleUpperCase());
                  setClassificationMenuOpen(true);
                  setActiveClassificationIndex(-1);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' && matchingClassifications.length > 0) {
                    event.preventDefault();
                    setClassificationMenuOpen(true);
                    setActiveClassificationIndex((current) => Math.min(current + 1, matchingClassifications.length - 1));
                  } else if (event.key === 'ArrowUp' && matchingClassifications.length > 0) {
                    event.preventDefault();
                    setClassificationMenuOpen(true);
                    setActiveClassificationIndex((current) => (
                      current <= 0 ? matchingClassifications.length - 1 : current - 1
                    ));
                  } else if (event.key === 'Enter' && classificationMenuOpen && activeClassificationIndex >= 0) {
                    event.preventDefault();
                    const selected = matchingClassifications[activeClassificationIndex];
                    if (selected) setClassification(selected);
                    setClassificationMenuOpen(false);
                    setActiveClassificationIndex(-1);
                  } else if (event.key === 'Escape') {
                    setClassificationMenuOpen(false);
                    setActiveClassificationIndex(-1);
                  }
                }}
                disabled={saving}
              />
              <button
                className="receipt-category-toggle"
                type="button"
                aria-label={classificationMenuOpen ? 'Hide category suggestions' : 'Show category suggestions'}
                aria-expanded={classificationMenuOpen}
                aria-controls="receipt-classification-options"
                onClick={() => {
                  setClassificationMenuOpen((open) => !open);
                  setActiveClassificationIndex(-1);
                }}
                disabled={saving}
              >
                <ChevronDown aria-hidden="true" size={16} />
              </button>
              {classificationMenuOpen && (
                <div
                  className="receipt-category-options"
                  id="receipt-classification-options"
                  role="listbox"
                  aria-label="Category suggestions"
                >
                  {matchingClassifications.length > 0 ? matchingClassifications.map((option, index) => (
                    <button
                      className={`receipt-category-option${classification.toLocaleUpperCase() === option ? ' is-selected' : ''}${activeClassificationIndex === index ? ' is-active' : ''}`}
                      id={`receipt-classification-option-${index}`}
                      type="button"
                      role="option"
                      aria-selected={classification.toLocaleUpperCase() === option}
                      key={option}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setClassification(option);
                        setClassificationMenuOpen(false);
                        setActiveClassificationIndex(-1);
                      }}
                    >
                      {option}
                    </button>
                  )) : (
                    <p className="receipt-category-empty">No saved categories. Keep typing to add a new one.</p>
                  )}
                </div>
              )}
            </div>
          </label>
          <label className="module-field">
            <span>Date <strong aria-hidden="true">*</strong></span>
            <input aria-label="Receipt date" type="date" required value={date} onChange={(event) => setDate(event.target.value)} disabled={saving} />
          </label>
          <label className="module-field">
            <span>Document type <strong aria-hidden="true">*</strong></span>
            <ModuleSelect required value={type} onChange={(event) => setType(event.target.value)} disabled={saving}>
              {typeOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
            </ModuleSelect>
          </label>
          <label className="module-field">
            <span>Project</span>
            <ModuleSelect value={projectId} onChange={(event) => setProjectId(event.target.value)} disabled={saving}>
              <option value="">— None —</option>
              {projectOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
            </ModuleSelect>
          </label>
          <label className="module-field receipt-entry-supplier">
            <span>Supplier <strong aria-hidden="true">*</strong></span>
            <ModuleSelect required value={supplierId} onChange={(event) => {
              const nextId = event.target.value;
              const nextSupplier = supplierOptions.find((option) => option.value === nextId);
              setSupplierId(nextId);
              setSupplierTaxClassification(valueText(nextSupplier?.taxClassification, 'UNCLASSIFIED').toLocaleUpperCase());
            }} disabled={saving}>
              <option value="">Select a supplier…</option>
              {supplierOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
            </ModuleSelect>
          </label>
          <button className="button button-secondary receipt-new-supplier" type="button" onClick={() => setSupplierDialog(true)} disabled={saving}>
            <Plus aria-hidden="true" size={16} /> New supplier
          </button>
          {supplier && (
            <div className="receipt-supplier-details">
              <span>{formatPhilippineTin(supplier.description?.match(/TIN ([^·]+)/)?.[1]?.trim() ?? '')}</span>
              {supplier.description?.includes(' · ') && <span>{supplier.description.split(' · ').slice(1).join(' · ')}</span>}
              <span>{valueText(supplier.taxClassification, 'UNCLASSIFIED').replaceAll('_', ' ')}</span>
            </div>
          )}
          <label className="module-field">
            <span>Supplier tax classification (transaction snapshot)</span>
            <ModuleSelect value={supplierTaxClassification} onChange={(event) => setSupplierTaxClassification(event.target.value)} disabled={saving}>
              <option value="VAT_REGISTERED">VAT Registered</option>
              <option value="NON_VAT">Non-VAT</option>
              <option value="VAT_EXEMPT">VAT-exempt</option>
              <option value="UNCLASSIFIED">Unclassified</option>
            </ModuleSelect>
          </label>
          <label className="module-field">
            <span>Account</span>
            <ModuleSelect value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} disabled={saving}>
              <option>Cash</option><option>Card</option><option>E-wallet</option>
            </ModuleSelect>
          </label>
        </div>

        <section className="receipt-items-section" aria-label="Receipt line items">
          <div className="receipt-items-heading">
            <div><h4>Items</h4><p>Enter the quantity, SI unit, and unit price for each line.</p></div>
            <button className="button button-secondary" type="button" onClick={addItem} disabled={saving}>
              <Plus aria-hidden="true" size={16} /> Add item
            </button>
          </div>
          <div className="table-scroll receipt-items-scroll">
            <table className="receipt-items-table">
              <thead><tr><th>Description</th><th>Quantity</th><th>Unit</th><th>Unit price (₱)</th><th>Subtotal (₱)</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td><input aria-label={`Item ${item.id} description`} value={item.description} onChange={(event) => updateItem(item.id, { description: event.target.value })} disabled={saving} /></td>
                    <td><input aria-label={`Item ${item.id} quantity`} type="number" min="0.001" step="0.001" value={item.quantity} onChange={(event) => updateItem(item.id, { quantity: event.target.value })} disabled={saving} /></td>
                    <td><input aria-label={`Item ${item.id} unit`} list="receipt-units" value={item.unit} onChange={(event) => updateItem(item.id, { unit: event.target.value })} disabled={saving} /><datalist id="receipt-units">{units.map((unit) => <option value={unit} key={unit} />)}</datalist></td>
                    <td><input aria-label={`Item ${item.id} unit price`} type="number" min="0" step="0.01" value={item.unitPrice} onChange={(event) => updateItem(item.id, { unitPrice: event.target.value })} disabled={saving} /></td>
                    <td className="is-numeric">{pesos(amount(item.quantity).mul(amount(item.unitPrice)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP))}</td>
                    <td><button className="icon-button" type="button" aria-label={`Remove item ${item.id}`} onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))} disabled={saving || items.length === 1}><X aria-hidden="true" size={16} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="receipt-entry-bottom">
          <section className="receipt-attachments-section" aria-label="Receipt attachments">
            <div className="receipt-items-heading">
              <div><h4>Attachments</h4><p>PNG, JPG, or PDF; 10 MB total.</p></div>
              <label className="button button-secondary receipt-file-button">
                <Plus aria-hidden="true" size={16} /> Add attachments
                <input aria-label="Add attachments" type="file" accept=".png,.jpg,.jpeg,.pdf" multiple onChange={(event) => { addFiles(event.target.files); event.currentTarget.value = ''; }} disabled={saving} />
              </label>
            </div>
            {files.length === 0 && existingAttachments.length === 0 ? <p className="receipt-attachments-empty">No attachments added.</p> : (
              <ul className="receipt-attachment-list">
                {existingAttachments.map((attachment) => (
                  <li key={attachment.storagePath}>
                    <span>{attachment.fileName} <small>(saved)</small></span>
                    <button className="text-button text-button-danger" type="button" onClick={() => setExistingAttachments((current) => current.filter((entry) => entry.storagePath !== attachment.storagePath))} disabled={saving}>Remove</button>
                  </li>
                ))}
                {files.map((file, index) => (
                  <li key={`${file.name}-${file.lastModified}-${index}`}>
                    <span>{file.name} <small>({(file.size / 1024).toFixed(0)} KB)</small></span>
                    <button className="text-button text-button-danger" type="button" onClick={() => setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))} disabled={saving}>Remove</button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="receipt-totals" aria-label="Receipt totals">
            <label className="module-field"><span>Discount (₱)</span><input type="number" min="0" step="0.01" value={discount} onChange={(event) => setDiscount(event.target.value)} disabled={saving} /></label>
            <label className="module-field"><span>Input VAT (₱)</span><input type="number" min="0" step="0.01" value={vat} onChange={(event) => { setVatAuto(false); setVat(event.target.value); }} disabled={saving || vatBlocked} /></label>
            <button className="button button-secondary receipt-vat-recompute" type="button" onClick={() => setVatAuto(true)} disabled={saving || vatBlocked}>Recompute 12%</button>
            <label className="module-field"><span>Additional charges (₱)</span><input type="number" min="0" step="0.01" value={additionalCharges} onChange={(event) => setAdditionalCharges(event.target.value)} disabled={saving} /></label>
            <div className="receipt-ewt-control">
              <span>EWT</span>
              {[0, 1, 2, 5, 10].map((rate) => (
                <button className={ewtPercent.equals(rate) ? 'is-selected' : undefined} type="button" key={rate} onClick={() => setEwtRate(String(rate))} disabled={saving}>
                  {rate === 0 ? 'Off' : `${rate}%`}
                </button>
              ))}
              <label className="module-field"><span>Custom %</span><input aria-label="Custom EWT percentage" type="number" min="0" max="100" step="0.01" value={ewtRate} onChange={(event) => setEwtRate(event.target.value)} disabled={saving} /></label>
            </div>
            <dl className="receipt-total-lines">
              <div><dt>Subtotal</dt><dd>{pesos(subtotal)}</dd></div>
              <div><dt>EWT{ewtPercent.greaterThan(0) ? ` (${ewtPercent}%)` : ''}</dt><dd>{ewtPercent.greaterThan(0) ? `−${pesos(ewtAmount)}` : '—'}</dd></div>
              <div><dt>Receipt total</dt><dd>{pesos(grandTotal)}</dd></div>
              <div className="receipt-net-total"><dt>Net payable</dt><dd>{pesos(netTotal)}</dd></div>
            </dl>
          </section>
        </div>

        <label className="module-field module-field-wide">
          <span>Personal notes</span>
          <textarea rows={3} maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} disabled={saving} />
        </label>
        {isNewInvoice && (
          <section className="invoice-payment-panel receipt-payment-preview" aria-label="Payment Information">
            <div className="invoice-payment-heading">
              <div>
                <h4>Payment Information</h4>
                <span className={`module-state-pill is-${previewStatus === 'Paid' ? 'success' : 'warning'}`}>{previewStatus}</span>
              </div>
            </div>
            <div className="receipt-payment-inputs">
              <label className="module-field">
                <span>Amount paid (optional, ₱)</span>
                <input aria-label="Initial amount paid" type="number" min="0" max={netTotal.toFixed(2)}
                  step="0.01" value={initialPaymentAmount}
                  onChange={(event) => setInitialPaymentAmount(event.target.value)}
                  disabled={saving || savedInvoiceId !== null} />
              </label>
              <label className="module-field">
                <span>Payment method</span>
                <ModuleSelect aria-label="Initial payment method" value={initialPaymentMethod}
                  onChange={(event) => setInitialPaymentMethod(event.target.value)}
                  disabled={saving || savedInvoiceId !== null || !initialPayment.greaterThan(0)}>
                  {INVOICE_PAYMENT_METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
                </ModuleSelect>
              </label>
              {initialPayment.greaterThan(0) && initialPaymentMethod === 'Other' && (
                <label className="module-field">
                  <span>Other payment method</span>
                  <input aria-label="Initial other payment method" maxLength={100} required
                    value={initialPaymentOtherMethod}
                    onChange={(event) => setInitialPaymentOtherMethod(event.target.value)}
                    disabled={saving || savedInvoiceId !== null} />
                </label>
              )}
              <label className="module-field">
                <span>Payment date</span>
                <input aria-label="Initial payment date" type="date" value={initialPaymentDate}
                  onChange={(event) => setInitialPaymentDate(event.target.value)}
                  disabled={saving || savedInvoiceId !== null || !initialPayment.greaterThan(0)} />
              </label>
              <label className="module-field">
                <span>Payment reference (optional)</span>
                <input aria-label="Initial payment reference" maxLength={200} value={initialPaymentReference}
                  onChange={(event) => setInitialPaymentReference(event.target.value)}
                  disabled={saving || savedInvoiceId !== null || !initialPayment.greaterThan(0)} />
              </label>
            </div>
            <dl className="invoice-payment-totals">
              <div><dt>Net Payable</dt><dd>{pesos(netTotal)}</dd></div>
              <div><dt>Total Paid</dt><dd>{pesos(initialPayment)}</dd></div>
              <div><dt>Remaining Balance</dt><dd>{pesos(previewBalance)}</dd></div>
            </dl>
            <p className="receipt-payment-preview-note">
              Any amount paid is saved as an actual payment record with this invoice. Leave it at zero to record payment later.
            </p>
          </section>
        )}
        {receipt && ['sales_invoice', 'cash_invoice'].includes(valueText(receipt.values.typeValue)) && (
          <div className="module-field-wide">
            <InvoicePaymentPanel
              invoice={receipt}
              canRecord={data.canEdit}
              canManage={receipt.values.canManagePayments === true}
              onChanged={onPaymentChanged}
            />
          </div>
        )}
        {error && <p className="form-message receipt-entry-error" role="alert">{error}</p>}
        <div className="module-form-actions">
          <button className="button button-secondary" type="button" onClick={onCancel} disabled={saving}>Cancel</button>
          <button className="button button-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : receipt ? 'Save changes' : 'Save receipt'}</button>
          {offlineSaveAvailable && (
            <button className="button button-secondary" type="submit" value="queue-offline" disabled={saving}>
              Save receipt offline
            </button>
          )}
        </div>
      </form>

      {supplierDialog && (
        <div className="receipt-dialog-backdrop">
          <section className="panel receipt-supplier-dialog" role="dialog" aria-modal="true" aria-labelledby="new-supplier-title">
            <div className="panel-heading">
              <div><h3 id="new-supplier-title">New supplier</h3><p>Add supplier details for this receipt.</p></div>
              <button className="icon-button" type="button" aria-label="Close new supplier" onClick={() => setSupplierDialog(false)} disabled={addingSupplier}><X aria-hidden="true" size={18} /></button>
            </div>
            <form className="module-form" onSubmit={(event) => void createSupplier(event)}>
              <label className="module-field module-field-wide"><span>Business name <strong aria-hidden="true">*</strong></span><input required value={newSupplier.businessName} onChange={(event) => setNewSupplier((current) => ({ ...current, businessName: event.target.value }))} disabled={addingSupplier} /></label>
              <label className="module-field module-field-wide"><span>TIN <strong aria-hidden="true">*</strong></span><input required inputMode="numeric" autoComplete="off" maxLength={17} placeholder="###-###-###-######" value={newSupplier.tin} onChange={(event) => setNewSupplier((current) => ({ ...current, tin: formatPhilippineTin(event.target.value) }))} disabled={addingSupplier} /></label>
              <label className="module-field module-field-wide"><span>Address</span><input value={newSupplier.address} onChange={(event) => setNewSupplier((current) => ({ ...current, address: event.target.value }))} disabled={addingSupplier} /></label>
              <label className="module-field module-field-wide"><span>Contact number</span><input value={newSupplier.contactNumber} onChange={(event) => setNewSupplier((current) => ({ ...current, contactNumber: event.target.value }))} disabled={addingSupplier} /></label>
              <label className="module-field module-field-wide"><span>Tax classification</span>
                <ModuleSelect value={newSupplier.taxClassification} onChange={(event) => setNewSupplier((current) => ({ ...current, taxClassification: event.target.value }))} disabled={addingSupplier}>
                  <option value="VAT_REGISTERED">VAT Registered</option>
                  <option value="NON_VAT">Non-VAT</option>
                  <option value="VAT_EXEMPT">VAT-exempt</option>
                  <option value="UNCLASSIFIED">Unclassified</option>
                </ModuleSelect>
              </label>
              <div className="module-form-actions">
                <button className="button button-secondary" type="button" onClick={() => setSupplierDialog(false)} disabled={addingSupplier}>Cancel</button>
                <button className="button button-primary" type="submit" disabled={addingSupplier}>{addingSupplier ? 'Saving…' : 'Save supplier'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
