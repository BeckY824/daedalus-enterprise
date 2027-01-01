/**
 * 战前速览（P2-L1m，排期 6.1 通用 Agent 第一项）：员工去见客户 / 打电话前，给一份某个客户或项目的速览。
 *
 * 和客户页「智能总结」（customers/[id]/ai.ts 生成简报）的区别：
 *   - 简报：只认客户、给销售看一页故事线 + 谈话要点；
 *   - 战前速览：客户或项目都能点，多给「当前阶段 / 节点、上次承诺、关键联系人角色」，输出固定六个字段，方便后面接界面、接口述转跟进。
 *
 * 取数口径照 get_customer / list_projects（agent/tools.ts）：
 *   - 看不看得到：全部走限定过的 prisma（以谁的身份 包住），客户 / 项目查不到就拒，不区分「不存在」和「无权」；
 *   - 沟通：客户跟进可见条件（挂在我看不到的项目上的沟通不进）；
 *   - 公海客户：自由文本里的号码按公海码打；
 *   - 节点：本套位置 + 显示节点名（改名、后售培育按显示名报）。
 *
 * 提示词里**不出现任何联系方式的值**：联系人只给姓名 / 职位 / 项目角色 / 立场，不查 phone / wechat / email / contactMethods；
 * 自由文本（备注、沟通、待办、下一步）里夹带的号码、邮箱、微信号再统一抹成占位符——
 * 不论这个人的「电话」字段权限是不是「藏」（藏着的人更不能经模型拿到号码，没藏的人也用不上号码）。
 * 单测钉死：tests/ent-prebrief.test.ts「提示词不含号码邮箱」。
 */
import { 给AI日期 } from "@/lib/ai-date";
import type { Prisma } from "@/generated/prisma";
import type { SessionUser } from "@/lib/auth";
import { prisma, defaultClient } from "@/lib/prisma";
import { 分片, 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 仅创建或市管 } from "@/lib/biz-core/market-built-scope";
import { chatJSON, llmEnabled } from "@/lib/llm";
import { recordAiUse } from "@/lib/ai-usage";
import { dayjs, 现在带周几 } from "@/lib/utils";
import { formatTimeline } from "@/lib/ai-context";
import { X读进程, 沟通让出, 进程是资料 } from "@/lib/agent/process-notes";
import { scheduleValue, scheduleOrder, earliestScheduled } from "@/lib/schedule-date";
import { getBusiness } from "@/lib/business";
import { statusLabel } from "@/lib/business-config";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 被遮项目们 } from "@/lib/enterprise/market-view-db"; import { 市场进不了详情的 } from "@/lib/biz-core/market-detail-db";
import { 公海文字打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 名字打码器, 沟通打码, 备注打码 } from "@/lib/biz-core/name-mask";
import { 名字是号码 } from "@/lib/biz-core/notice-mask";
import { 全称或显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 新功能开着 } from "@/lib/capability";
import { 本套位置, 字典of } from "@/lib/project-core/nodes";
import { 后售项目们 } from "@/lib/project-core/after-sale";
import { 显示节点名 } from "@/lib/project-core/stage-dict";
import { 是历史分析, 是仅记录用 } from "@/lib/project-core/system-created";
import { 带已加入, 权限项目选 } from "@/lib/biz-core/permissions";
import { 权限组织 } from "@/lib/biz-core/org";
import { 回避豁免, 创建人只读看带豁免, 项目回避人含老数据 } from "@/lib/biz-core/pool-owner";
import { 原负责人回避 } from "@/lib/project-core/pool-owner";
import { 项目页去向 } from "@/app/(app)/projects/[id]/load";
import { 计量回执, 计量调用, 取预估点数 } from "@/lib/enterprise/credit-meter";
import type { 授权状态 } from "@/lib/license";
import { 资料不够话, AI没配置话 } from "@/lib/ai-card-entry";
import { 过花钱闸 } from "@/lib/enterprise/ai-card-gate";
import { 别线公海只读, 别线公海项目只给名 } from "@/lib/biz-core/pool-line-view";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { AI可读沟通 } from "@/lib/biz-core/pool-line-ai";
import { 字段权限of } from "@/lib/biz-core/field-perm";
import { 滤同事项目计划 } from "@/lib/enterprise/plan-owner-view";
import { 项目金额遮 } from "@/lib/project/amount-mask"; import { 客户材料金额遮 } from "@/lib/agent/customer-money-mask";
import { 抹金额 } from "@/lib/ai-card-money";

export type 战前速览 = {
  一句话现状: string;
  上次聊到: string;
  对方关注点: string[];
  这次建议问: string[];
  风险提醒: string[];
  依据记录ids: string[];
};
export type 战前速览回执 = { ok: true; 速览: 战前速览 } | { ok: false; error: string };
export type 战前速览入参 = { customerId?: string; projectId?: string; requestId?: string };

/** 每个数组字段最多留几条、每条最多多少字（模型啰嗦也不往界面倒） */
const 条数上限 = { 对方关注点: 5, 这次建议问: 5, 风险提醒: 3 } as const;
const 句长 = 120;
const 跟进条数 = 20;
const 项目最多 = 5;
const 项目候选上限 = 50;

const 拒话 = "找不到这位客户或项目，或你没有权限查看";
const 重复话 = "战前速览正在生成中，请稍候";

/** 全角 ASCII（U+FF01..FF5E，含全角数字、字母、＋－／．＿＠（）等）与全角空格（U+3000）一对一映射为半角，长度恒等于原串 */
function 半角影子(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out += c >= 0xff01 && c <= 0xff5e ? String.fromCharCode(c - 0xfee0) : c === 0x3000 ? " " : s[i];
  }
  return out;
}

/** 在一对一半角影子上匹配正则，只替换命中区间，未命中的原文（中文标点、全角符号）原封不动 */
function 按影子替换(原文: string, 正则: RegExp, 替换: (原段: string, ...组: unknown[]) => string): string {
  const 影 = 半角影子(原文);
  const re = new RegExp(正则.source, 正则.flags.includes("g") ? 正则.flags : `${正则.flags}g`);
  let out = "";
  let 上次 = 0;
  for (const m of 影.matchAll(re)) {
    const 起 = m.index!;
    const 止 = 起 + m[0].length;
    out += 原文.slice(上次, 起) + 替换(原文.slice(起, 止), ...m.slice(1));
    上次 = 止;
  }
  return out + 原文.slice(上次);
}

const 号码分隔 = "[ \\t\\-—–_/·.]";
const 日期核 = "(?:19|20)\\d{2}(?:[-/.](?:0?[1-9]|1[0-2])[-/.](?:0?[1-9]|[12]\\d|3[01])(?:[ \\t]+\\d{1,2}:\\d{2}(?::\\d{2})?)?|年(?:0?[1-9]|1[0-2])月(?:0?[1-9]|[12]\\d|3[01])[日号]?)";
const 日期源 = `(?<!\\d)${日期核}(?!\\d)`;
// 金额整数部分最多 9 位：11 位手机号、10 位以上的 QQ / 400 / 800 号码后面跟「.数字」时不当金额留下
const 金额源 = "(?<![\\d.,])(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{1,9}\\.\\d{1,4})(?![\\d.,])";
const 手机核 = `(?:(?:\\(\\+?86\\)|(?:\\+|00)?86)${号码分隔}?)?1[3-9]\\d(?:${号码分隔}?\\d){8}(?!\\d)`;
const 手机源 = `(?<!\\d)${手机核}`;
const 座机头 = `(?:\\(0[1-9]\\d{1,2}\\)|0[1-9]\\d{1,2})${号码分隔}?\\d{3,4}${号码分隔}?\\d{4}`;
const 四百核 = `[48]00${号码分隔}\\d{3}${号码分隔}\\d{4}(?!\\d)`;
const 国际头 = `(?:\\+|00)[1-9]\\d{0,2}(?:${号码分隔}?\\(\\d{1,4}\\))?(?:${号码分隔}?\\d){6,14}`;
const 下一个号 = `(?:${手机核}|${座机头}(?!\\d)|${四百核}|${国际头}(?!\\d))`;
// 座机分机仅认 - / _ 后 1~5 位且后面不紧跟另一串完整号码，防止 0571-88888888-138-0013-8000 吞掉后号前段
const 座机源 = `(?<!\\d)(?:${座机头}(?:(?!${号码分隔}${下一个号})[-_]\\d{1,5})?|${四百核})(?!\\d)`;
const 国际源 = `(?<![\\w+])(?:\\+(?=(?:(?!${号码分隔}${下一个号})${号码分隔}?[()\\d]){10,18}(?!\\d))[1-9]\\d{0,2}|00[1-9]\\d{0,2})(?:${号码分隔}?\\(\\d{1,4}\\))?(?:(?!${号码分隔}${下一个号})${号码分隔}?\\d){6,14}(?!\\d)`;
const 打码号源 = "(?<!\\d)(?:\\+?86[ \\t-]?)?(?:1[3-9]\\d\\*{3,6}\\d{2,4}|0[1-9]\\d{1,2}-?\\*{3,8})(?![\\d*])";
const 号码或保留正则 = new RegExp(`(${日期源}|${金额源})|${手机源}|${座机源}|${国际源}|${打码号源}`, "g");
const 邮箱正则 = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const 社交正则 = new RegExp(
  `((?:(?:微信号|v信|加[ \\t]*v)[ \\t]*[:=是]?|(?:微信|wechat|weixin|wx|vx|whatsapp|line|skype|telegram|旺旺|qq)[ \\t]*[:=是]|(?<![A-Za-z])v[ \\t]*:)[ \\t]*)(?!${日期核}(?!\\d))[A-Za-z0-9][-_A-Za-z0-9.]{3,}|((?:微信|wechat|weixin|wx|vx|whatsapp|line|skype|telegram|旺旺|qq)[ \\t]*)[A-Za-z][-_A-Za-z0-9.]{3,}`,
  "gi",
);

/** 联系方式的值抹掉：号码（含斜杠/横线/破折号连写双号、全角、国际号及公海码样子，保留日期与金额）、邮箱、「微信：xxx」这类账号 */
export function 抹联系方式<T extends string | null | undefined>(s: T): T {
  if (!s) return s;
  let 出 = 按影子替换(s, 邮箱正则, () => "[邮箱]");
  出 = 按影子替换(出, 社交正则, (原段, 前1, 前2) => {
    const 前 = String(前1 ?? 前2 ?? "");
    return `${原段.slice(0, 前.length)}[账号]`;
  });
  出 = 按影子替换(出, 号码或保留正则, (原段, 保留) => (保留 ? 原段 : "[号码]"));
  return 出 as T;
}

type 联系人读 = { name: string; position: string | null };

function 取字串(v: unknown, 最长 = 句长): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 最长) : null;
}
function 取字串组(v: unknown, 上限: number): string[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return null;
  const 出: string[] = [];
  for (const x of v) {
    if (typeof x !== "string") return null;
    if (x.trim()) 出.push(x.trim().slice(0, 句长));
  }
  return 出.slice(0, 上限);
}

/**
 * 校验模型的 JSON。字段缺 / 类型不对返回 null（调用方给人话错误）。
 * 依据记录：模型按提示词里的 [编号] 给（数字或 "3"），换成真实的跟进 id；认不得的编号丢掉，不留模型编的
 */
export function 校验速览(raw: unknown, 编号表: ReadonlyMap<number, string>): 战前速览 | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const 现状 = 取字串(o.一句话现状);
  const 上次 = 取字串(o.上次聊到);
  const 关注 = 取字串组(o.对方关注点, 条数上限.对方关注点);
  const 问 = 取字串组(o.这次建议问, 条数上限.这次建议问);
  const 险 = 取字串组(o.风险提醒, 条数上限.风险提醒);
  if (!现状 || !上次 || !关注 || !问 || !险) return null;
  const 依据 = o.依据记录ids;
  if (依据 !== undefined && 依据 !== null && !Array.isArray(依据)) return null;
  const ids = new Set<string>();
  const 真ids = new Set(编号表.values());
  for (const x of (依据 as unknown[] | undefined) ?? []) {
    const n = typeof x === "number" ? x : typeof x === "string" && /^\[?\d+\]?$/.test(x.trim()) ? Number(x.replace(/[[\]\s]/g, "")) : NaN;
    if (Number.isInteger(n) && 编号表.has(n)) ids.add(编号表.get(n)!);
    else if (typeof x === "string" && 真ids.has(x)) ids.add(x);
  }
  return { 一句话现状: 现状, 上次聊到: 上次, 对方关注点: 关注, 这次建议问: 问, 风险提醒: 险, 依据记录ids: [...ids] };
}

/** 同一个人对着同一个客户/项目还在生成中的请求号：没传 requestId 连点两次时复用同一号，结束后立即释放，不影响后续重新生成 */
const 在途请求号 = new Map<string, { 号: string; 数: number }>();

/**
 * 生成战前速览。userId = 发起人（server action 传当前登录人）；整段按他的范围查，看不到就拒。
 * 计量：计量模式（点数）下冻结 / 结算一笔「ai-prebrief」，带请求号防连点扣两笔；非计量（c2 现状）不碰账本；点数不足等错转成 { ok:false, error }。
 * `授权状态` 只给测试注入，生产不传。
 */
export async function 生成战前速览(input: 战前速览入参, userId: string, 选项: { 授权状态?: 授权状态; 现在?: Date } = {}): Promise<战前速览回执> {
  // 新功能开着("prebrief") 关着（含非企业版）直接拒，放在计量之前：被拒时不冻结、不结算、账本 0 行
  if (!新功能开着("prebrief")) return { ok: false, error: "该功能暂未开放" };
  const 客户id = typeof input?.customerId === "string" ? input.customerId.trim() : "";
  const 项目id = typeof input?.projectId === "string" ? input.projectId.trim() : "";
  if (!客户id && !项目id) return { ok: false, error: "请先选择客户或项目" };
  if (客户id.length > 200 || 项目id.length > 200) return { ok: false, error: "请求格式不正确，请重新选择" };
  if (!userId) return { ok: false, error: "请先登录" };
  const 外部号 = typeof input?.requestId === "string" && /^[\w-]{8,64}$/.test(input.requestId) ? `prebrief-${input.requestId}` : null;
  const 在途键 = `${userId}|${客户id}|${项目id}`;
  let 在途: { 号: string; 数: number } | null = null;
  if (!外部号) {
    在途 = 在途请求号.get(在途键) ?? null;
    if (!在途) {
      在途 = { 号: `prebrief-${globalThis.crypto.randomUUID()}`, 数: 0 };
      在途请求号.set(在途键, 在途);
    }
    在途.数 += 1;
  }
  const 请求号 = 外部号 ?? 在途!.号;
  try {
    return await 计量回执(
      计量调用(
        {
          入口: "ai-prebrief",
          用户: userId,
          预估点数: () => 取预估点数("ai-prebrief"),
          请求号,
          重复时: () => ({ ok: false as const, error: 重复话 }),
          授权状态: 选项.授权状态,
        },
        () => 以谁的身份(userId, () => 生成(客户id, 项目id, userId, 选项.现在)),
      ),
    );
  } finally {
    if (在途) {
      在途.数 -= 1;
      if (在途.数 <= 0 && 在途请求号.get(在途键) === 在途) 在途请求号.delete(在途键);
    }
  }
}

async function 生成(客户id: string, 项目id: string, userId: string, 现在?: Date): Promise<战前速览回执> {
  // 新功能开着("prebrief") 含企业版：关着（含非企业版）一律拒，不往下走；过了这道，下面的企业版口径（权限、字典、公海）一律按企业版算
  if (!新功能开着("prebrief")) return { ok: false, error: "该功能暂未开放" };
  const 企业 = true;
  const 我 = await 看全部(() =>
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, role: true, title: true, avatar: true, active: true },
    }),
  );
  if (!我 || !我.active) return { ok: false, error: 拒话 };
  const b = await getBusiness();
  let 金额遮 = false; // 金额被遮的人（见下）：沟通原文里的钱数送模型前抹掉
  // 先按项目找（带限定的 prisma：看不到的项目 = 查不到）
  const 项目本体 = 项目id
    ? await prisma.project.findUnique({
        where: { id: 项目id },
        select: { id: true, name: true, customerId: true, ownerId: true, phase: true, node: true, result: true, contactId: true, nextStepAt: true, nextStepText: true, pooledAt: true, source: true, expectedDealAt: true, painPoints: true },
      })
    : null;
  const 会话人: SessionUser = { id: 我.id, name: 我.name, email: 我.email, role: 我.role, title: 我.title, avatar: 我.avatar };
  if (项目id && !项目本体) return { ok: false, error: 拒话 };
  if (项目本体 && 客户id && 项目本体.customerId !== 客户id) return { ok: false, error: 拒话 };
  if (项目本体 && 企业) {
    // 与项目详情页（项目页去向 + 读项目详情）同口径：市场进不了详情（含转向列表高亮）、部门市场无市场角色、能看项目不过、公海原负责人回避一律拒
    const 去 = await 项目页去向(会话人, 项目本体.id);
    if (去.种 !== "客户页" && 去.种 !== "留") return { ok: false, error: 拒话 };
    if (项目本体.pooledAt && 原负责人回避()) {
      // 与项目详情页 / 复盘卡同一取法：Project.poolPrevOwnerId，带 90 天冷却（满 90 天原负责人不再回避），空列老数据退回 ownerId
      const 上一任 = await 项目回避人含老数据(prisma, 项目本体);
      if (我.id === 上一任 && !(await 回避豁免(我))) return { ok: false, error: 拒话 };
    }
    // 创建人只读（P-看-21，与复盘卡同口径）：项目分给销售后的创建人（市场）进不了项目详情；速览带联系人和沟通摘要，同样不给
    const 权限行 = await prisma.project.findUnique({ where: { id: 项目本体.id }, select: 权限项目选 });
    if (!权限行) return { ok: false, error: 拒话 };
    if (await 创建人只读看带豁免(prisma, 会话人, 带已加入({ ...权限行, id: 项目本体.id }), await 权限组织())) return { ok: false, error: 拒话 };
    // E-1266：金额被遮的人（公海里的、下级建别人负责的，市场管理 / 渠道运营）：沟通原文里的钱数送模型前抹掉
    金额遮 = 项目金额遮(会话人, await 权限组织(), { ownerId: 权限行.ownerId, creatorId: 权限行.creatorId, pooledAt: 权限行.pooledAt, 已加入: 带已加入({ ...权限行, id: 项目本体.id }).已加入 });
  }
  const cid = 项目本体?.customerId ?? 客户id;
  // 别线公海客户（公海按业务线开着）：只给名，不读记录、不进速览；同客户页 ai.ts，放在取数和花钱之前
  if (await 别线公海只读(会话人, cid)) return { ok: false, error: 拒话 };
  // 项目自己在别线公海（T-0803）：同样只给名
  if (项目本体?.pooledAt && (await 别线公海项目只给名(我.id, [项目本体.id])).size) return { ok: false, error: 拒话 };

  const 可见跟进 = await 客户跟进可见条件(我, cid);
  // 只因创建人身份看得到的客户（E-602，同 P-看-21）：别人记的沟通不给、名下项目不列（同客户页沟通汇总），只留本人记的
  const 仅创建 = 企业 && (await 仅创建或市管(defaultClient, [cid])).size > 0;
  const 项目线 = 项目本体 ? [{ projectNode: null }, { projectNode: { projectId: 项目本体.id } }] : null;
  // 同事写在别线公海项目上的先排掉再取最近几条；可见 = 排别线之前这个人本来看得到的（T-0803）
  const 口 = await 开AI口(会话人);
  const 可见: Prisma.FollowUpWhereInput = { AND: [...(可见跟进 ? [可见跟进] : []), ...(仅创建 ? [{ ownerId: 我.id }] : []), ...(项目线 ? [{ OR: 项目线 }] : [])] };
  const customer = await prisma.customer.findUnique({
    where: { id: cid },
    select: {
      ...显名列,
      school: true,
      followStatus: true,
      decisionStatus: true,
      remark: true,
      salesOwner: { select: { name: true } },
      // 只取姓名和职位：不取 phone / wechat / email / contactMethods
      contacts: { select: { id: true, name: true, position: true, isPrimary: true }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      tasks: { where: { done: false }, select: { title: true, dueAt: true, dueOn: true }, orderBy: { dueAt: { sort: "asc", nulls: "last" } }, take: 10 },
      plans: { where: { done: false }, select: { subject: true, plannedAt: true, plannedOn: true, method: true, ownerId: true, projectId: true } },
      followUps: {
        where: 口.沟通({}, 可见),
        orderBy: { occurredAt: "desc" },
        take: 跟进条数,
        select: { id: true, ownerId: true, projectNode: { select: { projectId: true } }, type: true, title: true, content: true, occurredAt: true, duration: true, owner: { select: { name: true } }, source: { select: { text: true } } },
      },
    },
  });
  if (!customer) return { ok: false, error: 拒话 };
  customer.followUps = await AI可读沟通(会话人, customer.followUps, cid);

  const 公 = (await 在公海的客户们([customer.id])).has(customer.id), 打 = await 名字打码器(userId); // 纯教练看别人写的，号码先逐条打（T-1209 丙）
  // 送模型的文字一律过「净」：抹联系方式、公海打码，金额被遮的人再抹钱数（沟通、备注、下一步、待办标题、痛点、下次计划主题、项目名同一覆盖面）
  const 净 = <T extends string | null | undefined>(x: T): T => 抹联系方式(公海文字打码(抹联系方式(金额遮 ? 抹金额(x) : x), 公));

  // 项目：按项目点进来给这一个；按客户点进来给最近动过的几个进行中的，先滤掉历史分析、仅记录用及市场进不了详情的项目
  let 展示项目: NonNullable<typeof 项目本体>[];
  // 按客户进入时进不了详情的项目（市场挡 / 创建人只读）：这些项目上挂的沟通也不进速览（客户页沟通有些身份能看，速览同项目详情口径更严）
  const 挡掉项目 = new Set<string>();
  // 没列进速览的进行中项目：项目进程的条数照样数上；候选取满了 = 数不全
  let 没列项目: string[] = [], 没数全 = false;
  if (项目本体) {
    展示项目 = [项目本体];
  } else {
    const 候选 = await prisma.project.findMany({
      where: 口.项目({ customerId: customer.id, result: null, ...(企业 ? { pooledAt: null } : {}) }),
      orderBy: { updatedAt: "desc" },
      take: 项目候选上限,
      select: { id: true, name: true, customerId: true, ownerId: true, phase: true, node: true, result: true, contactId: true, nextStepAt: true, nextStepText: true, pooledAt: true, source: true, expectedDealAt: true, painPoints: true },
    });
    const 初筛 = 仅创建 ? [] : 候选.filter((p) => !是历史分析(p) && !是仅记录用(p));
    // 挡的范围 = 候选里要展示的 + 沟通上挂着的全部项目（含已有结局、公海、超候选上限的）：这些项目上的沟通同样不能漏给进不了详情的人
    const ids = [...new Set([...初筛.map((p) => p.id), ...customer.followUps.flatMap((f) => (f.projectNode ? [f.projectNode.projectId] : []))])];
    const 市场挡 = 企业 && ids.length
      ? new Set([...(await 市场进不了详情的(userId, ids)), ...(await 被遮项目们(我, ids))])
      : new Set<string>();
    for (const id of 市场挡) 挡掉项目.add(id);
    if (企业 && ids.length) {
      const 权限行们 = await 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ...权限项目选 } }));
      const 组织 = await 权限组织();
      for (const r of 权限行们) if (await 创建人只读看带豁免(prisma, 会话人, 带已加入(r), 组织)) 挡掉项目.add(r.id);
    }
    金额遮 = await 客户材料金额遮(会话人, customer.id, customer.followUps.map((f) => f.id)); // 按客户进入：同智能总结的判断（E-1266）
    const 可列 = 初筛.filter((p) => !挡掉项目.has(p.id));
    展示项目 = 可列.slice(0, 项目最多);
    没列项目 = 可列.slice(项目最多).map((p) => p.id);
    没数全 = !仅创建 && 候选.length >= 项目候选上限;
  }
  // 痛点标注设成「藏」的人，痛点不进提示词（同项目详情 load.ts）
  const 痛点藏 = (await 字段权限of(我.id))("痛点标注") === "藏";
  const 后售们 = 展示项目.length ? await 后售项目们(展示项目.map((p) => ({ ...p, customerId: customer.id }))) : new Set<string>();
  const 字典 = 字典of(企业);
  const 项目们 = 展示项目.map((p) => 本套位置(p, 字典)).map((p) => ({ ...p, 节点显示: 显示节点名(p.node, 后售们.has(p.id), 字典) }));
  // 关键联系人角色：项目角色 + 立场（只取姓名 / 职位 / 角色，不取联系方式）
  const 角色行: { projectId: string; roles: string | null; stance: string | null; contact: 联系人读 & { id: string } }[] = [];
  for (const 段 of 分片(项目们.map((p) => p.id))) {
    角色行.push(
      ...(await prisma.projectContact.findMany({
        where: { projectId: { in: 段 } },
        select: { projectId: true, roles: true, stance: true, contact: { select: { id: true, name: true, position: true } } },
        take: 30,
      })),
    );
  }

  const 别线话 = await 口.沟通空话(cid, 可见, customer.followUps.length);
  if (!customer.followUps.some((f) => !(f.projectNode && 挡掉项目.has(f.projectNode.projectId))) && !项目们.length) return { ok: false, error: 别线话 ? `这位客户${别线话}，也没有能用的项目，暂时写不出速览` : 资料不够话.速览 };

  const 进 = await X读进程(userId, 项目们.map((x) => ({ id: x.id, 名称: 净(x.name) })), { 洗: 净, 另数: 没列项目, 没数全, 范围: 项目本体 ? "" : "进行中项目" }), 让 = 沟通让出(跟进条数, 进); // 项目进程和沟通共用额度（T-0727）
  const followUps = customer.followUps.filter((f) => !(f.projectNode && 挡掉项目.has(f.projectNode.projectId))).map((g) => 沟通打码(打, g, cid)).map((f) => ({ ...f, title: 净(f.title), content: 净(f.content), source: f.source ? { ...f.source, text: 净(f.source.text) } : f.source })).slice(0, 让.条数);
  const 编号表 = new Map<number, string>(followUps.map((f, i) => [i + 1, f.id]));
  const timeline = followUps.length ? formatTimeline(followUps, { numbered: true, budget: 让.原文字数 }) : 别线话 ? `（${别线话}；不要写成没联系过，也不要编聊过什么）` : "（还没有沟通记录）";

  const 整串是号 = (s: string) => {
    const t = s.trim();
    if (!t) return true;
    const 半 = 半角影子(t);
    if (名字是号码(半.replace(/[—–_/·.]/g, "-"))) return true;
    if (/^[+\d\s\-—–_/·.()]+$/.test(半)) {
      const 纯数 = 半.replace(/\D/g, "");
      if (纯数.length >= 7 && 纯数.length <= 16 && !new RegExp(`^${日期核}$`).test(半)) return true;
    }
    return !净(t).replace(/\[(?:号码|邮箱|账号)\]/g, "").replace(/[\s/／\-－—–_.,，、;；:：()（）+＋~～]/g, "");
  };
  const 人名 = (c: 联系人读) => {
    const 名 = 整串是号(c.name) ? "（未留姓名）" : 净(c.name.trim());
    const 职 = c.position && !整串是号(c.position) ? 净(c.position.trim()) : "";
    return `${名}${职 ? `（${职}）` : ""}`;
  };
  const 角色字 = (v: string | null) => {
    if (!v) return "";
    try {
      const a = JSON.parse(v);
      return Array.isArray(a) ? a.filter((x) => typeof x === "string").join("/") : "";
    } catch {
      return "";
    }
  };
  const 项目块 = 项目们.length
    ? 项目们
        .map((p) => {
          const 角 = 角色行.filter((r) => r.projectId === p.id).map((r) => `${人名(r.contact)}：${角色字(r.roles) || "未标角色"}${r.stance ? `，立场${净(r.stance)}` : ""}`);
          const 主 = p.contactId ? customer.contacts.find((c) => c.id === p.contactId) : null;
          return [
            `- 项目「${净(p.name)}」：${p.phase} / ${p.节点显示}${p.result ? `（结局：${p.result}）` : "（进行中）"}`,
            p.pooledAt ? "  在公海" : null,
            `  上次承诺 / 下一步：${p.nextStepText ? 净(p.nextStepText) : "（没记）"}${p.nextStepAt ? `，约定 ${dayjs(p.nextStepAt).format("YYYY-MM-DD")}` : ""}`,
            p.expectedDealAt ? `  预计成交日期：${dayjs(p.expectedDealAt).format("YYYY-MM-DD")}` : null,
            p.painPoints && !痛点藏 ? `  痛点：${净(p.painPoints).slice(0, 200)}` : null,
            主 ? `  主联系人：${人名(主)}` : null,
            角.length ? `  关键联系人角色：${角.join("；")}` : null,
          ]
            .filter(Boolean)
            .join("\n");
        })
        .join("\n")
    : "（没有进行中的项目）";

  const 联系人块 = customer.contacts.length ? customer.contacts.slice(0, 8).map((c) => `- ${人名(c)}${c.isPrimary ? " 主要联系人" : ""}`).join("\n") : "（无）";
  const 待办块 = customer.tasks.length
    ? customer.tasks.map((t) => `- ${净(t.title)}${t.dueAt ? `（截止 ${给AI日期(scheduleValue(t.dueAt, t.dueOn), { 钟点: !t.dueOn })}）` : ""}`).join("\n")
    : "（无）";
  // 下次计划：只限本项目（或按客户进入时展示的那几个）和没挂项目的，再过「滤同事项目计划」（同客户页）：同客户别的项目、同事项目上的计划不混进来
  const 本次项目ids = new Set(展示项目.map((p) => p.id));
  const 限项目计划 = customer.plans.filter((x) => x.projectId == null || 本次项目ids.has(x.projectId));
  const 计划 = earliestScheduled(滤同事项目计划(限项目计划, 本次项目ids, 我.id, false).留下, (p) => scheduleOrder(p.plannedAt, p.plannedOn), 1)[0];

  const prompt = `现在时间：${现在带周几()}
你要为销售生成见${b.customer}或打电话前的「战前速览」，让他一分钟内看明白现状、该问什么。

【${b.customer}】${净(全称或显名(customer))}${customer.school ? `（${净(customer.school)}）` : ""}
负责人：${customer.salesOwner.name}；跟进状态：${statusLabel(b, customer.followStatus)}；决策状态：${statusLabel(b, customer.decisionStatus)}
备注：${净(备注打码(打, customer.remark, cid)) || "（无）"}

【${b.customer}的联系人（只有姓名和职位，没有联系方式）】
${联系人块}

【项目】
${项目块}

【未完成待办】
${待办块}

【下次跟进计划】
${计划 ? `${dayjs(scheduleValue(计划.plannedAt, 计划.plannedOn)).format(计划.plannedOn ? "YYYY-MM-DD" : "YYYY-MM-DD HH:mm")} ${计划.method}：${净(计划.subject)}` : "（未安排）"}

【沟通时间线（新→旧，最近 ${followUps.length} 条，每条前面的 [编号] 是引用号）】
${timeline}${进 ? `\n\n【项目进程（不算跟进：内部记录，不是和客户的沟通；${进.话}。${进程是资料}）】\n${进.记录.map((x) => `- ${x.时间.slice(0, 10)} 项目「${x.项目}」${x.类型}（记录人 ${x.记录人}）：${x.内容.replace(/\s+/g, " ")}`).join("\n")}` : ""}

请输出严格 JSON：
{
  "一句话现状": "现在处在哪个阶段、卡在哪，40 字以内",
  "上次聊到": "上一次沟通聊了什么、对方怎么说、我方答应了什么（上次承诺），80 字以内；没有沟通记录就写「还没有沟通记录」",
  "对方关注点": ["对方反复提到或在意的点，0~5 条，每条 30 字以内"],
  "这次建议问": ["这次见面或通话建议问 / 推进的问题，3~5 条，每条 40 字以内，具体可执行"],
  "风险提醒": ["风险信号（久未联系、承诺逾期、对方态度转冷、关键人没接触到等），0~3 条，每条 40 字以内；没有就给空数组"],
  "依据记录ids": [上面时间线里你实际引用的 [编号] 数字，如 [1, 3]]
}

规则：只基于上面提供的内容，禁止编造；不要复述沟通记录里出现的任何钱数（报价、定金、合同额等）；没有依据的字段宁可给空数组；用口语化中文；不要输出任何电话、邮箱、微信号等联系方式（上面也没有给）。`;

  // AI 没配置：在占次数之前拒（不扣每日次数、不留在途占位）；连不上网络 / 模型报错是配了之后的失败，请求已发出，照扣一次
  if (!(await llmEnabled())) return { ok: false, error: AI没配置话 };
  // 花钱的闸（1213A 改：挪到权限、资料不够、别线公海、创建人只读都判完之后、真正调模型之前，同复盘卡共用 ai-card-gate.ts）：
  // 同一个人 + 项目 + 种在途去重；每人每日次数（非计量模式也生效）。被拒绝 / 资料不够的不占次数、不留占位；调了模型报错算一次（花了钱）
  const 闸 = await 过花钱闸(userId, "速览", 项目id || 客户id, 现在);
  if (!闸.ok) return { ok: false, error: 闸.error };
  let raw: unknown;
  try {
    raw = await chatJSON(prompt, { timeoutMs: 120_000, 不重发: true, feature: "prebrief" });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "战前速览生成失败，请稍后重试" };
  } finally {
    await 闸.放();
  }
  const 速览 = 校验速览(raw, 编号表);
  if (!速览) return { ok: false, error: "战前速览生成失败（AI 返回的格式不对），请稍后重试" };
  // 记一次 AI 用量（T-0765）：摘要不带客户名和正文；写日志失败 recordAudit 自己吞掉，不影响结果
  await recordAiUse(我, "prebrief", "AI 会前简报", 项目id || 客户id);
  return { ok: true, 速览 };
}
