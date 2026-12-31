import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Award,
  CalendarDays,
  Clock3,
  Crown,
  Download,
  FileText,
  Gem,
  LockKeyhole,
  Medal,
  Search,
  X,
  Zap,
} from 'lucide-react'
import { dashboardApi } from '../api/dashboard'
import { inventoryApi } from '../api/inventory'
import { taxApi } from '../api/tax'
import {
  reportAccessApi,
  type ReportAccess,
  type ReportAccessStatus,
} from '../api/reportAccess'
import './ReportsManagementPage.css'

type PlanId = 'silver' | 'gold' | 'platinum' | 'diamond'
type ReportPeriod = 'dateRange' | 'financialYear' | 'snapshot'
type ReportCategory = 'Sales' | 'Purchases' | 'Inventory' | 'Tax' | 'Customers' | 'Finance'

interface ReportDefinition {
  id: string
  title: string
  description: string
  category: ReportCategory
  period: ReportPeriod
  minimumPlan: PlanId
}

interface ReportTable {
  columns: string[]
  rows: string[][]
}

const reports: ReportDefinition[] = [
  {
    id: 'sales-summary',
    title: 'Sales Summary',
    description: 'Review net sales, discounts, returns, and order count.',
    category: 'Sales',
    period: 'dateRange',
    minimumPlan: 'silver',
  },
  {
    id: 'low-stock',
    title: 'Low Stock Products',
    description: 'Find products that need replenishment right now.',
    category: 'Inventory',
    period: 'snapshot',
    minimumPlan: 'silver',
  },
  {
    id: 'product-sales',
    title: 'Product-wise Sales',
    description: 'Compare quantity sold and sales value by product.',
    category: 'Sales',
    period: 'dateRange',
    minimumPlan: 'gold',
  },
  {
    id: 'purchase-summary',
    title: 'Purchase Summary',
    description: 'Track supplier purchases, received stock, and totals.',
    category: 'Purchases',
    period: 'dateRange',
    minimumPlan: 'gold',
  },
  {
    id: 'inventory-valuation',
    title: 'Inventory Valuation',
    description: 'See the current stock quantity and purchase value.',
    category: 'Inventory',
    period: 'snapshot',
    minimumPlan: 'gold',
  },
  {
    id: 'tax-summary',
    title: 'Tax Summary',
    description: 'Summarize collected tax by tax type for filing.',
    category: 'Tax',
    period: 'snapshot',
    minimumPlan: 'platinum',
  },
  {
    id: 'customer-balances',
    title: 'Customer Balances',
    description: 'Review customer balances and amounts due today.',
    category: 'Customers',
    period: 'snapshot',
    minimumPlan: 'platinum',
  },
  {
    id: 'profit-loss',
    title: 'Profit & Loss',
    description: 'Compare income, cost of goods, and operating expenses.',
    category: 'Finance',
    period: 'financialYear',
    minimumPlan: 'diamond',
  },
  {
    id: 'stock-movement',
    title: 'Stock Movement',
    description: 'Follow stock received, sold, returned, and adjusted.',
    category: 'Inventory',
    period: 'dateRange',
    minimumPlan: 'diamond',
  },
]

const plans: { id: PlanId; title: string }[] = [
  { id: 'silver', title: 'Silver' },
  { id: 'gold', title: 'Gold' },
  { id: 'platinum', title: 'Platinum' },
  { id: 'diamond', title: 'Diamond' },
]

const categories = ['All', 'Sales', 'Inventory', 'Purchases', 'Tax', 'Customers', 'Finance'] as const
const reportsWithData = new Set([
  'sales-summary',
  'low-stock',
  'product-sales',
  'purchase-summary',
  'inventory-valuation',
  'tax-summary',
])

const reportSamplePreviews: Record<string, ReportTable> = {
  'sales-summary': {
    columns: ['Metric', 'Sample value'],
    rows: [
      ['Net sales', '₹ 1,24,500'],
      ['Orders', '86'],
      ['Discounts', '₹ 4,250'],
      ['Returns', '₹ 1,200'],
      ['Gross profit', '₹ 38,640'],
    ],
  },
  'low-stock': {
    columns: ['Product', 'SKU', 'Available', 'Minimum'],
    rows: [
      ['LED Bulb 9W', 'DEMO-001', '2', '10'],
      ['Copper Wire 1mm', 'DEMO-002', '4', '12'],
      ['Wall Switch 6A', 'DEMO-003', '0', '8'],
      ['PVC Tape', 'DEMO-004', '3', '15'],
      ['Ceiling Rose', 'DEMO-005', '1', '6'],
    ],
  },
  'product-sales': {
    columns: ['Product', 'Qty sold', 'Sales value'],
    rows: [
      ['LED Bulb 9W', '64', '₹ 12,800'],
      ['Copper Wire 1mm', '28', '₹ 21,000'],
      ['Wall Switch 6A', '53', '₹ 7,950'],
      ['PVC Tape', '91', '₹ 4,550'],
      ['Ceiling Rose', '37', '₹ 5,550'],
    ],
  },
  'purchase-summary': {
    columns: ['Metric', 'Sample value'],
    rows: [
      ['Purchase orders', '23'],
      ['Received orders', '21'],
      ['Purchase value', '₹ 2,18,750'],
      ['Outstanding amount', '₹ 34,500'],
      ['Items received', '1,426'],
    ],
  },
  'inventory-valuation': {
    columns: ['Metric', 'Sample value'],
    rows: [
      ['Tracked products', '128'],
      ['Units in stock', '1,426'],
      ['Estimated purchase value', '₹ 8,42,600'],
      ['Estimated retail value', '₹ 10,96,400'],
      ['Low-stock products', '12'],
    ],
  },
  'tax-summary': {
    columns: ['Tax type', 'Collected', 'Transactions'],
    rows: [
      ['GST 18%', '₹ 42,860', '84'],
      ['GST 12%', '₹ 12,300', '39'],
      ['GST 5%', '₹ 3,480', '22'],
      ['GST 3%', '₹ 1,260', '8'],
      ['Total', '₹ 59,900', '153'],
    ],
  },
  'customer-balances': {
    columns: ['Customer', 'Bills', 'Balance due'],
    rows: [
      ['Customer A', '4', '₹ 8,500'],
      ['Customer B', '3', '₹ 4,250'],
      ['Customer C', '2', '₹ 3,100'],
      ['Customer D', '2', '₹ 2,750'],
      ['Customer E', '1', '₹ 1,800'],
    ],
  },
  'profit-loss': {
    columns: ['Line item', 'Sample value'],
    rows: [
      ['Sales revenue', '₹ 18,42,000'],
      ['Cost of goods sold', '−₹ 11,76,000'],
      ['Gross profit', '₹ 6,66,000'],
      ['Operating expenses', '−₹ 2,14,500'],
      ['Net profit', '₹ 4,51,500'],
    ],
  },
  'stock-movement': {
    columns: ['Product', 'Received', 'Sold', 'Adjusted'],
    rows: [
      ['LED Bulb 9W', '120', '64', '0'],
      ['Copper Wire 1mm', '40', '28', '−1'],
      ['Wall Switch 6A', '80', '53', '0'],
      ['PVC Tape', '100', '91', '−2'],
      ['Ceiling Rose', '45', '37', '0'],
    ],
  },
}

type CategoryFilter = typeof categories[number]

function toInputDate(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getCurrentMonthRange() {
  const now = new Date()
  return {
    from: toInputDate(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: toInputDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  }
}

function getFinancialYears() {
  const now = new Date()
  const currentStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1
  return Array.from({ length: 6 }, (_, index) => {
    const start = currentStart - index
    return `${start}-${String(start + 1).slice(-2)}`
  })
}

function getFinancialYearRange(financialYear: string) {
  const startYear = Number(financialYear.slice(0, 4))
  return {
    fromDate: `${startYear}-04-01`,
    toDate: `${startYear + 1}-03-31`,
  }
}

function formatCurrency(value: number, bengali: boolean) {
  return new Intl.NumberFormat(bengali ? 'bn-BD' : 'en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value)
}

function escapeCsv(value: string) {
  return `"${value.replaceAll('"', '""')}"`
}

function getErrorMessage(error: unknown) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail
  return typeof detail === 'string'
    ? detail
    : 'Unable to load report data. Please try again.'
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

function formatSubscriptionDate(value: string | null, bengali: boolean) {
  if (!value) return '—'
  return new Date(`${value}T00:00:00`).toLocaleDateString(bengali ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function getDaysRemaining(value: string | null) {
  if (!value) return null
  const [year, month, day] = value.split('-').map(Number)
  const expiryDay = Date.UTC(year, month - 1, day)
  const today = new Date()
  const currentDay = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.ceil((expiryDay - currentDay) / 86_400_000)
}

function formatDaysRemaining(days: number | null, bengali: boolean) {
  if (days === null) return bengali ? 'মেয়াদ নেই' : 'No expiry date'
  if (days === 0) return bengali ? 'আজ মেয়াদ শেষ' : 'Expires today'
  if (days < 0) {
    const elapsed = Math.abs(days)
    return bengali ? `${elapsed} দিন আগে মেয়াদ শেষ` : `Expired ${elapsed} day${elapsed === 1 ? '' : 's'} ago`
  }
  return bengali ? `${days} দিন বাকি` : `${days} day${days === 1 ? '' : 's'} left`
}

interface ReportsManagementProps {
  businessId: string
  businessName: string
  branchId: string | null
  bengali: boolean
}

export default function ReportsManagementPage({
  businessId,
  businessName,
  branchId,
  bengali,
}: ReportsManagementProps) {
  const monthRange = getCurrentMonthRange()
  const [reportAccess, setReportAccess] = useState<ReportAccess | null>(null)
  const [accessLoading, setAccessLoading] = useState(true)
  const [accessError, setAccessError] = useState('')
  const [selectedReportId, setSelectedReportId] = useState(reports[0].id)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [category, setCategory] = useState<CategoryFilter>('All')
  const [search, setSearch] = useState('')
  const [rangeMode, setRangeMode] = useState<'currentMonth' | 'custom'>('currentMonth')
  const [fromDate, setFromDate] = useState(monthRange.from)
  const [toDate, setToDate] = useState(monthRange.to)
  const [financialYear, setFinancialYear] = useState(getFinancialYears()[0])
  const [table, setTable] = useState<ReportTable | null>(null)
  const [generatedPeriod, setGeneratedPeriod] = useState('')
  const [generatedAt, setGeneratedAt] = useState('')
  const [reportLoading, setReportLoading] = useState(false)
  const [reportError, setReportError] = useState('')
  const [batchResults, setBatchResults] = useState<Record<string, { table: ReportTable; period: string }>>({})

  const label = (english: string, bangla: string) => bengali ? bangla : english
  const selectedReport = reports.find((report) => report.id === selectedReportId) ?? reports[0]
  const currentPlan = plans.find((plan) => plan.id === reportAccess?.plan_id)
  const expiryDaysRemaining = getDaysRemaining(reportAccess?.expiry_date ?? null)
  const PlanIcon = currentPlan?.id === 'gold'
    ? Award
    : currentPlan?.id === 'platinum'
      ? Crown
      : currentPlan?.id === 'diamond'
        ? Gem
        : Medal
  const availableReports = reports.filter((report) =>
    Boolean(reportAccess?.is_active && reportAccess.report_ids.includes(report.id)),
  )
  const isReportAvailable = availableReports.some((report) => report.id === selectedReport.id)
  const isUpgradeRequired = Boolean(
    reportAccess?.status === 'active'
    && reportAccess.plan_id
    && !reportAccess.report_ids.includes(selectedReport.id),
  )
  const requiredPlan = plans.find((plan) => plan.id === selectedReport.minimumPlan)!
  const isReportDataAvailable = reportsWithData.has(selectedReport.id)
  const validDateRange = selectedReport.period !== 'dateRange'
    || Boolean(fromDate && toDate && fromDate <= toDate)
  const reportPeriod = selectedReport.period === 'snapshot'
    ? label('Current snapshot', 'বর্তমান অবস্থা')
    : selectedReport.period === 'financialYear'
      ? `${label('Financial year', 'অর্থবছর')} ${financialYear}`
      : rangeMode === 'currentMonth'
        ? label('Current month', 'চলতি মাস')
        : `${fromDate || '—'} to ${toDate || '—'}`

  const filteredReports = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return reports.filter((report) => {
      const matchesCategory = category === 'All' || report.category === category
      const matchesSearch = !query
        || `${report.title} ${report.description} ${report.category}`.toLocaleLowerCase().includes(query)
      return matchesCategory && matchesSearch
    })
  }, [category, search])

  useEffect(() => {
    let active = true
    setAccessLoading(true)
    setAccessError('')
    setReportAccess(null)

    void reportAccessApi.getForReports()
      .then((result) => {
        if (active) setReportAccess(result)
      })
      .catch((loadError: unknown) => {
        if (active) setAccessError(getErrorMessage(loadError))
      })
      .finally(() => {
        if (active) setAccessLoading(false)
      })

    return () => {
      active = false
    }
  }, [businessId])

  useEffect(() => {
    if (!isModalOpen) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setIsModalOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isModalOpen])

  function selectReport(reportId: string) {
    setSelectedReportId(reportId)
    setTable(null)
    setReportError('')
    setBatchResults({})
    setIsModalOpen(true)
  }

  async function loadReportData(report: ReportDefinition): Promise<ReportTable> {
    if (report.id === 'tax-summary') {
      const { data } = await taxApi.getSalesReport(businessId, branchId)
      return {
        columns: ['Tax type', 'Collected tax', 'Transactions'],
        rows: data.tax_summary.map((item) => [
          item.tax_name || item.tax_code,
          formatCurrency(item.tax_amount, bengali),
          String(item.snapshot_count),
        ]),
      }
    }
    if (report.id === 'low-stock' || report.id === 'inventory-valuation') {
      const inventory = await inventoryApi.getInventory(branchId)
      if (report.id === 'low-stock') {
          const items = inventory.items.filter((item) => item.stock_status !== 'in_stock')
          return {
            columns: ['Product', 'SKU', 'Available', 'Minimum level', 'Status'],
            rows: items.map((item) => [
              item.product_name,
              item.sku || '—',
              String(item.available_quantity),
              String(item.min_stock_level),
              item.stock_status === 'out_of_stock' ? 'Out of stock' : 'Low stock',
            ]),
          }
      }
      const totalUnits = inventory.items.reduce((total, item) => total + item.available_quantity, 0)
      return {
            columns: ['Metric', 'Value'],
            rows: [
              ['Tracked products', String(inventory.summary.tracked_product_count)],
              ['Units in stock', String(totalUnits)],
              ['Estimated purchase value', formatCurrency(inventory.summary.estimated_purchase_value, bengali)],
            ],
      }
    }

    const period = report.period === 'financialYear'
      ? getFinancialYearRange(financialYear)
      : rangeMode === 'currentMonth'
        ? { fromDate: monthRange.from, toDate: monthRange.to }
        : { fromDate, toDate }
    const dashboard = await dashboardApi.getSummary(period, branchId)
    if (report.id === 'product-sales') {
      return {
            columns: ['Product', 'Units sold'],
            rows: dashboard.top_products.map((item) => [item.product_name, String(item.quantity_sold)]),
      }
    }
    if (report.id === 'purchase-summary') {
      return {
            columns: ['Metric', 'Value'],
            rows: [
              ['Purchase total', formatCurrency(dashboard.summary.purchases_total, bengali)],
              ['Change vs previous period', dashboard.summary.purchases_change_percent === null
                ? '—'
                : `${dashboard.summary.purchases_change_percent.toFixed(1)}%`],
            ],
      }
    }
    return {
            columns: ['Metric', 'Value'],
            rows: [
              ['Sales total', formatCurrency(dashboard.summary.sales_total, bengali)],
              ['Gross profit', dashboard.summary.gross_profit === null
                ? '—'
                : formatCurrency(dashboard.summary.gross_profit, bengali)],
              ['Change vs previous period', dashboard.summary.sales_change_percent === null
                ? '—'
                : `${dashboard.summary.sales_change_percent.toFixed(1)}%`],
            ],
    }
  }

  function getPeriodLabel(report: ReportDefinition) {
    if (report.period === 'snapshot') return label('Current snapshot', 'বর্তমান অবস্থা')
    if (report.period === 'financialYear') return `${label('Financial year', 'অর্থবছর')} ${financialYear}`
    return rangeMode === 'currentMonth'
      ? label('Current month', 'চলতি মাস')
      : `${fromDate || '—'} to ${toDate || '—'}`
  }

  async function generateReport() {
    if (!isReportAvailable || !validDateRange) return
    if (!isReportDataAvailable) {
      setReportError('This report is included in your plan, but its data source is not connected yet.')
      return
    }
    setReportLoading(true)
    setReportError('')
    setTable(null)
    setBatchResults({})
    try {
      const result = await loadReportData(selectedReport)
      setTable(result)
      setGeneratedPeriod(getPeriodLabel(selectedReport))
      setGeneratedAt(new Date().toLocaleString(bengali ? 'bn-BD' : 'en-IN'))
    } catch (loadError: unknown) {
      setReportError(getErrorMessage(loadError))
    } finally {
      setReportLoading(false)
    }
  }

  async function generateVisibleReports() {
    const entitledVisibleReports = filteredReports.filter((report) =>
      reportAccess?.is_active && reportAccess.report_ids.includes(report.id),
    )
    const visibleReports = entitledVisibleReports.filter((report) => reportsWithData.has(report.id))
    const skippedCount = entitledVisibleReports.length - visibleReports.length
    const invalidVisibleDateRange = rangeMode === 'custom'
      && visibleReports.some((report) => report.period === 'dateRange')
      && (!fromDate || !toDate || fromDate > toDate)
    if (!visibleReports.length) {
      const firstUnsupported = entitledVisibleReports[0]
      if (firstUnsupported) {
        setSelectedReportId(firstUnsupported.id)
        setIsModalOpen(true)
      }
      return
    }
    if (invalidVisibleDateRange) return
    setSelectedReportId(visibleReports[0].id)
    setIsModalOpen(true)
    setReportLoading(true)
    setReportError('')
    setTable(null)
    setBatchResults({})
    try {
      const entries = await Promise.all(visibleReports.map(async (report) => [
        report.id,
        { table: await loadReportData(report), period: getPeriodLabel(report) },
      ] as const))
      const results = Object.fromEntries(entries)
      setBatchResults(results)
      setTable(results[visibleReports[0].id].table)
      setGeneratedPeriod(results[visibleReports[0].id].period)
      setGeneratedAt(new Date().toLocaleString(bengali ? 'bn-BD' : 'en-IN'))
      if (skippedCount) {
        setReportError(`${skippedCount} visible ${skippedCount === 1 ? 'report was' : 'reports were'} skipped because its data source is not connected.`)
      }
    } catch (loadError: unknown) {
      setReportError(getErrorMessage(loadError))
    } finally {
      setReportLoading(false)
    }
  }

  function selectBatchReport(reportId: string) {
    const result = batchResults[reportId]
    if (!result) return
    setSelectedReportId(reportId)
    setTable(result.table)
    setGeneratedPeriod(result.period)
    setReportError('')
  }

  function downloadCsv() {
    if (!table) return
    const csv = [
      ['Report', selectedReport.title],
      ['Period', generatedPeriod],
      ['Business', businessName],
      [],
      table.columns,
      ...table.rows,
    ].map((row) => row.map(escapeCsv).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${selectedReport.id}-${toInputDate(new Date())}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="reports-page">
      <section className="reports-subscription" aria-labelledby="reports-subscription-heading">
        <div className="reports-subscription-copy">
          <div>
            <h2 id="reports-subscription-heading">{label('Business subscription', 'ব্যবসার সাবস্ক্রিপশন')}</h2>
            <p>{label('Your assigned plan controls which reports are available.', 'বরাদ্দ করা প্ল্যান নির্ধারণ করে কোন রিপোর্ট ব্যবহার করা যাবে।')}</p>
          </div>
          {accessLoading ? (
            <span className="reports-access-loading">{label('Loading subscription…', 'সাবস্ক্রিপশন লোড হচ্ছে…')}</span>
          ) : accessError ? (
            <span className="reports-access-error" role="alert">{accessError}</span>
          ) : (
            <div className="reports-plan-status-row">
              <span className={`reports-plan-banner ${currentPlan?.id ?? 'unassigned'}`}>
                <PlanIcon size={16} />
                <strong>{currentPlan?.title ?? label('No plan assigned', 'কোনো প্ল্যান বরাদ্দ নেই')}</strong>
              </span>
              <span className={`reports-status ${reportAccess?.status ?? 'unassigned'}`}>
                <span />{getStatusLabel(reportAccess?.status ?? 'unassigned', bengali)}
              </span>
              {expiryDaysRemaining !== null && (
                <span className={`reports-days-left ${expiryDaysRemaining < 0 ? 'expired' : expiryDaysRemaining <= 7 ? 'soon' : 'remaining'}`}>
                  {formatDaysRemaining(expiryDaysRemaining, bengali)}
                </span>
              )}
            </div>
          )}
        </div>
        {!accessLoading && !accessError && (
          <div className="reports-subscription-dates">
            <div className="reports-date-tile subscription">
              <span className="reports-date-label"><CalendarDays size={14} />{label('Subscription date', 'সাবস্ক্রিপশনের তারিখ')}</span>
              <strong>{formatSubscriptionDate(reportAccess?.subscription_date ?? null, bengali)}</strong>
            </div>
            <div className="reports-date-tile expiry">
              <span className="reports-date-label"><Clock3 size={14} />{label('Expiry date', 'মেয়াদ শেষের তারিখ')}</span>
              <strong>{formatSubscriptionDate(reportAccess?.expiry_date ?? null, bengali)}</strong>
            </div>
          </div>
        )}
      </section>

      <section className="reports-library" aria-labelledby="reports-library-heading">
        <div className="reports-library-heading">
          <div>
            <h2 id="reports-library-heading">{label('Report library', 'রিপোর্ট লাইব্রেরি')}</h2>
            <span className="reports-library-count">{availableReports.length} {label('of', 'এর মধ্যে')} {reports.length} {label('reports available', 'টি রিপোর্ট চালু')}</span>
          </div>
          <div className="reports-library-actions">
            <label className="reports-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={label('Search reports', 'রিপোর্ট খুঁজুন')}
                aria-label={label('Search reports', 'রিপোর্ট খুঁজুন')}
              />
            </label>
            <button
              type="button"
              className="reports-batch-button"
              onClick={() => void generateVisibleReports()}
              disabled={!filteredReports.some((report) => availableReports.some((available) => available.id === report.id) && reportsWithData.has(report.id)) || reportLoading}
            >
              <Zap size={14} />{reportLoading ? label('Generating…', 'তৈরি হচ্ছে…') : label('Generate all visible', 'দৃশ্যমান সব তৈরি করুন')}
            </button>
          </div>
        </div>
        <div className="reports-category-tabs" role="group" aria-label={label('Filter reports by category', 'বিভাগ অনুযায়ী রিপোর্ট ফিল্টার করুন')}>
          {categories.map((item) => (
            <button
              type="button"
              key={item}
              className={category === item ? 'active' : ''}
              onClick={() => setCategory(item)}
            >
              {item === 'All' ? label('All', 'সব') : item}
            </button>
          ))}
        </div>
        {filteredReports.length ? (
          <div className="reports-library-grid">
            {filteredReports.map((report) => {
              const isAvailable = Boolean(
                reportAccess?.is_active && reportAccess.report_ids.includes(report.id),
              )
              const PlanTierIcon = report.minimumPlan === 'gold'
                ? Award
                : report.minimumPlan === 'platinum'
                  ? Crown
                  : report.minimumPlan === 'diamond'
                    ? Gem
                    : Medal
              const planTitle = plans.find((plan) => plan.id === report.minimumPlan)?.title
              return (
                <button
                  type="button"
                  key={report.id}
                  className={`reports-library-card ${report.minimumPlan} ${selectedReport.id === report.id ? 'selected' : ''} ${!isAvailable ? 'locked' : ''}`}
                  onClick={() => selectReport(report.id)}
                  aria-haspopup="dialog"
                >
                  <span className="reports-library-card-top">
                    <span className={`reports-category-tag ${report.category.toLowerCase()}`}>{report.category}</span>
                    <span className={`reports-plan-banner reports-library-plan ${report.minimumPlan} ${isAvailable ? '' : 'locked'}`}>
                      <PlanTierIcon size={15} />
                      <strong>{planTitle}</strong>
                    </span>
                  </span>
                  <strong>{report.title}</strong>
                  <span className="reports-library-description">{report.description}</span>
                  <span className="reports-library-footer">
                    <span className="reports-library-meta">{report.category} <span>·</span> {report.period === 'snapshot'
                      ? label('No date filter', 'তারিখের ফিল্টার নেই')
                      : report.period === 'financialYear'
                        ? label('Financial year', 'অর্থবছর')
                        : label('Date range', 'তারিখের সীমা')}</span>
                    <span className={`reports-card-action ${isAvailable ? '' : 'locked'}`}>
                      {isAvailable ? (
                        <>{label('Open generator', 'জেনারেটর খুলুন')} <span>→</span></>
                      ) : (
                        <><LockKeyhole size={12} />{label('Locked', 'লকড')}</>
                      )}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="reports-empty-search">{label('No matching reports found.', 'কোনো মিল থাকা রিপোর্ট পাওয়া যায়নি।')}</div>
        )}
      </section>

      {isModalOpen && (
      <div
        className="reports-modal-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) setIsModalOpen(false)
        }}
      >
      <section className="reports-generator" role="dialog" aria-modal="true" aria-labelledby="reports-generator-heading">
        {Object.keys(batchResults).length > 1 && (
          <div className="reports-batch-tabs" role="tablist" aria-label={label('Generated reports', 'তৈরি করা রিপোর্ট')}>
            {Object.keys(batchResults).map((reportId) => {
              const report = reports.find((item) => item.id === reportId)!
              return (
                <button
                  type="button"
                  key={reportId}
                  role="tab"
                  aria-selected={selectedReportId === reportId}
                  className={selectedReportId === reportId ? 'active' : ''}
                  onClick={() => selectBatchReport(reportId)}
                >
                  {report.title}
                </button>
              )
            })}
          </div>
        )}
        <div className="reports-modal-header">
          <div>
            <span className="reports-eyebrow">{selectedReport.category}</span>
            <h2 id="reports-generator-heading">{selectedReport.title}</h2>
            <p>{selectedReport.description}</p>
          </div>
          <button type="button" className="reports-modal-close" onClick={() => setIsModalOpen(false)} aria-label={label('Close report generator', 'রিপোর্ট জেনারেটর বন্ধ করুন')}>
            <X size={19} />
          </button>
        </div>

        {!isReportAvailable ? (
          <div className={`reports-locked-panel ${isUpgradeRequired ? `upgrade ${selectedReport.minimumPlan}` : ''}`}>
            <LockKeyhole className="reports-locked-icon" size={21} />
            {isUpgradeRequired && (
              <span className={`reports-unlock-plan ${selectedReport.minimumPlan}`}>
                <LockKeyhole size={12} />{label('Unlock with', 'আনলক করতে')} {requiredPlan.title}
              </span>
            )}
            <strong>{accessLoading
              ? label('Checking report access…', 'রিপোর্ট অ্যাক্সেস যাচাই হচ্ছে…')
              : accessError
                ? label('Report access could not be verified.', 'রিপোর্ট অ্যাক্সেস যাচাই করা যায়নি।')
                : reportAccess?.status === 'scheduled'
                  ? label('This subscription has not started yet.', 'এই সাবস্ক্রিপশন এখনও শুরু হয়নি।')
                  : reportAccess?.status === 'expired'
                    ? label('This subscription has expired.', 'এই সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে।')
                    : !reportAccess?.plan_id
                      ? label('No report subscription is assigned to this business.', 'এই ব্যবসার জন্য কোনো রিপোর্ট সাবস্ক্রিপশন বরাদ্দ নেই।')
                      : label('This report is not included in the assigned plan.', 'এই রিপোর্টটি বরাদ্দ করা প্ল্যানে অন্তর্ভুক্ত নয়।')}</strong>
            <span>{label(
              reportAccess?.plan_id
                ? `Ask a Super Admin to update ${businessName}'s report access.`
                : `Ask a Super Admin to assign report access for ${businessName}.`,
              `${businessName}-এর রিপোর্ট অ্যাক্সেস পরিবর্তনের জন্য Super Admin-কে বলুন।`,
            )}</span>
            {reportSamplePreviews[selectedReport.id] && (
              <div className="reports-lock-preview">
                <div className="reports-lock-preview-heading">
                  <div>
                    <strong>{label('5-row sample preview', '৫ সারির নমুনা প্রিভিউ')}</strong>
                    <span>{label('Illustrative only · actual business data appears after access is granted.', 'শুধু নমুনা · অ্যাক্সেস পেলে প্রকৃত ব্যবসার ডেটা দেখা যাবে।')}</span>
                  </div>
                  <span className="reports-sample-tag">{label('SAMPLE DATA', 'নমুনা ডেটা')}</span>
                </div>
                <div className="reports-lock-preview-table-wrap">
                  <table className="reports-lock-preview-table">
                    <thead>
                      <tr>{reportSamplePreviews[selectedReport.id].columns.map((column) => <th key={column}>{column}</th>)}</tr>
                    </thead>
                    <tbody>
                      {reportSamplePreviews[selectedReport.id].rows.map((row, rowIndex) => (
                        <tr key={`${selectedReport.id}-sample-${rowIndex}`}>
                          {row.map((cell, cellIndex) => <td key={`${cellIndex}-${cell}`}>{cell}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : !isReportDataAvailable ? (
          <div className="reports-unavailable-panel">
            <FileText size={20} />
            <strong>{label('Report access is included in your plan.', 'এই রিপোর্টটি আপনার প্ল্যানে অন্তর্ভুক্ত।')}</strong>
            <span>{label('The project does not yet expose the required report data source.', 'প্রয়োজনীয় রিপোর্ট ডেটা সোর্স এখনও যুক্ত হয়নি।')}</span>
          </div>
        ) : (
          <>
            {selectedReport.period === 'dateRange' ? (
              <div className="reports-period-control">
                <label className="reports-period-label" htmlFor="reports-range-mode">
                  <CalendarDays size={16} />{label('Report period', 'রিপোর্টের সময়কাল')}
                </label>
                <select
                  id="reports-range-mode"
                  value={rangeMode}
                  onChange={(event) => {
                    setRangeMode(event.target.value as 'currentMonth' | 'custom')
                    setTable(null)
                    setBatchResults({})
                  }}
                >
                  <option value="currentMonth">{label('Current month', 'চলতি মাস')}</option>
                  <option value="custom">{label('Custom date range', 'নিজস্ব তারিখের সীমা')}</option>
                </select>
                {rangeMode === 'custom' && (
                  <div className="reports-date-inputs">
                    <label>{label('From', 'শুরু')}<input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setTable(null); setBatchResults({}) }} /></label>
                    <label>{label('To', 'শেষ')}<input type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setTable(null); setBatchResults({}) }} /></label>
                  </div>
                )}
                {!validDateRange && <span className="reports-validation-error">{label('The start date must be on or before the end date.', 'শুরুর তারিখ শেষ তারিখের আগে বা সমান হতে হবে।')}</span>}
              </div>
            ) : selectedReport.period === 'financialYear' ? (
              <div className="reports-period-control reports-financial-year-control">
                <label className="reports-period-label" htmlFor="reports-financial-year">
                  <CalendarDays size={16} />{label('Financial year', 'অর্থবছর')}
                </label>
                <select
                  id="reports-financial-year"
                  value={financialYear}
                  onChange={(event) => {
                    setFinancialYear(event.target.value)
                    setTable(null)
                    setBatchResults({})
                  }}
                >
                  {getFinancialYears().map((year) => <option key={year} value={year}>FY {year}</option>)}
                </select>
              </div>
            ) : (
              <div className="reports-period-snapshot"><CalendarDays size={16} />{label('Current inventory snapshot · no date filter', 'বর্তমান ইনভেন্টরি · তারিখের ফিল্টার নেই')}</div>
            )}
            <div className="reports-generator-actions">
              <span>{reportPeriod}</span>
              <button type="button" className="reports-generate-button" onClick={() => void generateReport()} disabled={!validDateRange || reportLoading}>
                <Zap size={15} />{reportLoading ? label('Generating…', 'তৈরি হচ্ছে…') : label('Generate report', 'রিপোর্ট তৈরি করুন')}
              </button>
            </div>
          </>
        )}

        {reportError && <div className="reports-error" role="alert"><AlertCircle size={16} />{reportError}</div>}
        {isReportAvailable && isReportDataAvailable && (
          <div className="reports-preview">
            <div className="reports-preview-header">
              <div>
                <strong>{label('Report preview', 'রিপোর্ট প্রিভিউ')}</strong>
                <span>{table ? `${generatedPeriod} · ${generatedAt}` : label('Generate this report to load current business data.', 'ব্যবসার ডেটা দেখতে রিপোর্ট তৈরি করুন।')}</span>
              </div>
              {table && <button type="button" className="reports-download-button" onClick={downloadCsv}><Download size={15} />CSV</button>}
            </div>
            {table ? (
              table.rows.length ? (
                <div className="reports-table-wrap">
                  <table className="reports-table">
                    <thead><tr>{table.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
                    <tbody>{table.rows.map((row, index) => <tr key={`${selectedReport.id}-${index}`}>{row.map((cell, cellIndex) => <td key={`${cellIndex}-${cell}`}>{cell}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              ) : (
                <div className="reports-preview-empty">{label('No matching records for this period.', 'এই সময়ের জন্য কোনো রেকর্ড নেই।')}</div>
              )
            ) : (
              <div className="reports-preview-empty">{label('Your generated report will appear here.', 'তৈরি করা রিপোর্ট এখানে দেখা যাবে।')}</div>
            )}
          </div>
        )}
      </section>
      </div>
      )}
      <footer className="reports-footer">
        <span>{businessName} · {label('Business Reports', 'ব্যবসার রিপোর্ট')}</span>
        <span>{label('Active view', 'বর্তমান প্ল্যান')}: <strong>{currentPlan ? `${currentPlan.title} (${availableReports.length} / ${reports.length})` : getStatusLabel(reportAccess?.status ?? 'unassigned', bengali)}</strong></span>
      </footer>
    </section>
  )
}
