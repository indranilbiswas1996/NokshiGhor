import apiClient from './client'

export interface PurchaseSupplier {
  id: string
  supplier_name: string
  phone: string | null
  gstin: string | null
  payment_terms_days: number
}

export interface PurchaseWarehouse {
  id: string
  warehouse_name: string
  warehouse_code: string | null
  branch_id: string
  branch_name: string
}

export interface PurchaseProduct {
  id: string
  product_name: string
  sku: string | null
  unit_id: string
  unit_name: string
  unit_symbol: string
  decimal_places: number
  purchase_price: number
  tax_rate: number
}

export interface PurchaseReferences {
  suppliers: PurchaseSupplier[]
  warehouses: PurchaseWarehouse[]
  products: PurchaseProduct[]
}

export interface PurchaseItemInput {
  product_id: string
  expiry_date: string | null
  quantity: number
  unit_cost: number
  discount_amount: number
  tax_rate: number | null
}

export interface PurchaseDraftInput {
  branch_id: string | null
  supplier_id: string
  warehouse_id: string
  supplier_invoice_number: string | null
  purchase_date: string
  due_date: string | null
  transport_charge: number
  other_charges: number
  notes: string | null
  items: PurchaseItemInput[]
}

export interface PurchaseItem {
  id: string
  product_id: string
  product_name: string
  sku: string | null
  expiry_date: string | null
  quantity: number
  unit_id: string
  unit_cost: number
  discount_amount: number
  tax_rate: number
  tax_amount: number
  line_total: number
}

export interface Purchase {
  id: string
  purchase_number: string
  supplier_id: string
  supplier_name: string
  supplier_invoice_number: string | null
  purchase_date: string
  due_date: string | null
  purchase_status: string
  payment_status: string
  input_tax_recoverable_snapshot: boolean | null
  warehouse_id: string
  warehouse_name: string
  branch_id: string
  branch_name: string
  subtotal: number
  discount_amount: number
  tax_amount: number
  transport_charge: number
  other_charges: number
  total_amount: number
  notes: string | null
  created_at: string
  items: PurchaseItem[]
}

export interface PurchaseListResponse {
  purchases: Purchase[]
}

export interface PurchaseSupplierInput {
  supplier_name: string
  phone: string | null
  gstin: string | null
  payment_terms_days: number
}

export type PurchaseSupplierUpdateInput = PurchaseSupplierInput

export interface PurchaseDraftResponse {
  message: string
  purchase_id: string
  purchase_status: string
}

export const purchasesApi = {
  async getReferences(branchId?: string | null): Promise<PurchaseReferences> {
    const response = await apiClient.get<PurchaseReferences>(
      '/purchases/references',
      { params: branchId ? { branch_id: branchId } : undefined },
    )
    return response.data
  },

  async getPurchases(
    branchId?: string | null,
    limit = 100,
    offset = 0,
  ): Promise<PurchaseListResponse> {
    const response = await apiClient.get<PurchaseListResponse>('/purchases', {
      params: {
        ...(branchId ? { branch_id: branchId } : {}),
        limit,
        offset,
      },
    })
    return response.data
  },

  async createSupplier(payload: PurchaseSupplierInput): Promise<PurchaseSupplier> {
    const response = await apiClient.post<PurchaseSupplier>(
      '/purchases/suppliers',
      payload,
    )
    return response.data
  },

  async updateSupplier(
    supplierId: string,
    payload: PurchaseSupplierUpdateInput,
  ): Promise<PurchaseSupplier> {
    const response = await apiClient.patch<PurchaseSupplier>(
      `/purchases/suppliers/${supplierId}`,
      payload,
    )
    return response.data
  },

  async createDraft(payload: PurchaseDraftInput): Promise<PurchaseDraftResponse> {
    const response = await apiClient.post<PurchaseDraftResponse>(
      '/purchases/drafts',
      payload,
    )
    return response.data
  },

  async updateDraft(
    purchaseId: string,
    payload: PurchaseDraftInput,
  ): Promise<PurchaseDraftResponse> {
    const response = await apiClient.put<PurchaseDraftResponse>(
      `/purchases/${purchaseId}/draft`,
      payload,
    )
    return response.data
  },

  async postPurchase(
    purchaseId: string,
    branchId?: string | null,
  ): Promise<{ success: boolean; message: string; purchase_id: string }> {
    const response = await apiClient.post<{
      success: boolean
      message: string
      purchase_id: string
    }>(`/purchases/${purchaseId}/post`, undefined, {
      params: branchId ? { branch_id: branchId } : undefined,
    })
    return response.data
  },
}
