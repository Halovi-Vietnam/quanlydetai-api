import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import * as XLSX from 'xlsx'
import Idea, { type IdeaStatus } from '#models/idea'
import IdeaComment from '#models/idea_comment'
import Notification from '#models/notification'
import ProjectOutline from '#models/project_outline'
import IdeaPermissionService from '#services/idea_permission_service'
import IdeaToProposalService from '#services/idea_to_proposal_service'
import ProjectOutlineService from '#services/project_outline_service'

const VALID_KANBAN_STATUSES: IdeaStatus[] = [
  'DRAFT',
  'SUBMITTED',
  'REVIEWING',
  'APPROVED_INTERNAL',
  'PROPOSED_FOR_ORDER',
  'APPROVED_FOR_ORDER',
  'REJECTED',
]

const STATUS_LABELS: Record<IdeaStatus, string> = {
  DRAFT: 'Nháp',
  SUBMITTED: 'Đã nộp',
  REVIEWING: 'Đang sơ loại',
  APPROVED_INTERNAL: 'Đạt sơ loại',
  PROPOSED_FOR_ORDER: 'Đề xuất đặt hàng',
  APPROVED_FOR_ORDER: 'Phê duyệt đặt hàng',
  REJECTED: 'Từ chối',
}

/**
 * Controller mở rộng cho Module 2 (Ngân hàng ý tưởng):
 * - Xuất Excel danh mục đặt hàng
 * - Mời thuyết minh thẳng Module 4 (Phương án A)
 * - Chuyển trạng thái tự do trên Kanban/Pipeline
 * - Thread thảo luận (reply 1 cấp + thông báo chuông)
 */
export default class IdeaExtensionsController {
  /** GET /api/ideas/export-order-excel */
  async exportOrderExcel({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    if (!(await IdeaPermissionService.canViewIdeaBank(user))) {
      return response.forbidden({
        success: false,
        message: 'Bạn không có quyền xem ngân hàng ý tưởng.',
      })
    }
    const statusParam = String(request.input('status', '')).trim()
    const field = String(request.input('field', '')).trim()
    const keyword = String(request.input('keyword', '')).trim()
    const year = Number(request.input('year', 0))

    const query = Idea.query()
      .where((b) => b.whereNot('status', 'DRAFT').orWhere('owner_id', user.id))
      .orderBy('created_at', 'desc')

    if (statusParam && statusParam !== 'ALL') {
      const list = statusParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (list.length === 1) query.where('status', list[0])
      else if (list.length > 1) query.whereIn('status', list)
    } else {
      // Mặc định xuất danh mục đề xuất & phê duyệt đặt hàng
      query.whereIn('status', ['PROPOSED_FOR_ORDER', 'APPROVED_FOR_ORDER'])
    }

    if (field) query.where('field', field)
    if (keyword) {
      query.where((q) => {
        q.whereILike('code', `%${keyword}%`)
          .orWhereILike('title', `%${keyword}%`)
          .orWhereILike('owner_name', `%${keyword}%`)
          .orWhereILike('owner_unit', `%${keyword}%`)
      })
    }
    if (year > 2000) {
      const start = DateTime.fromObject({ year, month: 1, day: 1 }).startOf('day').toISO()
      const end = DateTime.fromObject({ year, month: 12, day: 31 }).endOf('day').toISO()
      if (start && end) query.whereBetween('created_at', [start, end])
    }

    const ideas = await query

    const rows = ideas.map((i, idx) => ({
      STT: idx + 1,
      'Mã ý tưởng': i.code,
      'Tên ý tưởng': i.title,
      'Lĩnh vực': i.field || '',
      'Tác giả': i.ownerName || '',
      'Đơn vị': i.ownerUnit || '',
      'Trạng thái': STATUS_LABELS[i.status] || i.status,
      'Điểm HĐ': i.councilAvgWeightedScore != null ? Number(i.councilAvgWeightedScore).toFixed(2) : '',
      'Cấp phù hợp': Array.isArray(i.suitableLevels) ? i.suitableLevels.join(', ') : '',
      'Mã đề tài/đề xuất': i.linkedProjectId || '',
      'Ngày tạo': i.createdAt ? i.createdAt.toFormat('dd/MM/yyyy') : '',
    }))

    const ws = XLSX.utils.json_to_sheet(
      rows.length
        ? rows
        : [
            {
              STT: '',
              'Mã ý tưởng': 'Không có dữ liệu phù hợp bộ lọc',
            },
          ]
    )
    ws['!cols'] = [
      { wch: 6 },
      { wch: 18 },
      { wch: 46 },
      { wch: 24 },
      { wch: 22 },
      { wch: 26 },
      { wch: 22 },
      { wch: 10 },
      { wch: 24 },
      { wch: 20 },
      { wch: 14 },
    ]

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'DanhMucDatHang')
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer

    const fileName = `danh_muc_dat_hang_${DateTime.now().toFormat('yyyyLLdd_HHmm')}.xlsx`
    response.header(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
    response.header('Content-Disposition', `attachment; filename="${fileName}"`)
    return response.send(buf)
  }

  /**
   * POST /api/ideas/:id/invite-outline
   * Phương án A: Tự tạo/duyệt ProjectProposal + khởi tạo bản nháp ProjectOutline (Module 4)
   * và bắn thông báo chuông mời chủ nhiệm điền thuyết minh.
   */
  async inviteOutline({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    const allowed =
      (await IdeaPermissionService.canCreateProjectFromIdea(user)) ||
      (await IdeaPermissionService.canReceiveIdea(user)) ||
      user.role === 'ADMIN'
    if (!allowed) {
      return response.forbidden({
        success: false,
        message: 'Bạn không có quyền mời thuyết minh cho ý tưởng này.',
      })
    }

    const idea = await Idea.find(params.id)
    if (!idea) {
      return response.notFound({ success: false, message: 'Không tìm thấy ý tưởng.' })
    }
    if (idea.status !== 'APPROVED_FOR_ORDER') {
      return response.badRequest({
        success: false,
        message: 'Chỉ mời thuyết minh khi ý tưởng đã được Phê duyệt đặt hàng.',
      })
    }

    const { proposal } = await IdeaToProposalService.createDraftFromIdea(idea, user.id)
    if (proposal.status !== 'APPROVED') {
      proposal.status = 'APPROVED'
      await proposal.save()
    }

    let outline = await ProjectOutline.query().where('project_proposal_id', proposal.id).first()
    let createdOutline = false
    if (!outline) {
      outline = await ProjectOutlineService.createFromProposal(proposal, user.id)
      createdOutline = true
    }

    // Bắn thông báo chuông mời chủ nhiệm vào điền thuyết minh Module 4
    await Notification.create({
      userId: idea.ownerId,
      type: 'IDEA_STATUS_CHANGED',
      title: `Mời nộp thuyết minh cho ý tưởng ${idea.code}`,
      message: `Ý tưởng "${idea.title}" đã được mời lập thuyết minh (${outline.code}). Vui lòng hoàn thiện hồ sơ thuyết minh.`,
      link: `/projects/outlines/form/${outline.id}`,
      read: false,
    })

    return response.ok({
      success: true,
      message: createdOutline
        ? `Đã tạo bản nháp thuyết minh ${outline.code} và gửi lời mời đến chủ nhiệm.`
        : `Đã gửi lại lời mời hoàn thiện thuyết minh ${outline.code}.`,
      data: {
        ideaId: idea.id,
        proposalId: proposal.id,
        proposalCode: proposal.code,
        outlineId: outline.id,
        outlineCode: outline.code,
        createdOutline,
      },
    })
  }

  /**
   * PATCH /api/ideas/:id/kanban-status
   * Cho phép Admin / Phòng KH kéo thả tự do giữa các cột Kanban (bắt buộc lý do nếu sang REJECTED).
   */
  async kanbanStatus({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const allowed =
      user.role === 'ADMIN' ||
      (await IdeaPermissionService.canReceiveIdea(user)) ||
      (await IdeaPermissionService.canApproveOrder(user))
    if (!allowed) {
      return response.forbidden({
        success: false,
        message: 'Bạn không có quyền thay đổi trạng thái ý tưởng trên Kanban.',
      })
    }

    const idea = await Idea.find(params.id)
    if (!idea) {
      return response.notFound({ success: false, message: 'Không tìm thấy ý tưởng.' })
    }

    const targetStatus = String(request.input('status', '')).trim() as IdeaStatus
    const reason = String(request.input('reason', '')).trim()

    if (!VALID_KANBAN_STATUSES.includes(targetStatus)) {
      return response.badRequest({ success: false, message: 'Trạng thái không hợp lệ.' })
    }
    if (targetStatus === 'REJECTED' && !reason) {
      return response.unprocessableEntity({
        success: false,
        message: 'Vui lòng nhập lý do khi kéo ý tưởng sang cột Từ chối.',
      })
    }

    const oldStatus = idea.status
    idea.status = targetStatus
    if (targetStatus === 'REJECTED') {
      idea.rejectedStage = 'PHONG_KH_SO_LOAI'
      idea.rejectedReason = reason
      idea.rejectedByRole = 'PHONG_KH'
      idea.rejectedAt = DateTime.now()
    } else if (oldStatus === 'REJECTED') {
      idea.rejectedStage = null
      idea.rejectedReason = null
      idea.rejectedByRole = null
      idea.rejectedAt = null
    }
    await idea.save()

    if (oldStatus !== targetStatus && idea.ownerId !== user.id) {
      await Notification.create({
        userId: idea.ownerId,
        type: 'IDEA_STATUS_CHANGED',
        title: `Ý tưởng ${idea.code} đã chuyển trạng thái`,
        message: `Ý tưởng "${idea.title}" được chuyển từ "${STATUS_LABELS[oldStatus]}" sang "${STATUS_LABELS[targetStatus]}".`,
        link: `/ideas/my`,
        read: false,
      })
    }

    return response.ok({
      success: true,
      message: `Đã chuyển ý tưởng sang trạng thái "${STATUS_LABELS[targetStatus]}".`,
      data: {
        id: idea.id,
        status: idea.status,
        rejectedReason: idea.rejectedReason,
      },
    })
  }

  /**
   * Kiểm tra quyền xem/thảo luận ý tưởng:
   * - Chủ ý tưởng, Giảng viên/Cán bộ, Phòng KH, Hội đồng, Lãnh đạo, Admin: được phép.
   * - Sinh viên khác (roleLabel === 'Sinh viên' và không phải chủ ý tưởng): bị chặn.
   */
  private canAccessComments(user: { id: number; role?: string; roleLabel?: string | null }, idea: Idea) {
    if (Number(idea.ownerId) === Number(user.id)) return true
    if (user.role === 'ADMIN') return true
    if ((user.roleLabel || '').trim().toLowerCase() === 'sinh viên') {
      return false
    }
    return true
  }

  /** GET /api/ideas/:id/comments */
  async listComments({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    const idea = await Idea.find(params.id)
    if (!idea) {
      return response.notFound({ success: false, message: 'Không tìm thấy ý tưởng.' })
    }
    if (!(await IdeaPermissionService.canViewIdea(user, idea))) {
      return response.forbidden({ success: false, message: 'Bạn không có quyền xem ý tưởng này.' })
    }
    if (!this.canAccessComments(user, idea)) {
      return response.forbidden({
        success: false,
        message: 'Sinh viên chỉ được xem và thảo luận trên ý tưởng của mình.',
      })
    }

    const rows = await IdeaComment.query()
      .where('idea_id', idea.id)
      .preload('user')
      .orderBy('created_at', 'asc')

    const serialized = rows.map((c) => ({
      id: c.id,
      ideaId: c.ideaId,
      userId: c.userId,
      userName: c.user?.fullName || c.user?.email || 'Người dùng',
      userRole: c.user?.roleLabel || c.user?.role || '',
      parentId: c.parentId,
      content: c.content,
      createdAt: c.createdAt?.toISO() || '',
    }))

    return response.ok({ success: true, data: serialized })
  }

  /** POST /api/ideas/:id/comments — hỗ trợ reply 1 cấp + thông báo chuông */
  async createComment({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const idea = await Idea.find(params.id)
    if (!idea) {
      return response.notFound({ success: false, message: 'Không tìm thấy ý tưởng.' })
    }
    if (!(await IdeaPermissionService.canViewIdea(user, idea))) {
      return response.forbidden({ success: false, message: 'Bạn không có quyền xem ý tưởng này.' })
    }
    if (!this.canAccessComments(user, idea)) {
      return response.forbidden({
        success: false,
        message: 'Sinh viên chỉ được thảo luận trên ý tưởng của mình.',
      })
    }

    const content = String(request.input('content', '')).trim()
    const rawParentId = request.input('parentId')
    let parentId: number | null = rawParentId ? Number(rawParentId) : null

    if (!content) {
      return response.unprocessableEntity({
        success: false,
        message: 'Nội dung thảo luận không được để trống.',
      })
    }

    let parentComment: IdeaComment | null = null
    if (parentId) {
      parentComment = await IdeaComment.query()
        .where('id', parentId)
        .where('idea_id', idea.id)
        .first()
      if (!parentComment) {
        return response.badRequest({ success: false, message: 'Bình luận gốc không tồn tại.' })
      }
      // Giữ reply tối đa 1 cấp: nếu reply vào 1 reply con thì gán parentId về comment cha gốc
      if (parentComment.parentId) {
        parentId = parentComment.parentId
      }
    }

    const comment = await IdeaComment.create({
      ideaId: idea.id,
      userId: user.id,
      parentId,
      content,
    })
    await comment.load('user')

    const actorName = user.fullName || user.email
    const notifiedUserIds = new Set<number>([user.id])

    // Thông báo chuông cho chủ ý tưởng
    if (!notifiedUserIds.has(idea.ownerId)) {
      notifiedUserIds.add(idea.ownerId)
      await Notification.create({
        userId: idea.ownerId,
        type: 'IDEA_STATUS_CHANGED',
        title: `Bình luận mới trong ý tưởng ${idea.code}`,
        message: `${actorName} vừa bình luận: "${content.slice(0, 120)}"`,
        link: `/ideas/my`,
        read: false,
      })
    }

    // Thông báo chuông cho tác giả bình luận gốc nếu là reply
    if (parentComment && !notifiedUserIds.has(parentComment.userId)) {
      notifiedUserIds.add(parentComment.userId)
      await Notification.create({
        userId: parentComment.userId,
        type: 'IDEA_STATUS_CHANGED',
        title: `${actorName} đã trả lời bình luận của bạn`,
        message: `Trong ý tưởng ${idea.code}: "${content.slice(0, 120)}"`,
        link: `/ideas/review`,
        read: false,
      })
    }

    return response.created({
      success: true,
      message: 'Đã gửi bình luận.',
      data: {
        id: comment.id,
        ideaId: comment.ideaId,
        userId: comment.userId,
        userName: comment.user?.fullName || comment.user?.email || 'Người dùng',
        userRole: comment.user?.roleLabel || comment.user?.role || '',
        parentId: comment.parentId,
        content: comment.content,
        createdAt: comment.createdAt?.toISO() || '',
      },
    })
  }

  /** DELETE /api/ideas/:id/comments/:commentId */
  async deleteComment({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    const comment = await IdeaComment.query()
      .where('id', params.commentId)
      .where('idea_id', params.id)
      .first()
    if (!comment) {
      return response.notFound({ success: false, message: 'Không tìm thấy bình luận.' })
    }
    if (comment.userId !== user.id && user.role !== 'ADMIN') {
      return response.forbidden({
        success: false,
        message: 'Chỉ tác giả bình luận hoặc Quản trị viên được phép xóa.',
      })
    }

    await comment.delete()
    return response.ok({ success: true, message: 'Đã xóa bình luận.' })
  }
}
