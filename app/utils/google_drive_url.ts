/**
 * Chỉ chấp nhận URL Google Drive (https) — tránh chèn link độc hại.
 * Chuỗi rỗng = hợp lệ (khi đã có file).
 */
export function isGoogleDriveUrl(raw: string | null | undefined): boolean {
  const s = String(raw || '').trim()
  if (!s) return true
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:') return false
    const host = u.hostname.toLowerCase()
    return host === 'drive.google.com' || host === 'www.drive.google.com'
  } catch {
    return false
  }
}
