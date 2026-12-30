import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import ExcelJS from 'exceljs'
import { DateTime } from 'luxon'
import type { ExecutiveDashboard } from '#services/executive_dashboard_service'
import SchoolOrgProfileService from '#services/school_org_profile_service'

const require = createRequire(import.meta.url)
const MAU_ISI = '#1268c4'
const MAU_SCOPUS = '#f2a600'
const MAU_NAM_TRUOC = '#b4bcc7'

const so = (v: number) => v.toLocaleString('vi-VN')
const phanTram = (v: number | null) =>
  v === null ? '–' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`

const ky = (d: ExecutiveDashboard) => (d.year ? `năm ${d.year}` : 'tất cả các năm')
const phamVi = (d: ExecutiveDashboard) => `${d.departmentName ?? 'Toàn trường'}, ${ky(d)}`
const thoiDiem = (d: ExecutiveDashboard) =>
  `Số liệu lúc ${DateTime.fromISO(d.generatedAt, { setZone: true }).toFormat('HH:mm dd/LL/yyyy')}`

const CHUA_CO_KINH_PHI = 'Chưa có nhiệm vụ nào có kinh phí trong phạm vi này.'

/** Tên trường lấy từ cấu hình đơn vị; chưa khai báo thì dùng tên như báo cáo giờ NCKH */
const tenTruong = async () => {
  const p = await SchoolOrgProfileService.get()
  return [p.universitySystem, p.schoolName || 'Trường Đại học Sư phạm'].map((t) =>
    t.toLocaleUpperCase('vi-VN')
  )
}

const soVoiCungKy = (d: ExecutiveDashboard, nay: number, truoc: number | null) => {
  if (truoc === null || !d.year) return 'Cộng tất cả các năm'
  if (nay === truoc) return `Bằng cùng kỳ ${d.year - 1}`
  return `${nay < truoc ? 'Ít hơn' : 'Nhiều hơn'} ${so(Math.abs(nay - truoc))} so với cùng kỳ ${d.year - 1}`
}

/** Các chỉ số đầu trang của dashboard, dùng chung cho Excel và PDF */
const chiSo = (d: ExecutiveDashboard) => {
  const s = d.summary
  const phan = (tu: number, mau: number) => (mau ? Math.round((tu / mau) * 100) : 0)
  let deTai = 'Cộng tất cả các năm'
  if (d.departmentId) {
    deTai = `Trên ${so(d.total.projects)} đề tài toàn trường (${phan(s.projects, d.total.projects)}%)`
  } else if (s.projectsPrev !== null && d.year) {
    deTai = `Cả năm ${d.year - 1}: ${so(s.projectsPrev)}`
  }
  return [
    {
      ten: 'Kết quả NCKH',
      so: s.publications,
      y: soVoiCungKy(d, s.publications, s.publicationsPrev),
    },
    { ten: 'Bài ISI/Scopus', so: d.isiScopus, y: soVoiCungKy(d, d.isiScopus, d.isiScopusPrev) },
    {
      ten: 'Bài Q1, Q2',
      so: s.topQuartile,
      y: d.isiScopus
        ? `${phan(s.topQuartile, d.isiScopus)}% số bài ISI/Scopus`
        : 'Chưa có bài ISI/Scopus',
    },
    {
      ten: 'Người có kết quả NCKH',
      so: d.people.authors,
      y: `Trên ${so(d.people.profiles)} hồ sơ khoa học (${phan(d.people.authors, d.people.profiles)}%)`,
    },
    { ten: 'Đề tài', so: s.projects, y: deTai },
  ]
}

const lech = (r: ExecutiveDashboard['total']) => r.isiScopus - r.isiScopusPrev

/** Các cột số của bảng đơn vị, dùng chung cho Excel và PDF */
const cotDonVi = (d: ExecutiveDashboard) => [
  { t: 'ISI', k: 'isi' as const },
  { t: 'Scopus', k: 'scopus' as const },
  { t: 'ISI/Scopus', k: 'isiScopus' as const },
  ...(d.year
    ? [
        { t: `Cùng kỳ ${d.year - 1}`, k: 'isiScopusPrev' as const },
        { t: 'Tăng/giảm', k: 'lech' as const },
      ]
    : []),
  { t: 'Kết quả NCKH', k: 'publications' as const },
  { t: 'Đề tài', k: 'projects' as const },
]

/** Xuất báo cáo dashboard điều hành ra Excel và PDF. */
export default class ExecutiveReportService {
  static async excel(d: ExecutiveDashboard): Promise<Buffer> {
    const wb = new ExcelJS.Workbook()
    const [heThong, truong] = await tenTruong()
    const them = (
      ten: string,
      tieuDe: string,
      moTa: string,
      cot: Array<{ t: string; w: number; f?: string }>,
      dong: Array<Array<string | number | null>>,
      soDongTong = 0
    ) => {
      const ws = wb.addWorksheet(ten, {
        views: [{ state: 'frozen', ySplit: 7, showGridLines: false }],
        pageSetup: {
          paperSize: 9,
          orientation: 'landscape',
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0,
        },
      })
      cot.forEach((c, i) => {
        ws.getColumn(i + 1).width = c.w
      })
      ws.addRow([heThong])
      ws.addRow([truong]).font = { bold: true }
      ws.addRow([])
      ws.addRow([tieuDe]).font = { size: 14, bold: true }
      ws.addRow([`${moTa}. ${thoiDiem(d)}`])
      ws.addRow([])
      const vien = { style: 'thin' as const, color: { argb: 'FFCFD7E1' } }
      const nen = (argb: string) => ({
        type: 'pattern' as const,
        pattern: 'solid' as const,
        fgColor: { argb },
      })
      ;[cot.map((c) => c.t), ...dong].forEach((giaTri, i) => {
        const row = ws.addRow(giaTri)
        const laTong = i > dong.length - soDongTong
        cot.forEach((c, k) => {
          const o = row.getCell(k + 1)
          o.border = { top: vien, left: vien, bottom: vien, right: vien }
          o.alignment = { vertical: 'middle', wrapText: true, horizontal: c.f ? 'right' : 'left' }
          if (c.f) o.numFmt = c.f
          if (i === 0 || laTong) o.font = { bold: true }
          if (i === 0) o.fill = nen('FFE8F1FB')
          else if (laTong) o.fill = nen('FFF5F7FA')
        })
      })
      return ws
    }

    const f = '#,##0'
    const tyLe = '0.0%'
    const tangGiam = '+#,##0;[Red]-#,##0;0'
    const phan = (v: number | null) => (v === null ? '–' : v / 100)

    const tongQuan = them(
      'Tổng quan',
      'BÁO CÁO NGHIÊN CỨU KHOA HỌC',
      phamVi(d),
      [
        { t: 'Chỉ số', w: 34 },
        { t: 'Giá trị', w: 18, f },
        { t: 'Ghi chú', w: 60 },
      ],
      [
        ...chiSo(d).map((c) => [c.ten, c.so, c.y]),
        ...(d.planned
          ? [
              [
                'Tỷ lệ giải ngân',
                phan(d.disbursementRate),
                `${so(d.fundedProjects)} nhiệm vụ có kinh phí`,
              ],
              ['Dự toán (đồng)', d.planned, null],
              ['Đã chi (đồng)', d.disbursed, null],
              ['Còn lại (đồng)', d.planned - d.disbursed, null],
            ]
          : [['Tỷ lệ giải ngân', '–', CHUA_CO_KINH_PHI]]),
      ]
    )
    tongQuan.getCell(8 + chiSo(d).length, 2).numFmt = tyLe

    const cong = (lay: (t: ExecutiveDashboard['trend'][number]) => number) =>
      d.trend.reduce((s, t) => s + lay(t), 0)
    const chuaRoThang = d.isiScopus - cong((t) => t.isi + t.scopus)
    const dongBai = (ten: string, isi: number, scopus: number, truoc: number | null) => [
      ten,
      isi,
      scopus,
      isi + scopus,
      ...(d.year ? [truoc, isi + scopus - (truoc ?? 0)] : []),
    ]
    them(
      'ISI-Scopus',
      'BÀI BÁO ISI/SCOPUS',
      phamVi(d),
      [
        { t: d.year ? 'Tháng' : 'Năm', w: 14 },
        { t: 'ISI', w: 12, f },
        { t: 'Scopus', w: 12, f },
        { t: 'Tổng', w: 12, f },
        ...(d.year
          ? [
              { t: `Cùng kỳ ${d.year - 1}`, w: 16, f },
              { t: 'Tăng/giảm', w: 14, f: tangGiam },
            ]
          : []),
      ],
      [
        ...d.trend.map((t) =>
          dongBai(t.period.replace(/^T/, 'Tháng '), t.isi, t.scopus, t.previous)
        ),
        // Bài chỉ khai báo năm xuất bản thì không xếp được vào tháng nào
        ...(chuaRoThang ? [['Chưa rõ tháng', null, null, chuaRoThang]] : []),
        [
          'Tổng',
          cong((t) => t.isi),
          cong((t) => t.scopus),
          d.isiScopus,
          ...(d.year ? [d.isiScopusPrev, d.isiScopus - (d.isiScopusPrev ?? 0)] : []),
        ],
      ],
      1
    )
    them(
      'Giải ngân',
      'TỶ LỆ GIẢI NGÂN THEO KHOẢN CHI',
      phamVi(d),
      [
        { t: 'Khoản chi', w: 62 },
        { t: 'Dự toán (đồng)', w: 18, f },
        { t: 'Đã chi (đồng)', w: 18, f },
        { t: 'Còn lại (đồng)', w: 18, f },
        { t: 'Tỷ lệ', w: 12, f: tyLe },
      ],
      d.budgetLines.length
        ? [
            ...d.budgetLines.map((l) => [
              l.label,
              l.planned,
              l.disbursed,
              l.planned - l.disbursed,
              l.disbursed ? phan(l.rate) : 'Chưa chi',
            ]),
            ['Tổng', d.planned, d.disbursed, d.planned - d.disbursed, phan(d.disbursementRate)],
          ]
        : [[CHUA_CO_KINH_PHI]],
      d.budgetLines.length ? 1 : 0
    )
    const cot = cotDonVi(d)
    const dongDonVi = (hang: number | null, r: ExecutiveDashboard['total']) => [
      hang,
      r.unit,
      ...cot.map((c) => (c.k === 'lech' ? lech(r) : r[c.k])),
      phan(r.disbursementRate),
    ]
    them(
      'Xếp hạng đơn vị',
      'XẾP HẠNG NGHIÊN CỨU THEO ĐƠN VỊ',
      `Toàn trường, ${ky(d)}`,
      [
        { t: 'Hạng', w: 8 },
        { t: 'Đơn vị', w: 52 },
        ...cot.map((c) => ({ t: c.t, w: 15, f: c.k === 'lech' ? tangGiam : f })),
        { t: 'Giải ngân', w: 12, f: tyLe },
      ],
      [
        ...d.ranking.map((r) => dongDonVi(r.rank, r)),
        dongDonVi(null, d.unassigned),
        dongDonVi(null, d.total),
      ],
      1
    )
    return Buffer.from(await wb.xlsx.writeBuffer())
  }

  /** Biểu đồ cột ISI/Scopus dạng SVG, cột xám bên trái là cùng tháng năm trước */
  static bieuDo(d: ExecutiveDashboard, w = 768, h = 160): string {
    const trai = 30
    const day = 20
    const tren = 8
    const dinh = Math.max(4, ...d.trend.map((t) => Math.max(t.isi + t.scopus, t.previous ?? 0)))
    const buoc = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((b) => dinh / b <= 5) ?? 1000
    const max = Math.ceil(dinh / buoc) * buoc
    const y = (v: number) => tren + (h - tren - day) * (1 - v / max)
    const rong = (w - trai) / d.trend.length
    const cot = d.year ? Math.min(24, rong * 0.36) : Math.min(32, rong * 0.58)
    const chu = 'font-family="Roboto" font-size="10" fill="#566375"'
    const khoi = (x: number, tu: number, den: number, mau: string) =>
      den > tu
        ? `<rect x="${x}" y="${y(den)}" width="${cot}" height="${y(tu) - y(den)}" fill="${mau}"/>`
        : ''
    let s = ''
    for (let v = 0; v <= max; v += buoc) {
      s += `<line x1="${trai}" x2="${w}" y1="${y(v)}" y2="${y(v)}" stroke="#e6eaf0" stroke-width="1"/>`
      s += `<text x="${trai - 6}" y="${y(v) + 3}" text-anchor="end" ${chu}>${v}</text>`
    }
    d.trend.forEach((t, i) => {
      const giua = trai + rong * (i + 0.5)
      const x = d.year ? giua + 1 : giua - cot / 2
      s += khoi(x, 0, t.isi, MAU_ISI) + khoi(x, t.isi, t.isi + t.scopus, MAU_SCOPUS)
      if (t.previous) {
        s += khoi(giua - 1 - cot, 0, t.previous, MAU_NAM_TRUOC)
      }
      s += `<text x="${giua}" y="${h - 5}" text-anchor="middle" ${chu}>${t.period}</text>`
    })
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`
  }

  static async pdf(d: ExecutiveDashboard): Promise<Buffer> {
    // @ts-expect-error pdfmake 0.3 chưa kèm khai báo kiểu
    const { default: pdfmake } = await import('pdfmake')
    const font = (ten: string) =>
      join(dirname(require.resolve('pdfmake/package.json')), 'fonts/Roboto', `Roboto-${ten}.ttf`)
    // PDF chỉ cần font đi kèm, chặn mọi truy cập file và mạng khác
    pdfmake.setUrlAccessPolicy(() => false)
    pdfmake.setLocalAccessPolicy((p: string) => p.endsWith('.ttf'))
    pdfmake.setFonts({
      Roboto: {
        normal: font('Regular'),
        bold: font('Medium'),
        italics: font('Italic'),
        bolditalics: font('MediumItalic'),
      },
    })

    const phai = (text: string, them = {}) => ({ text, alignment: 'right', ...them })
    const oDau = (text: string, i: number) => ({
      text,
      bold: true,
      fillColor: '#e8f1fb',
      alignment: i ? 'right' : 'left',
    })
    const bang = (widths: Array<string | number>, body: unknown[]) => ({
      table: { headerRows: 1, dontBreakRows: true, widths, body },
      layout: {
        hLineWidth: () => 0.5,
        vLineWidth: () => 0,
        hLineColor: () => '#cfd7e1',
        paddingTop: () => 3,
        paddingBottom: () => 3,
      },
    })
    // Bảng khoản chi càng dài thì biểu đồ càng thấp, để cả hai nằm gọn trong trang 1
    const caoBieuDo = Math.min(160, Math.max(80, 275 - d.budgetLines.length * 17.5))
    const [heThong, truong] = await tenTruong()
    const oLech = (v: number, bold: boolean) => {
      let color
      if (v < 0) color = '#b42318'
      if (v > 0) color = '#0b6b36'
      const dau = v > 0 ? '+' : '−'
      return phai(v ? `${dau}${so(Math.abs(v))}` : '0', { bold, color })
    }
    const cot = cotDonVi(d)
    const dongDonVi = (r: ExecutiveDashboard['total'], ten: string, bold = false) => [
      { text: ten, bold },
      ...cot.map((c) => (c.k === 'lech' ? oLech(lech(r), bold) : phai(so(r[c.k]), { bold }))),
      phai(phanTram(r.disbursementRate), { bold }),
    ]

    const buffer = await pdfmake
      .createPdf({
        pageSize: 'A4',
        pageOrientation: 'landscape',
        pageMargins: [36, 32, 36, 36],
        info: { title: `Báo cáo nghiên cứu khoa học. ${phamVi(d)}` },
        defaultStyle: { font: 'Roboto', fontSize: 9, color: '#16283d' },
        styles: { h: { fontSize: 13, bold: true, margin: [0, 12, 0, 6] } },
        footer: (trang: number, tong: number) => ({
          text: `Trang ${trang}/${tong}`,
          alignment: 'right',
          margin: [36, 8, 36, 0],
          color: '#566375',
        }),
        content: [
          { text: heThong },
          { text: truong, bold: true },
          {
            text: 'BÁO CÁO NGHIÊN CỨU KHOA HỌC',
            fontSize: 16,
            bold: true,
            margin: [0, 8, 0, 0],
          },
          { text: `${phamVi(d)}. ${thoiDiem(d)}`, color: '#566375' },
          {
            margin: [0, 10, 0, 0],
            columnGap: 12,
            columns: chiSo(d).map((c) => [
              { text: c.ten },
              { text: so(c.so), fontSize: 18, bold: true },
              { text: c.y, fontSize: 8, color: '#566375' },
            ]),
          },
          { text: 'Bài báo ISI/Scopus', style: 'h' },
          {
            text: [
              { text: '■ ISI   ', color: MAU_ISI },
              { text: '■ Scopus   ', color: MAU_SCOPUS },
              ...(d.year
                ? [
                    { text: '■ ', color: MAU_NAM_TRUOC },
                    `Cùng tháng năm ${d.year - 1} (ISI + Scopus)`,
                  ]
                : []),
            ],
            margin: [0, 0, 0, 4],
          },
          { svg: this.bieuDo(d, 768, caoBieuDo), width: 768 },
          ...(d.emptyMonths.length
            ? [
                {
                  text: `Tháng ${d.emptyMonths.join(', ')} chưa cập nhật dữ liệu.`,
                  color: '#566375',
                },
              ]
            : []),
          {
            text: d.planned
              ? `Tỷ lệ giải ngân: ${phanTram(d.disbursementRate)} (${so(d.fundedProjects)} nhiệm vụ có kinh phí)`
              : 'Tỷ lệ giải ngân',
            style: 'h',
          },
          d.budgetLines.length
            ? bang(
                ['*', 95, 95, 95, 55],
                [
                  ['Khoản chi', 'Dự toán (đồng)', 'Đã chi (đồng)', 'Còn lại (đồng)', 'Tỷ lệ'].map(
                    oDau
                  ),
                  ...d.budgetLines.map((l) => [
                    l.label,
                    phai(so(l.planned)),
                    phai(so(l.disbursed)),
                    phai(so(l.planned - l.disbursed)),
                    phai(l.disbursed ? phanTram(l.rate) : 'Chưa chi'),
                  ]),
                  [
                    { text: 'Tổng', bold: true },
                    phai(so(d.planned), { bold: true }),
                    phai(so(d.disbursed), { bold: true }),
                    phai(so(d.planned - d.disbursed), { bold: true }),
                    phai(phanTram(d.disbursementRate), { bold: true }),
                  ],
                ]
              )
            : CHUA_CO_KINH_PHI,
          {
            text: `Xếp hạng nghiên cứu theo đơn vị (toàn trường, ${ky(d)})`,
            style: 'h',
            pageBreak: 'before',
          },
          bang(
            ['*', ...cot.map(() => 62), 50],
            [
              ['Đơn vị', ...cot.map((c) => c.t), 'Giải ngân'].map(oDau),
              ...d.ranking.map((r) => dongDonVi(r, `${r.rank}. ${r.unit}`)),
              dongDonVi(d.unassigned, d.unassigned.unit),
              dongDonVi(d.total, d.total.unit, true),
            ]
          ),
        ],
      })
      .getBuffer()
    return Buffer.from(buffer)
  }
}
