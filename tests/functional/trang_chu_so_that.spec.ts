import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import CallForProposal from '#models/call_for_proposal'
import Permission from '#models/permission'
import ProjectOutline from '#models/project_outline'
import ProjectProgressPeriod from '#models/project_progress_period'
import ProjectProgressReport from '#models/project_progress_report'
import ProjectProposal from '#models/project_proposal'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import SubmissionPeriod from '#models/submission_period'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'

const ma = () => `TC${process.hrtime.bigint()}`

async function taoUser(quyen: string[]) {
  const m = ma()
  const role = await Role.create({ code: m, name: m, status: 'ACTIVE' })
  for (const code of quyen) {
    const [module, action] = code.split('.')
    const p = await Permission.firstOrCreate(
      { code },
      { name: code, module, action, status: 'ACTIVE' }
    )
    await RolePermission.create({ roleId: role.id, permissionId: p.id })
  }
  const user = await User.create({
    fullName: m,
    email: `${m}@test.local`.toLowerCase(),
    password: 'chi-dung-trong-test',
    role: 'NCV',
    isActive: true,
  })
  await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  const token = await User.accessTokens.create(user)
  return { user, token: token.value!.release() }
}

async function taoNhiemVu(ownerId: number, executionStatus: 'DANG_THUC_HIEN' | 'HOAN_THANH') {
  const m = ma()
  const deXuat = await ProjectProposal.create({
    code: m,
    title: 'Đề xuất thử',
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId,
    ownerName: 'Chủ nhiệm thử',
    ownerUnit: 'Khoa thử',
    objectives: 'Mục tiêu',
    summary: 'Tóm tắt',
    expectedResults: 'Sản phẩm',
    status: 'DUOC_CHON',
  })
  return ProjectOutline.create({
    projectProposalId: deXuat.id,
    code: m,
    title: 'Nhiệm vụ thử',
    ownerName: 'Chủ nhiệm thử',
    ownerId,
    status: 'SAN_SANG_THUC_HIEN',
    executionStatus,
    module5Opened: true,
  })
}

const taoKy = (outlineId: number, soNgay: number, title: string) =>
  ProjectProgressPeriod.create({
    projectOutlineId: outlineId,
    title,
    dueOn: DateTime.now().startOf('day').plus({ days: soNgay }),
    kind: 'MILESTONE',
    remindedDays: [],
  })

test.group('Trang chủ chỉ có số thật', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Phòng KH: không có xu hướng bịa, đếm đúng nhiệm vụ và đợt đang mở', async ({
    client,
    assert,
  }) => {
    const pkh = await taoUser(['idea.review', 'project.review'])
    const lay = async () => {
      const res = await client.get('/api/home/summary').bearerToken(pkh.token)
      res.assertStatus(200)
      const cards = res.body().data as any[]
      for (const c of cards) assert.notProperty(c, 'trendPercent')
      return Object.fromEntries(cards.map((c) => [c.key, c.value]))
    }
    const truoc = await lay()
    await taoNhiemVu(pkh.user.id, 'DANG_THUC_HIEN')
    await taoNhiemVu(pkh.user.id, 'HOAN_THANH')
    for (const ngay of [5, -5]) {
      const deadlineAt = DateTime.now().plus({ days: ngay })
      const cfp = await CallForProposal.create({
        title: 'Thông báo thử',
        periodKind: 'ACADEMIC',
        periodLabel: '2026-2027',
        deadlineAt,
        levels: ['TRUONG'],
        projectProcessTypeIds: [],
        attachmentUrls: [],
        requireUnitReview: true,
        status: 'PUBLISHED',
        createdBy: pkh.user.id,
      })
      await SubmissionPeriod.create({ callForProposalId: cfp.id, deadlineAt, status: 'OPEN' })
    }
    const sau = await lay()
    assert.equal(sau.projects_managing - truoc.projects_managing, 1)
    assert.equal(sau.registration_open - truoc.registration_open, 1)

    const buoc = await client.get('/api/home/workflow-steps').bearerToken(pkh.token)
    buoc.assertStatus(200)
    const theoDoi = (buoc.body().data as any[]).find((b) => b.key === 'tracking_gd3')
    const dangChay = await ProjectOutline.query().where('execution_status', 'DANG_THUC_HIEN')
    assert.equal(theoDoi.count, dangChay.length)
  })

  test('không có việc thì danh sách trống, không chèn dòng mẫu', async ({ client, assert }) => {
    for (const quyen of [['idea.approve', 'project.approve'], ['council.score'], []]) {
      const u = await taoUser(quyen)
      const res = await client.get('/api/home/tasks').bearerToken(u.token)
      res.assertStatus(200)
      assert.deepEqual(res.body().data, [])
    }
  })

  test('đề tài chậm: chỉ kỳ quá hạn chưa được ghi nhận, mỗi nhiệm vụ một dòng', async ({
    client,
    assert,
  }) => {
    const pkh = await taoUser(['project.review'])
    const id = pkh.user.id
    const tre = await taoNhiemVu(id, 'DANG_THUC_HIEN')
    await taoKy(tre.id, -3, 'Kỳ sau')
    await taoKy(tre.id, -10, 'Kỳ đầu')
    const dungHan = await taoNhiemVu(id, 'DANG_THUC_HIEN')
    await taoKy(dungHan.id, 0, 'Hạn hôm nay')
    const daGhiNhan = await taoNhiemVu(id, 'DANG_THUC_HIEN')
    const ky = await taoKy(daGhiNhan.id, -3, 'Đã nộp')
    await ProjectProgressReport.create({
      periodId: ky.id,
      projectOutlineId: daGhiNhan.id,
      status: 'BCTD_DONE',
      contentRows: [],
      productRows: [],
      attachments: [],
      version: 1,
    })
    const xong = await taoNhiemVu(id, 'HOAN_THANH')
    await taoKy(xong.id, -3, 'Đã xong')

    const res = await client.get('/api/home/delayed-projects').bearerToken(pkh.token)
    res.assertStatus(200)
    const rows = (res.body().data as any[]).filter((r) =>
      [tre.id, dungHan.id, daGhiNhan.id, xong.id].includes(r.id)
    )
    assert.lengthOf(rows, 1)
    assert.equal(rows[0].id, tre.id)
    assert.equal(rows[0].periodTitle, 'Kỳ đầu')
    assert.equal(rows[0].link, `/projects/progress/${tre.id}?tab=tiendo`)
    assert.notProperty(rows[0], 'actualProgress')

    const khac = await taoUser([])
    const chan = await client.get('/api/home/delayed-projects').bearerToken(khac.token)
    chan.assertStatus(403)
  })
})
