import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Có DB đã ghi nhận chạy 1781000004100 nhưng thiếu cột này, làm bước xác nhận thanh lý lỗi 500.
 */
export default class extends BaseSchema {
  async up() {
    await this.db.rawQuery(
      'ALTER TABLE scientific_profiles ADD COLUMN IF NOT EXISTS completed_research_tasks json'
    )
  }

  async down() {
    // Cột thuộc về 1781000004100, không xóa ở đây
  }
}
