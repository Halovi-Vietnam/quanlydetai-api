import { DateTime } from 'luxon'

/** Người dùng nhập hạn theo ngày Việt Nam, còn server thường chạy TZ=UTC. */
export const VN_ZONE = 'Asia/Ho_Chi_Minh'

/**
 * Cuối ngày theo giờ Việt Nam.
 * Nhận 'YYYY-MM-DD' (hiểu là ngày Việt Nam) hoặc ISO có giờ (quy về ngày Việt Nam).
 */
export function endOfVnDay(value: string | DateTime): DateTime {
  const d =
    typeof value === 'string' ? DateTime.fromISO(value, { zone: VN_ZONE }) : value.setZone(VN_ZONE)
  return d.endOf('day')
}
