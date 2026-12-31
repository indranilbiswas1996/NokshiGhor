import { authApi } from './api/auth'
import { SESSION_EXPIRED_EVENT } from './api/client'
import { accessControlApi, type AccessModule, type ModuleAccessMap } from './api/accessControl'
import { useState, useEffect, useRef, useCallback, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import {
  LayoutDashboard, Package, Boxes, ShoppingCart, ShoppingBag,
  Wallet, BriefcaseBusiness, ReceiptText, Users, GitBranch, Settings,
  Bell, Search, Menu, X, TrendingUp, Tags, Ruler,
  ArrowUpRight, Plus, SlidersHorizontal, Award, Warehouse as WarehouseIcon,
  ChevronDown, Zap, Languages, CircleHelp, Palette, LogOut, Building2, Truck,
  QrCode, ShieldCheck
} from 'lucide-react'
import './App.css'
import AuthScreen from './components/AuthScreen'
import type { Business, User } from './types/auth'
import { salesApi } from './api/sales'
import type { SaleListItem } from './types/sales'
import NewSaleForm from './components/NewSaleForm'
import SaleDetails from './components/SaleDetails'
import OwnerManagement from './components/OwnerManagement'
import BranchManagement from './components/BranchManagement'
import BranchSelectionScreen from './components/BranchSelectionScreen'
import SuperAdminManagement from './components/SuperAdminManagement'
import BusinessTypesManagement from './components/BusinessTypesManagement'
import ProductUnitsManagement from './components/ProductUnitsManagement'
import CategoriesManagement from './components/CategoriesManagement'
import ProductVariantsManagement from './components/ProductVariantsManagement'
import ProductsManagement from './components/ProductsManagement'
import InventoryManagement from './components/InventoryManagement'
import ProductQrLabels from './components/ProductQrLabels'
import AccessControlManagement from './components/AccessControlManagement'
import ReportsManagement from './components/ReportsManagementPage'
import PurchaseManagement from './components/PurchaseManagement'
import SupplierManagement from './components/SupplierManagement'
import BrandManagement from './components/BrandManagement'
import { PasswordResetPage, PasswordSecurityModal, type PasswordDialogMode } from './components/PasswordSecurity'
import { branchApi } from './api/branch'
import type { Branch } from './api/branch'
import TaxManagementPages from './components/TaxManagementPages'
import DashboardDateFilter from './components/DashboardDateFilter'
import { dashboardApi, type DashboardData } from './api/dashboard'
import { getDashboardDatePreset, type DashboardDateRange } from './utils/dashboardDate'
import AccountsManagement from './components/AccountsManagement'
import ProfilePage from './components/ProfilePage'
import CustomersManagement from './components/CustomersManagement'
import WarehouseManagement from './components/WarehouseManagement'
import ExpiryStatusSettings from './components/ExpiryStatusSettings'
const navigation = [
  { title: 'Overview', bn: 'সারসংক্ষেপ', items: [
    { label: 'Dashboard', bn: 'ড্যাশবোর্ড', icon: LayoutDashboard },
  ]},
  { title: 'Business', bn: 'ব্যবসা', items: [
    { label: 'Products', bn: 'পণ্য', icon: Package },
    { label: 'Inventory', bn: 'ইনভেন্টরি', icon: Boxes },
    { label: 'Product QR Codes', bn: 'পণ্যের QR কোড', icon: QrCode },
    { label: 'Purchase', bn: 'ক্রয়', icon: ShoppingCart },
    { label: 'Supplier', bn: 'সরবরাহকারী', icon: Truck },
    { label: 'Sales & POS', bn: 'বিক্রয় ও POS', icon: ShoppingBag },
    { label: 'Customers', bn: 'গ্রাহক', icon: Users },
    { label: 'Reports', bn: 'রিপোর্ট', icon: TrendingUp },
  ]},
  { title: 'Management', bn: 'পরিচালনা', items: [
    { label: 'Accounts', bn: 'হিসাব', icon: Wallet },
    { label: 'Projects', bn: 'প্রজেক্ট', icon: BriefcaseBusiness },
    { label: 'Tax Management', bn: 'ট্যাক্স', icon: ReceiptText },
    { label: 'Owner Management', bn: 'মালিক ব্যবস্থাপনা', icon: Users },
    { label: 'Branch Management', bn: 'শাখা ব্যবস্থাপনা', icon: GitBranch },
    { label: 'Warehouse Management', bn: 'গুদাম ব্যবস্থাপনা', icon: WarehouseIcon },
    { label: 'Business Types', bn: 'ব্যবসার ধরন', icon: Tags },
    { label: 'Product Units', bn: 'পণ্যের একক', icon: Ruler },
    { label: 'Categories', bn: 'ক্যাটাগরি', icon: Tags },
    { label: 'Product Variants', bn: 'পণ্য ভ্যারিয়েন্ট', icon: SlidersHorizontal },
    { label: 'Brand Management', bn: 'ব্র্যান্ড ব্যবস্থাপনা', icon: Award },
  ]},
]

const themes = [
  { name: 'Dusty Rose', color: '#A8797D', sidebar: '#49343B' },
  { name: 'Sage Green', color: '#8DA995', sidebar: '#30483F' },
  { name: 'Soft Blue', color: '#829DB8', sidebar: '#304357' },
  { name: 'Lavender', color: '#9A8BB5', sidebar: '#413750' },
  { name: 'Warm Amber', color: '#C49B68', sidebar: '#493B2C' },
  { name: 'Classic Maroon', color: '#824B52', sidebar: '#38252D' },
  { name: 'Plum Shade', color: '#A05490', sidebar: '#40283D' },
]
interface BrandSettings {
  softwareName: string
  tagline: string
  logo: string | null
}

const defaultBranding: BrandSettings = {
  softwareName: 'Business Manager',
  tagline: 'SMART BUSINESS MANAGEMENT',
  logo: null,
}

interface BusinessSettings {
  shopName: string
  businessType: string
  phone: string
  email: string
  address: string
  gstin: string
  upiId: string
  invoiceFooter: string
}

const defaultBusinessSettings: BusinessSettings = {
  shopName: 'NokshiGhor',
  businessType: 'Electrical & Interior',
  phone: '',
  email: '',
  address: '',
  gstin: '',
  upiId: '',
  invoiceFooter: 'Thank you for your business!',
}

function formatCurrency(value: number): string {
  return `₹ ${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function AnimatedCurrency({ value }: { value: number }) {
  const [displayValue, setDisplayValue] = useState(0)
  const currentValueRef = useRef(0)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      currentValueRef.current = value
      setDisplayValue(value)
      return
    }

    const startValue = currentValueRef.current
    const startTime = performance.now()
    const duration = 850
    let frameId = 0

    const animate = (now: number) => {
      const progress = Math.min((now - startTime) / duration, 1)
      const easedProgress = 1 - (1 - progress) ** 3
      const nextValue = startValue + (value - startValue) * easedProgress
      currentValueRef.current = nextValue
      setDisplayValue(nextValue)

      if (progress < 1) frameId = window.requestAnimationFrame(animate)
      else currentValueRef.current = value
    }

    frameId = window.requestAnimationFrame(animate)
    return () => window.cancelAnimationFrame(frameId)
  }, [value])

  const [wholeRupees, paise] = displayValue.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).split('.')

  return (
    <span className="dashboard-animated-metric" aria-label={formatCurrency(value)} aria-live="off">
      <span className="dashboard-amount-whole">₹ {wholeRupees}</span>
      <span className="dashboard-amount-decimal">.{paise}</span>
    </span>
  )
}

function formatCompactCurrency(value: number): string {
  const amount = Number(value) || 0
  const absoluteAmount = Math.abs(amount)
  if (absoluteAmount >= 10000000) return `₹ ${(amount / 10000000).toFixed(1)}Cr`
  if (absoluteAmount >= 100000) return `₹ ${(amount / 100000).toFixed(1)}L`
  if (absoluteAmount >= 1000) return `₹ ${(amount / 1000).toFixed(0)}K`
  return `₹ ${Math.round(amount).toLocaleString('en-IN')}`
}

function formatDashboardDate(value: string, bengali: boolean): string {
  return new Date(`${value}T00:00:00`).toLocaleDateString(
    bengali ? 'bn-BD' : 'en-GB',
    { day: 'numeric', month: 'short', year: 'numeric' },
  )
}

function formatHeaderDateTime(value: Date, bengali: boolean) {
  const locale = bengali ? 'bn-BD' : 'en-GB'
  const date = value.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  const time = value.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })

  return { date, time }
}

function formatBusinessType(value: string): string {
  const businessTypeNames: Record<string, string> = {
    both: 'Electrical & Interior',
    computer: 'Computer',
    electrical: 'Electrical',
    interior: 'Interior',
    other: 'Other',
  }
  const normalizedValue = value.trim().toLowerCase()
  return businessTypeNames[normalizedValue]
    ?? normalizedValue.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function App() {
  const [collapsed, setCollapsed] = useState(false)
  const [sidebarTooltip, setSidebarTooltip] = useState<{ label: string; top: number; left: number } | null>(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [language, setLanguage] = useState<'en' | 'bn'>('en')
  const [currentTime, setCurrentTime] = useState(() => new Date())
  const [activePage, setActivePage] = useState('Dashboard')
  const [isCreatingSale, setIsCreatingSale] = useState(false)
  const [hoveredPaymentMethodCode, setHoveredPaymentMethodCode] = useState<string | null>(null)
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null)
  const [salesRefreshKey, setSalesRefreshKey] = useState(0)
  const [showSuperAdminBeforeBusiness, setShowSuperAdminBeforeBusiness] = useState(false)
  const [showBusinessSelection, setShowBusinessSelection] = useState(false)
  const [branchSelectionRequired, setBranchSelectionRequired] = useState(false)

  const bengali = language === 'bn'
  const showSidebarTooltip = (label: string, button: HTMLButtonElement) => {
    if (!collapsed || window.innerWidth <= 760) {
      setSidebarTooltip(null)
      return
    }

    const iconBounds = button.querySelector('svg')?.getBoundingClientRect()
    const bounds = iconBounds ?? button.getBoundingClientRect()
    setSidebarTooltip({
      label,
      top: bounds.top + bounds.height / 2,
      left: bounds.right + 8,
    })
  }

  useEffect(() => {
    if (!collapsed) setSidebarTooltip(null)
  }, [collapsed])

  const dashboardSubtitles = bengali
    ? [
        'নির্বাচিত সময়ের বিক্রয়, স্টক ও লাভের লাইভ বিবরণ এখানে দেখুন।',
        'আজকের রাজস্ব, ইনভেন্টরি সতর্কতা ও নিট মার্জিন লাইভ ট্র্যাক করুন।',
        'প্রতিটি বিক্রয়, পুনঃস্টক ও অর্জিত প্রতিটি টাকাই দেখুন এক নজরে।',
        'কম স্টক, দ্রুত বিক্রি ও দৈনিক নগদ প্রবাহ আগে থেকেই বুঝুন।',
        'স্পষ্ট হিসাব, স্মার্ট পুনঃস্টক ও ধারাবাহিক ব্যবসায়িক প্রবৃদ্ধি।',
      ]
    : [
        'Your live snapshot of sales, stock, and profit for this period.',
        'Track today’s revenue, inventory alerts, and net margins in real time.',
        'Every sale, restock, and rupee earned—updated at a glance.',
        'Stay ahead of low stock, fast movers, and daily cash flow.',
        'Clear numbers, smarter restocks, and steady business growth.',
      ]
  const [dashboardSubtitleIndex, setDashboardSubtitleIndex] = useState(0)
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('nokshighor-theme') || '#A8797D'
  })

  const [customColor, setCustomColor] = useState('#A8797D')
  const [themePanelOpen, setThemePanelOpen] = useState(false)
  const themeControlRef = useRef<HTMLDivElement>(null)
  const modulePermissionBusinessRef = useRef<string | null>(null)
  const branchSwitchRef = useRef<HTMLDivElement>(null)
  const branchMenuRef = useRef<HTMLDivElement>(null)
  const [branchMenuOpen, setBranchMenuOpen] = useState(false)
  const [branchMenuPosition, setBranchMenuPosition] = useState<{ top: number; left: number } | null>(null)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [passwordDialogMode, setPasswordDialogMode] = useState<PasswordDialogMode | null>(null)
  const [passwordResetToken, setPasswordResetToken] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get('reset_token')
  )
  const profileActionsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleOutsideClick = (event: PointerEvent) => {
      if (
        themeControlRef.current &&
        !themeControlRef.current.contains(event.target as Node)
      ) {
        setThemePanelOpen(false)
      }

      const target = event.target as Node
      if (
        !branchSwitchRef.current?.contains(target) &&
        !branchMenuRef.current?.contains(target)
      ) {
        setBranchMenuOpen(false)
      }

      if (
        profileActionsRef.current &&
        !profileActionsRef.current.contains(event.target as Node)
      ) {
        setProfileMenuOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setThemePanelOpen(false)
        setBranchMenuOpen(false)
        setProfileMenuOpen(false)
      }
    }

    document.addEventListener('pointerdown', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [])
  useEffect(() => {
    localStorage.setItem('nokshighor-theme', theme)
  }, [theme])
  useEffect(() => {
    const subtitleTimer = window.setInterval(() => {
      setDashboardSubtitleIndex((current) => (current + 1) % dashboardSubtitles.length)
    }, 2500)
    return () => window.clearInterval(subtitleTimer)
  }, [bengali, dashboardSubtitles.length])

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const [branding, setBranding] = useState<BrandSettings>(() => {
  try {
    const saved = localStorage.getItem('nokshighor-branding')
    return saved
      ? { ...defaultBranding, ...JSON.parse(saved) }
      : defaultBranding
  } catch {
    return defaultBranding
  }
})
const [authenticatedBusiness, setAuthenticatedBusiness] =
useState<Business | null>(null)
const [authenticatedUser, setAuthenticatedUser] = useState<User | null>(null)
const [modulePermissions, setModulePermissions] = useState<ModuleAccessMap | null>(null)
const [modulePermissionError, setModulePermissionError] = useState('')
const [accessibleBusinesses, setAccessibleBusinesses] =
useState<Business[] | null>(null)
const [businessListError, setBusinessListError] = useState('')
const [accessibleBranches, setAccessibleBranches] = useState<Branch[]>([])
const [branchListLoading, setBranchListLoading] = useState(false)
const [branchSelectionLoaded, setBranchSelectionLoaded] = useState(false)
const [branchListError, setBranchListError] = useState('')
const [selectedBranchId, setSelectedBranchId] = useState('all')
const [dashboardPeriod, setDashboardPeriod] = useState<DashboardDateRange>(
  () => getDashboardDatePreset('this_month'),
)
const [dashboardData, setDashboardData] = useState<DashboardData | null>(null)
const [dashboardLoading, setDashboardLoading] = useState(false)
const [dashboardError, setDashboardError] = useState('')

useEffect(() => {
  let active = true
  if (!authenticatedBusiness) {
    setModulePermissions(null)
    setModulePermissionError('')
    modulePermissionBusinessRef.current = null
    return () => {
      active = false
    }
  }

  if (modulePermissionBusinessRef.current !== authenticatedBusiness.id) {
    setModulePermissions(null)
    modulePermissionBusinessRef.current = authenticatedBusiness.id
  }
  setModulePermissionError('')
  accessControlApi.getMyPermissions()
    .then((permissions) => {
      if (active) setModulePermissions(permissions)
    })
    .catch(() => {
      if (active) {
        setModulePermissionError(
          bengali
            ? 'অ্যাক্সেস অনুমতি আপডেট করা যায়নি। সংবেদনশীল কাজ সার্ভারে যাচাই করা হবে।'
            : 'Could not refresh access permissions. Protected actions remain server-checked.',
        )
      }
    })

  return () => {
    active = false
  }
}, [authenticatedBusiness?.id, activePage, bengali])

  const [topProductsPanel, setTopProductsPanel] = useState<HTMLElement | null>(null)
  const [topProductsAnimationKey, setTopProductsAnimationKey] = useState(0)
  const [topProductsVisible, setTopProductsVisible] = useState(false)

  useEffect(() => {
    const panel = topProductsPanel
    if (
      activePage !== 'Dashboard'
      || !authenticatedBusiness
      || !panel
      || !dashboardData?.top_products?.length
    ) {
      setTopProductsVisible(false)
      return
    }

    const revealTopProducts = () => {
      setTopProductsVisible(true)
      setTopProductsAnimationKey((key) => key + 1)
    }

    const checkPanelVisibility = () => {
      const bounds = panel.getBoundingClientRect()
      const fitsVertically = bounds.height <= window.innerHeight
        ? bounds.top >= 0 && bounds.bottom <= window.innerHeight
        : bounds.top <= 0 && bounds.bottom >= window.innerHeight
      const isFullyVisible = fitsVertically
        && bounds.left >= 0
        && bounds.right <= window.innerWidth

      if (!isFullyVisible) return

      revealTopProducts()
      window.removeEventListener('scroll', checkPanelVisibility)
      window.removeEventListener('resize', checkPanelVisibility)
    }

    window.addEventListener('scroll', checkPanelVisibility, { passive: true })
    window.addEventListener('resize', checkPanelVisibility)
    checkPanelVisibility()
    return () => {
      window.removeEventListener('scroll', checkPanelVisibility)
      window.removeEventListener('resize', checkPanelVisibility)
      setTopProductsVisible(false)
    }
  }, [activePage, authenticatedBusiness?.id, dashboardData?.top_products?.length, topProductsPanel])

useEffect(() => {
  const handleSessionExpired = () => {
    if (authenticatedBusiness) {
      sessionStorage.removeItem(
        `nokshighor-selected-branch:${authenticatedBusiness.id}`,
      )
    }
    setAuthenticatedBusiness(null)
    setAuthenticatedUser(null)
    setAccessibleBusinesses(null)
    setBusinessListError('')
    setAccessibleBranches([])
    setBranchSelectionRequired(false)
    setBranchSelectionLoaded(false)
    setBranchListError('')
    setShowBusinessSelection(false)
    setShowSuperAdminBeforeBusiness(false)
  }

  window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
  return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
}, [authenticatedBusiness])

const handleAuthenticated = useCallback((business: Business) => {
  setShowSuperAdminBeforeBusiness(false)
  setShowBusinessSelection(false)
  setActivePage('Dashboard')
  setAuthenticatedBusiness(business)
  setBranchSelectionRequired(true)
}, [])

const handleBusinessTypeNameUpdated = useCallback((code: string, name: string) => {
  setAuthenticatedBusiness((current) =>
    current?.business_type === code
      ? { ...current, business_type_name: name }
      : current,
  )
  setAccessibleBusinesses((current) =>
    current?.map((business) =>
      business.business_type === code
        ? { ...business, business_type_name: name }
        : business,
    ) ?? null,
  )
}, [])

useEffect(() => {
  if (!authenticatedBusiness) {
    setAuthenticatedUser(null)
    return
  }

  let current = true

  void authApi.getProfile()
    .then((user) => {
      if (current) setAuthenticatedUser(user)
    })
    .catch((error) => {
      console.error('Unable to load current profile:', error)
    })

  return () => {
    current = false
  }
}, [authenticatedBusiness])

useEffect(() => {
  if (!authenticatedBusiness) return

  let current = true
  void authApi.getBusinesses()
    .then(({ businesses }) => {
      if (current) setAccessibleBusinesses(businesses)
    })
    .catch((error) => {
      if (current) {
        console.error('Unable to load businesses for switching:', error)
        setBusinessListError('Unable to load available businesses.')
      }
    })

  return () => {
    current = false
  }
}, [authenticatedBusiness?.id])

useEffect(() => {
  if (!authenticatedBusiness) {
    setAccessibleBranches([])
    setSelectedBranchId('all')
    setBranchSelectionLoaded(false)
    setBranchListError('')
    return
  }

  let current = true
  setBranchListLoading(true)
  setBranchSelectionLoaded(false)
  setBranchListError('')

  void branchApi.getAccessibleBranches()
    .then(({ branches }) => {
      if (!current) return

      const sortedBranches = branches
        .sort((a, b) => a.branch_name.localeCompare(b.branch_name))
      const selectionKey = `nokshighor-selected-branch:${authenticatedBusiness.id}`
      const savedSelection = sessionStorage.getItem(selectionKey)
      const initialBranch = sortedBranches.find(
        (branch) => branch.id === savedSelection
      ) || sortedBranches.find(
        (branch) => branch.is_default && branch.is_active
      ) || sortedBranches.find((branch) => branch.is_active)

      setAccessibleBranches(sortedBranches)
      setSelectedBranchId(
        savedSelection === 'all' ? 'all' : initialBranch?.id || 'all'
      )
      setBranchSelectionLoaded(true)
    })
    .catch((error) => {
      if (current) {
        console.error('Unable to load accessible branches:', error)
        setBranchListError('Unable to load accessible branches. You can continue with All Branches.')
        setAccessibleBranches([])
        setSelectedBranchId('all')
        setBranchSelectionLoaded(true)
      }
    })
    .finally(() => {
      if (current) setBranchListLoading(false)
    })

  return () => {
    current = false
  }
}, [authenticatedBusiness?.id])

useEffect(() => {
  if (!authenticatedBusiness || !branchSelectionLoaded) return
  sessionStorage.setItem(
    `nokshighor-selected-branch:${authenticatedBusiness.id}`,
    selectedBranchId,
  )
}, [authenticatedBusiness?.id, branchSelectionLoaded, selectedBranchId])

const openProfilePage = () => {
  setProfileMenuOpen(false)
  setActivePage('Profile')
}

const handleProfileUpdated = (profile: {
  full_name: string
  phone?: string | null
  profile_picture: string | null
}) => {
  setAuthenticatedUser((user) => user ? {
    ...user,
    ...profile,
    ...(profile.phone === undefined ? {} : { phone: profile.phone }),
  } : user)
}

const openBusinessSelection = () => {
  setBranchMenuOpen(false)
  setMobileOpen(false)
  setBranchSelectionRequired(false)
  setAuthenticatedBusiness(null)
  setAccessibleBusinesses(null)
  setBusinessListError('')
  setShowBusinessSelection(true)
}

const handleLogout = async () => {
  try {
    await authApi.logout()
  } catch (error) {
    console.error('Logout failed:', error)
  } finally {
    if (authenticatedBusiness) {
      sessionStorage.removeItem(
        `nokshighor-selected-branch:${authenticatedBusiness.id}`
      )
    }
    setAuthenticatedBusiness(null)
    setAccessibleBusinesses(null)
    setBusinessListError('')
  }
}
useEffect(() => {
  localStorage.setItem('nokshighor-branding', JSON.stringify(branding))
}, [branding])
const [businessSettings, setBusinessSettings] =
  useState<BusinessSettings>(() => {
    try {
      const saved = localStorage.getItem('nokshighor-business-settings')
      return saved
        ? { ...defaultBusinessSettings, ...JSON.parse(saved) }
        : defaultBusinessSettings
    } catch {
      return defaultBusinessSettings
    }
  })

useEffect(() => {
  localStorage.setItem(
    'nokshighor-business-settings',
    JSON.stringify(businessSettings)
  )
}, [businessSettings])

  const [sales, setSales] = useState<SaleListItem[]>([])
  const [salesLoading, setSalesLoading] = useState(false)
  const [salesError, setSalesError] = useState('')
  const [salesTotal, setSalesTotal] = useState(0)
  const [salesSearch, setSalesSearch] = useState('')
  const [salesDateFrom, setSalesDateFrom] = useState('')
  const [salesDateTo, setSalesDateTo] = useState('')
  const [salesStatusFilter, setSalesStatusFilter] = useState<'all' | 'posted' | 'draft' | 'unpaid' | 'profit' | 'loss'>('all')
  const [salesOffset, setSalesOffset] = useState(0)

useEffect(() => {
  if (activePage !== 'Sales & POS' || !authenticatedBusiness) {
    return
  }

  let ignore = false

  const loadSales = async () => {
    setSalesLoading(true)
    setSalesError('')

    try {
      const response = await salesApi.getSales({
        limit: 10,
        offset: salesOffset,
        branch_id: selectedBranchId === 'all' ? undefined : selectedBranchId,
      })

      if (!ignore) {
        setSales(response.items)
        setSalesTotal(response.total_count)
      }
    } catch (error) {
      if (!ignore) {
        setSalesError(
          'Unable to load sales. Please try again.'
        )
        console.error('Sales loading failed:', error)
      }
    } finally {
      if (!ignore) {
        setSalesLoading(false)
      }
    }
  }

  loadSales()

  return () => {
    ignore = true
  }
}, [activePage, authenticatedBusiness, salesRefreshKey, salesOffset, selectedBranchId])

  useEffect(() => {
    if (activePage !== 'Dashboard' || !authenticatedBusiness) return

    let ignore = false
    setDashboardLoading(true)
    setDashboardError('')

    void dashboardApi.getSummary(
      dashboardPeriod,
      selectedBranchId === 'all' ? null : selectedBranchId,
    )
      .then((data) => {
        if (!ignore) setDashboardData(data)
      })
      .catch((error) => {
        if (!ignore) {
          setDashboardData(null)
          setDashboardError('Unable to load dashboard data. Please try again.')
          console.error('Dashboard loading failed:', error)
        }
      })
      .finally(() => {
        if (!ignore) setDashboardLoading(false)
      })

    return () => {
      ignore = true
    }
  }, [
    activePage,
    authenticatedBusiness?.id,
    dashboardPeriod,
    salesRefreshKey,
    selectedBranchId,
  ])
  const pageNames: Record<string, string> = {
    Dashboard: 'ড্যাশবোর্ড',
    Products: 'পণ্য',
    Inventory: 'ইনভেন্টরি',
    'Product QR Codes': 'পণ্যের QR কোড',
    Purchase: 'ক্রয়',
    'Sales & POS': 'বিক্রয় ও POS',
    Customers: 'গ্রাহক',
    Reports: 'রিপোর্ট',
    Accounts: 'হিসাব',
    Projects: 'প্রজেক্ট',
    'Tax Management': 'ট্যাক্স ব্যবস্থাপনা',
    'Access Control': 'অ্যাক্সেস নিয়ন্ত্রণ',
    Settings: 'সেটিংস',
    Profile: 'প্রোফাইল',
    'Owner Management': 'মালিক ব্যবস্থাপনা',
    'Branch Management': 'শাখা ব্যবস্থাপনা',
    'Warehouse Management': 'গুদাম ব্যবস্থাপনা',
    'Business Types': 'ব্যবসার ধরন',
    'Product Units': 'পণ্যের একক',
    Categories: 'ক্যাটাগরি',
    'Product Variants': 'পণ্য ভ্যারিয়েন্ট',
    'Brand Management': 'ব্র্যান্ড ব্যবস্থাপনা',
  }

  const dashboardSummary = dashboardData?.summary
  const canViewDashboardProfit = authenticatedUser?.is_super_admin === true
    || authenticatedBusiness?.role_name.trim().toLowerCase() === 'owner'
  const stats = [
    {
      label: bengali ? 'নির্বাচিত সময়ের বিক্রয়' : 'Sales in selected period',
      value: dashboardSummary ? formatCurrency(dashboardSummary.sales_total) : dashboardLoading ? '…' : '—',
      amount: dashboardSummary?.sales_total ?? null,
      change: dashboardSummary?.sales_change_percent ?? null,
      icon: ShoppingBag,
      color: 'plum',
      note: bengali ? 'আগের সমান সময়ের তুলনায়' : 'vs previous period',
    },
    {
      label: bengali ? 'নির্বাচিত সময়ের ক্রয়' : 'Purchases in selected period',
      value: dashboardSummary ? formatCurrency(dashboardSummary.purchases_total) : dashboardLoading ? '…' : '—',
      amount: dashboardSummary?.purchases_total ?? null,
      change: dashboardSummary?.purchases_change_percent ?? null,
      icon: ShoppingCart,
      color: 'blue',
      note: bengali ? 'আগের সমান সময়ের তুলনায়' : 'vs previous period',
    },
    {
      label: bengali ? 'বর্তমান স্টক মূল্য' : 'Current stock value',
      value: dashboardSummary ? formatCurrency(dashboardSummary.stock_value) : dashboardLoading ? '…' : '—',
      amount: dashboardSummary?.stock_value ?? null,
      change: null,
      icon: Boxes,
      color: 'purple',
      note: bengali ? 'ক্রয় মূল্যে' : 'at purchase cost',
    },
    {
      label: bengali ? 'আনুমানিক মোট লাভ' : 'Estimated gross profit',
      value: dashboardSummary?.gross_profit != null
        ? formatCurrency(dashboardSummary.gross_profit)
        : dashboardLoading ? '…' : '—',
      amount: dashboardSummary?.gross_profit ?? null,
      change: dashboardSummary?.gross_profit_change_percent ?? null,
      icon: TrendingUp,
      color: 'orange',
      note: bengali ? 'আগের সমান সময়ের তুলনায়' : 'vs previous period',
      profitOnly: true,
    },
  ]
  const visibleStats = canViewDashboardProfit
    ? stats
    : stats.filter((stat) => !('profitOnly' in stat && stat.profitOnly))
  const salesSeries = dashboardData?.sales_series ?? []
  const maxSalesAmount = Math.max(...salesSeries.map((point) => point.amount), 0)
  const topProducts = dashboardData?.top_products ?? []
  const lowStockProducts = dashboardData?.low_stock_products ?? []
  const maxTopProductQuantity = Math.max(...topProducts.map((product) => product.quantity_sold), 0)
  const paymentMethods = dashboardData?.payment_methods ?? []
  const paymentTotal = paymentMethods.reduce((total, method) => total + method.amount, 0)
  const hoveredPaymentMethod = paymentMethods.find(
    (method) => method.method_code === hoveredPaymentMethodCode,
  )
  const paymentRingCircumference = 2 * Math.PI * 47
  let paymentRingOffset = 0
  const paymentRingSegments = paymentMethods.map((method) => {
    const length = paymentTotal > 0
      ? method.amount / paymentTotal * paymentRingCircumference
      : 0
    const segment = { ...method, length, offset: paymentRingOffset }
    paymentRingOffset += length
    return segment
  })
  const paymentMethodColors: Record<string, string> = {
    cash: '#159675',
    upi: '#688bd1',
    card: '#d58a43',
    bank_transfer: '#a05490',
  }
  const salesLabelInterval = Math.max(1, Math.ceil(salesSeries.length / 8))
  const profileInitials = (authenticatedUser?.full_name || 'OW')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
  const designation = (authenticatedBusiness ? authenticatedBusiness.role_name : 'owner')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
  const isBusinessOwner = authenticatedBusiness?.role_name.trim().toLowerCase() === 'owner'
  const isSuperAdmin = authenticatedUser?.is_super_admin === true
  const activeBusinessRole = authenticatedBusiness?.role_name.trim().toLowerCase()
  const canReadModule = (module: AccessModule, fallback: boolean) =>
    modulePermissions?.[module]?.read ?? fallback
  const canWriteModule = (module: AccessModule, fallback: boolean) =>
    modulePermissions?.[module]?.write ?? fallback
  const canViewDashboard = canReadModule(
    'dashboard',
    isSuperAdmin || ['owner', 'branch admin'].includes(activeBusinessRole ?? ''),
  )
  const canViewSales = canReadModule(
    'sales',
    isSuperAdmin || ['owner', 'branch admin'].includes(activeBusinessRole ?? ''),
  )
  const canManageSales = canWriteModule(
    'sales',
    isSuperAdmin || ['owner', 'branch admin'].includes(activeBusinessRole ?? ''),
  )
  const canViewCustomers = canReadModule(
    'customers',
    isSuperAdmin || ['owner', 'branch admin'].includes(activeBusinessRole ?? ''),
  )
  const canManageCustomers = canWriteModule(
    'customers',
    isSuperAdmin || ['owner', 'branch admin'].includes(activeBusinessRole ?? ''),
  )
  const canViewSalesProfit = isSuperAdmin || activeBusinessRole === 'owner'
  const canViewProductUnits = isSuperAdmin
    || activeBusinessRole === 'owner'
    || activeBusinessRole === 'admin'
    || activeBusinessRole === 'branch admin'
  const canViewCategories = isSuperAdmin
    || activeBusinessRole === 'owner'
    || activeBusinessRole === 'branch admin'
  const canViewProductVariants = isSuperAdmin
    || activeBusinessRole === 'owner'
    || activeBusinessRole === 'branch admin'
  const canViewBrandManagement = isSuperAdmin
    || activeBusinessRole === 'owner'
    || activeBusinessRole === 'branch admin'
  const canViewProducts = canReadModule(
    'products',
    isSuperAdmin || activeBusinessRole === 'owner' || activeBusinessRole === 'branch admin',
  )
  const canViewProductQrCodes = canViewProducts
  const canViewInventory = canReadModule(
    'inventory',
    isSuperAdmin || activeBusinessRole === 'owner' || activeBusinessRole === 'branch admin',
  )
  const canViewPurchases = canReadModule(
    'purchases',
    isSuperAdmin || activeBusinessRole === 'owner' || activeBusinessRole === 'branch admin',
  )
  const canManageBrandManagement = isSuperAdmin || activeBusinessRole === 'owner'
  const canManageProducts = canWriteModule(
    'products',
    isSuperAdmin || activeBusinessRole === 'owner',
  )
  const canManageInventory = canWriteModule(
    'inventory',
    isSuperAdmin || activeBusinessRole === 'owner',
  )
  const canManagePurchases = canWriteModule(
    'purchases',
    isSuperAdmin || activeBusinessRole === 'owner',
  )
  const canManageBusinessAdministration = Boolean(authenticatedBusiness)
    && (isBusinessOwner || isSuperAdmin)
  const accessControlNavItem = canManageBusinessAdministration ? (
    <button
      className={`nav-item ${activePage === 'Access Control' ? 'active' : ''}`}
      onClick={() => {
        setSidebarTooltip(null)
        setActivePage('Access Control')
        setMobileOpen(false)
      }}
      aria-label={bengali ? 'অ্যাক্সেস নিয়ন্ত্রণ' : 'Access Control'}
      onMouseEnter={(event) => showSidebarTooltip(
        bengali ? 'অ্যাক্সেস নিয়ন্ত্রণ' : 'Access Control',
        event.currentTarget,
      )}
      onMouseLeave={() => setSidebarTooltip(null)}
      onFocus={(event) => showSidebarTooltip(
        bengali ? 'অ্যাক্সেস নিয়ন্ত্রণ' : 'Access Control',
        event.currentTarget,
      )}
      onBlur={() => setSidebarTooltip(null)}
    >
      <ShieldCheck size={19} strokeWidth={1.8} />
      <span>{bengali ? 'অ্যাক্সেস নিয়ন্ত্রণ' : 'Access Control'}</span>
    </button>
  ) : null
  const canViewWarehousePage = Boolean(authenticatedBusiness)
    && (canManageBusinessAdministration
      || activeBusinessRole === 'admin'
      || activeBusinessRole === 'branch admin')
  const showSeparateBusinessAssignments = ['owner', 'admin', 'branch admin']
    .includes(authenticatedBusiness?.role_name.trim().toLowerCase() ?? '')
  const canManageBranding = authenticatedUser?.is_super_admin === true
  const canEditBusinessInformation = isSuperAdmin || isBusinessOwner
  const normalizedSalesSearch = salesSearch.trim().toLowerCase()
  const filteredSales = sales.filter((sale) => {
    const matchesSearch = !normalizedSalesSearch
      || sale.customer_name_snapshot?.toLowerCase().includes(normalizedSalesSearch)
      || sale.customer_phone_snapshot?.toLowerCase().includes(normalizedSalesSearch)
      || sale.sale_number?.toLowerCase().includes(normalizedSalesSearch)

    const saleDate = sale.sale_date?.slice(0, 10)
    const matchesDateFrom = !salesDateFrom || !saleDate || saleDate >= salesDateFrom
    const matchesDateTo = !salesDateTo || !saleDate || saleDate <= salesDateTo

    const profit = Number(sale.gross_profit ?? 0)
    const matchesStatus = salesStatusFilter === 'all'
      || (salesStatusFilter === 'posted' && sale.sale_status?.toLowerCase() === 'posted')
      || (salesStatusFilter === 'draft' && sale.sale_status?.toLowerCase() === 'draft')
      || (salesStatusFilter === 'unpaid' && sale.payment_status?.toLowerCase() !== 'paid')
      || (salesStatusFilter === 'profit' && profit > 0)
      || (salesStatusFilter === 'loss' && profit < 0)

    return matchesSearch && matchesDateFrom && matchesDateTo && matchesStatus
  })
  const filteredSalesProfit = filteredSales.reduce((total, sale) => {
    return total + Number(sale.gross_profit ?? 0)
  }, 0)
if (passwordResetToken) {
  return (
    <PasswordResetPage
      token={passwordResetToken}
      onComplete={() => {
        window.history.replaceState({}, '', window.location.pathname)
        setPasswordResetToken(null)
      }}
    />
  )
}

if (authenticatedBusiness && branchSelectionRequired) {
  return (
    <BranchSelectionScreen
      businessName={authenticatedBusiness.business_name}
      branches={accessibleBranches}
      loading={branchListLoading || !branchSelectionLoaded}
      error={branchListError}
      themeColor={theme}
      onBack={openBusinessSelection}
      onSelect={(branchId) => {
        setSelectedBranchId(branchId)
        sessionStorage.setItem(
          `nokshighor-selected-branch:${authenticatedBusiness.id}`,
          branchId,
        )
        setBranchSelectionRequired(false)
      }}
    />
  )
}

if (!authenticatedBusiness) {
  if (showSuperAdminBeforeBusiness) {
    return (
      <SuperAdminManagement
        onClose={() => setShowSuperAdminBeforeBusiness(false)}
      />
    )
  }

  return (
    <AuthScreen
      onAuthenticated={handleAuthenticated}
      onOpenSuperAdmin={() => setShowSuperAdminBeforeBusiness(true)}
      forceBusinessSelection={showBusinessSelection}
    />
  )
}
  const branchMenu = branchMenuOpen ? (
    <div
      ref={branchMenuRef}
      className={collapsed && window.innerWidth > 760
        ? 'branch-switch-menu branch-switch-menu-popout'
        : 'branch-switch-menu'}
      role="menu"
      aria-label="Select branch or business"
      style={{
        '--branch-menu-top': `${branchMenuPosition?.top ?? 22}px`,
        '--branch-menu-left': `${branchMenuPosition?.left ?? 86}px`,
        '--accent': theme,
      } as CSSProperties}
    >
      <button
        type="button"
        role="menuitemradio"
        aria-checked={selectedBranchId === 'all'}
        className={selectedBranchId === 'all' ? 'selected' : ''}
        onClick={() => {
          setSelectedBranchId('all')
          setBranchMenuOpen(false)
          setMobileOpen(false)
        }}
      >
        All Branches
      </button>
      {accessibleBranches.map((branch) => (
        <button
          key={branch.id}
          type="button"
          role="menuitemradio"
          aria-checked={selectedBranchId === branch.id}
          className={selectedBranchId === branch.id ? 'selected' : ''}
          onClick={() => {
            setSelectedBranchId(branch.id)
            setBranchMenuOpen(false)
            setMobileOpen(false)
          }}
        >
          <span className="branch-switch-name">{branch.branch_name}</span>
          <span
            className={`branch-switch-status ${branch.is_active ? 'active' : 'inactive'}`}
          >
            {branch.is_active ? 'Active' : 'Inactive'}
          </span>
        </button>
      ))}
      {!branchListLoading && accessibleBranches.length === 0 && (
        <span className="branch-switch-empty">No accessible branches</span>
      )}
      {businessListError && (
        <span className="branch-switch-empty" role="alert">
          {businessListError}
        </span>
      )}
    </div>
  ) : null

  return (
    <div
      className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}
      style={{
        '--accent': theme,
        '--sidebar-bg':
          themes.find((item) => item.color === theme)?.sidebar || '#49343B',
      } as CSSProperties}
    >
      {mobileOpen && <button className="mobile-overlay" onClick={() => setMobileOpen(false)} aria-label="Close menu" />}

      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <button
          className="mobile-close sidebar-mobile-close"
          onClick={() => setMobileOpen(false)}
          aria-label="Close sidebar"
        >
          <X size={19} />
        </button>

        <div className="business-switch-wrap" ref={branchSwitchRef}>
          <button
            type="button"
            className="business-switch"
            onClick={(event) => {
              const open = !branchMenuOpen
              if (open && collapsed && window.innerWidth > 760) {
                const buttonBounds = event.currentTarget.getBoundingClientRect()
                const sidebarRight = event.currentTarget.closest('.sidebar')
                  ?.getBoundingClientRect().right ?? buttonBounds.right
                const menuWidth = Math.min(235, Math.max(0, window.innerWidth - 16))
                setBranchMenuPosition({
                  top: buttonBounds.top + 8,
                  left: Math.max(8, Math.min(sidebarRight + 8, window.innerWidth - menuWidth - 8)),
                })
              }
              setBranchMenuOpen(open)
            }}
            aria-label="Choose business branch"
            aria-haspopup="menu"
            aria-expanded={branchMenuOpen}
            disabled={branchListLoading}
          >
            <div className="business-avatar">N</div>
            <div className="business-info">
              <strong>{authenticatedBusiness.business_name}</strong>
              <span>
                {selectedBranchId === 'all'
                  ? 'All Branches'
                  : accessibleBranches.find((branch) => branch.id === selectedBranchId)?.branch_name || 'Select Branch'}
              </span>
            </div>
            <ChevronDown size={16} />
          </button>
          {branchMenuOpen && !(collapsed && window.innerWidth > 760) && branchMenu}
        </div>

        <nav className="side-navigation">
          {(accessibleBusinesses?.length || 0) > 1 && (
            <button
              type="button"
              className="nav-item"
              onClick={() => {
                setSidebarTooltip(null)
                openBusinessSelection()
              }}
              aria-label="Switch Business"
              onMouseEnter={(event) => showSidebarTooltip('Switch Business', event.currentTarget)}
              onMouseLeave={() => setSidebarTooltip(null)}
              onFocus={(event) => showSidebarTooltip('Switch Business', event.currentTarget)}
              onBlur={() => setSidebarTooltip(null)}
            >
              <Building2 size={19} strokeWidth={1.8} />
              <span>Switch Business</span>
            </button>
          )}
          {navigation.map((group) => {
            const canViewBusinessTax = authenticatedUser?.is_super_admin === true || Boolean(authenticatedBusiness)
            const visibleItems = group.items.filter((item) => {
              if (item.label === 'Owner Management' || item.label === 'Branch Management') {
                return canManageBusinessAdministration
              }
              if (item.label === 'Warehouse Management') return canViewWarehousePage
              if (item.label === 'Accounts') return canManageBusinessAdministration
              if (item.label === 'Tax Management') return canViewBusinessTax
              if (item.label === 'Dashboard') return canViewDashboard
              if (item.label === 'Business Types') return isSuperAdmin
              if (item.label === 'Product Units') return canViewProductUnits
              if (item.label === 'Categories') return canViewCategories
              if (item.label === 'Product Variants') return canViewProductVariants
              if (item.label === 'Brand Management') return canViewBrandManagement
              if (item.label === 'Products') return canViewProducts
              if (item.label === 'Inventory') return canViewInventory
              if (item.label === 'Product QR Codes') return canViewProductQrCodes
              if (item.label === 'Purchase') return canViewPurchases
              if (item.label === 'Supplier') return canManagePurchases
              if (item.label === 'Sales & POS') return canViewSales
              if (item.label === 'Customers') return canViewCustomers
              if (item.label === 'Reports') return Boolean(authenticatedBusiness)
              return true
            })
            if (visibleItems.length === 0) return null

            return (
            <div className="nav-group" key={group.title}>
              <p className="nav-heading">{bengali ? group.bn : group.title}</p>
              {visibleItems.map((item) => {
                const Icon = item.icon
                const label = bengali ? item.bn : item.label
                return (
                  <button
                    key={item.label}
                    className={`nav-item ${activePage === item.label ? 'active' : ''}`}
                    onClick={() => { setSidebarTooltip(null); setActivePage(item.label); setMobileOpen(false) }}
                    aria-label={label}
                    onMouseEnter={(event) => showSidebarTooltip(label, event.currentTarget)}
                    onMouseLeave={() => setSidebarTooltip(null)}
                    onFocus={(event) => showSidebarTooltip(label, event.currentTarget)}
                    onBlur={() => setSidebarTooltip(null)}
                  >
                    <Icon size={19} strokeWidth={1.8} />
                    <span>{label}</span>
                  </button>
                )
              })}
              {group.title === 'Management' && !isSuperAdmin && accessControlNavItem}
            </div>
            )
          })}
          {authenticatedUser?.is_super_admin && (
            <div className="nav-group">
              <p className="nav-heading">Platform</p>
              <button
                className={`nav-item ${activePage === 'Super Admin' ? 'active' : ''}`}
                onClick={() => {
                  setSidebarTooltip(null)
                  setActivePage('Super Admin')
                }}
                aria-label="Business Management"
                onMouseEnter={(event) => showSidebarTooltip('Business Management', event.currentTarget)}
                onMouseLeave={() => setSidebarTooltip(null)}
                onFocus={(event) => showSidebarTooltip('Business Management', event.currentTarget)}
                onBlur={() => setSidebarTooltip(null)}
              >
                <Building2 size={19} strokeWidth={1.8} />
                <span>Business Management</span>
              </button>
              {accessControlNavItem}
            </div>
          )}
        </nav>

        <div className="sidebar-bottom">
          <button
            className={`nav-item ${activePage === 'Settings' ? 'active' : ''}`}
            onClick={() => {
              setSidebarTooltip(null)
              setActivePage('Settings')
              setMobileOpen(false)
            }}
            aria-label={bengali ? 'সেটিংস' : 'Settings'}
            onMouseEnter={(event) => showSidebarTooltip(bengali ? 'সেটিংস' : 'Settings', event.currentTarget)}
            onMouseLeave={() => setSidebarTooltip(null)}
            onFocus={(event) => showSidebarTooltip(bengali ? 'সেটিংস' : 'Settings', event.currentTarget)}
            onBlur={() => setSidebarTooltip(null)}
          >
            <Settings size={19} />
            <span>{bengali ? 'সেটিংস' : 'Settings'}</span>
          </button>
          <button
            className="nav-item"
            aria-label={bengali ? 'সাহায্য' : 'Help & Support'}
            onMouseEnter={(event) => showSidebarTooltip(bengali ? 'সাহায্য' : 'Help & Support', event.currentTarget)}
            onMouseLeave={() => setSidebarTooltip(null)}
            onFocus={(event) => showSidebarTooltip(bengali ? 'সাহায্য' : 'Help & Support', event.currentTarget)}
            onBlur={() => setSidebarTooltip(null)}
          >
            <CircleHelp size={19} />
            <span>{bengali ? 'সাহায্য' : 'Help & Support'}</span>
          </button>
          <div className="sidebar-profile-actions" ref={profileActionsRef}>
            <button
              type="button"
              className="sidebar-profile"
              onClick={() => setProfileMenuOpen((open) => !open)}
              aria-label="Open profile actions"
              aria-haspopup="menu"
              aria-expanded={profileMenuOpen}
            >
              <div className="profile-avatar">
                {authenticatedUser?.profile_picture ? (
                  <img src={authenticatedUser.profile_picture} alt="" />
                ) : profileInitials}
              </div>
              <div className="profile-info">
                <strong>{authenticatedUser?.full_name || 'Business Owner'}</strong>
                <span>{designation}</span>
              </div>
              <ChevronDown size={16} />
            </button>
            {profileMenuOpen && (
              <div className="sidebar-profile-menu" role="menu" aria-label="Profile actions">
                <button type="button" role="menuitem" onClick={openProfilePage}>Profile</button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileMenuOpen(false)
                    setPasswordDialogMode('change')
                  }}
                >
                  Change Password
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileMenuOpen(false)
                    setPasswordDialogMode('forgot')
                  }}
                >
                  Forgot Password
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="brand brand-footer">
          <div className="brand-mark">
            {branding.logo ? (
              <img
                src={branding.logo}
                alt={branding.softwareName}
                className="brand-logo-image"
              />
            ) : (
              <Zap size={20} fill="currentColor" />
            )}
          </div>
          <div className="brand-text">
            <strong>{branding.softwareName}</strong>
            <span>{branding.tagline}</span>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu /></button>
            <button className="icon-button desktop-menu" onClick={() => setCollapsed(!collapsed)} aria-label="Toggle sidebar"><Menu /></button>
            <div className="breadcrumb"><span>{bengali ? 'ব্যবসা' : 'Business'}</span><span className="crumb-separator">/</span><strong>{bengali ? pageNames[activePage] : activePage}</strong></div>
          </div>
          <div className="topbar-actions">
            {canManageSales && (
              <button
                type="button"
                className="primary-button topbar-new-sale"
                onClick={() => {
                  setSelectedSaleId(null)
                  setCollapsed(true)
                  setIsCreatingSale(true)
                  setActivePage('Sales & POS')
                }}
                title={bengali ? 'নতুন বিক্রয়' : 'New Sale'}
                aria-label={bengali ? 'নতুন বিক্রয়' : 'New Sale'}
              >
                <Plus size={17} />
                <span>{bengali ? 'নতুন বিক্রয়' : 'New Sale'}</span>
              </button>
            )}
            <div className="search-box"><Search size={17} /><input placeholder={bengali ? 'খুঁজুন...' : 'Search anything...'} /></div>
            <div className="theme-control" ref={themeControlRef}>
            <button
              className="icon-button theme-toggle"
              onClick={() => setThemePanelOpen(!themePanelOpen)}
              title="Change website theme"
            >
              <Palette size={19} />
            </button>

            {themePanelOpen && (
              <div className="theme-panel">
                <strong>Choose Theme</strong>

                <div className="theme-options">
                  {themes.map((item) => (
                    <button
                      key={item.name}
                      className={`theme-option ${theme === item.color ? 'selected' : ''}`}
                      onClick={() => {
                        setTheme(item.color)
                        setCustomColor(item.color)
                      }}
                      title={item.name}
                    >
                      <span style={{ backgroundColor: item.color }} />
                      <small>{item.name}</small>
                    </button>
                  ))}
                </div>

                <div className="custom-theme">
                  <label htmlFor="custom-theme-color">Custom Color</label>
                  <input
                    id="custom-theme-color"
                    type="color"
                    value={customColor}
                    onChange={(event) => {
                      setCustomColor(event.target.value)
                      setTheme(event.target.value)
                    }}
                  />
                </div>
              </div>
            )}
          </div>
          
            <button className="icon-button language-button" onClick={() => setLanguage(bengali ? 'en' : 'bn')} title="Change language"><Languages size={19} /><span>{bengali ? 'EN' : 'বাংলা'}</span></button>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={19} /><i /></button>
            <button
              type="button"
              className="topbar-avatar"
              onClick={openProfilePage}
              aria-label="Open profile"
              title="Open profile"
            >
              {authenticatedUser?.profile_picture ? (
                <img src={authenticatedUser.profile_picture} alt="" />
              ) : profileInitials}
            </button>
            {(() => {
              const headerDateTime = formatHeaderDateTime(currentTime, bengali)
              return (
                <div className="header-datetime" aria-live="off" title={`${headerDateTime.date} ${headerDateTime.time}`}>
                  <span>{headerDateTime.date}</span>
                  <strong>{headerDateTime.time}</strong>
                </div>
              )
            })()}
            <button
              className="icon-button"
              onClick={handleLogout}
              title="Logout"
              aria-label="Logout"
            >
              <LogOut size={19} />
            </button>
          </div>
        </header>

        <div className={`page-content ${activePage === 'Settings' ? 'settings-page-active' : ''} ${activePage === 'Sales & POS' && isCreatingSale ? 'page-content-pos' : ''}`}>
          {modulePermissionError && (
            <div className="page-notice" role="alert">{modulePermissionError}</div>
          )}
          {activePage === 'Dashboard' && !canViewDashboard && (
            <div className="page-notice" role="alert">
              {bengali ? 'ড্যাশবোর্ড দেখার অনুমতি নেই।' : 'You do not have permission to view the dashboard.'}
            </div>
          )}
          {activePage === 'Products' && !canViewProducts && (
            <div className="page-notice" role="alert">
              {bengali ? 'পণ্য দেখার অনুমতি নেই।' : 'You do not have permission to view products.'}
            </div>
          )}
          {activePage === 'Inventory' && !canViewInventory && (
            <div className="page-notice" role="alert">
              {bengali ? 'ইনভেন্টরি দেখার অনুমতি নেই।' : 'You do not have permission to view inventory.'}
            </div>
          )}
          {activePage === 'Purchase' && !canViewPurchases && (
            <div className="page-notice" role="alert">
              {bengali ? 'ক্রয় দেখার অনুমতি নেই।' : 'You do not have permission to view purchases.'}
            </div>
          )}
          {activePage === 'Customers' && !canViewCustomers && (
            <div className="page-notice" role="alert">
              {bengali ? 'গ্রাহক দেখার অনুমতি নেই।' : 'You do not have permission to view customers.'}
            </div>
          )}
          {activePage === 'Sales & POS' && (!canViewSales || (isCreatingSale && !canManageSales)) && (
            <div className="page-notice" role="alert">
              {bengali ? 'এই বিক্রয় কাজের অনুমতি নেই।' : 'You do not have permission to access this sales action.'}
            </div>
          )}
          {activePage === 'Product QR Codes' && !canViewProductQrCodes && (
            <div className="page-notice" role="alert">
              {bengali ? 'পণ্য QR কোড দেখার অনুমতি নেই।' : 'You do not have permission to view product QR codes.'}
            </div>
          )}
          {activePage === 'Dashboard' && canViewDashboard && (
            <section className="welcome-row">
              <div>
                <h1>
                  {bengali
                    ? `সুপ্রভাত, ${authenticatedUser?.full_name || 'Business Owner'}!`
                    : `Good to see you, ${authenticatedUser?.full_name || 'Business Owner'}.`}
                </h1>
                <p key={dashboardSubtitleIndex} className="dashboard-subtitle">
                  {dashboardSubtitles[dashboardSubtitleIndex]}
                </p>
              </div>
              <div className="welcome-actions">
                <DashboardDateFilter
                  period={dashboardPeriod}
                  bengali={bengali}
                  onApply={setDashboardPeriod}
                />
              </div>
            </section>
          )}
          {activePage === 'Dashboard' && canViewDashboard && dashboardError && (
            <div className="page-notice" role="alert">{dashboardError}</div>
          )}
          {activePage !== 'Dashboard' &&
            activePage !== 'Sales & POS' &&
            activePage !== 'Inventory' &&
            activePage !== 'Product QR Codes' &&
            activePage !== 'Access Control' &&
            activePage !== 'Purchase' &&
            activePage !== 'Owner Management' && activePage !== 'Branch Management' &&
            activePage !== 'Warehouse Management' &&
            activePage !== 'Tax Management' && activePage !== 'Accounts' &&
            activePage !== 'Profile' && activePage !== 'Business Types' &&
            activePage !== 'Product Units' && activePage !== 'Categories' &&
            activePage !== 'Customers' && activePage !== 'Supplier' &&
            activePage !== 'Products' &&
            activePage !== 'Reports' &&
            activePage !== 'Product Variants' && activePage !== 'Brand Management' &&
            activePage !== 'Super Admin' && (
              <div className="page-notice">
                <strong>{bengali ? pageNames[activePage] : activePage}</strong>
                <span>
                  {bengali
                    ? 'এই মডিউলের UI এবং API পরবর্তী ধাপে তৈরি হবে।'
                    : 'This module UI and API will be developed in the upcoming steps.'}
                </span>
              </div>
            )}
          {activePage === 'Tax Management' && (authenticatedUser?.is_super_admin === true || Boolean(authenticatedBusiness)) && (
            <TaxManagementPages
              key={authenticatedBusiness?.id ?? 'super-admin'}
              bengali={bengali}
              businessId={authenticatedBusiness?.id || null}
              businessName={authenticatedBusiness?.business_name || null}
              canManage={authenticatedUser?.is_super_admin === true}
              canManageProductAssignments={isSuperAdmin || isBusinessOwner}
              showSeparateBusinessAssignments={showSeparateBusinessAssignments}
            />
          )}
          {activePage === 'Reports' && authenticatedBusiness && (
            <ReportsManagement
              key={authenticatedBusiness.id}
              businessId={authenticatedBusiness.id}
              businessName={authenticatedBusiness.business_name}
              branchId={selectedBranchId === 'all' ? null : selectedBranchId}
              bengali={bengali}
            />
          )}
          {activePage === 'Access Control' && canManageBusinessAdministration && authenticatedBusiness && (
            <AccessControlManagement
              key={authenticatedBusiness.id}
              businessId={authenticatedBusiness.id}
              businessName={authenticatedBusiness.business_name}
              isSuperAdmin={isSuperAdmin}
              bengali={bengali}
            />
          )}
          {activePage === 'Accounts' && canManageBusinessAdministration && (
            <AccountsManagement
              bengali={bengali}
              businessId={authenticatedBusiness.id}
              isSuperAdmin={isSuperAdmin}
            />
          )}
          {activePage === 'Profile' && authenticatedBusiness && (
            <ProfilePage
              bengali={bengali}
              user={authenticatedUser}
              business={authenticatedBusiness}
              onProfileUpdated={handleProfileUpdated}
            />
          )}
          {activePage === 'Owner Management' && canManageBusinessAdministration && (
            <OwnerManagement
              bengali={bengali}
              onProfileUpdated={handleProfileUpdated}
            />
          )}
          {activePage === 'Branch Management' && canManageBusinessAdministration && (
            <BranchManagement
              bengali={bengali}
              isSuperAdmin={isSuperAdmin && !isBusinessOwner}
            />
          )}
          {activePage === 'Warehouse Management' && canViewWarehousePage && (
            <WarehouseManagement
              bengali={bengali}
              canManage={canManageBusinessAdministration}
            />
          )}
          {activePage === 'Super Admin' && authenticatedUser?.is_super_admin && (
            <SuperAdminManagement onClose={() => setActivePage('Dashboard')} />
          )}
          {activePage === 'Business Types' && isSuperAdmin && (
            <BusinessTypesManagement
              bengali={bengali}
              onBusinessTypeNameUpdated={handleBusinessTypeNameUpdated}
            />
          )}
          {activePage === 'Product Units' && canViewProductUnits && (
            <ProductUnitsManagement
              bengali={bengali}
              canManage={isSuperAdmin}
            />
          )}
          {activePage === 'Categories' && canViewCategories && (
            <CategoriesManagement
              key={isSuperAdmin ? 'super-admin' : `${authenticatedBusiness?.id ?? 'business'}-${activeBusinessRole}`}
              bengali={bengali}
              canManage={isSuperAdmin}
              businessId={authenticatedBusiness?.id ?? null}
            />
          )}
          {activePage === 'Product Variants' && canViewProductVariants && (
            <ProductVariantsManagement
              key={isSuperAdmin ? 'super-admin' : `${authenticatedBusiness?.id ?? 'business'}-${activeBusinessRole}`}
              bengali={bengali}
              canManage={isSuperAdmin}
              businessId={authenticatedBusiness?.id ?? null}
            />
          )}
          {activePage === 'Brand Management' && canViewBrandManagement && (
            <BrandManagement
              key={isSuperAdmin ? 'super-admin' : `${authenticatedBusiness?.id ?? 'business'}-${activeBusinessRole}`}
              bengali={bengali}
              canManage={canManageBrandManagement}
              businessId={authenticatedBusiness?.id ?? null}
            />
          )}
          {activePage === 'Products' && canViewProducts && (
            <ProductsManagement
              key={`${authenticatedBusiness?.id ?? 'business'}-${activeBusinessRole ?? 'super-admin'}`}
              bengali={bengali}
              canManage={canManageProducts}
              businessId={authenticatedBusiness?.id ?? null}
            />
          )}
          {activePage === 'Inventory' && canViewInventory && (
            <InventoryManagement
              key={`${authenticatedBusiness?.id ?? 'business'}-${activeBusinessRole ?? 'super-admin'}`}
              branchId={selectedBranchId === 'all' ? null : selectedBranchId}
              businessId={authenticatedBusiness?.id ?? null}
              bengali={bengali}
              canManageStock={canManageInventory}
              branches={accessibleBranches}
              onBranchChange={(branchId) => {
                const nextSelection = branchId ?? 'all'
                setSelectedBranchId(nextSelection)
                if (authenticatedBusiness) {
                  sessionStorage.setItem(
                    `nokshighor-selected-branch:${authenticatedBusiness.id}`,
                    nextSelection,
                  )
                }
              }}
            />
          )}
          {activePage === 'Product QR Codes' && canViewProductQrCodes && (
            <ProductQrLabels
              key={`${authenticatedBusiness?.id ?? 'business'}-${activeBusinessRole ?? 'super-admin'}`}
              branchId={selectedBranchId === 'all' ? null : selectedBranchId}
              bengali={bengali}
            />
          )}
          {activePage === 'Purchase' && canViewPurchases && (
            <PurchaseManagement
              key={`${authenticatedBusiness?.id ?? 'business'}-${activeBusinessRole ?? 'super-admin'}`}
              branchId={selectedBranchId === 'all' ? null : selectedBranchId}
              businessId={authenticatedBusiness?.id ?? null}
              bengali={bengali}
              canManage={canManagePurchases}
            />
          )}
          {activePage === 'Supplier' && canManagePurchases && (
            <SupplierManagement
              key={`${authenticatedBusiness?.id ?? 'business'}-${activeBusinessRole ?? 'super-admin'}`}
              branchId={selectedBranchId === 'all' ? null : selectedBranchId}
              bengali={bengali}
            />
          )}
          {activePage === 'Customers' && canViewCustomers && authenticatedBusiness && (
            <CustomersManagement
              key={`${authenticatedBusiness.id}-${selectedBranchId}`}
              businessId={authenticatedBusiness.id}
              branchId={selectedBranchId === 'all' ? null : selectedBranchId}
              canViewFinancials={canViewSalesProfit}
              canViewSales={canViewSales}
              canManageSales={canManageSales}
              canEditCustomers={canManageCustomers}
              bengali={bengali}
            />
          )}

          {activePage === 'Sales & POS' && canViewSales && !isCreatingSale && !selectedSaleId && (
            <section className="panel transactions-panel">
              <div className="panel-header sales-list-header">
                <div>
                  <span className="sales-list-eyebrow">{bengali ? 'ব্যবসার ডিরেক্টরি' : 'BUSINESS DIRECTORY'}</span>
                  <h2><ShoppingBag size={22} />{bengali ? 'বিক্রয়ের তালিকা' : 'Sales List'}</h2>
                  <p>
                    {bengali
                      ? `মোট বিক্রয়: ${salesTotal}`
                      : `Total sales: ${salesTotal}`}
                  </p>
                </div>
                {canViewSalesProfit && (
                  <div className="sales-list-profit-summary">
                    <span>{bengali ? 'ফিল্টার করা লাভ/ক্ষতি' : 'Filtered profit/loss'}</span>
                    <strong className={filteredSalesProfit >= 0 ? 'profit-value' : 'loss-value'}>
                      {formatCurrency(filteredSalesProfit)}
                    </strong>
                  </div>
                )}
              </div>
              <div className="sales-list-summary-grid">
                <article className="sales-summary-card sales-summary-revenue">
                  <span>{bengali ? 'মোট বিক্রয়' : 'Net sales revenue'}</span>
                  <strong>{formatCurrency(filteredSales.reduce((sum, sale) => sum + Number(sale.total_amount), 0))}</strong>
                  <small>{bengali ? 'নির্বাচিত সময়ের মোট' : 'Total in selected period'}</small>
                </article>
                <article className="sales-summary-card sales-summary-paid">
                  <span>{bengali ? 'প্রাপ্ত নগদ' : 'Revenue received'}</span>
                  <strong>{formatCurrency(filteredSales.reduce((sum, sale) => sum + Number(sale.paid_amount), 0))}</strong>
                  <small>{bengali ? 'প্রাপ্ত/পরিশোধিত' : 'Collected / paid'}</small>
                </article>
                <article className="sales-summary-card sales-summary-invoices">
                  <span>{bengali ? 'পেইড ইনভয়েস' : 'Paid invoices'}</span>
                  <strong>{filteredSales.filter((sale) => sale.payment_status?.toLowerCase() === 'paid').length}</strong>
                  <small>{bengali ? 'পরিশোধ সম্পন্ন' : 'Payment completed'}</small>
                </article>
                <article className="sales-summary-card sales-summary-profit">
                  <span>{bengali ? 'নেট লাভ / ক্ষতি' : 'Net profit / loss'}</span>
                  <strong className={filteredSalesProfit >= 0 ? 'profit-value' : 'loss-value'}>{formatCurrency(filteredSalesProfit)}</strong>
                  <small>{bengali ? 'নির্বাচিত সময়ের হিসাব' : 'Selected period result'}</small>
                </article>
              </div>
              <div className="sales-list-controls">
                <input
                  type="search"
                  className="sales-list-search"
                  value={salesSearch}
                  onChange={(event) => {
                    setSalesSearch(event.target.value)
                    setSalesOffset(0)
                  }}
                  placeholder={bengali ? 'নাম, মোবাইল বা ইনভয়েস...' : 'Search name, mobile or invoice...'}
                  aria-label={bengali ? 'বিক্রয় খুঁজুন' : 'Search sales'}
                />
                <label>
                  <span>{bengali ? 'তারিখ থেকে' : 'Date from'}</span>
                  <input
                    type="date"
                    value={salesDateFrom}
                    max={salesDateTo || undefined}
                    onChange={(event) => {
                      setSalesDateFrom(event.target.value)
                      setSalesOffset(0)
                    }}
                  />
                </label>
                <label>
                  <span>{bengali ? 'তারিখ পর্যন্ত' : 'Date to'}</span>
                  <input
                    type="date"
                    value={salesDateTo}
                    min={salesDateFrom || undefined}
                    onChange={(event) => {
                      setSalesDateTo(event.target.value)
                      setSalesOffset(0)
                    }}
                  />
                </label>
                  <div className="sales-status-tabs" role="group" aria-label={bengali ? 'বিক্রয় অবস্থা ফিল্টার' : 'Filter sales status'}>
                    <button type="button" className={salesStatusFilter === 'all' ? 'active' : ''} onClick={() => {
                      setSalesStatusFilter('all')
                      setSalesOffset(0)
                    }}>
                      {bengali ? 'সব বিক্রয়' : 'All sales'}
                    </button>
                    <button type="button" className={salesStatusFilter === 'posted' ? 'active' : ''} onClick={() => { setSalesStatusFilter('posted'); setSalesOffset(0) }}>
                      {bengali ? 'পোস্টেড' : 'Posted'}
                    </button>
                    <button type="button" className={salesStatusFilter === 'draft' ? 'active' : ''} onClick={() => { setSalesStatusFilter('draft'); setSalesOffset(0) }}>
                      {bengali ? 'ড্রাফট' : 'Draft'}
                    </button>
                    <button type="button" className={salesStatusFilter === 'unpaid' ? 'active' : ''} onClick={() => { setSalesStatusFilter('unpaid'); setSalesOffset(0) }}>
                      {bengali ? 'অপরিশোধিত' : 'Unpaid'}
                    </button>
                    <button type="button" className={salesStatusFilter === 'profit' ? 'active' : ''} onClick={() => { setSalesStatusFilter('profit'); setSalesOffset(0) }}>
                      {bengali ? 'লাভ' : 'Profit'}
                    </button>
                    <button type="button" className={salesStatusFilter === 'loss' ? 'active' : ''} onClick={() => { setSalesStatusFilter('loss'); setSalesOffset(0) }}>
                      {bengali ? 'ক্ষতি' : 'Loss'}
                    </button>
                  </div>
                  <button
                    type="button"
                    className={`sales-filter-clear${salesSearch || salesDateFrom || salesDateTo || salesStatusFilter !== 'all' ? '' : ' placeholder'}`}
                    disabled={!(salesSearch || salesDateFrom || salesDateTo || salesStatusFilter !== 'all')}
                    onClick={() => {
                      setSalesSearch('')
                      setSalesDateFrom('')
                      setSalesDateTo('')
                      setSalesStatusFilter('all')
                    }}
                  >
                    {bengali ? 'মুছুন' : 'Clear'}
                  </button>
              </div>

              {salesLoading ? (
                <p>{bengali ? 'লোড হচ্ছে...' : 'Loading sales...'}</p>
              ) : salesError ? (
                <p role="alert">{salesError}</p>
              ) : filteredSales.length === 0 ? (
                <p>{bengali ? 'কোনো বিক্রয় পাওয়া যায়নি।' : 'No sales found.'}</p>
              ) : (
                <div className="sales-table-section">
                  <div className="sales-table-heading">
                    <div>
                      <strong>{salesStatusFilter === 'all' ? (bengali ? 'সব বিক্রয়' : 'All sales') : salesStatusFilter === 'posted' ? (bengali ? 'পোস্টেড' : 'Posted') : salesStatusFilter === 'draft' ? (bengali ? 'ড্রাফট' : 'Draft') : salesStatusFilter === 'unpaid' ? (bengali ? 'অপরিশোধিত' : 'Unpaid') : salesStatusFilter === 'profit' ? (bengali ? 'লাভ' : 'Profit') : (bengali ? 'ক্ষতি' : 'Loss')}</strong>
                      <span>{salesStatusFilter === 'all' ? salesTotal : filteredSales.length}</span>
                    </div>
                    <div className="sales-table-heading-actions">
                      <small>{bengali ? 'প্রিভিউ দেখতে ইনভয়েসে ক্লিক করুন' : 'Click an invoice ID to preview'}</small>
                      <span className="sales-table-range">{salesOffset + 1}-{Math.min(salesOffset + 10, salesTotal)} / {salesTotal}</span>
                      <div className="sales-table-pagination">
                        <button type="button" onClick={() => setSalesOffset((current) => Math.max(0, current - 10))} disabled={salesOffset === 0}>Prev</button>
                        <button type="button" onClick={() => setSalesOffset((current) => current + 10)} disabled={salesOffset + 10 >= salesTotal}>Next</button>
                      </div>
                    </div>
                  </div>
                  <div className="table-wrapper">
                  <table className="transaction-table">
                    <thead>
                      <tr>
                        <th>INVOICE</th>
                        <th>CUSTOMER</th>
                        <th>DATE</th>
                        <th>AMOUNT</th>
                        <th>STATUS</th>
                        <th>PAYMENT</th>
                        {canViewSalesProfit && <th>PROFIT</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSales.map((sale) => (
                        <tr
                          key={sale.id}
                          className="sales-list-row"
                          role="link"
                          tabIndex={0}
                          onClick={() => setSelectedSaleId(sale.id)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              setSelectedSaleId(sale.id)
                            }
                          }}
                          aria-label={`${bengali ? 'Invoice details' : 'View invoice'} ${sale.sale_number}`}
                        >
                          <td className="transaction-id">
                            <button
                              type="button"
                              className="invoice-link"
                              onClick={() => setSelectedSaleId(sale.id)}
                            >
                              {sale.sale_number}
                            </button>
                          </td>
                          <td>
                            <strong className="sales-customer-name">{sale.customer_name_snapshot}</strong>
                          </td>
                          <td className="muted-cell sales-date-cell">
                            {formatHeaderDateTime(new Date(sale.created_at), bengali).date}
                            <span className="sales-date-time">{formatHeaderDateTime(new Date(sale.created_at), bengali).time}</span>
                          </td>
                          <td className="amount-cell">
                            ₹ {Number(sale.total_amount).toLocaleString('en-IN', {
                              minimumFractionDigits: 2,
                            })}
                          </td>
                          <td>
                            <span className={`status-badge ${sale.sale_status}`}>
                              {sale.sale_status?.toLowerCase() === 'posted'
                                ? (bengali ? 'বিক্রি হয়েছে' : 'Sold')
                                : sale.sale_status?.toLowerCase() === 'draft'
                                  ? (bengali ? 'ড্রাফট' : 'Draft')
                                  : sale.sale_status}
                            </span>
                          </td>
                          <td>
                            <span className={`sales-payment-pill ${sale.payment_status.toLowerCase()}`}>{sale.payment_status}</span>
                          </td>
                          {canViewSalesProfit && (
                            <td className={`sales-profit-cell ${Number(sale.gross_profit ?? 0) < 0 ? 'sales-loss-cell' : Number(sale.gross_profit ?? 0) > 0 ? 'sales-profit-positive' : ''}`}>
                              {sale.gross_profit == null
                                ? '\u2014'
                                : `₹ ${Number(sale.gross_profit).toLocaleString('en-IN', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}`}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}
            </section>
          )}
          {activePage === 'Sales & POS' && canViewSales && selectedSaleId && (
            <SaleDetails
              saleId={selectedSaleId}
              branchId={selectedBranchId === 'all' ? null : selectedBranchId}
              canViewProfit={isSuperAdmin || activeBusinessRole === 'owner'}
              canManageSales={canManageSales}
              onBack={() => setSelectedSaleId(null)}
            />
          )}
          {activePage === 'Sales & POS' && canManageSales && isCreatingSale && (
            <NewSaleForm
              branchId={selectedBranchId === 'all' ? null : selectedBranchId}
              businessId={authenticatedBusiness?.id ?? null}
              businessName={businessSettings.shopName}
              businessUpiId={businessSettings.upiId}
              onCancel={() => setIsCreatingSale(false)}
              onCreated={() => {
                setIsCreatingSale(false)
                setSalesRefreshKey((current) => current + 1)
              }}
            />
          )}
          {activePage === 'Dashboard' && canViewDashboard && (
            <section className="stats-grid">
            {visibleStats.map((stat) => {
              const Icon = stat.icon
              return (
                <article className={`stat-card ${stat.color}-stat-card`} key={stat.label}>
                  <div className="stat-top"><span>{stat.label}</span><div className={`stat-icon ${stat.color}`}><Icon size={19} /></div></div>
                  <div className="stat-value">
                    {stat.amount !== null
                      ? <AnimatedCurrency value={stat.amount} />
                      : stat.value}
                  </div>
                  <div className="stat-bottom">
                    <span className={
                      stat.change === null
                        ? 'trend-neutral'
                        : stat.change < 0
                          ? 'trend-negative'
                          : 'trend-positive'
                    }>
                      {stat.change === null
                        ? '—'
                        : <>{stat.change >= 0 ? '+' : ''}{stat.change.toFixed(1)}%</>}
                    </span>
                    <span>{stat.note}</span>
                  </div>
                </article>
              )
            })}
          </section>
        )}
        {activePage === 'Dashboard' && canViewDashboard && (
          <section className="dashboard-grid">
            <article className="panel sales-panel">
              <div className="panel-header">
                <div><h2>{bengali ? 'বিক্রয়ের পরিসংখ্যান' : 'Sales Overview'}</h2><p>{bengali ? 'নির্বাচিত সময়ের বিক্রয়' : 'Sales during the selected period'}</p></div>
                <span className="select-button">{bengali ? 'নির্বাচিত সময়' : 'Selected period'}</span>
              </div>
              <div className="chart-summary">
                <strong>{dashboardSummary ? formatCurrency(dashboardSummary.sales_total) : dashboardLoading ? '…' : '—'}</strong>
                {dashboardSummary?.sales_change_percent !== null && dashboardSummary?.sales_change_percent !== undefined && (
                  <span className={dashboardSummary.sales_change_percent < 0 ? 'trend-negative' : 'trend-positive'}>
                    <ArrowUpRight size={16} /> {dashboardSummary.sales_change_percent >= 0 ? '+' : ''}{dashboardSummary.sales_change_percent.toFixed(1)}%
                  </span>
                )}
                <small>{bengali ? 'আগের সমান সময়ের তুলনায়' : 'vs previous period'}</small>
              </div>
              <div className="chart">
                <div className="chart-y-labels">
                  {[1, 0.75, 0.5, 0.25, 0].map((ratio) => (
                    <span key={ratio}>{formatCompactCurrency(maxSalesAmount * ratio)}</span>
                  ))}
                </div>
                <div className="chart-plot">
                  <div className="chart-gridlines"><i /><i /><i /><i /><i /></div>
                  <div
                    className="chart-bars"
                    key={salesSeries.map((point) => `${point.label}:${point.amount}`).join('|')}
                  >
                    {salesSeries.map((point, index) => {
                      const height = maxSalesAmount > 0
                        ? Math.max(0, point.amount) / maxSalesAmount * 100
                        : 0
                      return (
                        <div className="bar-column" key={`${point.label}-${index}`}>
                          <div
                            className={`chart-bar ${index === salesSeries.length - 1 ? 'highlight' : ''}`}
                            style={{
                              height: `${height}%`,
                              '--bar-index': index,
                              backgroundColor: `hsl(${index * 360 / Math.max(salesSeries.length, 1)} 68% 48%)`,
                            } as CSSProperties}
                            title={`${point.label}: ${formatCurrency(point.amount)}`}
                          />
                        </div>
                      )
                    })}
                  </div>
                  <div className="chart-x-labels">
                    {salesSeries.map((point, index) => (
                      <span key={`${point.label}-${index}`}>
                        {index % salesLabelInterval === 0 || index === salesSeries.length - 1
                          ? point.label
                          : ''}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </article>

            <article className="panel stock-panel">
              <div className="panel-header"><div><h2>{bengali ? 'স্টকের অবস্থা' : 'Stock Summary'}</h2><p>{bengali ? 'বর্তমান ইনভেন্টরি' : 'Current inventory status'}</p></div></div>
              <div className="stock-total">
                <strong>{dashboardSummary?.product_count.toLocaleString('en-IN') ?? (dashboardLoading ? '…' : '—')}</strong>
                <span>{bengali ? 'স্টক ট্র্যাক করা পণ্য' : 'tracked products'}</span>
              </div>
              <div
                key={`${dashboardSummary?.in_stock_count ?? 0}-${dashboardSummary?.low_stock_count ?? 0}-${dashboardSummary?.out_of_stock_count ?? 0}`}
                className="stock-progress"
              >
                <div className="stock-good" style={{ flex: dashboardSummary?.in_stock_count ?? 0 }} />
                <div className="stock-low" style={{ flex: dashboardSummary?.low_stock_count ?? 0 }} />
                <div className="stock-out" style={{ flex: dashboardSummary?.out_of_stock_count ?? 0 }} />
              </div>
              <div className="stock-legend">
                <div><i className="dot green-dot" /><span>{bengali ? 'পর্যাপ্ত স্টক' : 'In stock'}</span><strong>{dashboardSummary?.in_stock_count.toLocaleString('en-IN') ?? '—'}</strong></div>
                <div><i className="dot orange-dot" /><span>{bengali ? 'কম স্টক' : 'Low stock'}</span><strong>{dashboardSummary?.low_stock_count.toLocaleString('en-IN') ?? '—'}</strong></div>
                <div><i className="dot red-dot" /><span>{bengali ? 'স্টক শেষ' : 'Out of stock'}</span><strong>{dashboardSummary?.out_of_stock_count.toLocaleString('en-IN') ?? '—'}</strong></div>
              </div>
              <div className="stock-total dashboard-stock-value">
                <strong>{dashboardSummary ? formatCurrency(dashboardSummary.stock_value) : dashboardLoading ? '…' : '—'}</strong>
                <span>{bengali ? 'ক্রয় মূল্যে' : 'current stock value'}</span>
              </div>
              <button className="text-link" onClick={() => setActivePage('Inventory')}>{bengali ? 'ইনভেন্টরি দেখুন' : 'View inventory'} <ArrowUpRight size={15} /></button>
            </article>
            <article className="panel payment-methods-panel">
              <div className="panel-header">
                <div>
                  <h2>{bengali ? 'পেমেন্ট পদ্ধতি অনুযায়ী প্রাপ্ত অর্থ' : 'Payments received by method'}</h2>
                  <p>{bengali ? 'নির্বাচিত সময়ে পোস্ট করা বিক্রয় পেমেন্ট' : 'Posted sales payments during the selected period'}</p>
                </div>
              </div>
              <div className="payment-methods-content">
                <div
                  className="payment-method-chart"
                  onMouseLeave={() => setHoveredPaymentMethodCode(null)}
                >
                  <svg
                    className="payment-method-ring"
                    viewBox="0 0 120 120"
                    role="img"
                    aria-label={bengali ? 'পেমেন্ট পদ্ধতির চার্ট' : 'Payment methods chart'}
                  >
                    <circle className="payment-ring-track" cx="60" cy="60" r="47" />
                    {paymentRingSegments.map((segment, index) => {
                      const percentage = paymentTotal > 0
                        ? segment.amount / paymentTotal * 100
                        : 0
                      const tooltip = `${segment.method_name}: ${formatCurrency(segment.amount)} (${percentage.toFixed(1)}% of total)`
                      return (
                        <circle
                          key={segment.method_code}
                          className="payment-ring-segment"
                          cx="60"
                          cy="60"
                          r="47"
                          stroke={paymentMethodColors[segment.method_code]}
                          strokeDasharray={`${segment.length} ${paymentRingCircumference}`}
                          strokeDashoffset={-segment.offset}
                          style={{
                            '--segment-length': segment.length,
                            '--segment-circumference': paymentRingCircumference,
                            '--segment-index': index,
                          } as CSSProperties}
                          tabIndex={0}
                          aria-label={tooltip}
                          onMouseEnter={() => setHoveredPaymentMethodCode(segment.method_code)}
                          onFocus={() => setHoveredPaymentMethodCode(segment.method_code)}
                          onBlur={() => setHoveredPaymentMethodCode(null)}
                        >
                        </circle>
                      )
                    })}
                  </svg>
                  <div className="payment-ring-center">
                    <strong>{dashboardLoading ? '…' : formatCurrency(paymentTotal)}</strong>
                    <span>{bengali ? 'মোট প্রাপ্তি' : 'Total received'}</span>
                  </div>
                  {hoveredPaymentMethod && (
                    <div
                      className={`payment-method-tooltip${hoveredPaymentMethod.method_code === 'card' ? ' light-tooltip-text' : ''}`}
                      role="status"
                      style={{ '--payment-tooltip-color': paymentMethodColors[hoveredPaymentMethod.method_code] } as CSSProperties}
                    >
                      <strong>{hoveredPaymentMethod.method_name}</strong>
                      <span>
                        {formatCurrency(hoveredPaymentMethod.amount)}
                        {' · '}
                        {paymentTotal > 0
                          ? (hoveredPaymentMethod.amount / paymentTotal * 100).toFixed(1)
                          : '0.0'}%
                      </span>
                    </div>
                  )}
                </div>
                <ul className="payment-method-legend">
                  {paymentMethods.map((method, index) => (
                    <li
                      className="payment-method-legend-row"
                      key={method.method_code}
                      style={{ '--legend-index': index } as CSSProperties}
                    >
                      <span
                        className="payment-method-swatch"
                        style={{ backgroundColor: paymentMethodColors[method.method_code] }}
                      />
                      <span className="payment-method-name">{method.method_name}</span>
                      <strong>{formatCurrency(method.amount)}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          </section>
        )}
        {activePage === 'Dashboard' && canViewDashboard && (
          <section className="panel low-stock-products-panel">
            <div className="panel-header">
              <div>
                <h2>{bengali ? 'কম স্টকের পণ্য' : 'Low-stock products'}</h2>
                <p>{bengali ? 'বর্তমান স্টক ন্যূনতম মাত্রায় বা তার নিচে' : 'Current stock at or below minimum level'}</p>
              </div>
            </div>
            {lowStockProducts.length > 0 ? (
              <ul className="low-stock-products-list">
                {lowStockProducts.map((product) => (
                  <li className="low-stock-product-row" key={product.product_id}>
                    <div className="top-product-image">
                      {product.primary_image_url ? (
                        <img
                          src={product.primary_image_url}
                          alt={product.product_name}
                          loading="lazy"
                        />
                      ) : (
                        <Package size={18} aria-hidden="true" />
                      )}
                    </div>
                    <div className="low-stock-product-info">
                      <strong title={product.product_name}>{product.product_name}</strong>
                      <div className="low-stock-product-level">
                        <strong>{product.available_quantity.toLocaleString('en-IN', { maximumFractionDigits: 3 })}</strong>
                        <span>
                          {bengali ? 'ন্যূনতম' : 'of minimum'}{' '}
                          {product.min_stock_level.toLocaleString('en-IN', { maximumFractionDigits: 3 })}
                        </span>
                      </div>
                      <div className="low-stock-product-meter">
                        <span style={{
                          width: `${Math.min(100, product.available_quantity / Math.max(product.min_stock_level, 1) * 100)}%`,
                        }} />
                      </div>
                    </div>
                    <span className="low-stock-product-badge">
                      {bengali ? 'কম স্টক' : 'Low'}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="top-products-empty">
                {dashboardLoading
                  ? (bengali ? 'লোড হচ্ছে…' : 'Loading…')
                  : (bengali ? 'কম স্টকের পণ্য নেই।' : 'No low-stock products.')}
              </p>
            )}
          </section>
        )}
        {activePage === 'Dashboard' && canViewDashboard && (
          <section
            className={`panel top-products-panel${topProductsVisible ? ' in-view' : ''}`}
            ref={setTopProductsPanel}
          >
            <div className="panel-header">
              <div>
                <h2>{bengali ? 'সর্বাধিক বিক্রিত পণ্য' : 'Top-selling products'}</h2>
                <p>{bengali ? 'নির্বাচিত সময়ে নিট বিক্রির পরিমাণ অনুযায়ী' : 'Ranked by net quantity sold in the selected period'}</p>
              </div>
            </div>
            {topProducts.length > 0 ? (
              <ol
                className="top-products-list"
                key={topProductsAnimationKey}
              >
                {topProducts.map((product, index) => (
                  <li className="top-product-column" key={product.product_id}>
                    <div className="top-product-column-chart">
                      <div className="top-product-column-product">
                        <div className="top-product-image">
                          {product.primary_image_url ? (
                            <img
                              src={product.primary_image_url}
                              alt={product.product_name}
                              loading="lazy"
                            />
                          ) : (
                            <Package size={18} aria-hidden="true" />
                          )}
                        </div>
                      </div>
                      <div className="top-product-column-bar-wrap">
                        <div className="top-product-column-quantity">
                          <strong>{product.quantity_sold.toLocaleString('en-IN', { maximumFractionDigits: 3 })}</strong>
                          <small>{bengali ? 'বিক্রি' : 'sold'}</small>
                        </div>
                        <div
                          className="top-product-column-bar-track"
                          style={{ '--product-bar-hue': index * 360 / Math.max(topProducts.length, 1) } as CSSProperties}
                        >
                          <span
                            className="top-product-column-bar"
                            style={{
                              height: `${Math.max(4, product.quantity_sold / maxTopProductQuantity * 100)}%`,
                            }}
                            title={`${product.product_name}: ${product.quantity_sold.toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${bengali ? 'বিক্রি' : 'sold'}`}
                          />
                        </div>
                      </div>
                    </div>
                    <strong className="top-product-column-name" title={product.product_name}>{product.product_name}</strong>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="top-products-empty">
                {dashboardLoading
                  ? (bengali ? 'লোড হচ্ছে…' : 'Loading…')
                  : (bengali ? 'এই সময়ে কোনো বিক্রয় নেই।' : 'No sales in this period.')}
              </p>
            )}
          </section>
        )}
        {activePage === 'Dashboard' && canViewDashboard && (
          <section className="panel transactions-panel">
            <div className="panel-header">
              <div><h2>{bengali ? 'সাম্প্রতিক লেনদেন' : 'Recent Transactions'}</h2><p>{bengali ? 'নির্বাচিত সময়ের ব্যবসায়িক লেনদেন' : 'Transactions during the selected period'}</p></div>
              <button className="text-link">{bengali ? 'সব দেখুন' : 'View all'} <ArrowUpRight size={15} /></button>
            </div>
            
          <div className="table-wrapper">
            <table className="transaction-table">
              <thead>
                <tr>
                  <th>{bengali ? 'লেনদেন আইডি' : 'TRANSACTION ID'}</th>
                  <th>{bengali ? 'নাম' : 'CUSTOMER / SUPPLIER'}</th>
                  <th>{bengali ? 'তারিখ' : 'DATE'}</th>
                  <th>{bengali ? 'পরিমাণ' : 'AMOUNT'}</th>
                  <th>{bengali ? 'অবস্থা' : 'STATUS'}</th>
                  <th>{bengali ? 'ধরন' : 'TYPE'}</th>
                </tr>
              </thead>

              <tbody>
                {(dashboardData?.recent_transactions ?? []).map((tx) => (
                  <tr key={tx.id}>
                    <td data-label={bengali ? 'লেনদেন আইডি' : 'Transaction ID'} className="transaction-id">
                      {tx.transaction_number}
                    </td>
                    <td data-label={bengali ? 'নাম' : 'Customer / Supplier'}>
                      {tx.counterparty_name}
                    </td>
                    <td data-label={bengali ? 'তারিখ' : 'Date'} className="muted-cell">
                      {formatDashboardDate(tx.transaction_date, bengali)}
                    </td>
                    <td data-label={bengali ? 'পরিমাণ' : 'Amount'} className="amount-cell">
                      {formatCurrency(tx.amount)}
                    </td>
                    <td data-label={bengali ? 'অবস্থা' : 'Status'}>
                      <span className={`status-badge ${tx.status.toLowerCase()}`}>
                        {tx.status}
                      </span>
                    </td>
                    <td data-label={bengali ? 'ধরন' : 'Type'}>
                      <span className={`type-label ${tx.type}`}>
                        {tx.type === 'sale'
                          ? (bengali ? 'বিক্রয়' : 'Sale')
                          : (bengali ? 'ক্রয়' : 'Purchase')}
                      </span>
                    </td>
                  </tr>
                ))}
                {!dashboardLoading && dashboardData?.recent_transactions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted-cell">
                      {bengali ? 'এই সময়ের মধ্যে কোনো লেনদেন নেই।' : 'No transactions in this period.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          </section>
          )}
          {activePage === 'Settings' && canManageBranding && (
            <section className="settings-container">
              <div className="settings-heading">
                <div>
                  <div className="eyebrow">APPLICATION CONFIGURATION</div>
                  <h1>{bengali ? 'সফটওয়্যার ব্র্যান্ডিং' : 'Software Branding'}</h1>
                  <p>
                    {canManageBranding
                      ? (bengali
                        ? 'সফটওয়্যারের নাম, পরিচিতি এবং লোগো পরিবর্তন করুন।'
                        : 'Customize your software name, tagline and logo.')
                      : 'Software branding is managed by a Super Admin.'}
                  </p>
                </div>
              </div>

              <div className="panel branding-card">
                <div className="panel-header">
                  <div>
                    <h2>{bengali ? 'ব্র্যান্ড পরিচিতি' : 'Brand Identity'}</h2>
                    <p>{bengali ? 'এই তথ্য Sidebar-এ দেখা যাবে' : 'This information appears in the sidebar'}</p>
                  </div>
                </div>

                <div className="branding-preview">
                  <div className="brand-mark">
                    {branding.logo ? (
                      <img src={branding.logo} alt="Logo preview" className="brand-logo-image" />
                    ) : (
                      <Zap size={25} fill="currentColor" />
                    )}
                  </div>
                  <div className="brand-text">
                    <strong>{branding.softwareName || 'Business Manager'}</strong>
                    <span>{branding.tagline || 'SMART BUSINESS MANAGEMENT'}</span>
                  </div>
                </div>

                <div className="branding-fields">
                  <div className="branding-field">
                    <label htmlFor="software-name">
                      {bengali ? 'সফটওয়্যারের নাম' : 'Software Name'}
                    </label>
                    <input
                      id="software-name"
                      type="text"
                      value={branding.softwareName}
                      maxLength={40}
                      placeholder="Business Manager"
                      disabled={!canManageBranding}
                      onChange={(event) =>
                        setBranding({ ...branding, softwareName: event.target.value })
                      }
                    />
                  </div>

                  <div className="branding-field">
                    <label htmlFor="software-tagline">
                      {bengali ? 'ট্যাগলাইন' : 'Tagline'}
                    </label>
                    <input
                      id="software-tagline"
                      type="text"
                      value={branding.tagline}
                      maxLength={70}
                      placeholder="SMART BUSINESS MANAGEMENT"
                      disabled={!canManageBranding}
                      onChange={(event) =>
                        setBranding({ ...branding, tagline: event.target.value })
                      }
                    />
                  </div>

                  <div className="branding-field">
                    <label htmlFor="software-logo">
                      {bengali ? 'লোগো আপলোড' : 'Upload Logo'}
                    </label>
                    <input
                      id="software-logo"
                      type="file"
                      accept="image/*"
                      disabled={!canManageBranding}
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (!file) return

                        if (!file.type.startsWith('image/')) {
                          alert('Please select an image file.')
                          return
                        }

                        if (file.size > 1024 * 1024) {
                          alert('Please select an image smaller than 1 MB.')
                          event.target.value = ''
                          return
                        }

                        const reader = new FileReader()
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            setBranding((previous) => ({
                              ...previous,
                              logo: reader.result as string,
                            }))
                          }
                        }
                        reader.readAsDataURL(file)
                      }}
                    />
                    <small>Image format: PNG, JPG, SVG. Maximum size: 1 MB.</small>
                  </div>

                  {canManageBranding && branding.logo && (
                    <button
                      className="outline-button"
                      type="button"
                      onClick={() => setBranding({ ...branding, logo: null })}
                    >
                      {bengali ? 'লোগো সরান' : 'Remove Logo'}
                    </button>
                  )}
                </div>
                {canManageBranding && (
                <div className="branding-actions">
                  <button
                    className="primary-button"
                    type="button"
                    onClick={() => {
                      if (!branding.softwareName.trim()) {
                        alert('Software Name is required.')
                        return
                      }

                      localStorage.setItem(
                        'nokshighor-branding',
                        JSON.stringify(branding)
                      )
                      alert('Branding settings saved successfully.')
                    }}
                  >
                    Save Changes
                  </button>

                  <button
                    className="outline-button"
                    type="button"
                    onClick={() => {
                      setBranding(defaultBranding)
                      localStorage.removeItem('nokshighor-branding')
                    }}
                  >
                    Reset to Default
                  </button>
                </div>
                )}
              </div>
            </section>
          )}
          {activePage === 'Settings' && (
            <section className="panel branding-card business-settings-card">
              <div className="panel-header">
                <div>
                  <h2>{bengali ? 'দোকান ও ব্যবসার তথ্য' : 'Business Information'}</h2>
                  <p>
                    {bengali
                      ? (canEditBusinessInformation
                        ? 'আপনার দোকানের প্রয়োজনীয় তথ্য পরিচালনা করুন'
                        : 'আপনার দোকানের তথ্য দেখুন')
                      : (canEditBusinessInformation
                        ? 'Manage your shop details and invoice information'
                        : 'View your shop details and invoice information')}
                  </p>
                </div>
              </div>

              <div className="branding-fields">
                <div className="branding-field">
                  <label>Shop Name</label>
                  {canEditBusinessInformation ? (
                    <input
                      value={businessSettings.shopName}
                      onChange={(e) =>
                        setBusinessSettings({ ...businessSettings, shopName: e.target.value })
                      }
                      placeholder="NokshiGhor"
                    />
                  ) : (
                    <div className="business-info-value">{businessSettings.shopName || '-'}</div>
                  )}
                </div>

                <div className="branding-field">
                  <label>Business Type</label>
                  {canEditBusinessInformation ? (
                    <input
                      value={businessSettings.businessType}
                      onChange={(e) =>
                        setBusinessSettings({ ...businessSettings, businessType: e.target.value })
                      }
                      placeholder="Electrical & Interior"
                    />
                  ) : (
                    <div className="business-info-value">{businessSettings.businessType || '-'}</div>
                  )}
                </div>

                <div className="branding-field">
                  <label>Phone Number</label>
                  {canEditBusinessInformation ? (
                    <input
                      type="tel"
                      value={businessSettings.phone}
                      onChange={(e) =>
                        setBusinessSettings({ ...businessSettings, phone: e.target.value })
                      }
                      placeholder="Shop contact number"
                    />
                  ) : (
                    <div className="business-info-value">{businessSettings.phone || '-'}</div>
                  )}
                </div>

                <div className="branding-field">
                  <label>Email Address</label>
                  {canEditBusinessInformation ? (
                    <input
                      type="email"
                      value={businessSettings.email}
                      onChange={(e) =>
                        setBusinessSettings({ ...businessSettings, email: e.target.value })
                      }
                      placeholder="business@example.com"
                    />
                  ) : (
                    <div className="business-info-value">{businessSettings.email || '-'}</div>
                  )}
                </div>

                <div className="branding-field">
                  <label>Shop Address</label>
                  {canEditBusinessInformation ? (
                    <textarea
                      value={businessSettings.address}
                      onChange={(e) =>
                        setBusinessSettings({ ...businessSettings, address: e.target.value })
                      }
                      placeholder="Enter complete shop address"
                      rows={3}
                    />
                  ) : (
                    <div className="business-info-value business-info-address">{businessSettings.address || '-'}</div>
                  )}
                </div>

                <div className="branding-field">
                  <label>GSTIN</label>
                  {canEditBusinessInformation ? (
                    <input
                      value={businessSettings.gstin}
                      onChange={(e) =>
                        setBusinessSettings({ ...businessSettings, gstin: e.target.value.toUpperCase() })
                      }
                      placeholder="Enter GSTIN"
                      maxLength={15}
                    />
                  ) : (
                    <div className="business-info-value">{businessSettings.gstin || '-'}</div>
                  )}
                </div>

                <div className="branding-field">
                  <label>UPI ID</label>
                  {canEditBusinessInformation ? (
                    <input
                      value={businessSettings.upiId}
                      onChange={(e) =>
                        setBusinessSettings({ ...businessSettings, upiId: e.target.value })
                      }
                      placeholder="business@upi"
                      maxLength={100}
                      autoComplete="off"
                    />
                  ) : (
                    <div className="business-info-value">{businessSettings.upiId || '-'}</div>
                  )}
                </div>

                <div className="branding-field">
                  <label>Invoice Footer Message</label>
                  {canEditBusinessInformation ? (
                    <input
                      value={businessSettings.invoiceFooter}
                      onChange={(e) =>
                        setBusinessSettings({ ...businessSettings, invoiceFooter: e.target.value })
                      }
                      placeholder="Thank you for your business!"
                    />
                  ) : (
                    <div className="business-info-value">{businessSettings.invoiceFooter || '-'}</div>
                  )}
                </div>
              </div>
              
              {canEditBusinessInformation && (
              <div className="branding-actions">
                <button
                  className="primary-button"
                  onClick={() => {
                    localStorage.setItem(
                      'nokshighor-business-settings',
                      JSON.stringify(businessSettings)
                    )
                    alert('Business settings saved successfully!')
                  }}
                >
                  Save Changes
                </button>

                <button
                  className="outline-button"
                  onClick={() => {
                    if (window.confirm('Reset business settings to default?')) {
                      setBusinessSettings(defaultBusinessSettings)
                    }
                  }}
                >
                  Reset to Default
                </button>
              </div>
              )}
            </section>
          )}
          {activePage === 'Settings' && authenticatedBusiness && (
            <ExpiryStatusSettings
              key={authenticatedBusiness.id}
              businessId={authenticatedBusiness.id}
              bengali={bengali}
              canManage={canEditBusinessInformation}
            />
          )}
          <footer className="page-footer">
            <span>© {new Date().getFullYear()} {businessSettings.shopName}. All rights reserved.</span>
            <span>Smart {authenticatedBusiness.business_type_name || formatBusinessType(authenticatedBusiness.business_type)} Business Management System</span>
          </footer>
        </div>
      </main>
      {sidebarTooltip && collapsed && (
        <div
          className="sidebar-nav-tooltip"
          role="tooltip"
          style={{ top: sidebarTooltip.top, left: sidebarTooltip.left }}
        >
          {sidebarTooltip.label}
        </div>
      )}
      {collapsed && window.innerWidth > 760 && branchMenu &&
        createPortal(branchMenu, document.body)}
      {passwordDialogMode && (
        <PasswordSecurityModal
          mode={passwordDialogMode}
          email={authenticatedUser?.email || ''}
          onClose={() => setPasswordDialogMode(null)}
        />
      )}
    </div>
  )
}

export default App
