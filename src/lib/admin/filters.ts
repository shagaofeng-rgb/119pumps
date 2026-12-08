export type Filters = Record<string, string | string[] | undefined>;
export const rangeChoices = [
  ["today", "今天"], ["yesterday", "昨天"], ["7d", "近 7 天"], ["30d", "近 30 天"],
  ["week", "本周"], ["last-week", "上周"], ["month", "本月"], ["last-month", "上月"],
  ["year", "今年"], ["last-year", "去年"], ["custom", "自定义"],
] as const;

export function one(params: Filters, name: string) {
  const value = params[name];
  return typeof value === "string" ? value : undefined;
}

export function pageFilter(params: Filters) {
  const rawSize = Number(one(params, "size"));
  const size = [10, 20, 50].includes(rawSize) ? rawSize : 20;
  const rawPage = Number(one(params, "page"));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 10000) : 1;
  return { page, size, offset: (page - 1) * size, q: (one(params, "q") ?? "").trim().slice(0, 120) };
}

const ISO_DAY = /^\d{4}-\d\d-\d\d$/;
const dayDate = (date: string) => new Date(date + "T00:00:00Z");
const dateString = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (day: string, days: number) => dateString(new Date(dayDate(day).valueOf() + days * 86400000));

export function validDay(input: string | undefined): input is string {
  if (!input || !ISO_DAY.test(input) || input < "2000-01-01" || input > "2100-12-31") return false;
  const date = dayDate(input);
  return Number.isFinite(date.valueOf()) && dateString(date) === input;
}

export function dateRange(params: Filters, timezone: string, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone: timezone }).format(now);
  const year = Number(today.slice(0, 4));
  const week = addDays(today, -((dayDate(today).getUTCDay() + 6) % 7));
  const month = today.slice(0, 7) + "-01";
  const lastMonth = addDays(month, -1);
  const ranges: Record<string, [string, string]> = {
    today: [today, today], yesterday: [addDays(today, -1), addDays(today, -1)],
    "7d": [addDays(today, -6), today], "30d": [addDays(today, -29), today],
    week: [week, today], "last-week": [addDays(week, -7), addDays(week, -1)],
    month: [month, today], "last-month": [lastMonth.slice(0, 7) + "-01", lastMonth],
    year: [year + "-01-01", today], "last-year": [(year - 1) + "-01-01", (year - 1) + "-12-31"],
  };
  let preset = one(params, "range") ?? "7d";
  const from = one(params, "from");
  const to = one(params, "to");
  const custom = preset === "custom" && validDay(from) && validDay(to) && from <= to &&
    dayDate(to).valueOf() - dayDate(from).valueOf() < 366 * 86400000;
  if (!custom && !Object.hasOwn(ranges, preset)) preset = "7d";
  const [start, end] = custom ? [from, to] : ranges[preset];
  const days = Math.round((dayDate(end).valueOf() - dayDate(start).valueOf()) / 86400000) + 1;
  return { start, end, next: addDays(end, 1), previous: addDays(start, -days), timezone, preset,
    compare: one(params, "compare") === "1" };
}

export type DateRange = ReturnType<typeof dateRange>;

export function atTime(value: string | Date | null, tz: string) {
  return value ? new Intl.DateTimeFormat("zh-CN", { timeZone: tz, dateStyle: "short", timeStyle: "short" }).format(new Date(value)) : "—";
}
