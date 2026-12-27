import type { HttpContext } from '@adonisjs/core/http'
import SystemConfig from '#models/system_config'
import AuditLog from '#models/audit_log'
import PermissionService from '#services/permission_service'
import { updateConfigValidator } from '#validators/config_validator'

/**
 * Controller quản trị: configs và audit-logs (chỉ ADMIN).
 */
export default class AdminController {
  // --- System Configs

  /**
   * GET /api/admin/configs
   */
  async configsIndex({ response }: HttpContext) {
    const list = await SystemConfig.query().orderBy('key', 'asc')
    const data = list.map((c) => ({
      key: c.key,
      value: c.value,
      description: c.description,
    }))
    return response.ok({ success: true, data })
  }

  /**
   * GET /api/admin/configs/:key
   */
  async configsShow({ params, response }: HttpContext) {
    const config = await SystemConfig.findBy('key', params.key)
    if (!config) {
      return response.notFound({ success: false, message: 'Không tìm thấy cấu hình.' })
    }
    return response.ok({
      success: true,
      data: { key: config.key, value: config.value, description: config.description },
    })
  }

  /**
   * PUT /api/admin/configs/:key
   * Chỉ SUPER_ADMIN; SYSTEM_ADMIN có toàn quyền nhưng không sửa được cấu hình.
   */
  async configsUpdate({ auth, params, request, response }: HttpContext) {
    const roles = await PermissionService.getUserRoles(auth.use('api').user!.id)
    if (!roles.includes('SUPER_ADMIN')) {
      return response.forbidden({
        success: false,
        message: 'Chỉ Super Admin được sửa cấu hình hệ thống.',
      })
    }
    const config = await SystemConfig.findBy('key', params.key)
    if (!config) {
      return response.notFound({ success: false, message: 'Không tìm thấy cấu hình.' })
    }
    const payload = await request.validateUsing(updateConfigValidator)
    if (payload.value !== undefined) config.value = payload.value
    if (payload.description !== undefined) config.description = payload.description
    await config.save()
    return response.ok({
      success: true,
      data: { key: config.key, value: config.value, description: config.description },
    })
  }

  // --- Audit Logs

  /**
   * GET /api/admin/audit-logs
   * Query: keyword, userId, action, entityType, startDate, endDate, page, perPage
   */
  async auditLogsIndex({ request, response }: HttpContext) {
    const page = Math.max(1, Number(request.input('page', 1)) || 1)
    const perPage = Math.min(Math.max(1, Number(request.input('perPage', 20)) || 20), 100)
    const keyword = String(request.input('keyword', '') || '').trim()
    const userId = request.input('userId', '')
    const action = String(request.input('action', '') || '').trim()
    const entityType = String(request.input('entityType', '') || '').trim()
    const startDate = String(request.input('startDate', '') || '').trim()
    const endDate = String(request.input('endDate', '') || '').trim()

    const q = AuditLog.query().orderBy('created_at', 'desc')

    if (keyword) {
      const like = `%${keyword}%`
      q.where((sub) => {
        sub
          .whereILike('user_name', like)
          .orWhereILike('action', like)
          .orWhereILike('entity_type', like)
          .orWhereILike('entity_id', like)
          .orWhereILike('ip_address', like)
      })
    }
    if (userId) q.where('user_id', userId)
    if (action) q.where('action', action)
    if (entityType) q.where('entity_type', entityType)
    if (startDate) q.where('created_at', '>=', startDate)
    if (endDate) {
      const normalizedEnd = /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? `${endDate} 23:59:59` : endDate
      q.where('created_at', '<=', normalizedEnd)
    }

    const [paginated, actionRows, entityRows] = await Promise.all([
      q.paginate(page, perPage),
      AuditLog.query().distinct('action').orderBy('action', 'asc'),
      AuditLog.query().distinct('entity_type').orderBy('entity_type', 'asc'),
    ])

    const data = paginated.all().map((log) => ({
      id: log.id,
      userId: log.userId,
      userName: log.userName,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      oldData: log.oldData,
      newData: log.newData,
      ipAddress: log.ipAddress,
      userAgent: log.userAgent,
      createdAt: log.createdAt.toISO(),
    }))
    return response.ok({
      success: true,
      data,
      meta: {
        total: paginated.total,
        currentPage: paginated.currentPage,
        perPage: paginated.perPage,
        lastPage: paginated.lastPage,
      },
      filters: {
        actions: actionRows.map((r) => r.action).filter(Boolean),
        entityTypes: entityRows.map((r) => r.entityType).filter(Boolean),
      },
    })
  }
}
