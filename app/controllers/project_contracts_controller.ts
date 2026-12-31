import type { HttpContext } from '@adonisjs/core/http'
import ProjectOutline from '#models/project_outline'
import PermissionService from '#services/permission_service'
import ProjectContractService from '#services/project_contract_service'
import ProjectContractFlowService from '#services/project_contract_flow_service'
import {
  isOutlineParticipant,
  outlineIdsParticipatedByUser,
} from '#services/module56_common'
import { mapModule56Error } from '#utils/module56_http'

/**
 * US-05-01 bước 1 — dự thảo hợp đồng BM.06.
 */
export default class ProjectContractsController {
  private async canManage(userId: number) {
    return (
      (await PermissionService.userHasPermission(userId, 'project.contract_manage')) ||
      (await PermissionService.userHasPermission(userId, 'project.budget_propose')) ||
      (await PermissionService.userHasPermission(userId, 'project.review')) ||
      (await PermissionService.userHasPermission(userId, 'project.selection_manage'))
    )
  }

  /** Xem danh sách HĐ toàn trường — PKH / BGH / TC-HC / KH-TC */
  private async canViewOffice(userId: number) {
    return (
      (await this.canManage(userId)) ||
      (await PermissionService.userHasPermission(userId, 'project.outline_approve')) ||
      (await PermissionService.userHasPermission(userId, 'project.approve')) ||
      (await PermissionService.userHasPermission(userId, 'project.contract_publish')) ||
      (await PermissionService.userHasPermission(userId, 'project.budget_confirm')) ||
      (await PermissionService.userHasPermission(userId, 'finance.view')) ||
      (await PermissionService.userHasPermission(userId, 'finance.approve'))
    )
  }

  /** NCV có project.view — chỉ xem HĐ mình tham gia */
  private async canViewAsParticipant(userId: number) {
    return PermissionService.userHasPermission(userId, 'project.view')
  }

  /** Xem 1 HĐ: văn phòng hoặc chủ nhiệm / thành viên nhiệm vụ */
  private async canViewOne(userId: number, outline: ProjectOutline | null | undefined) {
    if (await this.canViewOffice(userId)) return true
    if (!outline) return false
    return isOutlineParticipant(userId, outline)
  }

  async index({ auth, request, response }: HttpContext) {
    const user = auth.use('api').user!
    const isOffice = await this.canViewOffice(user.id)
    if (!isOffice && !(await this.canViewAsParticipant(user.id))) {
      return response.forbidden({ success: false, message: 'Không có quyền.' })
    }
    /**
     * scope=mine (mặc định): chỉ HĐ nhiệm vụ user là chủ nhiệm / thành viên
     * scope=all: toàn trường — chỉ văn phòng (PKH/BGH/KH-TC)
     * Tránh CNNV kiêm quyền văn phòng nhìn nhầm HĐ người khác.
     */
    const scopeRaw = String(request.input('scope', 'mine') || 'mine').toLowerCase()
    const scopeAll = scopeRaw === 'all' && isOffice
    const outlineIds = scopeAll ? undefined : await outlineIdsParticipatedByUser(user.id)
    const paginated = await ProjectContractService.list({
      page: Number(request.input('page', 1)),
      perPage: Number(request.input('perPage', 20)),
      status: request.input('status', '') || undefined,
      keyword: request.input('keyword', '') || undefined,
      outlineIds,
    })
    return response.ok({
      success: true,
      data: paginated.all().map((r) => ProjectContractService.serialize(r, r.outline)),
      meta: {
        total: paginated.total,
        perPage: paginated.perPage,
        currentPage: paginated.currentPage,
        lastPage: paginated.lastPage,
      },
    })
  }

  async show({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    const id = Number(params.id)
    if (!Number.isFinite(id)) {
      return response.badRequest({ success: false, message: 'ID không hợp lệ.' })
    }
    try {
      const row = await ProjectContractService.findById(id)
      if (!(await this.canViewOne(user.id, row.outline))) {
        return response.forbidden({ success: false, message: 'Không có quyền.' })
      }
      return response.ok({
        success: true,
        data: {
          ...ProjectContractService.serialize(row, row.outline),
          roles: {
            canManage: await this.canManage(user.id),
          },
        },
      })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  /** GET theo thuyết minh */
  async showByOutline({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    const outlineId = Number(params.outlineId)
    const row = await ProjectContractService.findByOutlineId(outlineId)
    if (!row) {
      return response.notFound({ success: false, message: 'Chưa có dự thảo hợp đồng.' })
    }
    if (!(await this.canViewOne(user.id, row.outline))) {
      return response.forbidden({ success: false, message: 'Không có quyền.' })
    }
    return response.ok({
      success: true,
      data: ProjectContractService.serialize(row, row.outline),
    })
  }

  /** POST sinh / lấy dự thảo theo outline (manual hoặc bù nếu auto lỗi) */
  async generate({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    if (!(await this.canManage(user.id))) {
      return response.forbidden({ success: false, message: 'Chỉ PKH sinh dự thảo hợp đồng.' })
    }
    const outlineId = Number(params.outlineId)
    const outline = await ProjectOutline.find(outlineId)
    if (!outline) {
      return response.notFound({ success: false, message: 'Không tìm thấy thuyết minh.' })
    }
    const forceRegen =
      request.input('forceRegen') === true ||
      request.input('forceRegen') === 'true' ||
      request.input('force_regen') === 'true'
    try {
      const result = await ProjectContractService.generateDraft(outline, user.id, {
        forceRegen,
      })
      return response.ok({
        success: true,
        message: result.regenerated
          ? 'Đã tạo lại dự thảo hợp đồng.'
          : result.created
            ? 'Đã sinh dự thảo hợp đồng BM.06.'
            : 'Dự thảo đã tồn tại.',
        data: ProjectContractService.serialize(result.row, outline),
      })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  async flow({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const data = await ProjectContractFlowService.detail(Number(params.id), user.id)
      return response.ok({ success: true, data })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  /** Lưu form dự thảo + xuất lại Word từ mẫu Admin + profile trường */
  async saveDraftForm({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const data = await ProjectContractFlowService.saveDraftForm(
        Number(params.id),
        user.id,
        request.body()
      )
      return response.ok({
        success: true,
        message: 'Đã lưu dự thảo và cập nhật file Word.',
        data,
      })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  async submitCnnv({ auth, params, response }: HttpContext) {
    return this.act(auth, params, response, (id, userId) => ProjectContractFlowService.submitToCnnv(id, userId))
  }

  async cnnvConfirm({ auth, params, response }: HttpContext) {
    return this.act(auth, params, response, (id, userId) => ProjectContractFlowService.cnnvConfirm(id, userId))
  }

  async cnnvReturn({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const data = await ProjectContractFlowService.cnnvReturn(
        Number(params.id),
        user.id,
        String(request.input('reason') ?? '')
      )
      return response.ok({ success: true, data })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  async submitBgh({ auth, params, response }: HttpContext) {
    return this.act(auth, params, response, (id, userId) => ProjectContractFlowService.submitToBgh(id, userId))
  }

  async bghSign({ auth, params, response }: HttpContext) {
    return this.act(auth, params, response, (id, userId) => ProjectContractFlowService.bghSign(id, userId))
  }

  async bghReturn({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const data = await ProjectContractFlowService.bghReturn(
        Number(params.id),
        user.id,
        String(request.input('reason') ?? '')
      )
      return response.ok({ success: true, data })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  async publish({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const data = await ProjectContractFlowService.publish(
        Number(params.id),
        user.id,
        String(request.input('issueNo', ''))
      )
      return response.ok({ success: true, data })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  async signMode({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const data = await ProjectContractFlowService.setSignMode(
        Number(params.id),
        user.id,
        String(request.input('signMode', request.input('sign_mode', '')))
      )
      return response.ok({ success: true, data })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  async cnnvSign({ auth, params, request, response }: HttpContext) {
    const user = auth.use('api').user!
    try {
      const data = await ProjectContractFlowService.cnnvSign(
        Number(params.id),
        user.id,
        String(request.input('signedFileUrl', '')).trim() || null
      )
      return response.ok({ success: true, data })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  private async act(
    auth: HttpContext['auth'],
    params: HttpContext['params'],
    response: HttpContext['response'],
    work: (id: number, userId: number) => Promise<unknown>
  ) {
    const user = auth.use('api').user!
    try {
      const data = await work(Number(params.id), user.id)
      return response.ok({ success: true, data })
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  async download({ auth, params, response }: HttpContext) {
    const user = auth.use('api').user!
    const id = Number(params.id)
    try {
      const { row, filePath } = await ProjectContractService.resolveDownloadPath(id)
      if (!(await this.canViewOne(user.id, row.outline))) {
        return response.forbidden({ success: false, message: 'Không có quyền.' })
      }
      response.header(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(row.fileName)}"`
      )
      response.header(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
      return response.download(filePath)
    } catch (err) {
      return this.mapError(response, err)
    }
  }

  private mapError(response: HttpContext['response'], err: unknown) {
    if (mapModule56Error(response, err)) return
    const msg = (err as Error)?.message || ''
    const map: Record<string, [number, string]> = {
      CONTRACT_NOT_FOUND: [404, 'Không tìm thấy hợp đồng.'],
      OUTLINE_NOT_READY: [
        422,
        'Thuyết minh chưa được phê duyệt / mở Module 5 — chưa thể sinh hợp đồng.',
      ],
      NO_DEFAULT_TEMPLATE: [
        422,
        'Chưa có mẫu hợp đồng mặc định (loại Hợp đồng). Vào Admin → Mẫu biểu mẫu DOCX.',
      ],
      TEMPLATE_FILE_MISSING: [422, 'File mẫu DOCX không còn trên ổ đĩa.'],
      CANNOT_REGEN: [422, 'Chỉ tạo lại khi hợp đồng còn ở trạng thái dự thảo.'],
      FILE_NOT_FOUND: [404, 'Không tìm thấy file dự thảo trên ổ đĩa.'],
    }
    const hit = map[msg]
    if (hit) {
      const [status, message] = hit
      if (status === 404) return response.notFound({ success: false, message })
      return response.unprocessableEntity({ success: false, message })
    }
    // Docxtemplater lỗi thường có properties
    const dt = err as { properties?: { errors?: Array<{ message?: string }> } }
    if (dt?.properties?.errors?.length) {
      return response.unprocessableEntity({
        success: false,
        message: `Lỗi merge DOCX: ${dt.properties.errors.map((e) => e.message).join('; ')}`,
      })
    }
    throw err
  }
}
