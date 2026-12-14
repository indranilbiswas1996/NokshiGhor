import { useEffect, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { Check, LoaderCircle, Pencil, Plus, Power, Save, Search, X } from 'lucide-react'
import { categoriesApi, type CategoryAssignment, type ProductCategory } from '../api/categories'
import { superAdminApi, type ManagedBusiness } from '../api/superAdmin'
import './CategoriesManagement.css'

interface CategoriesManagementProps {
  bengali: boolean
  canManage: boolean
  businessId: string | null
}

interface EditTarget {
  id: string
  kind: 'category' | 'subcategory'
  code: string
  name: string
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default function CategoriesManagement({
  bengali,
  canManage,
  businessId,
}: CategoriesManagementProps) {
  const [categories, setCategories] = useState<ProductCategory[]>([])
  const [businesses, setBusinesses] = useState<ManagedBusiness[]>([])
  const [assignments, setAssignments] = useState<CategoryAssignment[]>([])
  const [selectedBusinessId, setSelectedBusinessId] = useState('')
  const [categoryCode, setCategoryCode] = useState('')
  const [categoryName, setCategoryName] = useState('')
  const [subcategoryCode, setSubcategoryCode] = useState('')
  const [subcategoryName, setSubcategoryName] = useState('')
  const [searchText, setSearchText] = useState('')
  const [assignmentSearchText, setAssignmentSearchText] = useState('')
  const [addingSubcategoryTo, setAddingSubcategoryTo] = useState<string | null>(null)
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [loading, setLoading] = useState(true)
  const [assignmentsLoading, setAssignmentsLoading] = useState(false)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let current = true

    const request = canManage
      ? Promise.all([
        categoriesApi.getManagedCategories(),
        superAdminApi.getBusinesses(),
      ]).then(([categoryResponse, businessResponse]) => {
        if (!current) return
        const activeBusinesses = businessResponse.businesses.filter(
          (business) => business.status === 'active',
        )
        setCategories(categoryResponse.categories)
        setBusinesses(activeBusinesses)
        setSelectedBusinessId((selected) => (
          activeBusinesses.some((business) => business.id === selected)
            ? selected
            : activeBusinesses[0]?.id ?? ''
        ))
      })
      : businessId
        ? categoriesApi.getActiveCategories().then((response) => {
          if (current) setCategories(response.categories)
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
    void categoriesApi.getBusinessAssignments(selectedBusinessId)
      .then((response) => {
        if (current) setAssignments(response.categories)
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

  const addCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCreatingCategory(true)
    setError('')
    setNotice('')
    try {
      const created = await categoriesApi.createCategory(
        categoryCode.trim(),
        categoryName.trim(),
      )
      setCategories((current) => [...current, { ...created, subcategories: [] }])
      setAssignments((current) => [
        ...current,
        {
          category_id: created.id,
          category_code: created.category_code,
          category_name: created.category_name,
          category_is_active: created.is_active,
          is_assigned: false,
        },
      ])
      setCategoryCode('')
      setCategoryName('')
      setNotice(bengali ? 'ক্যাটাগরি যোগ করা হয়েছে।' : 'Category added.')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setCreatingCategory(false)
    }
  }

  const addSubcategory = async (event: FormEvent<HTMLFormElement>, categoryId: string) => {
    event.preventDefault()
    setBusyId(categoryId)
    setError('')
    setNotice('')
    try {
      const created = await categoriesApi.createSubcategory(
        categoryId,
        subcategoryCode.trim(),
        subcategoryName.trim(),
      )
      setCategories((current) => current.map((category) => (
        category.id === categoryId
          ? { ...category, subcategories: [...category.subcategories, created] }
          : category
      )))
      setSubcategoryCode('')
      setSubcategoryName('')
      setAddingSubcategoryTo(null)
      setNotice(bengali ? 'সাবক্যাটাগরি যোগ করা হয়েছে।' : 'Subcategory added.')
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
      if (editing.kind === 'category') {
        const updated = await categoriesApi.updateCategory(
          editing.id,
          editing.code.trim(),
          editing.name.trim(),
        )
        setCategories((current) => current.map((category) => (
          category.id === updated.id ? { ...category, ...updated } : category
        )))
        setAssignments((current) => current.map((assignment) => (
          assignment.category_id === updated.id
            ? {
              ...assignment,
              category_code: updated.category_code,
              category_name: updated.category_name,
            }
            : assignment
        )))
        setNotice(bengali ? 'ক্যাটাগরি আপডেট করা হয়েছে।' : 'Category updated.')
      } else {
        const updated = await categoriesApi.updateSubcategory(
          editing.id,
          editing.code.trim(),
          editing.name.trim(),
        )
        setCategories((current) => current.map((category) => ({
          ...category,
          subcategories: category.subcategories.map((subcategory) => (
            subcategory.id === updated.id ? updated : subcategory
          )),
        })))
        setNotice(bengali ? 'সাবক্যাটাগরি আপডেট করা হয়েছে।' : 'Subcategory updated.')
      }
      setEditing(null)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyId(null)
    }
  }

  const toggleCategory = async (category: ProductCategory) => {
    const nextActive = !category.is_active
    const prompt = nextActive
      ? (bengali ? 'এই ক্যাটাগরি সক্রিয় করবেন?' : 'Activate this category?')
      : (bengali
        ? 'এই ক্যাটাগরি নিষ্ক্রিয় করলে এর সব সাবক্যাটাগরি ব্যবসার তালিকা থেকে লুকানো হবে। চালিয়ে যাবেন?'
        : 'Deactivating this category hides it and its subcategories from businesses. Continue?')
    if (!window.confirm(prompt)) return

    setBusyId(category.id)
    setError('')
    setNotice('')
    try {
      const updated = await categoriesApi.setCategoryActive(category.id, nextActive)
      setCategories((current) => current.map((item) => (
        item.id === updated.id ? { ...item, ...updated } : item
      )))
      setAssignments((current) => current.map((item) => (
        item.category_id === updated.id
          ? { ...item, category_is_active: updated.is_active }
          : item
      )))
      setNotice(bengali
        ? `ক্যাটাগরি ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে।`
        : `Category ${nextActive ? 'activated' : 'deactivated'}.`)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyId(null)
    }
  }

  const toggleSubcategory = async (
    categoryId: string,
    subcategoryId: string,
    isActive: boolean,
  ) => {
    const nextActive = !isActive
    const prompt = nextActive
      ? (bengali ? 'এই সাবক্যাটাগরি সক্রিয় করবেন?' : 'Activate this subcategory?')
      : (bengali
        ? 'নিষ্ক্রিয় সাবক্যাটাগরি Owner ও Branch Admin-এর তালিকায় দেখা যাবে না। চালিয়ে যাবেন?'
        : 'Inactive subcategories are hidden from Owners and Branch Admins. Continue?')
    if (!window.confirm(prompt)) return

    setBusyId(subcategoryId)
    setError('')
    setNotice('')
    try {
      const updated = await categoriesApi.setSubcategoryActive(subcategoryId, nextActive)
      setCategories((current) => current.map((category) => (
        category.id === categoryId
          ? {
            ...category,
            subcategories: category.subcategories.map((subcategory) => (
              subcategory.id === updated.id ? updated : subcategory
            )),
          }
          : category
      )))
      setNotice(bengali
        ? `সাবক্যাটাগরি ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে।`
        : `Subcategory ${nextActive ? 'activated' : 'deactivated'}.`)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyId(null)
    }
  }

  const setAssignment = async (assignment: CategoryAssignment) => {
    if (!selectedBusinessId) return
    setBusyId(assignment.category_id)
    setError('')
    setNotice('')
    try {
      const updated = await categoriesApi.setBusinessAssignment(
        selectedBusinessId,
        assignment.category_id,
        !assignment.is_assigned,
      )
      setAssignments((current) => current.map((item) => (
        item.category_id === updated.category_id
          ? { ...item, is_assigned: updated.is_assigned }
          : item
      )))
      setNotice(bengali
        ? (updated.is_assigned ? 'ব্যবসায় ক্যাটাগরি বরাদ্দ করা হয়েছে।' : 'ব্যবসা থেকে ক্যাটাগরি সরানো হয়েছে।')
        : (updated.is_assigned ? 'Category assigned to business.' : 'Category unassigned from business.'))
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyId(null)
    }
  }

  const normalizedSearch = searchText.trim().toLocaleLowerCase()
  const filteredCategories = categories.flatMap((category) => {
    if (!normalizedSearch) return [category]
    const categoryMatches = `${category.category_code} ${category.category_name}`
      .toLocaleLowerCase()
      .includes(normalizedSearch)
    const matchingSubcategories = category.subcategories.filter((subcategory) => (
      `${subcategory.subcategory_code} ${subcategory.subcategory_name}`
        .toLocaleLowerCase()
        .includes(normalizedSearch)
    ))
    if (!categoryMatches && matchingSubcategories.length === 0) return []
    return [{
      ...category,
      subcategories: categoryMatches ? category.subcategories : matchingSubcategories,
    }]
  })
  const normalizedAssignmentSearch = assignmentSearchText.trim().toLocaleLowerCase()
  const filteredAssignments = assignments.filter((assignment) => (
    `${assignment.category_code} ${assignment.category_name}`
      .toLocaleLowerCase()
      .includes(normalizedAssignmentSearch)
  ))

  return (
    <section className="categories-page">
      <header className="categories-heading">
        <div>
          <div className="eyebrow">{bengali ? 'পণ্য ব্যবস্থাপনা' : 'PRODUCT MANAGEMENT'}</div>
          <h1>{bengali ? 'ক্যাটাগরি ও সাবক্যাটাগরি' : 'Categories & Subcategories'}</h1>
          <p>
            {canManage
              ? (bengali
                ? 'ক্যাটাগরি ও সাবক্যাটাগরি পরিচালনা করুন এবং ব্যবসায় ক্যাটাগরি বরাদ্দ করুন।'
                : 'Manage categories and subcategories, and assign categories to businesses.')
              : (bengali
                ? 'এই ব্যবসার জন্য বরাদ্দ করা সক্রিয় ক্যাটাগরি ও সাবক্যাটাগরি দেখুন।'
                : 'View active categories and subcategories assigned to this business.')}
          </p>
        </div>
      </header>

      {canManage && (
        <div className="categories-info">
          <Power size={17} />
          <p>
            {bengali
              ? 'শুধুমাত্র Super Admin ক্যাটাগরি ও সাবক্যাটাগরি যোগ, সম্পাদনা বা সক্রিয়/নিষ্ক্রিয় করতে পারবেন। Owner ও Branch Admin শুধু বরাদ্দ করা সক্রিয় তথ্য পড়তে পারবেন।'
              : 'Only Super Admins can add, edit, or change category status. Owners and Branch Admins can read assigned active data only.'}
          </p>
        </div>
      )}

      {error && <div className="categories-alert error" role="alert">{error}</div>}
      {notice && <div className="categories-alert success" role="status">{notice}</div>}

      {canManage && (
        <form className="categories-create" onSubmit={(event) => void addCategory(event)}>
          <label>
            <span>{bengali ? 'ক্যাটাগরি কোড' : 'Category code'}</span>
            <input
              value={categoryCode}
              onChange={(event) => setCategoryCode(event.target.value.toUpperCase())}
              maxLength={40}
              pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
              required
            />
          </label>
          <label>
            <span>{bengali ? 'ক্যাটাগরির নাম' : 'Category name'}</span>
            <input
              value={categoryName}
              onChange={(event) => setCategoryName(event.target.value)}
              maxLength={120}
              required
            />
          </label>
          <button type="submit" className="primary-button" disabled={creatingCategory}>
            {creatingCategory
              ? <LoaderCircle size={16} className="categories-spin" />
              : <Plus size={16} />}
            {creatingCategory
              ? (bengali ? 'যোগ হচ্ছে…' : 'Adding…')
              : (bengali ? 'ক্যাটাগরি যোগ করুন' : 'Add category')}
          </button>
        </form>
      )}

      <section className="categories-card">
        <div className="categories-card-heading">
          <div>
            <h2>{bengali ? 'ক্যাটাগরির তালিকা' : 'Category list'}</h2>
            <p>
              {loading
                ? (bengali ? 'লোড হচ্ছে…' : 'Loading categories…')
                : `${categories.length} ${bengali ? 'টি ক্যাটাগরি' : 'categories'}`}
            </p>
          </div>
        </div>
        <div className="category-search-form">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder={bengali
              ? 'কোড, ক্যাটাগরি বা সাবক্যাটাগরি খুঁজুন'
              : 'Search category or subcategory code/name'}
            aria-label={bengali
              ? 'ক্যাটাগরি ও সাবক্যাটাগরি খুঁজুন'
              : 'Search categories and subcategories'}
          />
          {searchText && (
            <button
              type="button"
              className="category-search-clear"
              onClick={() => {
                setSearchText('')
              }}
              aria-label={bengali ? 'অনুসন্ধান মুছুন' : 'Clear search'}
            >
              <X size={15} />
            </button>
          )}
        </div>
        {loading ? (
          <div className="categories-empty">{bengali ? 'লোড হচ্ছে…' : 'Loading categories…'}</div>
        ) : categories.length === 0 ? (
          <div className="categories-empty">
            {bengali ? 'কোনো ক্যাটাগরি পাওয়া যায়নি।' : 'No categories are available.'}
          </div>
        ) : filteredCategories.length === 0 ? (
          <div className="categories-empty">
            {bengali ? 'মিল থাকা কোনো ক্যাটাগরি পাওয়া যায়নি।' : 'No matching categories found.'}
          </div>
        ) : (
          <div className="categories-list">
            {filteredCategories.map((category) => (
              <article className="category-group" key={category.id}>
                <div className="category-group-heading">
                  <div className="category-title">
                    {editing?.kind === 'category' && editing.id === category.id ? (
                      <form className="category-edit-form" onSubmit={(event) => void saveEdit(event)}>
                        <input
                          value={editing.code}
                          onChange={(event) => setEditing({ ...editing, code: event.target.value.toUpperCase() })}
                          maxLength={40}
                          pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
                          required
                          aria-label={bengali ? 'ক্যাটাগরি কোড সম্পাদনা' : 'Edit category code'}
                        />
                        <input
                          value={editing.name}
                          onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                          maxLength={120}
                          required
                          aria-label={bengali ? 'ক্যাটাগরির নাম সম্পাদনা' : 'Edit category name'}
                        />
                        <button type="submit" className="category-icon-action save" disabled={busyId === category.id}>
                          {busyId === category.id
                            ? <LoaderCircle size={15} className="categories-spin" />
                            : <Save size={15} />}
                        </button>
                        <button
                          type="button"
                          className="category-icon-action"
                          onClick={() => setEditing(null)}
                          disabled={busyId === category.id}
                          aria-label={bengali ? 'বাতিল' : 'Cancel edit'}
                        >
                          <X size={15} />
                        </button>
                      </form>
                    ) : (
                      <>
                        <code className="category-code">{category.category_code}</code>
                        <h3>{category.category_name}</h3>
                        {canManage && (
                          <span className={`category-status ${category.is_active ? 'active' : 'inactive'}`}>
                            {category.is_active
                              ? (bengali ? 'সক্রিয়' : 'Active')
                              : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  {canManage && (
                    <div className="category-actions">
                      <button
                        type="button"
                        className="category-secondary-action"
                        onClick={() => {
                          setAddingSubcategoryTo(category.id)
                          setSubcategoryCode('')
                          setSubcategoryName('')
                        }}
                      >
                        <Plus size={14} />
                        {bengali ? 'সাবক্যাটাগরি' : 'Subcategory'}
                      </button>
                      {editing?.id !== category.id && (
                        <button
                          type="button"
                          className="category-icon-action"
                          onClick={() => setEditing({
                            id: category.id,
                            kind: 'category',
                            code: category.category_code,
                            name: category.category_name,
                          })}
                          aria-label={`${bengali ? 'সম্পাদনা' : 'Edit'} ${category.category_name}`}
                          title={bengali ? 'সম্পাদনা' : 'Edit'}
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`category-toggle ${category.is_active ? 'deactivate' : 'activate'}`}
                        onClick={() => void toggleCategory(category)}
                        disabled={busyId === category.id || editing?.id === category.id}
                      >
                        {category.is_active
                          ? <><Power size={14} />{bengali ? 'নিষ্ক্রিয়' : 'Deactivate'}</>
                          : <><Check size={14} />{bengali ? 'সক্রিয়' : 'Activate'}</>}
                      </button>
                    </div>
                  )}
                </div>

                {canManage && addingSubcategoryTo === category.id && (
                  <form
                    className="subcategory-create"
                    onSubmit={(event) => void addSubcategory(event, category.id)}
                  >
                    <input
                      value={subcategoryCode}
                      onChange={(event) => setSubcategoryCode(event.target.value.toUpperCase())}
                      maxLength={40}
                      pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
                      placeholder={bengali ? 'সাবক্যাটাগরি কোড' : 'Subcategory code'}
                      required
                    />
                    <input
                      value={subcategoryName}
                      onChange={(event) => setSubcategoryName(event.target.value)}
                      maxLength={120}
                      placeholder={bengali ? 'সাবক্যাটাগরির নাম' : 'Subcategory name'}
                      required
                    />
                    <button type="submit" className="category-icon-action save" disabled={busyId === category.id}>
                      {busyId === category.id
                        ? <LoaderCircle size={15} className="categories-spin" />
                        : <Save size={15} />}
                    </button>
                    <button
                      type="button"
                      className="category-icon-action"
                      onClick={() => setAddingSubcategoryTo(null)}
                      disabled={busyId === category.id}
                      aria-label={bengali ? 'বাতিল' : 'Cancel'}
                    >
                      <X size={15} />
                    </button>
                  </form>
                )}

                {category.subcategories.length === 0 ? (
                  <p className="category-no-subcategories">
                    {bengali ? 'কোনো সাবক্যাটাগরি নেই।' : 'No subcategories.'}
                  </p>
                ) : (
                  <ul className="subcategory-list">
                    {category.subcategories.map((subcategory) => (
                      <li className="subcategory-row" key={subcategory.id}>
                        {editing?.kind === 'subcategory' && editing.id === subcategory.id ? (
                          <form className="category-edit-form" onSubmit={(event) => void saveEdit(event)}>
                            <input
                              value={editing.code}
                              onChange={(event) => setEditing({ ...editing, code: event.target.value.toUpperCase() })}
                              maxLength={40}
                              pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
                              required
                              aria-label={bengali ? 'সাবক্যাটাগরি কোড সম্পাদনা' : 'Edit subcategory code'}
                            />
                            <input
                              value={editing.name}
                              onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                              maxLength={120}
                              required
                              aria-label={bengali ? 'সাবক্যাটাগরির নাম সম্পাদনা' : 'Edit subcategory name'}
                            />
                            <button type="submit" className="category-icon-action save" disabled={busyId === subcategory.id}>
                              {busyId === subcategory.id
                                ? <LoaderCircle size={15} className="categories-spin" />
                                : <Save size={15} />}
                            </button>
                            <button
                              type="button"
                              className="category-icon-action"
                              onClick={() => setEditing(null)}
                              disabled={busyId === subcategory.id}
                              aria-label={bengali ? 'বাতিল' : 'Cancel edit'}
                            >
                              <X size={15} />
                            </button>
                          </form>
                        ) : (
                          <>
                            <code className="category-code">{subcategory.subcategory_code}</code>
                            <span className="subcategory-name">{subcategory.subcategory_name}</span>
                            {canManage && (
                              <>
                                <span className={`category-status ${subcategory.is_active ? 'active' : 'inactive'}`}>
                                  {subcategory.is_active
                                    ? (bengali ? 'সক্রিয়' : 'Active')
                                    : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                                </span>
                                <div className="subcategory-actions">
                                  <button
                                    type="button"
                                    className="category-icon-action"
                                    onClick={() => setEditing({
                                      id: subcategory.id,
                                      kind: 'subcategory',
                                      code: subcategory.subcategory_code,
                                      name: subcategory.subcategory_name,
                                    })}
                                    aria-label={`${bengali ? 'সম্পাদনা' : 'Edit'} ${subcategory.subcategory_name}`}
                                    title={bengali ? 'সম্পাদনা' : 'Edit'}
                                  >
                                    <Pencil size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className={`category-toggle ${subcategory.is_active ? 'deactivate' : 'activate'}`}
                                    onClick={() => void toggleSubcategory(
                                      category.id,
                                      subcategory.id,
                                      subcategory.is_active,
                                    )}
                                    disabled={busyId === subcategory.id}
                                  >
                                    {subcategory.is_active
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
        <section className="categories-card category-assignment-card">
          <div className="categories-card-heading">
            <div>
              <h2>{bengali ? 'ব্যবসায় ক্যাটাগরি বরাদ্দ' : 'Assign categories to a business'}</h2>
              <p>
                {bengali
                  ? 'একটি ক্যাটাগরি বরাদ্দ করলে তার সক্রিয় সাবক্যাটাগরিগুলোও ব্যবসায় দেখা যাবে।'
                  : 'Assigning a category makes its active subcategories available to that business.'}
              </p>
            </div>
          </div>
          <div className="category-assignment-content">
            <div className="category-assignment-controls">
              <label className="category-business-select">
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
              <label className="category-assignment-search">
                <span>{bengali ? 'ক্যাটাগরি কোড বা নাম খুঁজুন' : 'Search category code or category name'}</span>
                <div className="category-assignment-search-input">
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="search"
                    value={assignmentSearchText}
                    onChange={(event) => setAssignmentSearchText(event.target.value)}
                    placeholder={bengali ? 'ক্যাটাগরি কোড বা নাম লিখুন' : 'Enter category code or name'}
                  />
                  {assignmentSearchText && (
                    <button
                      type="button"
                      onClick={() => setAssignmentSearchText('')}
                      aria-label={bengali ? 'ক্যাটাগরি অনুসন্ধান মুছুন' : 'Clear category search'}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </label>
            </div>
            {businesses.length === 0 ? (
              <div className="categories-empty">
                {bengali ? 'কোনো সক্রিয় ব্যবসা পাওয়া যায়নি।' : 'No active businesses are available.'}
              </div>
            ) : assignmentsLoading ? (
              <div className="categories-empty">{bengali ? 'লোড হচ্ছে…' : 'Loading assignments…'}</div>
            ) : assignments.length === 0 ? (
              <div className="categories-empty">{bengali ? 'বরাদ্দ করার মতো ক্যাটাগরি নেই।' : 'No categories to assign.'}</div>
            ) : filteredAssignments.length === 0 ? (
              <div className="categories-empty">
                {bengali ? 'মিল থাকা কোনো ক্যাটাগরি পাওয়া যায়নি।' : 'No matching categories found.'}
              </div>
            ) : (
              <div className="category-assignment-list">
                {filteredAssignments.map((assignment) => (
                  <label className="category-assignment-row" key={assignment.category_id}>
                    <input
                      type="checkbox"
                      checked={assignment.is_assigned}
                      onChange={() => void setAssignment(assignment)}
                      disabled={busyId === assignment.category_id}
                    />
                    <span>
                      <code className="category-code">{assignment.category_code}</code>
                      {assignment.category_name}
                    </span>
                    {!assignment.category_is_active && (
                      <span className="category-status inactive">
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
