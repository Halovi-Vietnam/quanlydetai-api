import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import CfpDeadlineAuditService from '#services/cfp_deadline_audit_service'

/**
 * Rà hạn nộp thông báo tuyển chọn bị lưu lệch múi giờ (M3-TB-13).
 *
 * Mặc định chỉ đọc:   node ace audit:cfp-deadline
 * Hiệu chỉnh ID chọn: node ace audit:cfp-deadline --apply --ids=12,15 --actor=1
 * Hoàn tác:           node ace audit:cfp-deadline --rollback --ids=12 --actor=1
 */
export default class AuditCfpDeadline extends BaseCommand {
  static commandName = 'audit:cfp-deadline'
  static description = 'Rà hạn nộp thông báo tuyển chọn lưu lệch múi giờ (mặc định chỉ đọc)'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.boolean({ description: 'Hiệu chỉnh các ID trong --ids' })
  declare apply: boolean

  @flags.boolean({ description: 'Hoàn tác lần hiệu chỉnh của các ID trong --ids' })
  declare rollback: boolean

  @flags.string({ description: 'Danh sách ID thông báo, cách nhau bằng dấu phẩy' })
  declare ids: string

  @flags.number({ description: 'ID người dùng ghi vào lịch sử' })
  declare actor: number

  async run() {
    const ids = (this.ids || '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0)

    if (this.apply || this.rollback) {
      if (this.apply && this.rollback) return this.baoLoi('Chỉ chọn --apply hoặc --rollback.')
      if (!ids.length || !this.actor) return this.baoLoi('Cần --ids và --actor.')
      const ketQua = this.apply
        ? await CfpDeadlineAuditService.hieuChinh(ids, this.actor)
        : await CfpDeadlineAuditService.hoanTac(ids, this.actor)
      for (const k of ketQua) this.logger.info(`#${k.id} ${k.ketQua}`)
      return
    }

    const dong = await CfpDeadlineAuditService.ra(ids.length ? ids : undefined)
    for (const d of dong) {
      this.logger.info(
        [
          `#${d.id} [${d.trangThai}] ${d.tieuDe}`,
          `  Đang lưu: ${d.dangLuu} (hiển thị VN ${d.hienThiVn})`,
          `  Ngày dự kiến: ${d.ngayDuKien ?? 'không xác định'} | Đề xuất: ${d.deXuat ?? 'không có'}`,
          `  Mức chắc chắn: ${d.mucChacChan} | ${d.canCu.join('; ')}`,
        ].join('\n')
      )
    }
    const cao = dong.filter((d) => d.mucChacChan === 'CAO').length
    this.logger.info(
      `Chỉ đọc, chưa sửa gì. ${dong.length} bản ghi nghi lệch: ${cao} CAO, ${dong.length - cao} CẦN XÁC NHẬN.`
    )
  }

  private baoLoi(noiDung: string) {
    this.logger.error(noiDung)
    this.exitCode = 1
  }
}
