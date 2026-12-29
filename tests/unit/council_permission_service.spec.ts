import { test } from '@japa/runner'
import type User from '#models/user'
import CouncilPermissionService from '#services/council_permission_service'
import PermissionService from '#services/permission_service'

function mockUser(id: number): User {
  return { id } as User
}

test.group('CouncilPermissionService — phân quyền độc lập (M2-PQ-05)', (group) => {
  const originalGetUserPermissions = PermissionService.getUserPermissions.bind(PermissionService)
  let mockedPerms: Record<number, string[]> = {}

  group.setup(() => {
    PermissionService.getUserPermissions = async (userId: number) => mockedPerms[userId] ?? []
  })

  group.teardown(() => {
    PermissionService.getUserPermissions = originalGetUserPermissions
  })

  test('không có quyền nào → không xem, không tạo, không cập nhật', async ({ assert }) => {
    mockedPerms = { 1: [] }
    const user = mockUser(1)
    assert.isFalse(await CouncilPermissionService.canViewCouncil(user))
    assert.isFalse(await CouncilPermissionService.canCreateCouncil(user))
    assert.isFalse(await CouncilPermissionService.canUpdateCouncil(user))
    assert.isFalse(await CouncilPermissionService.canManageCouncil(user))
  })

  test('chỉ có council.view → chỉ xem, không tạo, không cập nhật', async ({ assert }) => {
    mockedPerms = { 2: ['council.view'] }
    const user = mockUser(2)
    assert.isTrue(await CouncilPermissionService.canViewCouncil(user))
    assert.isFalse(await CouncilPermissionService.canCreateCouncil(user))
    assert.isFalse(await CouncilPermissionService.canUpdateCouncil(user))
    assert.isFalse(await CouncilPermissionService.canManageCouncil(user))
  })

  test('chỉ có council.update → chỉ cập nhật, không được tạo', async ({ assert }) => {
    mockedPerms = { 3: ['council.update'] }
    const user = mockUser(3)
    assert.isFalse(await CouncilPermissionService.canViewCouncil(user))
    assert.isFalse(await CouncilPermissionService.canCreateCouncil(user))
    assert.isTrue(await CouncilPermissionService.canUpdateCouncil(user))
    assert.isTrue(await CouncilPermissionService.canManageCouncil(user))
  })

  test('chỉ có council.create → chỉ tạo, không được cập nhật', async ({ assert }) => {
    mockedPerms = { 4: ['council.create'] }
    const user = mockUser(4)
    assert.isFalse(await CouncilPermissionService.canViewCouncil(user))
    assert.isTrue(await CouncilPermissionService.canCreateCouncil(user))
    assert.isFalse(await CouncilPermissionService.canUpdateCouncil(user))
    assert.isTrue(await CouncilPermissionService.canManageCouncil(user))
  })

  test('có cả council.create và council.update → được tạo và cập nhật', async ({ assert }) => {
    mockedPerms = { 5: ['council.create', 'council.update'] }
    const user = mockUser(5)
    assert.isFalse(await CouncilPermissionService.canViewCouncil(user))
    assert.isTrue(await CouncilPermissionService.canCreateCouncil(user))
    assert.isTrue(await CouncilPermissionService.canUpdateCouncil(user))
    assert.isTrue(await CouncilPermissionService.canManageCouncil(user))
  })

  test('giảng viên thông thường → không được tạo, không cập nhật', async ({ assert }) => {
    mockedPerms = { 6: ['idea.view', 'idea.create', 'council.score'] }
    const user = mockUser(6)
    assert.isFalse(await CouncilPermissionService.canViewCouncil(user))
    assert.isFalse(await CouncilPermissionService.canCreateCouncil(user))
    assert.isFalse(await CouncilPermissionService.canUpdateCouncil(user))
    assert.isFalse(await CouncilPermissionService.canManageCouncil(user))
  })

  test('super admin (wildcard *) → có đủ quyền xem, tạo, cập nhật', async ({ assert }) => {
    mockedPerms = { 7: ['*'] }
    const user = mockUser(7)
    assert.isTrue(await CouncilPermissionService.canViewCouncil(user))
    assert.isTrue(await CouncilPermissionService.canCreateCouncil(user))
    assert.isTrue(await CouncilPermissionService.canUpdateCouncil(user))
    assert.isTrue(await CouncilPermissionService.canManageCouncil(user))
  })
})
