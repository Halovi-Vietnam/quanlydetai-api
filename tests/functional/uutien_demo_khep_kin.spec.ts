import fs from 'node:fs/promises'
import path from 'node:path'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import CallForProposal from '#models/call_for_proposal'
import Idea from '#models/idea'
import Notification from '#models/notification'
import Permission from '#models/permission'
import ProjectFinalSheet from '#models/project_final_sheet'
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
import { resolveGeneratedContractDir } from '#utils/docx_merge_helper'
import { findAttachmentFilePath } from '#utils/upload_storage_helper'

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
    const chuNhiem = await taoUser(
      'project.view',
      'project.create',
      'project.update',
      'project.outline_manage'
    )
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

  test('Mời hội đồng cuối kỳ: thông báo ghi giờ họp theo giờ Việt Nam', async ({
    client,
    assert,
  }) => {
    const { user: chuNhiem } = await taoUser()
    const phong = await taoUser('project.contract_manage')
    const outline = await ProjectOutlineService.createFromProposal(
      await taoDeXuat(chuNhiem.id),
      chuNhiem.id
    )
    outline.executionStatus = 'DGCK_HOP_HD'
    await outline.save()
    const members = []
    for (const role of ['CHU_TICH', 'THU_KY', 'PHAN_BIEN', 'PHAN_BIEN']) {
      members.push({ userId: (await taoUser()).user.id, role })
    }
    // 18:30 UTC là 01:30 hôm sau ở Việt Nam: sai múi giờ thì lệch cả ngày
    const r = await client
      .put(`/api/module56/final/${outline.id}/council`)
      .bearerToken(phong.token)
      .json({ meetingAt: '2027-01-12T18:30:00.000Z', location: 'A1', members })
    r.assertStatus(200)
    const tin = await Notification.query().where('user_id', members[0].userId).firstOrFail()
    assert.include(tin.message, '01:30 13/01/2027')
  })

  test('Lập hội đồng khi chờ PKH: lưu được mới duyệt hồ sơ', async ({ client, assert }) => {
    const { user: chuNhiem } = await taoUser()
    const phong = await taoUser('project.contract_manage')
    const outline = await ProjectOutlineService.createFromProposal(
      await taoDeXuat(chuNhiem.id),
      chuNhiem.id
    )
    outline.executionStatus = 'DGCK_CHO_PKH'
    await outline.save()
    const members: { userId: number; role: string }[] = []
    for (const role of ['CHU_TICH', 'THU_KY', 'PHAN_BIEN', 'PHAN_BIEN']) {
      members.push({ userId: (await taoUser()).user.id, role })
    }
    const lap = (ds: typeof members) =>
      client
        .put(`/api/module56/final/${outline.id}/council`)
        .bearerToken(phong.token)
        .json({ meetingAt: '2027-01-12T02:00:00.000Z', location: 'A1', members: ds })
    assert.notEqual((await lap(members.slice(0, 2))).status(), 200)
    await outline.refresh()
    assert.equal(outline.executionStatus, 'DGCK_CHO_PKH')
    ;(await lap(members)).assertStatus(200)
    await outline.refresh()
    assert.equal(outline.executionStatus, 'DGCK_HOP_HD')
  })

  test('Biên bản cuối kỳ: kết luận khác kết quả phiếu phải có lý do', async ({ client, assert }) => {
    const { user: chuNhiem } = await taoUser()
    const phong = await taoUser('project.contract_manage')
    const lap = async (phieu: string[]) => {
      const outline = await ProjectOutlineService.createFromProposal(
        await taoDeXuat(chuNhiem.id),
        chuNhiem.id
      )
      outline.executionStatus = 'DGCK_HOP_HD'
      await outline.save()
      const members: { userId: number; role: string }[] = []
      for (const role of ['CHU_TICH', 'THU_KY', 'PHAN_BIEN', 'PHAN_BIEN']) {
        members.push({ userId: (await taoUser()).user.id, role })
      }
      const url = `/api/module56/final/${outline.id}`
      const hd = await client
        .put(`${url}/council`)
        .bearerToken(phong.token)
        .json({ meetingAt: '2027-01-12T02:00:00.000Z', location: 'A1', members })
      hd.assertStatus(200)
      for (const [i, reportComment] of phieu.entries()) {
        await ProjectFinalSheet.create({
          projectOutlineId: outline.id,
          userId: members[i].userId,
          productRows: [],
          reportComment,
          submittedAt: DateTime.now(),
        })
      }
      return async (classification: string, voteDiffReason?: string) => {
        const r = await client.post(`${url}/minutes`).bearerToken(phong.token).json({
          presentUserIds: members.map((m) => m.userId),
          discussion: 'Nhận xét chung',
          classification,
          voteDiffReason,
        })
        const word = r.body().data?.minutesFileUrl
        if (word) await fs.unlink(path.join(await resolveGeneratedContractDir(), path.basename(word)))
        return r
      }
    }

    const deuDat = await lap(Array(4).fill('DAT_YEU_CAU'))
    const thieu = await deuDat('CAN_BO_SUNG', '  ')
    thieu.assertStatus(422)
    assert.include(thieu.body().message, 'Cần nhập lý do')
    const co = await deuDat('CAN_BO_SUNG', 'Hồ sơ thiếu thủ tục')
    co.assertStatus(200)
    assert.equal(co.body().data.minutes.voteDiffReason, 'Hồ sơ thiếu thủ tục')

    // Trùng kết quả phiếu, hoặc phiếu ngang nhau, thì không cần lý do
    ;(await (await lap(Array(4).fill('DAT_YEU_CAU')))('DAT_YEU_CAU')).assertStatus(200)
    const ngang = await lap(['DAT_YEU_CAU', 'DAT_YEU_CAU', 'CAN_BO_SUNG', 'CAN_BO_SUNG'])
    ;(await ngang('CAN_BO_SUNG')).assertStatus(200)
  })

  test('Tài khoản không có hồ sơ khoa học vẫn tải được chứng từ', async ({ client, assert }) => {
    const phong = await taoUser('procurement.supply')
    const tai = (url: string) =>
      client
        .post(url)
        .bearerToken(phong.token)
        .file('file', Buffer.from('%PDF-1.4\n%%EOF'), {
          filename: 'hoa-don.pdf',
          contentType: 'application/pdf',
        })
    const r = await tai('/api/uploads')
    r.assertStatus(201)
    const xem = await client.get(r.body().data.url).bearerToken(phong.token)
    xem.assertStatus(200)
    const tep = await findAttachmentFilePath(path.basename(r.body().data.url))
    assert.isNotNull(tep)
    await fs.unlink(tep!)
    ;(await tai('/api/profile/me/attachments')).assertStatus(404)
  })

  test('Trang công khai không lộ ID nội bộ trước tên thành viên', async ({ client, assert }) => {
    const { user } = await taoUser()
    const o = await ProjectOutlineService.createFromProposal(await taoDeXuat(user.id), user.id)
    await o.merge({ status: 'SAN_SANG_THUC_HIEN' }).save()
    await ProjectOutlineMember.create({
      projectOutlineId: o.id,
      fullName: '1552 · Tiến sĩ · Nguyễn Văn An',
      memberOrder: 2,
      role: 'MEMBER',
    })
    const r = await client.get(`/api/public/projects/${o.id}`)
    r.assertStatus(200)
    const ten = r.body().data.members.map((m: { fullName: string }) => m.fullName)
    assert.include(ten, 'Tiến sĩ · Nguyễn Văn An')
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
