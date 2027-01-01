/**
 * AI 余额低于多少时提醒（T-0925，只企业版，默认关）：断供之前先叫能管设置的系统管理员去充值。
 *
 * - 设置存 Setting「aiBalanceLow」：提醒线（积分，null = 关）和上次查的情况放同一行，改提醒线和钟上写结果靠比对旧值，谁也不盖谁
 * - 挂每分钟的钟（lib/project/nightly.ts），满 查间隔 才查；先占住这一次再发请求，多进程同时到点也只一个查
 * - 只认 可查主机 里的 GET /v1/balance（docs.b.ai 的 Balance API 页；api.bairouter.io 是同一账户的另一个域名，T-1036）：个人 Key 看 personal_balance，团队 Key 只有团队管理员的带 team_balance
 * - 域名不认识：不发请求（不把密钥给别家），每 查间隔 记一次出错，不悄悄不响
 * - 查不到、格式不对、没权限都是「不知道」：不当 0、不提醒、不清「已经低了」的记号；一次没查到就在设置项下写明，查到了就清
 * - 低于提醒线发一条，回到线上（含正好等于）才清，再低再发。通知键和「已断供」的分开
 * - 日志只记状态码，不记余额和密钥
 */
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma"; import { 记夜扫没跑, 记夜扫结果 } from "@/lib/telemetry/job-error";
import { invalidateSettingsCache } from "@/lib/settings";
import { getLlmConfig } from "@/lib/llm-config";
import { recordAudit } from "@/lib/audit";
import { 断供键, 能管设置的人 } from "@/lib/ai-balance";
import { AI页签名 } from "@/lib/ai-tab-name";

export const 余额提醒键 = "aiBalanceLow";
export const 查间隔 = 30 * 60_000;
const 查时限 = 10_000;

/** 户 = 上次查的是哪个账户（指纹）；低 = 这次低于提醒线的编号；失败起 = 从什么时候开始一直查不到 */
type 存档 = { 线: number | null; 户?: string; 上次查?: number; 低?: string; 失败起?: number };
export type 余额提醒现状 = { 线: number | null; 能查: boolean; 查不到: boolean };

function 认存档(value: string | undefined): 存档 {
  try {
    const j = JSON.parse(value ?? "null") as 存档 | null;
    if (j && typeof j === "object" && Number.isSafeInteger(j.线) && j.线! > 0) return j;
  } catch { /* 坏的当关 */ }
  return { 线: null };
}

/** 空 = 关；要正整数 */
export function 规整提醒线(v: unknown): number | null | "非法" {
  if (v === null || v === undefined || v === "") return null;
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : "非法";
}

/** 查得到余额的主机名，一字不差才算；密钥只发给它们 */
const 可查主机 = new Set(["b.ai", "api.b.ai", "api.bairouter.io"]);

/** 查余额地址；不认识的域名返回 null */
export function 查余额地址(baseUrl: string): string | null {
  try {
    const u = new URL(baseUrl);
    return u.protocol === "https:" && 可查主机.has(u.hostname) ? `${u.origin}/v1/balance` : null;
  } catch {
    return null;
  }
}

/** 从回包里取余额（积分，不换算）；没写 Key 种类的按个人的取；认不出 = null（不知道） */
export function 取余额(j: unknown): number | null {
  const r = j as { success?: unknown; data?: { api_key_type?: unknown; personal_balance?: unknown; team?: { team_balance?: unknown } | null } | null } | null;
  if (!r?.data || (r.success ?? true) !== true) return null;
  const 种 = r.data.api_key_type ?? "personal";
  const n = 种 === "personal" ? r.data.personal_balance : 种 === "team" ? r.data.team?.team_balance : null;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

async function 查余额(地址: string, apiKey: string): Promise<number | null> {
  try {
    const res = await fetch(地址, { headers: { authorization: `Bearer ${apiKey}` }, redirect: "error", signal: AbortSignal.timeout(查时限) });
    const n = res.ok ? 取余额(await res.json()) : null;
    if (n === null) console.warn(`[AI 余额] 没查到余额：${res.status}`);
    return n;
  } catch {
    console.warn("[AI 余额] 没查到余额：连不上、超时或回的不是 JSON");
    return null;
  }
}

/** 库里还是 旧值 才写；返回写上的值，被别人改了返回 null */
async function 比对写(旧值: string, 新: 存档): Promise<string | null> {
  const value = JSON.stringify(新);
  return (await prisma.setting.updateMany({ where: { key: 余额提醒键, value: 旧值 }, data: { value } })).count ? value : null;
}

/** 查一遍（到点才查；钟只在企业版起，nightly.ts 启动夜扫）。返回做了什么，给测试看 */
export async function 查余额提醒(now: number): Promise<"没开" | "没到点" | "没配 AI" | "域名不认识" | "不知道" | "够" | "低"> {
  const 行 = await prisma.setting.findUnique({ where: { key: 余额提醒键 } });
  const 旧 = 认存档(行?.value);
  if (!行 || 旧.线 === null) return "没开";
  const c = await getLlmConfig();
  if (!c) return "没配 AI";
  const 地址 = 查余额地址(c.baseUrl);
  const 户 = 断供键(c);
  // 换了账户：上个账户的「低了」「查不到」都不作数，马上查
  const 底: 存档 = 旧.户 === 户 ? 旧 : { 线: 旧.线, 户 };
  if (底.上次查 !== undefined && now - 底.上次查 < 查间隔) return "没到点";
  const 占: 存档 = { ...底, 上次查: now };
  const 占值 = await 比对写(行.value, 占);
  if (!占值) return "没到点";
  if (!地址) {
    console.warn("[AI 余额] 没查到余额：AI 地址的域名不认识，没发请求，余额低了提醒不了");
    return "域名不认识";
  }
  const 余额 = await 查余额(地址, c.apiKey);
  if (余额 === null) {
    await 比对写(占值, { ...占, 失败起: 占.失败起 ?? now });
    return "不知道";
  }
  const 低了 = 余额 < 旧.线;
  const 新: 存档 = { 线: 旧.线, 户, 上次查: now, ...(低了 ? { 低: 占.低 ?? randomUUID() } : {}) };
  // 查的这会儿有人改了提醒线：这次的结果不算，改的人那边已经清了 上次查，下一分钟按新的线再查
  if (!(await 比对写(占值, 新))) return "没到点";
  if (!低了) return "够";
  // 还低着就每次都补发（同一人同一键只落一行）：上次没发成的这次补上
  const { notify } = await import("./notify");
  await notify(await 能管设置的人(), {
    kind: "设置",
    title: "AI 账户余额低于提醒线，请尽快充值",
    body: `AI 账户余额已低于设置里填的提醒线，用完后首页 X³、AI 解析、客户背调等会停用。请给 AI 账户充值。提醒线在「设置 → ${AI页签名}」里改。`,
    link: "/settings?tab=ai",
    key: `ai-balance-low:${新.低}`,
  });
  return "低";
}

let 在查 = false;
/** 钟上调：不用等它，从不抛；上一次还没查完不叠 */
export async function 钟上余额提醒(now = Date.now()): Promise<void> {
  if (在查) return 记夜扫没跑("AI 余额提醒");
  在查 = true;
  try {
    const 果 = await 查余额提醒(now);
    if (果 === "不知道") 记夜扫结果("AI 余额提醒", { e: new Error("没查到余额") }, 0); // 每 30 分钟才查一次，连着 3 次查不到才告警
    else if (果 === "域名不认识") 记夜扫结果("AI 余额提醒", { e: Object.assign(new Error("域名不认识，没查余额"), { name: "AiBalanceHostUnknown" }) }, 0); // 记录里只留错误名，靠它认是哪种没查到
    else if (果 !== "够" && 果 !== "低") 记夜扫没跑("AI 余额提醒"); // 没开 / 没到点 / 没配 AI
  } catch (e) {
    console.warn("[AI 余额] 余额提醒出错，下一分钟再试：", e instanceof Error ? e.name : "未知"); 记夜扫结果("AI 余额提醒", { e }, 0);
  } finally {
    在查 = false;
  }
}

/** 给设置页看的。调用方负责权限 */
export async function 读余额提醒(): Promise<余额提醒现状> {
  const [行, c] = await Promise.all([prisma.setting.findUnique({ where: { key: 余额提醒键 } }), getLlmConfig()]);
  const 存 = 认存档(行?.value);
  const 能查 = !!c && 查余额地址(c.baseUrl) !== null;
  const 查不到 = 能查 && 存.线 !== null && 存.户 === 断供键(c!) && 存.失败起 !== undefined;
  return { 线: 存.线, 能查, 查不到 };
}

/** 改提醒线（null = 关），留痕。线变了就重新开始看：下一分钟马上查；还低着的不重复提醒。调用方负责权限 */
export async function 改提醒线(操作人: { id: string; name: string }, 线: number | null): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const 行 = await prisma.setting.findUnique({ where: { key: 余额提醒键 } });
    const 旧 = 认存档(行?.value);
    if (旧.线 === 线) return;
    const 新: 存档 = 线 === null ? { 线 } : { 线, 户: 旧.户, 低: 旧.低, 失败起: 旧.失败起 };
    const value = JSON.stringify(新);
    const 写上 = 行
      ? await 比对写(行.value, 新)
      : (await prisma.setting.upsert({ where: { key: 余额提醒键 }, create: { key: 余额提醒键, value }, update: {} })).value === value;
    if (!写上) continue;
    invalidateSettingsCache();
    const 话 = (n: number | null) => (n === null ? "不提醒" : `${n} 积分`);
    await recordAudit({ user: 操作人, action: "update", entity: "Setting", entityId: 余额提醒键, summary: `把 AI 余额提醒线从 ${话(旧.线)} 改为 ${话(线)}`, detail: { 旧值: 旧.线, 新值: 线 } });
    return;
  }
  throw new Error("提醒线一直被别处改");
}
