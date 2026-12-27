import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import db from '@adonisjs/lucid/services/db'

/** Các cột hạn từng được lưu là 23:59:59 giờ UTC (= 06:59 hôm sau giờ Việt Nam). */
const COT_HAN: Array<[table: string, column: string]> = [
  ['call_for_proposals', 'deadline_at'],
  ['submission_periods', 'deadline_at'],
  ['project_outline_defense_minutes_items', 'adjustment_deadline'],
  ['project_outline_defense_sessions', 'adjustment_deadline'],
  ['project_outlines', 'revision_deadline'],
  ['project_outline_review_assignments', 'deadline_at'],
  ['project_proposals', 'adjustment_due_at'],
]

/**
 * Đưa các hạn cũ về 23:59:59 giờ Việt Nam của đúng ngày đã nhập (lùi 7 giờ).
 * Xem trước: node ace fix:deadline-timezone
 * Ghi thật:  node ace fix:deadline-timezone --apply
 * Chạy lại nhiều lần không lùi thêm.
 */
export default class FixDeadlineTimezone extends BaseCommand {
  static commandName = 'fix:deadline-timezone'
  static description = 'Sửa hạn nộp cũ bị lệch một ngày do lưu cuối ngày theo giờ UTC'

  static options: CommandOptions = { startApp: true }

  @flags.boolean({ description: 'Ghi thay đổi. Không có cờ này thì chỉ đếm.' })
  declare apply: boolean

  async run() {
    await db.transaction(async (trx) => {
      for (const [table, column] of COT_HAN) {
        const dieuKien = `date_trunc('second', ?? AT TIME ZONE 'UTC')::time = '23:59:59'`
        const [{ total }] = await trx.from(table).whereRaw(dieuKien, [column]).count('* as total')
        if (this.apply && Number(total) > 0) {
          await trx.rawQuery(`UPDATE ?? SET ?? = ?? - interval '7 hours' WHERE ${dieuKien}`, [
            table,
            column,
            column,
            column,
          ])
        }
        this.logger.info(`${table}.${column}: ${total} dòng ${this.apply ? 'đã sửa' : 'cần sửa'}`)
      }
    })
    if (!this.apply) this.logger.info('Chưa ghi gì. Thêm --apply để sửa.')
  }
}
