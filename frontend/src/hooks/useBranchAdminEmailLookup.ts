import { useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import { branchApi } from '../api/branch'

interface EmailLookup {
  email: string
  exists: boolean
  is_active: boolean
}

export function useBranchAdminEmailLookup(email: string, enabled: boolean) {
  const normalizedEmail = email.trim().toLowerCase()
  const emailIsValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
  const [lookup, setLookup] = useState<EmailLookup | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const lookupIsCurrent = lookup?.email === normalizedEmail
  const existingUser = Boolean(lookupIsCurrent && lookup?.exists)

  useEffect(() => {
    if (!enabled || !emailIsValid || lookup?.email === normalizedEmail) {
      return
    }

    let active = true
    const timeout = window.setTimeout(async () => {
      setChecking(true)
      setError('')

      try {
        const result = await branchApi.lookupBranchAdminEmail(normalizedEmail)
        if (active) setLookup({ email: normalizedEmail, ...result })
      } catch (err) {
        if (active) {
          const message = isAxiosError(err)
            ? err.response?.data?.detail
            : null
          setError(
            typeof message === 'string'
              ? message
              : 'Unable to check this email address.'
          )
        }
      } finally {
        if (active) setChecking(false)
      }
    }, 400)

    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [enabled, emailIsValid, lookup?.email, normalizedEmail])

  const clearLookup = () => {
    setLookup(null)
    setChecking(false)
    setError('')
  }

  return {
    normalizedEmail,
    emailIsValid,
    lookup,
    lookupIsCurrent,
    existingUser,
    checking,
    error,
    clearLookup,
  }
}
