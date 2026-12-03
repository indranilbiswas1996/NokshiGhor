import apiClient from './client'

export interface ProductVariantOption {
  id: string
  variant_id: string
  option_name: string
  is_active: boolean
}

export interface ProductVariant {
  id: string
  variant_name: string
  is_active: boolean
  options: ProductVariantOption[]
}

export interface ProductVariantAssignment {
  variant_id: string
  variant_name: string
  variant_is_active: boolean
  is_assigned: boolean
}

interface ProductVariantListResponse {
  variants: ProductVariant[]
}

interface ProductVariantAssignmentListResponse {
  variants: ProductVariantAssignment[]
}

export const productVariantsApi = {
  async getActiveVariants(): Promise<ProductVariantListResponse> {
    const response = await apiClient.get<ProductVariantListResponse>('/product-variants')
    return response.data
  },

  async getManagedVariants(): Promise<ProductVariantListResponse> {
    const response = await apiClient.get<ProductVariantListResponse>(
      '/super-admin/product-variants',
    )
    return response.data
  },

  async createVariant(variant_name: string): Promise<Omit<ProductVariant, 'options'>> {
    const response = await apiClient.post<Omit<ProductVariant, 'options'>>(
      '/super-admin/product-variants',
      { variant_name },
    )
    return response.data
  },

  async updateVariant(
    variantId: string,
    variant_name: string,
  ): Promise<Omit<ProductVariant, 'options'>> {
    const response = await apiClient.patch<Omit<ProductVariant, 'options'>>(
      `/super-admin/product-variants/${variantId}`,
      { variant_name },
    )
    return response.data
  },

  async setVariantActive(
    variantId: string,
    is_active: boolean,
  ): Promise<Omit<ProductVariant, 'options'>> {
    const response = await apiClient.patch<Omit<ProductVariant, 'options'>>(
      `/super-admin/product-variants/${variantId}/status`,
      { is_active },
    )
    return response.data
  },

  async createOption(variantId: string, option_name: string): Promise<ProductVariantOption> {
    const response = await apiClient.post<ProductVariantOption>(
      `/super-admin/product-variants/${variantId}/options`,
      { option_name },
    )
    return response.data
  },

  async updateOption(optionId: string, option_name: string): Promise<ProductVariantOption> {
    const response = await apiClient.patch<ProductVariantOption>(
      `/super-admin/product-variant-options/${optionId}`,
      { option_name },
    )
    return response.data
  },

  async setOptionActive(
    optionId: string,
    is_active: boolean,
  ): Promise<ProductVariantOption> {
    const response = await apiClient.patch<ProductVariantOption>(
      `/super-admin/product-variant-options/${optionId}/status`,
      { is_active },
    )
    return response.data
  },

  async getBusinessAssignments(
    businessId: string,
  ): Promise<ProductVariantAssignmentListResponse> {
    const response = await apiClient.get<ProductVariantAssignmentListResponse>(
      `/super-admin/product-variants/business-assignments/${businessId}`,
    )
    return response.data
  },

  async setBusinessAssignment(
    businessId: string,
    variantId: string,
    is_assigned: boolean,
  ): Promise<ProductVariantAssignment> {
    const response = await apiClient.put<ProductVariantAssignment>(
      `/super-admin/product-variants/business-assignments/${businessId}/${variantId}`,
      { is_assigned },
    )
    return response.data
  },
}
