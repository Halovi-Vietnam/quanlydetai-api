import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import AuditLog from '#models/audit_log'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** Các key nhạy cảm tuyệt đối không lưu dạng rõ vào audit_logs */
const SENSITIVE_KEY_REGEX =
  /(password|pass|token|secret|authorization|cookie|cccd|identity_number|identitynumber)/i

function sanitizeValue(val: unknown, depth = 0): unknown {
  if (val === null || val === undefined) return val
  if (depth > 3) return '[...]'
  if (typeof val === 'string') {
    return val.length > 300 ? `${val.slice(0, 300)}...` : val
  }
  if (typeof val === 'number' || typeof val === 'boolean') return val
  if (Array.isArray(val)) {
    const sliced = val.slice(0, 20).map((item) => sanitizeValue(item, depth + 1))
    if (val.length > 20) sliced.push(`[+${val.length - 20} items]`)
    return sliced
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {}
    const entries = Object.entries(val as Record<string, unknown>).slice(0, 40)
    for (const [k, v] of entries) {
      out[k] = SENSITIVE_KEY_REGEX.test(k) ? '[REDACTED]' : sanitizeValue(v, depth + 1)
    }
    return out
  }
  return String(val)
}

/** Suy luận action + entityType + entityId gọn từ method & đường dẫn API */
function parseRouteAuditMeta(method: string, urlPath: string) {
  const clean = urlPath.replace(/^\/api\/?/, '').replace(/\/+$/, '')
  const segments = clean.split('/').filter(Boolean)

  // Trường hợp đặc biệt: auth
  if (segments[0] === 'auth') {
    const sub = segments[1] || 'auth'
    const action =
      sub === 'login'
        ? 'LOGIN'
        : sub === 'logout'
          ? 'LOGOUT'
          : sub === 'register'
            ? 'REGISTER'
            : 'AUTH'
    return { action, entityType: 'Auth', entityId: null as string | null }
  }

  // Bỏ prefix admin để lấy tên tài nguyên chính
  const offset = segments[0] === 'admin' ? 1 : 0
  const resource = segments[offset] || 'system'
  const second = segments[offset + 1]
  const third = segments[offset + 2]

  const entityId = second && /^\d+$/.test(second) ? second : null
  const subAction = entityId ? third : second

  let action = 'UPDATE'
  if (method === 'POST') action = subAction ? subAction.toUpperCase().replace(/-/g, '_') : 'CREATE'
  else if (method === 'DELETE') action = 'DELETE'
  else if (method === 'PUT' || method === 'PATCH') {
    action = subAction ? subAction.toUpperCase().replace(/-/g, '_') : 'UPDATE'
  }

  const entityType = resource
    .split('-')
    .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : ''))
    .join('')

  return { action: action.slice(0, 50), entityType: entityType.slice(0, 80), entityId }
}

/**
 * Middleware tự động ghi Audit Log cho mọi thao tác thay đổi dữ liệu (POST/PUT/PATCH/DELETE)
 * trả về 2xx trên /api/*. Luôn bọc try/catch để không bao giờ làm hỏng API nghiệp vụ.
 */
export default class AuditLogMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    await next()

    try {
      const method = ctx.request.method().toUpperCase()
      if (!MUTATING_METHODS.has(method)) return

      const urlPath = ctx.request.url(false)
      if (!urlPath.startsWith('/api/')) return

      // Chỉ ghi các thao tác thực thi thành công (2xx)
      const status = ctx.response.getStatus()
      if (status < 200 || status >= 300) return

      // Bỏ qua dryRun (chỉ kiểm tra thử, chưa ghi DB)
      const dryRun = ctx.request.input('dryRun', ctx.request.qs().dryRun)
      if (dryRun === true || dryRun === 'true' || dryRun === '1') return

      const meta = parseRouteAuditMeta(method, urlPath)
      const user = ctx.auth?.user as { id?: number; fullName?: string; email?: string } | undefined

      const bodyRaw = ctx.request.body()
      const sanitizedBody =
        bodyRaw && typeof bodyRaw === 'object' && Object.keys(bodyRaw).length > 0
          ? (sanitizeValue(bodyRaw) as Record<string, unknown>)
          : null

      const userName =
        user?.fullName ||
        user?.email ||
        (meta.action === 'LOGIN' && typeof bodyRaw?.email === 'string'
          ? bodyRaw.email
          : 'Hệ thống / Khách')

      await AuditLog.create({
        userId: user?.id ?? null,
        userName: String(userName).slice(0, 255),
        action: meta.action,
        entityType: meta.entityType,
        entityId: meta.entityId,
        oldData: null,
        newData: {
          method,
          path: urlPath,
          ...(sanitizedBody ? { payload: sanitizedBody } : {}),
        },
        ipAddress: ctx.request.ip() || '0.0.0.0',
        userAgent: (ctx.request.header('user-agent') || '').slice(0, 500) || null,
      })
    } catch {
      // Không để lỗi ghi nhật ký ảnh hưởng đến response của người dùng
    }
  }
}
