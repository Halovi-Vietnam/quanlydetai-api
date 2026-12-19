import * as XLSX from 'xlsx'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import Staff from '#models/staff'
import Department from '#models/department'

export interface StaffImportRowError {
  row: number
  staffCode: string
  fullName: string
  email: string
  messages: string[]
}

export interface StaffImportPreviewItem {
  row: number
  staffCode: string
  fullName: string
  email: string | null
  phone: string | null
  departmentName: string | null
  staffType: string | null
}

export interface StaffImportResult {
  totalRows: number
  validCount: number
  errorCount: number
  importedCount: number
  dryRun: boolean
  errors: StaffImportRowError[]
  preview: StaffImportPreviewItem[]
}

/** Danh sách cột file mẫu Excel */
const TEMPLATE_COLUMNS = [
  'Mã nhân viên (*)',
  'Họ và tên (*)',
  'Email',
  'Điện thoại',
  'Giới tính',
  'Ngày sinh',
  'Mã đơn vị',
  'Tên đơn vị',
  'Loại cán bộ',
  'Chức danh',
  'Học vị',
  'Học hàm',
  'Chuyên ngành',
  'Số CCCD',
  'Ghi chú',
] as const

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normHeader(h: unknown): string {
  return String(h || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function cellStr(v: unknown): string {
  if (v === null || v === undefined) return ''
  return String(v).trim()
}

/** Chuẩn hóa giới tính tiếng Việt / tiếng Anh sang MALE | FEMALE | OTHER */
function parseGender(raw: string): { value: string | null; error?: string } {
  if (!raw) return { value: null }
  const k = normHeader(raw)
  if (k === 'nam' || k === 'male' || k === 'm') return { value: 'MALE' }
  if (k === 'nu' || k === 'female' || k === 'f') return { value: 'FEMALE' }
  if (k === 'khac' || k === 'other') return { value: 'OTHER' }
  return { value: null, error: `Giới tính "${raw}" không hợp lệ (chỉ nhận Nam / Nữ / Khác).` }
}

/** Phân tích ngày sinh từ serial Excel, YYYY-MM-DD hoặc DD/MM/YYYY */
function parseDateOfBirth(raw: unknown): { value: DateTime | null; error?: string } {
  if (raw === null || raw === undefined || raw === '') return { value: null }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const parsed = XLSX.SSF.parse_date_code(raw)
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const dt = DateTime.fromObject({ year: parsed.y, month: parsed.m, day: parsed.d })
      if (dt.isValid) return { value: dt }
    }
    return { value: null, error: 'Ngày sinh không đúng định dạng ngày Excel.' }
  }

  const s = String(raw).trim()
  if (!s) return { value: null }

  const iso = DateTime.fromISO(s)
  if (iso.isValid) return { value: iso }

  const dmy = DateTime.fromFormat(s, 'd/M/yyyy')
  if (dmy.isValid) return { value: dmy }

  const dmyDash = DateTime.fromFormat(s, 'd-M-yyyy')
  if (dmyDash.isValid) return { value: dmyDash }

  return {
    value: null,
    error: `Ngày sinh "${s}" không hợp lệ (dùng DD/MM/YYYY hoặc YYYY-MM-DD).`,
  }
}

/** Ánh xạ tên cột (linh hoạt theo tiếng Việt hoặc key tiếng Anh) sang tên trường chuẩn */
function mapHeaderKey(rawHeader: unknown): string | null {
  const k = normHeader(rawHeader)
  if (!k) return null
  if (['manhanvien', 'manv', 'macanbo', 'macb', 'staffcode'].includes(k)) return 'staffCode'
  if (['hovaten', 'hoten', 'fullname', 'tennhanvien'].includes(k)) return 'fullName'
  if (['email', 'thuemail'].includes(k)) return 'email'
  if (['dienthoai', 'sdt', 'sodienthoai', 'phone'].includes(k)) return 'phone'
  if (['gioitinh', 'gender'].includes(k)) return 'gender'
  if (['ngaysinh', 'dateofbirth', 'dob'].includes(k)) return 'dateOfBirth'
  if (['madonvi', 'departmentcode'].includes(k)) return 'departmentCode'
  if (['tendonvi', 'donvi', 'departmentname'].includes(k)) return 'departmentName'
  if (['loaicanbo', 'stafftype'].includes(k)) return 'staffType'
  if (['chucdanh', 'professionaltitle'].includes(k)) return 'professionalTitle'
  if (['hocvi', 'trinhdo', 'professionaldegree'].includes(k)) return 'professionalDegree'
  if (['hocham', 'academictitle'].includes(k)) return 'academicTitle'
  if (['chuyennganh', 'major'].includes(k)) return 'major'
  if (['socccd', 'cccd', 'cmnd', 'identitynumber'].includes(k)) return 'identityNumber'
  if (['ghichu', 'note'].includes(k)) return 'note'
  return null
}

export default class StaffExcelImportService {
  /** Tạo file Excel mẫu (.xlsx) kèm sheet danh mục đơn vị tham khảo */
  static async buildTemplateBuffer(): Promise<Buffer> {
    const depts = await Department.query()
      .select(['code', 'name'])
      .orderBy('name', 'asc')

    const sampleDept = depts[0]
    const sampleRows = [
      [...TEMPLATE_COLUMNS],
      [
        'NV001',
        'Nguyễn Văn An',
        'nvan@ued.udn.vn',
        '0905123456',
        'Nam',
        '15/05/1988',
        sampleDept?.code || 'KHOA_CNTT',
        sampleDept?.name || 'Khoa Tin học',
        'Giảng viên',
        'Giảng viên chính',
        'Tiến sĩ',
        '',
        'Khoa học máy tính',
        '048088001234',
        'Dữ liệu mẫu — xóa hoặc ghi đè trước khi import',
      ],
      [
        'NV002',
        'Trần Thị Bình',
        'ttbinh@ued.udn.vn',
        '0914654321',
        'Nữ',
        '1992-10-20',
        sampleDept?.code || 'KHOA_CNTT',
        sampleDept?.name || 'Khoa Tin học',
        'Chuyên viên',
        'Chuyên viên',
        'Thạc sĩ',
        '',
        'Quản lý giáo dục',
        '',
        '',
      ],
    ]

    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet(sampleRows)
    ws['!cols'] = [
      { wch: 18 },
      { wch: 24 },
      { wch: 26 },
      { wch: 15 },
      { wch: 12 },
      { wch: 14 },
      { wch: 16 },
      { wch: 28 },
      { wch: 16 },
      { wch: 20 },
      { wch: 14 },
      { wch: 14 },
      { wch: 22 },
      { wch: 16 },
      { wch: 30 },
    ]
    XLSX.utils.book_append_sheet(wb, ws, 'DanhSachNhanSu')

    const deptRows = [
      ['Mã đơn vị', 'Tên đơn vị'],
      ...depts.map((d) => [d.code || '', d.name || '']),
    ]
    const wsDept = XLSX.utils.aoa_to_sheet(deptRows)
    wsDept['!cols'] = [{ wch: 20 }, { wch: 42 }]
    XLSX.utils.book_append_sheet(wb, wsDept, 'DanhMucDonVi')

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  }

  /** Đọc file Excel, kiểm tra hợp lệ từng dòng (trùng mã/email trong file & DB) và import */
  static async importFromBuffer(
    buffer: Buffer,
    options: { dryRun?: boolean; skipInvalid?: boolean } = {}
  ): Promise<StaffImportResult> {
    const dryRun = Boolean(options.dryRun)
    const skipInvalid = Boolean(options.skipInvalid)

    const workbook = XLSX.read(buffer, { type: 'buffer' })
    const sheetName = workbook.SheetNames[0]
    if (!sheetName) {
      throw new Error('EMPTY_WORKBOOK')
    }
    const sheet = workbook.Sheets[sheetName]
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })

    if (matrix.length < 2) {
      throw new Error('NO_DATA_ROWS')
    }

    // Ánh xạ cột từ dòng tiêu đề (dòng 1)
    const headerRow = matrix[0] || []
    const colIndexMap: Record<string, number> = {}
    headerRow.forEach((h, idx) => {
      const key = mapHeaderKey(h)
      if (key && colIndexMap[key] === undefined) {
        colIndexMap[key] = idx
      }
    })

    if (colIndexMap.staffCode === undefined || colIndexMap.fullName === undefined) {
      throw new Error('MISSING_REQUIRED_HEADERS')
    }

    // Nạp danh sách mã NV, email đang có trong DB và danh mục đơn vị 1 lần duy nhất
    const [existingStaffs, departments] = await Promise.all([
      Staff.query().select(['staffCode', 'email']),
      Department.query().select(['id', 'code', 'name']),
    ])

    const dbStaffCodes = new Set<string>()
    const dbEmails = new Set<string>()
    for (const s of existingStaffs) {
      if (s.staffCode) dbStaffCodes.add(s.staffCode.trim().toLowerCase())
      if (s.email) dbEmails.add(s.email.trim().toLowerCase())
    }

    const deptByCode = new Map<string, Department>()
    const deptByName = new Map<string, Department>()
    for (const d of departments) {
      if (d.code) deptByCode.set(d.code.trim().toLowerCase(), d)
      if (d.name) deptByName.set(d.name.trim().toLowerCase(), d)
    }

    // Theo dõi trùng trong cùng file Excel (lưu dòng xuất hiện đầu tiên)
    const fileCodeFirstRow = new Map<string, number>()
    const fileEmailFirstRow = new Map<string, number>()

    const errors: StaffImportRowError[] = []
    const validRecords: Array<{
      row: number
      data: Partial<Staff>
    }> = []

    const readCol = (rowArr: unknown[], key: string): unknown => {
      const idx = colIndexMap[key]
      return idx === undefined ? '' : rowArr[idx]
    }

    let totalRows = 0

    for (let i = 1; i < matrix.length; i += 1) {
      const rowArr = matrix[i] || []
      const isEmpty = rowArr.every((c) => cellStr(c) === '')
      if (isEmpty) continue

      totalRows += 1
      const excelRowNum = i + 1
      const rowErrors: string[] = []

      const staffCode = cellStr(readCol(rowArr, 'staffCode'))
      const fullName = cellStr(readCol(rowArr, 'fullName'))
      const email = cellStr(readCol(rowArr, 'email'))
      const phone = cellStr(readCol(rowArr, 'phone'))
      const genderRaw = cellStr(readCol(rowArr, 'gender'))
      const dobRaw = readCol(rowArr, 'dateOfBirth')
      const deptCodeRaw = cellStr(readCol(rowArr, 'departmentCode'))
      const deptNameRaw = cellStr(readCol(rowArr, 'departmentName'))
      const staffType = cellStr(readCol(rowArr, 'staffType'))
      const professionalTitle = cellStr(readCol(rowArr, 'professionalTitle'))
      const professionalDegree = cellStr(readCol(rowArr, 'professionalDegree'))
      const academicTitle = cellStr(readCol(rowArr, 'academicTitle'))
      const major = cellStr(readCol(rowArr, 'major'))
      const identityNumber = cellStr(readCol(rowArr, 'identityNumber'))
      const note = cellStr(readCol(rowArr, 'note'))

      if (!staffCode) {
        rowErrors.push('Thiếu Mã nhân viên.')
      } else {
        const codeKey = staffCode.toLowerCase()
        if (dbStaffCodes.has(codeKey)) {
          rowErrors.push(`Mã nhân viên "${staffCode}" đã tồn tại trong hệ thống.`)
        } else if (fileCodeFirstRow.has(codeKey)) {
          rowErrors.push(
            `Mã nhân viên "${staffCode}" bị trùng với dòng ${fileCodeFirstRow.get(codeKey)} trong file.`
          )
        } else {
          fileCodeFirstRow.set(codeKey, excelRowNum)
        }
      }

      if (!fullName) {
        rowErrors.push('Thiếu Họ và tên.')
      }

      if (email) {
        if (!EMAIL_REGEX.test(email)) {
          rowErrors.push(`Email "${email}" không đúng định dạng.`)
        } else {
          const emailKey = email.toLowerCase()
          if (dbEmails.has(emailKey)) {
            rowErrors.push(`Email "${email}" đã tồn tại trong hệ thống.`)
          } else if (fileEmailFirstRow.has(emailKey)) {
            rowErrors.push(
              `Email "${email}" bị trùng với dòng ${fileEmailFirstRow.get(emailKey)} trong file.`
            )
          } else {
            fileEmailFirstRow.set(emailKey, excelRowNum)
          }
        }
      }

      const genderParsed = parseGender(genderRaw)
      if (genderParsed.error) rowErrors.push(genderParsed.error)

      const dobParsed = parseDateOfBirth(dobRaw)
      if (dobParsed.error) rowErrors.push(dobParsed.error)

      let matchedDept: Department | null = null
      if (deptCodeRaw) {
        matchedDept = deptByCode.get(deptCodeRaw.toLowerCase()) || null
      }
      if (!matchedDept && deptNameRaw) {
        matchedDept = deptByName.get(deptNameRaw.toLowerCase()) || null
      }
      if ((deptCodeRaw || deptNameRaw) && !matchedDept) {
        rowErrors.push(
          `Không tìm thấy đơn vị "${deptCodeRaw || deptNameRaw}" (kiểm tra sheet DanhMucDonVi).`
        )
      }

      if (rowErrors.length > 0) {
        errors.push({
          row: excelRowNum,
          staffCode,
          fullName,
          email,
          messages: rowErrors,
        })
        continue
      }

      validRecords.push({
        row: excelRowNum,
        data: {
          staffCode,
          fullName,
          email: email || null,
          phone: phone || null,
          gender: genderParsed.value,
          dateOfBirth: dobParsed.value,
          departmentId: matchedDept?.id ?? null,
          departmentCode: matchedDept?.code ?? null,
          departmentName: matchedDept?.name ?? null,
          staffType: staffType || null,
          professionalTitle: professionalTitle || null,
          professionalDegree: professionalDegree || null,
          academicTitle: academicTitle || null,
          major: major || null,
          identityNumber: identityNumber || null,
          note: note || null,
        },
      })
    }

    const preview: StaffImportPreviewItem[] = validRecords.slice(0, 100).map((r) => ({
      row: r.row,
      staffCode: r.data.staffCode || '',
      fullName: r.data.fullName || '',
      email: r.data.email ?? null,
      phone: r.data.phone ?? null,
      departmentName: r.data.departmentName ?? null,
      staffType: r.data.staffType ?? null,
    }))

    let importedCount = 0
    const shouldInsert = !dryRun && validRecords.length > 0 && (errors.length === 0 || skipInvalid)

    if (shouldInsert) {
      await db.transaction(async (trx) => {
        for (const item of validRecords) {
          const staff = new Staff()
          staff.useTransaction(trx)
          staff.fill(item.data)
          await staff.save()
          importedCount += 1
        }
      })
    }

    return {
      totalRows,
      validCount: validRecords.length,
      errorCount: errors.length,
      importedCount,
      dryRun,
      errors,
      preview,
    }
  }
}
