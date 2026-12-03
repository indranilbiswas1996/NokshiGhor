import apiClient from './client'

export interface ManagedBusiness {
  id: string
  business_name: string
  business_type: string
  status: 'active' | 'inactive'
}

export interface BusinessType {
  code: string
  name: string
}

export interface ManagedBusinessType extends BusinessType {
  display_order: number
  is_active: boolean
  business_count: number
}

export interface BusinessOwnerCreateRequest {
  full_name?: string
  email: string
  phone: string | null
  password: string | null
}

export interface OwnerEmailLookupResponse {
  exists: boolean
  is_active: boolean
}

export interface BusinessOwnerCreateResponse {
  membership_id: string
  user_id: string
  full_name: string
  email: string
  status: string
  new_user_created: boolean
}

interface ManagedBusinessListResponse {
  businesses: ManagedBusiness[]
}

interface BusinessTypeListResponse {
  business_types: BusinessType[]
}

interface ManagedBusinessTypeListResponse {
  business_types: ManagedBusinessType[]
}

export const superAdminApi = {
  async lookupOwnerEmail(email: string): Promise<OwnerEmailLookupResponse> {
    const response = await apiClient.post<OwnerEmailLookupResponse>(
      '/super-admin/owners/email-lookup',
      { email },
    )
    return response.data
  },
  async getBusinesses(): Promise<ManagedBusinessListResponse> {
    const response = await apiClient.get<ManagedBusinessListResponse>(
      '/super-admin/businesses'
    )
    return response.data
  },

  async getBusinessTypes(): Promise<BusinessTypeListResponse> {
    const response = await apiClient.get<BusinessTypeListResponse>(
      '/super-admin/business-types'
    )
    return response.data
  },

  async getManagedBusinessTypes(): Promise<ManagedBusinessTypeListResponse> {
    const response = await apiClient.get<ManagedBusinessTypeListResponse>(
      '/super-admin/business-types/manage',
    )
    return response.data
  },

  async createBusinessType(payload: {
    code: string
    name: string
  }): Promise<ManagedBusinessType> {
    const response = await apiClient.post<ManagedBusinessType>(
      '/super-admin/business-types/manage',
      payload,
    )
    return response.data
  },

  async updateBusinessType(
    code: string,
    name: string,
  ): Promise<ManagedBusinessType> {
    const response = await apiClient.patch<ManagedBusinessType>(
      `/super-admin/business-types/manage/${encodeURIComponent(code)}`,
      { name },
    )
    return response.data
  },

  async setBusinessTypeActive(
    code: string,
    isActive: boolean,
  ): Promise<ManagedBusinessType> {
    const response = await apiClient.patch<ManagedBusinessType>(
      `/super-admin/business-types/manage/${encodeURIComponent(code)}/status`,
      { is_active: isActive },
    )
    return response.data
  },

  async createBusiness(payload: {
    business_name: string
    business_type: string
  }): Promise<ManagedBusiness> {
    const response = await apiClient.post<ManagedBusiness>(
      '/super-admin/businesses',
      payload
    )
    return response.data
  },

  async createBusinessOwner(
    businessId: string,
    payload: BusinessOwnerCreateRequest,
  ): Promise<BusinessOwnerCreateResponse> {
    const response = await apiClient.post<BusinessOwnerCreateResponse>(
      `/super-admin/businesses/${businessId}/owners`,
      payload,
    )
    return response.data
  },

  async setBusinessStatus(
    businessId: string,
    status: ManagedBusiness['status'],
  ): Promise<ManagedBusiness> {
    const response = await apiClient.patch<ManagedBusiness>(
      `/super-admin/businesses/${businessId}/status`,
      { status },
    )
    return response.data
  },
}
