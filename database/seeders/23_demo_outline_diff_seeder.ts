import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { duocSeedDemo } from '#utils/seed_demo'
import { DateTime } from 'luxon'
import User from '#models/user'
import ProjectProposal from '#models/project_proposal'
import ProjectOutline from '#models/project_outline'
import ProjectOutlineVersion from '#models/project_outline_version'

/**
 * Seed 1 thuyết minh mẫu ở trạng thái CHO_BGH_DUYET_TM kèm 2 phiên bản (v1 gốc vs v2 hoàn thiện)
 * có thay đổi đầy đủ ở cả 5 tab để demo & test chức năng So sánh phiên bản (Diff) full màn hình.
 * Chạy: node ace db:seed --files=database/seeders/23_demo_outline_diff_seeder.ts
 */
export default class extends BaseSeeder {
  async run() {
    if (!duocSeedDemo()) return
    const owner =
      (await User.query().where('role', 'NCV').first()) ||
      (await User.query().orderBy('id', 'asc').first())
    if (!owner) {
      throw new Error('Không tìm thấy user để seed thuyết minh demo.')
    }

    const propCode = 'DX-2026-DIFF-DEMO'
    let proposal = await ProjectProposal.findBy('code', propCode)
    if (!proposal) {
      proposal = await ProjectProposal.create({
        code: propCode,
        title: 'Ứng dụng AI hỗ trợ đánh giá chất lượng học liệu số (Demo Diff)',
        field: 'Công nghệ thông tin',
        level: 'TRUONG',
        year: 2026,
        durationMonths: 12,
        keywords: ['AI', 'học liệu số', 'đánh giá chất lượng'],
        ownerId: owner.id,
        ownerName: owner.fullName || owner.email,
        ownerEmail: owner.email,
        ownerUnit: 'Khoa Tin học',
        coAuthors: [],
        objectives: 'Xây dựng hệ thống đánh giá học liệu số bằng AI.',
        summary: 'Đề tài mẫu phục vụ demo so sánh phiên bản thuyết minh.',
        status: 'APPROVED',
      })
    }

    const outlineCode = 'TM-2026-DIFF-DEMO'
    let outline = await ProjectOutline.findBy('code', outlineCode)
    const now = DateTime.now()

    if (!outline) {
      outline = await ProjectOutline.create({
        projectProposalId: proposal.id,
        code: outlineCode,
        status: 'CHO_BGH_DUYET_TM',
        title: 'Ứng dụng AI hỗ trợ đánh giá và chuẩn hóa học liệu số bậc đại học',
        level: 'TRUONG',
        field: 'Công nghệ thông tin & Trí tuệ nhân tạo',
        startDate: now.startOf('month'),
        endDate: now.startOf('month').plus({ months: 12 }),
        requestedBudget: 120000000,
        hostUnit: 'Trường Đại học Sư phạm - ĐHĐN',
        urgency:
          'Nhu cầu chuẩn hóa học liệu số theo tiêu chuẩn kiểm định tăng cao, cần công cụ AI hỗ trợ giảng viên rà soát nhanh và khách quan.',
        detailedObjectives:
          '1. Xây dựng bộ tiêu chí đánh giá học liệu số chuẩn hóa.\n2. Phát triển mô hình AI tự động phân tích và chấm điểm học liệu.\n3. Thử nghiệm thực tế tại 03 khoa với tối thiểu 150 học liệu.',
        researchContent:
          'Nội dung 1: Khảo sát hiện trạng học liệu số.\nNội dung 2: Thiết kế kiến trúc mô hình AI đánh giá.\nNội dung 3: Xây dựng phần mềm thử nghiệm và đánh giá hiệu quả.',
        summary: 'Hoàn thiện thuyết minh theo góp ý của Hội đồng thẩm định ngày 08/12/2026.',
        ownerId: owner.id,
        ownerName: owner.fullName || owner.email,
        ownerEmail: owner.email,
        ownerUnit: 'Khoa Tin học',
        revisionGateStatus: 'CHO_BGH',
        revisionExplanation:
          'Đã chỉnh sửa toàn diện cả 5 phần theo kết luận Hội đồng: cập nhật tên đề tài, bổ sung đơn vị phối hợp, làm rõ phương pháp, tăng chỉ tiêu sản phẩm và giảm kinh phí từ 150 triệu xuống 120 triệu.',
        revisionSubmittedAt: now,
        completionPercent: 100,
      })
    } else {
      outline.status = 'CHO_BGH_DUYET_TM'
      outline.revisionGateStatus = 'CHO_BGH'
      outline.requestedBudget = 120000000
      await outline.save()
    }

    await ProjectOutlineVersion.query().where('project_outline_id', outline.id).delete()

    const v1Snapshot = {
      // Tab 1: A. Thông tin chung & Tổ chức
      title: 'Ứng dụng AI hỗ trợ đánh giá chất lượng học liệu số',
      field: 'Công nghệ thông tin',
      hostUnit: 'Khoa Tin học - Trường ĐHSP',
      hostOrganization: {
        name: 'Khoa Tin học',
        address: '459 Tôn Đức Thắng, Đà Nẵng',
      },
      partnerUnits: [
        { name: 'Trung tâm Học liệu - ĐHĐN', role: 'Cung cấp dữ liệu mẫu' },
      ],
      principalInfo: {
        fullName: owner.fullName || 'TS. Nguyễn Văn A',
        organization: 'Khoa Tin học',
        email: owner.email,
      },
      members: [
        { fullName: owner.fullName || 'TS. Nguyễn Văn A', role: 'Chủ nhiệm', organization: 'Khoa Tin học' },
        { fullName: 'ThS. Trần Thị B', role: 'Thành viên chính', organization: 'Khoa Tin học' },
      ],

      // Tab 2: B. Thuyết minh khoa học
      urgency: 'Cần ứng dụng AI để đánh giá học liệu số trong bối cảnh chuyển đổi số.',
      detailedObjectives:
        '1. Xây dựng mô hình AI đánh giá học liệu số.\n2. Thử nghiệm tại 01 khoa với 50 học liệu.',
      researchContent:
        'Nội dung 1: Nghiên cứu tổng quan.\nNội dung 2: Xây dựng mô hình AI thử nghiệm.',
      methodology: 'Phương pháp học máy truyền thống (Random Forest, SVM) kết hợp đánh giá thủ công.',
      summary: 'Bản thuyết minh gốc trình Hội đồng thẩm định.',
      milestones: [
        { title: 'Giai đoạn 1: Khảo sát', startDate: '01/2026', endDate: '04/2026', content: 'Thu thập 50 học liệu mẫu' },
        { title: 'Giai đoạn 2: Xây dựng mô hình', startDate: '05/2026', endDate: '12/2026', content: 'Huấn luyện và nghiệm thu' },
      ],

      // Tab 3: Kết quả dự kiến
      expectedProducts: [
        { name: 'Phần mềm đánh giá học liệu số (bản thử nghiệm)', quantity: '01', quality: 'Chạy cục bộ' },
        { name: 'Bài báo khoa học trong nước', quantity: '01', quality: 'Tạp chí chuyên ngành' },
      ],
      expectedResults: {
        scientificImpact: 'Góp phần chuẩn hóa học liệu tại Khoa Tin học.',
        trainingSupport: 'Hỗ trợ 01 học viên cao học.',
      },

      // Tab 4: Kinh phí & Nội dung khác
      requestedBudget: 150000000,
      fundingBreakdown: {
        stateBudget: 130000000,
        nonStateBudget: 20000000,
      },
      budgetLines: [
        { name: 'Công lao động trực tiếp', amount: 90000000 },
        { name: 'Mua sắm thiết bị, phần mềm', amount: 40000000 },
        { name: 'Văn phòng phẩm, in ấn', amount: 5000000 },
        { name: 'Chi khác & quản lý chung', amount: 15000000 },
      ],
      otherContents: 'Dự kiến xin gia hạn nếu thiếu dữ liệu huấn luyện từ các khoa.',
    }

    const v2Snapshot = {
      // Tab 1: A. Thông tin chung & Tổ chức
      title: 'Ứng dụng AI hỗ trợ đánh giá và chuẩn hóa học liệu số bậc đại học',
      field: 'Công nghệ thông tin & Trí tuệ nhân tạo',
      hostUnit: 'Trường Đại học Sư phạm - ĐHĐN',
      hostOrganization: {
        name: 'Trường Đại học Sư phạm - Đại học Đà Nẵng',
        address: '459 Tôn Đức Thắng, Liên Chiểu, Đà Nẵng',
      },
      partnerUnits: [
        { name: 'Trung tâm Học liệu và Truyền thông - ĐHĐN', role: 'Cung cấp dữ liệu & triển khai thí điểm' },
        { name: 'Khoa Giáo dục Tiểu học', role: 'Phối hợp thử nghiệm 50 học liệu' },
      ],
      principalInfo: {
        fullName: owner.fullName || 'TS. Nguyễn Văn A',
        organization: 'Khoa Tin học - Trường ĐHSP',
        email: owner.email,
      },
      members: [
        { fullName: owner.fullName || 'TS. Nguyễn Văn A', role: 'Chủ nhiệm', organization: 'Khoa Tin học' },
        { fullName: 'ThS. Trần Thị B', role: 'Thư ký khoa học', organization: 'Khoa Tin học' },
        { fullName: 'TS. Lê Văn C', role: 'Thành viên chính', organization: 'Trung tâm Học liệu' },
      ],

      // Tab 2: B. Thuyết minh khoa học
      urgency:
        'Nhu cầu chuẩn hóa học liệu số theo tiêu chuẩn kiểm định tăng cao, cần công cụ AI hỗ trợ giảng viên rà soát nhanh, khách quan và đồng bộ trên toàn trường.',
      detailedObjectives:
        '1. Xây dựng bộ tiêu chí đánh giá học liệu số chuẩn hóa.\n2. Phát triển mô hình AI tự động phân tích và chấm điểm học liệu.\n3. Thử nghiệm thực tế tại 03 khoa với tối thiểu 150 học liệu.',
      researchContent:
        'Nội dung 1: Khảo sát hiện trạng học liệu số tại 03 khoa.\nNội dung 2: Thiết kế kiến trúc mô hình AI kết hợp LLM.\nNội dung 3: Xây dựng phần mềm web thử nghiệm và đánh giá hiệu quả.',
      methodology:
        'Kết hợp mô hình ngôn ngữ lớn (LLM) tinh chỉnh theo bộ tiêu chí kiểm định và đối chiếu chéo với hội đồng chuyên gia.',
      summary: 'Hoàn thiện thuyết minh theo góp ý của Hội đồng thẩm định ngày 08/12/2026.',
      milestones: [
        { title: 'Giai đoạn 1: Khảo sát & Bộ tiêu chí', startDate: '01/2026', endDate: '03/2026', content: 'Thu thập 150 học liệu và ban hành bộ tiêu chí' },
        { title: 'Giai đoạn 2: Phát triển hệ thống AI', startDate: '04/2026', endDate: '08/2026', content: 'Huấn luyện mô hình và xây dựng cổng web' },
        { title: 'Giai đoạn 3: Thử nghiệm & Nghiệm thu', startDate: '09/2026', endDate: '12/2026', content: 'Thử nghiệm tại 03 khoa và hoàn thiện báo cáo tổng kết' },
      ],

      // Tab 3: Kết quả dự kiến
      expectedProducts: [
        { name: 'Phần mềm đánh giá học liệu số (triển khai web)', quantity: '01', quality: 'Triển khai thực tế tại 03 khoa' },
        { name: 'Bài báo khoa học quốc tế (Scopus/WoS)', quantity: '01', quality: 'Q3 trở lên' },
        { name: 'Bộ tiêu chí chuẩn hóa học liệu số', quantity: '01', quality: 'Ban hành cấp Trường' },
      ],
      expectedResults: {
        scientificImpact: 'Nhân rộng toàn Đại học Đà Nẵng, rút ngắn 60% thời gian thẩm định học liệu.',
        trainingSupport: 'Hỗ trợ 02 học viên cao học và 03 sinh viên NCKH.',
      },

      // Tab 4: Kinh phí & Nội dung khác
      requestedBudget: 120000000,
      fundingBreakdown: {
        stateBudget: 100000000,
        nonStateBudget: 20000000,
      },
      budgetLines: [
        { name: 'Công lao động trực tiếp', amount: 75000000 },
        { name: 'Thuê máy chủ GPU & API AI', amount: 30000000 },
        { name: 'Văn phòng phẩm, in ấn (<= 2%)', amount: 2400000 },
        { name: 'Hội thảo & quản lý chung', amount: 12600000 },
      ],
      otherContents:
        'Cam kết hoàn thành đúng tiến độ 12 tháng, bàn giao mã nguồn mở và tài liệu hướng dẫn vận hành cho Trung tâm Học liệu.',
    }

    const v1 = await ProjectOutlineVersion.create({
      projectOutlineId: outline.id,
      versionNo: 1,
      parentVersionId: null,
      versionType: 'BASELINE_AFTER_DEFENSE',
      status: 'LOCKED',
      snapshotJson: v1Snapshot,
      outlineFileUrl: '/uploads/demo-tm-v1-goc.pdf',
      appendixFileUrl: '/uploads/demo-phuluc-v1-goc.pdf',
      explanation: 'Bản gốc khóa sau phiên Hội đồng thẩm định.',
      createdBy: owner.id,
    })

    const v2 = await ProjectOutlineVersion.create({
      projectOutlineId: outline.id,
      versionNo: 2,
      parentVersionId: v1.id,
      versionType: 'REVISION_SUBMITTED',
      status: 'LOCKED',
      snapshotJson: v2Snapshot,
      outlineFileUrl: '/uploads/demo-tm-v2-hoan-thien.pdf',
      appendixFileUrl: '/uploads/demo-phuluc-v2-hoan-thien.pdf',
      explanation:
        'Đã hoàn thiện toàn bộ 5 phần theo góp ý Hội đồng: bổ sung đơn vị phối hợp, nâng cấp phương pháp LLM, tăng chỉ tiêu sản phẩm, giảm kinh phí về 120 triệu và cập nhật file thuyết minh + phụ lục.',
      createdBy: owner.id,
    })

    outline.revisionBaselineVersionId = v1.id
    outline.revisionSubmittedVersionId = v2.id
    await outline.save()

    console.log(`SEEDED FULL-5-TAB DEMO OUTLINE: id=${outline.id}, code=${outline.code}, v1=${v1.id}, v2=${v2.id}`)
  }
}
