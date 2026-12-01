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

export interface Database {
  public: {
    Tables: {
      profiles: Table<ProfileRow>;
      companies: Table<CompanyRow>;
      suppliers: Table<SupplierRow>;
      projects: Table<ProjectRow>;
      receipts: Table<ReceiptRow>;
      receipt_items: Table<ReceiptItemRow>;
    };
    Views: Record<string, never>;
    Functions: {
      save_receipt: { Args: { p: ReceiptPayload }; Returns: string };
      delete_receipt: { Args: { p_id: string }; Returns: string[] };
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
