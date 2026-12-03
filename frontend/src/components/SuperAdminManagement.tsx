import { useCallback, useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import {
  Building2,
  CheckCircle2,
  LoaderCircle,
  Plus,
  RefreshCw,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react'
import {
  superAdminApi,
  type BusinessOwnerCreateRequest,
  type BusinessType,
  type ManagedBusinessType,
  type ManagedBusiness,
  type OwnerEmailLookupResponse,
} from '../api/superAdmin'
import './SuperAdminManagement.css'

interface SuperAdminManagementProps {
  onClose: () => void
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default function SuperAdminManagement({ onClose }: SuperAdminManagementProps) {
  const [businesses, setBusinesses] = useState<ManagedBusiness[]>([])
  const [businessTypes, setBusinessTypes] = useState<BusinessType[]>([])
  const [allBusinessTypes, setAllBusinessTypes] = useState<ManagedBusinessType[]>([])
  const [businessName, setBusinessName] = useState('')
  const [businessType, setBusinessType] = useState('')
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [ownerBusinessId, setOwnerBusinessId] = useState<string | null>(null)
  const [ownerForm, setOwnerForm] = useState<BusinessOwnerCreateRequest>({
    full_name: '',
    email: '',
    phone: '',
    password: '',
  })
  const [ownerSubmitting, setOwnerSubmitting] = useState(false)
  const [ownerEmailLookup, setOwnerEmailLookup] = useState<OwnerEmailLookupResponse | null>(null)
  const [ownerEmailChecking, setOwnerEmailChecking] = useState(false)
  const [ownerEmailLookupError, setOwnerEmailLookupError] = useState('')
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadBusinesses = useCallback(async () => {
    setError('')
    try {
      const [businessResponse, businessTypeResponse, allBusinessTypeResponse] = await Promise.all([
        superAdminApi.getBusinesses(),
        superAdminApi.getBusinessTypes(),
        superAdminApi.getManagedBusinessTypes(),
      ])
      setBusinesses(businessResponse.businesses)
      setBusinessTypes(businessTypeResponse.business_types)
      setAllBusinessTypes(allBusinessTypeResponse.business_types)
      setBusinessType((current) =>
        businessTypeResponse.business_types.some((type) => type.code === current)
          ? current
          : businessTypeResponse.business_types.find((type) => type.code === 'both')?.code
            ?? businessTypeResponse.business_types[0]?.code
            ?? ''
      )
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBusinesses()
  }, [loadBusinesses])

  useEffect(() => {
    if (!ownerBusinessId) {
      setOwnerEmailLookup(null)
      setOwnerEmailLookupError('')
      return
    }

    const email = ownerForm.email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setOwnerEmailLookup(null)
      setOwnerEmailLookupError('')
      setOwnerEmailChecking(false)
      return
    }

    let active = true
    setOwnerEmailChecking(true)
    setOwnerEmailLookupError('')
    const timeout = window.setTimeout(async () => {
      try {
        const result = await superAdminApi.lookupOwnerEmail(email)
        if (active) setOwnerEmailLookup(result)
      } catch (err) {
        if (active) setOwnerEmailLookupError(getErrorMessage(err))
      } finally {
        if (active) setOwnerEmailChecking(false)
      }
    }, 400)

    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [ownerBusinessId, ownerForm.email])

  const handleCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!businessName.trim()) {
      setError('Business name is required.')
      return
    }
    if (!businessType) {
      setError('Select a business type.')
      return
    }

    setCreating(true)
    setError('')
    setNotice('')
    try {
      const created = await superAdminApi.createBusiness({
        business_name: businessName.trim(),
        business_type: businessType,
      })
      setBusinesses((current) =>
        [...current, created].sort((a, b) => a.business_name.localeCompare(b.business_name))
      )
      setBusinessName('')
      setNotice(`${created.business_name} created. Use Create Owner to assign its Owner account.`)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setCreating(false)
    }
  }

  const handleCreateOwner = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const business = businesses.find((item) => item.id === ownerBusinessId)
    if (!business) return

    const existingActiveUser =
      ownerEmailLookup?.exists === true && ownerEmailLookup.is_active
    if (ownerEmailLookup?.exists && !ownerEmailLookup.is_active) {
      setError('This email belongs to an inactive account and cannot be added.')
      return
    }
    if (!existingActiveUser && !ownerForm.full_name?.trim()) {
      setError('Full name is required for a new account.')
      return
    }
    if (!existingActiveUser && !ownerForm.password) {
      setError('Password is required for a new account.')
      return
    }

    setOwnerSubmitting(true)
    setError('')
    setNotice('')
    try {
      const owner = await superAdminApi.createBusinessOwner(business.id, existingActiveUser ? {
        email: ownerForm.email.trim().toLowerCase(),
        full_name: '',
        phone: null,
        password: null,
      } : {
        full_name: ownerForm.full_name?.trim() || '',
        email: ownerForm.email.trim().toLowerCase(),
        phone: ownerForm.phone?.trim() || null,
        password: ownerForm.password || null,
      })
      setNotice(
        `${owner.full_name} was added as Owner for ${business.business_name}.`
      )
      setOwnerBusinessId(null)
      setOwnerForm({ full_name: '', email: '', phone: '', password: '' })
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setOwnerSubmitting(false)
    }
  }

  const handleStatusChange = async (business: ManagedBusiness) => {
    const nextStatus = business.status === 'active' ? 'inactive' : 'active'
    const confirmed = window.confirm(
      `${nextStatus === 'inactive' ? 'Deactivate' : 'Activate'} ${business.business_name}?`
    )
    if (!confirmed) return

    setUpdatingId(business.id)
    setError('')
    setNotice('')
    try {
      const updated = await superAdminApi.setBusinessStatus(business.id, nextStatus)
      setBusinesses((current) =>
        current.map((item) => item.id === updated.id ? updated : item)
      )
      setNotice(`${updated.business_name} is now ${updated.status}.`)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setUpdatingId(null)
    }
  }

  return (
    <main className="super-admin-page">
      <header className="super-admin-heading">
        <div>
          <span>PLATFORM ADMINISTRATION</span>
          <h1><Building2 size={23} /> Business Management</h1>
          <p>Create businesses and manage their availability.</p>
        </div>
        <button type="button" className="outline-button" onClick={onClose}>
          Back
        </button>
      </header>

      {error && <div className="super-admin-alert error" role="alert">{error}</div>}
      {notice && <div className="super-admin-alert" role="status">{notice}</div>}

      <form className="super-admin-create" onSubmit={(event) => void handleCreate(event)}>
        <label>
          Business name
          <input
            value={businessName}
            onChange={(event) => setBusinessName(event.target.value)}
            maxLength={200}
            required
          />
        </label>
        <label>
          Business type
          <select
            value={businessType}
            onChange={(event) => setBusinessType(event.target.value)}
            required
            disabled={businessTypes.length === 0}
          >
            <option value="" disabled>Select a business type</option>
            {businessTypes.map((type) => (
              <option key={type.code} value={type.code}>{type.name}</option>
            ))}
          </select>
          {businessTypes.length === 0 && !loading && !error && (
            <small>No active business types are configured.</small>
          )}
        </label>
        <button
          type="submit"
          className="primary-button"
          disabled={creating || businessTypes.length === 0 || !businessType}
        >
          {creating ? <LoaderCircle size={16} className="super-admin-spin" /> : <Plus size={16} />}
          {creating ? 'Creating...' : 'Create Business'}
        </button>
      </form>

      {ownerBusinessId && businesses.some((business) => business.id === ownerBusinessId) && (
        <form className="super-admin-owner-form" onSubmit={(event) => void handleCreateOwner(event)}>
          <div className="super-admin-owner-heading">
            <div>
              <h2>Create Owner</h2>
              <p>
                Assign a separate Owner account to{' '}
                {businesses.find((business) => business.id === ownerBusinessId)?.business_name}.
              </p>
            </div>
            <button
              type="button"
              className="outline-button"
              onClick={() => {
                setOwnerBusinessId(null)
                setOwnerEmailLookup(null)
                setOwnerEmailLookupError('')
              }}
              disabled={ownerSubmitting}
            >
              <X size={15} /> Cancel
            </button>
          </div>
          <label>
            Email
            <input
              type="email"
              value={ownerForm.email}
              onChange={(event) => {
                setOwnerEmailLookup(null)
                setOwnerEmailLookupError('')
                setOwnerForm({ ...ownerForm, email: event.target.value })
              }}
              maxLength={255}
              required
            />
          </label>

          {ownerEmailChecking && (
            <p className="super-admin-owner-hint">Checking email...</p>
          )}

          {ownerEmailLookup?.exists && ownerEmailLookup.is_active && (
            <p className="super-admin-owner-hint">
              Existing active account found. Name, phone, and password are not needed.
            </p>
          )}

          {ownerEmailLookup?.exists && !ownerEmailLookup.is_active && (
            <p className="super-admin-owner-hint">
              This email belongs to an inactive account and cannot be added.
            </p>
          )}

          {ownerEmailLookupError && (
            <p className="super-admin-owner-hint">{ownerEmailLookupError}</p>
          )}

          {!ownerEmailLookup?.exists && (
            <>
              <label>
                Full name
                <input
                  value={ownerForm.full_name}
                  onChange={(event) => setOwnerForm({ ...ownerForm, full_name: event.target.value })}
                  maxLength={150}
                  required
                />
              </label>
              <label>
                Phone
                <input
                  type="tel"
                  value={ownerForm.phone ?? ''}
                  onChange={(event) => setOwnerForm({ ...ownerForm, phone: event.target.value })}
                  maxLength={30}
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  value={ownerForm.password ?? ''}
                  onChange={(event) => setOwnerForm({ ...ownerForm, password: event.target.value })}
                  minLength={8}
                  maxLength={128}
                  required
                />
              </label>
              <p className="super-admin-owner-hint">
                A new account requires a name and password.
              </p>
            </>
          )}
          <button
            type="submit"
            className="primary-button"
            disabled={
              ownerSubmitting ||
              ownerEmailChecking ||
              (ownerEmailLookup?.exists === true && !ownerEmailLookup.is_active)
            }
          >
            {ownerSubmitting
              ? <LoaderCircle size={16} className="super-admin-spin" />
              : <UserPlus size={16} />}
            {ownerSubmitting ? 'Creating Owner...' : 'Create Owner'}
          </button>
        </form>
      )}

      <section className="super-admin-businesses">
        <div className="super-admin-list-heading">
          <div>
            <h2>Businesses</h2>
            <span>{businesses.length} total</span>
          </div>
          <button
            type="button"
            className="outline-button"
            onClick={() => {
              setLoading(true)
              void loadBusinesses()
            }}
            disabled={loading}
            aria-label="Refresh businesses"
            title="Refresh businesses"
          >
            <RefreshCw size={16} className={loading ? 'super-admin-spin' : ''} />
          </button>
        </div>

        {loading ? (
          <p className="super-admin-empty">Loading businesses...</p>
        ) : businesses.length === 0 ? (
          <p className="super-admin-empty">No businesses have been created yet.</p>
        ) : (
          <div className="super-admin-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {businesses.map((business) => (
                  <tr key={business.id}>
                    <td>{business.business_name}</td>
                    <td>
                      {allBusinessTypes.find((type) => type.code === business.business_type)?.name
                        ?? business.business_type}
                    </td>
                    <td>
                      <span className={`super-admin-status ${business.status}`}>
                        {business.status}
                      </span>
                    </td>
                    <td>
                      <div className="super-admin-actions">
                        <button
                          type="button"
                          className="super-admin-status-action"
                          onClick={() => {
                            setOwnerBusinessId(business.id)
                            setOwnerForm({ full_name: '', email: '', phone: '', password: '' })
                            setOwnerEmailLookup(null)
                            setOwnerEmailLookupError('')
                            setError('')
                            setNotice('')
                          }}
                          disabled={business.status !== 'active' || ownerSubmitting}
                          title={business.status !== 'active' ? 'Activate this business first' : 'Create an Owner'}
                        >
                          <UserPlus size={15} />
                          Create Owner
                        </button>
                        <button
                          type="button"
                          className="super-admin-status-action"
                          onClick={() => void handleStatusChange(business)}
                          disabled={updatingId === business.id}
                        >
                          {updatingId === business.id ? (
                            <LoaderCircle size={15} className="super-admin-spin" />
                          ) : business.status === 'active' ? (
                            <XCircle size={15} />
                          ) : (
                            <CheckCircle2 size={15} />
                          )}
                          {updatingId === business.id
                            ? 'Saving...'
                            : business.status === 'active' ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  )
}
