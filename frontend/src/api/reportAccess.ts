import apiClient from './client'

export type ReportPlanId = 'silver' | 'gold' | 'platinum' | 'diamond'
export type ReportAccessStatus = 'unassigned' | 'scheduled' | 'active' | 'expired'

export interface ReportAccess {
  business_id: string
  plan_id: ReportPlanId | null
  subscription_date: string | null
  expiry_date: string | null
  status: ReportAccessStatus
  is_active: boolean
  report_ids: string[]
}

export interface ReportAccessUpdate {
  plan_id: ReportPlanId
  subscription_date: string
  expiry_date: string
}

export const reportAccessApi = {
  async getForReports(): Promise<ReportAccess> {
    const response = await apiClient.get<ReportAccess>('/reports/access')
    return response.data
  },

  async getForAccessControl(): Promise<ReportAccess> {
    const response = await apiClient.get<ReportAccess>('/access-control/report-subscription')
    return response.data
  },

  async assignForBusiness(update: ReportAccessUpdate): Promise<ReportAccess> {
    const response = await apiClient.put<ReportAccess>(
      '/access-control/report-subscription',
      update,
    )
    return response.data
  },
}
