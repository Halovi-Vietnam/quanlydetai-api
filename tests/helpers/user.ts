import User from '#models/user'
import Role from '#models/role'
import Permission from '#models/permission'
import RolePermission from '#models/role_permission'
import UserRoleAssignment from '#models/user_role_assignment'

let seq = 0

/** Số không trùng trong một lần chạy test. */
export const soMoi = () => ++seq

/** Tạo user có đúng các quyền truyền vào, kèm token đăng nhập. */
export async function taoUser(codes: string[] = []) {
  const n = soMoi()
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
