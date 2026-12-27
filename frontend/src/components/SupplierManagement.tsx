import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { Check, Pencil, Plus, Search, Truck, X } from 'lucide-react'
import {
  purchasesApi,
  type PurchaseSupplier,
} from '../api/purchases'
import './SupplierManagement.css'

interface SupplierForm {
  supplier_name: string
  phone: string
  gstin: string
  payment_terms_days: string
}

const blankSupplier: SupplierForm = {
  supplier_name: '',
  phone: '',
  gstin: '',
  payment_terms_days: '0',
}

interface SupplierManagementProps {
  branchId: string | null
  bengali: boolean
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function sortSuppliers(suppliers: PurchaseSupplier[]): PurchaseSupplier[] {
  return [...suppliers].sort((left, right) => (
    left.supplier_name.localeCompare(right.supplier_name)
  ))
}

export default function SupplierManagement({
  branchId,
  bengali,
}: SupplierManagementProps) {
  const [supplierResult, setSupplierResult] = useState<{
    key: string
    suppliers: PurchaseSupplier[]
  } | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [searchText, setSearchText] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [createForm, setCreateForm] = useState<SupplierForm>(blankSupplier)
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<SupplierForm & { payment_terms_days: string }>(
    { ...blankSupplier, payment_terms_days: '0' },
  )
  const [saving, setSaving] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const [requestFailure, setRequestFailure] = useState<{
    key: string
    message: string
  } | null>(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const requestKey = `${branchId ?? 'all'}:${retryKey}`
  const suppliers = useMemo(
    () => supplierResult?.key === requestKey ? supplierResult.suppliers : [],
    [requestKey, supplierResult],
  )
  const error = actionError || (
    requestFailure?.key === requestKey ? requestFailure.message : ''
  )
  const loading = supplierResult?.key !== requestKey && requestFailure?.key !== requestKey

  const filteredSuppliers = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    if (!query) return suppliers
    return suppliers.filter((supplier) => [
      supplier.supplier_name,
      supplier.phone ?? '',
      supplier.gstin ?? '',
    ].some((value) => value.toLowerCase().includes(query)))
  }, [searchText, suppliers])

  useEffect(() => {
    let active = true

    void purchasesApi.getReferences(branchId)
      .then((references) => {
        if (active) {
          setSupplierResult({
            key: requestKey,
            suppliers: sortSuppliers(references.suppliers),
          })
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setRequestFailure({
            key: requestKey,
            message: getErrorMessage(requestError),
          })
        }
      })

    return () => {
      active = false
    }
  }, [branchId, requestKey])

  useEffect(() => {
    if (!showCreateForm && editingSupplierId === null) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving && !savingEdit) {
        setShowCreateForm(false)
        setCreateForm(blankSupplier)
        setEditingSupplierId(null)
        setActionError('')
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [editingSupplierId, showCreateForm, saving, savingEdit])

  function label(english: string, bengaliText: string): string {
    return bengali ? bengaliText : english
  }

  function closeSupplierModal() {
    if (saving || savingEdit) return
    setShowCreateForm(false)
    setCreateForm(blankSupplier)
    setEditingSupplierId(null)
    setActionError('')
  }

  async function createSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setRequestFailure(null)
    setActionError('')
    setNotice('')
    try {
      const supplier = await purchasesApi.createSupplier({
        supplier_name: createForm.supplier_name.trim(),
        phone: createForm.phone.trim() || null,
        gstin: createForm.gstin.trim() || null,
        payment_terms_days: Number(createForm.payment_terms_days),
      })
      setSupplierResult((current) => ({
        key: requestKey,
        suppliers: sortSuppliers([
          ...(current?.key === requestKey ? current.suppliers : []),
          supplier,
        ]),
      }))
      setCreateForm(blankSupplier)
      setShowCreateForm(false)
      setNotice(label('Supplier added.', 'সরবরাহকারী যোগ করা হয়েছে।'))
    } catch (requestError: unknown) {
      setActionError(getErrorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  function startEditing(supplier: PurchaseSupplier) {
    setEditingSupplierId(supplier.id)
    setEditForm({
      supplier_name: supplier.supplier_name,
      phone: supplier.phone ?? '',
      gstin: supplier.gstin ?? '',
      payment_terms_days: String(supplier.payment_terms_days),
    })
    setActionError('')
    setNotice('')
  }

  async function saveEdit(supplierId: string) {
    setSavingEdit(true)
    setRequestFailure(null)
    setActionError('')
    setNotice('')
    try {
      const supplier = await purchasesApi.updateSupplier(supplierId, {
        supplier_name: editForm.supplier_name.trim(),
        phone: editForm.phone.trim() || null,
        gstin: editForm.gstin.trim() || null,
        payment_terms_days: Number(editForm.payment_terms_days),
      })
      setSupplierResult((current) => ({
        key: requestKey,
        suppliers: sortSuppliers(
          (current?.key === requestKey ? current.suppliers : [])
            .map((item) => item.id === supplier.id ? supplier : item),
        ),
      }))
      setEditingSupplierId(null)
      setNotice(label('Supplier details updated.', 'সরবরাহকারীর তথ্য আপডেট হয়েছে।'))
    } catch (requestError: unknown) {
      setActionError(getErrorMessage(requestError))
    } finally {
      setSavingEdit(false)
    }
  }

  return (
    <section className="supplier-page">
      <header className="supplier-page-heading">
        <div>
          <span className="supplier-page-eyebrow">{label('BUSINESS DIRECTORY', 'ব্যবসার ডিরেক্টরি')}</span>
          <h1><Truck size={24} />{label('Supplier Management', 'সরবরাহকারী ব্যবস্থাপনা')}</h1>
          <p>{label('Manage supplier contacts and payment terms for your business.', 'আপনার ব্যবসার সরবরাহকারীর যোগাযোগের তথ্য ও পরিশোধের মেয়াদ পরিচালনা করুন।')}</p>
        </div>
        <button
          type="button"
          className="supplier-primary-button"
          onClick={() => {
            setShowCreateForm(true)
            setEditingSupplierId(null)
            setCreateForm(blankSupplier)
            setActionError('')
            setNotice('')
          }}
        >
          <Plus size={16} />
          {label('Add Supplier', 'সরবরাহকারী যোগ করুন')}
        </button>
      </header>

      {error && !showCreateForm && editingSupplierId === null && (
        <div className="supplier-alert" role="alert">{error}</div>
      )}
      {notice && <div className="supplier-success" role="status">{notice}</div>}

      <div className="supplier-list-card">
        <div className="supplier-list-toolbar">
          <div>
            <h2>{label('Supplier list', 'সরবরাহকারীর তালিকা')} <span>{suppliers.length}</span></h2>
            <p>{label('Edit supplier contact details and payment terms in days.', 'সরবরাহকারীর যোগাযোগের তথ্য ও পরিশোধের মেয়াদ (দিন) সম্পাদনা করুন।')}</p>
          </div>
          <label className="supplier-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder={label('Search suppliers', 'সরবরাহকারী খুঁজুন')}
            />
          </label>
        </div>

        {loading ? (
          <div className="supplier-empty">{label('Loading suppliers…', 'সরবরাহকারী লোড হচ্ছে…')}</div>
        ) : error && suppliers.length === 0 ? (
          <div className="supplier-empty">
            <p>{label('Unable to load suppliers.', 'সরবরাহকারী লোড করা যায়নি।')}</p>
            <button
              type="button"
              className="supplier-secondary-button"
              onClick={() => setRetryKey((current) => current + 1)}
            >
              {label('Retry', 'আবার চেষ্টা করুন')}
            </button>
          </div>
        ) : filteredSuppliers.length === 0 ? (
          <div className="supplier-empty">
            {suppliers.length === 0
              ? label('No suppliers yet. Add a supplier to get started.', 'এখনও কোনো সরবরাহকারী নেই। শুরু করতে সরবরাহকারী যোগ করুন।')
              : label('No suppliers match your search.', 'অনুসন্ধানের সাথে কোনো সরবরাহকারী মেলেনি।')}
          </div>
        ) : (
          <div className="supplier-table-wrap">
            <table className="supplier-table">
              <thead>
                <tr>
                  <th>{label('Supplier', 'সরবরাহকারী')}</th>
                  <th>{label('Phone', 'ফোন')}</th>
                  <th>GSTIN</th>
                  <th>{label('Payment terms (days)', 'পরিশোধের মেয়াদ (দিন)')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredSuppliers.map((supplier) => (
                    <tr key={supplier.id}>
                      <td><strong>{supplier.supplier_name}</strong></td>
                      <td>{supplier.phone || '—'}</td>
                      <td>{supplier.gstin || '—'}</td>
                      <td>{`${supplier.payment_terms_days} ${label('days', 'দিন')}`}</td>
                      <td className="supplier-row-actions">
                        <button
                          type="button"
                          className="supplier-edit-button"
                          aria-label={`${label('Edit supplier', 'সরবরাহকারী সম্পাদনা')}: ${supplier.supplier_name}`}
                          disabled={editingSupplierId !== null}
                          onClick={() => startEditing(supplier)}
                        >
                          <Pencil size={14} />{label('Edit', 'সম্পাদনা')}
                        </button>
                      </td>
                    </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(showCreateForm || editingSupplierId !== null) && (
        <div className="supplier-modal-overlay">
          <section
            className="supplier-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="supplier-modal-title"
          >
            <header className="supplier-modal-heading">
              <div>
                <span className="supplier-page-eyebrow">
                  {label('SUPPLIER DETAILS', 'সরবরাহকারীর তথ্য')}
                </span>
                <h2 id="supplier-modal-title">
                  {showCreateForm
                    ? label('New supplier', 'নতুন সরবরাহকারী')
                    : label('Edit supplier', 'সরবরাহকারী সম্পাদনা')}
                </h2>
                <p>
                  {showCreateForm
                    ? label('Add supplier details for purchase records.', 'ক্রয়ের নথির জন্য সরবরাহকারীর তথ্য যোগ করুন।')
                    : label('Update supplier contacts and payment terms.', 'সরবরাহকারীর যোগাযোগের তথ্য ও পরিশোধের মেয়াদ আপডেট করুন।')}
                </p>
              </div>
              <button
                type="button"
                className="supplier-modal-close"
                aria-label={label('Close dialog', 'ডায়ালগ বন্ধ করুন')}
                disabled={saving || savingEdit}
                onClick={closeSupplierModal}
              >
                <X size={18} />
              </button>
            </header>

            {actionError && <div className="supplier-alert" role="alert">{actionError}</div>}

            {showCreateForm ? (
              <form onSubmit={(event) => void createSupplier(event)}>
                <div className="supplier-create-fields">
                  <label>
                    <span>{label('Supplier name', 'সরবরাহকারীর নাম')} *</span>
                    <input
                      autoFocus
                      required
                      maxLength={200}
                      value={createForm.supplier_name}
                      onChange={(event) => setCreateForm((current) => ({
                        ...current,
                        supplier_name: event.target.value,
                      }))}
                    />
                  </label>
                  <label>
                    <span>{label('Phone', 'ফোন')}</span>
                    <input
                      maxLength={20}
                      value={createForm.phone}
                      onChange={(event) => setCreateForm((current) => ({
                        ...current,
                        phone: event.target.value,
                      }))}
                    />
                  </label>
                  <label>
                    <span>GSTIN</span>
                    <input
                      maxLength={20}
                      value={createForm.gstin}
                      onChange={(event) => setCreateForm((current) => ({
                        ...current,
                        gstin: event.target.value,
                      }))}
                    />
                  </label>
                  <label>
                    <span>{label('Payment terms (days)', 'পরিশোধের মেয়াদ (দিন)')}</span>
                    <input
                      type="number"
                      min="0"
                      max="2147483647"
                      step="1"
                      value={createForm.payment_terms_days}
                      onChange={(event) => setCreateForm((current) => ({
                        ...current,
                        payment_terms_days: event.target.value,
                      }))}
                    />
                  </label>
                </div>
                <div className="supplier-create-actions">
                  <button
                    type="button"
                    className="supplier-secondary-button"
                    disabled={saving}
                    onClick={closeSupplierModal}
                  >
                    {label('Cancel', 'বাতিল')}
                  </button>
                  <button
                    type="submit"
                    className="supplier-primary-button"
                    disabled={
                      saving
                      || !createForm.supplier_name.trim()
                      || !/^\d+$/.test(createForm.payment_terms_days)
                      || Number(createForm.payment_terms_days) > 2147483647
                    }
                  >
                    <Plus size={15} />
                    {saving ? label('Adding…', 'যোগ হচ্ছে…') : label('Save supplier', 'সরবরাহকারী সংরক্ষণ')}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={(event) => {
                event.preventDefault()
                if (editingSupplierId) void saveEdit(editingSupplierId)
              }}>
                <div className="supplier-create-fields">
                  <label>
                    <span>{label('Supplier name', 'সরবরাহকারীর নাম')} *</span>
                    <input
                      autoFocus
                      required
                      maxLength={200}
                      value={editForm.supplier_name}
                      onChange={(event) => setEditForm((current) => ({
                        ...current,
                        supplier_name: event.target.value,
                      }))}
                    />
                  </label>
                  <label>
                    <span>{label('Phone', 'ফোন')}</span>
                    <input
                      maxLength={20}
                      value={editForm.phone}
                      onChange={(event) => setEditForm((current) => ({
                        ...current,
                        phone: event.target.value,
                      }))}
                    />
                  </label>
                  <label>
                    <span>GSTIN</span>
                    <input
                      maxLength={20}
                      value={editForm.gstin}
                      onChange={(event) => setEditForm((current) => ({
                        ...current,
                        gstin: event.target.value,
                      }))}
                    />
                  </label>
                  <label>
                    <span>{label('Payment terms (days)', 'পরিশোধের মেয়াদ (দিন)')}</span>
                    <input
                      type="number"
                      min="0"
                      max="2147483647"
                      step="1"
                      value={editForm.payment_terms_days}
                      onChange={(event) => setEditForm((current) => ({
                        ...current,
                        payment_terms_days: event.target.value,
                      }))}
                    />
                  </label>
                </div>
                <div className="supplier-create-actions">
                  <button
                    type="button"
                    className="supplier-secondary-button"
                    disabled={savingEdit}
                    onClick={closeSupplierModal}
                  >
                    {label('Cancel', 'বাতিল')}
                  </button>
                  <button
                    type="submit"
                    className="supplier-primary-button"
                    disabled={
                      savingEdit
                      || !editForm.supplier_name.trim()
                      || !/^\d+$/.test(editForm.payment_terms_days)
                      || Number(editForm.payment_terms_days) > 2147483647
                    }
                  >
                    <Check size={15} />
                    {savingEdit ? label('Saving…', 'সংরক্ষণ হচ্ছে…') : label('Save changes', 'পরিবর্তন সংরক্ষণ')}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </section>
  )
}
