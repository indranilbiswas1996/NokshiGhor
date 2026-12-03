import apiClient from './client'

export interface ProductSubcategory {
  id: string
  category_id: string
  subcategory_code: string
  subcategory_name: string
  is_active: boolean
}

export interface ProductCategory {
  id: string
  category_code: string
  category_name: string
  is_active: boolean
  subcategories: ProductSubcategory[]
}

export interface CategoryAssignment {
  category_id: string
  category_code: string
  category_name: string
  category_is_active: boolean
  is_assigned: boolean
}

interface CategoryListResponse {
  categories: ProductCategory[]
}

interface CategoryAssignmentListResponse {
  categories: CategoryAssignment[]
}

export const categoriesApi = {
  async getActiveCategories(): Promise<CategoryListResponse> {
    const response = await apiClient.get<CategoryListResponse>('/categories')
    return response.data
  },

  async getManagedCategories(): Promise<CategoryListResponse> {
    const response = await apiClient.get<CategoryListResponse>('/super-admin/categories')
    return response.data
  },

  async createCategory(
    category_code: string,
    category_name: string,
  ): Promise<Omit<ProductCategory, 'subcategories'>> {
    const response = await apiClient.post<Omit<ProductCategory, 'subcategories'>>(
      '/super-admin/categories',
      { category_code, category_name },
    )
    return response.data
  },

  async updateCategory(
    categoryId: string,
    category_code: string,
    category_name: string,
  ): Promise<Omit<ProductCategory, 'subcategories'>> {
    const response = await apiClient.patch<Omit<ProductCategory, 'subcategories'>>(
      `/super-admin/categories/${categoryId}`,
      { category_code, category_name },
    )
    return response.data
  },

  async setCategoryActive(
    categoryId: string,
    is_active: boolean,
  ): Promise<Omit<ProductCategory, 'subcategories'>> {
    const response = await apiClient.patch<Omit<ProductCategory, 'subcategories'>>(
      `/super-admin/categories/${categoryId}/status`,
      { is_active },
    )
    return response.data
  },

  async createSubcategory(
    categoryId: string,
    subcategory_code: string,
    subcategory_name: string,
  ): Promise<ProductSubcategory> {
    const response = await apiClient.post<ProductSubcategory>(
      `/super-admin/categories/${categoryId}/subcategories`,
      { subcategory_code, subcategory_name },
    )
    return response.data
  },

  async updateSubcategory(
    subcategoryId: string,
    subcategory_code: string,
    subcategory_name: string,
  ): Promise<ProductSubcategory> {
    const response = await apiClient.patch<ProductSubcategory>(
      `/super-admin/subcategories/${subcategoryId}`,
      { subcategory_code, subcategory_name },
    )
    return response.data
  },

  async setSubcategoryActive(
    subcategoryId: string,
    is_active: boolean,
  ): Promise<ProductSubcategory> {
    const response = await apiClient.patch<ProductSubcategory>(
      `/super-admin/subcategories/${subcategoryId}/status`,
      { is_active },
    )
    return response.data
  },

  async getBusinessAssignments(businessId: string): Promise<CategoryAssignmentListResponse> {
    const response = await apiClient.get<CategoryAssignmentListResponse>(
      `/super-admin/categories/business-assignments/${businessId}`,
    )
    return response.data
  },

  async setBusinessAssignment(
    businessId: string,
    categoryId: string,
    is_assigned: boolean,
  ): Promise<{
    business_id: string
    category_id: string
    category_code: string
    category_name: string
    category_is_active: boolean
    is_assigned: boolean
  }> {
    const response = await apiClient.put<{
      business_id: string
      category_id: string
      category_code: string
      category_name: string
      category_is_active: boolean
      is_assigned: boolean
    }>(
      `/super-admin/categories/business-assignments/${businessId}/${categoryId}`,
      { is_assigned },
    )
    return response.data
  },
}
