import { useEffect, useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { Boxes, Download, Grid3X3, List, PackagePlus, Printer, Search } from 'lucide-react'
import { inventoryApi, type InventoryItem, type InventoryStatus, type InventorySummary } from '../api/inventory'
import OpeningStock from './OpeningStock'
import './InventoryManagement.css'

interface InventoryManagementProps {
  branchId: string | null
  bengali: boolean
  canManageStock: boolean
}

type StatusFilter = 'all' | InventoryStatus
type TaxTreatmentFilter = 'all' | 'recoverable' | 'nonrecoverable'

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

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Unable to load inventory.'
}

function formatQuantity(quantity: number, unit: string, decimalPlaces: number): string {
  return `${Number(quantity).toLocaleString('en-IN', {
    maximumFractionDigits: decimalPlaces,
  })} ${unit}`
}

function formatCurrency(value: number): string {
  return `₹ ${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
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
  bengali,
  canManageStock,
}: InventoryManagementProps) {
  const [items, setItems] = useState<InventoryItem[]>([])
  const [summary, setSummary] = useState<InventorySummary>(emptySummary)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchText, setSearchText] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [taxTreatmentFilter, setTaxTreatmentFilter] = useState<TaxTreatmentFilter>('all')
  const [inventoryView, setInventoryView] = useState<'line' | 'card'>('card')
  const [showOpeningStock, setShowOpeningStock] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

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

  const visibleItems = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    return items.filter((item) => {
      const matchesSearch = !query || [
        item.product_name,
        item.sku ?? '',
        item.barcode ?? '',
        item.branch_name,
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
  const downloadExcelCsv = () => {
    const reportRows: (string | number)[][] = [
      [
        'Product', 'SKU', 'Barcode', 'Branch', 'Available', 'Minimum',
        'Stock status', 'Input tax treatment', 'Estimated value',
      ],
      ...visibleItems.map((item) => [
        item.product_name,
        item.sku ?? '',
        item.barcode ?? '',
        item.branch_name,
        quantityForTaxFilter(item, taxTreatmentFilter),
        item.min_stock_level,
        statusLabel(item.stock_status),
        formatTaxTreatment(item, bengali),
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
        <td>${escapeReportText(statusLabel(item.stock_status))}</td>
        <td>${escapeReportText(formatTaxTreatment(item, bengali))}</td>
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
      <table><thead><tr><th>Product</th><th>SKU</th><th>Branch</th><th>Available</th><th>Minimum</th><th>Status</th><th>Input tax</th><th>Estimated value</th></tr></thead>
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
              ? 'শাখাভিত্তিক বর্তমান স্টক ও কম স্টকের পণ্য দেখুন।'
              : 'View current stock and low-stock products by branch.'}
          </p>
        </div>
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
      </header>

      {error && <div className="inventory-alert" role="alert">{error}</div>}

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
                placeholder={bengali ? 'পণ্য বা শাখা খুঁজুন' : 'Search product or branch'}
              />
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
              <button type="button" className="inventory-report-button" onClick={downloadExcelCsv} disabled={loading || visibleItems.length === 0}>
                <Download size={15} />
                {bengali ? 'Excel CSV' : 'Excel CSV'}
              </button>
              <button type="button" className="inventory-report-button" onClick={printPdfReport} disabled={loading || visibleItems.length === 0}>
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
                <div className="inventory-item-card-heading">
                  <div className="inventory-item-card-identity">
                    <div className="inventory-product-image">
                      {item.primary_image_url
                        ? <img src={item.primary_image_url} alt={item.product_name} loading="lazy" />
                        : <Boxes size={18} aria-hidden="true" />}
                    </div>
                    <div className="inventory-item-card-name">
                      <strong>{item.product_name}</strong>
                      <span>
                        {!item.is_active ? (bengali ? 'নিষ্ক্রিয়' : 'Inactive') : ''}
                        {!item.is_active && item.sku ? ' · ' : ''}
                        {item.sku ? `SKU: ${item.sku}` : (bengali ? 'SKU নেই' : 'No SKU')}
                        {item.barcode ? ` · ${bengali ? 'বারকোড' : 'Barcode'}: ${item.barcode}` : ''}
                      </span>
                    </div>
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
                <div className="inventory-item-card-value">
                  <span>{bengali ? 'আনুমানিক মূল্য' : 'Est. value'}</span>
                  <strong>{formatCurrency(valueForTaxFilter(item, taxTreatmentFilter))}</strong>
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
                  <th>{bengali ? 'আনুমানিক মূল্য' : 'Est. value'}</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((item) => (
                  <tr key={`${item.branch_id}:${item.product_id}`}>
                    <td>
                      <div className="inventory-product-cell">
                        <div className="inventory-product-image">
                          {item.primary_image_url
                            ? <img src={item.primary_image_url} alt={item.product_name} loading="lazy" />
                            : <Boxes size={18} aria-hidden="true" />}
                        </div>
                        <div className="inventory-product-copy">
                          <strong>{item.product_name}</strong>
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
                    <td>{formatCurrency(valueForTaxFilter(item, taxTreatmentFilter))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
