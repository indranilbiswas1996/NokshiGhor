import { useState, type ChangeEvent } from 'react'
import { isAxiosError } from 'axios'
import { Building2, Camera, Mail, Pencil, Phone, Save, ShieldCheck, UserRound, X } from 'lucide-react'
import { ownerApi } from '../api/owner'
import type { Business, User } from '../types/auth'
import { readProfilePicture } from '../utils/profilePicture'
import './ProfilePage.css'

interface ProfilePageProps {
  bengali: boolean
  user: User | null
  business: Business
  onProfileUpdated: (profile: {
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

export default function ProfilePage({
  bengali,
  user,
  business,
  onProfileUpdated,
}: ProfilePageProps) {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [profilePicture, setProfilePicture] = useState<string | null>(null)

  if (!user) {
    return <section className="profile-page"><div className="profile-loading">{bengali ? 'প্রোফাইল লোড হচ্ছে…' : 'Loading profile…'}</div></section>
  }

  const initials = user.full_name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
  const roleName = user.is_super_admin
    ? 'Super Admin'
    : business.role_name.replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase())

  const openEditor = () => {
    setFullName(user.full_name)
    setPhone(user.phone ?? '')
    setProfilePicture(user.profile_picture)
    setError('')
    setEditing(true)
  }

  const choosePicture = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    try {
      setProfilePicture(await readProfilePicture(file))
      setError('')
    } catch (pictureError) {
      setError(getErrorMessage(pictureError))
    }
  }

  const saveProfile = async () => {
    if (!fullName.trim()) {
      setError(bengali ? 'সম্পূর্ণ নাম দিতে হবে।' : 'Full name is required.')
      return
    }

    const normalizedPhone = phone.trim()
    if (normalizedPhone && !/^[6-9]\d{9}$/.test(normalizedPhone)) {
      setError(
        bengali
          ? 'সঠিক ১০ সংখ্যার ভারতীয় মোবাইল নম্বর দিন।'
          : 'Enter a valid 10-digit Indian mobile number.',
      )
      return
    }

    setSaving(true)
    setError('')
    try {
      const response = await ownerApi.updateMyProfile({
        full_name: fullName.trim(),
        phone: normalizedPhone || null,
        profile_picture: profilePicture,
      })
      onProfileUpdated({
        full_name: response.profile.full_name,
        phone: response.profile.phone,
        profile_picture: response.profile.profile_picture,
      })
      setEditing(false)
    } catch (updateError) {
      setError(getErrorMessage(updateError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="profile-page">
      <header className="profile-page-heading">
        <div>
          <div className="eyebrow">{bengali ? 'ব্যক্তিগত অ্যাকাউন্ট' : 'PERSONAL ACCOUNT'}</div>
          <h1>{bengali ? 'আমার প্রোফাইল' : 'My Profile'}</h1>
          <p>{bengali ? 'আপনার ব্যক্তিগত তথ্য দেখুন এবং পরিচালনা করুন।' : 'View and manage your personal information.'}</p>
        </div>
      </header>

      <article className="profile-card">
        <div className="profile-card-intro">
          <div className="profile-avatar-large">
            {user.profile_picture
              ? <img src={user.profile_picture} alt="" />
              : initials || <UserRound size={32} />}
          </div>
          <div className="profile-primary-info">
            <h2>{user.full_name}</h2>
            <p><Mail size={15} />{user.email}</p>
            <span className="profile-role-badge"><ShieldCheck size={14} />{roleName}</span>
          </div>
          <button type="button" className="profile-edit-button" onClick={openEditor}>
            <Pencil size={15} />
            <span>{bengali ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}</span>
          </button>
        </div>

        <div className="profile-details">
          <div className="profile-detail">
            <span>{bengali ? 'সম্পূর্ণ নাম' : 'FULL NAME'}</span>
            <strong>{user.full_name}</strong>
          </div>
          <div className="profile-detail">
            <span>{bengali ? 'ইমেইল ঠিকানা' : 'EMAIL ADDRESS'}</span>
            <strong>{user.email}</strong>
          </div>
          <div className="profile-detail">
            <span>{bengali ? 'ফোন নম্বর' : 'PHONE NUMBER'}</span>
            <strong className={user.phone ? '' : 'profile-detail-muted'}>
              <Phone size={15} />{user.phone || (bengali ? 'যোগ করা হয়নি' : 'Not added')}
            </strong>
          </div>
          <div className="profile-detail">
            <span>{bengali ? 'বর্তমান ব্যবসা' : 'CURRENT BUSINESS'}</span>
            <strong><Building2 size={15} />{business.business_name}</strong>
          </div>
        </div>
      </article>

      {editing && (
        <div className="profile-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !saving) setEditing(false)
        }}>
          <section className="profile-edit-modal" role="dialog" aria-modal="true" aria-labelledby="profile-edit-title">
            <header>
              <div>
                <h2 id="profile-edit-title">{bengali ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}</h2>
                <p>{bengali ? 'আপনার ব্যক্তিগত তথ্য আপডেট করুন।' : 'Update your personal information.'}</p>
              </div>
              <button type="button" className="profile-modal-close" onClick={() => setEditing(false)} disabled={saving} aria-label="Close">
                <X size={18} />
              </button>
            </header>

            {error && <div className="profile-form-error" role="alert">{error}</div>}

            <div className="profile-form">
              <label>
                <span>{bengali ? 'সম্পূর্ণ নাম' : 'Full Name'}</span>
                <input value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={150} />
              </label>
              <label>
                <span>{bengali ? 'ইমেইল' : 'Email'}</span>
                <input value={user.email} readOnly />
              </label>
              <label>
                <span>{bengali ? 'ফোন নম্বর' : 'Phone Number'}</span>
                <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={30} />
              </label>
              <label>
                <span>{bengali ? 'প্রোফাইল ছবি (সর্বোচ্চ ৫০ KB)' : 'Profile Picture (max 50 KB)'}</span>
                <span className="profile-picture-control">
                  <Camera size={16} />
                  <span>{bengali ? 'ছবি নির্বাচন করুন' : 'Choose an image'}</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void choosePicture(event)} disabled={saving} />
                </span>
                <small>JPEG, PNG, or WebP. Maximum file size: 50 KB.</small>
                {profilePicture && (
                  <span className="profile-picture-preview">
                    <img src={profilePicture} alt={bengali ? 'প্রোফাইল ছবির পূর্বরূপ' : 'Profile picture preview'} />
                    <button type="button" onClick={() => setProfilePicture(null)} disabled={saving}>
                      <X size={14} />{bengali ? 'ছবি সরান' : 'Remove picture'}
                    </button>
                  </span>
                )}
              </label>
            </div>

            <footer>
              <button type="button" className="profile-cancel-button" onClick={() => setEditing(false)} disabled={saving}>
                {bengali ? 'বাতিল' : 'Cancel'}
              </button>
              <button type="button" className="profile-save-button" onClick={() => void saveProfile()} disabled={saving}>
                <Save size={15} />{saving ? (bengali ? 'সংরক্ষণ হচ্ছে…' : 'Saving…') : (bengali ? 'পরিবর্তন সংরক্ষণ' : 'Save Changes')}
              </button>
            </footer>
          </section>
        </div>
      )}
    </section>
  )
}
