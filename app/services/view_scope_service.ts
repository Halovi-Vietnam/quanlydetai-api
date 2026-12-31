import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import db from '@adonisjs/lucid/services/db'
import type User from '#models/user'
import CallForProposal from '#models/call_for_proposal'
import CouncilSession from '#models/council_session'
import ProjectOutline from '#models/project_outline'
import ProjectProposal from '#models/project_proposal'
import ScientificProfile from '#models/scientific_profile'
import CallForProposalService from '#services/call_for_proposal_service'
import PermissionService from '#services/permission_service'
import { isOutlineParticipant } from '#services/module56_common'

async function coMotTrong(userId: number, codes: string[]) {
  const perms = await PermissionService.getUserPermissions(userId)
  return perms.includes('*') || codes.some((c) => perms.includes(c))
}

/**
 * Phạm vi xem theo bản ghi: mã quyền chỉ nói "được xem", không nói "xem của ai".
 * Bản ghi không tồn tại thì cho qua để controller trả 404 như cũ.
 */
export default class ViewScopeService {
  /** user_id có hồ sơ được xem; null = toàn trường. Luôn gồm chính mình. */
  static async nguoiXemDuocHoSo(user: User): Promise<number[] | null> {
    if (await coMotTrong(user.id, ['profile.view_all', 'profile.verify'])) return null
    const ids = new Set<number>([Number(user.id)])

    if (user.departmentId && (await coMotTrong(user.id, ['profile.view_department']))) {
      const rows = await db.from('users').where('department_id', user.departmentId).select('id')
      rows.forEach((r) => ids.add(Number(r.id)))
    }

    // Thành viên hội đồng xem hồ sơ người có ý tưởng / nhiệm vụ do hội đồng mình xét
    if (await coMotTrong(user.id, ['council.score'])) {
      const { rows } = await db.rawQuery(
        `select i.owner_id as id from session_members m
           join session_ideas si on si.session_id = m.session_id
           join ideas i on i.id = si.idea_id
          where m.member_id = :uid
         union
         select o.owner_id from project_outline_defense_members m
           join project_outline_defense_session_outlines so on so.session_id = m.session_id
           join project_outlines o on o.id = so.project_outline_id
          where m.user_id = :uid
         union
         select o.owner_id from project_final_cases f
           join project_outlines o on o.id = f.project_outline_id
          where f.council_members::jsonb @> jsonb_build_array(jsonb_build_object('userId', :uid::int))`,
        { uid: user.id }
      )
      for (const r of rows) if (r.id) ids.add(Number(r.id))
    }
    return [...ids]
  }

  static async xemDuocHoSo(user: User, profileId: number) {
    const profile = await ScientificProfile.find(profileId)
    if (!profile) return true
    const ids = await this.nguoiXemDuocHoSo(user)
    return ids === null || ids.includes(Number(profile.userId))
  }

  static async xemDuocPhien(user: User, sessionId: number) {
    if (await coMotTrong(user.id, ['council.view', 'council.create', 'council.update'])) return true
    const session = await CouncilSession.find(sessionId)
    if (!session || Number(session.createdById) === Number(user.id)) return true
    return !!(await db
      .from('session_members')
      .where({ session_id: sessionId, member_id: user.id })
      .first())
  }

  static async xemDuocDeXuat(user: User, proposalId: number) {
    const p = await ProjectProposal.find(proposalId)
    if (!p || Number(p.ownerId) === Number(user.id)) return true
    // Nháp của người khác: không ai xem, kể cả phòng
    if (p.status === 'DRAFT') return false
    if (
      (await coMotTrong(user.id, [
        'project.review',
        'project.selection_manage',
        'project.adjustment_extend',
      ])) ||
      (await PermissionService.laBghXemDeXuat(user.id))
    ) {
      return true
    }
    if (user.departmentId && (await coMotTrong(user.id, ['project.assign_reviewer']))) {
      const chu = await db.from('users').where('id', p.ownerId).select('department_id').first()
      if (Number(chu?.department_id) === Number(user.departmentId)) return true
    }
    const laThanhVien = await db
      .from('project_proposal_members as m')
      .join('scientific_profiles as sp', 'sp.id', 'm.profile_id')
      .where({ 'm.project_proposal_id': p.id, 'sp.user_id': user.id })
      .first()
    if (laThanhVien) return true
    // Chủ nhiệm được phân công có thể khác người đề xuất
    const outline = await ProjectOutline.findBy('project_proposal_id', p.id)
    if (outline && (await isOutlineParticipant(user.id, outline))) return true
    // Nhiệm vụ nằm trong thông báo đã phát hành
    if (!p.callForProposalId || !(await coMotTrong(user.id, ['cfp.view']))) return false
    return (await CallForProposal.find(p.callForProposalId))?.status === 'PUBLISHED'
  }

  /** Người không xử lý thông báo chỉ xem bản đã phát hành */
  static async xemDuocThongBao(user: User, cfpId: number) {
    const cfp = await CallForProposal.find(cfpId)
    if (!cfp || cfp.status === 'PUBLISHED') return true
    return CallForProposalService.userCanManageList(user.id)
  }

  /** Middleware chặn theo bản ghi, `thamSo` là tên tham số chứa id trên đường dẫn */
  static chan(
    kiemTra: 'xemDuocHoSo' | 'xemDuocPhien' | 'xemDuocDeXuat' | 'xemDuocThongBao',
    thamSo = 'id'
  ) {
    return async ({ auth, params, response }: HttpContext, next: NextFn) => {
      const id = Number(params[thamSo])
      // Id không phải số: để controller báo lỗi như cũ
      if (Number.isInteger(id) && !(await ViewScopeService[kiemTra](auth.use('api').user!, id))) {
        return response.forbidden({
          success: false,
          message: 'Bạn không có quyền xem nội dung này.',
        })
      }
      return next()
    }
  }
}
