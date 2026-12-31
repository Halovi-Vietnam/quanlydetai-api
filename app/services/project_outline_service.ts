import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import ProjectOutline from '#models/project_outline'
import type {
  OutlineBudgetMatrix,
  OutlineExpectedResults,
  OutlineFundingBreakdown,
  OutlineMilestone,
  OutlineOtherContents,
  OutlinePartnerUnit,
  OutlinePrincipalInfo,
  OutlineProduct,
  ProjectOutlineStatus,
} from '#models/project_outline'
import {
  flattenBudgetMatrixToLines,
  normalizeBudgetMatrix,
} from '#constants/outline_budget_matrix'
import ProjectOutlineMember from '#models/project_outline_member'
import ProjectOutlineDefenseMember from '#models/project_outline_defense_member'
import ProjectOutlineBudgetLine from '#models/project_outline_budget_line'
import type { OutlineBudgetGroup } from '#models/project_outline_budget_line'
import ProjectOutlineAudit from '#models/project_outline_audit'
import ProjectProposal from '#models/project_proposal'
import OfficialAssignment from '#models/official_assignment'
import ProjectProposalMember from '#models/project_proposal_member'
import ScientificProfile from '#models/scientific_profile'
import { resolveProposalMemberRole } from '#constants/proposal_member_role'
import { mapProjectOutlineMemberToApi } from '#utils/project_outline_member_api'

/** Chuẩn hóa số tiền nguồn kinh phí (≥ 0, làm tròn). */
function normalizeFundingAmount(v: unknown): number {
  const n = Math.round(Number(v || 0))
  return Number.isFinite(n) && n > 0 ? n : 0
}

function fundingExternalAmount(f: Partial<OutlineFundingBreakdown> | null | undefined): number {
  const direct = normalizeFundingAmount(f?.externalFund)
  if (direct > 0) return direct
  return (
    normalizeFundingAmount(f?.externalStateLocal) +
    normalizeFundingAmount(f?.externalEnterprise) +
    normalizeFundingAmount(f?.externalSponsor) +
    normalizeFundingAmount(f?.externalOther)
  )
}

function normalizeFundingBreakdown(
  raw?: Partial<OutlineFundingBreakdown> | null
): OutlineFundingBreakdown {
  const schoolFund = normalizeFundingAmount(raw?.schoolFund)
  const legacyExternal =
    normalizeFundingAmount(raw?.externalStateLocal) +
    normalizeFundingAmount(raw?.externalEnterprise) +
    normalizeFundingAmount(raw?.externalSponsor) +
    normalizeFundingAmount(raw?.externalOther)
  const externalFund = fundingExternalAmount(raw)
  let stateBudget = normalizeFundingAmount(raw?.stateBudget)
  let nonStateBudget = normalizeFundingAmount(raw?.nonStateBudget)
  // Bản ghi cũ chưa có b) nhưng còn chi tiết ngoài Trường → suy lần cuối
  if (
    !stateBudget &&
    !nonStateBudget &&
    legacyExternal > 0 &&
    !normalizeFundingAmount(raw?.externalFund)
  ) {
    stateBudget = schoolFund + normalizeFundingAmount(raw?.externalStateLocal)
    nonStateBudget =
      normalizeFundingAmount(raw?.externalEnterprise) +
      normalizeFundingAmount(raw?.externalSponsor) +
      normalizeFundingAmount(raw?.externalOther)
  }
  const modeRaw = String(raw?.lumpSumMode || '').toUpperCase()
  const lumpSumMode = modeRaw === 'FULL' || modeRaw === 'PARTIAL' ? modeRaw : null
  return {
    schoolFund,
    externalFund,
    stateBudget,
    nonStateBudget,
    lumpSumMode,
    lumpSumAmount: normalizeFundingAmount(raw?.lumpSumAmount),
    nonLumpSumAmount: normalizeFundingAmount(raw?.nonLumpSumAmount),
  }
}

/** Tổng theo chủ thể bố trí = Trường + ngoài Trường. */
function fundingTotalByEntity(f: OutlineFundingBreakdown): number {
  return f.schoolFund + f.externalFund
}

function emptyExpectedResults(): OutlineExpectedResults {
  return {
    publications: [],
    appliedProducts: [],
    tangibleProducts: [],
    ipProducts: [],
    postgraduateTraining: [],
  }
}

function normalizeExpectedResults(
  raw?: Partial<OutlineExpectedResults> | null
): OutlineExpectedResults {
  const src = raw && typeof raw === 'object' ? raw : emptyExpectedResults()
  const asArr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
  return {
    publications: asArr(src.publications).map((r: any, i) => ({
      id: String(r?.id || `pub-${i + 1}`),
      category: String(r?.category || 'DOMESTIC'),
      content: String(r?.content || '').trim(),
      quantity: String(r?.quantity || '').trim() || null,
      scienceRequirement: String(r?.scienceRequirement || '').trim() || null,
      note: String(r?.note || '').trim() || null,
    })),
    appliedProducts: asArr(src.appliedProducts).map((r: any, i) => ({
      id: String(r?.id || `app-${i + 1}`),
      name: String(r?.name || '').trim(),
      scienceRequirement: String(r?.scienceRequirement || '').trim() || null,
      note: String(r?.note || '').trim() || null,
    })),
    tangibleProducts: asArr(src.tangibleProducts).map((r: any, i) => ({
      id: String(r?.id || `tan-${i + 1}`),
      name: String(r?.name || '').trim(),
      unit: String(r?.unit || '').trim() || null,
      qualityRequired: String(r?.qualityRequired || '').trim() || null,
      qualitySampleDomestic: String(r?.qualitySampleDomestic || '').trim() || null,
      qualitySampleWorld: String(r?.qualitySampleWorld || '').trim() || null,
      quantityScale: String(r?.quantityScale || '').trim() || null,
    })),
    ipProducts: asArr(src.ipProducts).map((r: any, i) => ({
      id: String(r?.id || `ip-${i + 1}`),
      name: String(r?.name || '').trim(),
      scienceRequirement: String(r?.scienceRequirement || '').trim() || null,
      note: String(r?.note || '').trim() || null,
    })),
    postgraduateTraining: asArr(src.postgraduateTraining).map((r: any, i) => ({
      id: String(r?.id || `trn-${i + 1}`),
      level: String(r?.level || '').trim(),
      quantity: String(r?.quantity || '').trim() || null,
      major: String(r?.major || '').trim() || null,
      note: String(r?.note || '').trim() || null,
    })),
  }
}

/** Có ít nhất một dòng kết quả dự kiến có nội dung */
function hasExpectedResultsContent(er: OutlineExpectedResults | null | undefined): boolean {
  if (!er) return false
  if (er.publications.some((r) => r.content.trim())) return true
  if (er.appliedProducts.some((r) => r.name.trim())) return true
  if (er.tangibleProducts.some((r) => r.name.trim())) return true
  if (er.ipProducts.some((r) => r.name.trim())) return true
  if (er.postgraduateTraining.some((r) => r.level.trim() || r.major?.trim())) return true
  return false
}

/** Đồng bộ sang expected_products cũ (tương thích báo cáo / validate cũ) */
function deriveExpectedProducts(er: OutlineExpectedResults): OutlineProduct[] {
  const fromApplied = er.appliedProducts
    .filter((r) => r.name.trim())
    .map((r) => ({
      name: r.name.trim(),
      quantity: null,
      quality: r.scienceRequirement || null,
    }))
  const fromTangible = er.tangibleProducts
    .filter((r) => r.name.trim())
    .map((r) => ({
      name: r.name.trim(),
      quantity: r.quantityScale || null,
      quality: r.qualityRequired || null,
    }))
  const fromIp = er.ipProducts
    .filter((r) => r.name.trim())
    .map((r) => ({
      name: r.name.trim(),
      quantity: null,
      quality: r.scienceRequirement || null,
    }))
  return [...fromApplied, ...fromTangible, ...fromIp]
}

type BudgetLineInput = {
  groupCode: OutlineBudgetGroup
  content: string
  amount: number
  note?: string | null
  lineOrder?: number
}

export default class ProjectOutlineService {
  static async generateCode(): Promise<string> {
    const year = DateTime.now().year
    const prefix = `TM-${year}-`
    const rows = await ProjectOutline.query()
      .where('code', 'like', `${prefix}%`)
      .select('code')
    let maxSeq = 0
    for (const r of rows) {
      const suffix = String(r.code || '').replace(prefix, '')
      if (/^\d+$/.test(suffix)) {
        const n = Number(suffix)
        if (n > maxSeq) maxSeq = n
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`
  }

  /** Kiểm tra đề xuất đủ điều kiện soạn thuyết minh */
  static assertEligibleProposal(p: ProjectProposal) {
    if (p.catalogRegistrationStatus === 'DA_GIAO' && p.canWriteOutline) return null
    // Ý tưởng được mời thẳng lập thuyết minh
    if (p.status === 'APPROVED' && p.sourceIdeaId && p.canWriteOutline) return null
    if (p.status !== 'DUOC_CHON' || !p.canWriteOutline) {
      return 'Đề xuất chưa đủ điều kiện soạn thuyết minh.'
    }
    return null
  }

  /** Nội dung HTML editor có chữ thật (bỏ thẻ rỗng) */
  static hasHtmlContent(html?: string | null) {
    if (!html) return false
    const text = html
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return text.length > 0
  }

  /** Plain text từ đề xuất → HTML cho editor */
  static textToHtml(raw?: string | null): string | null {
    if (!raw?.trim()) return null
    const t = raw.trim()
    if (/<[a-z][\s\S]*>/i.test(t)) return t
    const escaped = t
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
    return `<p>${escaped.replace(/\n/g, '<br>')}</p>`
  }

  /** Suy ngày bắt đầu / kết thúc từ năm + thời gian thực hiện đề xuất */
  static datesFromProposal(proposal: ProjectProposal): {
    startDate: DateTime | null
    endDate: DateTime | null
  } {
    const months = Number(proposal.durationMonths || 0)
    if (!proposal.year || months <= 0) return { startDate: null, endDate: null }
    const startDate = DateTime.fromObject({ year: proposal.year, month: 1, day: 1 }).startOf('day')
    const endDate = startDate.plus({ months }).minus({ days: 1 })
    return { startDate, endDate }
  }

  /** Map field từ đề xuất → bản thuyết minh (copy lần đầu) */
  static mapProposalFields(proposal: ProjectProposal) {
    const { startDate, endDate } = this.datesFromProposal(proposal)
    return {
      title: proposal.title,
      projectProcessTypeId: proposal.projectProcessTypeId,
      level: proposal.level,
      field: proposal.field,
      startDate,
      endDate,
      requestedBudget: Number(proposal.requestedBudgetTotal || 0),
      hostUnit: proposal.ownerUnit || null,
      hostOrganization: proposal.ownerUnit
        ? {
            name: proposal.ownerUnit,
            orgCode: null,
            phone: null,
            address: null,
            leaderName: null,
            experienceHtml: null,
            teamCapacityHtml: null,
          }
        : null,
      // Chưa có field riêng trên đề xuất → lấy tóm tắt làm gợi ý
      urgency: this.textToHtml(proposal.summary),
      detailedObjectives: this.textToHtml(proposal.objectives),
      researchContent: this.textToHtml(proposal.contentOutline),
      methodology: null as string | null,
      milestones: [] as { content: string; startDate?: string | null; endDate?: string | null; expectedResult?: string | null }[],
      expectedProducts: proposal.expectedResults
        ? [{ name: proposal.expectedResults.trim(), quantity: null, quality: null }]
        : [],
      summary: proposal.summary || null,
      councilFeedback: proposal.councilAdjustmentNote || null,
      ownerId: proposal.ownerId,
      ownerName: proposal.ownerName,
      ownerEmail: proposal.ownerEmail,
      ownerUnit: proposal.ownerUnit,
    }
  }

  /**
   * Bản nháp trống / thiếu: đổ lại từ đề xuất (không ghi đè field đã có nội dung).
   */
  static async syncEmptyFieldsFromProposal(outline: ProjectOutline, proposal: ProjectProposal) {
    if (outline.status !== 'THUYETMINH_DRAFT') return false
    const mapped = this.mapProposalFields(proposal)
    let changed = false

    const setIfEmpty = (key: keyof typeof mapped, currentEmpty: boolean) => {
      if (!currentEmpty) return
      const v = mapped[key]
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) return
      ;(outline as any)[key] = v
      changed = true
    }

    setIfEmpty('title', !outline.title?.trim())
    setIfEmpty('projectProcessTypeId', !outline.projectProcessTypeId)
    setIfEmpty('level', !outline.level)
    setIfEmpty('field', !outline.field)
    setIfEmpty('startDate', !outline.startDate)
    setIfEmpty('endDate', !outline.endDate)
    setIfEmpty('requestedBudget', !Number(outline.requestedBudget))
    setIfEmpty('hostUnit', !outline.hostUnit?.trim())
    if (!outline.hostOrganization?.name?.trim() && mapped.hostOrganization) {
      outline.hostOrganization = mapped.hostOrganization
      changed = true
    }
    setIfEmpty('urgency', !this.hasHtmlContent(outline.urgency))
    setIfEmpty('detailedObjectives', !this.hasHtmlContent(outline.detailedObjectives))
    setIfEmpty('researchContent', !this.hasHtmlContent(outline.researchContent))
    setIfEmpty('summary', !outline.summary?.trim())
    setIfEmpty('councilFeedback', !outline.councilFeedback?.trim())
    if (!(outline.expectedProducts || []).some((p) => p.name?.trim()) && mapped.expectedProducts.length) {
      outline.expectedProducts = mapped.expectedProducts
      changed = true
    }

    if (changed) {
      const members = await this.loadMembers(outline.id)
      const budgetLines = await this.loadBudgetLines(outline.id)
      outline.completionPercent = this.calcCompletion(outline, members, budgetLines)
      await outline.save()
    }
    return changed
  }

  /**
   * US-04-01: chỉ người đề xuất (owner) hoặc Chủ nhiệm (PRINCIPAL gắn hồ sơ) được soạn.
   * Thành viên khác (Thư ký / Thành viên) không được.
   */
  static async userCanWriteOutline(proposal: ProjectProposal, userId: number): Promise<boolean> {
    const giao = await OfficialAssignment.query().where('danh_muc_id', proposal.id).first()
    if (giao) return Number(giao.principalUserId) === Number(userId)
    if (Number(proposal.ownerId) === Number(userId)) return true

    const profile = await ScientificProfile.query().where('user_id', userId).first()
    if (!profile) return false

    const principal = await ProjectProposalMember.query()
      .where('project_proposal_id', proposal.id)
      .where('role', 'PRINCIPAL')
      .where('profile_id', profile.id)
      .first()
    if (principal) return true

    // Chủ nhiệm đã gắn trên bản thuyết minh (seed / soạn form)
    const outline = await ProjectOutline.query().where('project_proposal_id', proposal.id).select('id').first()
    if (!outline) return false
    const outlinePrincipal = await ProjectOutlineMember.query()
      .where('project_outline_id', outline.id)
      .where('role', 'PRINCIPAL')
      .where('profile_id', profile.id)
      .first()
    return !!outlinePrincipal
  }

  /** Id đề xuất mà user là owner hoặc CNĐT */
  static async proposalIdsWritableByUser(userId: number): Promise<number[]> {
    const owned = await ProjectProposal.query()
      .where('owner_id', userId)
      .where('status', 'DUOC_CHON')
      .where('can_write_outline', true)
      .select('id')

    const profile = await ScientificProfile.query().where('user_id', userId).first()
    let asPrincipal: ProjectProposal[] = []
    if (profile) {
      const memberRows = await ProjectProposalMember.query()
        .where('profile_id', profile.id)
        .where('role', 'PRINCIPAL')
        .select('project_proposal_id')
      const ids = memberRows.map((m) => m.projectProposalId)
      if (ids.length) {
        asPrincipal = await ProjectProposal.query()
          .whereIn('id', ids)
          .where('status', 'DUOC_CHON')
          .where('can_write_outline', true)
          .select('id')
      }
    }

    // Thuyết minh đã gắn user làm PRINCIPAL (kể cả khi đề xuất chưa có member)
    let fromOutline: number[] = []
    if (profile) {
      const outlineRows = await ProjectOutlineMember.query()
        .where('profile_id', profile.id)
        .where('role', 'PRINCIPAL')
        .select('project_outline_id')
      const outlineIds = outlineRows
        .map((r) => Number(r.projectOutlineId))
        .filter((id) => Number.isFinite(id) && id > 0)
      if (outlineIds.length) {
        const outlines = await ProjectOutline.query()
          .whereIn('id', outlineIds)
          .select('project_proposal_id')
        fromOutline = outlines
          .map((o) => Number(o.projectProposalId))
          .filter((id) => Number.isFinite(id) && id > 0)
      }
    }

    const toId = (v: unknown) => {
      const n = Number(v)
      return Number.isFinite(n) && n > 0 ? n : null
    }
    const base = [
      ...new Set(
        [
          ...owned.map((p) => toId(p.id)),
          ...asPrincipal.map((p) => toId(p.id)),
          ...fromOutline.map((id) => toId(id)),
        ].filter((id): id is number => id != null)
      ),
    ]
    const giao = await OfficialAssignment.query().select('danh_muc_id', 'principal_user_id')
    const daGiao = new Set(
      giao.map((g) => toId(g.danhMucId)).filter((id): id is number => id != null)
    )
    const cuaToi = giao
      .filter((g) => Number(g.principalUserId) === Number(userId))
      .map((g) => toId(g.danhMucId))
      .filter((id): id is number => id != null)
    return [...new Set([...base.filter((id) => !daGiao.has(id)), ...cuaToi])]
  }

  /** Thuyết minh user được theo dõi: là thành viên hoặc nằm trong hội đồng bảo vệ. */
  static async outlineIdsFollowedByUser(userId: number): Promise<number[]> {
    const ids = new Set<number>()
    const addId = (v: unknown) => {
      const n = Number(v)
      if (Number.isFinite(n) && n > 0) ids.add(n)
    }
    const profile = await ScientificProfile.query().where('user_id', userId).select('id').first()
    if (profile) {
      const rows = await ProjectOutlineMember.query()
        .where('profile_id', profile.id)
        .select('project_outline_id')
      for (const row of rows) addId(row.projectOutlineId)
    }
    const sessions = await ProjectOutlineDefenseMember.query().where('user_id', userId).select('session_id')
    const sessionIds = sessions
      .map((s) => Number(s.sessionId))
      .filter((id) => Number.isFinite(id) && id > 0)
    if (sessionIds.length) {
      const outlines = await ProjectOutline.query()
        .whereIn('active_defense_session_id', sessionIds)
        .select('id')
      for (const row of outlines) addId(row.id)
    }
    return [...ids]
  }

  static async userFollowsOutline(
    outline: { id: number; activeDefenseSessionId: number | null },
    userId: number
  ) {
    const profile = await ScientificProfile.query().where('user_id', userId).select('id').first()
    if (profile) {
      const mem = await ProjectOutlineMember.query()
        .where('project_outline_id', outline.id)
        .where('profile_id', profile.id)
        .first()
      if (mem) return true
    }
    if (!outline.activeDefenseSessionId) return false
    const hd = await ProjectOutlineDefenseMember.query()
      .where('session_id', outline.activeDefenseSessionId)
      .where('user_id', userId)
      .first()
    return !!hd
  }

  /** User id của thành viên đã có hồ sơ, trừ người được loại. */
  static async memberUserIds(outlineId: number, exceptUserId?: number | null) {
    const members = await ProjectOutlineMember.query()
      .where('project_outline_id', outlineId)
      .whereNotNull('profile_id')
      .select('profile_id')
    const profileIds = members
      .map((m) => Number(m.profileId))
      .filter((id) => Number.isFinite(id) && id > 0)
    if (!profileIds.length) return []
    const profiles = await ScientificProfile.query()
      .whereIn('id', profileIds)
      .whereNotNull('user_id')
      .select('user_id')
    const except = exceptUserId != null ? Number(exceptUserId) : null
    return [
      ...new Set(
        profiles
          .map((p) => Number(p.userId))
          .filter((id) => Number.isFinite(id) && id > 0 && id !== except)
      ),
    ]
  }

  /** Copy thông tin đề xuất → bản thuyết minh mới */
  static async createFromProposal(proposal: ProjectProposal, actorId: number) {
    await proposal.load('members')
    const code = await this.generateCode()
    const mapped = this.mapProposalFields(proposal)

    const outline = await ProjectOutline.create({
      projectProposalId: proposal.id,
      code,
      status: 'THUYETMINH_DRAFT',
      ...mapped,
      partnerUnits: [],
      outlineFileUrl: null,
      appendixFileUrl: null,
      completionPercent: 0,
    })

    // Kinh phí chi tiết sơ bộ từ ghi chú đề xuất (nếu có)
    if (proposal.requestedBudgetDetail?.trim()) {
      await ProjectOutlineBudgetLine.create({
        projectOutlineId: outline.id,
        groupCode: 'KHAC',
        content: proposal.requestedBudgetDetail.trim().slice(0, 500),
        amount: Number(proposal.requestedBudgetTotal || 0),
        note: 'Sao chép từ kinh phí đề xuất',
        lineOrder: 1,
      })
    }

    const ownerProfile = proposal.members?.length
      ? null
      : await ScientificProfile.findBy('user_id', proposal.ownerId)
    const sourceMembers: Array<{
      profileId?: number | null
      studentId?: number | null
      departmentId?: number | null
      fullName?: string
      memberOrder?: number
      role?: string
      affiliationType?: string | null
      affiliationUnits?: string[]
    }> = proposal.members?.length
      ? proposal.members
      : [
          {
            profileId: ownerProfile?.id ?? null,
            studentId: null,
            departmentId: ownerProfile?.departmentId ?? null,
            fullName: proposal.ownerName,
            memberOrder: 1,
            role: 'PRINCIPAL',
            affiliationType: null,
            affiliationUnits: [],
          },
        ]

    for (const [i, m] of sourceMembers.entries()) {
      await ProjectOutlineMember.create({
        projectOutlineId: outline.id,
        profileId: m.profileId ?? null,
        studentId: m.studentId ?? null,
        departmentId: m.departmentId ?? null,
        fullName: m.fullName || proposal.ownerName,
        memberOrder: m.memberOrder ?? i + 1,
        role: resolveProposalMemberRole(m.role),
        affiliationType: m.affiliationType ?? null,
        affiliationUnits: m.affiliationUnits ?? [],
        gender: (m as any).gender ?? null,
        isMultiAffiliationOutsideUdn: !!(m as any).isMultiAffiliationOutsideUdn,
        contributionPercent:
          (m as any).contributionPercent != null
            ? Number((m as any).contributionPercent)
            : null,
        participationHours: null,
      })
    }

    await this.writeAudit(outline.id, actorId, 'CREATE_FROM_PROPOSAL', null, 'THUYETMINH_DRAFT', {
      projectProposalId: proposal.id,
      proposalCode: proposal.code,
    })

    outline.completionPercent = this.calcCompletion(
      outline,
      await this.loadMembers(outline.id),
      await this.loadBudgetLines(outline.id)
    )
    await outline.save()
    return outline
  }

  static async loadMembers(outlineId: number) {
    return ProjectOutlineMember.query()
      .where('project_outline_id', outlineId)
      .preload('profile', (q) =>
        q.select('id', 'gender', 'full_name', 'degree', 'academic_title')
      )
      .preload('student', (q) => q.select('id', 'gender', 'full_name'))
      .orderBy('member_order', 'asc')
  }

  static async loadBudgetLines(outlineId: number) {
    return ProjectOutlineBudgetLine.query()
      .where('project_outline_id', outlineId)
      .orderBy('line_order', 'asc')
  }

  static async writeAudit(
    outlineId: number,
    actorId: number | null,
    action: string,
    fromStatus: string | null,
    toStatus: string | null,
    note?: unknown
  ) {
    await ProjectOutlineAudit.create({
      projectOutlineId: outlineId,
      actorId,
      action,
      fromStatus,
      toStatus,
      note: note == null ? null : typeof note === 'string' ? note : JSON.stringify(note),
    })
  }

  static parseDate(v?: string | null): DateTime | null {
    if (!v) return null
    const d = DateTime.fromISO(v)
    return d.isValid ? d : null
  }

  static calcCompletion(
    o: ProjectOutline,
    members: ProjectOutlineMember[],
    budgetLines: ProjectOutlineBudgetLine[]
  ): number {
    const checks = [
      !!o.title?.trim(),
      !!o.projectProcessTypeId || !!o.level,
      !!o.startDate,
      !!o.endDate,
      Number(o.requestedBudget) >= 0 && o.requestedBudget !== null,
      !!o.hostUnit?.trim(),
      this.hasHtmlContent(o.urgency),
      this.hasHtmlContent(o.detailedObjectives),
      this.hasHtmlContent(o.researchContent),
      // Tạm ẩn phương pháp trên FE — không tính vào % hoàn thành
      // this.hasHtmlContent(o.methodology),
      (o.milestones || []).some((m) => this.hasHtmlContent(m.content) || !!m.content?.trim()),
      hasExpectedResultsContent(o.expectedResults) ||
        (o.expectedProducts || []).some((p) => !!p.name?.trim()),
      members.some((m) => m.role === 'PRINCIPAL'),
      members.length > 0 && members.every((m) => !!m.fullName?.trim()),
      budgetLines.length > 0,
      !!o.outlineFileUrl?.trim(),
    ]
    const done = checks.filter(Boolean).length
    return Math.round((done / checks.length) * 100)
  }

  static validateForSubmit(
    o: ProjectOutline,
    members: ProjectOutlineMember[],
    budgetLines: ProjectOutlineBudgetLine[]
  ): string[] {
    const errors: string[] = []
    if (!o.title?.trim()) errors.push('Thiếu tên đề tài.')
    if (!o.projectProcessTypeId && !o.level) errors.push('Thiếu loại / cấp đề tài.')
    if (!o.startDate) errors.push('Thiếu ngày bắt đầu.')
    if (!o.endDate) errors.push('Thiếu ngày kết thúc.')
    if (o.startDate && o.endDate && o.startDate >= o.endDate) {
      errors.push('Ngày bắt đầu phải nhỏ hơn ngày kết thúc.')
    }
    if (o.requestedBudget == null || Number(o.requestedBudget) < 0) {
      errors.push('Kinh phí đề nghị không hợp lệ.')
    }
    if (!o.hostUnit?.trim() && !o.hostOrganization?.name?.trim()) {
      errors.push('Thiếu tên tổ chức chủ trì nhiệm vụ.')
    }
    if (!this.hasHtmlContent(o.urgency)) errors.push('Thiếu tính cấp thiết.')
    if (!this.hasHtmlContent(o.detailedObjectives)) errors.push('Thiếu mục tiêu.')
    if (!this.hasHtmlContent(o.researchContent)) {
      errors.push('Thiếu nội dung và phương pháp thực hiện.')
    }
    // Tạm không bắt buộc phương pháp (đã ẩn trên FE)
    if (!(o.milestones || []).some((m) => this.hasHtmlContent(m.content) || !!m.content?.trim())) {
      errors.push('Cần ít nhất một mốc tiến độ.')
    }
    if (
      !hasExpectedResultsContent(o.expectedResults) &&
      !(o.expectedProducts || []).some((p) => !!p.name?.trim())
    ) {
      errors.push('Cần ít nhất một kết quả/sản phẩm dự kiến.')
    }
    if (!members.some((m) => m.role === 'PRINCIPAL')) {
      errors.push('Thiếu chủ nhiệm đề tài.')
    }
    for (const m of members) {
      if (!m.fullName?.trim()) errors.push('Thành viên thiếu họ tên.')
    }
    if (!budgetLines.length) errors.push('Thiếu kinh phí chi tiết.')
    const totalDetail = budgetLines.reduce((s, l) => s + Number(l.amount || 0), 0)
    const deXuat = Number(o.requestedBudget || 0)
    // Chỉ chặn khi tổng chi tiết lớn hơn kinh phí đề xuất (được phép nhỏ hơn)
    if (totalDetail > deXuat) {
      errors.push(
        `Tổng kinh phí chi tiết (${totalDetail.toLocaleString('vi-VN')}đ) lớn hơn kinh phí đề xuất (${deXuat.toLocaleString('vi-VN')}đ).`
      )
    }
    // Quy tắc giới hạn mục Văn phòng phẩm <= 2% tổng kinh phí
    if (o.budgetMatrix) {
      const bm = normalizeBudgetMatrix(o.budgetMatrix)
      const tongVanPhong =
        Number(bm.STATE_LUMP?.VAN_PHONG || 0) +
        Number(bm.STATE_NON_LUMP?.VAN_PHONG || 0) +
        Number(bm.NON_STATE?.VAN_PHONG || 0)
      const tongKinhPhi = totalDetail > 0 ? totalDetail : deXuat
      const toiDaVanPhong = Math.round(tongKinhPhi * 0.02)
      if (tongKinhPhi > 0 && tongVanPhong > toiDaVanPhong) {
        const tyLe = ((tongVanPhong / tongKinhPhi) * 100).toFixed(2)
        errors.push(
          `Mục "Văn phòng phẩm, thông tin liên lạc, in ấn" (${tongVanPhong.toLocaleString('vi-VN')}đ, chiếm ${tyLe}%) vượt quá giới hạn tối đa 2% tổng kinh phí (${toiDaVanPhong.toLocaleString('vi-VN')}đ).`
        )
      }
    }
    if (!o.outlineFileUrl?.trim()) errors.push('Thiếu file thuyết minh (PDF/DOCX).')
    return [...new Set(errors)]
  }

  static async replaceMembers(
    outlineId: number,
    members: Array<{
      profileId?: number | null
      studentId?: number | null
      departmentId?: number | null
      fullName: string
      memberOrder?: number
      authorOrder?: number
      role?: string
      proposalMemberRole?: string
      affiliationType?: string | null
      affiliationUnits?: string[]
      contributionPercent?: number | null
      participationHours?: number | null
      gender?: string | null
      isMultiAffiliationOutsideUdn?: boolean
      // snake_case từ FE AuthorsEditor
      profile_id?: number | null
      student_id?: number | null
      full_name?: string
      member_order?: number
      author_order?: number
      affiliation_type?: string | null
      affiliation_units?: string[]
      contribution_percent?: number | null
      is_multi_affiliation_outside_udn?: boolean
    }>
  ) {
    await ProjectOutlineMember.query().where('project_outline_id', outlineId).delete()
    for (const [i, raw] of members.entries()) {
      const fullName = String(raw.fullName || raw.full_name || '').trim()
      if (!fullName) continue
      const order = Number(raw.memberOrder ?? raw.authorOrder ?? raw.member_order ?? raw.author_order ?? i + 1)
      const role = resolveProposalMemberRole(raw.proposalMemberRole || raw.role)
      const units = raw.affiliationUnits ?? raw.affiliation_units ?? []
      await ProjectOutlineMember.create({
        projectOutlineId: outlineId,
        profileId: raw.profileId ?? raw.profile_id ?? null,
        studentId: raw.studentId ?? raw.student_id ?? null,
        departmentId: raw.departmentId ?? null,
        fullName,
        memberOrder: Number.isFinite(order) && order > 0 ? order : i + 1,
        role,
        affiliationType: raw.affiliationType ?? raw.affiliation_type ?? null,
        affiliationUnits: Array.isArray(units) ? units : [],
        gender: raw.gender ?? null,
        isMultiAffiliationOutsideUdn: !!(
          raw.isMultiAffiliationOutsideUdn ?? raw.is_multi_affiliation_outside_udn
        ),
        contributionPercent:
          raw.contributionPercent != null
            ? Number(raw.contributionPercent)
            : raw.contribution_percent != null
              ? Number(raw.contribution_percent)
              : null,
        participationHours:
          raw.participationHours == null ? null : Number(raw.participationHours),
      })
    }
  }

  static async replaceBudgetLines(outlineId: number, lines: BudgetLineInput[]) {
    await ProjectOutlineBudgetLine.query().where('project_outline_id', outlineId).delete()
    for (const [i, l] of lines.entries()) {
      await ProjectOutlineBudgetLine.create({
        projectOutlineId: outlineId,
        groupCode: l.groupCode,
        content: l.content.trim(),
        amount: Math.round(Number(l.amount || 0)),
        note: l.note?.trim() || null,
        lineOrder: l.lineOrder ?? i + 1,
      })
    }
  }

  static applyDraftFields(
    outline: ProjectOutline,
    payload: {
      title?: string
      projectProcessTypeId?: number | null
      level?: string | null
      field?: string | null
      startDate?: string | null
      endDate?: string | null
      requestedBudget?: number
      fundingBreakdown?: Partial<OutlineFundingBreakdown> | null
      budgetMatrix?: Partial<OutlineBudgetMatrix> | null
      principalInfo?: Partial<OutlinePrincipalInfo> | null
      hostUnit?: string | null
      hostOrganization?: {
        name?: string | null
        orgCode?: string | null
        phone?: string | null
        address?: string | null
        leaderName?: string | null
        experienceHtml?: string | null
        teamCapacityHtml?: string | null
      } | null
      partnerUnits?: OutlinePartnerUnit[]
      urgency?: string | null
      detailedObjectives?: string | null
      researchContent?: string | null
      methodology?: string | null
      milestones?: OutlineMilestone[]
      expectedProducts?: OutlineProduct[]
      expectedResults?: Partial<OutlineExpectedResults> | null
      otherContents?: Partial<OutlineOtherContents> | null
      summary?: string | null
      outlineFileUrl?: string | null
      appendixFileUrl?: string | null
    }
  ) {
    if (payload.title !== undefined) outline.title = payload.title
    if (payload.projectProcessTypeId !== undefined) {
      outline.projectProcessTypeId = payload.projectProcessTypeId
    }
    if (payload.level !== undefined) outline.level = payload.level
    if (payload.field !== undefined) outline.field = payload.field
    if (payload.startDate !== undefined) outline.startDate = this.parseDate(payload.startDate)
    if (payload.endDate !== undefined) outline.endDate = this.parseDate(payload.endDate)
    if (payload.fundingBreakdown !== undefined) {
      if (payload.fundingBreakdown && typeof payload.fundingBreakdown === 'object') {
        const fb = normalizeFundingBreakdown(payload.fundingBreakdown)
        outline.fundingBreakdown = fb
        // Đồng bộ tổng theo chủ thể → requested_budget
        outline.requestedBudget = fundingTotalByEntity(fb)
      } else {
        outline.fundingBreakdown = null
      }
    } else if (payload.requestedBudget !== undefined) {
      outline.requestedBudget = Math.round(Number(payload.requestedBudget || 0))
    }
    if (payload.budgetMatrix !== undefined) {
      if (payload.budgetMatrix && typeof payload.budgetMatrix === 'object') {
        outline.budgetMatrix = normalizeBudgetMatrix(payload.budgetMatrix)
      } else {
        outline.budgetMatrix = null
      }
    }
    if (payload.principalInfo !== undefined) {
      if (payload.principalInfo && typeof payload.principalInfo === 'object') {
        const p = payload.principalInfo
        outline.principalInfo = {
          profileId: p.profileId != null ? Number(p.profileId) || null : null,
          fullName: String(p.fullName || '').trim() || null,
          identityNumber: String(p.identityNumber || '').trim() || null,
          dateOfBirth: String(p.dateOfBirth || '').trim() || null,
          gender: String(p.gender || '').trim() || null,
          academicTitleDegree: String(p.academicTitleDegree || '').trim() || null,
          professionalTitle: String(p.professionalTitle || '').trim() || null,
          position: String(p.position || '').trim() || null,
          phone: String(p.phone || '').trim() || null,
          email: String(p.email || '').trim() || null,
          organization: String(p.organization || '').trim() || null,
          workAddress: String(p.workAddress || '').trim() || null,
        }
        // Đồng bộ cột cũ — HĐ / danh sách còn đọc ownerName, ownerEmail, ownerUnit
        if (outline.principalInfo.fullName) outline.ownerName = outline.principalInfo.fullName
        if (outline.principalInfo.email) outline.ownerEmail = outline.principalInfo.email
        if (outline.principalInfo.organization) outline.ownerUnit = outline.principalInfo.organization
      } else {
        outline.principalInfo = null
      }
    }
    if (payload.hostOrganization !== undefined) {
      const h = payload.hostOrganization
      if (h && typeof h === 'object') {
        outline.hostOrganization = {
          name: String(h.name || '').trim(),
          orgCode: String(h.orgCode || '').trim() || null,
          phone: String(h.phone || '').trim() || null,
          address: String(h.address || '').trim() || null,
          leaderName: String(h.leaderName || '').trim() || null,
          experienceHtml: h.experienceHtml != null ? String(h.experienceHtml) : null,
          teamCapacityHtml: h.teamCapacityHtml != null ? String(h.teamCapacityHtml) : null,
        }
        // Đồng bộ tên → host_unit (validate / báo cáo cũ)
        if (outline.hostOrganization.name) {
          outline.hostUnit = outline.hostOrganization.name
        }
      } else {
        outline.hostOrganization = null
      }
    }
    if (payload.hostUnit !== undefined && payload.hostOrganization === undefined) {
      outline.hostUnit = payload.hostUnit
      // Bổ sung name vào JSON nếu chưa có
      if (payload.hostUnit?.trim()) {
        outline.hostOrganization = {
          ...(outline.hostOrganization || {
            name: '',
            orgCode: null,
            phone: null,
            address: null,
            leaderName: null,
            experienceHtml: null,
            teamCapacityHtml: null,
          }),
          name: payload.hostUnit.trim(),
        }
      }
    }
    if (payload.partnerUnits !== undefined) {
      outline.partnerUnits = (payload.partnerUnits || [])
        .filter((p) => String(p?.name || '').trim())
        .map((p) => ({
          name: String(p.name || '').trim(),
          orgCode: String(p.orgCode || '').trim() || null,
          phone: String(p.phone || '').trim() || null,
          address: String(p.address || '').trim() || null,
          role: p.role != null ? String(p.role).trim() || null : null,
        }))
    }
    if (payload.urgency !== undefined) outline.urgency = payload.urgency
    if (payload.detailedObjectives !== undefined) {
      outline.detailedObjectives = payload.detailedObjectives
    }
    if (payload.researchContent !== undefined) outline.researchContent = payload.researchContent
    if (payload.methodology !== undefined) outline.methodology = payload.methodology
    if (payload.milestones !== undefined) outline.milestones = payload.milestones
    if (payload.expectedResults !== undefined) {
      const er = normalizeExpectedResults(payload.expectedResults)
      outline.expectedResults = er
      // Đồng bộ bảng sản phẩm cũ từ các nhóm có tên sản phẩm
      const derived = deriveExpectedProducts(er)
      if (derived.length) outline.expectedProducts = derived
    } else if (payload.expectedProducts !== undefined) {
      outline.expectedProducts = payload.expectedProducts
    }
    if (payload.otherContents !== undefined) {
      if (payload.otherContents && typeof payload.otherContents === 'object') {
        const c = payload.otherContents
        const html = (v: unknown) =>
          v == null ? null : String(v).trim() ? String(v) : null
        outline.otherContents = {
          applicationTransferHtml: html(c.applicationTransferHtml),
          outputEffectivenessHtml: html(c.outputEffectivenessHtml),
          impactAssessmentHtml: html(c.impactAssessmentHtml),
          riskManagementHtml: html(c.riskManagementHtml),
          ethicsDataApprovalHtml: html(c.ethicsDataApprovalHtml),
          dataManagementPlanHtml: html(c.dataManagementPlanHtml),
          ipProtectionHtml: html(c.ipProtectionHtml),
          aiUsageHtml: html(c.aiUsageHtml),
        }
      } else {
        outline.otherContents = null
      }
    }
    if (payload.summary !== undefined) outline.summary = payload.summary
    if (payload.outlineFileUrl !== undefined) outline.outlineFileUrl = payload.outlineFileUrl
    if (payload.appendixFileUrl !== undefined) outline.appendixFileUrl = payload.appendixFileUrl
  }

  static serialize(
    o: ProjectOutline,
    members?: ProjectOutlineMember[],
    budgetLines?: ProjectOutlineBudgetLine[]
  ) {
    const ms = members ?? o.members ?? []
    const bl = budgetLines ?? o.budgetLines ?? []
    const totalDetail = bl.reduce((s, l) => s + Number(l.amount || 0), 0)
    return {
      id: o.id,
      projectProposalId: o.projectProposalId,
      code: o.code,
      status: o.status as ProjectOutlineStatus,
      title: o.title,
      projectProcessTypeId: o.projectProcessTypeId,
      level: o.level,
      field: o.field,
      startDate: o.startDate?.toISO() ?? null,
      endDate: o.endDate?.toISO() ?? null,
      requestedBudget: Number(o.requestedBudget || 0),
      fundingBreakdown: o.fundingBreakdown || null,
      budgetMatrix: o.budgetMatrix || null,
      principalInfo: o.principalInfo || null,
      hostUnit: o.hostUnit,
      hostOrganization: o.hostOrganization || null,
      partnerUnits: o.partnerUnits || [],
      urgency: o.urgency,
      detailedObjectives: o.detailedObjectives,
      researchContent: o.researchContent,
      methodology: o.methodology,
      milestones: o.milestones || [],
      expectedProducts: o.expectedProducts || [],
      expectedResults: o.expectedResults || emptyExpectedResults(),
      otherContents: o.otherContents || null,
      summary: o.summary,
      councilFeedback: o.councilFeedback,
      outlineFileUrl: o.outlineFileUrl,
      appendixFileUrl: o.appendixFileUrl,
      completionPercent: o.completionPercent,
      ownerId: o.ownerId,
      ownerName: o.ownerName,
      ownerEmail: o.ownerEmail,
      ownerUnit: o.ownerUnit,
      submittedBy: o.submittedBy,
      submittedAt: o.submittedAt?.toISO() ?? null,
      withdrawnAt: o.withdrawnAt?.toISO() ?? null,
      reviewAssignedAt: o.reviewAssignedAt?.toISO() ?? null,
      reviewAssignedBy: o.reviewAssignedBy,
      reviewerCountTarget: o.reviewerCountTarget,
      reviewAverageScore:
        o.reviewAverageScore == null ? null : Number(o.reviewAverageScore),
      reviewBelowThreshold: o.reviewBelowThreshold,
      reviewScoresCompletedAt: o.reviewScoresCompletedAt?.toISO() ?? null,
      activeDefenseSessionId: o.activeDefenseSessionId,
      defenseScheduledAt: o.defenseScheduledAt?.toISO() ?? null,
      defenseConclusion: o.defenseConclusion,
      defenseFinalizedAt: o.defenseFinalizedAt?.toISO() ?? null,
      revisionDeadline: o.revisionDeadline?.toISO() ?? null,
      revisionExplanation: o.revisionExplanation,
      revisionBaselineVersionId: o.revisionBaselineVersionId,
      revisionSubmittedVersionId: o.revisionSubmittedVersionId,
      revisionSubmittedAt: o.revisionSubmittedAt?.toISO() ?? null,
      confirmedBudget: o.confirmedBudget == null ? null : Number(o.confirmedBudget),
      approvedBudget: o.approvedBudget == null ? null : Number(o.approvedBudget),
      module5Opened: !!o.module5Opened,
      module5OpenedAt: o.module5OpenedAt?.toISO() ?? null,
      activeContractId: o.activeContractId,
      contractStatus: o.contractStatus,
      executionStatus: o.executionStatus,
      extensionCount: o.extensionCount || 0,
      activeBudgetConfirmationId: o.activeBudgetConfirmationId,
      createdAt: o.createdAt?.toISO() ?? null,
      updatedAt: o.updatedAt?.toISO() ?? null,
      projectProposal: o.projectProposal
        ? {
            id: o.projectProposal.id,
            code: o.projectProposal.code,
            status: o.projectProposal.status,
            canWriteOutline: o.projectProposal.canWriteOutline,
          }
        : undefined,
      members: ms.map((m) => mapProjectOutlineMemberToApi(m)),
      budgetLines: bl.map((l) => ({
        id: l.id,
        groupCode: l.groupCode,
        content: l.content,
        amount: Number(l.amount || 0),
        note: l.note,
        lineOrder: l.lineOrder,
      })),
      totalDetailBudget: totalDetail,
      budgetDifference: Math.abs(totalDetail - Number(o.requestedBudget || 0)),
      editable: o.status === 'THUYETMINH_DRAFT' || o.status === 'CHINH_SUA_TM',
    }
  }

  static async withTransaction<T>(fn: () => Promise<T>): Promise<T> {
    return db.transaction(async () => fn())
  }
}
