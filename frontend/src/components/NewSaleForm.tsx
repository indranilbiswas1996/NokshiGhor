
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  CreditCard,
  Minus,
  Package,
  Plus,
  QrCode,
  Search,
  ShoppingCart,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { inventoryApi } from '../api/inventory'
import { salesApi } from '../api/sales'
import './NewSaleForm.css'
import type {
  SalesProduct,
  SalesCustomer,
  SaleCheckoutRequest,
  SalesWarehouse,
  SaleCreateRequest,
  SalesPaymentMethod,
} from '../types/sales'

interface SaleLine {
  id: number
  product_id: string
  quantity: string
  unit_price: number
  discount_amount: string
}

interface Props {
  branchId: string | null
  onCancel: () => void
  onCreated: () => void
}

const toDateInput = (date: Date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const normalizeIndianMobile = (value: string | null | undefined) => {
  let digits = (value ?? '').replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  return /^[6-9]\d{9}$/.test(digits) ? digits : ''
}

const normalizeMobileInput = (value: string) => {
  let digits = value.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  return digits
}

function ProductCardImage({ product }: { product: SalesProduct }) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null)
  const imageUrl = product.primary_image_url

  if (!imageUrl || failedImageUrl === imageUrl) {
    return <Package size={17} />
  }

  return (
    <img
      className="pos-product-image"
      src={imageUrl}
      alt={product.product_name}
      loading="lazy"
      decoding="async"
      onError={() => setFailedImageUrl(imageUrl)}
    />
  )
}

export default function NewSaleForm({ branchId, onCancel, onCreated }: Props) {
  const [products, setProducts] = useState<SalesProduct[]>([])
  const [customers, setCustomers] = useState<SalesCustomer[]>([])
  const [paymentMethods, setPaymentMethods] = useState<SalesPaymentMethod[]>([])
  const [warehouses, setWarehouses] = useState<SalesWarehouse[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const [paymentMethodId, setPaymentMethodId] = useState('')
  const [paymentAmount, setPaymentAmount] = useState('auto')
  const [dueDate, setDueDate] = useState('')
  const [walkInName, setWalkInName] = useState('')
  const [walkInPhone, setWalkInPhone] = useState('')
  const [previousSaleNameLookup, setPreviousSaleNameLookup] = useState<{
    phone: string
    status: 'loading' | 'found' | 'not_found' | 'error'
  } | null>(null)
  const previousSaleNameLookupRequestRef = useRef(0)
  const [transactionReference, setTransactionReference] = useState('')
  const [lines, setLines] = useState<SaleLine[]>([])
  const linesRef = useRef<SaleLine[]>([])
  const [stockByProduct, setStockByProduct] = useState<Map<string, number>>(new Map())
  const [stockLoading, setStockLoading] = useState(true)
  const [stockError, setStockError] = useState('')
  const [productFilter, setProductFilter] = useState<'all' | 'available' | 'out_of_stock'>('all')
  const [selectedCategoryId, setSelectedCategoryId] = useState('')
  const [cartNotice, setCartNotice] = useState<{ message: string; tone: 'success' | 'warning' } | null>(null)
  const [notes, setNotes] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [scanInput, setScanInput] = useState('')
  const [scanError, setScanError] = useState('')
  const [productQrScannerOpen, setProductQrScannerOpen] = useState(false)
  const productQrVideoRef = useRef<HTMLVideoElement>(null)
  const nextLineIdRef = useRef(1)
  const cartNoticeTimerRef = useRef<number | undefined>(undefined)

  const showCartNotice = useCallback((message: string, tone: 'success' | 'warning' = 'success') => {
    setCartNotice({ message, tone })
    if (cartNoticeTimerRef.current !== undefined) {
      window.clearTimeout(cartNoticeTimerRef.current)
    }
    cartNoticeTimerRef.current = window.setTimeout(() => {
      setCartNotice(null)
      cartNoticeTimerRef.current = undefined
    }, 2800)
  }, [])

  useEffect(() => () => {
    if (cartNoticeTimerRef.current !== undefined) {
      window.clearTimeout(cartNoticeTimerRef.current)
    }
  }, [])

  useEffect(() => {
    let ignore = false

    const loadReferences = async () => {
      setLoading(true)
      setError('')

      try {
        const [productData, customerData, warehouseData, paymentMethodData] = await Promise.all([
          salesApi.getSalesProducts(),
          salesApi.getSalesCustomers(),
          salesApi.getSalesWarehouses(),
          salesApi.getSalesPaymentMethods(),
        ])

        if (ignore) return

        setProducts(productData)
        setCustomers(customerData)
        setPaymentMethods(paymentMethodData)
        setPaymentMethodId(
          paymentMethodData.find((method) => method.method_code === 'cash')?.id
            ?? paymentMethodData[0]?.id
            ?? ''
        )
        const availableWarehouses = warehouseData.filter(
          (warehouse) => !branchId || warehouse.branch_id === branchId
        )
        setWarehouses(availableWarehouses)

        const defaultWarehouse = availableWarehouses.find((item) => item.is_default)
        if (defaultWarehouse) {
          setWarehouseId(defaultWarehouse.id)
        } else if (availableWarehouses.length > 0) {
          setWarehouseId(availableWarehouses[0].id)
        } else {
          setWarehouseId('')
        }
      } catch (err) {
        console.error('Sales reference loading failed:', err)
        if (!ignore) {
          setError('Unable to load products or business references. Please try again.')
        }
      } finally {
        if (!ignore) setLoading(false)
      }
    }

    loadReferences()

    return () => {
      ignore = true
    }
  }, [branchId])

  useEffect(() => {
    let ignore = false
    setStockLoading(true)
    setStockError('')

    void inventoryApi.getInventory(branchId)
      .then(({ items }) => {
        if (ignore) return
        const stock = new Map<string, number>()
        for (const item of items) {
          stock.set(
            item.product_id,
            (stock.get(item.product_id) ?? 0) + Number(item.available_quantity),
          )
        }
        setStockByProduct(stock)
      })
      .catch((caught: unknown) => {
        console.error('POS inventory loading failed:', caught)
        if (!ignore) {
          setStockByProduct(new Map())
          setStockError('Unable to verify stock. Inventory products are hidden until stock can be checked.')
        }
      })
      .finally(() => {
        if (!ignore) setStockLoading(false)
      })

    return () => {
      ignore = true
    }
  }, [branchId])

  const selectedProducts = lines
    .map((line) => products.find((product) => product.id === line.product_id))
    .filter((product): product is SalesProduct => Boolean(product))

  const warehouseRequired = selectedProducts.some(
    (product) => product.track_inventory
  ) || Boolean(branchId)

  const totals = useMemo(() => {
    let subtotal = 0
    let discountTotal = 0
    let tax = 0

    lines.forEach((line) => {
      const product = products.find((item) => item.id === line.product_id)
      const quantity = Number(line.quantity) || 0
      const lineDiscount = Number(line.discount_amount) || 0

      if (!product || quantity <= 0) return

      const gross = Math.round(quantity * line.unit_price * 100) / 100

      subtotal += gross
      discountTotal += lineDiscount
      tax += Math.round((gross - lineDiscount) * product.tax_rate / 100 * 100) / 100
    })

    return {
      subtotal,
      discount: discountTotal,
      tax,
      total: subtotal - discountTotal + tax,
    }
  }, [lines, products])

  const normalizedWalkInPhone = normalizeIndianMobile(walkInPhone)
  const matchingCustomers = normalizedWalkInPhone
    ? customers.filter((customer) => normalizeIndianMobile(customer.phone) === normalizedWalkInPhone)
    : []
  const selectedCustomer = matchingCustomers.length === 1 ? matchingCustomers[0] : undefined
  const duplicateCustomerPhone = matchingCustomers.length > 1
  const currentPreviousSaleNameLookup = previousSaleNameLookup?.phone === normalizedWalkInPhone
    ? previousSaleNameLookup
    : null
  const isWalkIn = !selectedCustomer
  const paidNow = isWalkIn
    ? totals.total
    : paymentAmount === 'auto'
      ? totals.total
      : Number(paymentAmount) || 0
  const balanceDue = Math.max(0, totals.total - paidNow)
  const productCategories = useMemo(() => {
    const categories = new Map<string, string>()
    for (const product of products) {
      const hasAvailableStock = !product.track_inventory
        || (!stockLoading
          && !stockError
          && (stockByProduct.get(product.id) ?? 0) > 0)
      if (!hasAvailableStock) continue

      const categoryId = product.catalog_category_id
      const categoryName = product.category_name?.trim()
      if (categoryId && categoryName) categories.set(categoryId, categoryName)
    }
    return Array.from(categories, ([id, name]) => ({ id, name }))
      .sort((left, right) => left.name.localeCompare(right.name))
  }, [products, stockByProduct, stockError, stockLoading])

  const filteredProducts = useMemo(() => {
    const query = scanInput.trim().toLocaleLowerCase()
    return products.filter((product) => {
      const matchesQuery = !query || [
        product.product_name,
        product.sku,
        product.barcode,
        product.manufacturer_qr,
      ].some((value) => value?.toLocaleLowerCase().includes(query))
      if (!matchesQuery) return false
      if (selectedCategoryId && product.catalog_category_id !== selectedCategoryId) return false

      if (!product.track_inventory) return productFilter === 'all'
      if (stockLoading || stockError) return false
      const availableQuantity = stockByProduct.get(product.id) ?? 0
      if (productFilter === 'out_of_stock') return availableQuantity <= 0
      return availableQuantity > 0
    })
  }, [productFilter, products, scanInput, selectedCategoryId, stockByProduct, stockError, stockLoading])

  const updateLine = (id: number, changes: Partial<SaleLine>) => {
    const currentLines = linesRef.current
    const existingLine = currentLines.find((line) => line.id === id)
    let lineChanges = changes

    if (existingLine && changes.quantity !== undefined) {
      const product = products.find((item) => item.id === existingLine.product_id)
      if (product?.track_inventory && !stockLoading && !stockError) {
        const availableQuantity = stockByProduct.get(product.id) ?? 0
        const requestedQuantity = Number(changes.quantity)
        if (Number.isFinite(requestedQuantity) && requestedQuantity > availableQuantity) {
          lineChanges = { ...changes, quantity: String(availableQuantity) }
          showCartNotice(
            `Only ${availableQuantity} ${product.unit_symbol} available for ${product.product_name}.`,
            'warning',
          )
        }
      }
    }

    const nextLines = currentLines.map((line) => (
      line.id === id ? { ...line, ...lineChanges } : line
    ))
    linesRef.current = nextLines
    setLines(nextLines)
  }

  const removeLine = (id: number) => {
    const nextLines = linesRef.current.filter((line) => line.id !== id)
    linesRef.current = nextLines
    setLines(nextLines)
  }

  const addProductToCart = useCallback((product: SalesProduct) => {
    if (product.track_inventory && stockLoading) {
      showCartNotice('Checking stock. Please try adding this item again in a moment.', 'warning')
      return false
    }
    if (product.track_inventory && stockError) {
      showCartNotice('Stock could not be verified. Refresh stock before adding inventory items.', 'warning')
      return false
    }

    const currentLines = linesRef.current
    const existingLine = currentLines.find((line) => line.product_id === product.id)
    const currentQuantity = Number(existingLine?.quantity) || 0
    const availableQuantity = stockByProduct.get(product.id) ?? 0

    if (product.track_inventory && availableQuantity <= 0) {
      showCartNotice(`${product.product_name} is out of stock.`, 'warning')
      return false
    }
    if (product.track_inventory && currentQuantity + 1 > availableQuantity) {
      showCartNotice(
        `Only ${availableQuantity} ${product.unit_symbol} available for ${product.product_name}.`,
        'warning',
      )
      return false
    }

    let nextLines: SaleLine[]
    if (existingLine) {
      nextLines = currentLines.map((line) => line.id === existingLine.id
        ? { ...line, quantity: String(currentQuantity + 1) }
        : line)
      showCartNotice(`${product.product_name} is already in the cart; quantity increased.`)
    } else {
      nextLines = [
        ...currentLines,
        {
          id: nextLineIdRef.current,
          product_id: product.id,
          quantity: '1',
          unit_price: product.selling_price,
          discount_amount: '0',
        },
      ]
      nextLineIdRef.current += 1
      showCartNotice(`${product.product_name} added to the cart.`)
    }
    linesRef.current = nextLines
    setLines(nextLines)
    setError('')
    return true
  }, [showCartNotice, stockByProduct, stockError, stockLoading])

  const applyScannedProductCode = useCallback((scannedValue: string): boolean => {
    const trimmedCode = scannedValue.trim()
    const normalizedCode = trimmedCode.toLocaleLowerCase()
    const product = products.find((item) => (
      item.sku?.trim().toLocaleLowerCase() === normalizedCode
      || item.barcode?.trim().toLocaleLowerCase() === normalizedCode
      || item.manufacturer_qr?.trim() === trimmedCode
    ))

    if (!product) {
      setScanError('No product matches this SKU, barcode, or manufacturer QR.')
      return false
    }

    if (!addProductToCart(product)) return false
    setScanError('')
    return true
  }, [addProductToCart, products])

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
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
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
        const { default: decodeQr } = await import('jsqr')

        const scanFrame = () => {
          if (cancelled) return
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
            const scale = Math.min(1, 800 / video.videoWidth)
            canvas.width = Math.round(video.videoWidth * scale)
            canvas.height = Math.round(video.videoHeight * scale)
            context.drawImage(video, 0, 0, canvas.width, canvas.height)
            const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
            const result = decodeQr(
              imageData.data,
              imageData.width,
              imageData.height,
              { inversionAttempts: 'attemptBoth' },
            )
            if (result?.data.trim()) {
              if (applyScannedProductCode(result.data)) {
                setScanInput('')
              } else {
                setScanInput(result.data)
              }
              setProductQrScannerOpen(false)
              return
            }
          }
          animationFrameId = window.requestAnimationFrame(scanFrame)
        }

        scanFrame()
      } catch (caught) {
        if (!cancelled) {
          setScanError(
            caught instanceof Error
              ? caught.message
              : 'Unable to start the QR scanner. Check camera access and try again.',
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
  }, [applyScannedProductCode, productQrScannerOpen])

  const handleSubmit = async (mode: 'draft' | 'checkout') => {
    setError('')

    if (lines.length === 0) {
      setError('Add at least one product to the cart.')
      return
    }

    if (lines.some((line) => !line.product_id)) {
      setError('Please select a product for every sale item.')
      return
    }

    if (lines.some((line) => !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0)) {
      setError('Every item must have a quantity greater than zero.')
      return
    }

    if (lines.some((line) => {
      const product = products.find((item) => item.id === line.product_id)
      return Number(line.discount_amount) > Number(line.quantity) * line.unit_price
        || Number(line.discount_amount) < 0
        || (product && Number(line.quantity) * line.unit_price === 0 && Number(line.discount_amount) > 0)
    })) {
      setError('An item discount cannot exceed its line amount.')
      return
    }

    if (walkInPhone && !normalizedWalkInPhone) {
      setError('Enter a valid 10-digit Indian mobile number, or clear it for a guest sale.')
      return
    }

    if (duplicateCustomerPhone) {
      setError('More than one customer has this mobile number. Resolve the duplicate customer records before continuing.')
      return
    }

    if (isWalkIn && normalizedWalkInPhone && !walkInName.trim()) {
      setError('Customer name is required when a mobile number is provided.')
      return
    }

    if (warehouseRequired && !warehouseId) {
      setError('Please select a warehouse for inventory-tracked products.')
      return
    }

    const payload: SaleCreateRequest = {
      branch_id: branchId,
      customer_id: selectedCustomer?.id ?? null,
      warehouse_id: warehouseId || null,
      walk_in_customer_name: isWalkIn ? walkInName.trim() || null : null,
      walk_in_customer_phone: isWalkIn ? walkInPhone.trim() || null : null,
      discount_amount: 0,
      shipping_charge: 0,
      other_charges: 0,
      notes: notes.trim() || null,
      items: lines.map((line) => ({
        product_id: line.product_id,
        quantity: Number(line.quantity),
        unit_price: line.unit_price,
        discount_amount: Number(line.discount_amount) || 0,
      })),
    }

    if (mode === 'checkout') {
      if (paidNow > totals.total) {
        setError('Payment cannot exceed the invoice total.')
        return
      }
      if (paidNow > 0 && !paymentMethodId) {
        setError('Select a payment method for the amount received.')
        return
      }
      if (balanceDue > 0 && !selectedCustomer) {
        setError('Walk-in sales must be paid in full.')
        return
      }
      if (balanceDue > 0 && (!selectedCustomer || selectedCustomer.credit_limit <= 0)) {
        setError('This customer has no credit limit configured for an unpaid balance.')
        return
      }
      if (balanceDue > 0 && !dueDate) {
        setError('Set a due date for the remaining customer balance.')
        return
      }
    }

    setSaving(true)

    try {
      if (mode === 'checkout') {
        const checkoutPayload: SaleCheckoutRequest = {
          ...payload,
          due_date: balanceDue > 0 ? dueDate : null,
          payment_method_id: paidNow > 0 ? paymentMethodId : null,
          payment_amount: paymentAmount === 'auto' ? null : Number(paymentAmount) || 0,
          transaction_reference: transactionReference.trim() || null,
        }
        await salesApi.checkoutSale(checkoutPayload)
      } else {
        await salesApi.createSaleDraft(payload)
      }
      onCreated()
    } catch (err) {
      console.error('Sale draft creation failed:', err)
      const apiError = err as { response?: { data?: { detail?: string } } }
      setError(
        apiError.response?.data?.detail
          || (mode === 'checkout'
            ? 'Unable to complete checkout. Check stock, payment, and customer credit.'
            : 'Unable to save sale draft. Please check the details and try again.')
      )
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <section className="pos-shell">
        <div className="pos-header">
          <div className="pos-heading">
            <span className="pos-heading-icon"><ShoppingCart size={20} /></span>
            <div><h1>Sales &amp; POS</h1><p>Preparing your checkout...</p></div>
          </div>
          <button type="button" className="pos-back-button" onClick={onCancel}>
            <ArrowLeft size={16} /> Back to Sales
          </button>
        </div>
        <div className="pos-loading">Loading products and payment options...</div>
      </section>
    )
  }

  return (
    <section className="pos-shell">
      <header className="pos-header">
        <div className="pos-heading">
          <span className="pos-heading-icon"><ShoppingCart size={20} /></span>
          <div>
            <h1>Sales &amp; POS</h1>
            <p>Find products, build a cart, and complete checkout</p>
          </div>
        </div>
        <div className="pos-header-actions">
          <button type="button" className="pos-back-button" onClick={onCancel}>
            <ArrowLeft size={16} /> Back to Sales
          </button>
        </div>
      </header>

      {cartNotice && (
        <div className={`pos-cart-toast ${cartNotice.tone}`} role="status" aria-live="polite">
          {cartNotice.tone === 'warning' ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />}
          <span>{cartNotice.message}</span>
        </div>
      )}
      {error && <p className="pos-alert" role="alert">{error}</p>}

      <form className="pos-layout" onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit('checkout')
      }}>
        <section className="pos-product-panel" aria-label="Product selection">
          <div className="pos-panel-heading">
            <div>
              <h2>Products</h2>
              <p>Scan a code or search and add an item</p>
            </div>
            <span className="pos-product-count">{products.length} items</span>
          </div>

          <div className="pos-search-row">
            <label className="pos-search-field" htmlFor="sale-product-search">
              <Search size={18} aria-hidden="true" />
              <input
                id="sale-product-search"
                value={scanInput}
                onChange={(event) => {
                  setScanInput(event.target.value)
                  setScanError('')
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  const query = scanInput.trim().toLocaleLowerCase()
                  if (!query) return
                  const exactMatch = products.find((product) => (
                    product.sku?.trim().toLocaleLowerCase() === query
                    || product.barcode?.trim().toLocaleLowerCase() === query
                    || product.manufacturer_qr?.trim() === scanInput.trim()
                  ))
                  const product = exactMatch ?? (filteredProducts.length === 1 ? filteredProducts[0] : null)
                  if (product) {
                    addProductToCart(product)
                    setScanInput('')
                    setScanError('')
                  }
                }}
                placeholder="Search by product, SKU, barcode..."
                autoComplete="off"
              />
              <span className="pos-enter-hint">Enter</span>
            </label>
            <button
              type="button"
              className={`pos-scan-button${productQrScannerOpen ? ' active' : ''}`}
              onClick={() => {
                setScanError('')
                if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
                  setScanError('Camera scanning requires HTTPS. Use a connected QR scanner instead.')
                  return
                }
                setProductQrScannerOpen((open) => !open)
              }}
              aria-pressed={productQrScannerOpen}
            >
              {productQrScannerOpen ? <X size={17} /> : <QrCode size={17} />}
              <span>{productQrScannerOpen ? 'Stop' : 'Scan'}</span>
            </button>
          </div>
          <p className="pos-search-help">A barcode or QR scanner can enter a code in the search field.</p>
          {scanError && <p className="pos-inline-error" role="alert">{scanError}</p>}
          {stockError && <p className="pos-stock-warning" role="status">{stockError}</p>}
          {productQrScannerOpen && (
            <div className="pos-camera">
              <video ref={productQrVideoRef} autoPlay playsInline muted aria-label="Product QR scanner camera" />
              <span>Point the camera at the product QR code.</span>
            </div>
          )}

          <div className="pos-filter-row" aria-label="Filter products">
            {([
              ['all', 'All products'],
              ['available', 'Available'],
            ] as const).map(([filter, label]) => (
              <button
                key={filter}
                type="button"
                className={`pos-filter-button${productFilter === filter && !selectedCategoryId ? ' active' : ''}`}
                onClick={() => {
                  setSelectedCategoryId('')
                  setProductFilter(filter)
                }}
                aria-pressed={productFilter === filter && !selectedCategoryId}
              >
                {label}
              </button>
            ))}
            {productCategories.map((category) => (
              <button
                key={category.id}
                type="button"
                className={`pos-filter-button${selectedCategoryId === category.id ? ' active' : ''}`}
                onClick={() => {
                  setSelectedCategoryId(category.id)
                  setProductFilter('all')
                }}
                aria-pressed={selectedCategoryId === category.id}
              >
                {category.name}
              </button>
            ))}
            {([
              ['out_of_stock', 'Out of stock'],
            ] as const).map(([filter, label]) => (
              <button
                key={filter}
                type="button"
                className={`pos-filter-button${productFilter === filter && !selectedCategoryId ? ' active' : ''}`}
                onClick={() => {
                  setSelectedCategoryId('')
                  setProductFilter(filter)
                }}
                aria-pressed={productFilter === filter && !selectedCategoryId}
              >
                {label}
              </button>
            ))}
            <span className="pos-stock-status">
              {stockLoading ? 'Checking stock…' : stockError ? 'Stock unavailable' : branchId ? 'Stock by selected branch' : 'Stock across branches'}
            </span>
          </div>

          {filteredProducts.length > 0 ? (
            <div className="pos-product-grid">
              {filteredProducts.map((product) => {
                const availableQuantity = stockByProduct.get(product.id) ?? 0
                const hasStock = availableQuantity > 0
                const isOutOfStock = product.track_inventory
                  && !stockLoading
                  && !stockError
                  && !hasStock
                const stockLabel = !product.track_inventory
                  ? 'Non-stock item'
                  : stockLoading
                    ? 'Checking stock'
                    : stockError
                      ? 'Stock unavailable'
                      : `${availableQuantity.toLocaleString('en-IN', {
                        maximumFractionDigits: product.decimal_places,
                      })} ${product.unit_symbol}`

                return (
                  <button
                    type="button"
                    className={`pos-product-card${isOutOfStock ? ' pos-product-card-oos' : ''}`}
                    key={product.id}
                    onClick={() => addProductToCart(product)}
                    disabled={isOutOfStock}
                    title={isOutOfStock ? 'This product is out of stock and cannot be added.' : undefined}
                  >
                    <span className="pos-product-icon"><ProductCardImage product={product} /></span>
                    <span className="pos-product-card-main">
                      <strong title={product.product_name}>{product.product_name}</strong>
                      <small>{product.sku || product.barcode || 'No SKU'}</small>
                    </span>
                    <span className={`pos-product-stock${product.track_inventory && !stockLoading && !stockError ? (hasStock ? ' available' : ' unavailable') : ''}`}>
                      {stockLabel}
                    </span>
                    <span className="pos-product-card-footer">
                      <strong>₹ {Number(product.selling_price).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                      <span>
                        {isOutOfStock ? 'Out of stock' : <><Plus size={14} /> Add</>}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="pos-empty-products">
              <Search size={25} />
              <strong>
                {stockLoading
                  ? 'Checking stock...'
                  : stockError
                    ? 'Stock unavailable'
                    : products.length === 0
                      ? 'No products available'
                      : 'No matching products'}
              </strong>
              <span>
                {stockLoading
                  ? 'Available inventory products will appear when stock is verified.'
                  : stockError
                    ? 'Refresh stock to show and add inventory products.'
                    : 'Try another search or switch the category or stock filter.'}
              </span>
            </div>
          )}
        </section>

        <aside className="pos-checkout-panel" aria-label="Cart and checkout">
          <div className="pos-checkout-heading">
            <div>
              <span className="pos-eyebrow">CHECKOUT</span>
              <h2>Order summary</h2>
            </div>
            <span className="pos-cart-count">{lines.length}</span>
          </div>

          <div className="pos-checkout-fields">
            <label className="pos-field">
              <span><UserRound size={15} /> Customer mobile <small>Optional · 10 digits</small></span>
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                maxLength={16}
                placeholder="Enter mobile number"
                value={walkInPhone}
                onChange={(event) => {
                  const nextPhone = normalizeMobileInput(event.target.value)
                  const normalizedPhone = normalizeIndianMobile(nextPhone)
                  const matches = normalizedPhone
                    ? customers.filter((customer) => normalizeIndianMobile(customer.phone) === normalizedPhone)
                    : []
                  const nextCustomer = matches.length === 1 ? matches[0] : undefined
                  const previousNormalizedPhone = normalizeIndianMobile(walkInPhone)
                  const requestId = ++previousSaleNameLookupRequestRef.current
                  setWalkInPhone(nextPhone)
                  setPaymentAmount('auto')
                  if (previousNormalizedPhone && previousNormalizedPhone !== normalizedPhone) {
                    setWalkInName('')
                  }
                  if (nextCustomer) setWalkInName('')
                  const nextDueDate = new Date()
                  nextDueDate.setDate(nextDueDate.getDate() + (nextCustomer?.credit_days ?? 0))
                  setDueDate(nextCustomer ? toDateInput(nextDueDate) : '')

                  if (normalizedPhone && matches.length === 0) {
                    setPreviousSaleNameLookup({ phone: normalizedPhone, status: 'loading' })
                    void salesApi.getPreviousSaleCustomerName(normalizedPhone)
                      .then((name) => {
                        if (previousSaleNameLookupRequestRef.current !== requestId) return
                        setPreviousSaleNameLookup({
                          phone: normalizedPhone,
                          status: name ? 'found' : 'not_found',
                        })
                        if (name) setWalkInName(name)
                      })
                      .catch((caught: unknown) => {
                        if (previousSaleNameLookupRequestRef.current !== requestId) return
                        console.error('Previous sale customer name lookup failed:', caught)
                        setPreviousSaleNameLookup({ phone: normalizedPhone, status: 'error' })
                      })
                  } else {
                    setPreviousSaleNameLookup(null)
                  }
                }}
              />
            </label>

            <label className="pos-field">
              <span><Package size={15} /> Warehouse{warehouseRequired ? ' *' : ''}</span>
              <select value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
                <option value="">Select warehouse</option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.warehouse_name} ({warehouse.warehouse_code})
                  </option>
                ))}
              </select>
            </label>

            {selectedCustomer ? (
              <div className="pos-customer-note">
                <strong>{selectedCustomer.customer_name}</strong>
                <span>{selectedCustomer.customer_type === 'business' ? 'Business customer' : 'Individual customer'}</span>
                <span>Credit limit: ₹ {Number(selectedCustomer.credit_limit).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                {selectedCustomer.gstin && <span>GSTIN: {selectedCustomer.gstin}</span>}
                <span>{selectedCustomer.credit_days} credit days</span>
              </div>
            ) : (
              <div className="pos-customer-note">
                <strong>
                  {duplicateCustomerPhone
                    ? 'Duplicate mobile number'
                    : currentPreviousSaleNameLookup?.status === 'found'
                      ? 'Returning guest'
                      : 'Walk-in / guest'}
                </strong>
                <span>
                  {duplicateCustomerPhone
                    ? 'More than one customer uses this number. Update the customer records before continuing.'
                    : walkInPhone && !normalizedWalkInPhone
                      ? 'Enter a valid 10-digit Indian mobile number, or clear it for a guest sale.'
                    : currentPreviousSaleNameLookup?.status === 'loading'
                      ? 'Checking previous sales for this mobile number…'
                      : currentPreviousSaleNameLookup?.status === 'found'
                        ? 'Previous sale found. The receipt name was filled from the latest sale.'
                        : currentPreviousSaleNameLookup?.status === 'error'
                          ? 'Unable to check previous sales. Enter the receipt name manually.'
                          : normalizedWalkInPhone
                            ? 'No customer or previous sale found. This sale will be recorded as a guest sale.'
                        : 'Leave the mobile number blank for a walk-in / guest sale.'}
                </span>
              </div>
            )}
            {!duplicateCustomerPhone && (
              <label className="pos-field">
                <span>
                  Receipt name
                  <small>
                    {selectedCustomer
                      ? 'From customer record'
                      : normalizedWalkInPhone
                        ? 'Required when mobile number is provided'
                      : currentPreviousSaleNameLookup?.status === 'found'
                        ? 'From previous sale · editable'
                        : currentPreviousSaleNameLookup?.status === 'loading'
                          ? 'Checking previous sales'
                          : 'Optional for walk-in / guest'}
                  </small>
                </span>
                <input
                  maxLength={200}
                  value={selectedCustomer?.customer_name ?? walkInName}
                  placeholder={selectedCustomer ? undefined : 'Enter name for receipt'}
                  readOnly={Boolean(selectedCustomer)}
                  disabled={currentPreviousSaleNameLookup?.status === 'loading'}
                  required={!selectedCustomer && Boolean(normalizedWalkInPhone)}
                  onChange={(event) => setWalkInName(event.target.value)}
                />
              </label>
            )}
          </div>

          <div className="pos-cart-heading">
            <div><h3>Billing cart</h3><span>{lines.length} {lines.length === 1 ? 'line item' : 'line items'}</span></div>
            {lines.length > 0 && (
              <button
                type="button"
                className="pos-clear-button"
                onClick={() => {
                  linesRef.current = []
                  setLines([])
                }}
                disabled={saving}
              >
                Clear cart
              </button>
            )}
          </div>

          <div className="pos-cart-list">
            {lines.length === 0 ? (
              <div className="pos-empty-cart">
                <span><ShoppingCart size={22} /></span>
                <strong>Your cart is empty</strong>
                <small>Add products from the panel to begin.</small>
              </div>
            ) : lines.map((line) => {
              const product = products.find((item) => item.id === line.product_id)
              const decimalPlaces = product?.decimal_places ?? 0
              const quantityStep = 1 / (10 ** decimalPlaces)
              const quantity = Number(line.quantity) || 0
              const lineDiscount = Number(line.discount_amount) || 0
              const gross = quantity * line.unit_price
              const lineTotal = gross - lineDiscount
                + Math.round((gross - lineDiscount) * (product?.tax_rate ?? 0)) / 100

              return (
                <article className="pos-cart-item" key={line.id}>
                  <div className="pos-cart-item-heading">
                    <span className="pos-cart-item-icon">
                      {product ? <ProductCardImage product={product} /> : <Package size={17} />}
                    </span>
                    <div>
                      <strong>{product?.product_name ?? 'Unavailable product'}</strong>
                      <small>{product?.sku || product?.unit_symbol || '—'} · ₹ {line.unit_price.toFixed(2)} / {product?.unit_symbol ?? 'unit'}</small>
                    </div>
                    <button type="button" className="pos-remove-button" onClick={() => removeLine(line.id)} disabled={saving} aria-label={`Remove ${product?.product_name ?? 'item'}`}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="pos-cart-controls">
                    <div className="pos-quantity-control" aria-label="Quantity">
                      <button
                        type="button"
                        onClick={() => {
                          const nextQuantity = Math.max(quantityStep, quantity - quantityStep)
                          updateLine(line.id, { quantity: String(Number(nextQuantity.toFixed(decimalPlaces))) })
                        }}
                        disabled={saving}
                        aria-label="Decrease quantity"
                      ><Minus size={13} /></button>
                      <input
                        type="number"
                        min={quantityStep}
                        step={quantityStep}
                        value={line.quantity}
                        onChange={(event) => updateLine(line.id, { quantity: event.target.value })}
                        required
                        aria-label={`${product?.product_name ?? 'Item'} quantity`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const nextQuantity = quantity + quantityStep
                          updateLine(line.id, { quantity: String(Number(nextQuantity.toFixed(decimalPlaces))) })
                        }}
                        disabled={saving}
                        aria-label="Increase quantity"
                      ><Plus size={13} /></button>
                    </div>
                    <label className="pos-mini-field">
                      <span>Price</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unit_price}
                        onChange={(event) => updateLine(line.id, { unit_price: Number(event.target.value) })}
                      />
                    </label>
                    <label className="pos-mini-field">
                      <span>Discount</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.discount_amount}
                        onChange={(event) => updateLine(line.id, { discount_amount: event.target.value })}
                      />
                    </label>
                  </div>
                  <div className="pos-cart-item-total">
                    <span>{quantity.toLocaleString('en-IN', { maximumFractionDigits: decimalPlaces })} {product?.unit_symbol ?? 'unit'}{product?.tax_rate ? ` · Tax ${product.tax_rate}%` : ''}</span>
                    <strong>₹ {lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                  </div>
                </article>
              )
            })}
          </div>

          <div className="pos-totals">
            <div><span>Subtotal</span><strong>₹ {totals.subtotal.toFixed(2)}</strong></div>
            <div><span>Discount</span><strong>− ₹ {totals.discount.toFixed(2)}</strong></div>
            <div><span>Tax</span><strong>₹ {totals.tax.toFixed(2)}</strong></div>
            <div className="pos-grand-total"><span>Total due</span><strong>₹ {totals.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></div>
          </div>

          <div className="pos-payment-section">
            <div className="pos-payment-heading">
              <div><h3>Payment</h3><span>Choose how the customer pays</span></div>
              <span className="pos-paid-badge"><CheckCircle2 size={13} /> {isWalkIn ? 'Full payment' : 'Payment details'}</span>
            </div>
            <div className="pos-payment-methods">
              {paymentMethods.map((method) => {
                const PaymentIcon = method.method_code === 'cash'
                  ? Banknote
                  : method.method_code.toLocaleLowerCase().includes('card')
                    ? CreditCard
                    : QrCode
                return (
                  <button
                    type="button"
                    key={method.id}
                    className={`pos-payment-method${paymentMethodId === method.id ? ' selected' : ''}`}
                    onClick={() => setPaymentMethodId(method.id)}
                    disabled={paidNow <= 0}
                    aria-pressed={paymentMethodId === method.id}
                  >
                    <PaymentIcon size={16} />{method.method_name}
                  </button>
                )
              })}
              {paymentMethods.length === 0 && <span className="pos-no-methods">No payment methods configured.</span>}
            </div>

            <label className="pos-field pos-amount-field">
              <span>Amount received</span>
              <div className="pos-amount-input">
                <span>₹</span>
                <input
                  type="number"
                  min="0"
                  max={totals.total}
                  step="0.01"
                  value={isWalkIn ? totals.total.toFixed(2) : paymentAmount === 'auto' ? totals.total.toFixed(2) : paymentAmount}
                  readOnly={isWalkIn}
                  onChange={(event) => setPaymentAmount(event.target.value)}
                />
              </div>
            </label>
            <div className="pos-payment-breakdown">
              <span>Received <strong>₹ {paidNow.toFixed(2)}</strong></span>
              <span>Balance due <strong className={balanceDue > 0 ? 'has-balance' : ''}>₹ {balanceDue.toFixed(2)}</strong></span>
            </div>

            {balanceDue > 0 && (
              <label className="pos-field">
                <span>Due date</span>
                <input
                  type="date"
                  value={dueDate}
                  min={toDateInput(new Date())}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </label>
            )}
            {paymentMethods.find((method) => method.id === paymentMethodId)?.method_code !== 'cash' && paidNow > 0 && (
              <label className="pos-field">
                <span>Transaction reference <small>Optional</small></span>
                <input maxLength={120} value={transactionReference} onChange={(event) => setTransactionReference(event.target.value)} />
              </label>
            )}
          </div>

          <label className="pos-field pos-notes-field">
            <span>Sale notes <small>Optional</small></span>
            <textarea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Add a note to this sale..." />
          </label>

          <div className="pos-checkout-actions">
            <button type="button" className="pos-draft-button" disabled={saving || lines.length === 0} onClick={() => void handleSubmit('draft')}>
              {saving ? 'Saving…' : 'Save as draft'}
            </button>
            <button type="submit" className="pos-complete-button" disabled={saving || lines.length === 0}>
              <CheckCircle2 size={17} />{saving ? 'Processing…' : 'Complete sale'}
            </button>
          </div>
        </aside>
      </form>
    </section>
  )
}
