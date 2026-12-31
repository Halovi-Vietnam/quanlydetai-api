import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import Permission from '#models/permission'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import PhanQuyenSeeder, { MA_TRAN } from '#database/seeders/28_module5_role_permissions_seeder'

test.group('Seeder 28 — chỉ BGH duyệt đề xuất', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('thu hồi project.approve của GV, giữ cho BGH và quản trị', async ({ assert }) => {
    const duyet = await Permission.firstOrCreate(
      { code: 'project.approve' },
      { name: 'BGH duyệt', module: 'project', action: 'approve', status: 'ACTIVE' }
    )
    for (const code of ['GV', 'SUPER_ADMIN']) {
      const role = await Role.firstOrCreate({ code }, { name: code, status: 'ACTIVE' })
      await RolePermission.firstOrCreate({ roleId: role.id, permissionId: duyet.id })
    }
    const vaiTroCoQuyen = async () => {
      const rows = await RolePermission.query().where('permission_id', duyet.id).preload('role')
      return rows
        .map((r) => r.role.code)
        .filter((c) => !['SYSTEM_ADMIN', 'ADMIN'].includes(c))
        .sort()
    }
    for (let lan = 0; lan < 2; lan++) {
      await new PhanQuyenSeeder(db.connection()).run()
      assert.deepEqual(await vaiTroCoQuyen(), ['BAN_GIAM_HIEU', 'SUPER_ADMIN'])
    }
  })

  test('đưa mọi vai trò về đúng ma trận: gỡ thừa, cấp thiếu, tạo vai chưa có', async ({
    assert,
  }) => {
    await Role.query().where('code', 'SV').delete()
    const hd = await Role.firstOrCreate({ code: 'HD' }, { name: 'HD', status: 'ACTIVE' })
    const thua = await Permission.findByOrFail('code', 'project.defense_manage')
    await RolePermission.firstOrCreate({ roleId: hd.id, permissionId: thua.id })

    await new PhanQuyenSeeder(db.connection()).run()

    for (const [code, { codes }] of Object.entries(MA_TRAN)) {
      const role = await Role.findByOrFail('code', code)
      const rows = await RolePermission.query().where('role_id', role.id).preload('permission')
      const coQuyen = rows.map((r) => r.permission.code)
      if (code === 'SYSTEM_ADMIN') assert.includeMembers(coQuyen, codes)
      else assert.sameMembers(coQuyen, codes, code)
    }
  })
})
