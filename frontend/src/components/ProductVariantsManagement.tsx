import { useEffect, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { Check, LoaderCircle, Pencil, Plus, Power, Save, Search, X } from 'lucide-react'
import {
  productVariantsApi,
  type ProductVariant,
  type ProductVariantAssignment,
  type ProductVariantOption,
} from '../api/productVariants'
import { superAdminApi, type ManagedBusiness } from '../api/superAdmin'
import './ProductVariantsManagement.css'

interface ProductVariantsManagementProps {
  bengali: boolean
  canManage: boolean
  businessId: string | null
}

interface EditingTarget {
  id: string
  kind: 'variant' | 'option'
  name: string
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default function ProductVariantsManagement({
  bengali,
  canManage,
  businessId,
}: ProductVariantsManagementProps) {
  const [variants, setVariants] = useState<ProductVariant[]>([])
  const [businesses, setBusinesses] = useState<ManagedBusiness[]>([])
  const [assignments, setAssignments] = useState<ProductVariantAssignment[]>([])
  const [selectedBusinessId, setSelectedBusinessId] = useState('')
  const [variantName, setVariantName] = useState('')
  const [optionNames, setOptionNames] = useState<Record<string, string>>({})
  const [addingOptionTo, setAddingOptionTo] = useState<string | null>(null)
  const [editing, setEditing] = useState<EditingTarget | null>(null)
  const [searchText, setSearchText] = useState('')
  const [loading, setLoading] = useState(true)
  const [assignmentsLoading, setAssignmentsLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let current = true
    const request = canManage
      ? Promise.all([
        productVariantsApi.getManagedVariants(),
        superAdminApi.getBusinesses(),
      ]).then(([variantResponse, businessResponse]) => {
        if (!current) return
        const activeBusinesses = businessResponse.businesses.filter(
          (business) => business.status === 'active',
        )
        setVariants(variantResponse.variants)
        setBusinesses(activeBusinesses)
        setSelectedBusinessId((selected) => (
          activeBusinesses.some((business) => business.id === selected)
            ? selected
            : activeBusinesses[0]?.id ?? ''
        ))
      })
      : businessId
        ? productVariantsApi.getActiveVariants().then((response) => {
          if (current) setVariants(response.variants)
        })
        : Promise.resolve()

    void request
      .catch((requestError: unknown) => {
        if (current) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (current) setLoading(false)
      })

    return () => {
      current = false
    }
  }, [businessId, canManage])

  useEffect(() => {
    if (!canManage || !selectedBusinessId) return

    let current = true
    void productVariantsApi.getBusinessAssignments(selectedBusinessId)
      .then((response) => {
        if (current) setAssignments(response.variants)
      })
      .catch((requestError: unknown) => {
        if (current) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (current) setAssignmentsLoading(false)
      })

    return () => {
      current = false
    }
  }, [canManage, selectedBusinessId])

  const addVariant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCreating(true)
    setError('')
    setNotice('')
    try {
      const created = await productVariantsApi.createVariant(variantName.trim())
      setVariants((current) => [...current, { ...created, options: [] }])
      setAssignments((current) => [
        ...current,
        {
          variant_id: created.id,
          variant_name: created.variant_name,
          variant_is_active: created.is_active,
          is_assigned: false,
        },
      ])
      setVariantName('')
      setNotice(bengali ? 'ভ্যারিয়েন্ট যোগ করা হয়েছে।' : 'Variant added.')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setCreating(false)
    }
  }

  const addOption = async (event: FormEvent<HTMLFormElement>, variantId: string) => {
    event.preventDefault()
    const optionName = optionNames[variantId]?.trim()
    if (!optionName) return

    setBusyId(variantId)
    setError('')
    setNotice('')
    try {
      const created = await productVariantsApi.createOption(variantId, optionName)
      setVariants((current) => current.map((variant) => (
        variant.id === variantId
          ? { ...variant, options: [...variant.options, created] }
          : variant
      )))
      setOptionNames((current) => ({ ...current, [variantId]: '' }))
      setAddingOptionTo(null)
      setNotice(bengali ? 'ভ্যারিয়েন্ট অপশন যোগ করা হয়েছে।' : 'Variant option added.')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyId(null)
    }
  }

  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editing || !editing.name.trim()) return

    setBusyId(editing.id)
    setError('')
    setNotice('')
    try {
      if (editing.kind === 'variant') {
        const updated = await productVariantsApi.updateVariant(editing.id, editing.name.trim())
        setVariants((current) => current.map((variant) => (
          variant.id === updated.id ? { ...variant, ...updated } : variant
        )))
        setAssignments((current) => current.map((assignment) => (
          assignment.variant_id === updated.id
            ? { ...assignment, variant_name: updated.variant_name }
            : assignment
        )))
        setNotice(bengali ? 'ভ্যারিয়েন্ট আপডেট করা হয়েছে।' : 'Variant updated.')
      } else {
        const updated = await productVariantsApi.updateOption(editing.id, editing.name.trim())
        setVariants((current) => current.map((variant) => ({
          ...variant,
          options: variant.options.map((option) => (
            option.id === updated.id ? updated : option
          )),
        })))
        setNotice(bengali ? 'অপশন আপডেট করা হয়েছে।' : 'Option updated.')
      }
      setEditing(null)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyId(null)
    }
  }

  const toggleVariant = async (variant: ProductVariant) => {
    const nextActive = !variant.is_active
    const prompt = nextActive
      ? (bengali ? 'এই ভ্যারিয়েন্ট সক্রিয় করবেন?' : 'Activate this variant?')
      : (bengali
        ? 'নিষ্ক্রিয় ভ্যারিয়েন্ট ও এর অপশন ব্যবসার তালিকা থেকে লুকানো হবে। চালিয়ে যাবেন?'
        : 'Deactivating this variant hides it and its options from businesses. Continue?')
    if (!window.confirm(prompt)) return

    setBusyId(variant.id)
    setError('')
    setNotice('')
    try {
      const updated = await productVariantsApi.setVariantActive(variant.id, nextActive)
      setVariants((current) => current.map((item) => (
        item.id === updated.id ? { ...item, ...updated } : item
      )))
      setAssignments((current) => current.map((item) => (
        item.variant_id === updated.id
          ? { ...item, variant_is_active: updated.is_active }
          : item
      )))
      setNotice(bengali
        ? `ভ্যারিয়েন্ট ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে।`
        : `Variant ${nextActive ? 'activated' : 'deactivated'}.`)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyId(null)
    }
  }

  const toggleOption = async (option: ProductVariantOption) => {
    const nextActive = !option.is_active
    const prompt = nextActive
      ? (bengali ? 'এই অপশন সক্রিয় করবেন?' : 'Activate this option?')
      : (bengali
        ? 'নিষ্ক্রিয় অপশন Owner ও Branch Admin-এর তালিকায় দেখা যাবে না। চালিয়ে যাবেন?'
        : 'Inactive options are hidden from Owners and Branch Admins. Continue?')
    if (!window.confirm(prompt)) return

    setBusyId(option.id)
    setError('')
    setNotice('')
    try {
      const updated = await productVariantsApi.setOptionActive(option.id, nextActive)
      setVariants((current) => current.map((variant) => ({
        ...variant,
        options: variant.options.map((item) => (
          item.id === updated.id ? updated : item
        )),
      })))
      setNotice(bengali
        ? `অপশন ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে।`
        : `Option ${nextActive ? 'activated' : 'deactivated'}.`)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyId(null)
    }
  }

  const setAssignment = async (assignment: ProductVariantAssignment) => {
    if (!selectedBusinessId) return
    setBusyId(assignment.variant_id)
    setError('')
    setNotice('')
    try {
      const updated = await productVariantsApi.setBusinessAssignment(
        selectedBusinessId,
        assignment.variant_id,
        !assignment.is_assigned,
      )
      setAssignments((current) => current.map((item) => (
        item.variant_id === updated.variant_id
          ? { ...item, is_assigned: updated.is_assigned }
          : item
      )))
      setNotice(bengali
        ? (updated.is_assigned ? 'ব্যবসায় ভ্যারিয়েন্ট বরাদ্দ করা হয়েছে।' : 'ব্যবসা থেকে ভ্যারিয়েন্ট সরানো হয়েছে।')
        : (updated.is_assigned ? 'Variant assigned to business.' : 'Variant unassigned from business.'))
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyId(null)
    }
  }

  const normalizedSearch = searchText.trim().toLocaleLowerCase()
  const filteredVariants = variants.flatMap((variant) => {
    if (!normalizedSearch) return [variant]
    const variantMatches = variant.variant_name.toLocaleLowerCase().includes(normalizedSearch)
    const matchingOptions = variant.options.filter((option) => (
      option.option_name.toLocaleLowerCase().includes(normalizedSearch)
    ))
    if (!variantMatches && matchingOptions.length === 0) return []
    return [{
      ...variant,
      options: variantMatches ? variant.options : matchingOptions,
    }]
  })
  const filteredAssignments = assignments.filter((assignment) => (
    assignment.variant_name.toLocaleLowerCase().includes(normalizedSearch)
  ))

  return (
    <section className="product-variants-page">
      <header className="product-variants-heading">
        <div>
          <div className="eyebrow">{bengali ? 'পণ্য ব্যবস্থাপনা' : 'PRODUCT MANAGEMENT'}</div>
          <h1>{bengali ? 'ইউনিভার্সাল পণ্য ভ্যারিয়েন্ট' : 'Universal Product Variants'}</h1>
          <p>
            {canManage
              ? (bengali
                ? 'সবার জন্য ভ্যারিয়েন্টের ধরন ও অপশন পরিচালনা করুন এবং ব্যবসায় বরাদ্দ করুন।'
                : 'Manage shared variant types and options, then assign them to businesses.')
              : (bengali
                ? 'এই ব্যবসার জন্য বরাদ্দ করা সক্রিয় ভ্যারিয়েন্ট ও অপশন দেখুন।'
                : 'View active variants and options assigned to this business.')}
          </p>
        </div>
      </header>

      {canManage && (
        <div className="product-variants-info">
          <Power size={17} />
          <p>
            {bengali
              ? 'শুধুমাত্র Super Admin ভ্যারিয়েন্ট ও অপশন পরিচালনা এবং ব্যবসায় বরাদ্দ করতে পারবেন। Owner ও Branch Admin শুধু বরাদ্দ করা সক্রিয় ডেটা পড়তে পারবেন।'
              : 'Only Super Admins can manage variants, options, and business assignments. Owners and Branch Admins can read assigned active data only.'}
          </p>
        </div>
      )}

      {error && <div className="product-variants-alert error" role="alert">{error}</div>}
      {notice && <div className="product-variants-alert success" role="status">{notice}</div>}

      {canManage && (
        <form className="product-variants-create" onSubmit={(event) => void addVariant(event)}>
          <label>
            <span>{bengali ? 'ভ্যারিয়েন্টের নাম' : 'Variant name'}</span>
            <input
              value={variantName}
              onChange={(event) => setVariantName(event.target.value)}
              maxLength={120}
              placeholder={bengali ? 'যেমন: Color, Size, Material' : 'For example, Color, Size, Material'}
              required
            />
          </label>
          <button type="submit" className="primary-button" disabled={creating}>
            {creating
              ? <LoaderCircle size={16} className="product-variants-spin" />
              : <Plus size={16} />}
            {creating
              ? (bengali ? 'যোগ হচ্ছে…' : 'Adding…')
              : (bengali ? 'ভ্যারিয়েন্ট যোগ করুন' : 'Add variant')}
          </button>
        </form>
      )}

      <section className="product-variants-card">
        <div className="product-variants-card-heading">
          <div>
            <h2>{bengali ? 'ভ্যারিয়েন্ট লাইব্রেরি' : 'Variant library'}</h2>
            <p>
              {loading
                ? (bengali ? 'লোড হচ্ছে…' : 'Loading variants…')
                : `${variants.length} ${bengali ? 'টি ভ্যারিয়েন্ট' : 'variants'}`}
            </p>
          </div>
        </div>
        <div className="product-variants-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder={bengali ? 'ভ্যারিয়েন্ট বা অপশন খুঁজুন' : 'Search variants or options'}
            aria-label={bengali ? 'ভ্যারিয়েন্ট খুঁজুন' : 'Search variants'}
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
        {loading ? (
          <div className="product-variants-empty">{bengali ? 'লোড হচ্ছে…' : 'Loading variants…'}</div>
        ) : filteredVariants.length === 0 ? (
          <div className="product-variants-empty">
            {normalizedSearch
              ? (bengali ? 'মিল থাকা কোনো ভ্যারিয়েন্ট পাওয়া যায়নি।' : 'No matching variants found.')
              : (bengali ? 'কোনো ভ্যারিয়েন্ট পাওয়া যায়নি।' : 'No variants are available.')}
          </div>
        ) : (
          <div className="product-variants-list">
            {filteredVariants.map((variant) => (
              <article className="product-variant-group" key={variant.id}>
                <div className="product-variant-group-heading">
                  <div className="product-variant-title">
                    {editing?.kind === 'variant' && editing.id === variant.id ? (
                      <form className="product-variant-edit" onSubmit={(event) => void saveEdit(event)}>
                        <input
                          value={editing.name}
                          onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                          maxLength={120}
                          required
                          aria-label={bengali ? 'ভ্যারিয়েন্টের নাম সম্পাদনা' : 'Edit variant name'}
                        />
                        <button type="submit" className="product-variant-icon-action save" disabled={busyId === variant.id}>
                          {busyId === variant.id
                            ? <LoaderCircle size={15} className="product-variants-spin" />
                            : <Save size={15} />}
                        </button>
                        <button type="button" className="product-variant-icon-action" onClick={() => setEditing(null)}>
                          <X size={15} />
                        </button>
                      </form>
                    ) : (
                      <>
                        <h3>{variant.variant_name}</h3>
                        {canManage && (
                          <span className={`product-variant-status ${variant.is_active ? 'active' : 'inactive'}`}>
                            {variant.is_active
                              ? (bengali ? 'সক্রিয়' : 'Active')
                              : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  {canManage && (
                    <div className="product-variant-actions">
                      <button
                        type="button"
                        className="product-variant-secondary-action"
                        onClick={() => setAddingOptionTo(variant.id)}
                      >
                        <Plus size={14} />
                        {bengali ? 'অপশন যোগ করুন' : 'Add option'}
                      </button>
                      {editing?.id !== variant.id && (
                        <button
                          type="button"
                          className="product-variant-icon-action"
                          onClick={() => setEditing({
                            id: variant.id,
                            kind: 'variant',
                            name: variant.variant_name,
                          })}
                          aria-label={`${bengali ? 'সম্পাদনা' : 'Edit'} ${variant.variant_name}`}
                          title={bengali ? 'সম্পাদনা' : 'Edit'}
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`product-variant-toggle ${variant.is_active ? 'deactivate' : 'activate'}`}
                        onClick={() => void toggleVariant(variant)}
                        disabled={busyId === variant.id || editing?.id === variant.id}
                      >
                        {variant.is_active
                          ? <><Power size={14} />{bengali ? 'নিষ্ক্রিয়' : 'Deactivate'}</>
                          : <><Check size={14} />{bengali ? 'সক্রিয়' : 'Activate'}</>}
                      </button>
                    </div>
                  )}
                </div>

                {canManage && addingOptionTo === variant.id && (
                  <form
                    className="product-variant-option-create"
                    onSubmit={(event) => void addOption(event, variant.id)}
                  >
                    <input
                      value={optionNames[variant.id] ?? ''}
                      onChange={(event) => setOptionNames((current) => ({
                        ...current,
                        [variant.id]: event.target.value,
                      }))}
                      maxLength={120}
                      placeholder={bengali ? 'অপশনের নাম' : 'Option name (e.g. Red)'}
                      required
                    />
                    <button type="submit" className="product-variant-icon-action save" disabled={busyId === variant.id}>
                      {busyId === variant.id
                        ? <LoaderCircle size={15} className="product-variants-spin" />
                        : <Save size={15} />}
                    </button>
                    <button
                      type="button"
                      className="product-variant-icon-action"
                      onClick={() => setAddingOptionTo(null)}
                      disabled={busyId === variant.id}
                      aria-label={bengali ? 'বাতিল' : 'Cancel'}
                    >
                      <X size={15} />
                    </button>
                  </form>
                )}

                {variant.options.length === 0 ? (
                  <p className="product-variant-no-options">
                    {bengali ? 'কোনো অপশন নেই।' : 'No options yet.'}
                  </p>
                ) : (
                  <ul className="product-variant-option-list">
                    {variant.options.map((option) => (
                      <li className="product-variant-option-row" key={option.id}>
                        {editing?.kind === 'option' && editing.id === option.id ? (
                          <form className="product-variant-edit" onSubmit={(event) => void saveEdit(event)}>
                            <input
                              value={editing.name}
                              onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                              maxLength={120}
                              required
                              aria-label={bengali ? 'অপশনের নাম সম্পাদনা' : 'Edit option name'}
                            />
                            <button type="submit" className="product-variant-icon-action save" disabled={busyId === option.id}>
                              {busyId === option.id
                                ? <LoaderCircle size={15} className="product-variants-spin" />
                                : <Save size={15} />}
                            </button>
                            <button type="button" className="product-variant-icon-action" onClick={() => setEditing(null)}>
                              <X size={15} />
                            </button>
                          </form>
                        ) : (
                          <>
                            <span className="product-variant-option-name">{option.option_name}</span>
                            {canManage && (
                              <>
                                <span className={`product-variant-status ${option.is_active ? 'active' : 'inactive'}`}>
                                  {option.is_active
                                    ? (bengali ? 'সক্রিয়' : 'Active')
                                    : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                                </span>
                                <div className="product-variant-option-actions">
                                  <button
                                    type="button"
                                    className="product-variant-icon-action"
                                    onClick={() => setEditing({
                                      id: option.id,
                                      kind: 'option',
                                      name: option.option_name,
                                    })}
                                    aria-label={`${bengali ? 'সম্পাদনা' : 'Edit'} ${option.option_name}`}
                                    title={bengali ? 'সম্পাদনা' : 'Edit'}
                                  >
                                    <Pencil size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className={`product-variant-toggle ${option.is_active ? 'deactivate' : 'activate'}`}
                                    onClick={() => void toggleOption(option)}
                                    disabled={busyId === option.id}
                                  >
                                    {option.is_active
                                      ? <><Power size={13} />{bengali ? 'নিষ্ক্রিয়' : 'Deactivate'}</>
                                      : <><Check size={13} />{bengali ? 'সক্রিয়' : 'Activate'}</>}
                                  </button>
                                </div>
                              </>
                            )}
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {canManage && (
        <section className="product-variants-card">
          <div className="product-variants-card-heading">
            <div>
              <h2>{bengali ? 'ব্যবসায় ভ্যারিয়েন্ট বরাদ্দ' : 'Assign variants to a business'}</h2>
              <p>
                {bengali
                  ? 'বরাদ্দ করা সক্রিয় ভ্যারিয়েন্ট ও অপশন Owner এবং Branch Admin দেখতে পারবেন।'
                  : 'Owners and Branch Admins can read assigned active variants and options.'}
              </p>
            </div>
          </div>
          <div className="product-variant-assignment-content">
            <label>
              <span>{bengali ? 'ব্যবসা' : 'Business'}</span>
              <select
                value={selectedBusinessId}
                onChange={(event) => {
                  setSelectedBusinessId(event.target.value)
                  setAssignments([])
                  setAssignmentsLoading(true)
                  setError('')
                }}
                disabled={businesses.length === 0}
              >
                {businesses.map((business) => (
                  <option value={business.id} key={business.id}>{business.business_name}</option>
                ))}
              </select>
            </label>
            {businesses.length === 0 ? (
              <div className="product-variants-empty">
                {bengali ? 'কোনো সক্রিয় ব্যবসা পাওয়া যায়নি।' : 'No active businesses are available.'}
              </div>
            ) : assignmentsLoading ? (
              <div className="product-variants-empty">{bengali ? 'লোড হচ্ছে…' : 'Loading assignments…'}</div>
            ) : filteredAssignments.length === 0 ? (
              <div className="product-variants-empty">
                {normalizedSearch
                  ? (bengali ? 'মিল থাকা কোনো ভ্যারিয়েন্ট নেই।' : 'No matching variants.')
                  : (bengali ? 'বরাদ্দ করার মতো ভ্যারিয়েন্ট নেই।' : 'No variants to assign.')}
              </div>
            ) : (
              <div className="product-variant-assignment-list">
                {filteredAssignments.map((assignment) => (
                  <label className="product-variant-assignment-row" key={assignment.variant_id}>
                    <input
                      type="checkbox"
                      checked={assignment.is_assigned}
                      onChange={() => void setAssignment(assignment)}
                      disabled={busyId === assignment.variant_id}
                    />
                    <span>{assignment.variant_name}</span>
                    {!assignment.variant_is_active && (
                      <span className="product-variant-status inactive">
                        {bengali ? 'নিষ্ক্রিয়' : 'Inactive'}
                      </span>
                    )}
                  </label>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </section>
  )
}
