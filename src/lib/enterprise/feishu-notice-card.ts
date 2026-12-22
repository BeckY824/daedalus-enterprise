/**
 * 飞书提醒带按钮（T-0468）：跟进计划到期 / 逾期的飞书提醒，给计划负责人本人发成卡片，每条带「完成」「顺延」。
 * 这里只管开不开、拼卡、按库里现状重画；点击在 feishu-notice-click.ts，回调入口 /api/feishu/notice-card。
 *
 * - 开关 enterprise.cap.feishu-notice-card（默认关）+ 名单 Setting 名单键（登录账号数组；写 "*" = 全员；没设 / 空 = 谁都不发卡）
 * - 回调的两项凭据（环境变量）没配齐也不发卡：发出去点了没反应
 * - 回调 value 只放 { act, n: 通知行 id, ns: 本卡各行通知 id }，不放客户 / 计划 id；计划 id 一律从通知行的去重键里解
 * - 行上的字只用通知行当时存下的标题正文（他已经收到过的），不去读客户现名；已经不归他的连这句也不写
 */
import { prisma } from "@/lib/prisma";
import { getSetting } from "@/lib/settings";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { calendarDay } from "@/lib/schedule-date";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 通知文字打码 } from "./notice-mask";
import { 通知显示 } from "./notice-display";
import { 有放弃参数, 去放弃参数 } from "./lead-giveup-core";
import { 纯, 说明, 文本, 头, 壳, 卡片字节上限, type 卡片 } from "./feishu-card";

/** 名单：登录账号数组，"*" = 全员 */
export const 提醒按钮名单键 = "enterprise.feishu-notice-card.accounts";
/** 合进汇总的行 feishuError 以这句开头（feishu-push.ts 推汇总 写），重画时靠它和 feishuAt 认出同一条消息里的其他行 */
export const 汇总记号 = "合并进 1 条汇总";
export const 卡上几条 = 5;
const 别的列几条 = 10;

export type 按钮动作 = "done" | "undo" | "next" | "mon";
export const 按钮动作们: readonly 按钮动作[] = ["done", "undo", "next", "mon"];

const 取 = (v: string | undefined) => v?.trim() || null;
/** 通知应用（甲）回调的加密密钥和校验码，只从环境变量读；缺一项 = null */
export function 回调密钥(): { encryptKey: string; verificationToken: string } | null {
  const encryptKey = 取(process.env.ENT_FEISHU_APP_ENCRYPT_KEY);
  const verificationToken = 取(process.env.ENT_FEISHU_APP_VERIFICATION_TOKEN);
  return encryptKey && verificationToken ? { encryptKey, verificationToken } : null;
}

export async function 提醒按钮对他开着(登录账号: string): Promise<boolean> {
  if (!新功能开着(能力表.飞书提醒按钮)) return false;
  const 名单 = await getSetting<unknown>(提醒按钮名单键);
  const 我 = 登录账号.trim().toLowerCase();
  return Array.isArray(名单) && 名单.some((x) => typeof x === "string" && (x.trim() === "*" || (我 !== "" && x.trim().toLowerCase() === 我)));
}

/** 去重键 → 计划 id 和提醒时的计划日；不是跟进计划的（项目下一步、别的种类）null */
export function 解计划键(键: string): { 计划id: string; 日: string } | null {
  const m = /^(?:dueitem:)?(?:due|overdue):plan:([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(键);
  return m ? { 计划id: m[1], 日: m[2] } : null;
}

const 计划列 = {
  id: true, ownerId: true, done: true, subject: true, method: true, customerId: true, plannedAt: true, plannedOn: true, plannedHasTime: true, updatedAt: true,
  customer: { select: { deletedAt: true, pool: { select: { customerId: true } } } },
} as const;
/** 按 id 读计划（看全部：转走的也要读得到，才说得出「不归你」）；归不归他由调用方判 */
export const 读计划们 = (ids: readonly string[]) =>
  看全部(() => 分段查([...new Set(ids)], (段) => prisma.followPlan.findMany({ where: { id: { in: 段 } }, select: 计划列 })));
export type 计划行 = Awaited<ReturnType<typeof 读计划们>>[number];

export const 不在了话 = "这条计划已经不在了";
export const 不归你话 = "这条现在不归你";
export const 归他 = (p: 计划行, userId: string) => p.ownerId === userId && !p.customer.pool && !p.customer.deletedAt;
export const 计划日 = (p: 计划行) => p.plannedOn ?? calendarDay(p.plannedAt);

type 态 = { 种: "可办" } | { 种: "已完成" } | { 种: "说"; 话: string; 藏?: true };
function 判态(p: 计划行 | undefined, userId: string, 日: string): 态 {
  if (!p) return { 种: "说", 话: 不在了话, 藏: true };
  if (!归他(p, userId)) return { 种: "说", 话: 不归你话, 藏: true };
  if (计划日(p) !== 日) return { 种: "说", 话: p.done ? "这条已经完成了" : `已改到 ${计划日(p)}` };
  return { 种: p.done ? "已完成" : "可办" };
}

type 通知行 = { id: string; kind: string; title: string; body: string; dedupeKey: string };
type 卡行 = { id: string; 文: string; 态: 态; 日: string };
const 通知列 = { id: true, kind: true, title: true, body: true, dedupeKey: true } as const;
const 行文 = (r: 通知行) => {
  const 显 = 通知显示(r);
  return 通知文字打码([显.title, 显.body].filter((x) => x.trim()).join("\n")).slice(0, 300);
};

async function 成卡行(userId: string, 行们: readonly 通知行[]): Promise<卡行[]> {
  const 解 = 行们.flatMap((r) => { const k = 解计划键(r.dedupeKey); return k ? [{ r, k }] : []; });
  const 计划 = new Map((await 读计划们(解.map((x) => x.k.计划id))).map((p) => [p.id, p]));
  return 解.map(({ r, k }) => ({ id: r.id, 文: 行文(r), 日: k.日, 态: 判态(计划.get(k.计划id), userId, k.日) }));
}

const 钮 = (字: string, value: { act: 按钮动作; n: string; ns: string[] }, type = "default") =>
  ({ tag: "column", width: "auto", elements: [{ tag: "button", type, text: 纯(字), behaviors: [{ type: "callback", value }] }] });
const 开链 = (字: string, url: string, type: string) => ({ tag: "button", type, text: 纯(字), behaviors: [{ type: "open_url", default_url: url }] });

function 画(x: { 标题: string; 头文: string[]; 行们: readonly 卡行[]; 余: number; 链接: string | null }): 卡片 {
  const ns = x.行们.map((r) => r.id);
  const 元素: object[] = x.头文.filter((t) => t.trim()).map(文本);
  for (const r of x.行们) {
    if (元素.length) 元素.push({ tag: "hr" });
    if (r.态.种 !== "说" || !r.态.藏) 元素.push(文本(r.文));
    if (r.态.种 === "说") { 元素.push(说明(r.态.话)); continue; }
    if (r.态.种 === "已完成") 元素.push(说明("已完成"));
    const 钮们 = r.态.种 === "已完成"
      ? [钮("撤销完成", { act: "undo", n: r.id, ns })]
      : [钮("完成", { act: "done", n: r.id, ns }, "primary"), 钮("顺延到下一工作日", { act: "next", n: r.id, ns }), 钮("顺延到下周一", { act: "mon", n: r.id, ns })];
    元素.push({ tag: "column_set", flex_mode: "flow", columns: 钮们 });
  }
  if (x.余 > 0) 元素.push(说明(`其余 ${x.余} 条到系统里看`));
  if (x.链接) {
    元素.push({ tag: "hr" });
    const 放弃 = 有放弃参数(x.链接);
    元素.push(开链("去处理", 放弃 ? 去放弃参数(x.链接) : x.链接, "default"));
    if (放弃) 元素.push(开链("豁免", x.链接, "default"));
  }
  return 壳(头("blue", x.标题), 元素);
}

/**
 * 发之前（轮到这一条时）拼卡。回 null = 照旧发文字：开关关、不在名单、回调凭据没配齐、里面没有本人还没完成的跟进计划、卡太大、读库出错。
 * 汇总 = true 时原汇总文整段放在最前面，别的种类、下属的不会丢；单条就是那一行自己。
 */
export async function 发前拼卡(userId: string, ids: readonly string[], m: { 标题: string; 正文: string; 链接: string | null }, 汇总: boolean): Promise<卡片 | null> {
  try {
    if (!新功能开着(能力表.飞书提醒按钮) || !回调密钥()) return null;
    const 人 = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!人 || !(await 提醒按钮对他开着(人.email))) return null;
    const 行们 = await 分段查([...ids], (段) => prisma.entNotice.findMany({ where: { id: { in: 段 }, userId }, select: 通知列 }));
    const 能办 = (await 成卡行(userId, 行们)).filter((r) => r.态.种 === "可办").sort((a, b) => (a.日 < b.日 ? -1 : a.日 > b.日 ? 1 : a.id < b.id ? -1 : 1));
    if (!能办.length) return null;
    const 卡 = 画({ 标题: 汇总 ? m.标题 : "跟进提醒", 头文: 汇总 ? [m.正文] : [], 行们: 能办.slice(0, 卡上几条), 余: Math.max(0, 能办.length - 卡上几条), 链接: m.链接 });
    return Buffer.byteLength(JSON.stringify(卡)) <= 卡片字节上限 ? 卡 : null;
  } catch (e) {
    console.warn("[飞书推送] 带按钮的提醒没拼成，照旧发文字：", e instanceof Error ? e.name : "未知错误");
    return null;
  }
}

/**
 * 点完按库里现状重画整张卡。ns 只认本人的跟进计划通知行；这条是汇总发的，就把同一条消息里的其他通知（同一人、同一刻、同一汇总记号）按标题列回来，不丢。
 * 完整链接由调用方给（feishu-push.ts 的 完整链接，这里不反向引它）。
 */
export async function 重画通知卡(userId: string, n: string, ns: readonly string[], 完整链接: (l: string | null) => string | null): Promise<卡片> {
  const 本 = await prisma.entNotice.findFirst({ where: { id: n, userId }, select: { ...通知列, link: true, feishuAt: true, feishuError: true } });
  const 合的 = !!本?.feishuAt && !!本.feishuError?.startsWith(汇总记号);
  const 批 = 合的 ? await prisma.entNotice.findMany({ where: { userId, feishuAt: 本!.feishuAt, feishuError: 本!.feishuError }, select: 通知列, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }) : null;
  const 序 = [...new Set([...ns.slice(0, 卡上几条), n])].slice(0, 卡上几条 + 1);
  const 源 = 批 ?? (await 分段查(序, (段) => prisma.entNotice.findMany({ where: { userId, id: { in: 段 } }, select: 通知列 })));
  const 行们 = (await 成卡行(userId, 源.filter((r) => 序.includes(r.id)))).sort((a, b) => 序.indexOf(a.id) - 序.indexOf(b.id));
  const 在卡 = new Set(行们.map((r) => r.id));
  const 别的 = (批 ?? []).filter((r) => !在卡.has(r.id));
  const 列 = 别的.slice(0, 别的列几条).map((r, i) => `${i + 1}. ${通知文字打码(通知显示(r).title)}`);
  return 画({
    标题: 合的 ? `跟进提醒（共 ${批!.length} 条）` : "跟进提醒",
    头文: 列.length ? [`同一条提醒里的其他 ${别的.length} 条：\n${列.join("\n")}`] : [],
    行们, 余: 别的.length - 列.length,
    链接: 完整链接(合的 ? "/follow-ups/plans" : (本?.link ?? "/follow-ups/plans")),
  });
}
