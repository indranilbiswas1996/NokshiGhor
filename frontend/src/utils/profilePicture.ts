const MAX_PROFILE_PICTURE_BYTES = 50 * 1024
const ACCEPTED_PROFILE_PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function readProfilePicture(file: File): Promise<string> {
  if (file.size > MAX_PROFILE_PICTURE_BYTES) {
    return Promise.reject(new Error('Profile picture must be no larger than 50 KB.'))
  }

  if (!ACCEPTED_PROFILE_PICTURE_TYPES.includes(file.type)) {
    return Promise.reject(new Error('Choose a JPEG, PNG, or WebP image.'))
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Unable to read the selected image.'))
    }
    reader.onerror = () => reject(new Error('Unable to read the selected image.'))
    reader.readAsDataURL(file)
  })
}
