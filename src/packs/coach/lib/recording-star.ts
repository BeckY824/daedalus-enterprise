/**
 * 录音加精（6.3 第三块，12-11；Even E-1201 第三条、E-1205 第一条、E-1207 口径）。
 * 对象：沟通记录上的通话录音附件（Attachment.followUpId，F-跟进-07），不转写。
 * 流程：除只读管理员、财务外的人都能提名（销售教练是只读角色但放行；要看得到那条录音）→ 待确认 → 确认人确认时写要点摘要成一条话术（挂场景、定业务线）→ 进话术库（EntScript，来源 = 录音）。
 *
 * 口径集中在这个文件：
 *  - 确认人 = 设置里多选的类别（销售管理、总管理、销售教练、系统管理员）AND 这个人「带」这条录音的负责人（判定只在 我的确认角色 一个函数里，Even E-1210）：
 *      销售管理 = 负责人是他的下级（E-1222：不分虚线实线，下级的下级逐级往下都算，见 下级闭包），不按部门往上找；没填直属上级 = 这一类无人，由总管理 / 系统管理员确认；
 *      总管理 / 系统管理员 = 按其现有可见范围覆盖负责人（条线总管理只管本线，无条线 / 系统管理员全组织）；
 *      销售教练 = 默认不勾（上线时再勾）；勾了的，只覆盖他「带的人」名单内的负责人（教练范围，没设人 = 不覆盖）；确认时的写库放行（加精写），只动 我的确认角色 里教练那一处；
 *    还必须看得到那条录音（同附件可见判定）。没有「每位都要点」：先点先算，一位确认就写话术入库（条件更新保证并发只成一笔）
 *  - 撤销：提名人（待确认时）或系统管理员；驳回：任一位能确认的人，一票即驳回；驳回后不再接受同一录音重新提名，撤销后可以
 *  - 摘取文字（话术标题、正文、提名理由）一律打码号码（通知文字打码，同点评录音）
 *  - 业务线默认 = 录音所属客户的业务线（内贸 / 外贸；暂不分配或空 = 不带默认，确认人必须手选），确认人可改成内贸 / 外贸 / 通用任一；
 *    和默认不同时留痕（话术库同一种审计写法：话术「x」业务线 A → B）
 * 看不到那条沟通记录的人：话术里只给文字，不给来源录音（判定在调用方注入 可见，这里不碰登录态，便于测）
 */
import { 包库带原始 } from "@/lib/pack-db";
import { 读客户, 读沟通原文, 读人员, 读附件 } from "@/lib/pack-read";
import { recordAudit, type Actor } from "@/lib/audit";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { 是音频 } from "@/lib/attachment-rules";
import { 直属上级of, 虚线上级of, type 组织 } from "@/lib/project-core/org-core";
import { 加精写 } from "@/lib/team-scope";
import { 教练范围人们 } from "@/lib/enterprise/coach-scope";
import { 有业务角色, 是系统管理员, 能改后台设置, 只读角色, 是教练, 只读角色话, type 谁 } from "@/lib/enterprise/permissions";
import { 条线范围of } from "@/lib/enterprise/line-viewer";
import { 读理由, 读附言 } from "@/lib/enterprise/reject-reason";
import { 通知文字打码, 文件名打码 } from "@/lib/enterprise/notice-mask";
import { 新建话术, 业务线们 } from "@/packs/coach/lib/script-lib";
import { 录音提名驳回通知, 录音提名通过附言通知 } from "@/lib/enterprise/notice-recording-rejected";
import type { 线部门 } from "@/lib/enterprise/assign-line";

const prisma = 包库带原始("教练");

/** 录音加精开着：话术库（script-library）和录音加精（recording-star）两个能力开关都显式开才算开，任一关着都不可用 */
export function 录音加精开着(): boolean {
  return 新功能开着(能力表.话术库) && 新功能开着(能力表.录音加精);
}

export const 确认角色们 = ["销售管理", "总管理", "销售教练", "系统管理员"] as const;
export type 确认角色 = (typeof 确认角色们)[number];
export const 确认人键 = "coach.star.confirmers";
/** 没设置过时的默认：销售管理、总管理、系统管理员（销售教练是只读角色，不默认放进来；推断，Even 没给默认值） */
export const 默认确认角色: readonly 确认角色[] = ["销售管理", "总管理", "系统管理员"];
export const 提名理由上限 = 100;

export type 加精状态 = "待确认" | "已确认" | "驳回" | "撤销";
type 结果<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type 人 = 谁 & Actor;
/** 看不看得到这条录音（调用方按附件可见判定注入） */
export type 可见判 = (attachmentId: string) => Promise<boolean>;

export async function 读确认设置(): Promise<{ 角色: 确认角色[] }> {
  const r = await getSetting<unknown>(确认人键);
  // 老值「主管」= 现在的「销售管理」（只是改名）
  const 值 = Array.isArray(r) ? r.map((x) => (x === "主管" ? "销售管理" : x)) : null;
  return { 角色: 值 ? 确认角色们.filter((x) => 值.includes(x)) : [...默认确认角色] };
}

/** 存设置：只有能改后台设置的人（系统管理员）；每次改留审计（前后值） */
export async function 存确认设置(me: 人, org: 组织 | null, 入: { 角色: unknown }): Promise<结果> {
  if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改" };
  if (!Array.isArray(入.角色)) return { ok: false, error: "请选确认人" };
  const 角色 = 确认角色们.filter((x) => (入.角色 as unknown[]).includes(x));
  if (!角色.length) return { ok: false, error: "至少选一类确认人" };
  const 旧 = await 读确认设置();
  if (旧.角色.join() === 角色.join()) return { ok: true };
  await setSetting(确认人键, 角色);
  invalidateSettingsCache();
  await recordAudit({
    user: me, action: "update", entity: "Setting", entityId: 确认人键,
    summary: `录音加精确认人：${旧.角色.join("、")} → ${角色.join("、")}`,
    detail: { 前: 旧, 后: { 角色 } },
  });
  return { ok: true };
}

/**
 * 下级闭包（E-1222 录音加精按全部下级，不按线）：沿直属（managerId）+ 虚线两种上级关系反复往下展开，不分虚线实线，去环，不含自己。
 * 只用于录音加精，不改全系统其他可见判定；停用的人不算（同 直属上级of / 虚线上级of）
 */
export function 下级闭包(org: 组织, 我: string): Set<string> {
  const 下面 = new Map<string, string[]>();
  for (const id of org.成员.keys()) {
    for (const up of [直属上级of(org, id), 虚线上级of(org, id)]) if (up) 下面.set(up, [...(下面.get(up) ?? []), id]);
  }
  const 结果 = new Set<string>();
  const 见过 = new Set([我]);
  const 待 = [我];
  while (待.length) {
    for (const b of 下面.get(待.pop()!) ?? []) if (!见过.has(b)) { 见过.add(b); 结果.add(b); 待.push(b); }
  }
  return 结果;
}

/**
 * 我在这条录音上属于哪几类确认人 = 设置里勾了这一类 AND 我「带」这条录音的负责人（能否确认的唯一判定处）；ownerId = 那条沟通的负责人
 */
export function 我的确认角色(me: 谁, org: 组织 | null, ownerId: string | null, 选中: readonly 确认角色[]): 确认角色[] {
  if (!org || !ownerId) return [];
  const 有: 确认角色[] = [];
  if (选中.includes("销售管理") && 有业务角色(me, org, "sales_mgr") && 下级闭包(org, me.id).has(ownerId)) 有.push("销售管理");
  if (选中.includes("总管理") && 有业务角色(me, org, "director")) {
    const 线 = 条线范围of(org, me.id); // 条线总管理只管本线（本人 + 下属 + 这条线的成员）；没设条线 = 全组织
    if (!线 || 线.写人们.includes(ownerId)) 有.push("总管理"); // 确认会写话术库，按写范围；人们 是看范围（E-1228 放宽到混合链）
  }
  // 销售教练（E-1220 审后修）：勾了「销售教练」、且这条录音的负责人在他「带的人」名单内才算（没设人 = 空集合，不覆盖任何人；兼了总管理 / 管理员的不走这里）
  if (选中.includes("销售教练") && 有业务角色(me, org, "coach") && 教练范围人们(org, me.id)?.has(ownerId)) 有.push("销售教练");
  if (选中.includes("系统管理员") && 是系统管理员(me, org)) 有.push("系统管理员");
  return 有;
}

/**
 * 这个人按勾选的类别「真能确认」录音（页面 / 左栏入口用，不看具体哪条）：
 * 销售管理要真有下级（没下级 = 带不到任何录音，不算）、总管理、系统管理员；教练待范围设置做好前不覆盖任何人，不算。
 * 具体哪一条仍由 我的确认角色 判，这里与它同口径（勾了这一类 AND 有这个业务角色，销售管理另要有下级）
 */
export function 是确认人(me: 谁, org: 组织 | null, 选中: readonly 确认角色[]): boolean {
  if (!org) return false;
  if (选中.includes("销售管理") && 有业务角色(me, org, "sales_mgr") && 下级闭包(org, me.id).size > 0) return true;
  if (选中.includes("总管理") && 有业务角色(me, org, "director")) return true;
  // 销售教练：勾了、且设了至少一个人（没设人 = 带不到任何录音，不算，同销售管理没下级）
  if (选中.includes("销售教练") && 有业务角色(me, org, "coach") && (教练范围人们(org, me.id)?.size ?? 0) > 0) return true;
  return 选中.includes("系统管理员") && 是系统管理员(me, org);
}

/**
 * 能进话术库页的「待确认」：加精开着，且是确认人（读设置里勾的类别），或是销售教练（T-0442，只为看自己提名的、撤销自己待确认的：
 * 列表只列他提名的 + 他能确认的，确认 / 驳回仍要是确认人，话术页仍按话术库名单，均不放宽）
 */
export async function 能进待确认(me: 谁, org: 组织 | null): Promise<boolean> {
  if (!录音加精开着()) return false;
  if (org && 是教练(me, org)) return true;
  return 是确认人(me, org, (await 读确认设置()).角色);
}

export type 进度 = { 我能确认: boolean };

/** 我能不能确认这条提名 */
export async function 算进度(me: 谁, org: 组织 | null, 星: { id: string; followUpId: string }): Promise<进度> {
  const 设 = await 读确认设置();
  const f = await 读沟通原文("教练").followUp.findFirst({ where: { id: 星.followUpId }, select: { ownerId: true } });
  return { 我能确认: 我的确认角色(me, org, f?.ownerId ?? null, 设.角色).length > 0 };
}

async function 读录音(attachmentId: string) {
  const a = await 读附件("教练").attachment.findFirst({ where: { id: attachmentId } });
  if (!a?.followUpId || !是音频(a.mime)) return null;
  return a as typeof a & { followUpId: string };
}

export type 按钮状态 = { 星id: string | null; 状态: 加精状态 | null; 能提名: boolean; 能撤销: boolean; 提名人: string | null; 已提名天: number | null; 驳回理由: string | null };

/** 已确认、但话术已被删（软删）：录音回到「没提名」，能再提名（恢复话术若以后有，条件不成立，状态自然跟着回来；驳回不在此列） */
async function 话术已删(s: { status: string; scriptId: string | null }): Promise<boolean> {
  if (s.status !== "已确认" || !s.scriptId) return false;
  const t = await prisma.entScript.findUnique({ where: { id: s.scriptId }, select: { deletedAt: true } });
  return !t || !!t.deletedAt;
}

/** 提名按钮只给能写的人：只读管理员（含只读的财务）不摆；销售教练照旧能提名（教练是只读角色但提名放行）；提名 / 撤销的写动作也先过这一关 */
function 摆提名(me: 谁, org: 组织 | null): boolean {
  return !只读角色(me, org) || 是教练(me, org);
}

/** 录音旁按钮的状态：不是沟通录音 / 看不到 = null（不出按钮） */
export async function 读按钮状态(me: 谁, org: 组织 | null, attachmentId: string, 可见: 可见判): Promise<按钮状态 | null> {
  if (!org) return null;
  const a = await 读录音(attachmentId);
  if (!a || !(await 可见(attachmentId))) return null;
  const s = await prisma.entRecordingStar.findUnique({ where: { attachmentId } });
  const 提名人 = s ? (await 读人员("教练").user.findUnique({ where: { id: s.nominatorId }, select: { name: true } }))?.name ?? null : null;
  const 删了 = !!s && (await 话术已删(s));
  const 状态 = 删了 ? null : ((s?.status as 加精状态 | undefined) ?? null);
  return {
    星id: s?.id ?? null, 状态, 提名人, 已提名天: null,
    // 只给提名人本人：没写理由也给一句
    驳回理由: s?.status === "驳回" && s.nominatorId === me.id ? s.rejectNote || "没写理由" : null,
    能提名: 摆提名(me, org) && (!s || s.status === "撤销" || 删了),
    能撤销: !!s && s.status === "待确认" && (s.nominatorId === me.id || 是系统管理员(me, org)),
  };
}

export async function 提名(me: 人, org: 组织 | null, attachmentId: string, 理由: string, 可见: 可见判): Promise<结果<{ id: string }>> {
  if (!org) return { ok: false, error: "没有企业版组织" };
  // 提名的写包了 加精写（销售教练是只读角色，不包会被只读拦拒）：包了以后写拦不再兜底，只读管理员 / 财务要在这里先拒掉
  if (!摆提名(me, org)) return { ok: false, error: 只读角色话 };
  const a = await 读录音(attachmentId);
  if (!a) return { ok: false, error: "只能提名沟通记录上的录音" };
  if (!(await 可见(attachmentId))) return { ok: false, error: "你看不到这条录音" };
  const 说 = 通知文字打码((理由 ?? "").trim());
  if (说.length > 提名理由上限) return { ok: false, error: `提名理由最多 ${提名理由上限} 字` };
  const 有 = await prisma.entRecordingStar.findUnique({ where: { attachmentId } });
  if (有 && 有.status === "待确认") return { ok: false, error: "这条录音已经提名过了，等确认人确认" };
  const 重提自 = 有 && (有.status === "撤销" || (await 话术已删(有))) ? 有.status : null;
  if (有 && !重提自 && 有.status === "已确认") return { ok: false, error: "这条录音已经加精了" };
  if (有 && 有.status === "驳回") return { ok: false, error: "这条录音提名后被驳回过，不再重复提名" };
  let id: string;
  try {
    if (有 && 重提自) {
      // 撤销过 / 话术被删的：同一行回到待确认、旧票清掉，同一事务（改状态成功才清票，清票失败状态跟着回滚）
      const 抢 = await 加精写(() => prisma.$transaction(async (tx) => {
        // where 带 scriptId：只重提「我读到的那一版」，读完到更新之间别人动了（重提又确认出新话术）就不成
        const n = await tx.entRecordingStar.updateMany({ where: { id: 有.id, status: 重提自, scriptId: 有.scriptId }, data: { status: "待确认", nominatorId: me.id, note: 说 || null, decidedById: null, decidedAt: null, rejectNote: null, scriptId: null } });
        if (n.count !== 1) return false;
        await tx.entRecordingStarVote.deleteMany({ where: { starId: 有.id } });
        return true;
      }));
      if (!抢) return { ok: false, error: "这条录音刚被别人提名了，刷新看看" };
      id = 有.id;
    } else {
      id = (await 加精写(() => prisma.entRecordingStar.create({ data: { attachmentId, followUpId: a.followUpId, nominatorId: me.id, note: 说 || null } }))).id;
    }
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") return { ok: false, error: "这条录音刚被别人提名了，刷新看看" };
    throw e;
  }
  await recordAudit({
    user: me, action: "create", entity: "EntRecordingStar", entityId: id, summary: `提名录音「${文件名打码(a.name)}」加精`,
    // 重提时带上原来那一版：原话术 id、原确认人（话术被删 / 提名撤销前是谁确认的），事后能对上
    detail: 有 && 重提自 ? { 附件: attachmentId, 重提自, 原话术: 有.scriptId, 原确认人: 有.decidedById } : { 附件: attachmentId },
  });
  return { ok: true, id };
}

export async function 撤销提名(me: 人, org: 组织 | null, starId: string): Promise<结果> {
  const s = await prisma.entRecordingStar.findUnique({ where: { id: starId } });
  if (!s) return { ok: false, error: "这条提名已经不在了，刷新看看" };
  if (!(s.nominatorId === me.id || 是系统管理员(me, org))) return { ok: false, error: "只有提名人或系统管理员能撤销" };
  // 写包了 加精写：只读管理员 / 财务（老数据里他是提名人也一样）先在这里拒；销售教练撤自己的提名放行
  if (!摆提名(me, org)) return { ok: false, error: 只读角色话 };
  const n = await 加精写(() => prisma.entRecordingStar.updateMany({ where: { id: s.id, status: "待确认" }, data: { status: "撤销" } }));
  if (n.count !== 1) return { ok: false, error: "这条提名已经处理过了，刷新看看" };
  await recordAudit({ user: me, action: "update", entity: "EntRecordingStar", entityId: s.id, summary: "撤销录音加精提名" });
  return { ok: true };
}

export async function 驳回提名(me: 人, org: 组织 | null, starId: string, 理由: string, 现在: Date, 可见: 可见判): Promise<结果> {
  const s = await prisma.entRecordingStar.findUnique({ where: { id: starId } });
  if (!s) return { ok: false, error: "这条提名已经不在了，刷新看看" };
  if (!(await 可见(s.attachmentId))) return { ok: false, error: "你看不到这条录音" };
  const p = await 算进度(me, org, s);
  if (!p.我能确认) return { ok: false, error: "你不是这条录音的确认人" };
  const 写了 = 读理由(理由);
  if (!写了.ok) return 写了;
  const 说 = 通知文字打码(写了.理由);
  const n = await 加精写(() => prisma.entRecordingStar.updateMany({ where: { id: s.id, status: "待确认" }, data: { status: "驳回", decidedById: me.id, decidedAt: 现在, rejectNote: 说 } }));
  if (n.count !== 1) return { ok: false, error: "这条提名已经处理过了，刷新看看" };
  await recordAudit({ user: me, action: "update", entity: "EntRecordingStar", entityId: s.id, summary: "驳回录音加精提名", detail: { 原因: 说 } });
  await 录音提名驳回通知(me.id, s, 说);
  return { ok: true };
}

export type 摘要入 = { title: string; body: string; sceneId: string | null; bizLine: string | null; 附言?: unknown };

/** 录音所属客户的业务线（内贸 / 外贸）；暂不分配 / 空 = null */
export async function 默认业务线(followUpId: string): Promise<"内贸" | "外贸" | null> {
  const f = await 读沟通原文("教练").followUp.findFirst({ where: { id: followUpId }, select: { customerId: true } });
  const c = f?.customerId ? await 读客户("教练").customer.findUnique({ where: { id: f.customerId }, select: { bizLine: true } }) : null;
  return c?.bizLine === "内贸" || c?.bizLine === "外贸" ? c.bizLine : null;
}

/**
 * 确认：一位能确认的人确认就写话术入库（先点先算）。摘要文字打码号码；业务线必须是内贸 / 外贸 / 通用；和客户业务线默认不同时留痕。
 * 一个事务：条件更新（待确认 → 已确认）抢状态，并发只成一笔 → 建话术 → 记确认人一票；任何一步不成整体回滚
 */
export async function 确认提名(me: 人, org: 组织 | null, starId: string, 入: 摘要入, 现在: Date, 可见: 可见判, _设: 线部门 | null = null): Promise<结果<{ scriptId?: string }>> {
  const s = await prisma.entRecordingStar.findUnique({ where: { id: starId } });
  if (!s) return { ok: false, error: "这条提名已经不在了，刷新看看" };
  if (s.status !== "待确认") return { ok: false, error: "这条提名已经处理过了，刷新看看" };
  if (!(await 可见(s.attachmentId))) return { ok: false, error: "你看不到这条录音，不能确认" };
  const f = await 读沟通原文("教练").followUp.findFirst({ where: { id: s.followUpId }, select: { ownerId: true } });
  const 属 = 我的确认角色(me, org, f?.ownerId ?? null, (await 读确认设置()).角色);
  if (!属.length) return { ok: false, error: "你不是这条录音的确认人" };
  const 附 = 读附言(入.附言);
  if (!附.ok) return 附;
  const 附言 = 通知文字打码(附.附言);
  const 标题 = 通知文字打码((入.title ?? "").trim());
  const 正文 = 通知文字打码((入.body ?? "").trim());
  if (!(业务线们 as readonly string[]).includes(入.bizLine ?? "")) return { ok: false, error: "请选业务线（内贸 / 外贸 / 通用）" };
  // Even E-1205 二.1：确认人确认时内贸 / 外贸 / 通用三类都能选，不按确认人自己的线拒（入库后改 / 删越线仍拒，那在话术库 script-perm）
  const 默认 = await 默认业务线(s.followUpId);
  class 回滚 extends Error { constructor(public 说明: string) { super(说明); } }
  let scriptId: string;
  try {
    scriptId = await 加精写(() => prisma.$transaction(async (tx) => {
      const 抢 = await tx.entRecordingStar.updateMany({ where: { id: s.id, status: "待确认" }, data: { status: "已确认", decidedById: me.id, decidedAt: 现在 } });
      if (抢.count !== 1) throw new 回滚("这条提名刚被别人处理了，刷新看看");
      const 试 = await 新建话术(me.id, { title: 标题, body: 正文, sceneId: 入.sceneId, bizLine: 入.bizLine, 来源: { kind: "录音", recordingId: s.attachmentId } }, tx);
      if (!试.ok) throw new 回滚(试.error);
      await tx.entRecordingStar.update({ where: { id: s.id }, data: { scriptId: 试.id } });
      await tx.entRecordingStarVote.create({ data: { starId: s.id, userId: me.id, roles: 属.join(",") } });
      return 试.id;
    }));
  } catch (e) {
    if (e instanceof 回滚) return { ok: false, error: e.说明 };
    throw e;
  }
  // 留痕是旁路（recordAudit 自己吞错、不进事务）：事务提交后再写
  await recordAudit({ user: me, action: "create", entity: "EntScript", entityId: scriptId, summary: `录音加精确认：新建话术「${标题}」，业务线 ${入.bizLine}` });
  if ((默认 ?? "") !== (入.bizLine ?? "")) {
    await recordAudit({ user: me, action: "update", entity: "EntScript", entityId: scriptId, summary: `话术「${标题}」业务线 ${默认 ?? "（客户未分线）"} → ${入.bizLine}` });
  }
  await recordAudit({ user: me, action: "update", entity: "EntRecordingStar", entityId: s.id, summary: `确认录音加精（${属.join("、")}），已进话术库`, ...(附言 ? { detail: { 附言 } } : {}) });
  if (附言) await 录音提名通过附言通知(me.id, s, scriptId, 附言);
  return { ok: true, scriptId };
}

export type 待确认行 = {
  id: string; attachmentId: string; 录音名: string; 提名人: string; 理由: string | null; 提名于: string; 客户: string;
  默认业务线: "内贸" | "外贸" | null; 进度: 进度;
  /** 我能撤销这条提名（提名人本人或系统管理员，同 撤销提名 的判定）；页面只对能撤销的人显示按钮 */
  能撤销: boolean;
  /** 是我自己提名的（驳回框据此不说「提名人会收到通知」） */
  本人提名: boolean;
};

/** 待确认页签：我提名的 + 我是确认人的，并且看得到那条录音（看不到的不列）；最近的在前（按这一次提名的时间：待确认的行只有提名 / 重提会动它，重提后 updatedAt 就是重提的时刻，不用第一次建行的 createdAt），最多 100 条 */
export async function 查待确认(me: 谁, org: 组织 | null, 可见: 可见判): Promise<待确认行[]> {
  if (!org) return [];
  const 全 = await prisma.entRecordingStar.findMany({ where: { status: "待确认" }, orderBy: { updatedAt: "desc" }, take: 300 });
  const 出: 待确认行[] = [];
  for (const s of 全) {
    if (出.length >= 100) break;
    const 进 = await 算进度(me, org, s);
    if (s.nominatorId !== me.id && !进.我能确认) continue;
    if (!(await 可见(s.attachmentId))) continue;
    const a = await 读附件("教练").attachment.findFirst({ where: { id: s.attachmentId }, select: { name: true } });
    const f = await 读沟通原文("教练").followUp.findFirst({ where: { id: s.followUpId }, select: { customerId: true } });
    const c = f?.customerId ? await 读客户("教练").customer.findUnique({ where: { id: f.customerId }, select: { name: true } }) : null;
    const u = await 读人员("教练").user.findUnique({ where: { id: s.nominatorId }, select: { name: true } });
    出.push({ id: s.id, attachmentId: s.attachmentId, 录音名: 文件名打码(a?.name ?? "录音"), 提名人: u?.name ?? "—", 理由: s.note, 提名于: s.updatedAt.toISOString(), 客户: c?.name ?? "—", 默认业务线: await 默认业务线(s.followUpId), 进度: 进, 能撤销: s.nominatorId === me.id || 是系统管理员(me, org), 本人提名: s.nominatorId === me.id });
  }
  return 出;
}
