import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { ArrowLeft, FilePlus2, Plus, Printer, Save, Search, ShoppingCart, Trash2, X } from 'lucide-react'
import {
  purchasesApi,
  type Purchase,
  type PurchaseDraftInput,
  type PurchaseProduct,
  type PurchaseReferences,
} from '../api/purchases'
import { taxApi } from '../api/tax'
import './PurchaseManagement.css'

interface PurchaseManagementProps {
  branchId: string | null
  businessId: string | null
  bengali: boolean
  canManage: boolean
}

interface PurchaseLine {
  rowId: string
  product_id: string
  expiry_date: string
  quantity: string
  unit_cost: string
  discount_amount: string
  tax_rate: string
}

interface PurchaseForm {
  supplier_id: string
  warehouse_id: string
  supplier_invoice_number: string
  purchase_date: string
  due_date: string
  transport_charge: string
  other_charges: string
  notes: string
  items: PurchaseLine[]
}

function localDate(): string {
  const now = new Date()
  const offset = now.getTimezoneOffset()
  return new Date(now.getTime() - offset * 60_000).toISOString().slice(0, 10)
}

function blankForm(references?: PurchaseReferences): PurchaseForm {
  return {
    supplier_id: '',
    warehouse_id: references?.warehouses[0]?.id ?? '',
    supplier_invoice_number: '',
    purchase_date: localDate(),
    due_date: '',
    transport_charge: '0',
    other_charges: '0',
    notes: '',
    items: [],
  }
}

function newLine(): PurchaseLine {
  return {
    rowId: `${Date.now()}-${Math.random()}`,
    product_id: '',
    expiry_date: '',
    quantity: '',
    unit_cost: '',
    discount_amount: '0',
    tax_rate: '0',
  }
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function money(value: number): string {
  return `₹ ${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function toPurchaseInput(
  form: PurchaseForm,
  branchId: string | null,
): PurchaseDraftInput {
  return {
    branch_id: branchId,
    supplier_id: form.supplier_id,
    warehouse_id: form.warehouse_id,
    supplier_invoice_number: form.supplier_invoice_number.trim() || null,
    purchase_date: form.purchase_date,
    due_date: form.due_date || null,
    transport_charge: Number(form.transport_charge || 0),
    other_charges: Number(form.other_charges || 0),
    notes: form.notes.trim() || null,
    items: form.items.map((item) => ({
      product_id: item.product_id,
      expiry_date: item.expiry_date || null,
      quantity: Number(item.quantity),
      unit_cost: Number(item.unit_cost),
      discount_amount: Number(item.discount_amount || 0),
      tax_rate: Number(item.tax_rate || 0),
    })),
  }
}

export default function PurchaseManagement({
  branchId,
  businessId,
  bengali,
  canManage,
}: PurchaseManagementProps) {
  const [referenceResult, setReferenceResult] = useState<{
    key: string
    data: PurchaseReferences
  } | null>(null)
  const [referenceFailure, setReferenceFailure] = useState<{
    key: string
    message: string
  } | null>(null)
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [form, setForm] = useState<PurchaseForm>(() => blankForm())
  const [currentPurchaseId, setCurrentPurchaseId] = useState<string | null>(null)
  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(null)
  const [purchaseItemsForMore, setPurchaseItemsForMore] = useState<Purchase | null>(null)
  const [view, setView] = useState<'list' | 'form' | 'details'>('list')
  const [searchText, setSearchText] = useState('')
  const [loading, setLoading] = useState(true)
  const [referencesRetryKey, setReferencesRetryKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const referenceRequestKey = `${businessId ?? 'none'}:${branchId ?? 'all'}:${canManage}:${referencesRetryKey}`
  const references = referenceResult?.key === referenceRequestKey
    ? referenceResult.data
    : null
  const referencesError = referenceFailure?.key === referenceRequestKey
    ? referenceFailure.message
    : ''
  const referencesLoading = canManage && !references && !referencesError

  useEffect(() => {
    let active = true

    async function loadReferences() {
      if (!canManage) {
        return
      }

      try {
        const [result, taxAssignments] = await Promise.all([
          purchasesApi.getReferences(branchId),
          taxApi.listProductTaxAssignments(businessId),
        ])
        if (active) {
          const effectiveTaxRates = new Map(taxAssignments.map((assignment) => [
            assignment.product_id,
            assignment.effective_total_rate ?? assignment.total_rate,
          ]))
          const referencesWithEffectiveTax = {
            ...result,
            products: result.products.map((product) => ({
              ...product,
              tax_rate: effectiveTaxRates.get(product.id) ?? product.tax_rate,
            })),
          }
          setReferenceResult({ key: referenceRequestKey, data: referencesWithEffectiveTax })
          setForm((current) => ({
            ...current,
            warehouse_id: current.warehouse_id || result.warehouses[0]?.id || '',
          }))
        }
      } catch (requestError: unknown) {
        if (active) {
          setReferenceFailure({
            key: referenceRequestKey,
            message: getErrorMessage(requestError),
          })
        }
      }
    }

    void loadReferences()
    return () => {
      active = false
    }
  }, [branchId, businessId, canManage, referenceRequestKey])

  useEffect(() => {
    let active = true

    purchasesApi.getPurchases(branchId)
      .then((response) => {
        if (!active) return
        setPurchases(response.purchases)
        setError('')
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
  }, [branchId, refreshKey])

  const productById = useMemo(
    () => new Map((references?.products ?? []).map((product) => [product.id, product])),
    [references],
  )

  const totals = useMemo(() => {
    const subtotal = form.items.reduce(
      (total, item) => total + roundMoney(
        Number(item.quantity || 0) * Number(item.unit_cost || 0),
      ),
      0,
    )
    const discount = form.items.reduce(
      (total, item) => total + Number(item.discount_amount || 0),
      0,
    )
    const tax = form.items.reduce((total, item) => {
      const taxable = Math.max(
        0,
        roundMoney(Number(item.quantity || 0) * Number(item.unit_cost || 0))
          - Number(item.discount_amount || 0),
      )
      return total + roundMoney(taxable * Number(item.tax_rate || 0) / 100)
    }, 0)
    return {
      subtotal,
      discount,
      tax,
      total: subtotal - discount + tax
        + Number(form.transport_charge || 0)
        + Number(form.other_charges || 0),
    }
  }, [form])

  const filteredPurchases = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    if (!query) return purchases
    return purchases.filter((purchase) => [
      purchase.purchase_number,
      purchase.supplier_name,
      purchase.supplier_invoice_number ?? '',
      purchase.warehouse_name,
      purchase.branch_name,
    ].some((value) => value.toLowerCase().includes(query)))
  }, [purchases, searchText])

  function startNewPurchase() {
    setCurrentPurchaseId(null)
    setSelectedPurchase(null)
    setForm(blankForm(references ?? undefined))
    setError('')
    setNotice('')
    setView('form')
  }

  function editDraft(purchase: Purchase) {
    setCurrentPurchaseId(purchase.id)
    setSelectedPurchase(purchase)
    setForm({
      supplier_id: purchase.supplier_id,
      warehouse_id: purchase.warehouse_id,
      supplier_invoice_number: purchase.supplier_invoice_number ?? '',
      purchase_date: purchase.purchase_date,
      due_date: purchase.due_date ?? '',
      transport_charge: String(purchase.transport_charge),
      other_charges: String(purchase.other_charges),
      notes: purchase.notes ?? '',
      items: purchase.items.map((item) => ({
        rowId: item.id,
        product_id: item.product_id,
        expiry_date: item.expiry_date ?? '',
        quantity: String(item.quantity),
        unit_cost: String(item.unit_cost),
        discount_amount: String(item.discount_amount),
        tax_rate: String(item.tax_rate),
      })),
    })
    setError('')
    setNotice('')
    setView('form')
  }

  function showDetails(purchase: Purchase) {
    setSelectedPurchase(purchase)
    setError('')
    setNotice('')
    setView('details')
  }

  function updateLine(rowId: string, patch: Partial<PurchaseLine>) {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) => (
        item.rowId === rowId ? { ...item, ...patch } : item
      )),
    }))
  }

  function selectProduct(rowId: string, productId: string) {
    const product = productById.get(productId)
    updateLine(rowId, {
      product_id: productId,
      unit_cost: product ? String(product.purchase_price) : '',
      tax_rate: product ? String(product.tax_rate) : '0',
    })
  }

  function validateDraft(): boolean {
    setError('')
    setNotice('')
    if (!form.supplier_id || !form.warehouse_id || form.items.length === 0) {
      setError(bengali
        ? 'সরবরাহকারী, গুদাম এবং অন্তত একটি পণ্য নির্বাচন করুন।'
        : 'Select a supplier, warehouse and at least one product.')
      return false
    }
    if (form.items.some((item) => (
      !item.product_id
      || Number(item.quantity) <= 0
      || Number(item.unit_cost) < 0
      || Number(item.discount_amount || 0) < 0
      || Number(item.discount_amount || 0)
        > roundMoney(Number(item.quantity) * Number(item.unit_cost))
    ))) {
      setError(bengali
        ? 'পণ্যের পরিমাণ, মূল্য বা ছাড় যাচাই করুন।'
        : 'Check each item quantity, cost and discount.')
      return false
    }
    return true
  }

  async function persistDraft(): Promise<string | null> {
    if (!validateDraft()) return null
    setSaving(true)
    try {
      const payload = toPurchaseInput(form, branchId)
      const response = currentPurchaseId
        ? await purchasesApi.updateDraft(currentPurchaseId, payload)
        : await purchasesApi.createDraft(payload)
      setCurrentPurchaseId(response.purchase_id)
      setNotice(response.message)
      setRefreshKey((key) => key + 1)
      return response.purchase_id
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError))
      return null
    } finally {
      setSaving(false)
    }
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await persistDraft()
  }

  async function postDraft() {
    setError('')
    setNotice('')
    const purchaseId = currentPurchaseId ?? await persistDraft()
    if (!purchaseId) return
    setPosting(true)
    try {
      const response = await purchasesApi.postPurchase(purchaseId, branchId)
      setNotice(response.message)
      setCurrentPurchaseId(null)
      setSelectedPurchase(null)
      setView('list')
      setRefreshKey((key) => key + 1)
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError))
    } finally {
      setPosting(false)
    }
  }

  async function postDraftFor(purchaseId: string) {
    setPosting(true)
    setError('')
    try {
      const response = await purchasesApi.postPurchase(purchaseId, branchId)
      setNotice(response.message)
      setSelectedPurchase(null)
      setView('list')
      setRefreshKey((key) => key + 1)
    } catch (requestError: unknown) {
      setError(getErrorMessage(requestError))
    } finally {
      setPosting(false)
    }
  }

  const label = (english: string, bangla: string) => bengali ? bangla : english
  const taxRecoveryStatus = selectedPurchase?.input_tax_recoverable_snapshot === true
    ? label('Yes — tax excluded from inventory cost', 'হ্যাঁ — মজুত খরচ থেকে কর বাদ')
    : selectedPurchase?.input_tax_recoverable_snapshot === false
      ? label('No — tax included in inventory cost', 'না — মজুত খরচে কর অন্তর্ভুক্ত')
      : selectedPurchase?.purchase_status === 'draft'
        ? label('Captured when posted', 'পোস্ট করার সময় সংরক্ষিত হবে')
        : label('Not recorded for this purchase', 'এই ক্রয়ের তথ্য সংরক্ষিত নেই')

  return (
    <section className="purchase-page">
      <header className="purchase-heading">
        <div>
          <span className="purchase-eyebrow">{label('BUSINESS DIRECTORY', 'ব্যবসার ডিরেক্টরি')}</span>
          <h1><ShoppingCart size={25} />{label('Purchase Management', 'ক্রয় ব্যবস্থাপনা')}</h1>
          <p>
            {label(
              'Manage purchase records, supplier invoices, stock receipts, and branch transactions.',
              'সরবরাহকারী ক্রয়, চালান, স্টক রসিদ ও শাখাভিত্তিক লেনদেন পরিচালনা করুন।',
            )}
          </p>
        </div>
        {canManage && view === 'list' && (
          <button type="button" className="purchase-primary-button" onClick={startNewPurchase}>
            <FilePlus2 size={17} />{label('New Purchase', 'নতুন ক্রয়')}
          </button>
        )}
      </header>

      {error && <div className="purchase-alert" role="alert">{error}</div>}
      {notice && <div className="purchase-success" role="status">{notice}</div>}

      {(view === 'list' || view === 'details') && (
        <div className="purchase-list-card">
          <div className="purchase-list-toolbar">
            <div>
              <h2>{label('Purchase history', 'ক্রয়ের ইতিহাস')}</h2>
              <p>{label(`${purchases.length} recent records`, `সাম্প্রতিক ${purchases.length}টি নথি`)}</p>
            </div>
            <label className="purchase-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder={label('Search purchases', 'ক্রয় খুঁজুন')}
              />
            </label>
          </div>
          {loading ? (
            <div className="purchase-empty">{label('Loading purchases…', 'ক্রয় লোড হচ্ছে…')}</div>
          ) : filteredPurchases.length === 0 ? (
            <div className="purchase-empty">
              {purchases.length === 0
                ? label('No purchases recorded yet.', 'এখনও কোনো ক্রয় নথিভুক্ত হয়নি।')
                : label('No purchases match your search.', 'আপনার অনুসন্ধানের সাথে কোনো ক্রয় মেলেনি।')}
            </div>
          ) : (
            <div className="purchase-table-wrap">
              <table className="purchase-table">
                <thead>
                  <tr>
                    <th>{label('Purchase', 'ক্রয়')}</th>
                    <th>{label('Date / Branch', 'তারিখ / শাখা')}</th>
                    <th>{label('Supplier', 'সরবরাহকারী')}</th>
                    <th>{label('Warehouse', 'গুদাম')}</th>
                    <th>{label('Status', 'অবস্থা')}</th>
                    <th className="purchase-align-right">{label('Total', 'মোট')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filteredPurchases.map((purchase) => (
                    <tr key={purchase.id}>
                      <td>
                        <strong>{purchase.purchase_number}</strong>
                        <div className="purchase-history-items">
                          {purchase.items.slice(0, 3).map((item) => (
                            <div className="purchase-history-item" key={item.id}>
                              <span>{item.product_name}</span>
                              <small>
                                {label('Qty', 'পরিমাণ')}: {Number(item.quantity).toLocaleString('en-IN')}
                              </small>
                            </div>
                          ))}
                          {purchase.items.length > 3 && (
                            <button
                              type="button"
                              className="purchase-history-see-more"
                              onClick={() => setPurchaseItemsForMore(purchase)}
                            >
                              … {label('See more', 'আরও দেখুন')}
                            </button>
                          )}
                        </div>
                        {purchase.supplier_invoice_number && (
                          <small>{label('Invoice', 'চালান')}: {purchase.supplier_invoice_number}</small>
                        )}
                      </td>
                      <td>{purchase.purchase_date}<small>{purchase.branch_name}</small></td>
                      <td>{purchase.supplier_name}</td>
                      <td>{purchase.warehouse_name}</td>
                      <td>
                        <span className={`purchase-status purchase-status-${purchase.purchase_status}`}>
                          {label(purchase.purchase_status.replace('_', ' '), purchase.purchase_status === 'posted' ? 'পোস্ট হয়েছে' : 'খসড়া')}
                        </span>
                      </td>
                      <td className="purchase-align-right">{money(purchase.total_amount)}</td>
                      <td>
                        <button
                          type="button"
                          className="purchase-secondary-button"
                          onClick={() => showDetails(purchase)}
                        >
                          {label('View', 'দেখুন')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {view === 'form' && (
        <form className="purchase-form" onSubmit={saveDraft}>
          <div className="purchase-form-heading">
            <div className="purchase-form-heading-main">
              <button type="button" className="purchase-back-button" onClick={() => setView('list')}>
                <ArrowLeft size={16} />{label('Purchases', 'ক্রয় তালিকা')}
              </button>
              <div className="purchase-form-title">
                <div className="purchase-form-title-row">
                  <h2>{currentPurchaseId
                    ? label('Edit purchase', 'ক্রয় সম্পাদনা')
                    : label('New Purchase', 'নতুন ক্রয়')}</h2>
                  <span className="purchase-fifo-badge">{label('FIFO Costing', 'FIFO কস্টিং')}</span>
                </div>
                <p>{label(
                  'Record supplier purchases by branch. Posted receipts create FIFO cost layers for sales.',
                  'শাখা অনুযায়ী সরবরাহকারীর ক্রয় রেকর্ড করুন। পোস্ট করা পণ্য বিক্রয়ের FIFO কস্ট লেয়ার তৈরি করে।',
                )}</p>
              </div>
            </div>
            <div className="purchase-form-heading-actions">
              <span className="purchase-draft-badge">{label('Draft', 'খসড়া')}</span>
              <button
                type="button"
                className="purchase-discard-button"
                onClick={() => setView('list')}
              >
                {label('Discard', 'বাতিল')}
              </button>
            </div>
          </div>

          {!canManage ? (
            <div className="purchase-empty" role="status">
              {label('You have read-only access to purchases.', 'আপনার ক্রয় দেখার অনুমতি আছে, সম্পাদনার নয়।')}
            </div>
          ) : referencesLoading ? (
            <div className="purchase-empty" role="status">
              {label('Loading purchase setup…', 'ক্রয়ের তথ্য লোড হচ্ছে…')}
            </div>
          ) : referencesError ? (
            <div className="purchase-setup-error" role="alert">
              <span>{referencesError}</span>
              <button
                type="button"
                className="purchase-secondary-button"
                onClick={() => setReferencesRetryKey((key) => key + 1)}
              >
                {label('Retry', 'আবার চেষ্টা করুন')}
              </button>
            </div>
          ) : references ? (
            <>
              <div className="purchase-form-layout">
                <div className="purchase-form-main">
              <div className="purchase-card">
                <div className="purchase-section-heading">
                  <h3>{label('Supplier & Receipt Details', 'সরবরাহকারী ও গ্রহণের তথ্য')}</h3>
                </div>
                <div className="purchase-fields purchase-receipt-fields">
                  <label>
                    <span>{label('Supplier', 'সরবরাহকারী')} *</span>
                    <select
                      required
                      value={form.supplier_id}
                      onChange={(event) => setForm((current) => ({ ...current, supplier_id: event.target.value }))}
                    >
                      <option value="">{label('Select supplier', 'সরবরাহকারী নির্বাচন করুন')}</option>
                      {references.suppliers.map((supplier) => (
                        <option key={supplier.id} value={supplier.id}>{supplier.supplier_name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>{label('Warehouse', 'গুদাম')} *</span>
                    <select
                      required
                      value={form.warehouse_id}
                      onChange={(event) => setForm((current) => ({ ...current, warehouse_id: event.target.value }))}
                    >
                      <option value="">{label('Select warehouse', 'গুদাম নির্বাচন করুন')}</option>
                      {references.warehouses.map((warehouse) => (
                        <option key={warehouse.id} value={warehouse.id}>
                          {warehouse.warehouse_name} — {warehouse.branch_name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>{label('Purchase date', 'ক্রয়ের তারিখ')} *</span>
                    <input
                      type="date"
                      required
                      value={form.purchase_date}
                      onChange={(event) => setForm((current) => ({ ...current, purchase_date: event.target.value }))}
                    />
                  </label>
                  <label>
                    <span>{label('Due date', 'পরিশোধের তারিখ')}</span>
                    <input
                      type="date"
                      min={form.purchase_date}
                      value={form.due_date}
                      onChange={(event) => setForm((current) => ({ ...current, due_date: event.target.value }))}
                    />
                  </label>
                  <label>
                    <span>{label('Supplier invoice number', 'সরবরাহকারীর চালান নম্বর')}</span>
                    <input
                      value={form.supplier_invoice_number}
                      maxLength={100}
                      onChange={(event) => setForm((current) => ({ ...current, supplier_invoice_number: event.target.value }))}
                    />
                  </label>
                </div>
              </div>

              <div className="purchase-card">
                <div className="purchase-card-heading">
                  <div>
                    <h3>{label('Products and costs', 'পণ্য ও ক্রয়মূল্য')}</h3>
                    <p>{label('Each posted purchase creates its own FIFO stock cost layer.', 'প্রতিটি পোস্ট করা ক্রয় FIFO স্টক কস্ট লেয়ার তৈরি করে।')}</p>
                  </div>
                  <button
                    type="button"
                    className="purchase-secondary-button"
                    onClick={() => setForm((current) => ({ ...current, items: [...current.items, newLine()] }))}
                  >
                    <Plus size={15} />{label('Add product', 'পণ্য যোগ করুন')}
                  </button>
                </div>
                {form.items.length === 0 ? (
                  <div className="purchase-empty">{label('Add at least one product.', 'অন্তত একটি পণ্য যোগ করুন।')}</div>
                ) : (
                  <div className="purchase-table-wrap purchase-line-table-wrap">
                    <table className="purchase-table purchase-line-table">
                      <thead>
                        <tr>
                          <th>{label('Product', 'পণ্য')}</th>
                          <th>{label('Expiry date (Optional)', 'মেয়াদ শেষ (ঐচ্ছিক)')}</th>
                          <th>{label('Quantity', 'পরিমাণ')}</th>
                          <th>{label('Unit cost', 'একক মূল্য')}</th>
                          <th>{label('Discount', 'ছাড়')}</th>
                          <th>{label('Tax %', 'কর %')}</th>
                          <th>{label('Line total', 'লাইন মোট')}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {form.items.map((item) => {
                          const product = productById.get(item.product_id)
                          const gross = roundMoney(
                            Number(item.quantity || 0) * Number(item.unit_cost || 0),
                          )
                          const taxable = Math.max(
                            0,
                            gross - Number(item.discount_amount || 0),
                          )
                          const lineTotal = taxable
                            + roundMoney(taxable * Number(item.tax_rate || 0) / 100)
                          const quantityStep = product
                            ? `1e-${Math.min(product.decimal_places, 3)}`
                            : '0.001'
                          return (
                            <tr key={item.rowId}>
                              <td>
                                <select
                                  required
                                  value={item.product_id}
                                  onChange={(event) => selectProduct(item.rowId, event.target.value)}
                                >
                                  <option value="">{label('Select product', 'পণ্য নির্বাচন করুন')}</option>
                                  {references.products.map((option: PurchaseProduct) => (
                                    <option key={option.id} value={option.id}>
                                      {option.product_name}{option.sku ? ` (${option.sku})` : ''}
                                    </option>
                                  ))}
                                </select>
                                {product && <small>{product.unit_name} ({product.unit_symbol})</small>}
                              </td>
                              <td>
                                <input
                                  type="date"
                                  value={item.expiry_date}
                                  aria-label={label('Expiry date (optional)', 'মেয়াদ শেষের তারিখ (ঐচ্ছিক)')}
                                  onChange={(event) => updateLine(item.rowId, { expiry_date: event.target.value })}
                                />
                              </td>
                              <td>
                                <input
                                  required
                                  type="number"
                                  min={quantityStep}
                                  step={quantityStep}
                                  value={item.quantity}
                                  onChange={(event) => updateLine(item.rowId, { quantity: event.target.value })}
                                />
                              </td>
                              <td>
                                <input
                                  required
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={item.unit_cost}
                                  onChange={(event) => updateLine(item.rowId, { unit_cost: event.target.value })}
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={item.discount_amount}
                                  onChange={(event) => updateLine(item.rowId, { discount_amount: event.target.value })}
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.0001"
                                  value={item.tax_rate}
                                  readOnly
                                  aria-label={label('Effective product tax rate', 'পণ্যের কার্যকর করের হার')}
                                />
                              </td>
                              <td>{money(lineTotal)}</td>
                              <td>
                                <button
                                  type="button"
                                  className="purchase-icon-button"
                                  aria-label={label('Remove product', 'পণ্য সরান')}
                                  onClick={() => setForm((current) => ({
                                    ...current,
                                    items: current.items.filter((line) => line.rowId !== item.rowId),
                                  }))}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <button
                  type="button"
                  className="purchase-add-item-button"
                  onClick={() => setForm((current) => ({ ...current, items: [...current.items, newLine()] }))}
                >
                  <Plus size={14} />{label('Add item', 'পণ্য যোগ করুন')}
                </button>
                <div className="purchase-charges-heading">
                  <h4>{label('Charges & Notes', 'খরচ ও নোট')}</h4>
                </div>
                <div className="purchase-fields purchase-extra-fields">
                  <div className="purchase-charge-inputs">
                    <label>
                      <span>{label('Transport charge', 'পরিবহন খরচ')}</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.transport_charge}
                        onChange={(event) => setForm((current) => ({ ...current, transport_charge: event.target.value }))}
                      />
                    </label>
                    <label>
                      <span>{label('Other charges', 'অন্যান্য খরচ')}</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.other_charges}
                        onChange={(event) => setForm((current) => ({ ...current, other_charges: event.target.value }))}
                      />
                    </label>
                  </div>
                  <label className="purchase-notes-field">
                    <span>{label('Notes', 'নোট')}</span>
                    <textarea
                      rows={4}
                      value={form.notes}
                      onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                    />
                  </label>
                </div>
              </div>

                </div>

                <aside className="purchase-summary-card">
                  <div className="purchase-summary-heading">
                    <h3>{label('Purchase Summary', 'ক্রয়ের সারাংশ')}</h3>
                    <span>{label('Draft', 'খসড়া')}</span>
                  </div>
                  <div className="purchase-summary-content">
                    <div className="purchase-summary-row">
                      <span>{label('Subtotal', 'উপমোট')}</span>
                      <strong>{money(totals.subtotal)}</strong>
                    </div>
                    <div className="purchase-summary-row">
                      <span>{label('Discount', 'ছাড়')}</span>
                      <strong>-{money(totals.discount)}</strong>
                    </div>
                    <div className="purchase-summary-row">
                      <span>{label('Tax', 'কর')}</span>
                      <strong>{money(totals.tax)}</strong>
                    </div>
                    <div className="purchase-summary-row">
                      <span>{label('Transport charge', 'পরিবহন খরচ')}</span>
                      <strong>{money(Number(form.transport_charge || 0))}</strong>
                    </div>
                    <div className="purchase-summary-row">
                      <span>{label('Other charges', 'অন্যান্য খরচ')}</span>
                      <strong>{money(Number(form.other_charges || 0))}</strong>
                    </div>
                    <div className="purchase-summary-total">
                      <span>{label('Total Amount', 'সর্বমোট')}</span>
                      <strong>{money(totals.total)}</strong>
                    </div>
                    <div className="purchase-summary-actions">
                  <button
                    type="button"
                    className="purchase-post-button"
                    disabled={saving || posting}
                    onClick={() => void postDraft()}
                  >
                    {posting ? label('Posting…', 'পোস্ট হচ্ছে…') : label('Post purchase', 'ক্রয় পোস্ট করুন')}
                  </button>
                      <button type="submit" className="purchase-secondary-button" disabled={saving || posting}>
                        <Save size={15} />{saving ? label('Saving…', 'সংরক্ষণ হচ্ছে…') : label('Save draft', 'খসড়া সংরক্ষণ')}
                      </button>
                    </div>
                  </div>
                </aside>
              </div>
            </>
          ) : (
            <div className="purchase-empty" role="alert">
              {label(
                'Purchase setup could not be loaded. Please retry.',
                'ক্রয়ের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।',
              )}
              <button
                type="button"
                className="purchase-secondary-button"
                onClick={() => setReferencesRetryKey((key) => key + 1)}
              >
                {label('Retry', 'আবার চেষ্টা করুন')}
              </button>
            </div>
          )}
        </form>
      )}

      {view === 'details' && selectedPurchase && (
        <div
          className="purchase-details-dialog-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) setView('list')
          }}
        >
        <div
          className="purchase-details-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="purchase-detail-dialog-title"
        >
        <div className="purchase-card purchase-details">
          <div className="purchase-details-toolbar">
            <button type="button" className="purchase-back-button" onClick={() => setView('list')}>
              <ArrowLeft size={16} />{label('Back to purchases', 'ক্রয়ে ফিরে যান')}
            </button>
            <button type="button" className="purchase-secondary-button" onClick={() => window.print()}>
              <Printer size={16} />{label('Print purchase invoice', 'ক্রয় চালান প্রিন্ট')}
            </button>
          </div>
          <div className="invoice-paper purchase-invoice-paper">
            <div className="invoice-heading">
              <div>
                <h2 id="purchase-detail-dialog-title">{label('Purchase Invoice', 'ক্রয় চালান')}</h2>
                <p>{selectedPurchase.branch_name}</p>
              </div>
              <div className="invoice-number">
                <strong>{selectedPurchase.purchase_number}</strong>
                <span>{selectedPurchase.purchase_date}</span>
                <span className={`purchase-status purchase-status-${selectedPurchase.purchase_status}`}>
                  {selectedPurchase.purchase_status.replace('_', ' ')}
                </span>
              </div>
            </div>
            <div className="invoice-customer purchase-invoice-parties">
              <div>
                <span className="invoice-label">{label('SUPPLIER', 'সরবরাহকারী')}</span>
                <strong>{selectedPurchase.supplier_name}</strong>
              </div>
              <div>
                <span className="invoice-label">{label('SUPPLIER INVOICE', 'সরবরাহকারীর চালান')}</span>
                <strong>{selectedPurchase.supplier_invoice_number || '—'}</strong>
              </div>
              <div>
                <span className="invoice-label">{label('WAREHOUSE', 'গুদাম')}</span>
                <strong>{selectedPurchase.warehouse_name}</strong>
              </div>
              <div>
                <span className="invoice-label">{label('INPUT TAX RECOVERABLE', 'ইনপুট কর পুনরুদ্ধারযোগ্য')}</span>
                <strong>{taxRecoveryStatus}</strong>
              </div>
              {selectedPurchase.due_date && (
                <div>
                  <span className="invoice-label">{label('DUE DATE', 'পরিশোধের তারিখ')}</span>
                  <strong>{selectedPurchase.due_date}</strong>
                </div>
              )}
            </div>
            <div className="purchase-table-wrap">
              <table className="purchase-table">
                <thead>
                  <tr>
                    <th>{label('Product', 'পণ্য')}</th>
                    <th>{label('Quantity', 'পরিমাণ')}</th>
                    <th>{label('Unit cost', 'একক মূল্য')}</th>
                    <th>{label('Total unit cost', 'মোট পণ্যমূল্য')}</th>
                    <th>{label('Tax', 'কর')}</th>
                    <th>{label('Tax %', 'কর %')}</th>
                    <th className="purchase-align-right">{label('Line total', 'লাইন মোট')}</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedPurchase.items.map((item) => {
                    const quantity = Number(item.quantity)
                    const unitCost = Number(item.unit_cost)
                    return (
                      <tr key={item.id}>
                        <td>{item.product_name}</td>
                        <td>{quantity.toLocaleString('en-IN')}</td>
                        <td>{money(unitCost)}</td>
                        <td>{money(quantity * unitCost)}</td>
                        <td>{money(item.tax_amount)}</td>
                        <td>{Number(item.tax_rate).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%</td>
                        <td className="purchase-align-right">{money(item.line_total)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="invoice-summary">
              <div>
                <span>{label('Subtotal', 'উপমোট')}</span>
                <strong>{money(selectedPurchase.subtotal)}</strong>
              </div>
              <div>
                <span>{label('Discount', 'ছাড়')}</span>
                <strong>{money(selectedPurchase.discount_amount)}</strong>
              </div>
              <div>
                <span>{label('Tax', 'কর')}</span>
                <strong>{money(selectedPurchase.tax_amount)}</strong>
              </div>
              <div>
                <span>{label('Transport charge', 'পরিবহন খরচ')}</span>
                <strong>{money(selectedPurchase.transport_charge)}</strong>
              </div>
              <div>
                <span>{label('Other charges', 'অন্যান্য খরচ')}</span>
                <strong>{money(selectedPurchase.other_charges)}</strong>
              </div>
              <div className="invoice-grand-total">
                <span>{label('Total', 'সর্বমোট')}</span>
                <strong>{money(selectedPurchase.total_amount)}</strong>
              </div>
            </div>
            {selectedPurchase.notes && (
              <p className="purchase-detail-notes">{selectedPurchase.notes}</p>
            )}
          </div>
          {canManage && selectedPurchase.purchase_status === 'draft' && (
            <div className="purchase-form-actions">
              <button type="button" className="purchase-secondary-button" onClick={() => editDraft(selectedPurchase)}>
                {label('Edit draft', 'খসড়া সম্পাদনা')}
              </button>
              <button
                type="button"
                className="purchase-post-button"
                onClick={() => {
                  setCurrentPurchaseId(selectedPurchase.id)
                  void postDraftFor(selectedPurchase.id)
                }}
              >
                {label('Post purchase', 'ক্রয় পোস্ট করুন')}
              </button>
            </div>
          )}
        </div>
        </div>
        </div>
      )}

      {purchaseItemsForMore && (
        <div
          className="purchase-items-dialog-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPurchaseItemsForMore(null)
          }}
        >
          <div
            className="purchase-items-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="purchase-items-dialog-title"
          >
            <div className="purchase-items-dialog-heading">
              <div>
                <h2 id="purchase-items-dialog-title">{label('Purchase items', 'ক্রয় পণ্য')}</h2>
                <p>{purchaseItemsForMore.purchase_number}</p>
              </div>
              <button
                type="button"
                className="purchase-items-dialog-close"
                onClick={() => setPurchaseItemsForMore(null)}
                aria-label={label('Close', 'বন্ধ করুন')}
              >
                <X size={18} />
              </button>
            </div>
            <div className="purchase-items-dialog-table-wrap">
              <table className="purchase-items-dialog-table">
                <thead>
                  <tr>
                    <th>{label('Product', 'পণ্য')}</th>
                    <th>{label('Quantity', 'পরিমাণ')}</th>
                    <th>{label('Unit cost', 'একক মূল্য')}</th>
                    <th>{label('Total unit cost', 'মোট পণ্যমূল্য')}</th>
                    <th>{label('Tax %', 'কর %')}</th>
                    <th>{label('Tax', 'কর')}</th>
                    <th>{label('Total', 'মোট')}</th>
                  </tr>
                </thead>
                <tbody>
                  {purchaseItemsForMore.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.product_name}</strong>
                        {item.sku && <small>{item.sku}</small>}
                      </td>
                      <td>{Number(item.quantity).toLocaleString('en-IN')}</td>
                      <td>{money(item.unit_cost)}</td>
                      <td>{money(Number(item.quantity) * Number(item.unit_cost))}</td>
                      <td>{Number(item.tax_rate).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%</td>
                      <td>{money(item.tax_amount)}</td>
                      <td>{money(item.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="purchase-items-dialog-summary">
              <div>
                <span>{label('Transport charge', 'পরিবহন খরচ')}</span>
                <strong>{money(purchaseItemsForMore.transport_charge)}</strong>
              </div>
              <div>
                <span>{label('Other charges', 'অন্যান্য খরচ')}</span>
                <strong>{money(purchaseItemsForMore.other_charges)}</strong>
              </div>
              <div className="purchase-items-dialog-total">
                <span>{label('Purchase total', 'ক্রয়ের সর্বমোট')}</span>
                <strong>{money(purchaseItemsForMore.total_amount)}</strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
