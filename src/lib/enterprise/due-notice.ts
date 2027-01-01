/**
 * 企业版到期提醒（2026-11-02）：跟进计划、项目下一步今天到期或昨天逾期，进站内通知（铃铛），飞书推送开着时 notify 顺带推。
 *
 * 只从夜扫那个钟上触发（lib/flows/nightly.ts），不挂任何页面、动作：切换视图（只读预览）碰不到它，这里再防一道。
 *
 * 提醒什么（「今天」「昨天」一律按北京日历，lib/business-clock.ts）：
 *   - 跟进计划 FollowPlan：没完成、客户不在公海、计划日是今天。给 ownerId
 *   - 项目下一步 Project.nextStepAt（计划页标「来自项目」的那些）：项目进行中、不在公海、客户不在公海。给 ownerId
 *     EntFollowUpMeta.nextAt 不用：那是每条沟通留的历史副本，被新沟通取代后还在，也没有完成状态
 *   - 逾期（11-02）：上面两样，口径相同，到期日是昨天的（到今天还没动）。给 ownerId + 他的直属上级，上级看得出是谁的
 *   卡点到期日不提醒：界面上看不到这个日期，也和「不设解决时限」的定稿冲突
 *   已删的经 加上限定 自动滤掉；停用的人不收。企业版项目模式是锁死开着的（企业版锁定），这里不用再看
 *
 * F-062（E-792）：项目下一步这一档从 08:30 起扫，到「下一步有效时刻」才发（老数据北京 00:00 = 08:30，设了 15:00 就 15:00，lib/project-core/next-step-time.ts）；
 *   跟进计划和逾期两档仍 09:00 起，08:30–09:00 的扫不挪水位。去重键不变。
 * 什么时候：每天北京 09:00 起，钟每 5 分钟扫一遍。起得晚当天照样补；白天才改成今天到期的，下一遍提醒。
 * 平时只认「到期日 == 今天」和「到期日 == 昨天」：更早的历史逾期不补发，头一次上线不会轰炸。
 *
 * 服务停过怎么补（10c，2026-11-10）：Setting 里记一个水位（到期提醒水位键）= 上一次扫成的是哪一天。
 * 这一遍发现水位比昨天还早 = 中间有整天没扫，逾期那一档从水位那天一直查到昨天（最多往回 最多补几天 天，停很久也不刷屏）：
 *   - 水位那天到期的：当天发过「今天到期」，第二天该发的逾期漏了 → 补逾期
 *   - 停机那几天到期的：到期、逾期都漏了，现在已经过期 → 只补一条「已逾期」，不说「今天到期」；到期日写它自己的那天
 * 口径照旧（没完成、没结束、不在公海、没删、在职），停机期间已经做完的不补。没有水位（头一次扫）= 只看昨天。
 * 有来源没扫成、切换视图里跳过的那一遍不挪水位，下一遍接着补。
 *
 * 飞书合成（E-496，客户 P-全局-14）：站内逐条照旧；飞书
 * 同一人同一轮只 1 条：本人的到期 + 逾期一段，作为直属上级收的下属逾期一段，两段都有就写在同一条里；只有 1 条的照旧发原文。照 E-489 的做法：notify 传 不推飞书 + 新记ids，扫完交 推汇总。
 *
 * 铃铛合成（T-0667，P-全局-22，Even E-1477 第 4 件选 A）：站内铃铛同一人同一天的跟进到期、逾期（含项目下一步）合成 1 行，不再每条一行：
 *   - 每条提醒照旧「只一次」，但落成记号行（键 dueitem:原键，建时已读、createdAt = 这一遍的时刻，铃铛列表 / 未读数 / 最新时间都排除；飞书照旧按它们逐条或合成 1 条）；
 *   - 铃铛看的是按人按天的合并行（键 due-merged:北京日，唯一键 userId + 键 = 两次扫描并发、08:30 先建 / 09:00 补进都落同一行，upsert 谁先建谁是那一行，后来的改它）：
 *     标题「今天有 a 条跟进到期、b 条已逾期」，下面列最早到期的 5 个客户、超出写「等 N 条」；直属上级收到的下属逾期另起一段；点开进 /follow-ups/plans；
 *   - 合并行每一遍按当天全部记号行重算（不靠上一遍的内存）：有比合并行更新的记号行 = 有新条并入，改内容、重标未读、createdAt 顶到最新那条的时刻；没有新条只在文字不同时改文字。
 *     并发两遍各自写，后写覆盖先写，下一遍（5 分钟）按记号行重算自愈；在途 = 上线当天已发的旧行（原键 due: / overdue:）不重发、不删、不并入，之后新增的并入新行。
 *   - 逾期补发（停机）的条也进当天那 1 行，到期日写它自己的那天。
 *
 * 只提醒一次靠 EntNotice 的 (userId, dedupeKey) 唯一键，存在库里，重启不重发；key 带记录 id 和到期日，改了到期日再到期、再逾期可以再提醒。
 * 发之前先查一遍已记的，别让每一遍扫都去撞唯一键。任何一步出错只记日志，从不往外抛。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { dayjs } from "@/lib/utils";
import { calendarDay } from "@/lib/schedule-date";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 下一步有效时刻, 下一步墙钟 } from "@/lib/project-core/next-step-time";
import { getSetting, setSetting } from "@/lib/settings";
import { 在一轮里, type 汇总种 } from "./digest-round";
import { 通知文字打码, 通知里的项目名, 下一步有话 } from "@/lib/biz-core/notice-mask";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 到期记号键前缀, 清空已读时刻 } from "./notify";
import { randomUUID } from "node:crypto";
import { 扫描没扫成告警, 扫描扫成了 } from "@/lib/enterprise/upstream-alert";
import { 读组织, 负责人和上级, type 组织 } from "@/lib/biz-core/org";
import { 有规矩 } from "@/lib/house-rules";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 别线计划们 } from "@/lib/biz-core/pool-line-ai";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 项目字们, 有项目话 } from "./todo-project";
import { 客户引, 全称或显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 回访计划去项目 } from "@/lib/biz-core/after-sale-plan-link";
import { 记夜扫结果, 记夜扫没跑, 夜扫刚出错 } from "@/lib/telemetry/job-error";

export const 提醒时刻 = { 时: 9, 分: 0 } as const;
/** F-062（E-792）：项目下一步默认北京 08:30，这一档从 08:30 起扫；真正发的时刻 = 下一步有效时刻（人设了 15:00 就 15:00 发）。别的几档仍 09:00 */
export const 项目下一步起扫时刻 = { 时: 8, 分: 30 } as const;
const 钟上间隔毫秒 = 5 * 60_000;
/** Setting 里的水位：上一次扫成的那天（YYYY-MM-DD） */
export const 到期提醒水位键 = "entDueNoticeScannedDay";
/** 停机后逾期最多往回补几天 */
export const 最多补几天 = 7;

/** 今天过了提醒时刻没（北京时间） */
export function 过了提醒时刻(现在: Date): boolean {
  return !dayjs(现在).isBefore(dayjs(现在).startOf("day").hour(提醒时刻.时).minute(提醒时刻.分));
}

/** 今天过了项目下一步这档的起扫时刻没（北京时间 08:30） */
export function 过了项目起扫时刻(现在: Date): boolean {
  return !dayjs(现在).isBefore(dayjs(现在).startOf("day").hour(项目下一步起扫时刻.时).minute(项目下一步起扫时刻.分));
}

/** 一条要发的提醒。日 = 它自己的到期日（补停机那几天的逾期时用来分「昨天的」和「补的」） */
type 条 = { 人们: readonly string[]; kind: string; title: string; body: string; link: string; key: string; 日: string; 名: string; 属主?: string; /** 逾期的跟进计划才带：计划 id 和遮掉主题后的标题（发给上级时按收件人判，T-0803） */ 计划?: { id: string; 遮后标题: string }; /** 挂了项目的跟进计划（T-1360）：项目名按收件人判 */ 挂?: { id: string; customerId: string; tagProjectId: string } };
/** 哪几天：今天（到期）一天；逾期平时是昨天一天，停过机是从水位那天到昨天。首日、末日都含 */
type 日范围 = { 首日: string; 末日: string; 零点: Date; 次日: Date };
/** 逾期条：还要补上级和负责人名字，先记着负责人 */
type 逾期条 = 条 & { 负责人: string };

/** 从 首 那天零点到 末 那天过完 */
const 几天 = (首: ReturnType<typeof dayjs>, 末: ReturnType<typeof dayjs> = 首): 日范围 => ({
  首日: calendarDay(首.toDate()), 末日: calendarDay(末.toDate()), 零点: 首.toDate(), 次日: 末.add(1, "day").toDate(),
});

async function 跟进计划行({ 首日, 末日, 零点, 次日 }: 日范围) {
  const 查到 = await prisma.followPlan.findMany({
    // 日历日的写法同 lib/overdue.ts 逾期条件：有 plannedOn 认它，老数据才看 plannedAt
    where: { done: false, customer: { pool: null }, OR: [{ plannedOn: { gte: 首日, lte: 末日 } }, { plannedOn: null, plannedAt: { gte: 零点, lt: 次日 } }] },
    select: { id: true, subject: true, method: true, ownerId: true, customerId: true, plannedOn: true, plannedAt: true, afterSaleProjectId: true, tagProjectId: true, customer: { select: { ...显名列, salesOwnerId: true } } },
  });
  const 行们 = 查到.map((p) => ({ ...p, 日: p.plannedOn ?? calendarDay(p.plannedAt) }));
  if (!行们.length) return [];
  // 计划不挂项目：这位负责人在这个客户下有进行中的项目就点去项目页（取最近动过的），不然他是客户负责人就去客户页。
  // 别人的项目他不一定打得开；客户也不是他的（市场分出去后活还归他 P-转-10、项目已结束）客户页多半 404，去计划页，那里能勾完成
  // 分段查：每段各自有序，合起来再按「最近动过」排一遍，保证每位取到的是最近那个
  const 项目们 = (await 分段查([...new Set(行们.map((p) => p.customerId))], (段) => prisma.project.findMany({
    where: { customerId: { in: 段 }, result: null, ...项目不在公海 },
    select: { id: true, customerId: true, ownerId: true, updatedAt: true },
  }))).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const 他的项目 = new Map<string, string>();
  for (const p of 项目们) {
    const 键 = `${p.customerId}\n${p.ownerId}`;
    if (!他的项目.has(键)) 他的项目.set(键, p.id);
  }
  /*
    回访计划（E-283 第 3 条，带 afterSaleProjectId 的下次回访）：去它的交付结清项目（那里有交付卡「记售后回访」）——lib/project/after-sale-plan-link.ts 回访计划去项目，
    看的人 = 计划负责人。核不过的（项目撤回了交付结清、删了、他看不到）不再挂到这位客户的在推项目上，照下面回落客户页 / 计划页
  */
  const 带回访 = 行们.filter((p) => p.afterSaleProjectId);
  const 角色 = 带回访.length
    ? new Map((await 分段查([...new Set(带回访.map((p) => p.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, role: true } }))).map((u) => [u.id, u.role]))
    : new Map<string, string>();
  const 回访去 = await 回访计划去项目(带回访, (p) => (角色.has(p.ownerId) ? { id: p.ownerId, role: 角色.get(p.ownerId)! } : null));
  return 行们.map((p) => {
    const 回访 = 回访去.get(p.id);
    const 项目 = 回访?.id ?? (p.afterSaleProjectId ? undefined : 他的项目.get(`${p.customerId}\n${p.ownerId}`));
    const link = 项目 ? `/projects/${encodeURIComponent(项目)}` : p.customer.salesOwnerId === p.ownerId ? `/customers/${encodeURIComponent(p.customerId)}` : "/follow-ups/plans";
    // 客户页、计划页认 ?focus=plan:（到点提醒同一个落点）：滚到那条计划闪一下（T-1117）。项目页链接也带：跳去客户页时跟着过去
    return { ...p, link: `${link}?focus=plan:${p.id}` };
  });
}

const 挂的项目 = (p: { id: string; customerId: string; tagProjectId: string | null }): Pick<条, "挂"> => (p.tagProjectId ? { 挂: { id: p.id, customerId: p.customerId, tagProjectId: p.tagProjectId } } : {});

async function 跟进计划们(范围: 日范围): Promise<条[]> {
  return (await 跟进计划行(范围)).map((p) => ({
    人们: [p.ownerId],
    名: 全称或显名(p.customer),
    kind: "跟进到期",
    title: `跟进计划今天到期：${p.subject}`,
    body: `客户${客户引(p.customer)}· ${p.method} · 到期日 ${p.日}`,
    link: p.link,
    key: `due:plan:${p.id}:${p.日}`,
    日: p.日,
    ...挂的项目(p),
  }));
}

async function 逾期跟进计划们(范围: 日范围): Promise<逾期条[]> {
  return (await 跟进计划行(范围)).map((p) => ({
    负责人: p.ownerId,
    人们: [p.ownerId],
    名: 全称或显名(p.customer),
    kind: "跟进逾期",
    title: `跟进计划已逾期：${p.subject}`,
    计划: { id: p.id, 遮后标题: "跟进计划已逾期" },
    body: `客户${客户引(p.customer)}· ${p.method} · 到期日 ${p.日}`,
    link: p.link,
    key: `overdue:plan:${p.id}:${p.日}`,
    日: p.日,
    ...挂的项目(p),
  }));
}

async function 项目下一步行({ 零点, 次日 }: 日范围) {
  const 行们 = await prisma.project.findMany({
    where: { result: null, ...项目不在公海, customer: { pool: null }, nextStepAt: { gte: 零点, lt: 次日 } },
    select: { id: true, name: true, ownerId: true, nextStepText: true, nextStepAt: true, customer: { select: { id: true, name: true, shortName: true, customerNo: true } } },
  });
  return 行们.map(({ customer, ...p }) => ({ ...p, name: 通知里的项目名(p.name, customer), nextStepText: 下一步有话(p.nextStepText), 日: calendarDay(p.nextStepAt!), 时: 下一步墙钟(p.nextStepAt)! }));
}

async function 项目下一步们(范围: 日范围, 现在: Date): Promise<条[]> {
  // F-062：到了有效时刻才发（老 00:00 = 08:30）；去重键不变，同日改时间不重发
  return (await 项目下一步行(范围)).filter((p) => 现在.getTime() >= 下一步有效时刻(p.nextStepAt)!.getTime()).map((p) => ({
    人们: [p.ownerId],
    名: p.name,
    kind: "跟进到期",
    title: `项目下一步今天到期：${p.name}`,
    body: `${p.nextStepText ? `${p.nextStepText} · ` : ""}到期日 ${p.时}`,
    link: `/projects/${encodeURIComponent(p.id)}?focus=next`,
    key: `due:next:${p.id}:${p.日}`,
    日: p.日,
  }));
}

async function 逾期项目下一步们(范围: 日范围): Promise<逾期条[]> {
  return (await 项目下一步行(范围)).map((p) => ({
    负责人: p.ownerId,
    人们: [p.ownerId],
    名: p.name,
    kind: "跟进逾期",
    title: `项目下一步已逾期：${p.name}`,
    body: `${p.nextStepText ? `${p.nextStepText} · ` : ""}到期日 ${p.时}`,
    link: `/projects/${encodeURIComponent(p.id)}?focus=next`,
    key: `overdue:next:${p.id}:${p.日}`,
    日: p.日,
  }));
}

/**
 * 逾期的补上直属上级和负责人名字。只有真有逾期才读组织。
 * 读出错这一遍只发负责人：防重按人算，下一遍读得到了上级照样补上
 */
async function 补上级(们: 逾期条[], 没读成?: () => void): Promise<条[]> {
  if (!们.length) return [];
  let 底: { org: 组织; 名: Map<string, string>; 停用: Set<string> } | null = null;
  try {
    const [org, 人们] = await Promise.all([
      读组织(),
      分段查([...new Set(们.map((t) => t.负责人))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, active: true } })),
    ]);
    底 = { org, 名: new Map(人们.map((u) => [u.id, u.name])), 停用: new Set(人们.filter((u) => !u.active).map((u) => u.id)) };
  } catch (e) {
    没读成?.();
    console.error("[到期提醒] 读组织失败，逾期这一遍只发负责人", e);
  }
  return 们.map(({ 负责人, ...t }) => {
    const 名 = 底?.名.get(负责人);
    return { ...t, 属主: 负责人, 人们: 底 ? 负责人和上级(底.org, 负责人) : t.人们, body: 名 ? `${t.body} · 负责人：${名}${底?.停用.has(负责人) ? "（已停用，先到「离职交接」交给接手人，再由 TA 办）" : ""}` : t.body };
  });
}

/**
 * 发给上级的逾期计划里，对这位收件人要遮主题的（同事挂在别线公海项目上的，T-0803）：回「收件人\n计划 id」。每位收件人判一次，不逐条查；
 * 判不出来的这位全遮（只是少了主题，提醒照发）
 */
async function 要遮主题的(发们: readonly { 人: string; 角色: string; 计划id: string; 属主: string }[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  for (const 人 of new Set(发们.map((x) => x.人))) {
    const 他的 = 发们.filter((x) => x.人 === 人);
    let 遮: Iterable<string>;
    try {
      遮 = await 别线计划们({ id: 人, role: 他的[0].角色 }, 他的.map((x) => ({ id: x.计划id, ownerId: x.属主 })));
    } catch (e) {
      console.error("[到期提醒] 判不出主题给不给看，这位的标题先不带主题", e);
      遮 = 他的.map((x) => x.计划id);
    }
    for (const id of 遮) 出.add(`${人}\n${id}`);
  }
  return 出;
}

/** 每位收件人看到的项目字（T-1360），回「收件人\n计划 id」→ 字；判不出来的这位不带项目，提醒照发 */
async function 收件人项目字(发们: readonly { 人: string; 角色: string; 挂: NonNullable<条["挂"]> }[]): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  for (const 人 of new Set(发们.map((x) => x.人))) {
    const 他的 = 发们.filter((x) => x.人 === 人);
    try {
      const 字 = await 以谁的身份(人, () => 项目字们({ id: 人, role: 他的[0].角色 }, 他的.map((x) => x.挂)));
      for (const [id, 话] of 字) 出.set(`${人}\n${id}`, 话);
    } catch (e) {
      console.error("[到期提醒] 判不出项目给不给看，这位的提醒先不带项目", e);
    }
  }
  return 出;
}

/** 项目名插在到期日前面：到期日、负责人那一截的格式卡片要认（feishu-notice-card.ts 负责人尾） */
const 正文带项目 = (body: string, 字: string | undefined) => (字 ? body.replace(" · 到期日 ", () => ` · ${字 === 有项目话 ? 字 : `项目 ${字}`} · 到期日 `) : body);

/** 这一遍新发了几条：到期（今天到期的）、逾期（昨天到期的）、补逾期（停机漏掉、更早到期的）；补自 = 这一遍从哪天补起（没补 = null） */
export type 到期提醒明细 = { 到期: number; 逾期: number; 补逾期: number; 补自: string | null };
const 空明细 = (): 到期提醒明细 => ({ 到期: 0, 逾期: 0, 补逾期: 0, 补自: null });

/**
 * 逾期从哪天查起：平时 = 昨天。水位（上次扫成的那天）比昨天早 = 中间有整天没扫，从水位那天起，最多往回 最多补几天 天。
 * 没有水位 / 存坏了 / 比今天还晚（钟调过）= 昨天
 */
function 逾期首日(今: ReturnType<typeof dayjs>, 水位: string | null): ReturnType<typeof dayjs> {
  const 昨 = 今.subtract(1, "day");
  if (!水位 || !/^\d{4}-\d{2}-\d{2}$/.test(水位)) return 昨;
  const 上次 = dayjs(水位).startOf("day");
  if (!上次.isValid() || !上次.isBefore(昨)) return 昨;
  const 最早 = 今.subtract(最多补几天, "day");
  return 上次.isBefore(最早) ? 最早 : 上次;
}

/** 汇总里最多列几个（最早到期的；同一客户只列一次） */
export const 汇总列几个 = 5;
const 汇总名字数 = 30;
type 汇总条 = { rowId: string; 名: string; 日: string; 到期: boolean; 属主: string; /** 下属段才带：负责人名（铃铛合并行用；飞书汇总没读到名字时不写） */ 属主名?: string; /** 负责人已停用（T-1604：铃铛合并行也写明先交接） */ 停用?: boolean };

function 短名(s: string): string {
  const 字 = Array.from(通知文字打码(s.replace(/\s+/gu, " ").trim()));
  return 字.length > 汇总名字数 ? `${字.slice(0, 汇总名字数 - 1).join("")}…` : 字.join("");
}

/** 一段的列表：同一客户只列一次（取最早到期那条），按到期日最早的 汇总列几个 个；「等 N 条」照总条数 */
function 列段(条们: readonly 汇总条[]): string[] {
  const 早 = new Map<string, 汇总条>();
  for (const x of 条们) {
    const k = 短名(x.名);
    const 旧 = 早.get(k);
    if (!旧 || x.日 < 旧.日) 早.set(k, x);
  }
  const 们 = [...早.entries()].sort((a, b) => (a[1].日 < b[1].日 ? -1 : a[1].日 > b[1].日 ? 1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, 汇总列几个);
  return [
    `最早到期的 ${们.length} 个：`,
    ...们.map(([名, x], i) => `${i + 1}. ${名}（${x.属主名 ? `${短名(x.属主名)}${x.停用 ? "，已停用" : ""}，` : ""}到期日 ${x.日}）`),
    ...(早.size > 们.length ? [`等 ${条们.length} 条`] : []),
  ];
}

/** 汇总飞书的标题和正文（纯函数，测试直接比）。只有一种时只出那一段；两种都有分两段 */
export function 到期汇总文(本人: readonly 汇总条[], 下属: readonly 汇总条[] = []): { 标题: string; 正文: string } {
  const 段们: string[][] = [];
  const 标题们: string[] = [];
  if (本人.length) {
    const N = 本人.length;
    const 到 = 本人.filter((x) => x.到期).length;
    const 逾 = N - 到;
    const 头 = 到 && 逾 ? `今天有 ${到} 条跟进到期、${逾} 条已逾期。` : 到 ? `今天有 ${到} 条跟进到期。` : `你有 ${逾} 条跟进已逾期、还没完成。`;
    段们.push([头, ...列段(本人)]);
    标题们.push(到 && 逾 ? `今天 ${N} 条跟进到期 / 逾期` : 到 ? `今天 ${N} 条跟进到期` : `${N} 条跟进已逾期`);
  }
  if (下属.length) {
    const M = 下属.length;
    const 人数 = new Set(下属.map((x) => x.属主)).size;
    段们.push([`你的下属有 ${M} 条跟进已逾期、到现在还没完成（涉及 ${人数} 位）。`, ...列段(下属)]);
    标题们.push(本人.length ? `下属 ${M} 条已逾期` : `下属 ${M} 条跟进已逾期`);
  }
  return { 标题: 标题们.join("，"), 正文: [...段们.map((x) => x.join("\n")), "点开进跟进计划页处理。"].join("\n\n") };
}

/**
 * 铃铛合并行的标题和正文（纯函数，测试直接比）。本人一段、下属逾期另起一段，不混。
 * 标题：「今天有 a 条跟进到期、b 条已逾期」（只到期 / 只逾期各自写法同飞书）；有下属逾期再接「；下属 M 条已逾期」，只有下属逾期时写「你的下属有 M 条跟进已逾期」
 */
export function 铃铛合并文(本人: readonly 汇总条[], 下属: readonly 汇总条[] = []): { 标题: string; 正文: string } {
  const 段们: string[] = [];
  let 标题 = "";
  if (本人.length) {
    const 到 = 本人.filter((x) => x.到期).length;
    const 逾 = 本人.length - 到;
    标题 = 到 && 逾 ? `今天有 ${到} 条跟进到期、${逾} 条已逾期` : 到 ? `今天有 ${到} 条跟进到期` : `你有 ${逾} 条跟进已逾期、还没完成`;
    段们.push(列段(本人).join("\n"));
  }
  if (下属.length) {
    const M = 下属.length;
    const 人数 = new Set(下属.map((x) => x.属主)).size;
    标题 = 本人.length ? `${标题}；下属 ${M} 条已逾期` : `你的下属有 ${M} 条跟进已逾期`;
    段们.push([`你的下属有 ${M} 条跟进已逾期、到现在还没完成（涉及 ${人数} 位）。`, ...列段(下属), ...(下属.some((x) => x.停用) ? ["负责人已停用的，先到「离职交接」交给接手人，再由 TA 办。"] : [])].join("\n"));
  }
  return { 标题, 正文: 段们.join("\n\n") };
}

/** 铃铛合并行里只有下属的逾期时点开的地方：全部成员、逾期那一组 */
export const 只有下属的计划页 = `/follow-ups/plans?scope=all&when=${encodeURIComponent("逾期")}`;
export const 合并行键前缀 = "due-merged:";

/** 到期 / 逾期那条说的事了结了没（铃铛合并行和消息现况 notice-live.ts 共用）：回了结的话，还没了结回 null */
export function 到期计划了结(p: { done: boolean; plannedOn: string | null; plannedAt: Date }, x: { 到期: boolean; 日: string }, 今天首日: string): "已跟进" | "已改期" | null {
  if (p.done) return "已跟进";
  const 现日 = p.plannedOn ?? calendarDay(p.plannedAt);
  // T-1149：逾期那条改期到今天或以后了，不再算逾期
  return !x.到期 && 现日 >= 今天首日 ? "已改期" : null;
}
export function 到期下一步了结(p: { result: string | null; nextStepAt: Date | null }, 日: string): "已跟进" | "已改期" | null {
  if (p.result) return "已跟进";
  return p.nextStepAt && calendarDay(p.nextStepAt) === 日 ? null : "已改期";
}
const 记号键式 = /^dueitem:(due|overdue):(plan|next):(.+):(\d{4}-\d{2}-\d{2})$/;
const 记号键 = (k: string) => `${到期记号键前缀}${k}`;

/**
 * 把今天的记号行按人合成 1 行铃铛通知（upsert 唯一键 userId + due-merged:北京日）。每一遍都按记号行全量重算；
 * 条目的客户名 / 归属从库里按 id 读回；计划、项目被删的、已经做完的不列（T-0859）：计划看 done；项目下一步没有「完成」勾，
 * 项目有了结局、或下一步已换到别的日子 / 清掉 = 这条处理过了；逾期的计划改期到今天或以后也不列（T-1149）
 */
async function 合并铃铛行(今天: 日范围): Promise<void> {
  const 记号们 = await prisma.entNotice.findMany({
    where: { dedupeKey: { startsWith: 到期记号键前缀 }, createdAt: { gte: 今天.零点, lt: 今天.次日 } },
    select: { userId: true, dedupeKey: true, createdAt: true },
  });
  if (!记号们.length) return;
  const 解 = 记号们.flatMap((r) => {
    const m = 记号键式.exec(r.dedupeKey);
    return m ? [{ 人: r.userId, 到期: m[1] === "due", 型: m[2], id: m[3], 日: m[4], 时刻: r.createdAt, 键: r.dedupeKey }] : [];
  });
  const [计划们, 项目们] = await 看全部(async () => Promise.all([
    分段查([...new Set(解.filter((x) => x.型 === "plan").map((x) => x.id))], (段) => prisma.followPlan.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, done: true, plannedOn: true, plannedAt: true, customer: { select: 显名列 } } })),
    分段查([...new Set(解.filter((x) => x.型 === "next").map((x) => x.id))], (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, ownerId: true, result: true, nextStepAt: true } })),
  ]));
  const 计划表 = new Map(计划们.map((p) => [p.id, p]));
  const 项目表 = new Map(项目们.map((p) => [p.id, p]));
  /** 这条还在、还没做完才回它；否则 undefined（不列、不计数） */
  const 源of = (x: (typeof 解)[number]) => {
    if (x.型 === "plan") {
      const p = 计划表.get(x.id);
      return p && !到期计划了结(p, x, 今天.首日) ? { ownerId: p.ownerId, 名: 全称或显名(p.customer) } : undefined;
    }
    const p = 项目表.get(x.id);
    return p && !到期下一步了结(p, x.日) ? { ownerId: p.ownerId, 名: p.name } : undefined;
  };
  // 下属段要写负责人名：只读不是本人的那批属主
  const 属主们 = new Set<string>();
  for (const x of 解) {
    const 源 = 源of(x);
    if (源 && 源.ownerId !== x.人) 属主们.add(源.ownerId);
  }
  const 属主名表 = new Map((await 分段查([...属主们], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, active: true } }))).map((u) => [u.id, u]));
  const 按人 = new Map<string, { 条们: (汇总条 & { 本人: boolean })[]; 最新: Date }>();
  for (const x of 解) {
    const 源 = 源of(x);
    if (!源) continue;
    const g = 按人.get(x.人) ?? { 条们: [], 最新: x.时刻 };
    g.条们.push({ rowId: x.键, 名: 源.名, 日: x.日, 到期: x.到期, 属主: 源.ownerId, 本人: 源.ownerId === x.人, ...(源.ownerId !== x.人 ? { 属主名: 属主名表.get(源.ownerId)?.name ?? "", 停用: 属主名表.get(源.ownerId)?.active === false } : {}) });
    if (x.时刻 > g.最新) g.最新 = x.时刻;
    按人.set(x.人, g);
  }
  const 键 = `${合并行键前缀}${今天.首日}`;
  // 今天已有的合并行（每人至多 1 行，行数 ≤ 人数）：有剩余条目的重算；条目都没了（全做完、计划撤回 / 删除）的标已读，不留一行未读催着已经没有的事
  const 已有 = new Map((await prisma.entNotice.findMany({ where: { dedupeKey: 键 }, select: { id: true, userId: true, title: true, body: true, createdAt: true, readAt: true } })).map((r) => [r.userId, r]));
  // 带上刚读到的 createdAt：读完到写之间，别的进程并进一条新到期会把 createdAt 顶新、重标未读，那就不盖（不然那条新到期没人看见）
  // 记成清空而不是普通已读（人读过的也改）：同一天条目又回来时认得出，重标未读
  for (const r of 已有.values()) if (!按人.has(r.userId)) await prisma.entNotice.updateMany({ where: { id: r.id, createdAt: r.createdAt }, data: { readAt: 清空已读时刻 } });
  for (const [人, g] of 按人) {
    const 文 = 铃铛合并文(g.条们.filter((x) => x.本人), g.条们.filter((x) => !x.本人));
    const title = 通知文字打码(文.标题).slice(0, 200);
    const body = 通知文字打码(文.正文).slice(0, 2000);
    const kind = g.条们.some((x) => x.本人 && x.到期) ? "跟进到期" : "跟进逾期";
    const link = g.条们.some((x) => x.本人) ? "/follow-ups/plans" : 只有下属的计划页; // 本人名下没有就别落在空的「我的」上（T-1604）
    try {
      const 旧 = 已有.get(人);
      if (!旧) {
        const id = randomUUID();
        // 唯一键 upsert：并发时别的扫描先建了就回它的行，落到下面「改」的路径；不撞唯一约束
        const r = await prisma.entNotice.upsert({
          where: { userId_dedupeKey: { userId: 人, dedupeKey: 键 } },
          create: { id, userId: 人, kind, title, body, link, dedupeKey: 键, createdAt: g.最新, feishuStatus: "没推", feishuError: "站内合并行不推（飞书走汇总）" },
          update: {},
          select: { id: true, createdAt: true },
        });
        if (r.id === id) continue;
        await prisma.entNotice.update({ where: { id: r.id }, data: { kind, title, body, link, ...(g.最新 > r.createdAt ? { readAt: null, createdAt: g.最新 } : {}) } });
      } else if (g.最新 > 旧.createdAt) {
        await prisma.entNotice.update({ where: { id: 旧.id }, data: { kind, title, body, link, readAt: null, createdAt: g.最新 } });
      } else if (旧.readAt?.getTime() === 清空已读时刻.getTime()) {
        await prisma.entNotice.update({ where: { id: 旧.id }, data: { kind, title, body, link, readAt: null } });
      } else if (旧.title !== title || 旧.body !== body) {
        await prisma.entNotice.update({ where: { id: 旧.id }, data: { kind, title, body, link } });
      }
    } catch (e) {
      console.warn("[到期提醒] 铃铛合并行没写上，下一遍重算：", e instanceof Error ? e.message : e);
    }
  }
}

/** E-496：到期 / 逾期提醒进 tick 那一轮（同一人别的钟上提醒一起合成 1 条）；只这一类时正文照旧 本人 + 下属 两段。附 = 到期日、是否到期、属主、这一行是他本人的还是下属的 */
const 到期提醒种: 汇总种 = {
  种: "到期逾期", 类名: "跟进到期 / 逾期", kind: "跟进逾期", 称: "跟进提醒",
  文: (条们) => {
    const 全 = 条们.map((x) => ({ ...(x.附 as Omit<汇总条, "rowId" | "名"> & { 属本人: boolean }), rowId: x.rowId, 名: x.名 }));
    const { 标题, 正文 } = 到期汇总文(全.filter((x) => x.属本人), 全.filter((x) => !x.属本人));
    return { 标题, 正文, 链接: "/follow-ups/plans" };
  },
};

async function 扫(现在: Date): Promise<{ 明细: 到期提醒明细; 合并败了: boolean }> {
  const 今 = dayjs(现在).startOf("day");
  const 今天 = 几天(今);
  const 水位 = await getSetting<string>(到期提醒水位键);
  const 首 = 逾期首日(今, 水位);
  const 逾期段 = 几天(首, 今.subtract(1, "day"));
  const 昨日 = 逾期段.末日;
  // 08:30–09:00 只扫项目下一步这一档；别的档和水位等 09:00（水位不能在没扫逾期时挪走，否则停机补逾期漏）
  const 过九点 = 过了提醒时刻(现在);
  const 明细 = { ...空明细(), 补自: 逾期段.首日 < 昨日 ? 逾期段.首日 : null };
  /** 一处来源出错不拦别的来源；但这一遍不算扫成，水位不挪 */
  let 有没扫成的 = false;
  const 稳 = async <T,>(名: string, 查: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await 查();
    } catch (e) {
      有没扫成的 = true;
      console.error(`[到期提醒] ${名}没扫成，下一遍再试`, e);
      if (!夜扫刚出错("到期提醒")) 记夜扫结果("到期提醒", { e }, 0); // 一遍里多个来源都坏只记一条，连败不被一遍灌满
      return [];
    }
  };
  // 钟上没有请求，看全部 只是写明白：这一遍不按任何人的范围收窄
  const 条们 = await 看全部(async () => [
    ...(过九点 ? await 稳("跟进计划", () => 跟进计划们(今天)) : []),
    ...(await 稳("项目下一步", () => 项目下一步们(今天, 现在))),
    ...(过九点 ? await 补上级([
      ...(await 稳("逾期跟进计划", () => 逾期跟进计划们(逾期段))),
      ...(await 稳("逾期项目下一步", () => 逾期项目下一步们(逾期段))),
    ], () => { 有没扫成的 = true; }) : []),
  ]);

  if (条们.length) {
    const 涉及 = [...new Set(条们.flatMap((t) => t.人们))];
    const 键们 = [...new Set(条们.flatMap((t) => [t.key, 记号键(t.key)]))];
    const [在职们, 记过们] = await Promise.all([
      // 分段查：涉及的人、去重键随条数增长，整串 in 过 SQLite 参数上限（999）
      分段查(涉及, (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true, role: true } })),
      分段查(键们, (段) => prisma.entNotice.findMany({ where: { dedupeKey: { in: 段 } }, select: { userId: true, dedupeKey: true } })),
    ]);
    const 在职 = new Map(在职们.map((u) => [u.id, u.role]));
    const 记过 = new Set(记过们.map((r) => `${r.userId}\n${r.dedupeKey}`));

    // 旧键 = 合成上线前已发的行（不重发）；记号键 = 合成后已记的
    const 没记过of = (t: 条) => t.人们.filter((u) => 在职.has(u) && !记过.has(`${u}\n${t.key}`) && !记过.has(`${u}\n${记号键(t.key)}`));
    const 遮主题 = await 要遮主题的(条们.flatMap((t) => (t.计划 && t.属主 ? 没记过of(t).filter((u) => u !== t.属主).map((u) => ({ 人: u, 角色: 在职.get(u)!, 计划id: t.计划!.id, 属主: t.属主! })) : [])));

    const 项目字 = await 收件人项目字(条们.flatMap((t) => (t.挂 ? 没记过of(t).map((u) => ({ 人: u, 角色: 在职.get(u)!, 挂: t.挂! })) : [])));

    // E-496：站内照旧逐条记；飞书进这一遍所在的一轮（钟上 = tick 那一轮，同一人这一分钟只 1 条）；单独调用没有外层一轮 = 这里自开一轮，扫完同一人合成 1 条
    await 在一轮里(async (轮) => {
      for (const t of 条们) {
        for (const u of 没记过of(t)) {
          const 数 = await 轮.记([u], 到期提醒种, t.名, { kind: t.kind, title: t.计划 && 遮主题.has(`${u}\n${t.计划.id}`) ? t.计划.遮后标题 : t.title, body: t.挂 ? 正文带项目(t.body, 项目字.get(`${u}\n${t.挂.id}`)) : t.body, link: t.link, key: 记号键(t.key), 记号时刻: 现在 }, 1,
            { 日: t.日, 到期: t.kind === "跟进到期", 属主: t.属主 ?? u, 属本人: !(t.属主 && t.属主 !== u) });
          if (!数) continue;
          明细[t.kind === "跟进到期" ? "到期" : t.日 < 昨日 ? "补逾期" : "逾期"] += 数;
        }
      }
    });
  }
  // 铃铛合成 1 行：按今天全部记号行重算（站内每人每天 1 行）；这一步出错这一遍不算扫成，下一遍按记号行重算补上
  let 合并败了 = false;
  try {
    await 合并铃铛行(今天);
  } catch (e) {
    有没扫成的 = true;
    合并败了 = true;
    console.error("[到期提醒] 铃铛合并行没扫成，下一遍再试", e);
    if (!夜扫刚出错("到期提醒")) 记夜扫结果("到期提醒", { e }, 0); // 同上面各来源：一遍只记一条
    await 扫描没扫成告警("到期提醒", e); // 同一原因逐次拉长间隔；外层不再对这一遍调「扫成了」（见 合并败了），连败不会被清零重发
  }
  // 扫成了才挪水位：一天只写一次
  if (过九点 && !有没扫成的 && 水位 !== 今天.首日) await setSetting(到期提醒水位键, 今天.首日);
  return { 明细, 合并败了 };
}

/** 扫一遍今天到期和逾期的（平时只有昨天的，停过机从水位补起），返回各发了几条。从不抛 */
export async function 到期提醒扫一遍明细(现在: Date = new Date()): Promise<到期提醒明细> {
  if (!有规矩("通知") || !过了项目起扫时刻(现在)) { 记夜扫没跑("到期提醒"); return 空明细(); }
  try {
    if (await 视图中跳过()) { 记夜扫没跑("到期提醒"); return 空明细(); }
    const { 明细, 合并败了 } = await 扫(现在);
    if (!合并败了) 扫描扫成了("到期提醒");
    return 明细;
  } catch (e) {
    console.error("[到期提醒] 这一遍没扫成，下一遍再试", e);
    记夜扫结果("到期提醒", { e }, 0); // 这里吞了错，外层看到的是成功，自己记一条
    await 扫描没扫成告警("到期提醒", e);
    return 空明细();
  }
}

/** 同上，只回新记了几条通知 */
export async function 到期提醒扫一遍(现在: Date = new Date()): Promise<number> {
  const r = await 到期提醒扫一遍明细(现在);
  return r.到期 + r.逾期 + r.补逾期;
}

const g = globalThis as unknown as { __entDueScanAt?: number };

/** 钟每分钟来一次，这里隔 5 分钟才真扫：计划表没有按日期的索引，别每分钟全表看一遍 */
export async function 钟上到期提醒明细(现在: Date = new Date()): Promise<到期提醒明细> {
  if (!过了项目起扫时刻(现在)) { 记夜扫没跑("到期提醒"); return 空明细(); }
  const 隔了 = g.__entDueScanAt === undefined ? null : 现在.getTime() - g.__entDueScanAt;
  // F-062：09:00 前只扫项目下一步；上一遍是 09:00 前扫的、这一遍已过 09:00，不躲节流，别的几档照旧 09:00 准点发
  const 刚过九点 = 隔了 !== null && 过了提醒时刻(现在) && !过了提醒时刻(new Date(g.__entDueScanAt!));
  if (隔了 !== null && 隔了 >= 0 && 隔了 < 钟上间隔毫秒 && !刚过九点) {
    记夜扫没跑("到期提醒"); // 节流跳过不算成功：别把连败清零
    return 空明细();
  }
  const 前 = g.__entDueScanAt;
  g.__entDueScanAt = 现在.getTime();
  try {
    const r = await 到期提醒扫一遍明细(现在);
    // 这一遍没扫成（里面吞了错、已记一条）：节流时刻退回去，下一分钟就重试，不躲 5 分钟
    if (夜扫刚出错("到期提醒")) g.__entDueScanAt = 前;
    return r;
  } catch (e) {
    g.__entDueScanAt = 前;
    throw e;
  }
}

/** 同上，只回新记了几条通知 */
export async function 钟上到期提醒(现在: Date = new Date()): Promise<number> {
  const r = await 钟上到期提醒明细(现在);
  return r.到期 + r.逾期 + r.补逾期;
}

/** 测试用：忘掉上一次扫的时间，等于进程刚起来 */
export function 忘掉到期提醒节流(): void {
  g.__entDueScanAt = undefined;
}
