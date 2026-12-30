import type { HttpContext } from '@adonisjs/core/http'
import ProjectOutline from '#models/project_outline'
import PermissionService from '#services/permission_service'
import ProjectOutlineService from '#services/project_outline_service'
import ProjectBudgetService from '#services/project_budget_service'
import ProjectPaymentService from '#services/project_payment_service'
import ProjectProcurementService from '#services/project_procurement_service'
import ProjectProgressService from '#services/project_progress_service'
import ProjectAdjustmentService from '#services/project_adjustment_service'
import ProjectFinalService from '#services/project_final_service'
import ProjectAchievementService from '#services/project_achievement_service'
import { mapModule56Error } from '#utils/module56_http'

/**
 * API triển khai và đánh giá cuối kỳ (Module 5–6), trừ luồng ký hợp đồng.
 */
export default class ProjectModule56Controller {
  private async run(response: HttpContext['response'], work: () => Promise<unknown>, message?: string) {
    try {
      const data = await work()
      return response.ok({ success: true, message, data })
    } catch (err) {
      if (mapModule56Error(response, err)) return
      throw err
    }
  }

  /**
   * Nhiệm vụ CNNV đang / sẽ triển khai — theo owner_id, không phụ thuộc quyền soạn TM.
   * Dùng menu Tài chính / Báo cáo tiến độ.
   */
  async myOwnedTasks({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, async () => {
      // Kế toán KH-TC và PKH quản lý hợp đồng xem toàn bộ nhiệm vụ đang triển khai để xử lý tạm ứng/thanh toán
      const xemToanTruong =
        (await PermissionService.userHasPermission(user.id, 'project.budget_confirm')) ||
        (await PermissionService.userHasPermission(user.id, 'finance.view')) ||
        (await PermissionService.userHasPermission(user.id, 'finance.approve')) ||
        (await PermissionService.userHasPermission(user.id, 'project.contract_manage'))

      const q = ProjectOutline.query()
        .where((sub) => {
          sub.where('status', 'SAN_SANG_THUC_HIEN').orWhereNotNull('execution_status')
        })
        .orderBy('updated_at', 'desc')

      if (!xemToanTruong) {
        q.where('owner_id', user.id)
      }

      const rows = await q
        .limit(200)
      return rows.map((o) => ProjectOutlineService.serialize(o))
    })
  }

  async budgetShow({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () => ProjectBudgetService.snapshotFor(Number(params.outlineId), user.id))
  }

  async budgetSave({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const lines = request.input('lines', [])
    return this.run(response, () =>
      ProjectBudgetService.replaceLines(Number(params.id), user.id, lines)
    )
  }

  async payments({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const outlineId = Number(request.input('outlineId') || 0)
    // Không truyền outlineId → danh sách tạm ứng toàn hệ thống cho PKH / KH-TC
    if (!outlineId) {
      return this.run(response, () =>
        ProjectPaymentService.listInbox(user.id, String(request.input('status', '') || ''))
      )
    }
    return this.run(response, () =>
      ProjectPaymentService.list(outlineId, user.id, request.input('status'))
    )
  }

  async paymentShow({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () => ProjectPaymentService.show(Number(params.id), user.id))
  }

  async paymentSave({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const submit = request.input('submit') === true || request.input('submit') === 'true'
    return this.run(response, () => ProjectPaymentService.save(user.id, request.body(), submit))
  }

  async paymentDelete({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () => ProjectPaymentService.remove(Number(params.id), user.id), 'Đã xóa')
  }

  async paymentPkh({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectPaymentService.pkhAct(
        Number(params.id),
        user.id,
        request.input('action'),
        String(request.input('reason', ''))
      )
    )
  }

  async paymentTc({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectPaymentService.tcAct(
        Number(params.id),
        user.id,
        request.input('accept') !== false && request.input('accept') !== 'false',
        String(request.input('voucherNo') ?? ''),
        String(request.input('voucherDate') ?? ''),
        String(request.input('reason') ?? '')
      )
    )
  }

  async procurements({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const outlineId = Number(request.input('outlineId') || 0)
    // Không truyền outlineId → inbox PKH / CSVC (toàn hệ thống)
    if (!outlineId) {
      return this.run(response, () =>
        ProjectProcurementService.listInbox(
          user.id,
          String(request.input('status', '') || '')
        )
      )
    }
    return this.run(response, () =>
      ProjectProcurementService.list(outlineId, user.id)
    )
  }

  async procurementShow({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectProcurementService.show(Number(params.id), user.id)
    )
  }

  async procurementSave({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const submit = request.input('submit') === true || request.input('submit') === 'true'
    return this.run(response, () => ProjectProcurementService.save(user.id, request.body(), submit))
  }

  async procurementPkh({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectProcurementService.pkhAct(
        Number(params.id),
        user.id,
        request.input('action'),
        String(request.input('reason', ''))
      )
    )
  }

  async procurementCsvc({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectProcurementService.csvcAct(
        Number(params.id),
        user.id,
        request.input('action'),
        String(request.input('method') ?? ''),
        String(request.input('reason') ?? ''),
        {
          receivedAt: request.input('receivedAt') || request.input('received_at'),
          attachments: request.input('attachments'),
        }
      )
    )
  }

  async procurementReceive({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () => ProjectProcurementService.receive(Number(params.id), user.id))
  }

  async procurementTc({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectProcurementService.tcPay(
        Number(params.id),
        user.id,
        String(request.input('voucherNo', '')),
        String(request.input('voucherDate', '')),
        request.input('accept') !== false && request.input('accept') !== 'false',
        String(request.input('reason', ''))
      )
    )
  }

  async progress({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectProgressService.list(Number(request.input('outlineId')), user.id)
    )
  }

  async progressSave({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const submit = request.input('submit') === true || request.input('submit') === 'true'
    return this.run(response, () =>
      ProjectProgressService.save(
        Number(request.input('outlineId')),
        Number(params.periodId),
        user.id,
        request.body(),
        submit
      )
    )
  }

  async progressPkh({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectProgressService.pkhAction(
        Number(params.id),
        user.id,
        request.input('accept') === true || request.input('accept') === 'true',
        String(request.input('note', ''))
      )
    )
  }

  async progressDelete({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(
      response,
      () => ProjectProgressService.remove(Number(params.id), user.id),
      'Đã xóa báo cáo'
    )
  }

  async adjustments({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectAdjustmentService.list(Number(request.input('outlineId')), user.id)
    )
  }

  async adjustmentShow({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectAdjustmentService.show(Number(params.id), user.id)
    )
  }

  async adjustmentContext({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectAdjustmentService.context(Number(request.input('outlineId')), user.id)
    )
  }

  async adjustmentPrincipals({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectAdjustmentService.searchPrincipals(
        Number(request.input('outlineId')),
        user.id,
        String(request.input('keyword', ''))
      )
    )
  }

  async adjustmentSave({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const submit = request.input('submit') === true || request.input('submit') === 'true'
    return this.run(response, () => ProjectAdjustmentService.save(user.id, request.body(), submit))
  }

  async adjustmentPkh({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectAdjustmentService.pkhAct(
        Number(params.id),
        user.id,
        request.input('action'),
        String(request.input('note', ''))
      )
    )
  }

  async adjustmentLead({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () => ProjectAdjustmentService.leadConfirm(Number(params.id), user.id))
  }

  async adjustmentBgh({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectAdjustmentService.bghAct(
        Number(params.id),
        user.id,
        request.input('accept') === true || request.input('accept') === 'true',
        String(request.input('note', ''))
      )
    )
  }

  /** GET — phiếu đánh giá KQCK của tôi (thành viên HĐ) */
  async finalMyEvalSheets({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () => ProjectFinalService.listMyEvalSheets(user.id))
  }

  /** GET — tổng hợp phiếu ĐGCK (PKH / Thư ký) */
  async finalEvalSheetTracking({ auth, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () => ProjectFinalService.listEvalSheetTracking(user.id))
  }

  /** GET — inbox quyết toán PKH / KH-TC */
  async finalSettlementInbox({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.listSettlementInbox(
        user.id,
        String(request.input('status', '') || '')
      )
    )
  }

  async finalShow({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () => ProjectFinalService.show(Number(params.outlineId), user.id))
  }

  async finalNotify({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () => ProjectFinalService.notify(Number(params.outlineId), user.id))
  }

  async finalDossier({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const submit = request.input('submit') === true || request.input('submit') === 'true'
    return this.run(response, () =>
      ProjectFinalService.saveDossier(Number(params.outlineId), user.id, request.body(), submit)
    )
  }

  /** GET — tải đơn đề nghị đánh giá KQNV (BM-05.01) đã đổ biến từ thuyết minh/HĐ */
  async finalEvaluationRequestDocx({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const exported = await ProjectFinalService.exportDonDeNghi(Number(params.outlineId), user.id)
      response.header(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(exported.fileName)}"`
      )
      return response.download(exported.fullPath)
    } catch (err) {
      if (mapModule56Error(response, err)) return
      throw err
    }
  }

  /** GET — tải báo cáo tổng kết BM-05.02 */
  async finalBaoCaoTongKetDocx({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const exported = await ProjectFinalService.exportBaoCaoTongKet(
        Number(params.outlineId),
        user.id
      )
      response.header(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(exported.fileName)}"`
      )
      return response.download(exported.fullPath)
    } catch (err) {
      if (mapModule56Error(response, err)) return
      throw err
    }
  }

  /** GET — tải bản giải trình tiếp thu BM-05.07 */
  async finalBanGiaiTrinhDocx({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const exported = await ProjectFinalService.exportBanGiaiTrinh(
        Number(params.outlineId),
        user.id
      )
      response.header(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(exported.fileName)}"`
      )
      return response.download(exported.fullPath)
    } catch (err) {
      if (mapModule56Error(response, err)) return
      throw err
    }
  }

  /** PUT — lưu/nộp hồ sơ đề nghị đánh giá KQNV */
  async finalEvaluationRequest({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const submit = request.input('submit') === true || request.input('submit') === 'true'
    return this.run(response, () =>
      ProjectFinalService.saveEvaluationRequest(
        Number(params.outlineId),
        user.id,
        request.body(),
        submit
      )
    )
  }

  async finalPkhDossier({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.pkhDossier(
        Number(params.outlineId),
        user.id,
        request.input('accept') === true || request.input('accept') === 'true',
        request.input('briefPagesOk') === true || request.input('briefPagesOk') === 'true',
        String(request.input('note', ''))
      )
    )
  }

  async finalCouncil({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.saveCouncil(Number(params.outlineId), user.id, request.body())
    )
  }

  async finalRemind({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.remindMember(Number(params.outlineId), user.id, Number(params.userId))
    )
  }

  async finalSheet({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.saveSheet(Number(params.outlineId), user.id, request.body())
    )
  }

  async achievements({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const yearRaw = Number(request.input('year'))
    const userRaw = Number(request.input('userId'))
    const deptRaw = Number(request.input('departmentId'))
    return this.run(response, () =>
      ProjectAchievementService.list(user.id, {
        year: Number.isFinite(yearRaw) && yearRaw > 0 ? yearRaw : null,
        userId: Number.isFinite(userRaw) && userRaw > 0 ? userRaw : null,
        departmentId: Number.isFinite(deptRaw) && deptRaw > 0 ? deptRaw : null,
      })
    )
  }

  async finalMinutes({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.saveMinutes(Number(params.outlineId), user.id, request.body())
    )
  }

  async finalMinutesReopen({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.reopenMinutes(
        Number(params.outlineId),
        user.id,
        String(request.input('reason', ''))
      )
    )
  }

  async finalFail({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.decideFail(
        Number(params.outlineId),
        user.id,
        request.input('retry') === true || request.input('retry') === 'true'
      )
    )
  }

  async finalExplanation({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const submit = request.input('submit') === true || request.input('submit') === 'true'
    return this.run(response, () =>
      ProjectFinalService.saveExplanation(Number(params.outlineId), user.id, request.body(), submit)
    )
  }

  async finalExplanationConfirm({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.confirmExplanation(
        Number(params.outlineId),
        user.id,
        request.input('accept') === true || request.input('accept') === 'true',
        String(request.input('reason', ''))
      )
    )
  }

  async finalExtend({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.extendExplanation(
        Number(params.outlineId),
        user.id,
        String(request.input('deadline', ''))
      )
    )
  }

  async finalSettlement({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const submit = request.input('submit') === true || request.input('submit') === 'true'
    return this.run(response, () =>
      ProjectFinalService.saveSettlement(Number(params.outlineId), user.id, request.body(), submit)
    )
  }

  async finalSettlementPkh({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.pkhSettlement(
        Number(params.outlineId),
        user.id,
        request.input('accept') === true || request.input('accept') === 'true',
        String(request.input('note', ''))
      )
    )
  }

  async finalVariance({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.ackVariance(
        Number(params.outlineId),
        user.id,
        String(request.input('reason', ''))
      )
    )
  }

  async finalSettlementTc({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.tcSettlement(
        Number(params.outlineId),
        user.id,
        request.input('accept') === true || request.input('accept') === 'true',
        String(request.input('date', '')),
        String(request.input('reason', ''))
      )
    )
  }

  async finalLiquidationSave({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.saveLiquidation(Number(params.outlineId), user.id, request.body())
    )
  }

  async finalLiquidationSubmit({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.submitLiquidation(Number(params.outlineId), user.id)
    )
  }

  async finalLiquidationBgh({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.bghLiquidation(
        Number(params.outlineId),
        user.id,
        request.input('accept') === true || request.input('accept') === 'true',
        String(request.input('reason', ''))
      )
    )
  }

  async finalLiquidationPublish({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.publishLiquidation(
        Number(params.outlineId),
        user.id,
        String(request.input('issueNo', ''))
      )
    )
  }

  async finalLiquidationCnnv({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    return this.run(response, () =>
      ProjectFinalService.cnnvLiquidation(Number(params.outlineId), user.id)
    )
  }
}
