import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Thu hồi quyền xem toàn trường / xác thực hồ sơ khỏi các vai trò giảng viên & cơ bản (M1-PQ-01).
 */
export default class extends BaseSchema {
  async up() {
    await this.db.rawQuery(`
      DELETE FROM role_permissions
      WHERE role_id IN (
        SELECT id FROM roles WHERE code IN ('GV', 'SCIENTIST', 'BASIC', 'SV')
      )
      AND permission_id IN (
        SELECT id FROM permissions WHERE code IN ('profile.view_all', 'profile.verify')
      )
    `)
  }

  async down() {
    // Không cấp lại quyền thừa khi rollback
  }
}
