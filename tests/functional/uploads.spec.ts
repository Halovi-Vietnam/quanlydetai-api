import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import env from '#start/env'
import ProfileAttachment from '#models/profile_attachment'
import ScientificProfile from '#models/scientific_profile'
import { taoUser } from '#tests/helpers/user'

const dem = (hex: string) => Buffer.concat([Buffer.from(hex, 'hex'), Buffer.alloc(600)])
const JPEG = dem('ffd8ffe000104a46494600010100000100010000')
const PNG = dem('89504e470d0a1a0a0000000d49484452')
const WEBP = dem('524946465802000057454250565038200000')
const CFB = dem('d0cf11e0a1b11ae1')
const ZIP = Buffer.concat([Buffer.from('504b0506', 'hex'), Buffer.alloc(18)])
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n'.padEnd(600))

test.group('Tải file lên /api/uploads', (group) => {
  let thuMuc: string
  const cu = env.get('UPLOAD_STORAGE_ROOT')

  group.setup(async () => {
    thuMuc = await mkdtemp(path.join(tmpdir(), 'uploads-'))
    env.set('UPLOAD_STORAGE_ROOT', thuMuc)
    return async () => {
      env.set('UPLOAD_STORAGE_ROOT', cu)
      await rm(thuMuc, { recursive: true, force: true })
    }
  })
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('nhận {filename}')
    .with([
      { filename: 'a.jpeg', contentType: 'image/jpeg', noiDung: JPEG },
      { filename: 'a.JPG', contentType: 'image/jpeg', noiDung: JPEG },
      { filename: 'a.webp', contentType: 'image/webp', noiDung: WEBP },
      { filename: 'a.doc', contentType: 'application/msword', noiDung: CFB },
      { filename: 'a.zip', contentType: 'application/x-zip-compressed', noiDung: ZIP },
      { filename: 'b.zip', contentType: 'application/octet-stream', noiDung: ZIP },
      { filename: 'a.pdf', contentType: 'application/pdf', noiDung: PDF },
    ])
    .run(async ({ client, assert }, { filename, contentType, noiDung }) => {
      const { token } = await taoUser()
      const res = await client
        .post('/api/uploads')
        .bearerToken(token)
        .file('file', noiDung, { filename, contentType })
      res.assertStatus(201)
      const ten = path.basename(res.body().data.url)
      assert.include(await readdir(path.join(thuMuc, 'profile-attachments')), ten)
    })

  test('từ chối {filename}')
    .with([
      { filename: 'a.svg', contentType: 'image/svg+xml', noiDung: Buffer.from('<svg/>') },
      { filename: 'a.html', contentType: 'text/html', noiDung: Buffer.from('<p>') },
      { filename: 'gia.jpg', contentType: 'image/jpeg', noiDung: PDF },
      { filename: 'gia.pdf', contentType: 'application/pdf', noiDung: PNG },
    ])
    .run(async ({ client }, { filename, contentType, noiDung }) => {
      const { token } = await taoUser()
      const res = await client
        .post('/api/uploads')
        .bearerToken(token)
        .file('file', noiDung, { filename, contentType })
      res.assertStatus(422)
    })

  test('có hồ sơ thì file vẫn được ghi vào đính kèm của hồ sơ', async ({ client, assert }) => {
    const { user, token } = await taoUser()
    const profile = await ScientificProfile.create({
      userId: user.id,
      fullName: user.fullName,
      workEmail: user.email,
      organization: 'Truong Test',
    })
    const res = await client
      .post('/api/uploads')
      .bearerToken(token)
      .file('file', PNG, { filename: 'a.png', contentType: 'image/png' })
    res.assertStatus(201)
    const att = await ProfileAttachment.findByOrFail('profile_id', profile.id)
    assert.equal(att.url, res.body().data.url)
  })

  test('đính kèm hồ sơ vẫn cần có hồ sơ', async ({ client }) => {
    const { token } = await taoUser()
    const res = await client
      .post('/api/profile/me/attachments')
      .bearerToken(token)
      .file('file', PNG, { filename: 'a.png', contentType: 'image/png' })
    res.assertStatus(404)
  })
})
