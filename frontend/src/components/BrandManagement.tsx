import { useEffect, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { Check, LoaderCircle, Pencil, Plus, Power, Save, Search, X } from 'lucide-react'
import { brandsApi, type BusinessBrand } from '../api/brands'
import { superAdminApi, type ManagedBusiness } from '../api/superAdmin'
import './BrandManagement.css'

interface BrandManagementProps {
  bengali: boolean
  canManage: boolean
  canSelectBusiness: boolean
  businessId: string | null
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default function BrandManagement({
  bengali,
  canManage,
  canSelectBusiness,
  businessId,
}: BrandManagementProps) {
  const [businesses, setBusinesses] = useState<ManagedBusiness[]>([])
  const [selectedBusinessId, setSelectedBusinessId] = useState(businessId ?? '')
  const [brands, setBrands] = useState<BusinessBrand[]>([])
  const [brandName, setBrandName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [searchText, setSearchText] = useState('')
  const [businessesLoading, setBusinessesLoading] = useState(canSelectBusiness)
  const [brandsLoading, setBrandsLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [busyBrandId, setBusyBrandId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!canSelectBusiness) return

    let current = true
    void superAdminApi.getBusinesses()
      .then((response) => {
        if (!current) return
        const activeBusinesses = response.businesses.filter(
          (business) => business.status === 'active',
        )
        setBusinesses(activeBusinesses)
        if (activeBusinesses.length === 0) setBrandsLoading(false)
        setSelectedBusinessId((selected) => (
          activeBusinesses.some((business) => business.id === selected)
            ? selected
            : activeBusinesses[0]?.id ?? ''
        ))
      })
      .catch((requestError: unknown) => {
        if (current) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (current) setBusinessesLoading(false)
      })

    return () => {
      current = false
    }
  }, [canSelectBusiness])

  useEffect(() => {
    if (!selectedBusinessId) return

    let current = true
    void brandsApi.getBusinessBrands(selectedBusinessId)
      .then((response) => {
        if (current) setBrands(response.brands)
      })
      .catch((requestError: unknown) => {
        if (current) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (current) setBrandsLoading(false)
      })

    return () => {
      current = false
    }
  }, [selectedBusinessId])

  const addBrand = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedBusinessId) return

    setCreating(true)
    setError('')
    setNotice('')
    try {
      const created = await brandsApi.createBrand(selectedBusinessId, brandName.trim())
      setBrands((current) => [...current, created])
      setBrandName('')
      setNotice(bengali ? 'ব্র্যান্ড যোগ করা হয়েছে।' : 'Brand added.')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setCreating(false)
    }
  }

  const saveBrand = async (event: FormEvent<HTMLFormElement>, brandId: string) => {
    event.preventDefault()
    if (!selectedBusinessId || !editingName.trim()) return

    setBusyBrandId(brandId)
    setError('')
    setNotice('')
    try {
      const updated = await brandsApi.updateBrand(
        selectedBusinessId,
        brandId,
        editingName.trim(),
      )
      setBrands((current) => current.map((brand) => (
        brand.id === updated.id ? updated : brand
      )))
      setEditingId(null)
      setNotice(bengali ? 'ব্র্যান্ড আপডেট করা হয়েছে।' : 'Brand updated.')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyBrandId(null)
    }
  }

  const toggleBrand = async (brand: BusinessBrand) => {
    if (!selectedBusinessId) return
    const nextActive = !brand.is_active
    const prompt = nextActive
      ? (bengali ? `${brand.brand_name} ব্র্যান্ডটি সক্রিয় করবেন?` : `Activate ${brand.brand_name}?`)
      : (bengali
        ? `${brand.brand_name} ব্র্যান্ডটি নিষ্ক্রিয় করলে এটি আর সক্রিয় ব্র্যান্ডের তালিকায় দেখা যাবে না। চালিয়ে যাবেন?`
        : `Deactivating ${brand.brand_name} hides it from active brand lists. Continue?`)
    if (!window.confirm(prompt)) return

    setBusyBrandId(brand.id)
    setError('')
    setNotice('')
    try {
      const updated = await brandsApi.setBrandActive(
        selectedBusinessId,
        brand.id,
        nextActive,
      )
      setBrands((current) => current.map((item) => (
        item.id === updated.id ? updated : item
      )))
      setNotice(bengali
        ? `${updated.brand_name} ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে।`
        : `${updated.brand_name} is now ${nextActive ? 'active' : 'inactive'}.`)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyBrandId(null)
    }
  }

  const normalizedSearch = searchText.trim().toLocaleLowerCase()
  const filteredBrands = brands.filter((brand) => (
    brand.brand_name.toLocaleLowerCase().includes(normalizedSearch)
  ))
  const selectedBusinessName = businesses.find(
    (business) => business.id === selectedBusinessId,
  )?.business_name

  return (
    <section className="brand-management-page">
      <header className="brand-management-heading">
        <div>
          <div className="eyebrow">{bengali ? 'পণ্য ব্যবস্থাপনা' : 'PRODUCT MANAGEMENT'}</div>
          <h1>{bengali ? 'ব্র্যান্ড ব্যবস্থাপনা' : 'Brand Management'}</h1>
          <p>
            {canManage
              ? (bengali
                ? 'এই ব্যবসার নিজস্ব ব্র্যান্ড যোগ, সম্পাদনা ও সক্রিয়/নিষ্ক্রিয় করুন।'
                : 'Add, edit, activate, or deactivate brands for this business.')
              : (bengali
                ? 'এই ব্যবসার সক্রিয় ব্র্যান্ডগুলো দেখুন।'
                : 'View active brands for this business.')}
          </p>
        </div>
      </header>

      {canManage && (
        <div className="brand-management-info">
          <Power size={17} />
          <p>
            {bengali
              ? 'Super Admin এবং ব্যবসার Owner ব্র্যান্ড পরিচালনা করতে পারবেন। Branch Admin শুধু সক্রিয় ব্র্যান্ড দেখতে পারবেন।'
              : 'Super Admins and the business Owner can manage brands. Branch Admins can view active brands only.'}
          </p>
        </div>
      )}

      {error && <div className="brand-management-alert error" role="alert">{error}</div>}
      {notice && <div className="brand-management-alert success" role="status">{notice}</div>}

      {canSelectBusiness ? (
        <section className="brand-management-card brand-business-picker">
          <label>
            <span>{bengali ? 'ব্যবসা নির্বাচন করুন' : 'Select business'}</span>
            <select
              value={selectedBusinessId}
              onChange={(event) => {
                setSelectedBusinessId(event.target.value)
                setBrands([])
                setBrandsLoading(true)
                setError('')
              }}
              disabled={businessesLoading || businesses.length === 0}
            >
              {businesses.map((business) => (
                <option key={business.id} value={business.id}>{business.business_name}</option>
              ))}
            </select>
          </label>
        </section>
      ) : (
        selectedBusinessName && (
          <div className="brand-business-context">
            <strong>{selectedBusinessName}</strong>
          </div>
        )
      )}

      {canManage && selectedBusinessId && (
        <form className="brand-management-create" onSubmit={(event) => void addBrand(event)}>
          <label>
            <span>{bengali ? 'ব্র্যান্ডের নাম' : 'Brand name'}</span>
            <input
              value={brandName}
              onChange={(event) => setBrandName(event.target.value)}
              maxLength={100}
              placeholder={bengali ? 'যেমন: Samsung' : 'For example, Samsung'}
              required
            />
          </label>
          <button type="submit" className="primary-button" disabled={creating}>
            {creating
              ? <LoaderCircle size={16} className="brand-management-spin" />
              : <Plus size={16} />}
            {creating
              ? (bengali ? 'যোগ হচ্ছে…' : 'Adding…')
              : (bengali ? 'ব্র্যান্ড যোগ করুন' : 'Add brand')}
          </button>
        </form>
      )}

      <section className="brand-management-card">
        <div className="brand-management-card-heading">
          <div>
            <h2>{bengali ? 'ব্র্যান্ডের তালিকা' : 'Brand list'}</h2>
            <p>
              {brandsLoading
                ? (bengali ? 'লোড হচ্ছে…' : 'Loading brands…')
                : `${brands.length} ${bengali ? 'টি ব্র্যান্ড' : 'brands'}`}
            </p>
          </div>
        </div>
        <div className="brand-management-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder={bengali ? 'ব্র্যান্ড খুঁজুন' : 'Search brands'}
            aria-label={bengali ? 'ব্র্যান্ড খুঁজুন' : 'Search brands'}
          />
          {searchText && (
            <button
              type="button"
              onClick={() => setSearchText('')}
              aria-label={bengali ? 'অনুসন্ধান মুছুন' : 'Clear search'}
            >
              <X size={15} />
            </button>
          )}
        </div>
        {businessesLoading || brandsLoading ? (
          <div className="brand-management-empty">
            {bengali ? 'লোড হচ্ছে…' : 'Loading brands…'}
          </div>
        ) : !selectedBusinessId ? (
          <div className="brand-management-empty">
            {bengali ? 'কোনো সক্রিয় ব্যবসা পাওয়া যায়নি।' : 'No active business is available.'}
          </div>
        ) : filteredBrands.length === 0 ? (
          <div className="brand-management-empty">
            {normalizedSearch
              ? (bengali ? 'মিল থাকা কোনো ব্র্যান্ড নেই।' : 'No matching brands found.')
              : (bengali ? 'কোনো ব্র্যান্ড যোগ করা হয়নি।' : 'No brands have been added yet.')}
          </div>
        ) : (
          <div className="brand-management-list">
            {filteredBrands.map((brand) => (
              <article className="brand-management-item" key={brand.id}>
                <div className="brand-management-item-heading">
                  {editingId === brand.id ? (
                    <form
                      className="brand-management-edit"
                      onSubmit={(event) => void saveBrand(event, brand.id)}
                    >
                      <input
                        value={editingName}
                        onChange={(event) => setEditingName(event.target.value)}
                        maxLength={100}
                        required
                        aria-label={bengali ? 'ব্র্যান্ডের নাম সম্পাদনা' : 'Edit brand name'}
                      />
                      <button
                        type="submit"
                        className="brand-management-icon-action save"
                        disabled={busyBrandId === brand.id}
                        aria-label={bengali ? 'সংরক্ষণ' : 'Save brand'}
                      >
                        {busyBrandId === brand.id
                          ? <LoaderCircle size={15} className="brand-management-spin" />
                          : <Save size={15} />}
                      </button>
                      <button
                        type="button"
                        className="brand-management-icon-action"
                        onClick={() => setEditingId(null)}
                        disabled={busyBrandId === brand.id}
                        aria-label={bengali ? 'বাতিল' : 'Cancel edit'}
                      >
                        <X size={15} />
                      </button>
                    </form>
                  ) : (
                    <strong className="brand-management-name">{brand.brand_name}</strong>
                  )}
                  <span className={`brand-management-status ${brand.is_active ? 'active' : 'inactive'}`}>
                    {brand.is_active
                      ? (bengali ? 'সক্রিয়' : 'Active')
                      : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                  </span>
                </div>
                {canManage && (
                  <div className="brand-management-actions">
                    {editingId !== brand.id && (
                      <button
                        type="button"
                        className="brand-management-icon-action"
                        onClick={() => {
                          setEditingId(brand.id)
                          setEditingName(brand.brand_name)
                          setError('')
                        }}
                        disabled={busyBrandId === brand.id}
                        aria-label={`${bengali ? 'সম্পাদনা' : 'Edit'} ${brand.brand_name}`}
                        title={bengali ? 'সম্পাদনা' : 'Edit'}
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`brand-management-toggle ${brand.is_active ? 'deactivate' : 'activate'}`}
                      onClick={() => void toggleBrand(brand)}
                      disabled={busyBrandId === brand.id || editingId === brand.id}
                    >
                      {brand.is_active
                        ? <><Power size={14} />{bengali ? 'নিষ্ক্রিয়' : 'Deactivate'}</>
                        : <><Check size={14} />{bengali ? 'সক্রিয়' : 'Activate'}</>}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  )
}
