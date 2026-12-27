import type CouncilSession from '#models/council_session'
import SessionMember from '#models/session_member'
import User from '#models/user'
import PermissionService from '#services/permission_service'

/**
 * Kiểm tra quyền quản lý phiên hội đồng - CHỈ dùng IAM permission.
 */
export default class CouncilPermissionService {
  static async canManageCouncil(user: User): Promise<boolean> {
    const hasCreate = await PermissionService.userHasPermission(user.id, 'council.create')
    if (hasCreate) return true
    return PermissionService.userHasPermission(user.id, 'council.view')
  }

  /** Xem một phiên: người tạo, thành viên hội đồng hoặc người quản lý hội đồng. */
  static async canViewSession(user: User, session: CouncilSession): Promise<boolean> {
    if (Number(user.id) === Number(session.createdById)) return true
    const member = await SessionMember.query()
      .where('session_id', session.id)
      .where('member_id', user.id)
      .first()
    if (member) return true
    return this.canManageCouncil(user)
  }

  /** Xem điểm tổng hợp: như trên, thêm người sơ loại, đề xuất hoặc phê duyệt đặt hàng ý tưởng. */
  static async canViewResults(user: User, session: CouncilSession): Promise<boolean> {
    if (await this.canViewSession(user, session)) return true
    for (const code of ['idea.review', 'idea.approve', 'council.propose_order', 'council.approve_order']) {
      if (await PermissionService.userHasPermission(user.id, code)) return true
    }
    return false
  }
}
