import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { Building2, ChevronLeft, ChevronRight, MapPin, Pencil, Plus, Search, X } from 'lucide-react'
import {
  accountsApi,
  type AccountBranchOption,
  type AccountListResponse,
  type BusinessAccount,
  type CreateAccountPayload,
} from '../api/accounts'
import './AccountsManagement.css'

interface AccountsManagementProps {
  bengali: boolean
  businessId: string
  isSuperAdmin: boolean
}

const pageSize = 100

function getErrorMessage(error: unknown, fallback: string): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return fallback
}

export default function AccountsManagement({
  bengali,
  businessId,
  isSuperAdmin,
}: AccountsManagementProps) {
  const [accounts, setAccounts] = useState<AccountListResponse | null>(null)
  const [search, setSearch] = useState('')
  const [businessFilter, setBusinessFilter] = useState(isSuperAdmin ? '' : businessId)
  const [branchFilter, setBranchFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingMembershipId, setSavingMembershipId] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<BusinessAccount | null>(null)
  const [success, setSuccess] = useState('')

  useEffect(() => {
    setBusinessFilter(isSuperAdmin ? '' : businessId)
    setBranchFilter('')
    setOffset(0)
  }, [businessId, isSuperAdmin])

  useEffect(() => {
    let current = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      void accountsApi.list({
        business_id: businessFilter || undefined,
        branch_id: branchFilter || undefined,
        search: search.trim() || undefined,
        account_status: statusFilter
          ? statusFilter as 'active' | 'inactive'
          : undefined,
        limit: pageSize,
        offset,
      })
        .then((response) => {
          if (current) setAccounts(response)
        })
        .catch((requestError: unknown) => {
          if (current) {
            setAccounts(null)
            setError(getErrorMessage(requestError, 'Unable to load accounts.'))
          }
        })
        .finally(() => {
          if (current) setLoading(false)
        })
    }, search.trim() ? 250 : 0)

    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [businessFilter, branchFilter, search, statusFilter, offset])

  const visibleBranches = accounts?.branches ?? []
  const createBranches = useMemo(
    () => visibleBranches.filter((branch) => branch.business_id === businessFilter || !businessFilter),
    [visibleBranches, businessFilter],
  )

  const refresh = async (requestOffset = offset) => {
    setLoading(true)
    setError('')
    try {
      const response = await accountsApi.list({
        business_id: businessFilter || undefined,
        branch_id: branchFilter || undefined,
        search: search.trim() || undefined,
        account_status: statusFilter
          ? statusFilter as 'active' | 'inactive'
          : undefined,
        limit: pageSize,
        offset: requestOffset,
      })
      setAccounts(response)
    } catch (requestError) {
      setAccounts(null)
      setError(getErrorMessage(requestError, 'Unable to load accounts.'))
    } finally {
      setLoading(false)
    }
  }

  const changeStatus = async (account: BusinessAccount) => {
    const nextStatus = account.status === 'active' ? 'inactive' : 'active'
    setSavingMembershipId(account.membership_id)
    setError('')
    setSuccess('')
    try {
      await accountsApi.setStatus(account.membership_id, nextStatus)
      setSuccess(
        bengali
          ? `${account.full_name}-এর ব্যবসায়িক অ্যাকাউন্ট ${nextStatus === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে।`
          : `${account.full_name}'s business membership is now ${nextStatus}.`,
      )
      await refresh()
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to update account status.'))
    } finally {
      setSavingMembershipId('')
    }
  }

  const totalPages = Math.max(1, Math.ceil((accounts?.total_count ?? 0) / pageSize))
  const currentPage = Math.floor(offset / pageSize) + 1

  return (
    <section className="accounts-page">
      <div className="accounts-heading">
        <div>
          <div className="eyebrow">{bengali ? 'ব্যবসার অ্যাকাউন্ট' : 'BUSINESS ACCESS'}</div>
          <h1>{bengali ? 'অ্যাকাউন্ট' : 'Accounts'}</h1>
          <p>
            {isSuperAdmin
              ? (bengali ? 'সব ব্যবসার সদস্য অ্যাকাউন্ট খুঁজুন এবং পরিচালনা করুন।' : 'Search and manage business memberships across businesses.')
              : (bengali ? 'আপনার ব্যবসার সদস্য অ্যাকাউন্ট পরিচালনা করুন।' : 'Search and manage memberships in your business.')}
          </p>
        </div>
        <button type="button" className="primary-button" onClick={() => setCreateOpen(true)}>
          <Plus size={16} /> {bengali ? 'অ্যাকাউন্ট যোগ করুন' : 'Add account'}
        </button>
      </div>

      <div className="accounts-toolbar">
        <label className="accounts-search-field">
          <span>{bengali ? 'খুঁজুন' : 'Search'}</span>
          <span className="accounts-search">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              value={search}
              placeholder={bengali ? 'নাম, ইমেইল বা ব্যবসা খুঁজুন' : 'Search name, email, or business'}
              onChange={(event) => {
                setSearch(event.target.value)
                setOffset(0)
                setSuccess('')
              }}
            />
            {search && (
              <button
                type="button"
                className="accounts-search-clear"
                aria-label={bengali ? 'অনুসন্ধান মুছুন' : 'Clear search'}
                onClick={() => {
                  setSearch('')
                  setOffset(0)
                  setSuccess('')
                }}
              >
                <X size={15} />
              </button>
            )}
          </span>
        </label>
        <label>
          <span>{bengali ? 'ব্যবসা' : 'Business'}</span>
          <select
            value={businessFilter}
            disabled={!isSuperAdmin}
            onChange={(event) => {
              setBusinessFilter(event.target.value)
              setBranchFilter('')
              setOffset(0)
            }}
          >
            {isSuperAdmin && <option value="">{bengali ? 'সব ব্যবসা' : 'All businesses'}</option>}
            {(accounts?.businesses ?? []).map((business) => (
              <option value={business.id} key={business.id}>
                {business.business_name}{business.status !== 'active' ? ` (${business.status})` : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{bengali ? 'শাখা' : 'Branch'}</span>
          <select
            value={branchFilter}
            onChange={(event) => {
              setBranchFilter(event.target.value)
              setOffset(0)
            }}
          >
            <option value="">{bengali ? 'সব শাখা' : 'All branches'}</option>
            {visibleBranches.map((branch) => (
              <option value={branch.id} key={branch.id}>
                {businessFilter ? '' : `${branch.business_name} · `}
                {branch.branch_name}{branch.is_active ? '' : ' (Inactive)'}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{bengali ? 'অবস্থা' : 'Status'}</span>
          <select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value)
              setOffset(0)
            }}
          >
            <option value="">{bengali ? 'সব অবস্থা' : 'All statuses'}</option>
            <option value="active">{bengali ? 'সক্রিয়' : 'Active'}</option>
            <option value="inactive">{bengali ? 'নিষ্ক্রিয়' : 'Inactive'}</option>
          </select>
        </label>
      </div>

      {success && <div className="accounts-notice success" role="status">{success}</div>}
      {error && <div className="accounts-notice error" role="alert">{error}</div>}

      <div className="accounts-card">
        <div className="accounts-card-heading">
          <div>
            <h2>{bengali ? 'ব্যবসায়িক সদস্য' : 'Business memberships'}</h2>
            <p>
              {loading
                ? (bengali ? 'লোড হচ্ছে…' : 'Loading accounts…')
                : `${accounts?.total_count ?? 0} ${bengali ? 'টি অ্যাকাউন্ট' : 'accounts'}`}
            </p>
          </div>
        </div>
        {loading ? (
          <div className="accounts-empty">{bengali ? 'অ্যাকাউন্ট লোড হচ্ছে…' : 'Loading accounts…'}</div>
        ) : accounts?.items.length ? (
          <>
            <div className="accounts-table-wrap">
              <table className="accounts-table">
                <thead>
                  <tr>
                    <th>{bengali ? 'ব্যবহারকারী' : 'USER'}</th>
                    {isSuperAdmin && <th>{bengali ? 'ব্যবসা' : 'BUSINESS'}</th>}
                    <th>{bengali ? 'ভূমিকা' : 'ROLE'}</th>
                    <th>{bengali ? 'শাখা' : 'BRANCHES'}</th>
                    <th>{bengali ? 'শাখা সম্পাদনা' : 'EDIT BRANCHES'}</th>
                    <th>{bengali ? 'অবস্থা' : 'STATUS'}</th>
                    <th>{bengali ? 'কাজ' : 'ACTIONS'}</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.items.map((account) => (
                    <tr key={account.membership_id}>
                      <td>
                        <div className="accounts-user-name">{account.full_name}</div>
                        <div className="accounts-user-email">{account.email}</div>
                        {account.phone && <div className="accounts-user-phone">{account.phone}</div>}
                      </td>
                      {isSuperAdmin && (
                        <td>
                          <div className="accounts-business-name">{account.business_name}</div>
                          {account.login_status !== 'active' && (
                            <span className="accounts-login-status">
                              Login {account.login_status}
                            </span>
                          )}
                        </td>
                      )}
                      <td><span className="accounts-role">{account.role_name}</span></td>
                      <td>
                        {account.role_name.trim().toLowerCase() === 'owner' ? (
                          <span className="accounts-all-branches">
                            <Building2 size={13} /> {bengali ? 'সব শাখা' : 'All branches'}
                          </span>
                        ) : account.branches.length ? (
                          <div className="accounts-branch-list">
                            {account.branches.map((branch) => (
                              <span key={branch.assignment_id}><MapPin size={12} />{branch.branch_name}</span>
                            ))}
                          </div>
                        ) : (
                          <span className="accounts-muted">{bengali ? 'কোনো শাখা বরাদ্দ নেই' : 'No branch assigned'}</span>
                        )}
                      </td>
                      <td>
                        {account.role_name.trim().toLowerCase() === 'branch admin' ? (
                          <button
                            type="button"
                            className="accounts-branch-edit-button"
                            onClick={() => setEditingAccount(account)}
                            disabled={savingMembershipId === account.membership_id}
                          >
                            <Pencil size={14} />
                            <span>{bengali ? 'শাখা সম্পাদনা' : 'Edit branches'}</span>
                          </button>
                        ) : (
                          <span className="accounts-muted">—</span>
                        )}
                      </td>
                      <td>
                        <span className={`accounts-status ${account.status}`}>
                          {account.status === 'active'
                            ? (bengali ? 'সক্রিয়' : 'Active')
                            : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                        </span>
                      </td>
                      <td>
                        <div className="accounts-row-actions">
                          <button
                            type="button"
                            className={`accounts-status-button ${account.status === 'active' ? 'deactivate' : 'activate'}`}
                            onClick={() => void changeStatus(account)}
                            disabled={
                              savingMembershipId === account.membership_id
                            }
                          >
                            {savingMembershipId === account.membership_id
                              ? (bengali ? 'সংরক্ষণ…' : 'Saving…')
                              : account.status === 'active'
                                ? (bengali ? 'নিষ্ক্রিয় করুন' : 'Deactivate')
                                : (bengali ? 'সক্রিয় করুন' : 'Activate')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="accounts-pagination">
              <span>{bengali ? `${currentPage} / ${totalPages} পৃষ্ঠা` : `Page ${currentPage} of ${totalPages}`}</span>
              <div>
                <button
                  type="button"
                  aria-label="Previous page"
                  onClick={() => setOffset(Math.max(0, offset - pageSize))}
                  disabled={offset === 0}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  aria-label="Next page"
                  onClick={() => setOffset(offset + pageSize)}
                  disabled={currentPage >= totalPages}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="accounts-empty">
            {error
              ? (bengali ? 'অ্যাকাউন্ট লোড করা যায়নি।' : 'Accounts could not be loaded.')
              : (bengali ? 'কোনো অ্যাকাউন্ট পাওয়া যায়নি।' : 'No accounts found for these filters.')}
          </div>
        )}
      </div>

      {createOpen && (
        <AccountCreateDialog
          bengali={bengali}
          isSuperAdmin={isSuperAdmin}
          businessId={businessFilter || businessId}
          businesses={accounts?.businesses ?? []}
          branches={createBranches}
          onClose={() => setCreateOpen(false)}
          onCreated={async () => {
            setCreateOpen(false)
            setOffset(0)
            setSuccess(bengali ? 'অ্যাকাউন্ট তৈরি হয়েছে।' : 'Account membership created.')
            await refresh(0)
          }}
        />
      )}
      {editingAccount && (
        <AccountBranchesDialog
          account={editingAccount}
          branches={visibleBranches}
          bengali={bengali}
          onClose={() => setEditingAccount(null)}
          onSaved={async () => {
            setEditingAccount(null)
            setSuccess(bengali ? 'শাখার অ্যাক্সেস আপডেট হয়েছে।' : 'Branch access updated.')
            await refresh()
          }}
        />
      )}
    </section>
  )
}

interface AccountCreateDialogProps {
  bengali: boolean
  isSuperAdmin: boolean
  businessId: string
  businesses: NonNullable<AccountListResponse['businesses']>
  branches: AccountBranchOption[]
  onClose: () => void
  onCreated: () => Promise<void>
}

function AccountCreateDialog({
  bengali,
  isSuperAdmin,
  businessId,
  businesses,
  branches,
  onClose,
  onCreated,
}: AccountCreateDialogProps) {
  const [targetBusinessId, setTargetBusinessId] = useState(businessId)
  const [roleName, setRoleName] = useState<'Owner' | 'Branch Admin'>('Branch Admin')
  const [branchId, setBranchId] = useState('')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const targetBranches = branches.filter((branch) => (
    branch.business_id === targetBusinessId && branch.is_active
  ))

  useEffect(() => {
    setBranchId('')
  }, [targetBusinessId, roleName])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const payload: CreateAccountPayload = {
        role_name: roleName,
        email: email.trim(),
        ...(isSuperAdmin ? { business_id: targetBusinessId } : {}),
        ...(roleName === 'Branch Admin' ? { branch_id: branchId } : {}),
        ...(fullName.trim() ? { full_name: fullName.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(password ? { password } : {}),
      }
      await accountsApi.create(payload)
      await onCreated()
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to create account.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="accounts-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose()
    }}>
      <section className="accounts-modal" role="dialog" aria-modal="true" aria-labelledby="accounts-create-title">
        <header>
          <div>
            <h2 id="accounts-create-title">{bengali ? 'ব্যবসায়িক অ্যাকাউন্ট যোগ করুন' : 'Add business account'}</h2>
            <p>{bengali ? 'ব্যবসায়িক অ্যাক্সেস তৈরি করুন' : 'Create a user membership in a business.'}</p>
          </div>
          <button type="button" className="accounts-modal-close" onClick={onClose} disabled={saving} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <form onSubmit={(event) => void submit(event)}>
          {isSuperAdmin && (
            <label>
              <span>{bengali ? 'ব্যবসা' : 'Business'} *</span>
              <select required value={targetBusinessId} onChange={(event) => setTargetBusinessId(event.target.value)}>
                <option value="">{bengali ? 'ব্যবসা নির্বাচন করুন' : 'Select business'}</option>
                {businesses.map((business) => (
                  <option value={business.id} key={business.id} disabled={business.status !== 'active'}>
                    {business.business_name}{business.status !== 'active' ? ` (${business.status})` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {isSuperAdmin && (
            <label>
              <span>{bengali ? 'ভূমিকা' : 'Role'} *</span>
              <select value={roleName} onChange={(event) => setRoleName(event.target.value as 'Owner' | 'Branch Admin')}>
                <option value="Branch Admin">Branch Admin</option>
                <option value="Owner">Owner</option>
              </select>
            </label>
          )}
          {roleName === 'Branch Admin' && (
            <label>
              <span>{bengali ? 'শাখা' : 'Branch'} *</span>
              <select required value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                <option value="">{bengali ? 'শাখা নির্বাচন করুন' : 'Select branch'}</option>
                {targetBranches.map((branch) => (
                  <option value={branch.id} key={branch.id}>{branch.branch_name}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span>{bengali ? 'ইমেইল' : 'Email'} *</span>
            <input type="email" required maxLength={255} value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <p className="accounts-form-hint">
            {bengali
              ? 'ইমেইলটি আগে থাকলে নাম, ফোন ও পাসওয়ার্ড লাগবে না।'
              : 'If this email already has an active login, name, phone, and password are not needed.'}
          </p>
          <label>
            <span>{bengali ? 'পূর্ণ নাম' : 'Full name'}</span>
            <input maxLength={150} value={fullName} onChange={(event) => setFullName(event.target.value)} />
          </label>
          <label>
            <span>{bengali ? 'ফোন' : 'Phone'}</span>
            <input maxLength={30} value={phone} onChange={(event) => setPhone(event.target.value)} />
          </label>
          <label>
            <span>{bengali ? 'পাসওয়ার্ড' : 'Password'}</span>
            <input type="password" minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error && <p className="accounts-form-error" role="alert">{error}</p>}
          <footer>
            <button type="button" className="accounts-cancel-button" onClick={onClose} disabled={saving}>
              {bengali ? 'বাতিল' : 'Cancel'}
            </button>
            <button type="submit" className="primary-button" disabled={saving || !email.trim() || (roleName === 'Branch Admin' && !branchId) || (isSuperAdmin && !targetBusinessId)}>
              {saving ? (bengali ? 'তৈরি হচ্ছে…' : 'Creating…') : (bengali ? 'অ্যাকাউন্ট তৈরি করুন' : 'Create account')}
            </button>
          </footer>
        </form>
      </section>
    </div>
  )
}

interface AccountBranchesDialogProps {
  account: BusinessAccount
  branches: AccountBranchOption[]
  bengali: boolean
  onClose: () => void
  onSaved: () => Promise<void>
}

function AccountBranchesDialog({
  account,
  branches,
  bengali,
  onClose,
  onSaved,
}: AccountBranchesDialogProps) {
  const [selectedBranchIds, setSelectedBranchIds] = useState(
    () => account.branches.map((branch) => branch.branch_id),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const accountBranches = branches.filter((branch) => (
    branch.business_id === account.business_id && branch.is_active
  ))

  const toggleBranch = (branchId: string) => {
    setSelectedBranchIds((current) => current.includes(branchId)
      ? current.filter((id) => id !== branchId)
      : [...current, branchId])
  }

  const save = async () => {
    if (selectedBranchIds.length === 0) {
      setError(bengali ? 'কমপক্ষে একটি শাখা নির্বাচন করুন।' : 'Select at least one branch.')
      return
    }

    setSaving(true)
    setError('')
    try {
      await accountsApi.updateBranches(account.membership_id, selectedBranchIds)
      await onSaved()
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Unable to update branch access.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="accounts-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose()
    }}>
      <section className="accounts-modal" role="dialog" aria-modal="true" aria-labelledby="accounts-edit-title">
        <header>
          <div>
            <h2 id="accounts-edit-title">{bengali ? 'শাখা অ্যাক্সেস সম্পাদনা' : 'Edit branch access'}</h2>
            <p>{account.full_name} · {account.business_name}</p>
          </div>
          <button type="button" className="accounts-modal-close" onClick={onClose} disabled={saving} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className="accounts-branch-checkboxes">
          {accountBranches.map((branch) => (
            <label key={branch.id}>
              <input
                type="checkbox"
                checked={selectedBranchIds.includes(branch.id)}
                onChange={() => toggleBranch(branch.id)}
              />
              <span>{branch.branch_name}</span>
            </label>
          ))}
          {accountBranches.length === 0 && (
            <p className="accounts-muted">{bengali ? 'সক্রিয় শাখা পাওয়া যায়নি।' : 'No active branches are available.'}</p>
          )}
        </div>
        {error && <p className="accounts-form-error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="accounts-cancel-button" onClick={onClose} disabled={saving}>
            {bengali ? 'বাতিল' : 'Cancel'}
          </button>
          <button type="button" className="primary-button" onClick={() => void save()} disabled={saving || accountBranches.length === 0}>
            {saving ? (bengali ? 'সংরক্ষণ…' : 'Saving…') : (bengali ? 'সংরক্ষণ করুন' : 'Save changes')}
          </button>
        </footer>
      </section>
    </div>
  )
}
