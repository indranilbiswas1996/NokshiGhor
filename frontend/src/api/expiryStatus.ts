import apiClient from './client'

export interface ExpiryStatusItem {
  id: 'expired' | 'critical' | 'warning' | 'attention' | 'safe'
  expiry_left: string
}

export interface ExpiryStatusThresholds {
  critical: number
  warning: number
  attention: number
}

export const expiryStatusApi = {
  get: async () => {
    const response = await apiClient.get<{ items: ExpiryStatusItem[] }>(
      '/settings/expiry-status',
    )
    return response.data.items
  },
  save: async (thresholds: ExpiryStatusThresholds) => {
    const response = await apiClient.put<{ items: ExpiryStatusItem[] }>(
      '/settings/expiry-status',
      { thresholds },
    )
    return response.data.items
  },
}
