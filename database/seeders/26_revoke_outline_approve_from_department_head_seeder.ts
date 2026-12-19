import { BaseSeeder } from '@adonisjs/lucid/seeders'
import Permission from '#models/permission'
import Role from '#models/role'
import RolePermission from '#models/role_permission'

/**
 * Thu hồi quyền BGH phê duyệt TM khỏi Trưởng đơn vị / Trưởng khoa.
 * project.outline_approve chỉ dành cho BGH — seeders module 4 không gán cho DEPARTMENT_HEAD
 * nhưng DB từng bị gán nhầm → trưởng đơn vị vẫn mở /projects/outline-approvals.
 *
 * Chạy: node ace db:seed --files=database/seeders/26_revoke_outline_approve_from_department_head_seeder.ts
 */
const REVOKE_FROM_ROLES = ['DEPARTMENT_HEAD', 'TK'] as const

/** Quyền mở menu/trang chờ phê duyệt TM — trưởng đơn vị không được có */
const REVOKE_CODES = [
  'project.outline_approve',
  'project.approve',
  'project.selection_approve',
  'project.review',
  'project.selection_manage',
  'project.defense_manage',
] as const

export default class extends BaseSeeder {
  async run() {
    const perms = await Permission.query().whereIn('code', [...REVOKE_CODES])
    const permIds = perms.map((p) => p.id)
    if (!permIds.length) return

    for (const roleCode of REVOKE_FROM_ROLES) {
      const role = await Role.query().where('code', roleCode).first()
      if (!role) continue

      const deleted = await RolePermission.query()
        .where('role_id', role.id)
        .whereIn('permission_id', permIds)
        .delete()

      console.log(
        `[26] ${roleCode}: đã thu hồi ${deleted} quyền liên quan hàng chờ phê duyệt TM`
      )
    }
  }
}
