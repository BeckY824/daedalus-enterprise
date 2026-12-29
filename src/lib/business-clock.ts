import nativeDayjs from "dayjs";
import utc from "dayjs/plugin/utc";

nativeDayjs.extend(utc);
const offsetMinutes = 480;
const offsetMs = offsetMinutes * 60_000;
const businessMarker = Symbol("beijing-business-clock");
type Internal = { $x: Record<PropertyKey, unknown> };
const isBusiness = (value: nativeDayjs.Dayjs) => Boolean((value as unknown as Internal).$x?.[businessMarker]);

/**
 * 北京业务钟使用固定UTC+8。以UTC日历字段运算，避免Dayjs时区对象的startOf/add/set
 * 经过异地宿主Date时受当地DST影响。仅标记业务实例；本机实例保持原生行为。
 * 对外的valueOf/toDate/ISO仍代表真实瞬间，日期选择器与其他Dayjs插件继续使用正常实例。
 */
nativeDayjs.extend((_options, Dayjs) => {
  const valueOf = Dayjs.prototype.valueOf;
  Dayjs.prototype.valueOf = function () { return valueOf.call(this) - (isBusiness(this) ? offsetMs : 0); };
  const toDate = Dayjs.prototype.toDate;
  Dayjs.prototype.toDate = function (mode?: string) {
    // Dayjs核心startOf用toDate("s")做日历字段设置；该内部副本必须保留UTC墙钟字段。
    return isBusiness(this) && mode === "s" ? new Date(valueOf.call(this)) : toDate.call(this);
  };
  const format = Dayjs.prototype.format;
  Dayjs.prototype.format = function (template) { return format.call(this, isBusiness(this) ? template ?? "YYYY-MM-DDTHH:mm:ssZ" : template); };
  const utcOffset = Dayjs.prototype.utcOffset;
  Dayjs.prototype.utcOffset = function (this: nativeDayjs.Dayjs, input?: number | string, keepLocalTime?: boolean) {
    if (!isBusiness(this)) return utcOffset.call(this, input as number, keepLocalTime);
    if (input === undefined) return offsetMinutes;
    // 显式离开业务钟时回到标准Dayjs对象，标记不泄漏到其他时区。
    const value = keepLocalTime ? nativeDayjs.utc(this.format("YYYY-MM-DDTHH:mm:ss.SSS")) : nativeDayjs(this.toDate());
    return value.utcOffset(input, keepLocalTime);
  } as typeof Dayjs.prototype.utcOffset;
  const comparisons = Dayjs.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const key of ["isSame", "isBefore", "isAfter", "diff"]) {
    const original = comparisons[key];
    comparisons[key] = function (this: nativeDayjs.Dayjs, date: unknown, ...args: unknown[]) {
      return original.call(this, isBusiness(this) ? businessDayjs(date as nativeDayjs.ConfigType) : date, ...args);
    };
  }
  const isUTC = Dayjs.prototype.isUTC;
  Dayjs.prototype.isUTC = function () { return !isBusiness(this) && isUTC.call(this); };
});
let browserTimeZone: "Asia/Shanghai" | null = null;

/**
 * 固定 UTC+8 的北京墙钟，不看 businessTimeZone()（没开企业版、宿主 TZ 不是北京也一样）：
 * 到期日、运营通知的键、删除清单文件名、给客户信里的钟点这类「永远按北京说」的地方用。
 * 跟着业务钟开关走的（没开时按本机钟）用 businessDayjs。tests/g2-beijing-date-sites.test.ts 钉边界。
 */
/** 瞬间挪 8 小时的 Date：它的 UTC 字段（getUTCFullYear / getUTCHours…）就是北京墙钟，别当真实瞬间用 */
export function beijingWallClock(at: Date | number): Date {
  return new Date((typeof at === "number" ? at : at.getTime()) + offsetMs);
}
/** 北京墙钟的 ISO 写法 YYYY-MM-DDTHH:mm:ss.sssZ（末尾的 Z 只是写法）；切前 10 位是日期、前 13 位到钟头 */
export const beijingWallIso = (at: Date): string => beijingWallClock(at).toISOString();
/** 北京日期 YYYY-MM-DD */
export const beijingDay = (at: Date): string => beijingWallIso(at).slice(0, 10);

/**
 * 服务端不接受浏览器全局状态；托管、企业版业务日为北京时间，本地桌面和开源自部署为本机。
 * 企业版（CRM_ENTERPRISE=1，2026-10-25 F3）：公司在国内、夜扫和到期按北京日界线，
 * 人在伦敦打开网页也按北京显示和划「今天」；不跟着容器 TZ 走，TZ 设错了也不漂。
 */
export function businessTimeZone(): "Asia/Shanghai" | null {
  return typeof window === "undefined" && typeof process !== "undefined" && process.versions?.node
    ? process.env.MULTI_TENANT === "1" || process.env.CRM_ENTERPRISE === "1" ? "Asia/Shanghai" : null : browserTimeZone;
}
export function configureBrowserBusinessTimeZone(zone: "Asia/Shanghai" | null): void {
  // Worker没有window/process，同样使用调用页面显式传入的业务钟。
  if (typeof window !== "undefined" || typeof process === "undefined" || !process.versions?.node) browserTimeZone = zone;
}

export const businessDayjs = Object.assign((...args: Parameters<typeof nativeDayjs>) => {
  const parsed = nativeDayjs(...args);
  if (!businessTimeZone() || !parsed.isValid()) return parsed;
  const value = args[0];
  const clock = typeof value === "string" ? /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?))?$/.exec(value) : null;
  const wall = clock
    ? new Date(`${clock[1]}-${clock[2].padStart(2, "0")}-${clock[3].padStart(2, "0")}T${clock[4] ?? "00:00:00"}Z`)
    : new Date(parsed.valueOf() + offsetMs);
  const result = nativeDayjs.utc(wall).locale(parsed.locale());
  (result as unknown as Internal).$x[businessMarker] = true;
  return result;
}, nativeDayjs) as typeof nativeDayjs;

/**
 * 等于 businessDayjs(value).valueOf()，最常见的两种串不建 Dayjs：带 Z 的 ISO 瞬间、YYYY-MM-DD 日历日
 * （计划页一次分几千条，2026-10-25 企业版压测：逐条 businessDayjs 占了服务端忙时 CPU 近两成）。
 * 别的格式照旧走 businessDayjs。tests/business-value-of.test.ts 拿 businessDayjs 对拍。
 */
export function businessValueOf(value: string): number {
  // Dayjs 遇到 Z 结尾的串直接 new Date(串)；业务钟只把墙钟挪 8 小时、valueOf 再减回来，瞬间不变
  if (/Z$/i.test(value)) return Date.parse(value);
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!day) return businessDayjs(value).valueOf();
  // 业务钟：和 businessDayjs 拼同一个 UTC 串再减 8 小时 = 北京零点；本机钟：和 Dayjs 解析同一个写法 = 本机零点
  return businessTimeZone() ? Date.parse(`${value}T00:00:00Z`) - offsetMs : new Date(+day[1], +day[2] - 1, +day[3], 0, 0, 0, 0).getTime();
}

/** YYYY-MM-DD 加减几个日历日（纯日历运算，不碰时区） */
export function 加天(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const 星期几 = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();
/** 这一瞬间所在的北京周的周一（YYYY-MM-DD） */
export const 周一of = (at: Date): string => { const d = beijingDay(at); return 加天(d, -((星期几(d) + 6) % 7)); };
