
export interface SaleItemCreate {
  product_id: string
  warehouse_id?: string | null
  quantity: number
  unit_price?: number | null
  discount_amount?: number
}

export interface SaleCreateRequest {
  branch_id?: string | null
  customer_id?: string | null
  warehouse_id?: string | null
  walk_in_customer_name?: string | null
  walk_in_customer_phone?: string | null
  sale_date?: string
  due_date?: string | null
  discount_amount?: number
  shipping_charge?: number
  other_charges?: number
  show_selling_price_with_tax?: boolean
  notes?: string | null
  items: SaleItemCreate[]
}

export interface SaleCheckoutRequest extends SaleCreateRequest {
  payment_method_id?: string | null
  payment_amount: number | null
  transaction_reference?: string | null
}

export interface SaleItem {
  id: string
  product_id: string
  product_name_snapshot: string
  sku_snapshot: string | null
  track_inventory_snapshot: boolean
  quantity: number
  unit_id: string
  unit_price: number
  cost_price_snapshot?: number
  fifo_allocations?: Array<{
    quantity: number
    unit_cost: number
    total_cost: number
  }>
  discount_amount: number
  tax_rate: number
  tax_amount: number
  line_total: number
}

export interface Sale {
  id: string
  sale_number: string
  sale_date: string
  due_date: string | null
  sale_status: string
  payment_status: string
  subtotal: number
  discount_amount: number
  tax_amount: number
  shipping_charge: number
  other_charges: number
  round_off: number
  total_amount: number
  paid_amount: number
  customer_name_snapshot: string
  customer_phone_snapshot: string | null
  customer_gstin_snapshot: string | null
  shop_name_snapshot: string
  shop_address_snapshot?: string | null
  shop_gstin_snapshot?: string | null
  notes?: string | null
  items: SaleItem[]
}
export interface SaleListItem {
  id: string
  sale_number: string
  sale_date: string
  due_date: string | null
  sale_status: string
  payment_status: string
  subtotal: number
  discount_amount: number
  tax_amount: number
  shipping_charge: number
  other_charges: number
  round_off: number
  total_amount: number
  paid_amount: number
  customer_name_snapshot: string
  customer_phone_snapshot: string | null
  shop_name_snapshot: string
  created_at: string
  gross_profit?: number | null
}

export interface SaleListResponse {
  items: SaleListItem[]
  total_count: number
  limit: number
  offset: number
}

export interface SaleDraftResponse {
  message: string
  sale_id: string
  sale_status: string
}

export interface SalesProduct {
  id: string
  product_name: string
  catalog_category_id?: string | null
  category_name?: string | null
  primary_image_url?: string | null
  sku: string | null
  barcode: string | null
  manufacturer_qr: string | null
  unit_id: string
  unit_name: string
  unit_symbol: string
  decimal_places: number
  selling_price: number
  tax_rate: number
  track_inventory: boolean
}

export interface SalesCustomer {
  id: string
  customer_name: string
  phone: string | null
  customer_type: 'individual' | 'business'
  gstin: string | null
  credit_limit: number
  credit_days: number
}

export interface SalesPaymentMethod {
  id: string
  method_code: string
  method_name: string
}

export interface SalesWarehouse {
  id: string
  warehouse_name: string
  warehouse_code: string
  is_default: boolean
  branch_id: string
}

export interface SalesWarehouseStock {
  product_id: string
  warehouse_id: string
  warehouse_name: string
  warehouse_code: string | null
  branch_id: string
  branch_name: string
  available_quantity: number | string
}