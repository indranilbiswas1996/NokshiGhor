import apiClient from './client'
import type {
  CustomerBillsResponse,
  CustomerDirectoryResponse,
} from '../types/customers'

export const customersApi = {
  async getDirectory(params: {
    branch_id?: string
    search?: string
    limit?: number
    offset?: number
  }): Promise<CustomerDirectoryResponse> {
    const response = await apiClient.get<CustomerDirectoryResponse>('/customers', {
      params,
    })
    return response.data
  },

  async getCustomerBills(params: {
    customerId: string
    branch_id?: string
    limit?: number
    offset?: number
  }): Promise<CustomerBillsResponse> {
    const { customerId, ...query } = params
    const response = await apiClient.get<CustomerBillsResponse>(
      `/customers/${customerId}/sales`,
      { params: query },
    )
    return response.data
  },

  async updateName(customerId: string, customerName: string): Promise<{
    id: string
    customer_name: string
    phone: string | null
  }> {
    const response = await apiClient.put(
      `/customers/${customerId}`,
      { customer_name: customerName },
    )
    return response.data
  },
}
