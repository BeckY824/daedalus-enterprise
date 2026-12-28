/** 导入的号码格是打了码的样子（138****0022、wx****45）：不当号码也不算原系统清空，这一格不碰，报告里说一句（T-1509）。纯函数 */
import type { 原始记录, 映射 } from "./types";

const 号格 = { phone: "手机号", landline: "座机", wechat: "微信", whatsapp: "WhatsApp", email: "邮箱" } as const;
const 是号格 = (k: unknown): k is keyof typeof 号格 => typeof k === "string" && Object.hasOwn(号格, k);
/** 两颗以上连着的星号：真号码、微信号、邮箱里都不会有 */
const 打了码 = (s: string | undefined): boolean => !!s && /[*＊]{2,}/.test(s);

/** 第一次导的电话不管：照旧原样进备注，后四位还认得出人。回换掉打码格的记录，和「实体|外部ID → 哪几格是打码的」（写入时照它跳过这几格） */
export function 去打码格(记录: readonly 原始记录[], 列: 映射["列"], 导过: (键: string) => boolean, 报: (r: 原始记录, 话: string) => void): { 记录: 原始记录[]; 格: Map<string, string[]> } {
  const 格 = new Map<string, string[]>();
  const 出 = 记录.map((r) => {
    const 键 = `${r.实体}|${r.外部ID}`;
    const 中 = Object.entries(列[r.实体] ?? {}).flatMap(([头, 去]) => (是号格(去) && 打了码(r.字段[头]) && (去 !== "phone" || 导过(键)) ? [{ 头, 去 }] : []));
    if (!中.length) return r;
    格.set(键, [...(格.get(键) ?? []), ...中.map((x) => x.去)]);
    for (const x of 中) 报(r, `${号格[x.去]}「${r.字段[x.头].trim()}」是打了码的，没写进去；这一格原来有的不动`);
    return { ...r, 字段: { ...r.字段, ...Object.fromEntries(中.map((x) => [x.头, ""])) } };
  });
  return { 记录: 出, 格 };
}
