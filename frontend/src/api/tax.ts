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

export interface ProductTaxAssignment {
  product_id: string
  product_name: string
  sku: string
  is_active: boolean
  assignment_id: string | null
  tax_profile_id: string | null
  tax_profile_version_id: string | null
  source_business_id: string | null
  profile_code: string | null
  profile_name: string | null
  total_rate: number | null
  tax_type_code: string | null
  tax_type_name: string | null
  version_number: number | null
  effective_from: string | null
  effective_to: string | null
  effective_tax_profile_id?: string | null
  effective_tax_profile_version_id?: string | null
  effective_source_business_id?: string | null
  effective_profile_code?: string | null
  effective_profile_name?: string | null
  effective_total_rate?: number | null
  effective_tax_type_code?: string | null
  effective_tax_type_name?: string | null
  effective_version_number?: number | null
  effective_mapping_rule_id?: string | null
  effective_rule_set_id?: string | null
  effective_rule_set_code?: string | null
  effective_rule_set_version?: number | null
  effective_mapping_at?: string | null
  next_mapping_effective_at?: string | null
}

export interface BusinessTaxSettings extends Record<string, unknown> {
  input_tax_recoverable: boolean
  show_selling_price_with_tax: boolean
}

export interface TaxSalesReport {
  tax_summary: {
    tax_code: string
    tax_name: string
    tax_amount: number
    snapshot_count: number
  }[]
  component_summary: {
    component_code: string
    component_name: string
    jurisdiction: string
    taxable_amount: number
    tax_amount: number
  }[]
}

export interface ProductTaxAssignmentCreate {
  product_id: string
  tax_profile_id: string
  tax_profile_version_id: string
  effective_from?: string | null
  effective_to?: string | null
  assignment_source?: 'manual' | 'automatic' | 'scheduled'
  tax_mapping_rule_id?: string | null
  is_manual_override?: boolean
}

export interface TaxMappingRuleSet {
  id: string
  rule_set_code: string
  version_number: number
  rule_set_status: 'draft' | 'scheduled' | 'active' | 'retired' | 'cancelled'
  manual_override_allowed: boolean
  conflict_policy: string
  effective_from: string | null
  effective_to: string | null
  schedule_id: string | null
  schedule_status: 'pending' | 'activated' | 'cancelled' | 'failed' | null
  created_at: string
}

export interface TaxMappingRule {
  id: string
  rule_set_id: string
  tax_profile_version_id: string
  match_scope: 'product' | 'hsn_sac' | 'subcategory' | 'category' | 'business_default'
  product_id: string | null
  product_name: string | null
  product_sku: string | null
  hsn_sac_code: string | null
  category_id: string | null
  category_name: string | null
  priority: number
  is_active: boolean
  profile_code: string
  profile_name: string
  version_number: number
  version_status: string
  rule_set_code: string
  rule_set_version: number
  rule_set_status: TaxMappingRuleSet['rule_set_status']
}

export interface TaxMappingCategory {
  id: string
  parent_id: string | null
  category_name: string
  is_active: boolean
}

export interface TaxMappingPreview {
  matched: boolean
  reason: string
  manual_override_allowed?: boolean
  tax_profile_id?: string
  tax_profile_version_id?: string
  profile_code?: string
  profile_name?: string
  version_number?: number
  match_scope?: TaxMappingRule['match_scope']
  effective_at?: string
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
  getSettings: (businessId: string | null) =>
    apiClient.get<BusinessTaxSettings>('/tax/settings', businessParams(businessId)),
  saveSettings: (businessId: string | null, payload: Record<string, unknown>) =>
    apiClient.put('/tax/settings', payload, businessParams(businessId)),
  previewMapping: (businessId: string | null, payload: {
    product_id?: string
    hsn_sac_code?: string
    category_id?: string
    effective_at?: string
  }) => apiClient.post<TaxMappingPreview>('/tax/mapping/preview', payload, businessParams(businessId)),
  listTaxMappingData: (businessId: string | null) =>
    apiClient.get<{ rule_sets: TaxMappingRuleSet[]; rules: TaxMappingRule[] }>(
      '/tax/mapping/rule-sets',
      businessParams(businessId),
    ),
  listTaxMappingCategories: (businessId: string | null) =>
    apiClient.get<{ items: TaxMappingCategory[] }>('/tax/mapping/categories', businessParams(businessId)),
  createTaxMappingRuleSet: (businessId: string | null, payload: {
    rule_set_code: string
    version_number: number
    manual_override_allowed: boolean
    conflict_policy: string
  }) => apiClient.post<{ rule_set_id: string }>('/tax/mapping/rule-sets', payload, businessParams(businessId)),
  createTaxMappingRule: (businessId: string | null, payload: {
    rule_set_id: string
    tax_profile_version_id: string
    match_scope: TaxMappingRule['match_scope']
    product_id?: string
    hsn_sac_code?: string
    category_id?: string
  }) => apiClient.post<{ mapping_rule_id: string }>('/tax/mapping/rules', payload, businessParams(businessId)),
  removeTaxMappingRule: (businessId: string | null, ruleId: string) =>
    apiClient.delete<{ removed: boolean }>(`/tax/mapping/rules/${ruleId}`, businessParams(businessId)),
  createTaxMappingProductRules: (businessId: string | null, payload: {
    rule_set_id: string
    tax_profile_version_id: string
    product_ids: string[]
  }) => apiClient.post<{ mapping_rule_ids: string[] }>('/tax/mapping/rules/products', payload, businessParams(businessId)),
  excludeProductFromTaxMappingRuleSet: (businessId: string | null, ruleSetId: string, productId: string) =>
    apiClient.delete<{ excluded: boolean }>(
      `/tax/mapping/rule-sets/${ruleSetId}/products/${productId}`,
      businessParams(businessId),
    ),
  scheduleTaxMappingRuleSet: (businessId: string | null, ruleSetId: string, effective_at: string) =>
    apiClient.post<{ schedule_id: string }>(
      `/tax/mapping/rule-sets/${ruleSetId}/schedule`,
      { effective_at },
      businessParams(businessId),
    ),
  cancelTaxMappingSchedule: (businessId: string | null, scheduleId: string) =>
    apiClient.post<boolean>(`/tax/mapping/schedules/${scheduleId}/cancel`, {}, businessParams(businessId)),
  assignProductTax: (businessId: string | null, payload: ProductTaxAssignmentCreate) =>
    apiClient.post('/tax/product-assignments', payload, businessParams(businessId)),
  unassignProductTax: (businessId: string | null, productId: string) =>
    apiClient.delete(`/tax/product-assignments/${productId}`, businessParams(businessId)),
  listProductTaxAssignments: async (businessId: string | null) => {
    const response = await apiClient.get<{ items: ProductTaxAssignment[] }>(
      '/tax/product-assignments',
      businessParams(businessId),
    )
    return response.data.items
  },
  getAudit: (businessId: string | null) => apiClient.get<{ items: unknown[] }>('/tax/audit', businessParams(businessId)),
  listSchedules: (businessId: string | null) => apiClient.get<{ items: unknown[] }>('/tax/schedules', businessParams(businessId)),
  createSchedule: (businessId: string | null, payload: Record<string, unknown>) => apiClient.post('/tax/schedules', payload, businessParams(businessId)),
  cancelSchedule: (businessId: string | null, scheduleId: string) => apiClient.post(`/tax/schedules/${scheduleId}/cancel`, {}, businessParams(businessId)),
  getAssignmentHistory: (businessId: string | null) => apiClient.get<{ items: unknown[] }>('/tax/assignment-history', businessParams(businessId)),
  getMappingHistory: (businessId: string | null) => apiClient.get<{ items: unknown[] }>('/tax/mapping-history', businessParams(businessId)),
  getSalesReport: (businessId: string | null, branchId?: string | null) =>
    apiClient.get<TaxSalesReport>('/tax/reports/sales', {
      params: {
        ...(businessId ? { business_id: businessId } : {}),
        ...(branchId ? { branch_id: branchId } : {}),
      },
    }),
}
