import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Role from '#models/role'
import Permission from '#models/permission'
import RolePermission from '#models/role_permission'
import UserRoleAssignment from '#models/user_role_assignment'
import CouncilSession from '#models/council_session'

test.group('POST/PUT /api/council-sessions — phân quyền (M2-PQ-05)', (group) => {
  const runId = Date.now()
  const createdUserIds: number[] = []
  const createdRoleIds: number[] = []
  const createdPermissionIds: number[] = []
  const createdSessionIds: number[] = []

  async function ensurePermission(code: string): Promise<Permission> {
    const existing = await Permission.query().where('code', code).first()
    if (existing) return existing
    const [module, action] = code.split('.')
    const created = await Permission.create({
      code,
      name: `Test ${code}`,
      module: module || 'council',
      action: action || code,
      status: 'ACTIVE',
    })
    createdPermissionIds.push(created.id)
    return created
  }

  async function createTestUser(
    label: string,
    opts: { permissionCodes?: string[]; useExistingRoleCode?: string; userRole?: User['role'] } = {}
  ) {
    const user = await User.create({
      fullName: `M2PQ05 ${label}`,
      email: `m2pq05.${label}.${runId}@test.local`,
      password: 'Password@123',
      role: opts.userRole ?? 'NCV',
      isActive: true,
    })
    createdUserIds.push(user.id)

    if (opts.useExistingRoleCode) {
      let role = await Role.query().where('code', opts.useExistingRoleCode).first()
      if (!role) {
        role = await Role.create({
          code: opts.useExistingRoleCode,
          name: opts.useExistingRoleCode,
          status: 'ACTIVE',
        })
        createdRoleIds.push(role.id)
      }
      await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
    } else if (opts.permissionCodes && opts.permissionCodes.length > 0) {
      const role = await Role.create({
        code: `TEST_M2PQ05_${label.toUpperCase()}_${runId}`,
        name: `Test M2PQ05 ${label}`,
        status: 'ACTIVE',
      })
      createdRoleIds.push(role.id)
      for (const code of opts.permissionCodes) {
        const perm = await ensurePermission(code)
        await RolePermission.create({ roleId: role.id, permissionId: perm.id })
      }
      await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
    }

    const token = await User.accessTokens.create(user)
    return { user, token: token.value!.release() }
  }

  async function countSessions(): Promise<number> {
    const row = await CouncilSession.query().count('* as total').first()
    return Number(row?.$extras.total ?? 0)
  }

  group.teardown(async () => {
    if (createdSessionIds.length > 0) {
      await CouncilSession.query().whereIn('id', createdSessionIds).delete()
    }
    if (createdUserIds.length > 0) {
      await db.from('auth_access_tokens').whereIn('tokenable_id', createdUserIds).delete()
      await UserRoleAssignment.query().whereIn('user_id', createdUserIds).delete()
      await User.query().whereIn('id', createdUserIds).delete()
    }
    if (createdRoleIds.length > 0) {
      await RolePermission.query().whereIn('role_id', createdRoleIds).delete()
      await Role.query().whereIn('id', createdRoleIds).delete()
    }
    if (createdPermissionIds.length > 0) {
      await Permission.query().whereIn('id', createdPermissionIds).delete()
    }
  })

  test('không có quyền → POST trả 403 và không tạo dữ liệu', async ({ client, assert }) => {
    const { token } = await createTestUser('no_perm')
    const before = await countSessions()
    const res = await client
      .post('/api/council-sessions')
      .header('Authorization', `Bearer ${token}`)
      .json({ title: `[M2-PQ-05] no_perm ${runId}`, year: 2026 })
    res.assertStatus(403)
    assert.equal(await countSessions(), before)
  })

  test('chỉ có council.view → POST trả 403 và không tạo dữ liệu', async ({ client, assert }) => {
    const { token } = await createTestUser('view_only', { permissionCodes: ['council.view'] })
    const before = await countSessions()
    const res = await client
      .post('/api/council-sessions')
      .header('Authorization', `Bearer ${token}`)
      .json({ title: `[M2-PQ-05] view_only ${runId}`, year: 2026 })
    res.assertStatus(403)
    assert.equal(await countSessions(), before)
  })

  test('chỉ có council.update → POST trả 403 và không tạo dữ liệu', async ({ client, assert }) => {
    const { token } = await createTestUser('update_only', { permissionCodes: ['council.update'] })
    const before = await countSessions()
    const res = await client
      .post('/api/council-sessions')
      .header('Authorization', `Bearer ${token}`)
      .json({ title: `[M2-PQ-05] update_only ${runId}`, year: 2026 })
    res.assertStatus(403)
    assert.equal(await countSessions(), before)
  })

  test('chỉ có council.create → POST trả 201 và PUT trả 403', async ({ client, assert }) => {
    const { token } = await createTestUser('create_only', { permissionCodes: ['council.create'] })
    const createRes = await client
      .post('/api/council-sessions')
      .header('Authorization', `Bearer ${token}`)
      .json({ title: `[M2-PQ-05] create_only ${runId}`, year: 2026 })
    createRes.assertStatus(201)
    const id = Number(createRes.body().data?.id)
    assert.isAbove(id, 0)
    createdSessionIds.push(id)

    const updateRes = await client
      .put(`/api/council-sessions/${id}`)
      .header('Authorization', `Bearer ${token}`)
      .json({ title: `[M2-PQ-05] create_only_edited ${runId}` })
    updateRes.assertStatus(403)
  })

  test('có council.create và council.update → POST trả 201 và PUT trả 200', async ({
    client,
    assert,
  }) => {
    const { token } = await createTestUser('create_update', {
      permissionCodes: ['council.create', 'council.update'],
    })
    const createRes = await client
      .post('/api/council-sessions')
      .header('Authorization', `Bearer ${token}`)
      .json({ title: `[M2-PQ-05] create_update ${runId}`, year: 2026 })
    createRes.assertStatus(201)
    const id = Number(createRes.body().data?.id)
    assert.isAbove(id, 0)
    createdSessionIds.push(id)

    const newTitle = `[M2-PQ-05] create_update_edited ${runId}`
    const updateRes = await client
      .put(`/api/council-sessions/${id}`)
      .header('Authorization', `Bearer ${token}`)
      .json({ title: newTitle })
    updateRes.assertStatus(200)
    assert.equal(updateRes.body().data?.title, newTitle)
  })

  test('giảng viên thông thường → POST trả 403 và không tạo dữ liệu', async ({
    client,
    assert,
  }) => {
    const { token } = await createTestUser('lecturer', {
      permissionCodes: ['idea.view', 'idea.create', 'council.score'],
      userRole: 'NCV',
    })
    const before = await countSessions()
    const res = await client
      .post('/api/council-sessions')
      .header('Authorization', `Bearer ${token}`)
      .json({ title: `[M2-PQ-05] lecturer ${runId}`, year: 2026 })
    res.assertStatus(403)
    assert.equal(await countSessions(), before)
  })

  test('super admin → POST trả 201 và PUT trả 200', async ({ client, assert }) => {
    const { token } = await createTestUser('super_admin', {
      useExistingRoleCode: 'SUPER_ADMIN',
      userRole: 'ADMIN',
    })
    const createRes = await client
      .post('/api/council-sessions')
      .header('Authorization', `Bearer ${token}`)
      .json({ title: `[M2-PQ-05] super_admin ${runId}`, year: 2026 })
    createRes.assertStatus(201)
    const id = Number(createRes.body().data?.id)
    assert.isAbove(id, 0)
    createdSessionIds.push(id)

    const newTitle = `[M2-PQ-05] super_admin_edited ${runId}`
    const updateRes = await client
      .put(`/api/council-sessions/${id}`)
      .header('Authorization', `Bearer ${token}`)
      .json({ title: newTitle })
    updateRes.assertStatus(200)
    assert.equal(updateRes.body().data?.title, newTitle)
  })

  test('chỉ có council.view → xem được mọi phiên và phiếu chấm, không sửa hay mở phiên', async ({
    client,
    assert,
  }) => {
    const owner = await createTestUser('session_owner')
    const session = await CouncilSession.create({
      code: `M2PQ05-${runId}`,
      title: `[M2-PQ-05] view_all ${runId}`,
      year: 2026,
      status: 'DRAFT',
      createdById: owner.user.id,
      createdByName: owner.user.fullName,
      memberCount: 0,
      ideaCount: 0,
    })
    createdSessionIds.push(session.id)
    const xem = async (token: string) => {
      const list = await client
        .get('/api/council-sessions')
        .qs({ keyword: session.code })
        .header('Authorization', `Bearer ${token}`)
      const scores = await client
        .get(`/api/council-sessions/${session.id}/ideas/1/scores`)
        .header('Authorization', `Bearer ${token}`)
      return { soPhien: list.body().data.length, phieu: scores.status() }
    }

    const viewer = await createTestUser('viewer', { permissionCodes: ['council.view'] })
    assert.deepEqual(await xem(viewer.token), { soPhien: 1, phieu: 200 })
    const put = await client
      .put(`/api/council-sessions/${session.id}`)
      .header('Authorization', `Bearer ${viewer.token}`)
      .json({ title: 'x' })
    put.assertStatus(403)
    const open = await client
      .post(`/api/council-sessions/${session.id}/open`)
      .header('Authorization', `Bearer ${viewer.token}`)
    open.assertStatus(403)

    // Người chỉ chấm điểm và không thuộc phiên thì không thấy phiên
    const scorer = await createTestUser('scorer', { permissionCodes: ['council.score'] })
    assert.deepEqual(await xem(scorer.token), { soPhien: 0, phieu: 403 })
  })
})
