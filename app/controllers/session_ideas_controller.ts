import type { HttpContext } from '@adonisjs/core/http'
import CouncilSession from '#models/council_session'
import SessionIdea from '#models/session_idea'
import Idea from '#models/idea'
import IdeaCouncilScore from '#models/idea_council_score'
import CouncilPermissionService from '#services/council_permission_service'
import { addSessionIdeasValidator } from '#validators/council_validator'

/**
 * Ý tưởng trong phiên: GET list, POST add (batch), DELETE remove.
 */
export default class SessionIdeasController {
  /**
   * GET /api/council-sessions/:id/available-ideas
   * Lấy ý tưởng APPROVED_INTERNAL (và REVIEWING để hiển thị) chưa có trong phiên.
   * Chỉ thêm được ý tưởng APPROVED_INTERNAL.
   */
  async availableIdeas({ auth, params, response }: HttpContext) {
    const canManage = await CouncilPermissionService.canManageCouncil(auth.use('api').user!)
    if (!canManage) return response.forbidden({ success: false, message: 'Chỉ Phòng KH được chọn ý tưởng.' })
    const session = await CouncilSession.find(params.id)
    if (!session) return response.notFound({ success: false, message: 'Không tìm thấy phiên.' })
    const existingIds = (
      await SessionIdea.query().where('session_id', params.id).select('idea_id')
    ).map((si) => si.ideaId)
    const ideas = await Idea.query()
      .whereIn('status', ['APPROVED_INTERNAL', 'REVIEWING'])
      .whereNotIn('id', existingIds.length > 0 ? existingIds : [0])
      .orderBy('updated_at', 'desc')
      .limit(500)
    const data = ideas.map((i) => ({
      id: i.id,
      code: i.code,
      title: i.title,
      summary: i.summary,
      field: i.field,
      ownerName: i.ownerName,
      ownerUnit: i.ownerUnit,
      status: i.status,
    }))
    return response.ok({ success: true, data })
  }

  async index({ auth, params, response }: HttpContext) {
    const session = await CouncilSession.find(params.id)
    if (!session) return response.notFound({ success: false, message: 'Không tìm thấy phiên.' })
    if (!(await CouncilPermissionService.canViewSession(auth.use('api').user!, session))) {
      return response.forbidden({ success: false, message: 'Bạn không có quyền xem phiên hội đồng này.' })
    }
    const list = await SessionIdea.query().where('session_id', params.id).orderBy('id', 'asc')
    const phieuDaGui = await IdeaCouncilScore.query()
      .where('session_id', params.id)
      .where('submitted', true)
      .select('idea_id')
    const soPhieuDaGui = new Map<number, number>()
    for (const phieu of phieuDaGui) {
      const maYTuong = Number(phieu.ideaId)
      soPhieuDaGui.set(maYTuong, (soPhieuDaGui.get(maYTuong) ?? 0) + 1)
    }
    const data = list.map((si) => ({
      id: si.id,
      ideaId: si.ideaId,
      ideaCode: si.ideaCode,
      ideaTitle: si.ideaTitle,
      ownerName: si.ownerName,
      ownerUnit: si.ownerUnit,
      field: si.field,
      statusSnapshot: si.statusSnapshot,
      submittedScoreCount: soPhieuDaGui.get(Number(si.ideaId)) ?? 0,
    }))
    return response.ok({ success: true, data })
  }

  async store({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const canManage = await CouncilPermissionService.canManageCouncil(user)
    if (!canManage) return response.forbidden({ success: false, message: 'Chỉ Phòng KH được thêm ý tưởng.' })
    const session = await CouncilSession.find(params.id)
    if (!session) return response.notFound({ success: false, message: 'Không tìm thấy phiên.' })
    if (session.status !== 'DRAFT') return response.badRequest({ success: false, message: 'Chỉ thêm được khi phiên DRAFT.' })
    const payload = await request.validateUsing(addSessionIdeasValidator)
    let added = 0
    for (const { ideaId } of payload.ideas) {
      const idea = await Idea.find(ideaId)
      if (!idea) continue
      if (idea.status !== 'APPROVED_INTERNAL') continue
      const exists = await SessionIdea.query().where('session_id', params.id).where('idea_id', ideaId).first()
      if (exists) continue
      await SessionIdea.create({
        sessionId: session.id,
        ideaId: idea.id,
        ideaCode: idea.code,
        ideaTitle: idea.title,
        ownerName: idea.ownerName,
        ownerUnit: idea.ownerUnit,
        field: idea.field,
        statusSnapshot: idea.status,
      })
      added++
    }
    session.ideaCount = session.ideaCount + added
    await session.save()
    const list = await SessionIdea.query().where('session_id', params.id).orderBy('id', 'asc')
    const data = list.map((si) => ({
      id: si.id,
      ideaId: si.ideaId,
      ideaCode: si.ideaCode,
      ideaTitle: si.ideaTitle,
      ownerName: si.ownerName,
      ownerUnit: si.ownerUnit,
      field: si.field,
      statusSnapshot: si.statusSnapshot,
    }))
    return response.ok({ success: true, data, message: `Đã thêm ${added} ý tưởng.` })
  }

  async destroy({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    const canManage = await CouncilPermissionService.canManageCouncil(user)
    if (!canManage) return response.forbidden({ success: false, message: 'Chỉ Phòng KH được xóa ý tưởng khỏi phiên.' })
    const session = await CouncilSession.find(params.id)
    if (!session) return response.notFound({ success: false, message: 'Không tìm thấy phiên.' })
    if (session.status !== 'DRAFT') return response.badRequest({ success: false, message: 'Chỉ xóa được khi phiên DRAFT.' })
    const sessionIdeaId = params.sessionIdeaId
    const si = await SessionIdea.query().where('session_id', params.id).where('id', sessionIdeaId).first()
    if (!si) return response.notFound({ success: false, message: 'Không tìm thấy ý tưởng trong phiên.' })
    await si.delete()
    session.ideaCount = Math.max(0, session.ideaCount - 1)
    await session.save()
    return response.ok({ success: true, message: 'Đã xóa ý tưởng khỏi phiên.' })
  }
}
