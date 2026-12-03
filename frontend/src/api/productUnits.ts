import apiClient from './client'

export interface ProductUnit {
  id: string
  unit_code: string
  unit_name: string
  unit_symbol: string
  decimal_places: number
  is_active: boolean
}

interface ProductUnitListResponse {
  units: ProductUnit[]
}

export const productUnitsApi = {
  async getActiveUnits(): Promise<ProductUnitListResponse> {
    const response = await apiClient.get<ProductUnitListResponse>('/product-units')
    return response.data
  },

  async getManagedUnits(): Promise<ProductUnitListResponse> {
    const response = await apiClient.get<ProductUnitListResponse>(
      '/super-admin/product-units',
    )
    return response.data
  },

  async createUnit(payload: {
    unit_code: string
    unit_name: string
    unit_symbol: string
    decimal_places: number
  }): Promise<ProductUnit> {
    const response = await apiClient.post<ProductUnit>(
      '/super-admin/product-units',
      payload,
    )
    return response.data
  },

  async updateUnit(
    id: string,
    payload: {
      unit_name: string
      unit_symbol: string
      decimal_places: number
    },
  ): Promise<ProductUnit> {
    const response = await apiClient.patch<ProductUnit>(
      `/super-admin/product-units/${encodeURIComponent(id)}`,
      payload,
    )
    return response.data
  },

  async setUnitActive(id: string, isActive: boolean): Promise<ProductUnit> {
    const response = await apiClient.patch<ProductUnit>(
      `/super-admin/product-units/${encodeURIComponent(id)}/status`,
      { is_active: isActive },
    )
    return response.data
  },
}
