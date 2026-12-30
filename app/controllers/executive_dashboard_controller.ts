import type { HttpContext } from '@adonisjs/core/http'
import DashboardReportScheduleService from '#services/dashboard_report_schedule_service'
import ExecutiveDashboardService from '#services/executive_dashboard_service'
import ExecutiveReportService from '#services/executive_report_service'
import {
  executiveDashboardValidator,
  reportScheduleValidator,
} from '#validators/dashboard_validator'

/** Dashboard điều hành: số liệu, xuất Excel/PDF và lịch gửi báo cáo. */
export default class ExecutiveDashboardController {
  private async soLieu(request: HttpContext['request']) {
    const loc = await request.validateUsing(executiveDashboardValidator, { data: request.qs() })
    return ExecutiveDashboardService.build({
      year: loc.year ?? null,
      departmentId: loc.departmentId ?? null,
      rankBy: loc.rankBy ?? 'isiScopus',
    })
  }

  /** GET /api/home/executive */
  async show({ request, response }: HttpContext) {
    return response.ok({ success: true, data: await this.soLieu(request) })
  }

  /** GET /api/home/executive/export-excel */
  async excel({ request, response }: HttpContext) {
    const file = await ExecutiveReportService.excel(await this.soLieu(request))
    response.header(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
    response.header('Content-Disposition', 'attachment; filename="bao-cao-nckh.xlsx"')
    return response.send(file)
  }

  /** GET /api/home/executive/export-pdf */
  async pdf({ request, response }: HttpContext) {
    const file = await ExecutiveReportService.pdf(await this.soLieu(request))
    response.header('Content-Type', 'application/pdf')
    response.header('Content-Disposition', 'attachment; filename="bao-cao-nckh.pdf"')
    return response.send(file)
  }

  /** GET /api/home/executive/schedule */
  async schedule({ response }: HttpContext) {
    return response.ok({ success: true, data: await DashboardReportScheduleService.get() })
  }

  /** PUT /api/home/executive/schedule */
  async updateSchedule({ request, response }: HttpContext) {
    const input = await request.validateUsing(reportScheduleValidator)
    return response.ok({ success: true, data: await DashboardReportScheduleService.save(input) })
  }
}
