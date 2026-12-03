import apiClient from './client'

export interface AccountBranch {
  assignment_id: string
  branch_id: string
  branch_name: string
}

export interface BusinessAccount {
  membership_id: string
  user_id: string
  full_name: string
  email: string
  phone: string | null
  login_status: string
  status: 'active' | 'inactive'
  created_at: string
  business_id: string
  business_name: string
  role_name: string
  branches: AccountBranch[]
}

export interface AccountBusinessOption {
  id: string
  business_name: string
  status: string
}

export interface AccountBranchOption {
  id: string
  business_id: string
  business_name: string
  branch_name: string
  branch_code: string
  is_active: boolean
}

export interface AccountListResponse {
  items: BusinessAccount[]
  total_count: number
  businesses: AccountBusinessOption[]
  branches: AccountBranchOption[]
  limit: number
  offset: number
}

export interface AccountListParams {
  business_id?: string
  branch_id?: string
  search?: string
  account_status?: 'active' | 'inactive'
  limit?: number
  offset?: number
}

export interface CreateAccountPayload {
  business_id?: string
  role_name: 'Owner' | 'Branch Admin'
  branch_id?: string
  full_name?: string
  email: string
  phone?: string
  password?: string
}

export const accountsApi = {
  async list(params: AccountListParams): Promise<AccountListResponse> {
    const response = await apiClient.get<AccountListResponse>('/accounts', { params })
    return response.data
  },

  async create(payload: CreateAccountPayload): Promise<{
    membership_id: string
    user_id: string
    full_name: string
    email: string
    role_name: string
    status: 'active'
    new_login_created: boolean
  }> {
    const response = await apiClient.post('/accounts', payload)
    return response.data
  },

  async setStatus(
    membershipId: string,
    accountStatus: 'active' | 'inactive',
  ): Promise<{ membership_id: string; status: 'active' | 'inactive' }> {
    const response = await apiClient.patch(
      `/accounts/${membershipId}/status`,
      { status: accountStatus },
    )
    return response.data
  },

  async updateBranches(
    membershipId: string,
    branchIds: string[],
  ): Promise<{ updated: boolean }> {
    const response = await apiClient.put(
      `/accounts/${membershipId}/branches`,
      { branch_ids: branchIds },
    )
    return response.data
  },
}
