/**
 * 地址栏一个参数装多个值（客户列表 状态 / 来源 / 级别 / 国家 / 进程 多选，T-0795）。纯函数，前后端同用。
 *   选一个：原样写那个值，和多选之前一个样——收藏夹里的老链接照旧能用，值里带逗号也不拆；
 *   选多个：`~值,值`，值里的逗号、百分号转成 %2C、%25（中文不再转一遍，地址不会成倍变长）。
 */

const 头 = "~";
/** 一项最多选这么多个：再多地址栏会长到服务器不收，也给一句 SQL 的参数留余量（几项都选满也不过 999） */
export const 多选上限 = 100;

const 转 = (s: string) => s.replace(/[%,]/g, (x) => (x === "," ? "%2C" : "%25"));
const 还 = (s: string) => s.replace(/%(2C|25)/g, (_, x) => (x === "2C" ? "," : "%"));

export function 读多选(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw) return [];
  if (!raw.startsWith(头)) return [raw];
  return [...new Set(raw.slice(头.length).split(",").map(还).filter(Boolean))].slice(0, 多选上限);
}

export function 写多选(值: readonly string[]): string {
  const 们 = [...new Set(值.filter(Boolean))];
  return 们.length === 1 && !们[0].startsWith(头) ? 们[0] : 们.length ? 头 + 们.map(转).join(",") : "";
}

/** 几个条件「或」起来：没有 = null，一个 = 它自己（单选时和原来的条件逐字一样） */
export const 或起来 = <W>(们: readonly W[]): W | { OR: W[] } | null => (们.length > 1 ? { OR: [...们] } : 们[0] ?? null);
