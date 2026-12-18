import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Role } from '../studio-ui'
import {
  ApiHttpError,
  clearAuthSession,
  fetchHealth,
  getStoredAuthUser,
  loginWithConsent,
  logoutSession,
  setActiveStudentId,
  setStoredAuthUser,
  type LoginResponse,
  type StoredAuthUser,
} from '../services/api'

const DEMO_ACCOUNTS: Record<Role, { email: string; userName: string; studentId: string }> = {
  Student: { email: 'aarav@engageai.edu', userName: 'Aarav Mehta', studentId: 'stu-aarav' },
  Teacher: { email: 'kavita@engageai.edu', userName: 'Dr. Kavita Rao', studentId: 'tch-kavita' },
  Admin: { email: 'neha@engageai.edu', userName: 'Neha Kulkarni', studentId: 'adm-neha' },
}

export function defaultRouteForRole(role: Role): string {
  if (role === 'Teacher') return '/teacher'
  if (role === 'Admin') return '/admin'
  return '/companion'
}

interface AuthContextValue {
  user: StoredAuthUser | null
  researchMode: boolean
  setResearchMode: (value: boolean) => void
  demoEnabled: boolean
  demoBannerError: string
  switchingRole: Role | null
  applyAuthResponse: (res: LoginResponse, isDemo?: boolean) => void
  setOfflineFallbackUser: (role: Role) => void
  switchDemoRole: (role: Role) => Promise<Role | null>
  signOut: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<StoredAuthUser | null>(() => getStoredAuthUser())
  const [researchMode, setResearchMode] = useState(false)
  const [demoEnabled, setDemoEnabled] = useState(true)
  const [demoBannerError, setDemoBannerError] = useState('')
  const [switchingRole, setSwitchingRole] = useState<Role | null>(null)

  useEffect(() => {
    let ignore = false
    void fetchHealth().then(health => {
      if (!ignore && health && typeof health.demo_mode === 'boolean') {
        setDemoEnabled(health.demo_mode)
      }
    }).catch(() => null)
    return () => { ignore = true }
  }, [])

  const applyAuthResponse = useCallback((res: LoginResponse, isDemo = false) => {
    const stored: StoredAuthUser = {
      role: res.role,
      userName: res.user_name,
      studentId: res.student_id,
      email: res.email,
      isDemo,
    }
    setStoredAuthUser(stored)
    setActiveStudentId(res.student_id)
    setUser(stored)
    setDemoBannerError('')
  }, [])

  const setOfflineFallbackUser = useCallback((role: Role) => {
    const fallback = DEMO_ACCOUNTS[role]
    const stored: StoredAuthUser = {
      role,
      userName: fallback.userName,
      studentId: fallback.studentId,
      email: fallback.email,
      isDemo: true,
    }
    setStoredAuthUser(stored)
    setActiveStudentId(fallback.studentId)
    setUser(stored)
  }, [])

  const switchDemoRole = useCallback(async (role: Role): Promise<Role | null> => {
    setDemoBannerError('')
    setSwitchingRole(role)
    const creds = DEMO_ACCOUNTS[role]
    try {
      const res = await loginWithConsent({
        email: creds.email,
        is_demo: true,
        role,
        user_name: creds.userName,
        student_id: creds.studentId,
      })
      if (res) {
        applyAuthResponse(res, true)
        return res.role
      }
      // Backend unreachable -> offline preview fallback
      setOfflineFallbackUser(role)
      return role
    } catch (err) {
      if (err instanceof ApiHttpError) {
        if (err.status === 403 && err.detail.toLowerCase().includes('demo_mode')) {
          setDemoEnabled(false)
        }
        setDemoBannerError(err.detail)
      } else {
        setDemoBannerError('Unable to switch demo persona.')
      }
      return null
    } finally {
      setSwitchingRole(null)
    }
  }, [applyAuthResponse, setOfflineFallbackUser])

  const signOut = useCallback(() => {
    void logoutSession().catch(() => null).finally(() => {
      clearAuthSession()
    })
    clearAuthSession()
    setUser(null)
    setDemoBannerError('')
  }, [])

  const showDemoSwitcher = demoEnabled && (!user || user.isDemo)

  return (
    <AuthContext.Provider
      value={{
        user,
        researchMode,
        setResearchMode,
        demoEnabled: showDemoSwitcher,
        demoBannerError,
        switchingRole,
        applyAuthResponse,
        setOfflineFallbackUser,
        switchDemoRole,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
