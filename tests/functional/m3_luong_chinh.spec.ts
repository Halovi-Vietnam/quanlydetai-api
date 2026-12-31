import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime, Settings } from 'luxon'
import ContractTemplate from '#models/contract_template'
import Department from '#models/department'
import Permission from '#models/permission'
import ProjectProcessType from '#models/project_process_type'
import ProjectProposal from '#models/project_proposal'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import ScientificProfile from '#models/scientific_profile'
import SubmissionPeriod from '#models/submission_period'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'

/** Luồng chính Module 3 qua API: gửi đề xuất tới khi thuyết minh kế thừa đúng đơn vị. */
type VaiTro = 'gv' | 'khoa' | 'pkh' | 'bgh'

const QUYEN: Record<VaiTro, string[]> = {
  gv: [
    ...['project.view', 'project.create', 'project.update', 'project.submit'],
    ...['project.outline_manage', 'cfp.view'],
  ],
  khoa: ['project.view', 'project.assign_reviewer'],
  pkh: [
    ...['project.view', 'project.review', 'project.selection_manage'],
    ...['cfp.view', 'cfp.create', 'cfp.update', 'cfp.submit', 'cfp.publish'],
  ],
  bgh: ['project.view', 'project.approve', 'cfp.view', 'cfp.approve'],
}

const dungLuc = (iso: string) => {
  const ms = DateTime.fromISO(iso).toMillis()
  Settings.now = () => ms
}

async function taoDuLieu() {
  const ma = `L${Date.now()}`
  const taoKhoa = (hau: string) =>
    Department.create({
      code: `${ma}${hau}`,
      name: `Khoa ${hau} ${ma}`,
      type: 'FACULTY',
      status: 'ACTIVE',
    })
  const khoa = await taoKhoa('A')
  const khoaMoi = await taoKhoa('B')
  const users = {} as Record<VaiTro, User>
  const tokens = {} as Record<VaiTro, string>
  for (const vaiTro of Object.keys(QUYEN) as VaiTro[]) {
    const role = await Role.create({ code: `${ma}_${vaiTro}`, name: vaiTro, status: 'ACTIVE' })
    for (const code of QUYEN[vaiTro]) {
      const [module, action] = code.split('.')
      const quyen = await Permission.firstOrCreate(
        { code },
        { name: code, module, action, status: 'ACTIVE' }
      )
      await RolePermission.create({ roleId: role.id, permissionId: quyen.id })
    }
    const user = await User.create({
      fullName: `Test ${vaiTro}`,
      email: `${ma}.${vaiTro}@test.local`.toLowerCase(),
      password: 'chi-dung-trong-test',
      role: 'NCV',
      isActive: true,
      departmentId: khoa.id,
    })
    await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
    const token = await User.accessTokens.create(user)
    users[vaiTro] = user
    tokens[vaiTro] = token.value!.release()
  }
  const hoSo = await ScientificProfile.create({
    userId: users.gv.id,
    fullName: users.gv.fullName,
    workEmail: users.gv.email,
    organization: 'Trường Đại học Kiểm thử',
    departmentId: khoa.id,
    status: 'VERIFIED',
  })
  const cap = await ProjectProcessType.firstOrCreate(
    { code: 'QT-I' },
    { name: 'Đề tài cấp Trường', displayOrder: 1, status: 'ACTIVE' }
  )
  await SubmissionPeriod.query().where('status', 'OPEN').update({ status: 'CLOSED' })
  await ContractTemplate.create({
    code: ma,
    name: 'Mau thong bao test',
    templateType: 'THONG_BAO',
    formCode: 'TB',
    fileName: 'test.docx',
    storedFileName: 'test.docx',
    fileUrl: '/test.docx',
    detectedVariables: [],
    mergeConfig: {
      ky_hieu: '',
      noi_nhan: '',
      tham_quyen_ky: '',
      ho_ten_nguoi_ky: '',
      so_moi_nhat: 0,
    },
    isDefault: true,
    status: 'ACTIVE',
    version: 1,
  })
  const deXuat = await ProjectProposal.create({
    code: `${ma}-DX`,
    title: `[TC-M3] De tai ${ma}`,
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId: users.gv.id,
    ownerName: users.gv.fullName,
    ownerEmail: users.gv.email,
    ownerUnit: khoa.name,
    objectives: 'Mục tiêu',
    summary: 'Tóm tắt',
    expectedResults: 'Sản phẩm',
    requestedBudgetTotal: 150000000,
    attachmentUrl: '/storage/profile-attachments/test.pdf',
    projectProcessTypeId: cap.id,
    status: 'DRAFT',
  })
  return { users, tokens, hoSo, khoa, khoaMoi, deXuat, capId: Number(cap.id) }
}

test.group('Module 3 — luồng chính liên tục', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(() => {
    const now = Settings.now
    dungLuc('2026-12-29T10:00:00+07:00')
    return () => {
      Settings.now = now
    }
  })

  test('đề xuất → BGH duyệt → thông báo → đăng ký → phân công → thuyết minh', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const goi = async (
      vaiTro: VaiTro,
      method: 'get' | 'post' | 'put',
      path: string,
      body: Record<string, unknown> = {},
      http = 200
    ) => {
      const req = (client as ApiClient)[method](`/api${path}`).bearerToken(d.tokens[vaiTro])
      const res = method === 'get' ? await req.qs(body) : await req.json(body)
      if (res.status() !== http) {
        throw new Error(`${vaiTro} ${method} ${path}: ${res.status()} ${res.text()}`)
      }
      return res.body().data
    }
    const dx = `/project-proposals/${d.deXuat.id}`

    // Đề xuất: Khoa duyệt xong thì PKH thẩm tra, BGH không làm thay
    await goi('gv', 'post', `${dx}/submit`)
    const sauKhoa = await goi('khoa', 'post', `${dx}/unit-review`, {
      unitApproved: true,
      unitComment: 'Đồng ý',
    })
    assert.equal(sauKhoa.status, 'CHO_PKH')
    await goi('bgh', 'post', `${dx}/mark-valid`, {}, 403)
    const duyet = await goi('pkh', 'post', `${dx}/mark-valid`)
    assert.equal(duyet.status, 'HOP_LE')

    // Thông báo: gắn khi Nháp, hạn giữ nguyên ngày nhập tới khi phát hành
    const taoThongBao = (title: string) =>
      goi(
        'pkh',
        'post',
        '/call-for-proposals',
        {
          title,
          periodKind: 'ACADEMIC',
          periodLabel: '2026-2027',
          deadlineAt: '2027-01-13',
          projectProcessTypeIds: [d.capId],
        },
        201
      )
    const tb = await taoThongBao('[TC-M3] Thong bao A')
    const duong = `/call-for-proposals/${tb.id}`
    const chon = { proposalIds: [Number(d.deXuat.id)] }
    await goi('pkh', 'post', `${duong}/proposals`, chon)
    await goi('pkh', 'post', `${duong}/submit`)
    await goi('bgh', 'post', `${duong}/approve`)
    const phat = await goi('pkh', 'post', `${duong}/publish`, {
      officialDocNo: '01/TB',
      officialDocDate: '2026-12-29',
    })
    assert.equal(phat.deadlineAt, '2027-01-13T23:59:59.999+07:00')

    // Thông báo Nháp khác không lấy được nhiệm vụ đã phát hành
    const khac = await taoThongBao('[TC-M3] Thong bao B')
    await goi('pkh', 'post', `/call-for-proposals/${khac.id}/proposals`, chon, 422)

    // GV đọc tin đúng ngày, đúng nhiệm vụ, rồi đăng ký sát hạn
    const tin = await goi('gv', 'get', `/call-for-proposals/published/${tb.id}`)
    assert.equal(tin.submissionPeriod.deadlineAt.slice(0, 10), '2027-01-13')
    const nhiemVu = await goi('gv', 'get', `${duong}/proposals`)
    assert.deepEqual(
      nhiemVu.map((x: { code: string }) => x.code),
      [d.deXuat.code]
    )
    const don = {
      callForProposalId: tb.id,
      projectProposalId: Number(d.deXuat.id),
      proposedBudget: 150000000,
      durationMonths: 12,
      gui: true,
      members: [
        {
          full_name: d.users.gv.fullName,
          member_order: 1,
          role: 'PRINCIPAL',
          affiliation_units: [d.khoa.name],
          affiliation_type: 'UDN_ONLY',
          is_multi_affiliation_outside_udn: false,
        },
      ],
    }
    dungLuc('2027-01-14T00:00:00+07:00')
    await goi('gv', 'post', '/proposal-registrations', don, 422)
    dungLuc('2027-01-13T23:59:00+07:00')
    const hoSo = await goi('gv', 'post', '/proposal-registrations', don)
    const donId = Number(hoSo.id ?? hoSo.hoSo?.id)

    // GV chuyển đơn vị sau khi đề xuất: thuyết minh vẫn theo đơn vị đề xuất
    await d.hoSo.merge({ departmentId: d.khoaMoi.id }).save()

    await goi('khoa', 'post', `/proposal-registrations/${donId}/confirm`)
    const xet = `/proposal-registrations/pkh-tasks/${d.deXuat.id}`
    await goi('pkh', 'post', `${xet}/accept`, { registrationId: donId, reason: 'Phù hợp' })
    const phanCong = await goi('pkh', 'post', `${xet}/assign`)
    const outlineId = Number(phanCong.outlineId)

    const docTm = () => goi('gv', 'get', `/project-outlines/${outlineId}`)
    const dungDonVi = (tm: any, buoc: string) => {
      assert.equal(tm.title, d.deXuat.title, buoc)
      assert.equal(tm.principalInfo.fullName, d.users.gv.fullName, buoc)
      assert.equal(tm.principalInfo.email, d.users.gv.email, buoc)
      assert.equal(tm.principalInfo.organization, d.khoa.name, buoc)
      assert.equal(tm.hostOrganization.name, d.khoa.name, buoc)
    }
    const tm = await docTm()
    dungDonVi(tm, 'mới sinh')
    await goi('gv', 'put', `/project-outlines/${outlineId}`, {
      title: tm.title,
      principalInfo: tm.principalInfo,
      hostUnit: tm.hostUnit,
      hostOrganization: tm.hostOrganization,
      members: tm.members,
    })
    dungDonVi(await docTm(), 'lưu nháp rồi mở lại')
  })
})
