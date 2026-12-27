import { useEffect, useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { Boxes, PackagePlus, Search } from 'lucide-react'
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
          <span className="inventory-eyebrow">{bengali ? 'স্টক ব্যবস্থাপনা' : 'STOCK MANAGEMENT'}</span>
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

      <div className="inventory-note">
        {bengali
          ? 'স্টকের ফিল্টার নির্বাচিত কর-অবস্থার অবশিষ্ট ক্রয় স্টক ও তার মূল্য দেখায়। পুরোনো ক্রয় ও অন্য স্টকের কর-অবস্থা জানা না থাকলে “সব স্টক”-এ থাকে; উপরের সারাংশ সব স্টকের।'
          : 'The tax filter shows remaining purchase stock and value for the selected treatment. Older purchases and other stock without a saved treatment remain in All; summary cards always show all stock.'}
      </div>

      {error && <div className="inventory-alert" role="alert">{error}</div>}

      <div className="inventory-summary">
        <article className="inventory-summary-card">
          <span>{bengali ? 'ট্র্যাক করা পণ্য' : 'Tracked products'}</span>
          <strong>{summary.tracked_product_count.toLocaleString('en-IN')}</strong>
        </article>
        <article className="inventory-summary-card">
          <span>{bengali ? 'পর্যাপ্ত স্টক' : 'In stock'}</span>
          <strong className="inventory-count-good">{summary.in_stock_count.toLocaleString('en-IN')}</strong>
        </article>
        <article className="inventory-summary-card">
          <span>{bengali ? 'কম স্টক' : 'Low stock'}</span>
          <strong className="inventory-count-low">{summary.low_stock_count.toLocaleString('en-IN')}</strong>
        </article>
        <article className="inventory-summary-card">
          <span>{bengali ? 'স্টক শেষ' : 'Out of stock'}</span>
          <strong className="inventory-count-out">{summary.out_of_stock_count.toLocaleString('en-IN')}</strong>
        </article>
        <article className="inventory-summary-card inventory-value-card">
          <span>{bengali ? 'আনুমানিক ক্রয়মূল্য' : 'Estimated purchase value'}</span>
          <strong>{formatCurrency(summary.estimated_purchase_value)}</strong>
        </article>
      </div>

      <div className="inventory-list-card">
        <div className="inventory-list-heading">
          <div>
            <h2>{bengali ? 'স্টক তালিকা' : 'Stock Overview'}</h2>
            <p>
              {bengali
                  ? `${visibleItems.length.toLocaleString('en-IN')}টি পণ্য-শাখা রেকর্ড দেখানো হচ্ছে`
                  : `${visibleItems.length.toLocaleString('en-IN')} product-branch records shown`}
            </p>
          </div>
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
            <select
              aria-label={bengali ? 'স্টকের অবস্থা' : 'Stock status'}
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
            >
              <option value="all">{bengali ? 'সব অবস্থা' : 'All statuses'}</option>
              <option value="in_stock">{bengali ? 'পর্যাপ্ত' : 'In stock'}</option>
              <option value="low_stock">{bengali ? 'কম স্টক' : 'Low stock'}</option>
              <option value="out_of_stock">{bengali ? 'স্টক শেষ' : 'Out of stock'}</option>
            </select>
            <select
              aria-label={bengali ? 'ইনপুট কর অনুযায়ী স্টক ফিল্টার' : 'Filter stock by input tax treatment'}
              value={taxTreatmentFilter}
              onChange={(event) => {
                const value = event.target.value
                if (value === 'all' || value === 'recoverable' || value === 'nonrecoverable') {
                  setTaxTreatmentFilter(value)
                }
              }}
            >
              <option value="all">{bengali ? 'সব স্টক' : 'All'}</option>
              <option value="recoverable">{bengali ? 'ইনপুট কর পুনরুদ্ধারযোগ্য' : 'Input tax recoverable'}</option>
              <option value="nonrecoverable">{bengali ? 'ইনপুট কর পুনরুদ্ধারযোগ্য নয়' : 'Input tax non-recoverable'}</option>
            </select>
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
              : (bengali ? 'কোনো ফলাফল পাওয়া যায়নি।' : 'No inventory rows match your filters.')}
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
                      <strong>{item.product_name}</strong>
                      <span className="inventory-product-meta">
                        {!item.is_active ? (bengali ? 'নিষ্ক্রিয়' : 'Inactive') : ''}
                        {!item.is_active && item.sku ? ' · ' : ''}
                        {item.sku ? `SKU: ${item.sku}` : (bengali ? 'SKU নেই' : 'No SKU')}
                        {item.barcode ? ` · ${bengali ? 'বারকোড' : 'Barcode'}: ${item.barcode}` : ''}
                      </span>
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
