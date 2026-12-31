import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import ProjectProposal from '#models/project_proposal'
import ProjectOutline from '#models/project_outline'
import ProjectFinalCase from '#models/project_final_case'
import ProjectOutlineMember from '#models/project_outline_member'
import ScientificProfile from '#models/scientific_profile'
import ProjectFinalService from '#services/project_final_service'

async function dung() {
  const ma = `TL${process.hrtime.bigint()}`
  const user = await User.create({
    fullName: 'Chủ nhiệm thử',
    email: `${ma}@test.local`.toLowerCase(),
    password: 'chi-dung-trong-test',
    role: 'NCV',
    isActive: true,
  })
  const hoSo = await ScientificProfile.create({
    userId: user.id,
    fullName: 'Chủ nhiệm thử',
    workEmail: user.email,
    organization: 'Trường',
    status: 'VERIFIED',
  })
  const deXuat = await ProjectProposal.create({
    code: ma,
    title: 'Đề xuất thử',
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId: user.id,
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
    ownerId: user.id,
    status: 'SAN_SANG_THUC_HIEN',
    executionStatus: 'DGCK_CHO_THANH_LY',
    module5Opened: true,
  })
  const hs = await ProjectFinalCase.create({
    projectOutlineId: tm.id,
    briefPagesOk: true,
    minutesLocked: true,
    remindedDay10: false,
    remindedDay13: false,
    varianceAck: false,
    liquidationStatus: 'TL_CHO_CNNV',
  })
  return { user, hoSo, tm, hs }
}

test.group('Module 6 — chủ nhiệm xác nhận thanh lý', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('ghi e-CV hỏng thì chưa hoàn thành, xác nhận lại được', async ({ assert, cleanup }) => {
    const { user, hoSo, tm, hs } = await dung()
    const service = ProjectFinalService as any
    const goc = service.writeProfiles
    cleanup(() => {
      service.writeProfiles = goc
    })
    service.writeProfiles = async () => {
      throw new Error('GHI_ECV_HONG')
    }
    await assert.rejects(() => ProjectFinalService.cnnvLiquidation(tm.id, user.id), 'GHI_ECV_HONG')
    await tm.refresh()
    await hs.refresh()
    assert.equal(tm.executionStatus, 'DGCK_CHO_THANH_LY')
    assert.equal(hs.liquidationStatus, 'TL_CHO_CNNV')

    service.writeProfiles = goc
    await ProjectFinalService.cnnvLiquidation(tm.id, user.id)
    await tm.refresh()
    await hoSo.refresh()
    assert.equal(tm.executionStatus, 'HOAN_THANH')
    assert.deepInclude(hoSo.completedResearchTasks![0], { outlineId: tm.id, role: 'Chủ nhiệm' })
  })

  test('vai trò thành viên trong e-CV khớp vai trò trên cổng công khai', async ({
    assert,
    client,
  }) => {
    const { user, tm } = await dung()
    const nhan = { SECRETARY: 'Thư ký', MEMBER: 'Thành viên' }
    const hoSoTheoVai: Record<string, ScientificProfile> = {}
    for (const [i, role] of (['SECRETARY', 'MEMBER'] as const).entries()) {
      const email = `${role}.${tm.code}@test.local`.toLowerCase()
      const thanhVien = await User.create({
        fullName: `Người ${role}`,
        email,
        password: 'chi-dung-trong-test',
        role: 'NCV',
        isActive: true,
      })
      const hoSo = await ScientificProfile.create({
        userId: thanhVien.id,
        fullName: `Người ${role}`,
        workEmail: email,
        organization: 'Trường',
        status: 'VERIFIED',
      })
      hoSoTheoVai[role] = hoSo
      await ProjectOutlineMember.create({
        projectOutlineId: tm.id,
        profileId: hoSo.id,
        fullName: hoSo.fullName,
        role,
        memberOrder: i + 1,
      })
    }
    await ProjectFinalService.cnnvLiquidation(tm.id, user.id)

    const res = await client.get(`/api/public/projects/${tm.id}`)
    res.assertStatus(200)
    for (const m of res.body().data.members) {
      const hoSo = hoSoTheoVai[m.role]
      await hoSo.refresh()
      assert.equal(hoSo.completedResearchTasks![0].role, nhan[m.role as keyof typeof nhan])
    }
    assert.lengthOf(res.body().data.members, 2)
  })
})
