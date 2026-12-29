
import { useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { Building2, LockKeyhole, Mail, ArrowRight, LoaderCircle, LogOut, Palette } from 'lucide-react'
import { authApi } from '../api/auth'
import { EXPIRED_AUTH_TOKEN_DETAIL, SESSION_EXPIRED_EVENT } from '../api/client'
import type { Business } from '../types/auth'
import { PasswordSecurityModal } from './PasswordSecurity'
import './AuthScreen.css'

const authThemes = [
  { name: 'Dusty Rose', color: '#A8797D' },
  { name: 'Sage Green', color: '#8DA995' },
  { name: 'Soft Blue', color: '#829DB8' },
  { name: 'Lavender', color: '#9A8BB5' },
  { name: 'Warm Amber', color: '#C49B68' },
  { name: 'Classic Maroon', color: '#824B52' },
  { name: 'Plum Shade', color: '#A05490' },
]

interface AuthScreenProps {
  onAuthenticated: (business: Business) => void
  onOpenSuperAdmin: () => void
  forceBusinessSelection?: boolean
}

export default function AuthScreen({
  onAuthenticated,
  onOpenSuperAdmin,
  forceBusinessSelection = false,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'business'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [businesses, setBusinesses] = useState<Business[]>([])
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [loading, setLoading] = useState(false)
  const [checking, setChecking] = useState(true)
  const [error, setError] = useState('')
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false)
  const [theme, setTheme] = useState(() => (
    localStorage.getItem('nokshighor-theme') || '#A8797D'
  ))

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', theme)
    document.documentElement.style.setProperty('--theme-primary', theme)
    localStorage.setItem('nokshighor-theme', theme)
  }, [theme])

  useEffect(() => {
    const handleSessionExpired = () => {
      setBusinesses([])
      setIsSuperAdmin(false)
      setMode('login')
      setError('')
      setChecking(false)
      setLoading(false)
    }

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
  }, [])

  useEffect(() => {
    const token = localStorage.getItem('nokshighor-access-token')

    if (!token) {
      setChecking(false)
      return
    }

    const restoreSession = async () => {
      try {
        if (forceBusinessSelection) {
          const result = await authApi.getBusinesses()
          setBusinesses(result.businesses)
          setIsSuperAdmin(result.is_super_admin)
          setMode('business')
        } else {
          const business = await authApi.getCurrentBusiness()
          onAuthenticated(business)
        }
      } catch {
        try {
          const result = await authApi.getBusinesses()
          setBusinesses(result.businesses)
          setIsSuperAdmin(result.is_super_admin)
          setMode('business')
        } catch {
          authApi.logout()
        }
      } finally {
        setChecking(false)
      }
    }

    void restoreSession()
  }, [onAuthenticated, forceBusinessSelection])

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoading(true)
    setError('')

    try {
      await authApi.login({ email, password })
      const result = await authApi.getBusinesses()
      setIsSuperAdmin(result.is_super_admin)

      if (result.businesses.length === 0 && !result.is_super_admin) {
        setError('No business is associated with this account.')
        authApi.logout()
        return
      }

      setBusinesses(result.businesses)
      setMode('business')
    } catch (err) {
      const detail = isAxiosError(err) ? err.response?.data?.detail : undefined
      if (detail === EXPIRED_AUTH_TOKEN_DETAIL) {
        setBusinesses([])
        setIsSuperAdmin(false)
        setMode('login')
        setError('')
        return
      }
      setError(
        typeof detail === 'string'
          ? detail
          : err instanceof Error
            ? err.message
            : 'Login failed.',
      )
    } finally {
      setLoading(false)
    }
  }

  const handleBusinessSelect = async (businessId: string) => {
    setLoading(true)
    setError('')

    try {
      const result = await authApi.selectBusiness(businessId)
      onAuthenticated(result.business)
    } catch (err) {
      const detail = isAxiosError(err) ? err.response?.data?.detail : undefined
      if (detail !== EXPIRED_AUTH_TOKEN_DETAIL) {
        setError(err instanceof Error ? err.message : 'Business selection failed.')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleLogout = async () => {
    setLoading(true)
    setError('')

    try {
      await authApi.logout()
    } catch {
      // Local credentials are cleared by authApi.logout even if the request fails.
    } finally {
      setBusinesses([])
      setIsSuperAdmin(false)
      setEmail('')
      setPassword('')
      setMode('login')
      setLoading(false)
    }
  }

  if (checking) {
    return <div className="auth-loading"><LoaderCircle className="auth-spinner" size={30} /></div>
  }

  return (
    <div
      className="auth-page"
      style={{ '--accent': theme, '--theme-primary': theme } as CSSProperties}
    >
      <section className="auth-card">
        <div className="auth-brand">
          <div className="auth-brand-icon"><Building2 size={25} /></div>
          <div>
            <h1>NokshiGhor</h1>
            <p>SMART BUSINESS MANAGEMENT</p>
          </div>
        </div>

        <div className="auth-theme-picker" aria-label="Choose theme color">
          <div className="auth-theme-label"><Palette size={14} /> Choose theme</div>
          <div className="auth-theme-options">
            {authThemes.map((option) => (
              <button
                key={option.color}
                type="button"
                className={`auth-theme-swatch${theme === option.color ? ' active' : ''}`}
                style={{ '--swatch': option.color } as CSSProperties}
                title={option.name}
                aria-label={option.name}
                aria-pressed={theme === option.color}
                onClick={() => setTheme(option.color)}
              />
            ))}
          </div>
        </div>

        {mode === 'login' ? (
          <>
            
            <form className="auth-form" onSubmit={handleLogin}>
              <label>Email address</label>
              <div className="auth-input-wrap">
                <Mail size={18} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email"
                  autoComplete="username"
                  required
                />
              </div>

              <label>Password</label>
              <div className="auth-input-wrap">
                <LockKeyhole size={18} />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                />
              </div>

              <div className="auth-forgot-row">
                <button
                  type="button"
                  className="auth-forgot-button"
                  onClick={() => setForgotPasswordOpen(true)}
                  disabled={loading}
                >
                  Forgot Password?
                </button>
              </div>

              {error && <p className="auth-error">{error}</p>}

              <button className="auth-submit" type="submit" disabled={loading}>
                {loading ? 'Signing in...' : 'Sign In'}
                {!loading && <ArrowRight size={18} />}
              </button>
            </form>
          </>
        ) : (
          <>
            <div className="auth-heading">
              <h2>Select your business</h2>
              <p>
                {isSuperAdmin
                  ? 'Choose any active business to continue. Super Admins can access all businesses.'
                  : 'Choose the workspace you want to continue with.'}
              </p>
            </div>

            <div className="auth-business-actions">
              {isSuperAdmin && (
              <button
                type="button"
                className="outline-button super-admin-manage-link"
                onClick={onOpenSuperAdmin}
              >
                Manage Businesses
              </button>
              )}
              <button
                type="button"
                className="outline-button auth-logout-button"
                onClick={() => void handleLogout()}
                disabled={loading}
              >
                <LogOut size={15} />
                Logout
              </button>
            </div>

            <div className="business-options">
              {businesses.map((business) => (
                <button
                  className={`business-option ${
                    business.status.toLowerCase() === 'active' ? 'active' : 'inactive'
                  }`}
                  key={business.id}
                  disabled={
                    loading ||
                    (business.status.toLowerCase() !== 'active' && !isSuperAdmin)
                  }
                  onClick={() => void handleBusinessSelect(business.id)}
                >
                  <span className="business-option-icon"><Building2 size={21} /></span>
                  <span className="business-option-info">
                    <strong>{business.business_name}</strong>
                    <small className="business-option-meta">
                      <span>
                        {business.business_type_name}
                      </span>
                      <span
                        className={`business-role-badge ${
                          business.role_name.toLowerCase() === 'owner'
                            ? 'owner'
                            : business.role_name.toLowerCase() === 'branch admin'
                              ? 'branch-admin'
                            : business.role_name.toLowerCase() === 'super admin'
                              ? 'super-admin'
                              : ''
                        }`}
                      >
                        {business.role_name}
                      </span>
                      {isSuperAdmin &&
                        business.role_name.trim().toLowerCase() !== 'super admin' && (
                          <span className="business-role-badge super-admin">
                            Super Admin
                          </span>
                        )}
                      {business.status.toLowerCase() !== 'active' && (
                        <span>Inactive</span>
                      )}
                    </small>
                  </span>
                  <ArrowRight size={18} />
                </button>
              ))}
              {businesses.length === 0 && (
                <p className="auth-error">
                  {isSuperAdmin
                    ? 'No businesses are available.'
                    : 'No active business memberships are available.'}
                </p>
              )}
            </div>

            {error && <p className="auth-error">{error}</p>}
          </>
        )}

        <p className="auth-footer">
        © {new Date().getFullYear()} NokshiGhor. All rights reserved.
        </p>
      </section>
      {forgotPasswordOpen && (
        <PasswordSecurityModal
          mode="forgot"
          email={email.trim()}
          onClose={() => setForgotPasswordOpen(false)}
        />
      )}
    </div>
  )
}
