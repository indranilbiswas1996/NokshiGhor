import { useEffect, useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { ArrowLeft, Plus, Trash2, PackagePlus, LoaderCircle, CheckCircle2, X } from 'lucide-react'
import { salesApi } from '../api/sales'
import { openingStockApi } from '../api/openingStock'
import { getProductUnitDisplayName } from '../utils/productUnitLabels'
import type { SalesWarehouse } from '../types/sales'
import type {
  OpeningStockResponse,
  OpeningStockDraft,
  OpeningStockProduct,
} from '../types/openingStock'
import './OpeningStock.css'

interface OpeningStockProps {
  branchId: string | null
  bengali: boolean
  onCancel: () => void
  onStockPosted: () => void
  onCompleted: () => void
}

interface StockRow {
  rowId: number
  product_id: string
  quantity: string
  unit_cost: string
}

interface OpeningStockFormSnapshot {
  warehouseId: string
  openingDate: string
  notes: string
  rows: StockRow[]
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
    return error.message || 'Something went wrong.'
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function localDateValue(): string {
  const date = new Date()
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function hasPrecision(value: number, decimalPlaces: number): boolean {
  const scaled = value * (10 ** decimalPlaces)
  return Math.abs(scaled - Math.round(scaled)) < 0.000001
}

function formatCurrency(value: number): string {
  return `₹ ${value.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export default function OpeningStock({
  branchId,
  bengali,
  onCancel,
  onStockPosted,
  onCompleted,
}: OpeningStockProps) {
  const [productResponse, setProductResponse] = useState<{
    warehouseId: string
    products: OpeningStockProduct[]
  } | null>(null)
  const [warehouses, setWarehouses] = useState<SalesWarehouse[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const [openingDate, setOpeningDate] = useState(localDateValue)
  const [notes, setNotes] = useState('')
  const [rows, setRows] = useState<StockRow[]>([
    { rowId: 1, product_id: '', quantity: '', unit_cost: '0' },
  ])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [draft, setDraft] = useState<OpeningStockResponse | null>(null)
  const [duplicateDraftsToOpen, setDuplicateDraftsToOpen] = useState<OpeningStockDraft[] | null>(null)
  const [editSnapshot, setEditSnapshot] = useState<OpeningStockFormSnapshot | null>(null)
  const [savedDrafts, setSavedDrafts] = useState<OpeningStockDraft[]>([])
  const [loadingDrafts, setLoadingDrafts] = useState(false)
  const [deletingDraftId, setDeletingDraftId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [formDialogOpen, setFormDialogOpen] = useState(false)
  const [nextRowId, setNextRowId] = useState(2)
  const products = productResponse?.warehouseId === warehouseId
    ? productResponse.products
    : []
  const loadingProducts = Boolean(warehouseId && productResponse?.warehouseId !== warehouseId)

  useEffect(() => {
    let ignore = false

    async function loadReferences() {
      setLoading(true)
      setError('')
      try {
        setLoadingDrafts(true)
        const [warehouseList, draftResponse] = await Promise.all([
            salesApi.getSalesWarehouses(),
            openingStockApi.getDrafts(branchId),
        ])

        if (ignore) return

        const availableWarehouses = warehouseList.filter(
          (warehouse) => !branchId || warehouse.branch_id === branchId
        )
        setWarehouses(availableWarehouses)
        setSavedDrafts(draftResponse.drafts.filter(
          (draftItem) => !branchId || availableWarehouses.some(
            (warehouse) => warehouse.id === draftItem.warehouse_id
          )
        ))
        const defaultWarehouse = availableWarehouses.find((warehouse) => warehouse.is_default)
        if (defaultWarehouse) setWarehouseId(defaultWarehouse.id)
        else if (availableWarehouses.length > 0) setWarehouseId(availableWarehouses[0].id)
        else setWarehouseId('')
      } catch (err) {
        if (!ignore) setError(getErrorMessage(err))
      } finally {
        if (!ignore) {
          setLoadingDrafts(false)
          setLoading(false)
        }
      }
    }

    loadReferences()
    return () => { ignore = true }
  }, [branchId])

  useEffect(() => {
    if (!warehouseId) return

    let current = true
    void openingStockApi.getEligibleProducts(warehouseId)
      .then(({ products: eligibleProducts }) => {
        if (current) {
          setProductResponse({ warehouseId, products: eligibleProducts })
        }
      })
      .catch((requestError: unknown) => {
        if (current) {
          setError(getErrorMessage(requestError))
          setProductResponse({ warehouseId, products: [] })
        }
      })

    return () => {
      current = false
    }
  }, [warehouseId])

  const totalValue = useMemo(() => rows.reduce((total, row) => {
    const quantity = Number(row.quantity)
    const unitCost = Number(row.unit_cost)
    return total
      + (Number.isFinite(quantity) ? quantity : 0)
      * (Number.isFinite(unitCost) ? unitCost : 0)
  }, 0), [rows])

  const selectedProductIds = rows.map((row) => row.product_id).filter(Boolean)
  const conflictingDrafts = savedDrafts.filter((savedDraft) => (
    savedDraft.warehouse_id === warehouseId
    && savedDraft.document_id !== draft?.document_id
    && savedDraft.items.some((item) => selectedProductIds.includes(item.product_id))
  ))
  const productsInOtherDrafts = new Set(
    savedDrafts
      .filter((savedDraft) => (
        savedDraft.warehouse_id === warehouseId
        && savedDraft.document_id !== draft?.document_id
      ))
      .flatMap((savedDraft) => savedDraft.items.map((item) => item.product_id)),
  )
  const hasUnselectedAvailableProduct = products.some((product) => (
    !selectedProductIds.includes(product.id)
    && !productsInOtherDrafts.has(product.id)
  ))
  const productsInAnySavedDraft = new Set(
    savedDrafts
      .filter((savedDraft) => savedDraft.warehouse_id === warehouseId)
      .flatMap((savedDraft) => savedDraft.items.map((item) => item.product_id)),
  )
  const hasAvailableProductNotInSavedDraft = products.some((product) => (
    !productsInAnySavedDraft.has(product.id)
  ))

  async function refreshSavedDrafts() {
    try {
      const response = await openingStockApi.getDrafts(branchId)
      const drafts = response.drafts.filter(
        (draftItem) => !branchId || warehouses.some(
          (warehouse) => warehouse.id === draftItem.warehouse_id
        )
      )
      setSavedDrafts(drafts)
      return drafts
    } catch (err) {
      setError(getErrorMessage(err))
      return null
    }
  }

  function updateRow(rowId: number, field: keyof StockRow, value: string) {
    setRows((current) => current.map((row) =>
      row.rowId === rowId
        ? {
            ...row,
            [field]: value,
            ...(field === 'product_id' && value
              ? { unit_cost: String(products.find((product) => product.id === value)?.purchase_price ?? 0) }
              : {}),
          }
        : row
    ))
  }

  function addRow() {
    if (rows.length >= 500) {
      setError(bengali
        ? 'একটি নথিতে সর্বোচ্চ ৫০০টি পণ্য যোগ করা যায়।'
        : 'A document can contain no more than 500 products.')
      return
    }
    setRows((current) => [
      ...current,
      { rowId: nextRowId, product_id: '', quantity: '', unit_cost: '0' },
    ])
    setNextRowId((current) => current + 1)
  }

  function removeRow(rowId: number) {
    setRows((current) => current.length > 1
      ? current.filter((row) => row.rowId !== rowId)
      : current
    )
  }

  function validateRows(): boolean {
    if (!warehouseId) {
      setError(bengali ? 'একটি গুদাম নির্বাচন করুন।' : 'Please select a warehouse.')
      return false
    }

    if (rows.some((row) => {
      const quantity = Number(row.quantity)
      const product = products.find((item) => item.id === row.product_id)
      const precision = Math.min(product?.decimal_places ?? 3, 3)
      return !row.product_id
        || !row.quantity.trim()
        || !Number.isFinite(quantity)
        || quantity <= 0
        || !hasPrecision(quantity, precision)
    })) {
      setError(bengali
        ? 'প্রতিটি পণ্যের জন্য একক অনুযায়ী সর্বোচ্চ ৩ দশমিকসহ সঠিক পরিমাণ দিন।'
        : 'Select a product and enter a positive quantity using its supported precision (maximum 3 decimals).')
      return false
    }

    if (new Set(rows.map((row) => row.product_id)).size !== rows.length) {
      setError(bengali ? 'একই পণ্য একাধিকবার যোগ করা যাবে না।' : 'A product can only be added once per document.')
      return false
    }

    if (rows.some((row) => {
      const unitCost = Number(row.unit_cost)
      return !row.unit_cost.trim()
        || !Number.isFinite(unitCost)
        || unitCost < 0
        || !hasPrecision(unitCost, 2)
    })) {
      setError(bengali
        ? 'প্রতিটি পণ্যের একক ক্রয়মূল্য ২ দশমিকের মধ্যে দিন।'
        : 'Enter a non-negative unit cost with no more than 2 decimals for each product.')
      return false
    }

    return true
  }

  function handleOpenSavedDraft(savedDraft: OpeningStockDraft) {
    setDuplicateDraftsToOpen(null)
    setError('')
    setSuccess('')
    setEditSnapshot(null)
    setFormDialogOpen(true)

    setDraft({
        message: 'Opening stock draft loaded',
        document_id: savedDraft.document_id,
        opening_status: 'draft',
    })

    setWarehouseId(savedDraft.warehouse_id)
    setOpeningDate(savedDraft.opening_date)
    setNotes(savedDraft.notes || '')

    setRows(
      savedDraft.items.map((item, index) => ({
        rowId: index + 1,
        product_id: item.product_id,
        quantity: String(item.quantity),
        unit_cost: String(item.unit_cost),
      }))
    )

    setNextRowId(savedDraft.items.length + 1)
    setEditing(false)
    }

  async function handleCreateDraft() {
    setError('')
    setSuccess('')

    if (conflictingDrafts.length > 0) {
      setDuplicateDraftsToOpen(conflictingDrafts)
      return
    }

    if (!validateRows()) return

    setSaving(true)
    try {
      const response = await openingStockApi.createDraft({
        branch_id: branchId,
        warehouse_id: warehouseId,
        opening_date: openingDate,
        notes: notes.trim() || null,
        items: rows.map((row) => ({
          product_id: row.product_id,
          quantity: Number(row.quantity),
          unit_cost: Number(row.unit_cost),
        })),
      })
      setDraft(response)
      await refreshSavedDrafts()
      setSuccess(bengali ? 'প্রাথমিক স্টকের খসড়া তৈরি হয়েছে।' : 'Opening stock draft created successfully.')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }
  async function handleUpdateDraft() {
    if (!draft || draft.opening_status !== 'draft') return

    setError('')
    setSuccess('')

    if (!validateRows()) return

    setUpdating(true)

    try {
        const response = await openingStockApi.updateDraft(draft.document_id, {
        branch_id: branchId,
        warehouse_id: warehouseId,
        opening_date: openingDate,
        notes: notes.trim() || null,
        items: rows.map((row) => ({
            product_id: row.product_id,
            quantity: Number(row.quantity),
            unit_cost: Number(row.unit_cost),
        })),
        })
        setDraft(response)
        setEditSnapshot(null)
        setEditing(false)
        setFormDialogOpen(false)
        await refreshSavedDrafts()
        setSuccess(bengali ? 'প্রাথমিক স্টকের খসড়া আপডেট হয়েছে।' : 'Opening stock draft updated successfully.')
    } catch (err) {
        setError(getErrorMessage(err))
    } finally {
        setUpdating(false)
    }
    }
  async function handlePostStock() {
    if (!draft || draft.opening_status !== 'draft') return

    const confirmed = window.confirm(bengali
      ? 'এই প্রাথমিক স্টক পোস্ট করবেন? এতে ইনভেন্টরি আপডেট হবে এবং পরে খসড়া সম্পাদনা করে এটি ফিরিয়ে নেওয়া যাবে না।'
      : 'Post this opening stock? It will update inventory and can no longer be edited.')
    if (!confirmed) return

    setError('')
    setSuccess('')
    setPosting(true)
    try {
      const response = await openingStockApi.postOpeningStock(
        draft.document_id,
        branchId,
      )
      setDraft(response)
      onStockPosted()
      await refreshSavedDrafts()
      setSuccess(bengali
        ? 'প্রাথমিক স্টক পোস্ট হয়েছে। ইনভেন্টরি আপডেট করা হয়েছে।'
        : 'Opening stock posted successfully. Inventory has been updated.')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setPosting(false)
    }
  }

  async function handleDeleteSavedDraft(savedDraft: OpeningStockDraft) {
    const confirmed = window.confirm(bengali
      ? `${savedDraft.opening_number} খসড়াটি মুছে ফেলবেন?`
      : `Delete opening stock draft ${savedDraft.opening_number}?`)
    if (!confirmed) return

    setError('')
    setSuccess('')
    setDeletingDraftId(savedDraft.document_id)
    try {
      await openingStockApi.deleteDraft(savedDraft.document_id, branchId)
      if (draft?.document_id === savedDraft.document_id) {
        setDraft(null)
        setEditing(false)
        setEditSnapshot(null)
        setOpeningDate(localDateValue())
        setNotes('')
        setRows([{ rowId: 1, product_id: '', quantity: '', unit_cost: '0' }])
        setNextRowId(2)
      }
      await refreshSavedDrafts()
      setSuccess(bengali ? 'খসড়াটি মুছে ফেলা হয়েছে।' : 'Opening stock draft deleted.')
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setDeletingDraftId(null)
    }
  }

  function cancelDraftEdit() {
    if (editSnapshot) {
      setWarehouseId(editSnapshot.warehouseId)
      setOpeningDate(editSnapshot.openingDate)
      setNotes(editSnapshot.notes)
      setRows(editSnapshot.rows)
      setNextRowId(editSnapshot.rows.length + 1)
    }
    setEditing(false)
    setEditSnapshot(null)
    setFormDialogOpen(false)
    setError('')
    setSuccess('')
  }

  function closeFormDialog() {
    if (editing) {
      cancelDraftEdit()
      return
    }
    setFormDialogOpen(false)
  }

  function beginNewDraft() {
    setDraft(null)
    setOpeningDate(localDateValue())
    setNotes('')
    setRows([{ rowId: 1, product_id: '', quantity: '', unit_cost: '0' }])
    setNextRowId(2)
    setEditing(false)
    setEditSnapshot(null)
    setError('')
    setSuccess('')
    setFormDialogOpen(true)
  }

  function beginDraftEdit() {
    setEditSnapshot({
      warehouseId,
      openingDate,
      notes,
      rows: rows.map((row) => ({ ...row })),
    })
    setEditing(true)
    setError('')
    setSuccess('')
  }

  const selectedWarehouse = warehouses.find((warehouse) => warehouse.id === warehouseId)
  const busy = saving || posting || updating || deletingDraftId !== null
  const noEligibleProducts = !loadingProducts
    && warehouses.length > 0
    && products.length === 0
  const noProductAvailableForNewDraft = !draft
    && !loadingProducts
    && warehouses.length > 0
    && products.length > 0
    && !hasAvailableProductNotInSavedDraft

  if (loading) {
    return (
      <div className="opening-stock-loading">
        <LoaderCircle className="opening-stock-spin" />
        {bengali ? 'স্টকের তথ্য লোড হচ্ছে…' : 'Loading stock references…'}
      </div>
    )
  }

  return (
    <section className="opening-stock-page">
      <div className="opening-stock-heading">
        <button className="opening-stock-back" onClick={onCancel} disabled={busy}>
          <ArrowLeft size={17} /> {bengali ? 'ইনভেন্টরিতে ফিরুন' : 'Back to Inventory'}
        </button>
        {!noEligibleProducts && <div>
          <div className="opening-stock-eyebrow">{bengali ? 'ইনভেন্টরি ব্যবস্থাপনা' : 'INVENTORY MANAGEMENT'}</div>
          <h2><PackagePlus size={23} /> {bengali ? 'প্রাথমিক স্টক যোগ করুন' : 'Add Opening Stock'}</h2>
          <p>
            {bengali
              ? 'শাখার গুদাম নির্বাচন করে পণ্যের প্রারম্ভিক পরিমাণ ও ক্রয়মূল্য দিন।'
              : 'Choose a warehouse and enter the starting quantity and cost for each product.'}
          </p>
        </div>}
      </div>

      {error && !formDialogOpen && <div className="opening-stock-alert error" role="alert">{error}</div>}
      {success && !formDialogOpen && <div className="opening-stock-alert success" role="status"><CheckCircle2 size={17} /> {success}</div>}
      {!noEligibleProducts && (
        <div className="opening-stock-card opening-stock-saved-drafts">
        <div className="opening-stock-card-title">
            <div>
            <h3>{bengali ? 'সংরক্ষিত খসড়া' : 'Saved Opening Stock Drafts'}</h3>
            {savedDrafts.length > 0 && (
              <span>{bengali ? 'খসড়া সম্পাদনা বা পোস্ট করতে খুলুন।' : 'Open a draft to edit or post it.'}</span>
            )}
            </div>
            {savedDrafts.length > 0 && (
              <div className="opening-stock-draft-heading-actions">
                <span className="opening-stock-draft-count">
                  {savedDrafts.length} {bengali ? 'টি খসড়া' : 'draft(s)'}
                </span>
                {!loadingProducts && hasAvailableProductNotInSavedDraft && (
                  <button
                    type="button"
                    className="opening-stock-new-entry"
                    onClick={beginNewDraft}
                  >
                    <Plus size={15} /> {bengali ? 'নতুন স্টক এন্ট্রি' : 'New Entry'}
                  </button>
                )}
              </div>
            )}
            {savedDrafts.length === 0 && !loadingProducts && hasAvailableProductNotInSavedDraft && (
              <button
                type="button"
                className="opening-stock-new-entry"
                onClick={beginNewDraft}
              >
                <Plus size={15} /> {bengali ? 'নতুন স্টক এন্ট্রি' : 'New Entry'}
              </button>
            )}
        </div>

        {loadingDrafts ? (
            <p>{bengali ? 'খসড়া লোড হচ্ছে…' : 'Loading saved drafts…'}</p>
        ) : savedDrafts.length === 0 ? (
            <p>{bengali ? 'কোনো সংরক্ষিত খসড়া নেই।' : 'No saved drafts.'}</p>
        ) : (
            <div className="opening-stock-draft-list">
            {savedDrafts.map((item) => (
                <div className="opening-stock-draft-list-item" key={item.document_id}>
                <div>
                    <strong>{item.opening_number}</strong>
                    <span className="opening-stock-draft-date">{item.opening_date}</span>
                    <div className="opening-stock-draft-summary">
                      {item.items.slice(0, 2).map((draftItem) => (
                        <div className="opening-stock-draft-product-line" key={draftItem.product_id}>
                          <span className="opening-stock-draft-product-name">
                            {draftItem.product_name ?? draftItem.product_id}
                            {draftItem.sku ? ` (${draftItem.sku})` : ''}
                          </span>
                          <span className="opening-stock-draft-product-details">
                            {Number(draftItem.quantity).toLocaleString('en-IN', { maximumFractionDigits: 3 })}
                            {' '}{draftItem.unit_symbol ?? draftItem.unit_name ?? ''}
                            {' · '}{formatCurrency(Number(draftItem.quantity) * Number(draftItem.unit_cost))}
                          </span>
                        </div>
                      ))}
                      {item.items.length > 2 && (
                        <div className="opening-stock-draft-more">
                          +{item.items.length - 2} {bengali ? 'টি পণ্য' : 'more'}
                        </div>
                      )}
                    </div>
                    {item.notes && <small className="opening-stock-draft-notes">{item.notes}</small>}
                </div>

                <div className="opening-stock-draft-list-actions">
                  <button
                      className="opening-stock-open-draft"
                      onClick={() => handleOpenSavedDraft(item)}
                      disabled={busy}
                  >
                    {bengali ? 'খসড়া খুলুন' : 'Open Draft'}
                  </button>
                  <button
                      className="opening-stock-delete-draft"
                      onClick={() => void handleDeleteSavedDraft(item)}
                      disabled={busy}
                      aria-label={bengali
                        ? `${item.opening_number} খসড়া মুছুন`
                        : `Delete ${item.opening_number}`}
                  >
                    {deletingDraftId === item.document_id
                      ? <LoaderCircle className="opening-stock-spin" size={16} />
                      : <Trash2 size={16} />}
                    {bengali ? 'মুছুন' : 'Delete'}
                  </button>
                </div>
                </div>
            ))}
            </div>
        )}
        </div>
      )}

      {loadingProducts ? (
        <div className="opening-stock-loading">
          <LoaderCircle className="opening-stock-spin" />
          {bengali ? 'যোগ্য পণ্য লোড হচ্ছে…' : 'Loading eligible products…'}
        </div>
      ) : warehouses.length === 0 || products.length === 0 || noProductAvailableForNewDraft ? (
        <div className="opening-stock-empty">
          {warehouses.length === 0
            ? (bengali ? 'এই শাখায় কোনো সক্রিয় গুদাম নেই।' : 'No active warehouse is available for this branch.')
            : noProductAvailableForNewDraft
              ? (bengali
                ? 'নতুন খসড়া তৈরি করার মতো কোনো পণ্য বাকি নেই।'
                : 'No products remain to add to a new draft.')
              : (bengali
              ? 'এই গুদামে কোনো যোগ্য পণ্য নেই। যেসব পণ্যের স্টক মুভমেন্ট হয়নি, শুধু সেগুলোতেই প্রাথমিক স্টক যোগ করা যায়।'
              : 'No eligible products. Opening stock is only available for products with no stock movement in this warehouse.')}
        </div>
      ) : formDialogOpen ? (
        <div
          className="opening-stock-form-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget && !busy) closeFormDialog()
          }}
        >
          <div
            className="opening-stock-form-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="opening-stock-form-title"
          >
            <div className="opening-stock-form-dialog-heading">
              <h3 id="opening-stock-form-title">
                {draft
                  ? (editing
                    ? (bengali ? 'খসড়া সম্পাদনা' : 'Edit Opening Stock Draft')
                    : (bengali ? 'প্রাথমিক স্টক খসড়া' : 'Opening Stock Draft'))
                  : (bengali ? 'প্রাথমিক স্টক যোগ করুন' : 'Add Opening Stock')}
              </h3>
              <button
                type="button"
                className="opening-stock-form-dialog-close"
                onClick={closeFormDialog}
                disabled={busy}
                aria-label={bengali ? 'বন্ধ করুন' : 'Close'}
              >
                <X size={18} />
              </button>
            </div>
            {error && <div className="opening-stock-alert error" role="alert">{error}</div>}
            {success && <div className="opening-stock-alert success" role="status"><CheckCircle2 size={17} /> {success}</div>}
          <div className="opening-stock-form-grid">
          <div className="opening-stock-card">
            <div className="opening-stock-card-title">
              <h3>{bengali ? 'নথির তথ্য' : 'Document Information'}</h3>
              <span>{bengali ? 'প্রয়োজনীয় তথ্য' : 'Required details'}</span>
            </div>

            <div className="opening-stock-fields">
              <label>
                {bengali ? 'গুদাম' : 'Warehouse'} <span>*</span>
                <select
                  value={warehouseId}
                  onChange={(event) => {
                    setError('')
                    setWarehouseId(event.target.value)
                  }}
                  disabled={!!draft && !editing}
                >
                  {warehouses.map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.warehouse_name}{warehouse.is_default ? ' (Default)' : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                {bengali ? 'প্রাথমিক স্টকের তারিখ' : 'Opening Date'} <span>*</span>
                <input type="date" value={openingDate} onChange={(event) => setOpeningDate(event.target.value)} disabled={!!draft && !editing} />
              </label>

              <label className="opening-stock-notes">
                {bengali ? 'নোট' : 'Notes'}
                <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={bengali ? 'ঐচ্ছিক নোট…' : 'Optional notes…'} disabled={!!draft && !editing} />
              </label>
              {selectedWarehouse?.warehouse_code && (
                <p className="opening-stock-warehouse-code">
                  {bengali ? 'গুদাম কোড' : 'Warehouse code'}: {selectedWarehouse.warehouse_code}
                </p>
              )}
            </div>
          </div>

          <div className="opening-stock-card">
            <div className="opening-stock-card-title">
              <div>
                <h3>{bengali ? 'পণ্যের তালিকা' : 'Product Items'}</h3>
                <span>{bengali ? 'প্রতিটি পণ্যের প্রারম্ভিক পরিমাণ ও একক ক্রয়মূল্য দিন।' : 'Enter an opening quantity and unit purchase cost for each product.'}</span>
              </div>
              {(!draft || editing)
                && rows.length < 500
                && hasUnselectedAvailableProduct
                && (
                <button className="opening-stock-add" onClick={addRow} disabled={rows.length >= 500 || busy}>
                  <Plus size={16} /> {bengali ? 'পণ্য যোগ করুন' : 'Add Product'}
                </button>
                )}
            </div>

            <div className="opening-stock-table-wrap">
              <table className={`opening-stock-table${draft && !editing ? ' opening-stock-table-readonly' : ''}`}>
                <thead>
                  <tr>
                    <th>{bengali ? 'পণ্য' : 'Product'}</th>
                    <th>{bengali ? 'পরিমাণ' : 'Quantity'}</th>
                    <th>{bengali ? 'একক মূল্য (₹)' : 'Unit Cost (₹)'}</th>
                    <th>{bengali ? 'মোট (₹)' : 'Amount (₹)'}</th>
                    {!draft && <th></th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const product = products.find((item) => item.id === row.product_id)
                    const amount = (Number(row.quantity) || 0) * (Number(row.unit_cost) || 0)

                    return (
                      <tr key={row.rowId}>
                        <td>
                          <select
                            value={row.product_id}
                            disabled={!!draft && !editing}
                            onChange={(event) => updateRow(row.rowId, 'product_id', event.target.value)}
                          >
                            <option value="">Select product</option>
                            {products
                              .filter((item) => (
                                item.id === row.product_id
                                || (
                                  !selectedProductIds.includes(item.id)
                                  && !productsInOtherDrafts.has(item.id)
                                )
                              ))
                              .map((item) => (
                              <option
                                key={item.id}
                                value={item.id}
                              >
                                {item.product_name}{item.sku ? ` (${item.sku})` : ''}
                              </option>
                              ))}
                          </select>
                          {product && (
                            <small>
                              {getProductUnitDisplayName(product.unit_name, bengali)} ({product.unit_symbol})
                            </small>
                          )}
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0.001"
                            step={product ? Math.pow(10, -Math.min(product.decimal_places, 3)) : '0.001'}
                            max={99999999999.999}
                            value={row.quantity}
                            placeholder="0"
                            aria-label={bengali ? 'পণ্যের পরিমাণ' : 'Product quantity'}
                            disabled={!!draft && !editing}
                            onChange={(event) => updateRow(row.rowId, 'quantity', event.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            max={999999999999.99}
                            value={row.unit_cost}
                            aria-label={bengali ? 'একক ক্রয়মূল্য' : 'Unit purchase cost'}
                            disabled={!!draft && !editing}
                            onChange={(event) => updateRow(row.rowId, 'unit_cost', event.target.value)}
                          />
                        </td>
                        <td className="opening-stock-amount">{formatCurrency(amount)}</td>
                        {(!draft || editing) && (
                          <td>
                            <button className="opening-stock-remove" onClick={() => removeRow(row.rowId)} disabled={rows.length === 1 || busy} aria-label={bengali ? 'পণ্য সরান' : 'Remove product'}>
                              <Trash2 size={16} />
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="opening-stock-total">
              <span>{bengali ? 'মোট প্রাথমিক স্টক মূল্য' : 'Total Opening Stock Value'}</span>
              <strong>{formatCurrency(totalValue)}</strong>
            </div>
            {draft && (
              draft.opening_status === 'draft' ? (
                <div className="opening-stock-draft-actions">
                  {editing ? (
                    <>
                      <button
                        className="opening-stock-cancel"
                        onClick={cancelDraftEdit}
                        disabled={busy}
                      >
                        {bengali ? 'সম্পাদনা বাতিল' : 'Cancel Edit'}
                      </button>
                      <button
                        className="opening-stock-save"
                        onClick={handleUpdateDraft}
                        disabled={busy}
                      >
                        {updating
                          ? <LoaderCircle className="opening-stock-spin" size={17} />
                          : <CheckCircle2 size={17} />}
                        {updating
                          ? (bengali ? 'আপডেট হচ্ছে…' : 'Updating…')
                          : (bengali ? 'পরিবর্তন সংরক্ষণ' : 'Save Changes')}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="opening-stock-cancel"
                        onClick={beginDraftEdit}
                        disabled={busy}
                      >
                        {bengali ? 'খসড়া সম্পাদনা' : 'Edit Draft'}
                      </button>
                      <button
                        className="opening-stock-post"
                        onClick={handlePostStock}
                        disabled={posting}
                      >
                        {posting
                          ? <LoaderCircle className="opening-stock-spin" size={17} />
                          : <CheckCircle2 size={17} />}
                        {posting
                          ? (bengali ? 'পোস্ট হচ্ছে…' : 'Posting…')
                          : (bengali ? 'প্রাথমিক স্টক পোস্ট করুন' : 'Post Opening Stock')}
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="opening-stock-draft-actions">
                  <button className="opening-stock-post" onClick={onCompleted}>
                    <CheckCircle2 size={17} /> {bengali ? 'সম্পন্ন' : 'Done'}
                  </button>
                </div>
              )
            )}
            {!draft && (
              <div className="opening-stock-actions">
                <button className="opening-stock-cancel" onClick={closeFormDialog} disabled={busy}>
                  {bengali ? 'বাতিল' : 'Cancel'}
                </button>
                <button className="opening-stock-save" onClick={handleCreateDraft} disabled={busy}>
                  {saving
                    ? <LoaderCircle className="opening-stock-spin" size={17} />
                    : <PackagePlus size={17} />}
                  {saving
                    ? (bengali ? 'খসড়া সংরক্ষণ হচ্ছে…' : 'Saving draft…')
                    : (bengali ? 'খসড়া সংরক্ষণ করুন' : 'Save Opening Stock Draft')}
                </button>
              </div>
            )}
          </div>
          </div>
          </div>
        </div>
      ) : null}

      {duplicateDraftsToOpen && (
        <div
          className="opening-stock-dialog-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) setDuplicateDraftsToOpen(null)
          }}
        >
          <div
            className="opening-stock-duplicate-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="opening-stock-duplicate-title"
            aria-describedby="opening-stock-duplicate-description"
          >
            <h3 id="opening-stock-duplicate-title">
              {bengali ? 'পণ্যটি অন্য খসড়ায় আছে' : 'Product already in a draft'}
            </h3>
            <p id="opening-stock-duplicate-description">
              {bengali
                ? 'এই গুদামের একটি খসড়ায় নির্বাচিত পণ্য আছে। নতুন খসড়া না করে সেটি খুলুন।'
                : 'A selected product is already in another draft for this warehouse. Open that draft instead of creating a duplicate.'}
            </p>
            <div className="opening-stock-duplicate-list">
              {duplicateDraftsToOpen.map((savedDraft) => (
                <button
                  type="button"
                  className="opening-stock-duplicate-option"
                  key={savedDraft.document_id}
                  onClick={() => handleOpenSavedDraft(savedDraft)}
                >
                  <span>
                    <strong>{savedDraft.opening_number}</strong>
                    <small>{savedDraft.opening_date}</small>
                  </span>
                  <span>{bengali ? 'খসড়া খুলুন' : 'Open Draft'}</span>
                </button>
              ))}
            </div>
            <div className="opening-stock-dialog-actions">
              <button
                type="button"
                className="opening-stock-cancel"
                autoFocus
                onClick={() => setDuplicateDraftsToOpen(null)}
              >
                {bengali ? 'বাতিল' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
