import { useEffect, useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { CheckSquare, Printer, Search, Square } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import {
  inventoryApi,
  type InventoryStatus,
  type ProductQrLabelBranch,
  type ProductQrLabelItem,
} from '../api/inventory'
import './ProductQrLabels.css'

interface ProductQrLabelsProps {
  branchId: string | null
  bengali: boolean
}

type TaxFilter = 'all' | 'recoverable' | 'nonrecoverable'

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Unable to load product QR labels.'
}

function qrValues(item: ProductQrLabelItem): { label: string; value: string }[] {
  const values = [
    { label: 'SKU', value: item.sku?.trim() ?? '' },
    { label: 'Manufacturer', value: item.manufacturer_qr?.trim() ?? '' },
  ].filter((entry) => entry.value)
  if (!values.length && item.barcode?.trim()) {
    values.push({ label: 'Barcode', value: item.barcode.trim() })
  }
  return values.filter((entry, index) => (
    values.findIndex((other) => other.value === entry.value) === index
  ))
}

export default function ProductQrLabels({
  branchId,
  bengali,
}: ProductQrLabelsProps) {
  const [items, setItems] = useState<ProductQrLabelItem[]>([])
  const [branches, setBranches] = useState<ProductQrLabelBranch[]>([])
  const [selectedBranchId, setSelectedBranchId] = useState(branchId)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchText, setSearchText] = useState('')
  const [statusFilter, setStatusFilter] = useState<InventoryStatus | 'all'>('all')
  const [taxFilter, setTaxFilter] = useState<TaxFilter>('all')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    inventoryApi.getProductQrLabels(selectedBranchId)
      .then(({ items: inventoryItems, branches: branchOptions }) => {
        if (!active) return
        setItems(inventoryItems)
        setBranches(branchOptions)
      })
      .catch((requestError: unknown) => {
        if (active) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [selectedBranchId])

  useEffect(() => {
    setSelectedIds(new Set())
  }, [selectedBranchId])

  useEffect(() => {
    setSelectedBranchId(branchId)
  }, [branchId])

  const productsWithQr = useMemo(() => {
    const products = new Map<string, ProductQrLabelItem>()
    items.forEach((item) => {
      if (qrValues(item).length > 0 && !products.has(item.product_id)) {
        products.set(item.product_id, item)
      }
    })
    return [...products.values()].sort((left, right) =>
      left.product_name.localeCompare(right.product_name),
    )
  }, [items])

  const visibleItems = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    const filtered = items.filter((item) => {
      const matchesSearch = !query || [
        item.product_name,
        item.sku ?? '',
        item.barcode ?? '',
        item.branch_name,
        ...item.warehouse_names,
      ].some((value) => value.toLowerCase().includes(query))
      const hasTaxStock = taxFilter === 'all'
        || (taxFilter === 'recoverable'
          ? item.input_tax_recoverable_quantity > 0
          : item.input_tax_non_recoverable_quantity > 0)
      return matchesSearch
        && (statusFilter === 'all' || item.stock_status === statusFilter)
        && hasTaxStock
        && qrValues(item).length > 0
    })

    const products = new Map<string, ProductQrLabelItem>()
    filtered.forEach((item) => {
      if (!products.has(item.product_id)) products.set(item.product_id, item)
    })
    return [...products.values()].sort((left, right) =>
      left.product_name.localeCompare(right.product_name),
    )
  }, [items, searchText, statusFilter, taxFilter])

  const selectedItems = productsWithQr.filter((item) => selectedIds.has(item.product_id))
  const allVisibleSelected = visibleItems.length > 0
    && visibleItems.every((item) => selectedIds.has(item.product_id))

  function toggleProduct(productId: string) {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(productId)) next.delete(productId)
      else next.add(productId)
      return next
    })
  }

  function toggleAllVisible() {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (allVisibleSelected) visibleItems.forEach((item) => next.delete(item.product_id))
      else visibleItems.forEach((item) => next.add(item.product_id))
      return next
    })
  }

  function printLabels() {
    if (!selectedItems.length) return
    window.print()
  }

  const label = (english: string, bangla: string) => bengali ? bangla : english

  return (
    <section className="product-qr-page">
      <header className="product-qr-heading">
        <div>
          <span className="product-qr-eyebrow">{label('BUSINESS INVENTORY', 'ব্যবসার ইনভেন্টরি')}</span>
          <h1>{label('Product QR Codes', 'পণ্যের QR কোড')}</h1>
          <p>{label('Select products to print QR labels on A4 paper. This page is read-only.', 'A4 কাগজে QR লেবেল প্রিন্ট করতে পণ্য নির্বাচন করুন। এই পৃষ্ঠাটি শুধু দেখার জন্য।')}</p>
        </div>
        <button
          type="button"
          className="product-qr-print-button"
          onClick={printLabels}
          disabled={selectedItems.length === 0}
        >
          <Printer size={16} />
          {label('Download A4', 'A4 ডাউনলোড')}
        </button>
      </header>

      {error && <div className="product-qr-error" role="alert">{error}</div>}

      <div className="product-qr-list-card">
        <div className="product-qr-filter-bar">
          <label className="product-qr-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder={label('Search product or warehouse', 'পণ্য বা গুদাম খুঁজুন')}
            />
          </label>
          <select
            value={selectedBranchId ?? 'all'}
            onChange={(event) => setSelectedBranchId(
              event.target.value === 'all' ? null : event.target.value,
            )}
            aria-label={label('Branch', 'শাখা')}
          >
            <option value="all">{label('All branches', 'সব শাখা')}</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>{branch.branch_name}</option>
            ))}
          </select>
          <div className="product-qr-tax-tabs" role="group" aria-label={label('Stock status', 'স্টকের অবস্থা')}>
            <button type="button" className={statusFilter === 'all' ? 'active' : ''} onClick={() => setStatusFilter('all')}>
              {label('All statuses', 'সব অবস্থা')}
            </button>
            <button type="button" className={statusFilter === 'in_stock' ? 'active' : ''} onClick={() => setStatusFilter('in_stock')}>
              {label('In stock', 'পর্যাপ্ত')}
            </button>
            <button type="button" className={statusFilter === 'low_stock' ? 'active' : ''} onClick={() => setStatusFilter('low_stock')}>
              {label('Low stock', 'কম স্টক')}
            </button>
            <button type="button" className={statusFilter === 'out_of_stock' ? 'active' : ''} onClick={() => setStatusFilter('out_of_stock')}>
              {label('Out of stock', 'স্টক শেষ')}
            </button>
          </div>
          <div className="product-qr-tax-tabs" role="group" aria-label={label('Input tax treatment', 'ইনপুট কর')}>
            <button type="button" className={taxFilter === 'all' ? 'active' : ''} onClick={() => setTaxFilter('all')}>
              {label('All', 'সব')}
            </button>
            <button type="button" className={taxFilter === 'recoverable' ? 'active' : ''} onClick={() => setTaxFilter('recoverable')}>
              {label('Tax recoverable', 'কর পুনরুদ্ধারযোগ্য')}
            </button>
            <button type="button" className={taxFilter === 'nonrecoverable' ? 'active' : ''} onClick={() => setTaxFilter('nonrecoverable')}>
              {label('Non-recoverable', 'পুনরুদ্ধারযোগ্য নয়')}
            </button>
          </div>
        </div>

        <div className="product-qr-selection-bar">
          <button type="button" onClick={toggleAllVisible} disabled={visibleItems.length === 0}>
            {allVisibleSelected ? <CheckSquare size={16} /> : <Square size={16} />}
            {allVisibleSelected
              ? label('Deselect visible', 'দেখানো পণ্য বাদ দিন')
              : label('Select all visible', 'দেখানো সব পণ্য নির্বাচন')}
          </button>
          <span>
            {label(
              `${selectedIds.size} selected · ${visibleItems.length} products`,
              `${selectedIds.size}টি নির্বাচিত · ${visibleItems.length}টি পণ্য`,
            )}
          </span>
        </div>

        {loading ? (
          <div className="product-qr-empty">{label('Loading products…', 'পণ্য লোড হচ্ছে…')}</div>
        ) : visibleItems.length === 0 ? (
          <div className="product-qr-empty">{label('No QR-capable products match these filters.', 'এই ফিল্টারে QR কোডসহ কোনো পণ্য নেই।')}</div>
        ) : (
          <div className="product-qr-card-grid">
            {visibleItems.map((item) => {
              const selected = selectedIds.has(item.product_id)
              return (
                <label className={`product-qr-product-card${selected ? ' selected' : ''}`} key={item.product_id}>
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => toggleProduct(item.product_id)}
                  />
                  <span className="product-qr-card-selection" aria-hidden="true">
                    {selected ? <CheckSquare size={17} /> : <Square size={17} />}
                  </span>
                  <strong className="product-qr-card-title">{item.product_name}</strong>
                  <span className="product-qr-card-codes">
                    {qrValues(item).map((code) => (
                      <span className="product-qr-card-code" key={code.label}>
                        <QRCodeSVG value={code.value} size={88} level="M" includeMargin />
                        <small>{code.label}: {code.value}</small>
                      </span>
                    ))}
                  </span>
                  <span className="product-qr-card-meta">
                    {item.branch_name}
                  </span>
                </label>
              )
            })}
          </div>
        )}
      </div>

      <div className="product-qr-print-area" aria-hidden="true">
        <h1>{label('Product QR Labels', 'পণ্যের QR লেবেল')}</h1>
        <div className="product-qr-print-grid">
          {selectedItems.flatMap((item) => {
            const codes = qrValues(item)
            return (
              <article className="product-qr-print-label" key={item.product_id}>
                <strong>{item.product_name}</strong>
                <div className="product-qr-print-codes">
                  {codes.map((code) => (
                    <div className="product-qr-print-code" key={code.label}>
                      <QRCodeSVG value={code.value} size={82} level="M" includeMargin />
                      <small>{code.label}: {code.value}</small>
                    </div>
                  ))}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}
