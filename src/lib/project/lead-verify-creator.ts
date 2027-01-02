/**
 * E-1006 线索验证时限：30 / 60 / 90 分钟，90 分钟由创建人代判（12-07 定案）。
 * 节拍：起钟 +30 提醒被等的人，+60 再提醒，+90 通知代判人（总管理终判不让代判，90 只再提醒总管理一次）；
 * 每一步 = 上一步实际发出的时刻 + 30 分钟，落在免打扰 / 周末 / 节假日的推到下一个工作日免打扰结束那刻（首条步后，同 E-843 的 30/60/90）；开关父键同超时自动转。
 * 计时范围：销售初判（线索分到销售、销售没判）、市场复核、销售终验、总管理终判。
 * 代判人：创建人（在职、不是被等的那位）→ 他的直属上级（离职的按离职前上级，须在职、不是被等的）→ 总管理。
 * 代判入口服务端拦：只有当前被指定的代判人、只在 90 分钟通知发出之后、只在该步还没判时能用；选项：
 *   销售初判 = 有效 / 无效；市场复核 = 有效 / 无效（无效要写原因）；销售终验 = 只能「接受复核」；总管理终判 = 不能代判。
 * 记录写「创建人代判」（兜底的照实写「直属上级代判」「总管理代判」），被等的人和他们的直属上级收到通知。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { type 组织 } from "@/lib/biz-core/org";
import { 市场复核人们, 是系统管理员of, 直属上级of, 离职直属上级 } from "@/lib/project-core/org-core";
import { 打得开项目的 } from "@/lib/biz-core/project-links";
import { 到卡, 验证落点 } from "@/lib/project-core/card-anchors";
import { 跨并重新起算时刻们 } from "@/lib/biz-core/merge-restart";
import { 不执行, 首条提醒到期, 首条步后, 超时提醒到期 } from "@/lib/biz-core/overdue-clock";
import { 按能开发, 没负责人找 } from "@/lib/biz-core/notice-open-enroll";
import { 读市场成员们 } from "@/lib/biz-core/market-members-db";
import { 系统 } from "@/lib/project-core/timeout";
import { MQL合格去 } from "@/lib/project/mql";
import { 改节点, 有效沟通差of } from "@/lib/project/db";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 缺有效沟通还差 } from "@/lib/biz-core/stage-gates";
import { 步叫法 } from "@/lib/project-core/lead-verify-words"; import { 清空 } from "@/lib/project-core/lead-verify-reopen";
import { 读当前, 在验证, 判过了, 快照, 抢这一步, 写状态, 判死, 核无效原因, 字, 说明上限, 创建人是销售, 看不到, type 谁, type 结果, type 待挂凭证 } from "@/lib/project/lead-verify"; import { 无效交给 } from "@/lib/biz-core/lead-verify-route";

export type 验证钟步 = "销售初判" | "市场复核" | "销售终验" | "总管理终判";
export type 节拍 = "30" | "60" | "90";
/** 站内通知 kind（同 lead-verify-timeout 的 验证时限通知种类；那边引这边，这里不能反引，免得循环） */
export const 代判通知种类 = "验证时限";

type 起钟列 = { verifiedAt: Date | null; reviewedAt: Date | null; ackedAt: Date | null; salesAck: string | null; updatedAt?: Date | null };

/**
 * 进入这一步的时刻；销售初判 = 「建线索、最后一次分配 / 领取 / 转派（换手时刻）、验证行更新（撤回验证后重新等）」里最晚的一个，
 * 新负责人刚接手不会立刻被催、被代判；读不出 = null
 */
export function 步起点(步: 验证钟步, v: 起钟列 | null, 建于: Date | null, 换手于?: Date | null): Date | null {
  if (步 === "销售初判") {
    const 们 = [v?.updatedAt, 建于, 换手于].filter((d): d is Date => !!d);
    return 们.length ? new Date(Math.max(...们.map((d) => d.getTime()))) : null;
  }
  if (!v) return null;
  if (步 === "市场复核") return v.verifiedAt;
  if (步 === "销售终验") return v.reviewedAt;
  return v.salesAck === "提交异议" ? v.ackedAt : v.verifiedAt;
}

/**
 * 项目最近一次换手（分配 / 公海领取 / 转派 / 待分配到点分到人）的时刻，一批一次查：
 * 取 ProjectNodeLog（kind transfer / pool-claim）的 at 和 EntLeadAssign 的 createdAt 里最晚的；都没有 = 没这个键。不加列
 */
export async function 换手时刻们(ids: string[]): Promise<Map<string, Date>> {
  const 结: Map<string, Date> = new Map();
  if (!ids.length) return 结;
  const 记 = (id: string | null, t: Date) => { if (id && (!结.get(id) || t.getTime() > 结.get(id)!.getTime())) 结.set(id, t); };
  const 痕们 = await 看全部(() => 分段查(ids, (段) => prisma.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: { in: ["transfer", "pool-claim"] } }, select: { projectId: true, at: true } })));
  const 分们 = await 看全部(() => 分段查(ids, (段) => prisma.entLeadAssign.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, createdAt: true } })));
  for (const l of 痕们) 记(l.projectId, l.at);
  for (const a of 分们) 记(a.projectId, a.createdAt);
  return 结;
}
async function 换手于(id: string): Promise<Date | null> { return (await 换手时刻们([id])).get(id) ?? null; }

/**
 * 一遍里这一步该发哪一拍：没发过 30 → 起钟 +30；发过 30 没发 60 → 30 实际发出 +30；发过 60 没发 90 → 60 实际发出 +30。免打扰 / 周末 / 节假日什么都不做。
 * 旧节拍 = 90 拍生效前就在等的行：照原来的 60 分钟提醒、再 30 分钟再提醒，不进 90 拍（上线那一刻不群发）
 */
export function 该发哪拍(起: Date, 已发: { 30?: Date | null; 60?: Date | null; 90?: Date | null }, 现在: Date, 旧节拍 = false): 节拍 | null {
  if (不执行(现在)) return null;
  if (旧节拍) {
    if (!已发[30]) return 现在.getTime() >= 超时提醒到期(起).getTime() ? "30" : null;
    if (!已发[60]) return 现在.getTime() >= 首条步后(已发[30]).getTime() ? "60" : null;
    return null;
  }
  if (!已发[30]) return 现在.getTime() >= 首条提醒到期(起).getTime() ? "30" : null;
  if (!已发[60]) return 现在.getTime() >= 首条步后(已发[30]).getTime() ? "60" : null;
  if (!已发[90]) return 现在.getTime() >= 首条步后(已发[60]).getTime() ? "90" : null;
  return null;
}

/** 一条线索这一步的 90 拍通知键头（verify-timeout:项目:起钟时刻）。扫描发通知和代判核通知共用这一个函数，两边起点不会对不上 */
export const 通知键头 = (id: string, 起: Date) => `verify-timeout:${id}:${起.toISOString()}`;
/** 并入申请结束后「重新起算」：起点取 max(原起点, 重新起算时刻)；扫描和代判都走这一个 */
export function 并后起点(原起: Date | null, 重起?: Date | null): Date | null {
  if (!原起) return null;
  return 重起 && 重起.getTime() > 原起.getTime() ? 重起 : 原起;
}
/** 代判核「90 拍通知已发」：只认当前这一轮（并入后重新起算的起点）的 :90 键，旧一轮的 90 通知不算 */
async function 九十通知已发(projectId: string, 起: Date | null, 现在: Date): Promise<boolean> {
  if (!起) return false; // 读不出起点的不走钟（扫描也不发），没有 90 通知
  const 重 = (await 跨并重新起算时刻们(prisma, [projectId])).get(projectId);
  const 真起 = 并后起点(起, 重)!;
  const n = await prisma.entNotice.findFirst({ where: { kind: 代判通知种类, dedupeKey: `${通知键头(projectId, 真起)}${代判键后缀}`, createdAt: { lte: 现在 } }, select: { id: true } });
  return !!n;
}

export type 代判人 = { 人们: string[]; 称: "创建人" | "直属上级" | "总管理" };

/**
 * 内存里先挡一道（项目详情每个项目都问一次，免得白查库）：项目没建满 90 分钟一定不是；代判人只可能是创建人、创建人的直属上级（离职的按离职前上级）、总管理；
 * 都不是 = 一定不是代判人，调用方直接当 null、不查库。是 = 只说「可能」，真资格仍由 我能代判 在服务端核（90 分钟、这步还没判）
 */
export function 可能是代判人(org: 组织, 创建人: string, meId: string, 建于?: Date | null, 现在: Date = new Date()): boolean {
  // 每一步的起点都不早于建项目的时刻，90 拍通知又在起点 +90 分钟之后：项目还没建满 90 分钟，一定没有 90 通知
  if (建于 && 现在.getTime() < 建于.getTime() + 90 * 60_000) return false;
  if (meId === 创建人) return true;
  if (是系统管理员of(org, meId)) return true;
  const 上 = org.成员.has(创建人) ? 直属上级of(org, 创建人) : 离职直属上级(org, 创建人);
  return 上 === meId;
}

/** 谁代判：创建人（在职、不是被等的）→ 直属上级（在职、不是被等的）→ 总管理（不含被等的）。没人 = 人们为空 */
export function 解析代判人(org: 组织, 创建人: string, 被等: readonly string[]): 代判人 {
  const 在 = org.成员.has(创建人);
  if (在 && !被等.includes(创建人)) return { 人们: [创建人], 称: "创建人" };
  const 上 = 在 ? 直属上级of(org, 创建人) : 离职直属上级(org, 创建人);
  if (上 && org.成员.has(上) && !被等.includes(上)) return { 人们: [上], 称: "直属上级" };
  return { 人们: [...org.成员.keys()].filter((id) => 是系统管理员of(org, id) && !被等.includes(id)), 称: "总管理" };
}

/** 解析代判人用的「被等」：市场复核再加上初判的代判人（他已经表过态，不能再自己复核自己，不自问自答） */
export function 代判排除们(org: 组织, 步: 验证钟步, p: { ownerId: string; creatorId: string; customer?: unknown; 代判人?: string | null }): string[] {
  const 被 = 被等们(org, 步, p);
  return 步 === "市场复核" && p.代判人 ? [...被, p.代判人] : 被;
}

/** 这一步被等的人们（初判 / 终验 = 负责人；市场复核 = 能复核的人们） */
export function 被等们(org: 组织, 步: 验证钟步, p: { ownerId: string; creatorId: string; customer?: unknown }): string[] {
  if (步 === "市场复核") return 市场复核人们(org, p as Parameters<typeof 市场复核人们>[1]);
  if (步 === "总管理终判") return [...org.成员.keys()].filter((id) => 是系统管理员of(org, id));
  return [p.ownerId];
}

export const 代判键后缀 = ":90";
/** 代判人去判的地方：项目列表页「待复核的线索」那一块（VerifyInbox 的 id） */
export const 代判列表链接 = "/projects#verify-inbox";
const 拒 = (error: string): 结果 => ({ ok: false, error });

/**
 * E-1012：代判「有效」（销售初判）和代判「接受复核」（销售终验）要和正常判有效同一个标准——有效沟通先填齐。
 * 缺哪几项 = 线索验证节点配的必填（没配看需求状态），就是 推进关 用的 有效沟通差of 同一个函数；页面灰按钮、服务端拦都走这里。
 * 项目不在了 / 读不出 = 空数组（调用方自己已核过项目在不在）
 */
export async function 代判缺有效沟通(projectId: string): Promise<string[]> {
  // 看全部：代判人多半看不到这个项目，按他的范围读会读不出、当成不缺（T-0899）
  return 看全部(async () => {
    const 行 = await prisma.project.findUnique({ where: { id: projectId } });
    return 行 ? 有效沟通差of(prisma, 行, await 生效组织规则())() : [];
  });
}

export type 代判选 = { 有效?: boolean; 接受?: boolean; invalidReason?: unknown; 凭证?: unknown; 说明?: unknown };

/** 创建人（或兜底人）代判。me = 点按钮的人；只在服务端核资格后才动 */
export async function 创建人代判(me: 谁, projectId: string, 步: 验证钟步, 选: 代判选, 现在: Date = new Date()): Promise<结果> {
  // 是否企业版由唯一调用方 线索代判Action → 验证一步（projects/actions.ts）先挡过，这里不再判
  if (步 === "总管理终判") return 拒("管理员最终确认这一步不能代判");
  if (步 !== "销售初判" && 步 !== "市场复核" && 步 !== "销售终验") return 拒("这一步不能代判");
  if (步 === "销售终验" && 选.接受 !== true) return 拒("代判负责人确认这一步只能接受复核，提交异议只能负责人本人提");
  if (步 !== "销售终验" && typeof 选.有效 !== "boolean") return 拒("代判只能选有效或无效（不能选还需培育）");
  const { p, v, org, 待, 已并入 } = await 读当前(projectId);
  if (!p) return 看不到;
  const 被等 = 被等们(org, 步, p);
  const 代 = 解析代判人(org, p.creatorId, 代判排除们(org, 步, p));
  // 规则 28：不归我代判、项目我也看不到的，走到哪一步都不说
  if (!代.人们.includes(me.id) && !(await prisma.project.count({ where: { id: p.id } }))) return 看不到;
  if (已并入) return 拒(已并入);
  if (!在验证(p) || p.awaitAssignAt) return 拒("这条线索已经不在「线索验证」了，刷新看看");
  const 初判等 = 步 === "销售初判" && !待 && (!v || (v.verdict === "暂未判定" && !v.finalResult && !v.verifiedAt));
  if (步 === "销售初判" ? !初判等 : 待 !== 步) return 判过了;
  if (!代.人们.includes(me.id)) return 拒("只有被指定的代判人能代判这一步");
  const 建 = await 看全部(() => prisma.project.findUnique({ where: { id: p.id }, select: { createdAt: true } }));
  const 起 = 步起点(步, v, 建?.createdAt ?? null, 步 === "销售初判" ? await 换手于(p.id) : null);
  if (!(await 九十通知已发(p.id, 起, 现在))) return 拒("还没到 90 分钟，不能代判");
  // E-1012：代判有效 / 接受复核和正常判有效同一道门（初判判无效、市场复核不受限；终验只能等销售补齐）
  if (步 === "销售终验" || (步 === "销售初判" && 选.有效)) {
    const 差 = await 代判缺有效沟通(p.id);
    if (差.length) return 拒(缺有效沟通还差(差));
  }
  const 说明 = 字(选.说明, 说明上限);
  const 记 = `${代.称}代判${说明 ? `：${说明}` : ""}`;
  const 做人: 谁 = { id: me.id, role: "ADMIN" };
  // 系统身份推节点，项目历史里留「X 代判」看得出是谁；验证日志照记真人
  const 代判名 = (await prisma.user.findUnique({ where: { id: me.id }, select: { name: true } }))?.name ?? "";
  const 留痕备注 = `${代判名 ? `${代判名}（${代.称}）` : 代.称}代判`;
  const 读 = 快照(v);
  let r: 结果;
  // 推节点包 看全部：资格上面已核过，代判人（如直属市场管理）的可见范围会把这笔写当只读挡掉（T-0899）
  if (步 === "销售终验") {
    const 系统人: 谁 = { id: 系统.id, role: "ADMIN" };
    let 抢到 = false; // 改节点遇到「已在目标节点」直接回 ok、不跑同事务：没抢到这一步就不能当成代判成功
    r = await 看全部(() => 改节点(系统人, p.id, { phase: "线索", node: MQL合格去 }, undefined, {
      验证放行: true, 入口: "线索验证判定", 系统代推: true, 留痕备注,
      同事务: async (tx) => {
        if (!(await 抢这一步(tx, p.id, 读, { salesAck: "接受复核", ackedAt: 现在, verdict: "有效线索", finalResult: "有效线索", pending: null }))) return 判过了;
        await tx.entLeadVerifyLog.create({ data: { projectId: p.id, step: "销售终验", verdict: "接受复核", note: 记, userId: me.id } });
        抢到 = true;
        return null;
      },
    }));
    if (r.ok && !抢到) return 判过了;
  } else if (步 === "市场复核") {
    const 段 = { reviewResult: 选.有效 ? "有效" : "无效", reviewNote: 记, reviewedById: me.id, reviewedAt: 现在 };
    if (选.有效) r = await 写状态(p.id, 读, { ...段, pending: "销售终验" }, { step: "市场复核", verdict: "有效", note: 记, userId: me.id }, true);
    else {
      const 原因 = await 核无效原因(选.invalidReason, p.customerId, 选.凭证, me.id, p.id);
      if (!原因.ok) return 原因;
      r = await 判死(做人, p.id, 读, "市场复核", 记, { ...段, invalidReason: 原因.值 });
    }
  } else if (选.有效) {
    // 同销售终验：推节点和抢这一步在同一个事务里，先抢这一步再写日志；负责人先判了无效 = 抢不到，整体回滚、节点不动
    let 抢到 = false; // 同上：节点已被负责人推到目标节点时 改节点 不跑同事务，没抢到就是判过了
    r = await 看全部(() => 改节点({ id: 系统.id, role: "ADMIN" }, p.id, { phase: "线索", node: MQL合格去 }, undefined, {
      验证放行: true, 入口: "线索验证判定", 系统代推: true, 留痕备注,
      同事务: async (tx) => {
        if (!(await 抢这一步(tx, p.id, 读, { ...清空, verifiedById: me.id, verifiedAt: 现在, verifyNote: 记, invalidReason: null, verdict: "有效线索", finalResult: "有效线索", pending: null }))) return 判过了;
        await tx.entLeadVerifyLog.create({ data: { projectId: p.id, step: "销售初判", verdict: "有效", note: 记, userId: me.id } });
        抢到 = true;
        return null;
      },
    }));
    if (r.ok && !抢到) return 判过了;
  } else {
    const 原因 = await 核无效原因(选.invalidReason, p.customerId, 选.凭证, me.id, p.id);
    if (!原因.ok) return 原因;
    const 挂: 待挂凭证 = 原因.凭证id ? { 凭证id: 原因.凭证id, 客户: p.customerId, 用户: me.id, 项目: p.id, 原因: 原因.值 } : undefined;
    const 验证人 = { verifiedById: me.id, verifiedAt: 现在, verifyNote: 记 };
    if (创建人是销售(org, p.creatorId, await 读市场成员们(org))) r = await 判死(做人, p.id, 读, "销售初判", 记, { ...清空, ...验证人, invalidReason: 原因.值 }, false, 挂);
    else r = await 写状态(p.id, 读, { ...清空, ...验证人, invalidReason: 原因.值, verdict: "初验无效", pending: await 无效交给(org) }, { step: "销售初判", verdict: "无效", reason: 原因.值, note: 记, userId: me.id }, true, 挂);
  }
  if (!r.ok) return r;
  // 被等的人和他们的直属上级都收到通知（去掉点按钮的人）
  const 收 = new Set<string>();
  for (const id of 被等) { 收.add(id); const 上 = 直属上级of(org, id) ?? 离职直属上级(org, id); if (上) 收.add(上); }
  收.delete(me.id);
  const 负责人 = await prisma.user.findUnique({ where: { id: p.ownerId }, select: { id: true, name: true } });
  const 收人 = [...收].filter((id) => org.成员.has(id));
  const 打得开 = await 打得开项目的(收人, p.id);
  // 打得开的直达验证面板（带 ?card=，转到客户页也弹得出，T-1898）；打不开的去「待复核的线索」那一页
  for (const [人们, link] of [[收人.filter((id) => 打得开.has(id)), 到卡(p.id, 验证落点)], [收人.filter((id) => !打得开.has(id)), "/projects"]] as const)
    if (人们.length) await 按能开发(人们, {
      kind: 代判通知种类, title: `线索验证已由${代.称}代判：${p.name}`,
      body: `这条重复咨询线索在等${步叫法[步]}，超过 90 分钟没判，已由${代.称}代判。`, link,
      key: `verify-proxy:${p.id}:${现在.toISOString()}`,
    }, 负责人 ?? 没负责人找);
  return r;
}

/**
 * 现在等哪一步、按组织该谁代判（只看内存，不查库）；这一步不能代判 = null。
 * 我能代判 和列表粗筛（lead-verify-proxy-list.ts）共用；「90 分钟通知发没发」不在这里核
 */
export function 该谁代判(org: 组织, p: 当前项目, v: 当前["v"], 待: 当前["待"]): { 步: Exclude<验证钟步, "总管理终判">; 代: 代判人 } | null {
  if (!在验证(p) || p.awaitAssignAt) return null;
  const 步 = 待 === "市场复核" || 待 === "销售终验" ? 待 : !待 && (!v || (v.verdict === "暂未判定" && !v.finalResult && !v.verifiedAt)) ? "销售初判" : null;
  return 步 && { 步, 代: 解析代判人(org, p.creatorId, 代判排除们(org, 步, p)) };
}
type 当前 = Awaited<ReturnType<typeof 读当前>>;
type 当前项目 = NonNullable<当前["p"]>;

/** 当前登录人能不能代判这条线索的当前这一步（页面显示按钮用，也限定能点的选项）；不是代判人 / 没到点 / 已判 / 已并入别的项目（创建人代判 也会拒）= null */
export async function 我能代判(meId: string, projectId: string, 现在: Date = new Date()): Promise<{ 步: 验证钟步; 称: 代判人["称"]; 选项: ("有效" | "无效" | "接受复核")[]; 缺项: string[] } | null> {
  const { p, v, org, 待, 已并入 } = await 读当前(projectId);
  const 该 = p && !已并入 ? 该谁代判(org, p, v, 待) : null;
  if (!p || !该?.代.人们.includes(meId)) return null;
  const { 步, 代 } = 该;
  const 建 = await 看全部(() => prisma.project.findUnique({ where: { id: p.id }, select: { createdAt: true } }));
  const 起 = 步起点(步, v, 建?.createdAt ?? null, 步 === "销售初判" ? await 换手于(p.id) : null);
  if (!(await 九十通知已发(p.id, 起, 现在))) return null;
  // E-1012：页面据此把「代判有效 / 代判接受复核」灰掉并写明缺哪几项（市场复核不受这道门管）
  const 缺项 = 步 === "销售初判" || 步 === "销售终验" ? await 代判缺有效沟通(p.id) : [];
  return { 步, 称: 代.称, 选项: 步 === "销售终验" ? ["接受复核"] : ["有效", "无效"], 缺项 };
}
