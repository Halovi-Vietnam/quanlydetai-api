import { test } from '@japa/runner'
import ExcelJS from 'exceljs'
import { DateTime } from 'luxon'
import DashboardReportScheduleService, {
  type TanSuat,
} from '#services/dashboard_report_schedule_service'
import ExecutiveDashboardService, { type RankBy } from '#services/executive_dashboard_service'
import ExecutiveReportService from '#services/executive_report_service'

const pub = (
  year: number,
  month: number | null,
  departmentId: number | null,
  rank: string,
  total: number,
  quartile: string | null = null
) => ({ year, month, departmentId, rank, total, quartile })

const src = {
  pubs: [
    pub(2026, 1, 1, 'ISI', 2, 'Q1'),
    pub(2026, 3, 2, 'SCOPUS', 3, 'Q3'),
    pub(2026, 3, 1, 'DOMESTIC', 9),
    pub(2026, 2, null, 'ISI', 1),
    pub(2025, 2, 1, 'ISI', 4),
    pub(2025, 11, 1, 'ISI', 50),
  ],
  projects: [{ year: 2026, departmentId: 3, total: 7 }],
  budget: [
    { year: 2026, departmentId: 1, code: 'VAT_LIEU', planned: 1000, disbursed: 250 },
    { year: 2026, departmentId: 2, code: 'VAT_LIEU', planned: 1000, disbursed: 0 },
  ],
  departments: [
    { id: 1, name: 'Khoa A' },
    { id: 2, name: 'Khoa B' },
    { id: 3, name: 'Khoa C' },
    { id: 4, name: 'Phòng D' },
  ],
}

function tinh(
  year: number | null,
  departmentId: number | null = null,
  rankBy: RankBy = 'isiScopus'
) {
  return ExecutiveDashboardService.summarize(
    src,
    { year, departmentId, rankBy },
    DateTime.fromISO('2026-04-15')
  )
}

test.group('ExecutiveDashboardService', () => {
  test('năm hiện tại chỉ so với cùng kỳ năm trước', ({ assert }) => {
    const d = tinh(2026)
    assert.equal(d.isiScopus, 6)
    assert.equal(d.isiScopusPrev, 4)
    assert.deepEqual(d.trend[2], { period: 'T3', isi: 0, scopus: 3, previous: 0 })
    assert.deepEqual(d.emptyMonths, [4])
    // Khoa C không có bài nào, nhưng tháng 1-3 trường đã nhập nên là 0 thật
    assert.deepEqual(tinh(2026, 3).emptyMonths, [4])
    assert.deepEqual(
      tinh(null).trend.map((t) => [t.period, t.isi + t.scopus]),
      [
        ['2025', 54],
        ['2026', 6],
      ]
    )
  })

  test('xếp hạng theo chỉ số được chọn, bỏ đơn vị không có hoạt động', ({ assert }) => {
    assert.deepEqual(
      tinh(2026).ranking.map((r) => r.unit),
      ['Khoa B', 'Khoa A', 'Khoa C']
    )
    assert.deepEqual(
      tinh(2026, null, 'projects').ranking.map((r) => r.unit),
      ['Khoa C', 'Khoa B', 'Khoa A']
    )
  })

  test('tổng các đơn vị cộng phần chưa gắn đơn vị khớp toàn trường', ({ assert }) => {
    const d = tinh(2026)
    const cong = d.ranking.reduce((s, r) => s + r.isiScopus, 0) + d.unassigned.isiScopus
    assert.equal(cong, d.total.isiScopus)
    assert.equal(cong, d.isiScopus)
  })

  test('lọc đơn vị giữ nguyên bảng xếp hạng toàn trường', ({ assert }) => {
    const d = tinh(2026, 1)
    assert.equal(d.isiScopus, 2)
    assert.equal(d.disbursementRate, 25)
    assert.lengthOf(d.ranking, 3)
  })

  test('chỉ số đầu trang đổi theo năm và đơn vị', ({ assert }) => {
    assert.deepEqual(tinh(2026).summary, {
      publications: 15,
      publicationsPrev: 4,
      q1: 2,
      topQuartile: 2,
      projects: 7,
      projectsPrev: 0,
    })
    assert.equal(tinh(2026, 2).summary.publications, 3)
    assert.equal(tinh(2026, 2).summary.topQuartile, 0)
    assert.isNull(tinh(null).summary.publicationsPrev)
  })

  test('chưa có dự toán thì tỷ lệ là null, không phải 0%', ({ assert }) => {
    assert.isNull(tinh(2025).disbursementRate)
  })

  test('xuất được Excel và PDF, kể cả khi không có số liệu', async ({ assert }) => {
    for (const so of [tinh(2026), tinh(null), tinh(2020), tinh(2026, 3)]) {
      const d = {
        ...so,
        pending: { proposals: 0, ideas: 0, profiles: 0, publications: 0 },
        people: { authors: 1, profiles: 2 },
        fundedProjects: so.planned ? 1 : 0,
        lastEntryAt: null,
      }
      const pdf = await ExecutiveReportService.pdf(d)
      assert.equal(pdf.subarray(0, 4).toString(), '%PDF')

      const wb = new ExcelJS.Workbook()
      const file = await ExecutiveReportService.excel(d)
      await wb.xlsx.load(file as unknown as ExcelJS.Buffer)
      const bai = wb.getWorksheet('ISI-Scopus')!
      assert.equal(bai.getCell(bai.rowCount, 4).value, d.isiScopus)
      const xepHang = wb.getWorksheet('Xếp hạng đơn vị')!
      assert.match(String(xepHang.getCell(5, 1).value), /^Toàn trường/)
    }
  })
})

test.group('DashboardReportScheduleService', () => {
  test('mốc gửi gần nhất tính theo 8:00 giờ Việt Nam', ({ assert }) => {
    const moc = (tanSuat: TanSuat, luc: string) =>
      DashboardReportScheduleService.mocGanNhat(tanSuat, DateTime.fromISO(luc)).toFormat(
        'yyyy-LL-dd HH:mm'
      )
    assert.equal(moc('MONTHLY', '2027-01-01T07:59:00+07:00'), '2026-12-01 08:00')
    // 01:00 UTC là 8:00 ở Việt Nam
    assert.equal(moc('MONTHLY', '2027-01-01T01:00:00Z'), '2027-01-01 08:00')
    assert.equal(moc('WEEKLY', '2026-12-30T12:00:00+07:00'), '2026-12-28 08:00')
    assert.equal(moc('QUARTERLY', '2026-12-30T12:00:00+07:00'), '2026-10-01 08:00')
  })
})
