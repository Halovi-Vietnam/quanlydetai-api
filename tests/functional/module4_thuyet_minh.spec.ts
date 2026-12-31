import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import ProjectOutlineFinalApprovalService from '#services/project_outline_final_approval_service'
import User from '#models/user'
import Role from '#models/role'
import Permission from '#models/permission'
import RolePermission from '#models/role_permission'
import UserRoleAssignment from '#models/user_role_assignment'
import ProjectProposal from '#models/project_proposal'
import ProjectOutline from '#models/project_outline'
import Idea from '#models/idea'
import ProjectOutlineDefenseSession from '#models/project_outline_defense_session'
import ProjectOutlineDefenseMember from '#models/project_outline_defense_member'
import ProjectOutlineDefenseSessionOutline from '#models/project_outline_defense_session_outline'
import ProjectOutlineDefenseScoreSheet from '#models/project_outline_defense_score_sheet'
import ProjectOutlineDefenseMinutesItem from '#models/project_outline_defense_minutes_item'
import ProjectContractService from '#services/project_contract_service'
import ProjectOutlineMinutesService from '#services/project_outline_minutes_service'
import { VN_ZONE, endOfVnDay } from '#utils/vn_day'
import PhanQuyenSeeder from '#database/seeders/28_module5_role_permissions_seeder'
import db from '@adonisjs/lucid/services/db'
import PermissionService from '#services/permission_service'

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

test.group('Module 4 — thẩm định thuyết minh', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('M4-PH-07: chỉ TC-HC phát hành quyết định', async ({ client }) => {
    const url = '/api/project-outline-defenses/999999/publish'
    const pkh = await taoUser(['project.defense_manage', 'project.review'])
    ;(await client.post(url).bearerToken(pkh.token)).assertStatus(403)
    const khtc = await taoUser(['project.budget_confirm'])
    ;(await client.post(url).bearerToken(khtc.token)).assertStatus(403)
    const tchc = await taoUser(['project.contract_publish'])
    ;(await client.post(url).bearerToken(tchc.token)).assertStatus(404)
  })

  test('M4-PQ-03: seeder gỡ quyền tổ chức khỏi Hội đồng, giữ cho PKH', async ({ assert }) => {
    const codes = ['project.defense_manage', 'project.selection_manage']
    const hd = await taoUser([...codes, 'project.blind_review_score'], 'HD')
    const pkh = await taoUser(codes, 'RESEARCH_OFFICE')
    await new PhanQuyenSeeder(db.connection()).run()
    const quyenHd = await PermissionService.getUserPermissions(hd.user.id)
    assert.include(quyenHd, 'project.blind_review_score')
    for (const code of codes) {
      assert.notInclude(quyenHd, code)
      assert.include(await PermissionService.getUserPermissions(pkh.user.id), code)
    }
  })

  test('M4-PQ-05: PKH không phê duyệt thuyết minh thay BGH', async ({ assert }) => {
    const pkh = await taoUser(['project.review', 'project.selection_approve', 'project.approve'])
    const bgh = await taoUser(['project.outline_approve'])
    assert.isFalse(await ProjectOutlineFinalApprovalService.canBgh(pkh.user.id))
    assert.isTrue(await ProjectOutlineFinalApprovalService.canBgh(bgh.user.id))
  })

  test('Ma trận STT 18: chỉ BGH ký quyết định thành lập hội đồng thẩm định', async ({ client }) => {
    const url = '/api/project-outline-defenses/999999/bgh-sign'
    const pkh = await taoUser([
      'project.defense_manage',
      'project.review',
      'project.selection_approve',
      'project.approve',
    ])
    ;(await client.post(url).bearerToken(pkh.token)).assertStatus(403)
    const tchc = await taoUser(['project.contract_publish'])
    ;(await client.post(url).bearerToken(tchc.token)).assertStatus(403)
    const bgh = await taoUser(['project.outline_approve'])
    ;(await client.post(url).bearerToken(bgh.token)).assertStatus(404)
  })

  test('endOfVnDay hiểu ISO có giờ theo ngày Việt Nam', ({ assert }) => {
    // 06:30 ngày 13/01 giờ Việt Nam
    assert.equal(endOfVnDay('2027-01-12T23:30:00.000Z').toUTC().toISO(), '2027-01-13T16:59:59.999Z')
    assert.equal(endOfVnDay('2027-01-13').toUTC().toISO(), '2027-01-13T16:59:59.999Z')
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

  test('M4-INT-06: hợp đồng lấy đơn vị chủ trì của thuyết minh', ({ assert }) => {
    const outline = new ProjectOutline()
    outline.hostOrganization = { name: 'Khoa Toán - Tin' } as any
    outline.principalInfo = { fullName: 'GV', organization: 'Trường Đại học Bách khoa' } as any
    assert.equal(ProjectContractService.readDraftForm(outline, null).donVi, 'Khoa Toán - Tin')
  })

  test('M4-HT-05 đến M4-HT-08: bản hoàn thiện đi Phòng KH, Thư ký, Chủ tịch', async ({
    client,
    assert,
  }) => {
    const pkh = await taoUser(['project.review'])
    const chuNhiem = await taoUser()
    const thuKy = await taoUser()
    const chuTich = await taoUser()
    const uyVien = await taoUser()
    const dung = async () => {
      const p = await taoDeXuat(chuNhiem.user, 'DUOC_CHON')
      const outline = await ProjectOutline.create({
        projectProposalId: p.id,
        code: `TM-ST-${++seq}`,
        title: 'TM',
        ownerId: chuNhiem.user.id,
        ownerName: chuNhiem.user.fullName,
        status: 'CHO_PKH_DUYET_TM',
        revisionGateStatus: 'CHO_PKH',
      } as any)
      const session = await ProjectOutlineDefenseSession.create({
        projectOutlineId: outline.id,
        status: 'FINALIZED',
        meetingMode: 'OFFLINE',
        meetingAt: DateTime.now().minus({ days: 1 }),
        createdBy: pkh.user.id,
      } as any)
      const thanhVien = [
        { user: thuKy.user, vaiTro: 'THU_KY' },
        { user: chuTich.user, vaiTro: 'CHU_TICH' },
        { user: uyVien.user, vaiTro: 'UY_VIEN' },
      ]
      for (const { user, vaiTro } of thanhVien) {
        await ProjectOutlineDefenseMember.create({
          sessionId: session.id,
          userId: user.id,
          memberName: user.fullName,
          roleInCouncil: vaiTro,
        } as any)
      }
      outline.activeDefenseSessionId = session.id
      await outline.save()
      return outline
    }
    const goi = async (outline: ProjectOutline, token: string, duong: string, body: object) => {
      const res = await client
        .post(`/api/project-outlines/${outline.id}/${duong}`)
        .bearerToken(token)
        .json(body)
      await outline.refresh()
      return res.status()
    }
    const dongY = { accept: true }

    const traLai = await dung()
    const lyDo = { accept: false, reason: 'Bổ sung lại mục tiêu' }
    assert.equal(await goi(traLai, pkh.token, 'revision-pkh', lyDo), 200)
    assert.equal(traLai.status, 'CHINH_SUA_TM')

    const tuanTu = await dung()
    assert.equal(await goi(tuanTu, pkh.token, 'revision-pkh', dongY), 200)
    for (const nguoiKhac of [uyVien, chuNhiem, pkh]) {
      assert.equal(await goi(tuanTu, nguoiKhac.token, 'revision-council', dongY), 422)
    }
    assert.equal(await goi(tuanTu, thuKy.token, 'revision-council', dongY), 200)
    assert.equal(tuanTu.status, 'CHO_HD_XAC_NHAN_TM')
    assert.equal(tuanTu.revisionGateStatus, 'CHO_CHU_TICH')
    assert.equal(await goi(tuanTu, chuTich.token, 'revision-council', dongY), 200)
    assert.equal(tuanTu.status, 'CHO_BGH_DUYET_TM')

    // Chủ tịch được duyệt thay khi còn chờ Thư ký
    const nhayCap = await dung()
    assert.equal(await goi(nhayCap, pkh.token, 'revision-pkh', dongY), 200)
    assert.equal(await goi(nhayCap, chuTich.token, 'revision-council', dongY), 200)
    assert.equal(nhayCap.status, 'CHO_BGH_DUYET_TM')
  })

  test('E2E-06 bước 5: phản biện không xem điểm người khác trước khi chốt biên bản', async ({
    client,
    assert,
  }) => {
    const chuNhiem = await taoUser()
    const p = await taoDeXuat(chuNhiem.user, 'DUOC_CHON')
    const outline = await ProjectOutline.create({
      projectProposalId: p.id,
      code: `TM-ST-${++seq}`,
      title: 'TM',
      ownerId: chuNhiem.user.id,
      ownerName: chuNhiem.user.fullName,
      status: 'BAOVE_PENDING',
    } as any)
    const session = await ProjectOutlineDefenseSession.create({
      projectOutlineId: outline.id,
      status: 'PUBLISHED',
      meetingMode: 'OFFLINE',
      meetingAt: DateTime.now().minus({ days: 1 }),
      createdBy: chuNhiem.user.id,
      // Biên bản cũ còn lại sau khi mở khóa
      minutesHtml: '<p>87</p>',
      minutesFileUrl: '/uploads/defense-minutes/cu.html',
    } as any)
    await ProjectOutlineDefenseSessionOutline.create({
      sessionId: session.id,
      projectOutlineId: outline.id,
      sortOrder: 0,
    } as any)
    outline.activeDefenseSessionId = session.id
    await outline.save()

    const themThanhVien = async (vaiTro: string, diem: number | null) => {
      const nguoi = await taoUser()
      const tv = await ProjectOutlineDefenseMember.create({
        sessionId: session.id,
        userId: nguoi.user.id,
        memberName: nguoi.user.fullName,
        roleInCouncil: vaiTro,
      } as any)
      await ProjectOutlineDefenseScoreSheet.create({
        sessionId: session.id,
        memberId: tv.id,
        projectOutlineId: outline.id,
        status: diem === null ? 'DRAFT' : 'SUBMITTED',
        scoresJson: [{ code: 'A', name: 'A', maxScore: 100, score: diem }],
        totalScore: diem,
        conclusion: diem === null ? null : 'DE_XUAT',
        generalComment: diem === null ? null : 'Nhận xét kín',
      } as any)
      return { ...nguoi, memberId: Number(tv.id) }
    }
    const chuTich = await themThanhVien('CHU_TICH', 81)
    const thuKy = await themThanhVien('THU_KY', 82)
    const phanBien1 = await themThanhVien('PHAN_BIEN_1', 83)
    const phanBien2 = await themThanhVien('PHAN_BIEN_2', null)
    const uyVien = await themThanhVien('UY_VIEN', 84)
    await ProjectOutlineDefenseMinutesItem.create({
      sessionId: session.id,
      projectOutlineId: outline.id,
      averageScore: 82.5,
      validSheetCount: 4,
      invalidSheetCount: 1,
    } as any)

    const lay = async (duong: string, token: string) => {
      const res = await client.get(`/api/${duong}`).bearerToken(token)
      res.assertStatus(200)
      return res.body().data
    }
    /** Mọi điểm người xem nhận được ở hai API của phiên, theo memberId */
    const xem = async (token: string) => {
      const phien = await lay(`project-outline-defenses/${session.id}`, token)
      const bb = await lay(`project-outline-defenses/${session.id}/minutes`, token)
      const khoi = bb.outlines[0]
      const coDiem = (rows: any[]) =>
        rows
          .filter((r) => r.totalScore !== null)
          .map((r) => Number(r.memberId))
          .sort((a, b) => a - b)
      return {
        phien,
        bb,
        phieu: coDiem(phien.scoreSheets),
        bienBan: coDiem(khoi.scoreSummary.memberScores),
        trungBinh: [khoi.scoreSummary.averageScore, khoi.minutesItem.averageScore],
      }
    }
    const tatCa = [chuTich, thuKy, phanBien1, uyVien].map((x) => x.memberId).sort((a, b) => a - b)

    for (const nguoi of [phanBien1, phanBien2, uyVien]) {
      const cuaMinh = nguoi === phanBien2 ? [] : [nguoi.memberId]
      const kq = await xem(nguoi.token)
      assert.deepEqual(kq.phieu, cuaMinh)
      assert.deepEqual(kq.bienBan, cuaMinh)
      assert.deepEqual(kq.trungBinh, [null, null])
      assert.isNull(kq.phien.minutesHtml)
      assert.isNull(kq.phien.minutesFileUrl)
      assert.isNull(kq.bb.minutesFileUrl)
      const phieuKhac = kq.phien.scoreSheets.filter(
        (s: any) => Number(s.memberId) !== nguoi.memberId
      )
      assert.isTrue(
        phieuKhac.every((s: any) => !s.scores.length && !s.generalComment && !s.conclusion)
      )
      // Vẫn thấy tiến độ nộp
      assert.equal(kq.phien.scoreProgress.submitted, 4)
      const nguCanh = await lay(`project-outlines/${outline.id}/revision-context`, nguoi.token)
      assert.isNull(nguCanh.finalScore)
      assert.isNull(nguCanh.minutesFileUrl)
    }

    const pkh = await taoUser(['project.defense_manage'])
    const bgh = await taoUser(['project.outline_approve'])
    const quanTri = await taoUser(['system_config.update'])
    for (const nguoi of [thuKy, chuTich, pkh, bgh, quanTri]) {
      const kq = await xem(nguoi.token)
      assert.deepEqual(kq.phieu, tatCa)
      assert.deepEqual(kq.bienBan, tatCa)
      assert.deepEqual(kq.trungBinh, [82.5, 82.5])
    }

    // TC-HC phát hành quyết định, không chấm và không lập biên bản
    const tchc = await taoUser(['project.contract_publish'])
    const ds = await lay('project-outline-defenses', tchc.token)
    const dong = ds.find((s: any) => Number(s.id) === Number(session.id))
    assert.isTrue(dong.scoreSheets.every((s: any) => s.totalScore === null))

    session.status = 'FINALIZED'
    await session.save()
    const sauChot = await xem(phanBien2.token)
    assert.deepEqual(sauChot.phieu, tatCa)
    assert.deepEqual(sauChot.trungBinh, [82.5, 82.5])
    const nguCanh = await lay(`project-outlines/${outline.id}/revision-context`, phanBien2.token)
    assert.equal(nguCanh.finalScore, 82.5)
  })

  test('Tác giả xem được lý do ý tưởng bị từ chối, người khác không thấy ý tưởng đó', async ({
    client,
    assert,
  }) => {
    const tacGia = await taoUser()
    const nguoiKhac = await taoUser()
    const idea = await Idea.create({
      code: `YT-ST-${++seq}`,
      title: 'Ý tưởng',
      summary: 'Tóm tắt',
      field: 'CNTT',
      suitableLevels: ['QT-I'],
      ownerId: tacGia.user.id,
      ownerName: tacGia.user.fullName,
      ownerUnit: 'Khoa Toán - Tin',
      status: 'REJECTED',
      priority: 'MEDIUM',
      rejectedStage: 'PHONG_KH_SO_LOAI',
      rejectedReason: 'Trùng đề tài đã có',
      rejectedAt: DateTime.now(),
    } as any)
    const cuaToi = async (token: string) => {
      const res = await client.get('/api/ideas/my').bearerToken(token)
      res.assertStatus(200)
      return res.body().data
    }
    const [dong] = await cuaToi(tacGia.token)
    assert.equal(dong.id, idea.id)
    assert.equal(dong.rejectedStage, 'PHONG_KH_SO_LOAI')
    assert.equal(dong.rejectedReason, 'Trùng đề tài đã có')
    assert.lengthOf(await cuaToi(nguoiKhac.token), 0)
  })
})
