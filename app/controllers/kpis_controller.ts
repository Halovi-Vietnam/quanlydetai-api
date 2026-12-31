import type { HttpContext } from '@adonisjs/core/http'
import Publication from '#models/publication'
import ScientificProfile from '#models/scientific_profile'
import KpiResult from '#models/kpi_result'
import KpiEngineService from '#services/kpi_engine_service'
import PermissionService from '#services/permission_service'
import ViewScopeService from '#services/view_scope_service'
import NckhDataReportColumnConfigService from '#services/nckh_data_report_column_config_service'
import NckhDataReportService from '#services/nckh_data_report_service'
import * as XLSX from 'xlsx'
import ExcelJS from 'exceljs'
import { DateTime } from 'luxon'
import { resolveKpiPeriodRange, khoangNamHoc, publicationTrongKhoangKy, type KpiPeriodRange } from '#utils/kpi_period_helper'
import { genderForPublicationAuthorRow } from '#utils/publication_author_api'
import { dungChiaTheoPhanTramDongGop } from '#services/kpi_engine/publication_strategy'

/** Lucid/Postgres bigInteger có thể là bigint — Number.isFinite(bigint) là false, phải ép về number. */
function toFinitePositiveInt(v: unknown): number | null {
  if (v == null || v === '') return null
  const n =
    typeof v === 'bigint'
      ? Number(v)
      : typeof v === 'number'
        ? v
        : Number(String(v).trim())
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.trunc(n)
}

function sameNumericId(a: unknown, b: unknown): boolean {
  if (a == null || b == null) return false
  return Number(a) === Number(b)
}

function isFemaleGender(gender: string | null | undefined): boolean {
  const raw = (gender || '').trim()
  if (!raw) return false
  const upper = raw.toUpperCase()
  if (upper === 'FEMALE' || upper === 'NỮ' || upper === 'NU') return true
  const folded = raw
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toUpperCase()
  return folded === 'FEMALE' || folded === 'NU'
}

/**
 * Khoảng lọc báo cáo từ query:
 * - publishedFrom + publishedTo (ưu tiên; alias from_date/to_date)
 * - academic_year (legacy năm học)
 * - all=1 hoặc không có ngày → null (không lọc ngày)
 */
function resolveReportPeriod(request: HttpContext['request']): KpiPeriodRange | null {
  const allFlag = String(request.input('all', '') || '').trim()
  if (allFlag === '1' || allFlag.toLowerCase() === 'true') return null

  const from =
    String(request.input('publishedFrom', '') || request.input('from_date', '') || '').trim()
  const to =
    String(request.input('publishedTo', '') || request.input('to_date', '') || '').trim()
  if (from && to) {
    return resolveKpiPeriodRange(from, to)
  }

  const academicYear = String(request.input('academic_year', '') || '').trim()
  if (academicYear) {
    return khoangNamHoc(academicYear)
  }

  return null
}

function nhanKhoangKy(period: KpiPeriodRange | null): string {
  if (!period) return 'Tất cả'
  const a = period.from.toFormat('dd/MM/yyyy')
  const b = period.to.toFormat('dd/MM/yyyy')
  return `${a} – ${b}`
}

/** Hệ số điều chỉnh theo từng tác giả (nữ 1.2; kiêm nhiệm ngoài chia 2). */
function heSoTacGiaTheoDieuChinh(row: {
  isMultiAffiliationOutsideUdn: boolean
  isFemale: boolean
}): number {
  let factor = 1
  if (row.isMultiAffiliationOutsideUdn) factor *= 0.5
  if (row.isFemale) factor *= 1.2
  return Math.round(factor * 100) / 100
}

/**
 * Giờ lý thuyết một tác giả theo QĐ 1.3 (trước chia 2 kiêm nhiệm / ×1.2 nữ).
 * B: tổng giờ công trình sau B0×a; n: |chính ∪ liên hệ|; p: tổng tác giả.
 */
function gioMotTacGiaTheoQD(
  B: number,
  n: number,
  p: number,
  tongTacGia: number,
  isTopAuthor: boolean,
  isCorresponding: boolean
): number {
  if (!(B > 0) || n < 1 || p < 1) return 0
  const trongNhomChinh = isTopAuthor || isCorresponding
  const tinhNhuChinh = trongNhomChinh || tongTacGia === 1
  const raw = tinhNhuChinh ? B / (3 * n) + (2 * B) / (3 * p) : (2 * B) / (3 * p)
  return Math.round(raw * 100) / 100
}

/**
 * Tác giả được tính giờ: trong ĐHĐN (UDN_ONLY), kiêm nhiệm trong/ngoài (MIXED)
 * và cả Đơn vị khác (OUTSIDE) — theo yêu cầu nghiệp vụ vẫn quy đổi giờ/điểm cho tác giả ngoài.
 */
function duocTinhTheoMuc15(affiliationType: string): boolean {
  return (
    affiliationType === 'UDN_ONLY' ||
    affiliationType === 'MIXED' ||
    affiliationType === 'OUTSIDE'
  )
}

/** Tách họ tên: phần "tên" là từ cuối cùng, phần còn lại là họ - tên đệm. */
function tachHoTen(fullName: string): { hoTenDem: string; ten: string } {
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { hoTenDem: '', ten: '' }
  if (parts.length === 1) return { hoTenDem: '', ten: parts[0] }
  const ten = parts[parts.length - 1]
  const hoTenDem = parts.slice(0, -1).join(' ')
  return { hoTenDem, ten }
}

const COLLATOR_VI = new Intl.Collator('vi', { sensitivity: 'base' })

/** Quyền xem báo cáo thống kê NCKH. */
async function userCoQuyenXemBaoCao(userId: number): Promise<boolean> {
  const reportPerms = [
    'report.view',
    'report.view_department',
    'report.view_all',
    'report.export',
    'dashboard.view_department',
    'dashboard.view_all',
  ]
  for (const code of reportPerms) {
    if (await PermissionService.userHasPermission(userId, code)) return true
  }
  return false
}

/** Quyền cấu hình cột báo cáo (admin / xuất báo cáo). */
async function userCoQuyenCauHinhCot(userId: number): Promise<boolean> {
  if (await PermissionService.userHasPermission(userId, 'user.view')) return true
  if (await PermissionService.userHasPermission(userId, 'report.export')) return true
  return false
}

/**
 * API KPI: xem KPI giảng viên, breakdown publication, recalculate theo năm học.
 */
export default class KpisController {
  /**
   * GET /api/kpis/teachers/:profileId
   * Query: from_date, to_date (YYYY-MM-DD). Mặc định: năm tài chính hiện tại (từ 01/04).
   * academic_year (cũ) vẫn nhận nhưng không dùng để lọc — ưu tiên from_date/to_date.
   */
  async teachersShow({ params, request, response }: HttpContext) {
    const profileId = toFinitePositiveInt(params.profileId)
    if (profileId == null) {
      return response.badRequest({ success: false, message: 'profileId không hợp lệ.' })
    }

    const period = resolveKpiPeriodRange(
      request.input('from_date'),
      request.input('to_date')
    )

    const result = await KpiEngineService.calculateTeacherKpi(profileId, period)
    const cached = await KpiResult.query()
      .where('profile_id', profileId)
      .where('academic_year', period.fromDate)
      .first()

    return response.ok({
      success: true,
      data: {
        profileId: result.profileId,
        periodFrom: result.periodFrom,
        periodTo: result.periodTo,
        fromDate: result.periodFrom,
        toDate: result.periodTo,
        totalHours: result.totalHours,
        totalPoints: result.totalPoints,
        metQuota: result.metQuota,
        quota: result.quota,
        breakdown: result.breakdown,
        allWarnings: result.allWarnings,
        cachedAt: cached?.updatedAt?.toISO() ?? null,
      },
    })
  }

  /**
   * GET /api/kpis/publications/:id/breakdown
   * Query: profile_id (optional) — profile cần tính giờ. Mặc định = publication.profileId.
   */
  async publicationsBreakdown({ auth, params, request, response }: HttpContext) {
    const pubId = toFinitePositiveInt(params.id)
    if (pubId == null) {
      return response.badRequest({ success: false, message: 'id không hợp lệ.' })
    }

    const publication = await Publication.query()
      .where('id', pubId)
      .preload('researchOutputType')
      .preload('publicationAuthors', (q) => q.preload('profile').preload('student'))
      .first()
    if (!publication) {
      return response.notFound({ success: false, message: 'Không tìm thấy công bố.' })
    }

    const ownerPubProfileId = toFinitePositiveInt(publication.profileId)

    const user = auth.use('api').user!
    const duocXem = await ViewScopeService.nguoiXemDuocHoSo(user)
    if (duocXem && !(await PermissionService.userHasPermission(user.id, 'publication.view'))) {
      const chu = ownerPubProfileId ? await ScientificProfile.find(ownerPubProfileId) : null
      const lienQuan = [chu, ...publication.publicationAuthors.map((a) => a.profile)]
      if (!lienQuan.some((p) => p && duocXem.includes(Number(p.userId)))) {
        return response.forbidden({ success: false, message: 'Bạn không có quyền xem công bố này.' })
      }
    }

    const profileIdParam = request.input('profile_id', '') as string
    const fromQuery =
      profileIdParam != null && String(profileIdParam).trim() !== ''
        ? toFinitePositiveInt(profileIdParam)
        : null
    const profileId = fromQuery ?? ownerPubProfileId ?? null

    const profile = profileId != null ? await ScientificProfile.find(profileId) : null
    let isFemale = isFemaleGender(profile?.gender)
    if (!isFemale && profileId != null) {
      const rowOfViewer = publication.publicationAuthors.find(
        (a) => a.profileId != null && sameNumericId(a.profileId, profileId)
      )
      if (rowOfViewer?.profile) {
        isFemale = isFemaleGender(rowOfViewer.profile.gender)
      } else if (rowOfViewer) {
        isFemale = isFemaleGender(genderForPublicationAuthorRow(rowOfViewer))
      }
    }

    const output = {
      type: 'PUBLICATION' as const,
      publication: {
        id: toFinitePositiveInt(publication.id)!,
        ownerProfileId: ownerPubProfileId ?? profileId ?? 0,
        researchOutputTypeId: publication.researchOutputTypeId,
        hdgsnnScore: publication.hdgsnnScore != null ? Number(publication.hdgsnnScore) : null,
        acceptanceGrade: publication.acceptanceGrade ?? null,
      },
      authors: publication.publicationAuthors.map((a) => ({
        profileId: a.profileId != null ? toFinitePositiveInt(a.profileId) : null,
        fullName: a.fullName,
        isTopAuthor: a.isTopAuthor,
        isCorresponding: a.isCorresponding,
        affiliationType: a.affiliationType,
        isMultiAffiliationOutsideUdn: a.isMultiAffiliationOutsideUdn,
        contributionPercent: a.contributionPercent != null ? Number(a.contributionPercent) : null,
      })),
    }
    const result = await KpiEngineService.calculateOutputHours(output, {
      profileId: profileId ?? 0,
      academicYear: '',
      isFemale,
      profileFullName: profile?.fullName ?? null,
    })

    const details = (result.details || {}) as Record<string, unknown>
    const B0 = typeof details.B0 === 'number' ? details.B0 : 0
    const P0 = typeof details.P0 === 'number' ? details.P0 : 0
    const n = typeof details.n === 'number' ? details.n : 0
    const p = typeof details.p === 'number' ? details.p : 0
    const ruleKindRaw = details.ruleKind
    const ruleKind = typeof ruleKindRaw === 'string' && ruleKindRaw.trim() ? ruleKindRaw.trim() : null
    const aExcelRaw = details.aExcel
    const aExcel =
      typeof aExcelRaw === 'number' && Number.isFinite(aExcelRaw) ? (aExcelRaw as number) : null
    const aReason = String(details.aReason ?? '')
    const aFactor = typeof details.aFactor === 'number' ? details.aFactor : 1
    const matchedFullName = String(details.matchedFullName ?? '')
    const B = typeof details.B === 'number' ? details.B : 0
    const Ppool = typeof details.P === 'number' ? details.P : 0
    const tongTacGia = publication.publicationAuthors.length
    // Mục 1.4: sản phẩm KH khác chia giờ theo % đóng góp thay vì công thức n/p.
    const leafCode = publication.researchOutputType?.code ?? null
    const dungPhanTram = dungChiaTheoPhanTramDongGop(leafCode, ruleKind)
    const tongPhanTram = publication.publicationAuthors.reduce(
      (s, a) => s + (a.contributionPercent != null ? Number(a.contributionPercent) : 0),
      0
    )
    const phanTramHopLe = Math.abs(tongPhanTram - 100) < 0.01
    const nTopAuthorsOnly = publication.publicationAuthors.filter((a) => a.isTopAuthor).length
    const nCorrespondingAuthors = publication.publicationAuthors.filter((a) => a.isCorresponding).length
    const nPrimaryOrCorrespondingAuthors = publication.publicationAuthors.filter(
      (a) => a.isTopAuthor || a.isCorresponding
    ).length

    const authorBreakdown = [...publication.publicationAuthors]
      .sort((a, b) => a.authorOrder - b.authorOrder)
      .map((a) => {
        const isViewerRow =
          profileId != null &&
          ((a.profileId != null && sameNumericId(a.profileId, profileId)) ||
            (matchedFullName.length > 0 &&
              a.fullName.trim().toLowerCase() === matchedFullName.trim().toLowerCase()))
        const rowIsFemale = isFemaleGender(genderForPublicationAuthorRow(a))
        let h = 0
        let pts = 0
        if (duocTinhTheoMuc15(a.affiliationType)) {
          if (dungPhanTram) {
            const pct = a.contributionPercent != null ? Number(a.contributionPercent) : null
            const pctRowHopLe = pct != null && pct > 0 && phanTramHopLe
            h = pctRowHopLe
              ? Math.round(B * (pct / 100) * 100) / 100
              : tongTacGia > 0
                ? Math.round((B / tongTacGia) * 100) / 100
                : 0
          } else {
            h = gioMotTacGiaTheoQD(B, n, p, tongTacGia, a.isTopAuthor, a.isCorresponding)
          }
          if (a.isMultiAffiliationOutsideUdn) {
            h = Math.round((h / 2) * 100) / 100
          }
          if (rowIsFemale) {
            h = Math.round(h * 1.2 * 100) / 100
          }
          // Điểm từng tác giả = giờ/600; làm tròn 4 chữ số thập phân để khớp P0 nhỏ (vd 21 giờ → 0,035 điểm), tránh nhầm với làm tròn 2 số.
          pts = Math.round((h / 600) * 10000) / 10000
        }
        return {
          authorName: a.fullName,
          authorOrder: a.authorOrder,
          isTopAuthor: a.isTopAuthor,
          isCorresponding: a.isCorresponding,
          convertedHours: h,
          convertedPoints: pts,
          isViewerRow,
          coefficient: heSoTacGiaTheoDieuChinh({
            isMultiAffiliationOutsideUdn: a.isMultiAffiliationOutsideUdn,
            isFemale: rowIsFemale,
          }),
        }
      })

    return response.ok({
      success: true,
      data: {
        publicationId: toFinitePositiveInt(publication.id)!,
        profileId,
        /** Giờ chuẩn B0 (từ rule; với MULTIPLY_A có thể đã = cột bảng × a) */
        baseHours: B0,
        /** Điểm danh mục P0 (trước chia tác giả) */
        basePoints: P0,
        /** Hệ số a mục 1.1 — chỉ có nghĩa với MULTIPLY_A; loại khác null để UI hiển thị NA */
        unitCoefficient: aExcel,
        unitCoefficientReason: aReason || null,
        ruleKind,
        affiliationCompositeA: aExcel,
        authorUnitFactor: aFactor,
        n,
        p,
        /**
         * `n` trong công thức là hợp (tác giả chính ∪ tác giả liên hệ).
         * Trả thêm các chỉ số tách riêng để tránh hiểu nhầm.
         */
        nTopAuthors: nTopAuthorsOnly,
        nCorrespondingAuthors,
        nPrimaryOrCorrespondingAuthors,
        pTotalAuthors: p,
        /** Tổng giờ công trình sau B0×a, trước chia n/p (ký hiệu B trong QĐ 1.3) */
        poolHoursB: B,
        /** Tổng điểm công trình theo loại kết quả (P) */
        poolPointsP: Ppool,
        /** Giờ phần NCV đang xem (đã kiêm nhiệm / nữ nếu có) — khớp KPI cá nhân */
        totalConvertedHours: result.hours,
        totalConvertedPoints: result.points ?? 0,
        authorBreakdown,
        totalHours: B > 0 ? B : null,
        totalPoints: Ppool > 0 ? Ppool : null,
        perAuthorConvertedHours: result.hours,
        perAuthorConvertedPoints: result.points ?? 0,
        warnings: result.warnings,
      },
    })
  }

  /**
   * POST /api/kpis/recalculate
   * Body: { academic_year: "2024-2025" }. Tính lại toàn bộ profile trong năm học và upsert kpi_results.
   */
  async recalculate({ request, response, auth }: HttpContext) {
    const user = auth.use('api').user!
    const hasPerm = await PermissionService.userHasPermission(user.id, 'publication.approve')
    if (!hasPerm) {
      return response.forbidden({
        success: false,
        message: 'Chỉ người có quyền duyệt kết quả NCKH được tính lại KPI.',
      })
    }

    const body = request.body()
    const academicYear = (body?.academic_year ?? request.input('academic_year', '')).trim()
    if (!academicYear) {
      return response.badRequest({
        success: false,
        message: 'Thiếu academic_year (VD: 2024-2025).',
      })
    }

    const { updated } = await KpiEngineService.recalcAcademicYear(academicYear)
    return response.ok({
      success: true,
      message: `Đã cập nhật KPI cho ${updated} hồ sơ trong năm học ${academicYear}.`,
      data: { academicYear, updated },
    })
  }

  /**
   * GET /api/kpis/nckh-hours-report
   * Query: publishedFrom + publishedTo (hoặc all=1), faculty.
   * Legacy: academic_year (năm học). Lọc theo ngày xuất bản, gom giờ theo Khoa/đơn vị.
   */
  async nckhHoursReport({ request, response, auth }: HttpContext) {
    const user = auth.use('api').user!
    const reportPerms = [
      'report.view',
      'report.view_department',
      'report.view_all',
      'report.export',
      'dashboard.view_department',
      'dashboard.view_all',
    ]
    let allowed = false
    for (const code of reportPerms) {
      if (await PermissionService.userHasPermission(user.id, code)) {
        allowed = true
        break
      }
    }
    if (!allowed) {
      return response.forbidden({
        success: false,
        message: 'Bạn không có quyền xem báo cáo thống kê.',
      })
    }

    const data = await this.buildNckhHoursData(request)
    return response.ok({ success: true, data })
  }

  /** Dựng dữ liệu báo cáo giờ NCKH (dùng chung cho màn hình xem và xuất Excel) */
  private async buildNckhHoursData(request: HttpContext['request']) {
    const period = resolveReportPeriod(request)
    const facultyParam = String(request.input('faculty', '')).trim()
    const periodLabel = nhanKhoangKy(period)

    // Danh sách đơn vị có hồ sơ (để FE đổ vào ô chọn)
    const facultyRows = await ScientificProfile.query()
      .whereNotNull('faculty')
      .distinct('faculty')
      .select('faculty')
    const faculties = facultyRows
      .map((r) => (r.faculty || '').trim())
      .filter((f) => f.length > 0)
      .sort((a, b) => COLLATOR_VI.compare(a, b))

    // Tính trực tiếp theo ngày xuất bản trong khoảng đã chọn (không đọc cache kpi_results).
    let hoursMap: Map<number, number>
    if (facultyParam) {
      const fp = await ScientificProfile.query().where('faculty', facultyParam).select('id')
      const onlyIds = fp.map((p) => Number(p.id))
      hoursMap = onlyIds.length
        ? await KpiEngineService.hoursByProfileForPeriod(period, onlyIds)
        : new Map<number, number>()
    } else {
      hoursMap = await KpiEngineService.hoursByProfileForPeriod(period)
    }
    const profileIds = Array.from(hoursMap.keys())
    const profileRows = profileIds.length
      ? await ScientificProfile.query().whereIn('id', profileIds).select('id', 'fullName', 'faculty')
      : []
    const profileById = new Map(profileRows.map((p) => [Number(p.id), p]))

    const UNIT_FALLBACK = 'Chưa phân đơn vị'
    const grouped = new Map<
      string,
      Array<{ fullName: string; hoTenDem: string; ten: string; hours: number }>
    >()

    for (const [pid, hours] of hoursMap) {
      if (!(hours > 0)) continue
      const profile = profileById.get(pid)
      if (!profile) continue
      const unit = (profile.faculty || '').trim() || UNIT_FALLBACK
      const { hoTenDem, ten } = tachHoTen(profile.fullName || '')
      if (!grouped.has(unit)) grouped.set(unit, [])
      grouped.get(unit)!.push({ fullName: profile.fullName || '', hoTenDem, ten, hours })
    }

    const units = Array.from(grouped.entries())
      .map(([unit, members]) => {
        const sorted = members.sort((a, b) => {
          const byTen = COLLATOR_VI.compare(a.ten, b.ten)
          if (byTen !== 0) return byTen
          return COLLATOR_VI.compare(a.hoTenDem, b.hoTenDem)
        })
        const subtotal = sorted.reduce((s, m) => s + m.hours, 0)
        return {
          unit,
          subtotal: Math.round(subtotal * 100) / 100,
          rows: sorted.map((m, i) => ({
            stt: i + 1,
            fullName: m.fullName,
            hoTenDem: m.hoTenDem,
            ten: m.ten,
            hours: Math.round(m.hours * 100) / 100,
            note: '',
          })),
        }
      })
      .sort((a, b) => {
        if (a.unit === UNIT_FALLBACK) return 1
        if (b.unit === UNIT_FALLBACK) return -1
        return COLLATOR_VI.compare(a.unit, b.unit)
      })

    const grandTotal = units.reduce((s, u) => s + u.subtotal, 0)
    const totalPeople = units.reduce((s, u) => s + u.rows.length, 0)

    return {
      academic_year: periodLabel,
      period_from: period?.fromDate ?? null,
      period_to: period?.toDate ?? null,
      period_label: periodLabel,
      faculty: facultyParam,
      faculties,
      generated_at: new Date().toISOString(),
      total_people: totalPeople,
      grand_total: Math.round(grandTotal * 100) / 100,
      units,
    }
  }

  /**
   * GET /api/kpis/nckh-hours-report/export-excel
   * Xuất Excel giờ NCKH theo đúng bố cục & định dạng bản HTML (ExcelJS: border, Times New Roman, merge).
   */
  async exportNckhHoursReportExcel({ request, response, auth }: HttpContext) {
    const user = auth.use('api').user!
    if (!(await userCoQuyenXemBaoCao(user.id))) {
      return response.forbidden({ success: false, message: 'Bạn không có quyền xem báo cáo thống kê.' })
    }

    const data = await this.buildNckhHoursData(request)

    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('GioNCKH', {
      pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })

    // 5 cột đúng thứ tự HTML: tự giãn độ rộng theo dữ liệu thực tế
    let maxHoDem = 26
    let maxTen = 14
    let maxNote = 20
    for (const u of data.units) {
      for (const r of u.rows) {
        maxHoDem = Math.max(maxHoDem, String(r.hoTenDem || '').length + 4)
        maxTen = Math.max(maxTen, String(r.ten || '').length + 4)
        maxNote = Math.max(maxNote, String(r.note || '').length + 4)
      }
    }
    ws.columns = [
      { width: 8 },
      { width: Math.min(42, maxHoDem) },
      { width: Math.min(22, maxTen) },
      { width: 20 },
      { width: Math.min(36, maxNote) },
    ]

    const thinBorder: Partial<ExcelJS.Borders> = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    }
    const baseFont = (opts?: Partial<ExcelJS.Font>): Partial<ExcelJS.Font> => ({
      name: 'Times New Roman',
      size: 12,
      ...opts,
    })

    // Quốc hiệu 2 bên (giống HTML)
    ws.mergeCells('A1:B1')
    ws.getCell('A1').value = 'ĐẠI HỌC ĐÀ NẴNG'
    ws.getCell('A1').font = baseFont({ size: 11 })
    ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' }

    ws.mergeCells('C1:E1')
    ws.getCell('C1').value = 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'
    ws.getCell('C1').font = baseFont({ size: 11, bold: true })
    ws.getCell('C1').alignment = { horizontal: 'center', vertical: 'middle' }

    ws.mergeCells('A2:B2')
    ws.getCell('A2').value = 'TRƯỜNG ĐẠI HỌC SƯ PHẠM'
    ws.getCell('A2').font = baseFont({ size: 11, bold: true })
    ws.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' }

    ws.mergeCells('C2:E2')
    ws.getCell('C2').value = 'Độc lập - Tự do - Hạnh phúc'
    ws.getCell('C2').font = baseFont({ size: 11, bold: true })
    ws.getCell('C2').alignment = { horizontal: 'center', vertical: 'middle' }

    // Tiêu đề chính
    ws.mergeCells('A4:E4')
    ws.getCell('A4').value = 'THỐNG KÊ GIỜ NGHIÊN CỨU KHOA HỌC'
    ws.getCell('A4').font = baseFont({ size: 14, bold: true })
    ws.getCell('A4').alignment = { horizontal: 'center', vertical: 'middle' }

    ws.mergeCells('A5:E5')
    ws.getCell('A5').value = data.period_label || ''
    ws.getCell('A5').font = baseFont({ size: 12, italic: true })
    ws.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle' }

    let rowIdx = 7

    for (const u of data.units) {
      // Tên đơn vị
      ws.mergeCells(rowIdx, 1, rowIdx, 5)
      const unitCell = ws.getCell(rowIdx, 1)
      unitCell.value = u.unit
      unitCell.font = baseFont({ bold: true, size: 12 })
      unitCell.alignment = { horizontal: 'left', vertical: 'middle' }
      rowIdx++

      // Header bảng 5 cột
      const headers = ['STT', 'Họ và tên đệm', 'Tên', 'Tổng giờ NCKH', 'Ghi chú']
      const headerRow = ws.getRow(rowIdx)
      headerRow.height = 24
      headers.forEach((h, idx) => {
        const cell = headerRow.getCell(idx + 1)
        cell.value = h
        cell.font = baseFont({ bold: true })
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F5F5' } }
        cell.border = thinBorder
      })
      rowIdx++

      // Các dòng thành viên
      for (const r of u.rows) {
        const row = ws.getRow(rowIdx)
        row.height = 22
        const vals = [r.stt, r.hoTenDem, r.ten, r.hours, r.note || '']
        vals.forEach((v, idx) => {
          const cell = row.getCell(idx + 1)
          cell.value = v
          cell.font = baseFont({ bold: idx === 2 })
          cell.alignment = {
            horizontal: idx === 0 || idx === 3 ? 'center' : 'left',
            vertical: 'middle',
            wrapText: true,
          }
          cell.border = thinBorder
        })
        rowIdx++
      }

      // Dòng Cộng của đơn vị
      ws.mergeCells(rowIdx, 1, rowIdx, 3)
      const subRow = ws.getRow(rowIdx)
      subRow.getCell(1).value = 'Cộng'
      subRow.getCell(1).font = baseFont({ bold: true })
      subRow.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' }
      subRow.getCell(4).value = u.subtotal
      subRow.getCell(4).font = baseFont({ bold: true })
      subRow.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' }
      subRow.getCell(5).value = ''
      for (let c = 1; c <= 5; c++) {
        subRow.getCell(c).border = thinBorder
      }
      rowIdx += 2
    }

    // Tổng cộng toàn báo cáo
    ws.mergeCells(rowIdx, 1, rowIdx, 5)
    const grandCell = ws.getCell(rowIdx, 1)
    grandCell.value = `Tổng cộng: ${data.grand_total} giờ / ${data.total_people} người`
    grandCell.font = baseFont({ bold: true, size: 12 })
    grandCell.alignment = { horizontal: 'left', vertical: 'middle' }
    rowIdx += 2

    // Chữ ký HIỆU TRƯỞNG
    ws.mergeCells(rowIdx, 4, rowIdx, 5)
    const signCell = ws.getCell(rowIdx, 4)
    signCell.value = 'HIỆU TRƯỞNG'
    signCell.font = baseFont({ bold: true, size: 12 })
    signCell.alignment = { horizontal: 'center', vertical: 'middle' }

    const buf = Buffer.from(await wb.xlsx.writeBuffer())
    const fileName = `thong_ke_gio_nckh_${DateTime.now().toFormat('yyyyLLdd_HHmm')}.xlsx`
    response.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    response.header('Content-Disposition', `attachment; filename="${fileName}"`)
    return response.send(buf)
  }

  /**
   * GET /api/kpis/nckh-data-report/column-config
   * Trả cấu hình cột đã chọn + cây danh mục để FE cấu hình.
   */
  async nckhDataReportColumnConfig({ response, auth }: HttpContext) {
    const user = auth.use('api').user!
    if (!(await userCoQuyenXemBaoCao(user.id))) {
      return response.forbidden({ success: false, message: 'Bạn không có quyền xem báo cáo thống kê.' })
    }

    const { selection, isDefaultAll, allTypes } = await NckhDataReportColumnConfigService.getSelection()
    const catalogTree = NckhDataReportColumnConfigService.buildDisplayColumns(
      allTypes,
      {
        level1Ids: allTypes.filter((t) => t.isActive && t.level === 1).map((t) => t.id),
        level2Ids: allTypes.filter((t) => t.isActive && t.level === 2).map((t) => t.id),
        level3Ids: allTypes.filter((t) => t.isActive && t.level === 3).map((t) => t.id),
      }
    ).columnTree

    return response.ok({
      success: true,
      data: {
        selection,
        isDefaultAll,
        canConfigure: await userCoQuyenCauHinhCot(user.id),
        catalogTree,
      },
    })
  }

  /**
   * PUT /api/kpis/nckh-data-report/column-config
   * Body: { level1Ids, level2Ids, level3Ids }
   */
  async updateNckhDataReportColumnConfig({ request, response, auth }: HttpContext) {
    const user = auth.use('api').user!
    if (!(await userCoQuyenCauHinhCot(user.id))) {
      return response.forbidden({
        success: false,
        message: 'Bạn không có quyền cấu hình cột báo cáo.',
      })
    }

    const body = request.body() || {}
    const selection = await NckhDataReportColumnConfigService.saveSelection({
      level1Ids: Array.isArray(body.level1Ids) ? body.level1Ids : [],
      level2Ids: Array.isArray(body.level2Ids) ? body.level2Ids : [],
      level3Ids: Array.isArray(body.level3Ids) ? body.level3Ids : [],
    })

    return response.ok({
      success: true,
      message: 'Đã lưu cấu hình cột báo cáo.',
      data: { selection },
    })
  }

  /**
   * GET /api/kpis/nckh-data-report
   * Query: publishedFrom + publishedTo (hoặc all=1), faculty.
   * Ma trận theo cột loại KQNC đã cấu hình (L1 → L2 → L3).
   */
  async nckhDataReport({ request, response, auth }: HttpContext) {
    const user = auth.use('api').user!
    if (!(await userCoQuyenXemBaoCao(user.id))) {
      return response.forbidden({ success: false, message: 'Bạn không có quyền xem báo cáo thống kê.' })
    }

    const period = resolveReportPeriod(request)
    const periodLabel = nhanKhoangKy(period)
    const facultyParam = String(request.input('faculty', '')).trim()
    const data = await NckhDataReportService.build({ period, periodLabel, facultyParam })
    return response.ok({ success: true, data })
  }

  /**
   * GET /api/kpis/nckh-data-report/export-excel
   * Xuất Excel đủ cột theo cấu hình L1/L2/L3 (cùng filter kỳ + khoa).
   */
  async exportNckhDataReportExcel({ request, response, auth }: HttpContext) {
    const user = auth.use('api').user!
    if (!(await userCoQuyenXemBaoCao(user.id))) {
      return response.forbidden({ success: false, message: 'Bạn không có quyền xem báo cáo thống kê.' })
    }

    const body = request.method() === 'POST' ? request.body() : null
    const data =
      body && body.faculty && Array.isArray(body.leafColumns)
        ? body
        : await NckhDataReportService.build({
            period: resolveReportPeriod(request),
            periodLabel: nhanKhoangKy(resolveReportPeriod(request)),
            facultyParam: String(request.input('faculty', '')).trim(),
          })

    if (!data.faculty) {
      return response.badRequest({ success: false, message: 'Chưa có Khoa/đơn vị để xuất.' })
    }
    if (!data.leafColumns.length) {
      return response.badRequest({
        success: false,
        message: 'Chưa chọn cột loại kết quả. Vào Cấu hình cột trước khi xuất Excel.',
      })
    }

    const leafN = data.leafColumns.length
    const totalCols = 3 + leafN + 2 // STT, Họ đệm, Tên, ...leafs, Giờ, Ghi chú
    const title = `DỮ LIỆU NCKH CỦA ${String(data.faculty || '').toUpperCase()}`
    const periodLine = data.period_label || ''

    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Du lieu NCKH', {
      pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })

    const thinBorder: Partial<ExcelJS.Borders> = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    }
    const baseFont = (opts?: Partial<ExcelJS.Font>): Partial<ExcelJS.Font> => ({
      name: 'Times New Roman',
      size: 11,
      ...opts,
    })

    // Độ rộng cột tự giãn theo độ dài chữ thực tế để không bị khuất text
    let maxHoDem = 26
    let maxTen = 14
    for (const r of data.rows || []) {
      maxHoDem = Math.max(maxHoDem, String(r.hoTenDem || '').length + 4)
      maxTen = Math.max(maxTen, String(r.ten || '').length + 4)
    }
    ws.getColumn(1).width = 8
    ws.getColumn(2).width = Math.min(40, maxHoDem)
    ws.getColumn(3).width = Math.min(22, maxTen)
    const leafWidths: number[] = []
    for (let i = 0; i < leafN; i++) {
      const nameLen = String(data.leafColumns[i]?.name || '').length
      const w = Math.min(34, Math.max(16, Math.ceil(nameLen * 0.65) + 4))
      leafWidths.push(w)
      ws.getColumn(4 + i).width = w
    }
    ws.getColumn(4 + leafN).width = 20
    ws.getColumn(5 + leafN).width = 24

    // Dòng 1: Tiêu đề
    ws.mergeCells(1, 1, 1, totalCols)
    const cTitle = ws.getCell(1, 1)
    cTitle.value = title
    cTitle.font = baseFont({ size: 14, bold: true })
    cTitle.alignment = { horizontal: 'center', vertical: 'middle' }
    ws.getRow(1).height = 28

    // Dòng 2: Kỳ báo cáo
    ws.mergeCells(2, 1, 2, totalCols)
    const cPeriod = ws.getCell(2, 1)
    cPeriod.value = periodLine
    cPeriod.font = baseFont({ size: 11, italic: true })
    cPeriod.alignment = { horizontal: 'center', vertical: 'middle' }
    ws.getRow(2).height = 20

    // 3 hàng header L1 (row 4), L2 (row 5), L3 (row 6) — tự tính chiều cao đủ hiện hết chữ wrap
    const rL1 = 4
    const rL2 = 5
    const rL3 = 6
    let hL1 = 28
    let hL2 = 28
    let hL3 = 36
    const tinhChieuCao = (text: string, colWidth: number, minH: number) => {
      const lines = Math.max(1, Math.ceil(String(text || '').length / Math.max(8, colWidth - 2)))
      return Math.max(minH, lines * 18 + 10)
    }

    // Cột cố định trái: Số TT (col 1), Họ và tên (col 2..3)
    ws.mergeCells(rL1, 1, rL3, 1)
    ws.getCell(rL1, 1).value = 'Số TT'
    ws.mergeCells(rL1, 2, rL3, 3)
    ws.getCell(rL1, 2).value = 'Họ và tên'

    // Nhánh L1 -> L2 -> L3
    let col = 4
    for (const l1 of data.columnTree || []) {
      const n1 = demSoLaCot(l1)
      if (n1 > 1) ws.mergeCells(rL1, col, rL1, col + n1 - 1)
      ws.getCell(rL1, col).value = l1.name
      const wL1 = leafWidths.slice(col - 4, col - 4 + n1).reduce((s, w) => s + w, 0)
      hL1 = Math.max(hL1, tinhChieuCao(l1.name, wL1, 28))

      let col2 = col
      for (const l2 of l1.children || []) {
        const n2 = demSoLaCot(l2)
        if (n2 > 1) ws.mergeCells(rL2, col2, rL2, col2 + n2 - 1)
        ws.getCell(rL2, col2).value = l2.name
        const wL2 = leafWidths.slice(col2 - 4, col2 - 4 + n2).reduce((s, w) => s + w, 0)
        hL2 = Math.max(hL2, tinhChieuCao(l2.name, wL2, 28))

        let col3 = col2
        for (const l3 of l2.children || []) {
          ws.getCell(rL3, col3).value = l3.name
          hL3 = Math.max(hL3, tinhChieuCao(l3.name, leafWidths[col3 - 4] || 16, 36))
          col3++
        }
        col2 += n2
      }
      col += n1
    }
    ws.getRow(rL1).height = Math.min(90, hL1)
    ws.getRow(rL2).height = Math.min(90, hL2)
    ws.getRow(rL3).height = Math.min(110, hL3)

    // Cột cố định phải: Giờ NCKH, Ghi chú
    ws.mergeCells(rL1, 4 + leafN, rL3, 4 + leafN)
    ws.getCell(rL1, 4 + leafN).value = 'Giờ Nghiên cứu khoa học'
    ws.mergeCells(rL1, 5 + leafN, rL3, 5 + leafN)
    ws.getCell(rL1, 5 + leafN).value = 'Ghi chú'

    // Style toàn bộ 3 hàng header
    for (let r = rL1; r <= rL3; r++) {
      for (let c = 1; c <= totalCols; c++) {
        const cell = ws.getCell(r, c)
        cell.font = baseFont({ bold: true })
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F5F5' } }
        cell.border = thinBorder
      }
    }

    // Dữ liệu từng cán bộ
    let curRow = 7
    for (const r of data.rows || []) {
      const row = ws.getRow(curRow)
      row.height = 22
      row.getCell(1).value = r.stt
      row.getCell(2).value = r.hoTenDem
      row.getCell(3).value = r.ten
      for (let i = 0; i < leafN; i++) {
        const leaf = data.leafColumns[i]
        const v = r.counts?.[String(leaf.id)] || 0
        row.getCell(4 + i).value = v > 0 ? v : ''
      }
      row.getCell(4 + leafN).value = r.hours || ''
      row.getCell(5 + leafN).value = r.note || ''

      for (let c = 1; c <= totalCols; c++) {
        const cell = row.getCell(c)
        cell.font = baseFont({ bold: c === 3 })
        cell.alignment = {
          horizontal: c === 2 || c === 3 || c === totalCols ? 'left' : 'center',
          vertical: 'middle',
          wrapText: true,
        }
        cell.border = thinBorder
      }
      curRow++
    }

    // Dòng Tổng cộng
    ws.mergeCells(curRow, 1, curRow, 3)
    const totRow = ws.getRow(curRow)
    totRow.getCell(1).value = 'Tổng cộng'
    for (let i = 0; i < leafN; i++) {
      const leaf = data.leafColumns[i]
      totRow.getCell(4 + i).value = data.totals?.counts?.[String(leaf.id)] || 0
    }
    totRow.getCell(4 + leafN).value = data.totals?.hours || 0
    totRow.getCell(5 + leafN).value = ''

    for (let c = 1; c <= totalCols; c++) {
      const cell = totRow.getCell(c)
      cell.font = baseFont({ bold: true })
      cell.alignment = { horizontal: 'center', vertical: 'middle' }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } }
      cell.border = thinBorder
    }

    const buf = Buffer.from(await wb.xlsx.writeBuffer())

    const safeFaculty =
      String(data.faculty || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40) || 'don-vi'
    const filename = `thong-ke-ket-qua-nckh-${safeFaculty}.xlsx`

    response.header(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
    response.header('Content-Disposition', `attachment; filename="${filename}"`)
    return response.send(buf)
  }
}

/** Đếm số lá L3 trong nhánh cột (dùng khi xuất Excel). */
function demSoLaCot(node: { level: number; children?: Array<{ level: number; children?: any[] }> }): number {
  if (node.level === 3) return 1
  return (node.children || []).reduce((s, c) => s + demSoLaCot(c), 0)
}
