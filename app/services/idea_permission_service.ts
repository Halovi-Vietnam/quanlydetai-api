import type Idea from '#models/idea'
import User from '#models/user'
import PermissionService from '#services/permission_service'

const XEM_NGAN_HANG_Y_TUONG = [
  'idea.view',
  'idea.review',
  'idea.approve',
  'council.view',
  'council.create',
  'council.propose_order',
  'council.approve_order',
]

/**
 * Kiểm tra quyền ý tưởng - CHỈ dùng IAM permission.
 */
export default class IdeaPermissionService {
  /** Xem ngân hàng ý tưởng: idea.view, hoặc quyền xử lý ý tưởng / hội đồng (vốn cần đọc ý tưởng) */
  static async canViewIdeaBank(user: User): Promise<boolean> {
    for (const code of XEM_NGAN_HANG_Y_TUONG) {
      if (await PermissionService.userHasPermission(user.id, code)) return true
    }
    return false
  }

  /** Xem một ý tưởng: chủ ý tưởng luôn xem được; bản nháp chỉ chủ ý tưởng xem được */
  static async canViewIdea(user: User, idea: Idea): Promise<boolean> {
    if (Number(idea.ownerId) === Number(user.id)) return true
    if (idea.status === 'DRAFT') return false
    return this.canViewIdeaBank(user)
  }

  /** Nhận sơ loại (receive) - idea.review */
  static async canReceiveIdea(user: User): Promise<boolean> {
    return PermissionService.userHasPermission(user.id, 'idea.review')
  }

  /** Duyệt sơ loại (approve-internal) - idea.review */
  static async canApproveInternalIdea(user: User): Promise<boolean> {
    return PermissionService.userHasPermission(user.id, 'idea.review')
  }

  /** Từ chối ý tưởng - idea.review hoặc idea.approve */
  static async canRejectIdea(user: User): Promise<boolean> {
    const hasReview = await PermissionService.userHasPermission(user.id, 'idea.review')
    if (hasReview) return true
    return PermissionService.userHasPermission(user.id, 'idea.approve')
  }

  /** Đề xuất đặt hàng (propose-order) - council.propose_order */
  static async canProposeOrder(user: User): Promise<boolean> {
    return PermissionService.userHasPermission(user.id, 'council.propose_order')
  }

  /** Phê duyệt đặt hàng (approve-order) - idea.approve */
  static async canApproveOrder(user: User): Promise<boolean> {
    return PermissionService.userHasPermission(user.id, 'idea.approve')
  }

  /** Tạo đề tài từ ý tưởng - council.create hoặc idea.approve */
  static async canCreateProjectFromIdea(user: User): Promise<boolean> {
    const hasCouncilCreate = await PermissionService.userHasPermission(user.id, 'council.create')
    if (hasCouncilCreate) return true
    return PermissionService.userHasPermission(user.id, 'idea.approve')
  }
}
