/**
 * 重复咨询 v1（E-850，取消挂靠改由重复咨询接住；E-853 为准：删「上级不处理转触发人」、不设「X 天没记沟通」阈值）。
 *
 * 撞号确认卡「这次是不是重复咨询」：是 → 按客户当前状态（不看项目）走三支；否 → 必填理由后新建，台账记结果（EntDupeHit.repeatChoice / repeatReason）。
 * 这个文件管：客户当前状态怎么判、台账记结果、活跃支（沟通 + 二选一待办 + 30 分钟提醒 + 90 分钟加直属上级）、
 * 同一号码 30 天内第二次新建的审批（直属上级，24 小时没处理给总管理，查人复用 attach-approval.ts）。
 * 沉睡支（收回公海 + 自动分配）、公海支在入口接，本文件只放它们共用的口径（计名额设置）。
 *
 * 活跃支只做：推一条沟通到现负责人名下 + 一条待办 + 提醒 / 超时加上级。不新建客户、不动归属、不收回、不分配；没有第二步。
 */
import { 名字号打码 } from "@/lib/name-phone"; import { 北京时刻话 } from "@/lib/biz-core/cn-workday"; import { 原文上限 } from "./repeat-material";
import { createHmac } from "node:crypto";
import { readSecretStrict } from "@/lib/secret";
import { prisma } from "@/lib/prisma"; import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write"; import { hasVisibleText } from "@/lib/form-validation";
import { 分段查 } from "@/lib/sql-chunk";
import { getSetting } from "@/lib/settings";
import { recordAudit } from "@/lib/audit";
import { 有规矩 } from "@/lib/house-rules";
import { 能力 } from "@/lib/capability";
import { 读否记忆 } from "./dedup-off-pass";
import { 读未建线索 } from "@/lib/biz-core/unbuilt-record";
import { 同号标题, 同号节点 } from "@/lib/project-core/same-number-mark";
import { 读组织 } from "@/lib/biz-core/org";
import { 来访口 } from "@/packs/channel-visit-steps";
import { notify } from "./notify";
import { 客户名尾, 再建正文 } from "./notice-named";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 读附言, 附言尾 } from "@/lib/biz-core/reject-reason";
import { 上次被拒话, 拒绝原因上限 } from "./repeat-reject";
import { 直属上级of } from "@/lib/project-core/org-core";
import { 验号码 } from "@/lib/biz-core/contact-format";
import { 全公司查号 } from "./contact-dedupe";
import { 规整手机号, 同号写法 } from "@/lib/phone";
import { 读一位三态 } from "./tri-state-hold";
import { 总管理of } from "./attach-approval";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 系统写沟通挂哪个项目 } from "@/lib/project-core/follow-needs-project";
import { 重复办结 } from "@/lib/enterprise/notice-settle";
import { 二次新建已转审批话 } from "@/lib/biz-core/contact-format";
import { 在夜里, 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 新待办的钟, 挪出夜里, 提醒后下次, 跨夜, 到点话 } from "@/lib/biz-core/repeat-todo-clock";

export type 客户状态 = "活跃" | "沉睡" | "即将回收" | "公海";
export type 撞号确认结果 = "确认重复咨询" | "填理由新建";
export const 提醒间隔分钟 = 30; // 和 repeat-todo-clock.ts 的步数一致（那边绕回来引，加载时取不到，不能写成引它；用例核相等）
export const 超时分钟 = 90;
export const 二次新建天数 = 30;
export const 二次新建超时小时 = 24;
const 分钟 = 60_000;
export { 沉睡收回原因 } from "@/lib/project-core/pool-rules";
/** 入口层（首页 AI、新建线索、建档 server action 等没有确认卡的路径）撞号后走重复咨询 v1 三支的开关；没存 = 开。关了回旧「同号再次录入 + 组员邀请」 */
export const 入口走v1key = "enterprise.repeat_inquiry.entry_v1";
export async function 入口走v1(): Promise<boolean> {
  return (await getSetting<boolean>(入口走v1key)) !== false;
}
export const 否放行小时 = 24;
/** 撞号确认记录有效小时：超过这个时长的撞号记录不能再点是 / 否 */
export const 撞号确认有效小时 = 24;
/** 号码规整到可比：去空格、横线、括号，去 +86 / 86 国家码前缀（11 位手机号），邮箱 / 微信类转小写 */
export function 去格式(值: string): string {
  const t = String(值 ?? "").trim().toLowerCase().replace(/[\s\-()（）]/g, "");
  const d = t.replace(/^(\+?86)(?=1\d{10}$)/, "");
  return d;
}
/**
 * 「不是同一客户」放行（E-850）：这个人 24 小时内对这几位客户点过确认卡「否」（填理由新建）= 撞的客户全在其中才放行，
 * 建档向导后面的号码查重、事务里再查都认这条，不再按号码重复拦。ids 空 = 没撞 = 不用放行（false）；只要有一位没点过否就不放行
 */
/**
 * 这个人对这个号码有没有「已批准」的二次新建申请（E-850 r3：批准即放行）：限本人、同号规整键（加空格、+86 一样）、
 * 批准时刻在 30 天内（同 判二次新建 的有效期）；驳回 / 待审批不算，别人的批准不算
 */
export async function 最近批准时刻(db: Pick<typeof prisma, "entRepeatCreateGate">, 我id: string, 号值: string, 现在: Date = new Date()): Promise<Date | null> {
  if (!能力("dedup-trace") || !号值) return null;
  const 起 = new Date(现在.getTime() - 二次新建天数 * 24 * 60 * 60_000);
  const g = await db.entRepeatCreateGate.findFirst({ where: { userId: 我id, numberValue: 规整号码值(号值), status: "已批准", decidedAt: { gte: 起 } }, orderBy: { decidedAt: "desc" }, select: { decidedAt: true } });
  return g?.decidedAt ?? null;
}
/**
 * 本人对这个号有「还没用过」的批准（批准有效期内、批准后撞到的客户里没有新建的）：回批准时刻、申请时刻；没有 / 已用过 = null
 */
export async function 未用的批准(db: Pick<typeof prisma, "entRepeatCreateGate" | "customer">, 我id: string, ids: readonly string[], 号值: string, 现在: Date = new Date()): Promise<{ 批于: Date; 申请于: Date } | null> {
  if (!能力("dedup-trace") || !号值 || !ids.length) return null;
  const 起 = new Date(现在.getTime() - 二次新建天数 * 24 * 60 * 60_000);
  const g = await db.entRepeatCreateGate.findFirst({ where: { userId: 我id, numberValue: 规整号码值(号值), status: "已批准", decidedAt: { gte: 起 } }, orderBy: { decidedAt: "desc" }, select: { decidedAt: true, createdAt: true } });
  if (!g?.decidedAt) return null;
  const 批于 = g.decidedAt;
  const 用过 = await 分段查([...ids], (段) => 看全部(async () => db.customer.findMany({ where: { id: { in: 段 }, createdAt: { gt: 批于 } }, select: { id: true } })));
  return 用过.length ? null : { 批于, 申请于: g.createdAt };
}
/**
 * 本人已批准的二次新建（30 天内）所对应的客户 id（P-挂靠-06）：批准是对「这个号码、这位客户」的许可，名字查重撞上这几位时放行。
 * 只认本次提交的号码（提交号们，规整后比）：批准的号码不在本次提交里 = 不放行（换号码同名照拦）；提交号们为空 = 空集。
 * 批准记录只存号码，客户按号码全公司查（同号码查重）；驳回 / 待审批 / 超过 30 天的不算，别人的批准不算。现在 可注入
 */
export async function 已批准二次新建的客户(db: Pick<typeof prisma, "entRepeatCreateGate"> & Parameters<typeof 全公司查号>[0], 我id: string, 提交号们: readonly (string | null | undefined)[], 现在: Date = new Date()): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!能力("dedup-trace")) return ids;
  const 号 = [...new Set((提交号们 ?? []).filter((x): x is string => typeof x === "string" && /\d{5,}/.test(x.replace(/[\s-]/g, ""))).map(规整号码值))];
  if (!号.length) return ids;
  const 起 = new Date(现在.getTime() - 二次新建天数 * 24 * 60 * 60_000);
  const 批们 = await 分段查(号, (段) => db.entRepeatCreateGate.findMany({ where: { userId: 我id, status: "已批准", decidedAt: { gte: 起 }, numberValue: { in: 段 } }, select: { numberValue: true, decidedAt: true }, orderBy: { decidedAt: "asc" } }));
  // 同号取最晚一次批准
  for (const [v, 批于] of new Map(批们.map((g) => [g.numberValue, g.decidedAt!]))) {
    const 验 = 验号码("手机号", v);
    const 撞 = await 全公司查号(db, "手机号", 验.ok ? 验.值 : v, 验.ok ? 验.键 : "");
    // 批准只管批准那一刻已有的客户（E-876）
    for (const c of await 分段查(撞, (段) => 看全部(async () => db.customer.findMany({ where: { id: { in: 段 }, createdAt: { lte: 批于 } }, select: { id: true } })))) ids.add(c.id);
  }
  return ids;
}
/** 本人 24 小时内（手上有这个号还没用过的二次新建批准时：连同为那次申请写的，即申请前 24 小时起的）点过「不是」（填理由新建）且点时的键对得上（号码规整后比 / 调用方给函数自己比）的客户；出卡循环跳过它们、撞的都点过否 判它们已点（E-850 审查必改） */
export async function 点过不是的客户(db: Pick<typeof prisma, "entDupeHit">, 我id: string, ids: readonly string[], 号值?: string | ((键值: string) => boolean)): Promise<Set<string>> {
  if (!有规矩("查重合并") || !ids.length) return new Set();
  // 审批可能过了 24 小时才批：批准还没用过时，为这次申请写的理由在批准有效期内继续算数
  const 批 = typeof 号值 === "string" && 号值 ? await 未用的批准(db as typeof prisma, 我id, ids, 号值) : null;
  const 起 = new Date(Math.min(Date.now(), 批 ? 批.申请于.getTime() : Date.now()) - 否放行小时 * 3600_000);
  const 行们 = await 分段查([...ids], (段) => db.entDupeHit.findMany({ where: { userId: 我id, customerId: { in: 段 }, repeatChoice: "填理由新建", createdAt: { gte: 起 } }, select: { customerId: true, keyValue: true } }));
  // 绑号码：给了号码就只认点「否」时撞的是同一个号码（规整后比），换号不放行
  // 号值给函数 = 调用方自己比（客户名按名键比，见 dupe-ledger 名撞放行）
  const 好 = typeof 号值 === "string" && 号值 ? 去格式(号值) : null;
  const 比 = typeof 号值 === "function" ? 号值 : null;
  const 符合 = (键值: string) => (比 ? 比(键值) : !好 || 去格式(键值) === 好);
  const 命中 = new Set(行们.filter((r) => 符合(r.keyValue)).map((r) => r.customerId));
  // 关着 dedup-trace（试验田）没有台账行：「不是」记在本人签名 cookie 里，同一条规则（本人、24 小时、同客户、键对得上）
  if (!能力("dedup-trace")) {
    const 要 = new Set(ids);
    for (const r of await 读否记忆(我id)) if (要.has(r.c) && 符合(r.kv)) 命中.add(r.c);
  }
  return 命中;
}
/**
 * 已批准的二次新建能不能放行（P-挂靠-06「批准只对这个号码、这位客户」，P-挂靠-01、P-公海-12）：所有入口（新旧表单、向导、新建线索、首页 AI 建档、手机）、
 * 保存前预检、事务内复查都调这一个，不各写一份。批准只管批准那一刻已有的客户：撞到的里有批准之后才建的（含本人刚建的那位）= 不放行（E-876）；
 * 有本人名下的也不在这里放行，要本人写理由（撞的都点过否，T-1438）。
 * 放行 = 本人对这个号码有 30 天内已批准申请，且撞到的客户都是「有真人在跟、不在公海、
 * 我不在项目组、不是待分配」的。待分配口径取 同号协同 找目标 的那种（老表单原行为）：客户没有真人在跟的活项目、且被一条待分配线索占着负责人一格，
 * 才算待分配（X-87）；理由：老表单一直按这个判，新表单跟它一致，不改老表单已有行为。ids 空 = 没撞 = false。
 */
export async function 已批准二次新建可放行(db: Pick<typeof prisma, "entRepeatCreateGate" | "customer" | "user" | "project">, 我id: string, ids: readonly string[], 号值: string, 现在: Date = new Date()): Promise<boolean> {
  if (!有规矩("查重合并") || !ids.length || !号值) return false;
  const 批于 = await 最近批准时刻(db, 我id, 号值, 现在);
  if (!批于) return false;
  if ((await 分段查([...ids], (段) => 看全部(async () => db.customer.findMany({ where: { id: { in: 段 }, OR: [{ createdAt: { gt: 批于 } }, { salesOwnerId: 我id }] }, select: { id: true } })))).length) return false;
  const { 分类撞客户 } = await import("./dupe-ledger");
  const { 需点, 绕不过 } = await 分类撞客户(db, 我id, ids);
  if (绕不过.length || !需点.length) return false;
  const { 待分配占着 } = await import("./await-assign");
  const { 有真人在跟的项目 } = await import("./same-number-collab");
  // 看全部：限定层按负责人滤，录入人看不到别人的客户 / 项目，不放开会查漏、把待分配当成没有
  const 待 = await 看全部(async () => {
    const 主们 = await 分段查([...需点], (段) => db.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } }));
    return Promise.all(主们.map(async (c) => (await 有真人在跟的项目(db as typeof prisma, c.id)) ? null : await 待分配占着(db as typeof prisma, c.id, c.salesOwnerId!)));
  });
  return !待.some(Boolean);
}
export async function 撞的都点过否(db: Pick<typeof prisma, "entDupeHit" | "entRepeatCreateGate" | "customer" | "user" | "project">, 我id: string, ids: readonly string[], 号值?: string | ((键值: string) => boolean)): Promise<boolean> {
  if (!有规矩("查重合并") || !ids.length) return false;
  const { 分类撞客户 } = await import("./dupe-ledger");
  const { 需点: 要点, 绕不过 } = await 分类撞客户(db, 我id, ids);
  if (绕不过.length || !要点.length) return false;
  // 本人已批准的二次新建申请（同号）：批准即放行，口径全入口共用 已批准二次新建可放行（含公海 / 同组 / 待分配排除）
  if (typeof 号值 === "string" && 号值 && (await 已批准二次新建可放行(db, 我id, ids, 号值))) return true;
  // 只要求「会出卡」的那几位点过（无负责人 / 占位负责人且不在公海的免点；与 撞上客户 同一个判断）。
  // 撞到公海 / 同组的客户，点过别人的「不是」绕不过去：直接 false（走原来的拦截 / 同组提示 / 公海领取），不能因为点过 B 就把公海 A 建成重复客户
  const 有 = await 点过不是的客户(db, 我id, 要点, 号值);
  return 要点.every((id) => 有.has(id));
}
export const 沉睡支算名额key = "enterprise.repeat_inquiry.sleep_assign_counted";

/**
 * 沉睡支收回公海后系统自动分配，记不记分配名额。
 * 现行代码（assign-actions.ts 分项目给：这条算数 = counted && (!p.pooledAt || 恢复算数) && !补位）：已在公海里的项目被分出去 counted=false，
 * 总表 P-转-29 ③「销售管理、总管理做公海分配不算」同；而 E-706 的 重复咨询转出（不在公海里就转）P-公海-17 照算。两条路径口径对不上，所以做成设置：
 * Setting 存 JSON true / false，没存 = true（E-855 12-04 Even 定算名额；以前默认 false）。这里只读设置；真正传给分配的接线在沉睡支入口。
 */
export async function 沉睡支算名额(): Promise<boolean> {
  // E-855 定：沉睡重复咨询收回公海后自动分发计进接手人「本月已分」；读不到设置按 true（显式存 false 才不计）
  return (await getSetting<boolean>(沉睡支算名额key)) !== false;
}

/** 撞上自己名下的（T-1438）：点「是」会走沉睡支把自己的客户收回公海，记撞号确认、确认无台账两处都拒收 */
export const 本人不能点是话 = "这位客户就在你名下，直接打开他记一笔；不是同一家就写明理由另建";
export async function 是本人名下(customerId: string, 我id: string): Promise<boolean> {
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true } }));
  return c?.salesOwnerId === 我id;
}

/** 客户当前状态（撞号确认卡写在「当前状态」里的那四个）；不计三态的（成交、没开三态）按活跃 */
export async function 客户当前状态(customerId: string, 现在: Date = new Date()): Promise<客户状态> {
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { pool: { select: { customerId: true } } } }));
  if (c?.pool) return "公海";
  const r = await 读一位三态(customerId, 现在);
  if (!r) return "活跃";
  return r.状态 === "沉睡" ? "沉睡" : r.状态 === "待回收" || r.状态 === "该进公海" ? "即将回收" : "活跃";
}

/** 同一号码短时间内再点「是」（换了渠道也一样）会落到同一条撞号记录上：查得到记下的才说记过（渠道建档后谁都不能改，P-删-03），查不到说没记完 */
export const 重复咨询已记过话 = "这次咨询刚才已经记过一次，这次没有再记；渠道仍是第一次填的那个";
export const 重复咨询没记完话 = "上一次还在处理或没记完，请过一会儿重新查重核对";

/** 这条撞号点的「是」落下东西没有：重复咨询记录（活跃支）、记在客户 / 项目上的沟通（沉睡支）、待补建记录（手动指定） */
async function 咨询记下了(我id: string, customerId: string, 撞号时间: Date): Promise<boolean> {
  // 往前放一个防重窗口：窗口内的上一条会让这次按重复处理、不另写
  const 起 = new Date(撞号时间.getTime() - 重复提交窗口分钟 * 分钟);
  return 看全部(async () => {
    if (await prisma.entRepeatEntry.findFirst({ where: { userId: 我id, customerId, createdAt: { gte: 起 } }, select: { followUpId: true } })) return true;
    const 我 = await prisma.user.findUnique({ where: { id: 我id }, select: { name: true } });
    if (我 && await prisma.followUp.findFirst({ where: { customerId, title: `${同号标题}（重复咨询）`, deletedAt: null, createdAt: { gte: 起 }, content: { contains: `录入人：${我.name}\n` } }, select: { id: true } })) return true;
    const 行们 = await prisma.entDupeHit.findMany({ where: { userId: 我id, customerId, unbuilt: { not: null } }, select: { unbuilt: true } });
    return 行们.some((h) => 读未建线索(h.unbuilt).some((r) => new Date(r.交的时间).getTime() >= 起.getTime()));
  });
}

/**
 * 确认卡的结果记进撞号台账：是 → 确认重复咨询；否 → 理由必填（空白拒收），填理由新建。
 * 只认还没选过（repeatChoice 空）、24 小时内的撞号记录；选过的再调回「已确认过」，不改（先是后否会绕开）；客户已在公海的不用确认
 */
export async function 记撞号确认(hitId: string, userId: string, 是重复咨询: boolean, 理由?: string | null, 现在: Date = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const 写理由 = (理由 ?? "").trim();
  if (!是重复咨询 && !写理由) return { ok: false, error: "选「不是重复咨询」要写清「不是同一客户」的理由" };
  const 行 = await prisma.entDupeHit.findFirst({ where: { id: hitId, userId }, select: { repeatChoice: true, createdAt: true, customerId: true } });
  if (!行) return { ok: false, error: "这条撞号记录不在了，请重新查重" };
  const 过了 = async (前: string | null) => {
    if (!是重复咨询 || 前 !== "确认重复咨询") return "这条撞号已确认过了，不能再改";
    return (await 咨询记下了(userId, 行.customerId, 行.createdAt)) ? 重复咨询已记过话 : 重复咨询没记完话;
  };
  if (行.repeatChoice) return { ok: false, error: await 过了(行.repeatChoice) };
  if (现在.getTime() - 行.createdAt.getTime() > 撞号确认有效小时 * 3600_000) return { ok: false, error: "这条撞号记录已过期，请重新查重" };
  if ((await 客户当前状态(行.customerId, 现在)) === "公海") return { ok: false, error: "这位客户已在公海，不用确认，按公海领取 / 分配走" };
  if (是重复咨询 && (await 是本人名下(行.customerId, userId))) return { ok: false, error: 本人不能点是话 };
  const n = await prisma.entDupeHit.updateMany({
    where: { id: hitId, userId, repeatChoice: null },
    data: { repeatChoice: 是重复咨询 ? "确认重复咨询" : "填理由新建", repeatReason: 是重复咨询 ? null : 写理由.slice(0, 500) },
  });
  if (n.count) return { ok: true };
  return { ok: false, error: await 过了((await prisma.entDupeHit.findFirst({ where: { id: hitId }, select: { repeatChoice: true } }))?.repeatChoice ?? null) };
}

/** 同一触发人对同一客户的重复咨询幂等窗口（分钟） */
const 重复提交窗口分钟 = 10;
/** 判重用录入人 id（同名两人不误判）：存在 EntRepeatEntry（结构化），沟通正文只写姓名行，不带 id（时间线、导出、AI 读沟通都会露出正文） */

export type 活跃支入参 = { /** T-1629：渠道来访要记的入口和判分支时的状态 */ 来访?: { entry: string; state: 客户状态; stuck: boolean }; 我: { id: string; name: string }; customerId: string; projectId: string | null; ownerId: string; 渠道?: string | null; 联系人?: string | null; 原文?: string | null; 现在?: Date; 号码?: string | null };

/** 查重键的子密钥：服务端密钥派生，域前缀和其它子密钥隔离（号码空间小，不加密钥的哈希能被穷举反查） */
const 查重键密钥 = () => `dedup-off-key:${readSecretStrict()}`;

/** 关着 dedup-trace 时沟通正文里那一行「查重键：<HMAC-SHA256(子密钥, 规整后的键值) 前 12 位>」，不出原值；后面一定还有「时间：」行，防重按整行 + 换行精确匹配 */
export function 查重键行(号码: string): string {
  return `查重键：${createHmac("sha256", 查重键密钥()).update(规整号码值(号码)).digest("hex").slice(0, 12)}`;
}

/**
 * 关着 dedup-trace 的确认防重：同一人同一客户 10 分钟内、同一个键已推过（沟通正文里带「查重键：<哈希>」整行，只有关着时的入口会带）。
 * 不同键不算重复。按记录写入时间 createdAt 算；db 传事务里的 tx 就在事务内查
 */
export async function 窗内同号已推(我id: string, customerId: string, 号码: string, 现在: Date = new Date(), db: Pick<typeof prisma, "entRepeatEntry" | "followUp"> = prisma): Promise<boolean> {
  const 们 = await 看全部(() => db.entRepeatEntry.findMany({ where: { userId: 我id, customerId, createdAt: { gte: new Date(现在.getTime() - 重复提交窗口分钟 * 分钟) } }, select: { followUpId: true }, take: 50 }));
  if (!们.length) return false;
  const 整行 = `${查重键行(号码)}\n`;
  const 行 = await 分段查(们.map((x) => x.followUpId), (段) => 看全部(() => db.followUp.findMany({ where: { id: { in: 段 }, deletedAt: null, content: { contains: 整行 } }, select: { id: true }, take: 1 })));
  return 行.length > 0;
}

/**
 * 活跃支：沟通记到现负责人名下（来源「重复咨询」，带渠道、联系人、原文、时间）+ 一条二选一待办 + 通知负责人。录入人就是负责人不触发。
 * 同一项目已有没选的待办：照常写这次的沟通，只是不新建待办；没有可挂的项目（projectId 空）：沟通记到客户上，不建待办，直接通知负责人
 */
export async function 活跃支重复咨询(参: 活跃支入参): Promise<{ 触发: false } | { 触发: true; 重复: boolean; todoId: string | null; followUpId: string; 挂项目?: { id: string; name: string } | null }> {
  if (!有规矩("查重合并") || 参.我.id === 参.ownerId) return { 触发: false };
  const 现在 = 参.现在 ?? new Date();
  await 刷新公司自定日();
  const 钟 = 新待办的钟(现在); // 落在免打扰里的那一步推到早上（E-1001）
  const 内容 = [`来源：重复咨询`, 参.渠道 ? `渠道：${名字号打码(参.渠道)}` : null, 参.联系人 ? `联系人：${参.联系人}` : null, 参.原文?.trim() ? `原文：${参.原文.trim().slice(0, 原文上限)}` : null, `录入人：${参.我.name}`, 参.号码 ? 查重键行(参.号码) : null, `时间：${北京时刻话(现在)}`].filter(Boolean).join("\n");
  const 记 = await 看全部(() => 查完再写(async (tx) => {
    // 幂等：同一触发人 + 同一客户 + 同一负责人 10 分钟内已写过 = 重复提交（确认卡点「是」后再点建档、首页 AI 同提案执行两次），不再写沟通 / 通知 / 待办
    // 带 号码（关着 dedup-trace 的入口）时只认同号码的那条；开着时不带，行为不变
    const 同号在窗 = 参.号码 ? await 窗内同号已推(参.我.id, 参.customerId, 参.号码, 现在, tx) : true;
    const 前 = !同号在窗
      ? null
      : await tx.entRepeatEntry.findFirst({
        where: { userId: 参.我.id, customerId: 参.customerId, ownerId: 参.ownerId, createdAt: { gte: new Date(现在.getTime() - 重复提交窗口分钟 * 分钟) } },
        orderBy: { createdAt: "desc" },
        select: { followUpId: true },
      });
    const 重 = 前 ? await tx.followUp.findUnique({ where: { id: 前.followUpId }, select: { id: true } }) : null;
    if (重) {
      const 待 = 参.projectId ? await tx.entRepeatTodo.findFirst({ where: { projectId: 参.projectId, followUpId: 重.id }, select: { id: true } }) : null;
      return { 新: false as const, 无项目: false as const, 重复: true as const, todoId: 待?.id ?? null, followUpId: 重.id };
    }
    const f = await tx.followUp.create({ data: { type: "OTHER", title: `${同号标题}（重复咨询）`, content: 内容, status: "已完成", occurredAt: 现在, customerId: 参.customerId, ownerId: 参.ownerId }, select: { id: true } });
    await tx.entRepeatEntry.create({ data: { followUpId: f.id, userId: 参.我.id, customerId: 参.customerId, ownerId: 参.ownerId, createdAt: 现在 } });
    await 来访口.记来访(tx, { customerId: 参.customerId, projectId: 参.projectId, followUpId: f.id, 渠道: 参.渠道, at: 现在, byUserId: 参.我.id, ...(参.来访 ?? { entry: "重复咨询", state: "活跃", stuck: false }) });
    if (!参.projectId) {
      // T-0668：沟通都挂项目——没传项目也先走系统写入模式找一遍（挂的项目只挑「推得给别人」的，客户名下可能还有录入人自己负责的）：有就挂最近在跟的（不建待办；收通知的人看不到也照挂，通知里不写项目名），一个在推的都没有才记在客户上
      const 挂 = await 系统写沟通挂哪个项目(参.customerId, 现在, tx);
      if (挂.projectId) await tx.followUpProject.create({ data: { followUpId: f.id, projectId: 挂.projectId, node: 同号节点 } });
      return { 新: false as const, 无项目: true as const, 重复: false as const, todoId: null, followUpId: f.id, 挂项目: 挂.projectId ? { id: 挂.projectId, name: 挂.name || "未命名项目" } : null, 在推数: 挂.在推数 };
    }
    await tx.followUpProject.create({ data: { followUpId: f.id, projectId: 参.projectId, node: 同号节点 } });
    // 同一项目已有没选的待办：沟通照写，不重复建待办
    const 已有 = await tx.entRepeatTodo.findFirst({ where: { projectId: 参.projectId, status: "待选" }, select: { id: true } });
    if (已有) return { 新: false as const, 无项目: false as const, 重复: false as const, todoId: 已有.id, followUpId: f.id };
    const t = await tx.entRepeatTodo.create({
      data: { customerId: 参.customerId, projectId: 参.projectId, ownerId: 参.ownerId, triggerUserId: 参.我.id, followUpId: f.id, createdAt: 现在, ...钟 },
      select: { id: true },
    });
    return { 新: true as const, 无项目: false as const, 重复: false as const, todoId: t.id, followUpId: f.id };
  }));
  if (记.新 && 记.todoId) {
    const 默认协同人 = 默认协同上级(await 读组织(), 参.ownerId).称;
    await notify([参.ownerId], { kind: "重复咨询", title: "客户有一条重复咨询：请选「我自己继续跟」或「邀请项目组员协同」" + (await 客户名尾(参.customerId)), body: `点这条通知，进「重复客户处理」页（也可以到客户页右上角点「重复客户处理」），有一张待办卡，选「自己继续跟」或「邀请协同」。${默认协同人 ? `${跨夜({ createdAt: 现在, dueAt: 钟.dueAt }) ? `${到点话(钟.dueAt)} 前不选` : "90 分钟内不选"}，系统默认把你的${默认协同人}加为项目组员。` : ""}`, link: `/projects/attach?focus=${记.todoId}`, key: `repeat-todo:${记.todoId}` });
    await recordAudit({ user: 参.我, action: "create", entity: "EntRepeatTodo", entityId: 记.todoId, summary: "重复咨询（活跃）：沟通推到现负责人名下，待办二选一", detail: { 项目: 参.projectId } });
  } else if (记.无项目) {
    // 收通知的人看不到那个项目：不写项目名，他点进去也看不到这条沟通，正文只说谁录的、什么渠道、原文找录入人看。通知会推到飞书，不带沟通原文（同 same-number-collab.ts）；他只能从通知知道，所以同一天再来问也另发一条
    const { 看得到这些项目 } = await import("./notice-sources");
    const 看得到 = !!记.挂项目 && (await 看得到这些项目(参.ownerId, [记.挂项目.id])).has(记.挂项目.id);
    const 说明 = 记.挂项目 && !看得到 ? [`录入人：${参.我.name}`, 参.渠道 ? `渠道：${名字号打码(参.渠道)}` : null, "原文找录入人看"].filter(Boolean).join("；") : "";
    const 题 = !记.挂项目 ? "已记在客户沟通里（你在客户名下没有在推的项目）" : 看得到 ? `已记在项目「${通知文字打码(记.挂项目.name)}」的沟通里` : "已记在同事在推项目的沟通里";
    await notify([参.ownerId], { kind: "重复咨询", title: `客户有一条重复咨询：${题}${await 客户名尾(参.customerId)}`, body: 说明, link: `/customers/${参.customerId}`, key: `repeat-note:${参.customerId}:${参.我.id}:${现在.toISOString().slice(0, 10)}${说明 ? `:${记.followUpId}` : ""}` });
    await recordAudit({ user: 参.我, action: "create", entity: "FollowUp", entityId: 记.followUpId, summary: 记.挂项目 ? "重复咨询（活跃）：没有可推的负责人，沟通挂在客户最近在跟的在推项目上" : "重复咨询（活跃）：负责人在客户名下没有在推项目，沟通记到客户上", detail: { 客户: 参.customerId, ...(记.挂项目 ? { 挂项目: 记.挂项目.id, 项目名: 记.挂项目.name, 在推项目数: 记.在推数 } : {}) } });
  }
  return { 触发: true, 重复: 记.重复, todoId: 记.todoId, followUpId: 记.followUpId, ...(记.无项目 ? { 挂项目: 记.挂项目 } : {}) };
}

/**
 * 超时默认协同的人：首条通知的说法和 90 分钟后实际加的人共用这一个式子。
 * 有直属上级 = 直属上级；没有就找总管理（排除负责人本人）；两样都没有 = 没人可加（id、称都空）
 */
export function 默认协同上级(org: Parameters<typeof 直属上级of>[0], ownerId: string): { id: string | null; 称: "直属上级" | "总管理" | null } {
  const 直属 = 直属上级of(org, ownerId);
  if (直属) return { id: 直属, 称: "直属上级" };
  const 总 = 总管理of(org, org.成员.get(ownerId)?.line ?? null, ownerId);
  return 总 ? { id: 总, 称: "总管理" } : { id: null, 称: null };
}

/** 负责人二选一：自己继续跟 / 邀请协同（选一位项目组员，直接加进项目组员） */
export async function 选重复咨询待办(me: { id: string }, todoId: string, 选: { 自己跟: true } | { 邀请: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const 现在 = new Date();
  const r = await 看全部(() => 查完再写(async (tx) => {
    const t = await tx.entRepeatTodo.findUnique({ where: { id: todoId } });
    if (!t || t.ownerId !== me.id) return { ok: false as const, error: "这条待办不是给你的" };
    if (t.status === "超时默认协同") return { ok: false as const, error: `已过 ${跨夜(t) ? 到点话(t.dueAt) : "90 分钟"}，${t.memberUserId ? "上级已加为项目组员" : "这条待办已按默认处理"}` };
    if (t.status !== "待选") return { ok: false as const, error: "这条待办已经选过了" };
    if ("自己跟" in 选) {
      await tx.entRepeatTodo.update({ where: { id: t.id }, data: { status: "自己继续跟", decidedAt: 现在, nextRemindAt: null } });
      return { ok: true as const };
    }
    if (!选.邀请 || 选.邀请 === me.id) return { ok: false as const, error: "请选一位项目组员" };
    await tx.projectMember.upsert({ where: { projectId_userId: { projectId: t.projectId, userId: 选.邀请 } }, create: { projectId: t.projectId, userId: 选.邀请, roleId: null, inviteStatus: "JOINED", invitedById: me.id }, update: { inviteStatus: "JOINED" } });
    await tx.entRepeatTodo.update({ where: { id: t.id }, data: { status: "邀请协同", memberUserId: 选.邀请, decidedAt: 现在, nextRemindAt: null } });
    return { ok: true as const, 进了: { 项目: t.projectId, 客户: t.customerId } };
  }));
  if (!r.ok || !("邀请" in 选) || !("进了" in r) || !r.进了) return r.ok ? { ok: true } : r;
  // 直接加进组、不用 TA 点接受，所以要告诉 TA 一声，不然没人知道自己被请来协同（T-1584）；发不出去不影响已经选好的
  try {
    await notify([选.邀请], { kind: "重复咨询", title: `有一条重复咨询请你协同${await 客户名尾(r.进了.客户)}`, body: "项目负责人请你一起跟，你已经在这个项目的项目组里。这次咨询记在项目的沟通里，点开看。", link: `/projects/${r.进了.项目}`, key: `repeat-joined:${todoId}` });
  } catch (e) { console.error("[重复咨询] 请人协同的通知没发出：", e); }
  return { ok: true };
}

/** 钟上每分钟一次：没选的待办每 30 分钟提醒一次；落在免打扰里的那一步推到早上（repeat-todo-clock.ts）；满 90 分钟把负责人的直属上级（没有就总管理）加为项目组员、待办标「超时默认协同」，
 *  并给他放一条要处理「安排谁回客户」；什么时候算办完见 notice-live.ts「安排回客户」 */
export async function 扫重复咨询待办(现在: Date = new Date()): Promise<{ 提醒: number; 超时: number }> {
  if (!有规矩("查重合并")) return { 提醒: 0, 超时: 0 };
  await 刷新公司自定日();
  if (在夜里(现在)) return { 提醒: 0, 超时: 0 };
  const 待们 = await prisma.entRepeatTodo.findMany({ where: { status: "待选" } });
  if (!待们.length) return { 提醒: 0, 超时: 0 };
  const org = await 读组织();
  let 提醒 = 0, 超时 = 0;
  for (const t of 待们) {
    const 钟 = 挪出夜里(t), 没选 = 跨夜({ createdAt: t.createdAt, dueAt: 钟.dueAt }) ? `${到点话(钟.dueAt)} 前没选` : "90 分钟内没选";
    if (现在 >= 钟.dueAt) {
      // 负责人没有直属上级：给总管理（排除负责人本人）；都没有 = 只标状态
      const { id: 上, 称: 上称 } = 默认协同上级(org, t.ownerId);
      const n = await prisma.entRepeatTodo.updateMany({ where: { id: t.id, status: "待选", ownerId: t.ownerId }, data: { status: "超时默认协同", memberUserId: 上, decidedAt: 现在, dueAt: 钟.dueAt, nextRemindAt: null } });
      if (!n.count) continue;
      超时++;
      if (上) {
        await prisma.projectMember.upsert({ where: { projectId_userId: { projectId: t.projectId, userId: 上 } }, create: { projectId: t.projectId, userId: 上, roleId: null, inviteStatus: "JOINED", invitedById: null }, update: { inviteStatus: "JOINED" } });
        // 两条各说各的：上级读到「请安排谁回客户」（进要处理），负责人读到「你没选、已默认加了谁」
        await 重复办结(t.id);
        await notify([上], { kind: "重复咨询", title: `请安排谁回这位客户的重复咨询${await 客户名尾(t.customerId)}`, body: `负责人 ${没选}怎么跟。负责人没变，系统已把你加进这个项目的项目组。请安排谁回客户：这个项目上记了一条有效沟通，或项目转给别人，这条就自动消掉。`, link: `/projects/${t.projectId}`, key: `repeat-todo-timeout:${t.id}:安排` });
        await notify([t.ownerId], { kind: "重复咨询", title: `重复咨询超时：已默认把${上称}加为项目组员${await 客户名尾(t.customerId)}`, body: `你 ${没选}「自己继续跟 / 邀请协同」，系统已默认把你的${上称}加为这个项目的项目组员。下次收到这条通知，直接在客户页右上角点「重复客户处理」，在待办卡上选。`, link: `/projects/${t.projectId}`, key: `repeat-todo-timeout-owner:${t.id}` });
      }
    } else if (钟.nextRemindAt && 现在 >= 钟.nextRemindAt) {
      const n = await prisma.entRepeatTodo.updateMany({ where: { id: t.id, status: "待选", ownerId: t.ownerId, remindCount: t.remindCount }, data: { remindCount: t.remindCount + 1, dueAt: 钟.dueAt, nextRemindAt: 提醒后下次(钟.nextRemindAt, 现在) } });
      if (!n.count) continue;
      提醒++;
      await notify([t.ownerId], { kind: "重复咨询", title: `提醒：重复咨询待你选「自己继续跟」或「邀请协同」${await 客户名尾(t.customerId)}`, body: "去客户页右上角点「重复客户处理」，在待办卡上选「自己继续跟」或「邀请协同」。", link: `/projects/attach?focus=${t.id}`, key: `repeat-todo-remind:${t.id}:${t.remindCount + 1}` });
    }
  }
  return { 提醒, 超时 };
}

/** 同一号码 30 天内第二次新建：这个号码上一次新建（项目创建人 = 本人之外也算，按号码的联系人）的时刻；没有 = null */
export type 二次新建判定 = { 拦: false } | { 拦: true; 上次: Date; 已批准?: true };

/** 手机号 / 电话一类带数字的号规整成库里存的写法（去空格、+86 等）；验不过的原样去空白 */
export function 规整号码值(原: string): string {
  const t = String(原 ?? "").trim();
  const v = 验号码("手机号", t);
  if (v.ok && v.值) return v.值;
  // 座机 / 带分机 / 验手机号不过的（台账里按「电话」类型存的是 规整手机号 的写法）：同一套规整，去空格横线括号点
  const 规 = 规整手机号(t);
  return /\d{5,}/.test(规) ? 规 : t;
}

/**
 * 二次新建挡（手工建档、建档向导、新线索等「新建」入口共用）：这个人对这些号码点过确认卡「不是」（30 天内）、又在 30 天内新建过同一号码 → 拦下转审批。
 * 号码先规整再比（加空格、+86 一样算同一个号）。回 null = 不拦；回文字 = 已转审批、把这句话交给人
 */
export async function 二次新建挡号码(我: { id: string; name: string }, 号们: readonly unknown[], 内容: unknown): Promise<string | null> {
  if (!能力("dedup-trace")) return null;
  const 号 = 号们.filter((x): x is string => typeof x === "string" && /\d{5,}/.test(x.replace(/[\s-]/g, ""))).map(规整号码值);
  for (const v of [...new Set(号)]) {
    // dedup-trace 关着时没有二次新建挡（台账不记，这里查不到「填理由新建」那行，30 天内二次新建直接放行）
    // 只在这个人对这个号码点过确认卡「不是」（填理由新建）时才算「又新建一次」；没点过的撞号照旧走同号协同
    const 点过否 = await prisma.entDupeHit.findFirst({ where: { userId: 我.id, OR: 同号写法(v).map((keyValue) => ({ keyValue })), repeatChoice: "填理由新建", createdAt: { gte: new Date(Date.now() - 二次新建天数 * 24 * 3600_000) } }, select: { id: true } });
    if (!点过否) continue;
    const 判 = await 判二次新建(v, 我.id);
    if (!判.拦) continue;
    const 提 = await 提二次新建审批(我, v, 判.上次, 内容);
    if (!提.approverId) continue; // 无审批人（没上级、没总管理、没别的系统管理员）：不拦，已记「无审批人，自动放行」，继续走新建
    const 这张 = await prisma.entRepeatCreateGate.findUnique({ where: { id: 提.id }, select: { userId: true, numberValue: true, createdAt: true } });
    const [被拒] = 这张 ? await 上次被拒话([这张]) : [];
    return `同一号码 30 天内已经新建过一次，${二次新建已转审批话}（24 小时没处理会转给总管理），批准后会通知你重新提交${被拒 ? `。${被拒}` : ""}`;
  }
  return null;
}

export async function 判二次新建(号码值原: string, 新建人: string, 现在: Date = new Date()): Promise<二次新建判定> {
  if (!能力("dedup-trace")) return { 拦: false };
  const 号码值 = 规整号码值(号码值原);
  const 起 = new Date(现在.getTime() - 二次新建天数 * 24 * 60 * 60_000);
  // 上一次新建 = 同号码的联系人所在客户下最近建的项目（不含已删）；每个号码一条记录靠联系人的 phone
  const 同号客户 = { OR: 同号写法(号码值).flatMap((phone) => [{ phone }, { contacts: { some: { phone } } }]) };
  const 上 = await 看全部(() => prisma.project.findFirst({ where: { deletedAt: null, createdAt: { gte: 起 }, customer: 同号客户 }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }));
  if (!上) return { 拦: false };
  const 批于 = await 最近批准时刻(prisma, 新建人, 号码值, 现在);
  // 批准之后已经建过新客户 = 这张批准用过了（E-876），再建照没批准过的转上级
  const 批 = 批于 && !(await 看全部(() => prisma.customer.findFirst({ where: { ...同号客户, createdAt: { gt: 批于 } }, select: { id: true } })));
  return 批 ? { 拦: false } : { 拦: true, 上次: 上.createdAt };
}

/** 拦下后转新建人的直属上级审批（没有上级给总管理、再没有给系统管理员）；同一人同一号码已有待审批的不重复建 */
export async function 提二次新建审批(新建人: { id: string; name: string }, 号码值原: string, 上次: Date, payload: unknown): Promise<{ id: string; approverId: string | null }> {
  const 号码值 = 规整号码值(号码值原);
  const 已有 = await prisma.entRepeatCreateGate.findFirst({ where: { numberValue: 号码值, userId: 新建人.id, status: "待审批" }, select: { id: true, approverId: true } });
  if (已有) return 已有;
  const org = await 读组织();
  // 直属上级；没有 → 总管理；总管理也没有 → 系统管理员（不让申请挂死）
  const 上级 = 直属上级of(org, 新建人.id) ?? 总管理of(org, org.成员.get(新建人.id)?.line ?? null, 新建人.id) ?? 系统管理员们(org).find((id) => id !== 新建人.id) ?? null;
  // 取不到任何审批人：不拦、不挂死。台账记一条已批准（decidedById 空 = 系统放行）+ 审计日志一句「无审批人，自动放行」
  const g = await prisma.entRepeatCreateGate.create({ data: { numberValue: 号码值, userId: 新建人.id, payload: JSON.stringify(payload ?? {}).slice(0, 20000), prevAt: 上次, approverId: 上级, ...(上级 ? {} : { status: "已批准", decidedAt: new Date() }) }, select: { id: true } });
  if (!上级) await recordAudit({ user: 新建人, action: "update", entity: "EntRepeatCreateGate", entityId: g.id, summary: "二次新建：无审批人，自动放行", detail: { 号码: 号码值 } });
  if (上级) await notify([上级], { kind: "重复咨询", title: `${新建人.name} 30 天内再次新建同一号码，等你审批`, body: 再建正文(JSON.stringify(payload ?? {}), new Date()), link: `/projects/attach?focus=${g.id}`, key: `repeat-create-gate:${g.id}` });
  return { id: g.id, approverId: 上级 };
}

/** 审批人（或到点后的总管理）批准 / 拒绝；拒绝要写原因（和状态同一条写入，后到的人盖不掉） */
export async function 审二次新建(me: { id: string; name?: string }, gateId: string, 批: boolean, 原因?: string, 附言?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const 因 = 批 ? null : (原因 ?? "").trim();
  if (因 !== null && !hasVisibleText(因)) return { ok: false, error: "请写拒绝原因" };
  if (因 && 因.length > 拒绝原因上限) return { ok: false, error: `原因最多 ${拒绝原因上限} 字` };
  // 通过时可附一句（T-1853）：先判是不是他批，再判字数；超了状态不动
  const 附 = 批 ? 读附言(附言) : null;
  if (附 && !附.ok && (await prisma.entRepeatCreateGate.count({ where: { id: gateId, approverId: me.id, status: "待审批" } }))) return { ok: false, error: 附.error };
  const 话 = 附?.ok ? 附.附言 : "";
  const n = await prisma.entRepeatCreateGate.updateMany({ where: { id: gateId, approverId: me.id, status: "待审批" }, data: { status: 批 ? "已批准" : "已拒绝", rejectReason: 因, decidedById: me.id, decidedAt: new Date() } });
  if (!n.count) return { ok: false, error: "这条审批不是给你的，或已经处理过了" };
  const g = await prisma.entRepeatCreateGate.findUnique({ where: { id: gateId }, select: { userId: true, payload: true, createdAt: true } });
  if (话) await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "update", entity: "EntRepeatCreateGate", entityId: gateId, summary: "二次新建：批准", detail: { 附言: 话 } });
  if (g) await notify([g.userId], { kind: "重复咨询", title: `30 天内再次新建同一号码的申请${批 ? "已批准，可以重新提交新建" : "被拒绝"}`, body: `${再建正文(g.payload, g.createdAt)}${因 ? `；原因：${通知文字打码(因)}` : ""}${附言尾(通知文字打码(话))}`, link: 批 ? "/customers?new=1" : "/projects", key: `repeat-create-gate-done:${gateId}` });
  return { ok: true };
}

/** 钟上：待审批满 24 小时（从提交时刻算）直接转总管理一次（不逐级；没有总管理给系统管理员） */
export async function 扫二次新建超时(现在: Date = new Date()): Promise<number> {
  if (!能力("dedup-trace")) { 记夜扫没跑("二次新建审批"); return 0; }
  await 刷新公司自定日();
  if (在夜里(现在)) return 0; // 夜里到点的等免打扰结束后第一遍再办（E-1786）
  const 们 = await prisma.entRepeatCreateGate.findMany({ where: { status: "待审批" } });
  if (!们.length) return 0;
  const org = await 读组织();
  let 转 = 0;
  for (const g of 们) {
    if (g.escalatedAt) continue; // 只转这一次：之后不再往别处转
    const 起 = g.createdAt;
    if (现在.getTime() - 起.getTime() < 二次新建超时小时 * 60 * 分钟) continue;
    // 第一次超时直接给总管理（不逐级）；总管理自己是审批人 / 没有总管理 → 给系统管理员；已在最顶就不动
    const 总 = 总管理of(org, org.成员.get(g.userId)?.line ?? null, g.userId);
    const 下 = (总 && 总 !== g.approverId ? 总 : null) ?? 系统管理员们(org).find((id) => id !== g.approverId && id !== g.userId) ?? null;
    if (!下 || 下 === g.approverId) continue;
    const n = await prisma.entRepeatCreateGate.updateMany({ where: { id: g.id, status: "待审批", approverId: g.approverId, escalatedAt: g.escalatedAt }, data: { approverId: 下, escalatedAt: 现在 } });
    if (!n.count) continue;
    转++;
    await notify([下], { kind: "重复咨询", title: "同一号码 30 天内再次新建的申请转给你审批（上一位 24 小时没处理）", body: 再建正文(g.payload, g.createdAt), link: `/projects/attach?focus=${g.id}`, key: `repeat-create-gate-up:${g.id}:${下}` });
  }
  return 转;
}
