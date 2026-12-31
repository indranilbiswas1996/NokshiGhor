import { useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Edit2,
  FileText,
  Save,
  Search,
  Users,
  X,
} from 'lucide-react'
import { customersApi } from '../api/customers'
import type {
  CustomerBill,
  CustomerDirectoryItem,
} from '../types/customers'
import SaleDetails from './SaleDetails'
import './CustomersManagement.css'

interface CustomersManagementProps {
  businessId: string
  branchId: string | null
  canViewFinancials: boolean
  canViewSales: boolean
  canManageSales: boolean
  canEditCustomers: boolean
  bengali: boolean
}

const CUSTOMER_PAGE_SIZE = 100
const BILL_PAGE_SIZE = 50

function formatMoney(value: number | undefined): string {
  return `₹ ${Number(value ?? 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function formatDate(value: string, bengali: boolean): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(bengali ? 'bn-BD' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
}

function formatDateTime(value: string | null | undefined, fallbackDate: string, bengali: boolean): string {
  const date = new Date(value || fallbackDate)
  if (Number.isNaN(date.getTime())) return fallbackDate

  const formattedDate = date.toLocaleDateString(bengali ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  const formattedTime = date.toLocaleTimeString(bengali ? 'bn-BD' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  return `${formattedDate}, ${formattedTime}`
}

function formatCustomerDuration(value: string, bengali: boolean): string {
  const startDate = new Date(`${value.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(startDate.getTime())) return '—'

  const now = new Date()
  let endYear = now.getUTCFullYear()
  let endMonth = now.getUTCMonth()
  let endDay = now.getUTCDate()
  const startYear = startDate.getUTCFullYear()
  const startMonth = startDate.getUTCMonth()
  const startDay = startDate.getUTCDate()

  if (endDay < startDay) {
    endMonth -= 1
    if (endMonth < 0) {
      endMonth = 11
      endYear -= 1
    }
    endDay += new Date(Date.UTC(endYear, endMonth + 1, 0)).getUTCDate()
  }

  let months = endMonth - startMonth
  if (months < 0) {
    months += 12
    endYear -= 1
  }

  const years = Math.max(0, endYear - startYear)
  const days = Math.max(0, endDay - startDay)
  if (bengali) return `${years} বছর ${months} মাস ${days} দিন`
  return `${years}y ${months}m ${days}d`
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return fallback
}

export default function CustomersManagement({
  businessId,
  branchId,
  canViewFinancials,
  canViewSales,
  canManageSales,
  canEditCustomers,
  bengali,
}: CustomersManagementProps) {
  const [customers, setCustomers] = useState<CustomerDirectoryItem[]>([])
  const [totalCustomers, setTotalCustomers] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerDirectoryItem | null>(null)
  const [customerBills, setCustomerBills] = useState<CustomerBill[]>([])
  const [billCount, setBillCount] = useState(0)
  const [billOffset, setBillOffset] = useState(0)
  const [billsLoading, setBillsLoading] = useState(false)
  const [billsError, setBillsError] = useState('')
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null)
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null)
  const [customerNameDraft, setCustomerNameDraft] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    let ignore = false
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setError('')

      try {
        const response = await customersApi.getDirectory({
          branch_id: branchId ?? undefined,
          search: search.trim() || undefined,
          limit: CUSTOMER_PAGE_SIZE,
          offset,
        })
        if (!ignore) {
          setCustomers(response.items)
          setTotalCustomers(response.total_count)
        }
      } catch (loadError) {
        if (!ignore) {
          setError(getErrorMessage(loadError, 'Unable to load customers. Please try again.'))
          console.error('Customer directory loading failed:', loadError)
        }
      } finally {
        if (!ignore) setLoading(false)
      }
    }, 200)

    return () => {
      ignore = true
      window.clearTimeout(timer)
    }
  }, [businessId, branchId, search, offset, refreshKey])

  useEffect(() => {
    if (!selectedCustomer || !canViewSales) {
      setCustomerBills([])
      setBillCount(0)
      setBillsLoading(false)
      return
    }
    let ignore = false

    const loadBills = async () => {
      setBillsLoading(true)
      setBillsError('')
      try {
        const response = await customersApi.getCustomerBills({
          customerId: selectedCustomer.id,
          branch_id: branchId ?? undefined,
          limit: BILL_PAGE_SIZE,
          offset: billOffset,
        })
        if (!ignore) {
          setCustomerBills(response.items)
          setBillCount(response.total_count)
        }
      } catch (loadError) {
        if (!ignore) {
          setBillsError(getErrorMessage(loadError, 'Unable to load customer bills. Please try again.'))
          console.error('Customer bill history loading failed:', loadError)
        }
      } finally {
        if (!ignore) setBillsLoading(false)
      }
    }

    loadBills()
    return () => {
      ignore = true
    }
  }, [selectedCustomer?.id, branchId, billOffset, businessId, canViewSales])

  const openCustomer = (customer: CustomerDirectoryItem) => {
    setSelectedCustomer(customer)
    setBillOffset(0)
    setSelectedSaleId(null)
    setBillsError('')
    setEditingCustomerId(null)
  }

  const startEditing = (customer: CustomerDirectoryItem) => {
    setEditingCustomerId(customer.id)
    setCustomerNameDraft(customer.customer_name)
    setSaveError('')
  }

  const cancelEditing = () => {
    setEditingCustomerId(null)
    setCustomerNameDraft('')
    setSaveError('')
  }

  const saveCustomerName = async (customer: CustomerDirectoryItem) => {
    const nextName = customerNameDraft.trim()
    if (!nextName || nextName.length > 200) {
      setSaveError(bengali ? 'নাম ১ থেকে ২০০ অক্ষরের মধ্যে দিন।' : 'Enter a name between 1 and 200 characters.')
      return
    }

    setSavingName(true)
    setSaveError('')
    try {
      const updated = await customersApi.updateName(customer.id, nextName)
      setCustomers((current) => current.map((item) => (
        item.id === customer.id ? { ...item, customer_name: updated.customer_name } : item
      )))
      setSelectedCustomer((current) => (
        current?.id === customer.id
          ? { ...current, customer_name: updated.customer_name }
          : current
      ))
      setEditingCustomerId(null)
      setCustomerNameDraft('')
      setRefreshKey((current) => current + 1)
    } catch (updateError) {
      setSaveError(getErrorMessage(updateError, 'Unable to update customer name. Please try again.'))
      console.error('Customer name update failed:', updateError)
    } finally {
      setSavingName(false)
    }
  }

  const customerNameEditor = (customer: CustomerDirectoryItem) => editingCustomerId === customer.id ? (
    <div className="customer-name-editor" onClick={(event) => event.stopPropagation()}>
      <input
        autoFocus
        maxLength={200}
        value={customerNameDraft}
        onChange={(event) => setCustomerNameDraft(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Enter') void saveCustomerName(customer)
          if (event.key === 'Escape') cancelEditing()
        }}
        aria-label={bengali ? 'গ্রাহকের নাম' : 'Customer name'}
      />
      <button
        type="button"
        onClick={() => void saveCustomerName(customer)}
        disabled={savingName}
        aria-label={bengali ? 'নাম সংরক্ষণ' : 'Save name'}
      >
        <Save size={15} />
      </button>
      <button
        type="button"
        onClick={cancelEditing}
        disabled={savingName}
        aria-label={bengali ? 'বাতিল' : 'Cancel'}
      >
        <X size={15} />
      </button>
    </div>
  ) : (
    <span className="customer-name">{customer.customer_name}</span>
  )

  if (selectedSaleId && selectedCustomer && canViewSales) {
    return (
      <SaleDetails
        saleId={selectedSaleId}
        branchId={branchId}
        canViewProfit={canViewFinancials}
        canManageSales={canManageSales}
        onBack={() => setSelectedSaleId(null)}
      />
    )
  }

  if (selectedCustomer) {
    return (
      <section className="customers-page">
        <button
          type="button"
          className="customers-back-button"
          onClick={() => {
            setSelectedCustomer(null)
            setSelectedSaleId(null)
            setBillOffset(0)
          }}
        >
          <ArrowLeft size={16} />
          {bengali ? 'গ্রাহকদের তালিকায় ফিরুন' : 'Back to Customers'}
        </button>

        <div className={`customer-profile-card${canViewFinancials ? ' with-financials' : ''}`}>
          <div className="customer-profile-heading">
            <div className="customer-avatar">
              {selectedCustomer.customer_name.trim().charAt(0).toUpperCase() || 'C'}
            </div>
            <div className="customer-profile-name">
              {customerNameEditor(selectedCustomer)}
              <span>{selectedCustomer.phone || (bengali ? 'মোবাইল নেই' : 'No mobile number')}</span>
              <small>
                {bengali ? 'গ্রাহক হয়েছে' : 'Customer since'} {formatDate(selectedCustomer.customer_since, bengali)}
                {' · '}
                {formatCustomerDuration(selectedCustomer.customer_since, bengali)}
              </small>
            </div>
            {canEditCustomers && !selectedCustomer.is_walk_in && editingCustomerId !== selectedCustomer.id && (
              <button
                type="button"
                className="customer-edit-button"
                onClick={() => startEditing(selectedCustomer)}
              >
                <Edit2 size={14} /> {bengali ? 'নাম সম্পাদনা' : 'Edit name'}
              </button>
            )}
          </div>
          {saveError && editingCustomerId === selectedCustomer.id && (
            <p className="customer-inline-error" role="alert">{saveError}</p>
          )}
          {canViewFinancials && (
            <div className="customer-financial-cards">
              <article>
                <span>{bengali ? 'মোট কেনাকাটা' : 'Total purchased'}</span>
                <strong>{formatMoney(selectedCustomer.total_purchased_amount)}</strong>
              </article>
              <article>
                <span>{bengali ? 'মোট লাভ' : 'Total profit'}</span>
                <strong className="customer-profit-value">
                  {formatMoney(selectedCustomer.total_profit)}
                </strong>
              </article>
              <article>
                <span>{bengali ? 'বিলের সংখ্যা' : 'Bills'}</span>
                <strong>{selectedCustomer.bill_count.toLocaleString('en-IN')}</strong>
              </article>
            </div>
          )}
        </div>

        <section className="customer-bills-panel">
          <div className="customer-bills-heading">
            <div>
              <h2>{bengali ? 'গ্রাহকের বিল' : 'Customer Bills'}</h2>
              <p>
                {bengali
                  ? `মোট বিল: ${billCount.toLocaleString('en-IN')}`
                  : `${billCount.toLocaleString('en-IN')} invoices`}
              </p>
            </div>
            <FileText size={20} />
          </div>
          {!canViewSales ? (
            <p className="customer-page-message">
              {bengali ? 'বিক্রয়ের ইতিহাস দেখার অনুমতি নেই।' : 'You do not have permission to view sales history.'}
            </p>
          ) : billsError ? (
            <p className="customer-page-message error" role="alert">{billsError}</p>
          ) : billsLoading ? (
            <p className="customer-page-message">{bengali ? 'লোড হচ্ছে...' : 'Loading customer bills...'}</p>
          ) : customerBills.length === 0 ? (
            <p className="customer-page-message">{bengali ? 'এই গ্রাহকের কোনো বিল নেই।' : 'No bills found for this customer.'}</p>
          ) : (
            <>
              <div className="customer-table-scroll">
                <table className="customers-table customer-bills-table">
                  <thead>
                    <tr>
                      <th>{bengali ? 'ইনভয়েস' : 'INVOICE'}</th>
                      {selectedCustomer.is_walk_in && <th>{bengali ? 'নাম' : 'NAME'}</th>}
                      <th>{bengali ? 'তারিখ' : 'DATE'}</th>
                      <th>{bengali ? 'অবস্থা' : 'STATUS'}</th>
                      <th>{bengali ? 'পেমেন্ট' : 'PAYMENT'}</th>
                      <th className="customer-amount-column">{bengali ? 'পরিমাণ' : 'AMOUNT'}</th>
                      {canViewFinancials && <th className="customer-amount-column">{bengali ? 'লাভ' : 'PROFIT'}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {customerBills.map((bill) => (
                      <tr
                        key={bill.id}
                        className="customer-bill-row"
                        onClick={() => setSelectedSaleId(bill.id)}
                        tabIndex={0}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            setSelectedSaleId(bill.id)
                          }
                        }}
                        aria-label={`${bengali ? 'বিল দেখুন' : 'View invoice'} ${bill.sale_number}`}
                      >
                        <td className="customer-invoice-number">{bill.sale_number}</td>
                        {selectedCustomer.is_walk_in && (
                          <td data-label={bengali ? 'নাম' : 'Name'}>{bill.customer_name}</td>
                        )}
                        <td>{formatDateTime(bill.created_at, bill.sale_date, bengali)}</td>
                        <td><span className={`customer-status ${bill.sale_status}`}>{bill.sale_status}</span></td>
                        <td>{bill.payment_status}</td>
                        <td className="customer-amount-column">{formatMoney(bill.total_amount)}</td>
                        {canViewFinancials && (
                          <td className={`customer-amount-column ${Number(bill.gross_profit ?? 0) < 0 ? 'customer-loss-value' : 'customer-profit-value'}`}>
                            {bill.gross_profit == null ? '—' : formatMoney(bill.gross_profit)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="customer-pagination">
                <span>
                  {billOffset + 1}–{Math.min(billOffset + BILL_PAGE_SIZE, billCount)} / {billCount}
                </span>
                <div>
                  <button
                    type="button"
                    onClick={() => setBillOffset((current) => Math.max(0, current - BILL_PAGE_SIZE))}
                    disabled={billOffset === 0}
                    aria-label={bengali ? 'আগের বিল' : 'Previous bills'}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillOffset((current) => current + BILL_PAGE_SIZE)}
                    disabled={billOffset + BILL_PAGE_SIZE >= billCount}
                    aria-label={bengali ? 'পরের বিল' : 'Next bills'}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </section>
    )
  }

  return (
    <section className="customers-page">
      <header className="customers-page-header">
        <div>
          <span className="customers-eyebrow">{bengali ? 'ব্যবসার ডিরেক্টরি' : 'BUSINESS DIRECTORY'}</span>
          <h1><Users size={22} />{bengali ? 'গ্রাহক' : 'Customers'}</h1>
          <p>
            {bengali
              ? `${totalCustomers.toLocaleString('en-IN')} জন নিবন্ধিত গ্রাহক`
              : `${totalCustomers.toLocaleString('en-IN')} registered customers`}
          </p>
        </div>
        <div className="customers-page-icon"><FileText size={23} /></div>
      </header>

      <section className="customer-directory-panel">
        <div className="customer-directory-toolbar">
          <div>
            <h2>{bengali ? 'গ্রাহক তালিকা' : 'Customer Directory'}</h2>
            <p>{bengali ? 'গ্রাহকের নাম, মোবাইল ও কেনাকাটার ইতিহাস' : 'Customer profiles and purchase history'}</p>
          </div>
          <label className="customer-search">
            <Search size={17} />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setOffset(0)
              }}
              placeholder={bengali ? 'নাম বা মোবাইল খুঁজুন' : 'Search name or mobile'}
            />
          </label>
        </div>

        {error ? (
          <p className="customer-page-message error" role="alert">{error}</p>
        ) : loading ? (
          <p className="customer-page-message">{bengali ? 'লোড হচ্ছে...' : 'Loading customers...'}</p>
        ) : customers.length === 0 ? (
          <p className="customer-page-message">{bengali ? 'কোনো গ্রাহক পাওয়া যায়নি।' : 'No customers found.'}</p>
        ) : (
          <>
            <div className="customer-table-scroll">
              <table className="customers-table">
                <thead>
                  <tr>
                    <th>{bengali ? 'গ্রাহক' : 'CUSTOMER'}</th>
                    <th>{bengali ? 'মোবাইল' : 'MOBILE'}</th>
                    <th>{bengali ? 'এন্ট্রি তারিখ' : 'ENTRY DATE'}</th>
                    <th>{bengali ? 'গ্রাহক সময়কাল' : 'CUSTOMER FOR'}</th>
                    <th>{bengali ? 'বিল' : 'BILLS'}</th>
                    {canViewFinancials && (
                      <>
                        <th className="customer-amount-column">{bengali ? 'মোট কেনাকাটা' : 'TOTAL PURCHASED'}</th>
                        <th className="customer-amount-column">{bengali ? 'মোট লাভ' : 'TOTAL PROFIT'}</th>
                      </>
                    )}
                    {canEditCustomers && <th>{bengali ? 'কাজ' : 'ACTIONS'}</th>}
                  </tr>
                </thead>
                <tbody>
                  {customers.map((customer) => (
                    <tr
                      key={customer.id}
                      className={`customer-directory-row${customer.is_walk_in ? ' walk-in-directory-row' : ''}`}
                      onClick={() => openCustomer(customer)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          openCustomer(customer)
                        }
                      }}
                      tabIndex={0}
                    >
                      <td>
                        <span className="customer-table-avatar">
                          {customer.customer_name.trim().charAt(0).toUpperCase() || 'C'}
                        </span>
                        {editingCustomerId === customer.id ? (
                          <div className="customer-name-inline">
                            {customerNameEditor(customer)}
                            {saveError && <small className="customer-inline-error">{saveError}</small>}
                          </div>
                        ) : (
                          <div className="customer-name-inline">
                            <strong>{customer.customer_name}</strong>
                            <span>{bengali ? 'গ্রাহক প্রোফাইল দেখুন' : 'View customer profile'}</span>
                          </div>
                        )}
                      </td>
                      <td className="customer-mobile">{customer.phone || '—'}</td>
                      <td>{formatDate(customer.customer_since, bengali)}</td>
                      <td className="customer-duration">{formatCustomerDuration(customer.customer_since, bengali)}</td>
                      <td>{customer.bill_count.toLocaleString('en-IN')}</td>
                      {canViewFinancials && (
                        <>
                          <td className="customer-amount-column">{formatMoney(customer.total_purchased_amount)}</td>
                          <td className={`customer-amount-column ${Number(customer.total_profit ?? 0) < 0 ? 'customer-loss-value' : 'customer-profit-value'}`}>
                            {formatMoney(customer.total_profit)}
                          </td>
                        </>
                      )}
                      {canEditCustomers && (
                        <td>
                          {!customer.is_walk_in && editingCustomerId !== customer.id && (
                            <button
                              type="button"
                              className="customer-edit-button"
                              onClick={(event) => {
                                event.stopPropagation()
                                startEditing(customer)
                              }}
                              aria-label={`${bengali ? 'নাম সম্পাদনা' : 'Edit name'} ${customer.customer_name}`}
                            >
                              <Edit2 size={14} /> {bengali ? 'নাম সম্পাদনা' : 'Edit name'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="customer-pagination">
              <span>
                {offset + 1}–{Math.min(offset + CUSTOMER_PAGE_SIZE, totalCustomers)} / {totalCustomers}
              </span>
              <div>
                <button
                  type="button"
                  onClick={() => setOffset((current) => Math.max(0, current - CUSTOMER_PAGE_SIZE))}
                  disabled={offset === 0}
                  aria-label={bengali ? 'আগের পৃষ্ঠা' : 'Previous page'}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setOffset((current) => current + CUSTOMER_PAGE_SIZE)}
                  disabled={offset + CUSTOMER_PAGE_SIZE >= totalCustomers}
                  aria-label={bengali ? 'পরের পৃষ্ঠা' : 'Next page'}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </section>
  )
}
