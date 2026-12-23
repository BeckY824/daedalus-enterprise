/**
 * 重复咨询遇沉睡客户自动分配（E-706：第 1 阶段同号再次录入，覆盖所有人工录入入口；第 2 阶段出口 C，见 customers/repeat-inquiry-actions.ts）。
 *
 * 客户原话：重复咨询撞到「首次沉睡提醒已触发」的客户，不再并到现负责人名下，改按自动分配换一位销售。
 * 客户还没回口径，下面的默认口径都集中在 重复咨询沉睡口径 / 是已触发 / 录入人不触发 里，改口径只改这几处。
 *
 * 默认口径（12-02 用户定）：
 * - 已触发 = 重复咨询那一刻用 收三态客户 + 算三态 现算（读一位三态），状态不是活跃（沉睡 / 待回收 / 该进公海）；
 *   退回活跃（含「我还在跟」推后）= 未触发，照旧并到现负责人。不读钟上缓存、不看提醒发没发（00:05 翻状态到 08:30 发提醒之间也算触发）
 * - 换哪个项目 = 该客户最近更新的、线索阶段、没结局、不在公海 / 待分配、不在验证中、负责人是在职真人的那一个；没有 = 退回原机制
 * - 挑人排除 = 原项目负责人、客户负责人、录入人（重复咨询换人排除录入人）
 * - 怎么换 = 重复咨询转出（assign-actions.ts，写法同超时转出：令牌、系统操作人、自动分给 排除现负责人、分项目给 全套留痕，名额照算、不看持有上限），
 *   再走 客户随线索（原负责人没有别的进行中项目就连客户一起换）。客户跟着走时三态钟归零（见下）
 * - 挑不到人 = 退回并到现负责人，另通知销售管理和系统管理员；不标待分配
 * - 客户负责人接不了（暂停 / 停用 / 到持有上限）= 不换人，走手动指定（T-0577，repeat-inquiry.ts 该交上级的原因）；同号再次录入在入口开关 入口走v1 关着时不判这一条，照旧由系统换人（不判接不了）
 * - 录入人就是现项目负责人（或客户负责人）= 不触发
 * - 通知：新项目负责人（分配通知）、原项目负责人、客户负责人（若不同）；录入人看到的反馈由同号再次录入拼
 * - 开关 重复咨询遇沉睡客户自动分配（repeat-sleep-switch.ts），默认关；关着时行为与没有这个功能完全一致
 *
 * - 客户跟着换负责人的，该客户沉睡计时归零、回到正常跟进（E-714 A 口径；换人方式「重复咨询分配」，总归零、不计转让次数）；同一个项目换过之后不设间隔限制
 *
 * 入口：同号再次录入（same-number-collab.ts）找到目标之后、写留痕之前调一次；出口 C（市场撞号建「重复咨询-NO.xxx」）在建线索之前调一次；
 * 导入、飞书 / 钉钉同步走 同号只记备注，不触发。两处都只调 重复咨询遇沉睡自动分配 这一个函数：不用另写判定和换人。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { recordAudit } from "@/lib/audit";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 重复咨询转出 } from "@/app/(app)/leads/assign-actions";
import { 企业版 } from "./switch";
import { 读组织 } from "./org";
import { notify } from "./notify";
import { 分配通知 } from "./notice-sources";
import { 通知里的客户名 } from "./notice-mask";
import { 系统操作人 } from "./scheduled-assign";
import { 重复咨询转令牌 } from "./scheduled-assign-token";
import { 读一位三态 } from "./tri-state-hold";
import { 分段查, 存沟通后重算三态 } from "./tri-state-db";
import { 客户随线索, 客户在谁名下话 } from "./reply-overdue";
import { 出口C没人接收件人, 该交上级的原因 } from "./repeat-inquiry";
import { 规则开着 } from "./rules";
import { 读线部门 } from "./assign-eta";
import { 超时转的线 } from "./flow-line-core";
import { 重复咨询沉睡开着 } from "./repeat-sleep-switch";
import type { 三态 } from "./tri-state";
import { 自动分配没开通话, 自动分配能用 } from "./auto-assign-on";

/**
 * 挑人时不把项目分给录入人本人（客户 E-714 第 3 条，我方建议排除，客户还没回；回了不同意就改成 false）。
 * 另外固定排除：原项目负责人、客户负责人（客户和项目不在同一人名下时）
 */
export const 重复咨询换人排除录入人 = true;

/** 默认口径集中在这里 */
export const 重复咨询沉睡口径 = {
  /** 算「首次沉睡已触发」的三态：沉睡待定及之后 */
  已触发状态: ["沉睡", "待回收", "该进公海"] as readonly 三态[],
  /** 录入人是客户负责人也不触发（自己撞自己的客户） */
  录入人是客户负责人不触发: true,
  /** 换人理由（进转让痕、分配通知）。不含 超时自动转 字样：不能被当成超时转、占超时转次数 */
  理由: "重复咨询遇沉睡客户自动分配",
} as const;

export const 是已触发 = (状态: string | null | undefined): boolean => !!状态 && (重复咨询沉睡口径.已触发状态 as readonly string[]).includes(状态);

/** 录入人本人就是现项目负责人（或默认口径下的客户负责人）：不触发，只照旧并进去 */
export function 录入人不触发(我id: string, 项目负责人: string, 客户负责人: string | null | undefined): boolean {
  return 我id === 项目负责人 || (重复咨询沉睡口径.录入人是客户负责人不触发 && !!客户负责人 && 我id === 客户负责人);
}

/** 这位客户首次沉睡提醒算不算已触发：现算三态，三态没开 / 不在计时 = 未触发 */
export async function 首次沉睡已触发(customerId: string, 现在: Date = new Date()): Promise<boolean> {
  const r = await 读一位三态(customerId, 现在);
  return !!r && r.计时 && 是已触发(r.状态);
}

export type 要换的项目 = { id: string; name: string; ownerId: string; 负责人名: string; channel: { name: string } | null };

/** 换哪个项目：最近更新的、线索阶段、没结局、不在公海 / 待分配、不在验证中、负责人是在职真人 */
export async function 挑要换的项目(customerId: string): Promise<要换的项目 | null> {
  const 们 = await 看全部(() =>
    prisma.project.findMany({
      // 验证中的项目不能改派（X-77，同 lead-verify-guard）：不挑它，免得框预告了换人、实际换不成
      where: { customerId, phase: "线索", result: null, pooledAt: null, awaitAssignAt: null, deletedAt: null, NOT: { entLeadVerify: { is: { pending: { not: null } } } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, name: true, ownerId: true, channel: { select: { name: true } } },
    }),
  );
  if (!们.length) return null;
  const 人们 = await 分段查([...new Set(们.map((p) => p.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true, email: { not: 无负责人占位邮箱 } }, select: { id: true, name: true, email: true } }));
  for (const p of 们) {
    const u = 人们.find((x) => x.id === p.ownerId);
    if (u) return { ...p, 负责人名: u.name || u.email };
  }
  return null;
}

export type 客户参 = { id: string; name: string | null; shortName?: string | null; customerNo?: number | null; salesOwnerId: string };

export type 自动分配结果 =
  /** 已触发 = 客户已进沉睡待定、也挑到了项目，但这次没换成（被别人先换了或验证中等）：出口 C 据此不再新建线索（口径第 6 条），把沟通记在这条项目上；
   *  没带 已触发 = 没触发（开关关着、客户活跃、没项目、挑不到人、出错……）：照旧走原流程 */
  | { 换了: false; 原因: string; 已触发?: { 项目: 要换的项目 }; /** 只在 晚发通知 时带：挑不到人 / 判不出线那条通知，调用方确定照旧记上了再发（出错只记日志） */ 发挑不到通知?: () => Promise<void> }
  | {
      换了: true;
      项目: 要换的项目;
      原: { id: string; 名: string };
      新: { id: string; 名: string };
      /** 换完之后客户负责人是谁（客户随线索跟着走时 = 新） */
      客户负责人Id: string;
      客户去向: "跟着走" | "留给原负责人" | "不动";
    };

const 退回 = (原因: string, 已触发项目?: 要换的项目): 自动分配结果 => ({ 换了: false, 原因, ...(已触发项目 ? { 已触发: { 项目: 已触发项目 } } : {}) });

/**
 * 主函数：判触发、挑项目、换人、客户随线索、发通知、记操作日志。回 换了 = 项目负责人已经换了（调用方把留痕写在这条项目上、按新负责人通知 / 反馈）；
 * 没换（任何原因）= 调用方照旧并到现负责人，什么都没改。出错也当没换（不挡录入）
 */
export async function 重复咨询遇沉睡自动分配(参: { 我: { id: string; name: string }; 客户: 客户参; 待分配?: boolean; 入口: string; 现在?: Date; /** 同号再次录入、入口开关关着时给：回旧流程，负责人接不了也照旧换人 */ 不判接不了?: boolean; /** 挑不到人时先不发通知，交给调用方发 */ 晚发通知?: boolean }): Promise<自动分配结果> {
  try {
    // 系统在换人（同超时转的后台扫），不受录入人那一份可见范围限制：录入人（市场、别的销售）看不到这条线索也要换得了
    return await 看全部(() => 做(参));
  } catch (e) {
    console.error("[重复咨询遇沉睡自动分配] 出错，照旧并到现负责人", e);
    return 退回("出错");
  }
}

type 判结果 = { ok: true; 项目: 要换的项目 } | { ok: false; 原因: string; 已触发项目?: 要换的项目; 判不出线?: true; 项目?: 要换的项目 };

/** 判这次能不能换、换哪个项目（只读；主函数和出口 C 框的预告共用）。待分配 = 目标是占位的待分配线索 */
export async function 判能换(参: { 我id: string; 客户: 客户参; 待分配?: boolean; 现在?: Date; 不判接不了?: boolean }): Promise<判结果> {
  const { 我id, 客户, 待分配, 现在, 不判接不了 } = 参;
  if (!企业版()) return { ok: false, 原因: "没开企业版" };
  if (!(await 重复咨询沉睡开着())) return { ok: false, 原因: "开关关着" };
  if (待分配) return { ok: false, 原因: "待分配的线索" };
  if (录入人不触发(我id, "", 客户.salesOwnerId)) return { ok: false, 原因: "录入人是客户负责人" };
  if (!(await 首次沉睡已触发(客户.id, 现在))) return { ok: false, 原因: "客户不在沉睡" };
  // 负责人接不了（暂停 / 停用 / 到上限……）：不由系统挑人，交他的直属上级手动指定（E-1416 第 04 条；和活跃客户同一处判）
  const org = 不判接不了 ? null : await 读组织();
  if (org && (await 该交上级的原因(org, 客户.salesOwnerId))) return { ok: false, 原因: "客户负责人接不了，走手动指定" };
  const 项目 = await 挑要换的项目(客户.id);
  if (!项目) return { ok: false, 原因: "没有能换的线索阶段项目" };
  if (录入人不触发(我id, 项目.ownerId, 客户.salesOwnerId)) return { ok: false, 原因: "录入人是现项目负责人" };
  if (!(await 规则开着("线索分配"))) return { ok: false, 原因: "规则「线索分配」关着" };
  if (!自动分配能用()) return { ok: false, 原因: 自动分配没开通话 }; // 付费（T-0577）：不换人，照旧并到现负责人
  // 判不出线（项目没定线、负责人也没所在事业部）：换不了，出口 C 框不预告、真交时照原流程（主函数据此另通知销售管理和系统管理员）
  const 存的 = (await prisma.project.findUnique({ where: { id: 项目.id }, select: { flowLine: true } }))?.flowLine;
  if (!超时转的线(await 读组织(), await 读线部门(), 存的, 项目.ownerId)) return { ok: false, 原因: "判不出线", 判不出线: true, 项目 };
  return { ok: true, 项目 };
}

/** 出口 C 框打开时预告用：这位客户现在交上去会不会被直接换人（只读，和真交时的 判能换 同一套判断）。出任何错都当不会（不挡框） */
export async function 会自动分配(我id: string, 客户: 客户参): Promise<boolean> {
  try {
    return (await 看全部(() => 判能换({ 我id, 客户 }))).ok;
  } catch (e) {
    console.warn("[重复咨询遇沉睡自动分配] 预告判定出错，当不换", e instanceof Error ? e.message : e);
    return false;
  }
}

async function 做({ 我, 客户, 待分配, 入口, 现在, 不判接不了, 晚发通知 }: Parameters<typeof 重复咨询遇沉睡自动分配>[0]): Promise<自动分配结果> {
  const 判 = await 判能换({ 我id: 我.id, 客户, 待分配, 现在, 不判接不了 });
  const 挑不到 = async (项目: 要换的项目, 缘由: "没有能接的人" | "判不出线", 原因: string): Promise<自动分配结果> => {
    const 发 = () => 通知挑不到(客户, 项目, 我.name, 缘由);
    if (晚发通知) return { 换了: false, 原因, 发挑不到通知: () => 看全部(发).catch((e) => console.error("[重复咨询遇沉睡自动分配] 挑不到人的通知没发成", e)) };
    await 发();
    return 退回(原因);
  };
  if (!判.ok) {
    if (判.判不出线 && 判.项目) return 挑不到(判.项目, "判不出线", 判.原因);
    return 退回(判.原因, 判.已触发项目);
  }
  const 项目 = 判.项目;

  const 附 = `${重复咨询沉睡口径.理由}（${项目.负责人名} 名下的客户已进入沉睡待定，${我.name} 再次录入了同一号码）`;
  // 挑人排除：原项目负责人（转出里固定排）、客户负责人（和项目不在同一人名下时）、录入人本人（口径常量）
  const 另排除 = [客户.salesOwnerId, ...(重复咨询换人排除录入人 ? [我.id] : [])];
  const r = await 重复咨询转出(重复咨询转令牌, 系统操作人, 项目.id, 项目.ownerId, 附, 另排除);
  if (!r.ok) {
    // 挑不到人 / 判不出线 = 照旧走原流程（口径第 4 条）；只有项目确实被别人先换了（已被分配，或重读负责人已变）才算已触发没换
    if (r.挑不到) return 挑不到(项目, "没有能接的人", "挑不到人");
    if (r.判不出线) return 挑不到(项目, "判不出线", "判不出线");
    console.warn(`[重复咨询遇沉睡自动分配] 没换成，照旧并到现负责人：${r.error}`);
    const 现 = r.已被分配 ? null : await prisma.project.findUnique({ where: { id: 项目.id }, select: { ownerId: true } });
    return r.已被分配 || (现 && 现.ownerId !== 项目.ownerId) ? 退回(r.error, 项目) : 退回(r.error);
  }
  const 原 = { id: 项目.ownerId, 名: 项目.负责人名 };
  const 新 = { id: r.接手人Id, 名: r.接手人 };
  // 客户跟不跟：同超时转（原负责人没有这位客户别的进行中项目就连客户一起换，不算转客户；客户跟着走时三态钟归零）
  const 随 = await 客户随线索(项目.id, 客户.id, 原.id, 新.id, "repeat-sleep-assign").catch((e) => {
    console.error(`[重复咨询遇沉睡自动分配] ${项目.id} 客户没跟过去`, e);
    return { 去向: "不动" as const, 在谁名下: null };
  });
  const 客户负责人Id = 随.去向 === "跟着走" ? 新.id : 客户.salesOwnerId;
  // 客户跟着换了人 = 三态钟归零，当场重算（详情 / 列表当天就显示正常跟进，不等夜扫；三态关着、出错都不挡）
  if (随.去向 === "跟着走") await 存沟通后重算三态(客户.id);
  const 客户名下 = 随.在谁名下 && 随.在谁名下 !== 新.id ? (await prisma.user.findUnique({ where: { id: 随.在谁名下 }, select: { name: true } }))?.name ?? null : null;

  await 分配通知(系统操作人, [{ projectId: 项目.id, toUserId: 新.id, ...(r.留下 ? { 留下: r.留下 } : {}) }], true, 客户名下 ? `${附}；${客户在谁名下话(客户名下)}` : 附);
  const 客户名 = 通知里的客户名(客户);
  const 客户话 = 随.去向 === "留给原负责人" ? "；你手上还有这位客户别的项目，客户还在你名下" : 随.去向 === "跟着走" ? "；客户一起给了接手人" : "";
  const 链接 = `/projects/${encodeURIComponent(项目.id)}`;
  await notify([原.id].filter((u) => u !== 新.id), {
    kind: "撞号",
    title: `客户已进入沉睡待定，重复咨询按规则自动分给 ${新.名}：${客户名}`,
    body: `${我.name} 再次录入了同一号码（入口：${入口}），客户已进入沉睡待定，按规则把你名下的线索「${项目.name}」自动分给了 ${新.名}${客户话}`,
    link: 链接,
    key: `repeat-sleep-old:${项目.id}:${新.id}`,
  });
  // 客户负责人（换人之前的）和原项目负责人、新项目负责人不是同一位时另发一条
  if (![原.id, 新.id].includes(客户.salesOwnerId)) {
    await notify([客户.salesOwnerId], {
      kind: "撞号",
      title: `你名下的客户重复咨询，线索已自动分给 ${新.名}：${客户名}`,
      body: `${我.name} 再次录入了同一号码（入口：${入口}），客户已进入沉睡待定，按规则把线索「${项目.name}」从 ${原.名} 自动分给了 ${新.名}；客户${随.去向 === "跟着走" ? "一起给了接手人" : "仍在你名下"}`,
      link: 链接,
      key: `repeat-sleep-cust:${项目.id}:${新.id}`,
    });
  }
  await recordAudit({
    user: 系统操作人, action: "assign", entity: "Project", entityId: 项目.id,
    summary: `${重复咨询沉睡口径.理由}：${我.name} 再次录入同号（${入口}），客户已进沉睡待定，线索「${项目.name}」从 ${原.名} 分给 ${新.名}`,
    detail: { 重复咨询: true, 录入人: 我.id, 入口, 客户: 客户.id, 原负责人: 原.id, 新负责人: 新.id, 客户去向: 随.去向 },
  });
  return { 换了: true, 项目: { ...项目, ownerId: 新.id, 负责人名: 新.名 }, 原, 新, 客户负责人Id, 客户去向: 随.去向 };
}

/** 挑不到人：照旧并到现负责人，另通知这条线的销售管理和系统管理员（同出口 C 没人接的收件人） */
async function 通知挑不到(客户: 客户参, 项目: 要换的项目, 录入人名: string, 缘由: "没有能接的人" | "判不出线"): Promise<void> {
  const org = await 读组织();
  const { 人们 } = await 出口C没人接收件人(org, null);
  if (!人们.length) return;
  await notify(人们, {
    kind: "待分配",
    title: `重复咨询触发自动分配但${缘由 === "判不出线" ? "判不出线" : "挑不到人"}：${通知里的客户名(客户)}`,
    body: `${录入人名} 再次录入了同一号码，客户已进入沉睡待定，本该把线索「${项目.name}」自动分给别的销售，但${缘由 === "判不出线" ? `这条线索判不出该在内贸还是外贸流转（没有定线，${项目.负责人名} 也没有所在事业部）` : "没有能接的人"}；记录已照旧并到 ${项目.负责人名} 名下，线索没动。请看一下${缘由 === "判不出线" ? "这条线索的流转线和负责人的事业部" : "自动分配的配额和参与状态"}`,
    link: `/projects/${encodeURIComponent(项目.id)}`,
    key: `repeat-sleep-none:${缘由}:${项目.id}:${Math.floor(Date.now() / 600_000)}`,
  });
}
