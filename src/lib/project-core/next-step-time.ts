/**
 * 项目「下一步时间」（F-062，Even E-792：默认北京 08:30，可设时刻）。
 *
 * 库里 Project.nextStepAt 是真实瞬间，没有「只有日期」标记。老数据全是北京 00:00（当时只能选日期），
 * 读时规则：北京 00:00 恒视作「只有日期」= 当天 08:30，不迁移库。显示、提醒、已过期判断都走 下一步有效时刻。
 * 纯函数，一律北京墙钟（固定 UTC+8），不靠宿主时区；界面和服务端共用。
 */
import { 北京墙钟转时刻, 时刻转北京墙钟 } from "./time-fields";

export const 默认钟点 = "08:30";

/** 「进行中有下一步」的项目条件：没结局（result）、不在公海（pooledAt）、填了下一步时间。日程页「项目下一步」和客户名单「本周要跟」共用，别各写各的（F-085 审查必改 1） */
export const 进行中有下一步 = { result: null, pooledAt: null, nextStepAt: { not: null } } as const;

const 纯日期式 = /^\d{4}-\d{2}-\d{2}$/;

/** 「YYYY-MM-DD」（纯日期）→ 当天 08:30；「YYYY-MM-DD HH:mm」按北京墙钟；认不出 = null。带 Z / 偏移的串不归这里 */
export function 解析下一步时间(s: unknown): Date | null {
  if (typeof s !== "string") return null;
  const v = s.trim();
  return 北京墙钟转时刻(纯日期式.test(v) ? `${v} ${默认钟点}` : v);
}

/** 下一步的有效时刻：北京 00:00（老数据只有日期）→ 当天 08:30，其余原样；空 / 非法 = null */
export function 下一步有效时刻(d: Date | string | null | undefined): Date | null {
  if (!d) return null;
  const 刻 = new Date(d);
  if (Number.isNaN(刻.getTime())) return null;
  const 墙 = 时刻转北京墙钟(刻)!;
  if (!墙.endsWith(" 00:00")) return 刻;
  return 北京墙钟转时刻(`${墙.slice(0, 10)} ${默认钟点}`);
}

/** 有效时刻的北京墙钟「YYYY-MM-DD HH:mm」（编辑回显用）；空 = null */
export function 下一步墙钟(d: Date | string | null | undefined): string | null {
  return 时刻转北京墙钟(下一步有效时刻(d));
}

/** 界面 / 草稿 / AI 给的下一步串 → 「YYYY-MM-DD HH:mm」：纯日期、00:00 补 08:30，有钟点原样；认不出的原样返回（让服务端报格式错） */
export function 补默认钟点(s: string | null | undefined): string {
  const v = (s ?? "").trim();
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T]00:00(?::00)?)?$/.exec(v);
  if (m) return `${m[1]} ${默认钟点}`;
  const n = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?$/.exec(v);
  return n ? `${n[1]} ${n[2]}` : v;
}

/** 日期选择器 value 用：串（可能是纯日期的老草稿）→ 北京墙钟字串，给 dayjs() 解析；空 = null */
export function 选择器取值(s: string | null | undefined): string | null {
  return s ? 补默认钟点(s) : null;
}
