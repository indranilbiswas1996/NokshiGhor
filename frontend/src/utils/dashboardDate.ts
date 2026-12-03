export type DashboardDatePreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'this_month'
  | 'this_year'

export interface DashboardDateRange {
  fromDate: string
  toDate: string
}

export function toLocalDateString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getDashboardDatePreset(
  preset: DashboardDatePreset,
  today = new Date(),
): DashboardDateRange {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const start = new Date(end)

  switch (preset) {
    case 'yesterday':
      start.setDate(start.getDate() - 1)
      end.setDate(end.getDate() - 1)
      break
    case 'last_7_days':
      start.setDate(start.getDate() - 6)
      break
    case 'this_month':
      start.setDate(1)
      break
    case 'this_year':
      start.setMonth(0, 1)
      break
    case 'today':
      break
  }

  return {
    fromDate: toLocalDateString(start),
    toDate: toLocalDateString(end),
  }
}
