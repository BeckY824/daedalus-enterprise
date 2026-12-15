/**
 * 飞书入站认人（12-15，配了乙「收消息机器人」时用）。
 *
 * 问题：乙收到的事件里，发送人的 open_id 是「乙应用下」的，而 User.feishuOpenId 记的是「甲应用下」的（登录、通讯录同步写的），两边对不上。
 * 做法：事件 / 卡片回调都带 union_id。官方文档（通讯录「获取单个用户信息」、用户 ID 说明）：union_id 标识用户在「某个应用开发商」下的身份，
 * 同一用户在同一开发商下的不同应用里 union_id 相同；因此甲、乙必须是同一企业（同一开发商）下的两个自建应用，这一句才成立
 * （不同企业 / 不同开发商的应用 union_id 不同，查不到人——这种情况下会走「查不到」，不会认错人）。
 * 用甲的令牌调 GET /open-apis/contact/v3/users/{union_id}?user_id_type=union_id，返回体里有这人在甲应用下的 open_id，再去对 User.feishuOpenId。
 * 所需权限（任开一项并发版）：获取通讯录基本信息 contact:contact.base:readonly（或 contact:contact:access_as_app / contact:contact:readonly / contact:contact:readonly_as_app）；
 * 另要在「通讯录权限范围」里包含这位员工，否则 41050 / 40004。
 *
 * 规矩：权限不足 / 查不到 / 网络错 = 不认、不写，原因分「没绑定」与「暂时查不到」；不猜、不按姓名认。
 * 查到的 union_id → 甲 open_id 短时缓存（TTL 10 分钟，时钟由依赖注入）；缓存的只是飞书那边的对应关系，
 * 每次认人仍然去库里核「这个甲 open_id 绑着谁、账号是不是在用」，所以员工解绑 / 停用后立刻不认。没配乙时完全不走飞书，只按库里的 open_id 认（行为同以前）。
 */
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/auth";
import { 读机器人配置 } from "./feishu-bot";
import { 推送凭据, 飞书租户令牌 } from "./feishu-push";

/** 库里按（甲）open_id 找在用的成员；没绑 / 停用 = null */
export async function 读成员(openId: string): Promise<SessionUser | null> {
  if (!openId.trim()) return null;
  const u = await prisma.user.findFirst({ where: { feishuOpenId: openId.trim(), active: true } });
  return u ? { id: u.id, name: u.name, email: u.email, role: u.role, title: u.title, avatar: u.avatar } : null;
}

export type 查结果 = { ok: true; openId: string } | { ok: false; 原因: "没找到" | "没权限" | "出错" };
export type 认人依赖 = { 查?: (unionId: string) => Promise<查结果>; 现在?: () => number };
export type 认人结果 = { ok: true; 我: SessionUser } | { ok: false; 原因: "没绑定" | "暂时查不到"; 细: "没绑定" | "没带身份" | "没权限" | "出错" };

const 缓存毫秒 = 10 * 60_000;
const 缓存 = new Map<string, { openId: string; 到期: number }>();
export function 清认人缓存() {
  缓存.clear();
}

const 权限码 = new Set([99991672, 99991679, 41050, 40004]);
const 令牌失效码 = new Set([99991661, 99991663, 99991668]);

/** 真查：甲的令牌 + 通讯录 union_id → open_id。不抛，失败给原因（值不进日志） */
export async function 真查(unionId: string, 已重试 = false): Promise<查结果> {
  try {
    const c = await 推送凭据();
    if (!c) return { ok: false, 原因: "出错" };
    const 令牌 = await 飞书租户令牌(c, 已重试);
    const r = await fetch(`${c.基址}/open-apis/contact/v3/users/${encodeURIComponent(unionId)}?user_id_type=union_id`, {
      headers: { Authorization: `Bearer ${令牌}` },
      signal: AbortSignal.timeout(10_000),
    });
    const j = (await r.json().catch(() => null)) as { code?: number; data?: { user?: { open_id?: unknown } } } | null;
    if (j?.code === 0) {
      const o = j.data?.user?.open_id;
      return typeof o === "string" && o.trim() ? { ok: true, openId: o.trim() } : { ok: false, 原因: "没找到" };
    }
    if (!已重试 && typeof j?.code === "number" && 令牌失效码.has(j.code)) return 真查(unionId, true);
    if (typeof j?.code === "number" && 权限码.has(j.code)) return { ok: false, 原因: "没权限" };
    if (r.status === 403) return { ok: false, 原因: "没权限" };
    if (j?.code === 41012) return { ok: false, 原因: "没找到" };
    console.warn(`[feishu-identity] 查通讯录没成功 HTTP ${r.status} code ${j?.code ?? "?"}`);
    return { ok: false, 原因: "出错" };
  } catch (e) {
    console.warn(`[feishu-identity] 查通讯录出错 ${e instanceof Error ? e.name : ""}`);
    return { ok: false, 原因: "出错" };
  }
}

const 对象 = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const 文 = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** 从入站行 rawContent（落库的事件原文，去敏只去 token，union_id 还在）或卡片回调事件里取 union_id */
export function 取UnionId(原文: string | Record<string, unknown> | null | undefined): string | null {
  let j: unknown = 原文;
  if (typeof 原文 === "string") {
    try { j = JSON.parse(原文); } catch { return null; }
  }
  if (!对象(j)) return null;
  const ev = 对象(j.event) ? j.event : {};
  const sid = 对象(ev.sender) && 对象(ev.sender.sender_id) ? ev.sender.sender_id : {};
  const op = 对象(ev.operator) ? ev.operator : {};
  return 文(sid.union_id) ?? 文(op.union_id) ?? 文(对象字段(op, "operator_id", "union_id"));
}
function 对象字段(o: Record<string, unknown>, a: string, b: string): unknown {
  const x = o[a];
  return 对象(x) ? x[b] : undefined;
}

/** union_id → 甲 open_id（缓存 + 真查），失败带原因 */
async function 查甲号(unionId: string, 依赖: 认人依赖): Promise<查结果> {
  const 现在 = (依赖.现在 ?? Date.now)();
  const 有 = 缓存.get(unionId);
  if (有 && 有.到期 > 现在) return { ok: true, openId: 有.openId };
  const r = await (依赖.查 ?? 真查)(unionId);
  if (r.ok) 缓存.set(unionId, { openId: r.openId, 到期: 现在 + 缓存毫秒 });
  else 缓存.delete(unionId);
  return r;
}

/**
 * 认发送人。没配乙：按库里 open_id 直接认（同以前，没绑 = 没绑定）。配了乙：open_id 是乙的、不能直接对，改用 union_id 查甲 open_id 再对库。
 */
export async function 认发送人(p: { openId: string; unionId: string | null }, 依赖: 认人依赖 = {}): Promise<认人结果> {
  if (读机器人配置().状态 === "没配") {
    const 我 = await 读成员(p.openId);
    return 我 ? { ok: true, 我 } : { ok: false, 原因: "没绑定", 细: "没绑定" };
  }
  if (!p.unionId) return { ok: false, 原因: "暂时查不到", 细: "没带身份" };
  const r = await 查甲号(p.unionId, 依赖);
  if (!r.ok) {
    if (r.原因 === "没找到") return { ok: false, 原因: "没绑定", 细: "没绑定" };
    return { ok: false, 原因: "暂时查不到", 细: r.原因 === "没权限" ? "没权限" : "出错" };
  }
  const 我 = await 读成员(r.openId); // 每次仍核库：绑着谁、账号还在不在用
  return 我 ? { ok: true, 我 } : { ok: false, 原因: "没绑定", 细: "没绑定" };
}

/**
 * 「哪些乙 open_id（行上的 senderExternalId）是这位员工」：没配乙 = 本人库里的 feishuOpenId（同以前）；
 * 配了乙 = 把库里出现过的发送号逐个按 union_id 认人，认出来是本人的才算。认不出（查不到）的一律不算本人的。
 */
export async function 我的发送号们(meId: string, 依赖: 认人依赖 = {}): Promise<string[]> {
  if (读机器人配置().状态 === "没配") {
    const 我 = await prisma.user.findUnique({ where: { id: meId }, select: { feishuOpenId: true } });
    const 号 = 我?.feishuOpenId?.trim();
    return 号 ? [号] : [];
  }
  const 组 = await prisma.inboundCommunicationIngest.groupBy({ by: ["senderExternalId"], where: { channel: "feishu", senderExternalId: { not: "" } } });
  const 出: string[] = [];
  for (const g of 组.slice(0, 200)) {
    const 号 = g.senderExternalId;
    if (!号) continue;
    const 行 = await prisma.inboundCommunicationIngest.findFirst({ where: { channel: "feishu", senderExternalId: 号 }, orderBy: { receivedAt: "desc" }, select: { rawContent: true } });
    const r = await 认发送人({ openId: 号, unionId: 取UnionId(行?.rawContent) }, 依赖);
    if (r.ok && r.我.id === meId) 出.push(号);
  }
  return 出;
}

/** 行上的发送号 → 成员姓名（列表「发送人」列用）；认不出 = undefined */
export async function 发送人姓名(号: string, 原文: string, 依赖: 认人依赖 = {}): Promise<string | undefined> {
  if (读机器人配置().状态 === "没配") {
    return (await prisma.user.findFirst({ where: { feishuOpenId: 号 }, select: { name: true } }))?.name;
  }
  const r = await 认发送人({ openId: 号, unionId: 取UnionId(原文) }, 依赖);
  return r.ok ? r.我.name : undefined;
}
