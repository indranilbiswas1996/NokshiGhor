const MAX_PRODUCT_IMAGE_BYTES = 1024 * 1024
const ACCEPTED_PRODUCT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function readProductImage(file: File): Promise<string> {
  if (!ACCEPTED_PRODUCT_IMAGE_TYPES.includes(file.type)) {
    return Promise.reject(new Error('Choose a JPEG, PNG, or WebP image.'))
  }
  if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
    return Promise.reject(new Error('Each product image must be no larger than 1 MiB.'))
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
