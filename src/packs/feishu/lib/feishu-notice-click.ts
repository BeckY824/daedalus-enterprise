/**
 * 飞书提醒卡上的点击（T-0468）：/api/feishu/notice-card 验过签之后的业务。
 *
 * - 认人：点击人 open_id（甲应用的）对上唯一一个在职成员，开关此刻对他开着，通知行是发给他的
 * - 回调里只认动作和通知行 id；计划从通知行的去重键里解，再从库里读现状
 * - 动作走网页同一份：completePlan / savePlan（代某人跑 + 以谁的身份），权限、版本闸、操作日志都用它们自己的，日志摘要标「来自飞书卡片」
 * - 重复点、网页先改过：已完成就不再写；计划日已不是提醒里那天就不动；顺延带版本，两端同时点只成一次
 */
import { 查一条通知 } from "@/lib/pack-write/notice";
import { 读人员 } from "@/lib/pack-read";
import { 是岗位账号 } from "@/lib/biz-core/post-account";
import { 包库 } from "@/lib/pack-db";
import { 代某人跑, type SessionUser } from "@/lib/auth";
import { 带审计来源 } from "@/lib/audit";
import { calendarDay, calendarDaysBetween } from "@/lib/schedule-date";
import { 版本冲突 } from "@/lib/edit-version";
import { businessDayjs } from "@/lib/business-clock";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 下一天, 是工作日, 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 第几个工作日 } from "@/lib/enterprise/objection-remind";
import { 完整链接 } from "@/packs/feishu/lib/feishu-push";
import { 解计划键, 读计划们, 归他, 计划日, 提醒按钮对他开着, 重画通知卡, 按钮动作们, 不在了话, 不归你话, type 按钮动作, type 计划行 } from "@/packs/feishu/lib/feishu-notice-card";
import type { 卡片 } from "@/packs/feishu/lib/feishu-card";

const prisma = 包库("飞书");

type 吐司 = { type: "info" | "success" | "error" | "warning"; content: string };
/** 响应带新卡的写法按飞书卡片 2.0 公开文档（card.type = raw），没连真飞书验证过 */
export type 点击响应 = { toast: 吐司; card?: { type: "raw"; data: 卡片 } };
export const 请到系统办话 = "现在不能从飞书操作，请到系统里办";
export const 不能操作话 = "这张卡不能操作";
const 吐 = (type: 吐司["type"], content: string): 吐司 => ({ type, content });

const 对象 = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const 号 = (v: unknown) => (typeof v === "string" && v.length <= 100 ? v.trim() : "");

function 读点击(事件: Record<string, unknown>): { openId: string; act: 按钮动作; n: string; ns: string[] } | null {
  const ev = 对象(事件.event);
  let v: unknown = 对象(ev.action).value;
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { v = null; }
  }
  const 值 = 对象(v);
  const act = 按钮动作们.find((a) => a === 值.act);
  const openId = 号(对象(ev.operator).open_id), n = 号(值.n);
  if (!act || !openId || !n) return null;
  return { openId, act, n, ns: Array.isArray(值.ns) ? 值.ns.map(号).filter(Boolean) : [] };
}

/** 顺延到哪天（按点击那一刻的北京日）：下一个工作日 / 下周一，下周一放假就往后顺到第一个工作日。认法定节假日、调休和公司自定日，调用前先 await 刷新公司自定日() */
export function 顺延日(act: "next" | "mon", 现在: Date): string {
  const 今 = calendarDay(现在);
  if (act === "next") return 第几个工作日(今, 1);
  let d = 下一天(今);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = 下一天(d);
  return 是工作日(d) ? d : 第几个工作日(d, 1);
}

/** 换日子、钟点和「有没有钟点」原样。老数据没记有没有钟点的：北京 00:00 当只有日期 */
function 换日(p: 计划行, 新日: string): { plannedAt: string; plannedHasTime: boolean } {
  const 有钟点 = !p.plannedOn && (p.plannedHasTime ?? businessDayjs(p.plannedAt).format("HH:mm") !== "00:00");
  if (!有钟点) return { plannedAt: 新日, plannedHasTime: false };
  return { plannedAt: new Date(p.plannedAt.getTime() + calendarDaysBetween(calendarDay(p.plannedAt), 新日) * 86_400_000).toISOString(), plannedHasTime: true };
}

/** 现状办不了就回一句话；能办回计划 */
async function 看现状(我: SessionUser, 键: { 计划id: string; 日: string }, act: 按钮动作): Promise<{ 话: 吐司 } | { 计划: 计划行 }> {
  const [p] = await 读计划们([键.计划id]);
  if (!p) return { 话: 吐("warning", 不在了话) };
  if (!归他(p, 我.id)) return { 话: 吐("warning", 不归你话) };
  if (act !== "undo" && p.done) return { 话: 吐("info", "这条已经完成了") };
  if (计划日(p) !== 键.日) return { 话: 吐("info", `这条已改到 ${计划日(p)}，没有再动`) };
  if (act === "undo" && !p.done) return { 话: 吐("info", "这条还没完成，不用撤销") };
  return { 计划: p };
}

async function 办(我: SessionUser, 键: { 计划id: string; 日: string }, act: 按钮动作, 现在: Date): Promise<吐司> {
  const 看 = await 看现状(我, 键, act);
  if ("话" in 看) return 看.话;
  const p = 看.计划;
  const { savePlan } = await import("@/app/(app)/customers/[id]/actions"); const { completePlan } = await import("@/actions/task-actions");
  if (act === "done" || act === "undo") {
    const r = await completePlan(p.id, act === "done");
    return r.ok ? 吐("success", act === "done" ? "已完成" : "已撤销，改回未完成") : 吐("warning", r.error);
  }
  await 刷新公司自定日();
  const 新日 = 顺延日(act, 现在);
  const r = await savePlan({ id: p.id, customerId: p.customerId, subject: p.subject, method: p.method, 版本: p.updatedAt.toISOString(), ...换日(p, 新日) });
  if (r.ok) return 吐("success", `已顺延到 ${新日}`);
  if (r.error !== 版本冲突) return 吐("warning", r.error);
  // 读完到写之间别处动过：按最新的样子回话，不再写
  const 再 = await 看现状(我, 键, act);
  return "话" in 再 ? 再.话 : 吐("warning", "这条刚刚又变过，没有动，请再点一次");
}

export async function 处理通知卡点击(事件: Record<string, unknown>, 依赖: { 现在?: () => number } = {}): Promise<点击响应> {
  const 点 = 读点击(事件);
  if (!点) return { toast: 吐("error", 不能操作话) };
  const 人们 = await 读人员("飞书").user.findMany({ where: { feishuOpenId: 点.openId, active: true }, take: 2 });
  if (人们.length !== 1 || (await 是岗位账号(人们[0].id)) || !(await 提醒按钮对他开着(人们[0].email))) return { toast: 吐("warning", 请到系统办话) };
  const u = 人们[0];
  const 我: SessionUser = { id: u.id, name: u.name, email: u.email, role: u.role, title: u.title, avatar: u.avatar };
  const 行 = await 查一条通知("飞书", prisma, { where: { id: 点.n, userId: 我.id }, select: { dedupeKey: true } });
  const 键 = 行 && 解计划键(行.dedupeKey);
  if (!键) return { toast: 吐("error", 不能操作话) };
  return 代某人跑(我, () => 以谁的身份(我.id, async () => {
    let toast: 吐司;
    try {
      toast = await 带审计来源("飞书卡片", () => 办(我, 键, 点.act, new Date((依赖.现在 ?? Date.now)())));
    } catch (e) {
      console.error(`[feishu-notice-card] 没办成 ${e instanceof Error ? e.name : ""}`);
      toast = 吐("error", "没有办成，请到系统里办");
    }
    // 重画失败不影响结果：只回提示，卡留着原样，再点照样按库里现状判
    const 卡 = await 重画通知卡(我, 点.n, 点.ns, 完整链接).catch(() => null);
    return { toast, ...(卡 ? { card: { type: "raw" as const, data: 卡 } } : {}) };
  }));
}
