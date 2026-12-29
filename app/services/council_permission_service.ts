import User from '#models/user'
import PermissionService from '#services/permission_service'

/**
 * Kiểm tra quyền thao tác phiên hội đồng - CHỈ dùng IAM permission.
 */
export default class CouncilPermissionService {
  static async canViewCouncil(user: User): Promise<boolean> {
    return PermissionService.userHasPermission(user.id, 'council.view')
  }

  static async canCreateCouncil(user: User): Promise<boolean> {
    return PermissionService.userHasPermission(user.id, 'council.create')
  }

  static async canUpdateCouncil(user: User): Promise<boolean> {
    return PermissionService.userHasPermission(user.id, 'council.update')
  }

  static async canManageCouncil(user: User): Promise<boolean> {
    const hasCreate = await this.canCreateCouncil(user)
    if (hasCreate) return true
    return this.canUpdateCouncil(user)
  }
}
