import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import hash from '@adonisjs/core/services/hash'
import Student from '#models/student'
import Role from '#models/role'

/**
 * Quản lý danh sách Hồ sơ sinh viên (/api/admin/students) — CRUD tương tự StaffsController.
 */
export default class AdminStudentsController {
  private serialize(s: Student) {
    return {
      id: s.id,
      studentCode: s.studentCode,
      firstName: s.firstName,
      lastName: s.lastName,
      fullName: s.fullName || `${s.lastName || ''} ${s.firstName || ''}`.trim(),
      gender: s.gender,
      dateOfBirth: s.dateOfBirth ? s.dateOfBirth.toISODate() : null,
      placeOfBirth: s.placeOfBirth,
      classCode: s.classCode,
      className: s.className,
      courseName: s.courseName,
      status: s.status,
      majorCodeRaw: s.majorCodeRaw,
      majorName: s.majorName,
      departmentId: s.departmentId,
      departmentName: s.department?.name || null,
      personalEmail: s.personalEmail,
      schoolEmail: s.schoolEmail,
      phone: s.phone,
      identityNumber: s.identityCardNumber,
      note: s.note,
      createdAt: s.createdAt?.toISO() || null,
      updatedAt: s.updatedAt?.toISO() || null,
    }
  }

  /** GET /api/admin/students */
  async index({ request, response }: HttpContext) {
    const page = Math.max(1, Number(request.input('page', 1)))
    const perPage = Math.min(100, Math.max(1, Number(request.input('perPage', 20))))
    const keyword = String(request.input('keyword', '')).trim()
    const departmentId = request.input('departmentId')
    const status = String(request.input('status', '')).trim()

    const query = Student.query().preload('department').orderBy('id', 'desc')

    if (keyword) {
      query.where((q) => {
        q.whereILike('student_code', `%${keyword}%`)
          .orWhereILike('full_name', `%${keyword}%`)
          .orWhereILike('class_name', `%${keyword}%`)
          .orWhereILike('class_code', `%${keyword}%`)
          .orWhereILike('major_name', `%${keyword}%`)
          .orWhereILike('school_email', `%${keyword}%`)
          .orWhereILike('personal_email', `%${keyword}%`)
          .orWhereILike('phone', `%${keyword}%`)
      })
    }
    if (departmentId) query.where('department_id', Number(departmentId))
    if (status) query.where('status', status)

    const paginator = await query.paginate(page, perPage)
    return response.ok({
      success: true,
      data: paginator.all().map((s) => this.serialize(s)),
      meta: {
        total: paginator.total,
        perPage: paginator.perPage,
        currentPage: paginator.currentPage,
        lastPage: paginator.lastPage,
      },
    })
  }

  /** GET /api/admin/students/:id */
  async show({ params, response }: HttpContext) {
    const student = await Student.query().where('id', params.id).preload('department').first()
    if (!student) {
      return response.notFound({ success: false, message: 'Không tìm thấy sinh viên.' })
    }
    return response.ok({ success: true, data: this.serialize(student) })
  }

  /** POST /api/admin/students */
  async store({ request, response }: HttpContext) {
    const studentCode = String(request.input('studentCode', '')).trim()
    const fullName = String(request.input('fullName', '')).trim()
    if (!studentCode || !fullName) {
      return response.unprocessableEntity({
        success: false,
        message: 'Mã sinh viên và Họ tên là bắt buộc.',
      })
    }

    const dup = await Student.findBy('studentCode', studentCode)
    if (dup) {
      return response.conflict({
        success: false,
        message: `Mã sinh viên "${studentCode}" đã tồn tại.`,
      })
    }

    const dobRaw = request.input('dateOfBirth')
    const dob = dobRaw ? DateTime.fromISO(String(dobRaw)) : null

    const parts = fullName.split(/\s+/)
    const firstName = parts.length > 1 ? parts[parts.length - 1] : fullName
    const lastName = parts.length > 1 ? parts.slice(0, -1).join(' ') : ''

    const schoolEmail = request.input('schoolEmail')
      ? String(request.input('schoolEmail')).trim().toLowerCase()
      : null
    const personalEmail = request.input('personalEmail')
      ? String(request.input('personalEmail')).trim().toLowerCase()
      : null

    const student = await Student.create({
      studentCode,
      firstName,
      lastName,
      fullName,
      gender: request.input('gender') || null,
      dateOfBirth: dob && dob.isValid ? dob : null,
      placeOfBirth: request.input('placeOfBirth') || null,
      classCode: request.input('classCode') || null,
      className: request.input('className') || null,
      courseName: request.input('courseName') || null,
      status: request.input('status') || 'Đang học',
      majorCodeRaw: request.input('majorCodeRaw') || null,
      majorName: request.input('majorName') || null,
      departmentId: request.input('departmentId') ? Number(request.input('departmentId')) : null,
      personalEmail,
      schoolEmail,
      phone: request.input('phone') || null,
      identityCardNumber: request.input('identityNumber') || null,
      note: request.input('note') || null,
    })

    // Tự động tạo tài khoản User (mật khẩu 123456789) nếu email chưa có trong bảng users
    const loginEmail =
      schoolEmail ||
      personalEmail ||
      `${studentCode.toLowerCase().replace(/[^a-z0-9._-]/g, '')}@student.ued.udn.vn`
    const existingUser = await db.from('users').where('email', loginEmail).first()
    if (!existingUser) {
      const hashedPassword = await hash.make('123456789')
      const now = new Date()
      const [inserted] = await db
        .knexQuery()
        .table('users')
        .insert({
          email: loginEmail,
          password: hashedPassword,
          full_name: fullName,
          role: 'NCV',
          role_label: 'Sinh viên',
          department_id: student.departmentId,
          is_active: true,
          created_at: now,
          updated_at: now,
        })
        .returning('id')
      const scientistRole = await Role.findBy('code', 'SCIENTIST')
      if (scientistRole && inserted?.id) {
        await db.knexQuery().table('user_role_assignments').insert({
          user_id: inserted.id,
          role_id: scientistRole.id,
          is_active: true,
          created_at: now,
          updated_at: now,
        })
      }
    }

    await student.load('department')
    return response.created({
      success: true,
      message: 'Đã thêm hồ sơ sinh viên thành công.',
      data: this.serialize(student),
    })
  }

  /** PUT /api/admin/students/:id */
  async update({ params, request, response }: HttpContext) {
    const student = await Student.find(params.id)
    if (!student) {
      return response.notFound({ success: false, message: 'Không tìm thấy sinh viên.' })
    }

    const studentCode = String(request.input('studentCode', student.studentCode)).trim()
    const fullName = String(request.input('fullName', student.fullName || '')).trim()
    if (!studentCode || !fullName) {
      return response.unprocessableEntity({
        success: false,
        message: 'Mã sinh viên và Họ tên là bắt buộc.',
      })
    }

    if (studentCode !== student.studentCode) {
      const dup = await Student.query()
        .where('student_code', studentCode)
        .whereNot('id', student.id)
        .first()
      if (dup) {
        return response.conflict({
          success: false,
          message: `Mã sinh viên "${studentCode}" đã tồn tại.`,
        })
      }
    }

    const dobRaw = request.input('dateOfBirth')
    const dob = dobRaw ? DateTime.fromISO(String(dobRaw)) : null
    const parts = fullName.split(/\s+/)

    student.studentCode = studentCode
    student.fullName = fullName
    student.firstName = parts.length > 1 ? parts[parts.length - 1] : fullName
    student.lastName = parts.length > 1 ? parts.slice(0, -1).join(' ') : ''
    if (request.input('gender') !== undefined) student.gender = request.input('gender') || null
    if (dobRaw !== undefined) student.dateOfBirth = dob && dob.isValid ? dob : null
    if (request.input('placeOfBirth') !== undefined) student.placeOfBirth = request.input('placeOfBirth') || null
    if (request.input('classCode') !== undefined) student.classCode = request.input('classCode') || null
    if (request.input('className') !== undefined) student.className = request.input('className') || null
    if (request.input('courseName') !== undefined) student.courseName = request.input('courseName') || null
    if (request.input('status') !== undefined) student.status = request.input('status') || null
    if (request.input('majorName') !== undefined) student.majorName = request.input('majorName') || null
    if (request.input('departmentId') !== undefined) {
      student.departmentId = request.input('departmentId') ? Number(request.input('departmentId')) : null
    }
    if (request.input('personalEmail') !== undefined) {
      student.personalEmail = request.input('personalEmail')
        ? String(request.input('personalEmail')).trim().toLowerCase()
        : null
    }
    if (request.input('schoolEmail') !== undefined) {
      student.schoolEmail = request.input('schoolEmail')
        ? String(request.input('schoolEmail')).trim().toLowerCase()
        : null
    }
    if (request.input('phone') !== undefined) student.phone = request.input('phone') || null
    if (request.input('identityNumber') !== undefined) student.identityCardNumber = request.input('identityNumber') || null
    if (request.input('note') !== undefined) student.note = request.input('note') || null

    await student.save()
    await student.load('department')

    return response.ok({
      success: true,
      message: 'Đã cập nhật hồ sơ sinh viên.',
      data: this.serialize(student),
    })
  }

  /** DELETE /api/admin/students/:id */
  async destroy({ params, response }: HttpContext) {
    const student = await Student.find(params.id)
    if (!student) {
      return response.notFound({ success: false, message: 'Không tìm thấy sinh viên.' })
    }
    await student.delete()
    return response.ok({ success: true, message: 'Đã xóa hồ sơ sinh viên.' })
  }
}
