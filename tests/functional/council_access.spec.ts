import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import CouncilSession from '#models/council_session'
import Idea from '#models/idea'
import SessionIdea from '#models/session_idea'
import SessionMember from '#models/session_member'
import type User from '#models/user'
import { soMoi, taoUser } from '#tests/helpers/user'

async function taoPhien(nguoiTao: User, thanhVien: User) {
  const n = soMoi()
  const idea = await Idea.create({
    code: `YT-TEST-${n}`,
    title: 'Y tuong',
    summary: 'Tom tat',
    field: 'CNTT',
    suitableLevels: [],
    ownerId: nguoiTao.id,
    ownerName: nguoiTao.fullName,
    ownerUnit: 'Khoa Test',
    status: 'APPROVED_INTERNAL',
  })
  const session = await CouncilSession.create({
    code: `HD-TEST-${n}`,
    title: 'Phien',
    year: 2026,
    status: 'OPEN',
    createdById: nguoiTao.id,
    createdByName: nguoiTao.fullName,
    memberCount: 1,
    ideaCount: 1,
  })
  await SessionMember.create({
    sessionId: session.id,
    memberId: thanhVien.id,
    memberName: thanhVien.fullName,
    memberEmail: thanhVien.email,
    roleInCouncil: 'MEMBER',
  })
  await SessionIdea.create({
    sessionId: session.id,
    ideaId: idea.id,
    ideaCode: idea.code,
    ideaTitle: idea.title,
    ownerName: idea.ownerName,
    ownerUnit: 'Khoa Test',
    field: idea.field,
    statusSnapshot: idea.status,
  })
  return { idea, session }
}

test.group('Quyền xem phiên hội đồng', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('người ngoài phiên bị chặn, người liên quan xem được', async ({ client, assert }) => {
    const { user: nguoiTao, token: tkNguoiTao } = await taoUser()
    const { user: thanhVien, token: tkThanhVien } = await taoUser()
    const { token: tkNgoai } = await taoUser(['idea.view'])
    const { token: tkQuanLy } = await taoUser(['council.view'])
    const { token: tkDuyet } = await taoUser(['idea.approve'])
    const { idea, session } = await taoPhien(nguoiTao, thanhVien)

    const goc = `/api/council-sessions/${session.id}`
    const xemPhien = [goc, `${goc}/members`, `${goc}/ideas`, `${goc}/stats`]
    const xemKetQua = [`${goc}/results`, `${goc}/ideas/${idea.id}/result`]
    const chon = [`${goc}/available-members`, `${goc}/available-ideas`]
    const goi = async (url: string, token: string) =>
      (await client.get(url).bearerToken(token)).status()

    for (const url of [...xemPhien, ...xemKetQua, ...chon]) {
      assert.equal(await goi(url, tkNgoai), 403, `ngoài phiên: ${url}`)
      assert.equal(await goi(url, tkQuanLy), 200, `quản lý: ${url}`)
    }
    for (const url of [...xemPhien, ...xemKetQua]) {
      assert.equal(await goi(url, tkNguoiTao), 200, `người tạo: ${url}`)
      assert.equal(await goi(url, tkThanhVien), 200, `thành viên: ${url}`)
    }
    for (const url of xemKetQua) assert.equal(await goi(url, tkDuyet), 200, `duyệt: ${url}`)
    for (const url of xemPhien) assert.equal(await goi(url, tkDuyet), 403, `duyệt: ${url}`)
  })

  test('ghi kết quả hội đồng vào ý tưởng cần council.propose_order', async ({ client, assert }) => {
    const { user, token } = await taoUser(['idea.view'])
    const { token: tkDu } = await taoUser(['council.propose_order'])
    const { idea, session } = await taoPhien(user, user)
    const body = {
      councilSessionId: session.id,
      councilAvgWeightedScore: 9,
      councilAvgNoveltyScore: 9,
      councilAvgFeasibilityScore: 9,
      councilAvgAlignmentScore: 9,
      councilAvgAuthorCapacityScore: 9,
      councilSubmittedCount: 1,
      councilMemberCount: 1,
      councilRecommendation: 'PROPOSE_ORDER',
    }
    const url = `/api/ideas/${idea.id}/council-result`
    const biChan = await client.put(url).bearerToken(token).json(body)
    biChan.assertStatus(403)
    await idea.refresh()
    assert.equal(idea.status, 'APPROVED_INTERNAL')
    const duoc = await client.put(url).bearerToken(tkDu).json(body)
    duoc.assertStatus(200)
  })
})
