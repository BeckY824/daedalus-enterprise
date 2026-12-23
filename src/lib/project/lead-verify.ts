/**
 * 企业版线索有效性验证（2026-10-29，P12）：项目停在线索·线索验证时走四步。
 *   1. 销售初判（负责人，能改节点的人）：有效 → 推到 线索推进（照旧走 改节点，门槛照拦）；
 *      还需培育 → 走原来的 MQL 不合格（退回 潜客培育 + 培育计划）；无效 → 要写无效原因，交市场复核。
 *   2. 市场复核（组织里「市场管理」类的人）：判无效 → 结束（线索流失）；判有效 → 回销售终验。
 *   3. 销售终验（负责人）：接受复核 → 推到 线索推进；提交异议（要写说明）→ 交总管理终判。
 *   4. 总管理终判（老板 / 总管理员）：判无效 → 结束；判有效 → 回销售，销售认领继续推，或自己退回公海（算主动退回）。
 * 后台规则「无效线索要市场复核」（默认开）关了、或组织里没有市场管理：销售判无效直接交总管理终判。
 * 判死（市场复核 / 总管理终判判无效）：项目结局记 线索流失（和手动点线索流失同一格「没成」），节点变更留一行带无效原因；
 * 负责人占过额度的（这条线索上有他算数的分配记录，或这条是补发来的）记一个判无效待补（不看配额模式），
 * 下一条自动分配在合格的人里优先补发给他、补发不算本月已分；判无效这条占的名额不退、不加配额（lib/enterprise/invalid-makeup.ts，用户 11-20）。
 * 11-20 之前是「本月配额 +1」（lead-assign.ts 加一条配额，没设配额的不加、不设配额模式下不起作用），已停用。
 * 每一步记一行 EntLeadVerifyLog（谁、何时、判了什么、说明），详情页小时间线读它。不是企业版一律拦，一行不写。
 */
import { 额度话 } from "@/lib/enterprise/release-cap";
import { prisma } from "../prisma";
import { 查完再写 } from "../check-then-write";
import { 看全部 } from "../team-scope"; import { 分段查 } from "../sql-chunk";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 企业版 } from "@/lib/enterprise/switch";
import { 读组织, 管理员类别们of, 能市场复核, 市场复核要读的, type 复核看的项目, type 组织 } from "@/lib/enterprise/org";
import { 市场复核人们, 是系统管理员of, 初判代判者, 是市场成员of } from "@/lib/enterprise/org-core";
import { 同名们 } from "./stage-dict";
import { 是仅记录用 } from "./system-created";
import { 系统 } from "./timeout";
import { 规则开着 } from "@/lib/enterprise/rules";
import { 读市场成员们 } from "@/lib/enterprise/market-db";
import { 可选项, 选的原因 } from "@/lib/enterprise/dict"; import { 挡字段 } from "@/lib/enterprise/field-perm";
import { 核无效原因附件, 挂无效凭证, 凭证无效话, 要附件佐证 } from "@/lib/enterprise/invalid-attach-gate";
import { 待复核带凭证 } from "@/lib/enterprise/invalid-proof-view"; import { 占过名额 } from "@/lib/enterprise/lead-assign";
import { 记补位 } from "@/lib/enterprise/invalid-makeup";
import { 改项目节点 } from "./node-write";
import { 客户状态自动, 跟着项目重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 改节点, 能改节点, 放回公海 } from "./db";
import { 是总管理 } from "@/lib/enterprise/permissions";
import { 待分配占位, 待分配不能动 } from "@/lib/enterprise/await-assign";
import { 判MQL, MQL合格去 } from "./mql";
import { 有效线索节点 } from "./stage-gates";
import { 生效组织规则 } from "./org-rules-store";
import { 原因上限 } from "./nodes";
import { 市场判定步 } from "@/lib/enterprise/market-judge-core";
import { 补项目去 } from "./customer-detail-direct";
import { 步叫法, 痕备注 } from "./lead-verify-words";
import { 被并项目拦 } from "@/lib/enterprise/project-merge-guard";

export type 谁 = { id: string; role: string };
export type 结果 = { ok: true; 自动推到?: string[] } | { ok: false; error: string };

export type 待哪步 = "市场复核" | "销售终验" | "总管理终判" | "销售认领";
export type 验证步 = "销售初判" | 待哪步;
/** 痕里的步：四步之外还有撤回验证 */
type 痕步 = 验证步 | "撤回验证";
export const 说明上限 = 原因上限;
const 开不了 = { ok: false as const, error: "线索验证只在企业版有" };
const 作废 = { ok: false as const, error: "这条线索已经不在「线索验证」了（可能改了进程、点了结局或回了公海），这次复核作废，刷新看看" };
/** 同一步两个人前后脚判（X-81，M-线索-02）：后到的写不进去，回这句，不盖先到的 */
export const 判过了 = { ok: false as const, error: "这条线索已被别人判过，刷新看看" };

/** 组织里有没有在职的「市场管理」 */
export function 有市场管理(org: 组织): boolean {
  for (const id of org.成员.keys()) if (管理员类别们of(org, id).has("市场管理")) return true;
  return false;
}

/** 销售判无效交给谁：规则开着且组织里有市场管理 → 市场复核，不然 → 总管理终判 */
export async function 无效交给(org: 组织): Promise<"市场复核" | "总管理终判"> {
  return (await 规则开着("市场复核")) && 有市场管理(org) ? "市场复核" : "总管理终判";
}

/** 存着「市场复核」但规则后来关了、或市场管理都走了：按总管理终判算，不让它卡死 */
export function 实际待(存的: string | null, 交给: "市场复核" | "总管理终判"): 待哪步 | null {
  if (!存的) return null;
  return 存的 === "市场复核" && 交给 !== "市场复核" ? "总管理终判" : (存的 as 待哪步);
}

/**
 * 创建人是销售（业务角色 销售成员 / 销售管理）：线索验证初判即终判（11-01 定）——判有效、判无效都不再走市场复核、总管理终判，
 * 直接按销售初判算最终结果。创建人不在组织里了（离职）按不是算，照旧走复核；
 * 创建人算市场成员（市场部门里的、逐人设的）也按不是算——角色挂着销售、人在市场试岗的照旧走复核
 */
export function 创建人是销售(org: 组织, creatorId: string, 市场: ReadonlySet<string> = new Set()): boolean {
  if (市场.has(creatorId)) return false;
  const 们 = org.成员.get(creatorId)?.角色们 ?? [];
  return 们.includes("sales") || 们.includes("sales_mgr");
}

/** 这一步谁能拍板。销售两步看 能改节点（企业版只有负责人本人，C2）；市场复核给建线索的人或他的直属市场管理（11-05，能市场复核）；
 *  总管理终判给老板、总管理员。待分配期间占着负责人一格的建的人不能初判、终验、认领（P-转-21、X-68） */
export function 能拍板(me: 谁, 步: 验证步, p: 复核看的项目 & { pooledAt?: Date | null; awaitAssignAt?: Date | null }, org: 组织): boolean {
  if (步 === "市场复核") return 能市场复核(org, me.id, p);
  if (步 === "总管理终判") return 是总管理(me, org);
  return 能改节点(me, p, org) && !待分配占位(me, p);
}
export const 拍不了: Record<验证步, string> = {
  销售初判: "只有项目负责人、老板或主管能判这条线索",
  市场复核: "只有建这条线索的市场成员或他的直属市场管理能复核；找不到的按客户创建人、无主线索复核人、系统管理员的顺序交",
  销售终验: "只有项目负责人、老板或主管能确认",
  总管理终判: "只有老板或总管理员能最终确认",
  销售认领: "只有项目负责人、老板或主管能认领",
};

export const 字 = (v: unknown, 上限: number) => (typeof v === "string" ? v.trim().slice(0, 上限) : "");

type 项目基 = { source?: string | null; id: string; name: string; phase: string; node: string; result: string | null; ownerId: string; creatorId: string; pooledAt: Date | null; awaitAssignAt: Date | null; customerId: string };
type 项目 = 项目基 & Pick<复核看的项目, "customer">;
// 客户创建人：市场复核找人要它（org-core 市场复核人们 第 2 步）
const 项目列 = { source: true, id: true, name: true, phase: true, node: true, result: true, ownerId: true, creatorId: true, pooledAt: true, awaitAssignAt: true, customerId: true, customer: 市场复核要读的.customer } as const;
export const 在验证 = (p: 项目) => p.phase === "线索" && p.node === 有效线索节点 && !p.result && !p.pooledAt;
/** 停在潜客培育（F-079 / E-1290：线索在这里也能直接判无效——销售建的当场结束，其余送市场复核；等复核期间节点不动） */
export const 在潜客培育 = (p: Pick<项目, "phase" | "node" | "result" | "pooledAt">) => p.phase === "线索" && 同名们(p.node).includes("潜客培育") && !p.result && !p.pooledAt;
/** 复核 / 终验 / 终判 / 认领这几步：线索验证里的，或潜客培育里等着的（只有 潜客判无效 会在潜客培育写出等的步，销售初判 / 到期落定 / 代判仍用上面严格的 在验证） */
const 在验证或潜客 = (p: 项目) => 在验证(p) || 在潜客培育(p);
/**
 * 潜客培育 / 线索验证里判无效、终止进程都等于「判无效」（F-079 / E-1290，Even 12-14：没判定不能直接终止）：要不要送审只看 创建人是销售（销售初判 里那一条：销售建的初判即终判、当场结束，其余送 无效交给）。
 * 不适用（照旧）：待分配占位、负责人还是市场成员（市场自己名下没分出去的）、仅记录用的项目（不归线索判定管）
 */
export function 可判无效(org: 组织, p: Pick<项目, "ownerId" | "awaitAssignAt"> & { source?: string | null; phase?: string; node?: string }): boolean {
  return !p.awaitAssignAt && !是市场成员of(org, p.ownerId) && !是仅记录用(p);
}


/** 读项目 + 验证状态 + 现在实际等哪步（看全部：复核的人多半看不到这位销售的项目） */
export async function 读当前(projectId: unknown) {
  const id = String(projectId ?? "");
  const [p, v, org] = await 看全部(() => Promise.all([
    prisma.project.findUnique({ where: { id }, select: 项目列 }),
    prisma.entLeadVerify.findUnique({ where: { projectId: id } }),
    读组织(),
  ]));
  const 交给 = await 无效交给(org);
  // 合并客户第二批 2a：被并掉的项目 30 天内不能改判（要动先撤回合并）
  const 已并入 = p ? await 被并项目拦(prisma, p.id) : null;
  // E-1006：初判是代判的，复核名单排除代判人（不自问自答）
  return { p: p && { ...p, 代判人: 初判代判者(v) }, v, org, 交给, 待: 实际待(v?.pending ?? null, 交给), 已并入 };
}

/** 新一轮初判把上一轮的复核、终验、终判都清掉（项目退回去又走到线索验证会再判一次） */
export const 清空 = {
  reviewResult: null, reviewNote: null, reviewedById: null, reviewedAt: null,
  salesAck: null, disputeNote: null, ackedAt: null,
  finalResult: null, finalNote: null, finalById: null, finalAt: null,
};

/** 撤回验证、潜客培育里复核有效后回到「还没验证」的原样（初判那几格都清掉，痕里照留） */
const 回原样 = { ...清空, verdict: "暂未判定", pending: null, invalidReason: null, verifyNote: null, verifiedById: null, verifiedAt: null };

/** 判的人核步骤时读到的验证状态（没有这一行 = null）。写的时候拿它当条件：这期间别人判过，pending / updatedAt 就变了 */
type 读到 = { pending: string | null; updatedAt: Date } | null;
export const 快照 = (v: { pending: string | null; updatedAt: Date } | null): 读到 => (v ? { pending: v.pending, updatedAt: v.updatedAt } : null);
type 事务 = Parameters<Parameters<typeof 查完再写>[0]>[0];

/**
 * 在事务里抢这一步（X-81）：只有验证状态还是核的时候读到的那样（等的步没变、没被别人写过）才写，命中 0 行 = 别人先判了。
 * 没有这一行的（第一次初判）：事务里再看一眼，已经有了就是别人先建的
 */
export async function 抢这一步(tx: 事务, projectId: string, 读: 读到, data: Record<string, unknown>): Promise<boolean> {
  if (!读) {
    if (await tx.entLeadVerify.findUnique({ where: { projectId }, select: { projectId: true } })) return false;
    await tx.entLeadVerify.create({ data: { projectId, ...data } });
    return true;
  }
  const r = await tx.entLeadVerify.updateMany({ where: { projectId, pending: 读.pending, updatedAt: 读.updatedAt }, data });
  return r.count === 1;
}

/** 项目已经不在线索验证了：是别人这一步先判死的（验证状态跟着变了）回「已被别人判过」，不然（改了进程、点了结局、回了公海）照旧作废 */
async function 不在验证(tx: 事务, projectId: string, 读: 读到) {
  const 还在 = 读
    ? await tx.entLeadVerify.count({ where: { projectId, pending: 读.pending, updatedAt: 读.updatedAt } })
    : 1 - (await tx.entLeadVerify.count({ where: { projectId } }));
  return 还在 ? 作废 : 判过了;
}

/**
 * 写验证状态 + 痕，一个事务：先抢这一步，抢不到回「已被别人判过」、一行不写。
 * 核项目：这一步前面没推进程的（初判交复核、复核判有效、提交异议、终判判有效），事务里再看一眼项目还在线索验证
 */
export async function 写状态(projectId: string, 读: 读到, data: Record<string, unknown>, 痕: { step: 痕步; verdict: string; reason?: string | null; note?: string | null; userId: string }, 核项目 = false, 挂?: 待挂凭证, 潜客 = false): Promise<结果> {
  return 凭证抢失败转话(() => 看全部(() => 查完再写(async (tx) => {
    if (核项目) {
      const p = await tx.project.findUnique({ where: { id: projectId }, select: 项目列 });
      if (!p || !(潜客 ? 在潜客培育(p) : 在验证或潜客(p))) return 不在验证(tx, projectId, 读);
    }
    if (!(await 抢这一步(tx, projectId, 读, data))) return 判过了;
    await 抢到后挂凭证(tx, 挂);
    await tx.entLeadVerifyLog.create({ data: { projectId, ...痕, reason: 痕.reason ?? null, note: 痕.note || null } });
    return { ok: true as const };
  })));
}

/**
 * 判死：项目结局 线索流失（closedAt）、节点变更一行、验证状态 无效线索、占过额度的负责人记 1 个判无效待补。都在一个事务里，项目先被人动了就作废。
 * 先抢这一步（X-81）：别人先判过（复核判了有效、另一位也判了无效、初判已交了复核）回「已被别人判过」，项目一点不动——
 * 原来先改项目再核，核不过 return 了事务照样提交，项目白白流失。
 * 销售初判直接判死（创建人是销售）：带上这次的无效原因，不加配额——不是分来的线索，不补名额
 * 到期 = 验证时限到期自动落定：原因写「等X超过时限，按上一步判定无效」，不写成像是 X 这个人判的
 */
export async function 判死(me: 谁, projectId: string, 读: 读到, 步: "销售初判" | "市场复核" | "总管理终判", 说明: string, 段: Record<string, unknown>, 到期 = false, 挂?: 待挂凭证): Promise<结果> {
  const 状态开 = await 客户状态自动();
  return 凭证抢失败转话(() => 看全部(() => 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: 项目列 });
    if (!p || !在验证或潜客(p)) return 不在验证(tx, projectId, 读);
    const v = await tx.entLeadVerify.findUnique({ where: { projectId }, select: { invalidReason: true } });
    if (!(await 抢这一步(tx, projectId, 读, { ...段, verdict: "无效线索", finalResult: "无效线索", pending: null }))) return 判过了;
    await 抢到后挂凭证(tx, 挂);
    const 现在 = new Date();
    const 无效原因 = 步 === "销售初判" ? (段.invalidReason as string) : v?.invalidReason;
    const 原因 = [无效原因 ? `无效原因：${无效原因}` : "", 步 === "销售初判" ? "负责人判无效（项目是销售建的，负责人判的就是最终结果）" : 到期 ? `等${步}超过时限，按上一步判定无效` : `${步}判无效`, 说明].filter(Boolean).join("；").slice(0, 原因上限);
    // 写结局 + 提成 + 留痕走收口（2C 批 2）；补位（下面）、客户状态（事务尾）留在这里，顺序同迁移前
    await 改项目节点(tx, {
      projectId: p.id, 从: { phase: p.phase, node: p.node, result: null }, 到: { phase: p.phase, node: p.node, result: "线索流失" },
      操作人: me, 另写: { closedAt: 现在 }, 留痕: { userId: me.id, reason: 原因 },
    });
    await tx.entLeadVerifyLog.create({ data: { projectId, step: 步, verdict: "无效", reason: 步 === "销售初判" ? 无效原因 : null, note: 说明 || null, userId: me.id } });
    // 补（M-线索-02，用户 11-20 改）：最终判无效、现负责人在这条线索上占过名额（或这条本身是补发来的）→ 记 1 个判无效待补，
    // 下一条自动分配优先补发给他、补发那条不算本月已分（invalid-makeup.ts）。判无效这条原来占的名额不退：分配记录照算、不再加配额（原来的「本月配额 +1」停用，免得补两次）
    if (步 !== "销售初判" && (await 占过名额(tx, p.id, p.ownerId))) await 记补位(tx, p.ownerId, p.id, 现在);
    await 跟着项目重算(tx, 状态开, [p.customerId]);
    return { ok: true as const };
  })));
}

/** 初判无效时要挂的凭证：核无效原因 只读核对过，真正占用放到 抢这一步 成功之后、同一个事务里 */
export type 待挂凭证 = { 凭证id: string; 客户: string; 用户: string; 项目: string; 原因: string } | undefined;
class 凭证抢失败 extends Error {}
async function 抢到后挂凭证(tx: 事务, 挂: 待挂凭证) {
  if (!挂) return;
  // 抢不到（别处同时用了）：抛出让整个事务回滚，抢这一步写的验证状态也撤掉
  if (!(await 挂无效凭证(tx, 挂.凭证id, 挂.客户, 挂.用户, 挂.项目, 挂.原因))) throw new 凭证抢失败();
}
async function 凭证抢失败转话(fn: () => Promise<结果>): Promise<结果> {
  try { return await fn(); } catch (e) { if (e instanceof 凭证抢失败) return { ok: false, error: 凭证无效话 }; throw e; }
}

function 凭证id字段(原因: string, 凭证: unknown): { 凭证id?: string } {
  return 要附件佐证(原因) && typeof 凭证 === "string" && 凭证 ? { 凭证id: 凭证 } : {};
}

function 选项(客户: string, 凭证: unknown, 用户: string, 项目: string) {
  return { 凭证: typeof 凭证 === "string" && 凭证 ? { [客户]: 凭证 } : null, 用户, 项目, 只核: true };
}

/** 无效原因：字典里有启用的无效原因就得从里面选（「其他」要写一句）；字典空着（没配）写一句也行（字数上限看组织规则，默认不设） */
export async function 核无效原因(v: unknown, customerId: string, 凭证: unknown, 用户: string, 项目: string): Promise<{ ok: true; 值: string; 凭证id?: string } | { ok: false; error: string }> {
  const 写的 = 字(v, Infinity);
  if (!写的) return { ok: false, error: "判无效要选或写一个无效原因" };
  if (!(await 可选项("invalid")).length) {
    // 自由写的字数上限按组织规则（M-节点-03）：数据交接期默认不设，管理员设了才拦（原来写死 200、超了悄悄截掉）
    const 上限 = (await 生效组织规则()).阶段.无效原因上限;
    if (上限 !== null && 写的.length > 上限) return { ok: false, error: `无效原因最多 ${上限} 个字` };
    const 空典附件错 = await 核无效原因附件(写的, [customerId], undefined, 选项(customerId, 凭证, 用户, 项目));
    if (空典附件错) return { ok: false, error: 空典附件错 };
    return { ok: true, 值: 写的, ...凭证id字段(写的, 凭证) };
  }
  const 选 = await 选的原因("invalid", 写的);
  if (!选.ok) return 选;
  const 附件错 = await 核无效原因附件(选.值, [customerId], undefined, 选项(customerId, 凭证, 用户, 项目));
  if (附件错) return { ok: false, error: 附件错 };
  return { ok: true, 值: 选.值 ?? 写的, ...凭证id字段(选.值 ?? 写的, 凭证) };
}

export type 初判 = "有效" | "无效" | "还需培育";

/** 1. 销售初判 */
export async function 销售初判(
  me: 谁, projectId: string, 判: 初判,
  附: { invalidReason?: unknown; 凭证?: unknown; verifyNote?: unknown; 下一步时间?: string | null; 计划内容?: string | null } = {},
  now: Date = new Date(),
): Promise<结果> {
  if (!企业版()) return 开不了;
  if (判 !== "有效" && 判 !== "无效" && 判 !== "还需培育") return { ok: false, error: "请选有效、无效或还需培育" };
  const { p, v, org, 待, 已并入 } = await 读当前(projectId);
  const 读 = 快照(v);
  if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (已并入) return { ok: false, error: 已并入 };
  // F-079 / E-1290：线索停在潜客培育也能直接判无效（销售建的当场结束，其余送复核；只判无效，不查节点必填 / 有效沟通，节点不动，交复核）；别的判法、别的线索仍只在线索验证
  const 潜客 = 在潜客培育(p);
  if (潜客 ? 判 !== "无效" || !可判无效(org, p) : !在验证(p)) return { ok: false, error: `只有停在「${有效线索节点}」的线索能判` };
  if (待) return { ok: false, error: `这条线索在等${步叫法[待] ?? 待}，不用再判` };
  if (待分配占位(me, p)) return { ok: false, error: 待分配不能动 };
  if (!能拍板(me, "销售初判", p, org)) return { ok: false, error: 拍不了.销售初判 };
  const 说明 = 字(附.verifyNote, 说明上限);
  const 验证人 = { verifiedById: me.id, verifiedAt: now, verifyNote: 说明 || null };
  if (判 === "有效") {
    // 先推进程（门槛不过什么都不写），推成了再记
    const r = await 改节点(me, p.id, { phase: "线索", node: MQL合格去 }, undefined, { 验证放行: true, 入口: "线索验证判定" });
    if (!r.ok) return r;
    const w = await 写状态(p.id, 读, { ...清空, ...验证人, invalidReason: null, verdict: "有效线索", finalResult: "有效线索", pending: null }, { step: "销售初判", verdict: "有效", note: 说明, userId: me.id });
    if (!w.ok) return w;
    return { ok: true, ...(r.自动推到 ? { 自动推到: r.自动推到 } : {}) };
  }
  if (判 === "还需培育") {
    // 隐藏潜客培育（M-节点-12 ④）：不能回潜客培育，用跟进计划 / 待办代替
    if ((await 生效组织规则()).阶段.隐藏潜客培育 === true) return { ok: false, error: "已隐藏潜客培育，不能选「还需培育」：请建一条跟进计划或待办，之后再判" };
    const r = await 判MQL(me, p.id, false, 附.下一步时间, now, 附.计划内容);
    if (!r.ok) return r;
    return 写状态(p.id, 读, { ...清空, ...验证人, invalidReason: null, verdict: "暂未判定", pending: null }, { step: "销售初判", verdict: "还需培育", note: 说明 || 字(附.计划内容, 说明上限), userId: me.id });
  }
  // 判无效 = 把线索结局改成流失（当场结束或送复核）：和 改节点 同一格字段权限「商机阶段」（T-0870）。页面终止、判无效、首页 AI 都落到这里；
  // 判有效 / 还需培育 经 改节点 自己查；市场复核、终判是审批，代判是替人判，不查这一格
  const 挡 = await 挡字段(me.id, ["商机阶段"]);
  if (挡) return { ok: false, error: 挡 };
  const 原因 = await 核无效原因(附.invalidReason, p.customerId, 附.凭证, me.id, p.id);
  if (!原因.ok) return 原因;
  const 挂: 待挂凭证 = 原因.凭证id ? { 凭证id: 原因.凭证id, 客户: p.customerId, 用户: me.id, 项目: p.id, 原因: 原因.值 } : undefined;
  if (创建人是销售(org, p.creatorId, await 读市场成员们(org))) return 判死(me, p.id, 读, "销售初判", 说明, { ...清空, ...验证人, invalidReason: 原因.值 }, false, 挂);
  const 交给 = await 无效交给(org);
  return 写状态(p.id, 读, { ...清空, ...验证人, invalidReason: 原因.值, verdict: "初验无效", pending: 交给 }, { step: "销售初判", verdict: "无效", reason: 原因.值, note: 说明, userId: me.id }, true, 挂, 潜客);
}

/** 复核两步（市场复核、总管理终判）共用：先核是不是轮到这一步、这人能不能拍板 */
async function 核复核(me: 谁, projectId: string, 步: "市场复核" | "总管理终判") {
  if (!企业版()) return 开不了;
  const { p, v, org, 待, 已并入 } = await 读当前(projectId);
  if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
  if (已并入) return { ok: false as const, error: 已并入 };
  if (待 !== 步) return { ok: false as const, error: 待 ? `这条线索现在等的是${步叫法[待] ?? 待}，不是${步叫法[步]}` : "这条线索没在等复核，刷新看看" };
  if (!在验证或潜客(p)) return 作废;
  if (!能拍板(me, 步, p, org)) return { ok: false as const, error: 拍不了[步] };
  return { ok: true as const, p, 读: 快照(v) };
}

/** 2. 市场复核：有效 → 回销售终验；无效 → 判死 */
export async function 市场复核(me: 谁, projectId: string, 有效: boolean, reviewNote?: unknown): Promise<结果> {
  const 核 = await 核复核(me, projectId, "市场复核");
  if (!核.ok) return 核;
  const 说明 = 字(reviewNote, 说明上限);
  const 段 = { reviewResult: 有效 ? "有效" : "无效", reviewNote: 说明 || null, reviewedById: me.id, reviewedAt: new Date() };
  if (!有效) return 判死(me, 核.p.id, 核.读, "市场复核", 说明, 段);
  return 写状态(核.p.id, 核.读, { ...段, pending: "销售终验" }, { step: "市场复核", verdict: "有效", note: 说明, userId: me.id }, true);
}

/** 4. 总管理终判：有效 → 等销售认领或退回公海；无效 → 判死 */
export async function 总管理终判(me: 谁, projectId: string, 有效: boolean, finalNote?: unknown): Promise<结果> {
  const 核 = await 核复核(me, projectId, "总管理终判");
  if (!核.ok) return 核;
  const 说明 = 字(finalNote, 说明上限);
  const 段 = { finalNote: 说明 || null, finalById: me.id, finalAt: new Date() };
  if (!有效) return 判死(me, 核.p.id, 核.读, "总管理终判", 说明, 段);
  // 停在潜客培育的（F-079）：终判有效 ≠ 有效线索，不进「有效线索」的叫法，认领后留在潜客培育继续跟
  const 潜客 = 在潜客培育(核.p);
  return 写状态(核.p.id, 核.读, { ...段, ...(潜客 ? { verdict: "暂未判定", finalResult: null } : { verdict: "有效线索", finalResult: "有效线索" }), pending: "销售认领" }, { step: "总管理终判", verdict: "有效", note: 说明, userId: me.id }, true);
}

/** 销售两步（终验、认领）共用的核 */
async function 核销售(me: 谁, projectId: string, 步: "销售终验" | "销售认领") {
  if (!企业版()) return 开不了;
  const { p, v, org, 待, 已并入 } = await 读当前(projectId);
  if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
  if (已并入) return { ok: false as const, error: 已并入 };
  if (待 !== 步) return { ok: false as const, error: 待 ? `这条线索现在等的是${步叫法[待] ?? 待}` : "这条线索没在等你处理，刷新看看" };
  if (!在验证或潜客(p)) return 作废;
  if (待分配占位(me, p)) return { ok: false as const, error: 待分配不能动 };
  if (!能拍板(me, 步, p, org)) return { ok: false as const, error: 拍不了[步] };
  return { ok: true as const, p, 读: 快照(v), 潜客终判有效: v?.verdict === "暂未判定" };
}

/** 3. 销售终验：接受复核 → 推到 线索推进；提交异议（要写说明）→ 交总管理终判 */
export async function 销售终验(me: 谁, projectId: string, 接受: boolean, disputeNote?: unknown): Promise<结果> {
  const 核 = await 核销售(me, projectId, "销售终验");
  if (!核.ok) return 核;
  const 说明 = 字(disputeNote, 说明上限);
  if (接受) {
    // 停在潜客培育的（F-079）：接受复核 = 清掉等的步、留在潜客培育继续跟，不推进、不查必填、不算有效线索
    if (在潜客培育(核.p)) return 写状态(核.p.id, 核.读, 回原样, { step: "销售终验", verdict: "接受复核", note: 说明, userId: me.id }, true);
    const r = await 改节点(me, 核.p.id, { phase: "线索", node: MQL合格去 }, undefined, { 验证放行: true, 入口: "线索验证判定" });
    if (!r.ok) return r;
    const w = await 写状态(核.p.id, 核.读, { salesAck: "接受复核", ackedAt: new Date(), verdict: "有效线索", finalResult: "有效线索", pending: null }, { step: "销售终验", verdict: "接受复核", note: 说明, userId: me.id });
    if (!w.ok) return w;
    return { ok: true, ...(r.自动推到 ? { 自动推到: r.自动推到 } : {}) };
  }
  if (!说明) return { ok: false, error: "提交异议要写一句为什么还认为无效" };
  return 写状态(核.p.id, 核.读, { salesAck: "提交异议", disputeNote: 说明, ackedAt: new Date(), pending: "总管理终判" }, { step: "销售终验", verdict: "提交异议", note: 说明, userId: me.id }, true);
}

/** 总管理判有效之后：认领继续 → 推到 线索推进；退回公海 → 放回公海（不带原因 = 主动退回，客户退回次数 +1） */
export async function 销售认领(me: 谁, projectId: string, 继续: boolean): Promise<结果> {
  const 核 = await 核销售(me, projectId, "销售认领");
  if (!核.ok) return 核;
  if (继续) {
    if (在潜客培育(核.p)) return 写状态(核.p.id, 核.读, 回原样, { step: "销售认领", verdict: "认领继续", userId: me.id }, true);
    const r = await 改节点(me, 核.p.id, { phase: "线索", node: MQL合格去 }, undefined, { 验证放行: true, 入口: "线索验证判定" });
    if (!r.ok) return r;
    // 总管理在潜客培育里终判有效（验证行停在「暂未判定」）、认领前项目被挪到线索验证的：认领时补写成有效线索，别停在「暂未验证」
    const w = await 写状态(核.p.id, 核.读, { pending: null, ...(核.潜客终判有效 ? { verdict: "有效线索", finalResult: "有效线索" } : {}) }, { step: "销售认领", verdict: "认领继续", userId: me.id });
    if (!w.ok) return w;
    return { ok: true, ...(r.自动推到 ? { 自动推到: r.自动推到 } : {}) };
  }
  // 进公海那一笔把验证状态清了（进公海清验证，9f）：这一步只留痕，时间记在放回之前，排在「进公海清验证」那行前面
  const 时 = new Date();
  const r = await 放回公海(me, 核.p.id, undefined, { 验证放行: true });
  if (!r.ok) return r;
  // E-612：今天已超 20 条，挂了待审批，批准时再放、再记这一步
  if ("待审批" in r) return { ok: false, error: 额度话.项目已提交(r.归) };
  await 看全部(() => prisma.entLeadVerifyLog.create({ data: { projectId: 核.p.id, step: "销售认领", verdict: "退回公海", userId: me.id, at: 时 } }));
  return { ok: true };
}

/** 验证时限到期自动落定写进变更历史 / 验证记录的话（P-线索-05） */
export const 到期落定话 = "验证时限到期自动落定";

/** 这一步现在谁被等着（P-线索-05 提醒、通知用）：市场复核 = 能复核的人们；销售终验 = 负责人；总管理终判 = 系统管理员们 */
export async function 被等的人们(projectId: string, 步: "市场复核" | "销售终验" | "总管理终判"): Promise<string[]> {
  const { p, org } = await 读当前(projectId);
  if (!p) return [];
  if (步 === "销售终验") return [p.ownerId];
  if (步 === "市场复核") return 市场复核人们(org, p);
  return [...org.成员.keys()].filter((id) => 是系统管理员of(org, id));
}

/**
 * 验证时限到期自动落定（P-线索-05）：按链上最近一次判定落定，写来源「验证时限到期自动落定」。
 *   市场复核 / 总管理终判在等 = 上一步是销售初判无效（或销售异议）→ 按无效判死（照常记判无效待补）；
 *   销售终验在等 = 上一步是市场复核有效 → 按接受复核落定（推到线索推进）。
 * 只落「现在还在等这一步」的：别人先判了回「已被别人判过」、一行不写
 * 销售终验这步被改节点拦下（必填缺、被并……）回 卡住: true（扫描据此只通知负责人一次，不每分钟重试）；别人先判了不算卡住
 */
export async function 到期落定(projectId: string, 步: "市场复核" | "销售终验" | "总管理终判", 现在: Date = new Date()): Promise<结果 & { 卡住?: boolean }> {
  if (!企业版()) return 开不了;
  const { p, v, 待, 已并入 } = await 读当前(projectId);
  if (!p) return { ok: false, error: "这个项目已经不在了" };
  if (已并入) return { ok: false, error: 已并入 };
  if (待 !== 步) return 判过了;
  if (!在验证(p)) return 作废;
  const 读 = 快照(v);
  const 系统人: 谁 = { id: 系统.id, role: "ADMIN" };
  if (步 === "销售终验") {
    // 推进程这一下替负责人做（等的就是他的终验）：系统代推——操作人记「系统」、不写必填拦截、只跳过 能改节点 / 仅上级推 / 字段权限（阶段只读）四道，必填照拦；
    // 抢验证这一步 + 写痕放进改节点的同一个事务（销售中间点了「提交异议」就抢不到、整笔不动，不会出现项目走了、验证还在等总管理）
    const 写 = { salesAck: "接受复核", ackedAt: 现在, verdict: "有效线索", finalResult: "有效线索", pending: null };
    const r = await 改节点(系统人, p.id, { phase: "线索", node: MQL合格去 }, undefined, {
      验证放行: true, 入口: "线索验证判定", 系统代推: true,
      同事务: async (tx) => {
        if (!(await 抢这一步(tx, p.id, 读, 写))) return 判过了;
        await tx.entLeadVerifyLog.create({ data: { projectId: p.id, step: "销售终验", verdict: "接受复核", note: 到期落定话, userId: 系统人.id } });
        return null;
      },
    });
    if (!r.ok) return { ...r, 卡住: r.error !== 判过了.error };
    return { ok: true };
  }
  const 说明 = `${到期落定话}（按上一步判定：无效）`;
  const 段 = 步 === "市场复核"
    ? { reviewResult: "无效", reviewNote: 说明, reviewedById: null, reviewedAt: 现在 }
    : { finalNote: 说明, finalById: null, finalAt: 现在 };
  return 判死(系统人, p.id, 读, 步, 说明, 段, true);
}

/** 撤回验证（X-77「验证中不能改派，要改先撤回验证」）：提交验证的人（初判无效交复核的那位）、系统管理员能撤 */
function 能撤回(me: 谁, v: { pending: string | null; verifiedById: string | null } | null, org: 组织): boolean {
  return !!v?.pending && (v.verifiedById === me.id || 是总管理(me, org));
}

/**
 * 撤回验证：验证中（pending 有值）的线索回到提交验证前（暂未判定、不在等哪步，初判、复核、终验、终判那几格都清掉），
 * 项目本身不动（交复核那一步没动过项目），留一行痕「撤回验证」。之后能改派，也能重新初判。
 * 和别人判同一步前后脚：抢这一步，后到的回「已被别人判过」
 */
export async function 撤回验证(me: 谁, projectId: string): Promise<结果> {
  if (!企业版()) return 开不了;
  // 回收站里的项目也能撤（恢复要换负责人、验证中拦着，回收站那头先撤再恢复）
  return 看已删(() => 撤回这条(me, projectId));
}
async function 撤回这条(me: 谁, projectId: string): Promise<结果> {
  const { p, v, org, 待, 已并入 } = await 读当前(projectId);
  if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (已并入) return { ok: false, error: 已并入 };
  if (!v?.pending || !待) return { ok: false, error: "这条线索没在验证中，不用撤回，刷新看看" };
  if (!能撤回(me, v, org)) return { ok: false, error: "只有提交验证的人或系统管理员能撤回验证" };
  return 写状态(p.id, 快照(v), 回原样, { step: "撤回验证", verdict: "撤回", note: `撤回前等${待}`, userId: me.id });
}

export type 验证痕 = { id: string; step: string; verdict: string; reason: string | null; note: string | null; 谁: string; at: string };
export type 线索验证 = {
  判定: string; 待: 待哪步 | null; 无效原因: string | null;
  复核结果: string | null; 最终结果: string | null;
  /** 负责人终验的结果：接受复核 / 提交异议（没到这步 null） */
  终验: string | null;
  /** 项目创建人是销售：初判即终判，判无效不再交复核（11-01） */
  初判即终判: boolean;
  /** 眼下销售判无效会交给哪一步（规则「市场复核」关了、或没有市场管理 → 总管理终判）；初判弹窗按它说（11-03 D-A4-1） */
  无效交给?: "市场复核" | "总管理终判";
  /** 项目卡「线索验证」右边显示的结果（11-01）：暂未验证 / 初验无效 / 复核有效 / 终验无效 / 有效线索 / 无效线索 */
  叫法: 验证结果叫法;
  /** 我现在能做的：初判 / 终验 / 认领；复核两步在列表的「待复核的线索」里 */
  我能: "初判" | "销售终验" | "销售认领" | "市场复核" | "总管理终判" | null;
  /** 停在潜客培育的线索：初判只能判无效（销售建的当场结束，其余送复核）（F-079 / E-1290）；界面据此只给「无效」 */
  潜客?: boolean;
  /** 这条线索现在点「终止进程」/ 结局改线索流失 = 判无效（停在潜客培育或线索验证、没在等）：值 = 送给谁，销售建的 = 直接结束；界面据此改后果话 */
  终止送复核?: "市场复核" | "总管理终判" | "直接结束";
  /** 组织开了「隐藏潜客培育」：初判不给「还需培育」，用跟进计划 / 待办代替（M-节点-12 ④） */
  隐藏培育?: boolean;
  /** 我能撤回验证（验证中，我是提交验证的人或系统管理员，X-77） */
  能撤回?: boolean;
  痕: 验证痕[];
};

/** 详情页读：验证状态 + 时间线 + 我现在能做哪一步。不是企业版 null */
export async function 读线索验证(me: 谁, p: 项目基): Promise<线索验证 | null> {
  if (!企业版()) return null;
  const [v, 痕, org, 客创] = await 看全部(() => Promise.all([
    prisma.entLeadVerify.findUnique({ where: { projectId: p.id } }),
    prisma.entLeadVerifyLog.findMany({ where: { projectId: p.id, step: { not: 市场判定步 } }, orderBy: { at: "asc" } }),
    读组织(),
    // 调用方给的项目不带客户创建人：市场复核找人要它（org-core 市场复核人们 第 2 步），这里补读
    prisma.customerCreator.findUnique({ where: { customerId: p.customerId }, select: { userId: true } }),
  ]));
  const 带客创 = { ...p, customer: { creator: 客创 }, 代判人: 初判代判者(v) };
  const 交给 = await 无效交给(org);
  const 待 = 实际待(v?.pending ?? null, 交给);
  // 还没有验证留痕的（多数项目）不查人名：空的 IN 也要往返一次库（客户详情首屏查询条数，11-24）
  const 名 = new Map(痕.length ? (await prisma.user.findMany({ where: { id: { in: [...new Set(痕.map((l) => l.userId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]) : []);
  let 我能: 线索验证["我能"] = null;
  // 潜客培育里只有「还没在等」的线索给初判（只判无效，销售建的当场结束、其余送复核），别的在潜客培育的线索没有这块
  const 潜客初判 = 在潜客培育(p) && !待 && 可判无效(org, p);
  const 初判即终判 = 创建人是销售(org, p.creatorId, await 读市场成员们(org));
  if (在验证或潜客(p) && (在验证(p) || 潜客初判 || 待)) {
    if (!待) 我能 = 能拍板(me, "销售初判", p, org) ? "初判" : null;
    else 我能 = 能拍板(me, 待, 带客创, org) ? 待 : null;
  }
  const 判定 = v?.verdict ?? "暂未判定";
  const 终验 = v?.salesAck ?? null;
  const 叫法 = 验证结果叫法({ 判定, 待, 终验 });
  return {
    // 最后判成有效线索：当初初判写的无效原因不再挂在结果旁边（痕里照留）
    判定, 待, 无效原因: 叫法 === "有效线索" ? null : v?.invalidReason ?? null, 叫法,
    复核结果: v?.reviewResult ?? null, 最终结果: v?.finalResult ?? null, 终验, 初判即终判, 无效交给: 交给,
    ...(潜客初判 || (在潜客培育(p) && 待) ? { 潜客: true } : {}),
    ...(!待 && (在验证(p) || 在潜客培育(p)) && 可判无效(org, p) ? { 终止送复核: 初判即终判 ? "直接结束" as const : 交给 } : {}), 我能, 隐藏培育: (await 生效组织规则()).阶段.隐藏潜客培育 === true, 能撤回: !!待 && 能撤回(me, v ?? null, org),
    痕: 痕.map((l) => ({ id: l.id, step: l.step, verdict: l.verdict, reason: l.reason, note: 痕备注(l), 谁: 名.get(l.userId) ?? (l.userId === 系统.id ? 系统.name : "已不在的成员"), at: l.at.toISOString() })),
  };
}

export type 待复核项 = {
  projectId: string; 项目: string; 负责人: string; 步: 待哪步;
  无效原因: string | null; 初判说明: string | null; 复核说明: string | null; 异议说明: string | null; 更新于: Date;
  /** 点了去哪：项目页会跳去的最终地址（lib/project/customer-detail-direct.ts 项目链接们，跳转优化 PR-A）；没给 = /projects/<id>，项目页自己判 */
  项目去?: string;
  /** 复核两步：我看得到的客户终止凭证（复核人多半进不了客户页、项目页，T-0876）；没有不带 */
  无效凭证?: { attachmentId: string; name: string }[];
};

/**
 * 首页 AI 要不要给停在潜客培育的线索出复核卡（F-079，T-0870）：和项目页同一规则，正等着我判的才出（null）；没在等的、不归我判的不出，回一句去哪做
 */
export function 潜客不出卡话(项目: string, 验: Pick<线索验证, "待" | "我能"> | null): string | null {
  if (!验?.待) return `「${项目}」在「潜客培育」，现在没有等着判的一步：要判无效，请到项目详情判，或用终止这条线索的建议卡`;
  return 验.我能 ? null : `「${项目}」在等「${步叫法[验.待] ?? 验.待}」，这一步不归你判`;
}

/** 这几条线索里有等着判的一步的（只传本人看得到的项目 id）：首页 AI 先用它筛潜客培育的，没在等的不逐条读验证 */
export const 有等着判的 = async (ids: string[]): Promise<Set<string>> =>
  new Set((await 分段查(ids, (段) => prisma.entLeadVerify.findMany({ where: { projectId: { in: 段 }, pending: { not: null } }, select: { projectId: true } }))).map((v) => v.projectId));

/** 还在等人判的线索验证：线索阶段、没结束、没进公海。页面「待复核的线索」和 AI 查「待谁处理」共用（T-0897） */
export const 在等判的 = () => ({ pending: { not: null }, project: { phase: "线索", OR: [有效线索节点, ...同名们("潜客培育")].map((node) => ({ node })), result: null, pooledAt: null } });

/** 列表顶上的「待复核的线索」：我能拍板的那几条（市场复核、总管理终判，以及我负责的销售终验、销售认领）。不是企业版空 */
export async function 待我复核的(me: 谁): Promise<待复核项[]> {
  if (!企业版()) return [];
  // 凭证、项目去在 看全部 外面算：看不看得到客户要按本人的范围判（同附件地址、同项目页那条跳转）
  return 补项目去(me, await 待复核带凭证(me, await 看全部(async () => {
    const [行, org] = await Promise.all([
      prisma.entLeadVerify.findMany({
        where: 在等判的(),
        include: { project: { select: 项目列 } },
        orderBy: { updatedAt: "asc" },
        take: 200,
      }),
      读组织(),
    ]);
    const 交给 = await 无效交给(org);
    const 人 = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(行.map((v) => v.project.ownerId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const 出: 待复核项[] = [];
    for (const v of 行) {
      const 步 = 实际待(v.pending, 交给);
      if (!步) continue;
      // 销售两步只给负责人本人看（老板、主管在详情页也能代办，列表不堆给他们）
      if (步 === "销售终验" || 步 === "销售认领" ? v.project.ownerId !== me.id : !能拍板(me, 步, { ...v.project, 代判人: 初判代判者(v) }, org)) continue;
      出.push({
        projectId: v.projectId, 项目: v.project.name, 负责人: 人.get(v.project.ownerId) ?? "", 步,
        无效原因: v.invalidReason, 初判说明: v.verifyNote, 复核说明: v.reviewNote, 异议说明: v.disputeNote, 更新于: v.updatedAt,
      });
    }
    return 出;
  })), (r) => r.projectId);
}

export type 验证结果叫法 = "暂未验证" | "初验无效" | "复核有效" | "终验无效" | "有效线索" | "无效线索";
/**
 * 项目卡上「线索验证」右边那个结果（11-01 客户定的六个叫法）：
 * 等复核 = 初验无效；复核判有效、等负责人确认 = 复核有效；负责人提交异议、等最终确认 = 终验无效；
 * 定了的按最终结果（有效线索 / 无效线索）；没判过、还需培育 = 暂未验证
 */
export function 验证结果叫法(v: Pick<线索验证, "判定" | "待" | "终验">): 验证结果叫法 {
  if (v.待 === "市场复核") return "初验无效";
  if (v.待 === "销售终验") return "复核有效";
  if (v.待 === "总管理终判") return v.终验 === "提交异议" ? "终验无效" : "初验无效";
  if (v.判定 === "有效线索") return "有效线索";
  if (v.判定 === "无效线索") return "无效线索";
  if (v.判定 === "初验无效") return "初验无效";
  return "暂未验证";
}
