
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Plus, QrCode, Trash2, X } from 'lucide-react'
import { salesApi } from '../api/sales'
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

export default function NewSaleForm({ branchId, onCancel, onCreated }: Props) {
  const [products, setProducts] = useState<SalesProduct[]>([])
  const [customers, setCustomers] = useState<SalesCustomer[]>([])
  const [paymentMethods, setPaymentMethods] = useState<SalesPaymentMethod[]>([])
  const [warehouses, setWarehouses] = useState<SalesWarehouse[]>([])
  const [customerId, setCustomerId] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [paymentMethodId, setPaymentMethodId] = useState('')
  const [paymentAmount, setPaymentAmount] = useState('auto')
  const [dueDate, setDueDate] = useState('')
  const [walkInName, setWalkInName] = useState('')
  const [walkInPhone, setWalkInPhone] = useState('')
  const [transactionReference, setTransactionReference] = useState('')
  const [lines, setLines] = useState<SaleLine[]>([
    { id: 1, product_id: '', quantity: '1', unit_price: 0, discount_amount: '0' },
  ])
  const [notes, setNotes] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [nextId, setNextId] = useState(2)
  const [scanInput, setScanInput] = useState('')
  const [scanError, setScanError] = useState('')
  const [productQrScannerOpen, setProductQrScannerOpen] = useState(false)
  const productQrVideoRef = useRef<HTMLVideoElement>(null)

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

  const selectedCustomer = customers.find((customer) => customer.id === customerId)
  const isWalkIn = !selectedCustomer
  const paidNow = isWalkIn
    ? totals.total
    : paymentAmount === 'auto'
      ? totals.total
      : Number(paymentAmount) || 0
  const balanceDue = Math.max(0, totals.total - paidNow)

  const updateLine = (id: number, changes: Partial<SaleLine>) => {
    setLines((current) =>
      current.map((line) =>
        line.id === id ? { ...line, ...changes } : line
      )
    )
  }

  const addLine = () => {
    setLines((current) => [
      ...current,
      {
        id: nextId,
        product_id: '',
        quantity: '1',
        unit_price: 0,
        discount_amount: '0',
      },
    ])
    setNextId((current) => current + 1)
  }

  const removeLine = (id: number) => {
    setLines((current) => current.filter((line) => line.id !== id))
  }

  const handleProductChange = (lineId: number, productId: string) => {
    const product = products.find((item) => item.id === productId)

    updateLine(lineId, {
      product_id: productId,
      unit_price: product?.selling_price ?? 0,
    })
  }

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

    const existingLine = lines.find((line) => line.product_id === product.id)
    if (existingLine) {
      setLines((current) => current.map((line) => (
        line.id === existingLine.id
          ? { ...line, quantity: String((Number(line.quantity) || 0) + 1) }
          : line
      )))
    } else {
      const emptyLine = lines.find((line) => !line.product_id)
      if (emptyLine) {
        setLines((current) => current.map((line) => (
          line.id === emptyLine.id
            ? {
              ...line,
              product_id: product.id,
              unit_price: product.selling_price,
            }
            : line
        )))
      } else {
        setLines((current) => [
          ...current,
          {
            id: nextId,
            product_id: product.id,
            quantity: '1',
            unit_price: product.selling_price,
            discount_amount: '0',
          },
        ])
        setNextId((current) => current + 1)
      }
    }

    setScanError('')
    return true
  }, [lines, nextId, products])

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
              setScanInput(result.data)
              applyScannedProductCode(result.data)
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

    if (lines.length === 0 || lines.some((line) => !line.product_id)) {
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

    if (warehouseRequired && !warehouseId) {
      setError('Please select a warehouse for inventory-tracked products.')
      return
    }

    const payload: SaleCreateRequest = {
      branch_id: branchId,
      customer_id: customerId || null,
      warehouse_id: warehouseId || null,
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
          walk_in_customer_name: isWalkIn ? walkInName.trim() || null : null,
          walk_in_customer_phone: isWalkIn ? walkInPhone.trim() || null : null,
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
    return <section className="panel"><p>Loading sale form...</p></section>
  }

  return (
    <section className="panel new-sale-panel">
      <div className="panel-header">
        <div>
          <h2>New Sale</h2>
          <p>Create a sales invoice draft</p>
        </div>
        <button type="button" className="outline-button" onClick={onCancel}>
          <ArrowLeft size={16} /> Back to Sales
        </button>
      </div>

      {error && <p className="sale-form-error" role="alert">{error}</p>}

      <form onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit('checkout')
      }}>
        <div className="sale-form-grid">
          <label>
            Customer type
            <select
              value={customerId}
              onChange={(event) => {
                const nextCustomerId = event.target.value
                const nextCustomer = customers.find((customer) => customer.id === nextCustomerId)
                setCustomerId(nextCustomerId)
                setPaymentAmount('auto')
                const nextDueDate = new Date()
                nextDueDate.setDate(nextDueDate.getDate() + (nextCustomer?.credit_days ?? 0))
                setDueDate(nextCustomer ? toDateInput(nextDueDate) : '')
              }}
            >
              <option value="">Walk-in / guest</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.customer_type === 'business' ? 'Business' : 'Individual'}: {customer.customer_name}
                  {customer.phone ? ` (${customer.phone})` : ''}
                </option>
              ))}
            </select>
          </label>

          <label>
            Warehouse {warehouseRequired ? '*' : ''}
            <select
              value={warehouseId}
              onChange={(event) => setWarehouseId(event.target.value)}
            >
              <option value="">Select warehouse</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.warehouse_name} ({warehouse.warehouse_code})
                </option>
              ))}
            </select>
          </label>
        </div>

        {selectedCustomer ? (
          <div className="sale-customer-summary">
            <span>{selectedCustomer.customer_type === 'business' ? 'Business customer' : 'Individual customer'}</span>
            {selectedCustomer.gstin && <span>GSTIN: {selectedCustomer.gstin}</span>}
            <span>Credit limit: ₹ {Number(selectedCustomer.credit_limit).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            <span>Credit days: {selectedCustomer.credit_days}</span>
          </div>
        ) : (
          <div className="sale-form-grid sale-walk-in-fields">
            <label>
              Receipt name <span>(optional)</span>
              <input maxLength={200} value={walkInName} onChange={(event) => setWalkInName(event.target.value)} />
            </label>
            <label>
              Receipt phone <span>(optional)</span>
              <input type="tel" maxLength={20} value={walkInPhone} onChange={(event) => setWalkInPhone(event.target.value)} />
            </label>
          </div>
        )}

        <div className="sale-items-heading">
          <h3>Sale Items</h3>
          <button type="button" className="outline-button" onClick={addLine}>
            <Plus size={16} /> Add Item
          </button>
        </div>

        <div className="sale-product-qr-scan">
          <label htmlFor="sale-product-qr">Scan product QR or barcode</label>
          <div className="sale-product-qr-controls">
            <input
              id="sale-product-qr"
              value={scanInput}
              onChange={(event) => {
                setScanInput(event.target.value)
                setScanError('')
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                if (applyScannedProductCode(scanInput)) setScanInput('')
              }}
              placeholder="Scan the system SKU or manufacturer QR"
            />
            <button
              type="button"
              className="outline-button"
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
              {productQrScannerOpen ? <X size={16} /> : <QrCode size={16} />}
              {productQrScannerOpen ? 'Stop scan' : 'Scan with camera'}
            </button>
          </div>
          <small>Scanning either the system QR or manufacturer QR adds the product to this sale.</small>
          {scanError && <p className="sale-form-error" role="alert">{scanError}</p>}
          {productQrScannerOpen && (
            <div className="sale-product-qr-camera">
              <video
                ref={productQrVideoRef}
                autoPlay
                playsInline
                muted
                aria-label="Product QR scanner camera"
              />
              <span>Point the camera at the product QR code.</span>
            </div>
          )}
        </div>

        {lines.map((line) => {
          const product = products.find((item) => item.id === line.product_id)

          return (
            <div className="sale-item-row" key={line.id}>
              <label className="sale-product-field">
                Product
                <select
                  value={line.product_id}
                  onChange={(event) =>
                    handleProductChange(line.id, event.target.value)
                  }
                  required
                >
                  <option value="">Select product</option>
                  {products.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.product_name} {item.sku ? `— ${item.sku}` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                SKU
                <input value={product?.sku ?? '—'} readOnly />
              </label>

              <label>
                Unit
                <input value={product?.unit_symbol ?? '—'} readOnly />
              </label>

              <label>
                Price (₹)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.unit_price}
                  onChange={(event) =>
                    updateLine(line.id, { unit_price: Number(event.target.value) })
                  }
                />
              </label>

              <label>
                Qty
                <input
                  type="number"
                  min={product ? 1 / (10 ** product.decimal_places) : 0.001}
                  step={product ? 1 / (10 ** product.decimal_places) : 'any'}
                  value={line.quantity}
                  onChange={(event) =>
                    updateLine(line.id, { quantity: event.target.value })
                  }
                  required
                />
              </label>

              <label>
                Discount (₹)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.discount_amount}
                  onChange={(event) =>
                    updateLine(line.id, { discount_amount: event.target.value })
                  }
                />
              </label>

              <label>
                Tax
                <input value={product ? `${product.tax_rate}%` : '—'} readOnly />
              </label>

              <button
                type="button"
                className="sale-remove-button"
                onClick={() => removeLine(line.id)}
                disabled={lines.length === 1}
                aria-label="Remove item"
              >
                <Trash2 size={17} />
              </button>
            </div>
          )
        })}

        <label className="sale-notes-field">
          Notes
          <textarea
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Optional sale notes"
          />
        </label>

        <div className="sale-total-box">
          <div><span>Subtotal</span><strong>₹ {totals.subtotal.toFixed(2)}</strong></div>
          <div><span>Discount</span><strong>₹ {totals.discount.toFixed(2)}</strong></div>
          <div><span>Tax</span><strong>₹ {totals.tax.toFixed(2)}</strong></div>
          <div><span>Amount received</span><strong>₹ {paidNow.toFixed(2)}</strong></div>
          <div><span>Balance due</span><strong>₹ {balanceDue.toFixed(2)}</strong></div>
          <div className="sale-grand-total">
            <span>Total</span><strong>₹ {totals.total.toFixed(2)}</strong>
          </div>
        </div>

        <div className="sale-form-grid sale-payment-fields">
          <label>
            Amount received (₹)
            <input
              type="number"
              min="0"
              max={totals.total}
              step="0.01"
              value={isWalkIn ? totals.total.toFixed(2) : paymentAmount === 'auto' ? totals.total.toFixed(2) : paymentAmount}
              readOnly={isWalkIn}
              onChange={(event) => setPaymentAmount(event.target.value)}
            />
          </label>
          <label>
            Payment method
            <select
              value={paymentMethodId}
              onChange={(event) => setPaymentMethodId(event.target.value)}
              disabled={paidNow <= 0}
            >
              <option value="">Select payment method</option>
              {paymentMethods.map((method) => (
                <option key={method.id} value={method.id}>{method.method_name}</option>
              ))}
            </select>
          </label>
          {balanceDue > 0 && (
            <label>
              Due date
              <input
                type="date"
                value={dueDate}
                min={toDateInput(new Date())}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </label>
          )}
          {paymentMethods.find((method) => method.id === paymentMethodId)?.method_code !== 'cash' && paidNow > 0 && (
            <label>
              Transaction reference <span>(optional)</span>
              <input maxLength={120} value={transactionReference} onChange={(event) => setTransactionReference(event.target.value)} />
            </label>
          )}
        </div>

        <div className="sale-form-actions">
          <button type="button" className="outline-button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="outline-button" disabled={saving || products.length === 0} onClick={() => void handleSubmit('draft')}>
            {saving ? 'Saving...' : 'Save Draft'}
          </button>
          <button type="submit" className="primary-button" disabled={saving || products.length === 0}>
            {saving ? 'Processing...' : 'Complete Sale'}
          </button>
        </div>
      </form>
    </section>
  )
}
