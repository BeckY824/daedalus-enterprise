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
 *
 * 页面和页上动作不外呼飞书（12-15 审后修）：入站认出发送人那一刻，把系统成员 id 记在这一行 draftJson 的固定键「成员id」里
 * （不加表不加列）；配了乙时，列表 / 能看这条 / 忽略 / 挑客户写入 / 发送人姓名列都只按这个成员 id 判，卡片点击也先按行上成员 id 查库。
 * 没记上的行（没绑定 / 暂时查不到）只有管理员看得到。真查有总时限（入站 10 秒、卡片同步段 2 秒），超时当「暂时查不到」。
 */
import { 读人员 } from "@/lib/pack-read";
import { 是岗位账号 } from "@/lib/enterprise/finance-people";
import { 包库 } from "@/lib/pack-db";
import type { SessionUser } from "@/lib/auth";
import { 读机器人配置 } from "@/packs/feishu/lib/feishu-bot";
import { 推送凭据, 飞书租户令牌, 放弃在拿令牌 } from "@/packs/feishu/lib/feishu-push";

const prisma = 包库("飞书");

/** 库里按（甲）open_id 找在用的成员；没绑 / 停用 = null */
export async function 读成员(openId: string): Promise<SessionUser | null> {
  if (!openId.trim()) return null;
  const u = await 读人员("飞书").user.findFirst({ where: { feishuOpenId: openId.trim(), active: true } });
  // 岗位账号（T-1056）在飞书里也不认：不能转消息写跟进、点卡片
  return u && !(await 是岗位账号(u.id)) ? { id: u.id, name: u.name, email: u.email, role: u.role, title: u.title, avatar: u.avatar } : null;
}

export type 查结果 = { ok: true; openId: string } | { ok: false; 原因: "没找到" | "没权限" | "出错" };
export type 认人依赖 = { 重试等待?: (毫秒: number) => Promise<void>; 查?: (unionId: string, 总限毫秒: number) => Promise<查结果>; 现在?: () => number; 总限毫秒?: number };
/** 真查「取甲令牌 + 查通讯录」的总时限：入站 10 秒；卡片点击同步段传 2 秒 */
export const 入站认人总限毫秒 = 10_000;
export const 卡片认人总限毫秒 = 2_000;
export type 认人结果 = { ok: true; 我: SessionUser; 甲号: string } | { ok: false; 原因: "没绑定" | "暂时查不到"; 细: "没绑定" | "没带身份" | "没权限" | "出错" };

const 缓存毫秒 = 10 * 60_000;
const 缓存 = new Map<string, { openId: string; 到期: number }>();
export function 清认人缓存() {
  缓存.clear();
}

const 权限码 = new Set([99991672, 99991679, 41050, 40004]);
/** 飞书频控错误码（可能以 HTTP 400 返回） */
const 频控码 = 99991400;
const 令牌失效码 = new Set([99991661, 99991663, 99991668]);

const 限时 = async <T,>(p: Promise<T>, 毫秒: number, 超时值: T, 超时后?: () => void): Promise<T> => {
  let 钟: ReturnType<typeof setTimeout> | undefined;
  const 到 = new Promise<T>((ok) => {
    钟 = setTimeout(() => {
      超时后?.();
      ok(超时值);
    }, 毫秒);
  });
  try {
    return await Promise.race([p, 到]);
  } finally {
    clearTimeout(钟);
  }
};
const 出错: 查结果 = { ok: false, 原因: "出错" };

type 一次结果 = { r: 查结果; 重试?: { 换新: boolean; 限流?: boolean } };
/** 限流重试前在总限内等的毫秒数 */
export const 限流重试等待毫秒 = 300;
async function 查一次(c: NonNullable<Awaited<ReturnType<typeof 推送凭据>>>, unionId: string, 换新: boolean, 信号: AbortSignal): Promise<一次结果> {
  try {
    const 令牌 = await 飞书租户令牌(c, 换新);
    const r = await fetch(`${c.基址}/open-apis/contact/v3/users/${encodeURIComponent(unionId)}?user_id_type=union_id`, {
      headers: { Authorization: `Bearer ${令牌}` },
      signal: 信号,
    });
    const j = (await r.json().catch(() => null)) as { code?: number; data?: { user?: { open_id?: unknown } } } | null;
    if (j?.code === 0) {
      const o = j.data?.user?.open_id;
      return { r: typeof o === "string" && o.trim() ? { ok: true, openId: o.trim() } : { ok: false, 原因: "没找到" } };
    }
    const 限流 = r.status === 429 || (r.status === 400 && j?.code === 频控码);
    if (!换新 && typeof j?.code === "number" && 令牌失效码.has(j.code)) return { r: 出错, 重试: { 换新: true } };
    if (typeof j?.code === "number" && 权限码.has(j.code)) {
      console.warn("[feishu-identity] 通讯录没权限：请给甲应用开通通讯录读取权限，并把员工放进通讯录权限范围");
      return { r: { ok: false, 原因: "没权限" } };
    }
    if (r.status === 403) {
      console.warn("[feishu-identity] 通讯录没权限（HTTP 403）");
      return { r: { ok: false, 原因: "没权限" } };
    }
    if (j?.code === 41012) {
      console.warn("[feishu-identity] 通讯录里查不到这位用户（可能不在通讯录权限范围内）");
      return { r: { ok: false, 原因: "没找到" } };
    }
    console.warn(`[feishu-identity] 查通讯录没成功 HTTP ${r.status} code ${j?.code ?? "?"}`);
    return { r: 出错, ...(r.status >= 500 || 限流 ? { 重试: { 换新, ...(限流 ? { 限流: true } : {}) } } : {}) };
  } catch (e) {
    if (信号.aborted) return { r: 出错 };
    console.warn(`[feishu-identity] 查通讯录出错 ${e instanceof Error ? e.name : ""}`);
    return { r: 出错, 重试: { 换新 } }; // 网络错：重试一次
  }
}

/**
 * 真查：甲的令牌 + 通讯录 union_id → open_id。不抛，失败给原因（值不进日志）。
 * 总时限（含取令牌）到了就当「出错」（= 暂时查不到）；网络错 / 5xx / 429 / 令牌失效各在总限内重试一次。
 */
export async function 真查(unionId: string, 总限毫秒: number = 入站认人总限毫秒, 等待: (毫秒: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms))): Promise<查结果> {
  const ac = new AbortController();
  let 凭: Awaited<ReturnType<typeof 推送凭据>> = null;
  const 跑 = async (): Promise<查结果> => {
    凭 = await 推送凭据();
    if (!凭) {
      console.warn("[feishu-identity] 甲应用凭据没配，没法查通讯录");
      return 出错;
    }
    let 换新 = false;
    let 末: 查结果 = 出错;
    for (let 次 = 0; 次 < 2; 次++) {
      const x = await 查一次(凭, unionId, 换新, ac.signal);
      末 = x.r;
      if (!x.重试 || ac.signal.aborted) return 末;
      换新 = x.重试.换新;
      if (x.重试.限流) await 等待(限流重试等待毫秒); // 限流：稍等再试（等待也在总限内）
    }
    return 末;
  };
  return 限时(跑(), 总限毫秒, 出错, () => {
    ac.abort();
    if (凭) 放弃在拿令牌(凭); // 挂住的取令牌不能挡住队列里下一条
    console.warn("[feishu-identity] 查通讯录超时，当作暂时查不到");
  });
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
  const 总限 = 依赖.总限毫秒 ?? 入站认人总限毫秒;
  // 默认的 真查 自带总限（含取令牌，超时顺带丢掉挂住的令牌请求）；注入的替身另包一层，同样不许无限等
  const r = 依赖.查 ? await 限时(依赖.查(unionId, 总限).catch((): 查结果 => 出错), 总限, 出错) : await 真查(unionId, 总限, 依赖.重试等待).catch((): 查结果 => 出错);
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
    return 我 ? { ok: true, 我, 甲号: p.openId.trim() } : { ok: false, 原因: "没绑定", 细: "没绑定" };
  }
  if (!p.unionId) return { ok: false, 原因: "暂时查不到", 细: "没带身份" };
  const r = await 查甲号(p.unionId, 依赖);
  if (!r.ok) {
    if (r.原因 === "没找到") return { ok: false, 原因: "没绑定", 细: "没绑定" };
    return { ok: false, 原因: "暂时查不到", 细: r.原因 === "没权限" ? "没权限" : "出错" };
  }
  const 我 = await 读成员(r.openId); // 每次仍核库：绑着谁、账号还在不在用
  return 我 ? { ok: true, 我, 甲号: r.openId } : { ok: false, 原因: "没绑定", 细: "没绑定" };
}

/** 没配乙时「本人的发送号们」= 本人库里的 feishuOpenId（同以前）。配了乙不用它：行上记了成员id，列表 / 动作按成员id判，不再遍历、不外呼飞书 */
export async function 我的发送号们(meId: string): Promise<string[]> {
  const 我 = await 读人员("飞书").user.findUnique({ where: { id: meId }, select: { feishuOpenId: true } });
  const 号 = 我?.feishuOpenId?.trim();
  return 号 ? [号] : [];
}

/* ───────────────────────── 行上的成员 id（draftJson 固定键） ───────────────────────── */

/** draftJson 里记发送人系统成员 id 的固定键 */
export const 成员键 = "成员id";

function 解对象(s: string | null | undefined): Record<string, unknown> {
  try {
    const j = s ? (JSON.parse(s) as unknown) : null;
    return 对象(j) ? j : {};
  } catch {
    return {};
  }
}
/** 读行上记的成员 id（精确读 JSON 顶层键；没有 / 坏 JSON = null） */
export function 读行成员id(draftJson: string | null | undefined): string | null {
  return 文(解对象(draftJson)[成员键]);
}
/** draftJson 里记「当时按哪个甲 open_id 认的」的固定键：解绑、误绑改正后，行上的甲号与成员当前绑定对不上就不再认这一行 */
export const 甲号键 = "成员甲号";
/** 读行上记的甲号（没有 / 坏 JSON = null） */
export function 读行甲号(draftJson: string | null | undefined): string | null {
  return 文(解对象(draftJson)[甲号键]);
}
/** 把成员 id 和甲号并进 draftJson（保留原有键；成员id 为空就原样） */
export function 盖成员id(draftJson: string | null | undefined, 成员id: string | null, 甲号: string | null = null): string {
  const 旧 = 解对象(draftJson);
  return JSON.stringify(成员id ? { ...旧, [成员键]: 成员id, ...(甲号 ? { [甲号键]: 甲号 } : {}) } : 旧);
}
/** 配了乙时按行上 draftJson 精确匹配的预筛片段（只当预筛，命中后必须再用 读行成员id / 读行甲号 精确比） */
export const 成员id预筛 = (成员id: string): string => `"${成员键}":${JSON.stringify(成员id)}`;
export const 甲号预筛 = (甲号: string): string => `"${甲号键}":${JSON.stringify(甲号)}`;

/** 认出发送人时记到这一行（入站处理里调；行此时没有别的 draftJson 也行） */
export async function 记成员id(入站id: string, 成员id: string, 甲号: string | null = null): Promise<void> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
  if (!行) return;
  await prisma.inboundCommunicationIngest.update({ where: { id: 入站id }, data: { draftJson: 盖成员id(行.draftJson, 成员id, 甲号) } });
}

/** 按行上成员 id 查库：在职、且当前绑定等于行上甲号才给（不等飞书）；解绑 / 停用 / 改绑 / 行上没记甲号 = null */
export async function 按成员id读(成员id: string, 甲号: string | null): Promise<SessionUser | null> {
  if (!甲号) return null;
  const u = await 读人员("飞书").user.findFirst({ where: { id: 成员id, active: true, feishuOpenId: 甲号 } });
  if (!u || (await 是岗位账号(u.id))) return null;
  return { id: u.id, name: u.name, email: u.email, role: u.role, title: u.title, avatar: u.avatar };
}
