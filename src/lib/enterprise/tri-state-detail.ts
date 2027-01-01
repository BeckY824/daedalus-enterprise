/**
 * 客户三态 · 客户详情要的几样（P-界面-19 ③④⑤⑥，构想页 C10–C13）：只读、不写库。
 *
 *   - 状态条（C10）：客户钟上记着沉睡 / 待回收时才按最新事实现算一遍（活跃的客户不多算）；按钮给不给、用哪句话全在这里算好下发，
 *     页面不自己推权限。逐身份和按钮动作同一套判定：继续持有看 tri-state-hold.ts 继续持有身份（本人、直属上级、待回收轮的条线总管理 /
 *     系统管理员），暂缓回收、让同事结束项目看 permissions.ts 能裁决三态 + 暂缓回收不给——界面给的都能调，能调的界面都给（11-12 第二轮）
 *   - 冷项目（C11，M-公海-22）：只在客户活跃时标。线索 / 商机阶段、没结束、没进公海的项目，最近一次换节点、最近一条挂在它上面的
 *     有效沟通（同客户钟那个判定，含占位词表，同号再次录入的系统留痕不算；沟通生效日 = 沟通日期和写入时间取早的，M-公海-54）、建档三者取最晚，再不早于系统起算日；没动静满「标冷」天数（默认 90）标冷。一句 SQL
 *   - 状态留痕（C13）：客户详情页不再摆、首屏也不再读（11-24 挪进「历史变更」弹窗，点开才取，customers/[id]/history-data.ts 用这里的 留痕说法 / 能看理由）。理由原文（继续持有写的、
 *     裁决写的、「由某某代选」）只有负责人本人、他的上级链、本线条线总管理、系统管理员看得到，别人只看谁、什么时候、做了什么（B1）
 *   - 短沟通提示（C12）：保存成功后按库里存下的内容判无效，回原因给前端一句轻提示；判的时候出错当没有，不影响保存结果
 *
 * 同一请求里去重（客户详情页渲染）：客户行连钟、换负责人记录由页面递进来，占位人、占位词按请求缓存；按钮动作在事务里照旧现读
 */
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { beijingDay } from "@/lib/business-clock";
import { 设置原值们 } from "@/lib/settings";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import type { 组织规则 } from "@/lib/project-core/org-rules";
import type { Prisma } from "@/generated/prisma";
import { 无负责人占位Id只读 } from "@/lib/no-owner-db";
import { 换负责人原行of } from "@/lib/biz-core/owner-log-db";
import { 算三态, 差天, 待回收提醒次数, 计时起算日, 客户回收起点, 加天, 起算偏移上限天, 驻场暂缓顺延天, 换负责人归零, type 驻场暂缓段 } from "@/lib/biz-core/tri-state";
import { 换负责人们of, 并上撤销计次, 撤销计次们 } from "@/lib/biz-core/tri-state-transfer";
import { 系统, 是超时自动转痕 } from "@/lib/project-core/timeout";
import { 冷档of, 冷项目新口径开着, 冷项目认的客户钟 } from "./cold-days";
export { 冷项目新口径开着 };

/** 客户页项目页签要不要标冷：客户活跃照旧；新口径开着再认沉睡 / 待回收（客户钟三档之一），驻场暂缓中的不标（同提醒、列表、卡） */
export const 客户页要标冷 = (t: { 活跃: boolean; 条: { 状态: string } | null } | null, 钟状态: string | null | undefined): boolean =>
  !!t && (t.活跃 || (冷项目新口径开着() && t.条?.状态 !== "驻场暂缓" && (冷项目认的客户钟 as readonly string[]).includes(钟状态 ?? "")));
import { 导入完成日们, 起算偏移们, 有效历史标记, 收三态客户, 三态开着, 读沟通附件们, 待交接理由, type 三态客户 } from "./tri-state-db"; import { 读占位词, 按行造词表, 判定词表键们 } from "@/lib/biz-core/judge-words"; import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 继续持有身份, 暂缓回收不给, 能代选了, 代选起始, type 在计时 } from "./tri-state-hold";
import { 并附件, 无效沟通原因of, 二期无效原因, 有内容的沟通, 沟通生效时刻, 沟通生效时刻SQL, 生效时刻余量, type 判定词表, type 沟通附件, 暂缓回收, 让同事结束项目, 历史不算话, type 无效沟通原因 } from "@/lib/biz-core/tri-state-quota";
import { 能裁决三态, 能继续持有三态, 能代选三态, 是市场角色, 是销售角色, type 谁 } from "@/lib/biz-core/permissions";
import { 找条线总管理 } from "@/lib/biz-core/tri-state-people";
import { 三态显示名, 换成新叫法, 暂缓回收按钮名 } from "@/lib/biz-core/tri-state-label";
import { 读组织, 是系统管理员of, type 组织 } from "@/lib/biz-core/org";
import { 去掉合并挪来的 } from "@/lib/biz-core/merge-moved-logs";
import { 读驻场暂缓, 客户在暂缓, 某人现在暂缓中, 客户的暂缓段们 } from "./tri-state-onsite";
import { 不是同号留痕SQL } from "@/lib/project-core/same-number-mark";
import { AI复核中带 } from "./ai-judge-run";
export { AI复核中带 }; // 保存返回值并 AI复核中 用（调用方不用多开一行 import）

/** 状态条上的一颗按钮：动作对应 customers/tri-state-actions.ts（客户转让走客户页头那个框） */
export type 三态条按钮 = {
  动作: "继续持有" | "暂缓回收" | "让同事结束项目" | "客户转让";
  字: string;
  /** 悬停和确认框里那段话 */
  说明: string;
  /** 确认框里理由必填（待回收轮的「写理由继续持有」） */
  要理由: boolean;
  /** 确认框里要同时填一条有效沟通记录（直属上级代选，E-726）；提交时作为沟通内容传给服务端 */
  要沟通?: boolean;
  /** 主按钮（一条里最多一颗） */
  主?: boolean;
};

export type 三态条 = {
  状态: "沉睡" | "待回收" | "暂缓回收中" | "驻场暂缓";
  /** 标签后面那一句（一行，放不下省略号） */
  文字: string;
  /** 悬停看到的（文字全文 + 说明） */
  悬停: string;
  按钮们: 三态条按钮[];
  /** 没按钮时的那句说明，或按钮旁边的一句指引：按查看的人能做什么来写 */
  旁注: string | null;
  /** E-864：历史沟通按新尺子不算时的原因句（沉睡 / 待回收才有）；状态条画在主句下面单独一行，悬停带全文 */
  原因句?: string | null;
};

const 额度用完话 = "额度已用完，可以转让、退回公海，或记一条有效沟通";
const 动静说明 = "动静指有效沟通或项目推进";
const 指向 = "也可以用右上角「更多操作」转让或退回公海";

/** 「我还在跟」/「写理由继续持有」共用额度那段话（悬停、确认框） */
export function 额度说明(规则: 组织规则, r: 在计时): string {
  const 持 = 规则.三态.继续持有;
  return `「我还在跟」和「写理由继续持有」共用一个额度：每次顺延 ${持.每次天数} 天、钟不归零；沉睡待定、即将回收两轮各限一次；累计最多 ${持.累计次数} 次、合计 ${持.累计天数} 天；已用 ${r.继续持有.已用次数} 次`;
}

/** 额度用满（次数或合计天数不够再推一次）：按钮不出，改一句话 */
const 额度用完 = (规则: 组织规则, r: 在计时) => r.继续持有.剩次数 <= 0 || r.继续持有.剩天数 < 规则.三态.继续持有.每次天数;

/** 本轮已发几次待回收提醒（早于当前待回收节点日的算旧一轮，同 算三态） */
function 已提醒次数(c: 三态客户, r: 在计时): number {
  const 日 = c.事实.本轮最近待回收提醒日;
  if (!日 || 日 < r.节点.待回收) return 0;
  return Math.min(c.事实.本轮待回收提醒次数, 待回收提醒次数(r.节点天.进公海 - r.节点天.待回收));
}

/** 按算好的三态和我是谁，拼状态条（纯函数，测试直接调）。E-864：沉睡 / 待回收时拨钟的沟通按新尺子不算，悬停带原因句、原因句单独给（和提醒同一句，状态条画成独立一行不挤主句） */
export function 拼三态条(me: 谁, c: 三态客户, r: 在计时, org: 组织, 规则: 组织规则, 今天: string): 三态条 | null {
  const 条 = 拼三态条主(me, c, r, org, 规则, 今天);
  const 标 = 有效历史标记(c, r);
  if (!条 || !标 || (条.状态 !== "沉睡" && 条.状态 !== "待回收")) return 条;
  const 话 = 历史不算话(标, me.id === c.salesOwnerId);
  return { ...条, 悬停: `${条.悬停}。${话}`, 原因句: 话 };
}
function 拼三态条主(me: 谁, c: 三态客户, r: 在计时, org: 组织, 规则: 组织规则, 今天: string): 三态条 | null {
  if (r.状态 === "活跃") return null;
  const 额 = 额度说明(规则, r);
  const 持 = 继续持有身份(me, c, r, org, 今天);
  const 能持 = !("错" in 持);
  const 本人 = 能继续持有三态(me, c, org);
  const 上级 = !本人 && 能代选三态(me, c, org);
  const 裁决 = 能裁决三态(me, c, org);
  /** 直属上级不在代选那一天：只说哪天能代选 */
  const 代选话 = () => `直属上级只在即将回收第一天（第 ${代选起始(r)} 天）能代选「我还在跟」，要同时填一条有效沟通记录`;
  /** 我本来能点继续持有、这回不给的那句（额度用完 / 本轮用过 / 规则里那句） */
  const 不能持话 = () => (额度用完(规则, r) ? 额度用完话 : !r.继续持有.能推 ? (r.继续持有.不能原因 ?? "现在不能继续持有") : "错" in 持 ? 持.错 : null);
  const 持钮 = (主: boolean): 三态条按钮 | null => {
    if (!能持) return null;
    const 待回收轮 = 持.轮 === "待回收";
    const 代 = 持.身份 !== "本人";
    return {
      动作: "继续持有", 字: 持.身份 === "上级" ? "代选「我还在跟」" : 待回收轮 ? "写理由继续持有" : "我还在跟", 要理由: 待回收轮 && 持.身份 !== "上级", 主,
      ...(持.身份 === "上级" ? { 要沟通: true } : {}),
      说明: 持.身份 === "上级" ? "代负责人选，必须同时填一条有效沟通记录（不填不能提交）；记了就按有效沟通重新计时，留痕写「由你代选」并通知负责人。"
        : `${待回收轮 ? "必须填理由。" : ""}${代 ? "代负责人选，留痕写「由你代选」并通知负责人。" : ""}${额}`,
    };
  };

  if (r.状态 === "沉睡") {
    const 没动静 = Math.max(0, 差天(r.归零日, 今天));
    const 还差 = Math.max(0, 差天(今天, r.节点.待回收));
    const 文字 = `已 ${没动静} 天没有动静 · 再 ${还差} 天进入即将回收`;
    const 底 = { 状态: "沉睡" as const, 文字, 悬停: `${文字}（${动静说明}）` };
    const 钮 = 持钮(true);
    if (钮) return { ...底, 按钮们: [钮], 旁注: 指向 }; // 沉睡轮上级拿不到按钮（代选只在即将回收第一天），所以这里只有本人
    if (上级 && !能代选了(r, c, 今天)) return { ...底, 按钮们: [], 旁注: 代选话() };
    if (本人 || 上级) return { ...底, 按钮们: [], 旁注: 不能持话() };
    return { ...底, 按钮们: [], 旁注: "沉睡待定阶段由负责人和直属上级处理" };
  }

  if (r.状态 === "该进公海" && r.被挡) {
    const 文字 = `到期该进公海，但名下有${c.同事们.length ? ` ${c.同事们.length} 位` : ""}同事在推的项目，收不了`;
    const 底 = { 状态: "暂缓回收中" as const, 文字, 悬停: 文字 };
    const 按钮们: 三态条按钮[] = [];
    const 不给暂缓 = 暂缓回收不给(c, 今天);
    if (裁决) {
      按钮们.push({ 动作: "客户转让", 字: "客户转让", 说明: "客户换负责人，名下项目一起走", 要理由: false });
      if (c.同事们.length) 按钮们.push({ 动作: "让同事结束项目", 字: "让同事结束项目", 说明: "通知在推项目的同事去结束项目", 要理由: false });
      if (!不给暂缓) 按钮们.push({ 动作: "暂缓回收", 字: 暂缓回收按钮名, 说明: "不占继续持有的额度；两次至少隔 30 天、累计最多 2 次；用满后这颗按钮不出现，要留只能写理由继续持有", 要理由: false, 主: true });
    }
    const 钮 = 持钮(!按钮们.some((b) => b.主));
    if (钮) 按钮们.push(钮);
    if (钮) return { ...底, 按钮们, 旁注: 裁决 ? null : "暂缓回收、让同事结束项目由条线总管理裁决" };
    if (裁决) return { ...底, 按钮们, 旁注: 不给暂缓 ? (额度用完(规则, r) ? 额度用完话 : 不给暂缓) : null };
    if (本人 || 上级) return { ...底, 按钮们, 旁注: `已推给条线总管理裁决 · ${指向}` };
    return { ...底, 按钮们, 旁注: "由条线总管理处理" };
  }

  // 待回收（到期没被挡、等夜里收的也算这一段）
  const 到期 = r.状态 === "该进公海";
  const 进公海日 = r.最早进公海日 ?? r.节点.进公海;
  const 还差 = Math.max(0, 差天(今天, 进公海日));
  const 文字 = `${还差 && !到期 ? `${还差} 天后自动进公海` : "今晚自动进公海"} · 已提醒 ${已提醒次数(c, r)}/${待回收提醒次数(r.节点天.进公海 - r.节点天.待回收)} 次`;
  const 底 = { 状态: "待回收" as const, 文字, 悬停: 文字 };
  const 钮 = 持钮(true);
  if (钮) return { ...底, 按钮们: [钮], 旁注: 裁决 ? null : "已推给条线总管理裁决" };
  if (本人 || 上级) return { ...底, 按钮们: [], 旁注: `${上级 && !能代选了(r, c, 今天) ? 代选话() : 不能持话() ?? "已推给条线总管理裁决"} · ${指向}` };
  if (裁决) return { ...底, 按钮们: [], 旁注: 到期 ? "已到期、今晚自动进公海；要留下请负责人或直属上级继续持有，或用右上角「更多操作」转让" : 不能持话() };
  return { ...底, 按钮们: [], 旁注: "已推给条线总管理裁决" };
}

/** 页面渲染一次只读一遍：占位账号 id（只读，不建）、占位词表（走设置缓存） */
const 页面占位Id = cache(() => 无负责人占位Id只读(prisma));
export const 页面占位词 = cache(async (): Promise<判定词表> => {
  const 原 = await 设置原值们(判定词表键们);
  return 按行造词表([...原].map(([key, value]) => ({ key, value })));
});

/** 页面已经读过的那位客户（客户行带上钟；三态关着时页面不带钟） */
export type 页面客户 = {
  id: string; name: string; shortName?: string | null; customerNo?: number | null; salesOwnerId: string; bizLine: string | null; poolInvalidAt: Date | null; pool: unknown;
  entClock?: Prisma.EntCustomerClockGetPayload<object> | null;
};

export type 客户三态 = {
  条: 三态条 | null;
  /** 这位客户现在活跃（冷项目只在活跃时标，M-公海-22「客户还活跃」） */
  活跃: boolean;
};

/**
 * 客户详情的状态条：三态关着回 null、不查库。钟上是沉睡 / 待回收才收齐事实现算；别的情况不查库。
 * 状态留痕不在这里读（11-24 起在「历史变更」弹窗里点开才取）
 */
export async function 读客户三态(me: 谁, 客户: 页面客户, 现在: Date = new Date()): Promise<客户三态 | null> {
  const 规则 = await 生效组织规则();
  if (!(await 三态开着(规则))) return null;
  const org = await 读组织();
  const 钟 = 客户.entClock ?? null;
  let 条: 三态条 | null = null, 活跃 = 钟?.state === "活跃";
  // 驻场暂缓（E-671）：负责人今天在暂缓中，不看钟（钟停在原状态），状态条写一句、不给按钮
  const 暂缓存 = await 读驻场暂缓();
  const 暂缓 = 某人现在暂缓中(暂缓存, beijingDay(现在), 客户.salesOwnerId);
  if (暂缓 && 客户在暂缓(暂缓存, beijingDay(现在), 客户.salesOwnerId, 客户.id) && !客户.pool && !客户.poolInvalidAt) {
    const 文字 = `负责人驻场期间不计回收时间，${暂缓.到期日} 前回岗接着原来的天数走`;
    return { 条: { 状态: "驻场暂缓", 文字, 悬停: `${文字}。暂缓期间有有效沟通，从那天起重新算第 0 天`, 按钮们: [], 旁注: null }, 活跃: false };
  }
  if (钟 && (钟.state === "沉睡" || 钟.state === "待回收")) {
    const [换人, 占位Id, 占位词] = await Promise.all([换负责人原行of(客户.id), 页面占位Id(), 页面占位词()]);
    const c = (await 看全部(() => 收三态客户(prisma, [客户.id], 规则, org, 现在, { 客户们: [{ ...客户, entClock: 钟 }], 换人, 占位词, 占位Id }))).get(客户.id);
    if (c) {
      const 今天 = beijingDay(现在);
      const r = 算三态(c.事实, 规则.三态, 今天);
      条 = r.计时 ? 拼三态条(me, c, r, org, 规则, 今天) : null;
      活跃 = r.计时 && r.状态 === "活跃";
    }
  }
  return { 条, 活跃 };
}

/** 状态条单读（测试、别的页面用）：同 读客户三态，客户行现读 */
export async function 读三态条(me: 谁, customerId: string, 现在: Date = new Date()): Promise<三态条 | null> {
  if (!(await 三态开着())) return null;
  const 客户 = await 看全部(() => prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, name: true, shortName: true, customerNo: true, salesOwnerId: true, bizLine: true, poolInvalidAt: true, pool: { select: { customerId: true } }, entClock: true },
  }));
  return 客户 ? (await 读客户三态(me, 客户, 现在))?.条 ?? null : null;
}

const 转时刻 = (v: unknown): number | null => {
  if (v == null) return null;
  if (typeof v === "number" || typeof v === "bigint") return Number(v);
  if (v instanceof Date) return v.getTime();
  const s = String(v);
  if (/^\d+$/.test(s)) return Number(s);
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
};

/**
 * 每个项目先看最近几条挂在它上面的沟通（按沟通生效日倒排）找有效的；都无效再只这个项目往前翻、一次 200 条，翻到第一条有效的为止
 * （和客户钟 最近沟通日们 同一个写法）。无效沟通不算动静（M-公海-22），一条有效的都没有就只看换节点和建档
 */
export const 冷项目看沟通条数 = 50;

/**
 * 这几个项目里冷了的：项目 id → 没动静的天数（C11）。三态关着回空、不查库；调用方只在客户活跃时调。
 * 只认线索 / 商机阶段、没结局、没进公海、没删、不在待分配的（待分配 = 还没有负责人，占位的人推不动；提醒、三选一卡、列表、客户页冷标都从这里取数，T-0851）。一句 SQL：项目行（建档、最近换节点）和每个项目最近几条沟通并在一起读回来
 */
export async function 读冷项目(projectIds: readonly string[], 现在: Date = new Date(), 占位词?: 判定词表): Promise<Record<string, number>> {
  const 出: Record<string, number> = {};
  for (const [id, x] of Object.entries(await 读冷项目们(projectIds, 现在, 占位词))) 出[id] = x.天;
  return 出;
}

/** 冷项目的一行：天 = 没动静天数；动静日 = 项目自己最近一次动静的北京日（不含客户起点和暂缓顺延；新口径下含换负责人归零日），三选一认「这一轮」用它 */
export type 冷项目天 = { 天: number; 动静日: string };

/** 同 读冷项目，多带一个项目自己的动静日（卡 / 列表 / 汇总 / 继续跟四处认轮次共用） */
export async function 读冷项目们(projectIds: readonly string[], 现在: Date = new Date(), 占位词?: 判定词表): Promise<Record<string, 冷项目天>> {
  if (!projectIds.length) return {};
  const 规则 = await 生效组织规则();
  if (!(await 三态开着(规则))) return {};
  const 词们 = 占位词 ?? await 页面占位词();
  // E-864 / E-848：新门槛启用后只带录音 / 聊天记录文件的沟通也算动静（和客户钟同一把尺）；没启用 = 老条件、不查附件表
  const 沟通条件 = 词们.首条 ? `AND (f.content <> '' OR EXISTS (SELECT 1 FROM "Attachment" a WHERE a."followUpId" = f.id))` : "";
  type 沟通行 = { id: string; a: unknown; b: unknown; content: string | null; src: unknown; dup?: unknown; fid?: string };
  const 问 = projectIds.map(() => "?").join(", ");
  // 在等分配的线索不算（和 待分配在等 一样只认线索阶段）；列名前的 + 不许去掉：不写它 SQLite 会改用待分配索引，几乎扫全部项目
  const 合格 = `p.id IN (${问}) AND p."phase" IN ('线索', '商机') AND p."result" IS NULL AND p."pooledAt" IS NULL AND (p."phase" <> '线索' OR +p."awaitAssignAt" IS NULL) AND p."deletedAt" IS NULL`;
  const 行们 = await prisma.$queryRawUnsafe<(沟通行 & { t: string })[]>(
    `SELECT 'p' AS t, p.id AS id, p."createdAt" AS a,
  (SELECT MAX(l."at") FROM "ProjectNodeLog" l WHERE l."projectId" = p.id AND l."kind" = 'node') AS b, NULL AS content, NULL AS src, NULL AS dup, NULL AS fid
FROM "Project" p WHERE ${合格}
UNION ALL
SELECT 'f' AS t, x.pid AS id, x.at AS a, x.cat AS b, x.content AS content, x.src AS src, x.dup AS dup, x.fid AS fid FROM (
  SELECT fp."projectId" AS pid, f.id AS fid, f."occurredAt" AS at, f."createdAt" AS cat, f.content AS content,
    EXISTS (SELECT 1 FROM "FollowUpSource" s WHERE s."followUpId" = f.id) AS src,
    EXISTS (SELECT 1 FROM "EntFollowUpDup" d WHERE d."followUpId" = f.id) AS dup,
    ROW_NUMBER() OVER (PARTITION BY fp."projectId" ORDER BY ${沟通生效时刻SQL("f")} DESC, f.id DESC) AS rn
  FROM "FollowUpProject" fp JOIN "FollowUp" f ON f.id = fp."followUpId" JOIN "Project" p ON p.id = fp."projectId"
  WHERE ${合格} AND f."deletedAt" IS NULL ${沟通条件} AND ${不是同号留痕SQL("f")}
) x WHERE x.rn <= ${冷项目看沟通条数}`,
    ...projectIds, ...projectIds,
  );
  const 今 = 现在.getTime();
  const 项目 = new Map<string, number[]>();
  const 看过 = new Map<string, number>();
  /** 每个项目最近一条有效沟通的生效时刻 */
  const 有效沟通 = new Map<string, number>();
  const 附们 = new Map<string, 沟通附件>();
  const 载附 = async (们: readonly 沟通行[]) => { for (const [k, v] of await 读沟通附件们(们.map((x) => x.fid).filter((x): x is string => !!x), 词们)) 附们.set(k, v); };
  const 收 = (x: 沟通行) => {
    const 写入 = 转时刻(x.b);
    if (写入 === null) return;
    const 日期 = 转时刻(x.a);
    const t = 沟通生效时刻(日期 === null ? null : new Date(日期), new Date(写入)).getTime();
    if (t > 今 + 生效时刻余量) return;
    if (!有内容的沟通(x.content, { 占位词: 词们, AI生成: Number(x.src) === 1 || x.src === true, 重复上一条: Number(x.dup) === 1, 写入, 附件: x.fid ? 附们.get(x.fid) : undefined })) return;
    有效沟通.set(x.id, Math.max(有效沟通.get(x.id) ?? t, t));
  };
  await 载附(行们.filter((x) => x.t === "f"));
  for (const x of 行们) {
    if (x.t === "p") 项目.set(x.id, [x.a, x.b].map(转时刻).filter((t): t is number => t !== null && t <= 今));
    else {
      看过.set(x.id, (看过.get(x.id) ?? 0) + 1);
      收(x);
    }
  }
  // 最近那几条都无效、还可能有更早的：只这个项目往前翻（少见）
  for (const [id, n] of 看过) {
    if (n < 冷项目看沟通条数 || 有效沟通.has(id)) continue;
    for (let 跳 = n; !有效沟通.has(id); 跳 += 200) {
      const 往前 = await prisma.$queryRawUnsafe<沟通行[]>(
        `SELECT fp."projectId" AS id, f.id AS fid, f."occurredAt" AS a, f."createdAt" AS b, f.content AS content,
    EXISTS (SELECT 1 FROM "FollowUpSource" s WHERE s."followUpId" = f.id) AS src,
    EXISTS (SELECT 1 FROM "EntFollowUpDup" d WHERE d."followUpId" = f.id) AS dup
  FROM "FollowUpProject" fp JOIN "FollowUp" f ON f.id = fp."followUpId"
  WHERE fp."projectId" = ? AND f."deletedAt" IS NULL ${沟通条件} AND ${不是同号留痕SQL("f")} ORDER BY ${沟通生效时刻SQL("f")} DESC, f.id DESC LIMIT 200 OFFSET ${跳}`,
        id,
      );
      await 载附(往前);
      for (const x of 往前) 收(x);
      if (往前.length < 200) break;
    }
  }
  const 今天 = beijingDay(现在);
  const 起算日 = 规则.超时回收.起算日 || null;
  // 21 / 43 天新口径（E-1275 2B，默认关）：开着 = 标冷天数取 cold-days.ts 那一处常量，起点和客户回收起点同一天（项目起点们）；没开 = 下面原样不动
  const 新口径 = 冷项目新口径开着();
  const 标冷 = 冷档of(规则, 新口径).标冷;
  // E-1021：起算往后挪了的客户，名下项目的钟起点跟客户钟同一天后移（没记录的客户不进这张表，走原来的 起算日）
  const { 地们: 起算地, 在表: 客户在表 } = 新口径 ? { 地们: new Map<string, string>(), 在表: new Set<string>() } : await 项目起算地们(projectIds, 起算日);
  const 新起 = 新口径 ? await 项目回收起点们(projectIds, 起算日, 今天) : null;
  const 新起点 = 新起?.起点 ?? null;
  const 换人日们 = 新口径 ? await 项目换人日们(projectIds, 规则) : null;
  const 出: Record<string, 冷项目天> = {};
  for (const [id, 时刻们] of 项目) {
    const 有效 = 有效沟通.get(id);
    const 全 = 有效 === undefined ? 时刻们 : [...时刻们, 有效];
    if (!全.length) continue;
    const 自己日 = beijingDay(new Date(Math.max(...全)));
    // 新口径：换负责人归零（和客户钟同一套判定，见 项目换人日们）也是项目的动静日
    const 换日 = 换人日们?.get(id);
    const 日 = 换日 && 换日 > 自己日 ? 换日 : 自己日;
    // E-906：客户不在小表的老项目，起点按项目 id 稳定散列后推 0–9 天（只对起算日前就没动静的；在表的沿用客户偏移、不叠加；只推后）
    // 新口径开着：起点 = 它的客户回收起点（含导入 + 30、起算挪的天数、挪 0 天但在表里的、暂缓顺延），不散列；有自己的新沟通 / 新节点晚于起点的照旧按最近的算
    const 地 = 新起点 ? 新起点.get(id) ?? null : 起算地.get(id) ?? (起算日 && 日 < 起算日 && !客户在表.has(id) ? 加天(起算日, 项目起算偏移天(id)) : 起算日);
    // 新口径：动静日晚于客户起点的，驻场暂缓顺延从项目自己的动静日算起（和客户钟 基准日 同一个算法）；动静日不晚于起点的，起点本身已含顺延
    const 起 = 地 && 日 < 地 ? 地 : 新起 ? 加天(日, 驻场暂缓顺延天(新起.段们.get(id), 日)) : 日;
    const 天 = 差天(起, 今天);
    if (天 >= 标冷) 出[id] = { 天, 动静日: 日 };
  }
  return 出;
}

/**
 * 留痕的 via / reason 换成一句话。带理由 = false 时去掉人写的理由（继续持有、裁决写的、「由某某代选」），只留做了什么；
 * 自动的那几行理由是系统写的（满几天、待交接），照留
 */
export function 留痕说法(x: { fromState: string | null; toState: string; via: string; reason: string | null; holdDays: number | null }, 带理由 = true): string {
  const 理由 = x.reason?.trim() || "";
  if (x.via.startsWith("撤销转让")) return x.via === "撤销转让" ? "撤销转让（钟不动）" : "撤销转让（计入 7 天内撤销次数）";
  if (x.holdDays != null) return `继续持有，顺延 ${x.holdDays} 天${带理由 && 理由 ? `：${理由}` : ""}`;
  if (x.via === "总管理裁决") {
    if (带理由) return 理由 || "条线总管理裁决";
    return 理由.startsWith(暂缓回收) ? 暂缓回收 : 理由.startsWith(让同事结束项目) ? 让同事结束项目 : "条线总管理裁决";
  }
  if (理由 === 待交接理由) return 理由;
  const 到 = 三态显示名(x.toState);
  const 换 = !x.fromState ? `开始计时：${到}` : x.fromState !== x.toState ? `${三态显示名(x.fromState)} → ${到}` : 到;
  if (x.via !== "自动" && !带理由) return 换;
  // 自动那几行理由是系统写的：库里老行写的是旧叫法（进入沉睡、待回收满…），显示时换成新叫法；人写的理由不动
  const 说 = x.via === "自动" ? 换成新叫法(理由) : 理由;
  return 说 ? `${换}（${说}）` : 换;
}

/**
 * 理由原文谁看得到（B1）：负责人本人、他的上级链、本线条线总管理、系统管理员。
 * 上级链按实线上级一级级往上数，中间哪一级停用了穿过去（停用的人按停用前手填的上级接着往上），停用的人自己不算；
 * 本线条线总管理用主干同一个兜底（tri-state-people.ts 找条线总管理：客户线没填按负责人的线，负责人停用了 / 都没有落到系统管理员）
 */
export function 能看理由(me: 谁, org: 组织, c: { salesOwnerId: string; bizLine: string | null }): boolean {
  if (me.id === c.salesOwnerId || 是系统管理员of(org, me.id)) return true;
  if (上级链(org, c.salesOwnerId).has(me.id)) return true;
  return 找条线总管理(org, c.bizLine, c.salesOwnerId).includes(me.id);
}

/** 一个人往上的实线上级（只收在职的；停用的穿过去接着往上） */
export function 上级链(org: 组织, userId: string): Set<string> {
  const 链 = new Set<string>();
  const 走过 = new Set<string>([userId]);
  let 当前: string | null = userId;
  while (当前) {
    const 上: string | null = org.成员.get(当前)?.managerId ?? org.离职上级?.get(当前) ?? null;
    if (!上 || 走过.has(上)) break;
    走过.add(上);
    if (org.成员.has(上)) 链.add(上);
    当前 = 上;
  }
  return 链;
}

/**
 * 保存成功后这条算不算有效沟通（C12）：按库里存下的内容判。三态关着、客户不计三态（没钟 / 已进公海 / 负责人是市场成员）、
 * AI 起草的（有速记原文）回 null；判的过程出任何错也回 null（沟通已经存了，不能让提示把保存说成失败）
 */
export async function 短沟通提示(followUpId: string | null | undefined, 附件摘要?: 沟通附件): Promise<无效沟通原因 | null> {
  try {
    if (!followUpId) return null;
    const 开 = await 三态开着();
    const f = await 看全部(() => prisma.followUp.findUnique({
      where: { id: followUpId },
      select: { content: true, createdAt: true, source: { select: { followUpId: true } }, dup: { select: { followUpId: true } }, ...(开 ? { customer: { select: { salesOwnerId: true, entClock: { select: { state: true } } } } } : {}) },
    }));
    if (!f) return null;
    const 词 = await 读占位词();
    // 附件：库里已挂的 + 保存请求带的摘要（和超时短沟通提示、计时同一口径）
    const 附件 = 并附件((await 读沟通附件们([followUpId], 词)).get(followUpId), 附件摘要);
    const 原因 = 无效沟通原因of(f.content, { 占位词: 词, AI生成: !!f.source, 重复上一条: !!f.dup, 写入: f.createdAt, 附件 });
    // 二期三条（P-沟通-16）：醒目提示不看三态开关（沟通照样标「未计入」、统计分列），AI 起草的只认 ③
    if (原因 && 二期无效原因.includes(原因)) return 原因;
    if (!开 || f.source) return null;
    const 一期 = 无效沟通原因of(f.content, { 占位词: 词, 写入: f.createdAt, 附件 });
    if (!一期) return null;
    const 客 = (f as unknown as { customer?: { salesOwnerId: string; entClock: { state: string } | null } | null }).customer;
    const 钟 = 客?.entClock;
    if (!钟 || 钟.state === "公海") return null;
    const org = await 读组织();
    const 主 = 客!.salesOwnerId;
    if (是市场角色(org, 主) && !是销售角色(org, 主)) return null;
    return 一期;
  } catch {
    return null;
  }
}

/**
 * 建档带出的首条沟通（建档向导 / 只建客户 / 给已有客户建项目 / AI 建线索卡）建成后的「不算有效」原因，随建档结果回去，客户端弹同一个弹窗（审后修 4）。
 * 附件摘要 = 请求里挑的附件类型（附件建好后才传）；判不出 / 算有效 / 没有这条 = 空对象
 */
export async function 首条未计入(followUpId: string | null | undefined, 附件摘要?: 沟通附件): Promise<{ 未计入?: 无效沟通原因; AI复核中?: true }> {
  const 因 = await 短沟通提示(followUpId, 附件摘要).catch(() => null);
  return 因 && 二期无效原因.includes(因) ? { 未计入: 因, ...(await AI复核中带(followUpId)) } : {};
}

/** E-906：项目 id → 0–9 天的稳定偏移（FNV-1a，同一 id 永远同一个数；不写库） */
export function 项目起算偏移天(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  return h % 10;
}

/** E-1021：项目 id → 客户起算日（= 客户钟的起算日，含挪的天数）；只给小表里有记录的客户的项目，没记录的不在表里 */
async function 项目起算地们(projectIds: readonly string[], 系统起算日: string | null): Promise<{ 地们: Map<string, string>; 在表: Set<string> }> {
  const 出 = new Map<string, string>();
  const 在表 = new Set<string>();
  // 一句 SQL 连项目和小表：没挪过的客户一条都不多查（不先单独查项目 → 客户）
  const 行们 = await 分段查([...projectIds], (段) => prisma.$queryRawUnsafe<{ id: string; customerId: string; days: number | bigint }[]>(
    `SELECT p.id AS id, p."customerId" AS "customerId", s.days AS days FROM "Project" p JOIN "EntCustomerStartShift" s ON s."customerId" = p."customerId" WHERE p.id IN (${段.map(() => "?").join(", ")})`,
    ...段,
  ));
  if (!行们.length) return { 地们: 出, 在表 };
  const 导入 = await 导入完成日们(prisma, [...new Set(行们.map((r) => r.customerId))]);
  for (const r of 行们) {
    在表.add(r.id);
    if (Number(r.days) <= 0) continue;
    const 挪 = Math.min(起算偏移上限天, Number(r.days));
    const 日 = 计时起算日({ 系统起算日: 系统起算日 ?? undefined, 导入完成日: 导入.get(r.customerId) ?? null, 起算偏移天: 挪 });
    if (日) 出.set(r.id, 日);
  }
  return { 地们: 出, 在表 };
}

/**
 * 新口径（E-1275 2B）：项目 id → 它的客户回收起点（tri-state.ts 客户回收起点，和客户钟同一个函数）。
 * 取数同客户钟：系统起算日、导入完成日、起算挪天表（挪 0 天但在表里的照样算 0 天）、负责人驻场暂缓段们（带换人记录切段，同 收三态客户）。
 * 暂缓存档里一个人都没有（常态）= 不多读换人记录。起点算不出（没有起算日可依据）的项目不在 Map 里。今天 = 北京日，只给暂缓段取「还没开始的不算」用
 */
async function 项目回收起点们(projectIds: readonly string[], 系统起算日: string | null, 今天: string): Promise<{ 起点: Map<string, string>; 段们: Map<string, 驻场暂缓段[]> }> {
  const 出 = new Map<string, string>();
  const 段们出 = new Map<string, 驻场暂缓段[]>();
  const 返 = { 起点: 出, 段们: 段们出 };
  const 行们 = await 分段查([...projectIds], (段) => prisma.$queryRawUnsafe<{ id: string; customerId: string; owner: string | null }[]>(
    `SELECT p.id AS id, p."customerId" AS "customerId", c."salesOwnerId" AS owner FROM "Project" p JOIN "Customer" c ON c.id = p."customerId" WHERE p.id IN (${段.map(() => "?").join(", ")})`,
    ...段,
  ));
  if (!行们.length) return 返;
  const 客户ids = [...new Set(行们.map((r) => r.customerId))];
  const 导入 = await 导入完成日们(prisma, 客户ids);
  const 偏移 = await 起算偏移们(prisma, 客户ids);
  const 暂缓存 = await 读驻场暂缓();
  const 有暂缓 = 暂缓存.当前们.length > 0 || 暂缓存.历史.length > 0;
  const 换人 = new Map<string, { at: Date; fromOwnerId: string | null }[]>();
  if (有暂缓) {
    // 合并客户挪来的（B 的）换人记录不拨 A 的钟、也不拨 A 名下项目的起点：和 收三态客户 同一个读法（merge-moved-logs.ts），不然 B 家原负责人的暂缓顺延会把项目起点推后
    const 全部换人 = await 分段查(客户ids, (段) => 看全部(() => prisma.customerOwnerLog.findMany({ where: { customerId: { in: 段 } }, select: { id: true, customerId: true, at: true, fromOwnerId: true }, orderBy: [{ at: "asc" }, { id: "asc" }] })));
    for (const r of await 去掉合并挪来的(prisma, 全部换人)) {
      换人.set(r.customerId, [...(换人.get(r.customerId) ?? []), { at: r.at, fromOwnerId: r.fromOwnerId }]);
    }
  }
  const 起们 = new Map<string, string | null>();
  const 客户段们 = new Map<string, 驻场暂缓段[]>();
  for (const r of 行们) {
    if (!起们.has(r.customerId)) {
      const 段们 = 有暂缓 && r.owner ? 客户的暂缓段们(暂缓存, r.owner, r.customerId, 今天, 换人.get(r.customerId) ?? []) : [];
      客户段们.set(r.customerId, 段们);
      起们.set(r.customerId, 客户回收起点({
        系统起算日: 系统起算日 ?? undefined,
        导入完成日: 导入.get(r.customerId) ?? null,
        起算偏移天: 偏移.get(r.customerId) ?? 0,
        驻场暂缓段们: 段们,
      }));
    }
    const 起 = 起们.get(r.customerId);
    if (起) 出.set(r.id, 起);
    段们出.set(r.id, 客户段们.get(r.customerId) ?? []);
  }
  return 返;
}

/**
 * 新口径：项目 id → 它最近一次「算数的换负责人」那天（北京日）。项目的换人痕（转让 / 公海领取 / 分配 / 离职交接带走）和客户钟同一套判定，不另写一份（M-公海-20）：
 *   - 公海领取 / 分配（pool-claim，整包、单个项目领、分配三个入口都写它）：总归零；
 *   - 转让（transfer）：同一天客户那边有转让 / 离职交接记录的，看客户那条存着的「归零」（同一客户 12 个月内第 3 次转让起不归零）；客户那边没有的（单个项目转让），拿客户之前的转让次数按 换负责人归零 现算；
 *   - 超时自动轮转（系统发起的转让）不归零；撤销转让删的是被撤的那行，自然还原。
 * 归零则这个项目的没动静天数和继续跟次数（按动静日认轮次）一起从这天重数。没有换人痕的项目不在 Map 里。
 */
async function 项目换人日们(projectIds: readonly string[], 规则: 组织规则): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  const 痕们 = await 分段查([...projectIds], (段) => 看全部(() => prisma.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: { in: ["transfer", "pool-claim"] } }, select: { projectId: true, kind: true, userId: true, reason: true, at: true, project: { select: { customerId: true } } } })));
  if (!痕们.length) return 出;
  const 客户ids = [...new Set(痕们.map((x) => x.project.customerId))];
  const 日志 = await 分段查(客户ids, (段) => 看全部(() => prisma.customerOwnerLog.findMany({ where: { customerId: { in: 段 } }, select: { id: true, customerId: true, at: true, kind: true, clockReset: true, fromOwnerId: true }, orderBy: [{ at: "asc" }, { id: "asc" }] })));
  const 按客户 = new Map<string, typeof 日志>();
  for (const r of await 去掉合并挪来的(prisma, 日志)) 按客户.set(r.customerId, [...(按客户.get(r.customerId) ?? []), r]);
  const 计次 = await 撤销计次们(prisma, 客户ids);
  const 客户换人 = new Map<string, ReturnType<typeof 换负责人们of>>();
  for (const id of 客户ids) 客户换人.set(id, 换负责人们of(并上撤销计次(按客户.get(id) ?? [], 计次.get(id)), 规则.三态));
  for (const x of 痕们) {
    const 日 = beijingDay(x.at);
    let 零 = true;
    if (x.kind === "transfer") {
      if (是超时自动转痕(x)) 零 = false;
      else {
        const 们 = 客户换人.get(x.project.customerId) ?? [];
        const 同日 = 们.filter((r) => r.日 === 日 && (r.方式 === "转让" || r.方式 === "离职交接"));
        零 = 同日.length ? 同日.some((r) => r.归零 !== false) : 换负责人归零(们.filter((r) => r.日 < 日), { 日, 方式: "转让" }, 规则.三态);
      }
    }
    if (零 && 日 > (出.get(x.projectId) ?? "")) 出.set(x.projectId, 日);
  }
  return 出;
}
