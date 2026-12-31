import { test } from '@japa/runner'
import type ProjectOutline from '#models/project_outline'
import { khoanChiTheoHopDong } from '#utils/outline_thuyet_minh_merge'

const tm = (o: Record<string, unknown>) => o as unknown as ProjectOutline

test.group('Khoán chi trên biên bản thanh lý', () => {
  test('khoán toàn bộ thì phần không khoán bằng 0', ({ assert }) => {
    const o = tm({
      requestedBudget: 60,
      fundingBreakdown: { lumpSumMode: 'FULL' },
      budgetMatrix: { STATE_NON_LUMP: { THU_LAO: 60 } },
    })
    assert.deepEqual(khoanChiTheoHopDong(o, 60), { khoan: 60, khongKhoan: 0 })
  })

  test('khoán từng phần lấy đúng số khai, kinh phí duyệt khác thì theo tỷ lệ', ({ assert }) => {
    const o = tm({
      requestedBudget: 60,
      fundingBreakdown: { lumpSumMode: 'PARTIAL', lumpSumAmount: 40, nonLumpSumAmount: 20 },
    })
    assert.deepEqual(khoanChiTheoHopDong(o, 60), { khoan: 40, khongKhoan: 20 })
    assert.deepEqual(khoanChiTheoHopDong(o, 45), { khoan: 30, khongKhoan: 15 })
  })

  test('chưa chọn phương thức thì lấy từ bảng dự toán, không khai thì không suy ra số', ({
    assert,
  }) => {
    const o = tm({ requestedBudget: 60, budgetMatrix: { STATE_NON_LUMP: { THU_LAO: 60 } } })
    assert.deepEqual(khoanChiTheoHopDong(o, 60), { khoan: 0, khongKhoan: 60 })
    assert.isNull(khoanChiTheoHopDong(tm({ requestedBudget: 60 }), 60))
  })
})
