import { useEffect, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { Check, CircleHelp, LoaderCircle, Pencil, Plus, Power, Save, X } from 'lucide-react'
import { productUnitsApi, type ProductUnit } from '../api/productUnits'
import { getProductUnitDisplayName } from '../utils/productUnitLabels'
import './ProductUnitsManagement.css'

interface ProductUnitsManagementProps {
  bengali: boolean
  canManage: boolean
}

interface UnitFormValues {
  unit_name: string
  unit_symbol: string
  decimal_places: string
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default function ProductUnitsManagement({
  bengali,
  canManage,
}: ProductUnitsManagementProps) {
  const [units, setUnits] = useState<ProductUnit[]>([])
  const [unitCode, setUnitCode] = useState('')
  const [unitName, setUnitName] = useState('')
  const [unitSymbol, setUnitSymbol] = useState('')
  const [decimalPlaces, setDecimalPlaces] = useState('2')
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null)
  const [editingValues, setEditingValues] = useState<UnitFormValues>({
    unit_name: '',
    unit_symbol: '',
    decimal_places: '2',
  })
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [busyUnitId, setBusyUnitId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadUnits = async () => {
    try {
      const response = canManage
        ? await productUnitsApi.getManagedUnits()
        : await productUnitsApi.getActiveUnits()
      setUnits(response.units)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    }
  }

  useEffect(() => {
    let current = true
    const request = canManage
      ? productUnitsApi.getManagedUnits()
      : productUnitsApi.getActiveUnits()
    void request
      .then((response) => {
        if (current) setUnits(response.units)
      })
      .catch((requestError: unknown) => {
        if (current) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (current) setLoading(false)
      })

    return () => {
      current = false
    }
  }, [canManage])

  const addUnit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCreating(true)
    setError('')
    setNotice('')
    try {
      const created = await productUnitsApi.createUnit({
        unit_code: unitCode.trim().toUpperCase(),
        unit_name: unitName.trim(),
        unit_symbol: unitSymbol.trim(),
        decimal_places: Number(decimalPlaces),
      })
      const displayedName = getProductUnitDisplayName(
        created.unit_name,
        bengali,
        created.unit_code,
      )
      setNotice(
        bengali
          ? `${displayedName} একক যোগ করা হয়েছে।`
          : `${displayedName} was added as a product unit.`,
      )
      setUnitCode('')
      setUnitName('')
      setUnitSymbol('')
      setDecimalPlaces('2')
      await loadUnits()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setCreating(false)
    }
  }

  const saveUnit = async (unitId: string) => {
    if (!editingValues.unit_name.trim() || !editingValues.unit_symbol.trim()) {
      setError(bengali ? 'নাম ও প্রতীক দিতে হবে।' : 'Unit name and symbol are required.')
      return
    }
    if (!editingValues.decimal_places.trim()) {
      setError(bengali ? 'দশমিক স্থানের সংখ্যা দিতে হবে।' : 'Decimal places are required.')
      return
    }

    setBusyUnitId(unitId)
    setError('')
    setNotice('')
    try {
      const updated = await productUnitsApi.updateUnit(unitId, {
        unit_name: editingValues.unit_name.trim(),
        unit_symbol: editingValues.unit_symbol.trim(),
        decimal_places: Number(editingValues.decimal_places),
      })
      const displayedName = getProductUnitDisplayName(
        updated.unit_name,
        bengali,
        updated.unit_code,
      )
      setNotice(
        bengali
          ? `${displayedName} একক আপডেট করা হয়েছে।`
          : `${displayedName} was updated.`,
      )
      setEditingUnitId(null)
      await loadUnits()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyUnitId(null)
    }
  }

  const toggleUnit = async (unit: ProductUnit) => {
    const nextActive = !unit.is_active
    const displayedName = getProductUnitDisplayName(
      unit.unit_name,
      bengali,
      unit.unit_code,
    )
    const prompt = nextActive
      ? (bengali
        ? `${displayedName} এককটি Owner, Admin ও Branch Admin-এর জন্য সক্রিয় করবেন?`
        : `Make ${displayedName} available to Owner, Admin, and Branch Admin users?`)
      : (bengali
        ? `${displayedName} এককটি Owner, Admin ও Branch Admin-এর সক্রিয় এককের তালিকা থেকে লুকানো হবে। বিদ্যমান পণ্যের তথ্য পরিবর্তন হবে না। চালিয়ে যাবেন?`
        : `${displayedName} will be hidden from Owner, Admin, and Branch Admin active-unit lists. Existing product records are not changed. Continue?`)
    if (!window.confirm(prompt)) return

    setBusyUnitId(unit.id)
    setError('')
    setNotice('')
    try {
      const updated = await productUnitsApi.setUnitActive(unit.id, nextActive)
      const updatedDisplayName = getProductUnitDisplayName(
        updated.unit_name,
        bengali,
        updated.unit_code,
      )
      setNotice(
        bengali
          ? `${updatedDisplayName} ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে।`
          : `${updatedDisplayName} is now ${nextActive ? 'active' : 'inactive'}.`,
      )
      await loadUnits()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusyUnitId(null)
    }
  }

  return (
    <section className="product-units-page">
      <header className="product-units-heading">
        <div>
          <div className="eyebrow">{bengali ? 'প্ল্যাটফর্ম সেটআপ' : 'PLATFORM SETUP'}</div>
          <h1>{bengali ? 'পণ্যের একক' : 'Product Units'}</h1>
          <p>
            {canManage
              ? (bengali
                ? 'সকল ব্যবসায় ব্যবহৃত পণ্যের একক পরিচালনা করুন।'
                : 'Manage the product units available across businesses.')
              : (bengali
                ? 'সক্রিয় পণ্যের একক দেখুন।'
                : 'View the active product units available to this business.')}
          </p>
        </div>
      </header>

      {canManage && (
        <div className="product-units-info">
          <Power size={17} />
          <p>
            {bengali
              ? 'শুধুমাত্র Super Admin একক যোগ, সম্পাদনা বা সক্রিয়/নিষ্ক্রিয় করতে পারবেন। Owner, Admin ও Branch Admin শুধু সক্রিয় একক দেখতে পারবেন।'
              : 'Only Super Admins can add, edit, or change unit status. Owners, Admins, and Branch Admins can read active units only.'}
          </p>
        </div>
      )}

      {error && <div className="product-units-alert error" role="alert">{error}</div>}
      {notice && <div className="product-units-alert success" role="status">{notice}</div>}

      {canManage && (
        <form className="product-units-create" onSubmit={(event) => void addUnit(event)}>
          <div className="product-units-create-heading">
            <h2>{bengali ? 'পণ্যের একক যোগ করুন' : 'Add a product unit'}</h2>
            <p>{bengali ? 'একক কোড তৈরি হওয়ার পর পরিবর্তন করা যাবে না।' : 'The unit code remains stable after creation.'}</p>
          </div>
          <label>
            <span>{bengali ? 'কোড' : 'Code'}</span>
            <input
              value={unitCode}
              onChange={(event) => setUnitCode(event.target.value.toUpperCase())}
              maxLength={30}
              pattern="[A-Z0-9][A-Z0-9_-]*"
              placeholder="PCS"
              required
            />
          </label>
          <label>
            <span>{bengali ? 'নাম' : 'Name'}</span>
            <input
              value={unitName}
              onChange={(event) => setUnitName(event.target.value)}
              maxLength={80}
              placeholder={bengali ? 'যেমন: পিস' : 'For example, Pieces'}
              required
            />
          </label>
          <label>
            <span>{bengali ? 'প্রতীক' : 'Symbol'}</span>
            <input
              value={unitSymbol}
              onChange={(event) => setUnitSymbol(event.target.value)}
              maxLength={20}
              placeholder="pcs"
              required
            />
          </label>
          <label>
            <span className="product-units-field-label">
              <span>{bengali ? 'দশমিক স্থান' : 'Decimal places'}</span>
              <span
                className="product-units-field-help"
                role="img"
                title={bengali
                  ? 'পরিমাণে সর্বোচ্চ ভগ্নাংশের অঙ্ক। যেমন: পিস ০, কেজি ৩।'
                  : 'Maximum fractional digits for quantities. For example, pieces 0 and kilograms 3.'}
                aria-label={bengali
                  ? 'দশমিক স্থানের ব্যাখ্যা'
                  : 'Decimal places help'}
              >
                <CircleHelp size={13} />
              </span>
            </span>
            <input
              type="number"
              value={decimalPlaces}
              onChange={(event) => setDecimalPlaces(event.target.value)}
              min={0}
              max={6}
              step={1}
              required
            />
          </label>
          <button type="submit" className="primary-button" disabled={creating}>
            {creating
              ? <LoaderCircle size={16} className="product-units-spin" />
              : <Plus size={16} />}
            {creating
              ? (bengali ? 'যোগ হচ্ছে…' : 'Adding…')
              : (bengali ? 'একক যোগ করুন' : 'Add unit')}
          </button>
        </form>
      )}

      <section className="product-units-card">
        <div className="product-units-card-heading">
          <div>
            <h2>{bengali ? 'পণ্যের একক তালিকা' : 'Product unit list'}</h2>
            <p>
              {loading
                ? (bengali ? 'লোড হচ্ছে…' : 'Loading product units…')
                : `${units.length} ${bengali ? 'টি একক' : 'units'}`}
            </p>
          </div>
        </div>
        {loading ? (
          <div className="product-units-empty">{bengali ? 'লোড হচ্ছে…' : 'Loading product units…'}</div>
        ) : units.length === 0 ? (
          <div className="product-units-empty">
            {bengali ? 'কোনো পণ্যের একক পাওয়া যায়নি।' : 'No product units found.'}
          </div>
        ) : (
          <div className="product-units-list">
            {units.map((unit) => (
              <article className="product-units-item" key={unit.id}>
                <div className="product-units-item-heading">
                  {editingUnitId === unit.id ? (
                    <input
                      className="product-units-edit-input"
                      value={editingValues.unit_name}
                      onChange={(event) =>
                        setEditingValues((current) => ({ ...current, unit_name: event.target.value }))
                      }
                      maxLength={80}
                      aria-label={bengali ? 'এককের নাম সম্পাদনা' : 'Edit unit name'}
                    />
                  ) : (
                    <strong className="product-units-name">
                      {getProductUnitDisplayName(unit.unit_name, bengali, unit.unit_code)}
                    </strong>
                  )}
                  <span className={`product-units-status ${unit.is_active ? 'active' : 'inactive'}`}>
                    {unit.is_active
                      ? (bengali ? 'সক্রিয়' : 'Active')
                      : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                  </span>
                </div>
                <dl className="product-units-details">
                  <div className="product-units-detail">
                    <dt>{bengali ? 'কোড' : 'Code'}</dt>
                    <dd><code>{unit.unit_code}</code></dd>
                  </div>
                  <div className="product-units-detail">
                    <dt>{bengali ? 'প্রতীক' : 'Symbol'}</dt>
                    <dd>
                      {editingUnitId === unit.id ? (
                        <input
                          className="product-units-edit-input"
                          value={editingValues.unit_symbol}
                          onChange={(event) =>
                            setEditingValues((current) => ({ ...current, unit_symbol: event.target.value }))
                          }
                          maxLength={20}
                          aria-label={bengali ? 'এককের প্রতীক সম্পাদনা' : 'Edit unit symbol'}
                        />
                      ) : (
                        unit.unit_symbol
                      )}
                    </dd>
                  </div>
                  <div className="product-units-detail">
                    <dt>{bengali ? 'দশমিক স্থান' : 'Decimal places'}</dt>
                    <dd>
                      {editingUnitId === unit.id ? (
                        <input
                          className="product-units-edit-input product-units-decimals"
                          type="number"
                          value={editingValues.decimal_places}
                          onChange={(event) =>
                            setEditingValues((current) => ({ ...current, decimal_places: event.target.value }))
                          }
                          min={0}
                          max={6}
                          step={1}
                          required
                          aria-label={bengali ? 'দশমিক স্থান সম্পাদনা' : 'Edit decimal places'}
                        />
                      ) : (
                        unit.decimal_places
                      )}
                    </dd>
                  </div>
                </dl>
                {canManage && (
                  <div className="product-units-item-actions">
                    <div className="product-units-actions">
                      {editingUnitId === unit.id ? (
                        <>
                          <button
                            type="button"
                            className="product-units-icon-action save"
                            onClick={() => void saveUnit(unit.id)}
                            disabled={busyUnitId === unit.id}
                            aria-label={bengali ? 'সংরক্ষণ করুন' : 'Save unit'}
                            title={bengali ? 'সংরক্ষণ করুন' : 'Save'}
                          >
                            {busyUnitId === unit.id
                              ? <LoaderCircle size={15} className="product-units-spin" />
                              : <Save size={15} />}
                          </button>
                          <button
                            type="button"
                            className="product-units-icon-action"
                            onClick={() => setEditingUnitId(null)}
                            disabled={busyUnitId === unit.id}
                            aria-label={bengali ? 'বাতিল' : 'Cancel edit'}
                            title={bengali ? 'বাতিল' : 'Cancel'}
                          >
                            <X size={15} />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="product-units-icon-action"
                          onClick={() => {
                            setEditingUnitId(unit.id)
                            setEditingValues({
                              unit_name: unit.unit_name,
                              unit_symbol: unit.unit_symbol,
                              decimal_places: String(unit.decimal_places),
                            })
                            setError('')
                          }}
                          disabled={busyUnitId === unit.id}
                          aria-label={`${bengali ? 'সম্পাদনা' : 'Edit'} ${getProductUnitDisplayName(unit.unit_name, bengali, unit.unit_code)}`}
                          title={bengali ? 'সম্পাদনা' : 'Edit'}
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`product-units-toggle ${unit.is_active ? 'deactivate' : 'activate'}`}
                        onClick={() => void toggleUnit(unit)}
                        disabled={busyUnitId === unit.id || editingUnitId === unit.id}
                      >
                        {unit.is_active
                          ? <><Power size={14} />{bengali ? 'নিষ্ক্রিয়' : 'Deactivate'}</>
                          : <><Check size={14} />{bengali ? 'সক্রিয়' : 'Activate'}</>}
                      </button>
                    </div>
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
