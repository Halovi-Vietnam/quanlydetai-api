import { DateTime } from 'luxon'
import SystemConfig from '#models/system_config'
import EmailLogService from '#services/email_log_service'
import ExecutiveDashboardService, { MUI_GIO } from '#services/executive_dashboard_service'
import ExecutiveReportService from '#services/executive_report_service'

const KEY = 'dashboard_report_schedule'
export const TAN_SUAT = ['WEEKLY', 'MONTHLY', 'QUARTERLY'] as const
export const DINH_DANG = ['EXCEL', 'PDF'] as const
export type TanSuat = (typeof TAN_SUAT)[number]

export type ReportScheduleInput = {
  enabled: boolean
  frequency: TanSuat
  formats: Array<(typeof DINH_DANG)[number]>
  recipients: string[]
}
type StoredSchedule = ReportScheduleInput & {
  /** Mốc hẹn gần nhất đã xử lý, để không gửi trùng */
  lastSlot: string
  lastResult: { at: string; sent: number; notSent: number } | null
}

const DON_VI = { WEEKLY: 'week', MONTHLY: 'month', QUARTERLY: 'quarter' } as const
const MOT_KY = { WEEKLY: { weeks: 1 }, MONTHLY: { months: 1 }, QUARTERLY: { months: 3 } } as const

/** Lịch tự gửi báo cáo dashboard qua email, lưu trong system_configs. */
export default class DashboardReportScheduleService {
  /** Mốc 8:00 gần nhất đã qua: thứ Hai, ngày 1 hoặc ngày đầu quý */
  static mocGanNhat(tanSuat: TanSuat, now: DateTime): DateTime {
    const moc = now.setZone(MUI_GIO).startOf(DON_VI[tanSuat]).set({ hour: 8 })
    return moc <= now ? moc : moc.minus(MOT_KY[tanSuat])
  }

  private static doc(row: SystemConfig | null): StoredSchedule | null {
    return row?.value ? (JSON.parse(row.value) as StoredSchedule) : null
  }

  static async get() {
    const lich = this.doc(await SystemConfig.findBy('key', KEY))
    if (!lich) return null
    const { lastSlot, ...conLai } = lich
    return {
      ...conLai,
      nextRunAt: lich.enabled
        ? this.mocGanNhat(lich.frequency, DateTime.now()).plus(MOT_KY[lich.frequency]).toISO()
        : null,
    }
  }

  static async save(input: ReportScheduleInput) {
    const cu = this.doc(await SystemConfig.findBy('key', KEY))
    const lich: StoredSchedule = {
      ...input,
      recipients: [...new Set(input.recipients.map((e) => e.toLowerCase()))],
      // Lịch mới bắt đầu từ mốc kế tiếp, không gửi bù mốc đã qua
      lastSlot: this.mocGanNhat(input.frequency, DateTime.now()).toISO()!,
      lastResult: cu?.lastResult ?? null,
    }
    await SystemConfig.updateOrCreate(
      { key: KEY },
      { value: JSON.stringify(lich), description: 'Lịch tự gửi báo cáo dashboard qua email' }
    )
    return this.get()
  }

  /** Gửi báo cáo nếu đã tới mốc mới. Trả true khi lượt này nhận việc gửi. */
  static async runDue(now: DateTime = DateTime.now()): Promise<boolean> {
    const row = await SystemConfig.findBy('key', KEY)
    const lich = this.doc(row)
    if (!row || !lich?.enabled) return false
    const moc = this.mocGanNhat(lich.frequency, now)
    if (DateTime.fromISO(lich.lastSlot) >= moc) return false

    // Giữ chỗ trước khi gửi: nhiều tiến trình web cùng chạy thì chỉ một tiến trình cập nhật được
    const daNhan: StoredSchedule = { ...lich, lastSlot: moc.toISO()! }
    if (!(await this.thayThe(row.value!, daNhan))) return false

    let sent = 0
    try {
      sent = await this.gui(lich, moc)
    } finally {
      await this.thayThe(JSON.stringify(daNhan), {
        ...daNhan,
        lastResult: { at: now.toISO()!, sent, notSent: lich.recipients.length - sent },
      })
    }
    return true
  }

  /** Chỉ ghi khi giá trị chưa bị ai đổi */
  private static async thayThe(cu: string, moi: StoredSchedule): Promise<boolean> {
    const kq = await SystemConfig.query()
      .where('key', KEY)
      .where('value', cu)
      .update({ value: JSON.stringify(moi) })
    return Number(Array.isArray(kq) ? kq[0] : kq) > 0
  }

  private static async gui(lich: StoredSchedule, moc: DateTime): Promise<number> {
    // Báo cáo gửi ngày 1/1 phải là số liệu của năm vừa kết thúc
    const year = moc.minus({ days: 1 }).year
    const d = await ExecutiveDashboardService.build({
      year,
      departmentId: null,
      rankBy: 'isiScopus',
    })
    const ten = `bao-cao-nckh_${moc.toFormat('yyyyLLdd')}`
    const attachments = []
    if (lich.formats.includes('EXCEL')) {
      attachments.push({ filename: `${ten}.xlsx`, content: await ExecutiveReportService.excel(d) })
    }
    if (lich.formats.includes('PDF')) {
      attachments.push({ filename: `${ten}.pdf`, content: await ExecutiveReportService.pdf(d) })
    }
    const giaiNgan = d.disbursementRate === null ? 'chưa có số liệu' : `${d.disbursementRate}%`
    let sent = 0
    for (const toEmail of lich.recipients) {
      const log = await EmailLogService.send({
        toEmail,
        subject: `Báo cáo nghiên cứu khoa học năm ${year} (${moc.toFormat('dd/LL/yyyy')})`,
        body: `Kính gửi Thầy/Cô,\n\nHệ thống gửi báo cáo nghiên cứu khoa học năm ${year} trong file đính kèm.\n- Bài ISI/Scopus: ${d.isiScopus}\n- Tỷ lệ giải ngân: ${giaiNgan}\n\nEmail được gửi tự động theo lịch đã đặt trên dashboard.`,
        relatedType: 'DASHBOARD_REPORT',
        attachments,
      })
      if (log?.status === 'SENT') sent += 1
    }
    return sent
  }
}
