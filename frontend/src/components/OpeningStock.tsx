import { useEffect, useMemo, useState } from 'react'
import { isAxiosError } from 'axios'
import { ArrowLeft, Plus, Trash2, PackagePlus, LoaderCircle, CheckCircle2 } from 'lucide-react'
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
  const [editSnapshot, setEditSnapshot] = useState<OpeningStockFormSnapshot | null>(null)
  const [savedDrafts, setSavedDrafts] = useState<OpeningStockDraft[]>([])
  const [loadingDrafts, setLoadingDrafts] = useState(false)
  const [editing, setEditing] = useState(false)
  const [updating, setUpdating] = useState(false)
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
    setError('')
    setSuccess('')
    setEditSnapshot(null)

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
    setError('')
    setSuccess('')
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
  const busy = saving || posting || updating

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
        <div>
          <div className="opening-stock-eyebrow">{bengali ? 'ইনভেন্টরি ব্যবস্থাপনা' : 'INVENTORY MANAGEMENT'}</div>
          <h2><PackagePlus size={23} /> {bengali ? 'প্রাথমিক স্টক যোগ করুন' : 'Add Opening Stock'}</h2>
          <p>
            {bengali
              ? 'শাখার গুদাম নির্বাচন করে পণ্যের প্রারম্ভিক পরিমাণ ও ক্রয়মূল্য দিন।'
              : 'Choose a warehouse and enter the starting quantity and cost for each product.'}
          </p>
          <p className="opening-stock-note">
            {bengali
              ? 'গুদামে পণ্যের প্রথম স্টক মুভমেন্টের আগে শুধু প্রাথমিক স্টক যোগ করা যায়।'
              : 'Opening stock is only available before a product has its first stock movement in the selected warehouse.'}
          </p>
        </div>
      </div>

      {error && <div className="opening-stock-alert error" role="alert">{error}</div>}
      {success && <div className="opening-stock-alert success" role="status"><CheckCircle2 size={17} /> {success}</div>}
        <div className="opening-stock-card opening-stock-saved-drafts">
        <div className="opening-stock-card-title">
            <div>
            <h3>{bengali ? 'সংরক্ষিত খসড়া' : 'Saved Opening Stock Drafts'}</h3>
            <span>{bengali ? 'আগের খসড়া খুলে সম্পাদনা বা পোস্ট করুন।' : 'Open a saved draft to edit or post it.'}</span>
            </div>
            <span>{savedDrafts.length} {bengali ? 'টি খসড়া' : 'draft(s)'}</span>
        </div>

        {loadingDrafts ? (
            <p>{bengali ? 'খসড়া লোড হচ্ছে…' : 'Loading saved drafts…'}</p>
        ) : savedDrafts.length === 0 ? (
            <p>{bengali ? 'কোনো সংরক্ষিত খসড়া নেই।' : 'No saved opening stock drafts found.'}</p>
        ) : (
            <div className="opening-stock-draft-list">
            {savedDrafts.map((item) => (
                <div className="opening-stock-draft-list-item" key={item.document_id}>
                <div>
                    <strong>{item.opening_number}</strong>
                    <span>{item.opening_date}</span>
                      <small>
                      {item.items.length} {bengali ? 'টি পণ্য' : 'product(s)'} · {item.notes || (bengali ? 'কোনো নোট নেই' : 'No notes')}
                      </small>
                </div>

                <button
                    className="opening-stock-cancel"
                    onClick={() => handleOpenSavedDraft(item)}
                    disabled={busy}
                >
                      {bengali ? 'খসড়া খুলুন' : 'Open Draft'}
                </button>
                </div>
            ))}
            </div>
        )}
        </div>

      {loadingProducts ? (
        <div className="opening-stock-loading">
          <LoaderCircle className="opening-stock-spin" />
          {bengali ? 'যোগ্য পণ্য লোড হচ্ছে…' : 'Loading eligible products…'}
        </div>
      ) : warehouses.length === 0 || products.length === 0 ? (
        <div className="opening-stock-empty">
          {warehouses.length === 0
            ? (bengali ? 'এই শাখায় কোনো সক্রিয় গুদাম নেই।' : 'No active warehouse is available for this branch.')
            : (bengali
              ? 'এই গুদামে কোনো যোগ্য পণ্য নেই। পণ্যের প্রথম স্টক মুভমেন্টের আগে শুধু প্রাথমিক স্টক যোগ করা যায়।'
              : "No eligible products are available for this warehouse. Opening stock can only be added before a product's first stock movement.")}
        </div>
      ) : (
        <>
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
              {(!draft || editing) && (
                <button className="opening-stock-add" onClick={addRow} disabled={rows.length >= 500 || busy}>
                  <Plus size={16} /> {bengali ? 'পণ্য যোগ করুন' : 'Add Product'}
                </button>
              )}
            </div>

            <div className="opening-stock-table-wrap">
              <table className="opening-stock-table">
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
                            {products.map((item) => (
                              <option
                                key={item.id}
                                value={item.id}
                                disabled={item.id !== row.product_id && selectedProductIds.includes(item.id)}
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
          </div>

          {draft && (
            <div className="opening-stock-draft">
              <div>
                <span>{bengali ? 'নথি নম্বর' : 'Document ID'}</span>
                <strong>{draft.document_id}</strong>
                <span>{bengali ? 'অবস্থা' : 'Status'}: <b>{draft.opening_status === 'posted' ? (bengali ? 'পোস্ট হয়েছে' : 'POSTED') : (bengali ? 'খসড়া' : 'DRAFT')}</b></span>
              </div>
              {draft.opening_status === 'draft' ? (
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
                        {updating ? (bengali ? 'আপডেট হচ্ছে…' : 'Updating…') : (bengali ? 'পরিবর্তন সংরক্ষণ' : 'Save Changes')}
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
                        {posting ? (bengali ? 'পোস্ট হচ্ছে…' : 'Posting…') : (bengali ? 'প্রাথমিক স্টক পোস্ট করুন' : 'Post Opening Stock')}
                        </button>
                    </>
                    )}
                </div>
                ) : (
                <button className="opening-stock-post" onClick={onCompleted}>
                    <CheckCircle2 size={17} /> {bengali ? 'সম্পন্ন' : 'Done'}
                </button>
                )}
            </div>
          )}

          {!draft && (
            <div className="opening-stock-actions">
              <button className="opening-stock-cancel" onClick={onCancel} disabled={busy}>{bengali ? 'বাতিল' : 'Cancel'}</button>
              <button className="opening-stock-save" onClick={handleCreateDraft} disabled={busy}>
                {saving ? <LoaderCircle className="opening-stock-spin" size={17} /> : <PackagePlus size={17} />}
                {saving ? (bengali ? 'খসড়া সংরক্ষণ হচ্ছে…' : 'Saving draft…') : (bengali ? 'খসড়া সংরক্ষণ করুন' : 'Save Opening Stock Draft')}
              </button>
            </div>
          )}
        </>
      )}

    </section>
  )
}
