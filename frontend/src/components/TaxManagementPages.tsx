import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, RefreshCw, Pencil, CalendarDays, Calculator, Settings, FileText, Boxes, Layers3, Workflow, PackageCheck, X, Trash2, Building2, ChevronDown } from 'lucide-react'
import { taxApi, type TaxType, type TaxComponent, type TaxProfile, type TaxProfileVersion, type GlobalTaxProfileVersion, type BusinessTaxProfileVersionAssignment } from '../api/tax'
import { superAdminApi, type ManagedBusiness } from '../api/superAdmin'
import './TaxManagementPages.css'

interface Props {
  bengali?: boolean
  businessId: string | null
  canManage: boolean
  showSeparateBusinessAssignments: boolean
}

interface VersionComponentDraft {
  tax_component_id: string
  component_code: string
  component_name: string
  tax_rate: number
}

function getFreshProfileCode(profileCode: string, profiles: TaxProfile[]) {
  const existingCodes = new Set(profiles.map((profile) => profile.profile_code.toLowerCase()))
  const stem = `${profileCode}-FRESH`
  let suffix = 1
  let code: string
  do {
    const tail = `-${suffix}`
    code = `${stem.slice(0, 60 - tail.length)}${tail}`
    suffix += 1
  } while (existingCodes.has(code.toLowerCase()))
  return code
}

const pages = [
  { key: 'master', label: 'Tax Types & Components', short: 'Tax Master', icon: Boxes },
  { key: 'profiles', label: 'Tax Profiles', short: 'Profiles', icon: Layers3 },
  { key: 'versions', label: 'Profile Versions', short: 'Versions', icon: CalendarDays },
  { key: 'business-versions', label: 'Business Assignments', short: 'Assignments', icon: Building2 },
  { key: 'assignment', label: 'Product Tax Assignment', short: 'Assignment', icon: PackageCheck },
  { key: 'mapping', label: 'Automatic Tax Mapping', short: 'Mapping', icon: Workflow },
  { key: 'calculation', label: 'Tax Calculation', short: 'Calculation', icon: Calculator },
  { key: 'reports', label: 'Settings & Reports', short: 'Settings & Reports', icon: Settings },
]

function statusError(error: unknown) {
  if (typeof error === 'object' && error !== null && 'response' in error) {
    const response = (error as { response?: { data?: { detail?: string }; status?: number } }).response
    return response?.data?.detail || `Request failed (${response?.status ?? 'unknown status'})`
  }
  return error instanceof Error ? error.message : 'Unable to complete the tax action.'
}

export default function TaxManagementPages({ bengali = false, businessId, canManage, showSeparateBusinessAssignments }: Props) {
  const [page, setPage] = useState(canManage ? 'master' : 'business-versions')
  const [types, setTypes] = useState<TaxType[]>([])
  const [components, setComponents] = useState<TaxComponent[]>([])
  const [profiles, setProfiles] = useState<TaxProfile[]>([])
  const [profileVersions, setProfileVersions] = useState<TaxProfileVersion[]>([])
  const [settings, setSettings] = useState<Record<string, unknown>>({})
  const [audit, setAudit] = useState<unknown[]>([])
  const [schedules, setSchedules] = useState<unknown[]>([])
  const [assignmentHistory, setAssignmentHistory] = useState<unknown[]>([])
  const [salesReport, setSalesReport] = useState<Record<string, unknown> | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [messageTone, setMessageTone] = useState<'success' | 'disabled'>('success')

  const [typeCode, setTypeCode] = useState('')
  const [typeName, setTypeName] = useState('')
  const [componentCode, setComponentCode] = useState('')
  const [componentName, setComponentName] = useState('')
  const [componentJurisdiction, setComponentJurisdiction] = useState('')
  const [profileTaxTypeId, setProfileTaxTypeId] = useState('')
  const [profileCode, setProfileCode] = useState('')
  const [profileDescription, setProfileDescription] = useState('')
  const [profileTotalRate, setProfileTotalRate] = useState('')
  const [versionModalOpen, setVersionModalOpen] = useState(false)
  const [editingVersion, setEditingVersion] = useState<TaxProfileVersion | null>(null)
  const [versionProfileId, setVersionProfileId] = useState('')
  const [freshProfileCode, setFreshProfileCode] = useState('')
  const [versionFilterTaxTypeId, setVersionFilterTaxTypeId] = useState('')
  const [versionNumber, setVersionNumber] = useState('1')
  const [componentSearch, setComponentSearch] = useState('')
  const [componentRate, setComponentRate] = useState('')
  const [versionComponents, setVersionComponents] = useState<VersionComponentDraft[]>([])
  const [versionError, setVersionError] = useState('')
  const [assignmentBusinesses, setAssignmentBusinesses] = useState<ManagedBusiness[]>([])
  const [assignmentTargetBusinessId, setAssignmentTargetBusinessId] = useState(businessId ?? '')
  const [globalProfileVersions, setGlobalProfileVersions] = useState<GlobalTaxProfileVersion[]>([])
  const [businessProfileVersionAssignments, setBusinessProfileVersionAssignments] = useState<BusinessTaxProfileVersionAssignment[]>([])
  const [selectedGlobalVersionKey, setSelectedGlobalVersionKey] = useState('')
  const [assignmentLoading, setAssignmentLoading] = useState(false)
  const [assignmentCatalogLoading, setAssignmentCatalogLoading] = useState(false)
  const [assignmentLoadedForBusinessId, setAssignmentLoadedForBusinessId] = useState('')
  const [globalVersionDropdownOpen, setGlobalVersionDropdownOpen] = useState(false)
  const globalVersionDropdownRef = useRef<HTMLDivElement>(null)

  const [mappingEnabled, setMappingEnabled] = useState(true)
  const [mappingPreview, setMappingPreview] = useState<Record<string, unknown> | null>(null)
  const [mappingProduct, setMappingProduct] = useState('')
  const [mappingHsn, setMappingHsn] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const results = await Promise.allSettled([
      taxApi.listTypes(businessId),
      taxApi.listComponents(businessId),
      taxApi.listProfiles(businessId),
      taxApi.getSettings(businessId),
      taxApi.getAudit(businessId),
      taxApi.listSchedules(businessId),
      taxApi.getSalesReport(businessId),
      taxApi.getAssignmentHistory(businessId),
      taxApi.listProfileVersions(businessId),
    ])

    if (results[0].status === 'fulfilled') setTypes(results[0].value)
    if (results[1].status === 'fulfilled') setComponents(results[1].value)
    if (results[2].status === 'fulfilled') setProfiles(results[2].value)
    if (results[3].status === 'fulfilled') setSettings(results[3].value.data as Record<string, unknown>)
    if (results[4].status === 'fulfilled') setAudit(results[4].value.data.items)
    if (results[5].status === 'fulfilled') setSchedules(results[5].value.data.items)
    if (results[6].status === 'fulfilled') setSalesReport(results[6].value.data as Record<string, unknown>)
    if (results[7].status === 'fulfilled') setAssignmentHistory(results[7].value.data.items)
    if (results[8].status === 'fulfilled') setProfileVersions(results[8].value)

    const firstError = results.find((result) => result.status === 'rejected')
    if (firstError?.status === 'rejected') setError(statusError(firstError.reason))
    setLoading(false)
  }, [businessId])

  const refreshBusinessAssignments = async () => {
    if (!businessId) return
    setError('')
    setAssignmentLoading(true)
    try {
      const assignments = await taxApi.listBusinessProfileVersionAssignments(businessId)
      setBusinessProfileVersionAssignments(assignments)
      setAssignmentLoadedForBusinessId(businessId)
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setAssignmentLoading(false)
    }
  }

  useEffect(() => {
    if (!error) return
    const timeout = window.setTimeout(() => setError(''), 3000)
    return () => window.clearTimeout(timeout)
  }, [error])

  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(() => setMessage(''), 3000)
    return () => window.clearTimeout(timeout)
  }, [message])

  useEffect(() => {
    if (!versionError) return
    const timeout = window.setTimeout(() => setVersionError(''), 3000)
    return () => window.clearTimeout(timeout)
  }, [versionError])

  useEffect(() => {
    if (!globalVersionDropdownOpen) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node
        && !globalVersionDropdownRef.current?.contains(event.target)
      ) {
        setGlobalVersionDropdownOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [globalVersionDropdownOpen])

  useEffect(() => {
    if (canManage) void load()
  }, [canManage, load])

  useEffect(() => {
    if (page !== 'business-versions' || !canManage) return

    let active = true
    setAssignmentCatalogLoading(true)
    Promise.all([
      superAdminApi.getBusinesses(),
      taxApi.listGlobalProfileVersions(),
    ])
      .then(([businessResponse, versions]) => {
        if (!active) return
        const businesses = businessResponse.businesses.filter((business) => business.status === 'active')
        setAssignmentBusinesses(businesses)
        setGlobalProfileVersions(versions)
        setAssignmentTargetBusinessId((current) => {
          if (businesses.some((business) => business.id === current)) return current
          if (businesses.some((business) => business.id === businessId)) return businessId || ''
          return businesses[0]?.id || ''
        })
      })
      .catch((caught) => {
        if (active) setError(statusError(caught))
      })
      .finally(() => {
        if (active) setAssignmentCatalogLoading(false)
      })

    return () => { active = false }
  }, [page, canManage, businessId])

  useEffect(() => {
    if (page !== 'business-versions') return
    const targetBusinessId = canManage ? assignmentTargetBusinessId : businessId
    setBusinessProfileVersionAssignments([])
    setAssignmentLoadedForBusinessId('')
    setSelectedGlobalVersionKey('')
    if (!targetBusinessId) {
      setAssignmentLoading(false)
      return
    }

    let active = true
    setAssignmentLoading(true)
    taxApi.listBusinessProfileVersionAssignments(targetBusinessId)
      .then((assignments) => {
        if (active) {
          setBusinessProfileVersionAssignments(assignments)
          setAssignmentLoadedForBusinessId(targetBusinessId)
        }
      })
      .catch((caught) => {
        if (active) setError(statusError(caught))
      })
      .finally(() => {
        if (active) setAssignmentLoading(false)
      })

    return () => { active = false }
  }, [page, canManage, businessId, assignmentTargetBusinessId])

  const runAction = async (action: () => Promise<unknown>, success: string, tone: 'success' | 'disabled' = 'success'): Promise<boolean> => {
    if (!canManage) return false
    setError('')
    setMessage('')
    try {
      await action()
      setMessage(success)
      setMessageTone(tone)
      await load()
      return true
    } catch (caught) {
      setError(statusError(caught))
      return false
    }
  }

  const toggleType = (item: TaxType) => runAction(
    () => taxApi.updateType(businessId, item.id, { ...item, is_active: !item.is_active }),
    `${item.tax_code} is now ${item.is_active ? 'inactive' : 'active'}`,
    item.is_active ? 'disabled' : 'success',
  )

  const toggleComponent = (item: TaxComponent) => runAction(
    () => taxApi.setComponentStatus(businessId, item.id, !item.is_active),
    `${item.component_code} is now ${item.is_active ? 'inactive' : 'active'}`,
    item.is_active ? 'disabled' : 'success',
  )

  const toggleProfile = (item: TaxProfile) => runAction(
    () => taxApi.updateProfile(businessId, item.id, { ...item, is_active: !item.is_active }),
    `${item.profile_code} is now ${item.is_active ? 'inactive' : 'active'}`,
    item.is_active ? 'disabled' : 'success',
  )

  const toggleProfileVersion = (item: TaxProfileVersion) => runAction(
    () => taxApi.setProfileVersionStatus(businessId, item.id, item.version_status !== 'active'),
    `Version ${item.version_number} is now ${item.version_status === 'active' ? 'inactive' : 'active'}`,
    item.version_status === 'active' ? 'disabled' : 'success',
  )

  const refreshBusinessProfileVersionAssignments = async (targetBusinessId: string) => {
    const assignments = await taxApi.listBusinessProfileVersionAssignments(targetBusinessId)
    setBusinessProfileVersionAssignments(assignments)
    setAssignmentLoadedForBusinessId(targetBusinessId)
  }

  const addBusinessProfileVersionAssignment = async () => {
    if (
      !canManage
      || !assignmentTargetBusinessId
      || assignmentLoadedForBusinessId !== assignmentTargetBusinessId
      || !selectedGlobalProfileVersion
    ) return
    setError('')
    setMessage('')
    setAssignmentLoading(true)
    try {
      await taxApi.createBusinessProfileVersionAssignment(assignmentTargetBusinessId, {
        source_business_id: selectedGlobalProfileVersion.source_business_id,
        tax_profile_version_id: selectedGlobalProfileVersion.id,
      })
      setSelectedGlobalVersionKey('')
      setMessage(`${selectedGlobalProfileVersion.profile_code} v${selectedGlobalProfileVersion.version_number} assigned`)
      setMessageTone('success')
      await refreshBusinessProfileVersionAssignments(assignmentTargetBusinessId)
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setAssignmentLoading(false)
    }
  }

  const toggleBusinessProfileVersionAssignment = async (
    assignment: BusinessTaxProfileVersionAssignment,
  ) => {
    if (!canManage || !assignmentTargetBusinessId) return
    setError('')
    setMessage('')
    setAssignmentLoading(true)
    try {
      await taxApi.setBusinessProfileVersionAssignmentStatus(
        assignmentTargetBusinessId,
        assignment.id,
        !assignment.is_active,
      )
      setMessage(`${assignment.profile_code} v${assignment.version_number} assignment is now ${assignment.is_active ? 'inactive' : 'active'}`)
      setMessageTone(assignment.is_active ? 'disabled' : 'success')
      await refreshBusinessProfileVersionAssignments(assignmentTargetBusinessId)
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setAssignmentLoading(false)
    }
  }

  const createType = () => runAction(
    () => taxApi.createType(businessId, { tax_code: typeCode.trim(), tax_name: typeName.trim() }),
    'Tax type created',
  ).finally(() => { setTypeCode(''); setTypeName('') })

  const createComponent = () => runAction(
    () => taxApi.createComponent(businessId, { component_code: componentCode.trim(), component_name: componentName.trim(), jurisdiction_level: componentJurisdiction.trim(), calculation_type: 'percentage', fixed_amount: 0, display_order: components.length + 1 }),
    'Tax component created',
  ).finally(() => { setComponentCode(''); setComponentName(''); setComponentJurisdiction('') })

  const createProfile = async () => {
    const created = await runAction(
      () => taxApi.createProfile(businessId, {
        tax_type_id: profileTaxTypeId,
        profile_code: profileCode.trim(),
        description: profileDescription.trim() || null,
        total_rate: Number(profileTotalRate),
      }),
      'Tax profile created',
    )
    if (created) {
      setProfileTaxTypeId('')
      setProfileCode('')
      setProfileDescription('')
      setProfileTotalRate('')
    }
  }

  const openVersionModal = () => {
    setEditingVersion(null)
    setVersionProfileId('')
    setFreshProfileCode('')
    setVersionNumber('1')
    setComponentSearch('')
    setComponentRate('')
    setVersionComponents([])
    setVersionError('')
    setVersionModalOpen(true)
  }

  const editProfileVersion = (item: TaxProfileVersion) => {
    const nextVersion = Math.max(
      ...profileVersions
        .filter((version) => version.tax_profile_id === item.tax_profile_id)
        .map((version) => version.version_number),
      0,
    ) + 1
    setEditingVersion(item)
    setVersionProfileId(item.tax_profile_id)
    setVersionNumber(String(nextVersion))
    setComponentSearch('')
    setComponentRate('')
    setVersionComponents(item.components.map((component) => ({
      tax_component_id: component.tax_component_id,
      component_code: component.component_code_snapshot,
      component_name: component.component_name_snapshot,
      tax_rate: Number(component.tax_rate),
    })))
    setVersionError('')
    setVersionModalOpen(true)
  }

  const addVersionComponent = () => {
    const component = components.find((item) => item.is_active
      && `${item.component_code} — ${item.component_name}` === componentSearch)
    const rate = Number(componentRate)
    if (!component) {
      setVersionError('Choose an active tax component from the suggestions.')
      return
    }
    if (versionComponents.some((item) => item.tax_component_id === component.id)) {
      setVersionError('This tax component has already been added.')
      return
    }
    if (!componentRate.trim() || !Number.isFinite(rate) || rate < 0 || rate > 100 || !/^(?:\d+(?:\.\d{0,4})?|\.\d{1,4})$/.test(componentRate.trim())) {
      setVersionError('Enter a tax rate between 0 and 100 with up to 4 decimal places.')
      return
    }
    const profile = profiles.find((item) => item.id === versionProfileId)
    const nextTotal = Number((versionComponents.reduce((sum, item) => sum + item.tax_rate, rate)).toFixed(4))
    if (profile && nextTotal > Number(profile.total_rate)) {
      setVersionError(`The component total (${nextTotal}%) cannot exceed the profile total (${profile.total_rate}%).`)
      return
    }

    setVersionComponents((current) => [...current, {
      tax_component_id: component.id,
      component_code: component.component_code,
      component_name: component.component_name,
      tax_rate: rate,
    }])
    setComponentSearch('')
    setComponentRate('')
    setVersionError('')
  }

  const createVersion = async () => {
    const profile = profiles.find((item) => item.id === versionProfileId)
    if (!profile || !profile.tax_type_id) {
      setVersionError('Choose an active tax profile with a tax type.')
      return
    }
    if (versionComponents.length === 0) {
      setVersionError('Add at least one active tax component.')
      return
    }
    const componentTotal = Number(versionComponents.reduce((sum, item) => sum + item.tax_rate, 0).toFixed(4))
    const profileTotal = Number(Number(profile.total_rate).toFixed(4))
    if (componentTotal !== profileTotal) {
      setVersionError(`Component rates must total exactly ${profileTotal}%. Current total: ${componentTotal}%.`)
      return
    }
    const duplicateDetails = profileVersions.some((item) =>
      item.tax_profile_id === profile.id
      && item.components.length === versionComponents.length
      && versionComponents.every((component, index) => {
        const existing = item.components[index]
        return existing?.tax_component_id === component.tax_component_id
          && Number(existing.tax_rate) === component.tax_rate
          && existing.calculation_order === index + 1
      }))
    if (duplicateDetails) {
      setVersionError('A profile version with the same components and rates already exists.')
      return
    }
    const inactiveComponent = versionComponents.find((item) =>
      !components.some((component) => component.id === item.tax_component_id && component.is_active))
    if (inactiveComponent) {
      setVersionError(`Remove inactive component ${inactiveComponent.component_code} and choose an active component instead.`)
      return
    }
    const version = Number(versionNumber)
    if (!Number.isInteger(version) || version < 1) {
      setVersionError('Enter a valid version number.')
      return
    }

    setVersionError('')
    setError('')
    setMessage('')
    try {
      await taxApi.createProfileVersion(businessId, profile.id, {
        version_number: version,
        inherit_previous_status: Boolean(editingVersion),
        fresh_profile_code: editingVersion ? null : freshProfileCode,
        tax_type_id: profile.tax_type_id,
        components: versionComponents.map((item, index) => ({
          tax_component_id: item.tax_component_id,
          tax_rate: item.tax_rate,
          calculation_order: index + 1,
        })),
      })
      setMessage(editingVersion
        ? 'Tax profile version created'
        : `Created ${freshProfileCode} as a new profile at version 1`)
      setMessageTone('success')
      setVersionModalOpen(false)
      await load()
    } catch (caught) {
      setVersionError(statusError(caught))
    }
  }

  const previewMapping = async () => {
    setError('')
    try {
      const response = await taxApi.previewMapping(businessId, { product_id: mappingProduct || undefined, hsn_sac_code: mappingHsn || undefined })
      setMappingPreview(response.data as Record<string, unknown>)
    } catch (caught) {
      setError(statusError(caught))
    }
  }

  const saveSettings = () => runAction(
    () => taxApi.saveSettings(businessId, settings),
    'Business tax settings updated',
  )

  const profileVersionGroups = Array.from(new Set(profileVersions.map((item) => item.tax_profile_id)))
    .map((profileId) => {
      const versions = profileVersions
        .filter((item) => item.tax_profile_id === profileId)
        .sort((left, right) => right.version_number - left.version_number)
      return {
        profile: profiles.find((item) => item.id === profileId),
        latest: versions[0],
        older: versions.slice(1),
      }
    })
    .filter((group) => group.latest)
    .sort((left, right) => {
      if (!left.profile) return right.profile ? 1 : 0
      if (!right.profile) return -1
      return left.profile.profile_code.localeCompare(right.profile.profile_code, undefined, { sensitivity: 'base' })
    })

  const filteredProfileVersionGroups = profileVersionGroups.filter(({ profile }) =>
    !versionFilterTaxTypeId || profile?.tax_type_id === versionFilterTaxTypeId)

  const assignedVersionKeys = new Set(
    businessProfileVersionAssignments.map((assignment) =>
      `${assignment.source_business_id}:${assignment.tax_profile_version_id}`),
  )
  const availableGlobalProfileVersions = globalProfileVersions.filter((version) =>
    version.version_status === 'active'
    && !assignedVersionKeys.has(`${version.source_business_id}:${version.id}`))
  const selectedGlobalProfileVersion = availableGlobalProfileVersions.find((version) =>
    `${version.source_business_id}:${version.id}` === selectedGlobalVersionKey)
  const globalVersionDropdownDisabled = assignmentCatalogLoading
    || assignmentLoading
    || !assignmentTargetBusinessId
    || assignmentLoadedForBusinessId !== assignmentTargetBusinessId
    || availableGlobalProfileVersions.length === 0
  const displayedBusinessProfileVersionAssignments = showSeparateBusinessAssignments
    ? [...businessProfileVersionAssignments].sort((left, right) => {
      const activeFirst = (active: boolean) => active ? 0 : 1
      return activeFirst(left.version_status === 'active') - activeFirst(right.version_status === 'active')
        || activeFirst(left.is_active) - activeFirst(right.is_active)
    })
    : businessProfileVersionAssignments
  const activeBusinessProfileVersionAssignments = displayedBusinessProfileVersionAssignments.filter(
    (assignment) => assignment.version_status === 'active' && assignment.is_active,
  )
  const inactiveBusinessProfileVersionAssignments = displayedBusinessProfileVersionAssignments.filter(
    (assignment) => assignment.version_status !== 'active' || !assignment.is_active,
  )

  const renderVersionCard = (item: TaxProfileVersion, isLatest: boolean) => {
    const profile = profiles.find((entry) => entry.id === item.tax_profile_id)
    const active = isLatest && item.version_status === 'active'
    return (
      <section className={`tax-profile-version-card ${isLatest ? '' : 'historical'}`} key={item.id}>
        <header className="tax-profile-version-card-heading">
          <div className="tax-profile-version-card-title">
            <strong>{profile?.profile_code || 'Tax Profile'}</strong>
            <span>v{item.version_number}</span>
            <span className={`tax-status-pill ${active ? 'active' : 'inactive'}`}>{active ? 'Active' : 'Inactive'}</span>
          </div>
          {isLatest && (
            <div className="tax-profile-version-card-actions">
              {canManage && (
                <label className="tax-version-switch">
                  <span>{active ? 'Active' : 'Inactive'}</span>
                  <span className="tax-switch">
                    <input type="checkbox" checked={active} onChange={() => toggleProfileVersion(item)}/>
                    <span/>
                  </span>
                </label>
              )}
              {canManage && <button className="tax-secondary-button" onClick={() => editProfileVersion(item)} disabled={!profile?.is_active}><Pencil size={14}/> Edit</button>}
            </div>
          )}
        </header>
        <div className="tax-config-strip">
          Tax Type: {profile?.tax_type_name || '—'} <b>|</b> Total Rate: {Number(profile?.total_rate || 0)}%
          <b>|</b> Calculation: {item.calculation_mode} <b>|</b> Rounding: {item.rounding_mode}
        </div>
        <div className="tax-table">
          <table>
            <thead><tr><th>#</th><th>Component Code</th><th>Component Name</th><th>Tax Rate</th><th>Calculation Order</th></tr></thead>
            <tbody>{item.components.map((component, index) => (
              <tr key={component.id}>
                <td>{index + 1}</td>
                <td><strong>{component.component_code_snapshot}</strong></td>
                <td>{component.component_name_snapshot}</td>
                <td>{Number(component.tax_rate)}%</td>
                <td>{component.calculation_order}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
    )
  }

  const renderBusinessProfileVersionAssignmentTable = (
    assignments: BusinessTaxProfileVersionAssignment[],
    title?: string,
  ) => {
    if (assignments.length === 0) return null

    return (
      <section className="tax-assignment-status-group">
        {title && <h4 className="tax-assignment-status-heading">{title}</h4>}
        <div className="tax-table">
          <table>
            <thead>
              <tr>
                <th>Profile Code</th>
                <th>Version</th>
                <th>Tax Type</th>
                <th>Total Rate</th>
                <th>Components</th>
                <th>Version Status</th>
                <th>Assignment Status</th>
                {canManage && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {assignments.map((assignment) => (
                <tr key={assignment.id}>
                  <td><strong>{assignment.profile_code}</strong></td>
                  <td>v{assignment.version_number}</td>
                  <td>{assignment.tax_type_code} · {assignment.tax_type_name}</td>
                  <td>{Number(assignment.total_rate).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%</td>
                  <td>{assignment.components.map((component) => (
                    `${component.component_code_snapshot} ${Number(component.tax_rate)}%`
                  )).join(', ') || '—'}</td>
                  <td><span className={`tax-status-pill ${assignment.version_status === 'active' ? 'active' : 'inactive'}`}>{assignment.version_status.charAt(0).toUpperCase() + assignment.version_status.slice(1)}</span></td>
                  <td><span className={`tax-status-pill ${assignment.is_active ? 'active' : 'inactive'}`}>{assignment.is_active ? 'Active' : 'Inactive'}</span></td>
                  {canManage && (
                    <td>
                      <label className="tax-version-switch">
                        <span>{assignment.is_active ? 'Active' : 'Inactive'}</span>
                        <span className="tax-switch">
                          <input
                            type="checkbox"
                            checked={assignment.is_active}
                            onChange={() => void toggleBusinessProfileVersionAssignment(assignment)}
                          />
                          <span/>
                        </span>
                      </label>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )
  }

  const visiblePages = canManage
    ? pages
    : pages
      .filter((item) => item.key === 'business-versions')
      .map((item) => ({ ...item, label: 'Business Assignments' }))

  return (
    <section className="tax-pages">
      <header className="tax-pages-heading">
        <div>
          <span>{canManage ? 'Tax Management' : 'Business Assignments'}</span>
          <h2>{canManage ? (bengali ? 'ট্যাক্স ব্যবস্থা' : 'Tax Configuration') : 'Business Assignments'}</h2>
        </div>
        <div className="tax-heading-actions">
          <span className={`tax-role-badge ${canManage ? 'manage' : ''}`}>{canManage ? 'Super Admin' : 'Read Only'}</span>
          <button className="tax-secondary-button" onClick={() => canManage ? void load() : void refreshBusinessAssignments()} disabled={loading || assignmentLoading}><RefreshCw size={15} /> Refresh</button>
        </div>
      </header>

      <nav className="tax-page-nav" aria-label="Tax Management pages">
        {visiblePages.map((item) => {
          const Icon = item.icon
          return <button key={item.key} className={page === item.key ? 'active' : ''} onClick={() => setPage(item.key)}><Icon size={16}/><span>{item.label}</span></button>
        })}
      </nav>

      {error && <div className="tax-alert error"><strong>Tax error</strong><span>{error}</span></div>}
      {message && <div className={`tax-alert ${messageTone}`}><strong>{messageTone === 'success' ? 'Enabled' : 'Disabled'}</strong><span>{message}</span></div>}

      {page === 'master' && (
        <div className="tax-page-grid two">
          <article className="tax-content-card">
            <div className="tax-card-title"><div><Boxes size={18}/><h3>Tax Types</h3></div>{canManage && <div className="tax-inline-add"><input value={typeCode} onChange={(event)=>setTypeCode(event.target.value)} placeholder="Code"/><input value={typeName} onChange={(event)=>setTypeName(event.target.value)} placeholder="Tax name"/><button onClick={createType}><Plus size={14}/> Add</button></div>}</div>
            <div className="tax-table"><table><thead><tr><th>Code</th><th>Name</th><th>Status</th><th>Action</th></tr></thead><tbody>{types.map((item)=><tr key={item.id}><td><strong>{item.tax_code}</strong></td><td>{item.tax_name}</td><td><span className={`tax-status-pill ${item.is_active?'active':'inactive'}`}>{item.is_active?'Active':'Inactive'}</span></td><td>{canManage?<label className="tax-switch"><input type="checkbox" checked={item.is_active} onChange={()=>toggleType(item)}/><span/></label>:<span>—</span>}</td></tr>)}</tbody></table></div>
          </article>
          <article className="tax-content-card">
            <div className="tax-card-title tax-components-card-title"><div><Layers3 size={18}/><h3>Tax Components</h3></div>{canManage && <div className="tax-inline-add tax-component-inline-add"><input value={componentCode} onChange={(event)=>setComponentCode(event.target.value)} placeholder="Code"/><input value={componentName} onChange={(event)=>setComponentName(event.target.value)} placeholder="Component name"/><input value={componentJurisdiction} onChange={(event)=>setComponentJurisdiction(event.target.value)} placeholder="Jurisdiction" aria-label="Component jurisdiction" maxLength={30}/><button onClick={createComponent} disabled={!componentCode.trim() || !componentName.trim() || !componentJurisdiction.trim()}><Plus size={14}/> Add</button></div>}</div>
            <div className="tax-table"><table><thead><tr><th>Code</th><th>Name</th><th>Jurisdiction</th><th>Status</th><th>Action</th></tr></thead><tbody>{components.map((item)=><tr key={item.id}><td><strong>{item.component_code}</strong></td><td>{item.component_name}</td><td>{item.jurisdiction_level}</td><td><span className={`tax-status-pill ${item.is_active?'active':'inactive'}`}>{item.is_active?'Active':'Inactive'}</span></td><td>{canManage?<label className="tax-switch"><input type="checkbox" checked={item.is_active} onChange={()=>toggleComponent(item)}/><span/></label>:<span>—</span>}</td></tr>)}</tbody></table></div>
          </article>
        </div>
      )}

      {page === 'profiles' && (
        <article className="tax-content-card">
          <div className="tax-card-title tax-profile-card-title">
            <div><Layers3 size={18}/><h3>Tax Profiles</h3></div>
            {canManage && (
              <div className="tax-inline-add tax-profile-inline-add">
                <select
                  className="tax-profile-tax-type"
                  aria-label="Tax type"
                  value={profileTaxTypeId}
                  onChange={(event) => setProfileTaxTypeId(event.target.value)}
                >
                  <option value="">Select active tax type</option>
                  {types.filter((type) => type.is_active).map((type) => (
                    <option key={type.id} value={type.id}>{type.tax_name}</option>
                  ))}
                </select>
                <input
                  className="tax-profile-code"
                  value={profileCode}
                  onChange={(event) => setProfileCode(event.target.value)}
                  placeholder="Profile code"
                  aria-label="Profile code"
                  maxLength={60}
                />
                <input
                  className="tax-profile-description"
                  value={profileDescription}
                  onChange={(event) => setProfileDescription(event.target.value)}
                  placeholder="Description"
                  aria-label="Description"
                />
                <input
                  className="tax-profile-rate"
                  type="number"
                  min="0"
                  step="0.0001"
                  value={profileTotalRate}
                  onChange={(event) => setProfileTotalRate(event.target.value)}
                  placeholder="Total rate (%)"
                  aria-label="Total rate percentage"
                  required
                />
                <button
                  onClick={createProfile}
                  disabled={
                    !profileTaxTypeId
                    || !profileCode.trim()
                    || !profileTotalRate.trim()
                    || !Number.isFinite(Number(profileTotalRate))
                    || Number(profileTotalRate) < 0
                  }
                >
                  <Plus size={14}/> Add Profile
                </button>
              </div>
            )}
          </div>
          <div className="tax-table"><table><thead><tr><th>Profile Code</th><th>Tax Type</th><th>Description</th><th>Total Rate</th><th>Status</th><th>Action</th></tr></thead><tbody>{profiles.map((item)=><tr key={item.id}><td><strong>{item.profile_code}</strong></td><td>{item.tax_type_name || '—'}</td><td>{item.description || '—'}</td><td>{Number(item.total_rate).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%</td><td><span className={`tax-status-pill ${item.is_active?'active':'inactive'}`}>{item.is_active?'Active':'Inactive'}</span></td><td>{canManage?<label className="tax-switch"><input type="checkbox" checked={item.is_active} onChange={()=>toggleProfile(item)}/><span/></label>:<span>—</span>}</td></tr>)}</tbody></table></div>
        </article>
      )}

      {page === 'versions' && (
        <article className="tax-content-card">
          <div className="tax-card-title">
            <div><CalendarDays size={18}/><h3>Profile Version Details</h3></div>
            <div className="tax-version-header-actions">
              <label className="tax-version-tax-filter">
                <span>Search by Tax Type</span>
                <select value={versionFilterTaxTypeId} onChange={(event) => setVersionFilterTaxTypeId(event.target.value)}>
                  <option value="">All Tax Types</option>
                  {types.map((type) => <option key={type.id} value={type.id}>{type.tax_code} — {type.tax_name}</option>)}
                </select>
              </label>
              {canManage && <button className="tax-primary-button" onClick={openVersionModal}><Plus size={14}/> New Version</button>}
            </div>
          </div>
          {filteredProfileVersionGroups.length > 0 ? (
            <div className="tax-version-card-grid">
              {filteredProfileVersionGroups.map(({ latest, older }) => latest && (
                <div className="tax-profile-version-group" key={latest.tax_profile_id}>
                  {renderVersionCard(latest, true)}
                  {older.length > 0 && (
                    <details className="tax-older-versions">
                      <summary>Older Versions ({older.length})</summary>
                      <div className="tax-older-version-list">
                        {older.map((item) => renderVersionCard(item, false))}
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </div>
          ) : <div className="tax-empty">{profileVersionGroups.length ? 'No profile versions match this tax type.' : 'No profile versions have been created yet.'}</div>}
        </article>
      )}

      {page === 'business-versions' && (
        <article className="tax-content-card">
          <div className="tax-card-title">
            <div><Building2 size={18}/><h3>Business Profile Version Assignments</h3></div>
          </div>
          {canManage && (
            <div className="tax-business-assignment-controls">
              <label>
                <span>Business</span>
                <select
                  value={assignmentTargetBusinessId}
                  onChange={(event) => {
                    setAssignmentTargetBusinessId(event.target.value)
                    setSelectedGlobalVersionKey('')
                    setGlobalVersionDropdownOpen(false)
                    setBusinessProfileVersionAssignments([])
                    setAssignmentLoadedForBusinessId('')
                    setAssignmentLoading(Boolean(event.target.value))
                  }}
                  disabled={assignmentCatalogLoading || assignmentLoading}
                >
                  <option value="">Select business</option>
                  {assignmentBusinesses.map((business) => (
                    <option key={business.id} value={business.id}>{business.business_name}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Global Profile Version</span>
                <div className="tax-profile-version-select" ref={globalVersionDropdownRef}>
                  <button
                    type="button"
                    className="tax-profile-version-select-trigger"
                    aria-haspopup="listbox"
                    aria-expanded={globalVersionDropdownOpen}
                    disabled={globalVersionDropdownDisabled}
                    onClick={() => setGlobalVersionDropdownOpen((open) => !open)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setGlobalVersionDropdownOpen(false)
                    }}
                  >
                    <span className="tax-profile-version-select-value">
                      {assignmentCatalogLoading
                        ? 'Loading profile versions…'
                        : assignmentLoading
                          ? 'Loading business assignments…'
                          : assignmentLoadedForBusinessId !== assignmentTargetBusinessId
                            ? 'Business assignments unavailable'
                            : selectedGlobalProfileVersion
                              ? `${selectedGlobalProfileVersion.profile_code} v${selectedGlobalProfileVersion.version_number} · ${selectedGlobalProfileVersion.tax_type_name} · ${Number(selectedGlobalProfileVersion.total_rate)}% · Source: ${selectedGlobalProfileVersion.source_business_name}`
                              : availableGlobalProfileVersions.length
                                ? 'Select profile version'
                                : 'No active unassigned versions'}
                    </span>
                    <ChevronDown size={15}/>
                  </button>
                  {globalVersionDropdownOpen && !globalVersionDropdownDisabled && (
                    <div className="tax-profile-version-select-menu" role="listbox" aria-label="Global profile versions">
                      {availableGlobalProfileVersions.map((version) => {
                        const versionKey = `${version.source_business_id}:${version.id}`
                        return (
                          <button
                            type="button"
                            role="option"
                            aria-selected={selectedGlobalVersionKey === versionKey}
                            className="tax-profile-version-select-option"
                            key={versionKey}
                            onClick={() => {
                              setSelectedGlobalVersionKey(versionKey)
                              setGlobalVersionDropdownOpen(false)
                            }}
                          >
                            <span className="tax-profile-version-option-heading">
                              <strong>{version.profile_code} v{version.version_number}</strong>
                              <span>{version.tax_type_name} · {Number(version.total_rate)}%</span>
                              <span className="tax-profile-version-option-source">Source: {version.source_business_name}</span>
                            </span>
                            <span className="tax-profile-version-component-badges">
                              {version.components.map((component) => (
                                <span
                                  className="tax-profile-version-component-badge"
                                  key={`${versionKey}:${component.tax_component_id}`}
                                >
                                  {component.component_code_snapshot} {Number(component.tax_rate)}%
                                </span>
                              ))}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              </label>
              <button
                type="button"
                className="tax-primary-button"
                onClick={() => void addBusinessProfileVersionAssignment()}
                disabled={
                  !canManage
                  || !assignmentTargetBusinessId
                  || assignmentCatalogLoading
                  || assignmentLoading
                  || assignmentLoadedForBusinessId !== assignmentTargetBusinessId
                  || !selectedGlobalProfileVersion
                }
              >
                <Plus size={14}/> Assign Version
              </button>
            </div>
          )}
          {assignmentLoading ? (
            <div className="tax-empty">Loading business assignments…</div>
          ) : showSeparateBusinessAssignments ? (
            <>
              {renderBusinessProfileVersionAssignmentTable(
                activeBusinessProfileVersionAssignments,
                'Active',
              )}
              {renderBusinessProfileVersionAssignmentTable(
                inactiveBusinessProfileVersionAssignments,
                'Inactive',
              )}
              {businessProfileVersionAssignments.length === 0 && (
                <div className="tax-empty">No profile versions are assigned to this business.</div>
              )}
            </>
          ) : businessProfileVersionAssignments.length > 0 ? (
            renderBusinessProfileVersionAssignmentTable(displayedBusinessProfileVersionAssignments)
          ) : (
            <div className="tax-empty">No profile versions are assigned to this business.</div>
          )}
        </article>
      )}

      {versionModalOpen && (
        <div className="tax-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setVersionModalOpen(false)
        }}>
          <section className="tax-version-modal" role="dialog" aria-modal="true" aria-labelledby="tax-version-modal-title">
            <header className="tax-version-modal-heading">
              <div><CalendarDays size={18}/><h3 id="tax-version-modal-title">{editingVersion ? 'Create Next Profile Version' : 'Create Profile Version'}</h3></div>
              <button type="button" className="tax-modal-close" aria-label="Close" onClick={() => setVersionModalOpen(false)}><X size={18}/></button>
            </header>
            <div className="tax-version-form">
              <label>
                <span>Active Tax Profile</span>
                <select value={versionProfileId} disabled={Boolean(editingVersion)} onChange={(event) => {
                  const profileId = event.target.value
                  const selectedProfile = profiles.find((item) => item.id === profileId)
                  setVersionProfileId(profileId)
                  setFreshProfileCode(selectedProfile
                    ? getFreshProfileCode(selectedProfile.profile_code, profiles)
                    : '')
                  setVersionNumber('1')
                  setVersionComponents([])
                  setComponentSearch('')
                  setComponentRate('')
                  setVersionError('')
                }}>
                  <option value="">Select profile</option>
                  {profiles.filter((profile) => profile.is_active).map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.profile_code} · {profile.tax_type_name || 'Tax type unavailable'} · {Number(profile.total_rate)}%
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Version Number</span>
                <input type="number" min="1" step="1" value={versionNumber} disabled/>
              </label>
            </div>
            {!editingVersion && versionProfileId && (
              <p className="tax-version-fresh-profile-note">
                New profile code: <strong>{freshProfileCode}</strong> · starts at version 1
              </p>
            )}
            {versionProfileId && (
              <>
                <div className="tax-version-component-add">
                  <label>
                    <span>Active Tax Component</span>
                    <input
                      list="active-tax-components"
                      value={componentSearch}
                      onChange={(event) => setComponentSearch(event.target.value)}
                      placeholder="Search by code or name"
                    />
                    <datalist id="active-tax-components">
                      {components.filter((component) => component.is_active).map((component) => (
                        <option key={component.id} value={`${component.component_code} — ${component.component_name}`}/>
                      ))}
                    </datalist>
                  </label>
                  <label>
                    <span>Tax Rate (%)</span>
                    <input type="number" min="0" max="100" step="0.0001" value={componentRate} onChange={(event) => setComponentRate(event.target.value)}/>
                  </label>
                  <button type="button" className="tax-primary-button" onClick={addVersionComponent}><Plus size={14}/> Add</button>
                </div>
                <div className="tax-table tax-version-component-table">
                  <table>
                    <thead><tr><th>Component Code</th><th>Component Name</th><th>Tax Rate</th><th>Action</th></tr></thead>
                    <tbody>
                      {versionComponents.map((component) => {
                        const componentIsActive = components.some((item) => item.id === component.tax_component_id && item.is_active)
                        return (
                        <tr key={component.tax_component_id}>
                          <td><strong>{component.component_code}</strong>{!componentIsActive && <span className="tax-version-inactive-component">Inactive</span>}</td>
                          <td>{component.component_name}</td>
                          <td>{component.tax_rate}%</td>
                          <td><button type="button" className="tax-remove-component" aria-label={`Remove ${component.component_name}`} onClick={() => setVersionComponents((current) => current.filter((item) => item.tax_component_id !== component.tax_component_id))}><Trash2 size={15}/><span>Delete</span></button></td>
                        </tr>
                      )})}
                      {versionComponents.length === 0 && <tr><td colSpan={4}>No components added.</td></tr>}
                    </tbody>
                    <tfoot><tr><th colSpan={2}>Component total</th><th>{Number(versionComponents.reduce((sum, item) => sum + item.tax_rate, 0).toFixed(4))}%</th><td>Profile limit: {Number(profiles.find((item) => item.id === versionProfileId)?.total_rate || 0)}%</td></tr></tfoot>
                  </table>
                </div>
              </>
            )}
            {versionError && <div className="tax-alert error" role="alert">{versionError}</div>}
            <footer className="tax-version-modal-actions">
              <button type="button" className="tax-secondary-button" onClick={() => setVersionModalOpen(false)}>Cancel</button>
              <button type="button" className="tax-primary-button" onClick={() => void createVersion()} disabled={!canManage || !versionProfileId || versionComponents.length === 0}>{editingVersion ? 'Create Next Version' : 'Create Version'}</button>
            </footer>
          </section>
        </div>
      )}

      {page === 'assignment' && (
        <article className="tax-content-card">
          <div className="tax-card-title"><div><PackageCheck size={18}/><h3>Product-wise Tax Assignment</h3></div>{canManage&&<button className="tax-primary-button"><Plus size={14}/> Assign Tax</button>}</div>
          <div className="tax-table"><table><thead><tr><th>Product</th><th>Tax Profile</th><th>Tax Rate</th><th>Status</th><th>Action</th></tr></thead><tbody>{assignmentHistory.map((record,index)=>{const item=record as Record<string,unknown>;const assigned=item.new_assignment as Record<string,unknown>|undefined;return <tr key={String(item.id??index)}><td>{String(assigned?.product??'Product')}</td><td>{String(assigned?.tax_profile_version_id?'GST-18':'—')}</td><td>18%</td><td><span className="tax-status-pill active">Active</span></td><td><button className="tax-icon-action"><Pencil size={14}/></button></td></tr>})}</tbody></table></div>
        </article>
      )}

      {page === 'mapping' && (
        <div className="tax-page-grid two">
          <article className="tax-content-card">
            <div className="tax-card-title"><div><Workflow size={18}/><h3>Automatic Mapping</h3></div><label className="tax-switch"><input type="checkbox" checked={mappingEnabled} onChange={()=>setMappingEnabled((value)=>!value)}/><span/></label></div>
            <div className="tax-mapping-rule"><span>Category = Electronics</span><strong>GST-18</strong><b>Priority 1</b></div>
            <div className="tax-mapping-rule"><span>Category = Food</span><strong>GST-5</strong><b>Priority 2</b></div>
          </article>
          <article className="tax-content-card">
            <div className="tax-card-title"><div><Workflow size={18}/><h3>Mapping Preview</h3></div></div>
            <div className="tax-inline-add"><input value={mappingProduct} onChange={(event)=>setMappingProduct(event.target.value)} placeholder="Product ID"/><input value={mappingHsn} onChange={(event)=>setMappingHsn(event.target.value)} placeholder="HSN/SAC"/><button onClick={previewMapping}>Preview</button></div>
            {mappingPreview&&<pre className="tax-preview">{JSON.stringify(mappingPreview,null,2)}</pre>}
          </article>
        </div>
      )}

      {page === 'calculation' && (
        <article className="tax-content-card tax-calculation-card">
          <div className="tax-card-title"><div><Calculator size={18}/><h3>GST Calculation Example</h3></div></div>
          <div className="tax-calculation"><div><span>Product</span><strong>Product C</strong></div><div><span>Price (Excl. Tax)</span><strong>₹1,000.00</strong></div><div><span>GST Rate</span><strong>18%</strong></div><div><span>CGST (9%)</span><strong>₹90.00</strong></div><div><span>SGST (9%)</span><strong>₹90.00</strong></div><div className="total"><span>Total Amount</span><strong>₹1,180.00</strong></div></div>
        </article>
      )}

      {page === 'reports' && (
        <div className="tax-page-grid two">
          <article className="tax-content-card">
            <div className="tax-card-title"><div><Settings size={18}/><h3>Business Tax Settings</h3></div></div>
            {['country','state','region','tax_registration_number','registration_type','tax_jurisdiction','place_of_supply','timezone_name'].map((key)=><label className="tax-setting-row" key={key}><span>{key.replaceAll('_',' ')}</span><input value={String(settings[key]??'')} disabled={!canManage} onChange={(event)=>setSettings((current)=>({...current,[key]:event.target.value}))}/></label>)}
            {canManage&&<button className="tax-primary-button tax-save" onClick={saveSettings}>Update Settings</button>}
          </article>
          <article className="tax-content-card">
            <div className="tax-card-title"><div><FileText size={18}/><h3>Tax Sales Report</h3></div></div>
            {salesReport ? <div className="tax-report-cards">{((salesReport.tax_summary as unknown[])||[]).map((row,index)=>{const item=row as Record<string,unknown>;return <div key={index}><span>{String(item.tax_name??item.tax_code)}</span><strong>₹{Number(item.tax_amount??0).toFixed(2)}</strong><small>{String(item.snapshot_count??0)} snapshots</small></div>})}</div> : <div className="tax-empty">No sales tax report data.</div>}
            <div className="tax-ready"><span>✓</span><strong>Tax System Ready</strong><small>{audit.length} audit records · {schedules.length} schedules</small></div>
          </article>
        </div>
      )}
    </section>
  )
}
