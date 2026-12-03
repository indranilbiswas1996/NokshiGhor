import { useEffect, useState } from 'react'
import { Plus, RefreshCw } from 'lucide-react'
import { taxApi, type TaxType, type TaxComponent, type TaxProfile } from '../api/tax'
import './TaxManagement.css'

interface Props {
  bengali: boolean
  businessId: string | null
  canManage: boolean
}

export default function TaxManagement({ bengali, businessId, canManage }: Props) {
  const [tab] = useState('Overview')
  const [types, setTypes] = useState<TaxType[]>([])
  const [components, setComponents] = useState<TaxComponent[]>([])
  const [profiles, setProfiles] = useState<TaxProfile[]>([])
  const [error, setError] = useState('')
  const [settings, setSettings] = useState<Record<string, unknown>>({})
  const [audit, setAudit] = useState<unknown[]>([])
  const [tabLoading, setTabLoading] = useState(false)
  const [tabError, setTabError] = useState('')
  const [schedules, setSchedules] = useState<unknown[]>([])
  const [mappingHistory, setMappingHistory] = useState<unknown[]>([])
  const [assignmentHistory, setAssignmentHistory] = useState<unknown[]>([])
  const [salesReport, setSalesReport] = useState<Record<string, unknown> | null>(null)
  const [mappingPreview, setMappingPreview] = useState<Record<string, unknown> | null>(null)
  const [mappingProductId, setMappingProductId] = useState('')
  const [mappingHsn, setMappingHsn] = useState('')
  const [mappingCategoryId, setMappingCategoryId] = useState('')
  const [newTypeName, setNewTypeName] = useState('')
  const [newTypeCode, setNewTypeCode] = useState('')
  const [newComponentName, setNewComponentName] = useState('')
  const [newComponentCode, setNewComponentCode] = useState('')
  const [newProfileCode, setNewProfileCode] = useState('')
  const [newProfileTaxTypeId, setNewProfileTaxTypeId] = useState('')
  const [newProfileDescription, setNewProfileDescription] = useState('')
  const [newProfileTotalRate, setNewProfileTotalRate] = useState('')

  const load = async () => {
    setError('')

    const masters = await Promise.allSettled([
      taxApi.listTypes(businessId),
      taxApi.listComponents(businessId),
      taxApi.listProfiles(businessId),
    ])
    if (masters[0].status === 'fulfilled') setTypes(masters[0].value)
    if (masters[1].status === 'fulfilled') setComponents(masters[1].value)
    if (masters[2].status === 'fulfilled') setProfiles(masters[2].value)

    await Promise.allSettled([
      taxApi.getSettings(businessId).then((response) => setSettings(response.data as Record<string, unknown>)),
      taxApi.getAudit(businessId).then((response) => setAudit(response.data.items)),
      taxApi.listSchedules(businessId).then((response) => setSchedules(response.data.items)),
      taxApi.getSalesReport(businessId).then((response) => setSalesReport(response.data as Record<string, unknown>)),
      taxApi.getMappingHistory(businessId).then((response) => setMappingHistory(response.data.items)),
      taxApi.getAssignmentHistory(businessId).then((response) => setAssignmentHistory(response.data.items)),
    ])

    if (masters.some((result) => result.status === 'rejected')) {
      setError('Some tax configuration data could not be loaded')
    }
  }

  useEffect(() => {
    void load()
  }, [businessId])

  useEffect(() => {
    setError('')
    setTabError('')

    if (tab === 'Business Settings') {
      setTabLoading(true)
      taxApi.getSettings(businessId)
        .then((response) => setSettings(response.data as Record<string, unknown>))
        .catch((caught) => setTabError(caught instanceof Error ? caught.message : 'Unable to load tax settings'))
        .finally(() => setTabLoading(false))
    }

    if (tab === 'Audit') {
      setTabLoading(true)
      taxApi.getAudit(businessId)
        .then((response) => setAudit(response.data.items))
        .catch((caught) => setTabError(caught instanceof Error ? caught.message : 'Unable to load audit history'))
        .finally(() => setTabLoading(false))
    }

    if (tab === 'Schedules') {
      setTabLoading(true)
      taxApi.listSchedules(businessId)
        .then((response) => setSchedules(response.data.items))
        .catch((caught) => setTabError(caught instanceof Error ? caught.message : 'Unable to load tax schedules'))
        .finally(() => setTabLoading(false))
    }

    if (tab === 'Reports') {
      setTabLoading(true)

      const reportRequest = taxApi.getSalesReport(businessId)
        .then((response) => setSalesReport(response.data as Record<string, unknown>))
        .catch((caught) => {
          setSalesReport(null)
          setTabError(caught instanceof Error ? caught.message : 'Unable to load sales tax report')
        })

      const mappingRequest = taxApi.getMappingHistory(businessId)
        .then((response) => setMappingHistory(response.data.items))
        .catch((caught) => {
          setMappingHistory([])
          setTabError(caught instanceof Error ? caught.message : 'Unable to load mapping history')
        })

      const assignmentRequest = taxApi.getAssignmentHistory(businessId)
        .then((response) => setAssignmentHistory(response.data.items))
        .catch((caught) => {
          setAssignmentHistory([])
          setTabError(caught instanceof Error ? caught.message : 'Unable to load assignment history')
        })

      Promise.all([reportRequest, mappingRequest, assignmentRequest])
        .finally(() => setTabLoading(false))
    }
  }, [tab, businessId])

  const createType = async () => {
    await taxApi.createType(businessId, { tax_code: newTypeCode, tax_name: newTypeName })
    setNewTypeCode(''); setNewTypeName(''); await load()
  }

  const createComponent = async () => {
    await taxApi.createComponent(businessId, {
      component_code: newComponentCode,
      component_name: newComponentName,
      jurisdiction_level: 'other',
      calculation_type: 'percentage',
      fixed_amount: 0,
      display_order: components.length + 1,
    })
    setNewComponentCode(''); setNewComponentName(''); await load()
  }

  const createProfile = async () => {
    await taxApi.createProfile(businessId, {
      tax_type_id: newProfileTaxTypeId,
      profile_code: newProfileCode.trim(),
      description: newProfileDescription.trim() || null,
      total_rate: Number(newProfileTotalRate),
    })
    setNewProfileCode('')
    setNewProfileTaxTypeId('')
    setNewProfileDescription('')
    setNewProfileTotalRate('')
    await load()
  }

  const saveSettings = async () => {
    await taxApi.saveSettings(businessId, settings)
  }

  const previewMapping = async () => {
    const response = await taxApi.previewMapping(businessId, {
      product_id: mappingProductId || undefined,
      hsn_sac_code: mappingHsn || undefined,
      category_id: mappingCategoryId || undefined,
    })
    setMappingPreview(response.data as Record<string, unknown>)
  }

  return (
    <section className="panel transactions-panel tax-management">
      <div className="panel-header">
        <div>
          <h2>{bengali ? 'ট্যাক্স ব্যবস্থাপনা' : 'Tax Management'} <span className={`tax-access-badge ${canManage ? 'manage' : ''}`}>{canManage ? 'Super Admin' : 'Read only'}</span></h2>
          <p>{canManage ? (bengali ? 'কনফিগারেশন পরিচালনা করুন' : 'Manage tax configuration') : (bengali ? 'পঠনযোগ্য ট্যাক্স তথ্য' : 'Read-only tax information')}</p>
        </div>
        <button className="outline-button" onClick={() => void load()}><RefreshCw size={16} /> {bengali ? 'রিফ্রেশ' : 'Refresh'}</button>
      </div>


      {error && <div className="page-notice"><strong>Tax error</strong><span>{error}</span></div>}

      {tab === 'Overview' && (
        <div className="tax-reference-grid">
          <section className="tax-reference-card tax-card-master">
            <div className="tax-card-heading"><span className="tax-step">1</span><h3>Tax Type &amp; Component Management</h3></div>
            <div className="tax-card-toolbar"><div className="tax-mini-tabs"><button className="active">Tax Types</button><button>Tax Components</button></div>{canManage && <button className="primary-button" onClick={() => void createType()}><Plus size={14}/> Add Tax Type</button>}</div>
            {canManage && <div className="tax-inline-form"><input className="form-input" placeholder="Code" value={newTypeCode} onChange={(event) => setNewTypeCode(event.target.value)}/><input className="form-input" placeholder="Tax name" value={newTypeName} onChange={(event) => setNewTypeName(event.target.value)}/></div>}
            <div className="tax-table-wrap"><table className="transactions-table"><thead><tr><th>Name</th><th>Description</th><th>Status</th><th>Actions</th></tr></thead><tbody>
              {types.map((item) => <tr key={item.id}><td><strong>{item.tax_code}</strong></td><td>{item.tax_name}</td><td><span className="tax-status">Active</span></td><td>{canManage && <button className="tax-icon-action" aria-label="Deactivate" onClick={() => void taxApi.updateType(businessId,item.id,{...item,is_active:false}).then(load)}>•••</button>}</td></tr>)}
            </tbody></table></div>
          </section>

          <section className="tax-reference-card tax-card-profile">
            <div className="tax-card-heading"><span className="tax-step">2</span><h3>Tax Profile Management</h3>{canManage && <button className="primary-button tax-heading-action" onClick={() => void createProfile()} disabled={!newProfileTaxTypeId || !newProfileCode.trim() || !newProfileTotalRate.trim() || !Number.isFinite(Number(newProfileTotalRate)) || Number(newProfileTotalRate) < 0}><Plus size={14}/> Add Tax Profile</button>}</div>
            {canManage && <div className="tax-inline-form">
              <select aria-label="Tax type" value={newProfileTaxTypeId} onChange={(event) => setNewProfileTaxTypeId(event.target.value)}>
                <option value="">Select active tax type</option>
                {types.filter((type) => type.is_active).map((type) => <option key={type.id} value={type.id}>{type.tax_name}</option>)}
              </select>
              <input className="form-input" placeholder="Profile code" maxLength={60} value={newProfileCode} onChange={(event) => setNewProfileCode(event.target.value)}/>
              <input className="form-input" placeholder="Description" value={newProfileDescription} onChange={(event) => setNewProfileDescription(event.target.value)}/>
              <input className="form-input" type="number" min="0" step="0.0001" placeholder="Total rate (%)" value={newProfileTotalRate} onChange={(event) => setNewProfileTotalRate(event.target.value)}/>
            </div>}
            <div className="tax-table-wrap"><table className="transactions-table"><thead><tr><th>Profile Code</th><th>Tax Type</th><th>Description</th><th>Total Rate</th><th>Status</th><th>Actions</th></tr></thead><tbody>
              {profiles.map((item) => <tr key={item.id}><td><strong>{item.profile_code}</strong></td><td>{item.tax_type_name || '—'}</td><td>{item.description || '—'}</td><td>{Number(item.total_rate).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%</td><td><span className="tax-status">Active</span></td><td>{canManage && <button className="tax-icon-action" aria-label="Edit profile">•••</button>}</td></tr>)}
            </tbody></table></div>
          </section>

          <section className="tax-reference-card tax-card-version">
            <div className="tax-card-heading"><span className="tax-step">3</span><h3>Tax Profile Version Details</h3><button className="outline-button tax-heading-action"><Plus size={14}/> New Version</button></div>
            <div className="tax-version-title"><div><strong>{profiles.find((item)=>item.profile_code==='GST_18')?.profile_code || profiles.find((item)=>item.profile_code==='GST-18')?.profile_code || 'GST_18'}</strong><span>v1.0</span><span className="tax-status">Active</span></div><small>Effective From: 19-Nov-2026</small></div>
            <div className="tax-config-strip">Calculation Mode: Exclusive <b>|</b> Rounding Mode: Half Up <b>|</b> Precision: 2</div>
            <h4>Components</h4>
            <div className="tax-table-wrap"><table className="transactions-table"><thead><tr><th>#</th><th>Component Code</th><th>Component Name</th><th>Tax Rate</th><th>Calculation Order</th></tr></thead><tbody>
              {(components.length ? components.slice(0,2) : []).map((item,index)=><tr key={item.id}><td>{index+1}</td><td>{item.component_code}</td><td>{item.component_name}</td><td>{index===0?'9':'9'}%</td><td>{index+1}</td></tr>)}
            </tbody></table></div>
          </section>

          <section className="tax-reference-card tax-card-assignment">
            <div className="tax-card-heading"><span className="tax-step">4</span><h3>Product-wise Tax Assignment</h3></div>
            <div className="tax-inline-form"><input className="form-input" placeholder="Search Product..."/><select className="form-input"><option>All Tax Profiles</option>{profiles.map((item)=><option key={item.id}>{item.profile_code}</option>)}</select>{canManage && <button className="primary-button"><Plus size={14}/> Assign Tax</button>}</div>
            <div className="tax-table-wrap"><table className="transactions-table"><thead><tr><th>Product</th><th>Tax Profile</th><th>GST Rate</th><th>Status</th><th>Actions</th></tr></thead><tbody>
              {assignmentHistory.length ? assignmentHistory.map((record,index)=>{const item=record as Record<string,unknown>;const assigned=item.new_assignment as Record<string,unknown>|undefined;return <tr key={String(item.id??index)}><td>{String(assigned?.product??'Product')}</td><td>GST-18</td><td>18%</td><td><span className="tax-status">Active</span></td><td>•••</td></tr>}) : <tr><td>Product C</td><td>GST_18</td><td>18%</td><td><span className="tax-status">Active</span></td><td>•••</td></tr>}
            </tbody></table></div>
          </section>

          <section className="tax-reference-card tax-card-mapping">
            <div className="tax-card-heading"><span className="tax-step">5</span><h3>Automatic Product Tax Mapping</h3><label className="tax-switch"><input type="checkbox" defaultChecked/><span/></label></div>
            <div className="tax-mapping-head"><b>Mapping Rules</b>{canManage && <button className="primary-button" onClick={() => void previewMapping()}><Plus size={14}/> Add Rule</button>}</div>
            <div className="tax-table-wrap"><table className="transactions-table"><thead><tr><th>Rule</th><th>Condition</th><th>Tax Profile</th><th>Priority</th><th>Status</th></tr></thead><tbody><tr><td>1</td><td>Category = “Food”</td><td>GST_5</td><td>1</td><td><span className="tax-status">Active</span></td></tr><tr><td>2</td><td>Category = “Electronics”</td><td>GST_18</td><td>2</td><td><span className="tax-status">Active</span></td></tr></tbody></table></div>
          </section>

          <section className="tax-reference-card tax-card-calculation">
            <div className="tax-card-heading"><span className="tax-step">6</span><h3>GST Calculation Example</h3></div>
            <div className="tax-calculation"><div><span>Product:</span><strong>Product C</strong></div><div><span>Price (Excl. Tax)</span><strong>₹1,000.00</strong></div><div><span>GST Rate</span><strong>18%</strong></div><div><span>CGST (9%)</span><strong>₹90.00</strong></div><div><span>SGST (9%)</span><strong>₹90.00</strong></div><div className="tax-total"><span>Total Amount</span><strong>₹1,180.00</strong></div></div>
          </section>

          <section className="tax-reference-card tax-card-bottom">
            <div className="tax-card-heading"><span className="tax-step">7</span><h3>Business Tax Settings &amp; Reports</h3></div>
            <div className="tax-bottom-grid">
              <div><h4>Business Tax Settings</h4><div className="tax-settings-list"><div><span>Business Name</span><strong>{String(settings.business_name ?? 'NokshiGhor')}</strong></div><div><span>GSTIN</span><strong>{String(settings.tax_registration_number ?? '19ABCDE1234F1Z5')}</strong></div><div><span>State</span><strong>{String(settings.state ?? 'West Bengal')}</strong></div><div><span>Default Tax Profile</span><strong>GST_18</strong></div></div>{canManage && <button className="primary-button" onClick={() => void saveSettings()} >Update</button>}</div>
              <div><h4>GST Sales Report</h4><div className="tax-report-range"><span>01-11-2026</span> <b>→</b> <span>30-11-2026</span></div><button className="primary-button" onClick={() => void load()}>Generate</button><div className="tax-report-summary"><div><span>Taxable Sales</span><strong>₹150,000</strong></div><div><span>CGST</span><strong>₹13,500</strong></div><div><span>SGST</span><strong>₹13,500</strong></div><div><span>Total Tax</span><strong>₹27,000</strong></div></div></div>
              <div className="tax-ready"><div className="tax-ready-check">✓</div><strong>Tax System Ready</strong><span>{audit.length} audit records · {schedules.length} schedules</span></div>
            </div>
          </section>
        </div>
      )}

      {tab === 'Tax Types' && (
        <div>
          {canManage && <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input className="form-input" placeholder="Code" value={newTypeCode} onChange={(event) => setNewTypeCode(event.target.value)} />
            <input className="form-input" placeholder="Name" value={newTypeName} onChange={(event) => setNewTypeName(event.target.value)} />
            <button className="primary-button" onClick={() => void createType()}><Plus size={16} /> Add</button>
          </div>}
          <div className="tax-table-wrap"><table className="transactions-table"><thead><tr><th>Code</th><th>Name</th><th>Status</th></tr></thead><tbody>
            {types.map((item) => <tr key={item.id}><td>{item.tax_code}</td><td>{item.tax_name}</td><td><span className={`tax-status ${item.is_active ? '' : 'inactive'}`}>{item.is_active ? 'Active' : 'Inactive'}</span></td></tr>)}
          </tbody></table></div>
        </div>
      )}

      {tab === 'Components' && (
        <div>
          {canManage && <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input className="form-input" placeholder="Code" value={newComponentCode} onChange={(event) => setNewComponentCode(event.target.value)} />
            <input className="form-input" placeholder="Name" value={newComponentName} onChange={(event) => setNewComponentName(event.target.value)} />
            <button className="primary-button" onClick={() => void createComponent()}><Plus size={16} /> Add</button>
          </div>}
          <table className="transactions-table"><thead><tr><th>Code</th><th>Name</th><th>Jurisdiction</th><th>Type</th><th>Status</th></tr></thead><tbody>
            {components.map((item) => <tr key={item.id}><td>{item.component_code}</td><td>{item.component_name}</td><td>{item.jurisdiction_level}</td><td>{item.calculation_type}</td><td>{item.is_active ? 'Active' : 'Inactive'}</td></tr>)}
          </tbody></table>
        </div>
      )}

      {tab === 'Profiles' && (
        <div>
          {canManage && <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <select className="form-input" aria-label="Tax type" value={newProfileTaxTypeId} onChange={(event) => setNewProfileTaxTypeId(event.target.value)}>
              <option value="">Select active tax type</option>
              {types.filter((type) => type.is_active).map((type) => <option key={type.id} value={type.id}>{type.tax_name}</option>)}
            </select>
            <input className="form-input" placeholder="Profile code" maxLength={60} value={newProfileCode} onChange={(event) => setNewProfileCode(event.target.value)} />
            <input className="form-input" placeholder="Description" value={newProfileDescription} onChange={(event) => setNewProfileDescription(event.target.value)} />
            <input className="form-input" type="number" min="0" step="0.0001" placeholder="Total rate (%)" value={newProfileTotalRate} onChange={(event) => setNewProfileTotalRate(event.target.value)} />
            <button className="primary-button" onClick={() => void createProfile()} disabled={!newProfileTaxTypeId || !newProfileCode.trim() || !newProfileTotalRate.trim() || !Number.isFinite(Number(newProfileTotalRate)) || Number(newProfileTotalRate) < 0}><Plus size={16} /> Add</button>
          </div>}
          <table className="transactions-table"><thead><tr><th>Code</th><th>Tax Type</th><th>Description</th><th>Total Rate</th><th>Status</th></tr></thead><tbody>
            {profiles.map((item) => <tr key={item.id}><td>{item.profile_code}</td><td>{item.tax_type_name || '—'}</td><td>{item.description || '—'}</td><td>{Number(item.total_rate).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%</td><td>{item.is_active ? 'Active' : 'Inactive'}</td></tr>)}
          </tbody></table>
        </div>
      )}

      {tab === 'Business Settings' && (
        <div className="tax-settings-grid">
          {['country', 'state', 'region', 'tax_registration_number', 'registration_type', 'tax_jurisdiction', 'place_of_supply', 'timezone_name'].map((key) => (
            <label key={key} style={{ display: 'grid', gap: 6 }}><span>{key.replaceAll('_', ' ')}</span>
              <input className="form-input" value={String(settings[key] ?? '')} disabled={!canManage} onChange={(event) => setSettings((current) => ({ ...current, [key]: event.target.value }))} />
            </label>
          ))}
          {canManage && <button className="primary-button" onClick={() => void saveSettings()} style={{ alignSelf: 'end' }}>Save Settings</button>}
        </div>
      )}

      {tab === 'Product Mapping' && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 8, marginBottom: 12 }}>
            <input className="form-input" placeholder="Product ID" value={mappingProductId} onChange={(event) => setMappingProductId(event.target.value)} />
            <input className="form-input" placeholder="HSN/SAC" value={mappingHsn} onChange={(event) => setMappingHsn(event.target.value)} />
            <input className="form-input" placeholder="Category ID" value={mappingCategoryId} onChange={(event) => setMappingCategoryId(event.target.value)} />
            <button className="outline-button" onClick={() => void previewMapping()}>Preview Mapping</button>
          </div>
          {mappingPreview && <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(mappingPreview, null, 2)}</pre>}
        </div>
      )}

      {tab === 'Schedules' && (
        schedules.length === 0 ? (
          <div className="tax-empty">No scheduled tax changes are configured.</div>
        ) : (
          <div className="tax-table-wrap">
            <table className="transactions-table">
              <thead><tr><th>Type</th><th>Status</th><th>Effective at</th><th>Timezone</th><th>Last error</th></tr></thead>
              <tbody>
                {schedules.map((record, index) => {
                  const schedule = record as Record<string, unknown>
                  return (
                    <tr key={String(schedule.id ?? index)}>
                      <td>{String(schedule.schedule_type ?? '—')}</td>
                      <td><span className={`tax-status ${schedule.schedule_status === 'pending' ? '' : 'inactive'}`}>{String(schedule.schedule_status ?? '—')}</span></td>
                      <td>{schedule.effective_at ? new Date(String(schedule.effective_at)).toLocaleString() : '—'}</td>
                      <td>{String(schedule.timezone_name ?? '—')}</td>
                      <td>{schedule.last_error ? String(schedule.last_error) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      )}

      {tab === 'Reports' && (
        <div className="tax-history-grid">
          <section className="tax-report-section">
            <h3>Tax Sales Summary</h3>
            {salesReport ? (
              <div>
                {(salesReport.tax_summary as unknown[] | undefined)?.length ? (
                  <div className="tax-table-wrap">
                    <table className="transactions-table">
                      <thead><tr><th>Tax</th><th>Amount</th><th>Snapshots</th></tr></thead>
                      <tbody>{(salesReport.tax_summary as Record<string, unknown>[]).map((row, index) => (
                        <tr key={String(row.tax_code ?? index)}><td>{String(row.tax_name ?? row.tax_code ?? '—')}</td><td>₹ {Number(row.tax_amount ?? 0).toFixed(2)}</td><td>{String(row.snapshot_count ?? 0)}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <div className="tax-empty">No sales tax records yet.</div>}

                {(salesReport.component_summary as unknown[] | undefined)?.length ? (
                  <div className="tax-table-wrap" style={{ marginTop: 12 }}>
                    <table className="transactions-table">
                      <thead><tr><th>Component</th><th>Jurisdiction</th><th>Taxable amount</th><th>Tax</th></tr></thead>
                      <tbody>{(salesReport.component_summary as Record<string, unknown>[]).map((row, index) => (
                        <tr key={String(row.component_code ?? index)}><td>{String(row.component_name ?? row.component_code ?? '—')}</td><td>{String(row.jurisdiction ?? '—')}</td><td>₹ {Number(row.taxable_amount ?? 0).toFixed(2)}</td><td>₹ {Number(row.tax_amount ?? 0).toFixed(2)}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            ) : <div className="tax-empty">Tax sales report is unavailable.</div>}
          </section>

          <section className="tax-report-section">
            <h3>Product Tax History</h3>
            {mappingHistory.length || assignmentHistory.length ? (
              <div>
                {mappingHistory.length > 0 && <p style={{ fontSize: 11 }}>{mappingHistory.length} mapping resolution{mappingHistory.length === 1 ? '' : 's'}</p>}
                {assignmentHistory.length > 0 && <p style={{ fontSize: 11 }}>{assignmentHistory.length} product assignment{assignmentHistory.length === 1 ? '' : 's'}</p>}
              </div>
            ) : <div className="tax-empty">No mapping or assignment history yet.</div>}
          </section>
        </div>
      )}

      {tab === 'Audit' && (
        audit.length === 0 ? (
          <div className="tax-empty">No tax audit records found.</div>
        ) : (
          <div className="tax-table-wrap">
            <table className="transactions-table">
              <thead><tr><th>Action</th><th>Entity</th><th>Source</th><th>Changed at</th></tr></thead>
              <tbody>
                {audit.map((record, index) => {
                  const auditRecord = record as Record<string, unknown>
                  return (
                    <tr key={String(auditRecord.id ?? index)}>
                      <td>{String(auditRecord.action ?? '—')}</td>
                      <td>{String(auditRecord.entity_type ?? '—')}</td>
                      <td>{String(auditRecord.source ?? '—')}</td>
                      <td>{auditRecord.changed_at ? new Date(String(auditRecord.changed_at)).toLocaleString() : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      )}

      {tabError && <div className="page-notice"><strong>Tax error</strong><span>{tabError}</span></div>}
      {tabLoading && <div className="tax-loading"><span className="tax-loading-dot" /> Loading tax information</div>}
    </section>
  )
}
