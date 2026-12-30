/** 财务板块的设置（T-1056）：启用时间、首款怎么拦、结清怎么拦（两个各设各的） */
import { 包库 } from "@/lib/pack-db";
import { getSetting, setSetting } from "@/lib/settings";
import { 凭证开着 } from "@/lib/project/proof-switch";
import { 读组织规则 } from "@/lib/project/org-rules-store";
import type { 财务步 } from "@/packs/finance/lib/finance-required";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import type { Prisma } from "@/generated/prisma";
import type { 低价办法 } from "@/packs/finance/lib/board/price-rules";

const prisma = 包库("财务");

export const 低价办法键 = "enterprise.finance_low_price";
/** 低于建议成交价能不能继续。事务里调要把 tx 传进来：事务占着库的唯一连接，走全局读设置会等自己 */
export async function 读低价办法(db: Pick<Prisma.TransactionClient, "setting"> = prisma): Promise<低价办法> {
  const v = (await db.setting.findUnique({ where: { key: 低价办法键 }, select: { value: true } }))?.value;
  if (v === JSON.stringify("附同意可继续")) return "附同意可继续";
  // 没设过：财务板块开着按现口径（E-1631）一律不能低于
  return v === JSON.stringify("一律不能低于") || 财务板块开着() ? "一律不能低于" : "附同意可继续";
}
/** 权限（只给系统管理员）和操作日志由调用方做 */
export const 设低价办法 = (v: 低价办法): Promise<void> => setSetting(低价办法键, v);

export const 启用时间键 = "enterprise.finance_board_since";
export const 两道拦键: Readonly<Record<财务步, string>> = { 首款到账: "enterprise.finance_gate_first", 交付结清: "enterprise.finance_gate_settle" };
export type 两道拦法 = "提醒" | "照旧拦";

/** 第一次打开的那一刻：主合同首次录入在它之后 = 新单。没记过 = null（当全是老单） */
export async function 启用时间(db?: Pick<Prisma.TransactionClient, "setting">): Promise<Date | null> {
  // 事务里调要把 tx 传进来（同 读低价办法）
  const 行 = db ? await db.setting.findUnique({ where: { key: 启用时间键 }, select: { value: true } }) : null;
  const v = db ? (行 ? (JSON.parse(行.value) as unknown) : null) : await getSetting<string>(启用时间键);
  const d = typeof v === "string" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}
/** 打开后登记的回款才归财务待办（board-todo 按同一个启用时间查）；打开前的项目页也不写「待财务确认」 */
export const 启用后登记 = (createdAt: Date, 打开: Date | null) => !!打开 && createdAt >= 打开;
/** 只记第一次，关了再开不改；开关动作里调 */
export async function 记启用时间(现在: Date = new Date()): Promise<void> {
  await prisma.setting.upsert({ where: { key: 启用时间键 }, create: { key: 启用时间键, value: JSON.stringify(现在.toISOString()) }, update: {} });
}
/** 默认提醒（E-1631），明确存了「照旧拦」才拦；总开关关着一律照旧拦 */
export async function 两道拦怎么拦(步: 财务步): Promise<两道拦法> {
  return 财务板块开着() && (await getSetting<string>(两道拦键[步])) !== "照旧拦" ? "提醒" : "照旧拦";
}
/** 权限由调用方判（只给系统管理员），操作日志也由调用方记 */
export const 设两道拦 = (步: 财务步, v: 两道拦法): Promise<void> => setSetting(两道拦键[步], v === "提醒" ? "提醒" : "照旧拦");

/** 起作用 = false（「财务确认」没打开）或 推进开 = false（节点推进没打开）：这两步本来就不拦（哪一步 先看这两样），设置页要写明，不能写成照旧拦 */
export type 设置页拦法 = { 起作用: boolean; 推进开: boolean; 拦法: Record<财务步, 两道拦法>; 低价: 低价办法 };
/** 设置页下发用：总开关关着 = {}，一格都不多带 */
export async function 设置页两道拦(): Promise<{ 财务两道拦?: 设置页拦法 }> {
  if (!财务板块开着()) return {};
  const [首款到账, 交付结清] = await Promise.all([两道拦怎么拦("首款到账"), 两道拦怎么拦("交付结清")]);
  return { 财务两道拦: { 起作用: 凭证开着(), 推进开: (await 读组织规则()).节点推进.开, 拦法: { 首款到账, 交付结清 }, 低价: await 读低价办法() } };
}
