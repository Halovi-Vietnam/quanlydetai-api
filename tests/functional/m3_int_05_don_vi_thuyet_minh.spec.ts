import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import testUtils from '@adonisjs/core/services/test_utils'
import CallForProposal from '#models/call_for_proposal'
import Department from '#models/department'
import Permission from '#models/permission'
import ProjectOutline from '#models/project_outline'
import ProjectOutlineMember from '#models/project_outline_member'
import ProjectProposal from '#models/project_proposal'
import ProposalRegistration from '#models/proposal_registration'
import ProposalRegistrationMember from '#models/proposal_registration_member'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import ScientificProfile from '#models/scientific_profile'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'
import AuditOutlineUnit from '../../commands/audit_outline_unit.js'
import { Kernel } from '@adonisjs/core/ace'
import app from '@adonisjs/core/services/app'
import OutlineUnitAuditService from '#services/outline_unit_audit_service'
import ProjectContractService from '#services/project_contract_service'

/**
 * M3-INT-05: thuyết minh kế thừa đơn vị của đề xuất M3.
 * Chạy từ bước Xác nhận phân công qua API. Dữ liệu rollback sau từng test.
 */
const TRUONG = 'Trường Đại học Kiểm thử'

type TuyChon = {
  /** Người đăng ký được chọn khác người đề xuất */
  nguoiKhac?: boolean
  /** Thành viên Chủ nhiệm trong đơn không gắn hồ sơ */
  thieuProfileId?: boolean
  /** Tài khoản không có hồ sơ khoa học */
  khongHoSo?: boolean
  /** Hồ sơ và tài khoản đã chuyển sang đơn vị khác sau khi đề xuất */
  doiDonVi?: boolean
}

async function taoDuLieu(tuyChon: TuyChon = {}) {
  const ma = `I${Date.now()}`
  const taoKhoa = (hau: string) =>
    Department.create({
      code: `${ma}${hau}`,
      name: `Khoa ${hau} ${ma}`,
      type: 'FACULTY',
      status: 'ACTIVE',
    })
  const khoaDeXuat = await taoKhoa('DX')
  const khoaKhac = await taoKhoa('KHAC')

  const taoNguoi = async (ten: string, khoa: Department, quyen: string[], coHoSo = true) => {
    const role = await Role.create({ code: `${ma}_${ten}`, name: ten, status: 'ACTIVE' })
    for (const code of quyen) {
      const [module, action] = code.split('.')
      const p = await Permission.firstOrCreate(
        { code },
        { name: code, module, action, status: 'ACTIVE' }
      )
      await RolePermission.create({ roleId: role.id, permissionId: p.id })
    }
    const user = await User.create({
      fullName: `Người ${ten} ${ma}`,
      email: `${ma}.${ten}@test.local`.toLowerCase(),
      password: 'chi-dung-trong-test',
      role: 'NCV',
      isActive: true,
      departmentId: khoa.id,
    })
    await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
    const hoSo = coHoSo
      ? await ScientificProfile.create({
          userId: user.id,
          fullName: user.fullName,
          workEmail: user.email,
          organization: TRUONG,
          departmentId: khoa.id,
          status: 'VERIFIED',
        })
      : null
    const token = await User.accessTokens.create(user)
    return { user, hoSo, token: token.value!.release() }
  }

  const quyenGv = ['project.view', 'project.create', 'project.update', 'project.submit', 'project.outline_manage']
  const gv = await taoNguoi(
    'gv',
    tuyChon.doiDonVi ? khoaKhac : khoaDeXuat,
    quyenGv,
    !tuyChon.khongHoSo
  )
  const gv2 = await taoNguoi('gv2', khoaKhac, quyenGv)
  const pkh = await taoNguoi('pkh', khoaKhac, ['project.view', 'project.review'])

  const deXuat = await ProjectProposal.create({
    code: `${ma}-DX`,
    title: `[TC-M3] De tai ${ma}`,
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId: gv.user.id,
    ownerName: gv.user.fullName,
    ownerEmail: gv.user.email,
    ownerUnit: khoaDeXuat.name,
    objectives: 'Mục tiêu',
    summary: 'Tóm tắt',
    expectedResults: 'Sản phẩm',
    requestedBudgetTotal: 150000000,
    status: 'HOP_LE',
  })
  const thongBao = await CallForProposal.create({
    title: `Thông báo ${ma}`,
    periodKind: 'YEAR',
    periodLabel: '2026',
    deadlineAt: DateTime.now().plus({ days: 5 }),
    levels: [],
    attachmentUrls: [],
    projectProcessTypeIds: [],
    status: 'PUBLISHED',
    createdBy: pkh.user.id,
  } as any)

  const chuNhiem = tuyChon.nguoiKhac ? gv2 : gv
  const don = await ProposalRegistration.create({
    code: `${ma}-DK`.slice(-20),
    projectProposalId: deXuat.id,
    callForProposalId: thongBao.id,
    ownerId: chuNhiem.user.id,
    ownerName: chuNhiem.user.fullName,
    ownerEmail: chuNhiem.user.email,
    // Hồ sơ đăng ký chụp đơn vị của tài khoản lúc đăng ký
    ownerUnit: tuyChon.nguoiKhac || tuyChon.doiDonVi ? khoaKhac.name : khoaDeXuat.name,
    proposedBudget: 150000000,
    durationMonths: 12,
    status: 'DKDT_DUOC_CHAP_THUAN',
  })
  await ProposalRegistrationMember.create({
    proposalRegistrationId: don.id,
    profileId: tuyChon.thieuProfileId ? null : (chuNhiem.hoSo?.id ?? null),
    fullName: chuNhiem.user.fullName,
    memberOrder: 1,
    role: 'PRINCIPAL',
    affiliationUnits: [],
    isMultiAffiliationOutsideUdn: false,
  })
  return { gv, gv2, pkh, chuNhiem, deXuat, khoaDeXuat, khoaKhac }
}

type DuLieu = Awaited<ReturnType<typeof taoDuLieu>>

const phanCong = (client: ApiClient, d: DuLieu) =>
  client
    .post(`/api/proposal-registrations/pkh-tasks/${d.deXuat.id}/assign`)
    .bearerToken(d.pkh.token)

async function sinhThuyetMinh(client: ApiClient, d: DuLieu): Promise<number> {
  const res = await phanCong(client, d)
  res.assertStatus(200)
  return Number(res.body().data.outlineId)
}

async function moForm(client: ApiClient, d: DuLieu, id: number, token = d.chuNhiem.token) {
  const res = await client.get(`/api/project-outlines/${id}`).bearerToken(token)
  res.assertStatus(200)
  return res.body().data
}

/** Gửi lại đúng những gì form nhận được, như nút Lưu nháp */
const luuNhap = (client: ApiClient, d: DuLieu, tm: any, sua: Record<string, unknown> = {}) =>
  client
    .put(`/api/project-outlines/${tm.id}`)
    .bearerToken(d.chuNhiem.token)
    .json({
      title: tm.title,
      principalInfo: tm.principalInfo,
      hostUnit: tm.hostUnit,
      hostOrganization: tm.hostOrganization,
      members: tm.members,
      ...sua,
    })

test.group('M3-INT-05 — thuyết minh kế thừa đơn vị đề xuất', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('TH1, 2, 6, 14: TM mới sinh có đúng đơn vị, tên nhiệm vụ, chủ nhiệm, email', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const tm = await moForm(client, d, await sinhThuyetMinh(client, d))
    assert.equal(tm.status, 'THUYETMINH_DRAFT')
    assert.equal(tm.title, d.deXuat.title)
    assert.equal(tm.principalInfo?.organization, d.khoaDeXuat.name)
    assert.equal(tm.hostOrganization.name, d.khoaDeXuat.name)
    assert.equal(tm.hostUnit, d.khoaDeXuat.name)
    assert.equal(tm.principalInfo.profileId, Number(d.gv.hoSo!.id))
    assert.equal(tm.principalInfo.fullName, d.gv.user.fullName)
    assert.equal(tm.principalInfo.email, d.gv.user.email)
  })

  test('TH3: đơn thiếu profileId thì nối hồ sơ theo tài khoản chủ nhiệm', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu({ thieuProfileId: true })
    const id = await sinhThuyetMinh(client, d)
    const tv = await ProjectOutlineMember.query()
      .where('project_outline_id', id)
      .where('role', 'PRINCIPAL')
      .firstOrFail()
    assert.equal(Number(tv.profileId), Number(d.gv.hoSo!.id))
    const tm = await moForm(client, d, id)
    assert.equal(tm.principalInfo?.profileId, Number(d.gv.hoSo!.id))
    assert.equal(tm.principalInfo.organization, d.khoaDeXuat.name)
  })

  test('TH3: tài khoản chưa có hồ sơ khoa học vẫn hiện tên, email, đơn vị đã chốt', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu({ khongHoSo: true })
    const tm = await moForm(client, d, await sinhThuyetMinh(client, d))
    assert.isNull(tm.principalInfo?.profileId)
    assert.equal(tm.principalInfo.fullName, d.gv.user.fullName)
    assert.equal(tm.principalInfo.email, d.gv.user.email)
    assert.equal(tm.principalInfo.organization, d.khoaDeXuat.name)
  })

  test('TH4: hồ sơ hiện tại sang đơn vị khác không ghi đè đơn vị đề xuất', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu({ doiDonVi: true })
    const tm = await moForm(client, d, await sinhThuyetMinh(client, d))
    assert.equal(tm.principalInfo?.organization, d.khoaDeXuat.name)
    assert.equal(tm.hostOrganization.name, d.khoaDeXuat.name)
    assert.equal(tm.ownerUnit, d.khoaDeXuat.name)
  })

  test('TH5, 12: chủ nhiệm khác người đề xuất thì dùng đơn vị của chính chủ nhiệm', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu({ nguoiKhac: true })
    const tm = await moForm(client, d, await sinhThuyetMinh(client, d))
    assert.equal(tm.principalInfo?.profileId, Number(d.gv2.hoSo!.id))
    assert.equal(tm.principalInfo.fullName, d.gv2.user.fullName)
    assert.equal(tm.principalInfo.email, d.gv2.user.email)
    assert.equal(tm.principalInfo.organization, d.khoaKhac.name)
    // NEED BA CONFIRMATION: tổ chức chủ trì giữ hành vi cũ, theo đơn vị người được giao
    assert.equal(tm.hostOrganization.name, d.khoaKhac.name)
  })

  test('TH12: PRINCIPAL là người khác chủ sở hữu thì không gán đơn vị của chủ sở hữu', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const id = await sinhThuyetMinh(client, d)
    const tv = await ProjectOutlineMember.query()
      .where('project_outline_id', id)
      .where('role', 'PRINCIPAL')
      .firstOrFail()
    await tv.merge({ profileId: d.gv2.hoSo!.id, fullName: d.gv2.user.fullName }).save()
    const khacHoSo = await moForm(client, d, id)
    assert.equal(khacHoSo.principalInfo?.organization, d.khoaKhac.name)

    // Chỉ có tên, không có định danh: không suy ra hồ sơ của ai
    await tv.merge({ profileId: null }).save()
    const khongDinhDanh = await moForm(client, d, id)
    assert.isNull(khongDinhDanh.principalInfo)
  })

  test('TH7: nháp đã lưu nhưng thiếu đơn vị thì hiện đơn vị đã chốt, chưa ghi DB', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const id = await sinhThuyetMinh(client, d)
    const o = await ProjectOutline.findOrFail(id)
    o.principalInfo = { profileId: Number(d.gv.hoSo!.id), fullName: d.gv.user.fullName }
    await o.save()
    const tm = await moForm(client, d, id)
    assert.equal(tm.principalInfo.organization, d.khoaDeXuat.name)
    await o.refresh()
    assert.notExists(o.principalInfo?.organization)
  })

  test('TH7: nháp thiếu đơn vị của người khác thì để trống, không mượn đơn vị', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const id = await sinhThuyetMinh(client, d)
    const o = await ProjectOutline.findOrFail(id)
    o.principalInfo = { profileId: Number(d.gv2.hoSo!.id), fullName: d.gv2.user.fullName }
    await o.save()
    const tm = await moForm(client, d, id)
    assert.notExists(tm.principalInfo.organization)
  })

  test('TH8, 9: lưu nháp rồi mở lại giữ dữ liệu đã sửa, kể cả khi hồ sơ đổi đơn vị', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const id = await sinhThuyetMinh(client, d)
    const tm = await moForm(client, d, id)
    const lan1 = await luuNhap(client, d, tm)
    lan1.assertStatus(200)
    d.gv.hoSo!.departmentId = d.khoaKhac.id
    await d.gv.hoSo!.save()
    const lan2 = await moForm(client, d, id)
    assert.equal(lan2.principalInfo.organization, d.khoaDeXuat.name)
    assert.equal(lan2.hostOrganization.name, d.khoaDeXuat.name)
    assert.equal(lan2.title, tm.title)

    const suaTay = { ...lan2.hostOrganization, name: 'Viện sửa tay' }
    const pi = { ...lan2.principalInfo, organization: 'Đơn vị đã sửa' }
    const res = await luuNhap(client, d, lan2, { hostOrganization: suaTay, principalInfo: pi })
    res.assertStatus(200)
    const lan3 = await moForm(client, d, id)
    assert.equal(lan3.hostOrganization.name, 'Viện sửa tay')
    assert.equal(lan3.principalInfo.organization, 'Đơn vị đã sửa')
    assert.equal(lan3.principalInfo.email, d.gv.user.email)
  })

  test('TH10, 11: API chi tiết trả đủ khối chủ nhiệm, form không cần chờ API hồ sơ', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const tm = await moForm(client, d, await sinhThuyetMinh(client, d))
    const hoSo = await client
      .get(`/api/lookup/author-profiles/${d.gv.hoSo!.id}`)
      .bearerToken(d.gv.token)
    hoSo.assertStatus(200)
    assert.deepEqual(tm.principalInfo, hoSo.body().data)
  })

  test('TH13: hồ sơ đã trình hoặc đã duyệt không bị sửa khi mở, không lưu nháp được', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu()
    const id = await sinhThuyetMinh(client, d)
    const o = await ProjectOutline.findOrFail(id)
    const daLuu = {
      profileId: Number(d.gv.hoSo!.id),
      fullName: d.gv.user.fullName,
      organization: TRUONG,
    }
    for (const status of ['THUYETMINH_PENDING', 'SAN_SANG_THUC_HIEN'] as const) {
      await o.merge({ status, principalInfo: daLuu }).save()
      await o.refresh()
      const truoc = JSON.stringify(o.$attributes)
      const tm = await moForm(client, d, id)
      assert.equal(tm.principalInfo.organization, TRUONG)
      const luu = await luuNhap(client, d, tm)
      luu.assertStatus(400)
      await o.refresh()
      assert.equal(JSON.stringify(o.$attributes), truoc)
    }
    // Đã trình mà thiếu đơn vị: hiện đúng bản đã trình
    await o.merge({ principalInfo: { ...daLuu, organization: null } }).save()
    const thieu = await moForm(client, d, id)
    assert.isNull(thieu.principalInfo.organization)
  })

  test('Phân công lại cùng nhiệm vụ không tạo trùng thuyết minh', async ({ client, assert }) => {
    const d = await taoDuLieu()
    await sinhThuyetMinh(client, d)
    const lan2 = await phanCong(client, d)
    lan2.assertStatus(422)
    const ds = await ProjectOutline.query().where('project_proposal_id', d.deXuat.id)
    assert.lengthOf(ds, 1)
  })

  test('TH15: hợp đồng lấy tổ chức chủ trì và đơn vị chủ nhiệm từ TM đã lưu', async ({
    client,
    assert,
  }) => {
    const d = await taoDuLieu({ doiDonVi: true })
    const id = await sinhThuyetMinh(client, d)
    const tm = await moForm(client, d, id)
    const res = await luuNhap(client, d, tm, {
      hostOrganization: { ...tm.hostOrganization, name: 'Tổ chức chủ trì đã lưu' },
    })
    res.assertStatus(200)
    const o = await ProjectOutline.findOrFail(id)
    const bien = await ProjectContractService.buildMergePayload(o)
    assert.equal(bien.to_chuc_ben_b, 'Tổ chức chủ trì đã lưu')
    assert.equal(bien.don_vi_chu_nhiem, d.khoaDeXuat.name)
    assert.equal(ProjectContractService.readDraftForm(o, bien).donVi, 'Tổ chức chủ trì đã lưu')
  })

  test('Rà dữ liệu cũ: phân loại đúng và không ghi gì', async ({ client, assert }) => {
    const d = await taoDuLieu()
    const id = await sinhThuyetMinh(client, d)
    const o = await ProjectOutline.findOrFail(id)
    const pi = { profileId: Number(d.gv.hoSo!.id), fullName: d.gv.user.fullName }
    const ra = async (organization: string | null, khac: Record<string, unknown> = {}) => {
      await o.merge({ principalInfo: { ...pi, organization }, ...khac }).save()
      const [dong] = await OutlineUnitAuditService.ra([id])
      return dong ? [dong.phanLoai, dong.duocXemXetSua] : null
    }
    assert.isNull(await ra(d.khoaDeXuat.name))
    assert.deepEqual(await ra(null), ['THIEU', true])
    assert.deepEqual(await ra(TRUONG), ['SAI_CO_BANG_CHUNG', true])
    assert.deepEqual(await ra(d.khoaKhac.name), ['DA_LUU_KHAC', true])
    assert.deepEqual(await ra(TRUONG, { status: 'SAN_SANG_THUC_HIEN' }), [
      'SAI_CO_BANG_CHUNG',
      false,
    ])
    pi.profileId = Number(d.gv2.hoSo!.id)
    assert.deepEqual(await ra(TRUONG, { status: 'THUYETMINH_DRAFT' }), ['CHUA_DU_CAN_CU', true])

    await o.refresh()
    const truoc = JSON.stringify(o.$attributes)
    // Kernel riêng: không quét các command khác trong commands/
    const lenh = await new Kernel(app).create(AuditOutlineUnit, [`--ids=${id}`])
    await lenh.exec()
    lenh.assertSucceeded()
    await o.refresh()
    assert.equal(JSON.stringify(o.$attributes), truoc)
  })
})
