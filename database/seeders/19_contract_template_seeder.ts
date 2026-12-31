import { BaseSeeder } from '@adonisjs/lucid/seeders'
import Permission from '#models/permission'
import Role from '#models/role'
import RolePermission from '#models/role_permission'
import PermissionService from '#services/permission_service'
import ContractTemplate from '#models/contract_template'
import { detectDocxPlaceholders } from '#utils/docx_placeholder_helper'
import {
  buildPublicContractTemplateUrl,
  resolveContractTemplateDir,
} from '#utils/contract_template_storage'
import { QUYET_DINH_MERGE_TRONG } from '#constants/quyet_dinh_template_variables'
import app from '@adonisjs/core/services/app'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

/**
 * US-05-01 — quyền mẫu BM.06 + seed mẫu mặc định từ resources/bm06.
 * Chạy: node ace db:seed --files=database/seeders/19_contract_template_seeder.ts
 */
const PERMS = [
  'contract_template.view',
  'contract_template.create',
  'contract_template.update',
  'contract_template.delete',
  'project.contract_manage',
]

const ROLE_CODES = ['ADMIN', 'SUPER_ADMIN', 'QUANLY_KH_CNTT_HTQT', 'RESEARCH_OFFICE']

export default class extends BaseSeeder {
  async run() {
    await PermissionService.syncMissingStandardPermissions()

    const permByCode = new Map<string, Permission>()
    for (const code of PERMS) {
      const p = await Permission.query().where('code', code).first()
      if (p) permByCode.set(code, p)
    }

    for (const roleCode of ROLE_CODES) {
      const role = await Role.query().where('code', roleCode).first()
      if (!role) continue
      for (const code of PERMS) {
        const perm = permByCode.get(code)
        if (!perm) continue
        const exists = await RolePermission.query()
          .where('role_id', role.id)
          .where('permission_id', perm.id)
          .first()
        if (!exists) {
          await RolePermission.create({ roleId: role.id, permissionId: perm.id })
        }
      }
    }

    await this.seedFile({
      code: 'BM0202_DEFAULT',
      name: 'Mẫu thuyết minh nhiệm vụ KHCN (BM-02.02)',
      description: 'Mẫu chuẩn BM-02.02_Thuyet_minh_co_bien.docx — biến {{...}} theo phụ lục thuyết minh.',
      templateType: 'THUYET_MINH',
      formCode: 'BM0202',
      fileName: 'BM-02.02_Thuyet_minh_co_bien.docx',
      source: app.makePath('resources/bm0202/BM-02.02_Thuyet_minh_co_bien.docx'),
      forceUpdate: true,
    })

    await this.seedFile({
      code: 'BM06_DEFAULT',
      name: 'Mẫu hợp đồng thực hiện nhiệm vụ (BM-02.14 / BM.06)',
      description: 'Mẫu chuẩn BM-02.14_Hop_dong_co_bien.docx — biến {{...}} theo phụ lục hợp đồng.',
      templateType: 'HOP_DONG',
      formCode: 'BM06',
      fileName: 'BM-02.14_Hop_dong_co_bien.docx',
      source: app.makePath('resources/bm06/BM-02.14_Hop_dong_co_bien.docx'),
      forceUpdate: true,
    })

    await this.seedFile({
      code: 'TB_TUYEN_CHON_UED',
      name: 'Thông báo tuyển chọn đề tài (UED)',
      description: 'Mẫu thông báo tuyển chọn tổ chức, cá nhân chủ trì đề tài — Trường ĐHSP Đà Nẵng.',
      templateType: 'THONG_BAO',
      formCode: 'TB',
      fileName: 'Template_Thong_bao_tuyen_chon_de_tai_UED.docx',
      source: app.makePath('resources/thong-bao/Template_Thong_bao_tuyen_chon_de_tai_UED.docx'),
    })

    await this.seedFile({
      code: 'QD_THANH_LAP_HD_TM',
      name: 'Quyết định thành lập Hội đồng thẩm định thuyết minh',
      description:
        'Mẫu DOCX quyết định thành lập HĐ thẩm định thuyết minh — biến {{...}} theo phụ lục phiên họp.',
      templateType: 'QUYET_DINH',
      formCode: 'QD',
      fileName: 'Quyet_dinh_thanh_lap_Hoi_dong_TEMPLATE.docx',
      source: app.makePath('resources/quyet-dinh/Quyet_dinh_thanh_lap_Hoi_dong_TEMPLATE.docx'),
    })

    await this.seedFile({
      code: 'BM0501_DEFAULT',
      name: 'Đơn đề nghị đánh giá kết quả nhiệm vụ (BM-05.01)',
      description:
        'Mẫu chuẩn BM-05.01 — biến {{...}} theo đơn đề nghị đánh giá kết quả thực hiện nhiệm vụ KHCN&ĐMST.',
      templateType: 'DON_DE_NGHI',
      formCode: 'BM0501',
      fileName: 'BM-05.01_Don_de_nghi_danh_gia_ket_qua_co_bien.docx',
      source: app.makePath(
        'resources/don-de-nghi/BM-05.01_Don_de_nghi_danh_gia_ket_qua_co_bien.docx'
      ),
      forceUpdate: true,
    })

    await this.seedFile({
      code: 'BM0502_DEFAULT',
      name: 'Báo cáo tổng kết kết quả nhiệm vụ (BM-05.02)',
      description:
        'Mẫu chuẩn BM-05.02 — biến {{...}}; mỗi bảng dữ liệu là một biến bang_*.',
      templateType: 'BAO_CAO_TONG_KET',
      formCode: 'BM0502',
      fileName: 'BM-05.02_Bao_cao_tong_ket_co_bien.docx',
      source: app.makePath(
        'resources/bao-cao-tong-ket/BM-05.02_Bao_cao_tong_ket_co_bien.docx'
      ),
      forceUpdate: true,
    })

    await this.seedFile({
      code: 'BM0506_DEFAULT',
      name: 'Biên bản đánh giá kết quả nhiệm vụ (BM-05.06)',
      description:
        'Mẫu chuẩn BM-05.06 — biên bản họp HĐ đánh giá kết quả thực hiện nhiệm vụ.',
      templateType: 'BIEN_BAN_DGCK',
      formCode: 'BM0506',
      fileName: 'BM-05.06_Bien_ban_danh_gia_ket_qua_co_bien.docx',
      source: app.makePath(
        'resources/bien-ban-dgck/BM-05.06_Bien_ban_danh_gia_ket_qua_co_bien.docx'
      ),
      forceUpdate: true,
    })

    await this.seedFile({
      code: 'BM0507_DEFAULT',
      name: 'Bản giải trình tiếp thu, hoàn thiện hồ sơ sau đánh giá (BM-05.07)',
      description:
        'Mẫu chuẩn BM-05.07 — bản giải trình tiếp thu ý kiến sau đánh giá kết quả nhiệm vụ.',
      templateType: 'BAN_GIAI_TRINH',
      formCode: 'BM0507',
      fileName: 'BM-05.07_Ban_giai_trinh_tiep_thu_co_bien.docx',
      source: app.makePath(
        'resources/ban-giai-trinh/BM-05.07_Ban_giai_trinh_tiep_thu_co_bien.docx'
      ),
      forceUpdate: true,
    })

    await this.seedFile({
      code: 'BM0510_DEFAULT',
      name: 'Biên bản nghiệm thu và thanh lý hợp đồng (BM-05.10)',
      description:
        'Mẫu chuẩn BM-05.10 — biên bản nghiệm thu và thanh lý HĐ giao nhiệm vụ KHCN&ĐMST.',
      templateType: 'THANH_LY',
      formCode: 'BM0510',
      fileName: 'BM-05.10_Bien_ban_nghiem_thu_thanh_ly_co_bien.docx',
      source: app.makePath(
        'resources/thanh-ly/BM-05.10_Bien_ban_nghiem_thu_thanh_ly_co_bien.docx'
      ),
      forceUpdate: true,
    })
  }

  /** Mẫu do người dùng tải lên, hoặc đã đúng bản trong resources, thì chạy lại seeder không ghi đè */
  private async nenGiuNguyen(row: ContractTemplate, source: string, fileName: string, dir: string) {
    const file = await fs.stat(path.join(dir, row.storedFileName || '')).catch(() => null)
    if (!file?.isFile()) return false
    if (row.uploadedBy) return true
    return row.fileName === fileName && file.size === (await fs.stat(source)).size
  }

  private async seedFile(input: {
    code: string
    name: string
    description: string
    templateType:
      | 'HOP_DONG'
      | 'THANH_LY'
      | 'THONG_BAO'
      | 'QUYET_DINH'
      | 'THUYET_MINH'
      | 'DON_DE_NGHI'
      | 'BAO_CAO_TONG_KET'
      | 'BIEN_BAN_DGCK'
      | 'BAN_GIAI_TRINH'
    formCode: string
    fileName: string
    source: string
    forceUpdate?: boolean
  }) {
    try {
      await fs.access(input.source)
    } catch {
      console.warn(`[19_contract_template] Bỏ qua ${input.code} — chưa có file ${input.source}`)
      return
    }

    const dir = await resolveContractTemplateDir()
    const existing = await ContractTemplate.query().where('code', input.code).first()
    if (existing && (await this.nenGiuNguyen(existing, input.source, input.fileName, dir))) {
      console.info(`[19_contract_template] Giữ nguyên ${input.code}`)
      return
    }

    const stored = `${Date.now()}-${randomUUID()}.docx`
    const dest = path.join(dir, stored)
    await fs.copyFile(input.source, dest)
    const stat = await fs.stat(dest)
    let detected: string[] = []
    try {
      detected = await detectDocxPlaceholders(dest)
    } catch (e) {
      console.warn('[19_contract_template] Không quét được biến:', (e as Error).message)
    }

    const mergeConfig =
      input.templateType === 'QUYET_DINH'
        ? ({
            ky_hieu: '',
            noi_nhan: '',
            tham_quyen_ky: '',
            ...QUYET_DINH_MERGE_TRONG,
          } as any)
        : undefined

    // QĐ / HĐ chuẩn: cập nhật lại file + kích hoạt mặc định khi forceUpdate.
    if (existing && (input.forceUpdate || input.templateType === 'QUYET_DINH')) {
      existing.name = input.name
      existing.description = input.description
      existing.templateType = input.templateType
      existing.formCode = input.formCode
      existing.fileName = input.fileName
      existing.storedFileName = stored
      existing.fileUrl = buildPublicContractTemplateUrl(stored)
      existing.fileSize = stat.size
      existing.detectedVariables = detected
      existing.mergeConfig = mergeConfig
      existing.isDefault = true
      existing.status = 'ACTIVE'
      existing.version = (existing.version || 1) + 1
      await existing.save()
      // Chỉ 1 mẫu mặc định cho mỗi loại
      if (
        input.templateType === 'HOP_DONG' ||
        input.templateType === 'THUYET_MINH' ||
        input.templateType === 'DON_DE_NGHI' ||
        input.templateType === 'BAO_CAO_TONG_KET' ||
        input.templateType === 'BIEN_BAN_DGCK' ||
        input.templateType === 'BAN_GIAI_TRINH' ||
        input.templateType === 'THANH_LY'
      ) {
        await ContractTemplate.query()
          .where('template_type', input.templateType)
          .whereNot('id', existing.id)
          .update({ isDefault: false })
      }
      console.info(`[19_contract_template] Đã cập nhật ${input.code}`)
      return
    }
    if (existing) {
      console.info(`[19_contract_template] Đã có ${input.code} — bỏ qua`)
      return
    }

    await ContractTemplate.create({
      code: input.code,
      name: input.name,
      description: input.description,
      templateType: input.templateType,
      formCode: input.formCode,
      fileName: input.fileName,
      storedFileName: stored,
      fileUrl: buildPublicContractTemplateUrl(stored),
      fileSize: stat.size,
      detectedVariables: detected,
      mergeConfig,
      isDefault: true,
      status: 'ACTIVE',
      version: 1,
      uploadedBy: null,
    })
    console.info(`[19_contract_template] Đã tạo ${input.code}`)
  }
}
