import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import testUtils from '@adonisjs/core/services/test_utils'
import Department from '#models/department'
import Notification from '#models/notification'
import Permission from '#models/permission'
import ProjectProcessType from '#models/project_process_type'
import ProjectProposal from '#models/project_proposal'
import ProjectProposalAudit from '#models/project_proposal_audit'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'

/**
 * M3-KH-04: Khoa duyệt → Chờ PKH (mã CHO_PKH) → PKH thẩm tra, BGH chỉ xem
 * (ma trận phân quyền STT 14; M3-PK-01, 02, 04, 09, 10, 11 và M3-PQ-07).
 * Mọi dữ liệu nằm trong transaction và được rollback sau từng test.
 */
type VaiTro = 'gv' | 'khoa' | 'khoaKhac' | 'pkh' | 'pkhKiemApprove' | 'bgh'

const QUYEN: Record<VaiTro, string[]> = {
  gv: ['project.view', 'project.create', 'project.update', 'project.submit'],
  // Dữ liệu thật từng gán nhầm project.approve cho Trưởng khoa và PKH
  khoa: ['project.view', 'project.assign_reviewer', 'project.approve'],
  khoaKhac: ['project.view', 'project.assign_reviewer'],
  pkh: ['project.view', 'project.review', 'project.selection_manage'],
  pkhKiemApprove: ['project.view', 'project.review', 'project.approve'],
  bgh: ['project.view', 'project.approve', 'project.selection_approve'],
}

async function taoDuLieu() {
  const ma = `T${Date.now()}`
  const khoaA = await Department.create({
    code: `${ma}A`,
    name: `Khoa A ${ma}`,
    type: 'FACULTY',
    status: 'ACTIVE',
  })
  const khoaB = await Department.create({
    code: `${ma}B`,
    name: `Khoa B ${ma}`,
    type: 'FACULTY',
    status: 'ACTIVE',
  })
  const users = {} as Record<VaiTro, User>
  const tokens = {} as Record<VaiTro, string>

  for (const vaiTro of Object.keys(QUYEN) as VaiTro[]) {
    const role = await Role.create({ code: `${ma}_${vaiTro}`, name: vaiTro, status: 'ACTIVE' })
    for (const code of QUYEN[vaiTro]) {
      const [module, action] = code.split('.')
      const quyen = await Permission.firstOrCreate(
        { code },
        { name: code, module, action, status: 'ACTIVE' }
      )
      await RolePermission.create({ roleId: role.id, permissionId: quyen.id })
    }
    const user = await User.create({
      fullName: `Test ${vaiTro}`,
      email: `${ma}.${vaiTro}@test.local`.toLowerCase(),
      password: 'chi-dung-trong-test',
      role: 'NCV',
      isActive: true,
      departmentId: vaiTro === 'khoaKhac' ? khoaB.id : khoaA.id,
    })
    await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
    users[vaiTro] = user
    const token = await User.accessTokens.create(user)
    tokens[vaiTro] = token.value!.release()
  }

  const quyTrinh = await ProjectProcessType.firstOrCreate(
    { code: 'QT-I' },
    { name: 'Đề tài cấp Trường', displayOrder: 1, status: 'ACTIVE' }
  )
  const deXuat = await ProjectProposal.create({
    code: `${ma}-DX`,
    title: '[TC-M3] De xuat regression',
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId: users.gv.id,
    ownerName: users.gv.fullName,
    ownerUnit: khoaA.name,
    objectives: 'Mục tiêu',
    summary: 'Tóm tắt',
    expectedResults: 'Sản phẩm',
    requestedBudgetTotal: 150000000,
    attachmentUrl: '/storage/profile-attachments/test.pdf',
    projectProcessTypeId: quyTrinh.id,
    status: 'DRAFT',
  })
  return { users, tokens, deXuat }
}

type DuLieu = Awaited<ReturnType<typeof taoDuLieu>>

const goi = (
  client: ApiClient,
  d: DuLieu,
  vaiTro: VaiTro,
  hanhDong: string,
  body: Record<string, unknown> = {}
) =>
  client
    .post(`/api/project-proposals/${d.deXuat.id}/${hanhDong}`)
    .bearerToken(d.tokens[vaiTro])
    .json(body)

const khoaDuyet = (client: ApiClient, d: DuLieu, vaiTro: VaiTro = 'khoa') =>
  goi(client, d, vaiTro, 'unit-review', { unitApproved: true, unitComment: 'Đồng ý' })

const maHttp = async (...args: Parameters<typeof goi>) => {
  const res = await goi(...args)
  return res.status()
}

const HANH_DONG: Array<[string, Record<string, unknown>, string]> = [
  ['mark-valid', {}, 'HOP_LE'],
  ['request-supplement', { note: 'Bổ sung kinh phí' }, 'YEU_CAU_BS'],
  ['reject-by-pkh', { reason: 'Không phù hợp' }, 'DA_LOAI'],
]

const nguoiNhan = async (d: DuLieu, tieuDe: string) => {
  const rows = await Notification.query()
    .where('title', tieuDe)
    .whereIn(
      'user_id',
      Object.values(d.users).map((u) => u.id)
    )
  return rows.map((r) => Number(r.userId))
}

test.group('M3-KH-04 — PKH thẩm tra đề xuất sau Khoa', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('GV gửi: sang Chờ Khoa, chỉ báo Khoa cùng đơn vị, chưa báo PKH hay BGH', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const res = await goi(client, d, 'gv', 'submit')
    res.assertStatus(200)
    assert.equal(res.body().data.status, 'SUBMITTED')
    assert.deepEqual(await nguoiNhan(d, 'Đề xuất mới chờ Khoa xác nhận'), [Number(d.users.khoa.id)])
    assert.deepEqual(await nguoiNhan(d, 'Đề xuất chờ PKH thẩm tra'), [])
  })

  test('Khoa chưa duyệt: BGH và PKH đều chưa xử lý được', async ({ client, assert }) => {
    const d = await taoDuLieu()
    await goi(client, d, 'gv', 'submit')
    for (const [hanhDong, body] of HANH_DONG) {
      assert.equal(await maHttp(client, d, 'pkh', hanhDong, body), 400)
      assert.equal(await maHttp(client, d, 'bgh', hanhDong, body), 403)
    }
    await d.deXuat.refresh()
    assert.equal(d.deXuat.status, 'SUBMITTED')
  })

  test('Khoa khác không duyệt hộ', async ({ client, assert }) => {
    const d = await taoDuLieu()
    await goi(client, d, 'gv', 'submit')
    const res = await khoaDuyet(client, d, 'khoaKhac')
    res.assertStatus(403)
    await d.deXuat.refresh()
    assert.equal(d.deXuat.status, 'SUBMITTED')
  })

  test('Khoa duyệt: báo đúng PKH, chủ nhiệm thấy chờ PKH thẩm tra', async ({ client, assert }) => {
    const d = await taoDuLieu()
    await goi(client, d, 'gv', 'submit')
    const res = await khoaDuyet(client, d)
    res.assertStatus(200)
    assert.equal(res.body().data.status, 'CHO_PKH')
    assert.sameMembers(await nguoiNhan(d, 'Đề xuất chờ PKH thẩm tra'), [
      Number(d.users.pkh.id),
      Number(d.users.pkhKiemApprove.id),
    ])
    const cuaGv = await Notification.query()
      .where('user_id', d.users.gv.id)
      .where('title', `Đề xuất ${d.deXuat.code}`)
      .firstOrFail()
    assert.include(cuaGv.message, 'chờ Phòng KH thẩm tra')

    const home = await client.get('/api/home/my-projects').bearerToken(d.tokens.gv)
    home.assertStatus(200)
    assert.equal(home.body().data[0].status, 'Chờ PKH')
  })

  for (const [hanhDong, body, trangThai] of HANH_DONG) {
    test(`${hanhDong}: chỉ PKH làm được → ${trangThai}`, async ({ client, assert }) => {
      const d = await taoDuLieu()
      await goi(client, d, 'gv', 'submit')
      await khoaDuyet(client, d)
      for (const vaiTro of ['gv', 'khoa', 'khoaKhac', 'bgh'] as VaiTro[]) {
        assert.equal(await maHttp(client, d, vaiTro, hanhDong, body), 403, vaiTro)
      }
      await d.deXuat.refresh()
      assert.equal(d.deXuat.status, 'CHO_PKH')

      const res = await goi(client, d, 'pkh', hanhDong, body)
      res.assertStatus(200)
      assert.equal(res.body().data.status, trangThai)
      const lichSu = await ProjectProposalAudit.query()
        .where('project_proposal_id', d.deXuat.id)
        .orderBy('id', 'desc')
        .firstOrFail()
      assert.match(lichSu.action, /^PKH_/)
      assert.equal(lichSu.toStatus, trangThai)
    })
  }

  test('Loại bắt buộc có lý do', async ({ client, assert }) => {
    const d = await taoDuLieu()
    await goi(client, d, 'gv', 'submit')
    await khoaDuyet(client, d)
    assert.equal(await maHttp(client, d, 'pkh', 'reject-by-pkh'), 422)
  })

  test('GV gửi lại sau bổ sung: quay về Chờ PKH và báo PKH', async ({ client, assert }) => {
    const d = await taoDuLieu()
    await goi(client, d, 'gv', 'submit')
    await khoaDuyet(client, d)
    await goi(client, d, 'pkh', 'request-supplement', { note: 'Bổ sung' })
    const res = await goi(client, d, 'gv', 'resubmit-to-pkh')
    res.assertStatus(200)
    assert.equal(res.body().data.status, 'CHO_PKH')
    // Hai tài khoản PKH, mỗi người nhận lúc Khoa duyệt và lúc gửi lại
    assert.lengthOf(await nguoiNhan(d, 'Đề xuất chờ PKH thẩm tra'), 4)
  })

  test('Gia hạn điều chỉnh: thông báo ghi hạn theo giờ Việt Nam', async ({ client, assert }) => {
    const d = await taoDuLieu()
    await d.deXuat.merge({ status: 'DIEU_CHINH' }).save()
    // 16:59 UTC là 23:59 ở Việt Nam
    const res = await goi(client, d, 'pkh', 'extend-adjustment', {
      dueAt: '2027-01-20T16:59:59.000Z',
    })
    res.assertStatus(200)
    const tin = await Notification.query()
      .where('user_id', d.deXuat.ownerId)
      .where('title', 'Đã gia hạn điều chỉnh đề xuất')
      .firstOrFail()
    assert.include(tin.message, '23:59 20/01/2027')
  })

  test('Danh sách: BGH và PKH xem được theo bộ lọc, Khoa khác không thấy', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const thay = async (vaiTro: VaiTro, status = '') => {
      const res = await client
        .get('/api/project-proposals')
        .qs({ keyword: d.deXuat.code, status })
        .bearerToken(d.tokens[vaiTro])
      res.assertStatus(200)
      return res.body().data.length === 1
    }
    assert.isFalse(await thay('bgh'), 'BGH không thấy bản nháp')
    await goi(client, d, 'gv', 'submit')
    await khoaDuyet(client, d)
    assert.isTrue(await thay('bgh', 'CHO_PKH'))
    assert.isTrue(await thay('pkh', 'CHO_PKH'))
    assert.isFalse(await thay('bgh', 'SUBMITTED'))
    assert.isFalse(await thay('khoaKhac', 'CHO_PKH'))
  })
})
