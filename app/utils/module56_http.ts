import type { HttpContext } from '@adonisjs/core/http'

const MAP: Record<string, [number, string]> = {
  FORBIDDEN: [403, 'Không có quyền thực hiện thao tác này.'],
  OUTLINE_NOT_FOUND: [404, 'Không tìm thấy nhiệm vụ.'],
  CONTRACT_NOT_FOUND: [404, 'Không tìm thấy hợp đồng.'],
  NOT_FOUND: [404, 'Không tìm thấy hồ sơ.'],
  PERIOD_NOT_FOUND: [404, 'Không tìm thấy kỳ báo cáo.'],
  USER_NOT_FOUND: [404, 'Không tìm thấy tài khoản.'],
  OUTLINE_NOT_READY: [422, 'Nhiệm vụ chưa mở triển khai.'],
  BAD_EXECUTION_STATUS: [
    422,
    'Trạng thái triển khai không cho phép thao tác này (cần Đang thực hiện).',
  ],
  BAD_CONTRACT_STATUS: [422, 'Trạng thái hợp đồng không cho phép thao tác này.'],
  BAD_STATUS: [422, 'Trạng thái hồ sơ không cho phép thao tác này.'],
  CONTRACT_NOT_DRAFT: [422, 'Chỉ sửa phân bổ kinh phí khi hợp đồng còn dự thảo.'],
  BUDGET_LINES_INCOMPLETE: [422, 'Cần đủ các khoản chi theo danh mục.'],
  BUDGET_SUM_MISMATCH: [422, 'Tổng các khoản chi phải bằng kinh phí đã duyệt.'],
  FUNDING_SUM_MISMATCH: [422, 'Tổng nguồn kinh phí phải bằng tổng kinh phí hợp đồng.'],
  MUC_09_OVER_5_PERCENT: [
    422,
    'Khoản quản lý chung (mục 13) không được quá 5% tổng kinh phí.',
  ],
  LINES_REQUIRED: [422, 'Cần ít nhất một dòng khoản chi tạm ứng.'],
  UNIT_PRICE_REQUIRED: [422, 'Đơn giá hàng hóa phải lớn hơn 0.'],
  INVALID_BUDGET_CODE: [422, 'Mã khoản chi không hợp lệ.'],
  CNNV_NOT_CONFIRMED: [422, 'CNNV chưa xác nhận nội dung hợp đồng.'],
  REASON_REQUIRED: [422, 'Cần nhập lý do.'],
  ISSUE_NO_REQUIRED: [422, 'Cần số văn bản phát hành.'],
  NOT_PUBLISHED: [422, 'Hợp đồng chưa được phát hành.'],
  INVALID_AMOUNT: [422, 'Số tiền không hợp lệ.'],
  INVALID_KIND: [422, 'Loại hồ sơ không hợp lệ.'],
  FORM_INCOMPLETE: [422, 'Thiếu thông tin bắt buộc.'],
  RECEIVED_DATE_REQUIRED: [422, 'Nhập ngày nhận hàng (mua sắm trực tiếp).'],
  FIELDS_REQUIRED: [422, 'Cần nhập nội dung dự thảo hợp đồng.'],
  FILE_REQUIRED: [422, 'Cần file đính kèm.'],
  SETTLEMENT_SUMMARY_REQUIRED: [422, 'Cần upload bảng quyết toán tổng hợp (Excel/PDF).'],
  SETTLEMENT_EVIDENCE_REQUIRED: [
    422,
    'Mỗi khoản chi có số tiền khai cần đính kèm ít nhất một chứng từ scan.',
  ],
  FILE_TOO_LARGE: [422, 'File vượt dung lượng cho phép.'],
  INVALID_FILES: [422, 'Danh sách file không hợp lệ.'],
  VOUCHER_REQUIRED: [422, 'Cần số chứng từ và ngày chứng từ.'],
  OVER_BUDGET_NOTE_REQUIRED: [422, 'Vượt dự toán thì cần ghi giải trình.'],
  ITEMS_REQUIRED: [422, 'Cần bảng hàng hóa hợp lệ.'],
  INVALID_METHOD: [422, 'Cách mua chỉ nhận mua trực tiếp hoặc đấu thầu.'],
  REPORT_LOCKED: [422, 'Báo cáo đã nộp, không sửa được.'],
  NEXT_PLAN_REQUIRED: [422, 'Kế hoạch tiếp theo là bắt buộc.'],
  CONTENT_ROWS_INCOMPLETE: [
    422,
    'Phần II: mỗi nội dung nghiên cứu cần điền Tiến độ thực hiện và Nội dung đã thực hiện.',
  ],
  PRODUCT_ROWS_INCOMPLETE: [422, 'Phần II: mỗi sản phẩm theo thuyết minh cần điền Sản phẩm đã đạt.'],
  ADJUSTMENT_OPEN: [422, 'Đang có phiếu điều chỉnh chưa kết thúc.'],
  LEAD_CONFIRM_REQUIRED: [422, 'Gia hạn từ lần 2 cần trưởng hoặc phó phòng KH xác nhận.'],
  INVALID_DATE: [422, 'Ngày không hợp lệ.'],
  CHANGES_REQUIRED: [422, 'Cần ít nhất một nội dung điều chỉnh.'],
  FINAL_NOT_OPEN: [422, 'Chưa mở nộp hồ sơ nghiệm thu.'],
  DOSSIER_INCOMPLETE: [
    422,
    'Hồ sơ còn thiếu mục bắt buộc: đơn đề nghị, báo cáo tổng kết hoặc minh chứng kết quả.',
  ],
  INVALID_EVIDENCE_URL: [
    422,
    'URL minh chứng chỉ được dùng link Google Drive (https://drive.google.com/...).',
  ],
  NO_DEFAULT_TEMPLATE: [422, 'Chưa cấu hình mẫu biểu mẫu DOCX mặc định trong admin.'],
  TEMPLATE_FILE_MISSING: [422, 'Không tìm thấy file mẫu DOCX trên máy chủ.'],
  BRIEF_PAGES_REQUIRED: [422, 'PKH cần xác nhận báo cáo tóm tắt không quá 15 trang.'],
  INVALID_COUNCIL: [422, 'Hội đồng cần 1 chủ tịch, 1 thư ký và ít nhất 2 phản biện.'],
  COUNCIL_CONFLICT: [422, 'Thành viên hội đồng không được là thành viên nhiệm vụ.'],
  SHEET_INCOMPLETE: [422, 'Phiếu nhận xét còn thiếu hoặc nhận xét chung dưới 100 ký tự.'],
  MINUTES_LOCKED: [422, 'Biên bản đã khóa.'],
  MINUTES_REOPEN_BLOCKED: [
    422,
    'Không mở lại được vì quyết toán hoặc giải trình đã đi tiếp. Chỉ mở khi chưa nộp các phiếu đó.',
  ],
  SIGNED_FILE_REQUIRED: [422, 'Ký bản giấy cần file scan hợp đồng đã ký.'],
  INVALID_SIGN_MODE: [422, 'Cách ký chỉ nhận trực tuyến hoặc bản giấy.'],
  COUNCIL_REQUIRED: [422, 'Chưa lập hội đồng hoặc chưa có ngày họp.'],
  QUORUM: [422, 'Số thành viên có mặt chưa đủ 2/3.'],
  SHEET_MISSING: [422, 'Còn phản biện chưa nộp phiếu nhận xét.'],
  INVALID_CLASSIFICATION: [422, 'Xếp loại chỉ gồm đạt, cần bổ sung, hoặc không đạt.'],
  MINUTES_INCOMPLETE: [422, 'Biên bản còn thiếu nội dung.'],
  VOTE_DIFF_REASON_REQUIRED: [
    422,
    'Kết luận khác kết quả phiếu của hội đồng. Cần nhập lý do.',
  ],
  EXPLANATION_MISMATCH: [422, 'Cần giải trình đúng từng kiến nghị của biên bản.'],
  VARIANCE_UNACK: [
    422,
    'Số quyết toán lệch sổ chi. Cần ghi nhận chênh lệch và lý do trước khi duyệt.',
  ],
  SURPLUS_REQUIRED: [422, 'Cần chọn cách xử lý kinh phí tồn.'],
}

/** Ghi response nếu lỗi thuộc Module 5–6. Adonis không trả về response từ các hàm status, nên caller chỉ cần biết đã xử lý. */
export function mapModule56Error(response: HttpContext['response'], err: unknown) {
  const code = (err as Error)?.message || ''
  const hit = MAP[code]
  if (!hit) return false
  const [status, baseMessage] = hit
  let message = baseMessage
  // BAD_EXECUTION_STATUS: kèm trạng thái hiện tại nếu có
  if (code === 'BAD_EXECUTION_STATUS') {
    const cur = (err as Error & { current?: string | null })?.current
    message = cur
      ? `${baseMessage} Hiện tại: ${cur}.`
      : `${baseMessage} Hiện tại: chưa mở triển khai.`
  }
  const body = { success: false, message }
  if (status === 403) response.forbidden(body)
  else if (status === 404) response.notFound(body)
  else response.unprocessableEntity(body)
  return true
}
