import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { duocSeedDemo } from '#utils/seed_demo'
import User from '#models/user'
import Idea from '#models/idea'
import IdeaComment from '#models/idea_comment'

/**
 * Seed 4 ý tưởng mẫu của sinh viên ở nhiều trạng thái khác nhau + thảo luận mẫu
 * để demo trên trang Xét duyệt ý tưởng (Bảng & Kanban).
 * Chạy: node ace db:seed --files=database/seeders/25_demo_student_ideas_seeder.ts
 */
export default class extends BaseSeeder {
  async run() {
    if (!duocSeedDemo()) return
    const studentUser =
      (await User.query().where('role_label', 'Sinh viên').orderBy('id', 'asc').first()) ||
      (await User.findBy('email', 'tuananhchevai00@gmail.com'))
    if (!studentUser) {
      console.warn('[25] Chưa có tài khoản sinh viên (24_sync_student_users_seeder) — bỏ qua')
      return
    }

    const adminUser =
      (await User.findBy('email', 'admin@university.edu.vn')) ||
      (await User.query().where('role', 'ADMIN').first())

    const samples = [
      {
        code: 'YT-SV-2026-001',
        title: '[Sinh viên] Ứng dụng AI nhận diện rác thải tái chế tại khuôn viên trường',
        summary:
          'Xây dựng ứng dụng di động kết hợp mô hình thị giác máy tính giúp sinh viên phân loại rác thải nhanh và tích điểm xanh.',
        field: 'Công nghệ thông tin',
        suitableLevels: ['TRUONG_THUONG_NIEN'],
        status: 'SUBMITTED' as const,
        priority: 'HIGH' as const,
      },
      {
        code: 'YT-SV-2026-002',
        title: '[Sinh viên] Hệ thống chatbot hỗ trợ tân sinh viên tra cứu học vụ 24/7',
        summary:
          'Tích hợp RAG trên bộ quy chế đào tạo và sổ tay sinh viên để trả lời tự động các thắc mắc về tín chỉ, học bổng và lịch thi.',
        field: 'Công nghệ thông tin',
        suitableLevels: ['TRUONG_THUONG_NIEN', 'DAI_HOC_DA_NANG'],
        status: 'REVIEWING' as const,
        priority: 'MEDIUM' as const,
      },
      {
        code: 'YT-SV-2026-003',
        title: '[Sinh viên] Mô hình IoT giám sát chất lượng không khí phòng học thông minh',
        summary:
          'Thiết kế cụm cảm biến giá rẻ đo CO2, PM2.5, nhiệt độ, độ ẩm và cảnh báo thời gian thực qua ứng dụng web.',
        field: 'Khoa học tự nhiên',
        suitableLevels: ['TRUONG_THUONG_NIEN'],
        status: 'APPROVED_INTERNAL' as const,
        priority: 'HIGH' as const,
      },
      {
        code: 'YT-SV-2026-004',
        title: '[Sinh viên] Nền tảng học tương tác gamification môn Toán rời rạc',
        summary:
          'Phát triển hệ thống bài tập trực quan hóa đồ thị và cây quyết định kèm bảng xếp hạng giúp tăng hứng thú học tập.',
        field: 'Khoa học giáo dục',
        suitableLevels: ['TRUONG_DAT_HANG'],
        status: 'APPROVED_FOR_ORDER' as const,
        priority: 'HIGH' as const,
      },
    ]

    const seededIds: number[] = []
    for (const item of samples) {
      let idea = await Idea.findBy('code', item.code)
      if (!idea) {
        idea = await Idea.create({
          code: item.code,
          title: item.title,
          summary: item.summary,
          field: item.field,
          suitableLevels: item.suitableLevels,
          ownerId: studentUser.id,
          ownerName: `${studentUser.fullName || studentUser.email} (Sinh viên)`,
          ownerUnit: 'Khối Sinh viên NCKH',
          status: item.status,
          priority: item.priority,
        })
      }
      seededIds.push(idea.id)
    }

    // Seed 2 bình luận thảo luận mẫu vào ý tưởng đầu tiên (nếu chưa có)
    if (seededIds[0]) {
      const existingCount = await IdeaComment.query().where('idea_id', seededIds[0]).count('* as total')
      if (Number(existingCount[0].$extras.total || 0) === 0 && adminUser) {
        const root = await IdeaComment.create({
          ideaId: seededIds[0],
          userId: adminUser.id,
          parentId: null,
          content: 'Ý tưởng rất thiết thực! Em bổ sung thêm dự kiến bộ dữ liệu huấn luyện và giảng viên hướng dẫn nhé.',
        })
        await IdeaComment.create({
          ideaId: seededIds[0],
          userId: studentUser.id,
          parentId: root.id,
          content: 'Dạ em cảm ơn thầy/cô, nhóm em đã thu thập được 2.500 ảnh mẫu và có TS. Nguyễn Văn A hướng dẫn ạ.',
        })
      }
    }

    console.log(
      `SEEDED STUDENT IDEAS: count=${seededIds.length}, student=${studentUser.email}, ids=[${seededIds.join(', ')}]`
    )
  }
}
