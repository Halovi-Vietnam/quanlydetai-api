import User from '#models/user'

/** Thứ tự như 01_user_seeder: số thứ tự n trong các seeder demo là tài khoản thứ n */
const EMAIL_MAU = ['admin', 'phongkh', 'hoidong', 'lanhdao', 'truongkhoa', 'ncv', 'cndt'].map(
  (ten) => `${ten}@university.edu.vn`
)

export const duocSeedDemo = () => process.env.SEED_DEMO === 'true'

/**
 * Dữ liệu demo chỉ nạp khi SEED_DEMO=true, để db:seed trên DB thật không lẫn dữ liệu giả.
 * Trả về hàm đổi số thứ tự tài khoản mẫu sang id thật; null thì seeder bỏ qua.
 */
export async function taiKhoanMau(): Promise<((n: number) => number) | null> {
  if (!duocSeedDemo()) return null
  const users = await User.query().whereIn('email', EMAIL_MAU)
  const ids = EMAIL_MAU.map((email) => users.find((u) => u.email === email)?.id)
  if (ids.includes(undefined)) {
    console.warn('[seed demo] Thiếu tài khoản mẫu của 01_user_seeder — bỏ qua')
    return null
  }
  return (n) => ids[n - 1]!
}
