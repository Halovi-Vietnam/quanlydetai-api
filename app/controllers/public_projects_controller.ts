import type { HttpContext } from '@adonisjs/core/http'
import ProjectOutline from '#models/project_outline'

/** Trạng thái nội bộ / nháp / bị loại không hiển thị trên cổng tra cứu công khai */
const HIDDEN_PUBLIC_STATUSES = [
  'THUYETMINH_DRAFT',
  'KHONG_PHE_DUYET',
  'BAOVE_KHONG_DAT',
] as const

/** Chuyển bản ghi ProjectOutline sang DTO công khai (tuyệt đối ẩn SĐT, Email, CCCD, kinh phí chi tiết) */
function toPublicSummary(o: ProjectOutline) {
  const year =
    o.projectProposal?.year ??
    o.startDate?.year ??
    o.createdAt?.year ??
    null

  return {
    id: o.id,
    code: o.code,
    title: o.title,
    field: o.field,
    level: o.level,
    year,
    startDate: o.startDate ? o.startDate.toISODate() : null,
    endDate: o.endDate ? o.endDate.toISODate() : null,
    ownerName: o.ownerName,
    hostUnit: o.hostUnit || o.ownerUnit || null,
    status: o.status,
    executionStatus: o.executionStatus,
    summary: o.summary,
  }
}

export default class PublicProjectsController {
  /** GET /api/public/projects — Danh sách đề tài công khai (không cần JWT) */
  async index({ request, response }: HttpContext) {
    const q = String(request.input('q', '') || '').trim()
    const level = String(request.input('level', '') || '').trim()
    const field = String(request.input('field', '') || '').trim()
    const executionStatus = String(request.input('executionStatus', '') || '').trim()
    const yearRaw = request.input('year')
    const year = yearRaw ? Number(yearRaw) : null

    const page = Math.max(1, Number(request.input('page', 1)) || 1)
    const perPage = Math.min(50, Math.max(1, Number(request.input('perPage', 12)) || 12))

    const query = ProjectOutline.query()
      .select([
        'id',
        'project_proposal_id',
        'code',
        'title',
        'field',
        'level',
        'start_date',
        'end_date',
        'owner_name',
        'owner_unit',
        'host_unit',
        'status',
        'execution_status',
        'summary',
        'created_at',
      ])
      .whereNotIn('status', [...HIDDEN_PUBLIC_STATUSES])
      .preload('projectProposal', (pq) => pq.select(['id', 'year']))

    if (q) {
      query.where((sub) => {
        sub
          .whereILike('code', `%${q}%`)
          .orWhereILike('title', `%${q}%`)
          .orWhereILike('owner_name', `%${q}%`)
          .orWhereILike('field', `%${q}%`)
          .orWhereILike('host_unit', `%${q}%`)
      })
    }

    if (level) {
      query.where('level', level)
    }

    if (field) {
      query.where('field', field)
    }

    if (executionStatus) {
      // Một nhãn trên cổng gộp nhiều mã, ngăn cách bằng dấu phẩy
      query.whereIn('execution_status', executionStatus.split(','))
    }

    if (year && Number.isFinite(year)) {
      query.where((sub) => {
        sub
          .whereHas('projectProposal', (pq) => pq.where('year', year))
          .orWhereRaw('EXTRACT(YEAR FROM COALESCE(start_date, created_at)) = ?', [year])
      })
    }

    const paginated = await query.orderBy('id', 'desc').paginate(page, perPage)

    return response.ok({
      success: true,
      data: paginated.all().map(toPublicSummary),
      meta: {
        total: paginated.total,
        perPage: paginated.perPage,
        currentPage: paginated.currentPage,
        lastPage: paginated.lastPage,
      },
    })
  }

  /** GET /api/public/projects/:id — Chi tiết đề tài công khai (không cần JWT, ẩn SĐT/Email/CCCD) */
  async show({ params, response }: HttpContext) {
    const id = Number(params.id)
    if (!Number.isFinite(id) || id <= 0) {
      return response.notFound({ success: false, message: 'Không tìm thấy đề tài.' })
    }

    const outline = await ProjectOutline.query()
      .select([
        'id',
        'project_proposal_id',
        'code',
        'title',
        'field',
        'level',
        'start_date',
        'end_date',
        'owner_name',
        'owner_unit',
        'host_unit',
        'status',
        'execution_status',
        'summary',
        'urgency',
        'detailed_objectives',
        'research_content',
        'expected_products',
        'created_at',
      ])
      .where('id', id)
      .whereNotIn('status', [...HIDDEN_PUBLIC_STATUSES])
      .preload('projectProposal', (pq) => pq.select(['id', 'year', 'duration_months']))
      .preload('members', (mq) =>
        mq
          .select(['id', 'project_outline_id', 'full_name', 'role', 'member_order'])
          .orderBy('member_order', 'asc')
      )
      .first()

    if (!outline) {
      return response.notFound({ success: false, message: 'Không tìm thấy đề tài công khai.' })
    }

    return response.ok({
      success: true,
      data: {
        ...toPublicSummary(outline),
        durationMonths: outline.projectProposal?.durationMonths ?? null,
        urgency: outline.urgency,
        detailedObjectives: outline.detailedObjectives,
        researchContent: outline.researchContent,
        expectedProducts: (outline.expectedProducts || []).map((p) => ({
          name: p.name,
          quantity: p.quantity ?? null,
          quality: p.quality ?? null,
        })),
        // Chỉ trả họ tên và vai trò thành viên — tuyệt đối không trả email/SĐT/CCCD
        // Tên chọn từ hồ sơ được lưu dạng "1552 · Tiến sĩ · Họ tên": bỏ ID nội bộ
        members: (outline.members || []).map((m) => ({
          fullName: m.fullName.replace(/^\d+\s*·\s*/, ''),
          role: m.role,
        })),
      },
    })
  }
}
