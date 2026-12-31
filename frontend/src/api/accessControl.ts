import apiClient from './client'

export type AccessModule =
  | 'dashboard'
  | 'products'
  | 'inventory'
  | 'purchases'
  | 'sales'
  | 'customers'

export type ModuleAccess = Record<'read' | 'write', boolean>
export type ModuleAccessMap = Record<AccessModule, ModuleAccess>

export interface AccessControlRole {
  role_name: 'Owner' | 'Branch Admin'
  can_edit: boolean
  modules: ModuleAccessMap
}

export interface AccessControlMatrix {
  business_id: string
  roles: AccessControlRole[]
}

export interface AccessControlAuditEntry {
  role_name: string
  permission_key: string
  old_allowed: boolean
  new_allowed: boolean
  changed_by: string | null
  created_at: string
}

export const accessControlApi = {
  async getMyPermissions(): Promise<ModuleAccessMap> {
    const response = await apiClient.get<ModuleAccessMap>('/access-control/me')
    return response.data
  },

  async getMatrix(): Promise<AccessControlMatrix> {
    const response = await apiClient.get<AccessControlMatrix>('/access-control/matrix')
    return response.data
  },

  async updateRole(
    roleName: AccessControlRole['role_name'],
    permissions: ModuleAccessMap,
  ): Promise<AccessControlMatrix> {
    const response = await apiClient.put<AccessControlMatrix>('/access-control/matrix', {
      role_name: roleName,
      permissions,
    })
    return response.data
  },

  async getHistory(): Promise<AccessControlAuditEntry[]> {
    const response = await apiClient.get<AccessControlAuditEntry[]>('/access-control/history')
    return response.data
  },
}
