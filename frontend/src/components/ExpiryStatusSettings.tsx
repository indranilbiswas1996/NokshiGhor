import { useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import {
  expiryStatusApi,
  type ExpiryStatusItem,
  type ExpiryStatusThresholds,
} from '../api/expiryStatus'
import './ExpiryStatusSettings.css'

interface ExpiryStatusSettingsProps {
  bengali: boolean
  canManage: boolean
  businessId: string | null
}

const statusDetails: Record<
  ExpiryStatusItem['id'],
  { status: string; colorName: string; hexCode: string; textColor: string }
> = {
  expired: { status: 'Expired', colorName: 'Dark Red', hexCode: '#991B1B', textColor: '#FFFFFF' },
  critical: { status: 'Critical', colorName: 'Red', hexCode: '#EF4444', textColor: '#FFFFFF' },
  warning: { status: 'Warning', colorName: 'Orange', hexCode: '#F97316', textColor: '#FFFFFF' },
  attention: { status: 'Attention', colorName: 'Yellow', hexCode: '#FACC15', textColor: '#422006' },
  safe: { status: 'Safe', colorName: 'Green', hexCode: '#16A34A', textColor: '#FFFFFF' },
}

function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (typeof detail === 'string') return detail
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default function ExpiryStatusSettings({
  bengali,
  canManage,
  businessId,
}: ExpiryStatusSettingsProps) {
  const [items, setItems] = useState<ExpiryStatusItem[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setNotice('')
    setItems([])

    if (!businessId) {
      setLoading(false)
      setError(bengali ? 'ব্যবসা নির্বাচন করুন।' : 'Select a business to view these settings.')
      return
    }

    expiryStatusApi.get()
      .then((result) => {
        if (active) setItems(result)
      })
      .catch((requestError: unknown) => {
        if (active) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [businessId, bengali])

  const updateItem = (id: ExpiryStatusItem['id'], expiry_left: string) => {
    setItems((previous) => previous.map((item) =>
      item.id === id ? { ...item, expiry_left } : item,
    ))
    setNotice('')
  }

  const thresholds: ExpiryStatusThresholds = {
    critical: Number(items.find((item) => item.id === 'critical')?.expiry_left),
    warning: Number(items.find((item) => item.id === 'warning')?.expiry_left),
    attention: Number(items.find((item) => item.id === 'attention')?.expiry_left),
  }
  const thresholdValues = Object.values(thresholds)
  const thresholdsValid = thresholdValues.every((value) =>
    Number.isInteger(value) && value > 0 && value <= 99999,
  ) && thresholds.critical < thresholds.warning
    && thresholds.warning < thresholds.attention

  const save = async () => {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const saved = await expiryStatusApi.save(thresholds)
      setItems(saved)
      setNotice(bengali ? 'মেয়াদ-স্থিতির সেটিংস সংরক্ষিত হয়েছে।' : 'Expiry status settings saved.')
    } catch (saveError: unknown) {
      setError(getErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel expiry-status-card">
      <div className="panel-header">
        <div>
          <h2>{bengali ? 'মেয়াদ শেষ হওয়ার অবস্থা' : 'Expiry Status'}</h2>
          <p>
            {canManage
              ? (bengali ? 'অবস্থার রং অপরিবর্তিত রেখে মেয়াদের সময়সীমা নির্ধারণ করুন।' : 'Edit expiry ranges; status labels and colors stay fixed.')
              : (bengali ? 'আপনার ব্যবসার মেয়াদ-স্থিতির নিয়ম।' : 'Expiry status rules for this business.')}
          </p>
        </div>
      </div>

      {error && <div className="expiry-status-message error" role="alert">{error}</div>}
      {notice && <div className="expiry-status-message success" role="status">{notice}</div>}

      <div className="expiry-status-table-wrap">
        <table className="expiry-status-table">
          <thead>
            <tr>
              <th>{bengali ? 'মেয়াদ বাকি (দিন)' : 'Expiry left (days)'}</th>
              <th>{bengali ? 'অবস্থা' : 'Status'}</th>
              <th>{bengali ? 'রঙের নাম' : 'Color Name'}</th>
              <th>{bengali ? 'হেক্স কোড' : 'Hex Code'}</th>
              <th>{bengali ? 'লেখার রং' : 'Text Color'}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5}>{bengali ? 'লোড হচ্ছে…' : 'Loading expiry status settings…'}</td></tr>
            ) : items.map((item) => (
              <tr key={item.id}>
                <td>
                  {canManage && ['critical', 'warning', 'attention'].includes(item.id) ? (
                    <input
                      className="expiry-days-input"
                      aria-label={`${item.id} expiry day threshold`}
                      type="number"
                      min={1}
                      max={99999}
                      step={1}
                      value={item.expiry_left}
                      onChange={(event) => updateItem(item.id, event.target.value)}
                      disabled={saving}
                    />
                  ) : item.id === 'safe' ? (
                    `More than ${items.find((entry) => entry.id === 'attention')?.expiry_left ?? '90'} days`
                  ) : (
                    item.expiry_left
                  )}
                </td>
                <td>
                  {statusDetails[item.id].status}
                </td>
                <td>
                  <span
                    className="expiry-color-name"
                    style={{
                      backgroundColor: statusDetails[item.id].hexCode,
                      color: statusDetails[item.id].textColor,
                    }}
                  >
                    {statusDetails[item.id].colorName}
                  </span>
                </td>
                <td><code>{statusDetails[item.id].hexCode}</code></td>
                <td>
                  <span className="expiry-text-color">
                    <span
                      className="expiry-text-color-sample"
                      style={{
                        backgroundColor: statusDetails[item.id].hexCode,
                        color: statusDetails[item.id].textColor,
                      }}
                    >
                      Aa
                    </span>
                    <code>{statusDetails[item.id].textColor}</code>
                  </span>
                </td>
              </tr>
            ))}
            {!loading && !error && items.length === 0 && (
              <tr><td colSpan={5}>{bengali ? 'কোনো সেটিংস পাওয়া যায়নি।' : 'No expiry status settings found.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {canManage && (
        <div className="expiry-status-actions">
          <button
            type="button"
            className="primary-button"
            onClick={save}
            disabled={loading || saving || Boolean(error) || items.length !== 5 || !thresholdsValid}
          >
            {saving
              ? (bengali ? 'সংরক্ষণ হচ্ছে…' : 'Saving…')
              : (bengali ? 'পরিবর্তন সংরক্ষণ করুন' : 'Save Changes')}
          </button>
        </div>
      )}
    </section>
  )
}
