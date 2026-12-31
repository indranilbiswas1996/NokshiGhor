import { useEffect, useState } from 'react'
import { Award, CalendarDays, Clock3, Crown, FileText, Gem, Medal, Save } from 'lucide-react'
import {
  reportAccessApi,
  type ReportAccess,
  type ReportAccessStatus,
  type ReportPlanId,
} from '../api/reportAccess'
import './ReportAccessSettings.css'

interface ReportAccessSettingsProps {
  businessId: string
  businessName: string
  isSuperAdmin: boolean
  bengali: boolean
}

const plans: {
  id: ReportPlanId
  name: string
  price: string
  reports: string
}[] = [
  { id: 'silver', name: 'Silver', price: '₹4,999', reports: '2 reports' },
  { id: 'gold', name: 'Gold', price: '₹9,999', reports: '5 reports' },
  { id: 'platinum', name: 'Platinum', price: '₹14,999', reports: '7 reports' },
  { id: 'diamond', name: 'Diamond', price: '₹19,999', reports: 'All 9 reports' },
]

function getErrorMessage(error: unknown) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail
  return typeof detail === 'string'
    ? detail
    : 'Unable to load or save report access. Please try again.'
}

function getStatusLabel(status: ReportAccessStatus, bengali: boolean) {
  const labels: Record<ReportAccessStatus, [string, string]> = {
    unassigned: ['Not assigned', 'বরাদ্দ করা হয়নি'],
    scheduled: ['Scheduled', 'নির্ধারিত'],
    active: ['Active', 'সক্রিয়'],
    expired: ['Expired', 'মেয়াদ শেষ'],
  }
  return bengali ? labels[status][1] : labels[status][0]
}

function formatSubscriptionDate(value: string, bengali: boolean) {
  if (!value) return '—'
  return new Date(`${value}T00:00:00`).toLocaleDateString(bengali ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function getDaysRemaining(value: string) {
  if (!value) return null
  const [year, month, day] = value.split('-').map(Number)
  const expiryDay = Date.UTC(year, month - 1, day)
  const today = new Date()
  const currentDay = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.ceil((expiryDay - currentDay) / 86_400_000)
}

function formatDaysRemaining(days: number | null, bengali: boolean) {
  if (days === null) return ''
  if (days === 0) return bengali ? 'আজ মেয়াদ শেষ' : 'Expires today'
  if (days < 0) {
    const elapsed = Math.abs(days)
    return bengali ? `${elapsed} দিন আগে মেয়াদ শেষ` : `Expired ${elapsed} day${elapsed === 1 ? '' : 's'} ago`
  }
  return bengali ? `${days} দিন বাকি` : `${days} day${days === 1 ? '' : 's'} left`
}

export default function ReportAccessSettings({
  businessId,
  businessName,
  isSuperAdmin,
  bengali,
}: ReportAccessSettingsProps) {
  const [reportAccess, setReportAccess] = useState<ReportAccess | null>(null)
  const [selectedPlan, setSelectedPlan] = useState<ReportPlanId | null>(null)
  const [subscriptionDate, setSubscriptionDate] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const label = (english: string, bangla: string) => bengali ? bangla : english
  const validDates = Boolean(
    subscriptionDate && expiryDate && subscriptionDate <= expiryDate,
  )
  const expiryDaysRemaining = getDaysRemaining(expiryDate)
  const hasChanges = Boolean(
    selectedPlan
      && (
        selectedPlan !== reportAccess?.plan_id
        || subscriptionDate !== (reportAccess?.subscription_date ?? '')
        || expiryDate !== (reportAccess?.expiry_date ?? '')
      ),
  )

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setReportAccess(null)
    setSelectedPlan(null)
    setSubscriptionDate('')
    setExpiryDate('')

    void (async () => {
      try {
        const result = await reportAccessApi.getForAccessControl()
        if (!active) return
        setReportAccess(result)
        setSelectedPlan(result.plan_id)
        setSubscriptionDate(result.subscription_date ?? '')
        setExpiryDate(result.expiry_date ?? '')
      } catch (loadError: unknown) {
        if (active) setError(getErrorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }
    })()

    return () => {
      active = false
    }
  }, [businessId])

  async function saveReportAccess() {
    if (!isSuperAdmin || !selectedPlan || !validDates || !hasChanges) return
    setSaving(true)
    setError('')
    try {
      const updated = await reportAccessApi.assignForBusiness({
        plan_id: selectedPlan,
        subscription_date: subscriptionDate,
        expiry_date: expiryDate,
      })
      setReportAccess(updated)
      setSelectedPlan(updated.plan_id)
      setSubscriptionDate(updated.subscription_date ?? '')
      setExpiryDate(updated.expiry_date ?? '')
    } catch (saveError: unknown) {
      setError(getErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="access-demo-card report-access-settings">
      <header className="report-access-heading">
        <div className="report-access-heading-icon"><FileText size={19} /></div>
        <div>
          <strong>{label('Report Access', 'রিপোর্ট অ্যাক্সেস')}</strong>
          <span>{label(
            `${businessName} · subscription plan and report access`,
            `${businessName} · সাবস্ক্রিপশন প্ল্যান ও রিপোর্ট অ্যাক্সেস`,
          )}</span>
        </div>
        {reportAccess && !loading && (
          <span className={`report-access-status ${reportAccess.status}`}>
            {getStatusLabel(reportAccess.status, bengali)}
          </span>
        )}
      </header>

      {error && <div className="access-control-error" role="alert">{error}</div>}

      <div className="report-access-plan-grid">
        {plans.map((plan) => (
          (() => {
            const isSelected = selectedPlan === plan.id
            const PlanIcon = plan.id === 'gold'
              ? Award
              : plan.id === 'platinum'
                ? Crown
                : plan.id === 'diamond'
                  ? Gem
                  : Medal
            return (
              <button
                type="button"
                key={plan.id}
                className={`report-access-plan-card ${plan.id} ${isSelected ? 'selected' : ''}`}
                onClick={() => setSelectedPlan(plan.id)}
                disabled={!isSuperAdmin || loading || saving}
                aria-pressed={isSelected}
              >
                <span className={`report-access-plan-name ${isSelected ? '' : `reports-plan-banner reports-library-plan ${plan.id}`}`}>
                  <PlanIcon size={16} />{plan.name}
                </span>
                <strong>{plan.price}</strong>
                <span>{label(plan.reports, plan.reports === 'All 9 reports' ? 'সমস্ত ৯টি রিপোর্ট' : `${plan.reports.split(' ')[0]}টি রিপোর্ট`)}</span>
                {isSelected && (
                  <span className="report-access-selected-tag">
                    {label('Selected', 'নির্বাচিত')}
                  </span>
                )}
              </button>
            )
          })()
        ))}
      </div>

      <div className="report-access-dates">
        <label className="report-access-date-field">
          <span className="report-access-date-heading"><span><CalendarDays size={14} />{label('Subscription date', 'সাবস্ক্রিপশনের তারিখ')}</span></span>
          <strong className="report-access-date-preview">{formatSubscriptionDate(subscriptionDate, bengali)}</strong>
          <input
            type="date"
            value={subscriptionDate}
            disabled={!isSuperAdmin || loading || saving}
            onChange={(event) => setSubscriptionDate(event.target.value)}
          />
        </label>
        <label className="report-access-date-field">
          <span className="report-access-date-heading">
            <span><Clock3 size={14} />{label('Expiry date', 'মেয়াদ শেষের তারিখ')}</span>
            {expiryDaysRemaining !== null && (
              <span className={`report-access-days ${expiryDaysRemaining < 0 ? 'expired' : expiryDaysRemaining <= 7 ? 'soon' : 'remaining'}`}>
                {formatDaysRemaining(expiryDaysRemaining, bengali)}
              </span>
            )}
          </span>
          <strong className="report-access-date-preview">{formatSubscriptionDate(expiryDate, bengali)}</strong>
          <input
            type="date"
            value={expiryDate}
            disabled={!isSuperAdmin || loading || saving}
            onChange={(event) => setExpiryDate(event.target.value)}
            min={subscriptionDate || undefined}
          />
        </label>
        <p className="report-access-date-hint">
          {label(
            'Reports are available from the subscription date through the expiry date, inclusive.',
            'সাবস্ক্রিপশন তারিখ থেকে মেয়াদ শেষের তারিখ পর্যন্ত রিপোর্ট চালু থাকবে।',
          )}
        </p>
        {subscriptionDate && expiryDate && subscriptionDate > expiryDate && (
          <p className="report-access-date-error" role="alert">
            {label(
              'Expiry date must be on or after the subscription date.',
              'মেয়াদ শেষের তারিখ সাবস্ক্রিপশনের তারিখের আগে হতে পারবে না।',
            )}
          </p>
        )}
      </div>

      {isSuperAdmin && (
        <footer className="report-access-footer">
          {loading && <span>{label('Loading report access…', 'রিপোর্ট অ্যাক্সেস লোড হচ্ছে…')}</span>}
          <button
            type="button"
            className="access-control-save"
            onClick={saveReportAccess}
            disabled={loading || saving || !selectedPlan || !validDates || !hasChanges}
          >
            <Save size={15} />
            {saving
              ? label('Saving…', 'সংরক্ষণ হচ্ছে…')
              : label('Save report access', 'রিপোর্ট অ্যাক্সেস সংরক্ষণ')}
          </button>
        </footer>
      )}

      {!isSuperAdmin && !loading && (
        <p className="report-access-read-only">
          {reportAccess?.plan_id
            ? label('Report subscription is view-only for Owners.', 'মালিকদের জন্য রিপোর্ট সাবস্ক্রিপশন শুধু দেখার অনুমতি।')
            : label('No report subscription has been assigned to this business.', 'এই ব্যবসার জন্য কোনো রিপোর্ট সাবস্ক্রিপশন বরাদ্দ করা হয়নি।')}
        </p>
      )}
    </section>
  )
}
