import { useCallback, useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import {
  Users,
  UserRound,
  UserCheck,
  UserX,
  RefreshCw,
  LoaderCircle,
  Mail,
  Phone,
  ShieldCheck,
  UserPlus,
  X,
  Pencil,
  Save,
} from 'lucide-react'
import { ownerApi } from '../api/owner'
import type { Owner } from '../types/owner'
import './OwnerManagement.css'
import type { OwnerCreateRequest } from '../types/owner'
import { authApi } from '../api/auth'
import { useBranchAdminEmailLookup } from '../hooks/useBranchAdminEmailLookup'
import { readProfilePicture } from '../utils/profilePicture'
interface OwnerManagementProps {
  bengali?: boolean
  onProfileUpdated?: (profile: {
    full_name: string
    phone: string | null
    profile_picture: string | null
  }) => void
}
function getErrorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    return error.response?.data?.detail || error.message || 'Something went wrong.'
  }

  return error instanceof Error ? error.message : 'Something went wrong.'
}

export default function OwnerManagement({
  bengali = false,
  onProfileUpdated,
}: OwnerManagementProps) {
  const [owners, setOwners] = useState<Owner[]>([])
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [updatingMembershipId, setUpdatingMembershipId] = useState<string | null>(null)
  const [showEditProfile, setShowEditProfile] = useState(false)
  const [profileSubmitting, setProfileSubmitting] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [profileData, setProfileData] = useState({
    full_name: '',
    phone: '',
    profile_picture: null as string | null,
  })
  const [formData, setFormData] = useState<OwnerCreateRequest>({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    profile_picture: null,
  })
  const {
    normalizedEmail,
    lookup,
    lookupIsCurrent,
    existingUser,
    checking: emailChecking,
    error: emailLookupError,
    clearLookup,
  } = useBranchAdminEmailLookup(formData.email, showCreateForm)
  const loadOwners = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true)
    else setLoading(true)

    setError('')

    try {
      const response = await ownerApi.getOwners()
      setOwners(response.owners)
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])
  const handleCreateOwner = async () => {
    const existingActiveUser =
      lookupIsCurrent && existingUser && lookup?.is_active
    if (lookupIsCurrent && existingUser && !lookup?.is_active) {
      setError(
        bengali
          ? 'এই Email-এর Account inactive; এটি যোগ করা যাবে না।'
          : 'This email belongs to an inactive account and cannot be added.'
      )
      return
    }
    if (!formData.email.trim()) {
      setError(
        bengali
          ? 'Email অবশ্যই দিতে হবে।'
          : 'Email is required.'
      )
      return
    }
    if (!existingActiveUser && !formData.full_name.trim()) {
      setError(
        bengali
          ? 'নতুন Account-এর জন্য নাম দিতে হবে।'
          : 'Name is required for a new account.'
      )
      return
    }
    if (!existingActiveUser && !formData.password) {
      setError(
        bengali
          ? 'নতুন Account-এর জন্য Password দিতে হবে।'
          : 'Password is required for a new account.'
      )
      return
    }
    const phone = formData.phone?.trim() || ''

    if (phone && !/^[6-9]\d{9}$/.test(phone)) {
      setError(
        bengali
          ? 'সঠিক ১০ সংখ্যার ভারতীয় মোবাইল নম্বর দিন।'
          : 'Enter a valid 10-digit Indian mobile number.'
      )
      return
    }
    if (formData.password && formData.password.length < 8) {
      setError(
        bengali
          ? 'Password কমপক্ষে ৮ অক্ষরের হতে হবে।'
          : 'Password must be at least 8 characters.'
      )
      return
    }

    setSubmitting(true)
    setError('')
    setNotice('')

    try {
      const createdOwner = await ownerApi.createOwner(existingActiveUser ? {
        email: formData.email.trim().toLowerCase(),
        full_name: '',
        phone: null,
        password: null,
        profile_picture: formData.profile_picture,
      } : {
        ...formData,
        full_name: formData.full_name.trim(),
        email: normalizedEmail,
        phone: formData.phone?.trim() || null,
        password: formData.password || null,
      })

      setNotice(
        bengali
          ? `${createdOwner.full_name} কে মালিক হিসেবে যোগ করা হয়েছে।`
          : `${createdOwner.full_name} was added as an Owner.`
      )
      setFormData({
        full_name: '',
        email: '',
        phone: '',
        password: '',
        profile_picture: null,
      })

      setShowCreateForm(false)
      await loadOwners()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleProfilePictureFile = async (
    file: File,
    updatePicture: (picture: string) => void,
    reportError: (message: string) => void,
  ) => {
    try {
      updatePicture(await readProfilePicture(file))
      reportError('')
    } catch (err) {
      reportError(getErrorMessage(err))
    }
  }

  const handleOwnerStatusChange = async (owner: Owner) => {
  const nextStatus = owner.status === 'active' ? 'inactive' : 'active'

  const confirmed = window.confirm(
    bengali
      ? nextStatus === 'inactive'
        ? 'এই মালিককে নিষ্ক্রিয় করতে চান?'
        : 'এই মালিককে আবার সক্রিয় করতে চান?'
      : nextStatus === 'inactive'
        ? `Deactivate ${owner.full_name}?`
        : `Reactivate ${owner.full_name}?`
  )

  if (!confirmed) return

  setUpdatingMembershipId(owner.membership_id)
  setError('')

  try {
    await ownerApi.setOwnerStatus(owner.membership_id, {
      status: nextStatus,
    })
    await loadOwners(true)
  } catch (err) {
    setError(getErrorMessage(err))
  } finally {
    setUpdatingMembershipId(null)
  }
}

  const handleEditProfile = (owner: Owner) => {
    setProfileData({
      full_name: owner.full_name,
      phone: owner.phone || '',
      profile_picture: owner.profile_picture,
    })
    setShowEditProfile(true)
    setProfileError('')
  }

  
  const handleSaveProfile = async () => {
    if (!profileData.full_name.trim()) {
      setProfileError(
        bengali ? 'সম্পূর্ণ নাম দিতে হবে।' : 'Full name is required.'
      )
      return
    }

    const phone = profileData.phone.trim()

    if (phone && !/^[6-9]\d{9}$/.test(phone)) {
      setProfileError(
        bengali
          ? 'সঠিক ১০ সংখ্যার ভারতীয় মোবাইল নম্বর দিন।'
          : 'Enter a valid 10-digit Indian mobile number.'
      )
      return
    }

    setProfileSubmitting(true)
    setProfileError('')

    try {
      const response = await ownerApi.updateMyProfile({
        full_name: profileData.full_name.trim(),
        phone: phone || null,
        profile_picture: profileData.profile_picture,
      })

      onProfileUpdated?.({
        full_name: response.profile.full_name,
        phone: response.profile.phone,
        profile_picture: response.profile.profile_picture,
      })
      setShowEditProfile(false)
      await loadOwners(true)
    } catch (err) {
      setProfileError(getErrorMessage(err))
    } finally {
      setProfileSubmitting(false)
    }
  }


  useEffect(() => {
    let mounted = true

    authApi.getProfile()
      .then((user) => {
        if (mounted) {
          setCurrentUserId(user.id)
        }
      })
      .catch((err) => {
        if (mounted) {
          setError(getErrorMessage(err))
        }
      })

    return () => {
      mounted = false
    }
  }, [])
  useEffect(() => {
    void loadOwners()
  }, [loadOwners])

  const activeOwners = owners.filter((owner) => owner.status === 'active').length
  const inactiveOwners = owners.length - activeOwners

  const formatDate = (value: string) => {
    return new Date(value).toLocaleDateString(
      bengali ? 'bn-IN' : 'en-IN',
      { day: '2-digit', month: 'short', year: 'numeric' }
    )
  }

  if (loading) {
    return (
      <div className="owner-loading">
        <LoaderCircle className="owner-spin" size={24} />
        <span>{bengali ? 'মালিকদের তথ্য লোড হচ্ছে...' : 'Loading owners...'}</span>
      </div>
    )
  }

  return (
    <section className="owner-page">
      <div className="owner-heading">
        <div>
          <div className="owner-eyebrow">
            {bengali ? 'ব্যবসা পরিচালনা' : 'BUSINESS MANAGEMENT'}
          </div>
          <h2>
            <Users size={24} />
            {bengali ? 'মালিক ব্যবস্থাপনা' : 'Owner Management'}
          </h2>
          <p>
            {bengali
              ? 'এই ব্যবসার মালিক এবং তাদের সদস্যপদের অবস্থা দেখুন।'
              : 'View the owners and their membership status for this business.'}
          </p>
        </div>
        <div className="owner-heading-actions">
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              if (showCreateForm) clearLookup()
              else setFormData({ full_name: '', email: '', phone: '', password: '', profile_picture: null })
              setShowCreateForm(!showCreateForm)
            }}
          >
            <UserPlus size={16} />
            {bengali ? 'নতুন মালিক যোগ করুন' : 'Add Owner'}
          </button>
          <button
            type="button"
            className="outline-button owner-refresh"
            onClick={() => void loadOwners(true)}
            disabled={refreshing}
          >
            <RefreshCw size={16} className={refreshing ? 'owner-spin' : ''} />
            {bengali ? 'রিফ্রেশ' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="owner-alert" role="alert">
          {error}
          <button onClick={() => void loadOwners()}>Retry</button>
        </div>
      )}
      {notice && (
        <div className="owner-success-alert" role="status">
          {notice}
        </div>
      )}

      {showCreateForm && (
        <div className="owner-create-card">
          <div className="owner-create-heading">
            <div>
              <h3>{bengali ? 'নতুন মালিক যোগ করুন' : 'Add New Owner'}</h3>
              <p>
                {bengali
                  ? 'নতুন মালিকের তথ্য পূরণ করুন।'
                  : 'Enter the new owner\'s details.'}
              </p>
            </div>
            <button
              type="button"
              className="owner-close-button"
              onClick={() => {
                clearLookup()
                setShowCreateForm(false)
              }}
            >
              <X size={18} />
            </button>
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault()
              void handleCreateOwner()
            }}
            className="owner-create-form"
          >
            <label>
              Email *
              <input
                type="email"
                value={formData.email}
                onChange={(event) => {
                  if (existingUser) {
                    setFormData((previous) => ({
                      ...previous,
                      full_name: '',
                      phone: '',
                      password: '',
                    }))
                  }
                  setFormData((previous) => ({
                    ...previous,
                    email: event.target.value,
                  }))
                  clearLookup()
                }}
                placeholder="owner@example.com"
                required
              />
            </label>

            {emailChecking && (
              <p className="owner-form-hint">
                {bengali ? 'Email যাচাই হচ্ছে...' : 'Checking email...'}
              </p>
            )}

            {lookupIsCurrent && existingUser && lookup?.is_active && (
              <p className="owner-form-hint">
                {bengali
                  ? 'এই Email-এর Active account আছে। নাম, ফোন এবং Password লাগবে না।'
                  : 'Existing active account found. Name, phone, and password are not needed.'}
              </p>
            )}

            {lookupIsCurrent && existingUser && !lookup?.is_active && (
              <p className="owner-form-hint">
                {bengali
                  ? 'এই Email inactive Account-এর। এটি যোগ করা যাবে না।'
                  : 'This email belongs to an inactive account and cannot be added.'}
              </p>
            )}

            {emailLookupError && (
              <p className="owner-form-hint">{emailLookupError}</p>
            )}

            {!existingUser && (
              <>
                <label>
                  {bengali ? 'সম্পূর্ণ নাম *' : 'Full Name *'}
                  <input
                    type="text"
                    value={formData.full_name}
                    onChange={(event) =>
                      setFormData({ ...formData, full_name: event.target.value })
                    }
                    placeholder="Enter full name"
                    required
                  />
                </label>

                <label>
                  {bengali ? 'ফোন নম্বর' : 'Phone Number'}
                  <input
                    type="tel"
                    value={formData.phone || ''}
                    onChange={(event) =>
                      setFormData({ ...formData, phone: event.target.value })
                    }
                    placeholder="Phone number"
                  />
                </label>
              </>
            )}

            <label>
              {bengali ? 'প্রোফাইল ছবি (ঐচ্ছিক, সর্বোচ্চ ৫০ KB)' : 'Profile Picture (Optional, max 50 KB)'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) {
                    void handleProfilePictureFile(
                      file,
                      (picture) => setFormData((previous) => ({
                        ...previous,
                        profile_picture: picture,
                      })),
                      setError,
                    )
                  }
                  event.target.value = ''
                }}
                aria-describedby="new-owner-picture-hint"
              />
              <small id="new-owner-picture-hint">JPEG, PNG, or WebP. Maximum file size: 50 KB.</small>
              {formData.profile_picture && (
                <span className="owner-picture-preview-wrap">
                  <img className="owner-picture-preview" src={formData.profile_picture} alt="Profile preview" />
                  <button
                    type="button"
                    className="owner-profile-cancel"
                    onClick={() => setFormData((previous) => ({ ...previous, profile_picture: null }))}
                  >
                    <X size={14} /> Remove picture
                  </button>
                </span>
              )}
            </label>

            {!existingUser && (
              <>
                <label>
                  {bengali ? 'Password *' : 'Password *'}
                  <input
                    type="password"
                    value={formData.password || ''}
                    onChange={(event) =>
                      setFormData({ ...formData, password: event.target.value })
                    }
                    placeholder="Minimum 8 characters"
                    minLength={8}
                    required
                  />
                </label>

                <p className="owner-form-hint">
                  {bengali
                    ? 'নতুন Account-এর জন্য নাম এবং Password লাগবে।'
                    : 'A new account requires a name and password.'}
                </p>
              </>
            )}

            <button
              type="submit"
              className="owner-submit-button"
              disabled={
                submitting ||
                emailChecking ||
                (lookupIsCurrent && existingUser && !lookup?.is_active)
              }
            >
              {submitting
                ? (bengali ? 'যোগ হচ্ছে...' : 'Adding...')
                : (bengali ? 'মালিক যোগ করুন' : 'Create Owner')}
            </button>
          </form>
        </div>
      )}

      <div className="owner-summary">
        <div className="owner-summary-card">
          <div className="owner-summary-icon total">
            <Users size={21} />
          </div>
          <div>
            <span>{bengali ? 'মোট মালিক' : 'Total Owners'}</span>
            <strong>{owners.length}</strong>
          </div>
        </div>

        <div className="owner-summary-card">
          <div className="owner-summary-icon active">
            <UserCheck size={21} />
          </div>
          <div>
            <span>{bengali ? 'সক্রিয় মালিক' : 'Active Owners'}</span>
            <strong>{activeOwners}</strong>
          </div>
        </div>

        <div className="owner-summary-card">
          <div className="owner-summary-icon inactive">
            <UserX size={21} />
          </div>
          <div>
            <span>{bengali ? 'নিষ্ক্রিয় মালিক' : 'Inactive Owners'}</span>
            <strong>{inactiveOwners}</strong>
          </div>
        </div>
      </div>

      <div className="owner-card">
        <div className="owner-card-heading">
          <div>
            <h3>{bengali ? 'মালিকদের তালিকা' : 'Owners List'}</h3>
            <span>
              {bengali
                ? 'এই ব্যবসার সঙ্গে যুক্ত মালিকরা'
                : 'Owners associated with this business'}
            </span>
          </div>
          <span className="owner-count">
            {owners.length} {bengali ? 'জন' : 'Owner(s)'}
          </span>
        </div>

        {owners.length === 0 ? (
          <div className="owner-empty">
            <UserRound size={34} />
            <strong>
              {bengali ? 'কোনো মালিক পাওয়া যায়নি' : 'No owners found'}
            </strong>
          </div>
        ) : (
          <div className="owner-list">
            {owners.map((owner) => (
              <div className="owner-list-item" key={owner.membership_id}>
                <div className="owner-avatar">
                  {owner.profile_picture ? (
                    <img src={owner.profile_picture} alt="" />
                  ) : (
                    owner.full_name.trim().charAt(0).toUpperCase()
                  )}
                </div>

                <div className="owner-details">
                  <div className="owner-name-row">
                    <strong>{owner.full_name}</strong>
                    <span className={`owner-status ${owner.status}`}>
                      {owner.status === 'active'
                        ? (bengali ? 'সক্রিয়' : 'Active')
                        : (bengali ? 'নিষ্ক্রিয়' : 'Inactive')}
                    </span>
                  </div>

                  <div className="owner-contact">
                    <span><Mail size={14} /> {owner.email}</span>
                    {owner.phone && (
                      <span><Phone size={14} /> {owner.phone}</span>
                    )}
                  </div>
                  
                {currentUserId && owner.user_id === currentUserId && (
                  <button
                    type="button"
                    className="owner-edit-action"
                    onClick={() => handleEditProfile(owner)}
                  >
                    <Pencil size={14} />
                    {bengali ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}
                  </button>
                )}

                  <small>
                    <ShieldCheck size={13} />
                    {bengali ? 'সদস্য হয়েছেন: ' : 'Member since: '}
                    {formatDate(owner.created_at)}
                  </small>
                                    {currentUserId && owner.user_id !== currentUserId && (
                    <button
                      type="button"
                      className="owner-status-action"
                      onClick={() => void handleOwnerStatusChange(owner)}
                      disabled={updatingMembershipId === owner.membership_id}
                    >
                      {updatingMembershipId === owner.membership_id
                        ? (bengali ? 'অপেক্ষা করুন...' : 'Please wait...')
                        : owner.status === 'active'
                          ? (bengali ? 'নিষ্ক্রিয় করুন' : 'Deactivate')
                          : (bengali ? 'আবার সক্রিয় করুন' : 'Reactivate')}
                    </button>
                  )}
                </div>

                {currentUserId && owner.user_id === currentUserId && showEditProfile && (
                  <div
                    className="owner-modal-overlay"
                    onClick={() => {
                      if (!profileSubmitting) {
                        setShowEditProfile(false)
                        setProfileError('')
                      }
                    }}
                  >
                    <div
                      className="owner-profile-modal"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="owner-profile-modal-title"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="owner-modal-header">
                        <div>
                          <h3 id="owner-profile-modal-title">
                            {bengali ? 'প্রোফাইল সম্পাদনা' : 'Edit Your Profile'}
                          </h3>
                          <p>
                            {bengali
                              ? 'আপনার ব্যক্তিগত তথ্য আপডেট করুন।'
                              : 'Update your personal information.'}
                          </p>
                        </div>

                        <button
                          type="button"
                          className="owner-close-button"
                          onClick={() => {
                            setShowEditProfile(false)
                            setProfileError('')
                          }}
                          disabled={profileSubmitting}
                        >
                          <X size={18} />
                        </button>
                      </div>

                      {profileError && (
                        <div className="page-notice" role="alert">
                          {profileError}
                        </div>
                      )}

                      <div className="owner-profile-edit">
                        <label>
                          {bengali ? 'সম্পূর্ণ নাম' : 'Full Name'}
                          <input
                            type="text"
                            value={profileData.full_name}
                            onChange={(e) =>
                              setProfileData((prev) => ({
                                ...prev,
                                full_name: e.target.value,
                              }))
                            }
                            maxLength={150}
                          />
                        </label>

                        <label>
                          {bengali ? 'ফোন নম্বর' : 'Phone Number'}
                          <input
                            type="tel"
                            value={profileData.phone}
                            onChange={(e) =>
                              setProfileData((prev) => ({
                                ...prev,
                                phone: e.target.value,
                              }))
                            }
                            maxLength={30}
                          />
                        </label>

                        <label>
                          {bengali ? 'প্রোফাইল ছবি (ঐচ্ছিক, সর্বোচ্চ ৫০ KB)' : 'Profile Picture (Optional, max 50 KB)'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(event) => {
                              const file = event.target.files?.[0]
                              if (file) {
                                void handleProfilePictureFile(
                                  file,
                                  (picture) => setProfileData((previous) => ({
                                    ...previous,
                                    profile_picture: picture,
                                  })),
                                  setProfileError,
                                )
                              }
                              event.target.value = ''
                            }}
                            aria-describedby="edit-owner-picture-hint"
                            disabled={profileSubmitting}
                          />
                          <small id="edit-owner-picture-hint">JPEG, PNG, or WebP. Maximum file size: 50 KB.</small>
                          {profileData.profile_picture && (
                            <span className="owner-picture-preview-wrap">
                              <img className="owner-picture-preview" src={profileData.profile_picture} alt="Profile preview" />
                              <button
                                type="button"
                                className="owner-profile-cancel"
                                onClick={() => setProfileData((previous) => ({ ...previous, profile_picture: null }))}
                                disabled={profileSubmitting}
                              >
                                <X size={14} /> Remove picture
                              </button>
                            </span>
                          )}
                        </label>

                        <label>
                          Email
                          <input
                            type="email"
                            value={owner.email}
                            readOnly
                            disabled
                          />
                        </label>
                      </div>

                      <div className="owner-profile-actions">
                        <button
                          type="button"
                          className="owner-profile-cancel"
                          onClick={() => {
                            setShowEditProfile(false)
                            setProfileError('')
                          }}
                          disabled={profileSubmitting}
                        >
                          <X size={15} />
                          {bengali ? 'বাতিল' : 'Cancel'}
                        </button>

                        <button
                          type="button"
                          className="owner-profile-save"
                          onClick={handleSaveProfile}
                          disabled={profileSubmitting}
                        >
                          {profileSubmitting ? (
                            <LoaderCircle size={15} className="spin" />
                          ) : (
                            <Save size={15} />
                          )}
                          {bengali ? 'সংরক্ষণ করুন' : 'Save Changes'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
