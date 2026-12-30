import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { chuanHoaMaKhoanChi, KHOAN_CHI } from '#constants/khoan_chi'

export type PublicationRow = {
  year: number | null
  month: number | null
  departmentId: number | null
  rank: string | null
  quartile: string | null
  total: number
}
export type ProjectRow = { year: number; departmentId: number | null; total: number }
export type BudgetRow = {
  year: number | null
  departmentId: number | null
  code: string
  planned: number
  disbursed: number
}
export const RANK_BY = ['isiScopus', 'publications', 'projects'] as const
export type RankBy = (typeof RANK_BY)[number]
export type DashboardFilter = {
  year: number | null
  departmentId: number | null
  rankBy: RankBy
}
export type ExecutiveDashboard = Awaited<ReturnType<typeof ExecutiveDashboardService.build>>

/** Server chạy TZ=UTC nên phải nêu múi giờ khi tính năm, tháng và lịch gửi */
export const MUI_GIO = 'Asia/Ho_Chi_Minh'

const cong = <T>(rows: T[], lay: (r: T) => number) => rows.reduce((s, r) => s + lay(r), 0)
const tyLe = (tu: number, mau: number) => (mau > 0 ? Math.round((tu / mau) * 1000) / 10 : null)
const laIsiScopus = (r: PublicationRow) => r.rank === 'ISI' || r.rank === 'SCOPUS'
const dem = (rows: PublicationRow[]) => cong(rows, (r) => r.total)
const demRank = (rows: PublicationRow[], rank: string) => dem(rows.filter((r) => r.rank === rank))

/** Số liệu dashboard điều hành: bài ISI/Scopus, giải ngân, xếp hạng đơn vị. */
export default class ExecutiveDashboardService {
  static async build(filter: DashboardFilter) {
    const [pubs, projects, budget, departments, pending, people, fundedProjects, lanNhap] =
      await Promise.all([
        db
          .from('publications as pub')
          .leftJoin('scientific_profiles as sp', 'pub.profile_id', 'sp.id')
          .leftJoin('users as u', 'sp.user_id', 'u.id')
          .select(
            db.raw('COALESCE(EXTRACT(YEAR FROM pub.published_at)::int, pub.year) as year'),
            db.raw('EXTRACT(MONTH FROM pub.published_at)::int as month'),
            db.raw('COALESCE(u.department_id, sp.department_id) as department_id'),
            'pub.rank',
            'pub.quartile'
          )
          .count('* as total')
          .groupByRaw('1, 2, 3, 4, 5'),
        db
          .from('projects as p')
          .whereNull('p.deleted_at')
          .select(
            db.raw('COALESCE(p.year, EXTRACT(YEAR FROM p.created_at)::int) as year'),
            'p.department_id'
          )
          .count('* as total')
          .groupByRaw('1, 2'),
        // Đã giải ngân = tạm ứng + chi, cùng công thức "còn lại" ở module56_common. SETTLED là quyết toán lại số đó nên không cộng.
        db
          .from('project_outlines as o')
          .leftJoin('users as u', 'o.owner_id', 'u.id')
          .joinRaw(
            `JOIN (
            SELECT project_outline_id, code, amount AS planned, 0 AS disbursed FROM project_budget_lines
            UNION ALL
            SELECT project_outline_id, line_code, 0, amount FROM project_budget_entries
            WHERE entry_type IN ('ADVANCE', 'SPENT')
          ) b ON b.project_outline_id = o.id`
          )
          .where('o.module5_opened', true)
          .select(
            db.raw('EXTRACT(YEAR FROM o.module5_opened_at)::int as year'),
            'u.department_id',
            'b.code',
            db.raw('SUM(b.planned) as planned'),
            db.raw('SUM(b.disbursed) as disbursed')
          )
          .groupByRaw('1, 2, 3'),
        db.from('departments').where('status', 'ACTIVE').select('id', 'name').orderBy('name'),
        this.pending(),
        this.people(filter),
        this.fundedProjects(filter),
        db.from('publications').max('created_at as luc').first(),
      ])

    const so = (v: unknown) => (v === null ? null : Number(v))
    const data = this.summarize(
      {
        pubs: pubs.map((r) => ({
          year: so(r.year),
          month: so(r.month),
          departmentId: so(r.department_id),
          rank: r.rank,
          quartile: r.quartile,
          total: Number(r.total),
        })),
        projects: projects.map((r) => ({
          year: Number(r.year),
          departmentId: so(r.department_id),
          total: Number(r.total),
        })),
        budget: budget.map((r) => ({
          year: so(r.year),
          departmentId: so(r.department_id),
          // Hồ sơ cũ còn lưu mã MUC_01..MUC_14
          code: chuanHoaMaKhoanChi(r.code),
          planned: Number(r.planned),
          disbursed: Number(r.disbursed),
        })),
        departments: departments.map((d) => ({ id: Number(d.id), name: String(d.name) })),
      },
      filter,
      DateTime.now().setZone(MUI_GIO)
    )
    const lastEntryAt: string | null = lanNhap?.luc ? new Date(lanNhap.luc).toISOString() : null
    return { ...data, pending, people, fundedProjects, lastEntryAt }
  }

  /** Việc đang chờ xử lý của toàn trường, không phụ thuộc bộ lọc năm và đơn vị */
  private static async pending() {
    const soDong = async (query: ReturnType<typeof db.from>) => {
      const row = await query.count('* as total').first()
      return Number(row?.total ?? 0)
    }
    const [proposals, ideas, profiles, publications] = await Promise.all([
      soDong(db.from('project_proposals').whereIn('status', ['SUBMITTED', 'CHO_PKH'])),
      soDong(db.from('ideas').where('status', 'SUBMITTED')),
      soDong(db.from('scientific_profiles').where('status', 'UPDATED')),
      soDong(db.from('publications').whereIn('review_status', ['NEW', 'CORRECTED'])),
    ])
    return { proposals, ideas, profiles, publications }
  }

  /** Số hồ sơ khoa học có kết quả NCKH trong phạm vi lọc, trên tổng số hồ sơ */
  private static async people({ year, departmentId }: DashboardFilter) {
    const row = await db
      .from('scientific_profiles as sp')
      .leftJoin('users as u', 'sp.user_id', 'u.id')
      .if(departmentId !== null, (q) =>
        q.whereRaw('COALESCE(u.department_id, sp.department_id) = ?', [departmentId!])
      )
      .select(
        db.raw('COUNT(*) as profiles'),
        db.raw(
          `COUNT(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM publications pub WHERE pub.profile_id = sp.id
              AND (?::int IS NULL
                OR COALESCE(EXTRACT(YEAR FROM pub.published_at)::int, pub.year) = ?::int)
          )) as authors`,
          [year, year]
        )
      )
      .first()
    return { profiles: Number(row.profiles), authors: Number(row.authors) }
  }

  /** Số nhiệm vụ đã mở kinh phí trong phạm vi lọc */
  private static async fundedProjects({ year, departmentId }: DashboardFilter) {
    const row = await db
      .from('project_outlines as o')
      .leftJoin('users as u', 'o.owner_id', 'u.id')
      .where('o.module5_opened', true)
      .if(year !== null, (q) =>
        q.whereRaw('EXTRACT(YEAR FROM o.module5_opened_at)::int = ?', [year!])
      )
      .if(departmentId !== null, (q) => q.where('u.department_id', departmentId!))
      .count('* as total')
      .first()
    return Number(row.total)
  }

  static summarize(
    src: {
      pubs: PublicationRow[]
      projects: ProjectRow[]
      budget: BudgetRow[]
      departments: Array<{ id: number; name: string }>
    },
    { year, departmentId, rankBy }: DashboardFilter,
    now: DateTime
  ) {
    const dungNam = (r: { year: number | null }) => year === null || r.year === year
    const dungDonVi = (r: { departmentId: number | null }) =>
      departmentId === null || r.departmentId === departmentId
    // Năm hiện tại chỉ so với cùng số tháng của năm trước, nếu không sẽ luôn báo giảm
    const cungKy = (r: PublicationRow) =>
      year !== null &&
      r.year === year - 1 &&
      (year !== now.year || r.month === null || r.month <= now.month)

    const intlUnit = src.pubs.filter((r) => laIsiScopus(r) && dungDonVi(r))
    const intl = intlUnit.filter(dungNam)
    const intlPrev = intlUnit.filter(cungKy)
    const budget = src.budget.filter((r) => dungNam(r) && dungDonVi(r))

    const years = [...new Set(src.pubs.map((r) => r.year))]
      .filter((y): y is number => y !== null)
      .sort((a, b) => a - b)
    const cot = (period: string, rows: PublicationRow[], previous: number | null) => ({
      period,
      isi: demRank(rows, 'ISI'),
      scopus: demRank(rows, 'SCOPUS'),
      previous,
    })
    // Lấy liền mạch để không mất năm trống ở giữa
    const coBai = intlUnit.flatMap((r) => (r.year === null ? [] : [r.year]))
    const tuNam = Math.min(now.year, ...coBai)
    const trend =
      year === null
        ? Array.from({ length: Math.max(now.year, ...coBai) - tuNam + 1 }, (_, i) =>
            cot(
              String(tuNam + i),
              intl.filter((r) => r.year === tuNam + i),
              null
            )
          )
        : Array.from({ length: 12 }, (_, i) =>
            cot(
              `T${i + 1}`,
              intl.filter((r) => r.month === i + 1),
              dem(intlPrev.filter((r) => r.month === i + 1))
            )
          )
    // Cả trường không có kết quả loại nào trong tháng thì coi là chưa cập nhật, không phải bằng 0
    const emptyMonths =
      year === now.year
        ? Array.from({ length: now.month }, (_, i) => i + 1).filter(
            (m) => !src.pubs.some((r) => r.year === year && r.month === m)
          )
        : []

    const budgetLines = KHOAN_CHI.map(({ code, label }) => {
      const rows = budget.filter((r) => r.code === code)
      const planned = cong(rows, (r) => r.planned)
      const disbursed = cong(rows, (r) => r.disbursed)
      return { code: String(code), label, planned, disbursed, rate: tyLe(disbursed, planned) }
    }).filter((l) => l.planned > 0 || l.disbursed > 0)

    // Bảng xếp hạng luôn tính toàn trường, kể cả khi đang lọc một đơn vị
    const dong = (unit: string, id: number | null, thuoc: (d: number | null) => boolean) => {
      const cua = src.pubs.filter((r) => thuoc(r.departmentId))
      const pubs = cua.filter(dungNam)
      const prev = cua.filter(cungKy)
      const tien = src.budget.filter((r) => dungNam(r) && thuoc(r.departmentId))
      const planned = cong(tien, (r) => r.planned)
      const isi = demRank(pubs, 'ISI')
      const scopus = demRank(pubs, 'SCOPUS')
      return {
        departmentId: id,
        unit,
        isi,
        scopus,
        isiScopus: isi + scopus,
        isiScopusPrev: dem(prev.filter(laIsiScopus)),
        publications: dem(pubs),
        publicationsPrev: dem(prev),
        projects: cong(
          src.projects.filter((r) => dungNam(r) && thuoc(r.departmentId)),
          (r) => r.total
        ),
        planned,
        disbursementRate: tyLe(
          cong(tien, (r) => r.disbursed),
          planned
        ),
      }
    }
    // Hoà nhau ở chỉ số đang chọn thì xét lần lượt các chỉ số còn lại
    const thuTu = [rankBy, ...RANK_BY.filter((k) => k !== rankBy)]
    const ranking = src.departments
      .map((d) => dong(d.name, d.id, (x) => x === d.id))
      .filter((r) => r.publications || r.projects || r.planned || r.isiScopusPrev)
      .sort((a, b) => {
        for (const k of thuTu) if (a[k] !== b[k]) return b[k] - a[k]
        return a.unit.localeCompare(b.unit, 'vi')
      })
      .map((r, i) => ({ rank: i + 1, ...r }))
    const daXep = new Set<number | null>(ranking.map((r) => r.departmentId))

    const total = dong('Toàn trường', null, () => true)
    const phamVi = departmentId === null ? total : dong('', departmentId, (d) => d === departmentId)
    const planned = cong(budget, (r) => r.planned)
    const disbursed = cong(budget, (r) => r.disbursed)
    return {
      generatedAt: now.toISO()!,
      year,
      departmentId,
      departmentName: src.departments.find((d) => d.id === departmentId)?.name ?? null,
      rankBy,
      yearOptions: [...new Set([...years, now.year])].sort((a, b) => b - a),
      departments: src.departments,
      summary: {
        publications: phamVi.publications,
        publicationsPrev: year === null ? null : phamVi.publicationsPrev,
        q1: dem(intl.filter((r) => r.quartile === 'Q1')),
        topQuartile: dem(intl.filter((r) => r.quartile === 'Q1' || r.quartile === 'Q2')),
        projects: phamVi.projects,
        projectsPrev:
          year === null
            ? null
            : cong(
                src.projects.filter((r) => r.year === year - 1 && dungDonVi(r)),
                (r) => r.total
              ),
      },
      isiScopus: dem(intl),
      isiScopusPrev: year === null ? null : dem(intlPrev),
      trend,
      emptyMonths,
      planned,
      disbursed,
      disbursementRate: tyLe(disbursed, planned),
      budgetLines,
      ranking,
      // Hai dòng cuối để tổng của bảng khớp với số trên biểu đồ
      unassigned: dong('Chưa gắn đơn vị', null, (d) => !daXep.has(d)),
      total,
    }
  }
}
