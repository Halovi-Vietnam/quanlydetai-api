import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Idea, { type IdeaStatus } from '#models/idea'
import type User from '#models/user'
import { soMoi, taoUser } from '#tests/helpers/user'

function taoYTuong(owner: User, status: IdeaStatus) {
  return Idea.create({
    code: `YT-TEST-${soMoi()}`,
    title: 'Y tuong',
    summary: 'Tom tat',
    field: 'CNTT',
    suitableLevels: [],
    ownerId: owner.id,
    ownerName: owner.fullName,
    ownerUnit: 'Khoa Test',
    status,
  })
}

test.group('Quyền đọc ý tưởng', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('không có quyền thì chỉ xem được ý tưởng của mình', async ({ client }) => {
    const { user: chu, token: tkChu } = await taoUser()
    const { token: tkNgoai } = await taoUser(['profile.view_own', 'council.score'])
    const yTuong = await taoYTuong(chu, 'SUBMITTED')

    for (const url of [
      '/api/ideas',
      '/api/ideas/export-order-excel',
      `/api/ideas/${yTuong.id}`,
      `/api/ideas/${yTuong.id}/comments`,
    ]) {
      const res = await client.get(url).bearerToken(tkNgoai)
      res.assertStatus(403)
    }
    const binhLuan = await client
      .post(`/api/ideas/${yTuong.id}/comments`)
      .bearerToken(tkNgoai)
      .json({ content: 'x' })
    binhLuan.assertStatus(403)

    const cuaMinh = await client.get(`/api/ideas/${yTuong.id}`).bearerToken(tkChu)
    cuaMinh.assertStatus(200)
  })

  test('bản nháp chỉ chủ ý tưởng đọc được', async ({ client, assert }) => {
    const { user: chu, token: tkChu } = await taoUser(['idea.view'])
    const { token: tkKhac } = await taoUser(['idea.view', 'idea.review'])
    const nhap = await taoYTuong(chu, 'DRAFT')
    const daGui = await taoYTuong(chu, 'SUBMITTED')

    const dsMa = async (token: string) => {
      const res = await client.get('/api/ideas').qs({ perPage: 100 }).bearerToken(token)
      res.assertStatus(200)
      return res.body().data.map((i: { code: string }) => i.code)
    }
    const maChu = await dsMa(tkChu)
    assert.includeMembers(maChu, [nhap.code, daGui.code])
    const maKhac = await dsMa(tkKhac)
    assert.include(maKhac, daGui.code)
    assert.notInclude(maKhac, nhap.code)

    const locNhap = await client.get('/api/ideas').qs({ status: 'DRAFT' }).bearerToken(tkKhac)
    assert.lengthOf(locNhap.body().data, 0)
    const xemNhap = await client.get(`/api/ideas/${nhap.id}`).bearerToken(tkKhac)
    xemNhap.assertStatus(403)
    const xemDaGui = await client.get(`/api/ideas/${daGui.id}`).bearerToken(tkKhac)
    xemDaGui.assertStatus(200)
  })
})
