import { BaseSeeder } from '@adonisjs/lucid/seeders'
import db from '@adonisjs/lucid/services/db'
import Permission from '#models/permission'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import PermissionService from '#services/permission_service'

/**
 * Đưa quyền ký / thanh toán / phát hành về đúng ma trận phân quyền (System test 26/12, sheet 03).
 * Trên server, PKH từng có quyền của BGH, KH-TC, TC-HC và giảng viên xem được mọi hồ sơ.
 * Chỉ đụng các quyền nêu dưới đây, không động tới SUPER_ADMIN / SYSTEM_ADMIN / ADMIN.
 *
 * Chạy: node ace db:seed --files=database/seeders/27_enforce_role_matrix_seeder.ts
 */
const PKH = ['RESEARCH_OFFICE', 'RESEARCH_MANAGER', 'QUANLY_KH_CNTT_HTQT']
const CA_NHAN = ['GV', 'SV', 'BASIC', 'SCIENTIST', 'PROJECT_OWNER', 'PROJECT_MEMBER']

const QUYEN_BGH = ['project.outline_approve', 'project.approve', 'project.selection_approve']
const QUYEN_KH_TC = ['project.budget_confirm', 'finance.view', 'finance.approve']
const QUYEN_TC_HC = ['project.contract_publish']
const QUYEN_CSVC = ['project.procurement_handle']
const QUYEN_PKH = ['project.contract_manage']

const THU_HOI: Array<{ roles: string[]; codes: string[] }> = [
  { roles: PKH, codes: [...QUYEN_BGH, ...QUYEN_KH_TC, ...QUYEN_TC_HC, ...QUYEN_CSVC] },
  {
    roles: ['BAN_GIAM_HIEU'],
    codes: [...QUYEN_PKH, ...QUYEN_KH_TC, ...QUYEN_TC_HC, ...QUYEN_CSVC],
  },
  { roles: ['KH_TC'], codes: [...QUYEN_BGH, ...QUYEN_PKH, ...QUYEN_TC_HC, ...QUYEN_CSVC] },
  { roles: ['TC_HC'], codes: [...QUYEN_BGH, ...QUYEN_PKH, ...QUYEN_KH_TC, ...QUYEN_CSVC] },
  { roles: ['CSVC'], codes: [...QUYEN_BGH, ...QUYEN_PKH, ...QUYEN_KH_TC, ...QUYEN_TC_HC] },
  {
    roles: CA_NHAN,
    codes: [
      'profile.view_all',
      'profile.verify',
      'council.view',
      'council.create',
      'council.update',
      'council.assign_member',
    ],
  },
]

const CAP: Array<{ roles: string[]; codes: string[] }> = [
  { roles: PKH, codes: QUYEN_PKH },
  { roles: ['BAN_GIAM_HIEU'], codes: ['project.outline_approve', 'dashboard.view_all'] },
  { roles: ['KH_TC'], codes: QUYEN_KH_TC },
  { roles: ['TC_HC'], codes: QUYEN_TC_HC },
  { roles: ['CSVC'], codes: QUYEN_CSVC },
  { roles: ['GV', 'SV'], codes: ['profile.view_own', 'profile.update_own'] },
]

/** Các nhóm quyền không được nằm chung ở một tài khoản nghiệp vụ */
const NHOM_TACH_BIET: Record<string, string[]> = {
  'PKH': QUYEN_PKH,
  'BGH': ['project.outline_approve'],
  'KH-TC': ['project.budget_confirm', 'finance.approve'],
  'TC-HC': QUYEN_TC_HC,
}

export default class extends BaseSeeder {
  async run() {
    await PermissionService.syncMissingStandardPermissions()

    await db.transaction(async (trx) => {
      for (const { roles, codes } of THU_HOI) {
        const roleRows = await Role.query({ client: trx }).whereIn('code', roles)
        const permIds = (await Permission.query({ client: trx }).whereIn('code', codes)).map(
          (p) => p.id
        )
        for (const role of roleRows) {
          const rows = await RolePermission.query({ client: trx })
            .where('role_id', role.id)
            .whereIn('permission_id', permIds)
            .preload('permission')
          for (const row of rows) {
            console.log(`[27] ${role.code}: thu hồi ${row.permission.code}`)
            await row.delete()
          }
        }
      }
      for (const { roles, codes } of CAP) {
        const roleRows = await Role.query({ client: trx }).whereIn('code', roles)
        const perms = await Permission.query({ client: trx }).whereIn('code', codes)
        for (const role of roleRows) {
          for (const perm of perms) {
            const row = await RolePermission.firstOrCreate(
              { roleId: role.id, permissionId: perm.id },
              {},
              { client: trx }
            )
            if (row.$isLocal) console.log(`[27] ${role.code}: cấp ${perm.code}`)
          }
        }
      }
    })

    await this.baoTaiKhoanChongQuyen()
  }

  /** Một người giữ nhiều vai trò vẫn có thể gộp quyền: chỉ liệt kê để quản trị gỡ vai trò. */
  private async baoTaiKhoanChongQuyen() {
    const nhomTheoUser = new Map<number, string[]>()
    for (const [nhom, codes] of Object.entries(NHOM_TACH_BIET)) {
      for (const id of await PermissionService.getUserIdsWithAnyPermission(codes)) {
        nhomTheoUser.set(id, [...(nhomTheoUser.get(id) || []), nhom])
      }
    }
    for (const [userId, nhom] of nhomTheoUser) {
      if (nhom.length < 2) continue
      const roles = await PermissionService.getUserRoles(userId)
      if (roles.some((r) => ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'].includes(r))) continue
      console.log(
        `[27] Cần xem lại: user #${userId} có quyền của ${nhom.join(', ')} (vai trò: ${roles.join(', ')})`
      )
    }
  }
}
