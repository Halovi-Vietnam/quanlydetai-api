import { BaseSeeder } from '@adonisjs/lucid/seeders'
import Department from '#models/department'
import Role from '#models/role'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'

/**
 * Tài khoản kiểm thử theo sheet 01_AUT_DSTK. Mật khẩu xem cột "Mật khẩu" của sheet, truyền qua env;
 * nhóm nào không có env thì bỏ qua. Tài khoản đã có thì giữ nguyên mật khẩu.
 *
 * Chạy sau seeder 28: SEED_TEST_PASSWORD_RETEST=... SEED_TEST_PASSWORD_GUEST=... node ace db:seed \\
 *   --files=database/seeders/29_test_accounts_seeder.ts
 */
type TaiKhoan = [email: string, hoTen: string, vaiTro: string, maDonVi: string]

const RETEST: TaiKhoan[] = [
  ['ban-giam-hieu.retest@ued.udn.vn', 'CT Ban giám hiệu', 'BAN_GIAM_HIEU', 'D2504010'],
  ['giang-vien.retest@ued.udn.vn', 'CT Giảng viên', 'GV', 'D2504200'],
  ['hoi-dong-2.retest@ued.udn.vn', 'CT Hội đồng 2', 'HD', 'D2504314'],
  ['hoi-dong-3.retest@ued.udn.vn', 'CT Hội đồng 3', 'HD', 'D2504314'],
  ['hoi-dong-4.retest@ued.udn.vn', 'CT Hội đồng 4', 'HD', 'D2504314'],
  ['hoi-dong-5.retest@ued.udn.vn', 'CT Hội đồng 5', 'HD', 'D2504314'],
  ['hoi-dong.retest@ued.udn.vn', 'CT Hội đồng', 'HD', 'D2504314'],
  ['kh-tc.retest@ued.udn.vn', 'CT TC-KT', 'KH_TC', 'D2504040'],
  ['research-manager.retest@ued.udn.vn', 'CT PKH trưởng phó', 'RESEARCH_MANAGER', 'D2504050'],
  ['research-office.retest@ued.udn.vn', 'CT PKH chuyên viên', 'RESEARCH_OFFICE', 'D2504050'],
  ['sinh-vien.retest@ued.udn.vn', 'CT Sinh viên', 'SV', 'D2504200'],
  ['tc-hc.retest@ued.udn.vn', 'CT TC-HC', 'TC_HC', 'D2504020'],
  ['truong-khoa.retest@ued.udn.vn', 'CT Trưởng khoa', 'TK', 'D2504200'],
]

const GUEST: TaiKhoan[] = [
  ['guest02+bgh.ht@ued.udn.vn', 'Đại diện Ban Giám hiệu', 'BAN_GIAM_HIEU', 'D2504010'],
  ['guest02+csvc.ql@ued.udn.vn', 'Chuyên viên Phòng CSVC', 'CSVC', 'D2504090'],
  ['guest02+gv.cntt1@ued.udn.vn', 'Giảng viên Chủ nhiệm ĐT', 'GV', 'D2504200'],
  ['guest02+gv.cntt2@ued.udn.vn', 'Giảng viên Thành viên ĐT', 'GV', 'D2504200'],
  ['guest02+hd.ct@ued.udn.vn', 'Chủ tịch Hội đồng', 'HD', 'D2504200'],
  ['guest02+hd.pb1@ued.udn.vn', 'Thành viên HĐ Phản biện 1', 'HD', 'D2504210'],
  ['guest02+hd.pb2@ued.udn.vn', 'Thành viên HĐ Phản biện 2', 'HD', 'D2504230'],
  ['guest02+khoa.cntt@ued.udn.vn', 'Trưởng Khoa CNTT', 'TK', 'D2504200'],
  ['guest02+khoa.spkhtn@ued.udn.vn', 'Trưởng Khoa Sư phạm KHTN', 'TK', 'D2504210'],
  ['guest02+khtc.kt@ued.udn.vn', 'Kế toán Phòng KH-TC', 'KH_TC', 'D2504040'],
  ['guest02+pkh.cv1@ued.udn.vn', 'Chuyên viên Phòng KH 1', 'RESEARCH_OFFICE', 'D2504050'],
  ['guest02+pkh.cv2@ued.udn.vn', 'Chuyên viên Phòng KH 2', 'RESEARCH_OFFICE', 'D2504050'],
  ['guest02+pkh.cv3@ued.udn.vn', 'Thư ký Hội đồng (PKH)', 'RESEARCH_OFFICE', 'D2504050'],
  ['guest02+pkh.pp@ued.udn.vn', 'Phó Trưởng phòng KH&HTQT', 'RESEARCH_MANAGER', 'D2504050'],
  ['guest02+pkh.tp@ued.udn.vn', 'Trưởng phòng KH&HTQT', 'RESEARCH_MANAGER', 'D2504050'],
  ['guest02+tchc.vt@ued.udn.vn', 'Văn thư Phòng TC-HC', 'TC_HC', 'D2504080'],
]

export default class extends BaseSeeder {
  async run() {
    await this.tao(RETEST, process.env.SEED_TEST_PASSWORD_RETEST)
    await this.tao(GUEST, process.env.SEED_TEST_PASSWORD_GUEST)
  }

  private async tao(ds: TaiKhoan[], password?: string) {
    if (!password) return
    for (const [email, fullName, vaiTro, maDonVi] of ds) {
      const role = await Role.findByOrFail('code', vaiTro)
      const donVi = await Department.findBy('code', maDonVi)
      const user = await User.firstOrCreate(
        { email },
        { password, fullName, role: 'NCV', isActive: true, departmentId: donVi?.id ?? null }
      )
      await UserRoleAssignment.firstOrCreate(
        { userId: user.id, roleId: role.id },
        { isActive: true }
      )
    }
  }
}
