/**
 * 企业版「指定回复时间」到点提醒（11-17，两字段方案 PR2）：客户要求的联系时间快到了，提醒这条项目当时的负责人。
 *
 * 待客户方确认：问题 1（提醒做到哪档）。现在按建议答案 B 做：只提醒、不标超时、不通知上级——
 *   - 开始前 回复提前分钟 分钟（只填结束 = 结束前），站内铃铛 + 飞书（notify 顺带推，只到已绑飞书的账号）+ 首页待办「待回复客户 N」
 *   - 过了截止不另外处理（超时标签、次日通知上级是可选加项 C，没做）
 * 选 A（不提醒）把 回复提醒开 改成 false；选 C 在这里加一段「过截止没记沟通」，口径都集中在这个文件。
 *
 * 规则：
 *   - 提醒时刻 = (开始 ?? 结束) - 30 分钟；截止 = 结束；只填开始的，截止 = 开始那天（北京）过完
 *   - 提醒谁：这条项目「到点时」的负责人；还在待分配（定时分配没到点 / 没分出去）= 能分配的人（市场管理、销售管理、总管理员），
 *     提醒里写明还在待分配。停用的人不收
 *   - 已回复 = 提醒时刻以后这条项目上记了一条有内容的沟通（空的、占位式的不算，M-公海-42 同一个判定 有内容的沟通）：首页待办那一行消失。
 *     同号再次录入的系统留痕（挂项目时节点写 同号节点，same-number-collab.ts，导入撞号 同号只记备注 同样）不算：那是别人又录了这个号、客户又来问了，
 *     不是负责人回了客户；算了的话客户越催，待回复、超时提醒和超时自动转反而全停
 *   - 到截止首页待办那一行消失；进公海、进回收站、有结局的不提醒、不进待办；被领走 / 分走后新负责人照常收（时间过了的不补）
 *   - 改了时间重新算：去重键带提醒时刻，换了时刻是新的一条
 *
 * 挂在夜扫那个每分钟的钟上（lib/project/nightly.ts，多进程只一个进程跑）。停机补跑按状态判：开机那遍把「提醒时刻已过、截止没到」的照常提醒，
 * 过了截止的不补；一条只发一次靠 EntNotice 的 (userId, dedupeKey) 唯一键。不碰到期提醒的水位。任何一步出错只记日志，从不往外抛
 */
import { 待审批的项目ids } from "@/lib/biz-core/release-cap-pending";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 在一轮里, 列项, type 汇总种 } from "./digest-round";
import { 待分配链接 } from "@/lib/biz-core/await-assign-core";
import { 带放弃链接 } from "./notice-sources";
import { 读组织 } from "@/lib/biz-core/org";
import { 有规矩 } from "@/lib/house-rules";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 能分配的人们 } from "./await-assign";
import { 有内容的沟通, type 判定词表, type 沟通附件 } from "@/lib/biz-core/tri-state-quota";
import { 同号节点 } from "./same-number-collab";
import { 同号标题 } from "@/lib/project-core/same-number-mark";
import { 读沟通附件们 } from "./tri-state-db"; import { 读占位词 } from "@/lib/biz-core/judge-words"; import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 没联系上的沟通 } from "./no-reach";
export { 读沟通附件们 };
import { 扫描没扫成告警, 扫描扫成了 } from "@/lib/upstream-alert";
import { 北京墙钟转时刻, 时刻转北京墙钟, 指定回复文字, 短时刻, 截止钟点话 } from "@/lib/project-core/time-fields";
import { 空值符 } from "@/lib/empty-value";
import { 我超时未跟进的, 超时自动转开着, 首条步分钟, 起链截止们 } from "./reply-overdue";
import { 记夜扫结果, 记夜扫没跑 } from "@/lib/telemetry/job-error";

/** 待客户方确认：问题 1。true = 到点提醒（建议答案 B）；客户选 A（只存不提醒）改 false */
export const 回复提醒开 = true;
/** 待客户方确认：问题 1。开始前多少分钟提醒 */
export const 回复提前分钟 = 30;
/** 停机补跑最多往回看几天的开始时刻（只填开始、截止 = 那天过完，往回一天就够；留余量给很长的时间段） */
const 往回看天 = 7;

type 两格 = { replyStartAt: Date | null; replyEndAt: Date | null };

/** 提醒时刻：(开始 ?? 结束) 前 回复提前分钟 分钟；都没填 = null */
export function 回复提醒时刻(p: 两格): Date | null {
  const 先 = p.replyStartAt ?? p.replyEndAt;
  return 先 ? new Date(先.getTime() - 回复提前分钟 * 60_000) : null;
}

/** 截止：结束；只填开始 = 开始那天（北京）过完（次日 00:00）；都没填 = null */
export function 回复截止(p: 两格): Date | null {
  if (p.replyEndAt) return p.replyEndAt;
  if (!p.replyStartAt) return null;
  const 日 = 时刻转北京墙钟(p.replyStartAt)!.slice(0, 10);
  return new Date(北京墙钟转时刻(`${日} 00:00`)!.getTime() + 86_400_000);
}

/** 现在该不该提醒 / 算待回复：提醒时刻到了、截止没到 */
export function 在提醒窗口(p: 两格, 现在: Date): boolean {
  const 提 = 回复提醒时刻(p), 止 = 回复截止(p);
  return !!提 && !!止 && 提.getTime() <= 现在.getTime() && 现在.getTime() < 止.getTime();
}

/** 去重键：项目 + 提醒时刻（改了时间是新的一条） */
export const 回复提醒键 = (projectId: string, 提: Date) => `reply-due:${projectId}:${提.toISOString()}`;

const 项目列 = { id: true, name: true, ownerId: true, awaitAssignAt: true, replyStartAt: true, replyEndAt: true } as const;
type 行 = { id: string; name: string; ownerId: string; awaitAssignAt: Date | null; replyStartAt: Date | null; replyEndAt: Date | null };

/** 在提醒窗口里的项目（进行中、不在公海、客户不在公海、没删；软删由 prisma 限定层滤掉）。ownerId 传了 = 只看这个人负责的、不在待分配的 */
async function 窗口里的(现在: Date, ownerId?: string): Promise<行[]> {
  const 晚 = new Date(现在.getTime() + 回复提前分钟 * 60_000);
  const 早 = new Date(现在.getTime() - 往回看天 * 86_400_000);
  const 挂 = await 待审批的项目ids(prisma, ownerId); // E-615：待审批放回的线索退出指定回复提醒
  const 们 = await prisma.project.findMany({
    where: {
      result: null, pooledAt: null, customer: { pool: null },
      ...(挂.length ? { id: { notIn: 挂 } } : {}),
      ...(ownerId ? { ownerId, awaitAssignAt: null } : {}),
      OR: [{ replyStartAt: { gte: 早, lte: 晚 } }, { replyStartAt: null, replyEndAt: { gte: 现在, lte: 晚 } }],
    },
    select: 项目列,
  });
  return 们.filter((p) => 在提醒窗口(p, 现在));
}

/** 跟进任务、跟进提醒不是沟通（超时转的有效沟通不认它们） */
export const 不是沟通的类型: readonly string[] = ["TASK", "REMIND"];

/**
 * 超时未跟进自动转认的有效沟通（11-20 用户定，reply-overdue.ts 按时、按分配、之前跟过三处同一套，只此一份）：
 * 不是跟进任务 / 跟进提醒（TASK / REMIND）、不是同号再次录入的系统留痕（标题以 同号标题 开头，或挂项目的节点是 同号节点）、
 * 有内容（空的、占位式的不算，有内容的沟通）。记录人是不是负责人本人由调用方再判。
 * 节点 = 这条沟通挂在项目上的节点（没挂项目 = null）
 */
export function 是有效沟通(
  f: { type: string; title: string | null; content: string | null; dup?: unknown; createdAt?: Date; 附件?: 沟通附件 }, 节点: string | null | undefined, 占位词: 判定词表,
): boolean {
  return !不是沟通的类型.includes(f.type) && !(f.title ?? "").startsWith(同号标题) && 节点 !== 同号节点 && 有内容的沟通(f.content, { 占位词, 重复上一条: !!f.dup, 写入: f.createdAt, 附件: f.附件 });
}

/**
 * 这几条里哪些已经回复了：提醒时刻以后记的、挂在这条项目上、有内容的沟通（谁记的都算）。
 * 同号再次录入的系统留痕（节点 = 同号节点）不算回复，见文件头。
 * 项目 = 这一条说的是哪个项目（不传 = id 就是项目 id）：同一项目要按几个起点分别问时传；单条的 只认负责人 盖过第二个参数（消息现况一次问完）
 * 只认负责人 = 超时未跟进自动转 reply-overdue.ts 按时那一支用（11-20 用户定）：只算记录人是这条项目现负责人（传进来的 ownerId）的，
 * 且按 是有效沟通 判（跟进任务 / 提醒、同号标题也不算，和按分配、之前跟过同一套）；
 * 本文件自己的提醒、首页待办不传，照旧谁记的都算、只排同号节点和建档首条（withProjectCreate，客户口径：建档首条无论字数一律不算已跟进）
 */
export async function 已回复的(们: readonly (两格 & { id: string; ownerId?: string; 项目?: string; 只认负责人?: boolean; /** 按有效沟通判，但谁记的都算 */ 谁记都算?: boolean })[], 只认负责人 = false): Promise<Set<string>> {
  if (!们.length) return new Set();
  const 最早 = new Date(Math.min(...们.map((p) => 回复提醒时刻(p)!.getTime())));
  const [挂的, 词] = await Promise.all([
    分段查([...new Set(们.map((p) => p.项目 ?? p.id))], (段) => prisma.followUpProject.findMany({
      where: { projectId: { in: 段 }, followUp: { createdAt: { gte: 最早 }, deletedAt: null } },
      select: { projectId: true, node: true, withProjectCreate: true, followUp: { select: { id: true, type: true, title: true, content: true, createdAt: true, ownerId: true, dup: { select: { followUpId: true } } } } },
    })),
    读占位词(),
  ]);
  const [附件们, 没通] = await Promise.all([读沟通附件们(挂的.map((f) => f.followUp.id), 词), 没联系上的沟通(挂的.map((f) => f.followUp.id))]);
  // node 的否定放内存滤：大 IN 带否定 Prisma 6 拆不开、报 P2029
  return new Set(们.filter((p) => {
    const 提 = 回复提醒时刻(p)!.getTime();
    const 严 = p.只认负责人 ?? 只认负责人;
    return 挂的.some((f) => f.projectId === (p.项目 ?? p.id) && f.node !== 同号节点 && f.followUp.createdAt.getTime() >= 提
      && (严
        ? (p.谁记都算 || (!!p.ownerId && f.followUp.ownerId === p.ownerId)) && !没通.has(f.followUp.id) && 是有效沟通({ ...f.followUp, 附件: 附件们.get(f.followUp.id) }, f.node, 词)
        : 有内容的沟通(f.followUp.content, { 占位词: 词, 重复上一条: !!f.followUp.dup, 写入: f.followUp.createdAt, 附件: 附件们.get(f.followUp.id) })));
  }).map((p) => p.id));
}

/** E-496：同一人同一轮多个项目到指定回复时间 → 飞书 1 条（站内逐条照旧）；待分配的（发给能分配的人）另成一段 */
const 回复汇总种: 汇总种 = {
  种: "指定回复", 类名: "快到指定回复时间", kind: "指定回复",
  文: (条们) => ({ 标题: `${条们.length} 个项目到指定回复时间`, 正文: ["这几个项目快到指定回复时间了，联系后在项目上记一条沟通：", ...列项(条们), "站内通知里逐条可豁免。"].join("\n"), 链接: "/dashboard" }),
};
const 待分配汇总种: 汇总种 = {
  种: "待分配回复", 类名: "待分配快到回复时间", kind: "指定回复",
  文: (条们) => ({ 标题: `${条们.length} 条新线索待分配、快到指定回复时间`, 正文: ["这几条新线索还在待分配，指定回复时间快到了：先分给负责人，或者先联系一次：", ...列项(条们)].join("\n"), 链接: 待分配链接 }),
};

/** 扫一遍，回新记了几条通知。从不抛 */
export async function 指定回复提醒扫一遍(现在: Date = new Date()): Promise<number> {
  if (!有规矩("跟进") || !回复提醒开) { 记夜扫没跑("指定回复提醒"); return 0; }
  try {
    if (await 视图中跳过()) { 记夜扫没跑("指定回复提醒"); return 0; }
    const 发了 = await 在一轮里((轮) => 看全部(async () => {
      const 们 = await 窗口里的(现在);
      if (!们.length) return 0;
      const 回了 = await 已回复的(们);
      const 要发 = 们.filter((p) => !回了.has(p.id));
      if (!要发.length) return 0;
      const 待分配 = 要发.some((p) => p.awaitAssignAt);
      const 分配人 = 待分配 ? 能分配的人们(await 读组织()) : [];
      const 条们 = 要发.map((p) => ({ p, 人们: p.awaitAssignAt ? 分配人 : [p.ownerId], key: 回复提醒键(p.id, 回复提醒时刻(p)!) }));
      const 涉及 = [...new Set(条们.flatMap((t) => t.人们))];
      const [在职们, 记过们] = await Promise.all([
        分段查(涉及, (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } })),
        分段查(条们.map((t) => t.key), (段) => prisma.entNotice.findMany({ where: { dedupeKey: { in: 段 } }, select: { userId: true, dedupeKey: true } })),
      ]);
      const 在职 = new Set(在职们.map((u) => u.id));
      const 记过 = new Set(记过们.map((r) => `${r.userId}\n${r.dedupeKey}`));
      let 数 = 0;
      for (const { p, 人们, key } of 条们) {
        const 发给 = 人们.filter((u) => 在职.has(u) && !记过.has(`${u}\n${key}`));
        if (!发给.length) continue;
        const 时 = 指定回复文字(p.replyStartAt, p.replyEndAt, 现在);
        数 += await 轮.记(发给, p.awaitAssignAt ? 待分配汇总种 : 回复汇总种, p.name, {
          kind: "指定回复",
          title: `指定回复时间 ${时}：${p.name}`,
          body: p.awaitAssignAt ? `这条新线索还在待分配，指定回复时间 ${时}：先分给负责人，或者先联系一次` : `指定回复时间快到了（${时}），联系后在项目上记一条沟通`,
          // 发给负责人、发这一刻他能放弃（11-21，指定回复提醒 = 线索的再次提醒）：带 ?giveup=1，飞书、铃铛多一个「放弃（豁免）」。
          // 待分配的发给能分配的人（不是负责人），不带
          link: p.awaitAssignAt ? `/projects/${encodeURIComponent(p.id)}` : await 带放弃链接(p.ownerId, p.id, `/projects/${encodeURIComponent(p.id)}`, 现在),
          key,
        });
      }
      return 数;
    }));
    扫描扫成了("指定回复提醒");
    return 发了;
  } catch (e) {
    console.error("[指定回复提醒] 这一遍没扫成，下一遍再试", e);
    记夜扫结果("指定回复提醒", { e }, 0); // 这里吞了错，外层看到的是成功，自己记一条
    await 扫描没扫成告警("指定回复提醒", e);
    return 0;
  }
}

/** 钟上调的（每分钟一遍）：同上 */
export const 钟上指定回复提醒 = 指定回复提醒扫一遍;

/**
 * 首页待办「待回复客户 N」：我负责的（不在待分配）、在提醒窗口里、还没回复的；最早截止的那条给链接。一条都没有 = null。
 * 超时 = 其中已经发过超时提醒、还没记沟通的（超时未跟进自动转 reply-overdue.ts，过了截止也留在这里，直到记了沟通或被转走）；
 * 有超时的先链到超时那条。没填指定回复时间、按分配时刻起算的超时（11-20）：时 = 这一位的计时起点（分配 / 接手那刻），分配话 = 「分配后 1 小时未跟进」，首页那行不写「指定回复」
 */
/**
 * 最早.时 = 服务端按北京墙钟写好的短串（旧写法）；始 / 终 = 同一段时间的 ISO 瞬间（设计语言 H-A 11-21：首页拿它走 smartTime，
 * 短串没年份、跨年会认错，不从短串认回）。按分配的：始 = 计时起点（分配 / 接手那刻），终 = null
 */
/** 最早.项目去：项目页会跳去的最终地址（首页服务端按 lib/project/customer-detail-direct.ts 算好，跳转优化 PR-A）；没给 = /projects/<id> */
export type 待回复客户数 = { 条数: number; 超时?: number; 最早: { projectId: string; name: string; 时: string; 始?: string | null; 终?: string | null; 超时?: true; 分配话?: string; 起算字?: string; 截止话?: string; 截止于?: string; 项目去?: string } | null };
/** 起链前的自建 / 自领线索（还没到 30 分钟提醒、链没起）往回看几天：自领的以领取那刻改的 updatedAt 为准 */
const 起链前往回看天 = 8;
/** 一次最多看几条起链前的线索（最近动过的） */
const 起链前最多条 = 50;

/** 我手上「还在首条 30 分钟内、链没起」的自建 / 自领线索：id → 截止（转走时刻，和建档提示、超时提醒同一个函数）。E-597：从建档起就上首页，不等到超时 */
/** 第一步：只取候选行（和 我超时未跟进的 并发发；「超时自动转」关着连这次查询也不发）；超时的排除放事后 起链前算 */
async function 起链前候选(userId: string, 现在: Date): Promise<{ id: string; name: string }[]> {
  if (!(await 超时自动转开着())) return [];
  const 挂 = await 待审批的项目ids(prisma, userId); // E-615：待审批放回的线索退出起链前提示
  return prisma.project.findMany({
    where: {
      ownerId: userId, phase: "线索", ...(挂.length ? { id: { notIn: 挂 } } : {}), result: null, pooledAt: null, awaitAssignAt: null, customer: { pool: null },
      // 填了指定回复时间的走上面的指定回复窗口 / 1 小时那条链，不在这里（起链前只管没填的自建 / 自领）
      replyStartAt: null, replyEndAt: null,
      updatedAt: { gte: new Date(现在.getTime() - 起链前往回看天 * 86_400_000) },
    },
    select: { id: true, name: true }, orderBy: { updatedAt: "desc" }, take: 起链前最多条,
  });
}

/** 第二步：排掉已超时的，再算各自截止（起链截止们 内部也认「超时自动转」开关） */
async function 起链前算(们: readonly { id: string; name: string }[], 现在: Date, 排除: ReadonlySet<string>): Promise<{ id: string; name: string; /** null = 停表中 */ 止: Date | null }[]> {
  const 候 = 们.filter((p) => !排除.has(p.id));
  if (!候.length) return [];
  const 停着 = new Set<string>();
  const 止们 = await 起链截止们(候.map((p) => p.id), 现在, 停着);
  return 候.flatMap((p): { id: string; name: string; 止: Date | null }[] => { if (停着.has(p.id)) return [{ id: p.id, name: p.name, 止: null }]; const 止 = 止们.get(p.id); return 止 && 止.getTime() > 现在.getTime() ? [{ id: p.id, name: p.name, 止 }] : []; });
}

export async function 待回复客户of(userId: string, 现在: Date = new Date()): Promise<待回复客户数 | null> {
  if (!有规矩("跟进") || !回复提醒开) return null;
  try {
    const 起前候选 = 起链前候选(userId, 现在).catch((e) => { console.error("[指定回复提醒] 起链前的线索没取到", e); return [] as { id: string; name: string }[]; });
    const [们, 超时们, 候们] = await Promise.all([窗口里的(现在, userId), 我超时未跟进的(userId), 起前候选]);
    const 超时ids = new Set(超时们.map((p) => p.id));
    const 起前 = await 起链前算(候们, 现在, 超时ids).catch((e) => { console.error("[指定回复提醒] 起链前的线索没取到", e); return []; });
    if (!们.length && !超时们.length && !起前.length) return null;
    const 回了 = await 已回复的(们);
    const 起前ids = new Set(起前.map((x) => x.id));
    const 剩 = 们.filter((p) => !回了.has(p.id) && !超时ids.has(p.id) && !起前ids.has(p.id)).sort((a, b) => 回复截止(a)!.getTime() - 回复截止(b)!.getTime());
    if (!剩.length && !超时们.length && !起前.length) return null;
    const 时of = (p: 两格) => 指定回复文字(p.replyStartAt, p.replyEndAt, 现在);
    const 瞬间 = (d: Date | null | undefined) => d?.toISOString() ?? null;
    const 段of = (p: 两格) => ({ 时: 时of(p), 始: 瞬间(p.replyStartAt), 终: 瞬间(p.replyEndAt) });
    const 超 = 超时们[0];
    // 截止话（文字）+ 截止于（ISO，首页按它每分钟算「还有 N 小时 M 分」）：只给会转走且还没到点的
    const 截止of = (x: { 转走于: Date | null; 停表中?: true }) => (x.停表中 ? { 截止话: "停表中，暂不计时" } : x.转走于 && x.转走于.getTime() > 现在.getTime() ? { 截止话: `请在 ${截止钟点话(x.转走于, 现在)} 前记录一条有效沟通`, 截止于: x.转走于.toISOString() } : {});
    const 起前早 = [...起前].sort((a, b) => (a.止?.getTime() ?? Infinity) - (b.止?.getTime() ?? Infinity) || 0)[0];
    // 起链前那条（刚建档 / 刚领取，30 分钟还没过）：分配于 = 起算那一刻不知道，写「待首步跟进」；始 = null，首页只显示剩余时间
    const 起前最早 = 起前早 && { projectId: 起前早.id, name: 起前早.name, 时: 空值符, 始: null, 终: null, 分配话: "待首步跟进", ...(起前早.止 ? { 截止话: `请在 ${截止钟点话(起前早.止, 现在)} 前记录一条有效沟通`, 截止于: 起前早.止.toISOString() } : { 截止话: "停表中，暂不计时" }) };
    const 最早 = 超
      ? 超.按分配
        ? { projectId: 超.id, name: 超.name, 时: 短时刻(超.分配于, 现在) || 空值符, 始: 瞬间(超.分配于), 终: null, 超时: true as const, 分配话: `拿到线索后 ${首条步分钟} 分钟未跟进`, ...截止of(超) }
        : { projectId: 超.id, name: 超.name, ...段of(超), 超时: true as const, ...截止of(超) }
      : 剩[0] && (!起前早?.止 || 回复截止(剩[0])!.getTime() <= 起前早.止.getTime())
        ? { projectId: 剩[0].id, name: 剩[0].name, ...段of(剩[0]) }
        : 起前最早!;
    return { 条数: 剩.length + 超时们.length + 起前.length, ...(超时们.length ? { 超时: 超时们.length } : {}), 最早 };
  } catch (e) {
    console.error("[指定回复提醒] 首页待办没取到", e);
    return null;
  }
}
