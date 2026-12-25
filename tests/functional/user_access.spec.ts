import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Role from '#models/role'
import Permission from '#models/permission'
import RolePermission from '#models/role_permission'
import UserRoleAssignment from '#models/user_role_assignment'
import SystemConfig from '#models/system_config'
import IamUserService from '#services/iam_user_service'

let seq = 0

/** Tạo user có đúng các quyền truyền vào, kèm token đăng nhập. */
async function taoUser(codes: string[] = []) {
  const n = ++seq
  const user = await User.create({
    fullName: `Test ${n}`,
    email: `access-${n}@example.test`,
    password: 'mat-khau-cu',
    role: 'NCV',
    isActive: true,
  })
  if (codes.length) {
    const role = await Role.create({ code: `TEST_${n}`, name: `Test ${n}`, status: 'ACTIVE' })
    for (const code of codes) {
      const [module, action] = code.split('.')
      const perm = await Permission.firstOrCreate(
        { code },
        { name: code, module, action: action ?? module, status: 'ACTIVE' }
      )
      await RolePermission.create({ roleId: role.id, permissionId: perm.id })
    }
    await UserRoleAssignment.create({ userId: user.id, roleId: role.id, isActive: true })
  }
  return { user, token: await capToken(user) }
}

async function capToken(user: User) {
  const token = await User.accessTokens.create(user, ['*'])
  return token.value!.release()
}

async function soToken(user: User) {
  const rows = await db.from('auth_access_tokens').where('tokenable_id', user.id)
  return rows.length
}

test.group('Quyền trên /api/users và /api/admin/configs', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('chỉ có user.view: xem được, không tạo/sửa/khóa được', async ({ client, assert }) => {
    const { token } = await taoUser(['user.view'])
    const { user: khac } = await taoUser()

    const xem = await client.get('/api/users').bearerToken(token)
    xem.assertStatus(200)

    const tao = await client.post('/api/users').bearerToken(token).json({
      email: 'moi@example.test',
      password: 'mat-khau',
      fullName: 'Moi',
      role: 'ADMIN',
    })
    tao.assertStatus(403)
    const sua = await client.put(`/api/users/${khac.id}`).bearerToken(token).json({ role: 'ADMIN' })
    sua.assertStatus(403)
    const khoa = await client.delete(`/api/users/${khac.id}`).bearerToken(token)
    khoa.assertStatus(403)

    await khac.refresh()
    assert.equal(khac.role, 'NCV')
    assert.isTrue(khac.isActive)
  })

  test('user.update không đủ để đổi role hoặc khóa tài khoản', async ({ client, assert }) => {
    const { token } = await taoUser(['user.update'])
    const { user: khac } = await taoUser()
    const url = `/api/users/${khac.id}`

    const doiTen = await client
      .put(url)
      .bearerToken(token)
      .json({ fullName: 'Ten Moi', role: 'NCV' })
    doiTen.assertStatus(200)
    const doiRole = await client.put(url).bearerToken(token).json({ role: 'ADMIN' })
    doiRole.assertStatus(403)
    const khoa = await client.put(url).bearerToken(token).json({ isActive: false })
    khoa.assertStatus(403)

    await khac.refresh()
    assert.equal(khac.fullName, 'Ten Moi')
    assert.equal(khac.role, 'NCV')
    assert.isTrue(khac.isActive)
  })

  test('đủ quyền thì đổi role và khóa được', async ({ client, assert }) => {
    const { token } = await taoUser(['user.update', 'user.assign_role', 'user.change_status'])
    const { user: khac } = await taoUser()
    const res = await client
      .put(`/api/users/${khac.id}`)
      .bearerToken(token)
      .json({ role: 'PHONG_KH', isActive: false })
    res.assertStatus(200)
    await khac.refresh()
    assert.equal(khac.role, 'PHONG_KH')
    assert.isFalse(khac.isActive)
  })

  test('user.create chỉ tạo được role mặc định', async ({ client }) => {
    const { token } = await taoUser(['user.create'])
    const body = { email: 'tao@example.test', password: 'mat-khau', fullName: 'Tao' }
    const admin = await client
      .post('/api/users')
      .bearerToken(token)
      .json({ ...body, role: 'ADMIN' })
    admin.assertStatus(403)
    const ncv = await client
      .post('/api/users')
      .bearerToken(token)
      .json({ ...body, role: 'NCV' })
    ncv.assertStatus(201)
  })

  test('sửa cấu hình cần quyền *', async ({ client }) => {
    await SystemConfig.create({ key: 'test.key', value: 'a' })
    const { token: tokenXem } = await taoUser(['user.view'])
    const { token: tokenAdmin } = await taoUser(['*', 'user.view'])
    const url = '/api/admin/configs/test.key'

    const xem = await client.get(url).bearerToken(tokenXem)
    xem.assertStatus(200)
    const suaBiChan = await client.put(url).bearerToken(tokenXem).json({ value: 'b' })
    suaBiChan.assertStatus(403)
    const sua = await client.put(url).bearerToken(tokenAdmin).json({ value: 'b' })
    sua.assertStatus(200)
  })
})

test.group('Gán vai trò qua /api/admin/users', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const taoRole = () => {
    const n = ++seq
    return Role.create({ code: `TEST_${n}`, name: `Test ${n}`, status: 'ACTIVE' })
  }
  const layRole = async (userId: number) => {
    const rows = await UserRoleAssignment.query().where('user_id', userId)
    return rows.map((r) => ({ roleId: Number(r.roleId), isActive: r.isActive }))
  }

  test('tạo user kèm vai trò cần user.assign_role', async ({ client, assert }) => {
    const role = await taoRole()
    const { token } = await taoUser(['user.create'])
    const { token: tokenDu } = await taoUser(['user.create', 'user.assign_role'])
    const body = {
      email: 'iam@example.test',
      password: 'Mat-khau-1',
      confirmPassword: 'Mat-khau-1',
      fullName: 'Iam',
    }
    const url = '/api/admin/users'

    const biChan = await client
      .post(url)
      .bearerToken(token)
      .json({ ...body, roleIds: [role.id] })
    biChan.assertStatus(403)
    assert.isNull(await User.findBy('email', body.email))

    const khongRole = await client
      .post(url)
      .bearerToken(token)
      .json({ ...body, roleIds: [] })
    khongRole.assertStatus(201)
    const duQuyen = await client
      .post(url)
      .bearerToken(tokenDu)
      .json({ ...body, email: 'iam2@example.test', roleIds: [role.id] })
    duQuyen.assertStatus(201)
  })

  test('sửa user không tự đổi được vai trò, vẫn sửa được thông tin', async ({ client, assert }) => {
    const [cu, moi] = [await taoRole(), await taoRole()]
    const { token } = await taoUser(['user.update'])
    const { user: khac } = await taoUser()
    await UserRoleAssignment.create({ userId: khac.id, roleId: cu.id, isActive: false })
    const url = `/api/admin/users/${khac.id}`

    for (const field of ['roleIds', 'role_ids']) {
      const biChan = await client
        .put(url)
        .bearerToken(token)
        .json({ fullName: 'Khong Luu', [field]: [cu.id, moi.id] })
      biChan.assertStatus(403)
    }
    const goHet = await client.put(url).bearerToken(token).json({ roleIds: [] })
    goHet.assertStatus(403)

    const giuNguyen = await client
      .put(url)
      .bearerToken(token)
      .json({ fullName: 'Ten Moi', roleIds: [cu.id] })
    giuNguyen.assertStatus(200)
    await khac.refresh()
    assert.equal(khac.fullName, 'Ten Moi')
    // Gửi lại đúng vai trò cũ không được kích hoạt lại vai trò đang tắt
    assert.deepEqual(await layRole(khac.id), [{ roleId: Number(cu.id), isActive: false }])
  })

  test('có user.assign_role thì đổi được vai trò', async ({ client, assert }) => {
    const role = await taoRole()
    const { token } = await taoUser(['user.update', 'user.assign_role'])
    const { user: khac } = await taoUser()
    const res = await client
      .put(`/api/admin/users/${khac.id}`)
      .bearerToken(token)
      .json({ roleIds: [role.id] })
    res.assertStatus(200)
    assert.deepEqual(await layRole(khac.id), [{ roleId: Number(role.id), isActive: true }])
  })
})

test.group('Phiên đăng nhập của tài khoản bị khóa', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('tài khoản bị khóa bị chặn dù token còn hạn', async ({ client }) => {
    const { user, token } = await taoUser()
    const truoc = await client.get('/api/auth/me').bearerToken(token)
    truoc.assertStatus(200)
    // Khóa thẳng trong DB, không qua model, nên token vẫn còn
    await db.from('users').where('id', user.id).update({ is_active: false })
    const sau = await client.get('/api/auth/me').bearerToken(token)
    sau.assertStatus(401)
  })

  test('khóa tài khoản thì xóa token, mở lại không dùng được token cũ', async ({
    client,
    assert,
  }) => {
    const { user, token } = await taoUser()
    await IamUserService.changeStatus(user.id, false)
    assert.equal(await soToken(user), 0)
    await IamUserService.changeStatus(user.id, true)
    const res = await client.get('/api/auth/me').bearerToken(token)
    res.assertStatus(401)
  })

  test('đặt lại mật khẩu thì xóa token của đúng người đó', async ({ client, assert }) => {
    const { user, token } = await taoUser()
    const { token: tokenKhac } = await taoUser()
    await IamUserService.resetPassword(user.id, 'mat-khau-moi')
    assert.equal(await soToken(user), 0)
    const cu = await client.get('/api/auth/me').bearerToken(token)
    cu.assertStatus(401)
    const khac = await client.get('/api/auth/me').bearerToken(tokenKhac)
    khac.assertStatus(200)
    const dangNhap = await client
      .post('/api/auth/login')
      .json({ email: user.email, password: 'mat-khau-moi' })
    dangNhap.assertStatus(200)
  })

  test('sửa thông tin khác không làm mất phiên', async ({ assert }) => {
    const { user } = await taoUser()
    await IamUserService.update(user.id, { fullName: 'Ten Khac' })
    assert.equal(await soToken(user), 1)
  })
})
