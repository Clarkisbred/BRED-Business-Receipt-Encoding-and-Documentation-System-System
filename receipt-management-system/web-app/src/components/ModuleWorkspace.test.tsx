import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModuleWorkspace } from './ModuleWorkspace';
import type { ModulePageData } from '../api/modules';
import { DesktopApiError } from '../api/desktop';

const {
  loadModulePage, saveModuleRecord, searchMapLocations, loadMapTile,
  loadReceiptSyncStatuses, enqueueOfflineReceipt, retryOfflineReceipt,
} = vi.hoisted(() => ({
  loadModulePage: vi.fn(),
  saveModuleRecord: vi.fn(),
  searchMapLocations: vi.fn(),
  loadMapTile: vi.fn(),
  loadReceiptSyncStatuses: vi.fn(),
  enqueueOfflineReceipt: vi.fn(),
  retryOfflineReceipt: vi.fn(),
}));

vi.mock('../api/modules', () => ({ loadModulePage, saveModuleRecord, searchMapLocations, loadMapTile }));
vi.mock('../api/receiptSync', () => ({
  loadReceiptSyncStatuses, enqueueOfflineReceipt, retryOfflineReceipt,
}));

const projectPage: ModulePageData = {
  key: 'PROJECTS',
  title: 'Projects',
  description: 'Manage project records.',
  metrics: [
    { label: 'Total projects', value: '1' },
    { label: 'Project income', value: '₱500,000.00', note: 'Approved and recorded billings' },
  ],
  columns: [
    { key: 'name', label: 'Project' },
    { key: 'code', label: 'Code' },
    { key: 'contractAmount', label: 'Original Contract Amount', numeric: true },
    { key: 'income', label: 'Project income', numeric: true },
  ],
  fields: [
    { key: 'name', label: 'Project name', type: 'text', required: true },
    { key: 'contractAmount', label: 'Contract amount', type: 'number', required: false },
    { key: 'revisedContractAmount', label: 'Revised contract amount', type: 'number', required: false },
  ],
  rows: [{
    id: 'project-1',
    values: {
      name: 'North site',
      code: 'N-01',
      fundSource: 'PEO DDN',
      contractAmount: '500000',
      revisedContractAmount: '500000',
      income: '₱500,000.00',
    },
  }],
  canCreate: true,
  canEdit: true,
  canDelete: false,
  primaryActionLabel: 'New project',
  submitLabel: 'Save project',
  createAction: 'save',
};

const mapPage: ModulePageData = {
  key: 'LIVE_MAP',
  title: 'Live Project Map',
  description: 'Review project locations.',
  metrics: [],
  columns: [{ key: 'markerName', label: 'Location' }],
  fields: [{
    key: 'projectId',
    label: 'Project',
    type: 'select',
    required: true,
    options: [{ label: 'North site', value: 'project-1' }],
  }],
  rows: [],
  canCreate: true,
  canEdit: false,
  canDelete: false,
  primaryActionLabel: 'Add location',
  submitLabel: 'Save location',
  createAction: 'save',
};

const receiptPage: ModulePageData = {
  key: 'RECEIPTS',
  title: 'Receipts',
  description: 'Search encoded receipts.',
  metrics: [
    { label: 'Total receipts', value: '2' },
    { label: 'Net payables', value: '₱2,700.00' },
    { label: 'Accumulated EWT', value: '₱300.00' },
  ],
  columns: [
    { key: 'receiptNo', label: 'Receipt no.' },
    { key: 'date', label: 'Date' },
    { key: 'type', label: 'Document type' },
    { key: 'supplier', label: 'Supplier' },
    { key: 'supplierTaxClassification', label: 'Supplier tax class' },
    { key: 'project', label: 'Project' },
    { key: 'classification', label: 'Category' },
    { key: 'netTotal', label: 'Net Payable', numeric: true },
  ],
  fields: [],
  rows: [
    {
      id: 'receipt-1',
      values: {
        receiptNo: 'R-100',
        date: '2026-03-10',
        type: 'Official receipt',
        supplier: 'North Supply',
        supplierTaxClassification: 'UNCLASSIFIED',
        supplierTin: '123-456',
        project: 'North site',
        projectId: 'project-1',
        classification: 'Materials',
        itemDescription: 'Cement',
        attachmentNames: 'scan.pdf',
        attachments: [{ fileName: 'scan.pdf', storagePath: 'receipts/scan.pdf' }],
        items: [{ description: 'Cement', quantity: '2', unit: 'kg', unitPrice: '500' }],
        total: '₱1,000.00',
        netTotal: '₱900.00',
        ewtAmount: '₱100.00',
      },
    },
    {
      id: 'receipt-2',
      values: {
        receiptNo: 'R-200',
        date: '2026-02-01',
        type: 'Official receipt',
        supplier: 'South Supply',
        supplierTaxClassification: 'UNCLASSIFIED',
        project: 'South site',
        projectId: 'project-2',
        classification: 'Labor',
        itemDescription: 'Steel',
        total: '₱2,000.00',
        netTotal: '₱1,800.00',
        ewtAmount: '₱200.00',
      },
    },
  ],
  canCreate: false,
  canEdit: false,
  canDelete: true,
  primaryActionLabel: '',
  submitLabel: '',
  createAction: 'save',
};

const constructionPage: ModulePageData = {
  key: 'CONSTRUCTION',
  title: 'Construction',
  description: 'Monitor project operations.',
  metrics: [],
  columns: [
    { key: 'recordType', label: 'Area' },
    { key: 'reference', label: 'Record' },
    { key: 'amount', label: 'Amount' },
  ],
  fields: [],
  rows: [
    { id: 'milestone-1', values: { recordType: 'Project milestones', reference: 'Foundation', amount: '₱1,000.00' } },
    { id: 'payable-1', values: { recordType: 'Project payables', reference: 'Concrete invoice', amount: '₱2,000.00' } },
  ],
  canCreate: false,
  canEdit: false,
  canDelete: false,
  primaryActionLabel: '',
  submitLabel: '',
  createAction: 'save',
};

const reportPage: ModulePageData = {
  key: 'REPORTS',
  title: 'Reports',
  description: 'Review grouped receipt totals.',
  metrics: [],
  columns: [
    { key: 'report', label: 'Report' },
    { key: 'label', label: 'Group' },
    { key: 'amount', label: 'Total', numeric: true },
  ],
  fields: [],
  rows: [
    { id: 'project', values: { report: 'By project', label: 'North site', amount: '₱1,000.00' } },
    { id: 'supplier', values: { report: 'By supplier', label: 'North Supply', amount: '₱2,000.00' } },
    { id: 'month', values: { report: 'By month', label: '2026-03', amount: '₱3,000.00' } },
  ],
  canCreate: false,
  canEdit: false,
  canDelete: false,
  primaryActionLabel: '',
  submitLabel: '',
  createAction: 'save',
};

const settingsPage: ModulePageData = {
  key: 'SETTINGS',
  title: 'Settings',
  description: 'Manage your BRED account, appearance, and support requests.',
  metrics: [
    { label: 'Account', value: 'Clark Hilario' },
    { label: 'Role', value: 'Creator' },
    { label: 'Company', value: 'All companies' },
    { label: 'Installed version', value: '1.3.0' },
    { label: 'Latest release', value: '1.3.0' },
    { label: 'Bug report submissions', value: 'Available' },
    { label: 'Release publishing', value: 'Available' },
  ],
  columns: [],
  fields: [
    {
      key: 'appearance',
      label: 'Theme preset',
      type: 'select',
      required: true,
      options: [
        { label: 'Default', value: 'DEFAULT' },
        { label: "BreDuck's Signature", value: 'BREDUCK_SIGNATURE' },
      ],
      value: 'BREDUCK_SIGNATURE',
    },
    { key: 'dark', label: 'Dark appearance', type: 'checkbox', value: false },
    { key: 'newPassword', label: 'New password (optional)', type: 'password' },
    { key: 'confirmPassword', label: 'Confirm new password', type: 'password' },
  ],
  rows: [],
  canCreate: false,
  canEdit: false,
  canDelete: false,
  primaryActionLabel: '',
  submitLabel: 'Save preferences',
  createAction: 'save',
};

const receiptCreationPage: ModulePageData = {
  ...receiptPage,
  fields: [
    { key: 'receiptNo', label: 'Receipt number', type: 'text', required: true },
    { key: 'date', label: 'Receipt date', type: 'date', required: true },
    { key: 'type', label: 'Document type', type: 'select', required: true, options: [
      { label: 'Official receipt', value: 'official_receipt' },
      { label: 'Sales Invoice', value: 'sales_invoice' },
      { label: 'Cash Invoice', value: 'cash_invoice' },
    ] },
    { key: 'supplierId', label: 'Supplier', type: 'select', required: true, options: [
      { label: 'North Supply', value: 'supplier-1', description: 'TIN 123456789123456 · Davao City' },
    ] },
    { key: 'projectId', label: 'Project', type: 'select', options: [
      { label: 'North site', value: 'project-1' },
    ] },
    { key: 'classification', label: 'Category', type: 'text', required: true },
  ],
  canCreate: true,
  primaryActionLabel: 'New receipt',
};

describe('ModuleWorkspace', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    loadModulePage.mockReset().mockResolvedValue(projectPage);
    searchMapLocations.mockReset().mockResolvedValue([]);
    loadMapTile.mockReset().mockResolvedValue('data:image/png;base64,AA==');
    loadReceiptSyncStatuses.mockReset().mockResolvedValue([]);
    enqueueOfflineReceipt.mockReset().mockResolvedValue({ status: 'Queued' });
    retryOfflineReceipt.mockReset().mockResolvedValue(undefined);
    saveModuleRecord.mockReset().mockResolvedValue({
      ...projectPage,
      rows: [...projectPage.rows, { id: 'project-2', values: { name: 'South site', code: 'S-02' } }],
    });
  });

  it('loads real workspace rows and filters them without altering the source data', async () => {
    render(<ModuleWorkspace module="PROJECTS" />);

    expect(await screen.findAllByText('North site')).not.toHaveLength(0);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search records' }), {
      target: { value: 'south' },
    });

    expect(screen.getByText('No matching records')).toBeInTheDocument();
    expect(screen.queryByText('North site')).not.toBeInTheDocument();
  });

  it('uses a themed confirmation before deleting a receipt', async () => {
    loadModulePage.mockResolvedValueOnce(receiptPage);
    saveModuleRecord.mockResolvedValueOnce(receiptPage);
    render(<ModuleWorkspace module="RECEIPTS" />);

    fireEvent.click(await screen.findByRole('button', { name: 'View receipt R-100' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete receipt' }));

    expect(screen.getByRole('dialog', { name: 'Delete R-100?' })).toBeInTheDocument();
    expect(screen.getByText('This action cannot be undone.')).toBeInTheDocument();
    expect(saveModuleRecord).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Delete R-100?' })).not.toBeInTheDocument();
    expect(saveModuleRecord).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete receipt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'RECEIPTS',
      'delete',
      {},
      'receipt-1',
    ));
  });

  it('shows original contract amount in place of fund source in the project table', async () => {
    render(<ModuleWorkspace module="PROJECTS" />);

    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Original Contract Amount' })).toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: 'Fund source' })).not.toBeInTheDocument();
    expect(within(table).getAllByRole('row')[1]?.querySelectorAll('td')[2]).toHaveTextContent('₱500,000.00');
    expect(within(table).queryByText('PEO DDN')).not.toBeInTheDocument();
  });

  it('submits a new record through the Java-backed module API', async () => {
    render(<ModuleWorkspace module="PROJECTS" />);
    await screen.findByText('North site');

    fireEvent.click(screen.getByRole('button', { name: 'New project' }));
    expect(screen.getByRole('dialog', { name: 'New project' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Project name/), {
      target: { value: 'South site' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save project' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'PROJECTS',
      'save',
      { name: 'South site' },
      undefined,
    ));
    expect(await screen.findByText('South site')).toBeInTheDocument();
  });

  it('closes the project form on Escape and returns focus to its opener', async () => {
    render(<ModuleWorkspace module="PROJECTS" />);
    await screen.findByText('North site');

    const openButton = screen.getByRole('button', { name: 'New project' });
    openButton.focus();
    fireEvent.click(openButton);
    expect(screen.getByRole('dialog', { name: 'New project' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog', { name: 'New project' })).not.toBeInTheDocument();
    expect(openButton).toHaveFocus();
  });

  it('formats project amounts and submits an editable revised contract amount', async () => {
    render(<ModuleWorkspace module="PROJECTS" />);
    await screen.findByText('North site');

    fireEvent.click(screen.getByRole('button', { name: 'Edit North site' }));
    expect(screen.getByRole('dialog', { name: 'Edit record' })).toBeInTheDocument();
    const revisedInput = screen.getByLabelText(/Revised contract amount/);
    fireEvent.change(revisedInput, { target: { value: '1250000' } });
    expect(revisedInput).toHaveValue('1,250,000');
    fireEvent.click(screen.getByRole('button', { name: 'Save project' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'PROJECTS',
      'save',
      expect.objectContaining({
        revisedContractAmount: '1,250,000',
      }),
      'project-1',
    ));
  });

  it('confirms password reset with a themed dialog before sending the email', async () => {
    const usersPage: ModulePageData = {
      key: 'USERS',
      title: 'Users',
      description: 'Manage BRED accounts.',
      metrics: [],
      columns: [{ key: 'fullName', label: 'Name' }, { key: 'email', label: 'Email' }],
      fields: [],
      rows: [{ id: 'user-1', values: { fullName: 'Account owner', email: 'owner@example.test' } }],
      canCreate: true,
      canEdit: true,
      canDelete: true,
      primaryActionLabel: 'New user',
      submitLabel: 'Save user',
      createAction: 'save',
    };
    loadModulePage.mockResolvedValueOnce(usersPage);
    saveModuleRecord
      .mockRejectedValueOnce(new Error('Reset service unavailable.'))
      .mockResolvedValueOnce(usersPage);
    render(<ModuleWorkspace module="USERS" />);

    await screen.findByText('Account owner');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset' }));

    let confirmation = await screen.findByRole('dialog');
    expect(confirmation).toHaveTextContent('Send a password reset email to owner@example.test.');
    expect(confirmation).toHaveTextContent('The recipient must open it to choose a new password.');
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(saveModuleRecord).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Send reset' }));
    confirmation = await screen.findByRole('dialog');
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Send reset link' }));
    expect(await within(confirmation).findByRole('alert')).toHaveTextContent('Reset service unavailable.');
    expect(confirmation).toBeInTheDocument();
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Send reset link' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'USERS',
      'send-password-reset',
      {},
      'user-1',
    ));
    expect(saveModuleRecord).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Password reset email sent to owner@example.test.')).toBeInTheDocument();
  });

  it('hides the password reset action from non-Creator Users workspaces', async () => {
    const usersPage: ModulePageData = {
      key: 'USERS',
      title: 'Users',
      description: 'Manage BRED accounts.',
      metrics: [],
      columns: [{ key: 'fullName', label: 'Name' }, { key: 'email', label: 'Email' }],
      fields: [],
      rows: [{ id: 'user-1', values: { fullName: 'Account owner', email: 'owner@example.test' } }],
      canCreate: false,
      canEdit: true,
      canDelete: true,
      primaryActionLabel: 'New user',
      submitLabel: 'Save user',
      createAction: 'save',
    };
    loadModulePage.mockResolvedValueOnce(usersPage);
    render(<ModuleWorkspace module="USERS" />);

    await screen.findByText('Account owner');
    expect(screen.queryByRole('button', { name: 'Send reset' })).not.toBeInTheDocument();
  });

  it('offers retry when the module data request fails', async () => {
    loadModulePage.mockRejectedValueOnce(new Error('Service unavailable.'));
    render(<ModuleWorkspace module="PROJECTS" />);

    expect(await screen.findByText('Service unavailable.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));

    expect(await screen.findByText('North site')).toBeInTheDocument();
    expect(loadModulePage).toHaveBeenCalledTimes(2);
  });

  it('searches Nominatim through the Java API and saves a selected place as a marker', async () => {
    loadModulePage.mockResolvedValue(mapPage);
    searchMapLocations.mockResolvedValue([{
      displayName: 'Quezon City, Metro Manila, Philippines',
      latitude: '14.6760',
      longitude: '121.0437',
      type: 'city',
    }]);
    saveModuleRecord.mockResolvedValue({
      ...mapPage,
      rows: [{ id: 'marker-1', values: { markerName: 'Quezon City, Metro Manila, Philippines' } }],
    });
    render(<ModuleWorkspace module="LIVE_MAP" />);

    await screen.findByText('Live Project Map');
    fireEvent.change(screen.getByRole('textbox', { name: 'Address or place' }), {
      target: { value: 'Quezon City' },
    });
    fireEvent.change(within(screen.getByRole('region', { name: 'Find a project location' }))
      .getByRole('combobox', { name: 'Project' }), {
      target: { value: 'North site' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search places' }));

    expect(await screen.findByText('Quezon City, Metro Manila, Philippines')).toBeInTheDocument();
    expect(searchMapLocations).toHaveBeenCalledWith('Quezon City');
    fireEvent.click(screen.getByRole('button', { name: 'Add marker' }));
    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'LIVE_MAP',
      'save',
      {
        markerName: 'Quezon City, Metro Manila, Philippines',
        latitude: '14.6760',
        longitude: '121.0437',
        projectId: 'project-1',
        status: 'Active',
      },
    ));
    expect(await screen.findAllByText('Quezon City, Metro Manila, Philippines')).toHaveLength(2);
  });

  it('shows the Philippines map when there are no saved locations', async () => {
    loadModulePage.mockResolvedValue(mapPage);
    render(<ModuleWorkspace module="LIVE_MAP" />);

    const map = await screen.findByTitle('OpenStreetMap map centered on the Philippines');
    expect(map).toBeInTheDocument();
    expect(map).toHaveAttribute('src', expect.stringContaining('layer=mapnik'));
    expect(screen.getByText('Map view is ready. Search for a place above to add the first project marker.'))
      .toBeInTheDocument();
  });

  it('lets the user choose marker coordinates directly on a map before saving', async () => {
    loadModulePage.mockResolvedValue({
      ...mapPage,
      fields: [
        { key: 'markerName', label: 'Location name', type: 'text', required: true },
        mapPage.fields[0]!,
        { key: 'latitude', label: 'Latitude', type: 'number', required: true },
        { key: 'longitude', label: 'Longitude', type: 'number', required: true },
        { key: 'status', label: 'Status', type: 'select', value: 'Active', options: [
          { label: 'Active', value: 'Active' },
        ] },
      ],
    });
    const savedPage = {
      ...mapPage,
      rows: [{ id: 'marker-2', values: { markerName: 'North site', latitude: '12.8797000', longitude: '121.7740000' } }],
    };
    saveModuleRecord.mockResolvedValue(savedPage);
    render(<ModuleWorkspace module="LIVE_MAP" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    const dialog = screen.getByRole('dialog', { name: 'Add location' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Location name' }), {
      target: { value: 'North site' },
    });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Project' }), {
      target: { value: 'North site' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose on map' }));
    const map = within(dialog).getByRole('application', { name: /Map picker/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zoom in' }));
    expect(within(dialog).getByRole('spinbutton', { name: 'Latitude' })).toHaveValue(null);
    vi.spyOn(map, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 720, bottom: 320, width: 720, height: 320, toJSON: () => ({}),
    });
    fireEvent.click(map, { clientX: 360, clientY: 160 });
    expect(within(dialog).getByRole('spinbutton', { name: 'Latitude' })).toHaveValue(12.8797);
    expect(within(dialog).getByRole('spinbutton', { name: 'Longitude' })).toHaveValue(121.774);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save location' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'LIVE_MAP',
      'save',
      {
        markerName: 'North site',
        projectId: 'project-1',
        latitude: '12.8797000',
        longitude: '121.7740000',
        status: 'Active',
      },
      undefined,
    ));
    await waitFor(() => expect(loadMapTile).toHaveBeenCalledWith(6, expect.any(Number), expect.any(Number), expect.any(AbortSignal)));
  });

  it('does not interpret missing map coordinates as zero', async () => {
    loadModulePage.mockResolvedValue({
      ...mapPage,
      rows: [{ id: 'marker-1', values: { markerName: 'Unlocated project', latitude: '', longitude: null } }],
    });
    render(<ModuleWorkspace module="LIVE_MAP" />);

    const map = await screen.findByTitle('OpenStreetMap map centered on the Philippines');
    expect(map.getAttribute('src')).not.toContain('marker=0');
    expect(screen.getByText('The selected marker has no valid coordinates. The map is centered on the Philippines.'))
      .toBeInTheDocument();
  });

  it('filters receipts, keeps Net Payable aligned, and opens receipt details', async () => {
    loadModulePage.mockResolvedValueOnce(receiptPage);
    render(<ModuleWorkspace module="RECEIPTS" />);

    const table = await screen.findByRole('table');
    const netPayableHeader = within(table).getByRole('columnheader', { name: 'Net Payable' });
    expect(netPayableHeader).toHaveClass('is-numeric');
    expect(within(table).getByRole('columnheader', { name: 'Payment status' })).toHaveClass('receipt-payment-status-column');
    expect(within(table).getByRole('columnheader', { name: 'Remaining balance' })).toHaveClass('receipt-remaining-balance-column');
    expect(within(table).getAllByRole('columnheader')[6]).toHaveTextContent('Category');
    expect(netPayableHeader).toBe(within(table).getAllByRole('columnheader')[7]);
    expect(within(table).getAllByRole('row')[1]?.querySelectorAll('td')[7]).toHaveClass('is-numeric');
    expect(await screen.findByRole('button', { name: 'View receipt R-100' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View receipt R-200' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Receipt date from'), {
      target: { value: '2026-03-01' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by supplier' }), {
      target: { value: 'North Supply' },
    });

    expect(screen.getByRole('button', { name: 'View receipt R-100' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View receipt R-200' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View receipt R-100' }));
    expect(screen.getByRole('heading', { name: 'R-100' })).toBeInTheDocument();
    expect(screen.getByText('Cement')).toBeInTheDocument();
    expect(screen.getByText('scan.pdf')).toBeInTheDocument();
  });

  it('shows only invoice documents in the Invoices register view', async () => {
    const invoiceRow = {
      id: 'invoice-1',
      values: {
        receiptNo: 'INV-001',
        type: 'Sales Invoice',
        typeValue: 'sales_invoice',
        date: '2026-03-12',
        supplier: 'North Supply',
        netTotal: '₱500.00',
      },
    };
    loadModulePage.mockResolvedValueOnce({ ...receiptPage, rows: [...receiptPage.rows, invoiceRow] });
    render(<ModuleWorkspace module="RECEIPTS" />);

    await screen.findByRole('button', { name: 'View receipt R-100' });
    fireEvent.click(screen.getByRole('tab', { name: 'Invoices' }));

    expect(await screen.findByRole('button', { name: 'View receipt INV-001' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View receipt R-100' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Invoice register' })).toBeInTheDocument();
  });

  it('deletes a receipt from its detail panel without an actions column', async () => {
    loadModulePage.mockResolvedValueOnce(receiptPage);
    saveModuleRecord.mockResolvedValueOnce(receiptPage);
    render(<ModuleWorkspace module="RECEIPTS" />);

    await screen.findByRole('button', { name: 'View receipt R-100' });
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View receipt R-100' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete receipt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'RECEIPTS',
      'delete',
      {},
      'receipt-1',
    ));
  });

  it('formats receipt balances and report spending in financial summaries', async () => {
    const rawReceiptPage: ModulePageData = {
      ...receiptPage,
      metrics: [
        { label: 'Total receipts', value: '1' },
        { label: 'Net payables', value: '1000' },
      ],
      rows: [{
        ...receiptPage.rows[0]!,
        values: { ...receiptPage.rows[0]!.values, netTotal: '1000' },
      }],
    };
    loadModulePage.mockResolvedValueOnce(rawReceiptPage);
    const { unmount } = render(<ModuleWorkspace module="RECEIPTS" />);

    const table = await screen.findByRole('table');
    expect(within(table).getByText('₱1,000.00')).toBeInTheDocument();
    expect(screen.getAllByText('₱1,000.00')).toHaveLength(2);
    expect(screen.getByText('1', { selector: '.stat-value' })).toBeInTheDocument();

    loadModulePage.mockResolvedValueOnce({
      ...reportPage,
      metrics: [
        { label: 'Receipt spend', value: '7233' },
        { label: 'Receipts', value: '3' },
      ],
    });
    unmount();
    render(<ModuleWorkspace module="REPORTS" />);
    expect(await screen.findByText('₱7,233.00')).toBeInTheDocument();
    expect(screen.getByText('3', { selector: '.stat-value' })).toBeInTheDocument();
  });

  it('creates a receipt with editable items, units, EWT, and removable attachments', async () => {
    loadModulePage.mockResolvedValueOnce(receiptCreationPage);
    saveModuleRecord.mockResolvedValueOnce({
      ...receiptCreationPage,
      rows: [...receiptPage.rows, { id: 'receipt-3', values: { classification: 'FUEL' } }],
    });

    render(<ModuleWorkspace module="RECEIPTS" />);

    await screen.findByText('Receipts');
    fireEvent.click(screen.getByRole('button', { name: /New receipt/ }));
    expect(screen.getByRole('dialog', { name: 'New receipt' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Receipt number/), { target: { value: 'OR-300' } });
    fireEvent.focus(screen.getByRole('combobox', { name: 'Supplier' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'North Supply' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), { target: { value: 'materials' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Category' }), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Category' }), { key: 'Enter' });
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('MATERIALS');
    fireEvent.change(screen.getByLabelText('Item 1 description'), { target: { value: 'Cement' } });
    fireEvent.change(screen.getByLabelText('Item 1 quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Item 1 unit'), { target: { value: 'kg' } });
    fireEvent.change(screen.getByLabelText('Item 1 unit price'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    expect(screen.getByLabelText('Item 2 description')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove item 2' }));
    fireEvent.change(screen.getByLabelText('Custom EWT percentage'), { target: { value: '2.5' } });
    expect(screen.getByText('−₱5.00')).toBeInTheDocument();

    const scan = new File(['scan'], 'scan.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Add attachments'), { target: { files: [scan] } });
    expect(screen.getByText('scan.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByText('scan.pdf')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save receipt' }));
    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'RECEIPTS',
      'save',
      expect.objectContaining({
        receiptNo: 'OR-300',
        supplierId: 'supplier-1',
        ewtRate: '2.5',
        classification: 'MATERIALS',
        items: [{ description: 'Cement', quantity: '2', unit: 'kg', unitPrice: '100' }],
        attachments: [],
        existingAttachmentPaths: [],
      }),
      undefined,
    ));
    fireEvent.click(await screen.findByRole('button', { name: /New receipt/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Show category suggestions' }));
    expect(screen.getByRole('option', { name: 'FUEL' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'FUEL' }));
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('FUEL');
  });

  it('offers an explicit offline queue only after an unconfirmed cloud network failure', async () => {
    loadModulePage.mockResolvedValueOnce(receiptCreationPage);
    saveModuleRecord.mockRejectedValueOnce(new DesktopApiError(
      'The Cloud Database could not be reached.',
      503,
      'network_unavailable',
    ));
    render(<ModuleWorkspace module="RECEIPTS" />);

    await screen.findByText('Receipts');
    fireEvent.click(screen.getByRole('button', { name: /New receipt/ }));
    fireEvent.change(screen.getByLabelText(/Receipt number/), { target: { value: 'OR-OFFLINE-1' } });
    fireEvent.focus(screen.getByRole('combobox', { name: 'Supplier' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'North Supply' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), { target: { value: 'materials' } });
    fireEvent.change(screen.getByLabelText('Item 1 description'), { target: { value: 'Cement' } });
    fireEvent.change(screen.getByLabelText('Item 1 unit price'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save receipt' }));

    const offlineButton = await screen.findByRole('button', { name: 'Save receipt offline' });
    fireEvent.click(offlineButton);
    await waitFor(() => expect(enqueueOfflineReceipt).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({
        receiptNo: 'OR-OFFLINE-1',
        retainedAttachments: [],
        expectedVersion: 0,
      }),
    ));
    expect(saveModuleRecord).toHaveBeenCalledTimes(1);
  });

  it('keeps invoice payments out of the offline receipt queue', async () => {
    loadModulePage.mockResolvedValueOnce(receiptCreationPage);
    saveModuleRecord.mockRejectedValueOnce(new DesktopApiError(
      'The Cloud Database could not be reached.',
      503,
      'network_unavailable',
    ));
    render(<ModuleWorkspace module="RECEIPTS" />);

    await screen.findByText('Receipts');
    fireEvent.click(screen.getByRole('button', { name: /New receipt/ }));
    fireEvent.change(screen.getByLabelText(/Receipt number/), { target: { value: 'INV-OFFLINE-1' } });
    fireEvent.focus(screen.getByRole('combobox', { name: 'Document type' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Sales Invoice' }));
    fireEvent.focus(screen.getByRole('combobox', { name: 'Supplier' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'North Supply' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), { target: { value: 'materials' } });
    fireEvent.change(screen.getByLabelText('Item 1 description'), { target: { value: 'Cement' } });
    fireEvent.change(screen.getByLabelText('Item 1 unit price'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Initial amount paid'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save receipt' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Cloud Database');
    expect(screen.queryByRole('button', { name: 'Save receipt offline' })).not.toBeInTheDocument();
    expect(enqueueOfflineReceipt).not.toHaveBeenCalled();
  });

  it('shows conflicts and offers retry for retryable sync failures', async () => {
    loadModulePage.mockResolvedValueOnce(receiptPage);
    loadReceiptSyncStatuses.mockResolvedValueOnce([
      {
        idempotencyKey: 'conflict-key',
        operation: 'update',
        status: 'Conflict',
        syncAttempts: 1,
        retryable: false,
        updatedAt: '2026-12-08T12:00:00Z',
        lastError: 'The receipt changed on the server.',
        receiptId: 'receipt-1',
        serverRecordId: 'receipt-1',
        serverVersion: 3,
      },
      {
        idempotencyKey: 'retry-key',
        operation: 'create',
        status: 'Failed',
        syncAttempts: 2,
        retryable: true,
        updatedAt: '2026-12-08T12:00:00Z',
        lastError: 'The Cloud Database is temporarily unavailable.',
        receiptId: 'receipt-2',
        serverRecordId: null,
        serverVersion: null,
      },
    ]);
    retryOfflineReceipt.mockResolvedValueOnce(undefined);
    render(<ModuleWorkspace module="RECEIPTS" />);

    expect(await screen.findByText(/Conflict detected/)).toBeInTheDocument();
    expect(screen.getByText('Attempts: 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(retryOfflineReceipt).toHaveBeenCalledWith('retry-key'));
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('shows calculated Payment Information when a new document is changed to Sales Invoice', async () => {
    loadModulePage.mockResolvedValueOnce(receiptCreationPage);
    render(<ModuleWorkspace module="RECEIPTS" />);

    await screen.findByText('Receipts');
    fireEvent.click(screen.getByRole('button', { name: /New receipt/ }));
    expect(screen.queryByRole('region', { name: 'Payment Information' })).not.toBeInTheDocument();

    const typeSelect = screen.getByRole('combobox', { name: 'Document type' });
    fireEvent.focus(typeSelect);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Sales Invoice' }));

    const paymentInformation = screen.getByRole('region', { name: 'Payment Information' });
    expect(within(paymentInformation).getByText('Unpaid')).toBeInTheDocument();
    expect(within(paymentInformation).getByText('Net Payable')).toBeInTheDocument();
    expect(within(paymentInformation).getByText('Total Paid')).toBeInTheDocument();
    expect(within(paymentInformation).getByText('Remaining Balance')).toBeInTheDocument();
    expect(within(paymentInformation).getByText('Total Paid').parentElement).toHaveTextContent('₱0.00');
    expect(within(paymentInformation).getByText('Remaining Balance').parentElement).toHaveTextContent('₱0.00');
    expect(within(paymentInformation).getByText(/Any amount paid is saved as an actual payment record/)).toBeInTheDocument();
  });

  it('saves an entered initial invoice payment as a payment transaction', async () => {
    const savedInvoicePage = {
      ...receiptCreationPage,
      rows: [{
        id: 'invoice-new',
        values: {
          receiptNo: 'INV-300',
          supplierId: 'supplier-1',
          typeValue: 'sales_invoice',
        },
      }],
    };
    saveModuleRecord.mockReset()
      .mockResolvedValueOnce(savedInvoicePage)
      .mockResolvedValueOnce(receiptPage);
    loadModulePage.mockResolvedValueOnce(receiptCreationPage);
    render(<ModuleWorkspace module="RECEIPTS" />);

    await screen.findByText('Receipts');
    fireEvent.click(screen.getByRole('button', { name: /New receipt/ }));
    fireEvent.change(screen.getByLabelText(/Receipt number/), { target: { value: 'INV-300' } });
    const typeSelect = screen.getByRole('combobox', { name: 'Document type' });
    fireEvent.focus(typeSelect);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Sales Invoice' }));
    fireEvent.focus(screen.getByRole('combobox', { name: 'Supplier' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'North Supply' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), { target: { value: 'SERVICES' } });
    fireEvent.change(screen.getByLabelText('Item 1 description'), { target: { value: 'Consulting' } });
    fireEvent.change(screen.getByLabelText('Item 1 unit price'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Initial amount paid'), { target: { value: '25' } });
    const paymentInformation = screen.getByRole('region', { name: 'Payment Information' });
    expect(within(paymentInformation).getByText('Partially Paid')).toBeInTheDocument();
    expect(within(paymentInformation).getByText('Total Paid').parentElement).toHaveTextContent('₱25.00');
    expect(within(paymentInformation).getByText('Remaining Balance').parentElement).toHaveTextContent('₱75.00');
    const initialMethodSelect = screen.getByRole('combobox', { name: 'Initial payment method' });
    fireEvent.focus(initialMethodSelect);
    const initialMethodControl = initialMethodSelect.parentElement;
    if (!initialMethodControl) throw new Error('The initial payment method selector is unavailable.');
    fireEvent.click(within(initialMethodControl).getByRole('option', { name: 'Other' }));
    fireEvent.change(screen.getByLabelText('Initial other payment method'), { target: { value: 'Mobile wallet' } });
    fireEvent.change(screen.getByLabelText('Initial payment date'), { target: { value: '2026-12-03' } });
    fireEvent.change(screen.getByLabelText('Initial payment reference'), { target: { value: 'INIT-25' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save receipt' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledTimes(2));
    expect(saveModuleRecord).toHaveBeenNthCalledWith(1, 'RECEIPTS', 'save',
      expect.objectContaining({ receiptNo: 'INV-300', type: 'sales_invoice' }), undefined);
    expect(saveModuleRecord).toHaveBeenNthCalledWith(2, 'RECEIPTS', 'invoice-payment-record',
      expect.objectContaining({
        amount: '25.00',
        paymentMethod: 'Other',
        otherMethod: 'Mobile wallet',
        paymentDate: '2026-12-03',
        reference: 'INIT-25',
        requestKey: expect.any(String),
      }), 'invoice-new');
  });

  it('edits receipt items and removes saved attachments', async () => {
    const baseReceipt = receiptPage.rows.find((row) => row.id === 'receipt-1');
    if (!baseReceipt) throw new Error('Expected the receipt fixture to include receipt-1.');
    const editablePage = {
      ...receiptCreationPage,
      rows: [{
        ...baseReceipt,
        values: {
          ...baseReceipt.values,
          typeValue: 'official_receipt',
          supplierId: 'supplier-1',
          projectId: 'project-1',
          classification: 'UNCLASSIFIED',
          paymentMethod: 'Cash',
          notes: 'Initial note',
          discountValue: '0',
          vatValue: '0',
          additionalChargesValue: '0',
          ewtRate: '2',
        },
      }],
      canEdit: true,
    };
    loadModulePage.mockResolvedValueOnce(editablePage);
    saveModuleRecord.mockResolvedValueOnce(receiptPage);
    render(<ModuleWorkspace module="RECEIPTS" />);

    await screen.findByRole('button', { name: 'View receipt R-100' });
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View receipt R-100' }));
    expect(screen.getByRole('button', { name: 'Delete receipt' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit receipt' }));
    expect(screen.getByRole('heading', { name: 'Edit receipt' })).toBeInTheDocument();
    expect(screen.getByLabelText('Item 1 unit price')).toHaveValue(500);
    fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), { target: { value: 'materials' } });
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveValue('MATERIALS');
    fireEvent.change(screen.getByLabelText('Item 1 unit price'), { target: { value: '600' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'RECEIPTS',
      'save',
      expect.objectContaining({
        receiptNo: 'R-100',
        classification: 'MATERIALS',
        items: [{ description: 'Cement', quantity: '2', unit: 'kg', unitPrice: '600' }],
        attachments: [],
        existingAttachmentPaths: [],
      }),
      'receipt-1',
    ));
  });

  it('limits expense classification totals and net payable metrics to the selected project', async () => {
    loadModulePage.mockResolvedValueOnce(receiptPage);
    render(<ModuleWorkspace module="RECEIPTS" />);

    expect(await screen.findByText('Expenses by category')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by project' }), {
      target: { value: 'North site' },
    });

    expect(screen.getByText('Filtered project: North site · Based on the visible receipts')).toBeInTheDocument();
    expect(screen.getByText('₱900.00 total expenses')).toBeInTheDocument();
    expect(screen.getByText('₱900.00 · 100.0%')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View receipt R-200' })).not.toBeInTheDocument();
    expect(screen.getByText('₱100.00')).toBeInTheDocument();
  });

  it('auto-formats the requested Philippine TIN layout in the new supplier form', async () => {
    loadModulePage.mockResolvedValueOnce(receiptCreationPage);
    render(<ModuleWorkspace module="RECEIPTS" />);

    await screen.findByText('Receipts');
    fireEvent.click(screen.getByRole('button', { name: /New receipt/ }));
    fireEvent.click(screen.getByRole('button', { name: /New supplier/ }));
    fireEvent.change(screen.getByLabelText(/TIN/), { target: { value: '123456789123456' } });

    expect(screen.getByLabelText(/TIN/)).toHaveValue('123-456-789-123456');
  });

  it('filters construction records by their Java workspace area', async () => {
    loadModulePage.mockResolvedValueOnce(constructionPage);
    render(<ModuleWorkspace module="CONSTRUCTION" />);

    expect(await screen.findByText('Foundation')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Project payables/ }));

    expect(screen.getByText('Concrete invoice')).toBeInTheDocument();
    expect(screen.queryByText('Foundation')).not.toBeInTheDocument();
  });

  it('switches report groupings without changing the source report records', async () => {
    loadModulePage.mockResolvedValueOnce(reportPage);
    render(<ModuleWorkspace module="REPORTS" />);

    expect(await screen.findAllByText('North site')).not.toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'By supplier' }));

    expect(screen.getAllByText('North Supply')).not.toHaveLength(0);
    expect(screen.queryByText('North site')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
  });

  it('saves the selected theme preset and light or dark mode from Settings', async () => {
    loadModulePage.mockResolvedValueOnce(settingsPage);
    saveModuleRecord.mockResolvedValue(settingsPage);
    render(<ModuleWorkspace module="SETTINGS" />);

    expect(await screen.findByText('Installed version')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'clarkhilario.bread@gmail.com' })).toHaveAttribute(
      'href',
      'mailto:clarkhilario.bread@gmail.com',
    );
    expect(screen.queryByRole('option', { name: 'Modern Glass' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Midnight Blue' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Clean Light' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Graphite' })).not.toBeInTheDocument();
    fireEvent.focus(screen.getByRole('combobox', { name: 'Theme preset' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Default' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Dark mode' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save appearance' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'SETTINGS',
      'save',
      {
        appearance: 'DEFAULT',
        dark: true,
        newPassword: '',
        confirmPassword: '',
      },
    ));
    expect(await screen.findByText('Your preferences were saved.')).toBeInTheDocument();
  });

  it('submits a bug report and shows Creator-only submitted reports', async () => {
    loadModulePage.mockResolvedValueOnce(settingsPage);
    saveModuleRecord.mockResolvedValue({
      ...settingsPage,
      rows: [{
        id: 'report-1',
        values: {
          title: 'Settings issue',
          company: 'Northstar',
          reporter: 'Clark Hilario',
          email: 'creator@example.test',
          description: 'The theme did not save.',
          createdAt: '2026-11-28T00:00:00Z',
        },
      }],
    });
    render(<ModuleWorkspace module="SETTINGS" />);

    await screen.findByRole('heading', { name: 'Report a problem' });
    fireEvent.change(screen.getByLabelText('Report title'), {
      target: { value: 'Settings issue' },
    });
    fireEvent.change(screen.getByLabelText('What happened?'), {
      target: { value: 'The theme did not save.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit bug report' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'SETTINGS',
      'report',
      { title: 'Settings issue', description: 'The theme did not save.' },
    ));
    expect(await screen.findByText('Your report was sent to the BRED Creator.')).toBeInTheDocument();
    expect(screen.getByText('Submitted reports')).toBeInTheDocument();
    expect(screen.getByText('The theme did not save.')).toBeInTheDocument();
  });

  it('lets the Creator publish a validated application version', async () => {
    loadModulePage.mockResolvedValueOnce(settingsPage);
    saveModuleRecord.mockResolvedValue(settingsPage);
    render(<ModuleWorkspace module="SETTINGS" />);

    expect(await screen.findByRole('heading', { name: 'Application version' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Publish version'), {
      target: { value: '1.4.0' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish version' }));

    await waitFor(() => expect(saveModuleRecord).toHaveBeenCalledWith(
      'SETTINGS',
      'publish-release',
      { version: '1.4.0' },
    ));
    expect(await screen.findByText('Version 1.4.0 was published.')).toBeInTheDocument();
  });
});
