export interface CustomerDirectoryItem {
  id: string
  customer_name: string
  phone: string | null
  customer_since: string
  bill_count: number
  total_purchased_amount?: number
  total_profit?: number
  is_walk_in?: boolean
}

export interface CustomerDirectoryResponse {
  items: CustomerDirectoryItem[]
  total_count: number
  limit: number
  offset: number
}

export interface CustomerBill {
  id: string
  sale_number: string
  customer_name: string
  sale_date: string
  created_at?: string | null
  sale_status: string
  payment_status: string
  total_amount: number
  paid_amount: number
  gross_profit?: number | null
}

export interface CustomerBillsResponse {
  items: CustomerBill[]
  total_count: number
  limit: number
  offset: number
}
