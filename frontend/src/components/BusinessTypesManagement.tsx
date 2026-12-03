import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { Check, LoaderCircle, Pencil, Plus, Power, Save, X } from 'lucide-react'
import { superAdminApi, type ManagedBusinessType } from '../api/superAdmin'
import './BusinessTypesManagement.css'

interface BusinessTypesManagementProps {
  bengali: boolean
  onBusinessTypeNameUpdated: (code: string, name: string) => void
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function createBusinessTypeCode(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/g, '')
}

export default function BusinessTypesManagement({
  bengali,
  onBusinessTypeNameUpdated,
}: BusinessTypesManagementProps) {
  const [businessTypes, setBusinessTypes] = useState<ManagedBusinessType[]>([])
  const [name, setName] = useState('')
  const [editingCode, setEditingCode] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [busyCode, setBusyCode] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadBusinessTypes = useCallback(async () => {
    setError('')
    try {
      const response = await superAdminApi.getManagedBusinessTypes()
      setBusinessTypes(response.business_types)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBusinessTypes()
  }, [loadBusinessTypes])

  const addBusinessType = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const code = createBusinessTypeCode(name)
    if (!code) {
      setError(bengali ? 'ইংরেজি অক্ষর বা সংখ্যা দিয়ে ধরনটির নাম দিন।' : 'Enter a name that contains English letters or numbers.')
      return
    }

    setCreating(true)
    setError('')
    setNotice('')
    try {
      const created = await superAdminApi.createBusinessType({
        code,
        name: name.trim(),
      })
      setNotice(
        bengali
          ? `${created.name} ব্যবসার ধরন যোগ করা হয়েছে।`
          : `${created.name} was added as a business type.`,
      )
      setName('')
      await loadBusinessTypes()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setCreating(false)
    }
  }

  const saveBusinessType = async (code: string) => {
    if (!editingName.trim()) {
      setError(bengali ? 'ব্যবসার ধরনের নাম দিতে হবে।' : 'Business type name is required.')
      return
    }

    setBusyCode(code)
    setError('')
    setNotice('')
    try {
      const updated = await superAdminApi.updateBusinessType(code, editingName.trim())
      onBusinessTypeNameUpdated(code, updated.name)
      setNotice(
        bengali
          ? `${updated.name} আপডেট করা হয়েছে।`
          : `${updated.name} was updated.`,
      )
      setEditingCode(null)
      setEditingName('')
      await loadBusinessTypes()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyCode(null)
    }
  }

  const toggleBusinessType = async (businessType: ManagedBusinessType) => {
    const nextActive = !businessType.is_active
    const prompt = businessType.is_active
      ? `${businessType.name} will no longer be available for new businesses. Existing businesses using it (${businessType.business_count}) will not be changed. Continue?`
      : `Make ${businessType.name} available for new businesses?`
    if (!window.confirm(prompt)) return

    setBusyCode(businessType.code)
    setError('')
    setNotice('')
    try {
      const updated = await superAdminApi.setBusinessTypeActive(
        businessType.code,
        nextActive,
      )
      setNotice(
        bengali
          ? `${updated.name} ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে। বিদ্যমান ব্যবসা অপরিবর্তিত থাকবে।`
          : `${updated.name} is now ${nextActive ? 'active' : 'inactive'}. Existing businesses remain unchanged.`,
      )
      await loadBusinessTypes()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyCode(null)
    }
  }

  const generatedCode = createBusinessTypeCode(name)

  return (
    <section className="business-types-page">
      <header className="business-types-heading">
        <div>
          <div className="eyebrow">{bengali ? 'প্ল্যাটফর্ম সেটআপ' : 'PLATFORM SETUP'}</div>
          <h1>{bengali ? 'ব্যবসার ধরন' : 'Business Types'}</h1>
          <p>
            {bengali
              ? 'ব্যবসা তৈরির সময় কোন ধরনগুলো বেছে নেওয়া যাবে তা পরিচালনা করুন।'
              : 'Manage the business types available when creating a business.'}
          </p>
        </div>
      </header>

      <div className="business-types-info">
        <Power size={17} />
        <p>
          {bengali
            ? 'কোনো ধরন নিষ্ক্রিয় করলে সেটি নতুন ব্যবসার জন্য লুকানো হবে। সেই ধরন ব্যবহার করা বিদ্যমান ব্যবসাগুলো অপরিবর্তিত থাকবে।'
            : 'Deactivating a type hides it from new business creation only. Existing businesses using that type remain unchanged.'}
        </p>
      </div>

      {error && <div className="business-types-alert error" role="alert">{error}</div>}
      {notice && <div className="business-types-alert success" role="status">{notice}</div>}

      <form className="business-types-create" onSubmit={(event) => void addBusinessType(event)}>
        <div>
          <h2>{bengali ? 'ব্যবসার ধরন যোগ করুন' : 'Add a business type'}</h2>
          <p>{bengali ? 'কোডটি নাম থেকে তৈরি হবে এবং পরে পরিবর্তন করা যাবে না।' : 'The code is generated from the name and remains stable after creation.'}</p>
        </div>
        <label>
          <span>{bengali ? 'নাম' : 'Name'}</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            placeholder={bengali ? 'যেমন: কম্পিউটার' : 'For example, Computer'}
            required
          />
        </label>
        <div className="business-types-code-preview">
          <span>{bengali ? 'কোড' : 'Code'}</span>
          <code>{generatedCode || '—'}</code>
        </div>
        <button type="submit" className="primary-button" disabled={creating || !generatedCode}>
          {creating ? <LoaderCircle size={16} className="business-types-spin" /> : <Plus size={16} />}
          {creating
            ? (bengali ? 'যোগ হচ্ছে…' : 'Adding…')
            : (bengali ? 'ধরন যোগ করুন' : 'Add type')}
        </button>
      </form>

      <section className="business-types-card">
        <div className="business-types-card-heading">
          <div>
            <h2>{bengali ? 'ব্যবসার ধরন মাস্টার' : 'Business type master'}</h2>
            <p>
              {loading
                ? (bengali ? 'লোড হচ্ছে…' : 'Loading business types…')
                : `${businessTypes.length} ${bengali ? 'টি ধরন' : 'types'}`}
            </p>
          </div>
        </div>
        {loading ? (
          <div className="business-types-empty">{bengali ? 'লোড হচ্ছে…' : 'Loading business types…'}</div>
        ) : businessTypes.length === 0 ? (
          <div className="business-types-empty">{bengali ? 'কোনো ব্যবসার ধরন পাওয়া যায়নি।' : 'No business types found.'}</div>
        ) : (
          <div className="business-types-list">
            {businessTypes.map((businessType) => (
              <article className="business-type-item" key={businessType.code}>
                <div className="business-type-item-heading">
                  {editingCode === businessType.code ? (
                    <input
                      className="business-types-edit-input"
                      value={editingName}
                      onChange={(event) => setEditingName(event.target.value)}
                      maxLength={100}
                      aria-label={bengali ? 'ব্যবসার ধরন সম্পাদনা' : 'Edit business type name'}
                    />
                  ) : (
                    <strong className="business-types-name">{businessType.name}</strong>
                  )}
                  <span className={`business-types-status ${businessType.is_active ? 'active' : 'inactive'}`}>
                    {businessType.is_active
                      ? (bengali ? 'সক্রিয়' : 'Active')
                      : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                  </span>
                </div>
                <dl className="business-type-details">
                  <div>
                    <dt>{bengali ? 'কোড' : 'Code'}</dt>
                    <dd><code>{businessType.code}</code></dd>
                  </div>
                  <div>
                    <dt>{bengali ? 'বিদ্যমান ব্যবসা' : 'Existing businesses'}</dt>
                    <dd>{businessType.business_count}</dd>
                  </div>
                </dl>
                <div className="business-type-actions">
                  <div className="business-types-actions">
                    {editingCode === businessType.code ? (
                      <>
                        <button
                          type="button"
                          className="business-types-icon-action save"
                          onClick={() => void saveBusinessType(businessType.code)}
                          disabled={busyCode === businessType.code}
                          aria-label={bengali ? 'সংরক্ষণ করুন' : 'Save name'}
                          title={bengali ? 'সংরক্ষণ করুন' : 'Save name'}
                        >
                          {busyCode === businessType.code
                            ? <LoaderCircle size={15} className="business-types-spin" />
                            : <Save size={15} />}
                        </button>
                        <button
                          type="button"
                          className="business-types-icon-action"
                          onClick={() => {
                            setEditingCode(null)
                            setEditingName('')
                          }}
                          disabled={busyCode === businessType.code}
                          aria-label={bengali ? 'বাতিল' : 'Cancel edit'}
                          title={bengali ? 'বাতিল' : 'Cancel'}
                        >
                          <X size={15} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="business-types-icon-action"
                        onClick={() => {
                          setEditingCode(businessType.code)
                          setEditingName(businessType.name)
                          setError('')
                        }}
                        disabled={busyCode === businessType.code}
                        aria-label={`${bengali ? 'সম্পাদনা' : 'Edit'} ${businessType.name}`}
                        title={bengali ? 'সম্পাদনা' : 'Edit'}
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`business-types-toggle ${businessType.is_active ? 'deactivate' : 'activate'}`}
                      onClick={() => void toggleBusinessType(businessType)}
                      disabled={busyCode === businessType.code || editingCode === businessType.code}
                    >
                      {businessType.is_active
                        ? <><Power size={14} />{bengali ? 'নিষ্ক্রিয়' : 'Deactivate'}</>
                        : <><Check size={14} />{bengali ? 'সক্রিয়' : 'Activate'}</>}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  )
}
