import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import ScientificProfile from '#models/scientific_profile'
import ProfileAttachment from '#models/profile_attachment'
import { createAttachmentValidator } from '#validators/publication_validator'
import {
  attachmentDirPath,
  buildPublicAttachmentUrl,
  resolveWritableUploadRoot,
} from '#utils/upload_storage_helper'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

/** Whitelist đuôi file và MIME được phép upload qua /api/uploads & /api/profile/me/attachments */
const ALLOWED_UPLOAD_EXTS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.png',
  '.jpg',
  '.xlsx',
])

const ALLOWED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/jpeg',
  'image/jpg',
  'image/png',
  // Một số trình duyệt/OS gửi octet-stream cho .docx/.xlsx — vẫn bắt buộc khớp ALLOWED_UPLOAD_EXTS
  'application/octet-stream',
])

const MAX_UPLOAD_BYTES = 30 * 1024 * 1024 // 30MB

/**
 * Sub-resource: attachments của hồ sơ me. POST nhận multipart (file + type + name) hoặc JSON (url + type + name).
 */
export default class ProfileAttachmentsController {
  private async getMyProfile(userId: number) {
    return ScientificProfile.findBy('user_id', userId)
  }

  async index({ auth, response }: HttpContext) {
    const profile = await this.getMyProfile(auth.use('api').user!.id)
    if (!profile) return response.notFound({ success: false, message: 'Chưa có hồ sơ.' })
    const list = await ProfileAttachment.query().where('profile_id', profile.id).orderBy('id', 'desc')
    return response.ok({
      success: true,
      data: list.map((a) => ({ id: a.id, type: a.type, name: a.name, url: a.url, uploadedAt: a.uploadedAt.toISO() })),
    })
  }

  async store({ auth, request, response }: HttpContext) {
    const userId = auth.use('api').user!.id
    const profile = await this.getMyProfile(userId)
    const file = request.file('file')
    // /api/uploads dùng chung cho mọi phân hệ: phòng ban không có hồ sơ khoa học vẫn tải được chứng từ
    const taiChung = request.url() === '/api/uploads' && !!file
    if (!profile && !taiChung) {
      return response.notFound({ success: false, message: 'Chưa có hồ sơ.' })
    }

    let url: string

    if (file) {
      // Kiểm tra whitelist đuôi file, MIME type và dung lượng trước khi lưu lên đĩa
      const ext = path.extname(file.clientName || '').toLowerCase()
      const rawMime = String(file.headers?.['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase()
      const detectedMime =
        file.type && file.subtype ? `${file.type}/${file.subtype}`.toLowerCase() : ''

      if (!ext || !ALLOWED_UPLOAD_EXTS.has(ext)) {
        return response.unprocessableEntity({
          success: false,
          message:
            'Định dạng file không được phép. Chỉ chấp nhận: .pdf, .doc, .docx, .png, .jpg, .xlsx.',
        })
      }
      if (rawMime && !ALLOWED_UPLOAD_MIMES.has(rawMime)) {
        return response.unprocessableEntity({
          success: false,
          message: 'Loại tệp (MIME type) không hợp lệ hoặc không được phép tải lên.',
        })
      }
      if (detectedMime && !ALLOWED_UPLOAD_MIMES.has(detectedMime)) {
        return response.unprocessableEntity({
          success: false,
          message: 'Nội dung tệp không hợp lệ hoặc không được phép tải lên.',
        })
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return response.unprocessableEntity({
          success: false,
          message: 'Dung lượng file vượt quá giới hạn 30MB.',
        })
      }

      const payload = await request.validateUsing(createAttachmentValidator)
      const resolvedRootDir = await resolveWritableUploadRoot()
      const dir = attachmentDirPath(resolvedRootDir)
      await fs.mkdir(dir, { recursive: true })
      const filename = `${profile ? profile.id : `u${userId}`}-${randomUUID()}${ext}`
      const filepath = path.join(dir, filename)
      await file.move(path.dirname(filepath), { name: filename })
      if (!file.hasErrors) {
        url = buildPublicAttachmentUrl(filename)
      } else {
        return response.badRequest({ success: false, message: 'Tải file thất bại.', errors: file.errors })
      }

      const type = payload.type ?? 'OTHER'
      const name = (payload.name ?? file.clientName).trim()
      if (!profile) {
        return response.created({
          success: true,
          data: { id: null, type, name, url, uploadedAt: DateTime.now().toISO() },
        })
      }
      const att = await ProfileAttachment.create({
        profileId: profile.id,
        type,
        name,
        url,
        uploadedAt: DateTime.now(),
      })
      return response.created({ success: true, data: { id: att.id, type: att.type, name: att.name, url: att.url, uploadedAt: att.uploadedAt.toISO() } })
    }

    const body = request.body()
    const type = body?.type as string | undefined
    const name = body?.name as string | undefined
    const urlBody = body?.url as string | undefined
    if (!type || !name) {
      return response.badRequest({ success: false, message: 'Cần type, name và file (multipart) hoặc url (JSON).' })
    }
    if (!urlBody) {
      return response.badRequest({ success: false, message: 'Khi không gửi file, cần gửi url.' })
    }
    const att = await ProfileAttachment.create({
      profileId: profile!.id,
      type: type as 'CV_PDF' | 'DEGREE' | 'CERTIFICATE' | 'OTHER',
      name,
      url: urlBody,
      uploadedAt: DateTime.now(),
    })
    return response.created({ success: true, data: { id: att.id, type: att.type, name: att.name, url: att.url, uploadedAt: att.uploadedAt.toISO() } })
  }

  async destroy({ auth, params, response }: HttpContext) {
    const profile = await this.getMyProfile(auth.use('api').user!.id)
    if (!profile) return response.notFound({ success: false, message: 'Chưa có hồ sơ.' })
    const att = await ProfileAttachment.query().where('id', params.id).where('profile_id', profile.id).first()
    if (!att) return response.notFound({ success: false, message: 'Không tìm thấy file đính kèm.' })
    await att.delete()
    return response.ok({ success: true, message: 'Đã xóa.' })
  }
}
