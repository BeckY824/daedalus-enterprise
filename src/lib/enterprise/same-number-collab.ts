/**
 * 企业版「同号再次录入 → 组员协同」（2026-11-03）。
 *
 * 客户已经有负责人在跟，另一个人（市场或销售）又录了同一个号码：这是信号，来源不一样时信号更强。以前只拦下、这次录的东西全丢了。现在：
 * - 不新建，负责人不变；这次录的内容写进现有项目的沟通记录，记清谁、什么来源、哪个入口
 * - 添加人收到组员邀请（INVITED，等对方同意）。系统发的，不走「只有负责人能邀请」，invitedById 留空 + 留痕写明因撞号发出
 * - 通知负责人（站内铃铛 + 现有飞书通道）；项目详情顶上一条醒目提醒（同号提醒们，SameNumberBanner）
 * - 给添加人一句明确反馈，看不到这位客户时只说负责人名字
 * 公海客户、负责人是占位账号：不走这里，入口照原来的查重走。
 * 客户负责人接不了（停用、暂停、到持有上限；活跃沉睡、有没有在推项目都一样）：交他的直属上级手动指定，不记沟通、不邀请（T-0577）；回退开关 入口走v1 关着时没有这一步，停用的照原来的查重走。
 *只读管理员写不了，同样不走。
 * 撞到待分配的线索（X-87，2026-11-10）：客户负责人只是占着待分配那一格的建的人、这家客户也没有别的真人在跟的项目 = 按没有负责人办：
 * 记录写进客户沟通，通知能分配的人（市场管理、销售管理、总管理员），不邀请、不通知建的人，反馈不把建的人说成负责人。
 *
 * 不加字段：沟通记录挂项目时节点写 同号节点，不是真实节点——节点必填和阶段门槛按节点名认，所以这条替负责人满足不了必填；
 * 这条是系统留痕、不算沟通（P-沟通-03）：不记有效沟通标记、不动客户最近跟进、不替负责人续三态时钟 / 回收时钟——
 * 写完不调 存沟通后重算三态；夜扫和别处重算（三态、冷项目、最近跟进）按标题（same-number-mark.ts 同号标题）把它排除，之后哪次重算都不会把它算进去
 * （11-03 设计，用户 11-20 再定）。
 *
 * 号码比对只用 contact-dedupe（全公司查号 / 首条撞的），入口一律调这里，不自己判。
 * 幂等：同人、同客户、同号 10 分钟内只记一次（重复点、两处入口先后撞到都算一次）。写在同一个事务里；通知、留痕在事务外，不抛。
 */
import { 告诉等确认的接手人 } from "./repeat-handover-notice";
import type { Prisma } from "@/generated/prisma";
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部, 看得到, 读的我, 只读身份中, 只读错误 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { recordAudit } from "@/lib/audit";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 记沟通编号 } from "@/lib/project-core/followup-meta";
import { 入组申请状态, 申请已过期 } from "@/lib/project-core/db"; // 撞号不碰待批的入组申请：保留 APPLYING，批不批由项目负责人定，改成邀请会悄悄吃掉申请
import { 有规矩 } from "@/lib/house-rules";
import { 全公司查号, 首条撞的, type 验好的号 } from "./contact-dedupe";
import { notify } from "./notify";
import { 通知里的客户名 } from "@/lib/biz-core/notice-mask";
import { 全称或显名, 客户引 } from "@/lib/biz-core/customer-title";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 名字号打码 } from "@/lib/name-phone";
import { 主渠道入口前缀, 是主渠道入口 } from "@/lib/biz-core/channel-main-core";
import { 读组织 } from "@/lib/biz-core/org";
import { 没设业务角色, 只看的人 } from "@/lib/biz-core/permissions";
import { 待分配占着, 能分配的人们 } from "./await-assign";
import { 按能开发, 没负责人找 } from "./notice-open";
import { 同号标题, 同号节点 } from "@/lib/project-core/same-number-mark";
import { 重复咨询遇沉睡自动分配 } from "./repeat-sleep";
import { 我刚领取新建 } from "./dedupe-claim";
import { 该交上级的原因 } from "./repeat-inquiry";
import { 入口走v1, 已批准二次新建可放行, 点过不是的客户 } from "./repeat-inquiry-v1";
import { 能力 } from "@/lib/capability";
export { 我刚领取新建 };

export { 同号标题, 同号节点 };
const 重点标题 = `${同号标题}（来源不同）`;
const 幂等窗 = 10 * 60_000;
const 内容上限 = 2000;

export type 录入信息 = {
  /** 哪个入口：手工建档 / 新建线索 / AI建档 */
  入口: string;
  /** 这次选的渠道，算来源 */
  渠道id?: string | null;
  /** 没有渠道时的来源文字（线索的来源格） */
  来源?: string | null;
  /** 这次带的跟进、沟通内容或备注 */
  内容?: string | null;
};

export type 邀请结果 = "发了" | "已在组里" | "等回复" | "申请中" | "不用";

export type 协同结果 =
  | { 走: false; 原因: string }
  | { 走: true; 客户id: string; 项目id: string | null; 负责人名: string; 反馈: string; 已记过: boolean; 邀请: 邀请结果; followUpId: string; 自动分配?: { 原: string; 新: string }; /** 客户负责人接不了，已交他的直属上级手动指定：入口不再提醒负责人、不再给「请上级指定」 */ 手动指定?: true };

type 人 = { id: string; name: string };
type 库 = Prisma.TransactionClient | typeof prisma;

const 活项目 = (customerId: string): Prisma.ProjectWhereInput => ({
  customerId,
  result: null,
  pooledAt: null,
  awaitAssignAt: null,
  deletedAt: null,
});

/** 该客户最近活跃的未结束项目；项目负责人也得是在职真人（Project.ownerId 没建关联，另查一次） */
async function 挑项目(db: 库, customerId: string) {
  const 们 = await db.project.findMany({
    where: 活项目(customerId),
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: { id: true, ownerId: true, channel: { select: { name: true } } },
  });
  if (!们.length) return null;
  const 人们 = await db.user.findMany({
    where: { id: { in: [...new Set(们.map((p) => p.ownerId))] }, active: true, email: { not: 无负责人占位邮箱 } },
    select: { id: true, name: true, email: true },
  });
  for (const p of 们) {
    const u = 人们.find((x) => x.id === p.ownerId);
    if (u) return { ...p, 负责人名: u.name || u.email };
  }
  return null;
}

/** 同人、同客户、同号 10 分钟内已记过（幂等窗，和 同号再次录入 里事务内那一查同一个条件；按记录写入时间 createdAt 算，和出口 C 沉睡换人的防重一致，不受填的发生时间影响） */
async function 十分钟内记过(customerId: string, 我id: string, 号值: string): Promise<boolean> {
  const 已有 = await 看全部(() =>
    prisma.followUp.findFirst({
      where: { customerId, ownerId: 我id, title: { startsWith: 同号标题 }, content: { contains: 号值 }, createdAt: { gte: new Date(Date.now() - 幂等窗) }, deletedAt: null },
      select: { id: true },
    }),
  );
  return !!已有;
}

/** 这个号码能不能走协同：撞到首条、不在公海、负责人是在职真人。选该客户最近活跃的未结束项目 */
async function 找目标(号: 验好的号) {
  return 看全部(async () => {
    const ids = await 全公司查号(prisma, 号.类型, 号.值, 号.键);
    if (!ids.length) return { 走: false as const, 原因: "没撞号" };
    const 首条 = await 首条撞的(prisma, ids);
    if (!首条) return { 走: false as const, 原因: "没撞号" };
    if (首条.pool) return { 走: false as const, 原因: "在公海", 公海客户: 首条.id };
    if (!首条.salesOwnerId) return { 走: false as const, 原因: "没有负责人" };
    const 负责人 = await prisma.user.findUnique({ where: { id: 首条.salesOwnerId }, select: { id: true, name: true, email: true, active: true } });
    if (!负责人 || 负责人.email === 无负责人占位邮箱) return { 走: false as const, 原因: "负责人是占位账号" };
    const 项目 = await 挑项目(prisma, 首条.id);
    // 没有真人在跟的项目、客户负责人只是占着待分配线索的建的人（X-87）：按没有负责人办
    const 待分配 = 项目 ? null : await 待分配占着(prisma, 首条.id, 首条.salesOwnerId);
    // 停用的：记录、邀请都不走；目标带回去给「负责人接不了」那一步用
    if (!负责人.active) return { 走: false as const, 原因: "负责人已停用", 停用: { 首条, 项目, 待分配, ids, 负责人名: 负责人.name || 负责人.email } };
    return { 走: true as const, 首条, 负责人名: 项目?.负责人名 ?? (负责人.name || 负责人.email), 项目, 待分配, ids };
  });
}

/** 这位客户有没有真人在跟的活项目（待分配口径用，同 找目标 里 挑项目 那一查）；给 已批准二次新建可放行 共用 */
export async function 有真人在跟的项目(db: 库, customerId: string): Promise<boolean> {
  return !!(await 挑项目(db, customerId));
}

/** 向导要不要摆「把记录写进现有项目」：和真写时同一套判断，只读管理员不摆 */
export async function 同号可协同(号: 验好的号): Promise<boolean> {
  if (!有规矩("权限")) return false;
  if (await 只读身份中(defaultClient)) return false;
  return (await 找目标(号)).走;
}

/** 向导那段话按情况说（11-03 B6-8 / B7-4）：没项目写进客户沟通、不提邀请；自己负责、已在组也不提邀请。和真写时同一套判断 */
export type 协同情况 = { 有项目: boolean; 自己负责: boolean; 已在组: boolean; 待分配: boolean };
export async function 同号协同情况(号: 验好的号, 我id: string): Promise<协同情况 | null> {
  if (!(await 同号可协同(号))) return null;
  return 看全部(async () => {
    const 目标 = await 找目标(号);
    if (!目标.走) return null;
    const { 首条, 项目, 待分配 } = 目标;
    const 自己负责 = !待分配 && (首条.salesOwnerId === 我id || (!!项目 && 项目.ownerId === 我id));
    const 成员 = 项目 && !自己负责 ? await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: 项目.id, userId: 我id } }, select: { inviteStatus: true } }) : null;
    return { 有项目: !!项目, 自己负责, 已在组: 成员?.inviteStatus === "JOINED", 待分配: !!待分配 };
  });
}

/** 这次的来源文字：选了渠道用渠道名，否则用来源格；「其他」这种不算来源 */
async function 这次来源(db: 库, 录入: Pick<录入信息, "渠道id" | "来源">): Promise<string> {
  // 选的是「只有主渠道」的占位（没有子渠道的主渠道）：这里只要来源的名字，不落渠道
  if (是主渠道入口(录入.渠道id)) {
    const m = await db.entChannelMain.findUnique({ where: { id: 录入.渠道id!.slice(主渠道入口前缀.length) }, select: { name: true } });
    if (m?.name) return m.name;
  } else if (录入.渠道id) {
    const c = await db.channel.findUnique({ where: { id: 录入.渠道id }, select: { name: true } });
    if (c?.name) return c.name;
  }
  return (录入.来源 ?? "").trim();
}

/** 现有来源：项目的渠道、客户的渠道、当初线索的来源 */
async function 现有来源们(db: 库, customerId: string, 项目渠道: string | null | undefined): Promise<string[]> {
  const [客户, 线索] = await Promise.all([
    db.customer.findUnique({ where: { id: customerId }, select: { channel: { select: { name: true } } } }),
    db.lead.findFirst({ where: { customerId }, select: { source: true } }),
  ]);
  const 们 = [项目渠道, 客户?.channel?.name, 线索?.source].map((s) => (s ?? "").trim()).filter((s) => s && s !== "其他");
  return [...new Set(们)];
}

function 拼内容(号: 验好的号, 谁: string, 入口: string, 来源: string, 现有: string[], 内容: string | null | undefined) {
  const 不同 = !!来源 && 来源 !== "其他" && 现有.length > 0 && !现有.includes(来源);
  const 行们 = [`同号再次录入：${谁} 录入（${号.类型} ${号.值}，来源：${名字号打码(来源) || "未填"}，入口：${入口}）`]; // 渠道名可能就是手机号：写进正文时打码（T-1258），比对仍用原名
  if (不同) 行们.push(`现有来源：${现有.map(名字号打码).join("、")}，来源不同，重点关注`);
  const 正文 = (内容 ?? "").trim().slice(0, 内容上限);
  if (正文) 行们.push(正文);
  return { 不同, 标题: 不同 ? 重点标题 : 同号标题, 内容: 行们.join("\n") };
}

/** 同号再次录入的通知正文：谁、来源、入口，有没有附内容；不带号码、不带原文 */
function 通知正文(谁: string, 入口: string, 来源: string, 不同的现有来源: string[], 有内容: boolean, 有项目: boolean, 带链接 = true): string {
  const 行们 = [`同号再次录入：${谁} 录入（来源：${名字号打码(来源) || "未填"}，入口：${入口}）`];
  if (不同的现有来源.length) 行们.push(`现有来源：${不同的现有来源.map(名字号打码).join("、")}，来源不同，重点关注`);
  行们.push(`${有内容 ? "录入的内容" : "这次录入"}已写进${有项目 ? "项目" : "客户"}沟通记录${带链接 ? "，打开去沟通记录看" : ""}`);
  return 行们.join("\n");
}

function 拼反馈(负责人名: string, 自己负责: boolean, 有项目: boolean, 邀请: 邀请结果, 客户名: string | null, 待分配 = false, 自动分配?: { 原: string; 新: string }): string {
  const 位置 = 客户名 ? `「${客户名}」` : "";
  // E-706：客户已进沉睡待定，线索按规则自动分给了别人（记录写在换人后的项目上）
  if (自动分配) return `这个号码已在 ${自动分配.原} 名下的客户${位置}里，客户已进入沉睡待定，按规则把线索自动分给了 ${自动分配.新}，已把你的记录写进去${邀请 === "发了" ? "并发了组员邀请" : ""}`;
  if (待分配) return `这个号码已在待分配的客户${位置}里（还没有负责人），已把你的记录写进客户沟通记录并通知了能分配的人`;
  if (自己负责) return `这个号码已在你自己的${有项目 ? "项目" : "客户"}${位置}里，已把记录写进去`;
  if (!有项目) return `这个号码已在 ${负责人名} 名下的客户${位置}里，已把你的记录写进客户沟通记录并通知了 ${负责人名}`;
  const 尾 = 邀请 === "发了" ? "并发了组员邀请" : 邀请 === "等回复" ? "，组员邀请已发过，同意后可进组" : 邀请 === "申请中" ? "，你的入组申请还在等项目负责人处理" : "（你已在项目组）";
  return `这个号码已在 ${负责人名} 的项目${位置}里，已把你的记录写进去${尾}`;
}

/**
 * 主函数：人工录入撞号时调。走 = 记录、邀请、通知都办了（或 10 分钟内已办过），入口把 反馈 给添加人、不再新建；
 * 不走 = 什么都没写，入口照原来的查重提示走。
 */
export async function 同号再次录入(我: 人, 号: 验好的号, 录入: 录入信息): Promise<协同结果> {
  if (!有规矩("权限")) return { 走: false, 原因: "没开企业版" };
  if (await 只读身份中(defaultClient)) return { 走: false, 原因: "只读身份" };
  // 没设业务角色、设了「只看某人」的也不走（审核 11-18 权限 P2-10，P-沟通-04、P-看-09）：不记沟通、不发组员邀请，回原来的查重提示
  const 组织 = await 读组织();
  if (没设业务角色(组织, 我.id) || 只看的人(组织, 我.id)) return { 走: false, 原因: "没设业务角色或只看某人" };
  const 找 = await 找目标(号);
  const 目标 = 找.走 ? 找 : 找.停用;
  // 公海里的客户不走协同，渠道来访照记（T-1629）
  if (!找.走 && 找.公海客户) {
    const { 只记来访 } = await import("./repeat-inquiry-v1-run");
    await 只记来访(我.id, 找.公海客户, 录入.入口, new Date(), await 这次来源(prisma, 录入));
  }
  if (!目标) return { 走: false, 原因: 找.走 ? "" : 找.原因 };
  let { 首条, 负责人名, 项目 } = 目标;
  const { 待分配 } = 目标;
  if (await 我刚领取新建(我.id, 首条.id)) return { 走: false, 原因: "我刚查重领取新建" };
  // 撞上几位、本人对其中一位点过「不是」的（T-1438）：同号协同认首条，会把这次内容写进刚说「不是」的那位。
  // 什么都不写：剩下没点过的由入口出下一位的卡，都点过的由入口放行
  if ((await 点过不是的客户(prisma, 我.id, 目标.ids, 号.值)).size) return { 走: false, 原因: "已填理由新建" };
  // E-850 重复咨询 v1：没有确认卡的入口（首页 AI、新建线索、建档 server action）撞到有人在跟的客户 = 按确认了重复咨询处理（按客户当前状态走三支）。
  // 之前点过「不是同一客户」填了理由的（24 小时内）放行，不再拦。录入人就是负责人、没有项目、待分配的仍走下面旧路径
  // 已批准的二次新建（P-挂靠-06，E-850 r3「批准即放行」）：与老客户有没有项目无关，批准过就放行新建，不写沟通、不通知
  if (await 已批准二次新建可放行(prisma, 我.id, 目标.ids, 号.值)) {
    return { 走: false, 原因: "二次新建已批准" };
  }
  // 录入人自己就是负责人：下面不推给任何人，渠道来访照记（T-1629）
  if (首条.salesOwnerId === 我.id) {
    const { 只记来访 } = await import("./repeat-inquiry-v1-run");
    await 只记来访(我.id, 首条.id, 录入.入口, new Date(), await 这次来源(prisma, 录入));
  }
  // 待分配占着的照旧通知能分配的人；占着的人停用了 = 接不了
  const 可走v1 = (!待分配 || !找.走) && 首条.salesOwnerId !== 我.id && 项目?.ownerId !== 我.id && (await 入口走v1());
  const 接不了 = 可走v1 && !!组织 && !!(await 该交上级的原因(组织, 首条.salesOwnerId!));
  if (可走v1 && (项目 || 接不了)) {
    const 否 = await prisma.entDupeHit.findFirst({ where: { userId: 我.id, customerId: 首条.id, repeatChoice: "填理由新建", createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } }, select: { id: true } });
    // 关着 dedup-trace（试验田）没有台账行：「不是」记在本人签名 cookie 里，同一条规则（24 小时、同客户、同号）；开着时不走这句，行为不变
    if (否 || (!能力("dedup-trace") && (await 点过不是的客户(prisma, 我.id, [首条.id], 号.值)).has(首条.id))) return { 走: false, 原因: "已填理由新建" };
    // 接不了：有没有在推项目都交直属上级手动指定；连点由收尾认「同一条咨询」，不看沟通记没记过
    if (接不了 || !(await 十分钟内记过(首条.id, 我.id, 号.值))) {
      const { 走重复咨询分支, 接不了转手动指定 } = await import("./repeat-inquiry-v1-run");
      const 来源 = await 这次来源(prisma, 录入);
      const 材料 = { 渠道: 来源 || null, 原文: 录入.内容 ?? null, 撞键: { 类型: 号.类型, 值: 号.值 } };
      const 行 = await prisma.entDupeHit.findFirst({ where: { userId: 我.id, customerId: 首条.id, repeatChoice: null }, orderBy: { createdAt: "desc" }, select: { id: true } });
      const 话 = 接不了 ? await 接不了转手动指定({ id: 我.id, name: 我.name }, 首条.id, 录入.入口, new Date(), 材料) : null;
      if (话) await 告诉等确认的接手人(我, 首条.id, new Date(), [材料.渠道, 录入.内容, 号.值]); // T-1320：没走分支的这支也告诉接手人，有没有在推项目都告诉
      // 话空 = 客户在转让交接中：有在推项目的照原来推；没有的、停用的往下照旧
      const r = 话 ? { 已推: true, 提示: 话, 走了: "手动指定" } : 项目 && 找.走 ? await 走重复咨询分支({ id: 我.id, name: 我.name }, 首条.id, 录入.入口, new Date(), 材料) : { 已推: false, 提示: "", 走了: "" };
      // 没推出去（没有可推的人）：不回「走: true」，免得这条录入整条消失，往下走原来的同号记录路径
      if (r.已推) {
        if (行) await prisma.entDupeHit.updateMany({ where: { id: 行.id, repeatChoice: null }, data: { repeatChoice: "确认重复咨询" } });
        return { 走: true, 客户id: 首条.id, 项目id: 项目?.id ?? null, 负责人名, 反馈: r.提示, 已记过: false, 邀请: "不用", followUpId: "", ...(r.走了 === "手动指定" ? { 手动指定: true as const } : {}) };
      }
    }
  }
  if (!找.走) return { 走: false, 原因: 找.原因 };
  // 重复咨询遇沉睡客户自动分配（E-706，开关默认关；关着 / 不合条件 / 挑不到人都没换 = 下面照旧并到现负责人）。
  // 10 分钟内同人同号再点（已记过）不再换，免得同一次录入换两回；换了以后留痕写在换人后的项目上、按新负责人通知
  let 自动分配: { 原: string; 新: string } | undefined;
  if (项目 && !待分配 && !(await 十分钟内记过(首条.id, 我.id, 号.值))) {
    // 入口开关关着 = 整条回旧流程：负责人接不了也照旧由系统换人，不交上级（开着时接不了的上面已交上级，走到这里的不换人、照旧并进去）
    const 换 = await 重复咨询遇沉睡自动分配({ 我, 客户: 首条, 待分配: !!待分配, 入口: 录入.入口, 不判接不了: !(await 入口走v1()) });
    if (换.换了) {
      项目 = { id: 换.项目.id, ownerId: 换.项目.ownerId, channel: 换.项目.channel, 负责人名: 换.新.名 };
      负责人名 = 换.新.名;
      首条 = { ...首条, salesOwnerId: 换.客户负责人Id };
      自动分配 = { 原: 换.原.名, 新: 换.新.名 };
    } else if (换.已触发) {
      // 已触发但没换成（被别人先换了 / 验证中）：现负责人可能刚被别人换掉，重读一次，通知、组员邀请发给现负责人
      const 再 = await 找目标(号);
      if (再.走 && 再.项目 && !再.待分配) {
        项目 = 再.项目;
        负责人名 = 再.负责人名;
        首条 = 再.首条;
      }
    }
  }
  const 来源 = await 看全部(() => 这次来源(prisma, 录入));
  const 现有 = await 看全部(() => 现有来源们(prisma, 首条.id, 项目?.channel?.name));
  const 拼 = 拼内容(号, 我.name, 录入.入口, 来源, 现有, 录入.内容);
  const now = new Date();

  // 组员还没同意时看不到这位客户和项目，整段按全部看；写的只有下面这几行
  let 记: { followUpId: string; 已记过: boolean; 邀请: 邀请结果; 成员状态: string | null };
  try {
    记 = await 看全部(() =>
      查完再写(async (tx) => {
        const 已有 = await tx.followUp.findFirst({
          where: { customerId: 首条.id, ownerId: 我.id, title: { startsWith: 同号标题 }, content: { contains: 号.值 }, createdAt: { gte: new Date(now.getTime() - 幂等窗) }, deletedAt: null },
          select: { id: true },
        });
        const 成员 = 项目 ? await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: 项目.id, userId: 我.id } }, select: { id: true, inviteStatus: true, createdAt: true } }) : null;
        const 现状: 邀请结果 = !项目 || 项目.ownerId === 我.id ? "不用" : 成员?.inviteStatus === "JOINED" ? "已在组里" : 成员?.inviteStatus === "INVITED" ? "等回复" : 成员?.inviteStatus === 入组申请状态 && !申请已过期(成员.createdAt) ? "申请中" : "发了";
        if (已有) return { followUpId: 已有.id, 已记过: true, 邀请: 现状, 成员状态: 成员?.inviteStatus ?? null };

        const f = await tx.followUp.create({
          data: { type: "OTHER", title: 拼.标题, content: 拼.内容, status: "已完成", occurredAt: now, customerId: 首条.id, ownerId: 我.id },
          select: { id: true },
        });
        if (项目) {
          await tx.followUpProject.create({ data: { followUpId: f.id, projectId: 项目.id, node: 同号节点 } });
          await 记沟通编号(tx, f.id, 项目.id, null, now);
        }
        if (项目 && 现状 === "发了") {
          // 拒绝过的再邀一次（加组员 同样的规矩）：这次撞号是新信号
          if (成员) await tx.projectMember.update({ where: { id: 成员.id }, data: { inviteStatus: "INVITED", invitedById: null } });
          else await tx.projectMember.create({ data: { projectId: 项目.id, userId: 我.id, roleId: null, inviteStatus: "INVITED", invitedById: null } });
        }
        return { followUpId: f.id, 已记过: false, 邀请: 现状, 成员状态: 成员?.inviteStatus ?? null };
      }),
    );
  } catch (e) {
    if (e instanceof 只读错误) return { 走: false, 原因: "只读身份" };
    throw e;
  }

  // 有在职负责人、客户名下没有在推项目：记在客户上、告诉负责人的这条路也记渠道来访（T-1629）。录入人就是负责人的上面记过了
  if (找.走 && !项目 && !待分配 && 首条.salesOwnerId !== 我.id) {
    const { 只记来访 } = await import("./repeat-inquiry-v1-run");
    await 只记来访(我.id, 首条.id, 录入.入口, now, 来源, { followUpId: 记.followUpId });
  }

  // 客户三态：这条是系统留痕、不算沟通，不重算、不续钟（文件头；夜扫按标题排除它，见 same-number-mark.ts）

  const 自己负责 = !待分配 && (首条.salesOwnerId === 我.id || (!!项目 && 项目.ownerId === 我.id));
  // 列表口径（限定层，含 11-04 市场成员「自己创建、不在公海」）看得到也算：直接按当前身份查一次
  const 列表看得到 = async () => !!(await prisma.customer.findFirst({ where: { id: 首条.id }, select: { id: true } }));
  const 看得见 = 看得到(首条, await 读的我(defaultClient)) || 记.成员状态 === "JOINED" || 自己负责 || (await 列表看得到());
  const 反馈 = 拼反馈(负责人名, 自己负责, !!项目, 记.邀请, 看得见 ? (await 名字打码器(我.id)).名(全称或显名(首条), 首条.id) : null, !!待分配, 自动分配);

  if (!记.已记过) {
    if (可走v1 && !项目) await 告诉等确认的接手人(我, 首条.id, now, [来源, 录入.内容, 号.值]); // T-1320：没有在推项目、等接手确认的
    // 待分配（X-87）：链到那条待分配线索，能分配的人从那里分；建的人只是占位，不发
    const 链接 = 待分配 ? `/projects/${待分配.id}` : 项目 ? `/projects/${项目.id}` : `/customers/${首条.id}`;
    // 自动分配过的：原项目负责人、客户负责人已由 重复咨询遇沉睡自动分配 另发过，这里只告诉新项目负责人这次录了什么
    const 收 = 待分配 ? 能分配的人们(await 读组织()) : 自动分配 ? [项目?.ownerId] : [项目?.ownerId, 首条.salesOwnerId];
    // 推到飞书的不带号码、不带录入的沟通原文（P-转-12 提醒里不带手机号，审核 11-18 P1-2）：只说谁、从哪录的，原文去沟通记录看。
    // 客户名就是号码的、全称简称都空着的换成客户编号（首条撞的 带着 显名列）
    await 按能开发(收.filter((u) => u !== 我.id), {
      kind: "撞号",
      title: `${我.name} 再次录入了同一号码${拼.不同 ? "（来源不同）" : ""}：${通知里的客户名(首条)}`,
      body: 通知正文(我.name, 录入.入口, 来源, 拼.不同 ? 现有 : [], !!录入.内容?.trim(), !!项目),
      无链正文: 通知正文(我.name, 录入.入口, 来源, 拼.不同 ? 现有 : [], !!录入.内容?.trim(), !!项目, false),
      link: 链接,
      key: `same-number:${记.followUpId}`,
    }, 待分配 ? 没负责人找 : { id: 项目?.ownerId ?? 首条.salesOwnerId!, name: 负责人名 });
    if (记.邀请 === "发了") {
      await notify([我.id], {
        kind: "项目邀请",
        title: `你录入的号码已在 ${负责人名} 的项目里，系统邀请你加入项目组`,
        body: "同意以后才看得到这个项目。",
        link: 项目 ? `/projects?focus=invite:${encodeURIComponent(项目.id)}` : "/projects",
        key: `same-number-invite:${记.followUpId}`,
      });
    }
    await recordAudit({
      user: 我,
      action: "create",
      entity: "FollowUp",
      entityId: 记.followUpId,
      summary: `${拼.标题}：${我.name} 录入${客户引(首条)}的号码，记录写入${项目 ? "现有项目" : "客户沟通记录"}${待分配 ? "（待分配，通知能分配的人）" : ""}${记.邀请 === "发了" ? "；系统因撞号发出组员邀请" : ""}`,
      detail: { 客户: 首条.id, 项目: 项目?.id ?? null, 待分配项目: 待分配?.id ?? null, 入口: 录入.入口, 来源, 现有来源: 现有, 来源不同: 拼.不同, 邀请: 记.邀请 },
    });
  }

  return { 走: true, 客户id: 首条.id, 项目id: 项目?.id ?? null, 负责人名, 反馈, 已记过: 记.已记过, 邀请: 记.邀请, followUpId: 记.followUpId, ...(自动分配 ? { 自动分配 } : {}) };
}

/**
 * 导入、同步撞号：只在已有项目写一条醒目备注和来源，不发邀请、不通知（批量动作，一发就刷屏）。
 * 在导入的事务里调。公海、占位、停用、没有项目都不写；同客户、同号、同来源只记一次（同步跑多少轮都一条）。回写下的沟通 id，撤回要用。
 * 和 同号再次录入 一样是系统留痕：不续最近跟进（apply.ts 收尾按标题滤掉）、不拨三态钟（夜扫按标题排除）
 */
export async function 同号只记备注(
  tx: Prisma.TransactionClient,
  参数: { customerId: string; 操作人: string; 号: 验好的号; 入口: string; 渠道id?: string | null; 来源?: string | null },
): Promise<string | null> {
  if (!有规矩("权限")) return null;
  const { customerId, 操作人, 号, 入口 } = 参数;
  const 客户 = await tx.customer.findUnique({
    where: { id: customerId },
    select: { pool: { select: { customerId: true } }, salesOwner: { select: { active: true, email: true } } },
  });
  if (!客户 || 客户.pool || !客户.salesOwner?.active || 客户.salesOwner.email === 无负责人占位邮箱) return null;
  const 项目 = await 挑项目(tx, customerId);
  if (!项目) return null;
  const 行上来源 = await 这次来源(tx, 参数);
  const 真来源 = 行上来源 === "其他" ? "" : 行上来源;
  const 来源 = 真来源 || 入口;
  const 谁 = (await tx.user.findUnique({ where: { id: 操作人 }, select: { name: true } }))?.name ?? "导入";
  // 行上没写来源时只记是哪个系统来的，不算「来源不同」
  // 「Excel 导出」这种叫法拼「导入」会成「Excel 导出导入」（11-03 B6-8），换成「Excel 导入」；来源那格照旧，去重认的是它
  const 入口文字 = 入口.endsWith("导出") ? 入口.replace(/导出$/, "导入") : `${入口}导入`;
  const 拼 = 拼内容(号, 谁, 入口文字, 来源, 真来源 ? await 现有来源们(tx, customerId, 项目.channel?.name) : [], null);
  const 已有 = await tx.followUp.findFirst({
    where: { customerId, title: { startsWith: 同号标题 }, AND: [{ content: { contains: 号.值 } }, { OR: [来源, 名字号打码(来源)].map((s) => ({ content: { contains: `来源：${s}，` } })) }], deletedAt: null },
    select: { id: true },
  });
  if (已有) return null;
  const f = await tx.followUp.create({
    data: { type: "OTHER", title: 拼.标题, content: 拼.内容, status: "已完成", customerId, ownerId: 操作人 },
    select: { id: true },
  });
  await tx.followUpProject.create({ data: { followUpId: f.id, projectId: 项目.id, node: 同号节点 } });
  return f.id;
}

export type 同号提醒 = { id: string; /** 打码要认的客户 */ customerId: string; 谁: string; 何时: Date; 重点: boolean; 摘要: string };

/**
 * 项目详情顶上那条提醒要的：最近几次同号再次录入（首行写着谁、什么号、什么来源；第二行是来源不同的说明）。
 * 客户详情顶上同一条（11-03 B6-9）传这位客户名下列出来的那几个项目，合起来取最近 5 条
 */
export async function 同号提醒们(projectId: string | readonly string[]): Promise<同号提醒[]> {
  if (typeof projectId !== "string" && !projectId.length) return [];
  const 们 = await 看全部(() =>
    prisma.followUpProject.findMany({
      where: { projectId: typeof projectId === "string" ? projectId : { in: [...projectId] }, node: 同号节点, followUp: { deletedAt: null } },
      select: { followUp: { select: { id: true, customerId: true, title: true, content: true, occurredAt: true, owner: { select: { name: true } } } } },
      orderBy: { followUp: { occurredAt: "desc" } },
      take: 5,
    }),
  );
  return 们.map(({ followUp: f }) => {
    const 重点 = f.title === 重点标题;
    const [首行 = "", 次行 = ""] = f.content.split("\n");
    return { id: f.id, customerId: f.customerId, 谁: f.owner.name, 何时: f.occurredAt, 重点, 摘要: 重点 ? `${首行}；${次行}` : 首行 };
  });
}
