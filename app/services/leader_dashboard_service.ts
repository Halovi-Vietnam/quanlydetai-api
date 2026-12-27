import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import Department from '#models/department'
import { VN_ZONE } from '#utils/vn_day'

export type LeaderFilter = { year: number | null; department: string | null }

const LEVEL_LABELS: Record<string, string> = {
  CO_SO: 'Cấp cơ sở',
  TRUONG: 'Cấp Trường',
  BO: 'Cấp Bộ',
  NHA_NUOC: 'Cấp Nhà nước',
}

/** Còn thực hiện: chưa hoàn thành, chưa bị đình chỉ */
const DA_KET_THUC = ['HOAN_THANH', 'DGCK_DINH_CHI']

const phanTram = (tu: number, mau: number) => (mau > 0 ? Math.round((tu / mau) * 100) : 0)

/**
 * Số liệu dashboard Lãnh đạo.
 * "Đề tài" = thuyết minh đã được BGH phê duyệt (SAN_SANG_THUC_HIEN). Năm lấy theo đề xuất.
 */
export default class LeaderDashboardService {
  static async parseFilter(yearRaw: unknown, departmentRaw: unknown): Promise<LeaderFilter> {
    const year = Number(yearRaw)
    let department = String(departmentRaw ?? '').trim()
    if (/^\d+$/.test(department)) {
      const row = await Department.find(Number(department))
      department = row?.name ?? department
    }
    return {
      year: Number.isInteger(year) && year > 2000 ? year : null,
      department: department || null,
    }
  }

  /** Đề tài đã được phê duyệt, theo bộ lọc */
  private static deTai({ year, department }: LeaderFilter) {
    const q = db
      .from('project_outlines as o')
      .join('project_proposals as p', 'p.id', 'o.project_proposal_id')
      .where('o.status', 'SAN_SANG_THUC_HIEN')
    if (year) q.where('p.year', year)
    if (department) {
      q.where((sub) => {
        sub.whereILike('p.owner_unit', department).orWhereILike('o.host_unit', department)
      })
    }
    return q
  }

  static async summary(filter: LeaderFilter) {
    const yTuong = db.from('ideas').whereNot('status', 'DRAFT')
    if (filter.year) yTuong.whereRaw('EXTRACT(YEAR FROM created_at) = ?', [filter.year])
    if (filter.department) yTuong.whereILike('owner_unit', filter.department)

    const [deTai, yTuongRow] = await Promise.all([
      this.deTai(filter)
        .select(
          db.raw('COUNT(*)::int as total'),
          db.raw('COALESCE(SUM(COALESCE(o.approved_budget, o.requested_budget)), 0) as budget'),
          db.raw(`COUNT(*) FILTER (WHERE o.execution_status = 'HOAN_THANH')::int as done`)
        )
        .first(),
      yTuong
        .select(
          db.raw('COUNT(*)::int as total'),
          db.raw('COUNT(*) FILTER (WHERE linked_project_id IS NOT NULL)::int as linked')
        )
        .first(),
    ])

    return [
      {
        key: 'total_projects_year',
        title: 'Đề tài đã phê duyệt',
        value: deTai.total,
        icon: 'ProjectOutlined',
        color: '#1890ff',
      },
      {
        key: 'budget_approved',
        title: 'Kinh phí được duyệt',
        value: Math.round(Number(deTai.budget) / 100_000) / 10,
        unit: 'triệu đồng',
        icon: 'DollarOutlined',
        color: '#52c41a',
      },
      {
        key: 'acceptance_rate',
        title: 'Tỷ lệ đã nghiệm thu, thanh lý',
        value: phanTram(deTai.done, deTai.total),
        unit: '%',
        icon: 'CheckCircleOutlined',
        color: '#722ed1',
      },
      {
        key: 'idea_conversion',
        title: 'Ý tưởng → Đề tài',
        value: phanTram(yTuongRow.linked, yTuongRow.total),
        unit: '%',
        icon: 'RiseOutlined',
        color: '#faad14',
      },
    ]
  }

  static async charts(filter: LeaderFilter) {
    const trendYear = filter.year ?? DateTime.now().setZone(VN_ZONE).year
    // Biểu đồ theo tháng xét ngày ký / thanh lý nên chỉ lọc theo đơn vị, không lọc năm đề xuất.
    const theoThang = async (column: 'o.bgh_signed_at' | 'f.liq_cnnv_signed_at') => {
      const thang = `EXTRACT(MONTH FROM ${column} AT TIME ZONE '${VN_ZONE}')::int`
      const rows = await this.deTai({ year: null, department: filter.department })
        .leftJoin('project_final_cases as f', 'f.project_outline_id', 'o.id')
        .whereRaw(`EXTRACT(YEAR FROM ${column} AT TIME ZONE '${VN_ZONE}') = ?`, [trendYear])
        .select(db.raw(`${thang} as month`), db.raw('COUNT(*)::int as value'))
        .groupByRaw(thang)
      return new Map<number, number>(rows.map((r) => [r.month, r.value]))
    }

    const [byYear, byLevel, moi, nghiemThu] = await Promise.all([
      this.deTai(filter)
        .select('p.year', db.raw('COUNT(*)::int as value'))
        .groupBy('p.year')
        .orderBy('p.year'),
      this.deTai(filter)
        .leftJoin('project_process_types as t', 't.id', 'p.project_process_type_id')
        .select('p.level', 't.name as type_name', db.raw('COUNT(*)::int as value'))
        .groupBy('p.level', 't.name'),
      theoThang('o.bgh_signed_at'),
      theoThang('f.liq_cnnv_signed_at'),
    ])

    const capMap = new Map<string, number>()
    for (const r of byLevel) {
      const name = r.type_name || LEVEL_LABELS[r.level] || r.level || 'Chưa phân cấp'
      capMap.set(name, (capMap.get(name) ?? 0) + r.value)
    }

    return {
      trendYear,
      projectsByYear: byYear.map((r) => ({ year: String(r.year), value: r.value })),
      projectsByLevel: [...capMap]
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value),
      growthTrend: Array.from({ length: 12 }, (_, i) => i + 1).flatMap((m) => [
        { month: `T${m}`, value: moi.get(m) ?? 0, type: 'Đề tài mới' },
        { month: `T${m}`, value: nghiemThu.get(m) ?? 0, type: 'Nghiệm thu' },
      ]),
    }
  }

  /** Tiến độ = số kỳ báo cáo đã được PKH xác nhận / tổng số kỳ. Chưa có kỳ nào thì null. */
  private static async tienDo(outlineIds: number[]) {
    const rows = outlineIds.length
      ? await db
          .from('project_progress_periods as k')
          .whereIn('k.project_outline_id', outlineIds)
          .select(
            'k.project_outline_id',
            db.raw('COUNT(*)::int as total'),
            db.raw(
              `COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM project_progress_reports r WHERE r.period_id = k.id AND r.status = 'BCTD_DONE'))::int as done`
            )
          )
          .groupBy('k.project_outline_id')
      : []
    return new Map<number, number>(
      rows.map((r) => [Number(r.project_outline_id), phanTram(r.done, r.total)])
    )
  }

  static async topProjects(filter: LeaderFilter, limit = 10) {
    const rows = await this.deTai(filter)
      .select(
        'o.id',
        'o.code',
        'o.title',
        'p.level',
        'o.execution_status',
        db.raw('COALESCE(o.approved_budget, o.requested_budget, 0) as budget')
      )
      .orderBy('budget', 'desc')
      .orderBy('o.id')
      .limit(limit)
    const tienDo = await this.tienDo(rows.map((r) => Number(r.id)))
    return rows.map((r) => ({
      id: Number(r.id),
      code: r.code,
      title: r.title,
      level: LEVEL_LABELS[r.level] ?? r.level,
      budget: Number(r.budget),
      progress: r.execution_status === 'HOAN_THANH' ? 100 : (tienDo.get(Number(r.id)) ?? null),
    }))
  }

  /** Đề tài đang thực hiện có kỳ báo cáo đã quá hạn mà PKH chưa xác nhận */
  static async delayed(filter: LeaderFilter, limit = 20) {
    const homNay = DateTime.now().setZone(VN_ZONE).toISODate()!
    const rows = await this.deTai(filter)
      .join('project_progress_periods as k', 'k.project_outline_id', 'o.id')
      .where('o.execution_status', 'DANG_THUC_HIEN')
      .where('k.due_on', '<', homNay)
      .whereNotExists((sub) => {
        sub
          .from('project_progress_reports as r')
          .whereColumn('r.period_id', 'k.id')
          .where('r.status', 'BCTD_DONE')
      })
      .select(
        'o.id',
        'o.code',
        'o.title',
        'p.level',
        'o.owner_name',
        db.raw(`to_char(MIN(k.due_on), 'YYYY-MM-DD') as due_on`),
        db.raw('COUNT(*)::int as late')
      )
      .groupBy('o.id', 'o.code', 'o.title', 'p.level', 'o.owner_name')
      .orderBy('due_on')
      .limit(limit)
    const tienDo = await this.tienDo(rows.map((r) => Number(r.id)))
    return rows.map((r) => ({
      id: Number(r.id),
      code: r.code,
      title: r.title,
      level: LEVEL_LABELS[r.level] ?? r.level,
      ownerName: r.owner_name,
      progress: tienDo.get(Number(r.id)) ?? 0,
      endDate: r.due_on as string,
      delayReason: `${r.late} kỳ báo cáo quá hạn`,
      link: `/projects/progress/${r.id}`,
    }))
  }

  static async warnings(filter: LeaderFilter) {
    const now = DateTime.now().setZone(VN_ZONE)
    const [cham, choTc, sapHet] = await Promise.all([
      this.delayed(filter, 5),
      this.deTai(filter)
        .join('project_payment_requests as y', 'y.project_outline_id', 'o.id')
        .where('y.status', 'YCKT_TC')
        .select(db.raw('COUNT(*)::int as total'), db.raw('COALESCE(SUM(y.amount), 0) as amount'))
        .first(),
      this.deTai(filter)
        .whereNotNull('o.execution_status')
        .whereNotIn('o.execution_status', DA_KET_THUC)
        .where('o.end_date', '<=', now.plus({ days: 60 }).endOf('day').toJSDate())
        .count('* as total')
        .first(),
    ])

    const data: Array<Record<string, string>> = cham.map((r) => ({
      id: `delay-${r.id}`,
      title: `${r.code} chậm báo cáo tiến độ`,
      type: 'DELAY',
      severity: 'HIGH',
      description: `${r.delayReason}, hạn sớm nhất ${DateTime.fromISO(r.endDate).toFormat('dd/MM/yyyy')}`,
      link: r.link,
    }))
    if (choTc.total > 0) {
      data.push({
        id: 'payments',
        title: `${choTc.total} yêu cầu kinh phí chờ KH-TC xử lý`,
        type: 'BUDGET',
        severity: 'MEDIUM',
        description: `Tổng ${Number(choTc.amount).toLocaleString('vi-VN')} đ`,
      })
    }
    if (Number(sapHet?.total) > 0) {
      data.push({
        id: 'deadline',
        title: `${sapHet.total} đề tài sắp hoặc đã hết thời gian thực hiện`,
        type: 'DEADLINE',
        severity: 'HIGH',
        description: 'Kết thúc trong 60 ngày tới hoặc đã quá hạn mà chưa thanh lý',
        link: '/projects/nghiem-thu-thanh-ly',
      })
    }
    return data
  }
}
