import { DateTime } from 'luxon'
import { DATETIME_FORMAT } from '#constants/datetime_formats'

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

/**
 * Ngày Việt Nam của giá trị nhập, đặt ở 0h theo giờ server như các ngày khác trong DB.
 * Trình duyệt gửi 0h ngày 01/02 giờ Việt Nam thành 17:00Z ngày 31/01, lưu nguyên sẽ lùi 1 ngày.
 */
export function vnCalendarDay(value: string): DateTime | null {
  const d = DateTime.fromISO(value, { zone: VN_ZONE })
  return d.isValid ? DateTime.local(d.year, d.month, d.day) : null
}

/** Ngày giờ theo giờ Việt Nam, dùng khi in ra thông báo, email, biên bản. */
export const vnDateTime = (d: DateTime) => d.setZone(VN_ZONE).toFormat(DATETIME_FORMAT)
