import { DateTime } from 'luxon'
import ProjectOutline from '#models/project_outline'
import User from '#models/user'
import type { ExecutionStatus } from '#constants/module56'
import { BUDGET_LINE_CODES, budgetLineLabel } from '#constants/module56'
import ProjectBudgetLine from '#models/project_budget_line'
import ProjectBudgetEntry from '#models/project_budget_entry'
import type { BudgetEntryType, BudgetSourceType } from '#models/project_budget_entry'
import ProjectPaymentRequest from '#models/project_payment_request'
import ProjectProcurement from '#models/project_procurement'
import PermissionService from '#services/permission_service'
import ProjectOutlineMember from '#models/project_outline_member'
import ScientificProfile from '#models/scientific_profile'
import type { StoredFile } from '#models/project_progress_report'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'

/** Phiếu tạm ứng/chi chưa vào sổ — vẫn tính vào lũy kế hạn mức */
const PAYMENT_PIPELINE_STATUSES = ['YCKT_DRAFT', 'YCKT_BS', 'YCKT_PKH', 'YCKT_TC'] as const

/** Đề nghị mua sắm đang pipeline — chưa ghi SPENT */
const PROCUREMENT_PIPELINE_STATUSES = [
  'MS_DRAFT',
  'MS_BS',
  'MS_CHO_PKH',
  'MS_CHO_CSVC',
  'MS_CHO_NHAN',
  'MS_CHO_TC',
] as const

export function money(raw: unknown): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) throw new Error('INVALID_AMOUNT')
  return Math.round(n)
}

export function approvedAmount(outline: ProjectOutline): number {
  return Math.round(
    Number(outline.approvedBudget ?? outline.confirmedBudget ?? outline.requestedBudget ?? 0)
  )
}

export function parseFiles(
  raw: unknown,
  opts: { required?: boolean; maxEach?: number; maxTotal?: number }
): StoredFile[] {
  if (raw == null) raw = []
  if (!Array.isArray(raw)) throw new Error('INVALID_FILES')
  const files: StoredFile[] = raw.map((item, i) => {
    const o = (item || {}) as Record<string, unknown>
    const fileUrl = String(o.fileUrl || o.file_url || '').trim()
    const fileName = String(o.fileName || o.file_name || `tep-${i + 1}`).trim()
    const sizeRaw = o.fileSize ?? o.file_size
    const fileSize = sizeRaw == null || sizeRaw === '' ? null : Number(sizeRaw)
    if (!fileUrl || !fileName) throw new Error('INVALID_FILES')
    if (fileSize != null && (!Number.isFinite(fileSize) || fileSize < 0)) {
      throw new Error('INVALID_FILES')
    }
    if (opts.maxEach && fileSize != null && fileSize > opts.maxEach) throw new Error('FILE_TOO_LARGE')
    return { fileName, fileUrl, fileSize }
  })
  if (opts.required && files.length === 0) throw new Error('FILE_REQUIRED')
  if (opts.maxTotal) {
    const known = files.every((f) => f.fileSize != null)
    if (known) {
      const total = files.reduce((s, f) => s + (f.fileSize || 0), 0)
      if (total > opts.maxTotal) throw new Error('FILE_TOO_LARGE')
    }
  }
  return files
}

export function parseOneFile(raw: unknown, maxEach?: number): StoredFile | null {
  if (raw == null) return null
  const list = parseFiles([raw], { maxEach })
  return list[0] || null
}

export async function loadOutline(id: number) {
  const row = await ProjectOutline.find(id)
  if (!row) throw new Error('OUTLINE_NOT_FOUND')
  return row
}

export function assertReady(outline: ProjectOutline) {
  if (outline.status !== 'SAN_SANG_THUC_HIEN' || !outline.module5Opened) {
    throw new Error('OUTLINE_NOT_READY')
  }
}

export function assertExecution(outline: ProjectOutline, allowed: ExecutionStatus[]) {
  const cur = outline.executionStatus
  if (!cur || !allowed.includes(cur as ExecutionStatus)) {
    // Gắn trạng thái hiện tại vào message để FE/log dễ đối chiếu
    const err = new Error('BAD_EXECUTION_STATUS') as Error & { current?: string | null }
    err.current = cur
    throw err
  }
}

export async function hasPerm(userId: number, code: string) {
  return PermissionService.userHasPermission(userId, code)
}

export async function assertPerm(userId: number, code: string) {
  if (!(await hasPerm(userId, code))) throw new Error('FORBIDDEN')
}

export async function isCnnv(userId: number, outline: ProjectOutline) {
  return Number(outline.ownerId) === Number(userId)
}

export async function assertCnnv(userId: number, outline: ProjectOutline) {
  if (!(await isCnnv(userId, outline))) throw new Error('FORBIDDEN')
}

export async function taskUserIds(outline: ProjectOutline) {
  const ids = new Set<number>()
  if (outline.ownerId) ids.add(Number(outline.ownerId))
  const members = await ProjectOutlineMember.query().where('project_outline_id', outline.id)
  const profileIds = members.map((m) => m.profileId).filter((id): id is number => !!id)
  if (profileIds.length) {
    const profiles = await ScientificProfile.query().whereIn('id', profileIds).select('id', 'user_id')
    for (const p of profiles) {
      // user_id là bigint, driver pg trả về chuỗi
      if (p.userId) ids.add(Number(p.userId))
    }
  }
  return ids
}

/** Chủ nhiệm hoặc thành viên thuyết minh */
export async function isOutlineParticipant(userId: number, outline: ProjectOutline) {
  if (await isCnnv(userId, outline)) return true
  const ids = await taskUserIds(outline)
  return ids.has(Number(userId))
}

/** Xem hồ sơ thực hiện: chủ nhiệm, thành viên, hoặc bộ phận có một trong các quyền nghiệp vụ */
export async function duocXemNhiemVu(userId: number, outline: ProjectOutline, codes: string[]) {
  for (const code of codes) if (await hasPerm(userId, code)) return true
  return isOutlineParticipant(userId, outline)
}

/** Trưởng đơn vị xem nhiệm vụ của người cùng đơn vị */
export async function laTruongDonViCua(userId: number, outline: ProjectOutline) {
  if (!(await hasPerm(userId, 'project.assign_reviewer'))) return false
  const [toi, chu] = await Promise.all([User.find(userId), User.find(outline.ownerId)])
  return !!toi?.departmentId && Number(toi.departmentId) === Number(chu?.departmentId)
}

/** Id thuyết minh mà user là chủ nhiệm hoặc thành viên */
export async function outlineIdsParticipatedByUser(userId: number): Promise<number[]> {
  const uid = Number(userId)
  const owned = await ProjectOutline.query().where('owner_id', uid).select('id')
  const ids = new Set<number>()
  for (const o of owned) {
    const oid = Number(o.id)
    if (Number.isFinite(oid) && oid > 0) ids.add(oid)
  }

  const profile = await ScientificProfile.query().where('user_id', uid).select('id').first()
  if (profile) {
    const rows = await ProjectOutlineMember.query()
      .where('profile_id', profile.id)
      .select('project_outline_id')
    for (const row of rows) {
      const oid = Number(row.projectOutlineId)
      if (Number.isFinite(oid) && oid > 0) ids.add(oid)
    }
  }
  return [...ids]
}

export type LineBalance = {
  code: string
  label: string
  planned: number
  advanced: number
  spent: number
  settled: number
  remaining: number
}

export async function budgetSnapshot(outlineId: number): Promise<LineBalance[]> {
  const lines = await ProjectBudgetLine.query().where('project_outline_id', outlineId)
  const entries = await ProjectBudgetEntry.query().where('project_outline_id', outlineId)
  return BUDGET_LINE_CODES.map((code) => {
    const planned = Math.round(Number(lines.find((l) => l.code === code)?.amount || 0))
    const mine = entries.filter((e) => e.lineCode === code)
    const sum = (type: BudgetEntryType) =>
      mine
        .filter((e) => e.entryType === type)
        .reduce((s, e) => s + Math.round(Number(e.amount || 0)), 0)
    const advanced = sum('ADVANCE')
    const spent = sum('SPENT')
    const settled = sum('SETTLED')
    return {
      code,
      label: budgetLineLabel(code),
      planned,
      advanced,
      spent,
      settled,
      remaining: planned - spent - advanced,
    }
  })
}

/** Số còn lại để tạm ứng/chi theo khoản (cùng mã với thuyết minh) — chỉ sổ DONE. */
export function remainingForAdvance(snap: LineBalance[], code: string): number {
  return snap.find((l) => l.code === code)?.remaining ?? 0
}

/**
 * Tổng tiền phiếu tạm ứng/chi đang pipeline theo từng khoản
 * (nháp / bổ sung / chờ PKH / chờ TC) — chưa ghi sổ ADVANCE/SPENT.
 */
export async function pendingPaymentByLine(
  outlineId: number,
  opts?: { excludeIds?: number[] }
): Promise<Map<string, number>> {
  const q = ProjectPaymentRequest.query()
    .where('project_outline_id', outlineId)
    .whereIn('status', [...PAYMENT_PIPELINE_STATUSES])
  const exclude = (opts?.excludeIds || []).filter((id) => id > 0)
  if (exclude.length) q.whereNotIn('id', exclude)

  const rows = await q.select('line_code', 'amount')
  const map = new Map<string, number>()
  for (const r of rows) {
    const code = String(r.lineCode || '').trim()
    if (!code) continue
    map.set(code, (map.get(code) || 0) + Math.round(Number(r.amount || 0)))
  }
  return map
}

/**
 * Tổng tiền đề nghị mua sắm đang pipeline theo từng khoản
 * (nháp / BS / chờ PKH / CSVC / nhận / TC) — chưa ghi sổ SPENT.
 */
export async function pendingProcurementByLine(
  outlineId: number,
  opts?: { excludeIds?: number[] }
): Promise<Map<string, number>> {
  const q = ProjectProcurement.query()
    .where('project_outline_id', outlineId)
    .whereIn('status', [...PROCUREMENT_PIPELINE_STATUSES])
  const exclude = (opts?.excludeIds || []).filter((id) => id > 0)
  if (exclude.length) q.whereNotIn('id', exclude)

  const rows = await q.select('line_code', 'total_amount')
  const map = new Map<string, number>()
  for (const r of rows) {
    const code = String(r.lineCode || '').trim()
    if (!code) continue
    map.set(code, (map.get(code) || 0) + Math.round(Number(r.totalAmount || 0)))
  }
  return map
}

/** Cộng các map tiền đang giữ theo mã khoản chi */
export function mergePendingByLine(...maps: Map<string, number>[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const m of maps) {
    for (const [code, amount] of m) {
      out.set(code, (out.get(code) || 0) + amount)
    }
  }
  return out
}

/**
 * Còn lại theo lũy kế: dự toán − sổ DONE − phiếu đang chờ − phần đã giữ trong batch hiện tại.
 */
export function remainingCumulative(
  snap: LineBalance[],
  pendingByLine: Map<string, number>,
  code: string,
  reservedInBatch = 0
): number {
  return remainingForAdvance(snap, code) - (pendingByLine.get(code) || 0) - reservedInBatch
}

/** Lũy kế chung khoản chi: sổ DONE + tạm ứng đang chờ + mua sắm đang chờ */
export async function pendingBudgetHoldByLine(
  outlineId: number,
  opts?: { excludePaymentIds?: number[]; excludeProcurementIds?: number[] }
): Promise<Map<string, number>> {
  const [pay, ms] = await Promise.all([
    pendingPaymentByLine(outlineId, { excludeIds: opts?.excludePaymentIds }),
    pendingProcurementByLine(outlineId, { excludeIds: opts?.excludeProcurementIds }),
  ])
  return mergePendingByLine(pay, ms)
}

export async function writeLedger(
  outlineId: number,
  lineCode: string,
  entryType: BudgetEntryType,
  amount: number,
  sourceType: BudgetSourceType,
  sourceId: number,
  actorId: number | null,
  note: string | null,
  trx?: TransactionClientContract
) {
  await ProjectBudgetEntry.create(
    {
      projectOutlineId: outlineId,
      lineCode,
      entryType,
      amount,
      sourceType,
      sourceId,
      note,
      createdBy: actorId,
    },
    trx ? { client: trx } : undefined
  )
}

export function iso(d: DateTime | null | undefined) {
  return d?.toISO() ?? null
}

export function today() {
  return DateTime.now().startOf('day')
}
