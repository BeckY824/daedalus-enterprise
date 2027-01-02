/**
 * 企业版站内通知（2026-11-01，表 EntNotice / migrations/109）。
 *
 * notify(userIds, {kind, title, body, link, key})：给这几位各记一条，然后在后台试着推飞书（feishu-push.ts）。
 * - 只在企业版写；别的版本直接返回
 * - 同一人同一 key 只记一行：重复调用（双击、重试、两处都触发）不会重复提醒，也不会重复推；走 upsert，不靠撞唯一约束（不刷 prisma:error）
 *   key 不传时按内容 + 当前这一分钟算，挡住同一刻的重复调用；按事件区分的调用方自己传 key
 * - 写库、推送出任何错都只记日志，从不往外抛：通知不能挡住分配、验证这些主流程
 * - 标题、正文里像手机号 / 电话的数字串写库前一律打码（notice-mask.ts，P-转-12「提醒里不带手机号」，站内和飞书同一份）；
 *   这是兜底，客户名就是号码的也靠它。各处通知自己的文案照样不放号码，别只靠这一层
 */
import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 推通知们 } from "@/packs/push";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 市场进不了详情的 } from "@/lib/biz-core/market-detail-db";
import { 分段查 } from "@/lib/sql-chunk";
import type { 类别条件 } from "./notice-category";
import { 点评进展静音种类, 静音键, 静音项目of } from "@/lib/biz-core/review-progress-notice";
import { 通知兜底链接 } from "./offboard-notice-link";
import { 关着办不了, 办不了条件, 数得进红数 } from "./finance-off";
import { 登记发通知 } from "@/lib/biz-core/notice-open-enroll";

export type 通知 = {
  /** 来源：自动分配 / 分配 / 验证 / 邀请 / 卡点 / 交接 / 满额 / 待分配 / 回收 / 将回收 / 跟进到期 / 跟进逾期 */
  kind: string;
  title: string;
  body?: string;
  /** 站内相对路径，如 /projects/xxx */
  link?: string | null;
  /** 去重键：同一人同一 key 只记一次 */
  key?: string;
  /** 只记站内、不推飞书（三态「让同事结束项目」：飞书只推三级提醒链上的人，M-公海-33） */
  不推飞书?: boolean;
  /** 免打扰夜里的通知（T-1795）：站内当场有，飞书先不推，等 早上补推() 推一次。建行就记「没推 + 夜里先不推话」，不会停在「待推」被记成推送失败 */
  早上再推?: boolean;
  /**
   * 只当「已提醒过」的记号行记（T-0667）：建时即已读、createdAt 记这个时刻，铃铛列表 / 未读数 / 最新时间都不算它（键以 到期记号键前缀 开头）。
   * 飞书照常按这一行推（单条原文或合进汇总）；站内铃铛看的是 due-notice 按人按天合成的那 1 行
   */
  记号时刻?: Date;
  /** 传一个空数组进来：这次新记的那几行 id 追加进去（重复的不算）。调用方自己要合成飞书消息（E-489 超时提醒）时用 */
  新记ids?: string[];
};

/** 到期 / 逾期提醒的记号行键前缀（T-0667）：铃铛读写一律排除这一类（记号建时已读，未读数本来不算它） */
export const 到期记号键前缀 = "dueitem:";
/** 合并铃铛行的条目一条不剩时，系统把 readAt 写成这个时刻（人点已读写的是当时，不会撞上）：同一天又有内容时认得出，重标未读（T-1296） */
export const 清空已读时刻 = new Date(0);

/** 早上再推 的行 feishuError 写这句；早上补推() 只认它，别处「只发站内」的行不会被带着推 */
const 夜里先不推话 = "夜里免打扰，早上再推";

const 在推 = new Set<Promise<void>>();

/** 自己合成飞书消息的调用方（超时提醒汇总，E-489）把那次推送也挂在后台：不挡调用方往下走，测试的 等通知推完 一并等它。p 从不 reject */
export function 挂后台推(p: Promise<void>): void {
  const q: Promise<void> = p.catch(() => {}).finally(() => 在推.delete(q));
  在推.add(q);
}

/** 测试用：等后台的飞书推送都跑完 */
export async function 等通知推完(): Promise<void> {
  while (在推.size) await Promise.all([...在推]);
}

function 默认键(n: 通知): string {
  const 分钟 = Math.floor(Date.now() / 60_000);
  return `auto:${createHash("sha1").update(`${n.kind}\n${n.title}\n${n.body ?? ""}\n${n.link ?? ""}`).digest("hex").slice(0, 16)}:${分钟}`;
}

const 是重复 = (e: unknown) => (e as { code?: string })?.code === "P2002";

/** 记下通知，返回新记的条数（重复的不算）。从不抛 */
export async function notify(userIds: readonly (string | null | undefined)[], n: 通知): Promise<number> {
  if (!有规矩("通知")) return 0;
  const 们 = [...new Set(userIds.filter((u): u is string => typeof u === "string" && u !== ""))];
  if (!们.length || !n.title.trim()) return 0;
  const key = n.key ?? 默认键(n);
  const title = 通知文字打码(n.title).slice(0, 200);
  const body = 通知文字打码(n.body ?? "").slice(0, 2000);
  const 新的: string[] = [];
  for (const userId of 们) {
    try {
      // 不用 create 撞唯一约束来去重（11-26）：撞上时 Prisma 自己先打一条 prisma:error 再抛 P2002，
      // 「快轮到」每次分配都按同一轮的键再试一遍、同一分钟重复交也一样，服务日志、CI 日志里刷满这句（其实已被吞掉、不影响保存）。
      // upsert + update 空：Prisma 在 SQLite 上是 BEGIN IMMEDIATE 里先查再写，同一人同一键已有就原样返回那一行、不报错；
      // 先定好新行的 id，回来的是它才算新记的（是旧行的 id = 这条早就发过）
      const id = randomUUID();
      const r = await prisma.entNotice.upsert({
        where: { userId_dedupeKey: { userId, dedupeKey: key } },
        // 只记站内、后面也不合成再推的（没传 新记ids）：建行就记「没推」，不然停在「待推」过一会儿被记成推送失败（T-1246）
        create: { id, userId, kind: n.kind, title, body, link: n.link ?? null, dedupeKey: key, ...(n.早上再推 ? { feishuStatus: "没推", feishuError: 夜里先不推话 } : n.不推飞书 && !n.新记ids ? { feishuStatus: "没推", feishuError: "只发站内" } : {}), ...(n.记号时刻 ? { readAt: n.记号时刻, createdAt: n.记号时刻 } : {}) },
        update: {},
        select: { id: true },
      });
      if (r.id === id) {
        新的.push(r.id);
        n.新记ids?.push(r.id);
      }
    } catch (e) {
      if (!是重复(e)) console.warn("[通知] 没记上：", e instanceof Error ? e.message : e);
    }
  }
  if (新的.length && !n.不推飞书 && !n.早上再推) {
    const p: Promise<void> = 推通知们(新的).finally(() => 在推.delete(p));
    在推.add(p);
  }
  return 新的.length;
}

/**
 * 把夜里先没推的那些（早上再推）推到飞书，每条只推一次；夜里不要调。从不抛。
 * 逐条带条件改回「待推」，改到的才推：两个进程同时跑，一条只有一边抢得到。
 * 要等推完再返回：这些行建了好几个小时，停在「待推」会被 收拾卡住的推送 当成卡住、记成失败
 */
export async function 早上补推(): Promise<void> {
  try {
    const 等着 = { feishuStatus: "没推", feishuError: 夜里先不推话 };
    const 抢到: string[] = [];
    for (const { id } of await prisma.entNotice.findMany({ where: 等着, select: { id: true }, orderBy: { createdAt: "asc" } })) {
      if ((await prisma.entNotice.updateMany({ where: { id, ...等着 }, data: { feishuStatus: "待推", feishuError: null } })).count === 1) 抢到.push(id);
    }
    if (抢到.length) await 推通知们(抢到);
  } catch (e) {
    console.warn("[通知] 夜里留下的飞书没补推成：", e instanceof Error ? e.message : e);
  }
}

/* ───────────────────────── 铃铛读写（按人） ───────────────────────── */

export type 通知行 = {
  id: string; kind: string; title: string; body: string; link: string | null; read: boolean; createdAt: string;
  /** 这条带「放弃（豁免）」、且此刻我还能放弃那条线索（notice-actions.ts 读我的通知 现判，11-21）：那条项目 id；铃铛原地弹放弃框 */
  放弃项目?: string;
  /** 本月豁免次数（给框里那句用），和 放弃项目 一起给 */
  豁免次?: import("./lead-giveup-core").豁免次;
  /** 这条是「点评后项目有进展」提醒（F-072）：那个项目的 id；铃铛里多一颗「不再提醒这个项目」 */
  静音项目?: string;
  /** 这位已对这个项目点过「不再提醒」且之后没再点评（静音记号不比这条旧）：刷新 / 重开铃铛后按钮仍显示「已设置」（T-0353） */
  已静音?: true;
  /** 这条是「申请恢复」、我是接收人、客户此刻还是无效且申请还在等（notice-actions.ts 现判，E-599 二）：那位客户 id；铃铛里多一颗「驳回」 */
  驳回客户?: string;
  /** 那件事现在办没办（notice-live.ts 读我的通知 现判）：要办 / 已办（带一句话）/ 只看 */
  现况?: import("./notice-live").消息现况;
};

/** 消息页翻页 / 筛选：之后 = 上一页最后一条的 id（游标，新来的通知不会让下一页重复）；上限 = 一次最多几条 */
export type 通知筛 = { 类别?: ReturnType<typeof 类别条件>; 只未读?: boolean; 之后?: string; 上限?: number };

/** 铃铛、消息页的列表和各类未读数同一份条件。静音记号（点评进展静音，F-072）、到期记号行不算通知 */
const 通知条件 = (userId: string) => ({ userId, kind: { not: 点评进展静音种类 }, NOT: { dedupeKey: { startsWith: 到期记号键前缀 } } });

export async function 我的通知(userId: string, 条数 = 30, 筛: 通知筛 = {}): Promise<通知行[]> {
  // 游标只认自己的通知
  const 游标 = 筛.之后 ? await prisma.entNotice.findFirst({ where: { id: 筛.之后, userId }, select: { id: true, createdAt: true } }) : null;
  const 行们 = await prisma.entNotice.findMany({
    where: {
      ...通知条件(userId),
      AND: [...(筛.类别 ? [筛.类别] : []), ...(筛.只未读 ? [数得进红数()] : []), ...(游标 ? [{ OR: [{ createdAt: { lt: 游标.createdAt } }, { createdAt: 游标.createdAt, id: { lt: 游标.id } }] }] : [])],
      ...(筛.只未读 ? { readAt: null } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(Math.max(1, 条数), 筛.上限 ?? 100),
    select: { id: true, kind: true, title: true, body: true, link: true, dedupeKey: true, readAt: true, createdAt: true },
  });
  // 市场角色：链到「已分给圈外的人」的项目详情的，改链项目列表（那一行在列表里看进度，详情页本来也挡，11-04 P-看-06）
  // 带 ?giveup=1 的（分到我的线索、超时提醒，11-21）同样认：挡了就改链项目列表，参数一起丢
  // E-945 二：没链接的老「已停用同事名下」通知兜底去离职交接看板（B42 的带上去重键里的停用同事 id）
  const 项目id = (link: string | null) => /^\/projects\/([^/?#]+)(?:\?[^#]*)?(?:#.*)?$/.exec(link ?? "")?.[1];
  const ids = 行们.map((r) => 项目id(r.link)).filter((x): x is string => !!x).map((x) => decodeURIComponent(x));
  const 挡 = ids.length ? await 市场进不了详情的(userId, ids) : new Set<string>();
  const 链 = (link: string | null) => {
    const id = 项目id(link);
    return id && 挡.has(decodeURIComponent(id)) ? "/projects" : link;
  };
  // 静音状态要读回来：记号行不进铃铛列表，按键单独查一次（T-0353：原来只在点的那一刻本地记，刷新就丢）
  const 静项们 = [...new Set(行们.map((r) => 静音项目of(r.kind, r.dedupeKey)).filter((x): x is string => !!x))];
  const 静记号 = 静项们.length
    ? new Map((await 分段查(静项们.map(静音键), (段) => prisma.entNotice.findMany({ where: { userId, dedupeKey: { in: 段 } }, select: { dedupeKey: true, createdAt: true } }))).map((m) => [m.dedupeKey, m.createdAt]))
    : new Map<string, Date>();
  return 行们.map((r) => {
    const 静 = 静音项目of(r.kind, r.dedupeKey);
    const 记 = 静 ? 静记号.get(静音键(静)) : undefined;
    return { id: r.id, kind: r.kind, title: r.title, body: r.body, link: 链(通知兜底链接(r)), read: r.readAt !== null || 关着办不了(r), createdAt: r.createdAt.toISOString(), ...(静 ? { 静音项目: 静, ...(记 && 记 >= r.createdAt ? { 已静音: true as const } : {}) } : {}) };
  });
}

/** 消息页分类栏的数：按 kind 一次分组查出来 */
export async function 通知种类数(userId: string): Promise<{ kind: string; 总: number; 未读: number }[]> {
  const 组 = await prisma.entNotice.groupBy({ by: ["kind"], where: 通知条件(userId), _count: { _all: true, readAt: true } });
  const 关 = 办不了条件();
  const 扣 = new Map(关 ? (await prisma.entNotice.groupBy({ by: ["kind"], where: { ...通知条件(userId), readAt: null, AND: [关] }, _count: { _all: true } })).map((g) => [g.kind, g._count._all]) : []);
  return 组.map((g) => ({ kind: g.kind, 总: g._count._all, 未读: g._count._all - g._count.readAt - (扣.get(g.kind) ?? 0) }));
}

/** 铃铛最新一条通知的时间（毫秒；没有 = 0）。记号行、静音记号都不算 */
export async function 铃铛最新时间(userId: string): Promise<number> {
  const r = await prisma.entNotice.aggregate({ where: { userId, kind: { not: 点评进展静音种类 }, NOT: { dedupeKey: { startsWith: 到期记号键前缀 } } }, _max: { createdAt: true } });
  return r._max.createdAt?.getTime() ?? 0;
}

export async function 未读通知数(userId: string): Promise<number> {
  return prisma.entNotice.count({ where: { userId, readAt: null, ...数得进红数() } });
}

/** 现况补标用：带上读列表时的 createdAt，判完到写之间合并行又并进新的一条（顶新、重标未读）就不盖 */
export async function 补标已读(userId: string, 行们: readonly { id: string; createdAt: string }[]): Promise<number> {
  if (!行们.length) return 0;
  return (await prisma.entNotice.updateMany({ where: { OR: 行们.map((r) => ({ id: r.id, createdAt: new Date(r.createdAt) })), userId, readAt: null }, data: { readAt: new Date() } })).count;
}

/** 知晓关抽屉用：标题、正文、createdAt 都还是看过的那份才标。合并行是同一个编号就地改的，有的不动 createdAt */
export async function 按原样标已读(userId: string, 行们: readonly { id: string; createdAt: string; title: string; body: string }[]): Promise<number> {
  if (!行们.length) return 0;
  return (await prisma.entNotice.updateMany({ where: { OR: 行们.map((r) => ({ id: r.id, createdAt: new Date(r.createdAt), title: r.title, body: r.body })), userId, readAt: null }, data: { readAt: new Date() } })).count;
}

/** 只能标自己的 */
export async function 标通知已读(userId: string, id: string): Promise<void> {
  await prisma.entNotice.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
}

export async function 全部通知已读(userId: string): Promise<number> {
  const r = await prisma.entNotice.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
  return r.count;
}

登记发通知(notify);
