/**
 * 企业版教练主题 · 读写库（11-17，销售教练角色 PR2）。判定全在 coach-topic.ts，这里只负责「读出来 → 判 → 写 → 留痕 → 通知」。
 *
 * - 写只走 主题写()（lib/team-scope.ts）：只读角色（销售教练）的写在 team-scope 统一拦，唯独包在 主题写 里、判定过的这两张表放行；
 *   直接拿 prisma 写这两张表照样被拦（测试钉着）。切换视图期间照样拦（视图拦 在前）。
 * - 填写人 = 当前登录的人（Q5），动作不收 authorId。
 * - 不碰沟通记录、三态、冷项目、额度、下一步计划、节点（Q1 选 B）。
 * - 读：两张表不在 scope-policy.ts 的范围父表里，限定层管不到；每个读入口先判「能看项目」（coach-topic.ts 能看主题 第一句），再按 Q6。
 * - 通知：notice-sources.ts 主题通知（站内铃铛 + 飞书只推已绑定的、只推标题），不带手机号、不带正文。
 * - 主题不进导出、全局搜索；AI 只有网页 X³ 的 list_coach_topics 能读（T-0888），范围和这里同一套。
 */
import { 能用教练 } from "./can-coach";
import { 别线公海项目只给名 } from "@/lib/enterprise/pool-line-view";
import { 统计起算条件 } from "@/lib/enterprise/stats-start";
import { 包库带原始, 包库不限范围 } from "@/lib/pack-db";
import { 读人员, 读项目 as 读项目表 } from "@/lib/pack-read";
import { 主题写 } from "@/lib/team-scope";
import { recordAudit } from "@/lib/audit";
import { 有规矩 } from "@/lib/house-rules";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 公海名打码, 公海文字打码 } from "@/lib/enterprise/phone-mask";
import { 读组织, type 组织 } from "@/lib/enterprise/org";
import { 分段查 } from "@/lib/sql-chunk";
import { 角色名, type 业务角色 } from "@/lib/role-policy";
import {
  发起身份of, 能发主题, 不能发主题话, 能看主题, 能回主题, 能关主题, 能删主题, 冻结了, 回复后状态, 主题输入问题, 回复输入问题,
  发起通知谁, 回复通知谁, 关闭通知谁, 主题标题上限, 主题内容上限, 不能点评回复话, 回复上限, 断句, type 主题项目, type 发起身份, type 主题状态,
} from "@/packs/coach/lib/coach-topic";
import { 能看项目, 权限项目选, type 谁 } from "@/lib/enterprise/permissions";
import { 读离职交接自, 读离职交接批 } from "@/lib/enterprise/offboard-trace";
import { 打码还原, 还原超长话, 有对不上的码, 内容变了话, 版本变了, 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 录音点评开着, 录音可用, 我的录音草稿, 没开放话, type 录音给界面 } from "@/lib/enterprise/recording/rec-db";
import { 删主题的录音文件 } from "@/lib/enterprise/recording/rec-read";
import { 能听原声, 给人看的文字 } from "@/lib/enterprise/recording/rec";
import { 夹页, 复盘列表每页, type 主题范围, type 主题状态筛, type 复盘主题 } from "@/lib/project-core/topic-list";
import { 主题办结 } from "@/packs/coach/lib/coach-topic-settle";

const prisma = 包库带原始("教练");
const defaultClient = 包库不限范围("教练");

type 结果<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** 判主题要的项目字段（不过限定、不滤回收站：冻结要看 deletedAt） */
const 项目选 = { id: true, name: true, node: true, ...权限项目选, customer: { select: { pool: { select: { customerId: true } } } } } as const;
type 项目行 = {
  id: string; name: string; ownerId: string; creatorId: string | null; pooledAt: Date | null; bizLine: string | null; deletedAt: Date | null; result: string | null; node: string; members: { userId: string }[];
  phase: string; awaitAssignAt: Date | null; scheduledAssignAt: Date | null;
  customer?: { pool: { customerId: string } | null } | null;
};
/** 主题、回复、转写里写的号码：客户在公海就打码（没领取的谁看都一样，含教练本人、系统管理员）；只有项目在公海不打 */
const 码of = (p: { customer?: { pool?: object | null } | null }) => <T extends string | null>(s: T): T => 公海文字打码(s, !!p.customer?.pool);
/**
 * 改过的一句给界面：打码要看前文（「加微信：」在上一行，单拿这一句认不出账号），所以带着这句之前的原文打。
 * 原句取打码后整段里的第几句，和界面画的正文对得上
 */
function 改句打码(码: ReturnType<typeof 码of>, body: string, e: { sentence: number; original: string; revised: string }) {
  const 起 = 断句(body)[e.sentence]?.起;
  const 前 = body.slice(0, 起 ?? 0);
  const 前码 = 码(前);
  const 合 = 码(前 + e.revised);
  // 前文打出来的样子被后面的字带变了、切不开：宁可整句不给看
  return { 原句: 断句(码(body))[e.sentence]?.字 ?? 码(e.original), 改后: 合.startsWith(前码) ? 合.slice(前码.length) : "****" };
}
const 项目名出口 = (p: 项目行) => 公海名打码(p.name, !!p.pooledAt || !!p.customer?.pool);
const 判项目 = (p: 项目行): 主题项目 & { id: string } => ({ ...p, 已加入: p.members.map((m) => m.userId) });

async function 读项目(projectId: string): Promise<项目行 | null> {
  if (typeof projectId !== "string" || !projectId) return null;
  return 读项目表("教练", "不限范围").project.findUnique({ where: { id: projectId }, select: 项目选 }) as Promise<项目行 | null>;
}

export type 主题人 = { id: string; name: string; 身份: string };
export type 主题回复给界面 = { id: string; name: string; body: string; createdAt: string; 是负责人: boolean;
  /** 认可（T-0664）：谁、何时；id = 认可人 */
  认可: { id: string; name: string; at: string }[]; 我认可了: boolean; 能点评: boolean;
  /** 改一句：每一句一条、取最新一版；句 = 第几句（断句的下标） */
  改句: { 句: number; 原句: string; 改后: string; name: string; at: string }[];
};
export type 主题给界面 = {
  id: string; node: string; title: string; body: string; status: 主题状态; createdAt: string; closedAt: string | null;
  /** 关的人；已关闭又是 null = 项目进公海时系统自动关的 */
  作者: 主题人; 关的人: string | null; 回复们: 主题回复给界面[]; 能回: boolean; 能关: boolean; 能删: boolean;
  /**
   * 录音点评发出的（PR5，EntCoachRecording.topicId 指回这条；开关关着不给，页面和原来一样）：时长、能不能听原声（发起人、项目负责人）、
   * 转写全文（能看这条主题的都给；销售教练看到的号码打码，正文同样）、音频过了保留期删掉没有
   */
  录音?: { id: string; 时长毫秒: number | null; 能听: boolean; 转写: string | null; 音频没了: boolean };
};
export type 项目主题们 = {
  们: 主题给界面[];
  /** 能不能发：项目没冻结、我有发起身份 */
  能发: boolean;
  /** 发起时锁定的填写人（Q5）、身份 */
  填写人: 主题人 | null;
  /** 会通知谁（Q11）：项目负责人 */
  负责人: { id: string; name: string } | null;
  项目名: string;
  当前节点: string;
  待回复数: number;
  /** 公海、回收站：只读 */
  冻结: boolean;
  /** 当前登录的人（切换视图时没有）：这台设备上没传上去的录音按账号认，项目进了公海也要认得出（T-0871） */
  我?: string;
  /**
   * 录音点评（11-22 PR2，lib/enterprise/recording/rec-db.ts）：开关开着、我能发时才有——「传录音文件」入口和我自己没传完 / 待提交的录音草稿。
   * 开关关着 = 没有这一格，页面和原来一样。
   * 可录（PR4）= 录音可用（开关 + 密钥 + ffmpeg 自检）：false 时不出「传录音文件」、待提交卡「提交整理」灰着，已有的草稿照样显示
   */
  录音?: { 草稿们: 录音给界面[]; 可录: boolean; /** 录音点评开关被关：只留草稿的「保存 / 删掉」，不能新录（12-08 F-071） */ 已暂停?: boolean };
};

/** 人的叫法：主业务角色（教练写「销售教练」，兼了总管理的写总管理）。署名不直接用它，见 署名身份 */
const 角色叫法 = (org: 组织, id: string): string => {
  const r = org.成员.get(id)?.bizRole as 业务角色 | null | undefined;
  return r ? 角色名[r] : "—";
};

const 发起身份们: ReadonlySet<string> = new Set<发起身份>(["销售教练", "系统管理员", "条线总管理", "实线上级", "虚线上级"]);

/**
 * 主题署名的身份（11-23 用户：写点评框、发出后的沟通卡、复盘列表三处都按发起身份）：
 * 存了发起身份（authorRole，迁移 167 起发起时写）→ 用存的；老主题没存 → 按现在的组织照 发起身份of 推断（填写人现在还能对这个项目发主题时的身份）；
 * 推不出（人停用了、项目转给了他本人、关系变了）→ 退回主业务角色
 */
export function 署名身份(t: { authorId: string; authorRole?: string | null }, 作者账号: string | null | undefined, 判: 主题项目, org: 组织 | null): string {
  if (t.authorRole && 发起身份们.has(t.authorRole)) return t.authorRole;
  if (!org) return "—";
  return 发起身份of({ id: t.authorId, role: 作者账号 ?? null }, 判, org) ?? 角色叫法(org, t.authorId);
}

type 主题库行 = { id: string; projectId: string; node: string; title: string; body: string; authorId: string; authorRole: string | null; status: string; closedById: string | null; closedAt: Date | null; deletedAt: Date | null; createdAt: Date; replies: { id: string; userId: string; body: string; createdAt: Date; nods: { userId: string; at: Date }[]; edits: { userId: string; sentence: number; original: string; revised: string; at: Date }[] }[] };

/** 回复连它的认可、改句一起读，都按时间升序 */
const 回复带 = { orderBy: { createdAt: "asc" }, include: { nods: { orderBy: { at: "asc" } }, edits: { orderBy: { at: "asc" } } } } as const;

/** 库里的行 → 界面（只给看得到的；先过滤再调） */
async function 给界面(me: 谁, 行们: 主题库行[], p: 项目行, 判: 主题项目, org: 组织 | null): Promise<{ 们: 主题给界面[]; 叫: (id: string | null | undefined) => string }> {
  const 人id = new Set<string>([p.ownerId, me.id]);
  for (const t of 行们) {
    人id.add(t.authorId);
    if (t.closedById) 人id.add(t.closedById);
    for (const r of t.replies) for (const x of [r, ...r.nods, ...r.edits]) 人id.add(x.userId);
  }
  const 账号们 = await 读人员("教练", "不限范围").user.findMany({ where: { id: { in: [...人id].filter(Boolean) } }, select: { id: true, name: true, role: true } });
  const 名 = new Map(账号们.map((u) => [u.id, u.name]));
  const 账号 = new Map(账号们.map((u) => [u.id, u.role]));
  const 叫 = (id: string | null | undefined) => (id ? 名.get(id) ?? "已不在的成员" : "—");
  const 能删 = 能删主题(me, org), 码 = 码of(p);
  // 只有负责人的「能关」要看发起人还看不看得到项目（T-1609）
  const 作者看得到 = me.id === p.ownerId ? new Set(await 过能看项目的收件人(行们.map((t) => t.authorId), p, org)) : null;
  // 录音点评发出的主题：录音行的 topicId 指回来（开关关着不查，页面和原来一样）
  const 录音们 = 行们.length && (await 录音点评开着())
    ? new Map((await defaultClient.entCoachRecording.findMany({
        where: { topicId: { in: 行们.map((t) => t.id) }, status: "已发出" },
        select: { id: true, topicId: true, authorId: true, status: true, projectId: true, durationMs: true, transcript: true, deletedAt: true, audioPurgedAt: true },
      })).map((r) => [r.topicId!, r]))
    : new Map();
  const 们: 主题给界面[] = 行们.map((t) => {
    const 录 = 录音们.get(t.id);
    return {
    // 录音点评发出的主题：标题、正文都按看的人打码（销售教练看到号码打码，PR5 审查：标题也要）
    id: t.id, node: t.node, title: 码(录 ? 给人看的文字(t.title, me, org, 判) ?? "" : t.title), body: 码(录 ? 给人看的文字(t.body, me, org, 判) ?? "" : t.body), status: t.status as 主题状态,
    createdAt: t.createdAt.toISOString(), closedAt: t.closedAt?.toISOString() ?? null,
    作者: { id: t.authorId, name: 叫(t.authorId), 身份: 署名身份(t, 账号.get(t.authorId), 判, org) },
    关的人: t.closedById ? 叫(t.closedById) : null,
    回复们: t.replies.map((r) => ({ id: r.id, name: 叫(r.userId), body: 码(r.body), createdAt: r.createdAt.toISOString(), 是负责人: r.userId === p.ownerId,
      认可: r.nods.map((n) => ({ id: n.userId, name: 叫(n.userId), at: n.at.toISOString() })),
      我认可了: r.nods.some((n) => n.userId === me.id),
      能点评: !不能点评回复话(me, t, 判, org, r.userId),
      // edits 按时间升序：同一句后面的盖前面的；最新一版改回了原文的不带（按没打码的字比：两个号码打码后可能一样）
      改句: [...new Map(r.edits.map((e) => [e.sentence, e])).values()]
        .filter((e) => e.revised !== e.original)
        .map((e) => ({ 句: e.sentence, ...改句打码(码, r.body, e), name: 叫(e.userId), at: e.at.toISOString() })),
    })),
    能回: 能回主题(me, t, 判, org), 能关: 能关主题(me, t, 判, org, !!作者看得到 && !作者看得到.has(t.authorId)), 能删,
    ...(录 ? { 录音: { id: 录.id, 时长毫秒: 录.durationMs, 能听: 能听原声(me, 录, 判, org), 转写: 码(给人看的文字(录.transcript, me, org, 判)), 音频没了: !!录.audioPurgedAt } } : {}),
    };
  });
  return { 们, 叫 };
}

/**
 * 项目详情沟通卡里的主题（看得到的才给）。不是企业版、项目不在了、看不到这个项目 = null。
 * 没关的（待回复、已回复）排前面钉在沟通卡顶上，不混进沟通记录的分页
 */
export async function 读项目主题(me: 谁, projectId: string): Promise<项目主题们 | null> {
  if (!有规矩("教练")) return null;
  const p = await 读项目(projectId);
  if (!p) return null;
  const org = await 读组织();
  const 判 = { ...判项目(p), 离职交接自: await 读离职交接自(org, me.id, p) }; // 停用下级建的、离职交接走了的：旧上级不再看（T-0643）
  if (!能看项目(me, 判, org)) return null;
  const 行们 = await defaultClient.entCoachTopic.findMany({
    where: { projectId: p.id, deletedAt: null },
    orderBy: { createdAt: "desc" },
    include: { replies: 回复带 },
  });
  const 看得到 = 行们.filter((t) => 能看主题(me, t, 判, org));
  const 身份 = 发起身份of(me, 判, org);
  const 认我 = (await 正在切换视图()) ? {} : { 我: me.id };
  if (!看得到.length && !能发主题(me, 判, org)) {
    // 什么都没有、也发不了：不给这一块（组员、市场成员、没身份的人）
    return { 们: [], 能发: false, 填写人: null, 负责人: null, 项目名: 项目名出口(p), 当前节点: p.node, 待回复数: 0, 冻结: 冻结了(判), ...认我 };
  }
  const { 们, 叫 } = await 给界面(me, 看得到, p, 判, org);
  // 没关的排前面（待回复最前），同一档新的在前
  const 档 = (x: 主题状态) => (x === "待回复" ? 0 : x === "已回复" ? 1 : 2);
  们.sort((a, b) => 档(a.status) - 档(b.status) || b.createdAt.localeCompare(a.createdAt));
  return {
    们,
    能发: 能发主题(me, 判, org),
    填写人: 身份 ? { id: me.id, name: 叫(me.id), 身份 } : null,
    负责人: p.ownerId && !p.pooledAt ? { id: p.ownerId, name: 叫(p.ownerId) } : null,
    项目名: 项目名出口(p),
    当前节点: p.node,
    待回复数: 们.filter((t) => t.status === "待回复").length,
    冻结: 冻结了(判),
    ...认我,
    ...(await (async () => {
      if (!能发主题(me, 判, org)) return {};
      if ((await 录音点评开着()) && (await 能用教练(me.id))) return { 录音: { 草稿们: await 我的录音草稿(me, p.id), 可录: await 录音可用() } };
      const 留着 = await 我的录音草稿(me, p.id);
      return 留着.length ? { 录音: { 草稿们: 留着, 可录: false, 已暂停: true } } : {};
    })()),
  };
}

/** 按编号取一条（通知跳转、回复后刷新用）：看不到项目、看不到这条、删了的 = null */
export async function 读一条主题(me: 谁, topicId: string): Promise<主题给界面 | null> {
  if (!有规矩("教练") || typeof topicId !== "string" || !topicId) return null;
  const t = await defaultClient.entCoachTopic.findUnique({ where: { id: topicId }, include: { replies: 回复带 } });
  if (!t || t.deletedAt) return null;
  const p = await 读项目(t.projectId);
  if (!p) return null;
  const org = await 读组织();
  const 判 = { ...判项目(p), 离职交接自: await 读离职交接自(org, me.id, p) };
  if (!能看主题(me, t, 判, org)) return null;
  return (await 给界面(me, [t], p, 判, org)).们[0] ?? null;
}

/** 读主题 + 它的项目（主题删了、项目真删了 = null） */
async function 读主题(topicId: string) {
  if (typeof topicId !== "string" || !topicId) return null;
  const t = await defaultClient.entCoachTopic.findUnique({ where: { id: topicId } });
  if (!t) return null;
  const p = await 读项目(t.projectId);
  return p ? { t, p } : null;
}

/**
 * 提醒只发给「现在还能看这个项目」的人（E-1220 第三部分：项目移出教练范围后不再提醒，免得点进去打不开）：
 * 收件人逐个按他自己的身份过 能看项目（同详情页口径）；账号不在 / 停用的不发
 */
export async function 过能看项目的收件人(收件人: readonly string[], p: Parameters<typeof 判项目>[0], org: 组织 | null): Promise<string[]> {
  const ids = [...new Set(收件人.filter(Boolean))];
  if (!ids.length) return [];
  const 们 = await 分段查(ids, (段) => 读人员("教练", "不限范围").user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true, role: true } }));
  const 判 = 判项目(p);
  // 停用下级建的项目离职交接走后，旧上级不再收（T-0643）：逐个带转让痕判；在途（已发出的通知）不追删，交接和发通知同时发生以先提交的为准
  const 出: string[] = [];
  for (const u of 们) if (能看项目(u, { ...判, 离职交接自: await 读离职交接自(org, u.id, p) }, org)) 出.push(u.id);
  return 出;
}

const 主题没了 = { ok: false as const, error: "这个主题已经不在了，刷新看看" };
type 人 = { id: string; name: string; role: string };

/**
 * 发起主题（Q1–Q5、Q7）：填写人 = me（不收别的人）；节点 = 项目这会儿的节点；状态 = 待回复。
 * 不写沟通记录、不碰三态 / 冷项目 / 额度 / 下一步计划
 */
export async function 发主题(me: 人, projectId: string, 输入: { title?: unknown; body?: unknown }): Promise<结果<{ id: string }>> {
  return 发起(me, projectId, 输入, null);
}

const 录音变了 = "这条录音刚变了（可能在别的窗口发出或删掉了），刷新看看";

/**
 * 发起 = 写一条主题（+ 录音点评：同一个事务里把录音改成已发出、记上主题编号；录音不是待确认 / 整理失败了就整个不写）。
 * 权限、输入、留痕、通知同一套（P-教练-21：负责人收到的仍是主题通知，标题 + 去哪看，不带录音、转写）
 */
async function 发起(me: 人, projectId: string, 输入: { title?: unknown; body?: unknown }, 录音id: string | null, 录音版本?: Date): Promise<结果<{ id: string }>> {
  if (!有规矩("教练")) return { ok: false, error: "教练主题只在企业版里有" };
  const p = await 读项目(projectId);
  if (!p) return { ok: false, error: "项目不在了，刷新看看" };
  const org = await 读组织();
  const 判 = 判项目(p);
  const 不能 = 不能发主题话(me, 判, org);
  if (不能) return { ok: false, error: 不能 };
  const 问题 = 主题输入问题(输入);
  if (问题) return { ok: false, error: 问题 };
  const 身份 = 发起身份of(me, 判, org) as 发起身份;
  const title = String(输入.title).trim();
  const body = String(输入.body).trim();
  let t: { id: string };
  try {
    t = await 主题写(() => prisma.$transaction(async (tx) => {
      const 新 = await tx.entCoachTopic.create({ data: { projectId: p.id, node: p.node, title, body, authorId: me.id, authorRole: 身份 }, select: { id: true } });
      if (录音id) {
        const 改 = await tx.entCoachRecording.updateMany({
          // 录音版本（#428 审查）：只在库里还是还原时读到的那一版才发，不然整个事务回滚（主题不建）
          where: { id: 录音id, authorId: me.id, projectId: p.id, purpose: "点评", status: { in: ["待确认", "整理失败"] }, deletedAt: null, ...(录音版本 ? { updatedAt: 录音版本 } : {}) },
          data: { status: "已发出", topicId: 新.id, draftTitle: title, draftBody: body, error: null },
        });
        if (改.count !== 1) throw new Error(录音变了);
      }
      return 新;
    }));
  } catch (e) {
    if (e instanceof Error && e.message === 录音变了) return { ok: false, error: 录音变了 };
    throw e;
  }
  // 留痕里的主题名过打码（跟进 11-22：录音点评的主题常带客户号码，库里存原文；留痕只给管理员看也不放原号码）
  await recordAudit({ user: me, action: "create", entity: "EntCoachTopic", entityId: t.id, summary: `${身份}发起主题「${通知文字打码(title)}」（项目「${p.name}」${录音id ? "，录音点评" : ""}）` });
  const { 主题通知 } = await import("@/lib/enterprise/notice-sources");
  await 主题通知(me, "发起", { id: t.id, title, projectId: p.id, 项目名: p.name }, await 过能看项目的收件人(发起通知谁(me.id, p), p, org));
  return { ok: true, id: t.id };
}

/**
 * 发出录音点评（POST /api/coach-rec/:id/send，PR5）：只有录的人；待确认、整理失败（自己写主题要点也能发）的才能发。
 * 走发主题同一套（权限按现在、P-教练-11/12/13；输入同写点评的上限）；前端不能指定别人的录音（只认录的人自己的这一条）
 */
export async function 发录音点评(me: 人, 录音id: unknown, 输入: { title?: unknown; body?: unknown; 版本?: unknown }): Promise<结果<{ id: string }> | { ok: false; error: string; 状态: number }> {
  if (!(await 录音点评开着())) return { ok: false, error: 没开放话, 状态: 404 };
  if (typeof 录音id !== "string" || !/^[\w-]{1,64}$/.test(录音id)) return { ok: false, error: "找不到这条录音", 状态: 404 };
  const r = await defaultClient.entCoachRecording.findUnique({ where: { id: 录音id }, select: { id: true, authorId: true, projectId: true, status: true, deletedAt: true, purpose: true } });
  if (!r || r.authorId !== me.id || r.purpose !== "点评" || r.deletedAt) return { ok: false, error: "找不到这条录音", 状态: 404 };
  if (r.status === "已发出") return { ok: false, error: "这条录音点评已经发出了", 状态: 409 };
  if (r.status !== "待确认" && r.status !== "整理失败") return { ok: false, error: "这条录音还没整理好", 状态: 409 };
  // 销售教练提交的是打过码的字：没改动的打码段按原文换回原号码再存（PR5 审查：库里存原文，负责人看到原号码）
  const 原 = await defaultClient.entCoachRecording.findUnique({ where: { id: r.id }, select: { draftTitle: true, draftBody: true, transcript: true, updatedAt: true } });
  const 原文们 = [原?.draftTitle, 原?.draftBody, 原?.transcript];
  const 还原 = (x: unknown) => (typeof x === "string" ? 打码还原(x, 原文们) : x);
  // 还原和拒发不看身份：确认框打开到发出之间身份可能变，打码字不能原样落库（E-821）
  const 改后 = { title: 还原(输入.title), body: 还原(输入.body) };
  // 确认框开着时这条在别处重新整理过、原号码没了：打码段换不回去，拒发（3703 实操跟进）
  if ((!原 || 版本变了(输入.版本, 原.updatedAt)) && (有对不上的码(改后.title, 原文们) || 有对不上的码(改后.body, 原文们))) return { ok: false, error: 内容变了话, 状态: 412 };
  // 还原后变长超了上限（带分隔的号码）：给清楚的话，不回笼统的「最多 N 字」（PR5 审查）
  const 超 = 还原超长话(输入.title, 改后.title, 主题标题上限, "主题") ?? 还原超长话(输入.body, 改后.body, 主题内容上限, "要点");
  if (超) return { ok: false, error: 超, 状态: 400 };
  // 带了版本的：按还原时读到的那一版写（读完到写之间别处又整理了 → 回 412，和上面同一句，#428 审查）
  const 带版本 = typeof 输入.版本 === "string" && !!原;
  const x = await 发起(me, r.projectId, 改后, r.id, 带版本 ? 原!.updatedAt : undefined);
  if (x.ok) return x;
  if (带版本 && x.error === 录音变了) {
    const 现 = await defaultClient.entCoachRecording.findUnique({ where: { id: r.id }, select: { status: true, deletedAt: true } });
    if (现 && !现.deletedAt && (现.status === "待确认" || 现.status === "整理失败")) return { ok: false, error: 内容变了话, 状态: 412 };
  }
  return { ...x, 状态: x.error === 录音变了 ? 409 : /最多|要写/.test(x.error) ? 400 : /不在了/.test(x.error) ? 404 : 403 };
}

/** 回复、关闭、删除共用：开没开、主题还在不在 */
async function 要办的主题(topicId: string) {
  if (!有规矩("教练")) return { ok: false as const, error: "教练主题只在企业版里有" };
  const x = await 读主题(topicId);
  return !x || x.t.deletedAt ? 主题没了 : { ok: true as const, ...x };
}

/** 回复（Q7）：负责人回 → 已回复；发起人追问 → 待回复；第三方回不改状态（回复后状态）。关了、冻结了的不能回 */
export async function 回复主题(me: 人, topicId: string, body: unknown): Promise<结果<{ status: 主题状态; 提示?: string }>> {
  const x = await 要办的主题(topicId);
  if (!x.ok) return x;
  const org = await 读组织();
  const 判 = 判项目(x.p);
  if (!能回主题(me, x.t, 判, org)) {
    return { ok: false, error: x.t.status === "已关闭" ? "这个主题已经关闭了" : 冻结了(判) ? "项目在公海或回收站里，主题只能看" : "你不能回复这个主题" };
  }
  const 问题 = 回复输入问题(body);
  if (问题) return { ok: false, error: 问题 };
  const 文 = String(body).trim();
  const status = 回复后状态(me.id, x.t, x.p);
  const 回 = await 主题写(() => prisma.$transaction(async (tx) => {
    const r = await tx.entCoachReply.create({ data: { topicId: x.t.id, userId: me.id, body: 文 }, select: { id: true } });
    // 只在没关的时候改状态：并发里别人刚关掉的不翻回来。第三方回复状态不变，也照样碰一下 updatedAt
    await tx.entCoachTopic.updateMany({ where: { id: x.t.id, status: { not: "已关闭" }, deletedAt: null }, data: { status } });
    return r;
  }));
  await recordAudit({ user: me, action: "reply", entity: "EntCoachTopic", entityId: x.t.id, summary: `回复主题「${通知文字打码(x.t.title)}」（项目「${x.p.name}」）` });
  const { 主题通知 } = await import("@/lib/enterprise/notice-sources");
  const 事件 = me.id === x.p.ownerId ? "回复" : me.id === x.t.authorId ? "追问" : "回复";
  // 通知键带回复编号：同一主题第二次追问、第二次回复不被「人 + 键」去重吞掉
  await 主题通知(me, 事件, { id: x.t.id, title: x.t.title, projectId: x.p.id, 项目名: x.p.name }, await 过能看项目的收件人(回复通知谁(me.id, x.t, x.p), x.p, org), 回.id);
  if (status !== "待回复") await 主题办结(x.t.id, me.id);
  // 负责人回了、发起人已经看不到项目（换了带教教练、停用）：回复照存，告诉他对方收不到（T-1609）
  if (me.id === x.p.ownerId && x.t.authorId !== me.id && !(await 过能看项目的收件人([x.t.authorId], x.p, org)).length) {
    const 发起人 = await 读人员("教练", "不限范围").user.findUnique({ where: { id: x.t.authorId }, select: { name: true } });
    return { ok: true, status, 提示: `发起点评的 ${发起人?.name ?? "已不在的成员"} 已看不到这个项目，收不到这条回复；谈完可以直接关闭` };
  }
  return { ok: true, status };
}

/** 认可、改句共用：按回复编号读回复、主题、项目，判能不能点 */
async function 要点评的回复(me: 人, replyId: string) {
  if (!有规矩("教练")) return { ok: false as const, error: "教练主题只在企业版里有" };
  const 没了 = { ok: false as const, error: "这条回复已经不在了，刷新看看" };
  if (typeof replyId !== "string" || !replyId) return 没了;
  const r = await defaultClient.entCoachReply.findUnique({ where: { id: replyId }, select: { id: true, topicId: true, userId: true, body: true } });
  const x = r && (await 读主题(r.topicId));
  if (!r || !x) return 没了;
  const 话 = 不能点评回复话(me, x.t, 判项目(x.p), await 读组织(), r.userId);
  return 话 ? { ok: false as const, error: 话 } : { ok: true as const, r, ...x };
}
/** 认可、改句的留痕：不带句子内容；不发通知、不改主题状态 */
const 点评留痕 = (me: 人, action: string, 话: string, x: { t: { id: string; title: string }; p: 项目行 }) =>
  recordAudit({ user: me, action, entity: "EntCoachTopic", entityId: x.t.id, summary: `${话}（主题「${通知文字打码(x.t.title)}」，项目「${项目名出口(x.p)}」）` });

/** 认可（T-0664）：一人一条回复一行，再点一次不重复记、时间不变 */
export async function 认可回复(me: 人, replyId: string): Promise<结果> {
  const x = await 要点评的回复(me, replyId);
  if (!x.ok) return x;
  const 键 = { replyId: x.r.id, userId: me.id };
  const 点过 = await defaultClient.entCoachNod.findUnique({ where: { replyId_userId: 键 }, select: { id: true } });
  // 点过了也走一遍写：切换视图的拦在写上
  await 主题写(() => prisma.entCoachNod.upsert({ where: { replyId_userId: 键 }, update: {}, create: { ...键, at: new Date() } }));
  if (!点过) await 点评留痕(me, "coach-nod", "认可了一条回复", x);
  return { ok: true };
}

/** 撤回认可：只删自己的 */
export async function 撤回认可(me: 人, replyId: string): Promise<结果> {
  const x = await 要点评的回复(me, replyId);
  if (!x.ok) return x;
  const { count } = await 主题写(() => prisma.entCoachNod.deleteMany({ where: { replyId: x.r.id, userId: me.id } }));
  if (count) await 点评留痕(me, "coach-nod-undo", "撤回了认可", x);
  return { ok: true };
}

/**
 * 改一句：第几句和原句要对得上（原文的字，或看的人看到的打码字）；回复原文不动，每改一次存一行。
 * 改后里的打码字按原文还原再判、再存：框里带出的是最新改后那句，所以以前的改后（新的在前）也算原文
 */
export async function 改一句(me: 人, replyId: string, 第几句: unknown, 原句: unknown, 改后: unknown): Promise<结果> {
  const x = await 要点评的回复(me, replyId);
  if (!x.ok) return x;
  const 传来 = typeof 原句 === "string" ? 原句.trim() : "";
  if (!传来) return { ok: false, error: "先在回复里选中要改的那一句" };
  // 下标不是整数、越界：取不到这一句
  const i = Number.isInteger(第几句) ? (第几句 as number) : -1;
  const 句 = 断句(x.r.body)[i];
  if (!句 || (传来 !== 句.字 && 传来 !== 断句(码of(x.p)(x.r.body))[i]?.字)) return { ok: false, error: "没对上这一句，刷新后重新选" };
  const 版们 = await defaultClient.entCoachEdit.findMany({ where: { replyId: x.r.id, sentence: i }, orderBy: { at: "desc" }, select: { revised: true } });
  const revised = typeof 改后 === "string" ? 打码还原(改后.trim(), [...版们.map((v) => v.revised), 句.字, x.r.body]) : "";
  if (!revised) return { ok: false, error: "改后的话不能是空的" };
  // 改回原文允许（改过才算）；没改过就提交原句、和现在改后的一样，拒
  if (revised === 句.字 && (!版们.length || 版们[0].revised === 句.字)) return { ok: false, error: "改后和原句一样" };
  if (版们.length && revised === 版们[0].revised) return { ok: false, error: "和现在改后的那句一样" };
  // 只管看的人看到的是打码字的时候：平常句子里写「**重点**」不拦
  const 有码 = [句.字, ...版们.map((v) => v.revised)].some((s) => 码of(x.p)(s) !== s);
  // 座机、400、微信号打码后的样子换不回原号码：还剩原句和以前改后里都没有的星号就拒，不把星号存进库
  if (有码 && revised.match(/\*{2,}/g)?.some((星) => ![句.字, ...版们.map((v) => v.revised)].some((s) => s.includes(星)))) return { ok: false, error: "这句里有打码的号码，改不了" };
  if (revised.length > 回复上限) return { ok: false, error: `改后最多 ${回复上限} 字` };
  await 主题写(() => prisma.entCoachEdit.create({ data: { replyId: x.r.id, userId: me.id, sentence: i, original: 句.字, revised, at: new Date() } }));
  await 点评留痕(me, "coach-edit", "改了回复里的一句", x);
  return { ok: true };
}

/** 关闭（Q7）：发起人或系统管理员；关了只读、留痕 */
export async function 关闭主题(me: 人, topicId: string): Promise<结果> {
  const x = await 要办的主题(topicId);
  if (!x.ok) return x;
  const org = await 读组织();
  const 发起人看不到 = !(await 过能看项目的收件人([x.t.authorId], x.p, org)).length;
  if (!能关主题(me, x.t, 判项目(x.p), org, 发起人看不到)) return { ok: false, error: x.t.status === "已关闭" ? "这个主题已经关闭了" : "只有发起人或系统管理员能关闭（发起人停用、或已看不到这个项目时，负责人也能关）" };
  await 主题写(() => prisma.entCoachTopic.updateMany({ where: { id: x.t.id, status: { not: "已关闭" } }, data: { status: "已关闭", closedById: me.id, closedAt: new Date() } }));
  await 主题办结(x.t.id, x.p.ownerId);
  await recordAudit({ user: me, action: "close", entity: "EntCoachTopic", entityId: x.t.id, summary: `关闭主题「${通知文字打码(x.t.title)}」（项目「${x.p.name}」）` });
  const { 主题通知 } = await import("@/lib/enterprise/notice-sources");
  await 主题通知(me, "关闭", { id: x.t.id, title: x.t.title, projectId: x.p.id, 项目名: x.p.name }, await 过能看项目的收件人(关闭通知谁(me.id, x.p), x.p, org));
  return { ok: true };
}

/** 软删（Q8）：只有系统管理员；第一版只在 deletedAt 打记号（主题进回收站 = false），不进回收站、不能恢复 */
export async function 删主题(me: 人, topicId: string): Promise<结果> {
  const x = await 要办的主题(topicId);
  if (!x.ok) return x;
  if (!能删主题(me, await 读组织())) return { ok: false, error: "主题发出后不能删，只有系统管理员能删" };
  await 主题写(() => prisma.entCoachTopic.updateMany({ where: { id: x.t.id, deletedAt: null }, data: { deletedAt: new Date() } }));
  // 录音点评（PR6）：系统管理员删主题，这个主题的录音文件连带删（转写、要点留在行上，主题删了谁也看不到）
  const 删了 = await 删主题的录音文件(x.t.id).catch((e) => { console.warn(`[录音清理] 删主题的录音文件出错：${e instanceof Error ? e.message.slice(0, 200) : e}`); return 0; });
  await recordAudit({ user: me, action: "delete", entity: "EntCoachTopic", entityId: x.t.id, summary: `删除主题「${通知文字打码(x.t.title)}」（项目「${项目名出口(x.p)}」）${删了 ? "，连带删了录音文件" : ""}` });
  return { ok: true };
}

/**
 * 首页待办「待回复主题」（负责人看到）：我负责、没冻结（不在公海、没进回收站）的项目上待回复的主题，几条、最早一条在哪。
 * 回复人 = 当时的项目负责人（不另存）：转让、交接之后自动跟到新负责人名下；进公海时没关的已自动关（进公海关主题），领走的人不背。
 * 从状态出发连项目（索引 status + projectId）
 */
export async function 待回复主题of(userId: string): Promise<{ 条数: number; 最早: { at: string; projectId: string; title: string } | null }> {
  if (!有规矩("教练") || !userId) return { 条数: 0, 最早: null };
  // 待办提醒（要回复的件数），不按起算日截：数 = 要办的件
  const where = { status: "待回复", deletedAt: null, project: { ownerId: userId, pooledAt: null, deletedAt: null } };
  const [条数, 最早] = await Promise.all([
    defaultClient.entCoachTopic.count({ where }),
    defaultClient.entCoachTopic.findFirst({ where, orderBy: { createdAt: "asc" }, select: { createdAt: true, projectId: true, title: true, project: { select: { customer: { select: { pool: { select: { customerId: true } } } } } } } }),
  ]);
  return { 条数, 最早: 最早 ? { at: 最早.createdAt.toISOString(), projectId: 最早.projectId, title: 码of(最早.project)(最早.title) } : null };
}

/** 复盘「沟通」页签「主题」一档最多翻这么多条（主题量小，判完可见再分页；多出来的不列） */
const 复盘主题上限 = 1000;

/**
 * 复盘「沟通」页签里的「主题」一档（PR3b）：我发起的 / 待我回复 / 全部（这一圈负责的项目上的；谁 = undefined 不限人），可按状态筛。
 * 每条都过 能看主题（先判能看项目）：两张表不在限定层里，这里自己挡。项目进了回收站的不列（点进去也打不开）
 */
export async function 复盘主题of(
  me: 谁,
  圈: readonly string[] | undefined,
  q: { 范围: 主题范围; 状态?: 主题状态筛 | ""; 页?: number; 每页?: number },
): Promise<复盘主题> {
  const 每页 = q.每页 ?? 复盘列表每页;
  if (!有规矩("教练")) return { 总数: 0, 页: 1, 行: [] };
  const 状态 = q.范围 === "wait" ? "待回复" : q.状态 || undefined;
  // 数据核算起始时间（E-1372）：议题挂在项目上，按项目建档日截（总数、分页同一份）；没设 = 条件逐字不变。首页「待回复主题」是待办提醒，不截（见 待回复主题of）
  const 起算 = await 统计起算条件();
  const 行们 = await defaultClient.entCoachTopic.findMany({
    where: {
      ...(起算 && q.范围 !== "wait" ? { AND: [{ project: 起算 }] } : {}),
      deletedAt: null,
      ...(状态 ? { status: 状态 } : {}),
      ...(q.范围 === "mine"
        ? { authorId: me.id, project: { deletedAt: null } }
        : q.范围 === "wait"
          ? { project: { ownerId: me.id, pooledAt: null, deletedAt: null } }
          : { project: { deletedAt: null, ...(圈 ? { ownerId: { in: [...圈] } } : {}) } }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 复盘主题上限,
    select: { id: true, node: true, title: true, status: true, authorId: true, authorRole: true, createdAt: true, deletedAt: true, project: { select: 项目选 }, _count: { select: { replies: true } } },
  });
  const org = await 读组织();
  const 交接痕 = await 读离职交接批(org, me.id, 行们.map((t) => t.project as 项目行));
  const 能看的 = 行们.filter((t) => 能看主题(me, t, { ...判项目(t.project as 项目行), 离职交接自: 交接痕.get((t.project as 项目行).id) ?? [] }, org));
  // 别线公海项目只给名：它的主题（标题是沟通内容、状态、节点、回复数）不列（T-1153）
  const 别线 = await 别线公海项目只给名(me.id, 能看的.map((t) => (t.project as 项目行).id));
  const 看得到 = 能看的.filter((t) => !别线.has((t.project as 项目行).id));
  const 总数 = 看得到.length;
  const 页 = 夹页(q.页 ?? 1, 总数, 每页);
  const 这页 = 看得到.slice((页 - 1) * 每页, 页 * 每页);
  const 账号们 = await 读人员("教练", "不限范围").user.findMany({ where: { id: { in: [...new Set(这页.map((t) => t.authorId))] } }, select: { id: true, name: true, role: true } });
  const 名 = new Map(账号们.map((u) => [u.id, u.name]));
  const 账号 = new Map(账号们.map((u) => [u.id, u.role]));
  // 录音点评发出的主题：销售教练看到的标题号码打码（PR5 审查，同沟通卡）
  const 录音的 = 这页.length && (await 录音点评开着())
    ? new Set((await defaultClient.entCoachRecording.findMany({ where: { topicId: { in: 这页.map((t) => t.id) }, status: "已发出" }, select: { topicId: true } })).map((r) => r.topicId))
    : new Set<string | null>();
  return {
    总数,
    页,
    行: 这页.map((t) => ({
      id: t.id, 时间: t.createdAt.toISOString(), projectId: t.project.id, 项目: 项目名出口(t.project as 项目行), 节点: t.node || "—",
      状态: t.status as 主题状态筛, 标题: 码of(t.project)(录音的.has(t.id) ? 给人看的文字(t.title, me, org, 判项目(t.project as 项目行)) ?? "" : t.title), 发起人: 名.get(t.authorId) ?? "已不在的成员", 身份: 署名身份(t, 账号.get(t.authorId), 判项目(t.project as 项目行), org), 回复数: t._count.replies,
    })),
  };
}
