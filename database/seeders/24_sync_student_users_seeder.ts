import { BaseSeeder } from '@adonisjs/lucid/seeders'
import db from '@adonisjs/lucid/services/db'
import hash from '@adonisjs/core/services/hash'
import Student from '#models/student'
import Role from '#models/role'

/**
 * Đồng bộ danh sách sinh viên sang bảng users (hash mật khẩu 1 lần + bulk insert siêu nhanh).
 * Chỉ chạy khi có SEED_STUDENT_PASSWORD (mật khẩu ban đầu dùng chung), nên db:seed thường không tạo hàng nghìn tài khoản.
 * Chạy: node ace db:seed --files=database/seeders/24_sync_student_users_seeder.ts
 */
export default class extends BaseSeeder {
  async run() {
    const matKhau = process.env.SEED_STUDENT_PASSWORD
    if (!matKhau) {
      console.info('[24] Chưa đặt SEED_STUDENT_PASSWORD — bỏ qua tạo tài khoản sinh viên')
      return
    }
    // Seeder 28 cấp quyền cho vai trò này sau
    const studentRole = await Role.firstOrCreate(
      { code: 'SV' },
      { name: 'Sinh viên', status: 'ACTIVE' }
    )
    const students = await Student.query().orderBy('id', 'asc')

    const existingRows = await db.from('users').select('email')
    const existingEmails = new Set(
      existingRows.map((r: { email: string }) => String(r.email || '').trim().toLowerCase())
    )

    // Hash mật khẩu đúng 1 lần để tiết kiệm CPU cho hàng nghìn sinh viên
    const hashedPassword = await hash.make(matKhau)
    const now = new Date()

    const toInsert: Array<Record<string, unknown>> = []
    const sampleEmails: string[] = []
    let skipped = 0

    for (const sv of students) {
      const rawEmail = (sv.schoolEmail || sv.personalEmail || '').trim().toLowerCase()
      const email =
        rawEmail ||
        `${String(sv.studentCode || sv.id)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9._-]/g, '')}@student.ued.udn.vn`

      if (existingEmails.has(email)) {
        skipped++
        if (sampleEmails.length < 3) sampleEmails.push(email)
        continue
      }

      existingEmails.add(email)
      if (sampleEmails.length < 3) sampleEmails.push(email)

      const fullName =
        (sv.fullName || `${sv.lastName || ''} ${sv.firstName || ''}`).trim() ||
        `Sinh viên ${sv.studentCode}`

      toInsert.push({
        email,
        password: hashedPassword,
        full_name: fullName,
        role: 'NCV',
        role_label: 'Sinh viên',
        department_id: sv.departmentId ?? null,
        is_active: true,
        created_at: now,
        updated_at: now,
      })
    }

    const CHUNK = 500
    for (let i = 0; i < toInsert.length; i += CHUNK) {
      await db.knexQuery().table('users').insert(toInsert.slice(i, i + CHUNK)).onConflict('email').ignore()
    }

    // Gán role SV trong user_roles cho TẤT CẢ tài khoản sinh viên (cả mới tạo lẫn cũ chưa có role)
    if (studentRole) {
      const studentUsers = await db
        .from('users')
        .where('role_label', 'Sinh viên')
        .select('id')
      const existingRoleRows = await db
        .from('user_role_assignments')
        .where('role_id', studentRole.id)
        .select('user_id')
      const hasRoleSet = new Set(existingRoleRows.map((r: { user_id: number }) => r.user_id))

      const roleRows = studentUsers
        .filter((u: { id: number }) => !hasRoleSet.has(u.id))
        .map((u: { id: number }) => ({
          user_id: u.id,
          role_id: studentRole.id,
          is_active: true,
          created_at: now,
          updated_at: now,
        }))

      for (let i = 0; i < roleRows.length; i += CHUNK) {
        await db.knexQuery().table('user_role_assignments').insert(roleRows.slice(i, i + CHUNK))
      }
      console.log(`ASSIGNED SV ROLE TO ${roleRows.length} STUDENT USERS`)
    }

    console.log(
      `SYNC STUDENT USERS DONE: total=${students.length}, created=${toInsert.length}, skipped=${skipped}, samples=[${sampleEmails.join(', ')}]`
    )
  }
}
