/**
 * 录音加精（6.3 第三块，12-11；Even E-1201 第三条、E-1205 第一条、E-1207 口径）。
 * 对象：沟通记录上的通话录音附件（Attachment.followUpId，F-跟进-07），不转写。
 * 流程：所有人都能提名（要看得到那条录音）→ 待确认 → 确认人确认时写要点摘要成一条话术（挂场景、定业务线）→ 进话术库（EntScript，来源 = 录音）。
 *
 * 口径集中在这个文件：
 *  - 确认人 = 设置里多选的类别（主管 = 录音所属沟通负责人的直属上级、总管理、销售教练、系统管理员）；还必须看得到那条录音（同附件可见判定）
 *  - 多确认人规则：任一（默认）= 一位确认就算；每位 = 选中的每个类别都要有人确认（一个人同时属于几个类别，一票顶几个）。
 *    「每位」指每个选中的类别各一位，推断、待 Even 核（她原话「每位都要点」没细分是每类还是每个人）
 *  - 主管 = 负责人的直属上级；没有直属上级时照挂靠审批的现行兜底给总管理（没有部门往上找的老办法，11-03 起没了），免得只选「主管」时没人能确认；
 *    连总管理都没有时这一类不要求
 *  - 凑没凑齐的判定只有 凑齐了吗 一个函数（「每位」的语义要改只改这里）；确认 = 同一事务里先锁住提名行、记票、重算，凑齐的那一笔写话术
 *  - 撤销：提名人（待确认时）或系统管理员；驳回：任一位能确认的人，一票即驳回；驳回后不再接受同一录音重新提名，撤销后可以
 *  - 摘取文字（话术标题、正文、提名理由）一律打码号码（通知文字打码，同点评录音）
 *  - 业务线默认 = 录音所属客户的业务线（内贸 / 外贸；暂不分配或空 = 不带默认，确认人必须手选），确认人可改成内贸 / 外贸 / 通用任一；
 *    和默认不同时留痕（话术库同一种审计写法：话术「x」业务线 A → B）
 * 看不到那条沟通记录的人：话术里只给文字，不给来源录音（判定在调用方注入 可见，这里不碰登录态，便于测）
 */
import { prisma } from "@/lib/prisma";
import { recordAudit, type Actor } from "@/lib/audit";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { 是音频 } from "@/lib/attachment-rules";
import type { 组织 } from "./org-core";
import { 有业务角色, 是系统管理员, 能改后台设置, type 谁 } from "./permissions";
import { 实线上级, 总管理of } from "./attach-approval";
import { 通知文字打码, 文件名打码 } from "./notice-mask";
import { 新建话术, 业务线们 } from "./script-lib";
import { 能看这条话术 } from "./script-perm";
import type { 线部门 } from "./assign-line";

/** 录音加精开着：话术库（script-library）和录音加精（recording-star）两个能力开关都显式开才算开，任一关着都不可用 */
export function 录音加精开着(): boolean {
  return 新功能开着(能力表.话术库) && 新功能开着(能力表.录音加精);
}

export const 确认角色们 = ["主管", "总管理", "销售教练", "系统管理员"] as const;
export type 确认角色 = (typeof 确认角色们)[number];
export const 确认人键 = "coach.star.confirmers";
export const 确认规则键 = "coach.star.rule";
export type 确认规则 = "任一" | "每位";
/** 没设置过时的默认：主管、总管理、系统管理员（销售教练是只读角色，不默认放进来；推断，Even 没给默认值） */
export const 默认确认角色: readonly 确认角色[] = ["主管", "总管理", "系统管理员"];
export const 默认确认规则: 确认规则 = "任一";
export const 提名理由上限 = 100;

/** 这条录音上的「主管」：直属上级，没有就按挂靠审批的兜底给总管理（排除负责人自己）；都没有 = null */
export function 主管of(org: 组织, ownerId: string | null): string | null {
  if (!ownerId) return null;
  return 实线上级(org, ownerId) ?? 总管理of(org, org.成员.get(ownerId)?.line ?? null, ownerId);
}

/** 凑齐了没（规则的唯一判定处）：任一 = 有一票就够；每位 = 要凑的每个类别都有票（一个人几类一票顶几个）。没有要凑的类别（每位）= 不算凑齐 */
export function 凑齐了吗(规则: 确认规则, 要: readonly 确认角色[], 已有: readonly 确认角色[]): boolean {
  return 规则 === "任一" ? 已有.length > 0 : 要.length > 0 && 要.every((x) => 已有.includes(x));
}

export type 加精状态 = "待确认" | "已确认" | "驳回" | "撤销";
type 结果<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type 人 = 谁 & Actor;
/** 看不看得到这条录音（调用方按附件可见判定注入） */
export type 可见判 = (attachmentId: string) => Promise<boolean>;

export async function 读确认设置(): Promise<{ 角色: 确认角色[]; 规则: 确认规则 }> {
  const r = await getSetting<unknown>(确认人键);
  const 角色 = Array.isArray(r) ? 确认角色们.filter((x) => r.includes(x)) : [...默认确认角色];
  const g = await getSetting<unknown>(确认规则键);
  return { 角色, 规则: g === "每位" ? "每位" : "任一" };
}

/** 存设置：只有能改后台设置的人（系统管理员）；每次改留审计（前后值） */
export async function 存确认设置(me: 人, org: 组织 | null, 入: { 角色: unknown; 规则: unknown }): Promise<结果> {
  if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改" };
  if (!Array.isArray(入.角色)) return { ok: false, error: "请选确认人" };
  const 角色 = 确认角色们.filter((x) => (入.角色 as unknown[]).includes(x));
  if (!角色.length) return { ok: false, error: "至少选一类确认人" };
  if (入.规则 !== "任一" && 入.规则 !== "每位") return { ok: false, error: "请选多位确认人的规则" };
  const 旧 = await 读确认设置();
  if (旧.规则 === 入.规则 && 旧.角色.join() === 角色.join()) return { ok: true };
  await setSetting(确认人键, 角色);
  await setSetting(确认规则键, 入.规则);
  invalidateSettingsCache();
  await recordAudit({
    user: me, action: "update", entity: "Setting", entityId: 确认人键,
    summary: `录音加精确认人：${旧.角色.join("、")}（${旧.规则}）→ ${角色.join("、")}（${入.规则}）`,
    detail: { 前: 旧, 后: { 角色, 规则: 入.规则 } },
  });
  return { ok: true };
}

/** 我在这条录音上属于哪几类确认人（只算设置里选中的）；ownerId = 那条沟通的负责人 */
export function 我的确认角色(me: 谁, org: 组织 | null, ownerId: string | null, 选中: readonly 确认角色[]): 确认角色[] {
  if (!org) return [];
  const 有: 确认角色[] = [];
  if (选中.includes("主管") && ownerId && 主管of(org, ownerId) === me.id) 有.push("主管");
  if (选中.includes("总管理") && 有业务角色(me, org, "director")) 有.push("总管理");
  if (选中.includes("销售教练") && 有业务角色(me, org, "coach")) 有.push("销售教练");
  if (选中.includes("系统管理员") && 是系统管理员(me, org)) 有.push("系统管理员");
  return 有;
}

/** 这条录音要凑齐的类别：选中的类别里，主管在这条上没人（没有直属上级）就不要求 */
export function 要凑的类别(org: 组织 | null, ownerId: string | null, 选中: readonly 确认角色[]): 确认角色[] {
  return 选中.filter((x) => x !== "主管" || (!!org && !!ownerId && !!主管of(org, ownerId)));
}

export type 进度 = { 规则: 确认规则; 已有: 确认角色[]; 还差: 确认角色[]; 我是最后一票: boolean; 我能确认: boolean; 我已投: boolean };

/** 一条提名当前的确认进度，以及我点确认会不会正好凑齐 */
export async function 算进度(me: 谁, org: 组织 | null, 星: { id: string; followUpId: string }): Promise<进度> {
  const 设 = await 读确认设置();
  const f = await prisma.followUp.findFirst({ where: { id: 星.followUpId }, select: { ownerId: true } });
  const 属 = 我的确认角色(me, org, f?.ownerId ?? null, 设.角色);
  const 票们 = await prisma.entRecordingStarVote.findMany({ where: { starId: 星.id } });
  const 已有 = 确认角色们.filter((x) => 票们.some((v) => v.roles.split(",").includes(x)));
  const 要 = 要凑的类别(org, f?.ownerId ?? null, 设.角色);
  const 我已投 = 票们.some((v) => v.userId === me.id);
  const 还差 = 设.规则 === "任一" ? [] : 要.filter((x) => !已有.includes(x));
  const 凑齐 = 属.length > 0 && 凑齐了吗(设.规则, 要, [...已有, ...属]);
  return { 规则: 设.规则, 已有, 还差, 我是最后一票: 属.length > 0 && !我已投 && 凑齐, 我能确认: 属.length > 0 && !我已投, 我已投 };
}

async function 读录音(attachmentId: string) {
  const a = await prisma.attachment.findFirst({ where: { id: attachmentId } });
  if (!a?.followUpId || !是音频(a.mime)) return null;
  return a as typeof a & { followUpId: string };
}

export type 按钮状态 = { 状态: 加精状态 | null; 能提名: boolean; 能撤销: boolean; 提名人: string | null; 已提名天: number | null };

/** 录音旁按钮的状态：不是沟通录音 / 看不到 = null（不出按钮） */
export async function 读按钮状态(me: 谁, org: 组织 | null, attachmentId: string, 可见: 可见判): Promise<按钮状态 | null> {
  if (!org) return null;
  const a = await 读录音(attachmentId);
  if (!a || !(await 可见(attachmentId))) return null;
  const s = await prisma.entRecordingStar.findUnique({ where: { attachmentId } });
  const 提名人 = s ? (await prisma.user.findUnique({ where: { id: s.nominatorId }, select: { name: true } }))?.name ?? null : null;
  const 状态 = (s?.status as 加精状态 | undefined) ?? null;
  return {
    状态, 提名人, 已提名天: null,
    能提名: !s || s.status === "撤销",
    能撤销: !!s && s.status === "待确认" && (s.nominatorId === me.id || 是系统管理员(me, org)),
  };
}

export async function 提名(me: 人, org: 组织 | null, attachmentId: string, 理由: string, 可见: 可见判): Promise<结果<{ id: string }>> {
  if (!org) return { ok: false, error: "没有企业版组织" };
  const a = await 读录音(attachmentId);
  if (!a) return { ok: false, error: "只能提名沟通记录上的录音" };
  if (!(await 可见(attachmentId))) return { ok: false, error: "你看不到这条录音" };
  const 说 = 通知文字打码((理由 ?? "").trim());
  if (说.length > 提名理由上限) return { ok: false, error: `提名理由最多 ${提名理由上限} 字` };
  const 有 = await prisma.entRecordingStar.findUnique({ where: { attachmentId } });
  if (有 && 有.status === "待确认") return { ok: false, error: "这条录音已经提名过了，在话术库「待确认」里等确认" };
  if (有 && 有.status === "已确认") return { ok: false, error: "这条录音已经加精、进了话术库" };
  if (有 && 有.status === "驳回") return { ok: false, error: "这条录音提名后被驳回过，不再重复提名" };
  let id: string;
  try {
    if (有) {
      // 撤销过的：同一行回到待确认、旧票清掉，同一事务（改状态成功才清票，清票失败状态跟着回滚）
      const 抢 = await prisma.$transaction(async (tx) => {
        const n = await tx.entRecordingStar.updateMany({ where: { id: 有.id, status: "撤销" }, data: { status: "待确认", nominatorId: me.id, note: 说 || null, decidedById: null, decidedAt: null, rejectNote: null } });
        if (n.count !== 1) return false;
        await tx.entRecordingStarVote.deleteMany({ where: { starId: 有.id } });
        return true;
      });
      if (!抢) return { ok: false, error: "这条录音刚被别人提名了，刷新看看" };
      id = 有.id;
    } else {
      id = (await prisma.entRecordingStar.create({ data: { attachmentId, followUpId: a.followUpId, nominatorId: me.id, note: 说 || null } })).id;
    }
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") return { ok: false, error: "这条录音刚被别人提名了，刷新看看" };
    throw e;
  }
  await recordAudit({ user: me, action: "create", entity: "EntRecordingStar", entityId: id, summary: `提名录音「${文件名打码(a.name)}」加精`, detail: { 附件: attachmentId } });
  return { ok: true, id };
}

export async function 撤销提名(me: 人, org: 组织 | null, starId: string): Promise<结果> {
  const s = await prisma.entRecordingStar.findUnique({ where: { id: starId } });
  if (!s) return { ok: false, error: "这条提名已经不在了，刷新看看" };
  if (!(s.nominatorId === me.id || 是系统管理员(me, org))) return { ok: false, error: "只有提名人或系统管理员能撤销" };
  const n = await prisma.entRecordingStar.updateMany({ where: { id: s.id, status: "待确认" }, data: { status: "撤销" } });
  if (n.count !== 1) return { ok: false, error: "这条提名已经处理过了，刷新看看" };
  await recordAudit({ user: me, action: "update", entity: "EntRecordingStar", entityId: s.id, summary: "撤销录音加精提名" });
  return { ok: true };
}

export async function 驳回提名(me: 人, org: 组织 | null, starId: string, 理由: string, 现在: Date, 可见: 可见判): Promise<结果> {
  const s = await prisma.entRecordingStar.findUnique({ where: { id: starId } });
  if (!s) return { ok: false, error: "这条提名已经不在了，刷新看看" };
  if (!(await 可见(s.attachmentId))) return { ok: false, error: "你看不到这条录音" };
  const p = await 算进度(me, org, s);
  if (!p.我能确认 && !p.我已投) return { ok: false, error: "你不是这条录音的确认人" };
  const 说 = 通知文字打码((理由 ?? "").trim());
  if (说.length > 提名理由上限) return { ok: false, error: `驳回理由最多 ${提名理由上限} 字` };
  const n = await prisma.entRecordingStar.updateMany({ where: { id: s.id, status: "待确认" }, data: { status: "驳回", decidedById: me.id, decidedAt: 现在, rejectNote: 说 || null } });
  if (n.count !== 1) return { ok: false, error: "这条提名已经处理过了，刷新看看" };
  await recordAudit({ user: me, action: "update", entity: "EntRecordingStar", entityId: s.id, summary: "驳回录音加精提名" });
  return { ok: true };
}

export type 摘要入 = { title: string; body: string; sceneId: string | null; bizLine: string | null };

/** 录音所属客户的业务线（内贸 / 外贸）；暂不分配 / 空 = null */
export async function 默认业务线(followUpId: string): Promise<"内贸" | "外贸" | null> {
  const f = await prisma.followUp.findFirst({ where: { id: followUpId }, select: { customerId: true } });
  const c = f?.customerId ? await prisma.customer.findUnique({ where: { id: f.customerId }, select: { bizLine: true } }) : null;
  return c?.bizLine === "内贸" || c?.bizLine === "外贸" ? c.bizLine : null;
}

/**
 * 确认：记一张票；规则凑齐才生成话术（凑齐的那一位写摘要；不是最后一票的人摘要可以空，只记票）。
 * 摘要文字打码号码；业务线必须是内贸 / 外贸 / 通用；和客户业务线默认不同时留痕
 */
export async function 确认提名(me: 人, org: 组织 | null, starId: string, 入: 摘要入, 现在: Date, 可见: 可见判, 设: 线部门 | null = null): Promise<结果<{ 已入库: boolean; scriptId?: string }>> {
  const s = await prisma.entRecordingStar.findUnique({ where: { id: starId } });
  if (!s) return { ok: false, error: "这条提名已经不在了，刷新看看" };
  if (s.status !== "待确认") return { ok: false, error: "这条提名已经处理过了，刷新看看" };
  if (!(await 可见(s.attachmentId))) return { ok: false, error: "你看不到这条录音，不能确认" };
  const p = await 算进度(me, org, s);
  if (p.我已投) return { ok: false, error: "你已经确认过了，等其他确认人" };
  if (!p.我能确认) return { ok: false, error: "你不是这条录音的确认人" };
  const f = await prisma.followUp.findFirst({ where: { id: s.followUpId }, select: { ownerId: true } });
  const 设置 = await 读确认设置();
  const 属 = 我的确认角色(me, org, f?.ownerId ?? null, 设置.角色);
  const 要 = 要凑的类别(org, f?.ownerId ?? null, 设置.角色);
  const 标题 = 通知文字打码((入.title ?? "").trim());
  const 正文 = 通知文字打码((入.body ?? "").trim());
  // 摘要校验：只有凑齐的那一笔需要；校验不过不记票
  const 摘要错 = (): string | null => {
    if (!(业务线们 as readonly string[]).includes(入.bizLine ?? "")) return "请选业务线（内贸 / 外贸 / 通用）";
    // 话术库同一个可见判定：确认人不能把话术放到自己看不到的业务线（通用、自己的线、教练 / 系统管理员不受限）
    if (!能看这条话术(me, org, { bizLine: 入.bizLine }, 设)) return "你不能把话术放到自己看不到的业务线";
    return null;
  };
  if (p.我是最后一票) {
    const 错 = 摘要错();
    if (错) return { ok: false, error: 错 };
  }
  const 默认 = await 默认业务线(s.followUpId);
  // 一个事务：锁提名行（条件更新待确认→待确认，并发的第二笔等第一笔提交后重判）→ 记票 → 重算凑齐 → 凑齐的这一笔建话术并抢状态。任何一步不成就整体回滚
  class 回滚 extends Error { constructor(public 说明: string) { super(说明); } }
  let 结局: { 已入库: false; 还差: 确认角色[] } | { 已入库: true; scriptId: string };
  try {
    结局 = await prisma.$transaction(async (tx) => {
      const 锁 = await tx.entRecordingStar.updateMany({ where: { id: s.id, status: "待确认" }, data: { status: "待确认" } });
      if (锁.count !== 1) throw new 回滚("这条提名已经处理过了，刷新看看");
      if (await tx.entRecordingStarVote.findFirst({ where: { starId: s.id, userId: me.id } })) throw new 回滚("你已经确认过了，等其他确认人");
      await tx.entRecordingStarVote.create({ data: { starId: s.id, userId: me.id, roles: 属.join(",") } });
      const 票们 = await tx.entRecordingStarVote.findMany({ where: { starId: s.id } });
      const 已有 = 确认角色们.filter((x) => 票们.some((v) => v.roles.split(",").includes(x)));
      if (!凑齐了吗(设置.规则, 要, 已有)) return { 已入库: false as const, 还差: 要.filter((x) => !已有.includes(x)) };
      // 凑齐的是这一笔：（并发下前一笔没凑齐、这一笔凑齐的情形）摘要这时才校验
      const 错 = 摘要错();
      if (错) throw new 回滚(错);
      const 试 = await 新建话术(me.id, { title: 标题, body: 正文, sceneId: 入.sceneId, bizLine: 入.bizLine, 来源: { kind: "录音", recordingId: s.attachmentId } }, tx);
      if (!试.ok) throw new 回滚(试.error);
      const n = await tx.entRecordingStar.updateMany({ where: { id: s.id, status: "待确认" }, data: { status: "已确认", decidedById: me.id, decidedAt: 现在, scriptId: 试.id } });
      if (n.count !== 1) throw new 回滚("这条提名刚被别人处理了，刷新看看");
      return { 已入库: true as const, scriptId: 试.id };
    });
  } catch (e) {
    if (e instanceof 回滚) return { ok: false, error: e.说明 };
    if ((e as { code?: string })?.code === "P2002") return { ok: false, error: "你已经确认过了，等其他确认人" };
    throw e;
  }
  // 留痕是旁路（recordAudit 自己吞错、不进事务）：事务提交后再写
  if (!结局.已入库) {
    await recordAudit({ user: me, action: "update", entity: "EntRecordingStar", entityId: s.id, summary: `确认录音加精（${属.join("、")}），还差 ${结局.还差.filter((x) => !属.includes(x)).join("、")}` });
    return { ok: true, 已入库: false };
  }
  await recordAudit({ user: me, action: "create", entity: "EntScript", entityId: 结局.scriptId, summary: `录音加精确认：新建话术「${标题}」，业务线 ${入.bizLine}` });
  if ((默认 ?? "") !== (入.bizLine ?? "")) {
    await recordAudit({ user: me, action: "update", entity: "EntScript", entityId: 结局.scriptId, summary: `话术「${标题}」业务线 ${默认 ?? "（客户未分线）"} → ${入.bizLine}` });
  }
  await recordAudit({ user: me, action: "update", entity: "EntRecordingStar", entityId: s.id, summary: "确认录音加精，已进话术库" });
  return { ok: true, 已入库: true, scriptId: 结局.scriptId };
}

export type 待确认行 = {
  id: string; attachmentId: string; 录音名: string; 提名人: string; 理由: string | null; 提名于: string; 客户: string;
  默认业务线: "内贸" | "外贸" | null; 进度: 进度;
};

/** 待确认页签：我提名的 + 我是确认人的，并且看得到那条录音（看不到的不列）；最近的在前，最多 100 条 */
export async function 查待确认(me: 谁, org: 组织 | null, 可见: 可见判): Promise<待确认行[]> {
  if (!org) return [];
  const 全 = await prisma.entRecordingStar.findMany({ where: { status: "待确认" }, orderBy: { createdAt: "desc" }, take: 300 });
  const 出: 待确认行[] = [];
  for (const s of 全) {
    if (出.length >= 100) break;
    const 进 = await 算进度(me, org, s);
    if (s.nominatorId !== me.id && !进.我能确认 && !进.我已投) continue;
    if (!(await 可见(s.attachmentId))) continue;
    const a = await prisma.attachment.findFirst({ where: { id: s.attachmentId }, select: { name: true } });
    const f = await prisma.followUp.findFirst({ where: { id: s.followUpId }, select: { customerId: true } });
    const c = f?.customerId ? await prisma.customer.findUnique({ where: { id: f.customerId }, select: { name: true } }) : null;
    const u = await prisma.user.findUnique({ where: { id: s.nominatorId }, select: { name: true } });
    出.push({ id: s.id, attachmentId: s.attachmentId, 录音名: 文件名打码(a?.name ?? "录音"), 提名人: u?.name ?? "—", 理由: s.note, 提名于: s.createdAt.toISOString(), 客户: c?.name ?? "—", 默认业务线: await 默认业务线(s.followUpId), 进度: 进 });
  }
  return 出;
}
