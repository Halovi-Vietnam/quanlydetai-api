import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import OutlineUnitAuditService from '#services/outline_unit_audit_service'

/**
 * Rà đơn vị công tác trên thuyết minh cũ (M3-INT-05), chỉ đọc:
 * node ace audit:outline-unit --ids=12,15
 */
export default class AuditOutlineUnit extends BaseCommand {
  static commandName = 'audit:outline-unit'
  static description = 'Rà đơn vị chủ nhiệm trên thuyết minh khác đơn vị đã chốt ở M3 (chỉ đọc)'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Danh sách ID thuyết minh, cách nhau bằng dấu phẩy' })
  declare ids: string

  async run() {
    const ids = (this.ids || '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0)
    // Gõ --ids sai thì dừng, tránh hiểu nhầm thành rà toàn bộ
    if (this.ids && !ids.length) {
      this.logger.error('--ids không hợp lệ.')
      this.exitCode = 1
      return
    }
    const dong = await OutlineUnitAuditService.ra(ids.length ? ids : undefined)
    for (const d of dong) {
      this.logger.info(
        `#${d.id} ${d.code} [${d.trangThai}] ${d.phanLoai}${d.duocXemXetSua ? '' : ' (không sửa)'}: ` +
          `đang lưu "${d.dangLuu ?? ''}", M3 "${d.donViM3 ?? ''}". ${d.canCu}`
      )
    }
    this.logger.info(`Chỉ đọc, chưa sửa gì. ${dong.length} thuyết minh cần xem.`)
  }
}
