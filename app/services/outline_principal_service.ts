import PersonalProfile from '#models/personal_profile'
import type ProjectOutline from '#models/project_outline'
import type { OutlinePrincipalInfo } from '#models/project_outline'
import type ProjectOutlineMember from '#models/project_outline_member'
import ScientificProfile from '#models/scientific_profile'
import Staff from '#models/staff'
import User from '#models/user'
import {
  getScientificProfileAcademicTitleLabel,
  getScientificProfileDegreeLabel,
} from '#constants/scientific_profile_catalog'

const chuanTen = (v?: string | null) =>
  String(v || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/** Khối Chủ nhiệm nhiệm vụ trên thuyết minh. */
export default class OutlinePrincipalService {
  static cungTen(a?: string | null, b?: string | null) {
    return !!chuanTen(a) && chuanTen(a) === chuanTen(b)
  }

  /** Thông tin chủ nhiệm theo hồ sơ khoa học hiện tại */
  static async tuHoSo(sci: ScientificProfile): Promise<OutlinePrincipalInfo> {
    const [personal, staff, user] = await Promise.all([
      PersonalProfile.query().where('user_id', sci.userId).first(),
      Staff.query().where('user_id', sci.userId).first(),
      User.query().where('id', sci.userId).preload('department').first(),
    ])

    const hocHam = getScientificProfileAcademicTitleLabel(sci.academicTitle) || ''
    const hocVi =
      getScientificProfileDegreeLabel(sci.degree) ||
      personal?.academicDegree ||
      staff?.professionalDegree ||
      ''
    const academicTitleDegree = [hocHam, hocVi].filter(Boolean).join(' / ') || null

    const gender = sci.gender || personal?.gender || staff?.gender || null
    const dateOfBirth =
      sci.dateOfBirth?.toISODate() ||
      personal?.dateOfBirth?.toISODate() ||
      staff?.dateOfBirth?.toISODate() ||
      null

    return {
      profileId: Number(sci.id),
      fullName: sci.fullName || personal?.fullName || staff?.fullName || null,
      identityNumber: personal?.identityNumber || staff?.identityNumber || null,
      dateOfBirth,
      gender,
      academicTitleDegree,
      professionalTitle:
        sci.currentTitle || personal?.professionalQualification || staff?.currentJob || null,
      position:
        sci.managementRole ||
        personal?.positionTitle ||
        staff?.positionTitle ||
        staff?.concurrentPosition ||
        null,
      phone: personal?.phone || sci.phone || staff?.phone || null,
      email:
        sci.workEmail || personal?.workEmail || personal?.personalEmail || staff?.email || null,
      // Ưu tiên đơn vị công tác (Khoa/Phòng) trước tên trường/cơ quan chủ quản
      organization:
        sci.departmentUnit?.name ||
        sci.faculty ||
        sci.department ||
        staff?.departmentName ||
        user?.department?.name ||
        user?.unit ||
        sci.organization ||
        null,
      workAddress:
        personal?.address ||
        staff?.currentAddress ||
        staff?.permanentAddress ||
        [sci.faculty, sci.departmentUnit?.name || sci.department].filter(Boolean).join(', ') ||
        null,
    }
  }

  /**
   * Khối chủ nhiệm để hiển thị, không ghi DB (M3-INT-05).
   * Bản đã lưu > đơn vị chốt ở M3 (owner_unit) > hồ sơ hiện tại.
   * Đơn vị chốt chỉ áp cho đúng tài khoản owner_id, không mượn cho người khác.
   */
  static async choThuyetMinh(
    outline: ProjectOutline,
    members: ProjectOutlineMember[]
  ): Promise<OutlinePrincipalInfo | null> {
    const daLuu = outline.principalInfo
    const donViChot = outline.ownerUnit?.trim() || null

    if (daLuu?.fullName || daLuu?.profileId) {
      if (daLuu.organization || !daLuu.profileId || outline.status !== 'THUYETMINH_DRAFT') {
        return daLuu
      }
      const hoSo = await ScientificProfile.find(daLuu.profileId)
      if (!hoSo || Number(hoSo.userId) !== Number(outline.ownerId)) return daLuu
      return { ...daLuu, organization: donViChot }
    }

    const chuNhiem = members.find((m) => m.role === 'PRINCIPAL')
    if (!chuNhiem) return null
    // Thiếu profileId: chỉ nối qua owner_id khi dòng thành viên đúng là chủ sở hữu
    if (!chuNhiem.profileId && !this.cungTen(chuNhiem.fullName, outline.ownerName)) return null

    const hoSo = await ScientificProfile.query()
      .where((q) => {
        if (chuNhiem.profileId) q.where('id', chuNhiem.profileId)
        else q.where('user_id', outline.ownerId)
      })
      .preload('departmentUnit')
      .first()
    if (hoSo) {
      const info = await this.tuHoSo(hoSo)
      if (Number(hoSo.userId) !== Number(outline.ownerId)) return info
      return {
        ...info,
        email: info.email || outline.ownerEmail,
        organization: donViChot || info.organization,
      }
    }
    if (chuNhiem.profileId) return null
    return {
      profileId: null,
      fullName: outline.ownerName,
      email: outline.ownerEmail,
      organization: donViChot,
    }
  }
}
