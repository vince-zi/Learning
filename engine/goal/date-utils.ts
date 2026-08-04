// ============================================================
// Engine Layer: Date Utilities
// 目标系统的日期工具（本地日期，YYYY-MM-DD）
// ============================================================

/** Date → YYYY-MM-DD（本地时区） */
export function toDateStr(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** YYYY-MM-DD → Date（本地时区零点） */
export function parseDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** dateStr 距 now 的天数（当天=0，昨天=1） */
export function daysAgo(dateStr: string, now: Date): number {
  const target = parseDateStr(dateStr)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.max(0, Math.round((today.getTime() - target.getTime()) / 86400000))
}

/** now 加上 n 天（本地日期） */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

/** dateStr 是否在 [start, end]（含）区间内 */
export function isWithin(dateStr: string, start: string, end: string): boolean {
  return dateStr >= start && dateStr <= end
}

/** 判断是周末（周六/周日） */
export function isWeekend(dateStr: string): boolean {
  const day = parseDateStr(dateStr).getDay()
  return day === 0 || day === 6
}
