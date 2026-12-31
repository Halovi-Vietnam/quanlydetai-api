import { test } from '@japa/runner'
import { vnCalendarDay } from '#utils/vn_day'

test.group('vnCalendarDay', () => {
  test('giữ đúng ngày Việt Nam, đặt ở 0h giờ server: {gui}')
    .with([
      { gui: '2027-01-31T17:00:00.000Z' },
      { gui: '2027-02-01' },
      { gui: '2027-02-01T00:00:00.000Z' },
    ])
    .run(({ assert }, { gui }) => {
      const d = vnCalendarDay(gui)
      assert.equal(d?.toISODate(), '2027-02-01')
      assert.equal(d?.toMillis(), d?.startOf('day').toMillis())
    })

  test('ngày sai định dạng trả null', ({ assert }) => assert.isNull(vnCalendarDay('abc')))
})
