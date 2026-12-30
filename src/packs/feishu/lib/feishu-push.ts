/**
 * 企业版：把站内通知用飞书应用机器人推给本人（2026-11-01）。
 *
 *   令牌   POST /open-apis/auth/v3/tenant_access_token/internal  {app_id, app_secret}
 *   发消息 POST /open-apis/im/v1/messages?receive_id_type=open_id  {receive_id, msg_type: "post", content, uuid}
 *
 * - 凭据和导入、通讯录同步、飞书登录同一份：Setting `entConn.feishu`，没存就看 ENT_FEISHU_APP_ID / ENT_FEISHU_APP_SECRET
 * - 组织开关 `entFeishuPush`（设置 → 组织 → 飞书推送），默认关；关着一次飞书请求都不发
 * - 收件人 = User.feishuOpenId（飞书登录、通讯录同步时记下的）；没绑的只有站内通知
 * - 链接 = ENT_PUBLIC_URL + 站内路径；没配 ENT_PUBLIC_URL 就只发标题和正文；链接带 ?giveup=1 的再多一个「放弃（豁免）」（11-21，消息体）
 * - 令牌按 expire 缓存到快过期（提前 5 分钟），飞书说令牌失效时清掉重拿一次
 * - 每条通知先把 feishuStatus 从「待推」抢成「推送中」再发，抢不到就不发：同一条不会推两遍；
 *   请求体再带 uuid = 通知 id，飞书那边一小时内同 uuid 也只发一次
 * - 推不出去只记在那一行（feishuStatus / feishuError），从不往外抛；不重试、不补发（M-公海-33）
 * - 发送排队（11-21 批次 33 · B01，feishu-queue.ts）：每个进程每秒最多 本进程每秒() 条（默认 4，ENT_FEISHU_RATE 可改，不按进程数折算），
 *   同一收件人两条之间至少隔 1 秒，超时未跟进 > 指定回复 > 跟进到期 / 逾期 > 知会类 先后出队；排着的行保持「待推」，
 *   轮到了才抢成「推送中」；排了超过 推送积压上限分钟 还没轮到的记失败不发（比「收拾卡住的推送」的 10 分钟短）
 * - 开了「飞书提醒带按钮」（T-0468，feishu-notice-card.ts，默认关 + 名单）的人，本人的跟进计划到期 / 逾期改发卡片；关着、不在名单、没有本人计划的和以前一字不差
 * - 发出去之前标题、正文再过一遍号码打码（notice-mask.ts）：notify 写库时已经打过，这里防着别处直接写进表的行
 */
import { createHash } from "node:crypto";
import { 包库 } from "@/lib/pack-db";
import { getSetting } from "@/lib/settings";
import { multiTenant } from "@/lib/tenant/context";
import { 读连接配置 } from "@/lib/enterprise-import/adapter";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask"; import { 按收件人打通知 } from "@/lib/enterprise/name-mask";
import { 通知显示 } from "@/lib/enterprise/notice-display";
import { 推送队列, 本进程每秒, type 排队条, type 队列设置 } from "@/packs/feishu/lib/feishu-queue";
import { 读机器人配置 } from "@/packs/feishu/lib/feishu-bot";
import { 推送先后, 发货待办通知种类, 推送卡住分钟 } from "@/lib/enterprise/notice-kinds";
import { 是岗位账号 } from "@/lib/enterprise/finance-people";
import { 发前拼卡, 汇总记号 } from "@/packs/feishu/lib/feishu-notice-card";
import { 有放弃参数, 去放弃参数 } from "@/lib/enterprise/lead-giveup-core";
import { 记夜扫没跑 } from "@/lib/telemetry/job-error";

import { 飞书推送开关键 } from "@/lib/settings-pack-words";

const prisma = 包库("飞书");

export { 飞书推送开关键 };
const 默认基址 = "https://open.feishu.cn";
/** 飞书说令牌不对 / 过期了：清缓存重拿一次 */
const 令牌失效码 = new Set([99991661, 99991663, 99991668]);
/** 应用没开「以应用身份发消息」或开了没发版 */
const 没权限码 = 99991672;

const 有值 = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
/** 岗位账号（T-1056）除发货待办的通知外一律不推：撤角色前攒下的旧通知带客户名 */
const 岗位不推话 = "岗位账号不推";

export type 推送凭据 = { appId: string; appSecret: string; 基址: string };

export async function 飞书推送开着(): Promise<boolean> {
  return (await getSetting<boolean>(飞书推送开关键)) === true;
}

/**
 * 入站（收微信转发的飞书机器人）用的凭据：配了乙（ENT_FEISHU_BOT_*）就用乙；没配 = 和 推送凭据 完全一样；
 * 配了但不全 = null（不落回甲：用甲的令牌去取乙收到的消息必然不通，还会把错当成别的问题）。
 * 发卡 / 更新卡 / 入站回执 / 取消息和资源走这个；通知推送、登录、通讯录、jsapi 仍走 推送凭据（甲）。
 */
export async function 入站凭据(): Promise<推送凭据 | null> {
  const 乙 = 读机器人配置();
  if (乙.状态 === "没配") return 推送凭据();
  if (乙.状态 === "不全" || multiTenant()) return null;
  const c = (await 读连接配置("feishu")) ?? {};
  const 基址 = (有值(c.基址) ? c.基址 : 默认基址).trim().replace(/\/+$/, "");
  return { appId: 乙.凭据.appId, appSecret: 乙.凭据.appSecret, 基址 };
}

/** 配了飞书应用才推；多租户托管不推 */
export async function 推送凭据(): Promise<推送凭据 | null> {
  if (multiTenant()) return null;
  const c = (await 读连接配置("feishu")) ?? {};
  const appId = 有值(c.appId) ? c.appId : process.env.ENT_FEISHU_APP_ID;
  const appSecret = 有值(c.appSecret) ? c.appSecret : process.env.ENT_FEISHU_APP_SECRET;
  if (!有值(appId) || !有值(appSecret)) return null;
  const 基址 = (有值(c.基址) ? c.基址 : 默认基址).trim().replace(/\/+$/, "");
  return { appId: appId.trim(), appSecret: appSecret.trim(), 基址 };
}

/** 站内路径拼成飞书里能点开的完整地址；没配 ENT_PUBLIC_URL 或 link 为空返回 null */
export function 完整链接(link: string | null | undefined): string | null {
  const 根 = process.env.ENT_PUBLIC_URL;
  if (!有值(根) || !有值(link)) return null;
  if (/^https?:\/\//i.test(link)) return link;
  return `${根.trim().replace(/\/+$/, "")}${link.startsWith("/") ? "" : "/"}${link}`;
}

/* ───────────────────────── 令牌 ───────────────────────── */

/** 按「基址|appId」分开存：甲（登录 / 通知）和乙（收消息机器人）两个应用的令牌各缓存各的，互不顶掉 */
const 令牌缓存 = new Map<string, { 值: string; 到期: number }>();
/** 发送并发以后，几条同时要令牌只去拿一次（同样按应用分开） */
const 令牌在拿 = new Map<string, Promise<string>>();
const 令牌键 = (c: 推送凭据) => `${c.基址}|${c.appId}`;

/** 测试用：清掉缓存的令牌 */
export function 清飞书推送令牌() {
  令牌缓存.clear();
  令牌在拿.clear();
}

class 推送出错 extends Error {}

async function 拿令牌(c: 推送凭据, 换新 = false): Promise<string> {
  const 键 = 令牌键(c);
  const 缓 = 令牌缓存.get(键);
  if (!换新 && 缓 && 缓.到期 > Date.now()) return 缓.值;
  const 在拿 = 令牌在拿.get(键);
  if (!换新 && 在拿) return 在拿;
  const p = 去拿令牌(c, 键);
  令牌在拿.set(键, p);
  try {
    return await p;
  } finally {
    if (令牌在拿.get(键) === p) 令牌在拿.delete(键);
  }
}

/** 通讯录真查超时后调：丢掉这个应用「挂住的取令牌」，免得队列里下一条也被它拖住（不动已缓存的有效令牌，日常推送不受影响） */
export function 放弃在拿令牌(c: 推送凭据) {
  令牌在拿.delete(令牌键(c));
}

/** 网页 JSAPI 鉴权签名（feishu-jsapi.ts，录音实测页用）和推送共用一份租户令牌缓存 */
export const 飞书租户令牌 = (c: 推送凭据, 换新 = false) => 拿令牌(c, 换新);

async function 去拿令牌(c: 推送凭据, 键: string): Promise<string> {
  const res = await fetch(`${c.基址}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ app_id: c.appId, app_secret: c.appSecret }),
  });
  const j = (await res.json().catch(() => null)) as { code?: number; msg?: string; tenant_access_token?: unknown; expire?: unknown } | null;
  if (!res.ok || j?.code !== 0 || typeof j?.tenant_access_token !== "string") {
    令牌缓存.delete(键);
    throw new 推送出错(`拿令牌失败：HTTP ${res.status}，code ${j?.code ?? "?"} ${j?.msg ?? ""}`.trim());
  }
  const 秒 = typeof j.expire === "number" && j.expire > 0 ? j.expire : 7200;
  令牌缓存.set(键, { 值: j.tenant_access_token, 到期: Date.now() + Math.max(60, 秒 - 300) * 1000 });
  return j.tenant_access_token;
}

/* ───────────────────────── 发一条 ───────────────────────── */

export type 飞书消息 = { 标题: string; 正文: string; 链接: string | null; uuid: string };

/** 飞书里那颗放弃链接的字 */
export const 放弃链接字 = "豁免";

/**
 * 富文本（post）：标题 + 正文 + 「打开 CRM 查看」链接。
 * 链接带 ?giveup=1（分到我的线索、超时提醒，发那一刻能放弃，lead-giveup-core.ts）：同一行再给「放弃（豁免）」，
 * 「打开 CRM 查看」去不带参数的地址（只看不弹框）
 */
export function 消息体(openId: string, m: 飞书消息) {
  const 段: { tag: string; text: string; href?: string }[][] = [];
  if (m.正文.trim()) 段.push([{ tag: "text", text: m.正文 }]);
  if (m.链接 && 有放弃参数(m.链接)) {
    段.push([{ tag: "a", text: "打开 CRM 查看", href: 去放弃参数(m.链接) }, { tag: "text", text: "　　" }, { tag: "a", text: 放弃链接字, href: m.链接 }]);
  } else if (m.链接) 段.push([{ tag: "a", text: "打开 CRM 查看", href: m.链接 }]);
  return {
    receive_id: openId,
    msg_type: "post",
    content: JSON.stringify({ zh_cn: { title: m.标题, content: 段 } }),
    uuid: m.uuid.slice(0, 50),
  };
}

async function 发(c: 推送凭据, openId: string, m: 飞书消息, 已重试 = false): Promise<void> {
  const 令牌 = await 拿令牌(c, 已重试);
  const res = await fetch(`${c.基址}/open-apis/im/v1/messages?receive_id_type=open_id`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8", Authorization: `Bearer ${令牌}` },
    body: JSON.stringify(消息体(openId, m)),
  });
  const j = (await res.json().catch(() => null)) as { code?: number; msg?: string } | null;
  if (res.ok && j?.code === 0) return;
  if (!已重试 && typeof j?.code === "number" && 令牌失效码.has(j.code)) {
    令牌缓存.delete(令牌键(c));
    return 发(c, openId, m, true);
  }
  const 提示 = j?.code === 没权限码 ? "（飞书应用没开「以应用身份发消息」权限或没发布版本）" : "";
  throw new 推送出错(`发消息失败：HTTP ${res.status}，code ${j?.code ?? "?"} ${j?.msg ?? ""}${提示}`.trim());
}

/* ───────────────────────── 消息卡片（T-0389）：发 / 更新 ───────────────────────── */

type 调返回 = { code?: number; msg?: string; data?: { message_id?: string } } | null;

async function 调卡(c: 推送凭据, 方法: "POST" | "PATCH", 路径: string, 体: unknown, 已重试 = false): Promise<调返回> {
  const 令牌 = await 拿令牌(c, 已重试);
  const res = await fetch(`${c.基址}${路径}`, {
    method: 方法,
    headers: { "Content-Type": "application/json; charset=utf-8", Authorization: `Bearer ${令牌}` },
    body: JSON.stringify(体),
    signal: AbortSignal.timeout(15_000),
  });
  const j = (await res.json().catch(() => null)) as 调返回;
  if (res.ok && j?.code === 0) return j;
  if (!已重试 && typeof j?.code === "number" && 令牌失效码.has(j.code)) {
    令牌缓存.delete(令牌键(c));
    return 调卡(c, 方法, 路径, 体, true);
  }
  throw new 推送出错(`${方法 === "POST" ? "发卡片" : "更新卡片"}失败：HTTP ${res.status}，code ${j?.code ?? "?"} ${j?.msg ?? ""}`.trim());
}

/** 给某人发一张卡片（msg_type=interactive），返回飞书消息号（库里存着，更新卡片用）。失败抛，由调用方退回文字回执 */
export async function 发飞书卡(openId: string, 卡: Record<string, unknown>, uuid: string): Promise<string> {
  const c = await 入站凭据();
  if (!c) throw new 推送出错("没配飞书应用凭据");
  const j = await 调卡(c, "POST", "/open-apis/im/v1/messages?receive_id_type=open_id", { receive_id: openId, msg_type: "interactive", content: JSON.stringify(卡), uuid: uuid.slice(0, 50) });
  const id = j?.data?.message_id;
  if (typeof id !== "string" || !id) throw new 推送出错("发卡片没拿到消息号");
  return id;
}

/** 更新已发出的卡片（PATCH，用库里存的消息号，不用回调里的 token：那个 30 分钟、只能 2 次） */
export async function 更新飞书卡(消息号: string, 卡: Record<string, unknown>): Promise<void> {
  const c = await 入站凭据();
  if (!c) throw new 推送出错("没配飞书应用凭据");
  await 调卡(c, "PATCH", `/open-apis/im/v1/messages/${encodeURIComponent(消息号)}`, { content: JSON.stringify(卡) });
}

/** 有卡先发卡（通知应用甲）；卡没发成退回原来的文字消息，提醒不丢。两次同一个 uuid：卡其实已送到（只是没等到回应）时飞书按 uuid 去重，不会收到两条 */
async function 发卡或文(c: 推送凭据, openId: string, m: 飞书消息, 卡: Record<string, unknown> | null): Promise<void> {
  if (卡) {
    try {
      await 调卡(c, "POST", "/open-apis/im/v1/messages?receive_id_type=open_id", { receive_id: openId, msg_type: "interactive", content: JSON.stringify(卡), uuid: m.uuid.slice(0, 50) });
      return;
    } catch (e) {
      console.warn("[飞书推送] 带按钮的提醒没发成，改发文字：", e instanceof 推送出错 ? e.message : e instanceof Error ? e.name : "未知错误");
    }
  }
  await 发(c, openId, m);
}

/* ───────────────────────── 发送队列 ───────────────────────── */

/** 排了这么久还没轮到就不发了（< 推送卡住分钟，留 2 分钟余量） */
export const 推送积压上限分钟 = 8;
export const 排太久话 = `飞书推送排队超过 ${推送积压上限分钟} 分钟没轮到，没推出去；不重试，站内通知照旧在`;

const 全 = globalThis as unknown as { __飞书推送队列?: 推送队列 };

function 队列(): 推送队列 {
  return (全.__飞书推送队列 ??= new 推送队列({ 每秒: 本进程每秒(), 积压上限毫秒: 推送积压上限分钟 * 60_000 }));
}

/** 测试用：换一条新队列（可换速率、时钟）；不传 = 按环境变量新建 */
export function 换推送队列(设置: Partial<队列设置> = {}): 推送队列 {
  全.__飞书推送队列 = new 推送队列({ 每秒: 本进程每秒(), 积压上限毫秒: 推送积压上限分钟 * 60_000, ...设置 });
  return 全.__飞书推送队列;
}

/** 测试用：等队列排空 */
export async function 等推送队列空(): Promise<void> {
  await 全.__飞书推送队列?.等空();
}

/* ───────────────────────── 推一批通知 ───────────────────────── */

const 截 = (s: string) => (s.length > 500 ? `${s.slice(0, 500)}…` : s);

type 行 = { id: string; userId: string; kind: string; title: string; body: string; link: string | null };

/** 轮到这一条：先抢成「推送中」（抢不到 = 别人在推 / 已被收拾），发一次，结果写回。从不抛 */
async function 推一条(c: 推送凭据, 收: string, r: 行): Promise<void> {
  const 抢 = await prisma.entNotice.updateMany({ where: { id: r.id, feishuStatus: "待推" }, data: { feishuStatus: "推送中" } });
  if (抢.count !== 1) return;
  try {
    const 显 = 通知显示((await 按收件人打通知(r.userId, [r]))[0]); // 只有挂靠类 kind 才换文字，别的种类原样
    const m = { 标题: 通知文字打码(显.title), 正文: 通知文字打码(显.body), 链接: 完整链接(r.link), uuid: r.id };
    await 发卡或文(c, 收, m, await 发前拼卡(r.userId, [r.id], m, false));
    await prisma.entNotice.update({ where: { id: r.id }, data: { feishuStatus: "已推", feishuError: null, feishuAt: new Date() } });
  } catch (e) {
    const 原因 = e instanceof 推送出错 ? e.message : `发消息失败：${e instanceof Error ? e.message : String(e)}`;
    await prisma.entNotice.update({ where: { id: r.id }, data: { feishuStatus: "失败", feishuError: 截(原因), feishuAt: new Date() } }).catch(() => {});
  }
}

/**
 * 把这几条「待推」的通知交给发送队列推到飞书，结果写回各自那一行；这一批都发完（或排太久记失败）才落定。从不抛。
 * 开关关着、没配应用：整批记「没推」，一次飞书请求都不发。
 */
export async function 推通知们(ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  try {
    if (await 正在切换视图()) return; // 只读预览不发飞书（通知落库那一步本来也被拒，这里兜底）
    const 记没推 = (原因: string, 哪些: readonly string[] = ids) =>
      prisma.entNotice.updateMany({ where: { id: { in: [...哪些] }, feishuStatus: "待推" }, data: { feishuStatus: "没推", feishuError: 原因, feishuAt: new Date() } });
    if (!(await 飞书推送开着())) return void (await 记没推("飞书推送没开"));
    const c = await 推送凭据();
    if (!c) return void (await 记没推("没配飞书应用"));

    const 行们 = await prisma.entNotice.findMany({ where: { id: { in: [...ids] }, feishuStatus: "待推" } });
    const 人们 = await prisma.user.findMany({
      where: { id: { in: [...new Set(行们.map((r) => r.userId))] } },
      select: { id: true, feishuOpenId: true, active: true },
    });
    const openId = new Map(人们.filter((u) => u.active && 有值(u.feishuOpenId)).map((u) => [u.id, u.feishuOpenId!]));
    // 停用的人单说（审核 11-18 通知 P2-4：原来和没绑的混在一起记成「没绑飞书」）
    const 停用 = new Set(人们.filter((u) => !u.active).map((u) => u.id));

    const 岗位 = new Set<string>();
    for (const u of 人们) if (await 是岗位账号(u.id)) 岗位.add(u.id);

    const 条们: 排队条[] = [];
    for (const r of 行们) {
      if (岗位.has(r.userId) && r.kind !== 发货待办通知种类) {
        await 记没推(岗位不推话, [r.id]);
        continue;
      }
      const 收 = openId.get(r.userId);
      if (!收) {
        await 记没推(停用.has(r.userId) ? "账号已停用" : "没绑飞书", [r.id]);
        continue;
      }
      条们.push({
        收件人: 收,
        先后: 推送先后(r.kind),
        跑: () => 推一条(c, 收, r),
        过期: async () => {
          await prisma.entNotice
            .updateMany({ where: { id: r.id, feishuStatus: "待推" }, data: { feishuStatus: "失败", feishuError: 排太久话, feishuAt: new Date() } })
            .catch(() => {});
        },
      });
    }
    await 队列().入队(条们);
  } catch (e) {
    // 读库出错之类：整批留着「待推」，不影响主流程
    console.warn("[飞书推送] 这一批没推成：", e instanceof Error ? e.message : e);
  }
}

/**
 * 汇总推送（E-489）：同一个人的这几条通知（站内逐条记着、都是「待推」）合成 1 条飞书消息发出去。
 * 门槛、排队、不重试同 推通知们：开关关 / 没配应用 / 没绑飞书 / 账号停用 → 这几行都记「没推」；
 * 发成了 → 这几行都记「已推」（feishuError 写「合并进 1 条汇总」，可追溯）；发失败、排太久 → 这几行都记「失败」。站内通知不受影响。
 * uuid = 这几行 id 的摘要：同一批重复调只发一次（飞书一小时内同 uuid 去重）。从不抛
 */
export async function 推汇总(userId: string, ids: readonly string[], m: { 标题: string; 正文: string; 链接: string | null }, 种类 = "超时未跟进"): Promise<void> {
  if (!ids.length) return;
  try {
    if (await 正在切换视图()) return;
    const 记 = (状态: "没推" | "失败", 原因: string, 哪些: readonly string[]) =>
      prisma.entNotice.updateMany({ where: { id: { in: [...哪些] }, feishuStatus: { in: ["待推", "推送中"] } }, data: { feishuStatus: 状态, feishuError: 原因, feishuAt: new Date() } });
    if (!(await 飞书推送开着())) return void (await 记("没推", "飞书推送没开", ids));
    const c = await 推送凭据();
    if (!c) return void (await 记("没推", "没配飞书应用", ids));
    const 人 = await prisma.user.findUnique({ where: { id: userId }, select: { feishuOpenId: true, active: true } });
    if (!人?.active) return void (await 记("没推", "账号已停用", ids));
    const 收 = 人.feishuOpenId;
    if (!有值(收)) return void (await 记("没推", "没绑飞书", ids));
    const 待行 = await prisma.entNotice.findMany({ where: { id: { in: [...ids] }, feishuStatus: "待推" }, select: { id: true, kind: true } });
    const 待 = 待行.map((r) => r.id).sort();
    if (!待.length) return;
    // 正文是整批合成的：种类和每一行都是发货待办才发给岗位账号
    if ((await 是岗位账号(userId)) && [种类, ...待行.map((r) => r.kind)].some((k) => k !== 发货待办通知种类)) return void (await 记("没推", 岗位不推话, 待));
    const uuid = `dg${createHash("sha1").update(待.join(",")).digest("hex").slice(0, 40)}`;
    await 队列().入队([{
      收件人: 收,
      先后: 推送先后(种类),
      跑: async () => {
        const 抢 = await prisma.entNotice.updateMany({ where: { id: { in: 待 }, feishuStatus: "待推" }, data: { feishuStatus: "推送中" } });
        if (抢.count < 1) return;
        try {
          const [打后] = await 按收件人打通知(userId, [{ title: m.标题, body: m.正文 }]); // 汇总里不止一位客户，不带链接：纯教练一律打
          const 文 = { 标题: 通知文字打码(打后.title), 正文: 通知文字打码(打后.body), 链接: 完整链接(m.链接), uuid };
          await 发卡或文(c, 收, 文, await 发前拼卡(userId, 待, 文, true));
          await prisma.entNotice.updateMany({ where: { id: { in: 待 }, feishuStatus: "推送中" }, data: { feishuStatus: "已推", feishuError: `${汇总记号}（共 ${待.length} 条）`, feishuAt: new Date() } });
        } catch (e) {
          const 原因 = e instanceof 推送出错 ? e.message : `发消息失败：${e instanceof Error ? e.message : String(e)}`;
          await prisma.entNotice.updateMany({ where: { id: { in: 待 }, feishuStatus: "推送中" }, data: { feishuStatus: "失败", feishuError: 截(原因), feishuAt: new Date() } }).catch(() => {});
        }
      },
      过期: async () => {
        await 记("失败", 排太久话, 待).catch(() => {});
      },
    }]);
  } catch (e) {
    console.warn("[飞书推送] 汇总没推成：", e instanceof Error ? e.message : e);
  }
}

/* ───────────────────────── 卡住的行 ───────────────────────── */

/** 「待推 / 推送中」超过这么久还没落定 = 进程在推的中途重启了、或那一批读库出错整批没推 */
export { 推送卡住分钟 };
export const 推送卡住话 = "推送中断（服务重启或这一批出错），没推出去；不重试，站内通知照旧在";
let 上次收拾 = 0;

/**
 * 收拾卡住的推送（审核 11-18 通知 P2-3）：部署时 4 个进程都重启，正在推的那行永远停在「推送中」；批次读库出错整批留在「待推」，
 * 之后没有谁再推。口径 M-公海-33「飞书发失败不影响待办、不重试、不补发」：不重推，只把状态如实记成「失败」。
 * 挂在夜扫钟上（只有跑钟的那个进程），每 10 分钟最多扫一次。本轮的行 createdAt 不早于 tick 开始，原本就不会被收拾（E-496）。返回改了几行
 */
export async function 收拾卡住的推送(现在: Date = new Date(), 不限频 = false): Promise<number> {
  if (!不限频 && 现在.getTime() - 上次收拾 < 推送卡住分钟 * 60_000) {
    记夜扫没跑("飞书推送"); // 节流跳过不算成功：别把连败清零
    return 0;
  }
  const 前 = 上次收拾;
  上次收拾 = 现在.getTime();
  try {
    const r = await prisma.entNotice.updateMany({
      where: { feishuStatus: { in: ["待推", "推送中"] }, createdAt: { lt: new Date(现在.getTime() - 推送卡住分钟 * 60_000) } },
      data: { feishuStatus: "失败", feishuError: 推送卡住话, feishuAt: 现在 },
    });
    return r.count;
  } catch (e) {
    上次收拾 = 前; // 没收拾成：节流时刻退回去，下一分钟重试
    throw e;
  }
}

/**
 * 直接给某位飞书号发一条消息（入站回执用，不经通知表 / 发送队列）。
 * 没配飞书应用返回 false，不发请求；发送失败会抛，由调用方决定怎么记（回执只记日志）。
 */
export async function 发飞书消息给(openId: string, m: 飞书消息): Promise<boolean> {
  const c = await 入站凭据();
  if (!c || !有值(openId)) return false;
  await 发(c, openId.trim(), { ...m, 标题: 通知文字打码(m.标题), 正文: 通知文字打码(m.正文) });
  return true;
}
