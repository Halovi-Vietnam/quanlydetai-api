import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import CallForProposal from '#models/call_for_proposal'
import CallForProposalAudit from '#models/call_for_proposal_audit'
import Notification from '#models/notification'
import SubmissionPeriod from '#models/submission_period'
import { CFP_TIMEZONE, isoHanNop } from '#services/call_for_proposal_service'

/**
 * Rà và hiệu chỉnh hạn nộp bị lưu lệch trước commit 969305c (M3-TB-13).
 *
 * Code cũ lấy cuối ngày theo giờ server. Server UTC lưu 23:59:59.999Z,
 * tức 06:59 ngày hôm sau ở VN. Code mới luôn lưu 16:59:59.999Z,
 * nên 23:59:59.999Z là dấu vết nhận biết bản ghi cũ.
 */
export type MucChacChan = 'CAO' | 'CAN_XAC_NHAN'

export type KetQuaRa = {
  id: number
  tieuDe: string
  trangThai: string
  dangLuu: string
  hienThiVn: string
  ngayDuKien: string | null
  deXuat: string | null
  mucChacChan: MucChacChan
  canCu: string[]
}

const NGAY = 'yyyy-MM-dd'
const cuoiNgayUtc = (d: DateTime) => d.toUTC().toFormat('HH:mm:ss.SSS') === '23:59:59.999'
const cuoiNgayVn = (d: DateTime) =>
  d.setZone(CFP_TIMEZONE).toFormat('HH:mm:ss.SSS') === '23:59:59.999'
const ngayUtc = (d: DateTime) => d.toUTC().toFormat(NGAY)
const ngayVn = (d: DateTime) => d.setZone(CFP_TIMEZONE).toFormat(NGAY)

export default class CfpDeadlineAuditService {
  /** Chỉ đọc. Trả các thông báo có hạn nộp nghi lệch. */
  static async ra(ids?: number[], trx?: TransactionClientContract): Promise<KetQuaRa[]> {
    const q = CallForProposal.query(trx ? { client: trx } : {})
      .preload('submissionPeriod')
      .preload('audits', (a) => a.orderBy('id', 'asc'))
      .orderBy('id', 'asc')
    if (ids) q.whereIn('id', ids)
    const ketQua: KetQuaRa[] = []
    for (const cfp of await q) {
      const dong = await this.danhGia(cfp, trx)
      if (dong) ketQua.push(dong)
    }
    return ketQua
  }

  private static async danhGia(
    cfp: CallForProposal,
    trx?: TransactionClientContract
  ): Promise<KetQuaRa | null> {
    const han = cfp.deadlineAt
    const ky = cfp.submissionPeriod?.deadlineAt ?? null
    const lechGoc = cuoiNgayUtc(han)
    const lechKy = ky !== null && cuoiNgayUtc(ky)
    const canCu: string[] = []
    const nghiVan: string[] = []

    if (lechGoc) canCu.push('Hạn lưu đúng 23:59:59.999Z: cuối ngày UTC do code cũ sinh ra')
    if (ky && ky.toMillis() !== han.toMillis()) {
      nghiVan.push(`Hạn của kỳ tiếp nhận (${ky.toUTC().toISO()}) khác hạn của thông báo`)
    }
    if (!lechGoc && !lechKy && !(cuoiNgayVn(han) && (!ky || cuoiNgayVn(ky)))) {
      nghiVan.push('Giờ lưu không phải cuối ngày UTC hay cuối ngày VN')
    }
    // Form cũ mở bản lệch sẽ hiện +1 ngày; bấm Lưu là ngày gốc bị ghi đè
    for (const a of cfp.audits.filter((x) => x.action === 'UPDATE')) {
      const doc = (k: 'before' | 'after') => {
        const v = (a.diffJson?.[k] as { deadlineAt?: string } | undefined)?.deadlineAt
        const d = v ? DateTime.fromISO(v, { setZone: true }) : null
        return d?.isValid ? d : null
      }
      const truoc = doc('before')
      const sau = doc('after')
      if (!truoc || !sau || !cuoiNgayUtc(truoc)) continue
      const ngaySau = cuoiNgayUtc(sau) ? ngayUtc(sau) : ngayVn(sau)
      if (ngaySau === truoc.toUTC().plus({ days: 1 }).toFormat(NGAY)) {
        nghiVan.push(
          `Lần sửa #${a.id} đổi ${ngayUtc(truoc)} thành ${ngaySau}: có thể do form hiện lệch, không phải chủ ý`
        )
      }
    }
    if (!lechGoc && !lechKy && !nghiVan.length) return null

    const ngayDuKien = lechGoc ? ngayUtc(han) : null
    if (ngayDuKien && !cfp.audits.some((a) => a.action === 'EXTEND')) {
      const tin = await Notification.query(trx ? { client: trx } : {})
        .where('link', `/projects/call-for-proposals/news/${cfp.id}`)
        .whereLike('message', '%hạn nộp: %')
        .orderBy('id', 'asc')
        .first()
      const m = tin?.message.match(/hạn nộp: (\d{2})\/(\d{2})\/(\d{4})/)
      if (m) {
        const ngayTin = `${m[3]}-${m[2]}-${m[1]}`
        if (ngayTin === ngayDuKien) canCu.push(`Tin phát hành đã gửi ghi hạn ${ngayTin}`)
        else nghiVan.push(`Tin phát hành đã gửi ghi hạn ${ngayTin}, khác ngày dự kiến`)
      }
    }

    const chac = lechGoc && !nghiVan.length
    return {
      id: Number(cfp.id),
      tieuDe: cfp.title,
      trangThai: cfp.status,
      dangLuu: han.toUTC().toISO()!,
      hienThiVn: ngayVn(han),
      ngayDuKien,
      deXuat: chac ? isoHanNop(this.cuoiNgay(ngayDuKien!)) : null,
      mucChacChan: chac ? 'CAO' : 'CAN_XAC_NHAN',
      canCu: [...canCu, ...nghiVan],
    }
  }

  private static cuoiNgay(ngay: string) {
    return DateTime.fromISO(ngay, { zone: CFP_TIMEZONE }).endOf('day')
  }

  /**
   * Hiệu chỉnh các ID được chỉ định, mỗi bản ghi một transaction.
   * Chạy lại không đổi thêm vì bản đã sửa không còn dấu vết 23:59:59.999Z.
   */
  static async hieuChinh(ids: number[], actorUserId: number) {
    return this.chayTungId(ids, async (cfp, trx) => {
      const [dong] = await this.ra([Number(cfp.id)], trx)
      if (!dong) return 'BO_QUA: không lệch hoặc đã hiệu chỉnh'
      if (!dong.deXuat) return 'BO_QUA: chưa đủ căn cứ, cần xác nhận thủ công'
      await this.ghi(cfp, trx, DateTime.fromISO(dong.deXuat), actorUserId, 'FIX_DEADLINE')
      return `DA_SUA: ${dong.dangLuu} -> ${dong.deXuat}`
    })
  }

  /** Trả lại giá trị trước hiệu chỉnh, chỉ khi hạn chưa bị đổi tiếp. */
  static async hoanTac(ids: number[], actorUserId: number) {
    return this.chayTungId(ids, async (cfp, trx) => {
      const lan = await CallForProposalAudit.query({ client: trx })
        .where('call_for_proposal_id', cfp.id)
        .whereIn('action', ['FIX_DEADLINE', 'UNDO_FIX_DEADLINE'])
        .orderBy('id', 'desc')
        .first()
      if (lan?.action !== 'FIX_DEADLINE') return 'BO_QUA: không có lần hiệu chỉnh nào để hoàn tác'
      const diff = lan.diffJson as {
        before: { deadlineAt: string }
        after: { deadlineAt: string }
      }
      if (cfp.deadlineAt.toMillis() !== DateTime.fromISO(diff.after.deadlineAt).toMillis()) {
        return 'BO_QUA: hạn đã đổi sau lần hiệu chỉnh'
      }
      const cu = DateTime.fromISO(diff.before.deadlineAt)
      await this.ghi(cfp, trx, cu, actorUserId, 'UNDO_FIX_DEADLINE')
      return `DA_HOAN_TAC: ${diff.after.deadlineAt} -> ${diff.before.deadlineAt}`
    })
  }

  private static async ghi(
    cfp: CallForProposal,
    trx: TransactionClientContract,
    hanMoi: DateTime,
    actorUserId: number,
    action: 'FIX_DEADLINE' | 'UNDO_FIX_DEADLINE'
  ) {
    const truoc = isoHanNop(cfp.deadlineAt)
    cfp.deadlineAt = hanMoi
    await cfp.save()
    await SubmissionPeriod.query({ client: trx })
      .where('call_for_proposal_id', cfp.id)
      .update({ deadline_at: hanMoi.toSQL(), updated_at: DateTime.now().toSQL() })
    await CallForProposalAudit.create(
      {
        callForProposalId: Number(cfp.id),
        actorUserId,
        action,
        note: 'M3-TB-13: hạn nộp lưu lệch múi giờ',
        diffJson: { before: { deadlineAt: truoc }, after: { deadlineAt: isoHanNop(hanMoi) } },
      },
      { client: trx }
    )
  }

  private static async chayTungId(
    ids: number[],
    xuLy: (cfp: CallForProposal, trx: TransactionClientContract) => Promise<string>
  ) {
    const ketQua: Array<{ id: number; ketQua: string }> = []
    for (const id of ids) {
      const ket = await db.transaction(async (trx) => {
        const cfp = await CallForProposal.query({ client: trx }).where('id', id).forUpdate().first()
        return cfp ? xuLy(cfp, trx) : 'BO_QUA: không tìm thấy'
      })
      ketQua.push({ id, ketQua: ket })
    }
    return ketQua
  }
}
