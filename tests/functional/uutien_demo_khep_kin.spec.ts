import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import CallForProposal from '#models/call_for_proposal'
import Idea from '#models/idea'
import Notification from '#models/notification'
import Permission from '#models/permission'
import ProjectOutline from '#models/project_outline'
import ProjectOutlineMember from '#models/project_outline_member'
import ProjectProposal from '#models/project_proposal'
import ProposalRegistration from '#models/proposal_registration'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import ScientificProfile from '#models/scientific_profile'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'
import { taskUserIds } from '#services/module56_common'
import ProjectOutlineService from '#services/project_outline_service'
import ProposalRegistrationReviewService from '#services/proposal_registration_review_service'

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

  test('M2-MT-01: chỉ mời được khi đề xuất đã duyệt và đã phân công', async ({
    client,
    assert,
  }) => {
    const tacGia = await taoUser('project.view', 'project.create', 'project.update')
    const chuNhiem = await taoUser('project.view', 'project.create', 'project.update')
    const phong = await taoUser('idea.review', 'idea.approve', 'project.review')
    const idea = await Idea.create({
      code: `Y${process.hrtime.bigint()}`,
      title: 'Y tuong thu',
      summary: 'Tóm tắt',
      field: 'CNTT',
      suitableLevels: ['QT-I'],
      ownerId: tacGia.user.id,
      ownerName: tacGia.user.fullName,
      ownerUnit: 'Khoa CNTT',
      status: 'APPROVED_FOR_ORDER',
    })
    const deXuat = await taoDeXuat(tacGia.user.id, { sourceIdeaId: idea.id, status: 'DRAFT' })
    const moi = () => client.post(`/api/ideas/${idea.id}/invite-outline`).bearerToken(phong.token)
    const soBanNhap = async () =>
      (await ProjectOutline.query().where('project_proposal_id', deXuat.id)).length

    const chuaDuyet = await moi()
    chuaDuyet.assertStatus(422)
    assert.include(chuaDuyet.body().message, 'chưa được duyệt')
    await deXuat.refresh()
    assert.equal(deXuat.status, 'DRAFT')

    await deXuat.merge({ status: 'HOP_LE' }).save()
    const chuaPhanCong = await moi()
    chuaPhanCong.assertStatus(422)
    assert.include(chuaPhanCong.body().message, 'chưa phân công')
    assert.equal(await soBanNhap(), 0)

    // Người được phân công khác tác giả ý tưởng
    const thongBao = await CallForProposal.create({
      title: 'Thong bao thu',
      periodKind: 'YEAR',
      periodLabel: '2026',
      deadlineAt: DateTime.now().plus({ days: 5 }),
      levels: [],
      attachmentUrls: [],
      projectProcessTypeIds: [],
      status: 'PUBLISHED',
      createdBy: phong.user.id,
    } as any)
    await ProposalRegistration.create({
      code: `D${process.hrtime.bigint()}`,
      projectProposalId: deXuat.id,
      callForProposalId: thongBao.id,
      ownerId: chuNhiem.user.id,
      ownerName: chuNhiem.user.fullName!,
      ownerUnit: 'Khoa CNTT',
      durationMonths: 12,
      status: 'DKDT_DUOC_CHAP_THUAN',
    })
    const giao = await ProposalRegistrationReviewService.phanCong(phong.user, deXuat.id)
    const link = `/projects/outlines/form/${giao.outlineId}`
    await Notification.query().where('link', link).delete()
    ;(await moi()).assertStatus(200)
    assert.equal(await soBanNhap(), 1)
    const tin = await Notification.query().where('link', link)
    assert.deepEqual(
      tin.map((t) => Number(t.userId)),
      [Number(chuNhiem.user.id)]
    )
    const url = `/api/project-outlines/${giao.outlineId}`
    const luu = await client.put(url).bearerToken(chuNhiem.token).json({ title: 'Ten moi' })
    luu.assertStatus(200)
    const sai = await client.put(url).bearerToken(tacGia.token).json({ title: 'Sua trom' })
    sai.assertStatus(403)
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
