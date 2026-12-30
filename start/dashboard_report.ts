import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import DashboardReportScheduleService from '#services/dashboard_report_schedule_service'

const NAM_PHUT = 5 * 60 * 1000

/** Kiểm tra lịch gửi báo cáo dashboard mỗi 5 phút khi process web đang chạy. */
app.ready(() => {
  setInterval(() => {
    DashboardReportScheduleService.runDue().catch((err) =>
      logger.error({ err }, 'Gửi báo cáo dashboard theo lịch thất bại')
    )
  }, NAM_PHUT)
})
