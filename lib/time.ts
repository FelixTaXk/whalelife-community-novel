/*! 小说写作 plugin · 日期与时间工具（按宿主本地时区）。 */

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 本地日期键 YYYY-MM-DD，不用 UTC。 */
export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 一天中的分钟数；非法输入回落 0。 */
export function minuteOfDay(date: Date = new Date()): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** 接受 HH:MM，返回分钟数；非法返回 null。 */
export function parseHHMM(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}
