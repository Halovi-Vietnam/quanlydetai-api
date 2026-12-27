import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import User from '#models/user'
import Role from '#models/role'
import Permission from '#models/permission'
import RolePermission from '#models/role_permission'
import UserRoleAssignment from '#models/user_role_assignment'
import Department from '#models/department'
import ScientificProfile from '#models/scientific_profile'
import ProjectProposal from '#models/project_proposal'
import ProjectOutline from '#models/project_outline'
import ProjectOutlineDefenseSession from '#models/project_outline_defense_session'
import ProjectOutlineDefenseMember from '#models/project_outline_defense_member'
import CallForProposalService from '#services/call_for_proposal_service'
import ProjectContractService from '#services/project_contract_service'
import ProjectOutlineMinutesService from '#services/project_outline_minutes_service'
import PermissionService from '#services/permission_service'
import { VN_ZONE, endOfVnDay } from '#utils/vn_day'
import Notification from '#models/notification'
import ProjectProgressPeriod from '#models/project_progress_period'
import RoleMatrixSeeder from '../../database/seeders/27_enforce_role_matrix_seeder.js'
import db from '@adonisjs/lucid/services/db'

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

test.group('System test — phân quyền', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('M2-PQ-05: council.view không tạo được phiên hội đồng', async ({ client }) => {
    const phien = { title: 'Phiên thử', year: 2026 }
    const xem = await taoUser(['council.view', 'council.score'])
    ;(await client.post('/api/council-sessions').bearerToken(xem.token).json(phien)).assertStatus(
      403
    )
    const pkh = await taoUser(['council.create'])
    ;(await client.post('/api/council-sessions').bearerToken(pkh.token).json(phien)).assertStatus(
      201
    )
  })

  test('M3-PK-08/09: PKH chỉ xử lý sau khi Khoa xác nhận', async ({ client, assert }) => {
    const pkh = await taoUser(['project.review'])
    const { user: gv } = await taoUser()
    const p = await taoDeXuat(gv, 'SUBMITTED')
    const goi = (duong: string, body = {}) =>
      client.post(`/api/project-proposals/${p.id}/${duong}`).bearerToken(pkh.token).json(body)

    ;(await goi('mark-valid')).assertStatus(400)
    ;(await goi('request-supplement', { note: 'Bổ sung minh chứng' })).assertStatus(400)
    ;(await goi('reject-by-pkh', { reason: 'Không phù hợp danh mục' })).assertStatus(400)
    await p.refresh()
    assert.equal(p.status, 'SUBMITTED')

    p.status = 'CHO_PKH'
    await p.save()
    ;(await goi('mark-valid')).assertStatus(200)
  })

  test('M4-PH-07: chỉ TC-HC phát hành quyết định', async ({ client }) => {
    const url = '/api/project-outline-defenses/999999/publish'
    const pkh = await taoUser(['project.defense_manage', 'project.review'])
    ;(await client.post(url).bearerToken(pkh.token)).assertStatus(403)
    const khtc = await taoUser(['project.budget_confirm'])
    ;(await client.post(url).bearerToken(khtc.token)).assertStatus(403)
    const tchc = await taoUser(['project.contract_publish'])
    ;(await client.post(url).bearerToken(tchc.token)).assertStatus(404)
  })

  test('seeder ma trận gỡ quyền chéo và chạy lại không đổi gì', async ({ assert, client }) => {
    const pkh = await taoUser(
      ['project.review', 'project.outline_approve', 'project.budget_confirm'],
      'RESEARCH_OFFICE'
    )
    const bgh = await taoUser(['project.contract_manage'], 'BAN_GIAM_HIEU')
    const gv = await taoUser(['profile.view_all', 'idea.view'], 'GV')
    ;(await client.get('/api/profiles').bearerToken(gv.token)).assertStatus(200)

    const chay = () => new RoleMatrixSeeder(db.connection()).run()
    await chay()
    const quyen = async (u: User) => (await PermissionService.getUserPermissions(u.id)).sort()
    const sau = [await quyen(pkh.user), await quyen(bgh.user), await quyen(gv.user)]

    assert.includeMembers(sau[0], ['project.review', 'project.contract_manage'])
    assert.notInclude(sau[0], 'project.outline_approve')
    assert.notInclude(sau[0], 'project.budget_confirm')
    assert.include(sau[1], 'project.outline_approve')
    assert.notInclude(sau[1], 'project.contract_manage')
    assert.includeMembers(sau[2], ['idea.view', 'profile.update_own'])
    ;(await client.get('/api/profiles').bearerToken(gv.token)).assertStatus(403)

    await chay()
    assert.deepEqual([await quyen(pkh.user), await quyen(bgh.user), await quyen(gv.user)], sau)
  })
})

test.group('System test — dữ liệu và quy trình', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('M3-TB-03: hạn nộp giữ đúng ngày Việt Nam qua các lần lưu', async ({ assert }) => {
    const { user } = await taoUser()
    const ngay = DateTime.now().setZone(VN_ZONE).plus({ days: 20 }).toISODate()!
    const ngayVn = (d: DateTime) => d.setZone(VN_ZONE).toFormat('yyyy-MM-dd HH:mm')
    const cfp = await CallForProposalService.create(user.id, {
      title: 'Thông báo',
      periodKind: 'ACADEMIC',
      periodLabel: '2026-2027',
      deadlineAt: ngay,
      levels: ['TRUONG'],
    } as any)
    await cfp.refresh()
    assert.equal(ngayVn(cfp.deadlineAt), `${ngay} 23:59`)
    await CallForProposalService.submit(cfp, user.id)
    await cfp.refresh()
    assert.equal(ngayVn(cfp.deadlineAt), `${ngay} 23:59`)
  })

  test('endOfVnDay hiểu ISO có giờ theo ngày Việt Nam', ({ assert }) => {
    // 06:30 ngày 13/01 giờ Việt Nam
    assert.equal(endOfVnDay('2027-01-12T23:30:00.000Z').toUTC().toISO(), '2027-01-13T16:59:59.999Z')
    assert.equal(endOfVnDay('2027-01-13').toUTC().toISO(), '2027-01-13T16:59:59.999Z')
  })

  test('M3-TB-17: chỉ gắn đề xuất đã duyệt hợp lệ', async ({ assert }) => {
    const { user } = await taoUser()
    const cfp = await CallForProposalService.create(user.id, {
      title: 'Thông báo',
      periodKind: 'ACADEMIC',
      periodLabel: '2026-2027',
      deadlineAt: DateTime.now().plus({ days: 20 }).toISODate()!,
      levels: ['TRUONG'],
    } as any)
    const hopLe = await taoDeXuat(user, 'HOP_LE')
    for (const st of ['DRAFT', 'SUBMITTED', 'RETURNED', 'CHO_PKH', 'DA_LOAI'] as const) {
      const p = await taoDeXuat(user, st)
      const kq = await CallForProposalService.ganNhiemVu(cfp, user.id, [p.id])
      assert.isFalse(kq.ok, st)
    }
    const ds = await CallForProposalService.ungVienNhiemVu(cfp, {
      page: 1,
      perPage: 50,
      keyword: 'ST-',
    })
    assert.deepEqual(
      ds.data.map((x) => x.id),
      [Number(hopLe.id)]
    )
    assert.isTrue((await CallForProposalService.ganNhiemVu(cfp, user.id, [hopLe.id])).ok)
  })

  test('M4-AM-11: kết luận hoàn thiện phải có nội dung và hạn', async ({ assert }) => {
    const { user } = await taoUser()
    const p = await taoDeXuat(user, 'DUOC_CHON')
    const outline = await ProjectOutline.create({
      projectProposalId: p.id,
      code: `TM-ST-${++seq}`,
      title: 'TM',
      ownerId: user.id,
      ownerName: user.fullName,
      status: 'BAOVE_PENDING',
    } as any)
    const session = await ProjectOutlineDefenseSession.create({
      projectOutlineId: outline.id,
      status: 'PUBLISHED',
      meetingMode: 'OFFLINE',
      meetingAt: DateTime.now().minus({ days: 1 }),
      createdBy: user.id,
    } as any)
    await ProjectOutlineDefenseMember.create({
      sessionId: session.id,
      userId: user.id,
      memberName: user.fullName,
      roleInCouncil: 'THU_KY',
    } as any)
    const luu = (noiDung: string | null, han: string | null) =>
      ProjectOutlineMinutesService.saveDraft(session, user.id, {
        items: [
          {
            projectOutlineId: outline.id,
            councilConclusion: 'HOAN_THIEN',
            adjustmentRequirements: noiDung,
            adjustmentDeadline: han,
          },
        ],
      })
    await assert.rejects(() => luu(null, '2027-01-13'), /nội dung điều chỉnh/)
    await assert.rejects(() => luu('Sửa mục tiêu', null), /hạn hoàn thiện/)
    await assert.rejects(() => luu('Sửa mục tiêu', 'khong-phai-ngay'), /hạn hoàn thiện/)
    const ctx = await luu('Sửa mục tiêu', '2027-01-13')
    const han = ctx.outlines[0]?.minutesItem?.adjustmentDeadline
    if (han) assert.equal(DateTime.fromISO(han).setZone(VN_ZONE).toISODate(), '2027-01-13')
  })

  test('TC-M6-001: PKH gửi thông báo nghiệm thu kèm danh mục 5 mục hồ sơ', async ({
    client,
    assert,
  }) => {
    const pkh = await taoUser(['project.contract_manage'])
    const gv = await taoUser()
    const p = await taoDeXuat(gv.user, 'DUOC_CHON')
    const outline = await ProjectOutline.create({
      projectProposalId: p.id,
      code: `TM-ST-${++seq}`,
      title: 'TM',
      ownerId: gv.user.id,
      ownerName: gv.user.fullName,
      status: 'SAN_SANG_THUC_HIEN',
      module5Opened: true,
      executionStatus: 'DANG_THUC_HIEN',
    } as any)
    const url = `/api/module56/final/${outline.id}/notify`
    assert.notEqual((await client.post(url).bearerToken(gv.token)).status(), 200)
    const gui = await client.post(url).bearerToken(pkh.token)
    gui.assertStatus(200)
    const tb = await Notification.query().where('user_id', gv.user.id).firstOrFail()
    assert.include(tb.message, 'nộp 5 mục hồ sơ')
    assert.include(tb.message, 'BM-05.02')
  })

  test('M4-INT-06: hợp đồng lấy đơn vị chủ trì của thuyết minh', ({ assert }) => {
    const outline = new ProjectOutline()
    outline.hostOrganization = { name: 'Khoa Toán - Tin' } as any
    outline.principalInfo = { fullName: 'GV', organization: 'Trường Đại học Bách khoa' } as any
    assert.equal(ProjectContractService.readDraftForm(outline, null).donVi, 'Khoa Toán - Tin')
  })

  test('M1-HS-09, M1-INT-04: sinh viên lưu được hồ sơ, đơn vị trống lấy theo tài khoản', async ({
    client,
    assert,
  }) => {
    const { user, token } = await taoUser([], 'SV')
    const khoa = await Department.create({
      code: `ST${++seq}`,
      type: 'FACULTY',
      name: 'Khoa Toán - Tin',
      status: 'ACTIVE',
    } as any)
    user.departmentId = khoa.id
    await user.save()
    await ScientificProfile.create({
      userId: user.id,
      fullName: user.fullName,
      workEmail: user.email,
      organization: 'Trường Đại học Sư phạm',
    } as any)
    const xem = await client.get('/api/profile/me').bearerToken(token)
    xem.assertStatus(200)
    assert.equal(xem.body().data.faculty, 'Khoa Toán - Tin')
    const luu = await client.put('/api/profile/me').bearerToken(token).json({ bio: 'Giới thiệu' })
    luu.assertStatus(200)
    assert.equal(luu.body().data.bio, 'Giới thiệu')
  })
})

test.group('System test — dashboard Lãnh đạo', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function taoDeTai(owner: User, year: number, donVi: string, kinhPhi: number) {
    const p = await taoDeXuat(owner, 'DUOC_CHON')
    p.year = year
    p.ownerUnit = donVi
    await p.save()
    return ProjectOutline.create({
      projectProposalId: p.id,
      code: `TM-ST-${++seq}`,
      title: `Đề tài ${seq}`,
      ownerId: owner.id,
      ownerName: owner.fullName,
      ownerUnit: donVi,
      status: 'SAN_SANG_THUC_HIEN',
      executionStatus: 'DANG_THUC_HIEN',
      requestedBudget: kinhPhi,
      approvedBudget: kinhPhi,
      bghSignedAt: DateTime.now(),
    } as any)
  }

  test('TC-M7-002: thẻ, biểu đồ, bảng và cảnh báo lọc theo năm và khoa', async ({
    client,
    assert,
  }) => {
    const { token, user } = await taoUser([
      'dashboard.view_all',
      'project.outline_approve',
      'council.view',
    ])
    const cntt = await taoDeTai(user, 2026, 'Khoa CNTT', 50_000_000)
    await taoDeTai(user, 2025, 'Khoa CNTT', 20_000_000)
    await taoDeTai(user, 2026, 'Khoa Toán', 30_000_000)
    await ProjectProgressPeriod.create({
      projectOutlineId: cntt.id,
      title: 'Kỳ 1',
      dueOn: DateTime.now().minus({ days: 3 }),
      kind: 'MILESTONE',
      sourceIndex: 0,
      remindedDays: [],
    })
    const goi = async (duong: string, qs = {}) => {
      const res = await client.get(`/api/home/${duong}`).bearerToken(token).qs(qs)
      res.assertStatus(200)
      return res.body().data
    }
    const loc = { year: 2026, department: 'Khoa CNTT' }
    const the = (rows: any[], key: string) => rows.find((r) => r.key === key).value

    const tatCa = await goi('summary', { view: 'leader' })
    assert.equal(the(tatCa, 'total_projects_year'), 3)
    assert.equal(the(tatCa, 'budget_approved'), 100)
    const daLoc = await goi('summary', { view: 'leader', ...loc })
    assert.equal(the(daLoc, 'total_projects_year'), 1)
    assert.equal(the(daLoc, 'budget_approved'), 50)

    const bieuDo = await goi('charts', loc)
    assert.deepEqual(bieuDo.projectsByYear, [{ year: '2026', value: 1 }])
    assert.lengthOf(bieuDo.growthTrend, 24)
    assert.deepEqual((await goi('charts', { department: 'Khoa khác' })).projectsByYear, [])

    assert.deepEqual(
      (await goi('top-projects', loc)).map((r: any) => r.id),
      [cntt.id]
    )
    assert.equal((await goi('top-researchers', loc))[0].projectCount, 1)
    const canhBao = await goi('warnings', loc)
    assert.deepEqual(
      canhBao.map((r: any) => r.type),
      ['DELAY']
    )
    assert.deepEqual(await goi('warnings', { department: 'Khoa Toán' }), [])
  })

  test('giảng viên không xem được số liệu tổng hợp', async ({ client }) => {
    const { token } = await taoUser([])
    for (const duong of ['summary?view=leader', 'charts', 'top-projects', 'warnings']) {
      ;(await client.get(`/api/home/${duong}`).bearerToken(token)).assertStatus(403)
    }
  })
})
