import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import {
  Check,
  LoaderCircle,
  MapPin,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Save,
  Star,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react'
import { branchApi, type Branch } from '../api/branch'
import {
  warehousesApi,
  type Warehouse,
  type WarehousePayload,
} from '../api/warehouses'
import './WarehouseManagement.css'

interface WarehouseManagementProps {
  bengali?: boolean
  canManage?: boolean
}

interface WarehouseFormState {
  branch_id: string
  warehouse_name: string
  warehouse_code: string
  address: string
  phone: string
}

const emptyForm: WarehouseFormState = {
  branch_id: '',
  warehouse_name: '',
  warehouse_code: '',
  address: '',
  phone: '',
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    return typeof detail === 'string' ? detail : error.message
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default function WarehouseManagement({
  bengali = false,
  canManage = true,
}: WarehouseManagementProps) {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingWarehouse, setEditingWarehouse] = useState<Warehouse | null>(null)
  const [form, setForm] = useState<WarehouseFormState>(emptyForm)
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  const text = (english: string, bangla: string) => bengali ? bangla : english

  const loadData = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true)
    else setLoading(true)
    setError('')

    try {
      const [warehouseResponse, branchResponse] = await Promise.all([
        warehousesApi.getWarehouses(),
        canManage ? branchApi.getBranches() : Promise.resolve({ branches: [] as Branch[] }),
      ])
      setWarehouses(warehouseResponse.warehouses)
      setBranches(branchResponse.branches)
    } catch (loadError) {
      setError(getErrorMessage(loadError))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [canManage])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const openCreateModal = () => {
    if (!canManage) return
    const activeBranches = branches.filter((branch) => branch.is_active)
    const defaultBranch = activeBranches.find((branch) => branch.is_default) ?? activeBranches[0]
    setEditingWarehouse(null)
    setForm({ ...emptyForm, branch_id: defaultBranch?.id ?? '' })
    setFormError('')
    setModalOpen(true)
  }

  const openEditModal = (warehouse: Warehouse) => {
    if (!canManage) return
    setEditingWarehouse(warehouse)
    setForm({
      branch_id: warehouse.branch_id,
      warehouse_name: warehouse.warehouse_name,
      warehouse_code: warehouse.warehouse_code ?? '',
      address: warehouse.address ?? '',
      phone: warehouse.phone ?? '',
    })
    setFormError('')
    setModalOpen(true)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canManage) return
    const warehouseName = form.warehouse_name.trim()
    if (!warehouseName) {
      setFormError(text('Warehouse name is required.', 'গুদামের নাম আবশ্যক।'))
      return
    }
    if (!form.branch_id) {
      setFormError(text('Select a branch.', 'একটি শাখা নির্বাচন করুন।'))
      return
    }

    const payload: WarehousePayload = {
      branch_id: form.branch_id,
      warehouse_name: warehouseName,
      warehouse_code: form.warehouse_code.trim() || null,
      address: form.address.trim() || null,
      phone: form.phone.trim() || null,
    }

    setSubmitting(true)
    setFormError('')
    try {
      if (editingWarehouse) {
        await warehousesApi.updateWarehouse(editingWarehouse.id, payload)
      } else {
        await warehousesApi.createWarehouse(payload)
      }
      setModalOpen(false)
      await loadData(true)
    } catch (submitError) {
      setFormError(getErrorMessage(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  const handleSetDefault = async (warehouse: Warehouse) => {
    if (!canManage || !warehouse.is_active || warehouse.is_default) return
    setUpdatingId(warehouse.id)
    setError('')
    try {
      const response = await warehousesApi.setDefaultWarehouse(warehouse.id)
      setWarehouses((current) => current.map((item) => ({
        ...item,
        is_default: item.id === response.warehouse.id,
      })))
    } catch (updateError) {
      setError(getErrorMessage(updateError))
    } finally {
      setUpdatingId(null)
    }
  }

  const handleToggleStatus = async (warehouse: Warehouse) => {
    if (!canManage) return
    const nextStatus = !warehouse.is_active
    const confirmed = window.confirm(
      nextStatus
        ? text(`Activate ${warehouse.warehouse_name}?`, `“${warehouse.warehouse_name}” সক্রিয় করবেন?`)
        : text(`Deactivate ${warehouse.warehouse_name}?`, `“${warehouse.warehouse_name}” নিষ্ক্রিয় করবেন?`),
    )
    if (!confirmed) return

    setUpdatingId(warehouse.id)
    setError('')
    try {
      await warehousesApi.setWarehouseStatus(warehouse.id, nextStatus)
      await loadData(true)
    } catch (updateError) {
      setError(getErrorMessage(updateError))
    } finally {
      setUpdatingId(null)
    }
  }

  const activeCount = warehouses.filter((warehouse) => warehouse.is_active).length

  return (
    <section className="warehouse-page">
      <header className="warehouse-heading">
        <div className="warehouse-title">
          <span className="warehouse-eyebrow">{text('BUSINESS INVENTORY', 'ব্যবসার ইনভেন্টরি')}</span>
          <h2><WarehouseIcon size={22} />{text('Warehouse Management', 'গুদাম ব্যবস্থাপনা')}</h2>
          <p>{text('Manage warehouse locations and availability by branch.', 'শাখা অনুযায়ী গুদামের অবস্থান ও প্রাপ্যতা পরিচালনা করুন।')}</p>
        </div>
        <div className="warehouse-heading-actions">
          <button
            type="button"
            className="outline-button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            aria-label={text('Refresh warehouses', 'গুদাম রিফ্রেশ করুন')}
            title={text('Refresh', 'রিফ্রেশ')}
          >
            <RefreshCw size={16} className={refreshing ? 'warehouse-spin' : ''} />
          </button>
          {canManage && (
            <button
              type="button"
              className="primary-button"
              onClick={openCreateModal}
              disabled={!branches.some((branch) => branch.is_active)}
            >
              <Plus size={17} />{text('New warehouse', 'নতুন গুদাম')}
            </button>
          )}
        </div>
      </header>

      <div className="warehouse-summary" aria-label={text('Warehouse summary', 'গুদামের সারাংশ')}>
        <article className="warehouse-summary-card warehouse-summary-total">
          <span>{text('Total warehouses', 'মোট গুদাম')}</span>
          <strong>{warehouses.length.toLocaleString('en-IN')}</strong>
        </article>
        <article className="warehouse-summary-card warehouse-summary-active">
          <span>{text('Active', 'সক্রিয়')}</span>
          <strong>{activeCount.toLocaleString('en-IN')}</strong>
        </article>
        {canManage && (
          <article className="warehouse-summary-card warehouse-summary-inactive">
            <span>{text('Inactive', 'নিষ্ক্রিয়')}</span>
            <strong>{(warehouses.length - activeCount).toLocaleString('en-IN')}</strong>
          </article>
        )}
      </div>

      {error && <div className="page-notice warehouse-notice" role="alert">{error}</div>}
      {canManage && branches.every((branch) => !branch.is_active) && !loading && (
        <div className="page-notice warehouse-notice">
          {text('Create or activate a branch before adding a warehouse.', 'গুদাম যোগ করার আগে একটি শাখা তৈরি বা সক্রিয় করুন।')}
        </div>
      )}

      <section className="panel warehouse-table-panel" aria-label={text('Warehouses', 'গুদাম')}>
        <div className="warehouse-table-heading">
          <div>
            <h3>{text('Warehouses', 'গুদাম')}</h3>
            <p>{canManage
              ? text('Default and inactive locations are managed here.', 'ডিফল্ট ও নিষ্ক্রিয় গুদাম এখান থেকে পরিচালনা করুন।')
              : text('Active warehouses available to your role.', 'আপনার ব্যবহারের জন্য সক্রিয় গুদামগুলো।')}</p>
          </div>
        </div>
        {loading ? (
          <div className="warehouse-loading"><LoaderCircle size={20} className="warehouse-spin" />{text('Loading warehouses…', 'গুদাম লোড হচ্ছে…')}</div>
        ) : warehouses.length === 0 ? (
          <div className="warehouse-empty">
            <WarehouseIcon size={24} />
            <strong>{text('No warehouses yet', 'এখনও কোনো গুদাম নেই')}</strong>
            <span>{text('Create a warehouse to track stock by location.', 'অবস্থান অনুযায়ী স্টক রাখতে একটি গুদাম তৈরি করুন।')}</span>
          </div>
        ) : (
          <div className="warehouse-table-scroll">
            <table className="warehouse-table">
              <thead>
                <tr>
                  <th>{text('Warehouse', 'গুদাম')}</th>
                  <th>{text('Branch', 'শাখা')}</th>
                  <th>{text('Code', 'কোড')}</th>
                  <th>{text('Address', 'ঠিকানা')}</th>
                  {canManage && <th>{text('Status', 'অবস্থা')}</th>}
                  <th>{text('Default', 'ডিফল্ট')}</th>
                  {canManage && <th><span className="sr-only">{text('Actions', 'কাজ')}</span></th>}
                </tr>
              </thead>
              <tbody>
                {warehouses.map((warehouse) => (
                  <tr key={warehouse.id}>
                    <td>
                      <div className="warehouse-name-cell">
                        <strong>{warehouse.warehouse_name}</strong>
                        {warehouse.phone && <small>{warehouse.phone}</small>}
                      </div>
                    </td>
                    <td><span className="warehouse-branch"><MapPin size={14} />{warehouse.branch_name}</span></td>
                    <td>{warehouse.warehouse_code || '—'}</td>
                    <td className="warehouse-address-cell">{warehouse.address || '—'}</td>
                    {canManage && <td><span className={`warehouse-status ${warehouse.is_active ? 'is-active' : 'is-inactive'}`}>{warehouse.is_active ? text('Active', 'সক্রিয়') : text('Inactive', 'নিষ্ক্রিয়')}</span></td>}
                    <td>
                      {warehouse.is_default ? (
                        <span className="warehouse-default"><Check size={14} />{text('Default', 'ডিফল্ট')}</span>
                      ) : canManage ? (
                        <button
                          type="button"
                          className="warehouse-action warehouse-default-action"
                          onClick={() => void handleSetDefault(warehouse)}
                          disabled={!warehouse.is_active || updatingId === warehouse.id}
                          title={text('Set as default', 'ডিফল্ট হিসেবে সেট করুন')}
                          aria-label={text(`Set ${warehouse.warehouse_name} as default`, `${warehouse.warehouse_name} ডিফল্ট করুন`)}
                        ><Star size={15} /></button>
                      ) : '—'}
                    </td>
                    {canManage && <td>
                      <div className="warehouse-row-actions">
                        <button
                          type="button"
                          className="warehouse-action"
                          onClick={() => openEditModal(warehouse)}
                          title={text('Edit warehouse', 'গুদাম সম্পাদনা করুন')}
                          aria-label={text(`Edit ${warehouse.warehouse_name}`, `${warehouse.warehouse_name} সম্পাদনা করুন`)}
                        ><Pencil size={15} /></button>
                        <button
                          type="button"
                          className={`warehouse-action ${warehouse.is_active ? 'deactivate-action' : 'activate-action'}`}
                          onClick={() => void handleToggleStatus(warehouse)}
                          disabled={updatingId === warehouse.id}
                          title={warehouse.is_active ? text('Deactivate', 'নিষ্ক্রিয় করুন') : text('Activate', 'সক্রিয় করুন')}
                          aria-label={warehouse.is_active ? text(`Deactivate ${warehouse.warehouse_name}`, `${warehouse.warehouse_name} নিষ্ক্রিয় করুন`) : text(`Activate ${warehouse.warehouse_name}`, `${warehouse.warehouse_name} সক্রিয় করুন`)}
                        >{updatingId === warehouse.id ? <LoaderCircle size={15} className="warehouse-spin" /> : <Power size={15} />}</button>
                      </div>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canManage && modalOpen && (
        <div
          className="warehouse-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submitting) setModalOpen(false)
          }}
        >
          <section className="warehouse-modal" role="dialog" aria-modal="true" aria-labelledby="warehouse-modal-title">
            <header className="warehouse-modal-header">
              <div>
                <span className="warehouse-eyebrow">{text('WAREHOUSE DETAILS', 'গুদামের তথ্য')}</span>
                <h3 id="warehouse-modal-title">{editingWarehouse ? text('Edit warehouse', 'গুদাম সম্পাদনা') : text('Create warehouse', 'গুদাম তৈরি')}</h3>
              </div>
              <button type="button" className="warehouse-action" onClick={() => setModalOpen(false)} disabled={submitting} aria-label={text('Close', 'বন্ধ করুন')}><X size={17} /></button>
            </header>
            <form className="warehouse-form" onSubmit={(event) => void handleSubmit(event)}>
              <label>
                <span>{text('Branch', 'শাখা')} *</span>
                <select
                  required
                  value={form.branch_id}
                  onChange={(event) => setForm((current) => ({ ...current, branch_id: event.target.value }))}
                >
                  <option value="">{text('Select branch', 'শাখা নির্বাচন করুন')}</option>
                  {branches
                    .filter((branch) => branch.is_active || branch.id === form.branch_id)
                    .map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.branch_name}
                        {branch.is_default ? ` (${text('Default', 'ডিফল্ট')})` : ''}
                        {!branch.is_active ? ` (${text('Inactive', 'নিষ্ক্রিয়')})` : ''}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                <span>{text('Warehouse name', 'গুদামের নাম')} *</span>
                <input
                  autoFocus
                  required
                  maxLength={150}
                  value={form.warehouse_name}
                  onChange={(event) => setForm((current) => ({ ...current, warehouse_name: event.target.value }))}
                  placeholder={text('e.g. Main Warehouse', 'যেমন: প্রধান গুদাম')}
                />
              </label>
              <div className="warehouse-form-grid">
                <label>
                  <span>{text('Code', 'কোড')}</span>
                  <input
                    maxLength={50}
                    value={form.warehouse_code}
                    onChange={(event) => setForm((current) => ({ ...current, warehouse_code: event.target.value }))}
                    placeholder={text('Optional code', 'ঐচ্ছিক কোড')}
                  />
                </label>
                <label>
                  <span>{text('Phone', 'ফোন')}</span>
                  <input
                    maxLength={20}
                    value={form.phone}
                    onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
                    placeholder={text('Optional phone', 'ঐচ্ছিক ফোন')}
                  />
                </label>
              </div>
              <label>
                <span>{text('Address', 'ঠিকানা')}</span>
                <textarea
                  rows={3}
                  value={form.address}
                  onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
                  placeholder={text('Optional address', 'ঐচ্ছিক ঠিকানা')}
                />
              </label>
              {formError && <p className="warehouse-form-error" role="alert">{formError}</p>}
              <footer className="warehouse-form-actions">
                <button type="button" className="outline-button" onClick={() => setModalOpen(false)} disabled={submitting}>{text('Cancel', 'বাতিল')}</button>
                <button type="submit" className="primary-button" disabled={submitting || !branches.some((branch) => branch.is_active)}>
                  {submitting ? <LoaderCircle size={16} className="warehouse-spin" /> : <Save size={16} />}
                  {editingWarehouse ? text('Save changes', 'পরিবর্তন সংরক্ষণ') : text('Create warehouse', 'গুদাম তৈরি')}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}
