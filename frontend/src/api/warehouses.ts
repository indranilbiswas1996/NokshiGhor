import apiClient from './client'

export interface Warehouse {
  id: string
  business_id: string
  branch_id: string
  branch_name: string
  warehouse_name: string
  warehouse_code: string | null
  address: string | null
  phone: string | null
  is_default: boolean
  is_active: boolean
  created_at: string
  updated_at: string | null
}

export interface WarehousePayload {
  branch_id: string
  warehouse_name: string
  warehouse_code?: string | null
  address?: string | null
  phone?: string | null
}

export const warehousesApi = {
  async getWarehouses(): Promise<{ warehouses: Warehouse[] }> {
    const response = await apiClient.get<{ warehouses: Warehouse[] }>('/warehouses')
    return response.data
  },

  async createWarehouse(payload: WarehousePayload): Promise<{ warehouse: Warehouse }> {
    const response = await apiClient.post<{ warehouse: Warehouse }>('/warehouses', payload)
    return response.data
  },

  async updateWarehouse(
    warehouseId: string,
    payload: WarehousePayload,
  ): Promise<{ warehouse: Warehouse }> {
    const response = await apiClient.put<{ warehouse: Warehouse }>(
      `/warehouses/${warehouseId}`,
      payload,
    )
    return response.data
  },

  async setWarehouseStatus(
    warehouseId: string,
    isActive: boolean,
  ): Promise<{ warehouse: Warehouse }> {
    const response = await apiClient.patch<{ warehouse: Warehouse }>(
      `/warehouses/${warehouseId}/status`,
      { is_active: isActive },
    )
    return response.data
  },

  async setDefaultWarehouse(warehouseId: string): Promise<{ warehouse: Warehouse }> {
    const response = await apiClient.patch<{ warehouse: Warehouse }>(
      `/warehouses/${warehouseId}/default`,
    )
    return response.data
  },
}
