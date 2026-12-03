import apiClient from './client'

export interface BusinessBrand {
  id: string
  business_id: string
  brand_name: string
  is_active: boolean
}

interface BusinessBrandListResponse {
  brands: BusinessBrand[]
}

export const brandsApi = {
  async getBusinessBrands(businessId: string): Promise<BusinessBrandListResponse> {
    const response = await apiClient.get<BusinessBrandListResponse>(
      `/businesses/${businessId}/brands`,
    )
    return response.data
  },

  async createBrand(businessId: string, brand_name: string): Promise<BusinessBrand> {
    const response = await apiClient.post<BusinessBrand>(
      `/businesses/${businessId}/brands`,
      { brand_name },
    )
    return response.data
  },

  async updateBrand(
    businessId: string,
    brandId: string,
    brand_name: string,
  ): Promise<BusinessBrand> {
    const response = await apiClient.patch<BusinessBrand>(
      `/businesses/${businessId}/brands/${brandId}`,
      { brand_name },
    )
    return response.data
  },

  async setBrandActive(
    businessId: string,
    brandId: string,
    is_active: boolean,
  ): Promise<BusinessBrand> {
    const response = await apiClient.patch<BusinessBrand>(
      `/businesses/${businessId}/brands/${brandId}/status`,
      { is_active },
    )
    return response.data
  },
}
