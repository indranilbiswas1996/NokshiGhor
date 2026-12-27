
import axios from 'axios'

export const SESSION_EXPIRED_EVENT = 'nokshighor:session-expired'
export const EXPIRED_AUTH_TOKEN_DETAIL = 'Invalid or expired authentication token'

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
})

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('nokshighor-access-token')

  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }

  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (
      axios.isAxiosError(error)
      && error.response?.status === 401
      && error.response.data?.detail === EXPIRED_AUTH_TOKEN_DETAIL
      && localStorage.getItem('nokshighor-access-token')
    ) {
      localStorage.removeItem('nokshighor-access-token')
      localStorage.removeItem('nokshighor-current-business')
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
    }

    return Promise.reject(error)
  },
)

export default apiClient
