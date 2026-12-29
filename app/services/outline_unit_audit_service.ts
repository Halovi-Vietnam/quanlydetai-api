import OfficialAssignment from '#models/official_assignment'
import ProjectOutline from '#models/project_outline'
import ProposalRegistration from '#models/proposal_registration'
import ScientificProfile from '#models/scientific_profile'

/**
 * Rà đơn vị công tác của chủ nhiệm trên thuyết minh cũ so với đơn vị chốt ở M3 (M3-INT-05).
 * Chỉ đọc, không có chế độ ghi.
 */
export type PhanLoaiDonVi =
  /** Chưa có đơn vị, bổ sung được từ M3 */
  | 'THIEU'
  /** Đúng bằng tên cơ quan chủ quản mà API cũ (trước d540b60) tự điền */
  | 'SAI_CO_BANG_CHUNG'
  /** Khác M3 và đã lưu trên form: có thể do người dùng chọn, không ghi đè */
  | 'DA_LUU_KHAC'
  | 'CHUA_DU_CAN_CU'

export type KetQuaRaDonVi = {
  id: number
  code: string
  trangThai: string
  dangLuu: string | null
  donViM3: string | null
  phanLoai: PhanLoaiDonVi
  /** Chỉ bản nháp chưa gắn hợp đồng mới được xem xét sửa */
  duocXemXetSua: boolean
  canCu: string
}

const gon = (v?: string | null) => String(v || '').trim() || null

export default class OutlineUnitAuditService {
  static async ra(ids?: number[]): Promise<KetQuaRaDonVi[]> {
    const q = ProjectOutline.query().preload('projectProposal').orderBy('id', 'asc')
    if (ids) q.whereIn('id', ids)
    const ketQua: KetQuaRaDonVi[] = []
    for (const o of await q) {
      const dong = await this.danhGia(o)
      if (dong) ketQua.push(dong)
    }
    return ketQua
  }

  private static async danhGia(o: ProjectOutline): Promise<KetQuaRaDonVi | null> {
    const pi = o.principalInfo
    const dangLuu = pi ? gon(pi.organization) : gon(o.ownerUnit)
    const giao = await OfficialAssignment.query().where('danh_muc_id', o.projectProposalId).first()
    const chuId = Number(giao?.principalUserId ?? o.ownerId)
    const cungNguoi = chuId === Number(o.projectProposal?.ownerId)
    const don = giao && !cungNguoi ? await ProposalRegistration.find(giao.dangKyId) : null
    const donViM3 = gon(cungNguoi ? o.projectProposal?.ownerUnit : don?.ownerUnit)

    const tra = (phanLoai: PhanLoaiDonVi, canCu: string): KetQuaRaDonVi => ({
      id: Number(o.id),
      code: o.code,
      trangThai: o.status,
      dangLuu,
      donViM3,
      phanLoai,
      duocXemXetSua: o.status === 'THUYETMINH_DRAFT' && !o.activeContractId,
      canCu,
    })

    if (donViM3 && dangLuu === donViM3) return null
    if (!donViM3) return tra('CHUA_DU_CAN_CU', 'M3 không có đơn vị của chủ nhiệm')
    const hoSo = pi?.profileId ? await ScientificProfile.find(pi.profileId) : null
    if (pi && Number(hoSo?.userId) !== chuId) {
      return tra('CHUA_DU_CAN_CU', 'Chủ nhiệm đã lưu không xác định được là người được giao')
    }
    if (!dangLuu) return tra('THIEU', 'Đúng chủ nhiệm, chưa có đơn vị')
    if (pi && dangLuu === gon(hoSo?.organization)) {
      return tra('SAI_CO_BANG_CHUNG', 'Trùng tên cơ quan chủ quản trong hồ sơ khoa học')
    }
    return pi
      ? tra('DA_LUU_KHAC', 'Đơn vị đã lưu trên form khác M3')
      : tra('CHUA_DU_CAN_CU', 'Đơn vị lúc phân công khác đơn vị đề xuất')
  }
}
