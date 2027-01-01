/**
 * 企业版 · 飞书 / 钉钉通讯录 → 组织架构（2026-10-26）：部门、成员、直属上级、业务角色，单向，每小时一次。
 *
 * 一次同步 = 适配器把整本通讯录拉完（拉的过程中出错 = 一行不写）→ 在内存里排好要怎么改 → 一个事务写进去（连同这次的状态），
 * 中途出错整个回滚，下次再从头来。只读通讯录，不往飞书 / 钉钉写任何东西。
 *
 * 规矩：
 * - 部门：按上游的树建 / 改名 / 挪；超过 3 层的并到第 3 层那个祖先里，进报告。上游删了的部门：空了才删，还有人就留着、进报告。
 *   第一次同步时，同一级同名的现有部门直接认领，不重复建。
 * - 人：先按上次认过的对照，再按邮箱（不分大小写）认现有账号；都认不出就建一个账号（普通销售、不能登录，要在用户管理里设密码）。
 *   飞书另有两条（11-03）：最先按已绑的 open_id 认，最后按唯一在用的同名账号认；认到的人把 open_id 写进 User.feishuOpenId，
 *   只补空——已绑别的、这个 open_id 在别人身上，都不动、进报告。不改负责人、不停用任何人。
 *   上游离职的只进报告，不在这里停用（停用走离职交接，客户要交给谁得有人定）。
 * - 直属上级：上游给了就用；会绕成环的不设，进报告。上游没给就不动这边的。
 * - 业务角色：角色对照（职务 → 业务角色）> 部门负责人 = 销售管理 > 销售。这边手动改过的（和上次同步给的不一样）不覆盖；
 *   总管理 / 管理员和老板（账号管理员）的角色从来不动——那两级只有老板能给。
 *
 * 凭据和导入同一份：Setting `entConn.<来源>`，没存就看环境变量（ENT_FEISHU_APP_ID / ENT_FEISHU_APP_SECRET，
 * ENT_DINGTALK_APP_KEY / ENT_DINGTALK_APP_SECRET）。状态和对照表存 Setting `entOrgSync.<来源>`。
 * 企业版开关关着时什么都不做。
 */
import { 记新成员待提示 } from "./receive-self";
import { prisma } from "@/lib/prisma";
import { encryptSecret, getSetting, invalidateSettingsCache, maskSecret } from "@/lib/settings";
import { 合着存设置 } from "@/lib/settings-merge-save";
import { recordAudit, type Actor } from "@/lib/audit";
import { 有规矩 } from "@/lib/house-rules";
import { 占锁 } from "@/lib/proc-lock";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 换上级补划转通知 } from "@/lib/enterprise/superior-change-notice";
import { 丢掉的兜底键 } from "@/lib/enterprise/assign-line";
import { 提醒关键部门名变动, type 关键名变动 } from "@/lib/enterprise/org-sync-dept-warn";
import { 建组织, 上级设置问题, 拆角色, 合角色 } from "@/lib/enterprise/org-core";
import { 是业务角色, 部门最多层数, type 业务角色 } from "@/lib/role-policy";
import { 连接键, 当前联网, 读连接配置 } from "@/lib/enterprise-import/adapter";
import { 飞书适配器 } from "@/lib/enterprise-import/feishu";
import { 钉钉适配器 } from "@/lib/enterprise-import/dingtalk";
import { 真联网 } from "@/lib/enterprise-import/net";
import type { 通讯录, 通讯录部门 } from "@/lib/enterprise-import/types";

export type 通讯录来源 = "feishu" | "dingtalk";
export const 通讯录来源们: 通讯录来源[] = ["feishu", "dingtalk"];
export const 通讯录来源名: Record<通讯录来源, string> = { feishu: "飞书", dingtalk: "钉钉" };
export type 通讯录结果类别 = "成功" | "没变化" | "没接" | "出错" | "跳过";

export type 通讯录设置 = {
  开: boolean;
  /** 开同步的人：定时同步写操作日志时记在他名下 */
  开的人Id: string | null;
  上次: { 时间: string; 结果: 通讯录结果类别; 话: string; 报告?: string[] } | null;
  /** 上游职务 → 业务角色（客户自定义的职务名在这里对到默认权限表的角色上） */
  角色对照: Record<string, 业务角色>;
  /** 上次见过的职务（设置页列出来给人对照） */
  职务们: string[];
  /** 上游部门 ID → EntDept.id */
  部门对照: Record<string, string>;
  /** 上游人 ID → User.id */
  人对照: Record<string, string>;
  /** 上次同步给每个人的业务角色：这边的和它不一样 = 有人手动改过，不覆盖 */
  给过: Record<string, string>;
  /** 上次同步写到每个人账号上的职位（User.title）：这边的和它一样才跟上游改，不一样 = 本人或管理员在 CRM 里改过，不覆盖（E-375：调岗后上游职务变了，「财务的」靠职位认，不跟着改就还算财务）。老设置没有这一项，读出来按空的算 */
  职位给过?: Record<string, string>;
  /** 多久同步一次：默认每小时，可改半小时 */
  间隔分钟?: 通讯录间隔;
};

export type 通讯录间隔 = 60 | 30;
const 默认: 通讯录设置 = { 开: false, 开的人Id: null, 上次: null, 角色对照: {}, 职务们: [], 部门对照: {}, 人对照: {}, 给过: {}, 职位给过: {}, 间隔分钟: 60 };
export const 通讯录键 = (源: 通讯录来源) => `entOrgSync.${源}`;
/** 每小时一次：离上次满 55 分钟（钟每 5 分钟走一下）；选了半小时的满 25 分钟 */
export const 通讯录间隔毫秒 = 55 * 60_000;
const 间隔毫秒 = (s: Pick<通讯录设置, "间隔分钟">) => (s.间隔分钟 === 30 ? 25 * 60_000 : 通讯录间隔毫秒);
/** 业务角色可多选（10-27），存逗号串；比较前先规整，顺序不同不算改过 */
const 规整角色 = (x: string | null | undefined) => 拆角色(x).join(",");
/** 通讯录只管销售这一摊：换掉销售 / 销售管理，兼着的其它角色留着 */
const 换销售角色 = (现: string | undefined, 新: "sales" | "sales_mgr") => 合角色([...拆角色(现).filter((r) => r !== "sales" && r !== "sales_mgr"), 新]);
/** 职务对照能自动给的角色：总管理、管理员、销售教练（看全部的）只能在设置里手动给 */
export const 对照能给的角色 = (r: unknown): r is 业务角色 => 是业务角色(r) && r !== "director" && r !== "admin" && r !== "coach";
/** 同步建的账号的密码占位：不是 bcrypt 串，登录永远对不上，要管理员在用户管理里设密码 */
const 不能登录 = "!通讯录同步建的账号-请在用户管理里设密码";

export async function 读通讯录设置(源: 通讯录来源): Promise<通讯录设置> {
  return { ...默认, ...((await getSetting<Partial<通讯录设置>>(通讯录键(源))) ?? {}) };
}

async function 存设置(源: 通讯录来源, s: 通讯录设置, db: Pick<typeof prisma, "setting"> = prisma) {
  const value = JSON.stringify(s);
  await db.setting.upsert({ where: { key: 通讯录键(源) }, update: { value }, create: { key: 通讯录键(源), value } });
}

async function 改设置(源: 通讯录来源, 改: Partial<通讯录设置>): Promise<通讯录设置> {
  const s = { ...(await 读通讯录设置(源)), ...改 };
  await 存设置(源, s);
  invalidateSettingsCache();
  return s;
}

/** 开 / 关；开的时候记下是谁开的 */
export async function 开关通讯录同步(源: 通讯录来源, 开: boolean, 用户: Actor): Promise<通讯录设置> {
  const s = await 改设置(源, 开 ? { 开, 开的人Id: 用户.id } : { 开 });
  await recordAudit({ user: 用户, action: "update", entity: "EntOrgSync", entityId: 源, summary: `${开 ? "打开" : "关掉"}${通讯录来源名[源]}通讯录同步` });
  return s;
}

/** 改同步间隔（每小时 / 每半小时） */
export async function 存通讯录间隔(源: 通讯录来源, 分钟: number, 用户: Actor): Promise<通讯录设置> {
  const 间隔分钟: 通讯录间隔 = 分钟 === 30 ? 30 : 60;
  const s = await 改设置(源, { 间隔分钟 });
  await recordAudit({ user: 用户, action: "update", entity: "EntOrgSync", entityId: 源, summary: `${通讯录来源名[源]}通讯录改成${间隔分钟 === 30 ? "每半小时" : "每小时"}同步一次` });
  return s;
}

/** 存角色对照：职务名去空格，只留能给的角色。没存上回那句话（同一个职务刚被别人改过，T-1594） */
export async function 存角色对照(源: 通讯录来源, 对照: Record<string, string>, 用户: Actor, 看到的?: Record<string, string>): Promise<string | null> {
  const 规整 = (x: Record<string, string>) => Object.fromEntries(Object.entries(x).flatMap(([k, v]) => (k.trim() && 对照能给的角色(v) ? [[k.trim(), v]] : []))) as Record<string, 业务角色>;
  const r = await 合着存设置<通讯录设置>(通讯录键(源), { ...默认, 角色对照: 规整(对照) }, 看到的 && { ...默认, 角色对照: 规整(看到的) }, {
    读: (x) => ({ ...默认, ...((x as Partial<通讯录设置> | null) ?? {}) }),
    摊: (s) => ({ ...s.角色对照 }), 收: (合, 最新) => ({ ...最新, 角色对照: 合 as Record<string, 业务角色> }), 叫: ([职务]) => 职务,
  });
  if ("error" in r) return r.error;
  await recordAudit({ user: 用户, action: "update", entity: "EntOrgSync", entityId: 源, summary: `改${通讯录来源名[源]}职务对照`, detail: r.新.角色对照 });
  return null;
}

/* ───────────────────────── 凭据 ───────────────────────── */

const 有值 = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** 每个来源设置页要填的凭据；密 = 只写不回显 */
export const 凭据字段: Record<通讯录来源, { 键: string; 名: string; 密?: boolean; env: string }[]> = {
  feishu: [
    { 键: "appId", 名: "App ID", env: "ENT_FEISHU_APP_ID" },
    { 键: "appSecret", 名: "App Secret", 密: true, env: "ENT_FEISHU_APP_SECRET" },
  ],
  dingtalk: [
    { 键: "appKey", 名: "AppKey", env: "ENT_DINGTALK_APP_KEY" },
    { 键: "appSecret", 名: "AppSecret", 密: true, env: "ENT_DINGTALK_APP_SECRET" },
    { 键: "操作人UserId", 名: "操作人 userId", env: "ENT_DINGTALK_OPERATOR" },
  ],
};

export type 凭据概况 = {
  /** 明文字段原样给，密的只给掩码（****尾 4 位）；来自环境变量的标 env */
  字段: { 键: string; 名: string; 密: boolean; 值: string; 已填: boolean; 来自环境变量: boolean }[];
  齐了: boolean;
};

export async function 读凭据概况(源: 通讯录来源): Promise<凭据概况> {
  const c = (await 读连接配置(源)) ?? {};
  const 字段 = 凭据字段[源].map((f) => {
    const 库里 = 有值(c[f.键]) ? (c[f.键] as string) : null;
    const 环境 = 库里 ? null : 有值(process.env[f.env]) ? process.env[f.env]! : null;
    const v = 库里 ?? 环境;
    return { 键: f.键, 名: f.名, 密: !!f.密, 值: !v ? "" : f.密 ? maskSecret(v) : v, 已填: !!v, 来自环境变量: !库里 && !!环境 };
  });
  // 钉钉的操作人可以不填（只有部分接口要），齐不齐只看 key + secret
  const 齐了 = 字段.filter((f) => f.键 !== "操作人UserId").every((f) => f.已填);
  return { 字段, 齐了 };
}

/** 存凭据：密的字段空着 = 不改，存的是密文（库里看不到明文）；和导入共用同一份连接配置，别的键（表们、基址）原样留着 */
export async function 存通讯录凭据(源: 通讯录来源, 填: Record<string, string>, 用户: Actor): Promise<凭据概况> {
  const 原 = (await getSetting<Record<string, unknown>>(连接键(源))) ?? {};
  const 原明 = (await 读连接配置(源)) ?? {};
  const 新 = { ...原 };
  const 改了: string[] = [];
  for (const f of 凭据字段[源]) {
    const v = typeof 填[f.键] === "string" ? 填[f.键].trim() : undefined;
    if (v === undefined || (f.密 && v === "")) continue;
    if (v === (原明[f.键] ?? "")) continue;
    if (v === "") delete 新[f.键];
    else 新[f.键] = f.密 ? encryptSecret(v) : v;
    改了.push(f.名);
  }
  const value = JSON.stringify(新);
  await prisma.setting.upsert({ where: { key: 连接键(源) }, update: { value }, create: { key: 连接键(源), value } });
  invalidateSettingsCache();
  // 留痕只写改了哪几项，不写值
  if (改了.length) await recordAudit({ user: 用户, action: "update", entity: "EntConn", entityId: 源, summary: `改${通讯录来源名[源]}连接凭据：${改了.join("、")}` });
  return 读凭据概况(源);
}

/** 按凭据建适配器；没配返回 null */
async function 建适配器(源: 通讯录来源): Promise<{ 拉通讯录(): Promise<通讯录> } | null> {
  const c = (await 读连接配置(源)) ?? {};
  const 网 = 当前联网();
  if (源 === "feishu") {
    const appId = 有值(c.appId) ? c.appId : process.env.ENT_FEISHU_APP_ID;
    const appSecret = 有值(c.appSecret) ? c.appSecret : process.env.ENT_FEISHU_APP_SECRET;
    if (!有值(appId) || !有值(appSecret)) return null;
    return new 飞书适配器({ appId, appSecret, 表们: [], 基址: 有值(c.基址) ? c.基址 : undefined }, 网);
  }
  const appKey = 有值(c.appKey) ? c.appKey : process.env.ENT_DINGTALK_APP_KEY;
  const appSecret = 有值(c.appSecret) ? c.appSecret : process.env.ENT_DINGTALK_APP_SECRET;
  if (!有值(appKey) || !有值(appSecret)) return null;
  const 操作人UserId = 有值(c.操作人UserId) ? c.操作人UserId : (process.env.ENT_DINGTALK_OPERATOR ?? "");
  return new 钉钉适配器(
    { appKey, appSecret, 操作人UserId, 基址: 有值(c.基址) ? c.基址 : undefined, 老基址: 有值(c.老基址) ? c.老基址 : undefined },
    网,
    网 === 真联网 ? undefined : 0,
  );
}

/* ───────────────────────── 排计划（纯内存） ───────────────────────── */

type 现有 = {
  部门: { id: string; name: string; parentId: string | null; sort: number }[];
  成员: { userId: string; deptId: string | null; bizRole: string; managerId: string | null; line: string | null; dottedManagerId: string | null }[];
  用户: { id: string; email: string; name: string; role: string; active: boolean; feishuOpenId: string | null; password: string; title: string | null }[];
};

type 人计划 = {
  外部ID: string;
  userId: string | null;
  新建?: { email: string; name: string; title: string };
  /** 上游职务（去首尾空格，空 = 上游没填） */
  职务: string;
  deptExt: string | null;
  上级外部ID: string | null;
  bizRole: string | null;
};

/** 上游每个部门在第几层（根下面 = 1）；断链的当挂在根上，成环的截断 */
function 算层数(部门们: 通讯录部门[]): Map<string, number> {
  const by = new Map(部门们.map((d) => [d.外部ID, d]));
  const 层 = new Map<string, number>();
  const 深 = (id: string, 路: Set<string>): number => {
    const 有 = 层.get(id);
    if (有 !== undefined) return 有;
    const d = by.get(id)!;
    const p = d.上级外部ID;
    const n = p && by.has(p) && !路.has(p) ? 深(p, new Set(路).add(id)) + 1 : 1;
    层.set(id, n);
    return n;
  };
  for (const d of 部门们) 深(d.外部ID, new Set([d.外部ID]));
  return 层;
}

/** 超过 3 层的部门 → 它第 3 层的那个祖先 */
function 并到第三层(部门们: 通讯录部门[], 层: Map<string, number>): Map<string, string> {
  const by = new Map(部门们.map((d) => [d.外部ID, d]));
  const 归 = new Map<string, string>();
  for (const d of 部门们) {
    let cur = d;
    for (let i = 0; (层.get(cur.外部ID) ?? 1) > 部门最多层数 && i < 1000; i++) cur = by.get(cur.上级外部ID!)!;
    归.set(d.外部ID, cur.外部ID);
  }
  return 归;
}

/* ───────────────────────── 同步一次 ───────────────────────── */

export type 通讯录一次结果 = { 结果: 通讯录结果类别; 话: string; 报告: string[] };

const 在同步 = new Set<通讯录来源>();

export async function 同步通讯录(源: 通讯录来源, opts: { 用户?: Actor; 现在?: Date } = {}): Promise<通讯录一次结果> {
  if (!有规矩("权限")) return { 结果: "跳过", 话: "不是企业版", 报告: [] };
  if (在同步.has(源)) return { 结果: "跳过", 话: "上一次还没同步完", 报告: [] };
  // 多进程（11-16）：跨进程锁，钟在 1 号进程同步时别的进程上点「立即同步」不叠（写组织架构的事务最长 120 秒，叠了就撞写锁）
  const 占 = 占锁(`org-sync-${源}`, { 附: { 谁: opts.用户?.name || "定时同步" } });
  if (!占.ok) return { 结果: "跳过", 话: "上一次还没同步完", 报告: [] };
  在同步.add(源);
  const 现在 = opts.现在 ?? new Date();
  const 名 = 通讯录来源名[源];
  try {
    const 适配器 = await 建适配器(源);
    if (!适配器) return await 记上次(源, 现在, "没接", `${名}还没接：要在${名}开放平台建应用、开通讯录读取权限，把 App ID / App Secret 存进来`);
    let 本: 通讯录;
    try {
      本 = await 适配器.拉通讯录();
    } catch (e) {
      return await 记上次(源, 现在, "出错", `拉${名}通讯录出错，这次一行没写，下次再试：${e instanceof Error ? e.message : String(e)}`);
    }
    const 缺名 = 缺名字的话(源, 本);
    if (缺名) return await 记上次(源, 现在, "出错", 缺名);
    const s = await 读通讯录设置(源);
    const 用户 = opts.用户 ?? (await 记名的人(s.开的人Id));
    try {
      const 变动 = new Map<string, 关键名变动>();
      const r = await 写进去(源, s, 本, 现在, 变动);
      if (用户 && r.结果 === "成功") {
        await recordAudit({ user: 用户, action: "sync", entity: "EntOrgSync", entityId: 源, summary: `同步${名}通讯录：${r.话}`, detail: { 报告: r.报告 } });
      }
      if (r.结果 === "成功") 忘掉企业版范围();
      if (变动.size) await 提醒关键部门名变动(源, 通讯录来源名[源], [...变动.values()], 用户);
      return r;
    } catch (e) {
      console.error(`[企业版通讯录] ${源}`, e);
      return await 记上次(源, 现在, "出错", `写组织架构出错，已整个撤回，下次再试：${e instanceof Error ? e.message : String(e)}`);
    }
  } finally {
    在同步.delete(源);
    占.锁.放();
  }
}

/**
 * 上游回来的部门 / 人没带名字（适配器拿 ID 顶上了）：多半是应用没开基本信息权限，接口照样回成功。
 * 照写会建出一堆拿 ID 当名字的部门和账号、现有的一个也认不上（11-04 c1 干跑），所以一行不写、说清缺哪项。
 */
function 缺名字的话(源: 通讯录来源, 本: 通讯录): string | null {
  const 没名 = (x: { 外部ID: string; 名: string }) => !x.名.trim() || x.名 === x.外部ID;
  const 部门 = 本.部门们.filter(没名).length;
  const 人 = 本.人们.filter(没名).length;
  if (!部门 && !人) return null;
  const 名 = 通讯录来源名[源];
  const 权限 = 源 === "feishu" ? ["「获取部门基础信息」", "「获取用户基本信息」"] : ["通讯录部门信息读取", "通讯录成员信息读取"];
  const 几 = [部门 ? `${部门} 个部门` : "", 人 ? `${人} 个人` : ""].filter(Boolean).join("、");
  const 缺 = [部门 ? 权限[0] : "", 人 ? 权限[1] : ""].filter(Boolean).join("、");
  return `${名}通讯录里有 ${几}没带名字，这次一行没写：请${名}管理员给应用开通${缺}权限、发布新版本后再同步`;
}

async function 记上次(源: 通讯录来源, 现在: Date, 结果: 通讯录结果类别, 话: string, 报告: string[] = []): Promise<通讯录一次结果> {
  await 改设置(源, { 上次: { 时间: 现在.toISOString(), 结果, 话, 报告 } });
  return { 结果, 话, 报告 };
}

async function 记名的人(id: string | null): Promise<Actor | null> {
  if (!id) return null;
  const u = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true } });
  return u ?? null;
}


async function 写进去(源: 通讯录来源, s: 通讯录设置, 本: 通讯录, 现在: Date, 变动: Map<string, 关键名变动> = new Map()): Promise<通讯录一次结果> {
  const 名 = 通讯录来源名[源];
  const 报告: string[] = [];
  const 换了上级: string[] = []; // 直属上级换了人的：事务后给新上级补待批划转的通知（T-1503）
  const 新账号们: string[] = []; // 本次新建的账号：事务后记「周末假日接收」待提示（E-1240）
  return prisma.$transaction(
    async (tx) => {
      const 有: 现有 = {
        部门: await tx.entDept.findMany({ select: { id: true, name: true, parentId: true, sort: true } }),
        成员: await tx.entMember.findMany({ select: { userId: true, deptId: true, bizRole: true, managerId: true, line: true, dottedManagerId: true } }),
        用户: await tx.user.findMany({ select: { id: true, email: true, name: true, role: true, active: true, feishuOpenId: true, password: true, title: true } }),
      };
      const 部门有 = new Map(有.部门.map((d) => [d.id, d]));
      const 用户有 = new Map(有.用户.map((u) => [u.id, u]));
      const 成员有 = new Map(有.成员.map((m) => [m.userId, m]));
      let 改了 = 0;

      /* —— 部门 —— */
      const 层 = 算层数(本.部门们);
      const 归 = 并到第三层(本.部门们, 层);
      const 部门对照: Record<string, string> = {};
      const 认领了 = new Set<string>();
      const 留的 = 本.部门们
        .filter((d) => 归.get(d.外部ID) === d.外部ID)
        .sort((a, b) => (层.get(a.外部ID)! - 层.get(b.外部ID)!) || a.排序 - b.排序);
      for (const d of 本.部门们) {
        if (归.get(d.外部ID) !== d.外部ID) 报告.push(`部门「${d.名}」在第 ${层.get(d.外部ID)} 层，这边最多 ${部门最多层数} 层，里面的人并到上面的部门`);
      }
      for (const d of 留的) {
        const 上级外部 = d.上级外部ID && 归.has(d.上级外部ID) ? 归.get(d.上级外部ID)! : null;
        const parentId = 上级外部 ? (部门对照[上级外部] ?? null) : null;
        const name = d.名.trim().slice(0, 40) || "未命名部门";
        let id = s.部门对照[d.外部ID];
        if (id && !部门有.has(id)) id = undefined as unknown as string;
        if (!id) {
          const 同名 = 有.部门.find((x) => !认领了.has(x.id) && !Object.values(s.部门对照).includes(x.id) && x.name === name && (x.parentId ?? null) === parentId);
          if (同名) id = 同名.id;
        }
        if (id) {
          const 原 = 部门有.get(id)!;
          if (原.name !== name && 丢掉的兜底键(原.name, name).length) 变动.set(id, { deptId: id, 旧名: 原.name, 新名: name });
          if (原.name !== name || (原.parentId ?? null) !== parentId || 原.sort !== d.排序) {
            await tx.entDept.update({ where: { id }, data: { name, parentId, sort: d.排序 } });
            改了++;
          }
        } else {
          id = (await tx.entDept.create({ data: { name, parentId, sort: d.排序 } })).id;
          改了++;
        }
        认领了.add(id);
        部门对照[d.外部ID] = id;
      }
      for (const [ext, to] of 归) if (ext !== to && 部门对照[to]) 部门对照[ext] = 部门对照[to];

      /* —— 人 —— */
      const 按邮箱 = new Map(有.用户.map((u) => [u.email.toLowerCase(), u.id]));
      /*
        飞书身份（11-03）：通讯录的外部ID 就是 open_id，和飞书登录、飞书推送是同一个应用的。
        认人先认已绑的 open_id（飞书登录绑的，最准）；对照、邮箱都认不出时，按唯一在用的同名账号认——
        导入建的号邮箱多是占位，不认姓名的话每个人都会被建一个空的新号，飞书登录就进了空号。
      */
      const 飞书 = 源 === "feishu";
      const 按openId = new Map(有.用户.filter((u) => u.feishuOpenId).map((u) => [u.feishuOpenId!, u.id]));
      const 别人对照的 = new Set(Object.values(s.人对照));
      const 本次认了 = new Set<string>();
      const 唯一同名 = (名: string): string | null => {
        const 名们 = 有.用户.filter((u) => u.active && u.name === 名 && !u.feishuOpenId && !本次认了.has(u.id) && !别人对照的.has(u.id));
        return 名们.length === 1 ? 名们[0].id : null;
      };
      const 人对照: Record<string, string> = {};
      const 职务们 = new Set<string>();
      const 计划们: 人计划[] = [];
      let 新建数 = 0;
      const 要建的邮箱 = new Set<string>();
      for (const p of 本.人们) {
        const 职务 = p.职务?.trim() ?? "";
        if (职务) 职务们.add(职务);
        let uid: string | null = (飞书 && 按openId.get(p.外部ID)) || null;
        if (!uid) uid = s.人对照[p.外部ID] && 用户有.has(s.人对照[p.外部ID]) ? s.人对照[p.外部ID] : null;
        const 邮箱 = p.邮箱?.trim().toLowerCase();
        // 上游没给邮箱的，按上次建号用的兜底邮箱认（人对照丢了也不会每次撞唯一键）
        const 兜底邮箱 = `${源}-${p.外部ID}@contacts.invalid`.toLowerCase();
        if (!uid) uid = 按邮箱.get(邮箱 || 兜底邮箱) ?? null;
        if (!uid && 飞书 && !p.离职) uid = 唯一同名(p.名.trim());
        if (uid) 本次认了.add(uid);
        if (p.离职) {
          if (uid && 用户有.get(uid)?.active) 报告.push(`${p.名} 在${名}已离职，这边账号还开着：要停用请走离职交接`);
          if (uid) 人对照[p.外部ID] = uid;
          continue;
        }
        const deptExt = p.部门外部IDs.find((x) => 部门对照[x]) ?? null;
        // 上游两个人填了同一个新邮箱：第二个用兜底邮箱建，别撞唯一键让整次同步失败
        let 新邮箱 = 邮箱 || 兜底邮箱;
        if (!uid && 要建的邮箱.has(新邮箱)) {
          报告.push(`${p.名} 和别人在${名}填了同一个邮箱 ${新邮箱}，先用 ${兜底邮箱} 建了账号`);
          新邮箱 = 兜底邮箱;
        }
        if (!uid) 要建的邮箱.add(新邮箱);
        计划们.push({
          外部ID: p.外部ID,
          userId: uid,
          新建: uid ? undefined : { email: 新邮箱,  name: p.名.trim() || p.外部ID, title: 职务 || "销售" },
          职务,
          deptExt,
          上级外部ID: p.上级外部ID ?? null,
          bizRole: null,
        });
        // 业务角色
        // 现有的人：没有 EntMember 行的当没设业务角色（11-02：只认业务角色，不按账号角色推）
        const 现角色 = uid ? (成员有.get(uid)?.bizRole ?? "") : undefined;
        const 老板 = uid ? 用户有.get(uid)?.role === "ADMIN" : false;
        const 总管级 = 拆角色(现角色).some((r) => r === "director" || r === "admin" || r === "coach");
        const 手动改过 = !!uid && s.给过[uid] !== undefined && 规整角色(现角色) !== 规整角色(s.给过[uid]);
        // 第一次同步认到的现有账号：只有职务对照（管理员明确配的）能改它的角色，别的保持原样
        const 第一次认到 = !!uid && s.给过[uid] === undefined;
        const 对上的 = 职务 ? s.角色对照[职务] : undefined;
        const 这个 = 计划们[计划们.length - 1];
        if (老板 || 总管级 || 手动改过) continue;
        if (对上的 && 对照能给的角色(对上的)) 这个.bizRole = 对上的;
        else if (第一次认到) continue;
        else 这个.bizRole = 换销售角色(现角色, p.是负责人 ? "sales_mgr" : "sales");
      }

      // 先把要建的账号建出来，拿到 id；已有的账号按上游职务更新职位（E-375，手动改过的不动）
      const 职位给过: Record<string, string> = { ...(s.职位给过 ?? {}) };
      for (const p of 计划们) {
        if (p.userId) {
          const uid = p.userId;
          人对照[p.外部ID] = uid;
          const u = 用户有.get(uid);
          if (!u || !p.职务) continue;
          const 现职位 = (u.title ?? "").trim();
          const 上次 = 职位给过[uid];
          if (现职位 === p.职务) {
            职位给过[uid] = p.职务;
            continue;
          }
          // 这边空着的，或还是上次同步写的那个：跟上游改
          if (!现职位 || 上次 === 现职位) {
            await tx.user.update({ where: { id: uid }, data: { title: p.职务 } });
            u.title = p.职务;
            职位给过[uid] = p.职务;
            改了++;
            continue;
          }
          // 第一次比对（老设置没记过）且两边不一样：分不清是不是手动改的，宁可不覆盖，说一次；记下上游的，以后照「改过」算
          if (上次 === undefined) {
            报告.push(`${u.name} 的职位这边是「${现职位}」，${名}是「${p.职务}」：像是在这边改过，没覆盖；要跟${名}一致请在成员资料里改`);
            职位给过[uid] = p.职务;
          }
          continue;
        }
        const n = p.新建!;
        const u = await tx.user.create({ data: { email: n.email, name: n.name, title: n.title, role: "SALES", password: 不能登录, guideSeen: true } });
        p.userId = u.id;
        新账号们.push(u.id);
        职位给过[u.id] = n.title;
        人对照[p.外部ID] = u.id;
        用户有.set(u.id, { id: u.id, email: u.email, name: u.name, role: u.role, active: true, feishuOpenId: null, password: u.password, title: u.title });
        新建数++;
        改了++;
      }

      /* —— 飞书身份：只补空。已绑了别的、这个 open_id 已在别人身上，都不动、进报告 —— */
      let 绑数 = 0;
      if (飞书) {
        for (const p of 计划们) {
          const uid = p.userId!;
          const u = 用户有.get(uid)!;
          if (u.feishuOpenId === p.外部ID) continue;
          if (u.feishuOpenId) {
            报告.push(`${u.name} 这边已经绑了别的飞书身份，没改；换过飞书号的话请在设置 → 成员里解绑`);
            continue;
          }
          const 占着 = 按openId.get(p.外部ID);
          if (占着 && 占着 !== uid) {
            报告.push(`${u.name} 的飞书身份已经绑在 ${用户有.get(占着)?.name ?? 占着} 上，没改`);
            continue;
          }
          // 对上的是同步自己建的空号、这边还有在用的同名老账号：多半是重复账号，先不绑，免得飞书登录进了空号
          if (u.password === 不能登录 && 有.用户.some((x) => x.id !== uid && x.active && x.name === u.name)) {
            报告.push(`${u.name} 有同名的在用账号，像是重复建的号，没绑飞书身份：请合并或停用多的那个`);
            continue;
          }
          const r = await tx.user.updateMany({ where: { id: uid, feishuOpenId: null }, data: { feishuOpenId: p.外部ID } });
          if (r.count !== 1) continue;
          u.feishuOpenId = p.外部ID;
          按openId.set(p.外部ID, uid);
          绑数++;
          改了++;
        }
      }

      /* —— 部门、角色先落到组织里，再一个个设上级（设一个查一次环） —— */
      const 目标: Map<string, { deptId: string | null; bizRole: string; managerId: string | null; line: string | null; dottedManagerId: string | null }> = new Map(
        有.成员.map((m) => [m.userId, { deptId: m.deptId, bizRole: m.bizRole, managerId: m.managerId, line: m.line, dottedManagerId: m.dottedManagerId }]),
      );
      const 给过 = { ...s.给过 };
      for (const p of 计划们) {
        const uid = p.userId!;
        const 原 = 目标.get(uid);
        const deptId = p.deptExt ? 部门对照[p.deptExt] : (原?.deptId ?? null);
        const bizRole = p.bizRole ?? 原?.bizRole ?? "";
        if (p.bizRole) 给过[uid] = p.bizRole;
        // 第一次认到、没动它的：记下当时的角色，下次才分得清是不是有人手动改过
        else if (给过[uid] === undefined && 拆角色(bizRole).length) 给过[uid] = 规整角色(bizRole);
        目标.set(uid, { deptId, bizRole, managerId: 原?.managerId ?? null, line: 原?.line ?? null, dottedManagerId: 原?.dottedManagerId ?? null });
      }
      const 部门后 = await tx.entDept.findMany({ select: { id: true, name: true, parentId: true, sort: true } });
      const 用户们 = [...用户有.values()];
      for (const p of 计划们) {
        if (!p.上级外部ID) continue;
        const uid = p.userId!;
        const 上级 = 人对照[p.上级外部ID] ?? null;
        const 现 = 目标.get(uid)!;
        if (!上级 || 上级 === 现.managerId) continue;
        const org = 建组织(用户们, [...目标].map(([userId, m]) => ({ userId, ...m })), 部门后);
        const 问题 = 上级设置问题(org, uid, 上级, "直属");
        if (问题) {
          报告.push(`${用户有.get(uid)?.name ?? uid} 的直属上级没设成 ${用户有.get(上级)?.name ?? 上级}：${问题}`);
          continue;
        }
        现.managerId = 上级;
      }

      /* —— 写成员 —— */
      // 只写部门、角色、上级：业务线和两边都做（line / bothLines）是设置页手填的，这里不碰
      for (const p of 计划们) {
        const uid = p.userId!;
        const m = 目标.get(uid)!;
        const 原 = 成员有.get(uid);
        if (原 && 原.deptId === m.deptId && 原.bizRole === m.bizRole && 原.managerId === m.managerId) continue;
        await tx.entMember.upsert({
          where: { userId: uid },
          update: { deptId: m.deptId, bizRole: m.bizRole, managerId: m.managerId },
          create: { userId: uid, deptId: m.deptId, bizRole: m.bizRole, managerId: m.managerId },
        });
        if (m.managerId && m.managerId !== 原?.managerId) 换了上级.push(uid);
        改了++;
      }

      /* —— 上游删了的部门：空了才删 —— */
      const 现部门对照值 = new Set(Object.values(部门对照));
      for (const [ext, id] of Object.entries(s.部门对照)) {
        if (部门对照[ext] || 现部门对照值.has(id) || !部门有.has(id)) continue;
        const 还有人 = [...目标.values()].some((m) => m.deptId === id);
        const 还有下级 = 部门后.some((d) => d.parentId === id);
        if (还有人 || 还有下级) {
          报告.push(`部门「${部门有.get(id)!.name}」${名}那边删了，这边${还有人 ? "还有人" : "还有下级部门"}，先留着`);
          部门对照[ext] = id;
          continue;
        }
        await tx.entDept.delete({ where: { id } });
        if (丢掉的兜底键(部门有.get(id)!.name, "").length) 变动.set(id, { deptId: id, 旧名: 部门有.get(id)!.name, 新名: null });
        改了++;
      }

      const 话 = 改了
        ? `部门 ${留的.length} 个、成员 ${计划们.length} 人${新建数 ? `，新建 ${新建数} 个账号（还不能登录，要在用户管理里设密码）` : ""}${绑数 ? `，${绑数} 人绑上飞书身份` : ""}${报告.length ? `，${报告.length} 条要看` : ""}`
        : `没变化${报告.length ? `，${报告.length} 条要看` : ""}`;
      const 结果: 通讯录结果类别 = 改了 ? "成功" : "没变化";
      const 新设置: 通讯录设置 = {
        ...s,
        部门对照,
        人对照,
        给过,
        职位给过,
        职务们: [...职务们].sort(),
        上次: { 时间: 现在.toISOString(), 结果, 话, 报告 },
      };
      await 存设置(源, 新设置, tx);
      return { 结果, 话, 报告 };
    },
    { timeout: 120_000, maxWait: 10_000 },
  ).then(async (r) => {
    for (const id of 新账号们) await 记新成员待提示(id);
    if (换了上级.length) await 换上级补划转通知(换了上级, 现在);
    return r;
  }).finally(() => invalidateSettingsCache());
}

/* ───────────────────────── 定时 ───────────────────────── */

export function 通讯录到点了(s: 通讯录设置, 现在: Date): boolean {
  if (!s.开) return false;
  return !s.上次 || 现在.getTime() - new Date(s.上次.时间).getTime() >= 间隔毫秒(s);
}

/** 定时钟（enterprise-import/sync.ts 的 定时扫一遍）每 5 分钟调一次：开着、到点了的来源同步一次 */
export async function 定时同步通讯录(现在 = new Date()): Promise<void> {
  if (!有规矩("权限")) return;
  for (const 源 of 通讯录来源们) {
    try {
      if (通讯录到点了(await 读通讯录设置(源), 现在)) await 同步通讯录(源, { 现在 });
    } catch (e) {
      console.error(`[企业版通讯录] ${源}`, e);
    }
  }
}

