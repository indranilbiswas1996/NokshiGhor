import apiClient from './client'

export type InventoryStatus = 'in_stock' | 'low_stock' | 'out_of_stock'

export interface InventoryItem {
  product_id: string
  branch_id: string
  branch_name: string
  product_name: string
  primary_image_url: string | null
  is_active: boolean
  sku: string | null
  barcode: string | null
  unit_name: string
  unit_symbol: string
  decimal_places: number
  available_quantity: number
  min_stock_level: number
  purchase_price: number
  estimated_purchase_value: number
  input_tax_recoverable_quantity: number
  input_tax_non_recoverable_quantity: number
  unclassified_quantity: number
  input_tax_recoverable_value: number
  input_tax_non_recoverable_value: number
  input_tax_recoverable_tax_amount: number
  stock_status: InventoryStatus
}

export interface InventorySummary {
  tracked_product_count: number
  inventory_row_count: number
  in_stock_count: number
  low_stock_count: number
  out_of_stock_count: number
  estimated_purchase_value: number
}

export interface InventoryListResponse {
  items: InventoryItem[]
  summary: InventorySummary
}

export interface ProductStockTransaction {
  transaction_id: string
  movement_type: 'purchase_in' | 'sale_out' | 'opening_in'
  movement_at: string
  branch_id: string
  branch_name: string
  quantity: number | string
  unit_decimal_places: number
  unit_symbol: string
  unit_cost: number | string
  total_cost: number | string
  available_quantity: number | string | null
  input_tax_recoverable_amount: number | string | null
  input_tax_non_recoverable_amount: number | string | null
  sources: ProductStockTransactionSource[]
  profit: number | string | null
}

export interface ProductStockTransactionSource {
  transaction_id: string
  movement_type: string
  movement_at: string
  quantity: number | string
  unit_decimal_places: number
  unit_symbol: string
}

export interface ProductStockTransactionsResponse {
  transactions: ProductStockTransaction[]
}

export const inventoryApi = {
  async getInventory(branchId?: string | null): Promise<InventoryListResponse> {
    const response = await apiClient.get<InventoryListResponse>('/inventory', {
      params: branchId ? { branch_id: branchId } : undefined,
    })
    return response.data
  },
  async getProductStockTransactions(productId: string): Promise<ProductStockTransactionsResponse> {
    const response = await apiClient.get<ProductStockTransactionsResponse>(
      `/inventory/products/${productId}/transactions`,
    )
    return response.data
  },
}
