import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { DateTime } from 'luxon'
import { BUDGET_LINE_CODES } from '#constants/module56'
import ProjectFinalCase from '#models/project_final_case'
import ProjectOutline from '#models/project_outline'
import User from '#models/user'
import PermissionService from '#services/permission_service'
import ProjectFinalService from '#services/project_final_service'
import { budgetSnapshot } from '#services/module56_common'

/**
 * Test riêng luồng quyết toán: CNNV → PKH → KH-TC (+ trả BS, chênh lệch, inbox).
 * Ví dụ: node ace test:settlement-flow --outline=2
 */
export default class TestSettlementFlow extends BaseCommand {
  static commandName = 'test:settlement-flow'
  static description = 'Test luồng quyết toán (QT_DRAFT → QT_DONE)'

  static options: CommandOptions = { startApp: true }

  @flags.number({ description: 'ID outline', default: 2 })
  declare outline: number

  private ok(msg: string) {
    this.logger.success(msg)
  }
  private fail(msg: string): never {
    this.logger.error(msg)
    throw new Error(msg)
  }

  private file(name: string, size = 50_000) {
    return { fileName: name, fileUrl: `/storage/test/${name}`, fileSize: size }
  }

  private async findUserWith(perm: string) {
    const all = await User.query().orderBy('id', 'asc').limit(120)
    for (const u of all) {
      if (await PermissionService.userHasPermission(u.id, perm)) return u
    }
    return null
  }

  private async qtStatus(outlineId: number) {
    const row = await ProjectFinalCase.query().where('project_outline_id', outlineId).first()
    const o = await ProjectOutline.findOrFail(outlineId)
    return {
      exec: o.executionStatus,
      qt: row?.settlementStatus || null,
      varianceAck: !!row?.varianceAck,
    }
  }

  async run() {
    const outlineId = Number(this.outline || 2)
    const outline = await ProjectOutline.find(outlineId)
    if (!outline?.ownerId) {
      this.logger.error(`Outline #${outlineId} không hợp lệ`)
      this.exitCode = 1
      return
    }
    const ownerId = outline.ownerId
    const pkh = await this.findUserWith('project.contract_manage')
    const tc = await this.findUserWith('project.budget_confirm')
    if (!pkh || !tc) {
      this.logger.error('Thiếu user PKH (contract_manage) hoặc KH-TC (budget_confirm)')
      this.exitCode = 1
      return
    }

    this.logger.info(
      `Outline #${outlineId} ${outline.code} | CNNV=${ownerId} PKH=${pkh.id}<${pkh.email}> TC=${tc.id}<${tc.email}>`
    )

    try {
      // --- Reset về chờ CNNV lập QT ---
      outline.executionStatus = 'NT_CHO_QUYETTOAN'
      await outline.save()
      const row = await ProjectFinalCase.firstOrCreate(
        { projectOutlineId: outlineId },
        { projectOutlineId: outlineId }
      )
      row.settlementStatus = 'QT_DRAFT'
      row.settlementLines = []
      row.settlementFiles = []
      row.settlementReturnReason = null
      row.varianceAck = false
      row.varianceReason = null
      row.settlementDate = null
      row.liquidationStatus = null
      await row.save()
      this.ok(`Reset → ${(await this.qtStatus(outlineId)).qt}`)

      const snap = await budgetSnapshot(outlineId)
      // Khai = spent để không lệch; khoản đầu tiên cố ý lệch để test variance
      const lines = BUDGET_LINE_CODES.map((code, i) => {
        const spent = Number(snap.find((s) => s.code === code)?.spent || 0)
        const declaredAmount = i === 0 ? spent + 1000 : spent
        return {
          code,
          declaredAmount,
          evidenceFiles:
            declaredAmount > 0
              ? [this.file(`ct-${code}.pdf`)]
              : [],
        }
      })

      // 1) CNNV lưu nháp
      await ProjectFinalService.saveSettlement(
        outlineId,
        ownerId,
        { lines, files: [this.file('bang-qt.pdf')] },
        false
      )
      if ((await this.qtStatus(outlineId)).qt !== 'QT_DRAFT') this.fail('Kỳ vọng QT_DRAFT sau lưu nháp')
      this.ok('CNNV lưu nháp QT_DRAFT')

      // 2) Nộp thiếu bảng tổng hợp → lỗi
      try {
        await ProjectFinalService.saveSettlement(outlineId, ownerId, { lines, files: [] }, true)
        this.fail('Phải lỗi SETTLEMENT_SUMMARY_REQUIRED')
      } catch (e: any) {
        if (e?.message !== 'SETTLEMENT_SUMMARY_REQUIRED') throw e
        this.ok('Chặn nộp thiếu bảng tổng hợp')
      }

      // 3) Nộp đủ → QT_CHO_PKH
      await ProjectFinalService.saveSettlement(
        outlineId,
        ownerId,
        { lines, files: [this.file('bang-qt.pdf')] },
        true
      )
      if ((await this.qtStatus(outlineId)).qt !== 'QT_CHO_PKH') this.fail('Kỳ vọng QT_CHO_PKH')
      this.ok('CNNV nộp → QT_CHO_PKH')

      // 4) Inbox PKH thấy hồ sơ
      const inboxPkh = await ProjectFinalService.listSettlementInbox(pkh.id, 'QT_CHO_PKH')
      if (!inboxPkh.some((x: any) => x.projectOutlineId === outlineId)) {
        this.fail('Inbox PKH không thấy outline')
      }
      this.ok(`Inbox PKH có #${outlineId} (${inboxPkh.length} dòng)`)

      // 5) PKH chuyển khi còn lệch chưa ack → VARIANCE_UNACK
      try {
        await ProjectFinalService.pkhSettlement(outlineId, pkh.id, true, '')
        this.fail('Phải lỗi VARIANCE_UNACK khi PKH chuyển')
      } catch (e: any) {
        if (e?.message !== 'VARIANCE_UNACK') throw e
        this.ok('PKH bị chặn khi lệch chưa ack')
      }

      // 6) PKH trả bổ sung
      await ProjectFinalService.pkhSettlement(outlineId, pkh.id, false, 'Thiếu chứng từ test')
      if ((await this.qtStatus(outlineId)).qt !== 'QT_BS') this.fail('Kỳ vọng QT_BS sau PKH trả')
      this.ok('PKH trả → QT_BS')

      // 7) CNNV nộp lại (vẫn lệch)
      await ProjectFinalService.saveSettlement(
        outlineId,
        ownerId,
        { lines, files: [this.file('bang-qt-2.pdf')] },
        true
      )
      if ((await this.qtStatus(outlineId)).qt !== 'QT_CHO_PKH') this.fail('Kỳ vọng QT_CHO_PKH sau nộp lại')
      this.ok('CNNV nộp lại → QT_CHO_PKH')

      // 8) PKH ack chênh + chuyển TC
      await ProjectFinalService.ackVariance(outlineId, pkh.id, 'Chênh do làm tròn — test')
      if (!(await this.qtStatus(outlineId)).varianceAck) this.fail('varianceAck phải true')
      await ProjectFinalService.pkhSettlement(outlineId, pkh.id, true, '')
      if ((await this.qtStatus(outlineId)).qt !== 'QT_CHO_TC') this.fail('Kỳ vọng QT_CHO_TC')
      this.ok('PKH ack + chuyển → QT_CHO_TC')

      // 9) Inbox TC thấy; PKH thuần vẫn xem được QT_CHO_TC nếu có contract_manage
      const inboxTc = await ProjectFinalService.listSettlementInbox(tc.id, 'QT_CHO_TC')
      if (!inboxTc.some((x: any) => x.projectOutlineId === outlineId)) {
        this.fail('Inbox KH-TC không thấy outline')
      }
      this.ok(`Inbox KH-TC có #${outlineId}`)

      // TC không được vào inbox với QT_CHO_PKH mặc định khi filter sai — chỉ kiểm tra ALL
      const inboxTcAll = await ProjectFinalService.listSettlementInbox(tc.id, 'ALL')
      if (inboxTcAll.some((x: any) => x.settlementStatus === 'QT_CHO_PKH')) {
        this.fail('KH-TC không được thấy QT_CHO_PKH trong ALL')
      }
      this.ok('Inbox KH-TC không lộ QT_CHO_PKH')

      // 10) TC trả BS
      await ProjectFinalService.tcSettlement(outlineId, tc.id, false, '', 'TC yêu cầu bổ sung test')
      if ((await this.qtStatus(outlineId)).qt !== 'QT_BS') this.fail('Kỳ vọng QT_BS sau TC trả')
      this.ok('KH-TC trả → QT_BS')

      // 11) CNNV nộp lại → PKH → TC (không lệch lần này)
      const linesOk = BUDGET_LINE_CODES.map((code) => {
        const spent = Number(snap.find((s) => s.code === code)?.spent || 0)
        return {
          code,
          declaredAmount: spent,
          evidenceFiles: spent > 0 ? [this.file(`ct2-${code}.pdf`)] : [],
        }
      })
      await ProjectFinalService.saveSettlement(
        outlineId,
        ownerId,
        { lines: linesOk, files: [this.file('bang-qt-3.pdf')] },
        true
      )
      await ProjectFinalService.pkhSettlement(outlineId, pkh.id, true, '')
      if ((await this.qtStatus(outlineId)).qt !== 'QT_CHO_TC') this.fail('Kỳ vọng QT_CHO_TC lần 2')
      this.ok('Nộp lại khớp sổ → QT_CHO_TC')

      // 12) TC xác nhận
      await ProjectFinalService.tcSettlement(
        outlineId,
        tc.id,
        true,
        DateTime.now().toISODate()!,
        ''
      )
      const done = await this.qtStatus(outlineId)
      if (done.qt !== 'QT_DONE') this.fail(`Kỳ vọng QT_DONE, nhận ${done.qt}`)
      if (done.exec !== 'DGCK_CHO_THANH_LY') {
        this.fail(`Kỳ vọng DGCK_CHO_THANH_LY, nhận ${done.exec}`)
      }
      this.ok('KH-TC xác nhận → QT_DONE + DGCK_CHO_THANH_LY')

      // 13) Không cho CNNV sửa sau DONE (exec đã sang thanh lý → BAD_EXECUTION_STATUS)
      try {
        await ProjectFinalService.saveSettlement(
          outlineId,
          ownerId,
          { lines: linesOk, files: [this.file('x.pdf')] },
          false
        )
        this.fail('Phải lỗi khi sửa sau QT_DONE')
      } catch (e: any) {
        const m = String(e?.message || '')
        if (m !== 'BAD_EXECUTION_STATUS' && m !== 'BAD_STATUS') throw e
        this.ok(`Chặn CNNV sửa sau QT_DONE (${m})`)
      }

      this.logger.success('PASS: toàn bộ luồng quyết toán')
    } catch (e: any) {
      this.logger.error(`FAIL: ${e?.message || e}`)
      try {
        this.logger.info(`Trạng thái: ${JSON.stringify(await this.qtStatus(outlineId))}`)
      } catch {
        /* ignore */
      }
      this.exitCode = 1
    }
  }
}
