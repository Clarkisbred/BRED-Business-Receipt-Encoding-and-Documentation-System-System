import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveModuleRecord, type ModulePageData, type ModuleRecord } from '../api/modules';
import { InvoicePaymentPanel } from './InvoicePaymentPanel';

vi.mock('../api/modules', () => ({ saveModuleRecord: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const invoice: ModuleRecord = {
  id: 'invoice-1',
  values: {
    receiptNo: 'INV-001',
    typeValue: 'sales_invoice',
    netTotal: '₱100.00',
    totalPaid: '₱20.00',
    outstandingBalance: '₱80.00',
    paymentStatus: 'Partially Paid',
    payments: [],
    canManagePayments: true,
  },
};

const refreshed: ModulePageData = {
  key: 'RECEIPTS',
  title: 'Receipts',
  description: '',
  metrics: [],
  columns: [],
  fields: [],
  rows: [invoice],
  canCreate: true,
  canEdit: true,
  canDelete: true,
  primaryActionLabel: '',
  submitLabel: '',
  createAction: 'save',
};

describe('InvoicePaymentPanel', () => {
  it('records an actual partial payment with the chosen date, method and reference', async () => {
    vi.mocked(saveModuleRecord).mockResolvedValue(refreshed);
    const onChanged = vi.fn();
    render(<InvoicePaymentPanel invoice={invoice} canRecord canManage onChanged={onChanged} />);

    fireEvent.click(screen.getByRole('button', { name: 'Mark as Paid' }));
    fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '25.00' } });
    const methodSelect = screen.getByRole('combobox', { name: 'Payment method' });
    fireEvent.focus(methodSelect);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Credit Card' }));
    fireEvent.change(screen.getByLabelText('Payment date'), { target: { value: '2026-12-03' } });
    fireEvent.change(screen.getByLabelText('Payment reference'), { target: { value: 'REF-25' } });
    const recordButtons = screen.getAllByRole('button', { name: 'Record partial payment' });
    const submitButton = recordButtons[recordButtons.length - 1];
    if (!submitButton) throw new Error('The partial payment action is missing.');
    fireEvent.click(submitButton);

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'RECEIPTS',
      'invoice-payment-record',
      expect.objectContaining({
        amount: '25.00',
        paymentMethod: 'Credit Card',
        paymentDate: '2026-12-03',
        reference: 'REF-25',
        requestKey: expect.any(String),
      }),
      'invoice-1',
    ));
    expect(onChanged).toHaveBeenCalledWith(refreshed);
  });

  it('confirms the remaining balance before recording a complete payment', async () => {
    vi.mocked(saveModuleRecord).mockResolvedValue(refreshed);
    render(<InvoicePaymentPanel invoice={invoice} canRecord canManage={false} onChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Mark as Paid' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete payment' }));
    expect(screen.getByLabelText('Payment amount')).toHaveValue(80);
    fireEvent.click(screen.getByRole('button', { name: 'Review complete payment' }));
    const confirmation = within(screen.getByRole('dialog'));
    expect(confirmation.getByText('₱100.00')).toBeInTheDocument();
    expect(confirmation.getByText('₱20.00')).toBeInTheDocument();
    expect(confirmation.getByText('₱80.00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Payment' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'RECEIPTS',
      'invoice-payment-record',
      expect.objectContaining({ amount: '80.00', paymentMethod: 'Cash' }),
      'invoice-1',
    ));
  });

  it('edits the payment date and method and stores a custom Other method', async () => {
    vi.mocked(saveModuleRecord).mockResolvedValue(refreshed);
    const invoiceWithPayment = {
      ...invoice,
      values: {
        ...invoice.values,
        payments: [{
          id: 'payment-1',
          amount: '20.00',
          paymentDate: '2026-12-01',
          paymentMethod: 'Other',
          otherMethod: 'Mobile wallet',
          reference: 'OLD-REF',
        }],
      },
    };
    render(<InvoicePaymentPanel invoice={invoiceWithPayment} canRecord canManage onChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit payment 2026-12-01' }));
    expect(screen.getByLabelText('Other payment method')).toHaveValue('Mobile wallet');
    fireEvent.change(screen.getByLabelText('Other payment method'), { target: { value: 'Digital wallet' } });
    fireEvent.change(screen.getByLabelText('Payment date'), { target: { value: '2026-12-04' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save payment changes' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'RECEIPTS',
      'invoice-payment-update',
      expect.objectContaining({
        paymentId: 'payment-1',
        amount: '20.00',
        paymentDate: '2026-12-04',
        paymentMethod: 'Other',
        otherMethod: 'Digital wallet',
      }),
      'invoice-1',
    ));
  });

  it('requires a custom description when Other is selected', async () => {
    vi.mocked(saveModuleRecord).mockResolvedValue(refreshed);
    render(<InvoicePaymentPanel invoice={invoice} canRecord canManage={false} onChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Mark as Paid' }));
    fireEvent.change(screen.getByLabelText('Payment amount'), { target: { value: '25.00' } });
    const methodSelect = screen.getByRole('combobox', { name: 'Payment method' });
    fireEvent.focus(methodSelect);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Other' }));
    fireEvent.change(screen.getByLabelText('Payment date'), { target: { value: '2026-12-03' } });
    const recordButtons = screen.getAllByRole('button', { name: 'Record partial payment' });
    fireEvent.click(recordButtons[recordButtons.length - 1]!);

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter an Other payment method');
    expect(saveModuleRecord).not.toHaveBeenCalled();
  });

  it('confirms payment deletion before calling the API', async () => {
    vi.mocked(saveModuleRecord).mockResolvedValue(refreshed);
    const invoiceWithPayment = {
      ...invoice,
      values: {
        ...invoice.values,
        payments: [{
          id: 'payment-1',
          amount: '20.00',
          paymentDate: '2026-12-01',
          paymentMethod: 'Cash',
          otherMethod: '',
          reference: '',
        }],
      },
    };
    render(<InvoicePaymentPanel invoice={invoiceWithPayment} canRecord canManage onChanged={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete payment 2026-12-01' }));
    expect(screen.getByRole('dialog', { name: 'Delete the ₱20.00 payment from 2026-12-01?' })).toBeInTheDocument();
    expect(saveModuleRecord).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'RECEIPTS',
      'invoice-payment-delete',
      { paymentId: 'payment-1' },
      'invoice-1',
    ));
  });
});
