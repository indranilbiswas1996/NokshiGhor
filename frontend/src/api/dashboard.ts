import apiClient from './client'
import type { DashboardDateRange } from '../utils/dashboardDate'

export interface DashboardSummary {
  sales_total: number
  purchases_total: number
  stock_value: number
  gross_profit: number | null
  sales_change_percent: number | null
  purchases_change_percent: number | null
  gross_profit_change_percent: number | null
  product_count: number
  in_stock_count: number
  low_stock_count: number
  out_of_stock_count: number
}

export interface DashboardSalesPoint {
  label: string
  amount: number
}

export interface DashboardTransaction {
  id: string
  transaction_number: string
  counterparty_name: string
  transaction_date: string
  amount: number
  status: 'Paid' | 'Partial' | 'Pending'
  type: 'sale' | 'purchase'
}

export interface DashboardData {
  from_date: string
  to_date: string
  summary: DashboardSummary
  sales_series: DashboardSalesPoint[]
  recent_transactions: DashboardTransaction[]
}

export const dashboardApi = {
  async getSummary(
    period: DashboardDateRange,
    branchId: string | null,
  ): Promise<DashboardData> {
    const response = await apiClient.get<DashboardData>('/dashboard/summary', {
      params: {
        from_date: period.fromDate,
        to_date: period.toDate,
        ...(branchId ? { branch_id: branchId } : {}),
      },
    })

    return response.data
  },
}
