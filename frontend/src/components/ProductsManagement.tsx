import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { Check, Grid3X3, ImagePlus, List, Package, Pencil, Plus, Power, QrCode, Save, Search, Trash2, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { inventoryApi, type ProductStockTransaction } from '../api/inventory'
import { productsApi, type BusinessProduct, type ProductImage, type ProductPayload, type ProductUnitOption } from '../api/products'
import { categoriesApi, type ProductCategory } from '../api/categories'
import { brandsApi, type BusinessBrand } from '../api/brands'
import {
  taxApi,
  type BusinessTaxProfileVersionAssignment,
  type ProductTaxAssignment,
} from '../api/tax'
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
  sku: string
  barcode: string
  manufacturer_qr: string
  brand: string
  model: string
  description: string
  hsn_sac_code: string
  catalog_category_id: string
  catalog_subcategory_id: string
  purchase_price: string
  selling_price: string
  tax_rate: string
  track_inventory: boolean
  min_stock_level: string
  unit_id: string
}

interface StockAverageBranch {
  branchId: string
  branchName: string
  quantity: number
  estimatedValue: number
  inputTaxRecoverableQuantity: number
  inputTaxNonRecoverableQuantity: number
  inputTaxRecoverableTaxAmount: number
  unclassifiedQuantity: number
}

interface StockAverageCalculation {
  branches: StockAverageBranch[]
  totalQuantity: number
  totalEstimatedValue: number
  averageUnitPrice: number
  inputTaxRecoverableQuantity: number
  inputTaxNonRecoverableQuantity: number
  inputTaxRecoverableTaxAmount: number
  unclassifiedQuantity: number
}

const emptyStockAverageCalculation: StockAverageCalculation = {
  branches: [],
  totalQuantity: 0,
  totalEstimatedValue: 0,
  averageUnitPrice: 0,
  inputTaxRecoverableQuantity: 0,
  inputTaxNonRecoverableQuantity: 0,
  inputTaxRecoverableTaxAmount: 0,
  unclassifiedQuantity: 0,
}

type StockTaxFilter = 'all' | 'recoverable' | 'nonrecoverable'

function stockQuantityForFilter(
  calculation: StockAverageCalculation | undefined,
  filter: StockTaxFilter,
): number {
  if (!calculation) return 0
  if (filter === 'recoverable') return calculation.inputTaxRecoverableQuantity
  if (filter === 'nonrecoverable') return calculation.inputTaxNonRecoverableQuantity
  return calculation.totalQuantity
}

const NO_TAX_SELECTION = 'no-tax'

const emptyForm: ProductFormState = {
  product_name: '',
  product_type: 'goods',
  sku: '',
  barcode: '',
  manufacturer_qr: '',
  brand: '',
  model: '',
  description: '',
  hsn_sac_code: '',
  catalog_category_id: '',
  catalog_subcategory_id: '',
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
    sku: product.sku,
    barcode: product.barcode ?? '',
    manufacturer_qr: product.manufacturer_qr ?? '',
    brand: product.brand ?? '',
    model: product.model ?? '',
    description: product.description ?? '',
    hsn_sac_code: product.hsn_sac_code ?? '',
    catalog_category_id: product.catalog_category_id ?? '',
    catalog_subcategory_id: product.catalog_subcategory_id ?? '',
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
    manufacturer_qr: form.manufacturer_qr.trim() || null,
    brand: form.brand.trim() || null,
    model: form.model.trim() || null,
    description: form.description.trim() || null,
    hsn_sac_code: form.hsn_sac_code.trim() || null,
    catalog_category_id: form.catalog_category_id || null,
    catalog_subcategory_id: form.catalog_subcategory_id || null,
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
  const [stockAverageData, setStockAverageData] = useState<{
    businessId: string
    refreshKey: number
    calculations: Map<string, StockAverageCalculation>
  }>({ businessId: '', refreshKey: -1, calculations: new Map() })
  const [stockCalculationProductId, setStockCalculationProductId] = useState<string | null>(null)
  const [stockTransactions, setStockTransactions] = useState<{
    productId: string
    businessId: string
    refreshKey: number
    status: 'loading' | 'loaded' | 'error'
    items: ProductStockTransaction[]
    error: string
  } | null>(null)
  const stockTransactionRequestId = useRef(0)
  const [units, setUnits] = useState<ProductUnitOption[]>([])
  const [categories, setCategories] = useState<ProductCategory[]>([])
  const [brandData, setBrandData] = useState<{
    businessId: string
    brands: BusinessBrand[]
    error: string
  } | null>(null)
  const [taxAssignmentData, setTaxAssignmentData] = useState<{
    businessId: string
    assignments: BusinessTaxProfileVersionAssignment[]
    error: string
  } | null>(null)
  const [productTaxAssignmentData, setProductTaxAssignmentData] = useState<{
    businessId: string
    assignments: ProductTaxAssignment[]
    error: string
  } | null>(null)
  const [selectedProduct, setSelectedProduct] = useState<BusinessProduct | null>(null)
  const [selectedQrProduct, setSelectedQrProduct] = useState<BusinessProduct | null>(null)
  const [productImages, setProductImages] = useState<ProductImage[]>([])
  const [completedImageRequestKey, setCompletedImageRequestKey] = useState('')
  const [imageRefreshKey, setImageRefreshKey] = useState(0)
  const [imageError, setImageError] = useState('')
  const [imageUploading, setImageUploading] = useState(false)
  const [busyImageId, setBusyImageId] = useState<string | null>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const productQrImageInputRef = useRef<HTMLInputElement>(null)
  const productQrVideoRef = useRef<HTMLVideoElement>(null)
  const [productQrScannerOpen, setProductQrScannerOpen] = useState(false)
  const [productQrError, setProductQrError] = useState('')
  const [form, setForm] = useState<ProductFormState>(emptyForm)
  const [editingProductId, setEditingProductId] = useState<string | null>(null)
  const [selectedTaxVersionId, setSelectedTaxVersionId] = useState<string | null>(null)
  const [productFormOpen, setProductFormOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [productsView, setProductsView] = useState<'table' | 'card'>('card')
  const [categoryFilterId, setCategoryFilterId] = useState('')
  const [subcategoryFilterId, setSubcategoryFilterId] = useState('')
  const [stockTaxFilter, setStockTaxFilter] = useState<StockTaxFilter>('all')
  const [completedRequestKey, setCompletedRequestKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyProductId, setBusyProductId] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const applyScannedQrValue = useCallback((scannedValue: string) => {
    const qrValue = scannedValue.trim()
    if (!qrValue) {
      setProductQrError(bengali ? 'QR কোডে কোনো তথ্য পাওয়া যায়নি।' : 'The QR code does not contain any data.')
      setProductQrScannerOpen(false)
      return
    }
    if (qrValue.length > 2048) {
      setProductQrError(bengali
        ? 'QR কোডের তথ্য সর্বোচ্চ ২০৪৮ অক্ষরের হতে পারে।'
        : 'QR content cannot be longer than 2048 characters.')
      setProductQrScannerOpen(false)
      return
    }
    const normalizedQrValue = qrValue.toLocaleLowerCase()
    const existingProduct = products.find((product) => (
      product.id !== editingProductId
      && (
        product.barcode?.trim().toLocaleLowerCase() === normalizedQrValue
        || product.manufacturer_qr?.trim() === qrValue
        || product.sku.trim().toLocaleLowerCase() === normalizedQrValue
      )
    ))
    if (existingProduct) {
      setProductQrError(bengali
        ? `এই QR কোডটি ইতিমধ্যে ${existingProduct.product_name} পণ্যে ব্যবহৃত হয়েছে।`
        : `This QR code is already assigned to ${existingProduct.product_name}.`)
      setProductQrScannerOpen(false)
      return
    }
    setForm((current) => ({ ...current, manufacturer_qr: qrValue }))
    setProductQrError('')
    setProductQrScannerOpen(false)
  }, [bengali, editingProductId, products])

  const scanProductQrImage = useCallback(async (file: File) => {
    const imageUrl = URL.createObjectURL(file)
    try {
      const image = new Image()
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('The selected image could not be opened.'))
        image.src = imageUrl
      })

      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('QR scanner image processing is unavailable.')
      context.drawImage(image, 0, 0)
      const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
      const { default: decodeQr } = await import('jsqr')
      const scannedValue = decodeQr(
        imageData.data,
        imageData.width,
        imageData.height,
        { inversionAttempts: 'attemptBoth' },
      )?.data
      if (!scannedValue?.trim()) {
        throw new Error(bengali
          ? 'ছবিতে কোনো QR কোড পাওয়া যায়নি।'
          : 'No QR code was found in the selected image.')
      }
      applyScannedQrValue(scannedValue)
    } catch (caught) {
      setProductQrError(
        caught instanceof Error
          ? caught.message
          : (bengali ? 'QR কোড পড়া যায়নি।' : 'Unable to read the QR code.'),
      )
    } finally {
      URL.revokeObjectURL(imageUrl)
    }
  }, [applyScannedQrValue, bengali])

  useEffect(() => {
    if (!productQrScannerOpen) return

    let cancelled = false
    let animationFrameId: number | null = null
    let stream: MediaStream | null = null

    const stopStream = () => {
      stream?.getTracks().forEach((track) => track.stop())
      if (productQrVideoRef.current) productQrVideoRef.current.srcObject = null
    }

    const startScanner = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(bengali
            ? 'ক্যামেরা পাওয়া যাচ্ছে না। QR ছবিটি আপলোড করুন।'
            : 'Camera access is unavailable. Upload a QR image instead.')
        }

        const { default: decodeQr } = await import('jsqr')
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        })
        if (cancelled) {
          stopStream()
          return
        }

        const video = productQrVideoRef.current
        if (!video) throw new Error('QR scanner camera view is unavailable.')
        video.srcObject = stream
        await video.play()

        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) throw new Error('QR scanner image processing is unavailable.')
        let lastScanAt = 0
        const scanFrame = () => {
          if (cancelled) return
          const now = performance.now()
          if (
            video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
            && now - lastScanAt >= 120
          ) {
            lastScanAt = now
            try {
              canvas.width = video.videoWidth
              canvas.height = video.videoHeight
              context.drawImage(video, 0, 0, canvas.width, canvas.height)
              const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
              const scannedValue = decodeQr(
                imageData.data,
                imageData.width,
                imageData.height,
                { inversionAttempts: 'attemptBoth' },
              )?.data.trim()
              if (scannedValue) {
                applyScannedQrValue(scannedValue)
                return
              }
            } catch (caught) {
              if (!cancelled) {
                setProductQrError(
                  caught instanceof Error
                    ? caught.message
                    : (bengali ? 'QR কোড পড়া যায়নি।' : 'Unable to read the QR code.'),
                )
                setProductQrScannerOpen(false)
              }
              return
            }
          }
          animationFrameId = window.requestAnimationFrame(scanFrame)
        }
        scanFrame()
      } catch (caught) {
        if (!cancelled) {
          setProductQrError(
            caught instanceof Error
              ? caught.message
              : (bengali ? 'স্ক্যানার চালু করা যায়নি।' : 'Unable to start the QR scanner.'),
          )
          setProductQrScannerOpen(false)
        }
      }
    }

    void startScanner()
    return () => {
      cancelled = true
      if (animationFrameId !== null) window.cancelAnimationFrame(animationFrameId)
      stopStream()
    }
  }, [applyScannedQrValue, bengali, productQrScannerOpen])

  useEffect(() => {
    if (!selectedBusinessId) return

    let current = true
    const requestKey = `${selectedBusinessId}:${refreshKey}`
    void Promise.all([
      productsApi.getProducts(selectedBusinessId),
      productsApi.getUnits(selectedBusinessId),
      categoriesApi.getActiveCategories(),
    ])
      .then(([productResponse, unitResponse, categoryResponse]) => {
        if (!current) return
        setProducts(productResponse.products)
        setUnits(unitResponse.units)
        setCategories(categoryResponse.categories)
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
    if (!selectedBusinessId) return

    let current = true
    void brandsApi.getBusinessBrands(selectedBusinessId)
      .then(({ brands: businessBrands }) => {
        if (current) {
          setBrandData({
            businessId: selectedBusinessId,
            brands: businessBrands,
            error: '',
          })
        }
      })
      .catch((requestError: unknown) => {
        if (current) {
          setBrandData({
            businessId: selectedBusinessId,
            brands: [],
            error: getErrorMessage(requestError),
          })
        }
      })

    return () => {
      current = false
    }
  }, [selectedBusinessId])

  const currentBrandData = brandData?.businessId === selectedBusinessId
    ? brandData
    : null
  const brands = currentBrandData?.brands ?? []
  const brandsLoading = Boolean(selectedBusinessId) && !currentBrandData
  const brandsError = currentBrandData?.error ?? ''

  useEffect(() => {
    if (!selectedBusinessId) return

    let current = true
    void taxApi.listBusinessProfileVersionAssignments(selectedBusinessId)
      .then((assignments) => {
        if (current) {
          setTaxAssignmentData({
            businessId: selectedBusinessId,
            assignments,
            error: '',
          })
        }
      })
      .catch((requestError: unknown) => {
        if (current) {
          setTaxAssignmentData({
            businessId: selectedBusinessId,
            assignments: [],
            error: getErrorMessage(requestError),
          })
        }
      })

    return () => {
      current = false
    }
  }, [selectedBusinessId])

  useEffect(() => {
    if (!selectedBusinessId) return

    let current = true
    void taxApi.listProductTaxAssignments(selectedBusinessId)
      .then((assignments) => {
        if (current) {
          setProductTaxAssignmentData({
            businessId: selectedBusinessId,
            assignments,
            error: '',
          })
        }
      })
      .catch((requestError: unknown) => {
        if (current) {
          setProductTaxAssignmentData({
            businessId: selectedBusinessId,
            assignments: [],
            error: getErrorMessage(requestError),
          })
        }
      })

    return () => {
      current = false
    }
  }, [selectedBusinessId])

  const currentTaxAssignmentData = taxAssignmentData?.businessId === selectedBusinessId
    ? taxAssignmentData
    : null
  const taxAssignments = currentTaxAssignmentData?.assignments ?? []
  const taxAssignmentsLoading = Boolean(selectedBusinessId) && !currentTaxAssignmentData
  const taxAssignmentsError = currentTaxAssignmentData?.error ?? ''
  const activeBusinessTaxVersions = taxAssignments.filter((assignment) => (
    assignment.is_active
    && assignment.version_status === 'active'
    && Number.isFinite(Number(assignment.total_rate))
    && Number(assignment.total_rate) >= 0
    && Number(assignment.total_rate) <= 100
  ))
  const currentProductTaxAssignmentData = productTaxAssignmentData?.businessId === selectedBusinessId
    ? productTaxAssignmentData
    : null
  const productTaxAssignmentsLoading = Boolean(selectedBusinessId) && !currentProductTaxAssignmentData
  const productTaxAssignmentsError = currentProductTaxAssignmentData?.error ?? ''
  const currentProductTaxAssignment = currentProductTaxAssignmentData?.assignments.find(
    (assignment) => assignment.product_id === editingProductId,
  )
  const currentEffectiveTaxVersionId = currentProductTaxAssignment?.effective_tax_profile_version_id
    ?? currentProductTaxAssignment?.tax_profile_version_id
    ?? ''
  const currentEffectiveTaxRate = currentProductTaxAssignment?.effective_total_rate
    ?? currentProductTaxAssignment?.total_rate
  const currentTaxChoice = selectedTaxVersionId
    ?? (currentEffectiveTaxVersionId || NO_TAX_SELECTION)
  const selectedBusinessTaxVersion = activeBusinessTaxVersions.find(
    (assignment) => assignment.tax_profile_version_id === currentTaxChoice,
  )
  const selectedProductTaxRate = currentTaxChoice === NO_TAX_SELECTION
    ? 0
    : selectedBusinessTaxVersion
      ? Number(selectedBusinessTaxVersion.total_rate)
      : currentTaxChoice === currentEffectiveTaxVersionId
        && currentEffectiveTaxRate !== null
        && currentEffectiveTaxRate !== undefined
        ? Number(currentEffectiveTaxRate)
        : 0
  const currentEffectiveTaxCode = currentProductTaxAssignment?.effective_tax_type_code
    ?? currentProductTaxAssignment?.tax_type_code
    ?? 'Current tax'
  const currentTaxChoiceLabel = `${currentEffectiveTaxCode} : ${Number(currentEffectiveTaxRate ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%`

  useEffect(() => {
    if (!selectedBusinessId) return

    let current = true
    void inventoryApi.getInventory()
      .then(({ items }) => {
        if (!current) return

        const branchesByProduct = new Map<string, Map<string, StockAverageBranch>>()
        for (const item of items) {
          if (item.available_quantity <= 0) continue

          const branches = branchesByProduct.get(item.product_id) ?? new Map<string, StockAverageBranch>()
          const branch = branches.get(item.branch_id) ?? {
            branchId: item.branch_id,
            branchName: item.branch_name,
            quantity: 0,
            estimatedValue: 0,
            inputTaxRecoverableQuantity: 0,
            inputTaxNonRecoverableQuantity: 0,
            inputTaxRecoverableTaxAmount: 0,
            unclassifiedQuantity: 0,
          }
          branch.quantity += item.available_quantity
          branch.estimatedValue += item.estimated_purchase_value
          branch.inputTaxRecoverableQuantity += item.input_tax_recoverable_quantity
          branch.inputTaxNonRecoverableQuantity += item.input_tax_non_recoverable_quantity
          branch.inputTaxRecoverableTaxAmount += item.input_tax_recoverable_tax_amount
          branch.unclassifiedQuantity += item.unclassified_quantity
          branches.set(item.branch_id, branch)
          branchesByProduct.set(item.product_id, branches)
        }

        const calculations = new Map<string, StockAverageCalculation>()
        for (const [productId, branchesById] of branchesByProduct) {
          const branches = Array.from(branchesById.values())
            .sort((left, right) => left.branchName.localeCompare(right.branchName))
          const totalQuantity = branches.reduce((total, branch) => total + branch.quantity, 0)
          const totalEstimatedValue = branches.reduce((total, branch) => total + branch.estimatedValue, 0)
          if (totalQuantity > 0) {
            calculations.set(productId, {
              branches,
              totalQuantity,
              totalEstimatedValue,
              averageUnitPrice: totalEstimatedValue / totalQuantity,
              inputTaxRecoverableQuantity: branches.reduce(
                (total, branch) => total + branch.inputTaxRecoverableQuantity,
                0,
              ),
              inputTaxNonRecoverableQuantity: branches.reduce(
                (total, branch) => total + branch.inputTaxNonRecoverableQuantity,
                0,
              ),
              inputTaxRecoverableTaxAmount: branches.reduce(
                (total, branch) => total + branch.inputTaxRecoverableTaxAmount,
                0,
              ),
              unclassifiedQuantity: branches.reduce(
                (total, branch) => total + branch.unclassifiedQuantity,
                0,
              ),
            })
          }
        }
        setStockAverageData({ businessId: selectedBusinessId, refreshKey, calculations })
      })
      .catch((requestError: unknown) => {
        if (current) setError(getErrorMessage(requestError))
      })

    return () => {
      current = false
    }
  }, [refreshKey, selectedBusinessId])

  const stockCalculationsByProduct = stockAverageData.businessId === selectedBusinessId
    && stockAverageData.refreshKey === refreshKey
    ? stockAverageData.calculations
    : null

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
  const selectedCategory = categories.find((category) => category.id === form.catalog_category_id)
  const availableSubcategories = selectedCategory?.subcategories ?? []
  const selectedFilterCategory = categories.find((category) => category.id === categoryFilterId)
  const filterSubcategories = selectedFilterCategory?.subcategories ?? []
  const categoryNames = useMemo(
    () => new Map(categories.map((category) => [category.id, category.category_name])),
    [categories],
  )
  const subcategoryNames = useMemo(
    () => new Map(categories.flatMap((category) => (
      category.subcategories.map((subcategory) => [subcategory.id, subcategory.subcategory_name] as const)
    ))),
    [categories],
  )
  const visibleProducts = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    return products.filter((product) => {
      if (categoryFilterId && product.catalog_category_id !== categoryFilterId) return false
      if (subcategoryFilterId && product.catalog_subcategory_id !== subcategoryFilterId) return false
      if (
        stockCalculationsByProduct
        && stockTaxFilter !== 'all'
        && stockQuantityForFilter(
          stockCalculationsByProduct.get(product.id),
          stockTaxFilter,
        ) <= 0
      ) return false
      if (!query) return true
      return [
        product.product_name,
        product.sku,
        product.barcode,
        product.manufacturer_qr,
        product.brand,
        product.model,
        categoryNames.get(product.catalog_category_id ?? ''),
        subcategoryNames.get(product.catalog_subcategory_id ?? ''),
      ].some((value) => value?.toLowerCase().includes(query))
    })
  }, [
    categoryFilterId,
    categoryNames,
    products,
    searchText,
    stockCalculationsByProduct,
    stockTaxFilter,
    subcategoryFilterId,
    subcategoryNames,
  ])
  const hasCatalogFilters = Boolean(
    searchText.trim()
    || categoryFilterId
    || subcategoryFilterId
    || stockTaxFilter !== 'all',
  )

  const resetForm = useCallback(() => {
    setEditingProductId(null)
    setSelectedTaxVersionId(NO_TAX_SELECTION)
    setProductFormOpen(false)
    setProductQrScannerOpen(false)
    setProductQrError('')
    setForm({ ...emptyForm, unit_id: units[0]?.id ?? '' })
  }, [units])

  useEffect(() => {
    if (!productFormOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) resetForm()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [productFormOpen, resetForm, saving])

  const openNewProductForm = () => {
    resetForm()
    setError('')
    setNotice('')
    setProductFormOpen(true)
  }

  const submitProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedBusinessId) return

    setSaving(true)
    setError('')
    setNotice('')
    try {
      const selectedProfile = activeBusinessTaxVersions.find(
        (assignment) => assignment.tax_profile_version_id === currentTaxChoice,
      )
      const existingAssignment = editingProductId
        ? currentProductTaxAssignment
        : undefined
      const effectiveVersionId = existingAssignment?.effective_tax_profile_version_id
        ?? existingAssignment?.tax_profile_version_id
        ?? ''
      const selectedTaxWouldChange = currentTaxChoice === NO_TAX_SELECTION
        ? Boolean(
          effectiveVersionId
          || existingAssignment?.assignment_id
          || existingAssignment?.effective_mapping_rule_id,
        )
        : Boolean(selectedProfile && selectedProfile.tax_profile_version_id !== effectiveVersionId)
      const existingProduct = editingProductId
        ? products.find((product) => product.id === editingProductId)
        : undefined
      const categoryChanged = Boolean(existingProduct
        && existingProduct.catalog_category_id !== (form.catalog_category_id || null))
      const taxCriteriaChanged = Boolean(existingProduct && (
        categoryChanged
        || (existingProduct.hsn_sac_code ?? '').trim() !== form.hsn_sac_code.trim()
      ))

      if (!editingProductId || (!categoryChanged && (selectedTaxWouldChange || taxCriteriaChanged))) {
        const { data: preview } = await taxApi.previewMapping(selectedBusinessId, {
          product_id: editingProductId ?? undefined,
          hsn_sac_code: form.hsn_sac_code.trim() || undefined,
          category_id: form.catalog_category_id || undefined,
        })
        if (
          preview.matched
          && preview.tax_profile_version_id !== selectedProfile?.tax_profile_version_id
          && preview.manual_override_allowed !== true
        ) {
          throw new Error(
            bengali
              ? 'বর্তমান স্বয়ংক্রিয় ট্যাক্স ম্যাপিং পণ্য-নির্দিষ্ট হার পরিবর্তনের অনুমতি দেয় না।'
              : 'The matching automatic tax mapping does not allow a product-specific tax override.',
          )
        }
      }

      const payload = {
        ...toPayload(form),
        tax_rate: selectedProductTaxRate,
      }
      let savedProduct: BusinessProduct
      if (editingProductId) {
        savedProduct = await productsApi.updateProduct(selectedBusinessId, editingProductId, payload)
      } else {
        savedProduct = await productsApi.createProduct(selectedBusinessId, payload)
      }

      if (currentTaxChoice === NO_TAX_SELECTION || selectedProfile) {
        try {
          if (categoryChanged) {
            const { data: preview } = await taxApi.previewMapping(selectedBusinessId, {
              product_id: savedProduct.id,
              hsn_sac_code: form.hsn_sac_code.trim() || undefined,
              category_id: form.catalog_category_id || undefined,
            })
            if (
              preview.matched
              && preview.tax_profile_version_id !== selectedProfile?.tax_profile_version_id
              && preview.manual_override_allowed !== true
            ) {
              throw new Error(
                bengali
                  ? 'পণ্য সংরক্ষিত হয়েছে, কিন্তু নতুন ক্যাটাগরির স্বয়ংক্রিয় ট্যাক্স ম্যাপিং হার পরিবর্তনের অনুমতি দেয় না।'
                  : 'The product was saved, but its new category tax mapping does not allow a product-specific override.',
              )
            }
          }

          const assignments = await taxApi.listProductTaxAssignments(selectedBusinessId)
          const savedProductAssignment = assignments.find(
            (assignment) => assignment.product_id === savedProduct.id,
          )
          const effectiveSavedVersionId = savedProductAssignment?.effective_tax_profile_version_id
            ?? savedProductAssignment?.tax_profile_version_id
            ?? ''

          if (currentTaxChoice === NO_TAX_SELECTION) {
            if (savedProductAssignment?.assignment_id) {
              await taxApi.unassignProductTax(selectedBusinessId, savedProduct.id)
            }
            if (savedProductAssignment?.effective_mapping_rule_id) {
              if (!savedProductAssignment.effective_rule_set_id) {
                throw new Error('The matched automatic tax mapping has no rule-set identifier.')
              }
              await taxApi.excludeProductFromTaxMappingRuleSet(
                selectedBusinessId,
                savedProductAssignment.effective_rule_set_id,
                savedProduct.id,
              )
            }
          } else if (
            selectedProfile
            && selectedProfile.tax_profile_version_id !== effectiveSavedVersionId
          ) {
            await taxApi.assignProductTax(selectedBusinessId, {
              product_id: savedProduct.id,
              tax_profile_id: selectedProfile.tax_profile_id,
              tax_profile_version_id: selectedProfile.tax_profile_version_id,
              assignment_source: 'manual',
              is_manual_override: true,
            })
            if (savedProductAssignment?.effective_mapping_rule_id) {
              if (!savedProductAssignment.effective_rule_set_id) {
                throw new Error('The matched automatic tax mapping has no rule-set identifier.')
              }
              await taxApi.excludeProductFromTaxMappingRuleSet(
                selectedBusinessId,
                savedProductAssignment.effective_rule_set_id,
                savedProduct.id,
              )
            }
          }

          const refreshedAssignments = await taxApi.listProductTaxAssignments(selectedBusinessId)
          setProductTaxAssignmentData({
            businessId: selectedBusinessId,
            assignments: refreshedAssignments,
            error: '',
          })
        } catch (taxError) {
          try {
            const refreshedAssignments = await taxApi.listProductTaxAssignments(selectedBusinessId)
            setProductTaxAssignmentData({
              businessId: selectedBusinessId,
              assignments: refreshedAssignments,
              error: '',
            })
          } catch (refreshError) {
            setProductTaxAssignmentData({
              businessId: selectedBusinessId,
              assignments: [],
              error: getErrorMessage(refreshError),
            })
          }
          throw new Error(
            `${bengali
              ? 'পণ্য সংরক্ষিত হয়েছে, কিন্তু ট্যাক্স অ্যাসাইনমেন্ট আপডেট করা যায়নি:'
              : 'Product was saved, but its tax assignment could not be applied:'} ${getErrorMessage(taxError)}`,
          )
        }
      }

      setNotice(editingProductId
        ? (bengali ? 'পণ্য আপডেট করা হয়েছে।' : 'Product updated.')
        : (bengali ? 'পণ্য যোগ করা হয়েছে।' : 'Product added.'))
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
        if (created.is_primary) {
          setProducts((current) => current.map((product) => (
            product.id === selectedProduct.id
              ? { ...product, primary_image_url: created.image_url }
              : product
          )))
        }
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
      setRefreshKey((key) => key + 1)
    } catch (requestError) {
      setImageError(getErrorMessage(requestError))
    } finally {
      setBusyImageId(null)
    }
  }

  const setPrimaryImage = async (image: ProductImage) => {
    if (!selectedProduct || !selectedBusinessId || image.is_primary) return

    setBusyImageId(image.id)
    setImageError('')
    try {
      const updatedImage = await productsApi.setProductImagePrimary(
        selectedBusinessId,
        selectedProduct.id,
        image.id,
      )
      setProductImages((current) => current.map((item) => ({
        ...item,
        is_primary: item.id === updatedImage.id,
      })))
      setProducts((current) => current.map((product) => (
        product.id === selectedProduct.id
          ? { ...product, primary_image_url: updatedImage.image_url }
          : product
      )))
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

  const formatStockQuantity = (quantity: number, unitSymbol: string, decimalPlaces: number) => (
    `${Number(quantity).toLocaleString('en-IN', { maximumFractionDigits: decimalPlaces })} ${unitSymbol}`
  )

  const stockMovementLabel = (movementType: ProductStockTransaction['movement_type']) => {
    if (movementType === 'purchase_in') return bengali ? 'ক্রয়' : 'Purchase'
    if (movementType === 'opening_in') return bengali ? 'প্রারম্ভিক স্টক' : 'Opening stock'
    return bengali ? 'বিক্রয়' : 'Sale'
  }

  const stockSourceLabel = (movementType: string) => {
    if (movementType === 'purchase_in') return bengali ? 'ক্রয়' : 'Purchase'
    if (movementType === 'sales_return_in') return bengali ? 'বিক্রয় ফেরত' : 'Sales return'
    if (movementType === 'adjustment_in') return bengali ? 'স্টক সমন্বয়' : 'Stock adjustment'
    if (movementType === 'opening_in') return bengali ? 'প্রারম্ভিক স্টক' : 'Opening stock'
    if (movementType === 'transfer_in') return bengali ? 'স্টক স্থানান্তর' : 'Stock transfer'
    return movementType.replace(/_/g, ' ')
  }

  const stockAvailabilityClass = (availableQuantity: number, totalQuantity: number) => {
    if (availableQuantity <= 0) return 'products-transaction-available-empty'
    if (availableQuantity >= totalQuantity) return 'products-transaction-available-full'
    return 'products-transaction-available-partial'
  }

  const stockCalculationProduct = stockCalculationProductId
    ? products.find((product) => product.id === stockCalculationProductId)
    : null
  const selectedStockCalculation = stockCalculationProductId
    ? stockCalculationsByProduct?.get(stockCalculationProductId)
      ?? (stockCalculationProduct?.track_inventory ? emptyStockAverageCalculation : undefined)
    : null
  const selectedStockTransactions = stockTransactions?.productId === stockCalculationProductId
    && stockTransactions.businessId === selectedBusinessId
    && stockTransactions.refreshKey === refreshKey
    ? stockTransactions
    : null
  const stockBalanceAfterMovement = useMemo(() => {
    const balanceByTransactionId = new Map<string, number>()
    if (selectedStockTransactions?.status !== 'loaded') return balanceByTransactionId

    const chronologicalTransactions = [...selectedStockTransactions.items].sort((left, right) => {
      const timeDifference = new Date(left.movement_at).getTime() - new Date(right.movement_at).getTime()
      return timeDifference || left.transaction_id.localeCompare(right.transaction_id)
    })
    const runningBalanceByBranch = new Map<string, number>()

    for (const transaction of chronologicalTransactions) {
      const quantity = Number(transaction.quantity)
      const currentBalance = runningBalanceByBranch.get(transaction.branch_id) ?? 0
      const nextBalance = transaction.movement_type === 'sale_out'
        ? currentBalance - quantity
        : currentBalance + quantity
      runningBalanceByBranch.set(transaction.branch_id, nextBalance)
      balanceByTransactionId.set(transaction.transaction_id, nextBalance)
    }

    return balanceByTransactionId
  }, [selectedStockTransactions])
  const purchaseAndOpeningTransactions = selectedStockTransactions?.status === 'loaded'
    ? selectedStockTransactions.items.filter(
      (transaction) => transaction.movement_type === 'purchase_in' || transaction.movement_type === 'opening_in',
    )
    : []
  const saleTransactions = selectedStockTransactions?.status === 'loaded'
    ? selectedStockTransactions.items.filter((transaction) => transaction.movement_type === 'sale_out')
    : []
  const summarizeStockTransactions = (transactions: ProductStockTransaction[]) => {
    const quantitiesByUnit = new Map<string, {
      quantity: number
      decimalPlaces: number
      unitSymbol: string
    }>()
    let cost = 0

    for (const transaction of transactions) {
      const unitKey = `${transaction.unit_symbol}:${transaction.unit_decimal_places}`
      const unit = quantitiesByUnit.get(unitKey) ?? {
        quantity: 0,
        decimalPlaces: transaction.unit_decimal_places,
        unitSymbol: transaction.unit_symbol,
      }
      unit.quantity += Number(transaction.quantity)
      cost += Number(transaction.total_cost)
      quantitiesByUnit.set(unitKey, unit)
    }

    return {
      quantity: Array.from(quantitiesByUnit.values())
        .map((unit) => formatStockQuantity(unit.quantity, unit.unitSymbol, unit.decimalPlaces))
        .join(', ') || '0',
      cost,
    }
  }
  const purchaseAndOpeningTotals = summarizeStockTransactions(purchaseAndOpeningTransactions)
  const saleTotals = summarizeStockTransactions(saleTransactions)

  const openStockCalculation = async (productId: string) => {
    const requestId = ++stockTransactionRequestId.current
    setStockCalculationProductId(productId)
    setStockTransactions({
      productId,
      businessId: selectedBusinessId,
      refreshKey,
      status: 'loading',
      items: [],
      error: '',
    })
    try {
      const { transactions } = await inventoryApi.getProductStockTransactions(productId)
      if (stockTransactionRequestId.current !== requestId) return
      setStockTransactions({
        productId,
        businessId: selectedBusinessId,
        refreshKey,
        status: 'loaded',
        items: transactions,
        error: '',
      })
    } catch (requestError) {
      if (stockTransactionRequestId.current !== requestId) return
      setStockTransactions({
        productId,
        businessId: selectedBusinessId,
        refreshKey,
        status: 'error',
        items: [],
        error: getErrorMessage(requestError),
      })
    }
  }

  const closeStockCalculation = () => {
    stockTransactionRequestId.current += 1
    setStockCalculationProductId(null)
  }

  const editingProduct = editingProductId
    ? products.find((product) => product.id === editingProductId)
    : null

  return (
    <section className="products-page">
      <header className="products-heading">
        <div>
          <span className="products-eyebrow">{bengali ? 'পণ্য ক্যাটালগ' : 'PRODUCT CATALOG'}</span>
          <h1><Package size={22} />{bengali ? 'পণ্য' : 'Products'}</h1>
          <p>
            {bengali
              ? 'ব্যবসার পণ্য ক্যাটালগ পরিচালনা করুন। স্টক শাখাভিত্তিকভাবে সংরক্ষিত হয়।'
              : 'Manage the business product catalog. Stock is recorded separately by branch.'}
          </p>
        </div>
        {canManage && selectedBusinessId && (
          <button type="button" className="primary-button" onClick={openNewProductForm}>
            <Plus size={15} />
            {bengali ? 'নতুন পণ্য' : 'Add product'}
          </button>
        )}
      </header>

      {error && <div className="products-alert error" role="alert">{error}</div>}
      {notice && <div className="products-alert success" role="status">{notice}</div>}

      {canManage && selectedBusinessId && productFormOpen && (
        <div
          className="products-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget && !saving) resetForm()
          }}
        >
          <section
            className="products-form-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="products-form-title"
          >
            <header className="products-media-heading">
              <div>
                <h2 id="products-form-title">
                  {editingProduct ? (bengali ? 'পণ্য সম্পাদনা' : 'Edit product') : (bengali ? 'নতুন পণ্য' : 'Add product')}
                </h2>
                <p>{bengali
                  ? 'SKU স্বয়ংক্রিয়ভাবে তৈরি হবে। প্রস্তুতকারকের QR আলাদাভাবে সংরক্ষিত হবে।'
                  : 'SKU is generated automatically. The manufacturer QR is stored separately.'}</p>
              </div>
              <button type="button" className="products-icon-button" onClick={resetForm} disabled={saving} aria-label={bengali ? 'বন্ধ করুন' : 'Close'}>
                <X size={16} />
              </button>
            </header>
            <form className="products-form" onSubmit={submitProduct}>
              {error && <div className="products-alert error" role="alert">{error}</div>}
              <div className="products-form-grid">
            <label>
              {bengali ? 'পণ্যের নাম *' : 'Product name *'}
              <input autoFocus required maxLength={200} value={form.product_name} onChange={(event) => setForm({ ...form, product_name: event.target.value })} />
            </label>
            <div className="products-sku-field">
              <label htmlFor="product-sku">
                {bengali ? 'SKU (স্বয়ংক্রিয়)' : 'SKU (auto-generated)'}
              </label>
              <div className="products-code-entry">
                <input
                  id="product-sku"
                  disabled
                  value={form.sku}
                  placeholder={bengali ? 'সংরক্ষণের পর তৈরি হবে' : 'Generated on save'}
                />
                <input
                  ref={productQrImageInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0]
                    event.currentTarget.value = ''
                    if (file) void scanProductQrImage(file)
                  }}
                />
                {form.manufacturer_qr ? (
                  <div className="products-qr-scanned" role="status">
                    <span><Check size={14} /> {bengali ? 'QR কোড স্ক্যান হয়েছে' : 'QR code scanned'}</span>
                    <code>{form.manufacturer_qr}</code>
                    <button
                      type="button"
                      className="products-qr-remove"
                      onClick={() => {
                        setForm((current) => ({ ...current, manufacturer_qr: '' }))
                        setProductQrError('')
                      }}
                      aria-label={bengali ? 'স্ক্যান করা QR সরান' : 'Remove scanned QR'}
                    >
                      <X size={14} /> {bengali ? 'সরান' : 'Remove'}
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="products-code-scan-button"
                      onClick={() => {
                        setProductQrError('')
                        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
                          setProductQrError(bengali
                            ? 'ক্যামেরা স্ক্যানের জন্য HTTPS প্রয়োজন। QR ছবিটি আপলোড করুন।'
                            : 'Camera scanning requires HTTPS. Upload the QR image instead.')
                          return
                        }
                        setProductQrScannerOpen((open) => !open)
                      }}
                      aria-pressed={productQrScannerOpen}
                    >
                      <QrCode size={14} />
                      {productQrScannerOpen
                        ? (bengali ? 'স্ক্যান বন্ধ করুন' : 'Stop scan')
                        : (bengali ? 'QR স্ক্যান' : 'Scan QR')}
                    </button>
                    <button
                      type="button"
                      className="products-code-scan-button"
                      onClick={() => {
                        setProductQrError('')
                        setProductQrScannerOpen(false)
                        productQrImageInputRef.current?.click()
                      }}
                    >
                      {bengali ? 'QR ছবি' : 'Upload QR'}
                    </button>
                  </>
                )}
              </div>
              <small>
                {bengali
                  ? 'SKU স্বয়ংক্রিয়ভাবে তৈরি হয়। প্রস্তুতকারকের QR আলাদাভাবে সংরক্ষণ করে বিক্রির সময় স্ক্যান করা যাবে।'
                  : 'SKU is generated by the system. The manufacturer QR is stored separately and can be scanned during sales.'}
              </small>
            </div>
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
              {bengali ? 'ব্র্যান্ড' : 'Brand'}
              <select
                value={form.brand}
                onChange={(event) => setForm({ ...form, brand: event.target.value })}
                disabled={brandsLoading}
              >
                <option value="">
                  {brandsLoading
                    ? (bengali ? 'লোড হচ্ছে…' : 'Loading brands…')
                    : (bengali ? 'ব্র্যান্ড নির্বাচন করুন' : 'Select a brand')}
                </option>
                {brands.filter((brand) => brand.is_active).map((brand) => (
                  <option
                    key={brand.id}
                    value={brand.brand_name.toLocaleLowerCase() === form.brand.toLocaleLowerCase()
                      ? form.brand
                      : brand.brand_name}
                  >
                    {brand.brand_name}
                  </option>
                ))}
                {form.brand && !brands.some((brand) => (
                  brand.is_active
                  && brand.brand_name.toLocaleLowerCase() === form.brand.toLocaleLowerCase()
                )) && (
                  <option value={form.brand}>
                    {form.brand} ({bengali ? 'বর্তমান' : 'current'})
                  </option>
                )}
              </select>
              {brandsError && (
                <small className="products-alert error" role="alert">{brandsError}</small>
              )}
            </label>
            <label>
              {bengali ? 'মডেল' : 'Model'}
              <input maxLength={100} value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} />
            </label>
            <div className="products-sku-field">
              <label htmlFor="product-barcode">{bengali ? 'বারকোড' : 'Barcode'}</label>
              <input
                id="product-barcode"
                maxLength={100}
                value={form.barcode}
                onChange={(event) => {
                  setForm({ ...form, barcode: event.target.value })
                }}
              />
            </div>
            <label>
              {bengali ? 'প্রত্যাশিত ক্রয় মূল্য' : 'Expected purchase price (Without tax)'}
              <input type="number" min="0" step="0.01" value={form.purchase_price} onChange={(event) => setForm({ ...form, purchase_price: event.target.value })} />
            </label>
            <label>
              {bengali ? 'বিক্রয় মূল্য' : 'Selling price (Without tax)'}
              <input type="number" min="0" step="0.01" value={form.selling_price} onChange={(event) => setForm({ ...form, selling_price: event.target.value })} />
            </label>
            <label>
              {bengali ? 'ট্যাক্স হার (%)' : 'Tax rate (%)'}
              <select
                value={currentTaxChoice}
                onChange={(event) => setSelectedTaxVersionId(event.target.value)}
                disabled={
                  taxAssignmentsLoading
                  || Boolean(taxAssignmentsError)
                  || productTaxAssignmentsLoading
                  || Boolean(productTaxAssignmentsError)
                }
              >
                <option value="" disabled>
                  {taxAssignmentsLoading
                    ? (bengali ? 'লোড হচ্ছে…' : 'Loading assigned tax rates…')
                    : activeBusinessTaxVersions.length > 0
                      ? (bengali ? 'ট্যাক্সের ধরন কোড : মোট হার' : 'Tax Types Code : Total Rate')
                      : (bengali ? 'কোনো সক্রিয় নির্ধারিত হার নেই' : 'No active assigned tax rates')}
                </option>
                <option className="products-no-tax-option" value={NO_TAX_SELECTION}>
                  No Tax selected : 0%
                </option>
                {activeBusinessTaxVersions.map((assignment) => (
                  <option key={assignment.tax_profile_version_id} value={assignment.tax_profile_version_id}>
                    {assignment.tax_type_code} : {Number(assignment.total_rate).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%
                  </option>
                ))}
                {currentTaxChoice !== NO_TAX_SELECTION
                  && !activeBusinessTaxVersions.some(
                    (assignment) => assignment.tax_profile_version_id === currentTaxChoice,
                  )
                  && (
                    <option value={currentTaxChoice}>
                      {currentTaxChoiceLabel}
                      {' '}({editingProductId
                        ? (bengali ? 'বর্তমান, নির্ধারিত নয়' : 'current, not assigned')
                        : (bengali ? 'ডিফল্ট, নির্ধারিত নয়' : 'default, not assigned')})
                    </option>
                  )}
              </select>
              {taxAssignmentsError || productTaxAssignmentsError ? (
                <small className="products-alert error" role="alert">
                  {taxAssignmentsError || productTaxAssignmentsError}
                </small>
              ) : !taxAssignmentsLoading && activeBusinessTaxVersions.length === 0 ? (
                <small>
                  {bengali
                    ? 'No Tax নির্বাচন করুন অথবা Tax Configuration > Business Assignments-এ একটি সক্রিয় প্রোফাইল নির্ধারণ করুন।'
                    : 'Choose No Tax or assign an active profile in Tax Configuration > Business Assignments.'}
                </small>
              ) : null}
            </label>
            <label>
              HSN / SAC
              <input maxLength={20} value={form.hsn_sac_code} onChange={(event) => setForm({ ...form, hsn_sac_code: event.target.value })} />
            </label>
            <label>
              {bengali ? 'ক্যাটাগরি' : 'Category'}
              <select
                value={form.catalog_category_id}
                onChange={(event) => setForm({
                  ...form,
                  catalog_category_id: event.target.value,
                  catalog_subcategory_id: '',
                })}
              >
                <option value="">{bengali ? 'ক্যাটাগরি নির্বাচন করুন' : 'Select a category'}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.category_name}</option>
                ))}
              </select>
            </label>
            <label>
              {bengali ? 'সাব-ক্যাটাগরি' : 'Sub-category'}
              <select
                value={form.catalog_subcategory_id}
                onChange={(event) => setForm({ ...form, catalog_subcategory_id: event.target.value })}
                disabled={!form.catalog_category_id || availableSubcategories.length === 0}
              >
                <option value="">
                  {!form.catalog_category_id
                    ? (bengali ? 'আগে ক্যাটাগরি নির্বাচন করুন' : 'Select a category first')
                    : (bengali ? 'সাব-ক্যাটাগরি নির্বাচন করুন' : 'Select a sub-category')}
                </option>
                {availableSubcategories.map((subcategory) => (
                  <option key={subcategory.id} value={subcategory.id}>{subcategory.subcategory_name}</option>
                ))}
              </select>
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
          {productQrError && (
            <div className="products-alert error" role="status">{productQrError}</div>
          )}
          {productQrScannerOpen && (
            <div className="products-code-scanner">
              <video
                ref={productQrVideoRef}
                autoPlay
                muted
                playsInline
                aria-label={bengali ? 'পণ্যের QR স্ক্যানার ক্যামেরা' : 'Product QR scanner camera'}
              />
              <p>{bengali ? 'পণ্যের QR কোডটি ক্যামেরার সামনে ধরুন।' : 'Point the camera at the company-provided product QR.'}</p>
            </div>
          )}
              <div className="products-form-actions">
            <button type="submit" className="primary-button" disabled={saving || !units.length}>
              {editingProductId ? <Save size={15} /> : <Plus size={15} />}
              {saving
                ? (bengali ? 'সংরক্ষণ হচ্ছে…' : 'Saving…')
                : editingProductId
                  ? (bengali ? 'পরিবর্তন সংরক্ষণ' : 'Save changes')
                  : (bengali ? 'পণ্য যোগ করুন' : 'Add product')}
            </button>
            <button type="button" className="products-secondary-button" onClick={resetForm} disabled={saving}>
              {bengali ? 'বাতিল' : 'Cancel'}
            </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {selectedQrProduct?.manufacturer_qr && (
        <div
          className="products-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelectedQrProduct(null)
          }}
        >
          <section className="products-qr-modal" role="dialog" aria-modal="true" aria-labelledby="product-qr-title">
            <header className="products-qr-modal-header">
              <div>
                <h2 id="product-qr-title">{bengali ? 'পণ্যের QR কোড' : 'Product QR code'}</h2>
                <p>{selectedQrProduct.product_name}</p>
              </div>
              <button type="button" onClick={() => setSelectedQrProduct(null)} aria-label={bengali ? 'বন্ধ করুন' : 'Close'}>
                <X size={16} />
              </button>
            </header>
            <div className="products-qr-modal-body">
              <QRCodeSVG value={selectedQrProduct.manufacturer_qr} size={220} level="M" includeMargin />
              <code>{selectedQrProduct.manufacturer_qr}</code>
            </div>
          </section>
        </div>
      )}

      <section className="products-card">
        <div className="products-card-heading">
          <div>
            <h2>{bengali ? 'পণ্য ক্যাটালগ' : 'Product catalog'}</h2>
            <p>
              {bengali
                ? 'নাম, SKU, ব্র্যান্ড, বারকোড, ক্যাটাগরি বা সাব-ক্যাটাগরি দিয়ে খুঁজুন।'
                : 'Search by name, SKU, brand, barcode, category, or sub-category.'}
            </p>
          </div>
          <span className="products-count">{visibleProducts.length} {bengali ? 'টি পণ্য' : 'products'}</span>
        </div>
        <div className="products-search">
          <Search size={16} />
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder={bengali ? 'পণ্য খুঁজুন…' : 'Search products, categories, or sub-categories…'}
            aria-label={bengali ? 'পণ্য খুঁজুন' : 'Search products'}
          />
          <select
            value={categoryFilterId}
            onChange={(event) => {
              setCategoryFilterId(event.target.value)
              setSubcategoryFilterId('')
            }}
            aria-label={bengali ? 'ক্যাটাগরি অনুযায়ী ফিল্টার করুন' : 'Filter by category'}
          >
            <option value="">{bengali ? 'সব ক্যাটাগরি' : 'All categories'}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{category.category_name}</option>
            ))}
          </select>
          <select
            value={subcategoryFilterId}
            onChange={(event) => setSubcategoryFilterId(event.target.value)}
            disabled={!categoryFilterId || filterSubcategories.length === 0}
            aria-label={bengali ? 'সাব-ক্যাটাগরি অনুযায়ী ফিল্টার করুন' : 'Filter by sub-category'}
          >
            <option value="">
              {!categoryFilterId
                ? (bengali ? 'আগে ক্যাটাগরি নির্বাচন করুন' : 'Select a category first')
                : (bengali ? 'সব সাব-ক্যাটাগরি' : 'All sub-categories')}
            </option>
            {filterSubcategories.map((subcategory) => (
              <option key={subcategory.id} value={subcategory.id}>{subcategory.subcategory_name}</option>
            ))}
          </select>
          <div className="products-view-toggle" aria-label={bengali ? 'পণ্য ভিউ' : 'Products view'}>
            <button
              type="button"
              className={productsView === 'table' ? 'active' : ''}
              onClick={() => setProductsView('table')}
              aria-label={bengali ? 'লাইন ভিউ' : 'Line view'}
              aria-pressed={productsView === 'table'}
              title={bengali ? 'লাইন ভিউ' : 'Line view'}
            >
              <List size={15} />
            </button>
            <button
              type="button"
              className={productsView === 'card' ? 'active' : ''}
              onClick={() => setProductsView('card')}
              aria-label={bengali ? 'কার্ড ভিউ' : 'Card view'}
              aria-pressed={productsView === 'card'}
              title={bengali ? 'কার্ড ভিউ' : 'Card view'}
            >
              <Grid3X3 size={15} />
            </button>
          </div>
          <select
            value={stockTaxFilter}
            disabled={!stockCalculationsByProduct}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'all' || value === 'recoverable' || value === 'nonrecoverable') {
                setStockTaxFilter(value)
              }
            }}
            aria-label={bengali ? 'ইনপুট কর অনুযায়ী স্টক ফিল্টার' : 'Filter stock by input tax treatment'}
          >
            <option value="all">{bengali ? 'সব স্টক' : 'All'}</option>
            <option value="recoverable">{bengali ? 'ইনপুট কর পুনরুদ্ধারযোগ্য' : 'Input tax recoverable'}</option>
            <option value="nonrecoverable">{bengali ? 'ইনপুট কর পুনরুদ্ধারযোগ্য নয়' : 'Input tax non-recoverable'}</option>
          </select>
        </div>
        {loadingProducts ? (
          <div className="products-empty">{bengali ? 'লোড হচ্ছে…' : 'Loading products…'}</div>
        ) : !selectedBusinessId ? (
          <div className="products-empty">{bengali ? 'পণ্য দেখতে লগইন করার সময় একটি ব্যবসা নির্বাচন করুন।' : 'Select a business when logging in to view its products.'}</div>
        ) : visibleProducts.length === 0 ? (
          <div className="products-empty">
            {hasCatalogFilters
              ? (bengali ? 'কোনো পণ্য পাওয়া যায়নি।' : 'No products match your search.')
              : (bengali ? 'এখনও কোনো পণ্য যোগ করা হয়নি।' : 'No products have been added yet.')}
          </div>
        ) : productsView === 'card' ? (
          <div className="products-card-grid">
            {visibleProducts.map((product) => {
              const stockCalculation = stockCalculationsByProduct?.get(product.id)
              const availableQuantity = stockQuantityForFilter(stockCalculation, stockTaxFilter)
              return (
                <article className="products-grid-card" key={product.id}>
                  <div className="products-grid-image-wrap">
                    <button
                    type="button"
                    className="products-grid-image"
                    onClick={() => {
                      if (product.track_inventory && stockCalculationsByProduct) void openStockCalculation(product.id)
                    }}
                    aria-label={bengali ? `${product.product_name} এর স্টক হিসাব দেখুন` : `View ${product.product_name} stock calculation`}
                  >
                    {product.primary_image_url ? (
                      <img src={product.primary_image_url} alt={product.product_name} loading="lazy" />
                    ) : (
                      <Package size={28} />
                    )}
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        className="products-grid-edit-button"
                        title={bengali ? 'পণ্য সম্পাদনা' : 'Edit product'}
                        aria-label={`${bengali ? 'সম্পাদনা' : 'Edit'} ${product.product_name}`}
                        onClick={() => {
                          setProductQrScannerOpen(false)
                          setProductQrError('')
                          setEditingProductId(product.id)
                          setSelectedTaxVersionId(null)
                          setForm(toForm(product))
                          setError('')
                          setNotice('')
                          setProductFormOpen(true)
                        }}
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                  </div>
                  <div className="products-grid-card-body">
                    <div className="products-grid-heading">
                      <div>
                        <strong>{product.product_name}</strong>
                        <span>{product.sku || '—'}</span>
                      </div>
                      <span className={`products-grid-status ${product.is_active ? 'active' : 'inactive'}`}>
                        {product.is_active
                          ? (bengali ? 'সক্রিয়' : 'Active')
                          : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                      </span>
                    </div>
                    <div className="products-grid-meta">
                      <span>{categoryNames.get(product.catalog_category_id ?? '') || '—'}</span>
                      <span>{product.unit_symbol}</span>
                    </div>
                    <div className="products-grid-details">
                      <div><span>{bengali ? 'ব্র্যান্ড / মডেল' : 'Brand / Model'}</span><strong>{[product.brand, product.model].filter(Boolean).join(' · ') || '—'}</strong></div>
                      <div><span>{bengali ? 'সাব-ক্যাটাগরি' : 'Sub-category'}</span><strong>{subcategoryNames.get(product.catalog_subcategory_id ?? '') || '—'}</strong></div>
                      <div><span>{bengali ? 'একক' : 'Unit'}</span><strong>{product.unit_symbol}</strong></div>
                      <div><span>{bengali ? 'বর্তমান মজুত' : 'Current stock'}</span><strong>{product.track_inventory && stockCalculation ? (availableQuantity <= 0 ? (bengali ? 'স্টক শেষ' : 'Out of stock') : formatStockQuantity(availableQuantity, product.unit_symbol, product.decimal_places)) : '—'}</strong></div>
                      <div><span>{bengali ? 'প্রত্যাশিত ক্রয় মূল্য' : 'Expected purchase'}</span><strong>{currency(stockCalculation?.totalEstimatedValue ?? 0)}</strong></div>
                      <div><span>{bengali ? 'গড় ক্রয় মূল্য' : 'Avg. purchase'}</span><strong>{currency(stockCalculation?.averageUnitPrice ?? 0)}</strong></div>
                      <div><span>{bengali ? 'বিক্রয় মূল্য' : 'Selling price'}</span><strong>{currency(product.selling_price)}</strong></div>
                      <div>
                        <span>{bengali ? 'ছবি / QR' : 'Images / QR'}</span>
                        <button
                          type="button"
                          className="products-grid-qr-button"
                          onClick={() => openProductMedia(product)}
                        >
                          <QrCode size={13} /> {bengali ? 'দেখুন' : 'View'}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="products-table-wrap">
            <table className="products-table">
              <thead>
                <tr>
                  <th>{bengali ? 'পণ্যের ছবি' : 'PRODUCT IMAGE'}</th>
                  <th>{bengali ? 'পণ্য' : 'PRODUCT'}</th>
                  <th>SKU</th>
                  <th>{bengali ? 'ক্যাটাগরি' : 'CATEGORY'}</th>
                  <th>{bengali ? 'সাব-ক্যাটাগরি' : 'SUB-CATEGORY'}</th>
                  <th>{bengali ? 'একক' : 'UNIT'}</th>
                  <th>{bengali ? 'বর্তমান মজুত' : 'CURRENT STOCK'}</th>
                  <th>{bengali ? 'প্রত্যাশিত ক্রয় মূল্য' : 'EXPECTED PURCHASE'}</th>
                  <th>{bengali ? 'বর্তমান স্টকের গড় ক্রয়মূল্য' : 'CURRENT STOCK AVG. PURCHASE'}</th>
                  <th>{bengali ? 'বিক্রয় মূল্য' : 'SELLING'}</th>
                  <th>{bengali ? 'স্ট্যাটাস' : 'STATUS'}</th>
                  <th>{bengali ? 'ছবি / QR' : 'IMAGES / QR'}</th>
                  {canManage && <th>{bengali ? 'কার্যক্রম' : 'ACTIONS'}</th>}
                </tr>
              </thead>
              <tbody>
                {visibleProducts.map((product) => (
                  <tr
                    key={product.id}
                    className={product.track_inventory && stockCalculationsByProduct
                      ? `products-stock-row-clickable ${
                        (stockCalculationsByProduct.get(product.id)?.totalQuantity ?? 0) > 0
                          ? 'products-stock-row-available'
                          : 'products-stock-row-out-of-stock'
                      }`
                      : undefined}
                    tabIndex={product.track_inventory && stockCalculationsByProduct ? 0 : undefined}
                    aria-label={product.track_inventory && stockCalculationsByProduct
                      ? `${bengali ? 'গড় ক্রয়মূল্যের হিসাব দেখুন' : 'View average purchase calculation'}: ${product.product_name}`
                      : undefined}
                    onClick={(event) => {
                      if (!product.track_inventory || !stockCalculationsByProduct) return
                      if (event.target instanceof Element
                        && event.target.closest('button, a, input, select, textarea, label')) return
                      void openStockCalculation(product.id)
                    }}
                    onKeyDown={(event) => {
                      if (
                        (event.key !== 'Enter' && event.key !== ' ')
                        || !product.track_inventory
                        || !stockCalculationsByProduct
                      ) return
                      if (event.target instanceof Element
                        && event.target.closest('button, a, input, select, textarea, label')) return
                      event.preventDefault()
                      void openStockCalculation(product.id)
                    }}
                  >
                    <td className="products-table-image-cell">
                      {product.primary_image_url ? (
                        <img
                          className="products-table-primary-image"
                          src={product.primary_image_url}
                          alt={product.product_name}
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <span className="products-table-image-empty">—</span>
                      )}
                    </td>
                    <td>
                      <strong>{product.product_name}</strong>
                      <span>{[product.brand, product.model].filter(Boolean).join(' · ') || product.product_type}</span>
                    </td>
                    <td className="products-sku">{product.sku}</td>
                    <td>{categoryNames.get(product.catalog_category_id ?? '') || '—'}</td>
                    <td>{subcategoryNames.get(product.catalog_subcategory_id ?? '') || '—'}</td>
                    <td>{product.unit_symbol}</td>
                    <td className="products-stock-quantity">
                      {product.track_inventory && stockCalculationsByProduct ? (
                        (stockCalculationsByProduct.get(product.id)?.totalQuantity ?? 0) <= 0
                          ? (
                            <span className="products-stock-out-of-stock">
                              {bengali ? 'স্টক শেষ' : 'Out of Stock'}
                            </span>
                          )
                          : formatStockQuantity(
                            stockQuantityForFilter(
                              stockCalculationsByProduct.get(product.id),
                              stockTaxFilter,
                            ),
                            product.unit_symbol,
                            product.decimal_places,
                          )
                      ) : '—'}
                      {stockTaxFilter === 'all'
                        && (stockCalculationsByProduct?.get(product.id)?.unclassifiedQuantity ?? 0) > 0 && (
                          <small>
                            {bengali ? 'কর শ্রেণি অজানা: ' : 'Tax treatment unknown: '}
                            {formatStockQuantity(
                              stockCalculationsByProduct?.get(product.id)?.unclassifiedQuantity ?? 0,
                              product.unit_symbol,
                              product.decimal_places,
                            )}
                          </small>
                        )}
                    </td>
                    <td>{currency(product.purchase_price)}</td>
                    <td>
                      {product.track_inventory && stockCalculationsByProduct
                        ? currency(stockCalculationsByProduct.get(product.id)?.averageUnitPrice ?? 0)
                        : '—'}
                    </td>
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
                              setProductQrScannerOpen(false)
                              setProductQrError('')
                              setEditingProductId(product.id)
                                              setSelectedTaxVersionId(null)
                              setForm(toForm(product))
                              setError('')
                              setNotice('')
                              setProductFormOpen(true)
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
                <p>
                  {[selectedProduct.sku, selectedProduct.barcode, selectedProduct.manufacturer_qr]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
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
                    value={selectedProduct.sku}
                    size={190}
                    level="M"
                  />
                </div>
                <h3>{bengali ? 'সিস্টেম QR কোড' : 'System QR code'}</h3>
                <p>
                  {bengali
                    ? 'এই QR কোডটি সিস্টেম-তৈরি SKU স্ক্যান করবে।'
                    : 'This QR code scans the system-generated SKU.'}
                </p>
                <code>{selectedProduct.sku}</code>
              </section>
              {selectedProduct.manufacturer_qr && (
                <section className="products-qr-card">
                  <div className="products-qr-image">
                    <QRCodeSVG
                      value={selectedProduct.manufacturer_qr}
                      size={190}
                      level="M"
                    />
                  </div>
                  <h3>{bengali ? 'প্রস্তুতকারকের QR কোড' : 'Manufacturer QR code'}</h3>
                  <p>
                    {bengali
                      ? 'প্রস্তুতকারকের দেওয়া QR কোডের সংরক্ষিত তথ্য।'
                      : 'Encodes the QR content provided by the manufacturer.'}
                  </p>
                  <code>{selectedProduct.manufacturer_qr}</code>
                </section>
              )}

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
                      {productImages.length < 4 && (
                        <button
                          type="button"
                          className="primary-button products-upload-button"
                          disabled={imageUploading}
                          onClick={() => imageInputRef.current?.click()}
                        >
                          <ImagePlus size={15} />
                          {imageUploading
                            ? (bengali ? 'আপলোড হচ্ছে…' : 'Uploading…')
                            : (bengali ? 'ছবি যোগ করুন' : 'Add images')}
                        </button>
                      )}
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
                        {image.is_primary && !canManage && (
                          <span className="products-primary-image">{bengali ? 'প্রধান' : 'Primary'}</span>
                        )}
                        <div className="products-image-card-footer">
                          <figcaption>{image.alt_text ?? selectedProduct.product_name}</figcaption>
                          {canManage && (
                            <label className="products-image-primary-toggle">
                              <input
                                type="checkbox"
                                checked={image.is_primary}
                                disabled={busyImageId !== null || image.is_primary}
                                onChange={(event) => {
                                  if (event.currentTarget.checked) void setPrimaryImage(image)
                                }}
                              />
                              <span>{bengali ? 'প্রধান' : 'Primary'}</span>
                            </label>
                          )}
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            className="products-image-delete"
                            aria-label={bengali ? 'ছবি মুছুন' : 'Remove image'}
                            title={bengali ? 'ছবি মুছুন' : 'Remove image'}
                            disabled={busyImageId !== null}
                            onClick={() => void deleteImage(image)}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </figure>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </section>
        </div>
      )}

      {stockCalculationProduct && selectedStockCalculation && (
        <div
          className="products-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeStockCalculation()
          }}
        >
          <section
            className="products-average-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="products-average-title"
          >
            <header className="products-media-heading">
              <div>
                <h2 id="products-average-title">
                  {bengali
                    ? `${stockCalculationProduct.product_name} — গড় ক্রয়মূল্যের হিসাব`
                    : `${stockCalculationProduct.product_name} — Average purchase calculation`}
                </h2>
                <p>
                  {bengali
                    ? 'বর্তমান স্টকের FIFO মূল্য ও পরিমাণ থেকে হিসাব করা হয়েছে।'
                    : 'Calculated from the remaining FIFO stock value and quantity.'}
                </p>
              </div>
              <button
                type="button"
                className="products-icon-button"
                onClick={closeStockCalculation}
                aria-label={bengali ? 'বন্ধ করুন' : 'Close'}
              >
                <X size={17} />
              </button>
            </header>

            <div className="products-average-content">
              <div className="products-average-summary">
                <div>
                  <span>{bengali ? 'বর্তমান স্টক' : 'Current stock'}</span>
                  <strong>
                    {formatStockQuantity(
                      selectedStockCalculation.totalQuantity,
                      stockCalculationProduct.unit_symbol,
                      stockCalculationProduct.decimal_places,
                    )}
                  </strong>
                </div>
                <div>
                  <span>{bengali ? 'বর্তমান FIFO মূল্য' : 'Current FIFO value'}</span>
                  <strong>{currency(selectedStockCalculation.totalEstimatedValue)}</strong>
                </div>
                <div>
                  <span>{bengali ? 'গড় ক্রয়মূল্য' : 'Average purchase price'}</span>
                  <strong>
                    {selectedStockCalculation.totalQuantity > 0
                      ? `${currency(selectedStockCalculation.averageUnitPrice)} / ${stockCalculationProduct.unit_symbol}`
                      : '—'}
                  </strong>
                </div>
                <div>
                  <span>
                    {bengali
                      ? 'অবশিষ্ট স্টকের পুনরুদ্ধারযোগ্য ইনপুট কর'
                      : 'Recoverable input tax in remaining stock'}
                  </span>
                  <strong>{currency(selectedStockCalculation.inputTaxRecoverableTaxAmount)}</strong>
                </div>
              </div>

              <p className="products-average-formula">
                <strong>
                  {selectedStockCalculation.totalQuantity > 0 ? (
                    <>
                      {currency(selectedStockCalculation.totalEstimatedValue)}
                      {' ÷ '}
                      {selectedStockCalculation.totalQuantity.toLocaleString('en-IN', {
                        maximumFractionDigits: stockCalculationProduct.decimal_places,
                      })}
                      {' = '}
                      {currency(selectedStockCalculation.averageUnitPrice)}
                      {' / '}
                      {stockCalculationProduct.unit_symbol}
                    </>
                  ) : (
                    bengali
                      ? 'বর্তমান স্টক নেই — গড় ক্রয়মূল্য গণনা করা যায় না'
                      : 'No current stock — average purchase price cannot be calculated'
                  )}
                </strong>
                <span>
                  {selectedStockCalculation.totalQuantity > 0
                    ? (bengali
                      ? 'গড় ক্রয়মূল্য = বর্তমান FIFO মূল্য ÷ বর্তমান স্টক'
                      : 'Average purchase price = current FIFO value ÷ current stock')
                    : (bengali
                      ? 'ক্রয় ও বিক্রয়ের বিবরণ নিচে দেখুন।'
                      : 'See the purchase and sales details below.')}
                </span>
              </p>

              <section className="products-average-breakdown">
                <h3>{bengali ? 'শাখাভিত্তিক হিসাব' : 'Branch breakdown'}</h3>
                <div className="products-average-table-wrap">
                  <table className="products-average-table">
                    <thead>
                      <tr>
                        <th>{bengali ? 'শাখা' : 'BRANCH'}</th>
                        <th>{bengali ? 'বর্তমান স্টক' : 'CURRENT STOCK'}</th>
                        <th>{bengali ? 'FIFO মূল্য' : 'FIFO VALUE'}</th>
                        <th>{bengali ? 'গড় / একক' : 'AVG. / UNIT'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedStockCalculation.branches.length > 0 ? (
                        selectedStockCalculation.branches.map((branch) => (
                          <tr key={branch.branchId}>
                            <td>{branch.branchName}</td>
                            <td>
                              {formatStockQuantity(
                                branch.quantity,
                                stockCalculationProduct.unit_symbol,
                                stockCalculationProduct.decimal_places,
                              )}
                            </td>
                            <td>{currency(branch.estimatedValue)}</td>
                            <td>
                              {currency(branch.estimatedValue / branch.quantity)}
                              {' / '}
                              {stockCalculationProduct.unit_symbol}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={4}>
                            {bengali ? 'কোনো অবশিষ্ট স্টক নেই।' : 'No remaining stock.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th>{bengali ? 'মোট' : 'TOTAL'}</th>
                        <th>
                          {formatStockQuantity(
                            selectedStockCalculation.totalQuantity,
                            stockCalculationProduct.unit_symbol,
                            stockCalculationProduct.decimal_places,
                          )}
                        </th>
                        <th>{currency(selectedStockCalculation.totalEstimatedValue)}</th>
                        <th>
                          {currency(selectedStockCalculation.averageUnitPrice)}
                          {' / '}
                          {stockCalculationProduct.unit_symbol}
                        </th>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>

              <section className="products-average-breakdown products-stock-transactions">
                <h3>{bengali ? 'ক্রয়, বিক্রয় ও প্রারম্ভিক স্টক' : 'Purchases, sales, and opening stock'}</h3>
                <p className="products-average-note">
                  {bengali
                    ? 'এই তালিকায় প্রারম্ভিক স্টক, ক্রয় রসিদ ও বিক্রয় দেখানো হয়েছে। প্রারম্ভিক স্টকের করের তথ্য পাওয়া যায় না। বর্তমান FIFO মূল্য অন্যান্য স্টক মুভমেন্টও অন্তর্ভুক্ত করতে পারে।'
                    : 'This list includes opening stock, purchase receipts, and sales. Tax details are unavailable for opening stock. Current FIFO valuation may include other stock movements.'}
                </p>

                {selectedStockTransactions?.status === 'loading' && (
                  <p className="products-average-message">
                    {bengali ? 'লেনদেন লোড হচ্ছে…' : 'Loading transactions…'}
                  </p>
                )}
                {selectedStockTransactions?.status === 'error' && (
                  <p className="products-average-message products-average-error" role="alert">
                    {selectedStockTransactions.error}
                  </p>
                )}
                {selectedStockTransactions?.status === 'loaded' && (
                  <>
                    <div className="products-average-summary products-transaction-summary">
                      <div>
                        <span>
                          {bengali ? 'মোট ক্রয় ও প্রারম্ভিক স্টক' : 'Total purchased + opening stock'}
                        </span>
                        <strong>
                          {purchaseAndOpeningTotals.quantity}
                          {' · '}
                          {currency(purchaseAndOpeningTotals.cost)}
                        </strong>
                      </div>
                      <div>
                        <span>{bengali ? 'মোট বিক্রিত (FIFO খরচ)' : 'Total sold (FIFO cost)'}</span>
                        <strong>
                          {saleTotals.quantity}
                          {' · '}
                          {currency(saleTotals.cost)}
                        </strong>
                      </div>
                    </div>

                    {selectedStockTransactions.items.length === 0 ? (
                      <p className="products-average-message">
                        {bengali ? 'কোনো ক্রয় বা বিক্রয় লেনদেন পাওয়া যায়নি।' : 'No purchase or sale transactions found.'}
                      </p>
                    ) : (
                      <div className="products-average-table-wrap">
                        <table className="products-average-table products-transaction-table">
                          <thead>
                            <tr>
                              <th>{bengali ? 'তারিখ' : 'DATE'}</th>
                              <th>{bengali ? 'ধরন' : 'TYPE'}</th>
                              <th>{bengali ? 'শাখা' : 'BRANCH'}</th>
                              <th>{bengali ? 'পরিমাণ' : 'QUANTITY'}</th>
                              <th>
                                {bengali
                                  ? 'মুভমেন্টের পর উপলব্ধ স্টক / বিক্রির উৎস'
                                  : 'AVAILABLE STOCK AFTER MOVEMENT / SOLD FROM'}
                              </th>
                              <th>{bengali ? 'পুনরুদ্ধারযোগ্য ইনপুট কর' : 'RECOVERABLE INPUT TAX'}</th>
                              <th>{bengali ? 'অ-পুনরুদ্ধারযোগ্য ইনপুট কর' : 'NON-RECOVERABLE INPUT TAX'}</th>
                              <th>{bengali ? 'একক মূল্য' : 'UNIT COST'}</th>
                              <th>{bengali ? 'মোট খরচ' : 'TOTAL COST'}</th>
                              <th>{bengali ? 'লাভ' : 'PROFIT'}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedStockTransactions.items.map((transaction) => {
                              const isInbound = transaction.movement_type !== 'sale_out'
                              const stockAfterMovement = stockBalanceAfterMovement.get(transaction.transaction_id) ?? 0
                              return (
                                <tr key={transaction.transaction_id}>
                                  <td>{new Date(transaction.movement_at).toLocaleString('en-IN')}</td>
                                  <td>{stockMovementLabel(transaction.movement_type)}</td>
                                  <td>{transaction.branch_name}</td>
                                  <td>
                                    {formatStockQuantity(
                                      Number(transaction.quantity),
                                      transaction.unit_symbol,
                                      transaction.unit_decimal_places,
                                    )}
                                  </td>
                                  <td className={isInbound
                                    ? stockAvailabilityClass(
                                      stockAfterMovement,
                                      Number(transaction.quantity),
                                    )
                                    : undefined}>
                                    {isInbound ? (
                                      formatStockQuantity(
                                        stockAfterMovement,
                                        transaction.unit_symbol,
                                        transaction.unit_decimal_places,
                                      )
                                    ) : transaction.sources.length > 0 ? (
                                      <div className="products-transaction-sources">
                                        {transaction.sources.map((source) => (
                                          <span key={source.transaction_id}>
                                            {stockSourceLabel(source.movement_type)}
                                            {' · '}
                                            {formatStockQuantity(
                                              Number(source.quantity),
                                              source.unit_symbol,
                                              source.unit_decimal_places,
                                            )}
                                            {' · '}
                                            {new Date(source.movement_at).toLocaleString('en-IN')}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      bengali ? 'উৎসের তথ্য নেই' : 'Source details unavailable'
                                    )}
                                  </td>
                                  <td>
                                    {transaction.input_tax_recoverable_amount === null
                                      ? '—'
                                      : currency(Number(transaction.input_tax_recoverable_amount))}
                                  </td>
                                  <td>
                                    {transaction.input_tax_non_recoverable_amount === null
                                      ? '—'
                                      : currency(Number(transaction.input_tax_non_recoverable_amount))}
                                  </td>
                                  <td>{currency(Number(transaction.unit_cost))}</td>
                                  <td>{currency(Number(transaction.total_cost))}</td>
                                  <td>
                                    {transaction.movement_type === 'sale_out' && transaction.profit !== null
                                      ? currency(Number(transaction.profit))
                                      : '—'}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </section>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}
