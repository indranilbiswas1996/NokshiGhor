import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronDown } from 'lucide-react'
import {
  getDashboardDatePreset,
  type DashboardDatePreset,
  type DashboardDateRange,
} from '../utils/dashboardDate'
import './DashboardDateFilter.css'

type DateSelectionMode = 'single' | 'preset' | 'custom'

interface DashboardDateFilterProps {
  period: DashboardDateRange
  bengali: boolean
  onApply: (period: DashboardDateRange) => void
}

const presets: DashboardDatePreset[] = [
  'today',
  'yesterday',
  'last_7_days',
  'this_month',
  'this_year',
]

function formatDate(value: string, bengali: boolean): string {
  if (!value) return ''

  return new Date(`${value}T00:00:00`).toLocaleDateString(
    bengali ? 'bn-BD' : 'en-GB',
    { day: 'numeric', month: 'short', year: 'numeric' },
  )
}

function getPresetLabel(preset: DashboardDatePreset, bengali: boolean): string {
  const labels: Record<DashboardDatePreset, [string, string]> = {
    today: ['Today', 'আজ'],
    yesterday: ['Yesterday', 'গতকাল'],
    last_7_days: ['Last 7 days', 'গত ৭ দিন'],
    this_month: ['This month', 'এই মাস'],
    this_year: ['This year', 'এই বছর'],
  }

  return labels[preset][bengali ? 1 : 0]
}

export default function DashboardDateFilter({
  period,
  bengali,
  onApply,
}: DashboardDateFilterProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [mode, setMode] = useState<DateSelectionMode>('preset')
  const [preset, setPreset] = useState<DashboardDatePreset>('this_month')
  const [fromDate, setFromDate] = useState(period.fromDate)
  const [toDate, setToDate] = useState(period.toDate)
  const [error, setError] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  const openFilter = () => {
    setFromDate(period.fromDate)
    setToDate(period.toDate)
    setError('')
    setIsOpen((open) => !open)
  }

  const changeMode = (nextMode: DateSelectionMode) => {
    setMode(nextMode)
    setError('')

    if (nextMode === 'single') {
      setToDate(fromDate)
    } else if (nextMode === 'preset') {
      const nextPeriod = getDashboardDatePreset(preset)
      setFromDate(nextPeriod.fromDate)
      setToDate(nextPeriod.toDate)
    }
  }

  const changePreset = (nextPreset: DashboardDatePreset) => {
    setPreset(nextPreset)
    const nextPeriod = getDashboardDatePreset(nextPreset)
    setFromDate(nextPeriod.fromDate)
    setToDate(nextPeriod.toDate)
    setError('')
  }

  const applyFilter = () => {
    const selectedPeriod = {
      fromDate,
      toDate: mode === 'single' ? fromDate : toDate,
    }

    if (!selectedPeriod.fromDate || !selectedPeriod.toDate) {
      setError(bengali ? 'তারিখ নির্বাচন করুন।' : 'Select the required date or dates.')
      return
    }

    if (selectedPeriod.fromDate > selectedPeriod.toDate) {
      setError(bengali ? 'শুরুর তারিখ শেষের তারিখের পরে হতে পারে না।' : 'The start date must be on or before the end date.')
      return
    }

    onApply(selectedPeriod)
    setIsOpen(false)
  }

  const dateLabel = period.fromDate === period.toDate
    ? formatDate(period.fromDate, bengali)
    : `${formatDate(period.fromDate, bengali)} – ${formatDate(period.toDate, bengali)}`

  return (
    <div className="dashboard-date-filter" ref={containerRef}>
      <button
        type="button"
        className="outline-button dashboard-date-trigger"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={bengali ? 'তারিখের পরিসর নির্বাচন করুন' : 'Select dashboard date range'}
        onClick={openFilter}
      >
        <CalendarDays size={16} />
        <span>{dateLabel}</span>
        <ChevronDown size={15} />
      </button>
      {isOpen && (
        <div className="dashboard-date-popover" role="dialog" aria-label={bengali ? 'তারিখ ফিল্টার' : 'Dashboard date filter'}>
          <label className="dashboard-date-field">
            <span>{bengali ? 'তারিখের ধরন' : 'Date selection'}</span>
            <select
              value={mode}
              onChange={(event) => changeMode(event.target.value as DateSelectionMode)}
            >
              <option value="single">{bengali ? 'একটি তারিখ' : 'Single date'}</option>
              <option value="preset">{bengali ? 'নির্দিষ্ট সময়সীমা' : 'Preset range'}</option>
              <option value="custom">{bengali ? 'কাস্টম তারিখের পরিসর' : 'Custom date range'}</option>
            </select>
          </label>

          {mode === 'preset' && (
            <label className="dashboard-date-field">
              <span>{bengali ? 'সময়সীমা' : 'Range'}</span>
              <select
                value={preset}
                onChange={(event) => changePreset(event.target.value as DashboardDatePreset)}
              >
                {presets.map((item) => (
                  <option value={item} key={item}>{getPresetLabel(item, bengali)}</option>
                ))}
              </select>
            </label>
          )}

          {mode === 'single' ? (
            <label className="dashboard-date-field">
              <span>{bengali ? 'তারিখ' : 'Date'}</span>
              <input
                type="date"
                value={fromDate}
                onChange={(event) => {
                  setFromDate(event.target.value)
                  setToDate(event.target.value)
                  setError('')
                }}
              />
            </label>
          ) : mode === 'custom' ? (
            <div className="dashboard-date-range-fields">
              <label className="dashboard-date-field">
                <span>{bengali ? 'শুরুর তারিখ' : 'From'}</span>
                <input
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(event) => {
                    setFromDate(event.target.value)
                    setError('')
                  }}
                />
              </label>
              <label className="dashboard-date-field">
                <span>{bengali ? 'শেষের তারিখ' : 'To'}</span>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(event) => {
                    setToDate(event.target.value)
                    setError('')
                  }}
                />
              </label>
            </div>
          ) : (
            <p className="dashboard-date-preview">
              {formatDate(fromDate, bengali)} – {formatDate(toDate, bengali)}
            </p>
          )}

          {error && <p className="dashboard-date-error" role="alert">{error}</p>}
          <div className="dashboard-date-actions">
            <button type="button" className="dashboard-date-cancel" onClick={() => setIsOpen(false)}>
              {bengali ? 'বাতিল' : 'Cancel'}
            </button>
            <button type="button" className="dashboard-date-apply" onClick={applyFilter}>
              {bengali ? 'প্রয়োগ করুন' : 'Apply'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
