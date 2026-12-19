import type { HttpContext } from '@adonisjs/core/http'
import Idea from '#models/idea'
import ProjectProposal from '#models/project_proposal'
import Notification from '#models/notification'
import User from '#models/user'
import CouncilSession from '#models/council_session'
import Student from '#models/student'
import ScientificProfile from '#models/scientific_profile'
import ResearchOutputType from '#models/research_output_type'
import Publication from '#models/publication'
import PermissionService from '#services/permission_service'
import DashboardOverviewService from '#services/dashboard_overview_service'
import db from '@adonisjs/lucid/services/db'

/** Nhãn trạng thái ý tưởng cho dashboard */
const IDEA_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Mới',
  SUBMITTED: 'Đã nộp',
  REVIEWING: 'Đang sơ loại',
  APPROVED_INTERNAL: 'Đã sơ loại',
  PROPOSED_FOR_ORDER: 'Đề xuất đặt hàng',
  APPROVED_FOR_ORDER: 'Phê duyệt đặt hàng',
  REJECTED: 'Từ chối',
}

/** Nhãn trạng thái đề xuất cho dashboard */
const PROPOSAL_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Nháp',
  SUBMITTED: 'Chờ duyệt',
  CHO_PKH: 'Chờ PKH',
  APPROVED: 'Đang thực hiện',
  REJECTED: 'Không phê duyệt',
  WITHDRAWN: 'Đã rút',
}

/** Nhãn cấp đề tài */
const LEVEL_LABELS: Record<string, string> = {
  CO_SO: 'Cấp cơ sở',
  TRUONG: 'Cấp Trường',
  BO: 'Cấp Bộ',
  NHA_NUOC: 'Cấp Nhà nước',
}

/** Cấp hiển thị: loại quy trình (QT-I…) nếu có, không thì nhãn cấp cũ */
function nhanCapDeTai(p: ProjectProposal): string {
  const loai = p.projectProcessType
  if (loai?.code || loai?.name) {
    return `${loai.code ?? ''} ${loai.name ?? ''}`.trim()
  }
  return LEVEL_LABELS[p.level] ?? p.level ?? ''
}

/** Map type thông báo sang type dashboard (INFO, WARNING, DEADLINE, SYSTEM, SUCCESS, ERROR) */
function notificationTypeForDashboard(type: string): string {
  const map: Record<string, string> = {
    PROFILE_VERIFIED: 'SUCCESS',
    IDEA_STATUS_CHANGED: 'SUCCESS',
    PROJECT_UPDATE: 'INFO',
    PROFILE_NEED_INFO: 'WARNING',
    SYSTEM: 'SYSTEM',
    PROFILE_SUBMITTED: 'INFO',
    PUBLICATION_SYNC: 'INFO',
    PUBLICATION_CORRECTION_REQUESTED: 'WARNING',
    PUBLICATION_CORRECTED: 'INFO',
  }
  return map[type] ?? 'INFO'
}

/** Helper đếm từ query count (hỗ trợ cả Lucid model query và db query builder) */
function getCount(
  row: { $extras?: { total?: string | number }; total?: string | number } | null
): number {
  if (!row) return 0
  const direct = (row as { total?: string | number }).total
  if (direct !== undefined && direct !== null) return Number(direct) || 0
  return Number((row.$extras as { total?: string | number } | undefined)?.total ?? 0)
}

/**
 * API Dashboard: summary, tasks, notifications, my-projects, my-ideas, workflow, charts, v.v.
 * Dữ liệu thay đổi theo role (NCV/CNDT, PHONG_KH, LANH_DAO).
 */
export default class HomeController {
  /**
   * GET /api/home/summary
   * KPI cards theo role
   */
  async summary({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const hasPhongKH = await PermissionService.userHasPermission(user.id, 'idea.review') ||
      await PermissionService.userHasPermission(user.id, 'project.review') ||
      await PermissionService.userHasPermission(user.id, 'council.view')
    const hasLanhDao = await PermissionService.userHasPermission(user.id, 'idea.approve') ||
      await PermissionService.userHasPermission(user.id, 'project.approve')

    let data: Array<{
      key: string
      title: string
      value: number
      unit?: string
      trend?: 'up' | 'down' | 'flat'
      trendPercent?: number
      diffText?: string
      icon?: string
      color?: string
    }> = []

    if (hasPhongKH) {
      const [proposalsPendingRow, ideasPendingRow, projectsManagingRow, registrationRow] =
        await Promise.all([
          ProjectProposal.query().where('status', 'SUBMITTED').count('*', 'total').first(),
          Idea.query().where('status', 'SUBMITTED').count('*', 'total').first(),
          ProjectProposal.query().where('status', 'APPROVED').count('*', 'total').first(),
          CouncilSession.query().where('status', 'OPEN').count('*', 'total').first(),
        ])
      const registrationOpen = getCount(registrationRow)
      data = [
        {
          key: 'proposals_pending',
          title: 'Đề xuất mới chờ xử lý',
          value: getCount(proposalsPendingRow),
          trend: 'up',
          trendPercent: 25,
          icon: 'FileTextOutlined',
          color: '#1890ff',
        },
        {
          key: 'ideas_pending',
          title: 'Ý tưởng mới chờ sơ loại',
          value: getCount(ideasPendingRow),
          trend: 'up',
          trendPercent: 15,
          icon: 'BulbOutlined',
          color: '#faad14',
        },
        {
          key: 'projects_managing',
          title: 'Đề tài đang quản lý',
          value: getCount(projectsManagingRow),
          trend: 'flat',
          icon: 'ProjectOutlined',
          color: '#52c41a',
        },
        {
          key: 'registration_open',
          title: 'Đợt đăng ký đang mở',
          value: registrationOpen,
          trend: registrationOpen > 0 ? 'up' : 'flat',
          trendPercent: registrationOpen > 0 ? 100 : 0,
          icon: 'CalendarOutlined',
          color: '#722ed1',
        },
      ]
    } else if (hasLanhDao) {
      const currentYear = new Date().getFullYear()
      const [totalProjectsRow, budgetRow] = await Promise.all([
        ProjectProposal.query()
          .where('year', currentYear)
          .where('status', 'APPROVED')
          .count('*', 'total')
          .first(),
        ProjectProposal.query()
          .where('status', 'APPROVED')
          .sum('requested_budget_total as total')
          .first(),
      ])
      const totalProjects = getCount(totalProjectsRow)
      const totalBudget = Number(
        (budgetRow?.$extras as { total?: string } | undefined)?.total ?? 0
      )
      const budgetInBillion = totalBudget / 1_000_000_000
      data = [
        {
          key: 'total_projects_year',
          title: 'Tổng đề tài trong năm',
          value: totalProjects,
          trend: 'up',
          trendPercent: 18,
          icon: 'ProjectOutlined',
          color: '#1890ff',
        },
        {
          key: 'budget_disbursed',
          title: 'Kinh phí giải ngân',
          value: Math.round(budgetInBillion * 10) / 10,
          unit: 'tỷ đồng',
          trend: 'up',
          trendPercent: 22,
          icon: 'DollarOutlined',
          color: '#52c41a',
        },
        {
          key: 'acceptance_rate',
          title: 'Tỷ lệ nghiệm thu',
          value: 85,
          unit: '%',
          trend: 'up',
          trendPercent: 5,
          icon: 'CheckCircleOutlined',
          color: '#722ed1',
        },
        {
          key: 'idea_conversion',
          title: 'Ý tưởng → Đề tài',
          value: 32,
          unit: '%',
          trend: 'down',
          trendPercent: -3,
          icon: 'RiseOutlined',
          color: '#faad14',
        },
      ]
    } else {
      // NCV, CNDT — chỉ số từ DB, không hardcode trend
      const myProfile = await ScientificProfile.query().where('user_id', user.id).first()
      const profileId = myProfile ? Number(myProfile.id) : null

      const [myProposalsRow, myIdeasRow, unreadRow, pubsRow] = await Promise.all([
        ProjectProposal.query()
          .where('owner_id', user.id)
          .whereIn('status', ['SUBMITTED', 'CHO_PKH', 'APPROVED'])
          .count('*', 'total')
          .first(),
        Idea.query().where('owner_id', user.id).count('*', 'total').first(),
        Notification.query()
          .where('user_id', user.id)
          .where('read', false)
          .count('*', 'total')
          .first(),
        profileId
          ? Publication.query().where('profile_id', profileId).count('*', 'total').first()
          : Promise.resolve(null),
      ])
      const projectsInProgress = getCount(myProposalsRow)
      const ideasSubmitted = getCount(myIdeasRow)
      const unread = getCount(unreadRow)
      const publicationsCount = getCount(pubsRow)
      data = [
        {
          key: 'projects_in_progress',
          title: 'Đề tài đang thực hiện',
          value: projectsInProgress,
          icon: 'ProjectOutlined',
          color: '#1890ff',
        },
        {
          key: 'publications_count',
          title: 'Kết quả NCKH',
          value: publicationsCount,
          icon: 'CheckCircleOutlined',
          color: '#52c41a',
        },
        {
          key: 'ideas_submitted',
          title: 'Ý tưởng đã nộp',
          value: ideasSubmitted,
          icon: 'BulbOutlined',
          color: '#faad14',
        },
        {
          key: 'notifications_unread',
          title: 'Thông báo chưa đọc',
          value: unread,
          icon: 'BellOutlined',
          color: '#ff4d4f',
        },
      ]
    }

    return response.ok({ success: true, data })
  }

  /**
   * GET /api/home/tasks
   * Danh sách công việc cần làm theo role (dữ liệu mẫu / aggregate)
   */
  async tasks({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const coDuyet = await PermissionService.userHasPermission(user.id, 'idea.review') ||
      await PermissionService.userHasPermission(user.id, 'project.review')
    const coChamHoiDong = await PermissionService.userHasPermission(user.id, 'council.view') ||
      await PermissionService.userHasPermission(user.id, 'council.score')
    const hasLanhDao = await PermissionService.userHasPermission(user.id, 'idea.approve') ||
      await PermissionService.userHasPermission(user.id, 'project.approve')

    type TaskItem = {
      id: string
      type: string
      title: string
      description?: string
      relatedModule: 'IDEA' | 'PROJECT' | 'CV' | 'FINANCE'
      dueDate?: string
      status: 'PENDING' | 'DONE'
      priority: 'HIGH' | 'MEDIUM' | 'LOW'
      link?: string
    }

    let data: TaskItem[] = []

    const layPhienDangCham = () =>
      CouncilSession.query()
        .where('status', 'OPEN')
        .whereExists((sub) => {
          sub
            .from('session_members')
            .whereColumn('session_members.session_id', 'council_sessions.id')
            .where('session_members.member_id', user.id)
        })
        .orderBy('updated_at', 'desc')
        .limit(5)

    const viecChamHoiDong = (s: CouncilSession): TaskItem => ({
      id: `task-council-${s.id}`,
      type: 'PHAN_HOI_DONG',
      title: `Phân hội đồng: ${s.title}`,
      relatedModule: 'IDEA',
      dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19) + 'Z',
      status: 'PENDING',
      priority: 'HIGH',
      link: `/ideas/council?phien=${s.id}`,
    })

    if (coDuyet) {
      const ideasPending = await Idea.query().where('status', 'SUBMITTED').limit(5)
      const proposalsPending = await ProjectProposal.query()
        .whereIn('status', ['SUBMITTED', 'CHO_PKH'])
        .limit(3)
      const sessionsOpen = coChamHoiDong ? await layPhienDangCham() : []
      data = [
        ...ideasPending.slice(0, 1).map((i) => ({
          id: `task-idea-${i.id}`,
          type: 'SO_LOAI_Y_TUONG',
          title: `Sơ loại ý tưởng: ${i.title}`,
          description: `Đợt ${i.createdAt.toFormat('yyyy')}`,
          relatedModule: 'IDEA' as const,
          dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19) + 'Z',
          status: 'PENDING' as const,
          priority: 'HIGH' as const,
          link: '/ideas/review',
        })),
        ...sessionsOpen.map((s) => viecChamHoiDong(s)),
        ...proposalsPending.slice(0, 1).map((p) => ({
          id: `task-proposal-${p.id}`,
          type: 'DUYET_DE_XUAT',
          title: `Duyệt đề xuất: ${p.title}`,
          description: `Từ ${p.ownerName}`,
          relatedModule: 'PROJECT' as const,
          dueDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19) + 'Z',
          status: 'PENDING' as const,
          priority: 'MEDIUM' as const,
          link: '/projects/proposals/review',
        })),
      ].filter(Boolean) as TaskItem[]
      if (data.length === 0) {
        data = [
          {
            id: 'task1',
            type: 'SO_LOAI_Y_TUONG',
            title: 'Sơ loại ý tưởng mới',
            description: 'Đợt 1 năm 2025',
            relatedModule: 'IDEA',
            dueDate: '2025-12-10T00:00:00Z',
            status: 'PENDING',
            priority: 'HIGH',
            link: '/ideas/review',
          },
          {
            id: 'task2',
            type: 'DUYET_DE_XUAT',
            title: 'Duyệt đề xuất đề tài',
            relatedModule: 'PROJECT',
            dueDate: '2025-12-15T00:00:00Z',
            status: 'PENDING',
            priority: 'MEDIUM',
            link: '/projects/proposals/review',
          },
        ]
      }
    } else if (coChamHoiDong) {
      const sessionsOpen = await layPhienDangCham()
      data = sessionsOpen.map((s) => viecChamHoiDong(s))
    } else if (hasLanhDao) {
      data = [
        {
          id: 'task1',
          type: 'PHE_DUYET_DAT_HANG',
          title: 'Phê duyệt đặt hàng ý tưởng chiến lược',
          relatedModule: 'IDEA',
          dueDate: '2025-12-08T00:00:00Z',
          status: 'PENDING',
          priority: 'HIGH',
          link: '/ideas/approve',
        },
        {
          id: 'task2',
          type: 'XEM_XET_DE_XUAT',
          title: 'Xem xét báo cáo tổng kết năm 2025',
          relatedModule: 'PROJECT',
          dueDate: '2025-12-20T00:00:00Z',
          status: 'PENDING',
          priority: 'HIGH',
          link: '/reports/annual',
        },
      ]
    } else {
      // NCV, CNDT — task từ DB thật, không fallback mock
      const myProposals = await ProjectProposal.query()
        .where('owner_id', user.id)
        .whereIn('status', ['SUBMITTED', 'CHO_PKH', 'APPROVED'])
        .orderBy('updated_at', 'desc')
        .limit(5)
      const myIdeas = await Idea.query()
        .where('owner_id', user.id)
        .where('status', 'DRAFT')
        .limit(5)
      data = [
        ...myProposals.map((p) => ({
          id: `task-proposal-${p.id}`,
          type: 'NOP_BAO_CAO_TIEN_DO',
          title: `Theo dõi đề tài: ${p.title}`,
          description: PROPOSAL_STATUS_LABELS[p.status] ?? p.status,
          relatedModule: 'PROJECT' as const,
          status: 'PENDING' as const,
          priority: (p.status === 'SUBMITTED' || p.status === 'CHO_PKH' ? 'HIGH' : 'MEDIUM') as
            | 'HIGH'
            | 'MEDIUM'
            | 'LOW',
          link: `/projects/${p.id}`,
        })),
        ...myIdeas.map((i) => ({
          id: `task-idea-${i.id}`,
          type: 'NOP_Y_TUONG',
          title: `Hoàn thiện ý tưởng: ${i.title}`,
          description: IDEA_STATUS_LABELS[i.status] ?? i.status,
          relatedModule: 'IDEA' as const,
          status: 'PENDING' as const,
          priority: 'HIGH' as const,
          link: `/ideas/${i.id}`,
        })),
      ]
    }

    return response.ok({ success: true, data })
  }

  /**
   * GET /api/home/notifications
   * 5 thông báo gần nhất (chưa ưu tiên unread), format dashboard: content, read, type, priority
   */
  async notifications({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const list = await Notification.query()
      .where('user_id', user.id)
      .orderBy('created_at', 'desc')
      .limit(5)
    const unreadRow = await Notification.query()
      .where('user_id', user.id)
      .where('read', false)
      .count('*', 'total')
      .first()
    const unreadCount = getCount(unreadRow)

    const data = list.map((n) => ({
      id: n.id,
      title: n.title,
      content: n.message,
      createdAt: n.createdAt.toISO(),
      read: n.read,
      type: notificationTypeForDashboard(n.type),
      priority: 'NORMAL' as const,
      link: n.link ?? undefined,
    }))

    return response.ok({ success: true, data, unreadCount })
  }

  /**
   * GET /api/home/my-projects
   * Danh sách đề xuất của user (NCV/CNDT), map sang format "dự án" với status label
   */
  async myProjects({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const list = await ProjectProposal.query()
      .where('owner_id', user.id)
      .whereIn('status', ['SUBMITTED', 'CHO_PKH', 'APPROVED'])
      .orderBy('updated_at', 'desc')
      .limit(20)

    const data = list.map((p) => {
      const startDate =
        p.status === 'APPROVED'
          ? new Date(p.year, 0, 1).toISOString()
          : p.createdAt.toISO()
      const endDate =
        p.status === 'APPROVED'
          ? new Date(p.year + Math.ceil(p.durationMonths / 12), 0, 0).toISOString()
          : null
      return {
        id: String(p.id),
        code: p.code,
        title: p.title,
        level: LEVEL_LABELS[p.level] ?? p.level,
        status: PROPOSAL_STATUS_LABELS[p.status] ?? p.status,
        role: 'CHU_NHIEM' as const,
        startDate,
        endDate,
        // Không bịa % tiến độ — chưa có trường thật trên đề xuất
        progress: undefined,
      }
    })

    return response.ok({ success: true, data })
  }

  /**
   * GET /api/home/my-ideas
   * Danh sách ý tưởng của user với status label và score (nếu có)
   */
  async myIdeas({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const list = await Idea.query()
      .where('owner_id', user.id)
      .orderBy('created_at', 'desc')
      .limit(20)

    const data = list.map((i) => {
      const score =
        i.councilAvgWeightedScore != null
          ? Math.round(Number(i.councilAvgWeightedScore) * 10) / 10
          : undefined
      return {
        id: i.id,
        title: i.title,
        status: IDEA_STATUS_LABELS[i.status] ?? i.status,
        createdAt: i.createdAt.toISO(),
        ...(score !== undefined && { score }),
      }
    })

    return response.ok({ success: true, data })
  }

  /**
   * GET /api/home/workflow-steps (PHONG_KH only)
   */
  async workflowSteps({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const hasPerm = await PermissionService.userHasPermission(user.id, 'idea.review') ||
      await PermissionService.userHasPermission(user.id, 'project.review') ||
      await PermissionService.userHasPermission(user.id, 'council.view')
    if (!hasPerm) {
      return response.forbidden({ success: false, message: 'Chỉ người có quyền sơ loại/duyệt được xem.' })
    }

    const [ideasSubmittedRow, proposalsUnitRow, councilOpenRow, approvedRow, approvedCountRow] =
      await Promise.all([
        Idea.query().where('status', 'SUBMITTED').count('*', 'total').first(),
        ProjectProposal.query().where('status', 'CHO_PKH').count('*', 'total').first(),
        CouncilSession.query().where('status', 'OPEN').count('*', 'total').first(),
        ProjectProposal.query().where('status', 'APPROVED').limit(15),
        ProjectProposal.query().where('status', 'APPROVED').count('*', 'total').first(),
      ])
    const ideaReviewCount = getCount(ideasSubmittedRow)
    const council2aCount = getCount(proposalsUnitRow)
    const councilOpenCount = getCount(councilOpenRow)
    const trackingCount = approvedRow.length
    const acceptanceCount = 4

    const data = [
      {
        key: 'idea_review',
        title: 'Sơ loại ý tưởng',
        description: 'Xem xét và sơ loại ý tưởng mới',
        count: ideaReviewCount,
        status: ideaReviewCount > 0 ? 'process' : 'wait',
        link: '/ideas/review',
      },
      {
        key: 'council_2a',
        title: 'Phân hội đồng 2A',
        description: 'Phân công hội đồng xét duyệt',
        count: council2aCount,
        status: council2aCount > 0 ? 'process' : 'wait',
        link: '/projects/register',
      },
      {
        key: 'scoring_2b',
        title: 'Chấm điểm 2B',
        description: 'Hội đồng chấm điểm đề xuất',
        count: councilOpenCount,
        status: councilOpenCount > 0 ? 'process' : 'wait',
        link: '/ideas/council',
      },
      {
        key: 'tracking_gd3',
        title: 'Theo dõi GĐ3',
        description: 'Theo dõi tiến độ thực hiện',
        count: trackingCount,
        status: 'finish',
        link: '/projects/my',
      },
      {
        key: 'acceptance_gd4',
        title: 'Nghiệm thu GĐ4',
        description: 'Nghiệm thu và đánh giá',
        count: acceptanceCount,
        status: 'wait',
        link: '/projects/acceptance',
      },
    ]

    return response.ok({ success: true, data })
  }

  /**
   * GET /api/home/pending-proposals (PHONG_KH only)
   */
  async pendingProposals({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const hasPerm = await PermissionService.userHasPermission(user.id, 'idea.review') ||
      await PermissionService.userHasPermission(user.id, 'project.review')
    if (!hasPerm) {
      return response.forbidden({ success: false, message: 'Chỉ người có quyền duyệt được xem.' })
    }
    const list = await ProjectProposal.query()
      .whereIn('status', ['SUBMITTED', 'CHO_PKH'])
      .preload('projectProcessType')
      .orderBy('updated_at', 'desc')
      .limit(20)
    const data = list.map((p) => ({
      id: p.id,
      code: p.code,
      title: p.title,
      level: nhanCapDeTai(p),
      ownerName: p.ownerName,
      ownerUnit: p.ownerUnit,
      status: p.status,
      statusLabel: PROPOSAL_STATUS_LABELS[p.status] ?? p.status,
      requestedBudgetTotal: p.requestedBudgetTotal,
      createdAt: p.createdAt.toISO(),
    }))
    return response.ok({ success: true, data })
  }

  /**
   * GET /api/home/delayed-projects (PHONG_KH only)
   * Đề tài chậm tiến độ - mock vì chưa có bảng tiến độ
   */
  async delayedProjects({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const hasPerm = await PermissionService.userHasPermission(user.id, 'project.review') ||
      await PermissionService.userHasPermission(user.id, 'project.view')
    if (!hasPerm) {
      return response.forbidden({ success: false, message: 'Chỉ người có quyền quản lý đề tài được xem.' })
    }
    const list = await ProjectProposal.query()
      .where('status', 'APPROVED')
      .preload('projectProcessType')
      .orderBy('updated_at', 'desc')
      .limit(5)
    const data = list.map((p) => ({
      id: p.id,
      code: p.code,
      title: p.title,
      level: nhanCapDeTai(p),
      ownerName: p.ownerName,
      expectedProgress: 70,
      actualProgress: 35,
      delayReason: 'Chưa có dữ liệu tiến độ',
      link: `/projects/${p.id}`,
    }))
    return response.ok({ success: true, data })
  }

  /**
   * GET /api/home/charts (LANH_DAO only)
   */
  async charts({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const hasPerm = await PermissionService.userHasPermission(user.id, 'idea.approve') ||
      await PermissionService.userHasPermission(user.id, 'project.approve') ||
      await PermissionService.userHasPermission(user.id, 'dashboard.view_all')
    if (!hasPerm) {
      return response.forbidden({ success: false, message: 'Chỉ người có quyền phê duyệt/xem dashboard được xem.' })
    }
    const allApproved = await ProjectProposal.query()
      .where('status', 'APPROVED')
      .select('year', 'level')
    const byYearMap = new Map<number, number>()
    const byLevelMap = new Map<string, number>()
    for (const p of allApproved) {
      byYearMap.set(p.year, (byYearMap.get(p.year) ?? 0) + 1)
      byLevelMap.set(p.level, (byLevelMap.get(p.level) ?? 0) + 1)
    }
    const projectsByYear = Array.from(byYearMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([year, value]) => ({ year: String(year), value }))
    const projectsByLevel = Array.from(byLevelMap.entries())
      .map(([level, value]) => ({ name: LEVEL_LABELS[level] ?? level, value }))
      .sort((a, b) => b.value - a.value)
    const months = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12']
    const growthTrend = months.slice(0, 4).flatMap((month, i) => [
      { month, value: 10 + i * 2, type: 'Đề tài mới' },
      { month, value: 5 + i, type: 'Nghiệm thu' },
    ])
    return response.ok({
      success: true,
      data: {
        projectsByYear:
          projectsByYear.length > 0
            ? projectsByYear
            : [
                { year: '2024', value: 118 },
                { year: '2025', value: 128 },
              ],
        projectsByLevel:
          projectsByLevel.length > 0
            ? projectsByLevel
            : [
                { name: 'Cấp Trường', value: 75 },
                { name: 'Cấp Bộ', value: 38 },
                { name: 'Cấp Nhà nước', value: 15 },
              ],
        growthTrend,
      },
    })
  }

  /**
   * GET /api/home/top-projects (LANH_DAO only)
   */
  async topProjects({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const hasPerm = await PermissionService.userHasPermission(user.id, 'idea.approve') ||
      await PermissionService.userHasPermission(user.id, 'dashboard.view_all')
    if (!hasPerm) {
      return response.forbidden({ success: false, message: 'Chỉ người có quyền xem dashboard được xem.' })
    }
    const year = Number(request.input('year', 0))
    const department = String(request.input('department', '')).trim()

    const query = ProjectProposal.query().where('status', 'APPROVED')
    if (year > 2000) query.where('year', year)
    if (department) query.whereILike('owner_unit', `%${department}%`)

    const list = await query
      .orderBy('requested_budget_total', 'desc')
      .limit(5)
    const data = list.map((p) => ({
      id: p.id,
      code: p.code,
      title: p.title,
      level: LEVEL_LABELS[p.level] ?? p.level,
      budget: p.requestedBudgetTotal ?? 0,
      progress: 65,
    }))
    return response.ok({ success: true, data })
  }

  /**
   * GET /api/home/top-researchers (LANH_DAO only)
   */
  async topResearchers({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const hasPerm = await PermissionService.userHasPermission(user.id, 'dashboard.view_all')
    if (!hasPerm) {
      return response.forbidden({ success: false, message: 'Chỉ người có quyền xem dashboard được xem.' })
    }
    const year = Number(request.input('year', 0))
    const department = String(request.input('department', '')).trim()

    const ideaQuery = Idea.query().select('owner_id')
    if (department) ideaQuery.whereILike('owner_unit', `%${department}%`)
    const ideas = await ideaQuery

    const propQuery = ProjectProposal.query()
      .where('status', 'APPROVED')
      .select('owner_id')
    if (year > 2000) propQuery.where('year', year)
    if (department) propQuery.whereILike('owner_unit', `%${department}%`)
    const proposals = await propQuery
    const ideaMap = new Map<number, number>()
    for (const i of ideas) {
      const id = i.ownerId
      ideaMap.set(id, (ideaMap.get(id) ?? 0) + 1)
    }
    const proposalMap = new Map<number, number>()
    for (const p of proposals) {
      const id = p.ownerId
      proposalMap.set(id, (proposalMap.get(id) ?? 0) + 1)
    }
    const userIds = new Set([...ideaMap.keys(), ...proposalMap.keys()])
    const users = await User.query().whereIn('id', Array.from(userIds))
    const combined = users.map((u) => ({
      id: u.id,
      name: u.fullName,
      department: u.unit ?? '',
      projectCount: proposalMap.get(u.id) ?? 0,
      ideaCount: ideaMap.get(u.id) ?? 0,
    }))
    combined.sort((a, b) => b.projectCount * 2 + b.ideaCount - (a.projectCount * 2 + a.ideaCount))
    const data = combined.slice(0, 5)
    return response.ok({ success: true, data })
  }

  /**
   * GET /api/home/overview
   * Dashboard tổng quát cho nghiên cứu giảng viên/sinh viên và khởi nghiệp sinh viên.
   */
  async overview({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const hasPerm = await PermissionService.userHasPermission(user.id, 'dashboard.view_all')
    if (!hasPerm) {
      return response.forbidden({ success: false, message: 'Chỉ người có quyền xem dashboard được xem.' })
    }

    const currentYear = new Date().getFullYear()
    const yearInput = Number(request.input('year', 0))
    const filterYear = Number.isFinite(yearInput) && yearInput > 0 ? yearInput : null
    const departmentIdInput = Number(request.input('departmentId', 0))
    const filterDepartmentId = Number.isFinite(departmentIdInput) && departmentIdInput > 0 ? departmentIdInput : null
    const filterField = String(request.input('field', '') || '').trim()

    const years = DashboardOverviewService.buildRecentYears(currentYear, 5)

    const projectBase = db.from('projects as p').whereNull('p.deleted_at')
    if (filterYear) {
      projectBase.where((q) => {
        q.where('p.year', filterYear).orWhereRaw('p.year IS NULL AND EXTRACT(YEAR FROM p.created_at) = ?', [filterYear])
      })
    }
    if (filterDepartmentId) projectBase.where('p.department_id', filterDepartmentId)
    if (filterField) projectBase.whereILike('p.field', `%${filterField}%`)

    const startupBase = db
      .from('startup_projects as sp')
      .leftJoin('research_startup_fields as rsf', 'sp.research_startup_field_id', 'rsf.id')
      .whereNull('sp.deleted_at')
    if (filterYear) startupBase.where('sp.year', filterYear)
    if (filterDepartmentId) startupBase.where('sp.department_id', filterDepartmentId)
    if (filterField) {
      startupBase.where((q) => {
        q.whereILike('rsf.name', `%${filterField}%`).orWhereILike('rsf.code', `%${filterField}%`)
      })
    }

    const studentsQ = Student.query()
    if (filterDepartmentId) studentsQ.where('department_id', filterDepartmentId)

    // Số chuyên viên/giảng viên: lấy từ danh mục nhân sự (staffs), không đếm users đăng nhập
    const staffsCountQ = db.from('staffs')
    if (filterDepartmentId) staffsCountQ.where('department_id', filterDepartmentId)

    const verifiedProfilesQ = ScientificProfile.query()
      .join('users', 'scientific_profiles.user_id', 'users.id')
      .where('scientific_profiles.status', 'VERIFIED')
      .where('users.is_active', true)
    if (filterDepartmentId) verifiedProfilesQ.where('users.department_id', filterDepartmentId)

    const [
      studentsCountRow,
      lecturersCountRow,
      profilesVerifiedRow,
      researchProjectCountRow,
      studentResearchCountRow,
      startupCountRow,
      activeUnitsRow,
      activeFieldsProjectRow,
      activeFieldsStartupRow,
    ] = await Promise.all([
      studentsQ.count('*', 'total').first(),
      staffsCountQ.count('* as total').first(),
      verifiedProfilesQ.count('*', 'total').first(),
      projectBase
        .clone()
        .whereIn('p.project_type', ['RESEARCH_PROJECT', 'LECTURER_RESEARCH'])
        .count('*', 'total')
        .first(),
      projectBase
        .clone()
        .where('p.project_type', 'STUDENT_RESEARCH')
        .count('*', 'total')
        .first(),
      startupBase.clone().count('*', 'total').first(),
      projectBase.clone().whereNotNull('p.department_id').countDistinct('p.department_id as total').first(),
      projectBase.clone().whereNotNull('p.field').countDistinct('p.field as total').first(),
      startupBase.clone().whereNotNull('rsf.name').countDistinct('rsf.name as total').first(),
    ])

    const trendProjectQuery = db
      .from('projects as p')
      .whereNull('p.deleted_at')
      .whereRaw('COALESCE(p.year, EXTRACT(YEAR FROM p.created_at)::int) = ANY(?)', [years])
      .select(db.raw('COALESCE(p.year, EXTRACT(YEAR FROM p.created_at)::int) as year'), 'p.project_type')
      .count('* as total')
      .groupByRaw('COALESCE(p.year, EXTRACT(YEAR FROM p.created_at)::int), p.project_type')
    if (filterDepartmentId) trendProjectQuery.where('p.department_id', filterDepartmentId)
    if (filterField) trendProjectQuery.whereILike('p.field', `%${filterField}%`)
    const trendProjectRows = await trendProjectQuery

    const trendStartupQuery = db
      .from('startup_projects as sp')
      .leftJoin('research_startup_fields as rsf', 'sp.research_startup_field_id', 'rsf.id')
      .whereNull('sp.deleted_at')
      .whereIn('sp.year', years)
      .select('sp.year')
      .count('* as total')
      .groupBy('sp.year')
    if (filterDepartmentId) trendStartupQuery.where('sp.department_id', filterDepartmentId)
    if (filterField) {
      trendStartupQuery.where((b) => {
        b.whereILike('rsf.name', `%${filterField}%`).orWhereILike('rsf.code', `%${filterField}%`)
      })
    }
    const trendStartupRows = await trendStartupQuery

    const trendMap = DashboardOverviewService.buildTrendMap(years)
    for (const row of trendProjectRows as Array<{ year: number; project_type: string; total: string | number }>) {
      const year = Number(row.year)
      const point = trendMap.get(year)
      if (!point) continue
      const value = Number(row.total ?? 0)
      if (row.project_type === 'STUDENT_RESEARCH') point.studentResearch += value
      else point.researchProject += value
    }
    for (const row of trendStartupRows as Array<{ year: number; total: string | number }>) {
      const point = trendMap.get(Number(row.year))
      if (!point) continue
      point.startup += Number(row.total ?? 0)
    }
    const trend = [...trendMap.values()]

    const projectUnitQuery = db
      .from('projects as p')
      .leftJoin('departments as d', 'p.department_id', 'd.id')
      .whereNull('p.deleted_at')
      .select(db.raw(`COALESCE(d.name, p.leader_unit, 'Chưa phân đơn vị') as unit`))
      .select(
        db.raw(
          `SUM(CASE WHEN p.project_type = 'STUDENT_RESEARCH' THEN 0 ELSE 1 END)::int as research_project`
        )
      )
      .select(db.raw(`SUM(CASE WHEN p.project_type = 'STUDENT_RESEARCH' THEN 1 ELSE 0 END)::int as student_research`))
      .groupByRaw(`COALESCE(d.name, p.leader_unit, 'Chưa phân đơn vị')`)
    if (filterYear) {
      projectUnitQuery.where((q) => {
        q.where('p.year', filterYear).orWhereRaw('p.year IS NULL AND EXTRACT(YEAR FROM p.created_at) = ?', [filterYear])
      })
    }
    if (filterDepartmentId) projectUnitQuery.where('p.department_id', filterDepartmentId)
    if (filterField) projectUnitQuery.whereILike('p.field', `%${filterField}%`)
    const projectUnitRows = (await projectUnitQuery) as Array<{
      unit: string
      research_project: string | number
      student_research: string | number
    }>

    const startupUnitQuery = db
      .from('startup_projects as sp')
      .leftJoin('departments as d', 'sp.department_id', 'd.id')
      .leftJoin('research_startup_fields as rsf', 'sp.research_startup_field_id', 'rsf.id')
      .whereNull('sp.deleted_at')
      .select(db.raw(`COALESCE(d.name, 'Chưa phân đơn vị') as unit`))
      .count('* as startup')
      .groupByRaw(`COALESCE(d.name, 'Chưa phân đơn vị')`)
    if (filterYear) startupUnitQuery.where('sp.year', filterYear)
    if (filterDepartmentId) startupUnitQuery.where('sp.department_id', filterDepartmentId)
    if (filterField) {
      startupUnitQuery.where((b) => {
        b.whereILike('rsf.name', `%${filterField}%`).orWhereILike('rsf.code', `%${filterField}%`)
      })
    }
    const startupUnitRows = (await startupUnitQuery) as Array<{ unit: string; startup: string | number }>

    const unitStats = DashboardOverviewService.mergeUnitStats(projectUnitRows, startupUnitRows)

    const projectFieldQuery = db
      .from('projects as p')
      .whereNull('p.deleted_at')
      .whereNotNull('p.field')
      .select(db.raw(`COALESCE(p.field, 'Chưa phân lĩnh vực') as field`))
      .select(
        db.raw(
          `SUM(CASE WHEN p.project_type = 'STUDENT_RESEARCH' THEN 0 ELSE 1 END)::int as research_project`
        )
      )
      .select(db.raw(`SUM(CASE WHEN p.project_type = 'STUDENT_RESEARCH' THEN 1 ELSE 0 END)::int as student_research`))
      .groupByRaw(`COALESCE(p.field, 'Chưa phân lĩnh vực')`)
    if (filterYear) {
      projectFieldQuery.where((q) => {
        q.where('p.year', filterYear).orWhereRaw('p.year IS NULL AND EXTRACT(YEAR FROM p.created_at) = ?', [filterYear])
      })
    }
    if (filterDepartmentId) projectFieldQuery.where('p.department_id', filterDepartmentId)
    if (filterField) projectFieldQuery.whereILike('p.field', `%${filterField}%`)
    const projectFieldRows = (await projectFieldQuery) as Array<{
      field: string
      research_project: string | number
      student_research: string | number
    }>

    const startupFieldQuery = db
      .from('startup_projects as sp')
      .leftJoin('research_startup_fields as rsf', 'sp.research_startup_field_id', 'rsf.id')
      .whereNull('sp.deleted_at')
      .select(db.raw(`COALESCE(rsf.name, 'Chưa phân lĩnh vực') as field`))
      .count('* as startup')
      .groupByRaw(`COALESCE(rsf.name, 'Chưa phân lĩnh vực')`)
    if (filterYear) startupFieldQuery.where('sp.year', filterYear)
    if (filterDepartmentId) startupFieldQuery.where('sp.department_id', filterDepartmentId)
    if (filterField) {
      startupFieldQuery.where((b) => {
        b.whereILike('rsf.name', `%${filterField}%`).orWhereILike('rsf.code', `%${filterField}%`)
      })
    }
    const startupFieldRows = (await startupFieldQuery) as Array<{ field: string; startup: string | number }>

    const fieldStats = DashboardOverviewService.mergeFieldStats(projectFieldRows, startupFieldRows)
    const alerts = DashboardOverviewService.buildAlerts(trend, unitStats, fieldStats)

    const pubByTypeBase = db
      .from('publications as pub')
      .join('scientific_profiles as sp', 'pub.profile_id', 'sp.id')
      .join('users as u', 'sp.user_id', 'u.id')
      .where('u.is_active', true)

    if (filterYear) {
      pubByTypeBase.where((q) => {
        q.whereRaw('COALESCE(EXTRACT(YEAR FROM pub.published_at)::int, pub.year) = ?', [filterYear]).orWhereRaw(
          '(pub.published_at IS NULL AND pub.year IS NULL AND EXTRACT(YEAR FROM pub.created_at)::int = ?)',
          [filterYear]
        )
      })
    }
    if (filterDepartmentId) {
      pubByTypeBase.where((q) => {
        q.where('u.department_id', filterDepartmentId).orWhere('sp.department_id', filterDepartmentId)
      })
    }
    if (filterField) {
      pubByTypeBase.whereILike('sp.main_research_area', `%${filterField}%`)
    }

    const [pubCountByTypeRows, researchOutputTypeRows] = await Promise.all([
      pubByTypeBase.clone().select('pub.research_output_type_id').count('* as total').groupBy('pub.research_output_type_id'),
      ResearchOutputType.query().select('id', 'parentId', 'code', 'name', 'sortOrder').orderBy('sortOrder', 'asc'),
    ])

    const typeNodes = researchOutputTypeRows.map((t) => ({
      id: t.id,
      parentId: t.parentId,
      code: t.code,
      name: t.name,
      sortOrder: t.sortOrder,
    }))
    const typeById = new Map(typeNodes.map((t) => [t.id, t]))
    const rootTypes = typeNodes.filter((t) => t.parentId == null)
    const publicationsByRootType = DashboardOverviewService.aggregatePublicationsByRootType(
      pubCountByTypeRows as Array<{ research_output_type_id: number | null; total: string | number }>,
      typeById,
      rootTypes
    )

    const departments = await db
      .from('departments')
      .where('status', 'ACTIVE')
      .select('id', 'name')
      .orderBy('display_order', 'asc')
      .orderBy('name', 'asc')

    const fields = [...new Set(fieldStats.map((f) => f.field).filter((v) => !!v && v !== 'Chưa phân lĩnh vực'))]

    return response.ok({
      success: true,
      data: {
        filters: {
          year: filterYear,
          departmentId: filterDepartmentId,
          field: filterField || null,
          yearOptions: years,
          departments,
          fields,
        },
        kpis: {
          totalLecturers: getCount(lecturersCountRow),
          totalStudents: getCount(studentsCountRow),
          verifiedProfiles: getCount(profilesVerifiedRow),
          researchProjects: getCount(researchProjectCountRow),
          studentResearchProjects: getCount(studentResearchCountRow),
          startupProjects: getCount(startupCountRow),
          activeUnits: getCount(activeUnitsRow),
          activeFields: getCount(activeFieldsProjectRow) + getCount(activeFieldsStartupRow),
        },
        trend,
        unitStats,
        fieldStats,
        topUnits: unitStats.slice(0, 8),
        topFields: fieldStats.slice(0, 8),
        publicationsByRootType,
        alerts,
      },
    })
  }

  /**
   * GET /api/home/warnings (LANH_DAO only)
   */
  async warnings({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    const hasPerm = await PermissionService.userHasPermission(user.id, 'dashboard.view_all')
    if (!hasPerm) {
      return response.forbidden({ success: false, message: 'Chỉ người có quyền xem dashboard được xem.' })
    }
    const delayed = await ProjectProposal.query()
      .where('status', 'APPROVED')
      .limit(1)
    const data = [
      ...delayed.map((p) => ({
        id: `w-${p.id}`,
        title: `Đề tài ${p.code} cần theo dõi tiến độ`,
        type: 'DELAY',
        severity: 'HIGH',
        description: 'Tiến độ cần cập nhật trên hệ thống.',
        link: `/projects/${p.id}`,
      })),
      {
        id: 'w2',
        title: 'Kinh phí Q4 chưa giải ngân',
        type: 'BUDGET',
        severity: 'MEDIUM',
        description: '3 đề tài chưa hoàn thành thủ tục giải ngân Q4',
        link: '/finance/pending',
      },
      {
        id: 'w3',
        title: 'Deadline nghiệm thu cuối năm',
        type: 'DEADLINE',
        severity: 'HIGH',
        description: '5 đề tài cần nghiệm thu trước 31/12/2025',
        link: '/projects/acceptance',
      },
    ]
    return response.ok({ success: true, data })
  }
}
