import { useEffect, useMemo, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { Boxes, Download, Grid3X3, List, PackagePlus, Printer, QrCode, Search, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import {
  inventoryApi,
  type InventoryExpiryBatch,
  type InventoryItem,
  type InventoryStatus,
  type InventorySummary,
} from '../api/inventory'
import { productsApi, type ProductImage } from '../api/products'
import { taxApi } from '../api/tax'
import type { Branch } from '../api/branch'
import OpeningStock from './OpeningStock'
import './InventoryManagement.css'

interface InventoryManagementProps {
  branchId: string | null
  businessId: string | null
  bengali: boolean
  canManageStock: boolean
  branches: Branch[]
  onBranchChange: (branchId: string | null) => void
}

type StatusFilter = 'all' | InventoryStatus
type TaxTreatmentFilter = 'all' | 'recoverable' | 'nonrecoverable'
type InventoryDetailsDialog = {
  type: 'expiry' | 'warehouse'
  item: InventoryItem
}
const expiryStatusOrder: InventoryExpiryBatch['expiry_status_id'][] = [
  'expired',
  'critical',
  'warning',
  'attention',
  'safe',
]

interface EffectiveTaxRateData {
  businessId: string
  rates: Record<string, number>
  error: string
}

const expiryStatusDetails: Record<
  InventoryExpiryBatch['expiry_status_id'],
  { label: string; bengaliLabel: string; color: string; textColor: string }
> = {
  expired: { label: 'Expired', bengaliLabel: 'মেয়াদ শেষ', color: '#991B1B', textColor: '#FFFFFF' },
  critical: { label: 'Critical', bengaliLabel: 'জরুরি', color: '#EF4444', textColor: '#FFFFFF' },
  warning: { label: 'Warning', bengaliLabel: 'সতর্কতা', color: '#F97316', textColor: '#FFFFFF' },
  attention: { label: 'Attention', bengaliLabel: 'মনোযোগ', color: '#FACC15', textColor: '#422006' },
  safe: { label: 'Safe', bengaliLabel: 'নিরাপদ', color: '#16A34A', textColor: '#FFFFFF' },
}

const emptySummary: InventorySummary = {
  tracked_product_count: 0,
  inventory_row_count: 0,
  in_stock_count: 0,
  low_stock_count: 0,
  out_of_stock_count: 0,
  estimated_purchase_value: 0,
}

function quantityForTaxFilter(item: InventoryItem, filter: TaxTreatmentFilter): number {
  if (filter === 'recoverable') return item.input_tax_recoverable_quantity
  if (filter === 'nonrecoverable') return item.input_tax_non_recoverable_quantity
  return item.available_quantity
}

function valueForTaxFilter(item: InventoryItem, filter: TaxTreatmentFilter): number {
  if (filter === 'recoverable') return item.input_tax_recoverable_value
  if (filter === 'nonrecoverable') return item.input_tax_non_recoverable_value
  return item.estimated_purchase_value
}

function getErrorMessage(error: unknown, fallback = 'Unable to load inventory.'): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : fallback
}

function formatQuantity(quantity: number, unit: string, decimalPlaces: number): string {
  return `${Number(quantity).toLocaleString('en-IN', {
    maximumFractionDigits: decimalPlaces,
  })} ${unit}`
}

function formatCurrency(value: number | string): string {
  return `₹ ${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function formatTaxRate(value: number): string {
  return `${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%`
}

function getSellingTaxRate(item: InventoryItem, effectiveTaxRates: Record<string, number>): number {
  return effectiveTaxRates[item.product_id] ?? Number(item.tax_rate)
}

function getSellingTaxAmount(item: InventoryItem, effectiveTaxRates: Record<string, number>): number {
  const taxRate = getSellingTaxRate(item, effectiveTaxRates)
  const sellingPrice = Number(item.selling_price)
  return Math.round((sellingPrice * taxRate / 100 + Number.EPSILON) * 100) / 100
}

function getSellingPriceWithTax(item: InventoryItem, effectiveTaxRates: Record<string, number>): number {
  const sellingPrice = Number(item.selling_price)
  const taxAmount = getSellingTaxAmount(item, effectiveTaxRates)
  return Math.round((sellingPrice + taxAmount + Number.EPSILON) * 100) / 100
}

function formatExpiryLeft(batch: InventoryExpiryBatch, bengali: boolean): string {
  if (batch.days_left < 0) {
    return bengali ? 'মেয়াদ শেষ' : `Expired ${Math.abs(batch.days_left)} days ago`
  }
  if (batch.days_left === 0) return bengali ? 'আজ মেয়াদ শেষ' : 'Expires today'
  return bengali
    ? `${batch.days_left} দিন বাকি`
    : `${batch.days_left} ${batch.days_left === 1 ? 'day' : 'days'} left`
}

function getExpiryBatches(item: InventoryItem): {
  warehouseName: string
  batch: InventoryExpiryBatch
}[] {
  return item.warehouse_stock
    .flatMap((warehouse) => warehouse.expiry_batches.map((batch) => ({
      warehouseName: warehouse.warehouse_name,
      batch,
    })))
    .sort((left, right) => left.batch.days_left - right.batch.days_left)
}

function ExpiryBatchCount({
  item,
  bengali,
  onClick,
}: {
  item: InventoryItem
  bengali: boolean
  onClick: () => void
}) {
  const batches = getExpiryBatches(item)
  if (!batches.length) {
    return <span className="inventory-no-expiry">{bengali ? 'মেয়াদের তারিখ নেই' : 'No expiry dates'}</span>
  }

  const countsByStatus = expiryStatusOrder
    .map((statusId) => ({
      statusId,
      count: batches.filter(({ batch }) => batch.expiry_status_id === statusId).length,
    }))
    .filter(({ count }) => count > 0)

  return (
    <button
      type="button"
      className="inventory-expiry-count"
      onClick={onClick}
      aria-label={bengali
        ? `${batches.length}টি মেয়াদের ব্যাচের বিস্তারিত দেখুন`
        : `View expiry batch counts and details: ${countsByStatus.map(({ statusId, count }) =>
          `${expiryStatusDetails[statusId].label} ${count}`,
        ).join(', ')}`}
      title={bengali ? 'মেয়াদের বিস্তারিত দেখুন' : 'View expiry details'}
    >
      {countsByStatus.map(({ statusId, count }) => {
        const detail = expiryStatusDetails[statusId]
        return (
          <span
            className="inventory-expiry-count-badge"
            key={statusId}
            style={{ backgroundColor: detail.color, color: detail.textColor }}
            aria-hidden="true"
          >
            {count}
          </span>
        )
      })}
    </button>
  )
}

function WarehouseStockSummary({
  item,
  bengali,
  onClick,
}: {
  item: InventoryItem
  bengali: boolean
  onClick: () => void
}) {
  if (!item.warehouse_stock.length) {
    return <span className="inventory-no-warehouse">{bengali ? 'কোনো গুদাম স্টক নেই' : 'No warehouse stock'}</span>
  }

  return (
    <div className="inventory-warehouse-stock-summary">
      {item.warehouse_stock.map((warehouse) => (
        <button
          type="button"
          className="inventory-warehouse-stock-chip"
          key={warehouse.warehouse_id}
          onClick={onClick}
          aria-label={bengali
            ? `${warehouse.warehouse_name}: ${formatQuantity(warehouse.available_quantity, item.unit_symbol, item.decimal_places)} গুদাম স্টক দেখুন`
            : `View warehouse stock: ${warehouse.warehouse_name}, ${formatQuantity(warehouse.available_quantity, item.unit_symbol, item.decimal_places)}`}
          title={`${warehouse.warehouse_name}: ${formatQuantity(
            warehouse.available_quantity,
            item.unit_symbol,
            item.decimal_places,
          )}`}
        >
          <span>{warehouse.warehouse_name}</span>
          <strong>{formatQuantity(
            warehouse.available_quantity,
            item.unit_symbol,
            item.decimal_places,
          )}</strong>
        </button>
      ))}
    </div>
  )
}

function InventoryProductImageButton({
  item,
  bengali,
  onClick,
  loading = false,
  className = '',
}: {
  item: InventoryItem
  bengali: boolean
  onClick: () => void
  loading?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      className={`inventory-product-image ${className}`}
      onClick={onClick}
      disabled={loading}
      aria-busy={loading}
      aria-label={bengali
        ? `${item.product_name} এর ছবি দেখুন`
        : `View images for ${item.product_name}`}
      title={bengali ? 'ছবি দেখুন' : 'View images'}
    >
      {item.primary_image_url
        ? <img src={item.primary_image_url} alt={item.product_name} loading="lazy" />
        : <Boxes size={20} aria-hidden="true" />}
    </button>
  )
}

function ViewProductQrButton({
  item,
  bengali,
  onClick,
  compact = false,
}: {
  item: InventoryItem
  bengali: boolean
  onClick: () => void
  compact?: boolean
}) {
  if (!item.sku && !item.manufacturer_qr) return null

  return (
    <button
      type="button"
      className={`inventory-view-qr-button${compact ? ' compact' : ''}`}
      onClick={onClick}
      aria-label={bengali ? `${item.product_name} এর QR দেখুন` : `View QR for ${item.product_name}`}
      title={bengali ? 'QR দেখুন' : 'View QR'}
    >
      <QrCode size={14} aria-hidden="true" />
      {!compact && <span>{bengali ? 'QR দেখুন' : 'View QR'}</span>}
    </button>
  )
}

function formatWarehouseStock(item: InventoryItem, bengali: boolean): string {
  const warehouseCount = item.warehouse_stock.length
  const countLabel = bengali
    ? `${warehouseCount}টি গুদাম`
    : `${warehouseCount} warehouse${warehouseCount === 1 ? '' : 's'}`
  return warehouseCount
    ? `${countLabel}: ${item.warehouse_stock.map((warehouse) =>
      `${warehouse.warehouse_name}: ${formatQuantity(
        warehouse.available_quantity,
        item.unit_symbol,
        item.decimal_places,
      )}`,
    ).join('; ')}`
    : countLabel
}

function formatExpirySummary(item: InventoryItem, bengali: boolean): string {
  const batches = getExpiryBatches(item)
  return batches.length
    ? batches.map(({ warehouseName, batch }) =>
      `${warehouseName}: ${formatQuantity(
        batch.available_quantity,
        item.unit_symbol,
        item.decimal_places,
      )}, ${formatExpiryLeft(batch, bengali)} (${bengali
        ? expiryStatusDetails[batch.expiry_status_id].bengaliLabel
        : expiryStatusDetails[batch.expiry_status_id].label})`,
    ).join('; ')
    : (bengali ? 'মেয়াদের তারিখ নেই' : 'No expiry dates')
}

function escapeReportText(value: string | number | null | undefined): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character)
}

function formatTaxTreatment(item: InventoryItem, bengali: boolean): string {
  const recoverable = item.input_tax_recoverable_quantity > 0
  const nonrecoverable = item.input_tax_non_recoverable_quantity > 0
  if (recoverable && nonrecoverable) return bengali ? 'মিশ্র' : 'Mixed'
  if (recoverable) return bengali ? 'পুনরুদ্ধারযোগ্য' : 'Recoverable'
  if (nonrecoverable) return bengali ? 'পুনরুদ্ধারযোগ্য নয়' : 'Non-recoverable'
  return bengali ? 'শ্রেণিবদ্ধ নয়' : 'Unclassified'
}

export default function InventoryManagement({
  branchId,
  businessId,
  bengali,
  canManageStock,
  branches,
  onBranchChange,
}: InventoryManagementProps) {
  const [items, setItems] = useState<InventoryItem[]>([])
  const [summary, setSummary] = useState<InventorySummary>(emptySummary)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchText, setSearchText] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [taxTreatmentFilter, setTaxTreatmentFilter] = useState<TaxTreatmentFilter>('all')
  const [inventoryView, setInventoryView] = useState<'line' | 'card'>('card')
  const [showSellingPriceWithTax, setShowSellingPriceWithTax] = useState(false)
  const [effectiveTaxRateData, setEffectiveTaxRateData] = useState<EffectiveTaxRateData | null>(null)
  const [showOpeningStock, setShowOpeningStock] = useState(false)
  const [inventoryDetailsDialog, setInventoryDetailsDialog] = useState<InventoryDetailsDialog | null>(null)
  const [productMediaItem, setProductMediaItem] = useState<InventoryItem | null>(null)
  const [productMediaView, setProductMediaView] = useState<'images' | 'qr'>('images')
  const [productMediaImages, setProductMediaImages] = useState<ProductImage[]>([])
  const [productImageError, setProductImageError] = useState('')
  const [loadingProductImageId, setLoadingProductImageId] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const productImageRequestId = useRef(0)

  useEffect(() => {
    if (!showSellingPriceWithTax || !businessId) return

    let current = true

    void taxApi.listProductTaxAssignments(businessId)
      .then((assignments) => {
        if (!current) return
        const rates: Record<string, number> = {}
        assignments.forEach((assignment) => {
          const assignedRate = assignment.effective_total_rate ?? assignment.total_rate
          if (assignedRate === null || assignedRate === undefined) return
          const rate = Number(assignedRate)
          if (Number.isFinite(rate) && rate >= 0) {
            rates[assignment.product_id] = rate
          }
        })
        setEffectiveTaxRateData({ businessId, rates, error: '' })
      })
      .catch((requestError: unknown) => {
        if (current) {
          setEffectiveTaxRateData({
            businessId,
            rates: {},
            error: `Unable to load assigned tax rates; using saved product tax rates. ${getErrorMessage(requestError)}`,
          })
        }
      })

    return () => {
      current = false
    }
  }, [businessId, showSellingPriceWithTax])

  const currentTaxRateData = effectiveTaxRateData?.businessId === businessId
    ? effectiveTaxRateData
    : null
  const effectiveTaxRates = currentTaxRateData?.rates ?? {}
  const taxRatesLoading = showSellingPriceWithTax && Boolean(businessId) && !currentTaxRateData
  const taxRatesError = showSellingPriceWithTax
    ? !businessId
      ? 'Business context is unavailable; using saved product tax rates.'
      : currentTaxRateData?.error ?? ''
    : ''

  useEffect(() => {
    let current = true

    async function loadInventory() {
      setLoading(true)
      setError('')
      try {
        const response = await inventoryApi.getInventory(branchId)
        if (!current) return
        setItems(response.items)
        setSummary(response.summary)
      } catch (requestError: unknown) {
        if (current) setError(getErrorMessage(requestError))
      } finally {
        if (current) setLoading(false)
      }
    }

    void loadInventory()
    return () => {
      current = false
    }
  }, [branchId, refreshKey])

  useEffect(() => {
    if (!inventoryDetailsDialog && !productMediaItem) return

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setInventoryDetailsDialog(null)
        productImageRequestId.current += 1
        setLoadingProductImageId(null)
        setProductMediaItem(null)
        setProductMediaImages([])
        setProductImageError('')
      }
    }

    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [inventoryDetailsDialog, productMediaItem])

  const visibleItems = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    return items.filter((item) => {
      const matchesSearch = !query || [
        item.product_name,
        item.sku ?? '',
        item.barcode ?? '',
        item.branch_name,
        ...item.warehouse_stock.map((warehouse) => warehouse.warehouse_name),
      ].some((value) => value.toLowerCase().includes(query))
      return matchesSearch
        && (statusFilter === 'all' || item.stock_status === statusFilter)
        && (
          taxTreatmentFilter === 'all'
          || quantityForTaxFilter(item, taxTreatmentFilter) > 0
        )
    })
  }, [items, searchText, statusFilter, taxTreatmentFilter])
  const statusLabel = (status: InventoryStatus) => {
    if (bengali) {
      if (status === 'in_stock') return 'পর্যাপ্ত'
      if (status === 'low_stock') return 'কম স্টক'
      return 'স্টক শেষ'
    }
    if (status === 'in_stock') return 'In stock'
    if (status === 'low_stock') return 'Low stock'
    return 'Out of stock'
  }
  const openProductImages = async (item: InventoryItem) => {
    if (!businessId) {
      setProductImageError('Business context is unavailable.')
      return
    }

    const requestId = productImageRequestId.current + 1
    productImageRequestId.current = requestId
    setLoadingProductImageId(item.product_id)
    setProductImageError('')

    try {
      const response = await productsApi.getProductImages(businessId, item.product_id)
      if (requestId !== productImageRequestId.current) return
      if (!response.images.length && !item.primary_image_url) return

      setProductMediaImages(response.images)
      setProductMediaView('images')
      setProductMediaItem(item)
    } catch (requestError: unknown) {
      if (requestId !== productImageRequestId.current) return
      const message = getErrorMessage(requestError, 'Unable to load product images.')
      if (item.primary_image_url) {
        setProductMediaImages([])
        setProductMediaView('images')
        setProductMediaItem(item)
        setProductImageError(message)
      } else {
        setProductImageError(message)
      }
    } finally {
      if (requestId === productImageRequestId.current) setLoadingProductImageId(null)
    }
  }
  const openProductQr = (item: InventoryItem) => {
    productImageRequestId.current += 1
    setLoadingProductImageId(null)
    setProductImageError('')
    setProductMediaImages([])
    setProductMediaView('qr')
    setProductMediaItem(item)
  }
  const closeProductMedia = () => {
    productImageRequestId.current += 1
    setLoadingProductImageId(null)
    setProductMediaItem(null)
    setProductMediaImages([])
    setProductImageError('')
  }
  const downloadExcelCsv = () => {
    const reportRows: (string | number)[][] = [
      [
        'Product', 'SKU', 'Barcode', 'Branch', 'Available', 'Minimum',
        'Warehouse stock', 'Expiry left', 'Stock status', 'Input tax treatment',
        'Selling price',
        ...(showSellingPriceWithTax
          ? ['Selling price incl. tax', 'Tax amount', 'Selling tax rate']
          : []),
        'Estimated value',
      ],
      ...visibleItems.map((item) => [
        item.product_name,
        item.sku ?? '',
        item.barcode ?? '',
        item.branch_name,
        quantityForTaxFilter(item, taxTreatmentFilter),
        item.min_stock_level,
        formatWarehouseStock(item, bengali),
        formatExpirySummary(item, bengali),
        statusLabel(item.stock_status),
        formatTaxTreatment(item, bengali),
        item.selling_price,
        ...(showSellingPriceWithTax
          ? [
            getSellingPriceWithTax(item, effectiveTaxRates),
            getSellingTaxAmount(item, effectiveTaxRates),
            formatTaxRate(getSellingTaxRate(item, effectiveTaxRates)),
          ]
          : []),
        valueForTaxFilter(item, taxTreatmentFilter),
      ]),
    ]
    const csv = `\uFEFF${reportRows.map((row) => row.map((value) => {
      const text = String(value).replace(/^([=+@-])/, "'$1")
      return `"${text.replaceAll('"', '""')}"`
    }).join(',')).join('\r\n')}`
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `inventory-report-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const printPdfReport = () => {
    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      setError('Allow pop-ups to create the PDF report.')
      return
    }

    const rows = visibleItems.map((item) => `
      <tr>
        <td>${item.primary_image_url ? `<img src="${escapeReportText(item.primary_image_url)}" alt="">` : ''}${escapeReportText(item.product_name)}</td>
        <td>${escapeReportText(item.sku || '—')}</td>
        <td>${escapeReportText(item.branch_name)}</td>
        <td>${escapeReportText(formatQuantity(quantityForTaxFilter(item, taxTreatmentFilter), item.unit_symbol, item.decimal_places))}</td>
        <td>${escapeReportText(formatQuantity(item.min_stock_level, item.unit_symbol, item.decimal_places))}</td>
        <td>${escapeReportText(formatWarehouseStock(item, bengali))}</td>
        <td>${escapeReportText(formatExpirySummary(item, bengali))}</td>
        <td>${escapeReportText(statusLabel(item.stock_status))}</td>
        <td>${escapeReportText(formatTaxTreatment(item, bengali))}</td>
        <td>${escapeReportText(formatCurrency(item.selling_price))}</td>
        ${showSellingPriceWithTax
          ? `<td>${escapeReportText(formatCurrency(getSellingPriceWithTax(item, effectiveTaxRates)))}</td>
             <td>${escapeReportText(formatCurrency(getSellingTaxAmount(item, effectiveTaxRates)))}</td>
             <td>${escapeReportText(formatTaxRate(getSellingTaxRate(item, effectiveTaxRates)))}</td>`
          : ''}
        <td>${escapeReportText(formatCurrency(valueForTaxFilter(item, taxTreatmentFilter)))}</td>
      </tr>
    `).join('')

    printWindow.addEventListener('load', () => {
      printWindow.focus()
      printWindow.print()
    }, { once: true })
    printWindow.document.write(`<!doctype html>
      <html><head><meta charset="utf-8"><title>Inventory report</title>
      <style>
        @page { size: landscape; margin: 14mm; }
        body { color: #293d34; font: 12px Arial, sans-serif; }
        h1 { margin: 0 0 5px; font-size: 20px; }
        p { margin: 0 0 16px; color: #65756d; }
        table { width: 100%; border-collapse: collapse; }
        th, td { padding: 8px; border: 1px solid #dfe7e2; text-align: left; }
        th { background: #edf4f0; }
        td img { width: 34px; height: 34px; margin-right: 8px; object-fit: cover; vertical-align: middle; }
      </style></head><body>
      <h1>Inventory report</h1>
      <p>${visibleItems.length} product-branch records · ${new Date().toLocaleDateString()}</p>
      <table><thead><tr><th>Product</th><th>SKU</th><th>Branch</th><th>Available</th><th>Minimum</th><th>Warehouse stock</th><th>Expiry left</th><th>Status</th><th>Input tax</th><th>Selling price</th>${showSellingPriceWithTax ? '<th>Selling price incl. tax</th><th>Tax amount</th><th>Selling tax rate</th>' : ''}<th>Estimated value</th></tr></thead>
      <tbody>${rows}</tbody></table></body></html>`)
    printWindow.document.close()
  }

  if (showOpeningStock) {
    return (
      <OpeningStock
        branchId={branchId}
        bengali={bengali}
        onCancel={() => setShowOpeningStock(false)}
        onStockPosted={() => setRefreshKey((key) => key + 1)}
        onCompleted={() => {
          setShowOpeningStock(false)
        }}
      />
    )
  }

  return (
    <section className="inventory-page">
      <header className="inventory-heading">
        <div className="inventory-title">
          <span className="inventory-eyebrow">{bengali ? 'ব্যবসার ইনভেন্টরি' : 'BUSINESS INVENTORY'}</span>
          <h1><Boxes size={25} />{bengali ? 'ইনভেন্টরি' : 'Inventory'}</h1>
          <p>
            {bengali
              ? 'শাখা ও গুদামভিত্তিক স্টক, মেয়াদ বাকি এবং কম স্টকের পণ্য দেখুন।'
              : 'View branch and warehouse stock, expiry left, and low-stock products.'}
          </p>
        </div>
        <div className="inventory-header-actions">
          <label className="inventory-tax-switch">
            <span>{bengali ? 'করসহ বিক্রয়মূল্য দেখান' : 'Show selling price with tax'}</span>
            <input
              type="checkbox"
              role="switch"
              checked={showSellingPriceWithTax}
              onChange={(event) => {
                setEffectiveTaxRateData(null)
                setShowSellingPriceWithTax(event.target.checked)
              }}
            />
            <span className="inventory-tax-switch-track" aria-hidden="true"><span /></span>
          </label>
          {canManageStock && (
            <button
              type="button"
              className="inventory-primary-button"
              onClick={() => setShowOpeningStock(true)}
            >
              <PackagePlus size={17} />
              {bengali ? 'প্রাথমিক স্টক যোগ করুন' : 'Add Opening Stock'}
            </button>
          )}
        </div>
      </header>

      {error && <div className="inventory-alert" role="alert">{error}</div>}
      {productImageError && !productMediaItem && (
        <div className="inventory-alert" role="alert">{productImageError}</div>
      )}
      {showSellingPriceWithTax && taxRatesError && (
        <div className="inventory-note" role="status">
          {bengali
            ? 'নির্ধারিত করের হার লোড করা যায়নি; সংরক্ষিত পণ্যের করের হার ব্যবহার করা হচ্ছে।'
            : taxRatesError}
        </div>
      )}
      {showSellingPriceWithTax && taxRatesLoading && (
        <div className="inventory-note" role="status">
          {bengali ? 'নির্ধারিত করের হার লোড হচ্ছে…' : 'Loading assigned tax rates…'}
        </div>
      )}

      <div className="inventory-summary">
        <article className="inventory-summary-card inventory-summary-products">
          <span>{bengali ? 'ট্র্যাক করা পণ্য' : 'Tracked products'}</span>
          <strong>{summary.tracked_product_count.toLocaleString('en-IN')}</strong>
        </article>
        <article className="inventory-summary-card inventory-summary-instock">
          <span>{bengali ? 'পর্যাপ্ত স্টক' : 'In stock'}</span>
          <strong className="inventory-count-good">{summary.in_stock_count.toLocaleString('en-IN')}</strong>
        </article>
        <article className="inventory-summary-card inventory-summary-low">
          <span>{bengali ? 'কম স্টক' : 'Low stock'}</span>
          <strong className="inventory-count-low">{summary.low_stock_count.toLocaleString('en-IN')}</strong>
        </article>
        <article className="inventory-summary-card inventory-summary-out">
          <span>{bengali ? 'স্টক শেষ' : 'Out of stock'}</span>
          <strong className="inventory-count-out">{summary.out_of_stock_count.toLocaleString('en-IN')}</strong>
        </article>
        <article className="inventory-summary-card inventory-value-card inventory-summary-value">
          <span>{bengali ? 'আনুমানিক ক্রয়মূল্য' : 'Estimated purchase value'}</span>
          <strong>{formatCurrency(summary.estimated_purchase_value)}</strong>
        </article>
      </div>

      <div className="inventory-list-card">
        <div className="inventory-list-heading">
          <div className="inventory-toolbar">
            <div className="inventory-filters">
            <label className="inventory-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder={bengali ? 'পণ্য বা গুদাম খুঁজুন' : 'Search product or warehouse'}
              />
            </label>
            <label className="inventory-branch-select">
              <select
                value={branchId ?? 'all'}
                onChange={(event) => onBranchChange(
                  event.target.value === 'all' ? null : event.target.value,
                )}
                aria-label={bengali ? 'শাখা বদলান' : 'Switch branch'}
              >
                <option value="all">{bengali ? 'সব শাখা' : 'All branches'}</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.branch_name}
                  </option>
                ))}
              </select>
            </label>
            <div
              className="sales-status-tabs inventory-status-tabs"
              role="group"
              aria-label={bengali ? 'স্টকের অবস্থা ফিল্টার' : 'Filter inventory status'}
            >
              <button type="button" className={statusFilter === 'all' ? 'active' : ''} onClick={() => setStatusFilter('all')}>
                {bengali ? 'সব অবস্থা' : 'All statuses'}
              </button>
              <button type="button" className={statusFilter === 'in_stock' ? 'active' : ''} onClick={() => setStatusFilter('in_stock')}>
                {bengali ? 'পর্যাপ্ত' : 'In stock'}
              </button>
              <button type="button" className={statusFilter === 'low_stock' ? 'active' : ''} onClick={() => setStatusFilter('low_stock')}>
                {bengali ? 'কম স্টক' : 'Low stock'}
              </button>
              <button type="button" className={statusFilter === 'out_of_stock' ? 'active' : ''} onClick={() => setStatusFilter('out_of_stock')}>
                {bengali ? 'স্টক শেষ' : 'Out of stock'}
              </button>
            </div>
            <div
              className="sales-status-tabs inventory-status-tabs inventory-tax-tabs"
              role="group"
              aria-label={bengali ? 'ইনপুট কর অনুযায়ী স্টক ফিল্টার' : 'Filter stock by input tax treatment'}
            >
              <button
                type="button"
                className={taxTreatmentFilter === 'all' ? 'active' : ''}
                onClick={() => setTaxTreatmentFilter('all')}
              >
                {bengali ? 'সব' : 'All'}
              </button>
              <button
                type="button"
                className={taxTreatmentFilter === 'recoverable' ? 'active' : ''}
                onClick={() => setTaxTreatmentFilter('recoverable')}
              >
                {bengali ? 'কর পুনরুদ্ধারযোগ্য' : 'Tax recoverable'}
              </button>
              <button
                type="button"
                className={taxTreatmentFilter === 'nonrecoverable' ? 'active' : ''}
                onClick={() => setTaxTreatmentFilter('nonrecoverable')}
              >
                {bengali ? 'কর পুনরুদ্ধারযোগ্য নয়' : 'Non-recoverable'}
              </button>
            </div>
            <div className="inventory-view-toggle" role="group" aria-label={bengali ? 'ইনভেন্টরি ভিউ' : 'Inventory view'}>
              <button
                type="button"
                className={inventoryView === 'line' ? 'active' : ''}
                onClick={() => setInventoryView('line')}
                aria-label={bengali ? 'লাইন ভিউ' : 'Line view'}
                aria-pressed={inventoryView === 'line'}
                title={bengali ? 'লাইন ভিউ' : 'Line view'}
              >
                <List size={15} />
              </button>
              <button
                type="button"
                className={inventoryView === 'card' ? 'active' : ''}
                onClick={() => setInventoryView('card')}
                aria-label={bengali ? 'কার্ড ভিউ' : 'Card view'}
                aria-pressed={inventoryView === 'card'}
                title={bengali ? 'কার্ড ভিউ' : 'Card view'}
              >
                <Grid3X3 size={15} />
              </button>
            </div>
            <button
              type="button"
              className="inventory-filter-clear"
              disabled={!searchText && statusFilter === 'all' && taxTreatmentFilter === 'all'}
              onClick={() => {
                setSearchText('')
                setStatusFilter('all')
                setTaxTreatmentFilter('all')
              }}
            >
              {bengali ? 'মুছুন' : 'Clear'}
            </button>
            </div>
            <div className="inventory-report-actions">
              <button type="button" className="inventory-report-button" onClick={downloadExcelCsv} disabled={loading || taxRatesLoading || visibleItems.length === 0}>
                <Download size={15} />
                {bengali ? 'এক্সেল' : 'Excel'}
              </button>
              <button type="button" className="inventory-report-button" onClick={printPdfReport} disabled={loading || taxRatesLoading || visibleItems.length === 0}>
                <Printer size={15} />
                PDF
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="inventory-empty">{bengali ? 'ইনভেন্টরি লোড হচ্ছে…' : 'Loading inventory…'}</div>
        ) : visibleItems.length === 0 ? (
          <div className="inventory-empty">
            {items.length === 0
              ? (bengali
                ? 'কোনো সক্রিয় ইনভেন্টরি-ট্র্যাক করা পণ্য নেই। আগে পণ্য যোগ করুন।'
                : 'No active inventory-tracked products found. Add products first.')
              : taxTreatmentFilter === 'recoverable'
                ? (bengali
                  ? 'নির্বাচিত ফিল্টারে ইনপুট কর পুনরুদ্ধারযোগ্য হিসেবে চিহ্নিত কোনো স্টক নেই।'
                  : 'No stock marked input tax recoverable matches the current filters.')
                : taxTreatmentFilter === 'nonrecoverable'
                  ? (bengali
                    ? 'নির্বাচিত ফিল্টারে ইনপুট কর পুনরুদ্ধারযোগ্য নয় হিসেবে চিহ্নিত কোনো স্টক নেই।'
                    : 'No stock marked input tax non-recoverable matches the current filters.')
                  : (bengali ? 'কোনো ফলাফল পাওয়া যায়নি।' : 'No inventory rows match your filters.')}
          </div>
        ) : inventoryView === 'card' ? (
          <div className="inventory-card-grid">
            {visibleItems.map((item) => (
              <article className="inventory-item-card" key={`${item.branch_id}:${item.product_id}`}>
                <div className="inventory-item-card-main">
                  <div className="inventory-item-card-product-media">
                    <InventoryProductImageButton
                      item={item}
                      bengali={bengali}
                      className="inventory-card-product-image"
                      onClick={() => { void openProductImages(item) }}
                      loading={loadingProductImageId === item.product_id}
                    />
                  </div>
                  <div className="inventory-item-card-content">
                    <div className="inventory-item-card-sku-row">
                      <div className="inventory-item-card-name">
                        <span>
                          {!item.is_active ? (bengali ? 'নিষ্ক্রিয়' : 'Inactive') : ''}
                          {!item.is_active && item.sku ? ' · ' : ''}
                          {item.sku ? `SKU: ${item.sku}` : (bengali ? 'SKU নেই' : 'No SKU')}
                          {item.barcode ? ` · ${bengali ? 'বারকোড' : 'Barcode'}: ${item.barcode}` : ''}
                        </span>
                      </div>
                      <span className={`inventory-status ${item.stock_status}`}>
                        {statusLabel(item.stock_status)}
                      </span>
                    </div>
                    <div className="inventory-item-card-branch">{item.branch_name}</div>
                    <div className="inventory-item-card-metrics">
                      <div>
                        <span>{bengali ? 'বর্তমান স্টক' : 'Available'}</span>
                        <strong>{formatQuantity(
                          quantityForTaxFilter(item, taxTreatmentFilter),
                          item.unit_symbol,
                          item.decimal_places,
                        )}</strong>
                      </div>
                      <div>
                        <span>{bengali ? 'ন্যূনতম স্টক' : 'Minimum'}</span>
                        <strong>{formatQuantity(item.min_stock_level, item.unit_symbol, item.decimal_places)}</strong>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="inventory-item-card-title-row">
                  <strong className="inventory-item-card-title">{item.product_name}</strong>
                  <ViewProductQrButton
                    item={item}
                    bengali={bengali}
                    onClick={() => openProductQr(item)}
                  />
                </div>
                <div className="inventory-item-card-details">
                  <div className="inventory-item-card-detail">
                    <WarehouseStockSummary
                      item={item}
                      bengali={bengali}
                      onClick={() => setInventoryDetailsDialog({ type: 'warehouse', item })}
                    />
                  </div>
                  <div className="inventory-item-card-detail inventory-expiry-detail">
                    <span>{bengali ? 'মেয়াদ বাকি' : 'Expiry left'}</span>
                    <ExpiryBatchCount
                      item={item}
                      bengali={bengali}
                      onClick={() => setInventoryDetailsDialog({ type: 'expiry', item })}
                    />
                  </div>
                </div>
                <div className="inventory-item-card-pricing">
                  <div className="inventory-item-card-value">
                    <span>{bengali ? 'আনুমানিক মূল্য' : 'Est. value'}</span>
                    <strong>{formatCurrency(valueForTaxFilter(item, taxTreatmentFilter))}</strong>
                  </div>
                  <div className="inventory-selling-price">
                    <div className="inventory-selling-price-row">
                      <span>{bengali ? 'বিক্রয়মূল্য' : 'Selling price'}</span>
                      <strong>{formatCurrency(item.selling_price)}</strong>
                    </div>
                    {showSellingPriceWithTax && (
                      <>
                        <div className="inventory-selling-price-row">
                          <span>{bengali ? 'করসহ বিক্রয়মূল্য' : 'Selling price incl. tax'}</span>
                          <strong>
                            {taxRatesLoading
                              ? (bengali ? 'লোড হচ্ছে…' : 'Loading…')
                              : formatCurrency(getSellingPriceWithTax(item, effectiveTaxRates))}
                          </strong>
                        </div>
                        {!taxRatesLoading && (
                          <small>
                            {bengali ? 'কর' : 'Tax'}: {formatCurrency(
                              getSellingTaxAmount(item, effectiveTaxRates),
                            )} ({formatTaxRate(getSellingTaxRate(item, effectiveTaxRates))})
                          </small>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>{bengali ? 'পণ্য' : 'Product'}</th>
                  <th>{bengali ? 'শাখা' : 'Branch'}</th>
                  <th>{bengali ? 'বর্তমান স্টক' : 'Available'}</th>
                  <th>{bengali ? 'ন্যূনতম স্টক' : 'Minimum'}</th>
                  <th>{bengali ? 'সামগ্রিক অবস্থা' : 'Overall status'}</th>
                  <th>{bengali ? 'গুদাম স্টক' : 'Warehouse stock'}</th>
                  <th>{bengali ? 'মেয়াদ বাকি' : 'Expiry left'}</th>
                  <th>{bengali ? 'বিক্রয়মূল্য' : 'Selling price'}</th>
                  {showSellingPriceWithTax && (
                    <>
                      <th>{bengali ? 'করসহ বিক্রয়মূল্য' : 'Selling price incl. tax'}</th>
                      <th>{bengali ? 'কর পরিমাণ' : 'Tax amount'}</th>
                    </>
                  )}
                  <th>{bengali ? 'আনুমানিক মূল্য' : 'Est. value'}</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((item) => (
                  <tr key={`${item.branch_id}:${item.product_id}`}>
                    <td>
                      <div className="inventory-product-cell">
                        <InventoryProductImageButton
                          item={item}
                          bengali={bengali}
                          onClick={() => { void openProductImages(item) }}
                          loading={loadingProductImageId === item.product_id}
                        />
                        <div className="inventory-product-copy">
                          <div className="inventory-product-titleline">
                            <strong>{item.product_name}</strong>
                            <ViewProductQrButton
                              item={item}
                              bengali={bengali}
                              compact
                              onClick={() => openProductQr(item)}
                            />
                          </div>
                          <span className="inventory-product-meta">
                            {!item.is_active ? (bengali ? 'নিষ্ক্রিয়' : 'Inactive') : ''}
                            {!item.is_active && item.sku ? ' · ' : ''}
                            {item.sku ? `SKU: ${item.sku}` : (bengali ? 'SKU নেই' : 'No SKU')}
                            {item.barcode ? ` · ${bengali ? 'বারকোড' : 'Barcode'}: ${item.barcode}` : ''}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>{item.branch_name}</td>
                    <td className="inventory-quantity">
                      {formatQuantity(
                        quantityForTaxFilter(item, taxTreatmentFilter),
                        item.unit_symbol,
                        item.decimal_places,
                      )}
                    </td>
                    <td>{formatQuantity(item.min_stock_level, item.unit_symbol, item.decimal_places)}</td>
                    <td>
                      <span className={`inventory-status ${item.stock_status}`}>
                        {statusLabel(item.stock_status)}
                      </span>
                    </td>
                    <td>
                      <WarehouseStockSummary
                        item={item}
                        bengali={bengali}
                        onClick={() => setInventoryDetailsDialog({ type: 'warehouse', item })}
                      />
                    </td>
                    <td>
                      <ExpiryBatchCount
                        item={item}
                        bengali={bengali}
                        onClick={() => setInventoryDetailsDialog({ type: 'expiry', item })}
                      />
                    </td>
                    <td className="inventory-selling-price-cell">
                      <strong>{formatCurrency(item.selling_price)}</strong>
                    </td>
                    {showSellingPriceWithTax && (
                      <>
                      <td className="inventory-selling-price-cell">
                        {taxRatesLoading
                          ? (bengali ? 'লোড হচ্ছে…' : 'Loading…')
                          : <>
                            <strong>{formatCurrency(getSellingPriceWithTax(item, effectiveTaxRates))}</strong>
                            <small>{bengali ? 'কর' : 'Tax'}: {formatTaxRate(getSellingTaxRate(item, effectiveTaxRates))}</small>
                          </>}
                      </td>
                      <td className="inventory-selling-price-cell">
                        {taxRatesLoading
                          ? (bengali ? 'লোড হচ্ছে…' : 'Loading…')
                          : <strong>{formatCurrency(getSellingTaxAmount(item, effectiveTaxRates))}</strong>}
                      </td>
                      </>
                    )}
                    <td>{formatCurrency(valueForTaxFilter(item, taxTreatmentFilter))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {inventoryDetailsDialog && (
        <div
          className="inventory-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setInventoryDetailsDialog(null)
          }}
        >
          <section
            className={`inventory-expiry-dialog${inventoryDetailsDialog.type === 'warehouse' ? ' inventory-warehouse-dialog' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="inventory-details-dialog-title"
          >
            <header className="inventory-expiry-dialog-heading">
              <div>
                <h2 id="inventory-details-dialog-title">
                  {inventoryDetailsDialog.type === 'warehouse'
                    ? (bengali ? 'গুদাম স্টক' : 'Warehouse stock')
                    : (bengali ? 'মেয়াদ বাকি' : 'Expiry left')}
                </h2>
                <p>{inventoryDetailsDialog.item.product_name} · {inventoryDetailsDialog.item.branch_name}</p>
              </div>
              <button
                type="button"
                className="inventory-expiry-dialog-close"
                onClick={() => setInventoryDetailsDialog(null)}
                aria-label={bengali ? 'বন্ধ করুন' : 'Close'}
                autoFocus
              >
                <X size={18} />
              </button>
            </header>
            <div className={`inventory-expiry-dialog-list${inventoryDetailsDialog.type === 'warehouse' ? ' inventory-warehouse-dialog-list' : ''}`}>
              {inventoryDetailsDialog.type === 'warehouse'
                ? inventoryDetailsDialog.item.warehouse_stock.map((warehouse) => (
                  <article className="inventory-warehouse-dialog-item" key={warehouse.warehouse_id}>
                    <div className="inventory-warehouse-dialog-icon"><Boxes size={17} aria-hidden="true" /></div>
                    <strong>{warehouse.warehouse_name}</strong>
                    <span>{formatQuantity(
                      warehouse.available_quantity,
                      inventoryDetailsDialog.item.unit_symbol,
                      inventoryDetailsDialog.item.decimal_places,
                    )}</span>
                  </article>
                ))
                : getExpiryBatches(inventoryDetailsDialog.item).map(({ warehouseName, batch }, index) => {
                  const detail = expiryStatusDetails[batch.expiry_status_id]
                  return (
                    <article
                      className="inventory-expiry-dialog-item"
                      key={`${warehouseName}:${batch.expiry_date}:${index}`}
                    >
                      <div className="inventory-expiry-dialog-item-heading">
                        <strong>{warehouseName}</strong>
                        <span>{batch.expiry_date}</span>
                      </div>
                      <p>
                        {formatQuantity(
                          batch.available_quantity,
                          inventoryDetailsDialog.item.unit_symbol,
                          inventoryDetailsDialog.item.decimal_places,
                        )} · {formatExpiryLeft(batch, bengali)}
                      </p>
                      <span
                        className="inventory-expiry-status"
                        style={{ backgroundColor: detail.color, color: detail.textColor }}
                      >
                        {bengali ? detail.bengaliLabel : detail.label}
                      </span>
                    </article>
                  )
                })}
            </div>
          </section>
        </div>
      )}
      {productMediaItem && (
        <div
          className="inventory-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeProductMedia()
          }}
        >
          <section
            className={`inventory-expiry-dialog inventory-product-media-dialog${productMediaView === 'qr' ? ' inventory-product-qr-dialog' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="inventory-product-media-title"
          >
            <header className="inventory-expiry-dialog-heading">
              <div>
                <h2 id="inventory-product-media-title">
                  {productMediaView === 'images'
                    ? (bengali ? 'পণ্যের ছবি' : 'Product images')
                    : (bengali ? 'পণ্যের QR' : 'Product QR')}
                </h2>
                <p>{productMediaItem.product_name}</p>
              </div>
              <button
                type="button"
                className="inventory-expiry-dialog-close"
                onClick={closeProductMedia}
                aria-label={bengali ? 'বন্ধ করুন' : 'Close'}
                autoFocus
              >
                <X size={18} />
              </button>
            </header>
            <div className="inventory-product-media-content">
              {productMediaView === 'images' ? (
                <>
                  {productImageError && (
                    <p className="inventory-product-media-error" role="alert">
                      {productImageError}
                    </p>
                  )}
                  <div className="inventory-product-image-gallery">
                    {productMediaImages.length
                      ? productMediaImages.map((image) => (
                        <figure key={image.id}>
                          <img src={image.image_url} alt={image.alt_text || productMediaItem.product_name} />
                          {image.alt_text && <figcaption>{image.alt_text}</figcaption>}
                        </figure>
                      ))
                      : productMediaItem.primary_image_url && (
                        <figure>
                          <img src={productMediaItem.primary_image_url} alt={productMediaItem.product_name} />
                          <figcaption>{bengali ? 'প্রাথমিক ছবি' : 'Primary image'}</figcaption>
                        </figure>
                      )}
                  </div>
                </>
              ) : (
                <div className="inventory-product-qr-grid">
                  {productMediaItem.sku && (
                    <section className="inventory-product-qr-card">
                      <h3>{bengali ? 'সিস্টেম QR · SKU' : 'System QR · SKU'}</h3>
                      <QRCodeSVG value={productMediaItem.sku} size={170} level="M" includeMargin />
                      <code>{productMediaItem.sku}</code>
                    </section>
                  )}
                  {productMediaItem.manufacturer_qr && (
                    <section className="inventory-product-qr-card">
                      <h3>{bengali ? 'প্রস্তুতকারকের QR' : 'Manufacturer QR'}</h3>
                      <QRCodeSVG value={productMediaItem.manufacturer_qr} size={170} level="M" includeMargin />
                      <code>{productMediaItem.manufacturer_qr}</code>
                    </section>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  )
}
