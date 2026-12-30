import vine from '@vinejs/vine'
import { RANK_BY } from '#services/executive_dashboard_service'
import { DINH_DANG, TAN_SUAT } from '#services/dashboard_report_schedule_service'

export const executiveDashboardValidator = vine.compile(
  vine.object({
    year: vine.number().withoutDecimals().range([1900, 2200]).optional(),
    departmentId: vine.number().withoutDecimals().positive().optional(),
    rankBy: vine.enum(RANK_BY).optional(),
  })
)

export const reportScheduleValidator = vine.compile(
  vine.object({
    enabled: vine.boolean(),
    frequency: vine.enum(TAN_SUAT),
    formats: vine.array(vine.enum(DINH_DANG)).minLength(1).distinct(),
    recipients: vine.array(vine.string().trim().email()).minLength(1).maxLength(20),
  })
)
