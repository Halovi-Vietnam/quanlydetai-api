import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

const TEN_COOKIE = 'khcn-file'

/** Ghi token đang dùng vào cookie, vì link tải file và thẻ <img> không gửi được header Authorization. */
export function ghiCookieFile({ request, response }: HttpContext) {
  const token = request.header('authorization')?.replace(/^Bearer\s+/i, '')
  if (token && request.encryptedCookie(TEN_COOKIE) !== token) {
    response.encryptedCookie(TEN_COOKIE, token, { maxAge: '30d' })
  }
}

export function xoaCookieFile({ response }: HttpContext) {
  response.clearCookie(TEN_COOKIE)
}

/** Chỉ người đã đăng nhập mới tải được file. Không dùng cho route thay đổi dữ liệu (tránh CSRF). */
export default class FileAuthMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const token = ctx.request.encryptedCookie(TEN_COOKIE)
    if (token && !ctx.request.header('authorization')) {
      ctx.request.request.headers.authorization = `Bearer ${token}`
    }
    await ctx.auth.authenticateUsing(['api'])
    return next()
  }
}
