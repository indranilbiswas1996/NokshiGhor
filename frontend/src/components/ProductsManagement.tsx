import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { ImagePlus, Pencil, Plus, Power, QrCode, Save, Search, Trash2, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { productsApi, type BusinessProduct, type ProductImage, type ProductPayload, type ProductUnitOption } from '../api/products'
import { readProductImage } from '../utils/productImage'
import './ProductsManagement.css'

interface ProductsManagementProps {
  bengali: boolean
  canManage: boolean
  businessId: string | null
}

interface ProductFormState {
  product_name: string
  product_type: 'goods' | 'service'
  business_line: 'electrical' | 'interior' | 'both'
  sku: string
  barcode: string
  brand: string
  model: string
  description: string
  hsn_sac_code: string
  purchase_price: string
  selling_price: string
  tax_rate: string
  track_inventory: boolean
  min_stock_level: string
  unit_id: string
}

const emptyForm: ProductFormState = {
  product_name: '',
  product_type: 'goods',
  business_line: 'both',
  sku: '',
  barcode: '',
  brand: '',
  model: '',
  description: '',
  hsn_sac_code: '',
  purchase_price: '0',
  selling_price: '0',
  tax_rate: '0',
  track_inventory: true,
  min_stock_level: '0',
  unit_id: '',
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function toForm(product: BusinessProduct): ProductFormState {
  return {
    product_name: product.product_name,
    product_type: product.product_type,
    business_line: product.business_line,
    sku: product.sku,
    barcode: product.barcode ?? '',
    brand: product.brand ?? '',
    model: product.model ?? '',
    description: product.description ?? '',
    hsn_sac_code: product.hsn_sac_code ?? '',
    purchase_price: String(product.purchase_price),
    selling_price: String(product.selling_price),
    tax_rate: String(product.tax_rate),
    track_inventory: product.track_inventory,
    min_stock_level: String(product.min_stock_level),
    unit_id: product.unit_id,
  }
}

function toPayload(form: ProductFormState): ProductPayload {
  return {
    ...form,
    product_name: form.product_name.trim(),
    sku: form.sku.trim(),
    barcode: form.barcode.trim() || null,
    brand: form.brand.trim() || null,
    model: form.model.trim() || null,
    description: form.description.trim() || null,
    hsn_sac_code: form.hsn_sac_code.trim() || null,
    purchase_price: Number(form.purchase_price),
    selling_price: Number(form.selling_price),
    tax_rate: Number(form.tax_rate),
    min_stock_level: Number(form.min_stock_level),
    track_inventory: form.product_type === 'goods' && form.track_inventory,
  }
}

export default function ProductsManagement({
  bengali,
  canManage,
  businessId,
}: ProductsManagementProps) {
  const selectedBusinessId = businessId ?? ''
  const [products, setProducts] = useState<BusinessProduct[]>([])
  const [units, setUnits] = useState<ProductUnitOption[]>([])
  const [selectedProduct, setSelectedProduct] = useState<BusinessProduct | null>(null)
  const [productImages, setProductImages] = useState<ProductImage[]>([])
  const [completedImageRequestKey, setCompletedImageRequestKey] = useState('')
  const [imageRefreshKey, setImageRefreshKey] = useState(0)
  const [imageError, setImageError] = useState('')
  const [imageUploading, setImageUploading] = useState(false)
  const [busyImageId, setBusyImageId] = useState<string | null>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const [form, setForm] = useState<ProductFormState>(emptyForm)
  const [editingProductId, setEditingProductId] = useState<string | null>(null)
  const [searchText, setSearchText] = useState('')
  const [completedRequestKey, setCompletedRequestKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyProductId, setBusyProductId] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!selectedBusinessId) return

    let current = true
    const requestKey = `${selectedBusinessId}:${refreshKey}`
    void Promise.all([
      productsApi.getProducts(selectedBusinessId),
      productsApi.getUnits(selectedBusinessId),
    ])
      .then(([productResponse, unitResponse]) => {
        if (!current) return
        setProducts(productResponse.products)
        setUnits(unitResponse.units)
        setForm((value) => ({
          ...value,
          unit_id: value.unit_id || unitResponse.units[0]?.id || '',
        }))
      })
      .catch((requestError: unknown) => {
        if (current) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (current) setCompletedRequestKey(requestKey)
      })

    return () => {
      current = false
    }
  }, [refreshKey, selectedBusinessId])

  useEffect(() => {
    if (!selectedBusinessId || !selectedProduct) return

    let current = true
    const requestKey = `${selectedBusinessId}:${selectedProduct.id}:${imageRefreshKey}`
    void productsApi.getProductImages(selectedBusinessId, selectedProduct.id)
      .then((response) => {
        if (current) setProductImages(response.images)
      })
      .catch((requestError: unknown) => {
        if (current) setImageError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (current) setCompletedImageRequestKey(requestKey)
      })

    return () => {
      current = false
    }
  }, [imageRefreshKey, selectedBusinessId, selectedProduct])

  const loadingProducts = Boolean(selectedBusinessId)
    && completedRequestKey !== `${selectedBusinessId}:${refreshKey}`
  const imageRequestKey = selectedProduct
    ? `${selectedBusinessId}:${selectedProduct.id}:${imageRefreshKey}`
    : ''
  const loadingImages = Boolean(selectedProduct)
    && completedImageRequestKey !== imageRequestKey
  const visibleProducts = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    if (!query) return products
    return products.filter((product) => (
      [product.product_name, product.sku, product.barcode, product.brand, product.model]
        .some((value) => value?.toLowerCase().includes(query))
    ))
  }, [products, searchText])

  const resetForm = () => {
    setEditingProductId(null)
    setForm({ ...emptyForm, unit_id: units[0]?.id ?? '' })
  }

  const submitProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedBusinessId) return

    setSaving(true)
    setError('')
    setNotice('')
    try {
      const payload = toPayload(form)
      if (editingProductId) {
        await productsApi.updateProduct(selectedBusinessId, editingProductId, payload)
        setNotice(bengali ? 'পণ্য আপডেট করা হয়েছে।' : 'Product updated.')
      } else {
        await productsApi.createProduct(selectedBusinessId, payload)
        setNotice(bengali ? 'পণ্য যোগ করা হয়েছে।' : 'Product added.')
      }
      resetForm()
      setRefreshKey((key) => key + 1)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  const toggleProduct = async (product: BusinessProduct) => {
    if (!selectedBusinessId) return
    const nextActive = !product.is_active
    if (!window.confirm(
      nextActive
        ? (bengali ? 'এই পণ্য সক্রিয় করবেন?' : 'Activate this product?')
        : (bengali ? 'এই পণ্য নিষ্ক্রিয় করবেন?' : 'Deactivate this product?'),
    )) return

    setBusyProductId(product.id)
    setError('')
    setNotice('')
    try {
      await productsApi.setProductActive(selectedBusinessId, product.id, nextActive)
      setNotice(
        nextActive
          ? (bengali ? 'পণ্য সক্রিয় করা হয়েছে।' : 'Product activated.')
          : (bengali ? 'পণ্য নিষ্ক্রিয় করা হয়েছে।' : 'Product deactivated.'),
      )
      setRefreshKey((key) => key + 1)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyProductId(null)
    }
  }

  const handleImageSelection = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!selectedProduct || !selectedBusinessId || files.length === 0) return

    if (productImages.length + files.length > 4) {
      setImageError(bengali
        ? 'একটি পণ্যে সর্বোচ্চ ৪টি ছবি যোগ করা যাবে।'
        : 'A product can have at most 4 images.')
      return
    }

    setImageUploading(true)
    setImageError('')
    try {
      for (const file of files) {
        const imageUrl = await readProductImage(file)
        const created = await productsApi.addProductImage(
          selectedBusinessId,
          selectedProduct.id,
          imageUrl,
          selectedProduct.product_name,
        )
        setProductImages((current) => [...current, created])
      }
    } catch (requestError) {
      setImageError(getErrorMessage(requestError))
    } finally {
      setImageUploading(false)
    }
  }

  const deleteImage = async (image: ProductImage) => {
    if (!selectedProduct || !selectedBusinessId) return
    if (!window.confirm(bengali ? 'এই ছবিটি মুছে ফেলবেন?' : 'Remove this product image?')) return

    setBusyImageId(image.id)
    setImageError('')
    try {
      await productsApi.deleteProductImage(
        selectedBusinessId,
        selectedProduct.id,
        image.id,
      )
      setProductImages((current) => current.filter((item) => item.id !== image.id))
      setImageRefreshKey((key) => key + 1)
    } catch (requestError) {
      setImageError(getErrorMessage(requestError))
    } finally {
      setBusyImageId(null)
    }
  }

  const openProductMedia = (product: BusinessProduct) => {
    setSelectedProduct(product)
    setImageError('')
    setImageRefreshKey((key) => key + 1)
  }

  const closeProductMedia = () => {
    setSelectedProduct(null)
    setImageError('')
  }

  const currency = (amount: number) => `₹ ${Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

  const editingProduct = editingProductId
    ? products.find((product) => product.id === editingProductId)
    : null

  return (
    <section className="products-page">
      <header className="products-heading">
        <div>
          <h1>{bengali ? 'পণ্য' : 'Products'}</h1>
          <p>
            {bengali
              ? 'ব্যবসার পণ্য ক্যাটালগ পরিচালনা করুন। স্টক শাখাভিত্তিকভাবে সংরক্ষিত হয়।'
              : 'Manage the business product catalog. Stock is recorded separately by branch.'}
          </p>
        </div>
      </header>

      <div className="products-info">
        {bengali
          ? 'পণ্য ব্যবসার ক্যাটালগে একবার সংরক্ষিত হয়; শাখাভিত্তিক স্টক ইনভেন্টরিতে পরিচালিত হয়।'
          : 'Products are shared in the business catalog; branch-specific quantities are managed in Inventory.'}
      </div>

      {error && <div className="products-alert error" role="alert">{error}</div>}
      {notice && <div className="products-alert success" role="status">{notice}</div>}

      {canManage && selectedBusinessId && (
        <form className="products-form" onSubmit={submitProduct}>
          <div className="products-form-heading">
            <div>
              <h2>{editingProduct ? (bengali ? 'পণ্য সম্পাদনা' : 'Edit product') : (bengali ? 'নতুন পণ্য' : 'Add product')}</h2>
              <p>{bengali ? 'SKU সংরক্ষণের সময় স্বয়ংক্রিয়ভাবে তৈরি হবে।' : 'SKU is generated automatically when the product is saved.'}</p>
            </div>
            {editingProductId && (
              <button type="button" className="products-icon-button" onClick={resetForm} aria-label="Cancel editing">
                <X size={16} />
              </button>
            )}
          </div>
          <div className="products-form-grid">
            <label>
              {bengali ? 'পণ্যের নাম *' : 'Product name *'}
              <input required maxLength={200} value={form.product_name} onChange={(event) => setForm({ ...form, product_name: event.target.value })} />
            </label>
            <label>
              SKU {editingProduct ? '' : (bengali ? '(স্বয়ংক্রিয়)' : '(auto-generated)')}
              <input disabled value={form.sku} placeholder={bengali ? 'সংরক্ষণের পর তৈরি হবে' : 'Generated on save'} />
            </label>
            <label>
              {bengali ? 'একক *' : 'Unit *'}
              <select required value={form.unit_id} onChange={(event) => setForm({ ...form, unit_id: event.target.value })}>
                <option value="">{bengali ? 'একক নির্বাচন করুন' : 'Select a unit'}</option>
                {units.map((unit) => (
                  <option key={unit.id} value={unit.id}>{unit.unit_name} ({unit.unit_symbol})</option>
                ))}
              </select>
            </label>
            <label>
              {bengali ? 'ধরন' : 'Type'}
              <select
                value={form.product_type}
                onChange={(event) => setForm({
                  ...form,
                  product_type: event.target.value as ProductFormState['product_type'],
                  track_inventory: event.target.value === 'goods' && form.track_inventory,
                })}
              >
                <option value="goods">{bengali ? 'পণ্য' : 'Goods'}</option>
                <option value="service">{bengali ? 'সেবা' : 'Service'}</option>
              </select>
            </label>
            <label>
              {bengali ? 'ব্যবসার বিভাগ' : 'Business line'}
              <select value={form.business_line} onChange={(event) => setForm({ ...form, business_line: event.target.value as ProductFormState['business_line'] })}>
                <option value="both">{bengali ? 'উভয়' : 'Both'}</option>
                <option value="electrical">{bengali ? 'ইলেকট্রিক্যাল' : 'Electrical'}</option>
                <option value="interior">{bengali ? 'ইন্টেরিয়র' : 'Interior'}</option>
              </select>
            </label>
            <label>
              {bengali ? 'ব্র্যান্ড' : 'Brand'}
              <input maxLength={100} value={form.brand} onChange={(event) => setForm({ ...form, brand: event.target.value })} />
            </label>
            <label>
              {bengali ? 'মডেল' : 'Model'}
              <input maxLength={100} value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} />
            </label>
            <label>
              {bengali ? 'বারকোড' : 'Barcode'}
              <input maxLength={100} value={form.barcode} onChange={(event) => setForm({ ...form, barcode: event.target.value })} />
            </label>
            <label>
              {bengali ? 'ক্রয় মূল্য' : 'Purchase price'}
              <input type="number" min="0" step="0.01" value={form.purchase_price} onChange={(event) => setForm({ ...form, purchase_price: event.target.value })} />
            </label>
            <label>
              {bengali ? 'বিক্রয় মূল্য' : 'Selling price'}
              <input type="number" min="0" step="0.01" value={form.selling_price} onChange={(event) => setForm({ ...form, selling_price: event.target.value })} />
            </label>
            <label>
              {bengali ? 'ট্যাক্স হার (%)' : 'Tax rate (%)'}
              <input type="number" min="0" max="100" step="0.0001" value={form.tax_rate} onChange={(event) => setForm({ ...form, tax_rate: event.target.value })} />
            </label>
            <label>
              HSN / SAC
              <input maxLength={20} value={form.hsn_sac_code} onChange={(event) => setForm({ ...form, hsn_sac_code: event.target.value })} />
            </label>
            <label>
              {bengali ? 'ন্যূনতম স্টক' : 'Minimum stock'}
              <input type="number" min="0" step="0.001" value={form.min_stock_level} onChange={(event) => setForm({ ...form, min_stock_level: event.target.value })} disabled={form.product_type === 'service'} />
            </label>
            <label className="products-checkbox">
              <input
                type="checkbox"
                checked={form.track_inventory && form.product_type === 'goods'}
                disabled={form.product_type === 'service'}
                onChange={(event) => setForm({ ...form, track_inventory: event.target.checked })}
              />
              {bengali ? 'ইনভেন্টরি ট্র্যাক করুন' : 'Track inventory'}
            </label>
            <label className="products-description">
              {bengali ? 'বিবরণ' : 'Description'}
              <textarea rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
          </div>
          <div className="products-form-actions">
            <button type="submit" className="primary-button" disabled={saving || !units.length}>
              {editingProductId ? <Save size={15} /> : <Plus size={15} />}
              {saving
                ? (bengali ? 'সংরক্ষণ হচ্ছে…' : 'Saving…')
                : editingProductId
                  ? (bengali ? 'পরিবর্তন সংরক্ষণ' : 'Save changes')
                  : (bengali ? 'পণ্য যোগ করুন' : 'Add product')}
            </button>
            {editingProductId && (
              <button type="button" className="products-secondary-button" onClick={resetForm}>
                {bengali ? 'বাতিল' : 'Cancel'}
              </button>
            )}
          </div>
        </form>
      )}

      <section className="products-card">
        <div className="products-card-heading">
          <div>
            <h2>{bengali ? 'পণ্য ক্যাটালগ' : 'Product catalog'}</h2>
            <p>{bengali ? 'নাম, SKU, ব্র্যান্ড বা বারকোড দিয়ে খুঁজুন।' : 'Search by name, SKU, brand, or barcode.'}</p>
          </div>
          <span className="products-count">{visibleProducts.length} {bengali ? 'টি পণ্য' : 'products'}</span>
        </div>
        <div className="products-search">
          <Search size={16} />
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder={bengali ? 'পণ্য খুঁজুন…' : 'Search products…'}
          />
        </div>
        {loadingProducts ? (
          <div className="products-empty">{bengali ? 'লোড হচ্ছে…' : 'Loading products…'}</div>
        ) : !selectedBusinessId ? (
          <div className="products-empty">{bengali ? 'পণ্য দেখতে লগইন করার সময় একটি ব্যবসা নির্বাচন করুন।' : 'Select a business when logging in to view its products.'}</div>
        ) : visibleProducts.length === 0 ? (
          <div className="products-empty">
            {searchText
              ? (bengali ? 'কোনো পণ্য পাওয়া যায়নি।' : 'No products match your search.')
              : (bengali ? 'এখনও কোনো পণ্য যোগ করা হয়নি।' : 'No products have been added yet.')}
          </div>
        ) : (
          <div className="products-table-wrap">
            <table className="products-table">
              <thead>
                <tr>
                  <th>{bengali ? 'পণ্য' : 'PRODUCT'}</th>
                  <th>SKU</th>
                  <th>{bengali ? 'একক' : 'UNIT'}</th>
                  <th>{bengali ? 'ক্রয় মূল্য' : 'PURCHASE'}</th>
                  <th>{bengali ? 'বিক্রয় মূল্য' : 'SELLING'}</th>
                  <th>{bengali ? 'স্ট্যাটাস' : 'STATUS'}</th>
                  <th>{bengali ? 'ছবি / QR' : 'IMAGES / QR'}</th>
                  {canManage && <th>{bengali ? 'কার্যক্রম' : 'ACTIONS'}</th>}
                </tr>
              </thead>
              <tbody>
                {visibleProducts.map((product) => (
                  <tr key={product.id}>
                    <td>
                      <strong>{product.product_name}</strong>
                      <span>{[product.brand, product.model].filter(Boolean).join(' · ') || product.product_type}</span>
                    </td>
                    <td className="products-sku">{product.sku}</td>
                    <td>{product.unit_symbol}</td>
                    <td>{currency(product.purchase_price)}</td>
                    <td>{currency(product.selling_price)}</td>
                    <td>
                      <span className={`products-status ${product.is_active ? 'active' : 'inactive'}`}>
                        {product.is_active
                          ? (bengali ? 'সক্রিয়' : 'Active')
                          : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="products-media-button"
                        onClick={() => openProductMedia(product)}
                      >
                        <QrCode size={14} />
                        {bengali ? 'দেখুন' : 'View'}
                      </button>
                    </td>
                    {canManage && (
                      <td>
                        <div className="products-actions">
                          <button
                            type="button"
                            className="products-icon-button"
                            title={bengali ? 'সম্পাদনা' : 'Edit product'}
                            aria-label={`${bengali ? 'সম্পাদনা' : 'Edit'} ${product.product_name}`}
                            onClick={() => {
                              setEditingProductId(product.id)
                              setForm(toForm(product))
                              setError('')
                            }}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className={`products-icon-button ${product.is_active ? 'danger' : 'positive'}`}
                            title={product.is_active ? 'Deactivate product' : 'Activate product'}
                            aria-label={`${product.is_active ? 'Deactivate' : 'Activate'} ${product.product_name}`}
                            disabled={busyProductId === product.id}
                            onClick={() => void toggleProduct(product)}
                          >
                            <Power size={15} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedProduct && (
        <div
          className="products-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeProductMedia()
          }}
        >
          <section
            className="products-media-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="products-media-title"
          >
            <header className="products-media-heading">
              <div>
                <h2 id="products-media-title">{selectedProduct.product_name}</h2>
                <p>{selectedProduct.sku}{selectedProduct.barcode ? ` · ${selectedProduct.barcode}` : ''}</p>
              </div>
              <button
                type="button"
                className="products-icon-button"
                onClick={closeProductMedia}
                aria-label={bengali ? 'বন্ধ করুন' : 'Close'}
              >
                <X size={17} />
              </button>
            </header>

            <div className="products-media-content">
              <section className="products-qr-card">
                <div className="products-qr-image">
                  <QRCodeSVG
                    value={selectedProduct.barcode?.trim() || selectedProduct.sku}
                    size={190}
                    level="M"
                  />
                </div>
                <h3>{bengali ? 'পণ্যের QR কোড' : 'Product QR code'}</h3>
                <p>
                  {bengali
                    ? 'বারকোড থাকলে সেটি, অন্যথায় SKU কোডটি স্ক্যান হবে।'
                    : 'Scans the barcode when set; otherwise scans the SKU.'}
                </p>
                <code>{selectedProduct.barcode?.trim() || selectedProduct.sku}</code>
              </section>

              <section className="products-image-section">
                <div className="products-image-heading">
                  <div>
                    <h3>{bengali ? 'পণ্যের ছবি' : 'Product images'}</h3>
                    <p>{productImages.length} / 4 · {bengali ? 'প্রতি ছবি সর্বোচ্চ ১ MiB' : 'Up to 1 MiB per image'}</p>
                  </div>
                  {canManage && (
                    <>
                      <input
                        ref={imageInputRef}
                        className="products-image-input"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        onChange={(event) => void handleImageSelection(event)}
                      />
                      <button
                        type="button"
                        className="primary-button products-upload-button"
                        disabled={imageUploading || productImages.length >= 4}
                        onClick={() => imageInputRef.current?.click()}
                      >
                        <ImagePlus size={15} />
                        {imageUploading
                          ? (bengali ? 'আপলোড হচ্ছে…' : 'Uploading…')
                          : (bengali ? 'ছবি যোগ করুন' : 'Add images')}
                      </button>
                    </>
                  )}
                </div>

                {imageError && <div className="products-alert error" role="alert">{imageError}</div>}
                {loadingImages ? (
                  <div className="products-empty">{bengali ? 'ছবি লোড হচ্ছে…' : 'Loading images…'}</div>
                ) : productImages.length === 0 ? (
                  <div className="products-empty">{bengali ? 'এখনও কোনো ছবি যোগ করা হয়নি।' : 'No images added yet.'}</div>
                ) : (
                  <div className="products-image-grid">
                    {productImages.map((image) => (
                      <figure className="products-image-card" key={image.id}>
                        <img src={image.image_url} alt={image.alt_text ?? selectedProduct.product_name} />
                        {image.is_primary && <span className="products-primary-image">{bengali ? 'প্রধান' : 'Primary'}</span>}
                        {canManage && (
                          <button
                            type="button"
                            className="products-image-delete"
                            aria-label={bengali ? 'ছবি মুছুন' : 'Remove image'}
                            title={bengali ? 'ছবি মুছুন' : 'Remove image'}
                            disabled={busyImageId === image.id}
                            onClick={() => void deleteImage(image)}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                        <figcaption>{image.alt_text ?? selectedProduct.product_name}</figcaption>
                      </figure>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}
