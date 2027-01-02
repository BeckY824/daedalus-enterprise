/**
 * 超时回收（项目停在节点上超过处理时长 → 回项目公海，前一天提醒）。从 lib/project/db.ts 原样搬来（T-1798），只搬不改行为。
 * 放在办事流程层：它把项目和企业版串起来。lib/enterprise 不能引这里，走 lib/project-core/timeout-sweep-port.ts 的登记。
 */
import { Prisma, type Project } from "@/generated/prisma";
import { prisma, defaultClient } from "@/lib/prisma";
import { 记回收 } from "@/lib/enterprise/recycle-cap";
import { 查完再写 } from "@/lib/check-then-write";
import { 字典of, 本套名 } from "@/lib/project-core/nodes";
import { type 组织规则 } from "@/lib/project-core/org-rules";
import { 验证中不能改派, 进公海清验证 } from "@/lib/project-core/lead-verify-guard";
import { 有规矩 } from "@/lib/house-rules";
import { 待审批的项目ids } from "@/lib/biz-core/release-cap-pending";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 已超时, 即将回收, 将回收提醒, 将回收提醒头, 超时理由, 系统, 超时回收在跑 } from "@/lib/project-core/timeout";
import { getSetting, setSetting } from "@/lib/settings";
import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { recordAudit } from "@/lib/audit";
import { 项目们撤培育计划 } from "@/lib/project-core/nurture-plan";
import { dayjs } from "@/lib/utils";
import { 看全部, 只读身份中 } from "@/lib/team-scope";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 单项目客户跟进公海 } from "@/lib/enterprise/pool-link";
import { 移交中的项目 } from "@/lib/biz-core/handover-db";
import { 进出公海重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 记或发, 简种 } from "@/lib/enterprise/digest-round";
import { type 成员线查 } from "@/lib/biz-core/assign-line";
import { 超时回收录音通知 } from "@/lib/enterprise/recording/rec-notice";
import { 进公海后负责人, 进公海关待办, 进公海清组员, 进公海关主题 } from "@/lib/biz-core/pool-owner";
import { 收回提醒尾 } from "@/lib/biz-core/self-reminders";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 回收通知收件人, type 回收收件人查 } from "@/lib/project/reclaim-recipients";
import { 能进公海的阶段 } from "@/lib/project-core/db";
import { 记转让 } from "@/lib/biz-core/owner-trace-write";
import { 算超时要的, 待查项目, 补回收起点留痕, 超时成员线, 项目回收日 } from "@/lib/biz-core/reclaim-day";
import { 登记超时收回 } from "@/lib/project-core/timeout-sweep-port";

/** 本机记的「今天按这份规则扫过了」：值 = 日期 + 规则，老板改了时长当天再扫一遍 */
const 超时扫过键 = "projectTimeoutSweptOn";

function 超时了(规则: 组织规则, p: 待查项目, 今: Date, 成员: 成员线查 | null): boolean {
  return 已超时(项目回收日(规则, p, 成员), 今);
}

/** 按这份规则现在超时的项目（还在线索 / 商机、没结局、不在公海、节点设了时长；企业版没设的按默认 7 天） */
async function 超时的项目(规则: 组织规则, 今: Date, 成员: 成员线查 | null, ownerId?: string): Promise<待查项目[]> {
  return (await 会收的项目(规则, 成员, ownerId, 今)).filter((p) => 超时了(规则, p, 今, 成员));
}

/** 验证中（等复核 / 等销售……）的线索不收、也不发「明天收回」、不算即将逾期（X-78 → M-线索-02，三态上线前的过渡期）。不是企业版 {} */
export function 验证中不收(): Prisma.ProjectWhereInput {
  return 有规矩("项目") ? { NOT: { entLeadVerify: { is: { pending: { not: null } } } } } : {};
}

/** 按这份规则会被收回的项目（不管哪天收） */
async function 会收的项目(规则: 组织规则, 成员: 成员线查 | null, ownerId?: string, 今: Date = new Date()): Promise<待查项目[]> {
  const 节点 = [...new Set([...Object.keys(规则.超时回收.节点天数), ...Object.keys(规则.超时回收.外贸节点天数 ?? {})])];
  const 有默认 = !!字典of(有规矩("项目")).默认超时天数;
  if (!超时回收在跑(规则) || (!节点.length && !有默认)) return [];
  const 挂 = await 待审批的项目ids(prisma); // E-615：待审批放回的线索退出超时回收
  const 们 = await 补回收起点留痕(await prisma.project.findMany({
    where: {
      ...(挂.length ? { id: { notIn: 挂 } } : {}),
      pooledAt: null, result: null, phase: { in: [...能进公海的阶段] }, ...(有默认 ? {} : { node: { in: 节点 } }), customer: { pool: { is: null } }, ...(ownerId ? { ownerId } : {}),
      ...验证中不收(),
    },
    select: 算超时要的,
  }), prisma, 今);
  // 客户在申请移交 / 转让交接里、还没确认的：名下项目不收（X-38 → P-转-05，挂到对方确认为止），也不发「明天收回」提醒
  const 中 = 有规矩("项目") && 们.length ? await 移交中的项目(们) : new Map<string, string>();
  return 们.filter((p) => !中.has(p.id) && !!项目回收日(规则, p, 成员));
}

/** E-496：钟上（tick 那一轮里）超时回收 / 回收前一天提醒：同一人这一分钟别的钟上提醒一起合成 1 条；页面打开触发的那遍没有外层一轮 = 照旧逐条 */
const 将回收种 = 简种("将回收提醒", "项目快到回收时间", "将回收", "/projects");
const 回收种 = 简种("项目回收", "项目被收回", "回收", "/projects");

/** 老板改时长前先看：按这份规则现在会有几个项目回到公海（不分谁的，全看） */
export async function 超时预览(规则: 组织规则, 今: Date = new Date()): Promise<number> {
  return 看全部(async () => (await 超时的项目(规则, 今, await 超时成员线(规则))).length);
}

/**
 * 超时回收（企业版，D-34）：线索 / 商机阶段的项目在节点上超过处理时长没人管，自动回到项目公海，
 * 负责人收到一条待办提醒；留痕和放回公海一样（pool-release），理由写明是超时。没开 / 没设时长什么都不做。
 * 项目列表、首页加载时调，一天按同一份规则最多扫一次；老板刚改了时长也直接调一次。
 * 团队模式下每台只扫自己名下的（和客户公海 自动掉公海 一个道理：别人的跟进本机可能还没拉到）。
 * 「今天扫过了」的记号只管扫过的那一片（Y18）：只扫了某人名下的，记在这个人的号上，不挡全公司扫、也不挡别人。
 * 扫、收都包在 看全部() 里：企业版网页上是谁打开页面就带着谁的范围（按组织看客户），低权限的人先触发时
 * 只查得到自己 + 下属的项目，却记成全公司扫过（质量 3700 复测）。扫多大一片只看上面的 只扫。
 * me 只用来定团队模式下扫谁名下的；留痕、操作日志一律记在「系统」名下（QA #16）
 */
/** 超时收回提醒的标题结尾。这条提醒是给原负责人的：客户跟着换人时不跟着转（carry-over-db 带走一位） */
/** 客户跟着进了客户公海时关掉的挂靠申请，事务提交后通知申请人。动态引：attach-approval 那条引用链不往本文件里拉 */
async function 进公海挂靠通知了(customerIds: string[]): Promise<void> {
  await (await import("@/lib/enterprise/attach-approval")).进公海挂靠通知(customerIds);
}


export async function 公海超时收回(me: { id: string; name: string }, 今: Date = new Date()): Promise<number> {
  return (await 公海超时收回明细(me, 今)).收回;
}

/**
 * 一遍扫下来的明细（夜扫的补跑日志用，10c）。
 * 上次扫 = 这一遍之前「扫过了」的记号里的日期；漏扫天数 = 上次扫和今天之间有几个整天没扫（服务停着）。
 * 停机漏了「回收前一天」提醒（11-10 新口径）：到了回收日、但这一轮的提醒没发过的项目，这一遍不收，先补发那条提醒（说明服务停过、提醒晚了、明天收），
 * 宽限一天，下一遍（次日）照常收。只宽限一次：认「这一轮提醒发过没有」= 负责人名下这位客户、这个项目这个节点开头的提醒，日期不早于回收日前一天
 * （正常那条是回收日前一天发的，补发那条是补发当天）；补发当天再扫不重发也不收，次日认得到那条就收。宽限这天记了跟进，回收日往后推，自然不收。
 * 补提醒 = 这一遍补发了几条。没停过（漏扫天数 = 0）的照旧：到了回收日就收
 */
export type 超时收回明细 = { 收回: number; 将回收提醒: number; 上次扫: string | null; 漏扫天数: number; 补提醒: number };
const 没扫 = (): 超时收回明细 => ({ 收回: 0, 将回收提醒: 0, 上次扫: null, 漏扫天数: 0, 补提醒: 0 });
/** 停机漏了「回收前一天」提醒、补发的那条提醒标题后面接的说明 */
export const 补提醒说明 = "（服务停过，这条提醒晚了，宽限一天）";

export async function 公海超时收回明细(me: { id: string; name: string }, 今: Date = new Date()): Promise<超时收回明细> {
  // 总管理员切换视图（只读预览，M-权限-08）期间、管理员（admin，只读）打开页面时不扫：渲染时顺手写库会被拒
  if (有规矩("项目") && ((await 视图中跳过()) || (await 只读身份中(defaultClient)))) { 记夜扫没跑("超时回收"); return 没扫(); }
  return 看全部(() => 按规则收回(me, 今));
}

async function 按规则收回(me: { id: string; name: string }, 今: Date): Promise<超时收回明细> {
  const 规则 = await 生效组织规则();
  // 客户三态开着时不再按项目超时回收（三态落地计划 P4：钟挂在客户身上，唯一的自动动作是待回收期满进客户公海，见 enterprise/tri-state-db.ts）
  if (!超时回收在跑(规则)) { 记夜扫没跑("超时回收"); return 没扫(); }
  const 键 = 超时扫过键;
  const 今天 = dayjs(今).format("YYYY-MM-DD");
  const 记号 = `${今天} ${JSON.stringify(规则.超时回收)}`;
  const 旧记号 = await getSetting<string>(键);
  if (旧记号 === 记号) return 没扫();
  const 上次扫 = typeof 旧记号 === "string" && /^\d{4}-\d{2}-\d{2} /.test(旧记号) ? 旧记号.slice(0, 10) : null;
  const 漏扫天数 = 上次扫 ? Math.max(0, dayjs(今天).diff(dayjs(上次扫), "day") - 1) : 0;
  let 补提醒 = 0;

  const 成员 = await 超时成员线(规则);
  // 候选只取一遍，收回和「明天收」提醒共用（原来各取一遍，正式库快照上整遍 1.4 秒里一半是第二遍）：
  // 这一遍收走的、宽限一天的都是已超时的，提醒那边本来就跳过；提醒建之前在事务里按现在的库再算一次回收日
  const 候选 = await 会收的项目(规则, 成员, undefined, 今);
  const 们 = 候选.filter((p) => 超时了(规则, p, 今, 成员));
  const 查收件人 = 回收通知收件人();
  const 收了: string[] = [];
  const 客户也进了 = new Set<string>();
  for (const p of 们) {
    // 这一轮「回收前一天」提醒发过没有（收回、勾掉时标题会接一句，所以按开头找）：正常那条 dueOn = 回收日前一天，补发那条 dueOn = 补发当天
    const 节点名 = 本套名(p.node, 字典of(有规矩("项目")));
    const 回收日 = 项目回收日(规则, p, 成员);
    const 提醒过 = 回收日
      ? await prisma.task.findFirst({
          where: { ownerId: p.ownerId, customerId: p.customerId, title: { startsWith: 将回收提醒头(p.name, 节点名) }, dueOn: { gte: dayjs(回收日).subtract(1, "day").format("YYYY-MM-DD") } },
          orderBy: { dueOn: "desc" },
          select: { dueOn: true, title: true },
        })
      : null;
    // 今天补发过（停机补发的那条）：宽限到明天，同一天再扫（老板改了时长等）不收、不重发
    if (提醒过 && 提醒过.dueOn === 今天 && 提醒过.title.includes(补提醒说明)) continue;
    // 停过机、这一轮的提醒没发出去：先补发，宽限一天
    if (!提醒过 && 漏扫天数 > 0) {
      const 明天 = dayjs(今天).add(1, "day").format("YYYY-MM-DD");
      const title = `${将回收提醒(p.name, 节点名, 明天)}${补提醒说明}`;
      // 查和建放进同一笔写事务：页面打开也会触发这一遍，几个进程同时扫时只建一条（审核 11-18 通知 P2-5）
      const 建了 = await 查完再写(async (tx) => {
        if (await tx.task.findFirst({ where: { ownerId: p.ownerId, title, dueOn: 今天 }, select: { id: true } })) return false;
        await tx.task.create({ data: { title, dueAt: 今, dueOn: 今天, dueHasTime: false, customerId: p.customerId, ownerId: p.ownerId } });
        return true;
      });
      if (!建了) continue;
      const 发给 = await 查收件人(p.ownerId);
      await 记或发(发给.人们, 将回收种, p.name, { kind: "将回收", title, body: 发给.说明, link: `/projects/${p.id}`, key: `due-soon:${p.id}:${今天}` });
      补提醒++;
      continue;
    }
    // 逐个一笔事务：查出来到写下去之间有人刚推了节点、领了、记了沟通，就不收
    const 收 = await 查完再写(async (tx) => {
      const 现0 = await tx.project.findUnique({ where: { id: p.id }, select: 算超时要的 });
      const 现 = 现0 && (await 补回收起点留痕([现0], tx, 今))[0];
      if (!现 || 现.ownerId !== p.ownerId || !超时了(规则, 现, 今, 成员)) return false;
      if (有规矩("项目") && (await 移交中的项目([p], tx)).size) return false;
      if (await 验证中不能改派(tx, p.id)) return false; // 查完到写之间刚提交了验证（X-78）
      await tx.project.update({ where: { id: p.id }, data: { ...换负责人(进公海后负责人(p.ownerId)), pooledAt: 今, nextStepAt: null, nextStepText: null } });
      await 进公海清组员(tx, [p.id], 系统.id);
      await 进公海清验证(tx, [p.id], 系统.id);
      await 进公海关主题(tx, [p.id], 系统.id, 今);
      await 项目们撤培育计划(tx, 系统, [p.id]);
      // 是系统收的，不记在谁碰巧打开了页面的名下（QA #16）
      await 记转让(tx, p, 系统.id, p.ownerId, null, "pool-release", 超时理由, 今);
      if (await 单项目客户跟进公海(tx, p, null, 今)) 客户也进了.add(p.customerId);
      // 先关他手上这个项目的待办，再给他发收回提醒（提醒留着不关）
      await 进公海关待办(tx, p, p.ownerId, 今);
      // 同 放回公海：超时回到公海的不再算在推，客户状态重算
      await 进出公海重算(tx, [p.customerId]);
      await tx.task.create({
        data: {
          title: `项目「${p.name}」在「${本套名(p.node, 字典of(有规矩("项目")))}」超过处理时长没跟进，${收回提醒尾}`,
          dueAt: 今, dueOn: dayjs(今).format("YYYY-MM-DD"), dueHasTime: false,
          customerId: p.customerId, ownerId: p.ownerId,
        },
      });
      return true;
    });
    if (收) 收了.push(p.id);
    if (收) await 记回收(p.ownerId, "超时", `node:${p.id}:${今.getTime()}`, 今); // E-926
    if (收) {
      const 发给 = await 查收件人(p.ownerId); await 超时回收录音通知(p, 客户也进了.has(p.customerId), 今);
      await 记或发(发给.人们, 回收种, p.name, { kind: "回收", title: `项目「${p.name}」在「${本套名(p.node, 字典of(有规矩("项目")))}」超过处理时长没跟进，${收回提醒尾}`, body: 发给.说明, link: "/projects", key: `recall:${p.id}:${今天}` });
    }
  }
  if (客户也进了.size) await 进公海挂靠通知了([...客户也进了]);
  if (收了.length) {
    忘掉企业版范围(); // 超时回到公海的也算他退的（pool-release 留痕），回避名单变了
    await recordAudit({
      user: 系统, action: "pool", entity: "Project", targets: { ids: 收了, 含所属客户: true },
      summary: `${收了.length} 个项目超过进程处理时长没跟进，自动回到线索公海`,
      detail: { ids: 收了, 节点天数: 规则.超时回收.节点天数, 外贸节点天数: 规则.超时回收.外贸节点天数 ?? {} },
    });
  }
  const 将回收提醒数 = await 提醒明天收(规则, 今, 成员, 查收件人, 候选);
  await setSetting(键, 记号);
  return { 收回: 收了.length, 将回收提醒: 将回收提醒数, 上次扫, 漏扫天数, 补提醒 };
}

/**
 * 回收前一天（10-27）：明天就要收回的项目，给负责人一条待办提醒（和收回那条同一个地方：首页待办、提醒），铃铛同时告诉他的直属上级。
 * 跟着超时扫走（夜里 00:05 或白天第一次打开页面），同一天同一个项目只提醒一次：老板当天改了时长再扫也不重复
 */
async function 提醒明天收(规则: 组织规则, 今: Date, 成员: 成员线查 | null, 查收件人: 回收收件人查, 候选: readonly 待查项目[]): Promise<number> {
  const 今天 = dayjs(今).format("YYYY-MM-DD");
  let 发了 = 0;
  for (const p of 候选) {
    const 日 = 项目回收日(规则, p, 成员);
    if (!日 || 已超时(日, 今) || !即将回收(日, 今)) continue;
    const title = 将回收提醒(p.name, 本套名(p.node, 字典of(有规矩("项目"))), 日);
    // 查和建在同一笔写事务里（审核 11-18 通知 P2-5）：「今天扫过」的记号整遍扫完才写，首页、项目列表、公海页在几个进程里同时触发时，
    // 原来先查再建会各建一条
    const 建了 = await 查完再写(async (tx) => {
      // 候选是这一遍开头取的：中间被收走、领走、换了人、记了沟通（回收日变了）的不提醒
      const 现0 = await tx.project.findUnique({ where: { id: p.id }, select: 算超时要的 });
      const 现 = 现0 && (await 补回收起点留痕([现0], tx, 今))[0];
      if (!现 || 现.pooledAt || 现.result || 现.ownerId !== p.ownerId || 项目回收日(规则, 现, 成员) !== 日) return false;
      if (await tx.task.findFirst({ where: { ownerId: p.ownerId, title, dueOn: 今天 }, select: { id: true } })) return false;
      await tx.task.create({ data: { title, dueAt: 今, dueOn: 今天, dueHasTime: false, customerId: p.customerId, ownerId: p.ownerId } });
      return true;
    });
    if (!建了) continue;
    const 发给 = await 查收件人(p.ownerId);
    await 记或发(发给.人们, 将回收种, p.name, { kind: "将回收", title, body: 发给.说明, link: `/projects/${p.id}`, key: `due-soon:${p.id}:${今天}` });
    发了++;
  }
  return 发了;
}

// 加载即登记（instrumentation-node.ts 开机就加载本文件）
登记超时收回(公海超时收回);
