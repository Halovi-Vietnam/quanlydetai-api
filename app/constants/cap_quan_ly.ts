/** Nhãn cấp quản lý in trên biểu mẫu (cùng chữ với trang chủ và thông báo tuyển chọn) */
const NHAN_CAP_QUAN_LY: Record<string, string> = {
  CO_SO: 'Cấp cơ sở',
  TRUONG: 'Cấp Trường',
  BO: 'Cấp Bộ',
  NHA_NUOC: 'Cấp Nhà nước',
}

export function nhanCapQuanLy(level: string | null | undefined) {
  return NHAN_CAP_QUAN_LY[level || ''] ?? level ?? ''
}
