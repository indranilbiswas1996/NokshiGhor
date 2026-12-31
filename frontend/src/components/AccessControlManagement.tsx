import { useEffect, useMemo, useState } from 'react'
import { Building2, Save, ShieldCheck } from 'lucide-react'
import {
  accessControlApi,
  type AccessControlAuditEntry,
  type AccessControlMatrix,
  type AccessControlRole,
  type AccessModule,
  type ModuleAccessMap,
} from '../api/accessControl'
import ReportAccessSettings from './ReportAccessSettings'
import './AccessControlManagement.css'

interface AccessControlManagementProps {
  businessId: string
  businessName: string
  isSuperAdmin: boolean
  bengali: boolean
}

const moduleLabels: { id: AccessModule; english: string; bengali: string }[] = [
  { id: 'dashboard', english: 'Dashboard', bengali: 'ড্যাশবোর্ড' },
  { id: 'products', english: 'Products', bengali: 'পণ্য' },
  { id: 'inventory', english: 'Inventory', bengali: 'ইনভেন্টরি' },
  { id: 'purchases', english: 'Purchases', bengali: 'ক্রয়' },
  { id: 'sales', english: 'Sales & POS', bengali: 'বিক্রয় ও POS' },
  { id: 'customers', english: 'Customers', bengali: 'গ্রাহক' },
]

function getErrorMessage(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail
  return typeof detail === 'string' ? detail : 'Unable to load access settings. Please try again.'
}

export default function AccessControlManagement({
  businessId,
  businessName,
  isSuperAdmin,
  bengali,
}: AccessControlManagementProps) {
  const [matrix, setMatrix] = useState<AccessControlMatrix | null>(null)
  const [history, setHistory] = useState<AccessControlAuditEntry[]>([])
  const [selectedRole, setSelectedRole] =
    useState<AccessControlRole['role_name']>('Branch Admin')
  const [draftPermissions, setDraftPermissions] = useState<ModuleAccessMap | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')

  const label = (english: string, bangla: string) => bengali ? bangla : english
  const currentRole = matrix?.roles.find((role) => role.role_name === selectedRole) ?? null
  const hasChanges = useMemo(
    () => Boolean(currentRole && draftPermissions
      && JSON.stringify(currentRole.modules) !== JSON.stringify(draftPermissions)),
    [currentRole, draftPermissions],
  )

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setHistoryError('')
    setMatrix(null)
    setDraftPermissions(null)

    void (async () => {
      try {
        const nextMatrix = await accessControlApi.getMatrix()
        if (!active) return
        setMatrix(nextMatrix)
        const preferredRole = nextMatrix.roles.find((role) => role.role_name === 'Owner')
          ?? nextMatrix.roles.find((role) => role.can_edit)
          ?? nextMatrix.roles[0]
        if (preferredRole) {
          setSelectedRole(preferredRole.role_name)
          setDraftPermissions({ ...preferredRole.modules })
        }
      } catch (loadError: unknown) {
        if (active) setError(getErrorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }

      try {
        const nextHistory = await accessControlApi.getHistory()
        if (active) setHistory(nextHistory)
      } catch (loadError: unknown) {
        if (active) setHistoryError(getErrorMessage(loadError))
      }
    })()

    return () => {
      active = false
    }
  }, [businessId])

  function chooseRole(roleName: AccessControlRole['role_name']) {
    setSelectedRole(roleName)
    const role = matrix?.roles.find((entry) => entry.role_name === roleName)
    setDraftPermissions(role ? { ...role.modules } : null)
  }

  function setPermission(
    moduleId: AccessModule,
    level: 'read' | 'write',
    enabled: boolean,
  ) {
    setDraftPermissions((current) => {
      if (!current) return current
      const next = {
        ...current,
        [moduleId]: {
          ...current[moduleId],
          [level]: enabled,
        },
      }

      if (level === 'read' && !enabled) next[moduleId].write = false
      if (level === 'write' && enabled) next[moduleId].read = true

      return next
    })
  }

  async function savePermissions() {
    if (!currentRole?.can_edit || !draftPermissions || !hasChanges) return
    setSaving(true)
    setError('')
    try {
      const nextMatrix = await accessControlApi.updateRole(selectedRole, draftPermissions)
      setMatrix(nextMatrix)
      const nextRole = nextMatrix.roles.find((role) => role.role_name === selectedRole)
      if (nextRole) setDraftPermissions({ ...nextRole.modules })
      try {
        setHistory(await accessControlApi.getHistory())
        setHistoryError('')
      } catch (historyLoadError: unknown) {
        setHistoryError(getErrorMessage(historyLoadError))
      }
    } catch (saveError: unknown) {
      setError(getErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="access-demo-page">
      <header className="access-demo-heading">
        <div className="access-demo-heading-icon"><ShieldCheck size={23} /></div>
        <div>
          <span className="access-demo-eyebrow">{label('BUSINESS SETTINGS', 'ব্যবসার সেটিংস')}</span>
          <h1>{label('Access Control', 'অ্যাক্সেস নিয়ন্ত্রণ')}</h1>
          <p>{label(
            'Manage module read and write permissions for this business.',
            'এই ব্যবসার মডিউলভিত্তিক পড়া ও লেখার অনুমতি পরিচালনা করুন।',
          )}</p>
        </div>
      </header>

      {error && <div className="access-control-error" role="alert">{error}</div>}

      <ReportAccessSettings
        key={businessId}
        businessId={businessId}
        businessName={businessName}
        isSuperAdmin={isSuperAdmin}
        bengali={bengali}
      />

      <div className="access-demo-card">
        <div className="access-demo-controls">
          <div className="access-demo-business">
            <span>{label('Business', 'ব্যবসা')}</span>
            <span className="access-demo-business-select">
              <Building2 size={16} aria-hidden="true" />
              <strong>{businessName}</strong>
            </span>
          </div>

          <div className="access-demo-role-control">
            <span>{label('Role', 'পদ')}</span>
            <div className="access-demo-role-tabs" role="group" aria-label={label('Select role', 'পদ নির্বাচন করুন')}>
              {(['Owner', 'Branch Admin'] as const).map((roleName) => {
                const role = matrix?.roles.find((entry) => entry.role_name === roleName)
                return (
                  <button
                    type="button"
                    key={roleName}
                    className={selectedRole === roleName ? 'active' : ''}
                    onClick={() => chooseRole(roleName)}
                    disabled={loading || !role}
                    aria-pressed={selectedRole === roleName}
                  >
                    {roleName === 'Owner'
                      ? label('Owner', 'মালিক')
                      : label('Branch Admin', 'শাখা প্রশাসক')}
                  </button>
                )
              })}
            </div>
          </div>

          {currentRole?.can_edit && (
            <button
              type="button"
              className="access-control-save"
              onClick={savePermissions}
              disabled={loading || saving || !hasChanges}
            >
              <Save size={15} />
              {saving ? label('Saving…', 'সংরক্ষণ হচ্ছে…') : label('Save changes', 'পরিবর্তন সংরক্ষণ')}
            </button>
          )}
        </div>

        <div className="access-demo-context">
          <strong>{businessName}</strong>
          <span>{currentRole?.can_edit
            ? label('Write access includes read access.', 'লেখার অনুমতিতে পড়ার অনুমতিও অন্তর্ভুক্ত।')
            : isSuperAdmin
              ? label('This role cannot be edited in the selected business.', 'নির্বাচিত ব্যবসায় এই পদটি সম্পাদনা করা যাবে না।')
              : label('Owners can manage Branch Admin access for their business.', 'মালিকেরা তাদের ব্যবসার শাখা প্রশাসকের অনুমতি পরিচালনা করতে পারেন।')}
          </span>
        </div>

        {loading ? (
          <p className="access-demo-footnote">{label('Loading permissions…', 'অনুমতি লোড হচ্ছে…')}</p>
        ) : currentRole && draftPermissions ? (
          <div className="access-demo-table-wrap">
            <table className="access-demo-table">
              <thead>
                <tr>
                  <th scope="col">{label('Module', 'মডিউল')}</th>
                  <th scope="col">{label('Read', 'পড়া')}</th>
                  <th scope="col">{label('Write', 'লেখা')}</th>
                </tr>
              </thead>
              <tbody>
                {moduleLabels.map((module) => (
                  <tr key={module.id}>
                    <th scope="row">{label(module.english, module.bengali)}</th>
                    {(['read', 'write'] as const).map((level) => (
                      <td key={level}>
                        <label className="access-demo-switch">
                          <input
                            type="checkbox"
                            role="switch"
                            checked={draftPermissions[module.id][level]}
                            disabled={!currentRole.can_edit || saving}
                            onChange={(event) => setPermission(module.id, level, event.target.checked)}
                            aria-label={`${module.english} ${level}`}
                          />
                          <span className="access-demo-switch-track" aria-hidden="true"><span /></span>
                        </label>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      <section className="access-demo-card access-control-history">
        <div className="access-demo-context">
          <strong>{label('Recent changes', 'সাম্প্রতিক পরিবর্তন')}</strong>
          <span>{label('Latest 50 permission changes for this business', 'এই ব্যবসার সর্বশেষ ৫০টি অনুমতি পরিবর্তন')}</span>
        </div>
        {historyError && <div className="access-control-error" role="alert">{historyError}</div>}
        {historyError ? null : history.length === 0 ? (
          <p className="access-demo-footnote">{label('No permission changes recorded yet.', 'এখনও কোনো অনুমতি পরিবর্তন রেকর্ড করা হয়নি।')}</p>
        ) : (
          <div className="access-demo-table-wrap">
            <table className="access-demo-table">
              <thead>
                <tr>
                  <th scope="col">{label('Role', 'পদ')}</th>
                  <th scope="col">{label('Permission', 'অনুমতি')}</th>
                  <th scope="col">{label('Changed by', 'পরিবর্তনকারী')}</th>
                  <th scope="col">{label('Date', 'তারিখ')}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry, index) => (
                  <tr key={`${entry.permission_key}-${entry.created_at}-${index}`}>
                    <th scope="row">{entry.role_name}</th>
                    <td>{entry.permission_key}</td>
                    <td>{entry.changed_by ?? label('Unknown', 'অজানা')}</td>
                    <td>{new Date(entry.created_at).toLocaleString(bengali ? 'bn-BD' : 'en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  )
}
