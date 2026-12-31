import { BaseSeeder } from '@adonisjs/lucid/seeders'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Permission from '#models/permission'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import PermissionService from '#services/permission_service'

/**
 * Phân quyền Module 2-5 theo ma trận phân quyền, chạy một file này khi deploy.
 *
 * Module 5: mỗi phòng chỉ giữ quyền hợp đồng, tạm ứng, mua sắm của mình
 * (ma trận phân quyền, System test 26/12, sheet 03).
 * Không động tới SUPER_ADMIN / SYSTEM_ADMIN / ADMIN. Chạy lại nhiều lần không đổi thêm gì.
 *
 * Chạy: node ace db:seed --files=database/seeders/28_module5_role_permissions_seeder.ts
 */
const QUYEN_THEO_PHONG: Array<{ roles: string[]; codes: string[] }> = [
  {
    roles: ['RESEARCH_OFFICE', 'RESEARCH_MANAGER', 'QUANLY_KH_CNTT_HTQT'],
    codes: ['project.contract_manage'],
  },
  { roles: ['BAN_GIAM_HIEU'], codes: ['project.outline_approve'] },
  { roles: ['KH_TC'], codes: ['project.budget_confirm', 'finance.view', 'finance.approve'] },
  { roles: ['TC_HC'], codes: ['project.contract_publish'] },
  { roles: ['CSVC'], codes: ['project.procurement_handle'] },
  // Chủ nhiệm không giữ quyền nào ở trên, nếu còn thì tự duyệt được phiếu của mình
  { roles: ['GV'], codes: [] },
  // Seeder 18, 20 gán tạm quyền các phòng cho Nhân viên đơn vị; Trưởng đơn vị không phê duyệt thay BGH
  { roles: ['DEPARTMENT_STAFF', 'DEPARTMENT_HEAD'], codes: [] },
]

const TAT_CA_QUYEN = QUYEN_THEO_PHONG.flatMap((p) => p.codes)

/** Module 2: BGH phê duyệt đặt hàng ý tưởng. Module 3: BGH xem đề xuất. Trang chủ: dashboard điều hành. */
const QUYEN_BGH = [
  'idea.view',
  'idea.approve',
  'project.view',
  'project.approve',
  'dashboard.view_all',
]
const BO_QUA = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']

/** Module 4: Hội đồng còn giữ quyền tổ chức của PKH thì xem được phiếu của phản biện khác */
const QUYEN_TO_CHUC = ['project.defense_manage', 'project.selection_manage']

export default class extends BaseSeeder {
  async run() {
    await PermissionService.syncMissingStandardPermissions()

    await db.transaction(async (trx) => {
      const bgh = await Role.firstOrCreate(
        { code: 'BAN_GIAM_HIEU' },
        { name: 'Ban Giám hiệu', status: 'ACTIVE' },
        { client: trx }
      )

      const permissions = await Permission.query({ client: trx }).whereIn('code', TAT_CA_QUYEN)
      for (const { roles, codes } of QUYEN_THEO_PHONG) {
        const roleRows = await Role.query({ client: trx }).whereIn('code', roles)
        for (const role of roleRows) {
          for (const permission of permissions) {
            const key = { roleId: role.id, permissionId: permission.id }
            const row = await RolePermission.query({ client: trx })
              .where('role_id', role.id)
              .where('permission_id', permission.id)
              .first()
            const duocGiu = codes.includes(permission.code)
            if (row && !duocGiu) {
              await row.delete()
              console.log(`[28] ${role.code}: thu hồi ${permission.code}`)
            } else if (!row && duocGiu) {
              await RolePermission.create(key, { client: trx })
              console.log(`[28] ${role.code}: cấp ${permission.code}`)
            }
          }
        }
      }

      const quyenBgh = await Permission.query({ client: trx }).whereIn('code', QUYEN_BGH)
      for (const { id } of quyenBgh) {
        await RolePermission.firstOrCreate(
          { roleId: bgh.id, permissionId: id },
          {},
          { client: trx }
        )
      }

      // PermissionService.laBghXemDeXuat nhận BGH theo project.approve, nên vai trò khác còn giữ
      // (ví dụ GV) sẽ xem được đề xuất toàn trường như BGH
      await this.thuHoi(
        trx,
        Role.query({ client: trx }).whereNotIn('code', [...BO_QUA, bgh.code]),
        ['project.approve']
      )
      await this.thuHoi(trx, Role.query({ client: trx }).where('code', 'HD'), QUYEN_TO_CHUC)
    })
  }

  private async thuHoi(
    trx: TransactionClientContract,
    roles: ReturnType<typeof Role.query>,
    codes: string[]
  ) {
    await RolePermission.query({ client: trx })
      .whereIn('role_id', roles.select('id'))
      .whereIn(
        'permission_id',
        Permission.query({ client: trx }).whereIn('code', codes).select('id')
      )
      .delete()
  }
}
