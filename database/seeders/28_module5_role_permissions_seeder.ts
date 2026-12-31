import { readFileSync } from 'node:fs'
import app from '@adonisjs/core/services/app'
import { BaseSeeder } from '@adonisjs/lucid/seeders'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Permission from '#models/permission'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import PermissionService from '#services/permission_service'

const CA_NHAN = ['profile.view_own', 'profile.update_own']
const Y_TUONG = ['idea.view', 'idea.create', 'idea.update', 'idea.submit', 'idea.delete']
const BIEU_MAU_TRUONG = [
  ...['contract_template.view', 'contract_template.create', 'contract_template.update'],
  ...['contract_template.delete', 'org_profile.view', 'org_profile.update'],
]
const PKH = [
  ...CA_NHAN,
  ...['profile.view_all', 'profile.verify', 'personal_profile.view'],
  ...['idea.view', 'idea.review'],
  ...['council.view', 'council.create', 'council.update', 'council.assign_member'],
  ...['cfp.view', 'cfp.create', 'cfp.update', 'cfp.submit', 'cfp.publish', 'cfp.extend'],
  'cfp.close',
  ...['project.view', 'project.review', 'project.selection_manage', 'project.defense_manage'],
  ...['project.blind_review_assign', 'project.outline_revision_extend'],
  ...['project.adjustment_extend', 'project.budget_propose', 'project.contract_manage'],
  ...['project.acceptance', 'project.liquidation', 'contract_template.view', 'publication.view'],
]
const DANH_MUC = ['country', 'field', 'project_process_type', 'specialization', 'staff_position']

/**
 * Quyền từng vai trò theo sheet 03_AUT_MaTranPhanQuyen,VT. Sheet là chuẩn: đổi ma trận thì sửa ở đây.
 *
 * Một mã ở sheet có thể nằm ở cả ô được phép lẫn ô "Không", nên gán theo nội dung ô:
 * - defense_manage, selection_manage, contract_manage trong code nghĩa là "là PKH". Hội đồng ký biên bản
 *   và chủ nhiệm nộp báo cáo bằng tư cách thành viên / chủ nhiệm, BGH ký bằng outline_approve.
 * - user.create, user.assign_role (STT 2) chỉ cấp cho Admin: API cho gán cả vai SUPER_ADMIN.
 */
export const MA_TRAN: Record<string, { name: string; codes: string[] }> = {
  SYSTEM_ADMIN: {
    name: 'System Admin',
    codes: [
      ...['profile.view_all', 'profile.verify', 'idea.view', 'council.view'],
      ...['view', 'create', 'update', 'change_status'].map((a) => `personal_profile.${a}`),
      ...['view', 'create', 'update', 'change_status', 'reset_password', 'assign_role'].map(
        (a) => `user.${a}`
      ),
      ...['view', 'create', 'update', 'delete', 'review', 'approve'].map((a) => `publication.${a}`),
      ...BIEU_MAU_TRUONG,
      ...['permission.view', 'role.view', 'role.create', 'role.update', 'role.assign_permission'],
      ...['audit_log.view', 'notification.view', 'system_config.view', 'system_config.update'],
      ...['dashboard.view_all', 'dashboard.view_department'],
      ...['report.view_all', 'report.view_department', 'report.export'],
      ...['view', 'create', 'update', 'change_status'].map((a) => `department.${a}`),
      ...[...DANH_MUC, 'university'].flatMap((m) =>
        ['view', 'create', 'update', 'delete'].map((a) => `${m}.${a}`)
      ),
    ],
  },
  BAN_GIAM_HIEU: {
    name: 'Ban Giám hiệu',
    codes: [
      ...CA_NHAN,
      ...['profile.view_all', 'personal_profile.view', 'idea.view', 'idea.approve', 'council.view'],
      ...['cfp.view', 'cfp.approve', 'project.view', 'project.approve'],
      ...['project.selection_approve', 'project.outline_approve', 'project.acceptance'],
      ...['project.liquidation', 'publication.view', 'dashboard.view_all'],
      ...BIEU_MAU_TRUONG,
    ],
  },
  RESEARCH_MANAGER: {
    name: 'Quản lý nghiên cứu',
    // dashboard.view_all: TC-M7-001 dùng tài khoản Trưởng phòng KH
    codes: [
      ...PKH,
      ...['council.propose_order', 'project.contract_lead_confirm', 'dashboard.view_all'],
    ],
  },
  RESEARCH_OFFICE: {
    name: 'Phòng Nghiên cứu',
    codes: [...PKH, 'personal_profile.create', 'personal_profile.update'],
  },
  TK: {
    name: 'Trưởng Khoa',
    codes: [
      ...CA_NHAN,
      ...['profile.view_department', 'idea.view', 'project.view', 'project.assign_reviewer'],
      'publication.view',
    ],
  },
  GV: {
    name: 'Giảng Viên',
    codes: [
      ...CA_NHAN,
      ...Y_TUONG,
      ...['cfp.view', 'project.view', 'project.create', 'project.update', 'project.submit'],
      ...['project.outline_manage', 'project.acceptance'],
      ...['publication.view', 'publication.create'],
    ],
  },
  HD: {
    name: 'Hội Đồng',
    // idea.view: menu cha của trang chấm điểm hội đồng
    codes: [
      ...CA_NHAN,
      ...['idea.view', 'council.view', 'council.score', 'project.view'],
      ...['project.blind_review_score', 'project.acceptance'],
    ],
  },
  TC_HC: {
    name: 'Phòng Tổ chức - Hành chính',
    codes: [
      ...CA_NHAN,
      ...['profile.view_all', 'cfp.view', 'cfp.publish', 'project.view'],
      'project.contract_publish',
      ...BIEU_MAU_TRUONG,
    ],
  },
  KH_TC: {
    name: 'Phòng Kế hoạch - Tài chính',
    codes: [
      ...CA_NHAN,
      ...['profile.view_all', 'cfp.view', 'cfp.publish', 'project.view'],
      ...['project.budget_confirm', 'project.liquidation', 'finance.view', 'finance.approve'],
    ],
  },
  CSVC: {
    name: 'Phòng Cơ sở vật chất',
    codes: [
      ...CA_NHAN,
      ...Y_TUONG,
      ...['profile.view_all', 'project.view', 'project.procurement_handle'],
    ],
  },
  SV: { name: 'Sinh viên', codes: [...CA_NHAN, ...Y_TUONG, 'cfp.view'] },
}

/** Quyền riêng của các phòng và BGH; seeder 18, 20 gán tạm cho vai trò ngoài ma trận */
const QUYEN_PHONG = [
  ...['project.outline_approve', 'project.budget_confirm', 'finance.view', 'finance.approve'],
  ...['project.contract_publish', 'project.procurement_handle'],
]
const BO_QUA = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']

/**
 * Phân quyền theo ma trận, chạy một file này khi deploy (sau các seeder quyền khác).
 * Vai trò trong MA_TRAN được đưa về đúng danh sách, thừa thì thu hồi; riêng SYSTEM_ADMIN chỉ cấp thêm.
 * Không động tới SUPER_ADMIN / ADMIN. Chạy lại nhiều lần không đổi thêm gì.
 *
 * Chạy: node ace db:seed --files=database/seeders/28_module5_role_permissions_seeder.ts
 */
export default class extends BaseSeeder {
  async run() {
    await PermissionService.syncMissingStandardPermissions()
    await this.taoDanhMucQuyen()

    await db.transaction(async (trx) => {
      const vaiTro = (codes: string[]) => Role.query({ client: trx }).whereIn('code', codes)

      for (const [code, { name, codes }] of Object.entries(MA_TRAN)) {
        const role = await Role.firstOrCreate({ code }, { name, status: 'ACTIVE' }, { client: trx })
        await this.cap(trx, role, codes)
        if (!BO_QUA.includes(code)) {
          await this.thuHoi(trx, vaiTro([code]), (q) => q.whereNotIn('code', codes))
        }
      }

      const [quanLyKh] = await vaiTro(['QUANLY_KH_CNTT_HTQT'])
      if (quanLyKh) await this.cap(trx, quanLyKh, ['project.contract_manage'])
      await this.thuHoi(
        trx,
        vaiTro(['QUANLY_KH_CNTT_HTQT', 'DEPARTMENT_STAFF', 'DEPARTMENT_HEAD']),
        (q) => q.whereIn('code', QUYEN_PHONG)
      )
      await this.thuHoi(trx, vaiTro(['DEPARTMENT_STAFF', 'DEPARTMENT_HEAD']), (q) =>
        q.where('code', 'project.contract_manage')
      )

      // PermissionService.laBghXemDeXuat nhận BGH theo project.approve, nên vai trò khác còn giữ
      // sẽ xem được đề xuất toàn trường như BGH
      await this.thuHoi(
        trx,
        Role.query({ client: trx }).whereNotIn('code', [...BO_QUA, 'BAN_GIAM_HIEU']),
        (q) => q.where('code', 'project.approve')
      )
    })
  }

  /** STANDARD_MISSING chỉ là phần bổ sung; DB dựng mới cần đủ danh mục quyền gốc */
  private async taoDanhMucQuyen() {
    const file = app.makePath('database', 'seed_data', 'permissions.json')
    for (const { code, ...rest } of JSON.parse(readFileSync(file, 'utf-8'))) {
      await Permission.firstOrCreate({ code }, { ...rest, status: 'ACTIVE' })
    }
  }

  private async cap(trx: TransactionClientContract, role: Role, codes: string[]) {
    const permissions = await Permission.query({ client: trx }).whereIn('code', codes)
    const thieu = codes.filter((code) => !permissions.some((p) => p.code === code))
    if (thieu.length) console.warn(`[28] ${role.code}: danh mục chưa có quyền ${thieu.join(', ')}`)
    for (const { id } of permissions) {
      await RolePermission.firstOrCreate({ roleId: role.id, permissionId: id }, {}, { client: trx })
    }
  }

  private async thuHoi(
    trx: TransactionClientContract,
    roles: ReturnType<typeof Role.query>,
    loc: (q: ReturnType<typeof Permission.query>) => ReturnType<typeof Permission.query>
  ) {
    await RolePermission.query({ client: trx })
      .whereIn('role_id', roles.select('id'))
      .whereIn('permission_id', loc(Permission.query({ client: trx })).select('id'))
      .delete()
  }
}
