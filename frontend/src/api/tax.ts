import apiClient from './client'

export interface TaxType {
  id: string
  tax_code: string
  tax_name: string
  description: string | null
  is_active: boolean
}

export interface TaxComponent {
  id: string
  component_code: string
  component_name: string
  jurisdiction_level: string
  description: string | null
  calculation_type: string
  fixed_amount: number
  display_order: number
  calculation_dependency_id: string | null
  conditional_rules: Record<string, unknown>
  is_active: boolean
}

export interface TaxProfile {
  id: string
  profile_code: string
  profile_name: string
  description: string | null
  tax_type_id: string | null
  tax_type_name: string | null
  total_rate: number
  is_active: boolean
}

export interface TaxProfileVersion {
  id: string
  tax_profile_id: string
  version_number: number
  tax_type_id: string
  calculation_mode: string
  rounding_mode: string
  rounding_precision: number
  effective_from: string | null
  effective_to: string | null
  version_status: string
  version_notes: string | null
  components: {
    id: string
    tax_component_id: string
    component_code_snapshot: string
    component_name_snapshot: string
    jurisdiction_snapshot: string
    tax_rate: number
    calculation_order: number
  }[]
}

export interface GlobalTaxProfileVersion {
  id: string
  source_business_id: string
  source_business_name: string
  tax_profile_id: string
  profile_code: string
  profile_name: string
  total_rate: number
  tax_type_id: string
  tax_type_code: string
  tax_type_name: string
  version_number: number
  version_status: string
  calculation_mode: string
  rounding_mode: string
  rounding_precision: number
  effective_from: string | null
  effective_to: string | null
  components: TaxProfileVersion['components']
}

export interface BusinessTaxProfileVersionAssignment extends Omit<GlobalTaxProfileVersion, 'id'> {
  id: string
  business_id: string
  tax_profile_version_id: string
  is_active: boolean
}

const businessParams = (businessId: string | null) =>
  businessId ? { params: { business_id: businessId } } : undefined

export const taxApi = {
  listTypes: async (businessId: string | null) => {
    const response = await apiClient.get<{ items: TaxType[] }>('/tax/types', businessParams(businessId))
    return response.data.items
  },
  listComponents: async (businessId: string | null) => {
    const response = await apiClient.get<{ items: TaxComponent[] }>('/tax/components', businessParams(businessId))
    return response.data.items
  },
  listProfiles: async (businessId: string | null) => {
    const response = await apiClient.get<{ items: TaxProfile[] }>('/tax/profiles', businessParams(businessId))
    return response.data.items
  },
  listProfileVersions: async (businessId: string | null) => {
    const response = await apiClient.get<{ items: TaxProfileVersion[] }>('/tax/profile-versions', businessParams(businessId))
    return response.data.items
  },
  listGlobalProfileVersions: async () => {
    const response = await apiClient.get<{ items: GlobalTaxProfileVersion[] }>('/tax/profile-version-assignments/catalog')
    return response.data.items
  },
  listBusinessProfileVersionAssignments: async (businessId: string | null) => {
    const response = await apiClient.get<{ items: BusinessTaxProfileVersionAssignment[] }>('/tax/profile-version-assignments', businessParams(businessId))
    return response.data.items
  },
  createBusinessProfileVersionAssignment: (businessId: string, payload: {
    source_business_id: string
    tax_profile_version_id: string
  }) => apiClient.post<{ assignment_id: string }>('/tax/profile-version-assignments', payload, businessParams(businessId)),
  setBusinessProfileVersionAssignmentStatus: (businessId: string, assignmentId: string, isActive: boolean) =>
    apiClient.patch<boolean>(`/tax/profile-version-assignments/${assignmentId}/status`, { is_active: isActive }, businessParams(businessId)),
  createType: (businessId: string | null, payload: { tax_code: string; tax_name: string; description?: string | null }) =>
    apiClient.post<TaxType>('/tax/types', payload, businessParams(businessId)),
  createComponent: (businessId: string | null, payload: {
    component_code: string
    component_name: string
    jurisdiction_level: string
    description?: string | null
    calculation_type: string
    fixed_amount: number
    display_order: number
  }) => apiClient.post<TaxComponent>('/tax/components', payload, businessParams(businessId)),
  createProfile: (businessId: string | null, payload: {
    tax_type_id: string
    profile_code: string
    description?: string | null
    total_rate: number
  }) =>
    apiClient.post<TaxProfile>('/tax/profiles', payload, businessParams(businessId)),
  createProfileVersion: (businessId: string | null, profileId: string, payload: {
    version_number: number
    inherit_previous_status: boolean
    fresh_profile_code: string | null
    tax_type_id: string
    components: { tax_component_id: string; tax_rate: number; calculation_order: number }[]
  }) => apiClient.post<TaxProfileVersion>(`/tax/profiles/${profileId}/versions`, payload, businessParams(businessId)),
  setProfileVersionStatus: (businessId: string | null, versionId: string, isActive: boolean) =>
    apiClient.patch<boolean>(`/tax/profile-versions/${versionId}/status`, { is_active: isActive }, businessParams(businessId)),
  updateType: (businessId: string | null, id: string, payload: Partial<TaxType>) =>
    apiClient.patch<TaxType>(`/tax/types/${id}`, payload, businessParams(businessId)),
  updateComponent: (businessId: string | null, id: string, payload: Partial<TaxComponent>) =>
    apiClient.patch<TaxComponent>(`/tax/components/${id}`, payload, businessParams(businessId)),
  setComponentStatus: (businessId: string | null, id: string, isActive: boolean) =>
    apiClient.patch<TaxComponent>(`/tax/components/${id}/status`, { is_active: isActive }, businessParams(businessId)),
  updateProfile: (businessId: string | null, id: string, payload: Partial<TaxProfile>) =>
    apiClient.patch<TaxProfile>(`/tax/profiles/${id}`, payload, businessParams(businessId)),
  getSettings: (businessId: string | null) => apiClient.get('/tax/settings', businessParams(businessId)),
  saveSettings: (businessId: string | null, payload: Record<string, unknown>) =>
    apiClient.put('/tax/settings', payload, businessParams(businessId)),
  previewMapping: (businessId: string | null, payload: { product_id?: string; hsn_sac_code?: string; category_id?: string }) =>
    apiClient.post('/tax/mapping/preview', payload, businessParams(businessId)),
  assignProductTax: (businessId: string | null, payload: Record<string, unknown>) =>
    apiClient.post('/tax/product-assignments', payload, businessParams(businessId)),
  getAudit: (businessId: string | null) => apiClient.get<{ items: unknown[] }>('/tax/audit', businessParams(businessId)),
  listSchedules: (businessId: string | null) => apiClient.get<{ items: unknown[] }>('/tax/schedules', businessParams(businessId)),
  createSchedule: (businessId: string | null, payload: Record<string, unknown>) => apiClient.post('/tax/schedules', payload, businessParams(businessId)),
  cancelSchedule: (businessId: string | null, scheduleId: string) => apiClient.post(`/tax/schedules/${scheduleId}/cancel`, {}, businessParams(businessId)),
  getAssignmentHistory: (businessId: string | null) => apiClient.get<{ items: unknown[] }>('/tax/assignment-history', businessParams(businessId)),
  getMappingHistory: (businessId: string | null) => apiClient.get<{ items: unknown[] }>('/tax/mapping-history', businessParams(businessId)),
  getSalesReport: (businessId: string | null) => apiClient.get('/tax/reports/sales', businessParams(businessId)),
}
