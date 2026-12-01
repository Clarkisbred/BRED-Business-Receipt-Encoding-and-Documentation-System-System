export type AppRole = 'creator' | 'admin' | 'encoder';

export interface ProfileRow extends Record<string, unknown> {
  id: string;
  full_name: string;
  email: string;
  role: AppRole;
  company_id: string;
  account_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  is_active: boolean;
}

export interface CompanyRow extends Record<string, unknown> {
  id: string;
  name: string;
}

export interface SupplierRow extends Record<string, unknown> {
  id: string;
  business_name: string;
  tin: string;
  address: string;
  contact_number: string;
  tax_classification: 'VAT_REGISTERED' | 'NON_VAT' | 'VAT_EXEMPT' | 'UNCLASSIFIED';
  company_id: string;
}

export interface ProjectRow extends Record<string, unknown> {
  id: string;
  name: string;
  code: string;
  fund_source: string;
  company_id: string;
  status: string;
  client_name: string;
  contract_amount: number;
  revised_contract_amount: number;
  start_date: string | null;
  original_completion_date: string | null;
  revised_completion_date: string | null;
  latitude: number | null;
  longitude: number | null;
  description: string;
}

export interface ProjectMapMarkerRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  project_id: string;
  marker_name: string;
  latitude: number;
  longitude: number;
  marker_type: 'Site' | 'Office' | 'Camp' | 'Storage' | 'Checkpoint' | 'Milestone' | 'Hazard';
  status: 'Active' | 'Delayed' | 'At Risk' | 'Stopped' | 'Completed' | 'Archived';
  description: string | null;
  last_seen_at: string | null;
  created_at: string;
}

export interface ProjectRiskRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  project_id: string;
  risk_reference: string;
  title: string;
  category: string;
  description: string | null;
  probability: number;
  impact: number;
  score: number;
  level: 'Low' | 'Medium' | 'High' | 'Critical';
  owner: string | null;
  target_date: string | null;
  status: 'Open' | 'Monitoring' | 'Mitigating' | 'Escalated' | 'Closed' | 'Accepted';
  residual_probability: number | null;
  residual_impact: number | null;
  residual_score: number | null;
  mitigation: string | null;
  contingency: string | null;
  created_at: string;
}

export interface ProjectBillingAgingRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  project_id: string;
  billing_number: string;
  submitted_date: string | null;
  due_date: string | null;
  status: string;
  gross_amount: number;
  net_amount: number;
  collected_amount: number;
  outstanding_amount: number;
}

export interface ProjectBillingWithholdingRow extends Record<string, unknown> {
  id: string;
  total_withholding: number;
  withholding_remitted: number;
  withholding_remaining: number;
  withholding_status: string;
}

export interface ProjectBillingWithholdingRemittanceRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  billing_id: string;
  remittance_date: string;
  amount: number;
  payment_reference: string | null;
  proof_document_path: string | null;
  created_at: string;
}

export interface RoyaltyRecordRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  client_name: string;
  billing_date: string;
  billing_amount: number;
  vat_treatment: string;
  vat_rate: number;
  vat_amount: number;
  gross_billing_amount: number;
  royalty_rate: number;
  royalty_amount: number;
  withholding_rate: number;
  withholding_amount: number;
  total_deductions: number;
  initial_net_amount: number;
  returned_amount: number;
  outstanding_return: number;
  final_net_amount: number;
  status: 'pending' | 'completed';
  remarks: string;
  created_at: string;
}

export interface RoyaltyReturnRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  record_id: string;
  amount: number;
  return_date: string;
  reference: string;
  remarks: string;
  created_at: string;
}

export interface RoyaltyCompanySettingsRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  default_vat_rate: number | null;
  default_royalty_rate: number;
  default_royalty_basis: string;
  default_withholding_rate: number;
  default_withholding_basis: string;
  default_additional_withholding_rate: number | null;
  default_additional_withholding_basis: string;
  default_ewt_rate: number | null;
  default_ewt_basis: string;
  default_retention_rate: number | null;
  default_retention_basis: string;
  deduction_confirmation_threshold: number;
}

export interface ProjectBillingCollectionRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  billing_id: string;
  collection_date: string;
  amount: number;
  payment_method: string | null;
  reference_number: string | null;
  bank_reference: string | null;
  supporting_document_path: string | null;
  remarks: string | null;
  created_at: string;
}

export interface ProjectPaymentRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  payment_date: string;
  amount: number;
  approved: boolean;
}

export interface ProjectBillingRefundRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  billing_id: string;
  refund_date: string;
  amount: number;
  reference_number: string | null;
  reason: string;
  created_at: string;
}

export interface ProjectBillingCreatePayload extends Record<string, unknown> {
  project_id: string;
  contract_id: string | null;
  billing_date: string;
  period_start: string | null;
  period_end: string | null;
  due_date: string | null;
  billing_type: 'Progress' | 'Mobilization' | 'Final' | 'Other';
  billing_mode: 'period' | 'cumulative';
  description: string;
  gross_amount: number;
  withholding_vat_rate: number;
  withholding_income_tax_rate: number;
  adjustments: Record<string, unknown>[];
  lines: Record<string, unknown>[];
  idempotency_key: string;
}

export interface ProjectBillingAdjustmentRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  billing_id: string;
  adjustment_type: string;
  amount: number;
  approval_status: string;
  approval_note?: string | null;
}

export interface ProjectBillingRetentionReleaseRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  project_id: string;
  amount: number;
}

export interface RetentionLedgerRow extends Record<string, unknown> {
  id: string;
  company_id: string;
  project_id: string;
  held_amount: number;
  released_amount: number;
}

export interface MessageContactRow extends Record<string, unknown> {
  id: string;
  full_name: string;
  role: AppRole;
  company_name: string;
}

export interface CustomMessageRow extends Record<string, unknown> {
  id: string;
  sender_id: string | null;
  recipient_id: string | null;
  company_id: string | null;
  body: string;
  sent_at: string;
  is_urgent: boolean;
  is_broadcast: boolean;
  sender_name: string;
  recipient_name: string;
}

export interface ActivityLogRow extends Record<string, unknown> {
  id: number;
  at: string;
  user_id: string | null;
  user_name: string | null;
  action: string;
  detail: string;
  company_id: string | null;
}

export interface CreatorMessageHistoryRow extends Record<string, unknown> {
  id: string;
  sender_id: string | null;
  recipient_id: string | null;
  sender_name: string;
  recipient_name: string;
  body: string;
  sent_at: string;
  is_broadcast: boolean;
  company_id: string | null;
  is_urgent: boolean;
}

export interface ReceiptItemRow extends Record<string, unknown> {
  id: string;
  receipt_id: string;
  line_no: number;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
}

export interface ReceiptAttachmentRow extends Record<string, unknown> {
  id: string;
  receipt_id: string;
  file_name: string;
  storage_path: string;
}

export interface ReceiptRow extends Record<string, unknown> {
  id: string;
  receipt_no: string;
  receipt_date: string;
  receipt_type: string;
  supplier_id: string;
  project_id: string | null;
  discount: number;
  vat: number;
  additional_charges: number;
  notes: string;
  payment_method: 'Cash' | 'Card' | 'E-wallet';
  ewt_rate: number;
  classification: string;
  company_id: string;
}

export interface ReceiptPayload {
  id?: string;
  receipt_no: string;
  receipt_date: string;
  receipt_type: string;
  supplier_id: string;
  project_id: string | null;
  discount: number;
  vat: number;
  additional_charges: number;
  notes: string;
  payment_method: 'Cash' | 'Card' | 'E-wallet';
  ewt_rate: number;
  classification: string;
  items: {
    description: string;
    quantity: number;
    unit: string;
    unit_price: number;
  }[];
  attachments: { file_name: string; storage_path: string }[];
}

type Table<Row extends Record<string, unknown>> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

type View<Row extends Record<string, unknown>> = {
  Row: Row;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      profiles: Table<ProfileRow>;
      companies: Table<CompanyRow>;
      suppliers: Table<SupplierRow>;
      projects: Table<ProjectRow>;
      project_map_markers: Table<ProjectMapMarkerRow>;
      project_risks: Table<ProjectRiskRow>;
      project_billing_adjustments: Table<ProjectBillingAdjustmentRow>;
      project_billings: Table<ProjectBillingWithholdingRow>;
      project_billing_collections: Table<ProjectBillingCollectionRow>;
      project_payments: Table<ProjectPaymentRow>;
      project_billing_refunds: Table<ProjectBillingRefundRow>;
      project_billing_withholding_remittances: Table<ProjectBillingWithholdingRemittanceRow>;
      royalty_records: Table<RoyaltyRecordRow>;
      royalty_returns: Table<RoyaltyReturnRow>;
      royalty_company_settings: Table<RoyaltyCompanySettingsRow>;
      project_billing_retention_releases: Table<ProjectBillingRetentionReleaseRow>;
      retention_ledger: Table<RetentionLedgerRow>;
      custom_messages: Table<CustomMessageRow>;
      activity_log: Table<ActivityLogRow>;
      receipts: Table<ReceiptRow>;
      receipt_items: Table<ReceiptItemRow>;
      receipt_attachments: Table<ReceiptAttachmentRow>;
    };
    Views: {
      project_billing_aging: View<ProjectBillingAgingRow>;
    };
    Functions: {
      save_receipt: { Args: { p: ReceiptPayload }; Returns: string };
      create_project_billing: {
        Args: { p_payload: ProjectBillingCreatePayload };
        Returns: { id: string; billing_number: string };
      };
      decide_project_billing: {
        Args: { p_billing_id: string; p_approve: boolean; p_note: string | null };
        Returns: Record<string, unknown>;
      };
      decide_project_billing_adjustment: {
        Args: { p_adjustment_id: string; p_approve: boolean; p_note: string | null };
        Returns: Record<string, unknown>;
      };
      record_project_billing_payment: {
        Args: {
          p_billing_id: string;
          p_amount: number;
          p_payment_date: string | null;
          p_payment_method: string | null;
          p_reference_number: string | null;
          p_bank_reference: string | null;
          p_supporting_document_path: string | null;
          p_remarks: string | null;
          p_idempotency_key: string;
        };
        Returns: Record<string, unknown>;
      };
      refund_project_billing_payment: {
        Args: {
          p_billing_id: string;
          p_amount: number;
          p_refund_date: string | null;
          p_reference_number: string | null;
          p_reason: string;
          p_idempotency_key: string;
        };
        Returns: Record<string, unknown>;
      };
      record_project_billing_withholding_remittance: {
        Args: {
          p_billing_id: string;
          p_amount: number;
          p_remittance_date: string | null;
          p_payment_reference: string | null;
          p_proof_document_path: string | null;
          p_idempotency_key: string;
        };
        Returns: Record<string, unknown>;
      };
      save_royalty_record: {
        Args: { p_id: string | null; p_payload: Record<string, unknown> };
        Returns: Record<string, unknown>;
      };
      save_royalty_company_settings: {
        Args: { p_settings: Record<string, unknown> };
        Returns: Record<string, unknown>;
      };
      record_royalty_return: {
        Args: { p_record_id: string; p_payload: Record<string, unknown> };
        Returns: Record<string, unknown>;
      };
      delete_receipt: { Args: { p_id: string }; Returns: string[] };
      admin_update_profile: {
        Args: { p_id: string; p_full_name: string; p_role: AppRole; p_active: boolean };
        Returns: undefined;
      };
      message_contacts: { Args: Record<string, never>; Returns: MessageContactRow[] };
      creator_message_history: { Args: Record<string, never>; Returns: CreatorMessageHistoryRow[] };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: AppRole;
  companyId: string;
  companyName: string;
}
