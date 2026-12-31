import apiClient from './client'
import type {
  SaleCreateRequest,
  SaleCheckoutRequest,
  Sale,
  SaleListResponse,
  SaleDraftResponse,
  SalesProduct,
  SalesCustomer,
  SalesWarehouse,
  SalesWarehouseStock,
  SalesPaymentMethod,
} from '../types/sales'

export const salesApi = {
  async getSales(params?: {
    limit?: number
    offset?: number
    sale_status?: string
    branch_id?: string
  }): Promise<SaleListResponse> {
    const response = await apiClient.get<SaleListResponse>('/sales', {
      params,
    })
    return response.data
  },

  async getSaleDetails(saleId: string, branchId?: string | null): Promise<Sale> {
    const response = await apiClient.get<Sale>(`/sales/${saleId}`, {
      params: branchId ? { branch_id: branchId } : undefined,
    })
    return response.data
  },

  async getSalesProducts(): Promise<SalesProduct[]> {
    const response = await apiClient.get<SalesProduct[]>(
      '/sales/reference/products'
    )
    return response.data
  },

  async getTaxDisplaySetting(): Promise<boolean> {
    const response = await apiClient.get<{ show_selling_price_with_tax: boolean }>(
      '/sales/reference/tax-display-setting',
    )
    return response.data.show_selling_price_with_tax
  },

  async getSalesCustomers(): Promise<SalesCustomer[]> {
    const response = await apiClient.get<SalesCustomer[]>(
      '/sales/reference/customers'
    )
    return response.data
  },

  async getPreviousSaleCustomerName(phone: string): Promise<string | null> {
    const response = await apiClient.get<string | null>(
      '/sales/reference/customer-name',
      { params: { phone } }
    )
    return response.data
  },

  async getSalesWarehouses(): Promise<SalesWarehouse[]> {
    const response = await apiClient.get<SalesWarehouse[]>(
      '/sales/reference/warehouses'
    )
    return response.data
  },

  async getSalesWarehouseStock(branchId?: string | null): Promise<SalesWarehouseStock[]> {
    const response = await apiClient.get<SalesWarehouseStock[]>(
      '/sales/reference/warehouse-stock',
      { params: branchId ? { branch_id: branchId } : undefined },
    )
    return response.data
  },

  async getSalesPaymentMethods(): Promise<SalesPaymentMethod[]> {
    const response = await apiClient.get<SalesPaymentMethod[]>(
      '/sales/reference/payment-methods'
    )
    return response.data
  },

  async createSaleDraft(
    payload: SaleCreateRequest
  ): Promise<SaleDraftResponse> {
    const response = await apiClient.post<SaleDraftResponse>(
      '/sales/drafts',
      payload
    )
    return response.data
  },

  async checkoutSale(payload: SaleCheckoutRequest): Promise<SaleDraftResponse> {
    const response = await apiClient.post<SaleDraftResponse>(
      '/sales/checkout',
      payload
    )
    return response.data
  },

  async postSale(saleId: string, branchId?: string | null): Promise<{
    success: boolean
    message: string
    sale_id: string
  }> {
    const response = await apiClient.post<{
      success: boolean
      message: string
      sale_id: string
    }>(`/sales/${saleId}/post`, undefined, {
      params: branchId ? { branch_id: branchId } : undefined,
    })

    return response.data
  },

}