import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Role from '#models/role'
import Permission from '#models/permission'
import RolePermission from '#models/role_permission'
import UserRoleAssignment from '#models/user_role_assignment'
import ProjectProposal from '#models/project_proposal'
import ProjectOutline from '#models/project_outline'
import ProjectPaymentRequest from '#models/project_payment_request'
import PermissionService from '#services/permission_service'
import Module5RoleSeeder from '../../database/seeders/28_module5_role_permissions_seeder.js'

let seq = 0

async function capQuyen(role: Role, codes: string[]) {
  for (const code of codes) {
    const [module, action] = code.split('.')
    const perm = await Permission.firstOrCreate(
      { code },
      { name: code, module, action: action ?? module, status: 'ACTIVE' }
    )
    await RolePermission.firstOrCreate({ roleId: role.id, permissionId: perm.id })
  }
}

async function taoUser(codes: string[] = [], roleCode?: string) {
  const n = ++seq
  const user = await User.create({
    fullName: `Test ${n}`,
    email: `system-test-${n}@example.test`,
    password: 'mat-khau',
    role: 'NCV',
    isActive: true,
  })
  const code = roleCode ?? `ST_TEST_${n}`
  const role = await Role.firstOrCreate({ code }, { name: code, status: 'ACTIVE' })
  await capQuyen(role, codes)
  await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  const token = (await User.accessTokens.create(user, ['*'])).value!.release()
  return { user, token }
}

async function taoDeXuat(owner: User, status: ProjectProposal['status']) {
  const n = ++seq
  return ProjectProposal.create({
    code: `ST-${n}`,
    title: `Đề xuất ${n}`,
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId: owner.id,
    ownerName: owner.fullName,
    ownerUnit: 'Khoa Toán - Tin',
    coAuthors: [],
    keywords: [],
    suitableLevels: [],
    objectives: 'Mục tiêu',
    summary: 'Tóm tắt',
    status,
  })
}

test.group('Module 5 — hợp đồng, tạm ứng', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function taoNhiemVu(owner: User, executionStatus: string) {
    const p = await taoDeXuat(owner, 'DUOC_CHON')
    return ProjectOutline.create({
      projectProposalId: p.id,
      code: `TM-ST-${++seq}`,
      title: 'TM',
      ownerId: owner.id,
      ownerName: owner.fullName,
      status: 'SAN_SANG_THUC_HIEN',
      module5Opened: true,
      executionStatus,
    } as any)
  }

  test('M5-PQ-06: PKH không thanh toán thay KH-TC', async ({ client, assert }) => {
    const chuNhiem = await taoUser()
    const outline = await taoNhiemVu(chuNhiem.user, 'DANG_THUC_HIEN')
    const phieu = await ProjectPaymentRequest.create({
      projectOutlineId: outline.id,
      kind: 'TAM_UNG',
      lineCode: 'LABOR',
      amount: 1_000_000,
      attachments: [],
      status: 'YCKT_TC',
      overBudget: false,
      createdBy: chuNhiem.user.id,
    })
    const url = `/api/module56/payments/${phieu.id}/tc`
    const tuChoi = { accept: false, reason: 'Thiếu chứng từ' }
    const pkh = await taoUser(['project.contract_manage', 'project.liquidation'])
    ;(await client.post(url).bearerToken(pkh.token).json(tuChoi)).assertStatus(403)
    await phieu.refresh()
    assert.equal(phieu.status, 'YCKT_TC')
    const khtc = await taoUser(['project.budget_confirm'])
    ;(await client.post(url).bearerToken(khtc.token).json(tuChoi)).assertStatus(200)
    await phieu.refresh()
    assert.equal(phieu.status, 'YCKT_TU_CHOI')
  })

  test('M5-AM-03, 04, 08, 14: lý do gửi rỗng bị chặn, không lưu chữ null', async ({ client, assert }) => {
    const chuNhiem = await taoUser()
    const outline = await taoNhiemVu(chuNhiem.user, 'DANG_THUC_HIEN')
    const phieu = await ProjectPaymentRequest.create({
      projectOutlineId: outline.id,
      kind: 'TAM_UNG',
      lineCode: 'LABOR',
      amount: 1_000_000,
      attachments: [],
      status: 'YCKT_TC',
      overBudget: false,
      createdBy: chuNhiem.user.id,
    })
    const khtc = await taoUser(['project.budget_confirm'])
    const res = await client
      .post(`/api/module56/payments/${phieu.id}/tc`)
      .bearerToken(khtc.token)
      .json({ accept: false, reason: '' })
    res.assertStatus(422)
    await phieu.refresh()
    assert.equal(phieu.status, 'YCKT_TC')
  })

  test('M5-INT-15: nhiệm vụ Hoàn thành không nộp lại hồ sơ', async ({ client, assert }) => {
    const chuNhiem = await taoUser()
    const outline = await taoNhiemVu(chuNhiem.user, 'HOAN_THANH')
    for (const submit of [false, true]) {
      const res = await client
        .put(`/api/module56/final/${outline.id}/dossier`)
        .bearerToken(chuNhiem.token)
        .json({ submit })
      res.assertStatus(422)
    }
    await outline.refresh()
    assert.equal(outline.executionStatus, 'HOAN_THANH')
  })

  test('M5-INT-10..12: hợp đồng chưa ký thì không lưu, không nộp nghiệm thu', async ({
    client,
    assert,
  }) => {
    const chuNhiem = await taoUser()
    const outline = await taoNhiemVu(chuNhiem.user, 'DANG_THUC_HIEN')
    await outline.merge({ executionStatus: null }).save()
    for (const duong of ['dossier', 'evaluation-request']) {
      for (const submit of [false, true]) {
        const res = await client
          .put(`/api/module56/final/${outline.id}/${duong}`)
          .bearerToken(chuNhiem.token)
          .json({ submit })
        res.assertStatus(422)
      }
    }
    await outline.refresh()
    assert.isNull(outline.executionStatus)
  })

  test('M5-PQ-01, M5-PQ-05: seeder gỡ quyền hợp đồng khỏi GV', async ({ assert }) => {
    const gv = await taoUser(['project.contract_manage'], 'GV')
    await new Module5RoleSeeder(db.connection()).run()
    const codes = await PermissionService.getUserPermissions(gv.user.id)
    assert.notInclude(codes, 'project.contract_manage')
  })

  test('seeder gỡ quyền của các phòng và BGH khỏi Nhân viên, Trưởng đơn vị', async ({ assert }) => {
    const thua = [
      ...['project.budget_confirm', 'project.contract_publish', 'project.procurement_handle'],
      'project.outline_approve',
    ]
    const nhanVien = await taoUser([...thua, 'project.view'], 'DEPARTMENT_STAFF')
    const truong = await taoUser([...thua, 'project.view'], 'DEPARTMENT_HEAD')
    await new Module5RoleSeeder(db.connection()).run()
    for (const { user } of [nhanVien, truong]) {
      const codes = await PermissionService.getUserPermissions(user.id)
      for (const code of thua) assert.notInclude(codes, code)
      assert.include(codes, 'project.view')
    }
  })

  test('M5-PQ-03, M5-PQ-04, M5-AM-11: seeder trả quyền về đúng phòng', async ({ assert }) => {
    const pkh = await taoUser(
      ['project.review', 'project.outline_approve', 'project.budget_confirm'],
      'RESEARCH_OFFICE'
    )
    const bgh = await taoUser(['project.contract_manage'], 'BAN_GIAM_HIEU')
    const khtc = await taoUser(['project.outline_approve'], 'KH_TC')
    const QUYEN_KIEM = [
      ...['project.review', 'project.contract_manage', 'project.outline_approve'],
      ...['project.budget_confirm', 'project.contract_publish', 'project.procurement_handle'],
      ...['finance.view', 'finance.approve'],
    ]
    const quyen = async () =>
      Promise.all(
        [pkh, bgh, khtc].map(async ({ user }) => {
          const codes = await PermissionService.getUserPermissions(user.id)
          // Vai trò có sẵn trong DB có thể kèm quyền khác, không thuộc phạm vi seeder
          return codes.filter((c) => QUYEN_KIEM.includes(c)).sort()
        })
      )
    const chay = () => new Module5RoleSeeder(db.connection()).run()
    await chay()
    const sau = await quyen()
    assert.deepEqual(sau, [
      ['project.contract_manage', 'project.review'],
      ['project.outline_approve'],
      ['finance.approve', 'finance.view', 'project.budget_confirm'],
    ])
    await chay()
    assert.deepEqual(await quyen(), sau)
  })

  test('TC-INT-008: phòng xem được hợp đồng thì nạp được thuyết minh', async ({ client }) => {
    const chuNhiem = await taoUser()
    const outline = await taoNhiemVu(chuNhiem.user, 'DANG_THUC_HIEN')
    const url = `/api/project-outlines/${outline.id}`
    const khtc = await taoUser(['project.budget_confirm'])
    ;(await client.get(url).bearerToken(khtc.token)).assertStatus(200)
    const gvKhac = await taoUser(['project.view'])
    ;(await client.get(url).bearerToken(gvKhac.token)).assertStatus(403)
    // Chưa sang Module 5 thì phòng tài chính chưa được xem
    await outline.merge({ module5Opened: false }).save()
    ;(await client.get(url).bearerToken(khtc.token)).assertStatus(403)
  })
})
