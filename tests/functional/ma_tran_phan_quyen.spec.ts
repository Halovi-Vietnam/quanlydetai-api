import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import User from '#models/user'
import Role from '#models/role'
import Permission from '#models/permission'
import RolePermission from '#models/role_permission'
import UserRoleAssignment from '#models/user_role_assignment'
import Idea from '#models/idea'
import Department from '#models/department'
import CouncilSession from '#models/council_session'
import SessionIdea from '#models/session_idea'
import SessionMember from '#models/session_member'
import CallForProposal from '#models/call_for_proposal'
import ProjectProposal from '#models/project_proposal'
import ProjectOutline from '#models/project_outline'
import ProjectOutlineDefenseSession from '#models/project_outline_defense_session'
import ScientificProfile from '#models/scientific_profile'

/** Quyền từng vai trò khi cấu hình đúng sheet 03_AUT_MaTranPhanQuyen,VT (chỉ các mã test này đụng tới) */
const Y_TUONG = ['idea.view', 'idea.create', 'idea.update', 'idea.submit', 'idea.delete']
const PKH = [
  ...['profile.view_all', 'profile.verify', 'idea.view', 'idea.review', 'council.view'],
  ...['council.create', 'council.update', 'cfp.view', 'cfp.create', 'cfp.update'],
  ...['project.review', 'project.contract_manage', 'project.liquidation', 'contract_template.view'],
]
const VAI_TRO = {
  ADMIN: [
    'profile.view_all',
    'idea.view',
    'council.view',
    'org_profile.view',
    'system_config.update',
  ],
  BGH: [
    ...['profile.view_all', 'idea.view', 'idea.approve', 'council.view', 'cfp.view', 'cfp.approve'],
    ...['project.approve', 'project.outline_approve', 'org_profile.view'],
  ],
  PKH_TP: [...PKH, 'council.propose_order'],
  PKH_CV: PKH,
  TK: ['profile.view_department', 'idea.view', 'project.assign_reviewer'],
  GV: [
    ...Y_TUONG,
    ...['cfp.view', 'project.view', 'project.create', 'project.update', 'project.submit'],
    'project.outline_manage',
  ],
  HD: ['council.score', 'project.blind_review_score'],
  TC_HC: ['profile.view_all', 'project.contract_publish', 'cfp.publish', 'org_profile.view'],
  KH_TC: ['profile.view_all', 'project.budget_confirm', 'project.liquidation', 'finance.view'],
  CSVC: ['profile.view_all', ...Y_TUONG, 'project.procurement_handle'],
  SV: [...Y_TUONG, 'cfp.view'],
}
type VaiTro = keyof typeof VAI_TRO
const TAT_CA = Object.keys(VAI_TRO) as VaiTro[]

let seq = 0

async function taoUser(codes: string[], departmentId: number | null = null) {
  const n = ++seq
  const user = await User.create({
    fullName: `Ma trận ${n}`,
    email: `ma-tran-${n}@example.test`,
    password: 'mat-khau',
    role: 'NCV',
    isActive: true,
    departmentId,
  })
  const role = await Role.create({ code: `MT_${n}`, name: `MT ${n}`, status: 'ACTIVE' })
  for (const code of ['profile.view_own', 'profile.update_own', ...codes]) {
    const [module, action] = code.split('.')
    const perm = await Permission.firstOrCreate(
      { code },
      { name: code, module, action, status: 'ACTIVE' }
    )
    await RolePermission.create({ roleId: role.id, permissionId: perm.id })
  }
  await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  const token = (await User.accessTokens.create(user, ['*'])).value!.release()
  return { user, token }
}

async function taoDeXuat(owner: User, status = 'SUBMITTED', cfpId: number | null = null) {
  return ProjectProposal.create({
    code: `MT-${++seq}`,
    title: 'Đề xuất',
    field: 'CNTT',
    level: 'TRUONG',
    year: 2026,
    durationMonths: 12,
    ownerId: owner.id,
    ownerName: owner.fullName,
    ownerUnit: 'Khoa',
    coAuthors: [],
    keywords: [],
    suitableLevels: [],
    objectives: 'Mục tiêu',
    summary: 'Tóm tắt',
    status,
    callForProposalId: cfpId,
  } as any)
}

async function taoYTuong(owner: User, status: string) {
  return Idea.create({
    code: `YT-MT-${++seq}`,
    title: 'Ý tưởng',
    summary: 'Tóm tắt',
    field: 'CNTT',
    suitableLevels: [],
    status,
    priority: 'MEDIUM',
    ownerId: owner.id,
    ownerName: owner.fullName,
    ownerUnit: 'Khoa',
  } as any)
}

test.group('Ma trận phân quyền', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function boiCanh() {
    const [khoaA, khoaB] = await Promise.all(
      ['A', 'B'].map((k) =>
        Department.create({
          code: `MT${k}${++seq}`,
          name: `Khoa ${k}`,
          type: 'FACULTY',
          displayOrder: 0,
          status: 'ACTIVE',
        } as any)
      )
    )
    const tk: Record<string, Awaited<ReturnType<typeof taoUser>>> = {}
    for (const vt of TAT_CA) tk[vt] = await taoUser(VAI_TRO[vt], vt === 'TK' ? khoaA.id : khoaB.id)
    // Chủ hồ sơ là một giảng viên khác, cùng khoa với TK
    const chu = await taoUser(VAI_TRO.GV, khoaA.id)
    return { tk: tk as Record<VaiTro, (typeof tk)[string]>, chu, khoaA }
  }

  /** Gọi một API bằng mọi vai trò; chỉ vai trò trong `duoc` không bị 403 */
  async function kiemTra(
    ctx: { client: any; assert: any },
    tk: Record<VaiTro, { token: string }>,
    ten: string,
    method: string,
    url: string,
    duoc: VaiTro[],
    body?: object
  ) {
    const sai: string[] = []
    for (const vt of TAT_CA) {
      const req = ctx.client[method](url).bearerToken(tk[vt].token)
      const res = await (body ? req.json(body) : req)
      const status = res.status()
      if (status >= 500)
        sai.push(`${vt} lỗi ${status}: ${JSON.stringify(res.body()).slice(0, 200)}`)
      else if ((status !== 403) !== duoc.includes(vt)) sai.push(`${vt} nhận ${status}`)
    }
    ctx.assert.deepEqual(sai, [], `${ten}: ${method.toUpperCase()} ${url}`)
  }

  test('dòng 1: hồ sơ khoa học theo phạm vi', async (ctx) => {
    const { tk, chu } = await boiCanh()
    const hs = await ScientificProfile.create({
      userId: chu.user.id,
      fullName: 'Chủ',
      workEmail: `hs-${++seq}@example.test`,
      organization: 'Trường',
      status: 'DRAFT',
    } as any)
    const nguoiNgoai = await ScientificProfile.create({
      userId: tk.SV.user.id,
      fullName: 'Ngoài khoa',
      workEmail: `hs-${++seq}@example.test`,
      organization: 'Trường',
      status: 'DRAFT',
    } as any)
    const toanTruong: VaiTro[] = ['ADMIN', 'BGH', 'PKH_TP', 'PKH_CV', 'TC_HC', 'KH_TC', 'CSVC']
    await kiemTra(ctx, tk, '1', 'get', `/api/profiles/${hs.id}`, [...toanTruong, 'TK'])
    await kiemTra(ctx, tk, '1', 'get', `/api/kpis/teachers/${hs.id}`, [...toanTruong, 'TK'])

    const ngoai = await ctx.client.get(`/api/profiles/${nguoiNgoai.id}`).bearerToken(tk.TK.token)
    ngoai.assertStatus(403)
    const ds = await ctx.client.get('/api/profiles?perPage=100').bearerToken(tk.TK.token)
    ds.assertStatus(200)
    ctx.assert.deepEqual(
      ds.body().data.map((r: any) => Number(r.id)),
      [Number(hs.id)]
    )
  })

  test('dòng 1: hội đồng chỉ xem hồ sơ người mình xét', async ({ client }) => {
    const { tk, chu } = await boiCanh()
    const hs = await ScientificProfile.create({
      userId: chu.user.id,
      fullName: 'Chủ',
      workEmail: `hs-${++seq}@example.test`,
      organization: 'Trường',
      status: 'DRAFT',
    } as any)
    const url = `/api/profiles/${hs.id}`
    ;(await client.get(url).bearerToken(tk.HD.token)).assertStatus(403)
    const phien = await CouncilSession.create({
      code: `P${++seq}`,
      title: 'Phiên',
      year: 2026,
      status: 'OPEN',
      createdById: tk.PKH_CV.user.id,
      createdByName: 'PKH',
    } as any)
    const yTuong = await taoYTuong(chu.user, 'APPROVED_INTERNAL')
    await SessionIdea.create({
      sessionId: phien.id,
      ideaId: yTuong.id,
      ideaCode: yTuong.code,
      ideaTitle: yTuong.title,
      ownerName: 'Chủ',
      ownerUnit: 'Khoa',
      field: 'CNTT',
    } as any)
    await SessionMember.create({
      sessionId: phien.id,
      memberId: tk.HD.user.id,
      memberName: 'HD',
      roleInCouncil: 'UY_VIEN',
    } as any)
    ;(await client.get(url).bearerToken(tk.HD.token)).assertStatus(200)
  })

  test('dòng 5: tạo và sửa ý tưởng', async (ctx) => {
    const { tk, chu } = await boiCanh()
    const nop: VaiTro[] = ['GV', 'CSVC', 'SV']
    await kiemTra(ctx, tk, '5', 'post', '/api/ideas', nop, {})
    const y = await taoYTuong(chu.user, 'SUBMITTED')
    await kiemTra(
      ctx,
      tk,
      '5',
      'put',
      `/api/ideas/${y.id}/council-result`,
      ['PKH_TP', 'PKH_CV'],
      {}
    )
  })

  test('dòng 6: phiên hội đồng chỉ người liên quan xem', async (ctx) => {
    const { tk } = await boiCanh()
    const phien = await CouncilSession.create({
      code: `P${++seq}`,
      title: 'Phiên',
      year: 2026,
      status: 'OPEN',
      createdById: tk.PKH_CV.user.id,
      createdByName: 'PKH',
    } as any)
    await SessionMember.create({
      sessionId: phien.id,
      memberId: tk.HD.user.id,
      memberName: 'HD',
      roleInCouncil: 'UY_VIEN',
    } as any)
    const xem: VaiTro[] = ['ADMIN', 'BGH', 'PKH_TP', 'PKH_CV', 'HD']
    for (const duoi of ['', '/members', '/ideas', '/results', '/stats']) {
      await kiemTra(ctx, tk, '6', 'get', `/api/council-sessions/${phien.id}${duoi}`, xem)
    }
  })

  test('dòng 7, 8: phê duyệt đặt hàng và mời thuyết minh', async (ctx) => {
    const { tk, chu } = await boiCanh()
    const y = await taoYTuong(chu.user, 'PROPOSED_FOR_ORDER')
    const url = `/api/ideas/${y.id}/kanban-status`
    await kiemTra(ctx, tk, '7', 'patch', url, ['BGH'], { status: 'APPROVED_FOR_ORDER' })
    const y2 = await taoYTuong(chu.user, 'APPROVED_INTERNAL')
    await kiemTra(ctx, tk, '7', 'post', `/api/ideas/${y2.id}/propose-order`, ['PKH_TP'], {})
    const y3 = await taoYTuong(chu.user, 'SUBMITTED')
    await kiemTra(
      ctx,
      tk,
      '8',
      'post',
      `/api/ideas/${y3.id}/invite-outline`,
      ['PKH_TP', 'PKH_CV'],
      {}
    )
  })

  test('dòng 8, 10: thông báo chưa phát hành', async (ctx) => {
    const { tk } = await boiCanh()
    const cfp = await CallForProposal.create({
      title: 'Thông báo',
      status: 'DRAFT',
      createdBy: tk.PKH_CV.user.id,
      periodKind: 'ACADEMIC',
      periodLabel: '2026',
      levels: ['TRUONG'],
      projectProcessTypeIds: [],
      attachmentUrls: [],
      requireUnitReview: true,
      deadlineAt: DateTime.now().plus({ days: 30 }),
    } as any)
    const xuLy: VaiTro[] = ['BGH', 'PKH_TP', 'PKH_CV']
    for (const duoi of ['', '/audits', '/proposals']) {
      await kiemTra(ctx, tk, '10', 'get', `/api/call-for-proposals/${cfp.id}${duoi}`, xuLy)
    }
    await cfp.merge({ status: 'PUBLISHED' } as any).save()
    await kiemTra(ctx, tk, '8', 'get', `/api/call-for-proposals/${cfp.id}`, [...xuLy, 'GV', 'SV'])
  })

  test('dòng 11, 12, 17, 21: chỉ giảng viên nộp đề xuất, đăng ký, thuyết minh', async (ctx) => {
    const { tk, chu } = await boiCanh()
    const gv: VaiTro[] = ['GV']
    await kiemTra(ctx, tk, '11', 'post', '/api/project-proposals', gv, {})
    await kiemTra(ctx, tk, '11', 'post', '/api/proposal-registrations', gv, {})

    // Kể cả là chủ hồ sơ thì vai trò khác cũng không thao tác được
    for (const vt of ['SV', 'CSVC', 'TC_HC'] as VaiTro[]) {
      const p = await taoDeXuat(tk[vt].user)
      const tm = await ProjectOutline.create({
        projectProposalId: p.id,
        code: `TM-${++seq}`,
        title: 'TM',
        ownerId: tk[vt].user.id,
        ownerName: 'x',
        status: 'THUYETMINH_DRAFT',
      } as any)
      for (const [m, url] of [
        ['put', `/api/project-proposals/${p.id}`],
        ['post', `/api/project-proposals/${p.id}/submit`],
        ['post', `/api/project-proposals/${p.id}/withdraw`],
        ['delete', `/api/project-proposals/${p.id}`],
        ['post', `/api/project-outlines/from-proposal/${p.id}`],
        ['put', `/api/project-outlines/${tm.id}`],
        ['post', `/api/project-outlines/${tm.id}/submit`],
        ['post', `/api/project-outlines/${tm.id}/submit-revision`],
      ] as const) {
        const res = await (ctx.client as any)[m](url).bearerToken(tk[vt].token).json({})
        ctx.assert.equal(res.status(), 403, `${vt} ${m} ${url}`)
      }
    }

    const cuaChu = await taoDeXuat(chu.user)
    const rut = await ctx.client
      .post(`/api/project-proposals/${cuaChu.id}/withdraw`)
      .bearerToken(chu.token)
    rut.assertStatus(200)
  })

  test('dòng 11, 13: đề xuất của người khác', async (ctx) => {
    const { tk, chu } = await boiCanh()
    const p = await taoDeXuat(chu.user)
    const xem: VaiTro[] = ['BGH', 'PKH_TP', 'PKH_CV', 'TK']
    for (const duoi of ['', '/audits', '/members']) {
      await kiemTra(ctx, tk, '11', 'get', `/api/project-proposals/${p.id}${duoi}`, xem)
    }
    ;(await ctx.client.get(`/api/project-proposals/${p.id}`).bearerToken(chu.token)).assertStatus(
      200
    )
  })

  test('dòng 23, 24, 26-28, 32, 33: nhiệm vụ của người khác', async (ctx) => {
    const { tk, chu } = await boiCanh()
    const p = await taoDeXuat(chu.user, 'DUOC_CHON')
    const tm = await ProjectOutline.create({
      projectProposalId: p.id,
      code: `TM-${++seq}`,
      title: 'TM',
      ownerId: chu.user.id,
      ownerName: 'x',
      status: 'SAN_SANG_THUC_HIEN',
      module5Opened: true,
      executionStatus: 'DANG_THUC_HIEN',
    } as any)
    const lanhDao: VaiTro[] = ['BGH', 'PKH_TP', 'PKH_CV']
    const M = '/api/module56'
    const bang: Array<[string, string, VaiTro[]]> = [
      ['26', `${M}/payments?outlineId=${tm.id}`, [...lanhDao, 'KH_TC']],
      ['26', `${M}/budget/${tm.id}`, [...lanhDao, 'TC_HC', 'KH_TC', 'CSVC']],
      ['27', `${M}/progress?outlineId=${tm.id}`, [...lanhDao, 'TK', 'KH_TC']],
      ['28', `${M}/adjustments?outlineId=${tm.id}`, [...lanhDao, 'TK']],
      ['32', `${M}/final/${tm.id}`, [...lanhDao, 'TC_HC', 'KH_TC']],
      ['36', `${M}/procurements?outlineId=${tm.id}`, [...lanhDao, 'KH_TC', 'CSVC']],
    ]
    for (const [dong, url, duoc] of bang) {
      await kiemTra(ctx, tk, dong, 'get', url, duoc)
      ;(await ctx.client.get(url).bearerToken(chu.token)).assertStatus(200)
    }
    const hopDong = await ctx.client
      .get('/api/project-contracts?scope=all')
      .bearerToken(tk.TC_HC.token)
    hopDong.assertStatus(200)
  })

  test('dòng 20: xem và mở khóa biên bản thẩm định', async (ctx) => {
    const { tk, chu } = await boiCanh()
    const p = await taoDeXuat(chu.user, 'DUOC_CHON')
    const tm = await ProjectOutline.create({
      projectProposalId: p.id,
      code: `TM-${++seq}`,
      title: 'TM',
      ownerId: chu.user.id,
      ownerName: 'x',
      status: 'BAOVE_PENDING',
    } as any)
    const phien = await ProjectOutlineDefenseSession.create({
      projectOutlineId: tm.id,
      title: 'Phiên thẩm định',
      status: 'DRAFT',
      meetingMode: 'IN_PERSON',
      meetingAt: DateTime.now(),
      createdBy: tk.PKH_CV.user.id,
    } as any)
    const url = `/api/project-outline-defenses/${phien.id}`
    const xem: VaiTro[] = ['ADMIN', 'BGH', 'PKH_TP', 'PKH_CV']
    await kiemTra(ctx, tk, '20', 'get', url, [...xem, 'TC_HC'])
    await kiemTra(ctx, tk, '20', 'get', `${url}/minutes`, xem)
    const moKhoa: VaiTro[] = ['ADMIN', 'PKH_TP', 'PKH_CV']
    await kiemTra(ctx, tk, '20', 'post', `${url}/reopen-minutes`, moKhoa, {})
  })

  test('thêm sinh viên: tài khoản mới chỉ nhận vai trò SV', async ({ client, assert }) => {
    await Role.firstOrCreate({ code: 'SV' }, { name: 'Sinh viên', status: 'ACTIVE' })
    const admin = await taoUser(['personal_profile.create'])
    const email = `sv-moi-${++seq}@example.test`
    const res = await client
      .post('/api/admin/students')
      .bearerToken(admin.token)
      .json({ studentCode: `MTSV${seq}`, fullName: 'Sinh viên mới', schoolEmail: email })
    res.assertStatus(201)
    const user = await User.findByOrFail('email', email)
    const vaiTro = await UserRoleAssignment.query().where('user_id', user.id).preload('role')
    assert.deepEqual(
      vaiTro.map((v) => v.role.code),
      ['SV']
    )
  })

  test('dòng 34: chỉ người duyệt kết quả NCKH được tính lại KPI', async ({ client }) => {
    const goi = (token: string) =>
      client.post('/api/kpis/recalculate').bearerToken(token).json({ academic_year: '1990-1991' })
    for (const quyen of ['profile.view_all', 'profile.verify']) {
      const u = await taoUser([quyen])
      ;(await goi(u.token)).assertStatus(403)
    }
    const admin = await taoUser(['publication.approve'])
    ;(await goi(admin.token)).assertStatus(200)
  })

  test('file đính kèm, hợp đồng, biên bản chỉ tải được khi đã đăng nhập', async ({ client, assert }) => {
    const u = await taoUser([])
    const me = await client.get('/api/auth/me').bearerToken(u.token)
    const cookie = [me.headers()['set-cookie']].flat().find((c: string) => c.startsWith('khcn-file='))!
    assert.match(cookie, /HttpOnly/i)
    const gui = cookie.split(';')[0]
    for (const url of [
      '/storage/profile-attachments/khong-co.pdf',
      '/storage/contract-templates/khong-co.docx',
      '/storage/project-contracts/khong-co.docx',
      '/uploads/selection-minutes/khong-co.html',
      '/uploads/defense-minutes/khong-co.html',
    ]) {
      ;(await client.get(url)).assertStatus(401)
      // Qua được bước đăng nhập nên mới tới bước tìm file
      ;(await client.get(url).header('cookie', gui)).assertStatus(404)
    }
    // Cookie chỉ dùng cho file, không thay được token khi gọi API
    ;(await client.get('/api/auth/me').header('cookie', gui)).assertStatus(401)
    // Đăng xuất thì cookie cũ hết tác dụng
    ;(await client.post('/api/auth/logout').bearerToken(u.token)).assertStatus(200)
    ;(await client.get('/uploads/defense-minutes/khong-co.html').header('cookie', gui)).assertStatus(401)
  })

  test('dòng 37, 38: thông tin trường và sao lưu', async (ctx) => {
    const { tk } = await boiCanh()
    await kiemTra(ctx, tk, '37', 'get', '/api/admin/school-profile', ['ADMIN', 'BGH', 'TC_HC'])
    await kiemTra(ctx, tk, '38', 'get', '/api/admin/backups', ['ADMIN'])
  })
})
