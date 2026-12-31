import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime, Settings } from 'luxon'
import CallForProposal from '#models/call_for_proposal'
import Permission from '#models/permission'
import ProjectProcessType from '#models/project_process_type'
import ProjectProposal from '#models/project_proposal'
import ProposalRegistration from '#models/proposal_registration'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import SubmissionPeriod from '#models/submission_period'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'
import CallForProposalService from '#services/call_for_proposal_service'

/** M3-TB-15: hạn GV thấy trên tin trùng ngày PKH nhập và khớp điều kiện đăng ký. */
const NOI_DUNG = '<p>Hạn đăng ký: 13/01/2027</p>'

const dungLuc = (iso: string) => {
  const ms = DateTime.fromISO(iso).toMillis()
  Settings.now = () => ms
}

async function taoGv() {
  const ma = `G${process.hrtime.bigint()}`
  const role = await Role.create({ code: ma, name: ma, status: 'ACTIVE' })
  for (const code of ['cfp.view', 'project.create']) {
    const [module, action] = code.split('.')
    const quyen = await Permission.firstOrCreate(
      { code },
      { name: code, module, action, status: 'ACTIVE' }
    )
    await RolePermission.create({ roleId: role.id, permissionId: quyen.id })
  }
  const user = await User.create({
    fullName: 'Test GV',
    email: `${ma}@test.local`.toLowerCase(),
    password: 'chi-dung-trong-test',
    role: 'NCV',
    isActive: true,
  })
  await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  const token = await User.accessTokens.create(user)
  return { user, token: token.value!.release() }
}

type Gv = Awaited<ReturnType<typeof taoGv>>

/** Gắn khi còn Nháp như PKH làm; danh sách của thông báo chỉ nhận nhiệm vụ gắn theo cách này */
async function ganNhiemVu(gv: Gv, cfp: CallForProposal, capId: number) {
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
    projectProcessTypeId: capId,
    status: 'HOP_LE',
  })
  const kq = await CallForProposalService.ganNhiemVu(cfp, gv.user.id, [Number(nv.id)])
  if (!kq.ok) throw new Error(kq.message)
  return Number(nv.id)
}

/** Tạo thông báo và phát hành qua service, như PKH làm trên form */
async function phatHanh(gv: Gv, ngay: string) {
  const cap = await ProjectProcessType.firstOrCreate(
    { code: 'QT-I' },
    { name: 'Đề tài cấp Trường', displayOrder: 1, status: 'ACTIVE' }
  )
  const cfp = await CallForProposalService.create(gv.user.id, {
    title: '[TC-M3] Thong bao',
    periodKind: 'ACADEMIC',
    periodLabel: '2026-2027',
    deadlineAt: ngay,
    projectProcessTypeIds: [Number(cap.id)],
    contentHtml: NOI_DUNG,
  })
  const nhiemVuId = await ganNhiemVu(gv, cfp, Number(cap.id))
  await cfp.merge({ status: 'APPROVED' }).save()
  await CallForProposalService.publish(cfp, gv.user.id, {
    officialDocNo: '01/TB',
    officialDocDate: '2026-12-29',
  })
  return { cfpId: Number(cfp.id), nhiemVuId }
}

const lay = async (client: ApiClient, gv: Gv, path: string, qs: Record<string, unknown> = {}) => {
  const res = await client.get(path).bearerToken(gv.token).qs(qs)
  if (res.status() !== 200) throw new Error(`${path}: ${res.status()} ${res.text()}`)
  return res.body().data
}

/** Mọi API mà trang tin và trang đăng ký của GV đọc */
const docHan = async (client: ApiClient, gv: Gv, cfpId: number, nhiemVuId: number) => {
  const ds = await lay(client, gv, '/api/call-for-proposals/published')
  const trongDs = ds.find((x: { id: number }) => x.id === cfpId)
  const tin = await lay(client, gv, `/api/call-for-proposals/${cfpId}`)
  const dangKy = await lay(client, gv, '/api/proposal-registrations/context', {
    callForProposalId: cfpId,
    projectProposalId: nhiemVuId,
  })
  return {
    tin,
    dangKy,
    han: [
      trongDs.deadlineAt,
      trongDs.submissionPeriod.deadlineAt,
      tin.deadlineAt,
      tin.submissionPeriod.deadlineAt,
      dangKy.hanNop,
    ] as string[],
    dangMo: [
      trongDs.submissionPeriod.isAccepting,
      tin.submissionPeriod.isAccepting,
      dangKy.dangMo,
    ] as boolean[],
  }
}

const macDinh = { now: Settings.now, zone: Settings.defaultZone }

for (const zone of ['UTC', 'Asia/Ho_Chi_Minh', 'America/Los_Angeles', 'Asia/Tokyo']) {
  test.group(`M3-TB-15 — tin cho GV, server ${zone}`, (group) => {
    group.each.setup(() => testUtils.db().withGlobalTransaction())
    group.each.setup(() => {
      Settings.defaultZone = zone
      dungLuc('2026-12-10T10:00:00+07:00')
      return () => {
        Settings.now = macDinh.now
        Settings.defaultZone = macDinh.zone
      }
    })

    for (const ngay of ['2027-01-13', '2027-01-31', '2026-12-31', '2028-02-29']) {
      test(`hạn ${ngay} giống nhau ở danh sách, chi tiết tin và đăng ký`, async ({
        client,
        assert,
      }) => {
        const gv = await taoGv()
        const { cfpId, nhiemVuId } = await phatHanh(gv, ngay)
        const kq = await docHan(client, gv, cfpId, nhiemVuId)
        assert.deepEqual(kq.han, Array(5).fill(`${ngay}T23:59:59.999+07:00`))
        assert.equal(kq.tin.contentHtml, NOI_DUNG)
        const nv = await lay(client, gv, `/api/call-for-proposals/${cfpId}/proposals`)
        assert.deepEqual(
          nv.map((x: { id: number }) => x.id),
          [nhiemVuId]
        )
      })
    }

    test('đăng ký được tới đúng hạn trên tin, qua hạn thì bị chặn', async ({ client, assert }) => {
      const gv = await taoGv()
      const { cfpId, nhiemVuId } = await phatHanh(gv, '2027-01-13')
      const luu = () =>
        client.post('/api/proposal-registrations').bearerToken(gv.token).json({
          callForProposalId: cfpId,
          projectProposalId: nhiemVuId,
          proposedBudget: 150000000,
          durationMonths: 12,
        })

      dungLuc('2027-01-14T00:00:00+07:00')
      const quaHan = await docHan(client, gv, cfpId, nhiemVuId)
      assert.deepEqual(quaHan.dangMo, [false, false, false])
      const tre = await luu()
      assert.isAtLeast(tre.status(), 400)
      assert.include(tre.text(), 'đã đóng')
      assert.isNull(await ProposalRegistration.findBy('project_proposal_id', nhiemVuId))

      dungLuc('2027-01-13T23:59:59.999+07:00')
      const conHan = await docHan(client, gv, cfpId, nhiemVuId)
      assert.deepEqual(conHan.dangMo, [true, true, true])
      const kip = await luu()
      assert.equal(kip.status(), 200, kip.text())
    })
  })
}

test.group('M3-TB-15 — tin phát hành trước khi sửa', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('tin đọc hạn trực tiếp từ DB nên đúng ngay sau khi hiệu chỉnh', async ({
    client,
    assert,
  }) => {
    const gv = await taoGv()
    dungLuc('2026-12-10T10:00:00+07:00')
    try {
      const { cfpId, nhiemVuId } = await phatHanh(gv, '2027-01-13')
      const datHan = async (iso: string) => {
        const deadlineAt = DateTime.fromISO(iso)
        const cfp = await CallForProposal.findOrFail(cfpId)
        await cfp.merge({ deadlineAt }).save()
        const ky = await SubmissionPeriod.findByOrFail('call_for_proposal_id', cfpId)
        await ky.merge({ deadlineAt }).save()
      }
      const ngayTrenTin = async () => {
        const { han } = await docHan(client, gv, cfpId, nhiemVuId)
        return [...new Set(han.map((h) => h.slice(0, 10)))]
      }
      // Bản ghi cũ lưu cuối ngày theo UTC: vẫn hiện 14/01 cho tới khi hiệu chỉnh dữ liệu
      await datHan('2027-01-13T23:59:59.999Z')
      assert.deepEqual(await ngayTrenTin(), ['2027-01-14'])
      await datHan('2027-01-13T16:59:59.999Z')
      assert.deepEqual(await ngayTrenTin(), ['2027-01-13'])
    } finally {
      Settings.now = macDinh.now
    }
  })
})
