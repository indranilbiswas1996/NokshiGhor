import apiClient from './client'

export interface BusinessProduct {
  id: string
  business_id: string
  product_name: string
  product_type: 'goods' | 'service'
  sku: string
  barcode: string | null
  manufacturer_qr: string | null
  brand: string | null
  model: string | null
  description: string | null
  hsn_sac_code: string | null
  catalog_category_id: string | null
  catalog_subcategory_id: string | null
  purchase_price: number
  selling_price: number
  tax_rate: number
  track_inventory: boolean
  min_stock_level: number
  unit_id: string
  unit_name: string
  unit_symbol: string
  decimal_places: number
  is_active: boolean
  primary_image_url: string | null
}

export interface ProductUnitOption {
  id: string
  unit_code: string
  unit_name: string
  unit_symbol: string
  decimal_places: number
  is_active: boolean
}

export interface ProductImage {
  id: string
  business_id: string
  product_id: string
  image_url: string
  alt_text: string | null
  sort_order: number
  is_primary: boolean
}

export interface ProductPayload {
  product_name: string
  product_type: 'goods' | 'service'
  sku: string
  barcode: string | null
  manufacturer_qr: string | null
  brand: string | null
  model: string | null
  description: string | null
  hsn_sac_code: string | null
  catalog_category_id: string | null
  catalog_subcategory_id: string | null
  purchase_price: number
  selling_price: number
  tax_rate: number
  track_inventory: boolean
  min_stock_level: number
  unit_id: string
}

interface ProductListResponse {
  products: BusinessProduct[]
}

interface ProductUnitsResponse {
  units: ProductUnitOption[]
}

interface ProductImagesResponse {
  images: ProductImage[]
}

export const productsApi = {
  async getProducts(businessId: string): Promise<ProductListResponse> {
    const response = await apiClient.get<ProductListResponse>(
      `/businesses/${encodeURIComponent(businessId)}/products`,
    )
    return response.data
  },

  async getUnits(businessId: string): Promise<ProductUnitsResponse> {
    const response = await apiClient.get<ProductUnitsResponse>(
      `/businesses/${encodeURIComponent(businessId)}/product-units`,
    )
    return response.data
  },

  async createProduct(businessId: string, payload: ProductPayload): Promise<BusinessProduct> {
    const response = await apiClient.post<BusinessProduct>(
      `/businesses/${encodeURIComponent(businessId)}/products`,
      payload,
    )
    return response.data
  },

  async updateProduct(
    businessId: string,
    productId: string,
    payload: ProductPayload,
  ): Promise<BusinessProduct> {
    const response = await apiClient.patch<BusinessProduct>(
      `/businesses/${encodeURIComponent(businessId)}/products/${encodeURIComponent(productId)}`,
      payload,
    )
    return response.data
  },

  async setProductActive(
    businessId: string,
    productId: string,
    is_active: boolean,
  ): Promise<BusinessProduct> {
    const response = await apiClient.patch<BusinessProduct>(
      `/businesses/${encodeURIComponent(businessId)}/products/${encodeURIComponent(productId)}/status`,
      { is_active },
    )
    return response.data
  },

  async getProductImages(businessId: string, productId: string): Promise<ProductImagesResponse> {
    const response = await apiClient.get<ProductImagesResponse>(
      `/businesses/${encodeURIComponent(businessId)}/products/${encodeURIComponent(productId)}/images`,
    )
    return response.data
  },

  async addProductImage(
    businessId: string,
    productId: string,
    image_url: string,
    alt_text: string,
  ): Promise<ProductImage> {
    const response = await apiClient.post<ProductImage>(
      `/businesses/${encodeURIComponent(businessId)}/products/${encodeURIComponent(productId)}/images`,
      { image_url, alt_text },
    )
    return response.data
  },

  async setProductImagePrimary(
    businessId: string,
    productId: string,
    imageId: string,
  ): Promise<ProductImage> {
    const response = await apiClient.patch<ProductImage>(
      `/businesses/${encodeURIComponent(businessId)}/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}/primary`,
    )
    return response.data
  },

  async deleteProductImage(
    businessId: string,
    productId: string,
    imageId: string,
  ): Promise<void> {
    await apiClient.delete(
      `/businesses/${encodeURIComponent(businessId)}/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}`,
    )
  },
}
