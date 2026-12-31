import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, RefreshCw, Pencil, CalendarDays, Calculator, Settings, FileText, Boxes, Layers3, Workflow, PackageCheck, X, Trash2, Building2, ChevronDown, Search, QrCode } from 'lucide-react'
import { taxApi, type TaxType, type TaxComponent, type TaxProfile, type TaxProfileVersion, type GlobalTaxProfileVersion, type BusinessTaxProfileVersionAssignment, type ProductTaxAssignment, type TaxMappingCategory, type TaxMappingRule, type TaxMappingRuleSet } from '../api/tax'
import { productsApi, type BusinessProduct } from '../api/products'
import './TaxManagementPages.css'

interface Props {
  bengali?: boolean
  businessId: string | null
  businessName: string | null
  canManage: boolean
  canManageProductAssignments: boolean
  showSeparateBusinessAssignments: boolean
}

interface VersionComponentDraft {
  tax_component_id: string
  component_code: string
  component_name: string
  tax_rate: number
}

interface QRCodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>
}

interface QRCodeDetectorConstructor {
  new(options: { formats: string[] }): QRCodeDetectorInstance
  getSupportedFormats(): Promise<string[]>
}

function getFreshProfileCode(profileCode: string, profiles: TaxProfile[]) {
  const existingCodes = new Set(profiles.map((profile) => profile.profile_code.toLowerCase()))
  const stem = `${profileCode}-FRESH`
  let suffix = 1
  let code: string
  do {
    const tail = `-${suffix}`
    code = `${stem.slice(0, 60 - tail.length)}${tail}`
    suffix += 1
  } while (existingCodes.has(code.toLowerCase()))
  return code
}

function dateTimeLocalToISOString(value: string, timeZone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!match) throw new Error('Choose a valid effective date and time.')
  const [, year, month, day, hour, minute] = match.map(Number)
  const target = Date.UTC(year, month - 1, day, hour, minute)
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  let timestamp = target
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(timestamp))
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]))
    const represented = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    )
    const difference = target - represented
    if (difference === 0) break
    timestamp += difference
  }
  const result = formatter.formatToParts(new Date(timestamp))
  const resultParts = Object.fromEntries(result
    .filter((part) => part.type !== 'literal')
    .map((part) => [part.type, Number(part.value)]))
  if (
    resultParts.year !== year
    || resultParts.month !== month
    || resultParts.day !== day
    || resultParts.hour !== hour
    || resultParts.minute !== minute
  ) {
    throw new Error(`That local time does not exist in ${timeZone}. Choose another time.`)
  }
  return new Date(timestamp).toISOString()
}

function localDateTimeMinimum() {
  const date = new Date(Date.now() + 60_000)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const pages = [
  { key: 'master', label: 'Tax Types & Components', short: 'Tax Master', icon: Boxes },
  { key: 'profiles', label: 'Tax Profiles', short: 'Profiles', icon: Layers3 },
  { key: 'versions', label: 'Profile Versions', short: 'Versions', icon: CalendarDays },
  { key: 'business-versions', label: 'Business Assignments', short: 'Assignments', icon: Building2 },
  { key: 'assignment', label: 'Product Tax Assignment', short: 'Assignment', icon: PackageCheck },
  { key: 'mapping', label: 'Automatic Tax Mapping', short: 'Mapping', icon: Workflow },
  { key: 'calculation', label: 'Tax Calculation', short: 'Calculation', icon: Calculator },
  { key: 'reports', label: 'Settings & Reports', short: 'Settings & Reports', icon: Settings },
]

function statusError(error: unknown) {
  if (typeof error === 'object' && error !== null && 'response' in error) {
    const response = (error as { response?: { data?: { detail?: string }; status?: number } }).response
    return response?.data?.detail || `Request failed (${response?.status ?? 'unknown status'})`
  }
  return error instanceof Error ? error.message : 'Unable to complete the tax action.'
}

function normalizeManufacturerQr(value: string) {
  const trimmedValue = value.trim()
  try {
    const url = new URL(trimmedValue)
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return `url:${url.host.toLocaleLowerCase()}${url.pathname === '/' ? '' : url.pathname}${url.search}${url.hash}`
    }
  } catch {
    return `raw:${trimmedValue}`
  }
  return `raw:${trimmedValue}`
}

export default function TaxManagementPages({ bengali = false, businessId, businessName, canManage, canManageProductAssignments, showSeparateBusinessAssignments }: Props) {
  const [page, setPage] = useState(canManage ? 'master' : canManageProductAssignments ? 'assignment' : 'business-versions')
  const [types, setTypes] = useState<TaxType[]>([])
  const [components, setComponents] = useState<TaxComponent[]>([])
  const [profiles, setProfiles] = useState<TaxProfile[]>([])
  const [profileVersions, setProfileVersions] = useState<TaxProfileVersion[]>([])
  const [settings, setSettings] = useState<Record<string, unknown>>({})
  const [audit, setAudit] = useState<unknown[]>([])
  const [schedules, setSchedules] = useState<unknown[]>([])
  const [salesReport, setSalesReport] = useState<Record<string, unknown> | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [messageTone, setMessageTone] = useState<'success' | 'disabled'>('success')

  const [typeCode, setTypeCode] = useState('')
  const [typeName, setTypeName] = useState('')
  const [componentCode, setComponentCode] = useState('')
  const [componentName, setComponentName] = useState('')
  const [componentJurisdiction, setComponentJurisdiction] = useState('')
  const [profileTaxTypeId, setProfileTaxTypeId] = useState('')
  const [profileCode, setProfileCode] = useState('')
  const [profileDescription, setProfileDescription] = useState('')
  const [profileTotalRate, setProfileTotalRate] = useState('')
  const [versionModalOpen, setVersionModalOpen] = useState(false)
  const [editingVersion, setEditingVersion] = useState<TaxProfileVersion | null>(null)
  const [versionProfileId, setVersionProfileId] = useState('')
  const [freshProfileCode, setFreshProfileCode] = useState('')
  const [versionFilterTaxTypeId, setVersionFilterTaxTypeId] = useState('')
  const [versionNumber, setVersionNumber] = useState('1')
  const [componentSearch, setComponentSearch] = useState('')
  const [componentRate, setComponentRate] = useState('')
  const [versionComponents, setVersionComponents] = useState<VersionComponentDraft[]>([])
  const [versionError, setVersionError] = useState('')
  const [globalProfileVersions, setGlobalProfileVersions] = useState<GlobalTaxProfileVersion[]>([])
  const [businessProfileVersionAssignments, setBusinessProfileVersionAssignments] = useState<BusinessTaxProfileVersionAssignment[]>([])
  const [selectedGlobalVersionKey, setSelectedGlobalVersionKey] = useState('')
  const [assignmentLoading, setAssignmentLoading] = useState(false)
  const [assignmentCatalogLoading, setAssignmentCatalogLoading] = useState(false)
  const [assignmentLoadedForBusinessId, setAssignmentLoadedForBusinessId] = useState('')
  const [globalVersionDropdownOpen, setGlobalVersionDropdownOpen] = useState(false)
  const globalVersionDropdownRef = useRef<HTMLDivElement>(null)
  const [assignmentProducts, setAssignmentProducts] = useState<BusinessProduct[]>([])
  const [productTaxAssignments, setProductTaxAssignments] = useState<ProductTaxAssignment[]>([])
  const [productAssignmentLoading, setProductAssignmentLoading] = useState(false)
  const [assigningProducts, setAssigningProducts] = useState(false)
  const [unassigningProductId, setUnassigningProductId] = useState('')
  const [productAssignmentMode, setProductAssignmentMode] = useState<'all' | 'selected'>('all')
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([])
  const [productSearch, setProductSearch] = useState('')
  const [productScannerOpen, setProductScannerOpen] = useState(false)
  const [productScannerError, setProductScannerError] = useState('')
  const productScannerVideoRef = useRef<HTMLVideoElement>(null)
  const productQrImageInputRef = useRef<HTMLInputElement>(null)
  const [productAssignmentVersionId, setProductAssignmentVersionId] = useState('')

  const [mappingRuleSets, setMappingRuleSets] = useState<TaxMappingRuleSet[]>([])
  const [mappingRules, setMappingRules] = useState<TaxMappingRule[]>([])
  const [mappingCategories, setMappingCategories] = useState<TaxMappingCategory[]>([])
  const [mappingProducts, setMappingProducts] = useState<BusinessProduct[]>([])
  const [mappingLoading, setMappingLoading] = useState(false)
  const [mappingSaving, setMappingSaving] = useState(false)
  const [removingMappingRuleId, setRemovingMappingRuleId] = useState('')
  const [mappingNow, setMappingNow] = useState(() => Date.now())
  const [mappingRuleSetCode, setMappingRuleSetCode] = useState('')
  const [selectedMappingRuleSetId, setSelectedMappingRuleSetId] = useState('')
  const [mappingMatchScope, setMappingMatchScope] = useState<TaxMappingRule['match_scope']>('product')
  const [mappingRuleVersionId, setMappingRuleVersionId] = useState('')
  const [mappingRuleProductIds, setMappingRuleProductIds] = useState<string[]>([])
  const [mappingProductSearch, setMappingProductSearch] = useState('')
  const [mappingRuleHsn, setMappingRuleHsn] = useState('')
  const [mappingRuleCategoryId, setMappingRuleCategoryId] = useState('')
  const [mappingEffectiveAt, setMappingEffectiveAt] = useState('')
  const assignmentTargetBusinessId = businessId ?? ''

  const applyProductQrCode = useCallback(async (scannedValue: string, reportNoMatch = true) => {
    const trimmedValue = scannedValue.trim()
    const normalizedValue = trimmedValue.toLocaleLowerCase()
    const normalizedManufacturerValue = normalizeManufacturerQr(trimmedValue)
    setProductScannerError('')

    let products: BusinessProduct[]
    try {
      const productResponse = await productsApi.getProducts(assignmentTargetBusinessId)
      products = productResponse.products
      setAssignmentProducts(products)
    } catch (caught) {
      setProductScannerError(statusError(caught))
      return
    }

    const matchedProduct = products.find((product) => (
      product.sku.trim().toLocaleLowerCase() === normalizedValue
      || product.barcode?.trim().toLocaleLowerCase() === normalizedValue
      || (product.manufacturer_qr !== null
        && normalizeManufacturerQr(product.manufacturer_qr) === normalizedManufacturerValue)
    ))
    if (matchedProduct) {
      const matchedSku = matchedProduct.sku.trim().toLocaleLowerCase() === normalizedValue
      const matchedBarcode = matchedProduct.barcode?.trim().toLocaleLowerCase() === normalizedValue
      setProductSearch(matchedSku || matchedBarcode ? trimmedValue : matchedProduct.sku)
      setSelectedProductIds((current) => (
        current.includes(matchedProduct.id) ? current : [...current, matchedProduct.id]
      ))
      setProductScannerError('')
    } else {
      setProductSearch(trimmedValue)
      if (reportNoMatch) setProductScannerError('No product matched this QR code.')
    }
  }, [assignmentTargetBusinessId])

  const scanProductQrImage = useCallback(async (file: File) => {
    const imageUrl = URL.createObjectURL(file)
    try {
      const image = new Image()
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('The selected image could not be opened.'))
        image.src = imageUrl
      })

      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('Unable to read the selected image.')
      context.drawImage(image, 0, 0)
      const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
      const { default: decodeQr } = await import('jsqr')
      const result = decodeQr(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      })
      const scannedValue = result?.data.trim()
      if (!scannedValue) {
        setProductScannerError('No QR code was found in that image. Try again with a clearer image.')
        return
      }
      await applyProductQrCode(scannedValue)
    } catch (caught) {
      setProductScannerError(
        caught instanceof Error ? caught.message : 'Unable to read the selected QR image.',
      )
    } finally {
      URL.revokeObjectURL(imageUrl)
    }
  }, [applyProductQrCode])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const results = await Promise.allSettled([
      taxApi.listTypes(businessId),
      taxApi.listComponents(businessId),
      taxApi.listProfiles(businessId),
      taxApi.getSettings(businessId),
      taxApi.getAudit(businessId),
      taxApi.listSchedules(businessId),
      taxApi.getSalesReport(businessId),
      taxApi.listProfileVersions(businessId),
    ])

    if (results[0].status === 'fulfilled') setTypes(results[0].value)
    if (results[1].status === 'fulfilled') setComponents(results[1].value)
    if (results[2].status === 'fulfilled') setProfiles(results[2].value)
    if (results[3].status === 'fulfilled') {
      setSettings({
        ...results[3].value.data,
        input_tax_recoverable: results[3].value.data.input_tax_recoverable === true,
        show_selling_price_with_tax: results[3].value.data.show_selling_price_with_tax === true,
      })
    }
    if (results[4].status === 'fulfilled') setAudit(results[4].value.data.items)
    if (results[5].status === 'fulfilled') setSchedules(results[5].value.data.items)
    if (results[6].status === 'fulfilled') setSalesReport(results[6].value.data as Record<string, unknown>)
    if (results[7].status === 'fulfilled') setProfileVersions(results[7].value)

    const firstError = results.find((result) => result.status === 'rejected')
    if (firstError?.status === 'rejected') setError(statusError(firstError.reason))
    setLoading(false)
  }, [businessId])

  const refreshBusinessAssignments = async () => {
    if (!businessId) return
    setError('')
    setAssignmentLoading(true)
    try {
      const assignments = await taxApi.listBusinessProfileVersionAssignments(businessId)
      setBusinessProfileVersionAssignments(assignments)
      setAssignmentLoadedForBusinessId(businessId)
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setAssignmentLoading(false)
    }
  }

  useEffect(() => {
    if (!error) return
    const timeout = window.setTimeout(() => setError(''), 3000)
    return () => window.clearTimeout(timeout)
  }, [error])

  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(() => setMessage(''), 3000)
    return () => window.clearTimeout(timeout)
  }, [message])

  useEffect(() => {
    if (!versionError) return
    const timeout = window.setTimeout(() => setVersionError(''), 3000)
    return () => window.clearTimeout(timeout)
  }, [versionError])

  useEffect(() => {
    if (!globalVersionDropdownOpen) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node
        && !globalVersionDropdownRef.current?.contains(event.target)
      ) {
        setGlobalVersionDropdownOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [globalVersionDropdownOpen])

  useEffect(() => {
    if (!productScannerOpen) return

    let cancelled = false
    let animationFrameId: number | null = null
    let stream: MediaStream | null = null

    const stopStream = () => {
      stream?.getTracks().forEach((track) => track.stop())
      if (productScannerVideoRef.current) {
        productScannerVideoRef.current.srcObject = null
      }
    }

    const startScanner = async () => {
      await Promise.resolve()
      if (cancelled) return

      if (!navigator.mediaDevices?.getUserMedia) {
        setProductScannerError('Live camera access is unavailable. Use the Scan QR button to take or choose a QR image.')
        setProductScannerOpen(false)
        return
      }

      try {
        const Detector = (window as Window & { BarcodeDetector?: QRCodeDetectorConstructor }).BarcodeDetector
        let detector: QRCodeDetectorInstance | null = null
        if (Detector) {
          try {
            const supportedFormats = await Detector.getSupportedFormats()
            if (supportedFormats.includes('qr_code')) detector = new Detector({ formats: ['qr_code'] })
          } catch {
            detector = null
          }
        }
        const decodeQr = detector ? null : (await import('jsqr')).default

        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        })
        if (cancelled) {
          stopStream()
          return
        }

        const video = productScannerVideoRef.current
        if (!video) throw new Error('QR scanner camera view is unavailable.')

        video.srcObject = stream
        await video.play()
        if (cancelled) return

        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) throw new Error('QR scanner image processing is unavailable.')
        let lastScanAt = 0
        const scanFrame = async () => {
          if (cancelled) return

          const now = performance.now()
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && now - lastScanAt >= 120) {
            lastScanAt = now
            try {
              let scannedValue: string | undefined
              if (detector) {
                const results = await detector.detect(video)
                scannedValue = results.find((result) => result.rawValue.trim())?.rawValue.trim()
              } else {
                canvas.width = video.videoWidth
                canvas.height = video.videoHeight
                context.drawImage(video, 0, 0, canvas.width, canvas.height)
                const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
                scannedValue = decodeQr?.(imageData.data, imageData.width, imageData.height, {
                  inversionAttempts: 'attemptBoth',
                })?.data.trim()
              }
              if (cancelled) return
              if (scannedValue) {
                await applyProductQrCode(scannedValue)
                setProductScannerOpen(false)
                return
              }
            } catch {
              if (cancelled) return
              setProductScannerError('Unable to read the QR code. Close the scanner and try again.')
              setProductScannerOpen(false)
              return
            }
          }

          if (!cancelled) {
            animationFrameId = window.requestAnimationFrame(() => void scanFrame())
          }
        }

        animationFrameId = window.requestAnimationFrame(() => void scanFrame())
      } catch (caught) {
        if (cancelled) return
        setProductScannerError(
          caught instanceof DOMException && ['NotAllowedError', 'PermissionDeniedError'].includes(caught.name)
            ? 'Camera permission was denied. Allow camera access and try again.'
            : 'Unable to start the QR scanner. Check camera access and try again.',
        )
        setProductScannerOpen(false)
      }
    }

    void startScanner()
    return () => {
      cancelled = true
      if (animationFrameId !== null) window.cancelAnimationFrame(animationFrameId)
      stopStream()
    }
  }, [applyProductQrCode, productScannerOpen])

  useEffect(() => {
    if (canManage) void load()
  }, [canManage, load])

  useEffect(() => {
    if (!['business-versions', 'assignment'].includes(page) || !canManage) return

    let active = true
    setAssignmentCatalogLoading(true)
    taxApi.listGlobalProfileVersions()
      .then((versions) => {
        if (!active) return
        setGlobalProfileVersions(versions)
      })
      .catch((caught) => {
        if (active) setError(statusError(caught))
      })
      .finally(() => {
        if (active) setAssignmentCatalogLoading(false)
      })

    return () => { active = false }
  }, [page, canManage])

  useEffect(() => {
    if (!['business-versions', 'assignment'].includes(page)) return
    const targetBusinessId = assignmentTargetBusinessId
    setBusinessProfileVersionAssignments([])
    setAssignmentLoadedForBusinessId('')
    setSelectedGlobalVersionKey('')
    if (!targetBusinessId) {
      setAssignmentLoading(false)
      return
    }

    let active = true
    setAssignmentLoading(true)
    taxApi.listBusinessProfileVersionAssignments(targetBusinessId)
      .then((assignments) => {
        if (active) {
          setBusinessProfileVersionAssignments(assignments)
          setAssignmentLoadedForBusinessId(targetBusinessId)
        }
      })
      .catch((caught) => {
        if (active) setError(statusError(caught))
      })
      .finally(() => {
        if (active) setAssignmentLoading(false)
      })

    return () => { active = false }
  }, [page, assignmentTargetBusinessId])

  const productAssignmentBusinessId = assignmentTargetBusinessId
  const productAssignmentAssignmentsLoading = assignmentLoading
    || assignmentLoadedForBusinessId !== productAssignmentBusinessId

  useEffect(() => {
    if (page !== 'assignment' || !canManageProductAssignments || !productAssignmentBusinessId) {
      return
    }

    let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      setProductAssignmentLoading(true)
      try {
        const [productResponse, taxAssignments] = await Promise.all([
          productsApi.getProducts(productAssignmentBusinessId),
          taxApi.listProductTaxAssignments(productAssignmentBusinessId),
        ])
        if (!active) return
        setAssignmentProducts(productResponse.products)
        setProductTaxAssignments(taxAssignments)
        setSelectedProductIds([])
      } catch (caught) {
        if (active) setError(statusError(caught))
      } finally {
        if (active) setProductAssignmentLoading(false)
      }
    })

    return () => { active = false }
  }, [page, canManageProductAssignments, productAssignmentBusinessId])

  const runAction = async (action: () => Promise<unknown>, success: string, tone: 'success' | 'disabled' = 'success'): Promise<boolean> => {
    if (!canManage) return false
    setError('')
    setMessage('')
    try {
      await action()
      setMessage(success)
      setMessageTone(tone)
      await load()
      return true
    } catch (caught) {
      setError(statusError(caught))
      return false
    }
  }

  const toggleType = (item: TaxType) => runAction(
    () => taxApi.updateType(businessId, item.id, { ...item, is_active: !item.is_active }),
    `${item.tax_code} is now ${item.is_active ? 'inactive' : 'active'}`,
    item.is_active ? 'disabled' : 'success',
  )

  const toggleComponent = (item: TaxComponent) => runAction(
    () => taxApi.setComponentStatus(businessId, item.id, !item.is_active),
    `${item.component_code} is now ${item.is_active ? 'inactive' : 'active'}`,
    item.is_active ? 'disabled' : 'success',
  )

  const toggleProfile = (item: TaxProfile) => runAction(
    () => taxApi.updateProfile(businessId, item.id, { ...item, is_active: !item.is_active }),
    `${item.profile_code} is now ${item.is_active ? 'inactive' : 'active'}`,
    item.is_active ? 'disabled' : 'success',
  )

  const toggleProfileVersion = (item: TaxProfileVersion) => runAction(
    () => taxApi.setProfileVersionStatus(businessId, item.id, item.version_status !== 'active'),
    `Version ${item.version_number} is now ${item.version_status === 'active' ? 'inactive' : 'active'}`,
    item.version_status === 'active' ? 'disabled' : 'success',
  )

  const refreshBusinessProfileVersionAssignments = async (targetBusinessId: string) => {
    const assignments = await taxApi.listBusinessProfileVersionAssignments(targetBusinessId)
    setBusinessProfileVersionAssignments(assignments)
    setAssignmentLoadedForBusinessId(targetBusinessId)
  }

  const addBusinessProfileVersionAssignment = async () => {
    if (
      !canManage
      || !assignmentTargetBusinessId
      || assignmentLoadedForBusinessId !== assignmentTargetBusinessId
      || !selectedGlobalProfileVersion
    ) return
    setError('')
    setMessage('')
    setAssignmentLoading(true)
    try {
      await taxApi.createBusinessProfileVersionAssignment(assignmentTargetBusinessId, {
        source_business_id: selectedGlobalProfileVersion.source_business_id,
        tax_profile_version_id: selectedGlobalProfileVersion.id,
      })
      setSelectedGlobalVersionKey('')
      setMessage(`${selectedGlobalProfileVersion.profile_code} v${selectedGlobalProfileVersion.version_number} assigned`)
      setMessageTone('success')
      await refreshBusinessProfileVersionAssignments(assignmentTargetBusinessId)
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setAssignmentLoading(false)
    }
  }

  const toggleBusinessProfileVersionAssignment = async (
    assignment: BusinessTaxProfileVersionAssignment,
  ) => {
    if (!canManage || !assignmentTargetBusinessId) return
    setError('')
    setMessage('')
    setAssignmentLoading(true)
    try {
      await taxApi.setBusinessProfileVersionAssignmentStatus(
        assignmentTargetBusinessId,
        assignment.id,
        !assignment.is_active,
      )
      setMessage(`${assignment.profile_code} v${assignment.version_number} assignment is now ${assignment.is_active ? 'inactive' : 'active'}`)
      setMessageTone(assignment.is_active ? 'disabled' : 'success')
      await refreshBusinessProfileVersionAssignments(assignmentTargetBusinessId)
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setAssignmentLoading(false)
    }
  }

  const createType = () => runAction(
    () => taxApi.createType(businessId, { tax_code: typeCode.trim(), tax_name: typeName.trim() }),
    'Tax type created',
  ).finally(() => { setTypeCode(''); setTypeName('') })

  const createComponent = () => runAction(
    () => taxApi.createComponent(businessId, { component_code: componentCode.trim(), component_name: componentName.trim(), jurisdiction_level: componentJurisdiction.trim(), calculation_type: 'percentage', fixed_amount: 0, display_order: components.length + 1 }),
    'Tax component created',
  ).finally(() => { setComponentCode(''); setComponentName(''); setComponentJurisdiction('') })

  const createProfile = async () => {
    const created = await runAction(
      () => taxApi.createProfile(businessId, {
        tax_type_id: profileTaxTypeId,
        profile_code: profileCode.trim(),
        description: profileDescription.trim() || null,
        total_rate: Number(profileTotalRate),
      }),
      'Tax profile created',
    )
    if (created) {
      setProfileTaxTypeId('')
      setProfileCode('')
      setProfileDescription('')
      setProfileTotalRate('')
    }
  }

  const openVersionModal = () => {
    setEditingVersion(null)
    setVersionProfileId('')
    setFreshProfileCode('')
    setVersionNumber('1')
    setComponentSearch('')
    setComponentRate('')
    setVersionComponents([])
    setVersionError('')
    setVersionModalOpen(true)
  }

  const editProfileVersion = (item: TaxProfileVersion) => {
    const nextVersion = Math.max(
      ...profileVersions
        .filter((version) => version.tax_profile_id === item.tax_profile_id)
        .map((version) => version.version_number),
      0,
    ) + 1
    setEditingVersion(item)
    setVersionProfileId(item.tax_profile_id)
    setVersionNumber(String(nextVersion))
    setComponentSearch('')
    setComponentRate('')
    setVersionComponents(item.components.map((component) => ({
      tax_component_id: component.tax_component_id,
      component_code: component.component_code_snapshot,
      component_name: component.component_name_snapshot,
      tax_rate: Number(component.tax_rate),
    })))
    setVersionError('')
    setVersionModalOpen(true)
  }

  const addVersionComponent = () => {
    const component = components.find((item) => item.is_active
      && `${item.component_code} — ${item.component_name}` === componentSearch)
    const rate = Number(componentRate)
    if (!component) {
      setVersionError('Choose an active tax component from the suggestions.')
      return
    }
    if (versionComponents.some((item) => item.tax_component_id === component.id)) {
      setVersionError('This tax component has already been added.')
      return
    }
    if (!componentRate.trim() || !Number.isFinite(rate) || rate < 0 || rate > 100 || !/^(?:\d+(?:\.\d{0,4})?|\.\d{1,4})$/.test(componentRate.trim())) {
      setVersionError('Enter a tax rate between 0 and 100 with up to 4 decimal places.')
      return
    }
    const profile = profiles.find((item) => item.id === versionProfileId)
    const nextTotal = Number((versionComponents.reduce((sum, item) => sum + item.tax_rate, rate)).toFixed(4))
    if (profile && nextTotal > Number(profile.total_rate)) {
      setVersionError(`The component total (${nextTotal}%) cannot exceed the profile total (${profile.total_rate}%).`)
      return
    }

    setVersionComponents((current) => [...current, {
      tax_component_id: component.id,
      component_code: component.component_code,
      component_name: component.component_name,
      tax_rate: rate,
    }])
    setComponentSearch('')
    setComponentRate('')
    setVersionError('')
  }

  const createVersion = async () => {
    const profile = profiles.find((item) => item.id === versionProfileId)
    if (!profile || !profile.tax_type_id) {
      setVersionError('Choose an active tax profile with a tax type.')
      return
    }
    if (versionComponents.length === 0) {
      setVersionError('Add at least one active tax component.')
      return
    }
    const componentTotal = Number(versionComponents.reduce((sum, item) => sum + item.tax_rate, 0).toFixed(4))
    const profileTotal = Number(Number(profile.total_rate).toFixed(4))
    if (componentTotal !== profileTotal) {
      setVersionError(`Component rates must total exactly ${profileTotal}%. Current total: ${componentTotal}%.`)
      return
    }
    const duplicateDetails = profileVersions.some((item) =>
      item.tax_profile_id === profile.id
      && item.components.length === versionComponents.length
      && versionComponents.every((component, index) => {
        const existing = item.components[index]
        return existing?.tax_component_id === component.tax_component_id
          && Number(existing.tax_rate) === component.tax_rate
          && existing.calculation_order === index + 1
      }))
    if (duplicateDetails) {
      setVersionError('A profile version with the same components and rates already exists.')
      return
    }
    const inactiveComponent = versionComponents.find((item) =>
      !components.some((component) => component.id === item.tax_component_id && component.is_active))
    if (inactiveComponent) {
      setVersionError(`Remove inactive component ${inactiveComponent.component_code} and choose an active component instead.`)
      return
    }
    const version = Number(versionNumber)
    if (!Number.isInteger(version) || version < 1) {
      setVersionError('Enter a valid version number.')
      return
    }

    setVersionError('')
    setError('')
    setMessage('')
    try {
      await taxApi.createProfileVersion(businessId, profile.id, {
        version_number: version,
        inherit_previous_status: Boolean(editingVersion),
        fresh_profile_code: editingVersion ? null : freshProfileCode,
        tax_type_id: profile.tax_type_id,
        components: versionComponents.map((item, index) => ({
          tax_component_id: item.tax_component_id,
          tax_rate: item.tax_rate,
          calculation_order: index + 1,
        })),
      })
      setMessage(editingVersion
        ? 'Tax profile version created'
        : `Created ${freshProfileCode} as a new profile at version 1`)
      setMessageTone('success')
      setVersionModalOpen(false)
      await load()
    } catch (caught) {
      setVersionError(statusError(caught))
    }
  }

  const refreshTaxMappingData = useCallback(async () => {
    if (!businessId) return
    setMappingLoading(true)
    setError('')
    try {
      const [mappingResponse, categoryResponse, productResponse, assignments] = await Promise.all([
        taxApi.listTaxMappingData(businessId),
        taxApi.listTaxMappingCategories(businessId),
        productsApi.getProducts(businessId),
        taxApi.listBusinessProfileVersionAssignments(businessId),
      ])
      setMappingRuleSets(mappingResponse.data.rule_sets)
      setSelectedMappingRuleSetId((selectedId) => (
        mappingResponse.data.rule_sets.some(
          (ruleSet) => ruleSet.id === selectedId && ruleSet.rule_set_status === 'draft',
        )
          ? selectedId
          : ''
      ))
      setMappingRules(mappingResponse.data.rules)
      setMappingCategories(categoryResponse.data.items)
      setMappingProducts(productResponse.products)
      setBusinessProfileVersionAssignments(assignments)
      setAssignmentLoadedForBusinessId(businessId)
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setMappingLoading(false)
    }
  }, [businessId])

  const createMappingRuleSet = async () => {
    if (!businessId || !mappingRuleSetCode.trim()) return
    const normalizedCode = mappingRuleSetCode.trim().toUpperCase()
    const nextVersion = Math.max(
      ...mappingRuleSets
        .filter((ruleSet) => ruleSet.rule_set_code.toUpperCase() === normalizedCode)
        .map((ruleSet) => ruleSet.version_number),
      0,
    ) + 1
    setMappingSaving(true)
    setError('')
    try {
      const response = await taxApi.createTaxMappingRuleSet(businessId, {
        rule_set_code: normalizedCode,
        version_number: nextVersion,
        manual_override_allowed: false,
        conflict_policy: 'highest_priority',
      })
      setSelectedMappingRuleSetId(response.data.rule_set_id)
      setMappingRuleSetCode('')
      setMessage(`Draft mapping set ${normalizedCode} v${nextVersion} created.`)
      setMessageTone('success')
      await refreshTaxMappingData()
      setSelectedMappingRuleSetId(response.data.rule_set_id)
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setMappingSaving(false)
    }
  }

  const addTaxMappingRule = async () => {
    if (!businessId || !selectedMappingRuleSetId || !mappingRuleVersionId) return
    if (mappingMatchScope === 'product' && mappingRuleProductIds.length === 0) return
    if (mappingMatchScope === 'hsn_sac' && !mappingRuleHsn.trim()) return
    if ((mappingMatchScope === 'category' || mappingMatchScope === 'subcategory')
      && !mappingRuleCategoryId) return

    const productIds = mappingMatchScope === 'business_default'
      ? mappingProducts
        .filter((product) => !mappedProductIds.has(product.id))
        .map((product) => product.id)
      : mappingRuleProductIds
    if (mappingMatchScope === 'business_default' && productIds.length === 0) {
      setError('')
      setMessage('All current products already have a product rule in this draft.')
      setMessageTone('success')
      return
    }

    setMappingSaving(true)
    setError('')
    try {
      if (mappingMatchScope === 'product' || mappingMatchScope === 'business_default') {
        await taxApi.createTaxMappingProductRules(businessId, {
          rule_set_id: selectedMappingRuleSetId,
          tax_profile_version_id: mappingRuleVersionId,
          product_ids: productIds,
        })
        setMessage(`${productIds.length} product rule${productIds.length === 1 ? '' : 's'} added to the draft.`)
      } else {
        await taxApi.createTaxMappingRule(businessId, {
          rule_set_id: selectedMappingRuleSetId,
          tax_profile_version_id: mappingRuleVersionId,
          match_scope: mappingMatchScope,
          hsn_sac_code: mappingMatchScope === 'hsn_sac' ? mappingRuleHsn.trim() : undefined,
          category_id: mappingMatchScope === 'category' || mappingMatchScope === 'subcategory'
            ? mappingRuleCategoryId
            : undefined,
        })
        setMessage('Mapping rule added to the draft.')
      }
      setMappingRuleProductIds([])
      setMappingProductSearch('')
      setMappingRuleHsn('')
      setMappingRuleCategoryId('')
      setMessageTone('success')
      await refreshTaxMappingData()
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setMappingSaving(false)
    }
  }

  const removeTaxMappingRule = async (rule: TaxMappingRule) => {
    if (!businessId || !selectedMappingRuleSet) return
    const target = rule.match_scope === 'product'
      ? `${rule.product_name || 'Product'} · ${rule.product_sku || ''}`
      : rule.match_scope === 'hsn_sac'
        ? `HSN/SAC ${rule.hsn_sac_code}`
        : rule.match_scope === 'category' || rule.match_scope === 'subcategory'
          ? `${rule.match_scope} ${mappingCategoryLabel(rule.category_id || '')}`
          : 'All products'
    if (!window.confirm(
      `Remove the ${target} rule from ${selectedMappingRuleSet.rule_set_code} v${selectedMappingRuleSet.version_number}?`,
    )) return

    setMappingSaving(true)
    setRemovingMappingRuleId(rule.id)
    setError('')
    setMessage('')
    try {
      await taxApi.removeTaxMappingRule(businessId, rule.id)
      setMappingRuleProductIds([])
      setMessage('Mapping rule removed from the draft.')
      setMessageTone('success')
      await refreshTaxMappingData()
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setMappingSaving(false)
      setRemovingMappingRuleId('')
    }
  }

  const scheduleMappingRuleSet = async () => {
    if (!businessId || !selectedMappingRuleSet || !mappingEffectiveAt) return
    setMappingSaving(true)
    setError('')
    try {
      const effectiveAt = dateTimeLocalToISOString(
        mappingEffectiveAt,
        String(settings.timezone_name || 'Asia/Kolkata'),
      )
      await taxApi.scheduleTaxMappingRuleSet(
        businessId,
        selectedMappingRuleSet.id,
        effectiveAt,
      )
      setMessage(`${selectedMappingRuleSet.rule_set_code} v${selectedMappingRuleSet.version_number} scheduled.`)
      setMessageTone('success')
      setMappingEffectiveAt('')
      await Promise.all([refreshTaxMappingData(), load()])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : statusError(caught))
    } finally {
      setMappingSaving(false)
    }
  }

  const cancelMappingRuleSetSchedule = async (ruleSet: TaxMappingRuleSet) => {
    if (!businessId || !ruleSet.schedule_id) return
    if (!window.confirm(`Cancel ${ruleSet.rule_set_code} v${ruleSet.version_number}? The previous mapping will remain in effect.`)) return
    setMappingSaving(true)
    setError('')
    try {
      await taxApi.cancelTaxMappingSchedule(businessId, ruleSet.schedule_id)
      setMessage('Scheduled mapping change cancelled.')
      setMessageTone('success')
      await Promise.all([refreshTaxMappingData(), load()])
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setMappingSaving(false)
    }
  }

  useEffect(() => {
    if (page === 'mapping') void refreshTaxMappingData()
  }, [page, refreshTaxMappingData])

  useEffect(() => {
    if (page !== 'mapping') return

    const nextEffectiveAt = mappingRuleSets
      .filter((ruleSet) => ruleSet.schedule_status === 'pending')
      .map((ruleSet) => ruleSet.effective_from ? Date.parse(ruleSet.effective_from) : NaN)
      .filter((effectiveAt) => Number.isFinite(effectiveAt) && effectiveAt > mappingNow)
      .sort((left, right) => left - right)[0]
    if (!nextEffectiveAt) return

    const delay = Math.max(0, nextEffectiveAt - Date.now())
    const timer = window.setTimeout(() => setMappingNow(Date.now()), Math.min(delay, 2_147_000_000))
    return () => window.clearTimeout(timer)
  }, [page, mappingRuleSets, mappingNow])

  const saveSettings = () => runAction(
    () => taxApi.saveSettings(businessId, settings),
    'Business tax settings updated',
  )

  const selectedMappingRuleSet = mappingRuleSets.find(
    (ruleSet) => ruleSet.id === selectedMappingRuleSetId,
  )
  const selectedMappingRules = mappingRules.filter(
    (rule) => rule.rule_set_id === selectedMappingRuleSetId && rule.is_active,
  )
  const availableMappingCategories = mappingCategories.filter((category) => (
    mappingMatchScope === 'category'
      ? category.parent_id === null
      : mappingMatchScope === 'subcategory'
        ? category.parent_id !== null
        : true
  ))
  const mappedProductIds = new Set(
    selectedMappingRules
      .filter((rule) => rule.match_scope === 'product')
      .map((rule) => rule.product_id)
      .filter((productId): productId is string => productId !== null),
  )
  const normalizedMappingProductSearch = mappingProductSearch.trim().toLocaleLowerCase()
  const filteredMappingProducts = mappingProducts.filter((product) =>
    !mappedProductIds.has(product.id)
    && `${product.product_name} ${product.sku} ${product.barcode ?? ''} ${product.manufacturer_qr ?? ''}`
      .toLocaleLowerCase()
      .includes(normalizedMappingProductSearch))
  const mappingCategoryLabel = (categoryId: string) => {
    const category = mappingCategories.find((item) => item.id === categoryId)
    if (!category) return 'Category unavailable'
    if (!category.parent_id) return category.category_name
    const parent = mappingCategories.find((item) => item.id === category.parent_id)
    return parent ? `${parent.category_name} / ${category.category_name}` : category.category_name
  }
  const mappingVersionOptions = new Map<string, {
    id: string
    sourceBusinessId: string
    profileCode: string
    profileName: string
    versionNumber: number
    versionStatus: string
    totalRate: number
  }>()
  profileVersions
    .filter((version) => ['active', 'draft', 'scheduled'].includes(version.version_status))
    .forEach((version) => {
      const profile = profiles.find((item) => item.id === version.tax_profile_id)
      if (!profile || !businessId) return
      mappingVersionOptions.set(version.id, {
        id: version.id,
        sourceBusinessId: businessId,
        profileCode: profile.profile_code,
        profileName: profile.profile_name,
        versionNumber: version.version_number,
        versionStatus: version.version_status,
        totalRate: profile.total_rate,
      })
    })
  businessProfileVersionAssignments
    .filter((assignment) => assignment.is_active
      && ['active', 'scheduled'].includes(assignment.version_status))
    .forEach((assignment) => {
      mappingVersionOptions.set(assignment.tax_profile_version_id, {
        id: assignment.tax_profile_version_id,
        sourceBusinessId: assignment.source_business_id,
        profileCode: assignment.profile_code,
        profileName: assignment.profile_name,
        versionNumber: assignment.version_number,
        versionStatus: assignment.version_status,
        totalRate: assignment.total_rate,
      })
    })
  const sortedMappingVersionOptions = Array.from(mappingVersionOptions.values())
    .sort((left, right) => left.profileCode.localeCompare(right.profileCode)
      || right.versionNumber - left.versionNumber)

  const profileVersionGroups = Array.from(new Set(profileVersions.map((item) => item.tax_profile_id)))
    .map((profileId) => {
      const versions = profileVersions
        .filter((item) => item.tax_profile_id === profileId)
        .sort((left, right) => right.version_number - left.version_number)
      return {
        profile: profiles.find((item) => item.id === profileId),
        latest: versions[0],
        older: versions.slice(1),
      }
    })
    .filter((group) => group.latest)
    .sort((left, right) => {
      if (!left.profile) return right.profile ? 1 : 0
      if (!right.profile) return -1
      return left.profile.profile_code.localeCompare(right.profile.profile_code, undefined, { sensitivity: 'base' })
    })

  const filteredProfileVersionGroups = profileVersionGroups.filter(({ profile }) =>
    !versionFilterTaxTypeId || profile?.tax_type_id === versionFilterTaxTypeId)

  const assignedVersionKeys = new Set(
    businessProfileVersionAssignments.map((assignment) =>
      `${assignment.source_business_id}:${assignment.tax_profile_version_id}`),
  )
  const availableGlobalProfileVersions = globalProfileVersions.filter((version) =>
    version.version_status === 'active'
    && !assignedVersionKeys.has(`${version.source_business_id}:${version.id}`))
  const selectedGlobalProfileVersion = availableGlobalProfileVersions.find((version) =>
    `${version.source_business_id}:${version.id}` === selectedGlobalVersionKey)
  const globalVersionDropdownDisabled = assignmentCatalogLoading
    || assignmentLoading
    || !assignmentTargetBusinessId
    || assignmentLoadedForBusinessId !== assignmentTargetBusinessId
    || availableGlobalProfileVersions.length === 0
  const displayedBusinessProfileVersionAssignments = showSeparateBusinessAssignments
    ? [...businessProfileVersionAssignments].sort((left, right) => {
      const activeFirst = (active: boolean) => active ? 0 : 1
      return activeFirst(left.version_status === 'active') - activeFirst(right.version_status === 'active')
        || activeFirst(left.is_active) - activeFirst(right.is_active)
    })
    : businessProfileVersionAssignments
  const activeBusinessProfileVersionAssignments = displayedBusinessProfileVersionAssignments.filter(
    (assignment) => assignment.version_status === 'active' && assignment.is_active,
  )
  const inactiveBusinessProfileVersionAssignments = displayedBusinessProfileVersionAssignments.filter(
    (assignment) => assignment.version_status !== 'active' || !assignment.is_active,
  )
  const activeAssignedTaxVersions = businessProfileVersionAssignments.filter((assignment) =>
    assignment.is_active && assignment.version_status === 'active')
  const selectedSellingTaxVersion = activeAssignedTaxVersions.find(
    (assignment) => assignment.tax_profile_version_id === productAssignmentVersionId,
  )
  const normalizedProductSearch = productSearch.trim().toLocaleLowerCase()
  const filteredAssignmentProducts = assignmentProducts.filter((product) =>
    `${product.product_name} ${product.sku} ${product.barcode ?? ''} ${product.manufacturer_qr ?? ''}`
      .toLocaleLowerCase()
      .includes(normalizedProductSearch))
  const selectedProductCount = productAssignmentMode === 'all'
    ? assignmentProducts.length
    : selectedProductIds.length

  const refreshProductAssignments = useCallback(async () => {
    if (!productAssignmentBusinessId) return
    setProductAssignmentLoading(true)
    setError('')
    try {
      const [productResponse, taxAssignments] = await Promise.all([
        productsApi.getProducts(productAssignmentBusinessId),
        taxApi.listProductTaxAssignments(productAssignmentBusinessId),
      ])
      setAssignmentProducts(productResponse.products)
      setProductTaxAssignments(taxAssignments)
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setProductAssignmentLoading(false)
    }
  }, [productAssignmentBusinessId])

  useEffect(() => {
    if (page !== 'assignment' || !productAssignmentBusinessId || productTaxAssignments.length === 0) return

    const nextEffectiveAt = productTaxAssignments
      .map((assignment) => assignment.next_mapping_effective_at)
      .find((effectiveAt): effectiveAt is string => Boolean(effectiveAt))
    if (!nextEffectiveAt) return

    const delay = Math.max(0, new Date(nextEffectiveAt).getTime() - Date.now())
    const timer = window.setTimeout(() => {
      void refreshProductAssignments()
    }, Math.min(delay, 2_147_000_000))

    return () => window.clearTimeout(timer)
  }, [page, productAssignmentBusinessId, productTaxAssignments, refreshProductAssignments])

  const assignSellingTaxToProducts = async () => {
    if (!canManageProductAssignments || !productAssignmentBusinessId || !selectedSellingTaxVersion) return
    const targetProductIds = productAssignmentMode === 'all'
      ? assignmentProducts.map((product) => product.id)
      : selectedProductIds
    if (targetProductIds.length === 0) return

    if (productAssignmentMode === 'all' && !window.confirm(
      `Assign ${selectedSellingTaxVersion.profile_code} v${selectedSellingTaxVersion.version_number} to all ${targetProductIds.length} products? Existing product tax assignments will be replaced.`,
    )) return

    setAssigningProducts(true)
    setError('')
    setMessage('')
    let succeeded = 0
    let failed = 0
    let firstFailure = ''
    const succeededProductIds: string[] = []
    try {
      for (const productId of targetProductIds) {
        try {
          await taxApi.assignProductTax(productAssignmentBusinessId, {
            product_id: productId,
            tax_profile_id: selectedSellingTaxVersion.tax_profile_id,
            tax_profile_version_id: selectedSellingTaxVersion.tax_profile_version_id,
            assignment_source: 'manual',
            is_manual_override: true,
          })
          succeeded += 1
          succeededProductIds.push(productId)
        } catch (caught) {
          failed += 1
          if (!firstFailure) firstFailure = statusError(caught)
        }
      }

      if (succeeded > 0) {
        const succeededIds = new Set(succeededProductIds)
        setSelectedProductIds((current) => current.filter((productId) => !succeededIds.has(productId)))
        setProductSearch('')
        setMessage(`Selling tax assigned to ${succeeded} product${succeeded === 1 ? '' : 's'}.`)
        setMessageTone('success')
        await refreshProductAssignments()
      }
      if (failed > 0) {
        setError(`${failed} product${failed === 1 ? '' : 's'} could not be updated. ${firstFailure}`)
      }
    } finally {
      setAssigningProducts(false)
    }
  }

  const unassignProductTax = async (assignment: ProductTaxAssignment) => {
    if (!productAssignmentBusinessId || !assignment.assignment_id) return
    const confirmation = assignment.effective_mapping_rule_id
      ? `Remove the direct selling tax assignment from ${assignment.product_name}? Its automatic mapping will remain in effect.`
      : `Remove the selling tax from ${assignment.product_name}?`
    if (!window.confirm(confirmation)) return

    setUnassigningProductId(assignment.product_id)
    setError('')
    setMessage('')
    try {
      await taxApi.unassignProductTax(productAssignmentBusinessId, assignment.product_id)
      setMessage(`Selling tax removed from ${assignment.product_name}.`)
      setMessageTone('success')
      await refreshProductAssignments()
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setUnassigningProductId('')
    }
  }

  const removeAutomaticProductTax = async (assignment: ProductTaxAssignment) => {
    if (!productAssignmentBusinessId || !assignment.effective_rule_set_id) return
    const ruleSetName = `${assignment.effective_rule_set_code} v${assignment.effective_rule_set_version}`
    if (!window.confirm(
      `Remove ${ruleSetName} automatic tax mapping from ${assignment.product_name}? Other products will not be affected.`,
    )) return

    setUnassigningProductId(assignment.product_id)
    setError('')
    setMessage('')
    try {
      await taxApi.excludeProductFromTaxMappingRuleSet(
        productAssignmentBusinessId,
        assignment.effective_rule_set_id,
        assignment.product_id,
      )
      setMessage(`Automatic tax mapping removed from ${assignment.product_name}.`)
      setMessageTone('success')
      await refreshProductAssignments()
    } catch (caught) {
      setError(statusError(caught))
    } finally {
      setUnassigningProductId('')
    }
  }

  const renderVersionCard = (item: TaxProfileVersion, isLatest: boolean) => {
    const profile = profiles.find((entry) => entry.id === item.tax_profile_id)
    const active = isLatest && item.version_status === 'active'
    return (
      <section className={`tax-profile-version-card ${isLatest ? '' : 'historical'}`} key={item.id}>
        <header className="tax-profile-version-card-heading">
          <div className="tax-profile-version-card-title">
            <strong>{profile?.profile_code || 'Tax Profile'}</strong>
            <span>v{item.version_number}</span>
            <span className={`tax-status-pill ${active ? 'active' : 'inactive'}`}>{active ? 'Active' : 'Inactive'}</span>
          </div>
          {isLatest && (
            <div className="tax-profile-version-card-actions">
              {canManage && (
                <label className="tax-version-switch">
                  <span>{active ? 'Active' : 'Inactive'}</span>
                  <span className="tax-switch">
                    <input type="checkbox" checked={active} onChange={() => toggleProfileVersion(item)}/>
                    <span/>
                  </span>
                </label>
              )}
              {canManage && <button className="tax-secondary-button" onClick={() => editProfileVersion(item)} disabled={!profile?.is_active}><Pencil size={14}/> Edit</button>}
            </div>
          )}
        </header>
        <div className="tax-config-strip">
          Tax Type: {profile?.tax_type_name || '—'} <b>|</b> Total Rate: {Number(profile?.total_rate || 0)}%
          <b>|</b> Calculation: {item.calculation_mode} <b>|</b> Rounding: {item.rounding_mode}
        </div>
        <div className="tax-table">
          <table>
            <thead><tr><th>#</th><th>Component Code</th><th>Component Name</th><th>Tax Rate</th><th>Calculation Order</th></tr></thead>
            <tbody>{item.components.map((component, index) => (
              <tr key={component.id}>
                <td>{index + 1}</td>
                <td><strong>{component.component_code_snapshot}</strong></td>
                <td>{component.component_name_snapshot}</td>
                <td>{Number(component.tax_rate)}%</td>
                <td>{component.calculation_order}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
    )
  }

  const renderBusinessProfileVersionAssignmentTable = (
    assignments: BusinessTaxProfileVersionAssignment[],
    title?: string,
  ) => {
    if (assignments.length === 0) return null

    return (
      <section className="tax-assignment-status-group">
        {title && <h4 className="tax-assignment-status-heading">{title}</h4>}
        <div className="tax-table">
          <table>
            <thead>
              <tr>
                <th>Profile Code</th>
                <th>Version</th>
                <th>Tax Type</th>
                <th>Total Rate</th>
                <th>Components</th>
                <th>Version Status</th>
                <th>Assignment Status</th>
                {canManage && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {assignments.map((assignment) => (
                <tr key={assignment.id}>
                  <td><strong>{assignment.profile_code}</strong></td>
                  <td>v{assignment.version_number}</td>
                  <td>{assignment.tax_type_code} · {assignment.tax_type_name}</td>
                  <td>{Number(assignment.total_rate).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%</td>
                  <td>{assignment.components.map((component) => (
                    `${component.component_code_snapshot} ${Number(component.tax_rate)}%`
                  )).join(', ') || '—'}</td>
                  <td><span className={`tax-status-pill ${assignment.version_status === 'active' ? 'active' : 'inactive'}`}>{assignment.version_status.charAt(0).toUpperCase() + assignment.version_status.slice(1)}</span></td>
                  <td><span className={`tax-status-pill ${assignment.is_active ? 'active' : 'inactive'}`}>{assignment.is_active ? 'Active' : 'Inactive'}</span></td>
                  {canManage && (
                    <td>
                      <label className="tax-version-switch">
                        <span>{assignment.is_active ? 'Active' : 'Inactive'}</span>
                        <span className="tax-switch">
                          <input
                            type="checkbox"
                            checked={assignment.is_active}
                            onChange={() => void toggleBusinessProfileVersionAssignment(assignment)}
                          />
                          <span/>
                        </span>
                      </label>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )
  }

  const visiblePages = canManage
    ? pages
    : pages.filter((item) => (
      item.key === 'business-versions'
      || (canManageProductAssignments && item.key === 'assignment')
    )).map((item) => (
      item.key === 'business-versions'
        ? { ...item, label: 'Business Assignments' }
        : item
    ))

  return (
    <section className="tax-pages">
      <header className="tax-pages-heading">
        <div>
          <span>{canManage ? 'Tax Management' : canManageProductAssignments ? 'Tax Assignments' : 'Business Assignments'}</span>
          <h2>{canManage ? (bengali ? 'ট্যাক্স ব্যবস্থা' : 'Tax Configuration') : canManageProductAssignments ? 'Tax Assignments' : 'Business Assignments'}</h2>
        </div>
        <div className="tax-heading-actions">
          <span className={`tax-role-badge ${canManage || canManageProductAssignments ? 'manage' : ''}`}>{canManage ? 'Super Admin' : canManageProductAssignments ? 'Owner' : 'Read Only'}</span>
          <button
            className="tax-secondary-button"
            onClick={() => {
              if (page === 'assignment') {
                if (canManage) void load()
                void refreshProductAssignments()
              } else if (canManage) {
                void load()
              } else {
                void refreshBusinessAssignments()
              }
            }}
            disabled={loading || assignmentLoading || productAssignmentLoading || assigningProducts || Boolean(unassigningProductId)}
          ><RefreshCw size={15} /> Refresh</button>
        </div>
      </header>

      <nav className="tax-page-nav" aria-label="Tax Management pages">
        {visiblePages.map((item) => {
          const Icon = item.icon
          return <button key={item.key} className={page === item.key ? 'active' : ''} onClick={() => { setProductScannerOpen(false); setPage(item.key) }}><Icon size={16}/><span>{item.label}</span></button>
        })}
      </nav>

      {error && <div className="tax-alert error"><strong>Tax error</strong><span>{error}</span></div>}
      {message && <div className={`tax-alert ${messageTone}`}><strong>{messageTone === 'success' ? 'Enabled' : 'Disabled'}</strong><span>{message}</span></div>}

      {page === 'master' && (
        <div className="tax-page-grid two">
          <article className="tax-content-card">
            <div className="tax-card-title"><div><Boxes size={18}/><h3>Tax Types</h3></div>{canManage && <div className="tax-inline-add"><input value={typeCode} onChange={(event)=>setTypeCode(event.target.value)} placeholder="Code"/><input value={typeName} onChange={(event)=>setTypeName(event.target.value)} placeholder="Tax name"/><button onClick={createType}><Plus size={14}/> Add</button></div>}</div>
            <div className="tax-table"><table><thead><tr><th>Code</th><th>Name</th><th>Status</th><th>Action</th></tr></thead><tbody>{types.map((item)=><tr key={item.id}><td><strong>{item.tax_code}</strong></td><td>{item.tax_name}</td><td><span className={`tax-status-pill ${item.is_active?'active':'inactive'}`}>{item.is_active?'Active':'Inactive'}</span></td><td>{canManage?<label className="tax-switch"><input type="checkbox" checked={item.is_active} onChange={()=>toggleType(item)}/><span/></label>:<span>—</span>}</td></tr>)}</tbody></table></div>
          </article>
          <article className="tax-content-card">
            <div className="tax-card-title tax-components-card-title"><div><Layers3 size={18}/><h3>Tax Components</h3></div>{canManage && <div className="tax-inline-add tax-component-inline-add"><input value={componentCode} onChange={(event)=>setComponentCode(event.target.value)} placeholder="Code"/><input value={componentName} onChange={(event)=>setComponentName(event.target.value)} placeholder="Component name"/><input value={componentJurisdiction} onChange={(event)=>setComponentJurisdiction(event.target.value)} placeholder="Jurisdiction" aria-label="Component jurisdiction" maxLength={30}/><button onClick={createComponent} disabled={!componentCode.trim() || !componentName.trim() || !componentJurisdiction.trim()}><Plus size={14}/> Add</button></div>}</div>
            <div className="tax-table"><table><thead><tr><th>Code</th><th>Name</th><th>Jurisdiction</th><th>Status</th><th>Action</th></tr></thead><tbody>{components.map((item)=><tr key={item.id}><td><strong>{item.component_code}</strong></td><td>{item.component_name}</td><td>{item.jurisdiction_level}</td><td><span className={`tax-status-pill ${item.is_active?'active':'inactive'}`}>{item.is_active?'Active':'Inactive'}</span></td><td>{canManage?<label className="tax-switch"><input type="checkbox" checked={item.is_active} onChange={()=>toggleComponent(item)}/><span/></label>:<span>—</span>}</td></tr>)}</tbody></table></div>
          </article>
        </div>
      )}

      {page === 'profiles' && (
        <article className="tax-content-card">
          <div className="tax-card-title tax-profile-card-title">
            <div><Layers3 size={18}/><h3>Tax Profiles</h3></div>
            {canManage && (
              <div className="tax-inline-add tax-profile-inline-add">
                <select
                  className="tax-profile-tax-type"
                  aria-label="Tax type"
                  value={profileTaxTypeId}
                  onChange={(event) => setProfileTaxTypeId(event.target.value)}
                >
                  <option value="">Select active tax type</option>
                  {types.filter((type) => type.is_active).map((type) => (
                    <option key={type.id} value={type.id}>{type.tax_name}</option>
                  ))}
                </select>
                <input
                  className="tax-profile-code"
                  value={profileCode}
                  onChange={(event) => setProfileCode(event.target.value)}
                  placeholder="Profile code"
                  aria-label="Profile code"
                  maxLength={60}
                />
                <input
                  className="tax-profile-description"
                  value={profileDescription}
                  onChange={(event) => setProfileDescription(event.target.value)}
                  placeholder="Description"
                  aria-label="Description"
                />
                <input
                  className="tax-profile-rate"
                  type="number"
                  min="0"
                  step="0.0001"
                  value={profileTotalRate}
                  onChange={(event) => setProfileTotalRate(event.target.value)}
                  placeholder="Total rate (%)"
                  aria-label="Total rate percentage"
                  required
                />
                <button
                  onClick={createProfile}
                  disabled={
                    !profileTaxTypeId
                    || !profileCode.trim()
                    || !profileTotalRate.trim()
                    || !Number.isFinite(Number(profileTotalRate))
                    || Number(profileTotalRate) < 0
                  }
                >
                  <Plus size={14}/> Add Profile
                </button>
              </div>
            )}
          </div>
          <div className="tax-table"><table><thead><tr><th>Profile Code</th><th>Tax Type</th><th>Description</th><th>Total Rate</th><th>Status</th><th>Action</th></tr></thead><tbody>{profiles.map((item)=><tr key={item.id}><td><strong>{item.profile_code}</strong></td><td>{item.tax_type_name || '—'}</td><td>{item.description || '—'}</td><td>{Number(item.total_rate).toLocaleString('en-IN', { maximumFractionDigits: 4 })}%</td><td><span className={`tax-status-pill ${item.is_active?'active':'inactive'}`}>{item.is_active?'Active':'Inactive'}</span></td><td>{canManage?<label className="tax-switch"><input type="checkbox" checked={item.is_active} onChange={()=>toggleProfile(item)}/><span/></label>:<span>—</span>}</td></tr>)}</tbody></table></div>
        </article>
      )}

      {page === 'versions' && (
        <article className="tax-content-card">
          <div className="tax-card-title">
            <div><CalendarDays size={18}/><h3>Profile Version Details</h3></div>
            <div className="tax-version-header-actions">
              <label className="tax-version-tax-filter">
                <span>Search by Tax Type</span>
                <select value={versionFilterTaxTypeId} onChange={(event) => setVersionFilterTaxTypeId(event.target.value)}>
                  <option value="">All Tax Types</option>
                  {types.map((type) => <option key={type.id} value={type.id}>{type.tax_code} — {type.tax_name}</option>)}
                </select>
              </label>
              {canManage && <button className="tax-primary-button" onClick={openVersionModal}><Plus size={14}/> New Version</button>}
            </div>
          </div>
          {filteredProfileVersionGroups.length > 0 ? (
            <div className="tax-version-card-grid">
              {filteredProfileVersionGroups.map(({ latest, older }) => latest && (
                <div className="tax-profile-version-group" key={latest.tax_profile_id}>
                  {renderVersionCard(latest, true)}
                  {older.length > 0 && (
                    <details className="tax-older-versions">
                      <summary>Older Versions ({older.length})</summary>
                      <div className="tax-older-version-list">
                        {older.map((item) => renderVersionCard(item, false))}
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </div>
          ) : <div className="tax-empty">{profileVersionGroups.length ? 'No profile versions match this tax type.' : 'No profile versions have been created yet.'}</div>}
        </article>
      )}

      {page === 'business-versions' && (
        <article className="tax-content-card">
          <div className="tax-card-title tax-business-context-title">
            <div><Building2 size={18}/><h3>Business Profile Version Assignments</h3></div>
            <span className="tax-business-context-badge">
              <Building2 size={14} aria-hidden="true"/>
              {businessName || 'No business selected'}
            </span>
          </div>
          {canManage && (
            <div className="tax-business-assignment-controls">
              <label>
                  <span>Global Profile Version</span>
                  <div className="tax-profile-version-select" ref={globalVersionDropdownRef}>
                    <button
                      type="button"
                      className="tax-profile-version-select-trigger"
                      aria-haspopup="listbox"
                      aria-expanded={globalVersionDropdownOpen}
                      disabled={globalVersionDropdownDisabled}
                      onClick={() => setGlobalVersionDropdownOpen((open) => !open)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') setGlobalVersionDropdownOpen(false)
                      }}
                    >
                      <span className="tax-profile-version-select-value">
                        {assignmentCatalogLoading
                          ? 'Loading profile versions…'
                          : assignmentLoading
                            ? 'Loading business assignments…'
                            : assignmentLoadedForBusinessId !== assignmentTargetBusinessId
                              ? 'Business assignments unavailable'
                              : selectedGlobalProfileVersion
                                ? `${selectedGlobalProfileVersion.profile_code} v${selectedGlobalProfileVersion.version_number} · ${selectedGlobalProfileVersion.tax_type_name} · ${Number(selectedGlobalProfileVersion.total_rate)}% · Source: ${selectedGlobalProfileVersion.source_business_name}`
                                : availableGlobalProfileVersions.length
                                  ? 'Select profile version'
                                  : 'No active unassigned versions'}
                      </span>
                      <ChevronDown size={15}/>
                    </button>
                    {globalVersionDropdownOpen && !globalVersionDropdownDisabled && (
                      <div className="tax-profile-version-select-menu" role="listbox" aria-label="Global profile versions">
                        {availableGlobalProfileVersions.map((version) => {
                          const versionKey = `${version.source_business_id}:${version.id}`
                          return (
                            <button
                              type="button"
                              role="option"
                              aria-selected={selectedGlobalVersionKey === versionKey}
                              className="tax-profile-version-select-option"
                              key={versionKey}
                              onClick={() => {
                                setSelectedGlobalVersionKey(versionKey)
                                setGlobalVersionDropdownOpen(false)
                              }}
                            >
                              <span className="tax-profile-version-option-heading">
                                <strong>{version.profile_code} v{version.version_number}</strong>
                                <span>{version.tax_type_name} · {Number(version.total_rate)}%</span>
                                <span className="tax-profile-version-option-source">Source: {version.source_business_name}</span>
                              </span>
                              <span className="tax-profile-version-component-badges">
                                {version.components.map((component) => (
                                  <span
                                    className="tax-profile-version-component-badge"
                                    key={`${versionKey}:${component.tax_component_id}`}
                                  >
                                    {component.component_code_snapshot} {Number(component.tax_rate)}%
                                  </span>
                                ))}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
              </label>
              <button
                type="button"
                className="tax-primary-button"
                onClick={() => void addBusinessProfileVersionAssignment()}
                disabled={
                  !assignmentTargetBusinessId
                  || assignmentCatalogLoading
                  || assignmentLoading
                  || assignmentLoadedForBusinessId !== assignmentTargetBusinessId
                  || !selectedGlobalProfileVersion
                }
              >
                <Plus size={14}/> Assign Version
              </button>
            </div>
          )}
          {!assignmentTargetBusinessId ? (
            <div className="tax-empty">Use Switch Business to select a business.</div>
          ) : assignmentLoading ? (
            <div className="tax-empty">Loading business assignments…</div>
          ) : showSeparateBusinessAssignments ? (
            <>
              {renderBusinessProfileVersionAssignmentTable(
                activeBusinessProfileVersionAssignments,
                'Active',
              )}
              {renderBusinessProfileVersionAssignmentTable(
                inactiveBusinessProfileVersionAssignments,
                'Inactive',
              )}
              {businessProfileVersionAssignments.length === 0 && (
                <div className="tax-empty">No profile versions are assigned to this business.</div>
              )}
            </>
          ) : businessProfileVersionAssignments.length > 0 ? (
            renderBusinessProfileVersionAssignmentTable(displayedBusinessProfileVersionAssignments)
          ) : (
            <div className="tax-empty">No profile versions are assigned to this business.</div>
          )}
        </article>
      )}

      {versionModalOpen && (
        <div className="tax-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setVersionModalOpen(false)
        }}>
          <section className="tax-version-modal" role="dialog" aria-modal="true" aria-labelledby="tax-version-modal-title">
            <header className="tax-version-modal-heading">
              <div><CalendarDays size={18}/><h3 id="tax-version-modal-title">{editingVersion ? 'Create Next Profile Version' : 'Create Profile Version'}</h3></div>
              <button type="button" className="tax-modal-close" aria-label="Close" onClick={() => setVersionModalOpen(false)}><X size={18}/></button>
            </header>
            <div className="tax-version-form">
              <label>
                <span>Active Tax Profile</span>
                <select value={versionProfileId} disabled={Boolean(editingVersion)} onChange={(event) => {
                  const profileId = event.target.value
                  const selectedProfile = profiles.find((item) => item.id === profileId)
                  setVersionProfileId(profileId)
                  setFreshProfileCode(selectedProfile
                    ? getFreshProfileCode(selectedProfile.profile_code, profiles)
                    : '')
                  setVersionNumber('1')
                  setVersionComponents([])
                  setComponentSearch('')
                  setComponentRate('')
                  setVersionError('')
                }}>
                  <option value="">Select profile</option>
                  {profiles.filter((profile) => profile.is_active).map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.profile_code} · {profile.tax_type_name || 'Tax type unavailable'} · {Number(profile.total_rate)}%
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Version Number</span>
                <input type="number" min="1" step="1" value={versionNumber} disabled/>
              </label>
            </div>
            {!editingVersion && versionProfileId && (
              <p className="tax-version-fresh-profile-note">
                New profile code: <strong>{freshProfileCode}</strong> · starts at version 1
              </p>
            )}
            {versionProfileId && (
              <>
                <div className="tax-version-component-add">
                  <label>
                    <span>Active Tax Component</span>
                    <input
                      list="active-tax-components"
                      value={componentSearch}
                      onChange={(event) => setComponentSearch(event.target.value)}
                      placeholder="Search by code or name"
                    />
                    <datalist id="active-tax-components">
                      {components.filter((component) => component.is_active).map((component) => (
                        <option key={component.id} value={`${component.component_code} — ${component.component_name}`}/>
                      ))}
                    </datalist>
                  </label>
                  <label>
                    <span>Tax Rate (%)</span>
                    <input type="number" min="0" max="100" step="0.0001" value={componentRate} onChange={(event) => setComponentRate(event.target.value)}/>
                  </label>
                  <button type="button" className="tax-primary-button" onClick={addVersionComponent}><Plus size={14}/> Add</button>
                </div>
                <div className="tax-table tax-version-component-table">
                  <table>
                    <thead><tr><th>Component Code</th><th>Component Name</th><th>Tax Rate</th><th>Action</th></tr></thead>
                    <tbody>
                      {versionComponents.map((component) => {
                        const componentIsActive = components.some((item) => item.id === component.tax_component_id && item.is_active)
                        return (
                        <tr key={component.tax_component_id}>
                          <td><strong>{component.component_code}</strong>{!componentIsActive && <span className="tax-version-inactive-component">Inactive</span>}</td>
                          <td>{component.component_name}</td>
                          <td>{component.tax_rate}%</td>
                          <td><button type="button" className="tax-remove-component" aria-label={`Remove ${component.component_name}`} onClick={() => setVersionComponents((current) => current.filter((item) => item.tax_component_id !== component.tax_component_id))}><Trash2 size={15}/><span>Delete</span></button></td>
                        </tr>
                      )})}
                      {versionComponents.length === 0 && <tr><td colSpan={4}>No components added.</td></tr>}
                    </tbody>
                    <tfoot><tr><th colSpan={2}>Component total</th><th>{Number(versionComponents.reduce((sum, item) => sum + item.tax_rate, 0).toFixed(4))}%</th><td>Profile limit: {Number(profiles.find((item) => item.id === versionProfileId)?.total_rate || 0)}%</td></tr></tfoot>
                  </table>
                </div>
              </>
            )}
            {versionError && <div className="tax-alert error" role="alert">{versionError}</div>}
            <footer className="tax-version-modal-actions">
              <button type="button" className="tax-secondary-button" onClick={() => setVersionModalOpen(false)}>Cancel</button>
              <button type="button" className="tax-primary-button" onClick={() => void createVersion()} disabled={!canManage || !versionProfileId || versionComponents.length === 0}>{editingVersion ? 'Create Next Version' : 'Create Version'}</button>
            </footer>
          </section>
        </div>
      )}

      {page === 'assignment' && (
        <div className="tax-page-grid">
          <article className="tax-content-card">
            <div className="tax-card-title tax-business-context-title">
              <div><PackageCheck size={18}/><h3>Product-wise Selling Tax Assignment</h3></div>
              <span className="tax-business-context-badge">
                <Building2 size={14} aria-hidden="true"/>
                {businessName || 'No business selected'}
              </span>
            </div>
            <div className="tax-product-assignment-panel">
              {productAssignmentBusinessId && (
                <div className="tax-product-assignment-form">
                  <label className="tax-product-version">
                    <span>Selling Tax profile version</span>
                    <select
                      value={productAssignmentVersionId}
                      onChange={(event) => setProductAssignmentVersionId(event.target.value)}
                      disabled={productAssignmentAssignmentsLoading || activeAssignedTaxVersions.length === 0}
                    >
                      <option value="">
                        {productAssignmentAssignmentsLoading
                          ? 'Loading assigned Selling Tax versions…'
                          : activeAssignedTaxVersions.length
                            ? 'Select assigned Selling Tax'
                            : 'No active assigned tax profiles'}
                      </option>
                      {activeAssignedTaxVersions.map((version) => (
                        <option key={version.tax_profile_version_id} value={version.tax_profile_version_id}>
                          {version.profile_code} v{version.version_number} · {version.tax_type_code} ({version.tax_type_name}) · {Number(version.total_rate)}%
                        </option>
                      ))}
                    </select>
                    {!productAssignmentAssignmentsLoading && activeAssignedTaxVersions.length === 0 && (
                      <small className="tax-product-assignment-help">
                        Assign an active profile version in Business Assignments.
                      </small>
                    )}
                  </label>
                  <div className="tax-product-assignment-actions">
                    <div className="tax-product-assignment-mode" role="radiogroup" aria-label="Products to assign">
                      <label>
                        <input
                          type="radio"
                          name="product-assignment-mode"
                          value="all"
                          checked={productAssignmentMode === 'all'}
                          onChange={() => { setProductScannerOpen(false); setProductAssignmentMode('all') }}
                        />
                        <span>All products <b>{assignmentProducts.length}</b></span>
                      </label>
                      <label>
                        <input
                          type="radio"
                          name="product-assignment-mode"
                          value="selected"
                          checked={productAssignmentMode === 'selected'}
                          onChange={() => setProductAssignmentMode('selected')}
                        />
                        <span>Select products</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      className="tax-primary-button tax-product-assign-button"
                      onClick={() => void assignSellingTaxToProducts()}
                      disabled={
                        !selectedSellingTaxVersion
                        || selectedProductCount === 0
                        || assignmentLoading
                        || productAssignmentLoading
                        || assigningProducts
                        || Boolean(unassigningProductId)
                      }
                    >
                      {assigningProducts
                        ? <RefreshCw size={14} className="tax-spinning"/>
                        : <Plus size={14}/>}
                      {assigningProducts ? 'Assigning…' : `Assign to ${selectedProductCount || 0} product${selectedProductCount === 1 ? '' : 's'}`}
                    </button>
                  </div>
                  {productAssignmentMode === 'selected' && (
                    <div className="tax-product-picker">
                      <input
                        ref={productQrImageInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        hidden
                        aria-label="Take or choose an image of a product QR code"
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0]
                          event.currentTarget.value = ''
                          if (file) {
                            setProductScannerError('')
                            void scanProductQrImage(file)
                          }
                        }}
                      />
                      <div className="tax-product-search-row">
                        <label className="tax-product-search">
                          <Search size={15} aria-hidden="true"/>
                          <input
                            type="search"
                            value={productSearch}
                            onChange={(event) => {
                              setProductSearch(event.target.value)
                              setProductScannerError('')
                            }}
                            onKeyDown={(event) => {
                              if (event.key !== 'Enter') return
                              event.preventDefault()
                              const scannedValue = event.currentTarget.value.trim()
                              if (scannedValue) void applyProductQrCode(scannedValue, false)
                            }}
                            placeholder="Search products by name or SKU"
                            aria-label="Search products by name or SKU"
                          />
                          {productSearch && (
                            <button
                              type="button"
                              aria-label="Clear product search"
                              onClick={() => { setProductSearch(''); setProductScannerError('') }}
                            >
                              <X size={14}/>
                            </button>
                          )}
                        </label>
                        <button
                          type="button"
                          className="tax-product-scan-button"
                          onClick={() => {
                            setProductScannerError('')
                            if (productScannerOpen) {
                              setProductScannerOpen(false)
                            } else if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
                              productQrImageInputRef.current?.click()
                            } else {
                              setProductScannerOpen(true)
                            }
                          }}
                          aria-pressed={productScannerOpen}
                        >
                          <QrCode size={15}/>
                          {productScannerOpen ? 'Stop scan' : 'Scan QR'}
                        </button>
                      </div>
                      {productScannerError && (
                        <div className="tax-product-scanner-status" role="status">
                          {productScannerError}
                        </div>
                      )}
                      {productScannerOpen && (
                        <div className="tax-product-scanner">
                          <video
                            ref={productScannerVideoRef}
                            autoPlay
                            muted
                            playsInline
                            aria-label="Product QR code camera preview"
                          />
                          <div className="tax-product-scanner-footer">
                            <span><QrCode size={14}/> Point the camera at a product QR code</span>
                            <button
                              type="button"
                              className="tax-product-scan-button"
                              onClick={() => setProductScannerOpen(false)}
                            >
                              <X size={14}/> Close
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="tax-product-picker-list">
                        {filteredAssignmentProducts.map((product) => (
                          <label key={product.id}>
                            <input
                              type="checkbox"
                              checked={selectedProductIds.includes(product.id)}
                              onChange={(event) => setSelectedProductIds((current) => (
                                event.target.checked
                                  ? [...current, product.id]
                                  : current.filter((productId) => productId !== product.id)
                              ))}
                              disabled={assigningProducts}
                            />
                            <span>{product.product_name}</span>
                            <small>{product.sku}</small>
                          </label>
                        ))}
                        {filteredAssignmentProducts.length === 0 && (
                          <div className="tax-empty">No matching products found.</div>
                        )}
                      </div>
                      <small className="tax-product-selection-count">
                        {selectedProductIds.length} product{selectedProductIds.length === 1 ? '' : 's'} selected
                      </small>
                    </div>
                  )}
                </div>
              )}
            </div>
          </article>

          <article className="tax-content-card">
            <div className="tax-card-title">
              <div><PackageCheck size={18}/><h3>Current Effective Product Tax</h3></div>
              <span className="tax-product-assignment-count">{productTaxAssignments.length} products</span>
            </div>
            {!productAssignmentBusinessId ? (
              <div className="tax-empty">Use Switch Business to select a business.</div>
            ) : productAssignmentLoading || assignmentLoading ? (
              <div className="tax-empty">Loading product tax assignments…</div>
            ) : productTaxAssignments.length === 0 ? (
              <div className="tax-empty">No products are available for this business.</div>
            ) : (
              <div className="tax-table">
                <table>
                  <thead>
                    <tr><th>Product</th><th>SKU</th><th>Effective Selling Tax</th><th>Rate</th><th>Product Status</th><th>Action</th></tr>
                  </thead>
                  <tbody>
                    {productTaxAssignments.map((assignment) => (
                      <tr key={assignment.product_id}>
                        <td>{assignment.product_name}</td>
                        <td>{assignment.sku}</td>
                        <td>
                          {(assignment.effective_profile_code ?? assignment.profile_code)
                            ? `${assignment.effective_profile_code ?? assignment.profile_code} v${assignment.effective_version_number ?? assignment.version_number}`
                            : 'Not assigned'}
                          {assignment.effective_mapping_rule_id && (
                            <span className="tax-effective-mapping-details">
                              <span className="tax-effective-mapping-badge">
                                Automatic · {assignment.effective_rule_set_code} v{assignment.effective_rule_set_version}
                              </span>
                              {assignment.profile_code
                                && assignment.tax_profile_version_id !== assignment.effective_tax_profile_version_id && (
                                <small>Direct fallback: {assignment.profile_code} v{assignment.version_number}</small>
                              )}
                            </span>
                          )}
                        </td>
                        <td>
                          {(assignment.effective_total_rate ?? assignment.total_rate) === null
                            ? '—'
                            : `${Number(assignment.effective_total_rate ?? assignment.total_rate)}%`}
                        </td>
                        <td>
                          <span className={`tax-status-pill ${assignment.is_active ? 'active' : 'inactive'}`}>
                            {assignment.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <div className="tax-product-tax-actions">
                            {assignment.assignment_id && (
                              <button
                                type="button"
                                className="tax-secondary-button tax-unassign-button"
                                onClick={() => void unassignProductTax(assignment)}
                                disabled={productAssignmentLoading || assigningProducts || Boolean(unassigningProductId)}
                              >
                                {unassigningProductId === assignment.product_id
                                  ? <RefreshCw size={13} className="tax-spinning"/>
                                  : <Trash2 size={13}/>}
                                {assignment.effective_mapping_rule_id ? 'Remove direct' : 'Unassign'}
                              </button>
                            )}
                            {canManage && assignment.effective_mapping_rule_id && assignment.effective_rule_set_id && (
                              <button
                                type="button"
                                className="tax-secondary-button tax-unassign-button tax-remove-automatic-button"
                                onClick={() => void removeAutomaticProductTax(assignment)}
                                disabled={productAssignmentLoading || assigningProducts || Boolean(unassigningProductId)}
                              >
                                {unassigningProductId === assignment.product_id
                                  ? <RefreshCw size={13} className="tax-spinning"/>
                                  : <Trash2 size={13}/>}
                                Remove Automatic
                              </button>
                            )}
                            {!assignment.assignment_id && !assignment.effective_mapping_rule_id && '—'}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </div>
      )}

      {page === 'mapping' && (
        <div className="tax-mapping-page">
          <article className="tax-content-card tax-mapping-editor">
            <div className="tax-card-title tax-business-context-title">
              <div><Workflow size={18}/><h3>Schedule an automatic tax change</h3></div>
              <div className="tax-heading-actions">
                <span className="tax-business-context-badge">
                  <Building2 size={14} aria-hidden="true"/>
                  {businessName || 'No business selected'}
                </span>
                <button
                  type="button"
                  className="tax-secondary-button"
                  onClick={() => void refreshTaxMappingData()}
                  disabled={mappingLoading || mappingSaving}
                ><RefreshCw size={14}/> Refresh</button>
              </div>
            </div>
            <section className="tax-mapping-step">
              <div className="tax-mapping-step-heading">
                <span className="tax-mapping-step-number">1</span>
                <div>
                  <h4>Create or choose a draft</h4>
                </div>
              </div>
              <div className="tax-mapping-draft-options">
                <div className="tax-mapping-draft-option">
                  <strong className="tax-mapping-draft-option-title">Create a new draft</strong>
                  <div className="tax-mapping-create-row">
                    <label className="tax-mapping-field">
                      <span>New rule-set code</span>
                      <input
                        value={mappingRuleSetCode}
                        onChange={(event) => setMappingRuleSetCode(event.target.value)}
                        maxLength={60}
                        placeholder="For example: GST-RATE-CHANGE-2027-04"
                      />
                    </label>
                    <button
                      type="button"
                      className="tax-primary-button"
                      onClick={() => void createMappingRuleSet()}
                      disabled={mappingSaving || mappingLoading || !mappingRuleSetCode.trim()}
                    ><Plus size={14}/> Create draft</button>
                  </div>
                </div>
                <div className="tax-mapping-draft-option">
                  <strong className="tax-mapping-draft-option-title">Choose an existing draft</strong>
                  <label className="tax-mapping-field tax-mapping-existing-draft">
                    <span>Draft to edit</span>
                    <select
                      value={selectedMappingRuleSetId}
                      onChange={(event) => setSelectedMappingRuleSetId(event.target.value)}
                      disabled={mappingLoading || mappingSaving}
                    >
                      <option value="">Choose a draft</option>
                      {mappingRuleSets.filter((item) => item.rule_set_status === 'draft').map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.rule_set_code} v{item.version_number}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </section>

            <section className="tax-mapping-step">
              <div className="tax-mapping-step-heading">
                <span className="tax-mapping-step-number">2</span>
                <div>
                  <h4>Add a mapping rule</h4>
                </div>
              </div>
              {!selectedMappingRuleSet && (
                <p className="tax-mapping-inline-help">Choose a draft first.</p>
              )}
              <div className="tax-mapping-rule-panel">
                <label className="tax-product-version tax-mapping-version">
                  <span>Selling Tax profile version</span>
                  <select
                    value={mappingRuleVersionId}
                    onChange={(event) => setMappingRuleVersionId(event.target.value)}
                    disabled={mappingLoading || mappingSaving}
                  >
                    <option value="">
                      {sortedMappingVersionOptions.length
                        ? 'Select assigned Selling Tax'
                        : 'No active assigned tax profiles'}
                    </option>
                    {sortedMappingVersionOptions.map((option) => (
                      <option key={`${option.sourceBusinessId}:${option.id}`} value={option.id}>
                        {option.profileCode} v{option.versionNumber} · {option.profileName} · {option.totalRate}%
                      </option>
                    ))}
                  </select>
                </label>
                <div className="tax-mapping-target-label">Apply this rule to</div>
                <div className="tax-product-assignment-mode tax-mapping-target-modes" role="radiogroup" aria-label="Apply this rule to">
                  <label>
                    <input
                      type="radio"
                      name="mapping-rule-scope"
                      value="business_default"
                      checked={mappingMatchScope === 'business_default'}
                      onChange={() => setMappingMatchScope('business_default')}
                      disabled={mappingSaving}
                    />
                    <span>All products <b>{mappingProducts.length}</b></span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="mapping-rule-scope"
                      value="product"
                      checked={mappingMatchScope === 'product'}
                      onChange={() => setMappingMatchScope('product')}
                      disabled={mappingSaving}
                    />
                    <span>Select products <b>{mappingRuleProductIds.length}</b></span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="mapping-rule-scope"
                      value="hsn_sac"
                      checked={mappingMatchScope === 'hsn_sac'}
                      onChange={() => {
                        setMappingMatchScope('hsn_sac')
                        setMappingRuleHsn('')
                        setMappingRuleCategoryId('')
                      }}
                      disabled={mappingSaving}
                    />
                    <span>HSN/SAC</span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="mapping-rule-scope"
                      value="subcategory"
                      checked={mappingMatchScope === 'subcategory'}
                      onChange={() => {
                        setMappingMatchScope('subcategory')
                        setMappingRuleHsn('')
                        setMappingRuleCategoryId('')
                      }}
                      disabled={mappingSaving}
                    />
                    <span>Subcategory</span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="mapping-rule-scope"
                      value="category"
                      checked={mappingMatchScope === 'category'}
                      onChange={() => {
                        setMappingMatchScope('category')
                        setMappingRuleHsn('')
                        setMappingRuleCategoryId('')
                      }}
                      disabled={mappingSaving}
                    />
                    <span>Category</span>
                  </label>
                </div>
                {mappingMatchScope === 'business_default' && (
                  <p className="tax-mapping-inline-help">
                    Creates individual rules for current products without an existing product rule. New products added later are not included.
                  </p>
                )}
                {mappingMatchScope === 'product' && (
                  <div className="tax-product-picker tax-mapping-product-picker">
                    <label className="tax-product-search">
                      <Search size={15} aria-hidden="true"/>
                      <input
                        type="search"
                        value={mappingProductSearch}
                        onChange={(event) => setMappingProductSearch(event.target.value)}
                        placeholder="Search products by name or SKU"
                        aria-label="Search products by name or SKU"
                      />
                      {mappingProductSearch && (
                        <button
                          type="button"
                          aria-label="Clear product search"
                          onClick={() => setMappingProductSearch('')}
                        ><X size={14}/></button>
                      )}
                    </label>
                    <div className="tax-product-picker-list">
                      {filteredMappingProducts.map((product) => (
                        <label key={product.id}>
                          <input
                            type="checkbox"
                            checked={mappingRuleProductIds.includes(product.id)}
                            onChange={(event) => setMappingRuleProductIds((current) => (
                              event.target.checked
                                ? [...current, product.id]
                                : current.filter((productId) => productId !== product.id)
                            ))}
                            disabled={mappingLoading || mappingSaving}
                          />
                          <span>{product.product_name}</span>
                          <small>{product.sku}</small>
                        </label>
                      ))}
                      {filteredMappingProducts.length === 0 && (
                        <div className="tax-empty">No unassigned matching products found.</div>
                      )}
                    </div>
                    <small className="tax-product-selection-count">
                      {mappingRuleProductIds.length} product{mappingRuleProductIds.length === 1 ? '' : 's'} selected
                    </small>
                  </div>
                )}
                {mappingMatchScope === 'hsn_sac' && (
                  <label className="tax-mapping-field tax-mapping-scope-field">
                    <span>HSN/SAC code</span>
                    <input
                      value={mappingRuleHsn}
                      onChange={(event) => setMappingRuleHsn(event.target.value)}
                      maxLength={20}
                      placeholder="Enter HSN/SAC code"
                    />
                  </label>
                )}
                {(mappingMatchScope === 'category' || mappingMatchScope === 'subcategory') && (
                  <label className="tax-mapping-field tax-mapping-scope-field">
                    <span>{mappingMatchScope === 'subcategory' ? 'Subcategory' : 'Category'}</span>
                    <select
                      value={mappingRuleCategoryId}
                      onChange={(event) => setMappingRuleCategoryId(event.target.value)}
                      disabled={mappingLoading || mappingSaving}
                    >
                      <option value="">Select a {mappingMatchScope === 'subcategory' ? 'subcategory' : 'category'}</option>
                      {availableMappingCategories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {mappingCategoryLabel(category.id)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <button
                type="button"
                className="tax-primary-button tax-mapping-add-rule"
                onClick={() => void addTaxMappingRule()}
                disabled={
                  mappingSaving
                  || mappingLoading
                  || !selectedMappingRuleSetId
                  || !mappingRuleVersionId
                  || (mappingMatchScope === 'product' && mappingRuleProductIds.length === 0)
                  || (mappingMatchScope === 'hsn_sac' && !mappingRuleHsn.trim())
                  || ((mappingMatchScope === 'category' || mappingMatchScope === 'subcategory')
                    && !mappingRuleCategoryId)
                }
              ><Plus size={14}/> Add rule to draft</button>
            </section>

            <section className="tax-mapping-step tax-mapping-review-step">
              <div className="tax-mapping-step-heading tax-mapping-review-heading">
                <span className="tax-mapping-step-number">3</span>
                <div className="tax-mapping-review-title">
                  <h4>Review the rules</h4>
                  {selectedMappingRuleSet && (
                    <span className="tax-mapping-rule-set-badge">
                      {selectedMappingRuleSet.rule_set_code} v{selectedMappingRuleSet.version_number}
                    </span>
                  )}
                </div>
              </div>
              {selectedMappingRuleSet ? (
                <div className="tax-mapping-rule-list">
                  {selectedMappingRules.length > 0 ? selectedMappingRules.map((rule) => {
                    const target = rule.match_scope === 'product'
                      ? `${rule.product_name || 'Product'} · ${rule.product_sku || ''}`
                      : rule.match_scope === 'hsn_sac'
                        ? `HSN/SAC = ${rule.hsn_sac_code}`
                        : rule.match_scope === 'category' || rule.match_scope === 'subcategory'
                          ? `${rule.match_scope} = ${mappingCategoryLabel(rule.category_id || '')}`
                          : 'Business default'
                    return (
                      <div className="tax-mapping-rule" key={rule.id}>
                        <div className="tax-mapping-rule-info">
                          <span className="tax-mapping-rule-target">{target}</span>
                          <strong>{rule.profile_code} v{rule.version_number}</strong>
                          <b>Priority {rule.priority}</b>
                        </div>
                        <button
                          type="button"
                          className="tax-mapping-rule-remove"
                          aria-label={`Remove rule for ${target}`}
                          title="Remove rule"
                          onClick={() => void removeTaxMappingRule(rule)}
                          disabled={mappingSaving || mappingLoading}
                        >
                          {removingMappingRuleId === rule.id
                            ? <RefreshCw size={15} className="tax-spinning"/>
                            : <Trash2 size={15}/>}
                        </button>
                      </div>
                    )
                  }) : <div className="tax-mapping-empty">No active rules. Add at least one rule before scheduling.</div>}
                </div>
              ) : (
                <div className="tax-mapping-empty">Select a draft to review its rules here.</div>
              )}
            </section>

            <section className="tax-mapping-step tax-mapping-schedule-step">
              <div className="tax-mapping-step-heading">
                <span className="tax-mapping-step-number">4</span>
                <div>
                  <h4>Choose when the change takes effect</h4>
                </div>
              </div>
              <div className="tax-mapping-schedule">
                <label className="tax-mapping-field">
                  <span>Effective date and time</span>
                  <input
                    type="datetime-local"
                    min={localDateTimeMinimum()}
                    value={mappingEffectiveAt}
                    onChange={(event) => setMappingEffectiveAt(event.target.value)}
                    disabled={mappingSaving}
                  />
                  <small>Time zone: {String(settings.timezone_name || 'Asia/Kolkata')}</small>
                </label>
                <button
                  type="button"
                  className="tax-primary-button"
                  onClick={() => void scheduleMappingRuleSet()}
                  disabled={
                    mappingSaving
                    || mappingLoading
                    || !selectedMappingRuleSetId
                    || selectedMappingRules.length === 0
                    || !mappingEffectiveAt
                  }
                ><CalendarDays size={14}/> Schedule this change</button>
              </div>
            </section>
          </article>

          <article className="tax-content-card">
            <div className="tax-card-title">
              <div><CalendarDays size={18}/><h3>Scheduled mappings</h3></div>
            </div>
            {mappingLoading ? <div className="tax-empty">Loading mapping rules…</div> : (
              mappingRuleSets.filter((ruleSet) => ruleSet.rule_set_status !== 'draft').length > 0 ? mappingRuleSets.filter((ruleSet) => ruleSet.rule_set_status !== 'draft').map((ruleSet) => {
                const effectiveAt = ruleSet.effective_from ? Date.parse(ruleSet.effective_from) : NaN
                const executed = ruleSet.schedule_status === 'activated'
                  || (ruleSet.schedule_status === 'pending' && Number.isFinite(effectiveAt) && effectiveAt <= mappingNow)
                const cancelled = ruleSet.schedule_status === 'cancelled'
                  || ruleSet.rule_set_status === 'cancelled'
                const statusLabel = executed
                  ? 'Executed'
                  : cancelled
                    ? 'Cancelled'
                    : ruleSet.schedule_status === 'pending'
                      ? 'Scheduled'
                      : ruleSet.rule_set_status
                return (
                  <div className="tax-mapping-scheduled-item" key={ruleSet.id}>
                    <div className="tax-mapping-scheduled-copy">
                      <strong>{ruleSet.rule_set_code} v{ruleSet.version_number}</strong>
                      <span className={`tax-status-pill ${executed || ruleSet.rule_set_status === 'active' ? 'active' : 'inactive'}`}>
                        {statusLabel}
                      </span>
                      <small>
                        {ruleSet.effective_from ? `Effective ${new Date(ruleSet.effective_from).toLocaleString()}` : 'No effective time set'}
                        {ruleSet.schedule_status === 'pending' && !executed ? ' · awaiting effective time' : ''}
                      </small>
                    </div>
                    {ruleSet.schedule_status === 'pending' && !executed && ruleSet.schedule_id && (
                      <button
                        type="button"
                        className="tax-secondary-button"
                        onClick={() => void cancelMappingRuleSetSchedule(ruleSet)}
                        disabled={mappingSaving}
                      >Cancel</button>
                    )}
                    <small className="tax-mapping-scheduled-rules">
                      {mappingRules.filter((rule) => rule.rule_set_id === ruleSet.id).length} rules
                    </small>
                  </div>
                )
              }) : <div className="tax-mapping-empty">No scheduled tax changes yet.</div>
            )}
          </article>

        </div>
      )}

      {page === 'calculation' && (
        <article className="tax-content-card tax-calculation-card">
          <div className="tax-card-title"><div><Calculator size={18}/><h3>GST Calculation Example</h3></div></div>
          <div className="tax-calculation"><div><span>Product</span><strong>Product C</strong></div><div><span>Price (Excl. Tax)</span><strong>₹1,000.00</strong></div><div><span>GST Rate</span><strong>18%</strong></div><div><span>CGST (9%)</span><strong>₹90.00</strong></div><div><span>SGST (9%)</span><strong>₹90.00</strong></div><div className="total"><span>Total Amount</span><strong>₹1,180.00</strong></div></div>
        </article>
      )}

      {page === 'reports' && (
        <div className="tax-page-grid two">
          <article className="tax-content-card">
            <div className="tax-card-title"><div><Settings size={18}/><h3>Business Tax Settings</h3></div></div>
            {['country','state','region','tax_registration_number','registration_type','tax_jurisdiction','place_of_supply','timezone_name'].map((key)=><label className="tax-setting-row" key={key}><span>{key.replaceAll('_',' ')}</span><input value={String(settings[key]??'')} disabled={!canManage} onChange={(event)=>setSettings((current)=>({...current,[key]:event.target.value}))}/></label>)}
            <div className="tax-setting-row tax-recoverable-setting">
              <div>
                <strong>{bengali ? 'ইনপুট ট্যাক্স ফেরতযোগ্য' : 'Input tax recoverable'}</strong>
                <small>
                  {bengali
                    ? 'ফেরতযোগ্য ইনপুট ট্যাক্স স্টকের খরচের অংশ নয়।'
                    : 'When enabled, recoverable input tax is excluded from inventory cost.'}
                </small>
              </div>
              <div className="tax-recoverable-control">
                <span>{settings.input_tax_recoverable === true
                  ? (bengali ? 'হ্যাঁ' : 'Yes')
                  : (bengali ? 'না' : 'No')}</span>
                <label className="tax-switch">
                  <input
                    type="checkbox"
                    aria-label={bengali ? 'ইনপুট ট্যাক্স ফেরতযোগ্য' : 'Input tax recoverable'}
                    checked={settings.input_tax_recoverable === true}
                    disabled={!canManage}
                    onChange={(event)=>setSettings((current)=>({
                      ...current,
                      input_tax_recoverable: event.target.checked,
                    }))}
                  />
                  <span />
                </label>
              </div>
            </div>
            <div className="tax-setting-row tax-recoverable-setting">
              <div>
                <strong>{bengali ? 'করসহ বিক্রয়মূল্য দেখান' : 'Show selling price with tax'}</strong>
                <small>
                  {bengali
                    ? 'সব গ্রাহকের Sales & POS বিক্রয়ে বিক্রয় কর প্রয়োগ হবে কি না তা নির্ধারণ করে।'
                    : 'Controls whether selling tax is charged on Sales & POS orders for every customer.'}
                </small>
              </div>
              <div className="tax-recoverable-control">
                <span>{settings.show_selling_price_with_tax === true
                  ? (bengali ? 'হ্যাঁ' : 'Yes')
                  : (bengali ? 'না' : 'No')}</span>
                <label className="tax-switch">
                  <input
                    type="checkbox"
                    aria-label={bengali ? 'করসহ বিক্রয়মূল্য দেখান' : 'Show selling price with tax'}
                    checked={settings.show_selling_price_with_tax === true}
                    disabled={!canManage}
                    onChange={(event)=>setSettings((current)=>({
                      ...current,
                      show_selling_price_with_tax: event.target.checked,
                    }))}
                  />
                  <span />
                </label>
              </div>
            </div>
            {canManage&&<button className="tax-primary-button tax-save" onClick={saveSettings}>Update Settings</button>}
          </article>
          <article className="tax-content-card">
            <div className="tax-card-title"><div><FileText size={18}/><h3>Tax Sales Report</h3></div></div>
            {salesReport ? <div className="tax-report-cards">{((salesReport.tax_summary as unknown[])||[]).map((row,index)=>{const item=row as Record<string,unknown>;return <div key={index}><span>{String(item.tax_name??item.tax_code)}</span><strong>₹{Number(item.tax_amount??0).toFixed(2)}</strong><small>{String(item.snapshot_count??0)} snapshots</small></div>})}</div> : <div className="tax-empty">No sales tax report data.</div>}
            <div className="tax-ready"><span>✓</span><strong>Tax System Ready</strong><small>{audit.length} audit records · {schedules.length} schedules</small></div>
          </article>
        </div>
      )}
    </section>
  )
}
