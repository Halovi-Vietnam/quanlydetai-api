import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import CallForProposal from '#models/call_for_proposal'
import Department from '#models/department'
import Permission from '#models/permission'
import ProjectProcessType from '#models/project_process_type'
import ProjectProposal from '#models/project_proposal'
import ProposalRegistration from '#models/proposal_registration'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'
import CallForProposalService from '#services/call_for_proposal_service'

async function taoUser(quyen: string[], departmentId: number) {
  const ma = `C${process.hrtime.bigint()}`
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
    fullName: 'Test chot',
    email: `${ma}@test.local`.toLowerCase(),
    password: 'chi-dung-trong-test',
    role: 'NCV',
    isActive: true,
    departmentId,
  })
  await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  const token = await User.accessTokens.create(user)
  return { user, token: token.value!.release() }
}

async function dungCanh() {
  const donVi = await Department.query().firstOrFail()
  const gv = await taoUser(['cfp.view', 'project.create'], donVi.id)
  const truong = await taoUser(['project.assign_reviewer'], donVi.id)
  const cap = await ProjectProcessType.firstOrCreate(
    { code: 'QT-I' },
    { name: 'Đề tài cấp Trường', displayOrder: 1, status: 'ACTIVE' }
  )
  const cfp: CallForProposal = await CallForProposalService.create(gv.user.id, {
    title: '[TC-M3] Nhiem vu da chot',
    periodKind: 'ACADEMIC',
    periodLabel: '2026-2027',
    deadlineAt: DateTime.now().plus({ days: 30 }).toISODate()!,
    projectProcessTypeIds: [Number(cap.id)],
  })
  const nv = await ProjectProposal.create({
    code: `N${process.hrtime.bigint()}`,
    title: '[TC-M3] Nhiem vu',
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId: gv.user.id,
    ownerName: gv.user.fullName,
    ownerUnit: 'Khoa CNTT',
    objectives: 'Mục tiêu',
    summary: 'Tóm tắt',
    expectedResults: 'Sản phẩm',
    requestedBudgetTotal: 150000000,
    projectProcessTypeId: Number(cap.id),
    status: 'HOP_LE',
  })
  const kq = await CallForProposalService.ganNhiemVu(cfp, gv.user.id, [Number(nv.id)])
  if (!kq.ok) throw new Error(kq.message)
  await cfp.merge({ status: 'APPROVED' }).save()
  await CallForProposalService.publish(cfp, gv.user.id, {
    officialDocNo: '01/TB',
    officialDocDate: DateTime.now().toISODate()!,
  })
  return { gv, truong, cfpId: Number(cfp.id), nv }
}

test.group('M3 — nhiệm vụ đã chốt không nhận thêm đơn', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  for (const [trangThai, loi] of [
    ['DA_GIAO', 'Nhiệm vụ đã được phân công.'],
    ['DM_DONG_DANG_KY', 'Nhiệm vụ đã đóng đăng ký.'],
  ] as const) {
    test(`${trangThai}: chặn lưu đơn và đơn vị xác nhận`, async ({ client, assert }) => {
      const { gv, truong, cfpId, nv } = await dungCanh()
      const luu = () =>
        client
          .post('/api/proposal-registrations')
          .bearerToken(gv.token)
          .json({
            callForProposalId: cfpId,
            projectProposalId: Number(nv.id),
            proposedBudget: 150000000,
            durationMonths: 12,
          })

      // Chưa chốt thì vẫn lưu được
      const truoc = await luu()
      assert.isTrue(truoc.body().success, truoc.text())

      const don = await ProposalRegistration.findByOrFail('project_proposal_id', nv.id)
      await don.merge({ status: 'CHO_DON_VI' }).save()
      await nv.merge({ catalogRegistrationStatus: trangThai }).save()

      const xacNhan = await client
        .post(`/api/proposal-registrations/${don.id}/confirm`)
        .bearerToken(truong.token)
        .json({})
      assert.equal(xacNhan.body().message, loi)
      await don.refresh()
      assert.equal(don.status, 'CHO_DON_VI')

      await don.delete()
      const sau = await luu()
      assert.equal(sau.body().message, loi)
      assert.isNull(await ProposalRegistration.findBy('project_proposal_id', nv.id))

      const ds = await client
        .get(`/api/call-for-proposals/${cfpId}/proposals`)
        .bearerToken(gv.token)
      assert.equal(ds.body().data[0].catalogRegistrationStatus, trangThai)
    })
  }
})
