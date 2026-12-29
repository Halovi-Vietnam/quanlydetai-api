import { test } from '@japa/runner'
import type { ApiClient, ApiResponse } from '@japa/api-client'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import * as XLSX from 'xlsx'
import CallForProposal from '#models/call_for_proposal'
import type { CfpStatus } from '#models/call_for_proposal'
import ProjectProposalsController from '#controllers/project_proposals_controller'
import ContractTemplate from '#models/contract_template'
import Department from '#models/department'
import Field from '#models/field'
import Permission from '#models/permission'
import ProjectProcessType from '#models/project_process_type'
import ProjectProposal from '#models/project_proposal'
import type { ProjectProposalStatus } from '#models/project_proposal'
import ProposalRegistration from '#models/proposal_registration'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import SubmissionPeriod from '#models/submission_period'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'

/** M3-TB-18: danh sách nhiệm vụ không đổi sau khi thông báo đã trình, duyệt, phát hành. */
const QUYEN = [
  ...['view', 'create', 'update', 'submit', 'approve', 'publish'].map((a) => `cfp.${a}`),
  ...['view', 'create', 'update', 'submit'].map((a) => `project.${a}`),
]
const ma = () => `B${process.hrtime.bigint()}`.slice(-18)

async function taoNguoiDung(quyen = QUYEN, departmentId: number | null = null) {
  const code = ma()
  const role = await Role.create({ code, name: code, status: 'ACTIVE' })
  for (const q of quyen) {
    const [module, action] = q.split('.')
    const p = await Permission.firstOrCreate(
      { code: q },
      { name: q, module, action, status: 'ACTIVE' }
    )
    await RolePermission.create({ roleId: role.id, permissionId: p.id })
  }
  const user = await User.create({
    fullName: 'Test TB18',
    email: `${code}@test.local`.toLowerCase(),
    password: 'chi-dung-trong-test',
    role: 'NCV',
    isActive: true,
    departmentId,
  })
  await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  const token = await User.accessTokens.create(user)
  const cap = await ProjectProcessType.firstOrCreate(
    { code: 'QT-I' },
    { name: 'Đề tài cấp Trường', displayOrder: 1, status: 'ACTIVE' }
  )
  return { user, role, token: token.value!.release(), capId: Number(cap.id) }
}
type NguoiDung = Awaited<ReturnType<typeof taoNguoiDung>>

const taoThongBao = (n: NguoiDung, status: CfpStatus = 'DRAFT') =>
  CallForProposal.create({
    title: '[TC-M3] Thong bao',
    periodKind: 'ACADEMIC',
    periodLabel: '2026-2027',
    deadlineAt: DateTime.now().plus({ days: 20 }),
    levels: ['TRUONG'],
    projectProcessTypeIds: [n.capId],
    attachmentUrls: [],
    requireUnitReview: true,
    status,
    createdBy: n.user.id,
  })

const taoNhiemVu = (
  n: NguoiDung,
  status: ProjectProposalStatus = 'HOP_LE',
  callForProposalId: number | null = null
) =>
  ProjectProposal.create({
    code: ma(),
    title: '[TC-M3] Nhiem vu',
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    keywords: [],
    ownerId: n.user.id,
    ownerName: 'Test TB18',
    ownerUnit: 'Khoa CNTT',
    coAuthors: [],
    objectives: 'Muc tieu',
    summary: 'Tom tat',
    expectedResults: 'San pham',
    requestedBudgetTotal: 1000,
    attachmentUrl: '/uploads/test.pdf',
    projectProcessTypeId: n.capId,
    suitableLevels: ['QT-I'],
    callForProposalId,
    status,
  })

const post = (client: ApiClient, n: NguoiDung, path: string, body: object = {}) =>
  client.post(`/api${path}`).bearerToken(n.token).json(body)

const gan = (client: ApiClient, n: NguoiDung, cfpId: number, ids: number[]) =>
  post(client, n, `/call-for-proposals/${cfpId}/proposals`, { proposalIds: ids })

/** Gọi API và kiểm tra mã HTTP */
const mongDoi = async (http: number, req: PromiseLike<ApiResponse>) => {
  const res = await req
  res.assertStatus(http)
}

const buoc = async (client: ApiClient, n: NguoiDung, id: number, ten: string) => {
  const body =
    ten === 'publish' ? { officialDocNo: '01/TB', officialDocDate: '2026-12-29' } : undefined
  const res = await post(client, n, `/call-for-proposals/${id}/${ten}`, body)
  if (res.status() !== 200) throw new Error(`${ten}: ${res.status()} ${res.text()}`)
}

/** Đọc thẳng DB: id thông báo đang giữ nhiệm vụ */
const thuoc = async (id: number) => {
  const r = await db.from('project_proposals').where('id', id).first()
  return r.call_for_proposal_id === null ? null : Number(r.call_for_proposal_id)
}
const soAudit = async (cfpId: number) => {
  const r = await db.from('call_for_proposal_audits').where('call_for_proposal_id', cfpId)
  return r.length
}

const dangKy = (client: ApiClient, n: NguoiDung, cfpId: number, nhiemVuId: number) =>
  post(client, n, '/proposal-registrations', {
    callForProposalId: cfpId,
    projectProposalId: nhiemVuId,
    proposedBudget: 1000,
    durationMonths: 12,
    gui: false,
  })

const nguCanh = (client: ApiClient, n: NguoiDung, cfpId: number, nhiemVuId: number) =>
  client
    .get('/api/proposal-registrations/context')
    .bearerToken(n.token)
    .qs({ callForProposalId: Number(cfpId), projectProposalId: Number(nhiemVuId) })

const BUOC: Array<[string, string[]]> = [
  ['đã trình', ['submit']],
  ['đã duyệt', ['submit', 'approve']],
  ['đã phát hành', ['submit', 'approve', 'publish']],
]

test.group('M3-TB-18 — bảo toàn danh sách nhiệm vụ', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  let n: NguoiDung
  group.each.setup(async () => {
    n = await taoNguoiDung()
    await SubmissionPeriod.query().where('status', 'OPEN').update({ status: 'CLOSED' })
    await ContractTemplate.create({
      code: ma(),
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
  })

  /** Tạo thông báo Nháp, PKH chọn nhiệm vụ rồi đi hết luồng tới phát hành */
  const phatHanh = async (client: ApiClient, ids: number[] = []) => {
    const a = await taoThongBao(n)
    if (ids.length) await mongDoi(200, gan(client, n, a.id, ids))
    for (const x of ['submit', 'approve', 'publish']) await buoc(client, n, a.id, x)
    return a
  }
  /** GV nộp lúc kỳ đang mở nên hệ thống tự gán vào thông báo */
  const nopTrongKy = async (client: ApiClient, a: CallForProposal) => {
    const p = await taoNhiemVu(n, 'DRAFT')
    await mongDoi(200, post(client, n, `/project-proposals/${p.id}/submit`))
    if ((await thuoc(p.id)) !== Number(a.id)) throw new Error('Không tự gán vào kỳ')
    return p
  }
  const danhSach = async (client: ApiClient, cfpId: number) => {
    const res = await client.get(`/api/call-for-proposals/${cfpId}/proposals`).bearerToken(n.token)
    return res.body().data.map((x: { code: string }) => x.code)
  }
  const taoDangKyCu = (a: CallForProposal, p: ProjectProposal) =>
    ProposalRegistration.create({
      code: ma(),
      projectProposalId: p.id,
      callForProposalId: a.id,
      ownerId: n.user.id,
      ownerName: 'Test TB18',
      ownerUnit: 'Khoa CNTT',
      proposedBudget: 1000,
      durationMonths: 12,
      status: 'DRAFT',
    })

  test('1. nhiệm vụ Hợp lệ chưa gắn vào thông báo Nháp', async ({ client, assert }) => {
    const [b, p] = [await taoThongBao(n), await taoNhiemVu(n)]
    const res = await gan(client, n, b.id, [p.id])
    res.assertStatus(200)
    assert.equal(res.body().data.moved, 0)
    assert.equal(await thuoc(p.id), Number(b.id))
  })

  for (const [so, st] of [
    [2, 'DRAFT'],
    [3, 'RETURNED'],
    [4, 'DA_LOAI'],
  ] as const) {
    test(`${so}. nhiệm vụ ${st} bị từ chối`, async ({ client, assert }) => {
      const [b, p] = [await taoThongBao(n), await taoNhiemVu(n, st)]
      await mongDoi(422, gan(client, n, b.id, [p.id]))
      assert.isNull(await thuoc(p.id))
      assert.equal(await soAudit(b.id), 0)
    })
  }

  for (const [i, [ten, cacBuoc]] of BUOC.entries()) {
    test(`${5 + i}. nhiệm vụ mới vào thông báo ${ten} bị từ chối`, async ({ client, assert }) => {
      const [a, cu, moi] = [await taoThongBao(n), await taoNhiemVu(n), await taoNhiemVu(n)]
      await mongDoi(200, gan(client, n, a.id, [cu.id]))
      for (const b of cacBuoc) await buoc(client, n, a.id, b)
      await mongDoi(422, gan(client, n, a.id, [moi.id]))
      const go = await post(client, n, `/call-for-proposals/${a.id}/proposals/detach`, {
        proposalIds: [cu.id],
      })
      go.assertStatus(422)
      assert.isNull(await thuoc(moi.id))
      assert.equal(await thuoc(cu.id), Number(a.id))
    })

    test(`8-9. nhiệm vụ của thông báo ${ten} không bị chuyển đi`, async ({ client, assert }) => {
      const [a, b, p] = [await taoThongBao(n), await taoThongBao(n), await taoNhiemVu(n)]
      await mongDoi(200, gan(client, n, a.id, [p.id]))
      for (const x of cacBuoc) await buoc(client, n, a.id, x)
      const res = await gan(client, n, b.id, [p.id])
      res.assertStatus(422)
      assert.include(res.body().message, p.code)
      assert.equal(await thuoc(p.id), Number(a.id))
      assert.equal(await soAudit(b.id), 0)

      const ungVien = await client
        .get(`/api/call-for-proposals/${b.id}/proposal-candidates`)
        .bearerToken(n.token)
        .qs({ keyword: p.code })
      assert.lengthOf(ungVien.body().data, 0)
    })
  }

  test('10. chuyển giữa hai thông báo Nháp hoặc bị trả về', async ({ client, assert }) => {
    const p = await taoNhiemVu(n)
    for (const nguon of ['DRAFT', 'RETURNED'] as const) {
      const [a, b] = [await taoThongBao(n), await taoThongBao(n)]
      await mongDoi(200, gan(client, n, a.id, [p.id]))
      a.status = nguon
      await a.save()
      const res = await gan(client, n, b.id, [p.id])
      res.assertStatus(200)
      assert.equal(res.body().data.moved, 1)
      assert.equal(await thuoc(p.id), Number(b.id))
    }
  })

  test('11. thông báo mới cho nhiệm vụ độc lập đi hết luồng', async ({ client, assert }) => {
    const [a, b] = [await taoThongBao(n), await taoThongBao(n)]
    const [p1, p2] = [await taoNhiemVu(n), await taoNhiemVu(n)]
    for (const [c, p] of [
      [a, p1],
      [b, p2],
    ] as const) {
      await mongDoi(200, gan(client, n, c.id, [p.id]))
      for (const x of ['submit', 'approve', 'publish']) await buoc(client, n, c.id, x)
    }
    assert.equal(await thuoc(p1.id), Number(a.id))
    assert.equal(await thuoc(p2.id), Number(b.id))
  })

  test('14. một nhiệm vụ sai thì cả lô không được ghi', async ({ client, assert }) => {
    const [a, b, tot, nhap, khoa] = [
      await taoThongBao(n),
      await taoThongBao(n),
      await taoNhiemVu(n),
      await taoNhiemVu(n, 'DRAFT'),
      await taoNhiemVu(n),
    ]
    await mongDoi(200, gan(client, n, a.id, [khoa.id]))
    await buoc(client, n, a.id, 'submit')
    for (const sai of [nhap.id, khoa.id, 999999999]) {
      await mongDoi(422, gan(client, n, b.id, [tot.id, sai]))
      assert.isNull(await thuoc(tot.id))
    }
    assert.equal(await thuoc(khoa.id), Number(a.id))
    assert.equal(await soAudit(b.id), 0)
  })

  test('15-16. đăng ký được, đăng ký cũ giữ nguyên khi bị thử chuyển', async ({
    client,
    assert,
  }) => {
    const [a, b, p] = [await taoThongBao(n), await taoThongBao(n), await taoNhiemVu(n)]
    await mongDoi(200, gan(client, n, a.id, [p.id]))
    for (const x of ['submit', 'approve', 'publish']) await buoc(client, n, a.id, x)
    await mongDoi(200, dangKy(client, n, a.id, p.id))
    const truoc = await db.from('proposal_registrations').where('project_proposal_id', p.id)
    assert.lengthOf(truoc, 1)

    await mongDoi(422, gan(client, n, b.id, [p.id]))
    assert.deepEqual(
      await db.from('proposal_registrations').where('project_proposal_id', p.id),
      truoc
    )
    // Lưu lại hồ sơ vẫn được, tức nhiệm vụ vẫn thuộc thông báo A
    await mongDoi(200, dangKy(client, n, a.id, p.id))
  })

  test('đề xuất tự gán vẫn gắn được vào thông báo mới, trừ khi đã có đăng ký cũ', async ({
    client,
    assert,
  }) => {
    const [a, b] = [await phatHanh(client), await taoThongBao(n)]
    const [p, coDangKy] = [await nopTrongKy(client, a), await nopTrongKy(client, a)]
    await ProjectProposal.query().whereIn('id', [p.id, coDangKy.id]).update({ status: 'HOP_LE' })
    // Đăng ký tạo từ trước khi chặn
    await taoDangKyCu(a, coDangKy)

    await mongDoi(200, gan(client, n, b.id, [p.id]))
    assert.equal(await thuoc(p.id), Number(b.id))
    await mongDoi(422, gan(client, n, b.id, [coDangKy.id]))
    assert.equal(await thuoc(coDangKy.id), Number(a.id))

    // Người đăng ký vẫn mở xem được hồ sơ cũ nhưng không sửa, không gửi được
    const xem = await nguCanh(client, n, a.id, coDangKy.id)
    xem.assertStatus(200)
    assert.isNotNull(xem.body().data.hoSo)
    assert.isFalse(xem.body().data.dangMo)
    await mongDoi(422, dangKy(client, n, a.id, coDangKy.id))
  })

  test('đề xuất tự gán đi hết các trạng thái mà danh sách đã phát hành không đổi', async ({
    client,
    assert,
  }) => {
    const khoa = await Department.create({
      code: ma(),
      name: 'Khoa test',
      type: 'FACULTY',
      status: 'ACTIVE',
    })
    const gv = await taoNguoiDung(QUYEN, khoa.id)
    const truongKhoa = await taoNguoiDung(['project.view', 'project.assign_reviewer'], khoa.id)
    const bgh = await taoNguoiDung(['project.view', 'project.approve'])
    const field = ma()
    await Field.create({ code: field, name: field, status: 'ACTIVE' })
    const chon = await taoNhiemVu(n)
    const a = await phatHanh(client, [chon.id])

    const chuaDoi = async (id: number, luc: string) => {
      assert.equal(await thuoc(id), Number(a.id), `giữ kỳ tiếp nhận: ${luc}`)
      assert.deepEqual(await danhSach(client, a.id), [chon.code], luc)
      const xem = await client
        .get(`/api/call-for-proposals/${a.id}/notice-view`)
        .bearerToken(n.token)
      assert.lengthOf(xem.body().data.hang, 1, `văn bản: ${luc}`)
      await mongDoi(422, dangKy(client, gv, a.id, id))
      await mongDoi(422, nguCanh(client, gv, a.id, id))
    }
    const dx = (id: number, viec: string, u: NguoiDung, body: object = {}) =>
      mongDoi(200, post(client, u, `/project-proposals/${id}/${viec}`, body))
    const tao = async () => {
      const res = await post(client, gv, '/project-proposals', {
        title: '[TC-M3] Tu gan',
        field,
        projectProcessTypeId: gv.capId,
        year: 2026,
        durationMonths: 12,
        objectives: 'Muc tieu',
        expectedResults: 'San pham',
        requestedBudgetTotal: 1000,
        attachmentUrl: '/uploads/test.pdf',
      })
      res.assertStatus(201)
      return Number(res.body().data.id)
    }

    const p = await tao()
    await chuaDoi(p, 'Nháp')
    await dx(p, 'submit', gv)
    await chuaDoi(p, 'đã nộp')
    await dx(p, 'unit-return', truongKhoa, { reason: 'Sua lai' })
    await chuaDoi(p, 'Khoa trả lại')
    await dx(p, 'submit', gv)
    await dx(p, 'unit-review', truongKhoa, { unitApproved: true, unitComment: 'Dong y' })
    await dx(p, 'mark-valid', bgh)
    await chuaDoi(p, 'Hợp lệ')

    const loai = await tao()
    await dx(loai, 'submit', gv)
    await dx(loai, 'unit-review', truongKhoa, { unitApproved: true, unitComment: 'Dong y' })
    await dx(loai, 'reject-by-pkh', bgh, { reason: 'Khong phu hop' })
    await chuaDoi(loai, 'Đã loại')

    // Tự gán, Hợp lệ rồi được PKH chọn vào thông báo Nháp thì lên danh sách và đăng ký được
    const b = await phatHanh(client, [p])
    assert.lengthOf(await danhSach(client, b.id), 1)
    assert.deepEqual(await danhSach(client, a.id), [chon.code])
    await mongDoi(200, dangKy(client, gv, b.id, p))
  })

  test('GV lưu nháp rồi gửi hồ sơ cho nhiệm vụ PKH đã chọn', async ({ client, assert }) => {
    const p = await taoNhiemVu(n)
    const a = await phatHanh(client, [p.id])
    await mongDoi(200, dangKy(client, n, a.id, p.id))
    const gui = await post(client, n, '/proposal-registrations', {
      callForProposalId: a.id,
      projectProposalId: p.id,
      proposedBudget: 1000,
      durationMonths: 12,
      gui: true,
      members: [
        {
          full_name: 'Test TB18',
          member_order: 1,
          role: 'PRINCIPAL',
          affiliation_units: ['Khoa CNTT'],
          affiliation_type: 'UDN_ONLY',
          is_multi_affiliation_outside_udn: false,
        },
      ],
    })
    gui.assertStatus(200)
    const [hoSo] = await db.from('proposal_registrations').where('project_proposal_id', p.id)
    assert.equal(hoSo.status, 'CHO_DON_VI')
    assert.isNotNull(hoSo.submitted_at)
    const tv = await db
      .from('proposal_registration_members')
      .where('proposal_registration_id', hoSo.id)
    assert.lengthOf(tv, 1)
    await mongDoi(422, dangKy(client, n, a.id, p.id))
  })

  test('danh sách theo kỳ, thống kê, Excel và phiên xét chọn vẫn gồm đề xuất tự gán', async ({
    client,
    assert,
  }) => {
    const pkh = await taoNguoiDung(['project.view', 'project.review'])
    const chon = await taoNhiemVu(n)
    const a = await phatHanh(client, [chon.id])
    const [tuGan, cho] = [await nopTrongKy(client, a), await nopTrongKy(client, a)]
    await ProjectProposal.query().where('id', tuGan.id).update({ status: 'HOP_LE' })

    const ds = await client
      .get('/api/project-proposals')
      .bearerToken(pkh.token)
      .qs({ callForProposalId: Number(a.id), perPage: 100 })
    assert.sameMembers(
      ds.body().data.map((x: { code: string }) => x.code),
      [chon.code, tuGan.code, cho.code]
    )

    // Ba hàm dưới chưa có route nên gọi thẳng controller
    const goi = async (
      ten: 'pkhStats' | 'exportPkhExcel' | 'createSelectionSession',
      body = {}
    ) => {
      const ctx = await testUtils.createHttpContext()
      ctx.auth = { use: () => ({ user: pkh.user }) } as unknown as typeof ctx.auth
      ctx.request.updateBody({ callForProposalId: Number(a.id), ...body })
      await new ProjectProposalsController()[ten](ctx)
      return ctx.response.getBody()
    }
    const thongKe = await goi('pkhStats')
    assert.include(thongKe.data, { totalReceived: 3, hopLe: 2, choPkh: 1 })
    const sheet = XLSX.read(await goi('exportPkhExcel')).Sheets['Danh muc']
    assert.lengthOf(XLSX.utils.sheet_to_json(sheet), 2)
    const phien = await goi('createSelectionSession', {
      meetingAt: DateTime.now().plus({ days: 30 }).toISO(),
      location: 'Phong hop',
    })
    assert.equal(phien.data.itemCount, 2)
  })

  test('không có quyền cfp.update thì bị chặn', async ({ client, assert }) => {
    const [b, p] = [await taoThongBao(n), await taoNhiemVu(n)]
    const gv = await taoNguoiDung(['cfp.view', 'project.view'])
    await mongDoi(403, gan(client, gv, b.id, [p.id]))
    assert.isNull(await thuoc(p.id))
  })
})

/** Cần nhiều kết nối thật nên không dùng global transaction; tự xóa dữ liệu của mình. */
test.group('M3-TB-18 — đồng thời', (group) => {
  let n: NguoiDung
  let cfps: CallForProposal[]
  let ps: ProjectProposal[]

  group.each.setup(async () => {
    n = await taoNguoiDung()
    cfps = [await taoThongBao(n), await taoThongBao(n)]
    ps = [await taoNhiemVu(n), await taoNhiemVu(n)]
    return async () => {
      const cfpIds = cfps.map((c) => c.id)
      await ProposalRegistration.query().whereIn('call_for_proposal_id', cfpIds).delete()
      await ProjectProposal.query().where('owner_id', n.user.id).delete()
      await CallForProposal.query().whereIn('id', cfpIds).delete()
      await db.from('audit_logs').where('user_id', n.user.id).delete()
      await n.user.delete()
      await n.role.delete()
    }
  })

  /** Giữ khóa một transaction đang đổi dữ liệu, gửi request, rồi mới commit */
  const chenGiua = async (
    doi: (trx: Awaited<ReturnType<typeof db.transaction>>) => Promise<unknown>,
    goi: () => PromiseLike<any>
  ) => {
    const trx = await db.transaction()
    try {
      await doi(trx)
      const cho = Promise.resolve(goi())
      await new Promise((r) => setTimeout(r, 400))
      await trx.commit()
      return await cho
    } finally {
      if (!trx.isCompleted) await trx.rollback()
    }
  }

  test('12. hai request gắn cùng nhiệm vụ', async ({ client, assert }) => {
    for (let i = 0; i < 10; i++) {
      // Đảo thứ tự id để lộ deadlock nếu khóa không theo thứ tự
      const [r1, r2] = await Promise.all([
        gan(client, n, cfps[0].id, [ps[0].id, ps[1].id]),
        gan(client, n, cfps[1].id, [ps[1].id, ps[0].id]),
      ])
      assert.deepEqual([r1.status(), r2.status()], [200, 200])
      const cuoi = await db
        .from('call_for_proposal_audits')
        .whereIn(
          'call_for_proposal_id',
          cfps.map((c) => c.id)
        )
        .orderBy('id', 'desc')
        .first()
      // Cả lô về cùng một thông báo, là thông báo ghi sau cùng
      assert.equal(await thuoc(ps[0].id), Number(cuoi.call_for_proposal_id))
      assert.equal(await thuoc(ps[1].id), Number(cuoi.call_for_proposal_id))
    }
  })

  for (const st of ['PENDING_BGH', 'PUBLISHED'] as const) {
    test(`13. thông báo đích chuyển ${st} trong lúc gắn`, async ({ client, assert }) => {
      const res = await chenGiua(
        (trx) => trx.from('call_for_proposals').where('id', cfps[0].id).update({ status: st }),
        () => gan(client, n, cfps[0].id, [ps[0].id])
      )
      assert.equal(res.status(), 422)
      assert.isNull(await thuoc(ps[0].id))
    })

    test(`13. thông báo nguồn chuyển ${st} trong lúc chuyển đi`, async ({ client, assert }) => {
      await mongDoi(200, gan(client, n, cfps[0].id, [ps[0].id]))
      const res = await chenGiua(
        (trx) => trx.from('call_for_proposals').where('id', cfps[0].id).update({ status: st }),
        () => gan(client, n, cfps[1].id, [ps[0].id])
      )
      assert.equal(res.status(), 422)
      assert.equal(await thuoc(ps[0].id), Number(cfps[0].id))
    })
  }

  test('13. trình trong lúc gỡ', async ({ client, assert }) => {
    await mongDoi(200, gan(client, n, cfps[0].id, [ps[0].id]))
    const res = await chenGiua(
      (trx) =>
        trx.from('call_for_proposals').where('id', cfps[0].id).update({ status: 'PENDING_BGH' }),
      () =>
        post(client, n, `/call-for-proposals/${cfps[0].id}/proposals/detach`, {
          proposalIds: [ps[0].id],
        })
    )
    assert.equal(res.status(), 422)
    assert.equal(await thuoc(ps[0].id), Number(cfps[0].id))
  })

  test('13. trình và gắn cùng lúc qua API', async ({ client, assert }) => {
    for (let i = 0; i < 10; i++) {
      await CallForProposal.query().where('id', cfps[0].id).update({ status: 'DRAFT' })
      await ProjectProposal.query().where('id', ps[0].id).update({ call_for_proposal_id: null })
      const [g, t] = await Promise.all([
        gan(client, n, cfps[0].id, [ps[0].id]),
        post(client, n, `/call-for-proposals/${cfps[0].id}/submit`),
      ])
      assert.equal(t.status(), 200)
      assert.include([200, 422], g.status())
      assert.equal(await thuoc(ps[0].id), g.status() === 200 ? Number(cfps[0].id) : null)
    }
  })

  test('đăng ký trong lúc nhiệm vụ đang bị chuyển đi', async ({ client, assert }) => {
    await mongDoi(200, gan(client, n, cfps[0].id, [ps[0].id]))
    await SubmissionPeriod.create({
      callForProposalId: cfps[0].id,
      deadlineAt: cfps[0].deadlineAt,
      status: 'OPEN',
    })
    await CallForProposal.query().where('id', cfps[0].id).update({ status: 'PUBLISHED' })
    const res = await chenGiua(
      (trx) =>
        trx
          .from('project_proposals')
          .where('id', ps[0].id)
          .update({ call_for_proposal_id: cfps[1].id }),
      () => dangKy(client, n, cfps[0].id, ps[0].id)
    )
    assert.notEqual(res.status(), 200)
    const con = await db.from('proposal_registrations').where('project_proposal_id', ps[0].id)
    assert.lengthOf(con, 0)
  })
})
