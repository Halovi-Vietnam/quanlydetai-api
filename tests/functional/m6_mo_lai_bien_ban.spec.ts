import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Permission from '#models/permission'
import ProjectFinalCase from '#models/project_final_case'
import ProjectOutline from '#models/project_outline'
import ProjectProposal from '#models/project_proposal'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'

async function taoUser(quyen: string[]) {
  const ma = `ML${process.hrtime.bigint()}`
  const role = await Role.create({ code: ma, name: ma, status: 'ACTIVE' })
  for (const code of quyen) {
    const [module, action] = code.split('.')
    const p = await Permission.firstOrCreate(
      { code },
      { name: code, module, action, status: 'ACTIVE' }
    )
    await RolePermission.create({ roleId: role.id, permissionId: p.id })
  }
  const user = await User.create({
    fullName: ma,
    email: `${ma}@test.local`.toLowerCase(),
    password: 'chi-dung-trong-test',
    role: 'NCV',
    isActive: true,
  })
  await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  const token = await User.accessTokens.create(user)
  return { user, token: token.value!.release() }
}

async function taoBienBanDaKhoa(ownerId: number, thuKyId: number, them = {}) {
  const ma = `ML${process.hrtime.bigint()}`
  const deXuat = await ProjectProposal.create({
    code: ma,
    title: 'Đề xuất thử',
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId,
    ownerName: 'Chủ nhiệm thử',
    ownerUnit: 'Khoa Toán - Tin',
    objectives: 'Mục tiêu',
    summary: 'Tóm tắt',
    expectedResults: 'Sản phẩm',
    status: 'DUOC_CHON',
  })
  const tm = await ProjectOutline.create({
    projectProposalId: deXuat.id,
    code: ma,
    title: 'Nhiệm vụ thử',
    ownerName: 'Chủ nhiệm thử',
    ownerId,
    status: 'SAN_SANG_THUC_HIEN',
    executionStatus: 'DGCK_CHO_QUYET_TOAN',
    module5Opened: true,
  })
  const hs = await ProjectFinalCase.create({
    projectOutlineId: tm.id,
    briefPagesOk: true,
    minutesLocked: true,
    classification: 'DAT_YEU_CAU',
    remindedDay10: false,
    remindedDay13: false,
    varianceAck: false,
    councilMembers: [{ userId: thuKyId, fullName: 'Thư ký thử', role: 'THU_KY' }] as any,
    ...them,
  })
  return { tm, hs }
}

test.group('TC-M6-006 — Quản trị mở lại biên bản cuối kỳ', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('SYSTEM_ADMIN mở lại được, không xem được kết luận thành viên', async ({
    client,
    assert,
  }) => {
    const chuNhiem = await taoUser(['project.view'])
    const thuKy = await taoUser([])
    const quanTri = await taoUser(['system_config.update'])
    const { tm, hs } = await taoBienBanDaKhoa(chuNhiem.user.id, thuKy.user.id)
    const daQuyetToan = await taoBienBanDaKhoa(chuNhiem.user.id, thuKy.user.id, {
      settlementStatus: 'QT_CHO_PKH',
    })

    const ds = await client
      .get('/api/module56/final/eval-sheet-tracking')
      .bearerToken(quanTri.token)
    ds.assertStatus(200)
    const rows = ds.body().data as any[]
    const dong = rows.find((r) => r.outlineId === tm.id)
    assert.isTrue(dong.canReopenMinutes)
    assert.deepEqual(dong.members, [])
    assert.isUndefined(rows.find((r) => r.outlineId === daQuyetToan.tm.id))
    const xem = await client.get(`/api/module56/final/${tm.id}`).bearerToken(quanTri.token)
    xem.assertStatus(403)

    const duong = `/api/module56/final/${tm.id}/minutes-reopen`
    const res = await client
      .post(duong)
      .bearerToken(quanTri.token)
      .json({ reason: 'Nhập nhầm kết luận' })
    res.assertStatus(200)
    await hs.refresh()
    await tm.refresh()
    assert.isFalse(hs.minutesLocked)
    assert.equal(tm.executionStatus, 'DGCK_HOP_HD')
  })

  test('Phòng Khoa học, Thư ký, chủ nhiệm không mở lại được', async ({ client, assert }) => {
    const chuNhiem = await taoUser(['project.view'])
    const thuKy = await taoUser([])
    const pkh = await taoUser(['project.contract_manage'])
    const { tm, hs } = await taoBienBanDaKhoa(chuNhiem.user.id, thuKy.user.id)
    for (const { token } of [chuNhiem, thuKy, pkh]) {
      const res = await client
        .post(`/api/module56/final/${tm.id}/minutes-reopen`)
        .bearerToken(token)
        .json({ reason: 'Nhập nhầm kết luận' })
      res.assertStatus(403)
    }
    const ds = await client.get('/api/module56/final/eval-sheet-tracking').bearerToken(thuKy.token)
    const dong = (ds.body().data as any[]).find((r) => r.outlineId === tm.id)
    assert.isFalse(dong.canReopenMinutes)
    assert.lengthOf(dong.members, 1)
    await hs.refresh()
    assert.isTrue(hs.minutesLocked)
  })
})
