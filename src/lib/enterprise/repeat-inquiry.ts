/**
 * 重复咨询第一步 · 出口 C（客户 11-22 定稿《重复咨询-最终方案》，11-23 确认）：
 * 市场成员（渠道运营、市场管理）查号码撞上同事名下的客户，可以「在客户负责人名下新建线索」——不新建客户、不动号码，
 * 客户的来源、联系人、负责人、旧项目都不改；新线索：客户 = 撞上的那位，负责人 = 客户负责人，创建人 = 市场成员，项目来源 = 这次选的渠道，
 * 从起点节点起，分配方式记「指定分配」、计入负责人本月已分，带「老客户重复咨询」标记（Project.source = 重复咨询来源），
 * 市场分给销售进线索验证；这次的沟通记在新线索上、记录人是市场成员。
 *
 * 这里放判定（出口C可用）和事务里那几步要的小件；动作本身在 customers/repeat-inquiry-actions.ts（建档向导、首页查重框、首页 AI 新线索卡共用）。
 *
 * 谁能用、什么时候出按钮（第一步，客户 11-22 方案第 5 节）：
 *   - 发起人是市场成员（是市场成员of：渠道运营 / 市场管理、不兼销售、没设只看某人；同查重领取）
 *   - 号码首条撞上的客户不在公海、有负责人、负责人不是我
 *   - 客户不在转让交接中（等接手人确认时客户归谁未定）
 * 落给谁（两条路，客户 E-213 第一节 2、3 问取 A，E-218 二②要一个确定规则）：
 *   - 客户负责人「能接指定分配」（在职的销售 / 销售管理，没暂停 / 禁止、没关接收——不管规则「线索分配」开没开，assign-eta.ts 手动指定问题，P-转-01）：
 *     建在他名下，记「指定分配」（主路径）
 *   - 接不了（账号停用 / 离职、暂停或禁止参与分配、自己关了接收、渠道运营 / 市场管理 / 总管理等不是销售的）或到持有上限（M-公海-18）：
 *     不由系统挑人（E-1416 第 04 条，T-0577）——整笔不建、不进待分配，撞号台账这一行记「没人接：原因」并存「未建线索」待补建记录
 *     （P-公海-15 后半，unbuilt-record.ts），通知客户负责人的直属上级（待指定收件人：没填 / 停用 / 不是销售管理 → 系统管理员），
 *     他在「重复咨询待补建」一栏手动指定（repeat-unbuilt.ts）；满 90 分钟没指定再提醒一次（repeat-unbuilt-clock.ts）。
 *     客户不动：客户负责人、来源、联系人、旧项目都不改；带标记的线索之后不管经哪个入口分配，都不算「市场转客户」（market-transfer.ts 重复咨询不转客户）
 * 市场成员这边不收、不认任何选人：界面上没有选人框，动作的参数里也没有负责人（交了也不认）
 * 新线索的内贸 / 外贸线跟负责人走（E-213 复核：接手人和线索的线对不上时分配会拒，lead-assign.ts 接手问题）：
 *   负责人本人事业部（成员业务线 → 所在部门）→ 判不出按这位客户的分配方向（客户区域 → 项目所在地 → 电话 → 发起人事业部）→ 再判不出内贸
 * 三态动静照现状（客户 11-22 拍板 3）：建新线索、进线索验证、终判、市场成员记的那条沟通都算客户动静；额度只有那条沟通会回满。这里不另写
 */
import type { Project } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { getBusiness } from "@/lib/business";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "./soft-delete-core";
import { 客户编号文字 } from "@/lib/customer-no";
import { 重复线索名们 } from "./cust-status-auto-db";
import { 企业版 } from "./switch";
import { 权限组织 } from "./org";
import { 是市场成员of, 角色们算市场成员, 是系统管理员of, 管理员类别们of, 直属上级of, 离职直属上级, type 组织 } from "./org-core";
import { 系统管理员们 } from "./tri-state-people";
import { 不能当负责人话, 能分配线索, 只看的人, 只看某人话 } from "./permissions";
import { 手动指定问题, 读线部门 } from "./assign-eta";
import { 持有上限起点 } from "@/lib/project/db";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 本人事业部 } from "./customer-region";
import { 客户默认分配方向 } from "./assign-direction-db";
import { 交接中的客户 } from "./handover-db";
import { 全公司查号, 首条撞的, type 验好的号 } from "./contact-dedupe";
import { 接手问题, type 线 } from "./lead-assign";
import { 规则开着 } from "./rules";
import { 在推 } from "./cust-status-auto";
import { 仅记录用的 } from "@/lib/project/system-created";

export const 出口C按钮 = (负责人名: string) => `在 ${负责人名} 名下新建线索`;
export const 不是市场成员出口C话 = "在同事名下新建线索只给市场成员（渠道运营、市场管理）";
export const 出口C作废话 = "这个号码现在撞上的客户不在原来那位负责人名下了（可能刚进公海或换了负责人），这次没建，按最新的查重结果来";
export const 交接中话 = "这位客户正在转让交接中，等接手人确认后再录";
/**
 * 主路径客户负责人到持有上限（M-公海-18）：整笔不建，留待补建记录、交直属上级手动指定（T-0577）。
 * 那句不带别人名下的数（市场成员看不到同事的持有数）：只说原因、通知了谁
 */
export const 负责人到上限为什么 = "客户负责人名下线索 / 商机阶段的项目已到持有上限";
export const 负责人到上限话 = (负责人名: string, 通知了: 出口C没人接通知 | null = null) =>
  `${负责人名}名下线索 / 商机阶段的项目已到持有上限，这次没建；${通知了 ? `已通知${通知了}手动指定` : "请找系统管理员"}`;
/** 框打开时负责人就到上限：先说清，框照开（渠道、沟通要填了才发得出去），交了不建、只记待补建、发通知 */
export const 负责人到上限预告话 = (负责人名: string, 通知: 出口C没人接通知 | null) =>
  `${负责人名}名下线索 / 商机阶段的项目已到持有上限：交了不会直接建线索，${通知 ? `会通知${通知}手动指定跟进的人` : "也没有能通知的人，请找系统管理员"}`;

/** 成功的话：只说转给了负责人跟进，不带项目名、客户名（同事的客户，市场成员看不到它的名称） */
export const 出口C已转话 = (负责人名: string) => `已转给该客户负责人 ${负责人名} 跟进（在其名下新建了一条线索），这次的沟通已记在上面；你在项目列表里能看到进度`;
/**
 * 防重命中（同一客户、同一人几分钟内已建过）：这次不新建、这次填的沟通也不记——几分钟内同一人再交多半是两个标签页 / 连点，
 * 追加会把同一条沟通记两遍、再拨一次三态；真有新内容让负责人在线索上记（市场成员对同事的线索只看进度）
 */
export const 出口C已转过话 = (负责人名: string, 分钟: number) =>
  `${分钟} 分钟内你已经把这位客户转给负责人 ${负责人名} 跟进过了，这次没有新建线索，这次填的沟通也没有记；有新的情况请告诉 ${负责人名}`;
/** 客户负责人接不了（不是到上限那一种）：没建原因。不说是哪一种接不了（市场成员看不到同事的接收状态） */
export const 负责人接不了为什么 = "客户负责人现在接不了新线索";
/** 负责人接不了：整笔不建（见文件头）。通知了 = 交给谁手动指定；一个能通知的都没有 = 请找系统管理员 */
export const 出口C没人接话 = (为什么: string, 通知了: 出口C没人接通知 | null = null) =>
  `${为什么}，这次没建；${通知了 ? `已通知${通知了}手动指定` : "请找系统管理员"}`;
/** 框打开时就先说清：框照开（渠道、沟通要填了才留得下来），交了不建、等上级指定 */
export const 出口C没人接预告话 = (为什么: string, 通知: 出口C没人接通知 | null) =>
  `${为什么}：交了不会直接建线索，${通知 ? `会通知${通知}手动指定跟进的人` : "也没有能通知的人，请找系统管理员"}`;
/**
 * 整笔没建、「未建线索」待补建记录又没写成（库出错，P-公海-15「挑不到人的咨询都留得下来」不能悄悄丢）：
 * 通知里不说「已留在待补建」，改说这句（通知不带沟通原文，整份记录在操作日志里）；回给交的人的话后面跟一句
 */
export const 待补建没写成话 = (交的人: string) => `待补建记录没写成，请找 ${交的人} 要这次的渠道和沟通内容，手动新建线索。`;
export const 待补建没写成交的人话 = (发了通知: boolean) =>
  `；待补建记录没写成，${发了通知 ? "对方会来找你要内容、手动建，" : ""}请你留好这次的渠道和沟通内容`;
/** 通知发给了哪一类：重复咨询待指定 = 直属上级，没有合格的上级 = 系统管理员（待指定收件人）；「销售管理」= 沉睡支那套（出口C没人接收件人）和改口径前的老记录 */
export type 出口C没人接通知 = "直属上级" | "销售管理" | "系统管理员";
/**
 * 重复咨询遇沉睡客户自动分配（E-706）：客户已进沉睡待定，出口 C 不新建线索，把现有线索直接重新分配、沟通记在这条线索上。
 * 不带客户名（同事的客户，市场成员看不到它的名称）
 */
export const 出口C沉睡已换话 = (原: string, 新: string) =>
  `客户已进入沉睡待定，按规则把现有线索从 ${原} 自动分给了 ${新}（没有新建线索），这次的沟通已记在这条线索上；你在项目列表里看不到它，由 ${新} 跟进`;
/** 已触发但这次没换成（被别人先换了 / 验证中）：不新建线索，沟通记在现有线索上、由现负责人跟进（口径第 6 条） */
export const 出口C沉睡已触发没换话 = (负责人: string) =>
  `客户已进入沉睡待定，现有线索近期刚按规则重新分配过、这次没有再换（没有新建线索）；这次的沟通已记在这条线索上，记在 ${负责人} 名下，由 ${负责人} 跟进；你在项目列表里看不到它`;
/** 框打开时预告：已触发且开关开着 */
export const 出口C沉睡预告话 = "客户已进入沉睡待定：提交将把现有项目直接重新分配给别的销售，不新建线索，这次的沟通记在它上面";
/**
 * 新线索的项目名：「重复咨询-客户编号」，不带客户名称和联系方式（负责人之后可以自己改名）；
 * 同一位客户第 2 次起加序「-2」「-3」（客户 E-218，不加日期）。序号 = Project.repeatSeq（按字段取，不解析名字）；没编号的老数据「重复咨询」「重复咨询-2」
 */
export const 出口C项目名 = (customerNo: number | null | undefined, 序 = 1) => {
  const 号 = 客户编号文字(customerNo);
  const 尾 = 序 > 1 ? `-${序}` : "";
  return 号 ? `重复咨询-${号}${尾}` : `重复咨询${尾}`;
};
/** 序号撞了 (repeatOfCustomerId, repeatSeq) 的唯一索引（Prisma P2002）：出口C建线索、补建待补建 整笔已回滚，重来一次 */
export function 序号撞了(e: unknown): boolean {
  if (!e || typeof e !== "object" || (e as { code?: unknown }).code !== "P2002") return false;
  return JSON.stringify((e as { meta?: unknown }).meta ?? "").includes("repeatSeq");
}
/** 防重复提交：同一客户、同一发起人这么多分钟内已经由出口 C 建过一条，就认那一条、不再建、不再计数（两个标签页同时交） */
export const 出口C防重分钟 = 10;

/** 事务里发现对不上（客户刚进公海、换了负责人、对接人刚被删）：抛出来整笔回滚，调用方接住说人话 */
export class 出口C作废 extends Error {}

export type 出口C目标 = {
  客户: NonNullable<Awaited<ReturnType<typeof 首条撞的>>>;
  /** 客户现负责人（不管能不能接，交的时候按它核客户还在不在他名下） */
  负责人: string;
  负责人名: string;
  /** 负责人接不了指定分配：不建线索，交他的直属上级手动指定（T-0577），客户不动。字段名沿用原来的 */
  交销售: boolean;
};

/** 发起人这一关：企业版项目模式、市场成员 */
export async function 出口C发起人问题(org: 组织 | null, meId: string): Promise<string | null> {
  if (!企业版() || (await getBusiness()).projectMode !== true) return "在同事名下新建线索只在企业版项目模式里有";
  // 本来是市场成员、只因设了「只看某人」才不算的：说真正原因（T-0929）
  if (org && 只看的人(org, meId) && 角色们算市场成员(org.成员.get(meId)?.角色们 ?? [])) return 只看某人话;
  if (!org || !是市场成员of(org, meId)) return 不是市场成员出口C话;
  return null;
}

/**
 * 客户负责人这一关：在职真人（不是公海占位）、能接指定分配（手动指定问题，和选人框同一份判定）、能当负责人。
 * true = 能接（走主路径）；false = 接不了（停用 / 离职、暂停 / 禁止、不是销售……），交直属上级手动指定
 */
export async function 负责人能接(org: 组织, ownerId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: ownerId }, select: { active: true, email: true } });
  if (!u || !u.active || u.email === 无负责人占位邮箱) return false;
  return !(await 手动指定问题(org, ownerId)) && !不能当负责人话(org, ownerId);
}

/** 客户负责人接不接得了再来的这一条（活跃、沉睡、补建同一处判）：null = 能接；接不了 / 到持有上限 = 交直属上级手动指定 */
export async function 负责人接不了原因(org: 组织, ownerId: string): Promise<{ 类: "没人接" | "到上限"; 为什么: string } | null> {
  if (!(await 负责人能接(org, ownerId))) return { 类: "没人接", 为什么: 负责人接不了为什么 };
  const 起 = await 看全部(async () => 持有上限起点(prisma, await 生效组织规则(), ownerId));
  return 起 && 起.有 + 1 > 起.上限 ? { 类: "到上限", 为什么: 负责人到上限为什么 } : null;
}

/**
 * 系统碰到老客户再来、要不要直接交直属上级（确认卡、没有确认卡的入口、沉睡换人同一处判）：离职 / 停用、被暂停（自己点的、管理员点的、日历不接收）、到持有上限才交（客户 E-1415、E-1416）。
 * 在职、只是岗位不接线索的（客户挂在市场等名下）不算，照原规则推给在跟项目的人；出口 C 是录入人自己点的，照 负责人能接
 */
export async function 该交上级的原因(org: 组织, ownerId: string): ReturnType<typeof 负责人接不了原因> {
  const u = await prisma.user.findUnique({ where: { id: ownerId }, select: { active: true } });
  if (u?.active && (接手问题(org, ownerId, null) || 不能当负责人话(org, ownerId))) return null;
  return 负责人接不了原因(org, ownerId);
}

/**
 * 手动指定时按哪条线列人：原负责人的业务线（本人事业部；停用了读他留着的成员行）→ 他没有业务线才按这位客户的分配方向（区域）→ 判不出 = null（两条线都列）
 */
export async function 待指定线(org: 组织, 负责人: string | null | undefined, customerId: string, 发起人: string): Promise<线 | null> {
  if (负责人) {
    const 设 = await 读线部门();
    let 本人 = 本人事业部(org, 设, 负责人);
    if (!本人 && !org.成员.has(负责人)) {
      const m = await prisma.entMember.findUnique({ where: { userId: 负责人 }, select: { line: true, deptId: true } });
      if (m) 本人 = 本人事业部({ 部门: org.部门, 成员: new Map([[负责人, { ...m, 角色们: [] }]]) as unknown as 组织["成员"] }, 设, 负责人);
    }
    if (本人) return 本人;
  }
  return (await 客户默认分配方向(org, customerId, 发起人, null)).线;
}

/**
 * 这个号码现在能不能走出口 C：能 = 撞上的客户和它的负责人；不能 = 为什么（给按钮用时只看能不能，交的时候说原因）。
 * 只认号码不认 id（同查重领取）：每次都按号码重查首条撞的那位
 */
export async function 出口C可用(org: 组织 | null, meId: string, 号: 验好的号): Promise<{ ok: true; 目标: 出口C目标 } | { ok: false; error: string }> {
  const 发起 = await 出口C发起人问题(org, meId);
  if (发起) return { ok: false, error: 发起 };
  const 挑 = await 首条撞的(prisma, await 全公司查号(prisma, 号.类型, 号.值, 号.键));
  if (!挑 || 挑.pool || !挑.salesOwnerId || 挑.salesOwnerId === meId) return { ok: false, error: 出口C作废话 };
  if ((await 交接中的客户([挑.id])).size) return { ok: false, error: 交接中话 };
  const 交销售 = !(await 负责人能接(org!, 挑.salesOwnerId));
  const 负责人名 = 挑.salesOwner?.name ?? (await prisma.user.findUnique({ where: { id: 挑.salesOwnerId }, select: { name: true } }))?.name ?? "负责人";
  return { ok: true, 目标: { 客户: 挑, 负责人: 挑.salesOwnerId, 负责人名, 交销售 } };
}

/** 负责人接不了：为什么（不带别人的数）+ 这次定的线（判不出 = null，选人时两条线都算） */
export type 出口C没人接 = { 为什么: string; 线: 线 | null };

/**
 * 重复咨询没建、由谁手动指定（E-1416 第 04 条）：客户负责人的直属上级这一位（组织架构里手填的；负责人停用了 = 停用前填的）；
 * 没填、上级停用、上级不是能分配线索的销售管理 = 系统管理员们。不看规则「线索分配」（是手动指定，不是自动分配）
 */
export function 待指定上级(org: 组织, 负责人: string | null | undefined): string | null {
  if (!负责人) return null;
  const 上 = org.成员.has(负责人) ? 直属上级of(org, 负责人) : 离职直属上级(org, 负责人);
  return 上 && 管理员类别们of(org, 上).has("销售管理") && 能分配线索({ id: 上 }, org) ? 上 : null;
}
/** 除了 = 发起人自己不收；上级就是发起人（正常没有）时转系统管理员。一个都不剩 = 通知 null（界面说「请找系统管理员」） */
export function 待指定收件人(org: 组织, 负责人: string | null | undefined, 除了?: string): { 人们: string[]; 通知: 出口C没人接通知 | null } {
  const 上 = 待指定上级(org, 负责人);
  if (上 && 上 !== 除了) return { 人们: [上], 通知: "直属上级" };
  const 系统 = 系统管理员们(org).filter((id) => id !== 除了);
  return { 人们: 系统, 通知: 系统.length ? "系统管理员" : null };
}

/**
 * 自动分配挑不到人提醒谁（沉睡支 repeat-sleep.ts 用；P-转-38「提醒能分配的人（开关关着只提醒系统管理员）」）：
 * 规则「线索分配」开着 = 这条线的销售管理（能分配线索、没设业务线或业务线就是这条；线判不出 = 两条线的都算）+ 系统管理员；
 * 关着 = 只有系统管理员。只认业务角色、只留在职的（org.成员 只有在职的），设了「只看某人」的不算（管理员类别们of）。
 * 除了 = 发起人自己（兼任系统管理员也不发给自己）：去掉之后再定「通知了谁」，一个都不剩 = null（界面说「请找销售管理」）。
 * 开着 = 这一刻规则「线索分配」开没开（通知正文按它给建议）
 */
export async function 出口C没人接收件人(org: 组织, 线: 线 | null, 除了?: string): Promise<{ 人们: string[]; 通知: 出口C没人接通知 | null; 开着: boolean }> {
  const 开着 = await 规则开着("线索分配");
  const 全 = [...org.成员.keys()].filter((id) => id !== 除了);
  const 系统 = 全.filter((id) => 是系统管理员of(org, id));
  const 销管 = !开着 ? [] : 全.filter((id) => {
    if (!管理员类别们of(org, id).has("销售管理") || !能分配线索({ id }, org)) return false;
    const 他的线 = org.成员.get(id)?.line ?? null;
    return !线 || !他的线 || 他的线 === 线;
  });
  const 人们 = [...new Set([...销管, ...系统])];
  return { 人们, 通知: 销管.length ? "销售管理" : 系统.length ? "系统管理员" : null, 开着 };
}

/** 按钮上要的：客户负责人名字；交销售 = 负责人接不了，按钮写「请上级指定销售」 */
export type 出口C按钮 = { 负责人名: string; 交销售?: true };

/** 查号码 / AI 卡摆不摆按钮：能走 = 负责人名字（交销售那条路带 交销售）；不能 = null（不出按钮，照旧挂靠 / 出口 A）。出任何错都当不能，不挡查重 */
export async function 出口C按钮给不给(meId: string, 号: 验好的号): Promise<出口C按钮 | null> {
  try {
    const r = await 出口C可用(await 权限组织(), meId, 号);
    return r.ok ? { 负责人名: r.目标.负责人名, ...(r.目标.交销售 ? { 交销售: true as const } : {}) } : null;
  } catch (e) {
    console.warn("[出口C] 判定出错，不出按钮：", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * 撞号面板「在推项目 N 个」（客户 11-22 方案第 5 节「同时上」，11-23 确认）：市场成员（是市场成员of，同出口 C 发起人那一道）
 * 查号码撞上本机的客户（同事名下、公海里、自己名下都算）时，面板上多一句这位客户名下在推的项目个数，含 0。
 * 在推 = cust-status-auto.ts 的 在推（没结局、不在公海、不是仅记录用，客户状态「在推项目优先」认的同一条），回收站里的不算；
 * 不分谁负责、看不看得到都数（看全部），只给个数：项目名、阶段、负责人一概不给（P-看-12）。
 * 数的是首条撞的那位（撞号结论 认的同一位）；已撞 = 调用方已经查好的客户 id（AI 建档那条路），不给就按号码查一遍。
 * 不是市场成员、没撞上本机客户（回收站里的、团队版服务端那边撞的）= null，面板不变；出任何错也当 null，不挡查重
 */
export async function 撞号在推个数(meId: string, 号: 验好的号, 已撞?: readonly string[]): Promise<number | null> {
  try {
    if (!企业版()) return null;
    const org = await 权限组织();
    if (!org || !是市场成员of(org, meId)) return null;
    const 挑 = await 首条撞的(prisma, [...(已撞 ?? (await 全公司查号(prisma, 号.类型, 号.值, 号.键)))]);
    if (!挑) return null;
    const 们 = await 看全部(() => prisma.project.findMany({ where: { customerId: 挑.id, deletedAt: null }, select: { phase: true, node: true, result: true, pooledAt: true, source: true } }));
    return 们.filter(在推).length;
  } catch (e) {
    console.warn("[撞号在推个数] 没数成，面板不带个数：", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * 新线索的线（跟负责人走，见文件头）：负责人本人事业部 → 这位客户的分配方向 → 内贸。
 * 负责人设了业务线就一定是它（本人事业部先看成员业务线），分配时 接手问题 不会因为线对不上拒
 */
export async function 出口C的线(org: 组织, 负责人: string, customerId: string, 发起人: string): Promise<线> {
  const 本人 = 本人事业部(org, await 读线部门(), 负责人);
  if (本人) return 本人;
  const 向 = await 客户默认分配方向(org, customerId, 发起人, null);
  return 向.线 ?? "内贸";
}

/**
 * 项目详情「这位客户其他在推的项目」：我看得到的给名字（点得进，同详情顶上项目切换条一个口径），看不到的只给个数（P-看-12 / X-49：写项目名 = 越权暴露）。
 * 重复线索名 = 字典里「重复线索」现在的叫法（管理员改过名，判无效框的提示跟着变）
 */
export type 其他在推 = { 看得到: { id: string; name: string }[]; 看不到: number; 重复线索名: string };

/**
 * 带「老客户重复咨询」标记的线索，详情里现算这位客户名下别的在推项目（没结局、不在公海、不在回收站、不是仅记录用、不是这一条），给负责人判是不是同一需求。
 * 不加「原项目」列（客户 11-22 方案：现算，不用迁移）。看得到 = 限定读查得到的（按当前请求的身份），总数用看全部数
 */
export async function 客户其他在推项目(projectId: string, customerId: string): Promise<其他在推> {
  // 仅记录用的（X-147，还停在潜客培育）不算在推，不列（同 撞号在推个数、客户状态）
  const where = { customerId, id: { not: projectId }, result: null, pooledAt: null, deletedAt: null, NOT: 仅记录用的 };
  const [全, 看得到, 名们] = await Promise.all([
    看全部(() => prisma.project.count({ where })),
    prisma.project.findMany({ where, select: { id: true, name: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    看全部(() => 重复线索名们()),
  ]);
  return { 看得到, 看不到: Math.max(0, 全 - 看得到.length), 重复线索名: 名们[名们.length - 1] };
}

/**
 * 项目详情「原始客户编号」那一行（只读，迁移 163，客户 E-218）：建这条线索时撞上的那位客户的编号 + 第几次重复咨询。
 * 读只读字段 repeatOfCustomerId / repeatSeq，不读项目名（负责人改了名照样对）；客户编号现读（客户进了回收站也读得到），没编号的写「—」
 */
export type 重复咨询来源行 = { 客户编号: string; 第几次: number | null };
export async function 重复咨询原始客户(p: Pick<Project, "repeatOfCustomerId" | "repeatSeq">): Promise<重复咨询来源行 | null> {
  if (!p.repeatOfCustomerId) return null;
  const c = await 看全部(() => 看已删(() => prisma.customer.findUnique({ where: { id: p.repeatOfCustomerId! }, select: { customerNo: true } })));
  return { 客户编号: 客户编号文字(c?.customerNo) ?? "—", 第几次: p.repeatSeq };
}
