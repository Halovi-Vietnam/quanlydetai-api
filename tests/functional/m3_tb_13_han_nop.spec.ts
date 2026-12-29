import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { Kernel } from '@adonisjs/core/ace'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime, Settings } from 'luxon'
import AuditCfpDeadline from '../../commands/audit_cfp_deadline.js'
import CallForProposal from '#models/call_for_proposal'
import CallForProposalAudit from '#models/call_for_proposal_audit'
import ContractTemplate from '#models/contract_template'
import Notification from '#models/notification'
import Permission from '#models/permission'
import ProjectProcessType from '#models/project_process_type'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import SubmissionPeriod from '#models/submission_period'
import User from '#models/user'
import UserRoleAssignment from '#models/user_role_assignment'
import CallForProposalService from '#services/call_for_proposal_service'
import CfpDeadlineAuditService from '#services/cfp_deadline_audit_service'

/** M3-TB-13: hạn nộp giữ nguyên ngày nhập từ lúc tạo tới lúc phát hành. */
const VN = 'Asia/Ho_Chi_Minh'
const MUI_GIO_SERVER = ['UTC', VN]
const QUYEN = ['view', 'create', 'update', 'submit', 'approve', 'publish', 'extend', 'close']

const dungLuc = (iso: string) => {
  const ms = DateTime.fromISO(iso).toMillis()
  Settings.now = () => ms
}

async function taoNguoiDung() {
  const ma = `H${process.hrtime.bigint()}`
  const role = await Role.create({ code: ma, name: ma, status: 'ACTIVE' })
  for (const action of QUYEN) {
    const code = `cfp.${action}`
    const quyen = await Permission.firstOrCreate(
      { code },
      { name: code, module: 'cfp', action, status: 'ACTIVE' }
    )
    await RolePermission.create({ roleId: role.id, permissionId: quyen.id })
  }
  const user = await User.create({
    fullName: 'Test CFP',
    email: `${ma}@test.local`.toLowerCase(),
    password: 'chi-dung-trong-test',
    role: 'NCV',
    isActive: true,
  })
  await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  const token = await User.accessTokens.create(user)
  const cap = await ProjectProcessType.firstOrCreate(
    { code: 'QT-I' },
    { name: 'Đề tài cấp Trường', displayOrder: 1, status: 'ACTIVE' }
  )
  // DB test có thể còn kỳ đang mở; đóng trong transaction để active-period chỉ thấy kỳ của test
  await SubmissionPeriod.query().where('status', 'OPEN').update({ status: 'CLOSED' })
  // Bước phê duyệt cấp số từ mẫu thông báo mặc định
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
  return { user, token: token.value!.release(), capId: Number(cap.id) }
}

type NguoiDung = Awaited<ReturnType<typeof taoNguoiDung>>

const goi = async (
  client: ApiClient,
  n: NguoiDung,
  method: 'get' | 'post' | 'put',
  path: string,
  body: Record<string, unknown> = {}
) => {
  const req = client[method](`/api/call-for-proposals${path}`).bearerToken(n.token)
  const res = method === 'get' ? await req.qs(body) : await req.json(body)
  if (res.status() >= 300) throw new Error(`${method} ${path}: ${res.status()} ${res.text()}`)
  return res.body().data
}

const noiDung = (n: NguoiDung, deadlineAt: string) => ({
  title: '[TC-M3] Thong bao',
  periodKind: 'ACADEMIC',
  periodLabel: '2026-2027',
  deadlineAt,
  projectProcessTypeIds: [n.capId],
})

const luuTrongDb = async (id: number) => {
  const r = await db.rawQuery(
    `select to_char(c.deadline_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as goc,
            to_char(p.deadline_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ky
       from call_for_proposals c left join submission_periods p on p.call_for_proposal_id = c.id
      where c.id = ?`,
    [id]
  )
  return r.rows[0] as { goc: string; ky: string | null }
}

const phatHanh = async (client: ApiClient, n: NguoiDung, ngay: string) => {
  const tao = await goi(client, n, 'post', '', noiDung(n, ngay))
  await goi(client, n, 'post', `/${tao.id}/submit`)
  await goi(client, n, 'post', `/${tao.id}/approve`)
  return goi(client, n, 'post', `/${tao.id}/publish`, {
    officialDocNo: '01/TB',
    officialDocDate: '2026-12-29',
  })
}

const macDinh = { now: Settings.now, zone: Settings.defaultZone }
const khoiPhuc = () => {
  Settings.now = macDinh.now
  Settings.defaultZone = macDinh.zone
}

for (const zone of MUI_GIO_SERVER) {
  test.group(`M3-TB-13 — hạn nộp, server ${zone}`, (group) => {
    group.each.setup(() => testUtils.db().withGlobalTransaction())
    group.each.setup(() => {
      Settings.defaultZone = zone
      dungLuc('2026-12-29T10:00:00+07:00')
      return khoiPhuc
    })

    test('13/01/2027 không đổi qua tạo, sửa, trình, duyệt, phát hành', async ({
      client,
      assert,
    }) => {
      const n = await taoNguoiDung()
      const dung = (d: { deadlineAt: string }, buoc: string) =>
        assert.equal(d.deadlineAt, '2027-01-13T23:59:59.999+07:00', buoc)

      const tao = await goi(client, n, 'post', '', noiDung(n, '2027-01-13'))
      dung(tao, 'tạo')
      // Form sửa lấy phần ngày của API rồi gửi lại
      const doc = await goi(client, n, 'get', `/${tao.id}`)
      dung(doc, 'đọc lại')
      const ngayTrenForm = doc.deadlineAt.slice(0, 10)
      dung(await goi(client, n, 'put', `/${tao.id}`, noiDung(n, ngayTrenForm)), 'sửa')
      dung(await goi(client, n, 'post', `/${tao.id}/submit`), 'trình')
      dung(await goi(client, n, 'post', `/${tao.id}/approve`), 'duyệt')
      const phat = await goi(client, n, 'post', `/${tao.id}/publish`, {
        officialDocNo: '01/TB',
        officialDocDate: '2026-12-29',
      })
      dung(phat, 'phát hành')
      dung(phat.submissionPeriod, 'kỳ tiếp nhận')
      assert.equal(phat.officialDocDate, '2026-12-29')
      assert.deepEqual(await luuTrongDb(tao.id), {
        goc: '2027-01-13T16:59:59.999Z',
        ky: '2027-01-13T16:59:59.999Z',
      })

      const tin = await goi(client, n, 'get', `/published/${tao.id}`)
      dung(tin, 'tin')
      dung(tin.submissionPeriod, 'kỳ trên tin')
      dung(await goi(client, n, 'get', '/active-period', { level: 'TRUONG' }), 'kỳ đang mở')
    })

    for (const ngay of ['2027-01-31', '2027-02-28', '2026-12-31', '2028-02-29']) {
      test(`giữ ngày ${ngay}`, async ({ client, assert }) => {
        dungLuc('2026-12-10T10:00:00+07:00')
        const n = await taoNguoiDung()
        const d = await phatHanh(client, n, ngay)
        assert.equal(d.deadlineAt.slice(0, 10), ngay)
        assert.equal(d.submissionPeriod.deadlineAt.slice(0, 10), ngay)
      })
    }

    test('ngày không tồn tại bị từ chối', async ({ assert }) => {
      assert.throws(
        () => CallForProposalService.assertDeadlineMin10Days('2027-02-29'),
        'INVALID_DEADLINE'
      )
    })

    test('mốc +10 ngày tính theo ngày Việt Nam', async ({ assert }) => {
      // 01:00 ngày 30/12 ở VN vẫn là 29/12 theo UTC
      dungLuc('2026-12-30T01:00:00+07:00')
      assert.throws(
        () => CallForProposalService.assertDeadlineMin10Days('2027-01-08'),
        'DEADLINE_TOO_SOON'
      )
      assert.doesNotThrow(() => CallForProposalService.assertDeadlineMin10Days('2027-01-09'))
    })

    test('kỳ mở tới đúng hạn, qua hạn là đóng', async ({ client, assert }) => {
      const n = await taoNguoiDung()
      const { id } = await phatHanh(client, n, '2027-01-13')
      const moc: Array<[string, boolean]> = [
        ['2027-01-13T00:00:00+07:00', true],
        ['2027-01-13T12:00:00+07:00', true],
        ['2027-01-13T23:59:59.999+07:00', true],
        ['2027-01-14T00:00:00+07:00', false],
        ['2027-01-14T06:30:00+07:00', false],
        ['2027-01-14T08:00:00+07:00', false],
      ]
      for (const [luc, mo] of moc) {
        dungLuc(luc)
        const tin = await goi(client, n, 'get', `/published/${id}`)
        assert.equal(tin.submissionPeriod.isAccepting, mo, luc)
        const ky = await goi(client, n, 'get', '/active-period', { level: 'TRUONG' })
        assert.equal(ky !== null, mo, `active-period ${luc}`)
      }
    })

    test('gia hạn giữ đúng ngày mới', async ({ client, assert }) => {
      const n = await taoNguoiDung()
      const { id } = await phatHanh(client, n, '2027-01-13')
      const d = await goi(client, n, 'post', `/${id}/extend`, { deadlineAt: '2027-01-20' })
      assert.equal(d.deadlineAt, '2027-01-20T23:59:59.999+07:00')
      assert.equal(d.submissionPeriod.deadlineAt, d.deadlineAt)
    })
  })
}

test.group('M3-TB-13 — rà dữ liệu lịch sử', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const LECH = '2027-01-13T23:59:59.999Z'
  const DUNG = '2027-01-13T16:59:59.999Z'

  const taoCu = async (n: NguoiDung, iso: string, coKy = true) => {
    const deadlineAt = DateTime.fromISO(iso)
    const cfp = await CallForProposal.create({
      title: 'Thong bao cu',
      periodKind: 'ACADEMIC',
      periodLabel: '2026-2027',
      deadlineAt,
      levels: ['TRUONG'],
      projectProcessTypeIds: [n.capId],
      attachmentUrls: [],
      requireUnitReview: true,
      status: coKy ? 'PUBLISHED' : 'DRAFT',
      createdBy: n.user.id,
    })
    if (coKy) {
      await SubmissionPeriod.create({ callForProposalId: cfp.id, deadlineAt, status: 'OPEN' })
    }
    return Number(cfp.id)
  }

  const ghiTin = (n: NguoiDung, id: number, ngay: string) =>
    Notification.create({
      userId: n.user.id,
      type: 'SYSTEM',
      title: 'Thông báo tuyển chọn đề tài đã phát hành',
      message: `Thong bao cu — hạn nộp: ${ngay}`,
      link: `/projects/call-for-proposals/news/${id}`,
      read: false,
    })

  test('phân loại đúng, không báo bản ghi đúng', async ({ assert }) => {
    const n = await taoNguoiDung()
    const lech = await taoCu(n, LECH)
    await ghiTin(n, lech, '13/01/2027')
    const dung = await taoCu(n, DUNG)
    const tinKhac = await taoCu(n, LECH)
    await ghiTin(n, tinKhac, '14/01/2027')
    const gioLa = await taoCu(n, '2027-01-13T05:00:00.000Z')

    const kq = await CfpDeadlineAuditService.ra([lech, dung, tinKhac, gioLa])
    const theoId = new Map(kq.map((k) => [k.id, k]))
    assert.equal(theoId.get(lech)?.mucChacChan, 'CAO')
    assert.equal(theoId.get(lech)?.hienThiVn, '2027-01-14')
    assert.equal(theoId.get(lech)?.deXuat, '2027-01-13T23:59:59.999+07:00')
    assert.isFalse(theoId.has(dung))
    for (const id of [tinKhac, gioLa]) {
      assert.equal(theoId.get(id)?.mucChacChan, 'CAN_XAC_NHAN')
      assert.isNull(theoId.get(id)!.deXuat)
    }
  })

  test('bản đã bị form cũ lưu đè +1 ngày thì chờ xác nhận', async ({ assert }) => {
    const n = await taoNguoiDung()
    for (const sau of ['2027-01-14T23:59:59.999Z', '2027-01-14T16:59:59.999Z']) {
      const id = await taoCu(n, sau, false)
      await CallForProposalAudit.create({
        callForProposalId: id,
        actorUserId: n.user.id,
        action: 'UPDATE',
        diffJson: { before: { deadlineAt: LECH }, after: { deadlineAt: sau } },
      })
      const [k] = await CfpDeadlineAuditService.ra([id])
      assert.equal(k.mucChacChan, 'CAN_XAC_NHAN', sau)
      const [r] = await CfpDeadlineAuditService.hieuChinh([id], n.user.id)
      assert.match(r.ketQua, /^BO_QUA/)
    }
  })

  test('hiệu chỉnh idempotent, có lịch sử và hoàn tác được', async ({ assert }) => {
    const n = await taoNguoiDung()
    const id = await taoCu(n, LECH)
    const chay = async (viec: 'hieuChinh' | 'hoanTac') => {
      const [r] = await CfpDeadlineAuditService[viec]([id], n.user.id)
      return r.ketQua
    }
    assert.match(await chay('hieuChinh'), /^DA_SUA/)
    assert.deepEqual(await luuTrongDb(id), { goc: DUNG, ky: DUNG })
    assert.match(await chay('hieuChinh'), /^BO_QUA/)
    assert.match(await chay('hoanTac'), /^DA_HOAN_TAC/)
    assert.deepEqual(await luuTrongDb(id), { goc: LECH, ky: LECH })
    assert.match(await chay('hoanTac'), /^BO_QUA/)
    const lichSu = await CallForProposalAudit.query()
      .where('call_for_proposal_id', id)
      .orderBy('id', 'asc')
    assert.deepEqual(
      lichSu.map((a) => a.action),
      ['FIX_DEADLINE', 'UNDO_FIX_DEADLINE']
    )
  })

  test('command mặc định chỉ đọc, --apply cần --ids và --actor', async ({ assert }) => {
    const n = await taoNguoiDung()
    const id = await taoCu(n, LECH)
    // Kernel riêng: không quét các command khác trong commands/
    const ace = new Kernel(app)
    const docThoi = await ace.create(AuditCfpDeadline, [])
    await docThoi.exec()
    docThoi.assertSucceeded()
    const thieu = await ace.create(AuditCfpDeadline, ['--apply'])
    await thieu.exec()
    thieu.assertFailed()
    assert.deepEqual(await luuTrongDb(id), { goc: LECH, ky: LECH })

    const sua = await ace.create(AuditCfpDeadline, [
      '--apply',
      `--ids=${id}`,
      `--actor=${n.user.id}`,
    ])
    await sua.exec()
    sua.assertSucceeded()
    assert.deepEqual(await luuTrongDb(id), { goc: DUNG, ky: DUNG })
  })
})
