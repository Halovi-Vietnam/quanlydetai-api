import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Idea from '#models/idea'
import Permission from '#models/permission'
import type ProjectOutline from '#models/project_outline'
import ProjectOutlineMember from '#models/project_outline_member'
import ProjectProposal from '#models/project_proposal'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import ScientificProfile from '#models/scientific_profile'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'
import { taskUserIds } from '#services/module56_common'
import ProjectOutlineService from '#services/project_outline_service'

async function taoUser(...quyen: string[]) {
  const ma = `U${process.hrtime.bigint()}`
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
    fullName: `Test ${ma}`,
    email: `${ma}@test.local`.toLowerCase(),
    password: 'chi-dung-trong-test',
    role: 'NCV',
    isActive: true,
  })
  await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  const token = await User.accessTokens.create(user)
  return { user, token: token.value!.release() }
}

async function taoDeXuat(ownerId: number, them: Partial<ProjectProposal> = {}) {
  return ProjectProposal.create({
    code: `P${process.hrtime.bigint()}`,
    title: 'De xuat thu',
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId,
    ownerName: 'Test',
    ownerUnit: 'Khoa CNTT',
    objectives: 'Mục tiêu',
    summary: 'Tóm tắt',
    expectedResults: 'Sản phẩm',
    status: 'APPROVED',
    ...them,
  })
}

test.group('19 mục ưu tiên demo khép kín', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('M2-MT-01: giảng viên được mời lưu nháp được, người khác bị chặn', async ({
    client,
    assert,
  }) => {
    const gv = await taoUser('project.view', 'project.create', 'project.update')
    const khac = await taoUser('project.view', 'project.create', 'project.update')
    const phong = await taoUser('idea.review', 'idea.approve')
    const idea = await Idea.create({
      code: `Y${process.hrtime.bigint()}`,
      title: 'Y tuong thu',
      summary: 'Tóm tắt',
      field: 'CNTT',
      suitableLevels: ['QT-I'],
      ownerId: gv.user.id,
      ownerName: gv.user.fullName,
      ownerUnit: 'Khoa CNTT',
      status: 'APPROVED_FOR_ORDER',
    })
    const moi = await client.post(`/api/ideas/${idea.id}/invite-outline`).bearerToken(phong.token)
    moi.assertStatus(200)
    const url = `/api/project-outlines/${moi.body().data.outlineId}`
    const luu = await client.put(url).bearerToken(gv.token).json({ title: 'Ten moi' })
    luu.assertStatus(200)
    const sai = await client.put(url).bearerToken(khac.token).json({ title: 'Sua trom' })
    assert.equal(sai.status(), 403)
  })

  test('M2-MT-01: đề xuất thường đã duyệt vẫn chưa được soạn', async ({ assert }) => {
    const { user } = await taoUser()
    const thuong = await taoDeXuat(user.id, { canWriteOutline: true })
    assert.isNotNull(ProjectOutlineService.assertEligibleProposal(thuong))
  })

  test('TC-M6-004: thành viên nhiệm vụ nằm trong danh sách bị chặn', async ({ assert }) => {
    const { user: chuNhiem } = await taoUser()
    const { user: thanhVien } = await taoUser()
    const outline = await ProjectOutlineService.createFromProposal(
      await taoDeXuat(chuNhiem.id),
      chuNhiem.id
    )
    const profile = await ScientificProfile.create({
      userId: thanhVien.id,
      fullName: thanhVien.fullName!,
      workEmail: thanhVien.email,
      organization: 'Trường',
    })
    await ProjectOutlineMember.create({
      projectOutlineId: outline.id,
      profileId: profile.id,
      fullName: thanhVien.fullName!,
      role: 'MEMBER',
    })
    const ids = await taskUserIds(outline)
    assert.isTrue(ids.has(Number(chuNhiem.id)))
    assert.isTrue(ids.has(Number(thanhVien.id)))
  })

  test('TC-M6-012: cổng công khai lọc được nhiều trạng thái một lúc', async ({
    client,
    assert,
  }) => {
    const { user } = await taoUser()
    const tao = async (executionStatus: string) => {
      const o = await ProjectOutlineService.createFromProposal(await taoDeXuat(user.id), user.id)
      o.merge({ status: 'SAN_SANG_THUC_HIEN' })
      o.executionStatus = executionStatus as ProjectOutline['executionStatus']
      return o.save()
    }
    const a = await tao('NT_CHO_QUYETTOAN')
    const b = await tao('DGCK_CHO_THANH_LY')
    const c = await tao('HOAN_THANH')
    const r = await client
      .get('/api/public/projects')
      .qs({ executionStatus: 'NT_CHO_QUYETTOAN,DGCK_CHO_THANH_LY', perPage: 50 })
    r.assertStatus(200)
    const ma = r.body().data.map((x: { code: string }) => x.code)
    assert.includeMembers(ma, [a.code, b.code])
    assert.notInclude(ma, c.code)
  })
})
