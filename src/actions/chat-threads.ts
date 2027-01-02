"use server";

import { 收同名表, 出同名 } from "@/lib/biz-core/same-name";
import { 名字打码器, 认不出也打 } from "@/lib/biz-core/name-mask";
import { 正文号打码 } from "@/lib/biz-core/talk-mask";
import { prisma } from "@/lib/prisma";
import { 名字打码还原 } from "@/lib/name-phone";
import { requireUser } from "@/lib/auth";
import { 正在切换视图 } from "@/lib/biz-core/view-as";
import { 有规矩 } from "@/lib/house-rules";
import { 带过确认卡 } from "@/lib/ai-steps";
import { 认已建卡 } from "@/lib/enterprise/ai-card-reopen";
import type { 历史消息 } from "@/lib/agent/thread-history";
import { 标题去ID, 标题里的id片段 } from "@/lib/chat-title";
import { 跨客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 分段查 } from "@/lib/sql-chunk";
import { 公海名打码, 公海文字打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 别线公海客户们 } from "@/lib/biz-core/pool-line-view";
import { 别线沟通给看, 收起话 } from "@/lib/biz-core/pool-line-scope";

/**
 * 「一条消息长什么样」定义在 lib/agent/thread-history.ts——面板要在浏览器里
 * 把它摊成屏上的轮，那段代码不能引这个 "use server" 文件。这里只再导出，
 * 免得同一个形状在两处各写一份、哪天悄悄分叉。
 */
export type { 历史消息 };

/**
 * 首页对话的历史：列、新建、读、落一轮、重命名、删。
 *
 * **每一个函数都按 ownerId 过滤，一个都不能漏。** 桌面端的库本来就在本人机器上，
 * 但托管版一个工作区里有好几个人——问 AI 的过程常常带着还没想清楚的判断，
 * 和「全员可见可改」的业务数据不是一回事。所以这里不给管理员开后门，也不做「谁都能看」。
 *
 * 落库的是**答完的那一轮**：问题、回答正文、用时、模型、工具调用轨迹、涉及到的记录 id。
 * 不落的是提问带的附件原文——它只活在内存里（components/AskFiles.tsx），
 * 入了库就等于进了备份，那是另一个量级的承诺。
 *
 * 企业版切换视图（lib/enterprise/view-as.ts，11-12 用户定）：总管理员以别人的视角查看时，**对方的 AI 对话不给看**——
 * 列表回空、内容回 null，在这里取数处就不查库，不靠界面藏；入口那头写一句「视角查看时不显示对方的 AI 对话」
 */

export type 对话概要 = {
  id: string;
  title: string;
  lastAskedAt: string;
  pinnedAt: string | null;
  /** 有几轮问答。列表上不显示，用来判断「这条是空的」 */
  条数: number;
};

/**
 * 标题取第一问的前 18 个字，和侧栏「AI 任务」那条的口径一致。
 *
 * `前缀` 是问这一句时人在哪一页（「线索 · 」）。2026-09-19 起每个页面各有一屏
 * 独立的对话（见 lib/agent/home-thread.ts），首页那条列表里会并排躺着好几条，
 * 光看问题本身认不出是在哪儿问的。前缀不占那 18 个字的额度。
 */
function 取标题(问题: string, 前缀?: string | null): string {
  const t = 问题.trim().replace(/\s+/g, " ");
  const 正文 = t.length > 18 ? `${t.slice(0, 18)}…` : t || "新对话";
  const p = 前缀?.trim().slice(0, 12);
  return p ? `${p} · ${正文}` : 正文;
}

/**
 * 标题里的 cuid（或被截断的前缀）→ 客户显示名（12-07 首页定稿）。prisma 这一层已按本人可见范围限定客户：
 * 前缀只对上唯一一位、且读得到才换，否则写「某位客户」。不改库，列表 / 读对话渲染时现换
 */
async function 去掉标题里的ID<T extends { title: string }>(rows: T[]): Promise<T[]> {
  const 片段们 = [...new Set(rows.flatMap((r) => 标题里的id片段(r.title)))];
  if (片段们.length === 0) return rows;
  const 名 = new Map<string, string>();
  for (const 片 of 片段们) {
    const 行们 = await prisma.customer.findMany({ where: { id: { startsWith: 片 }, deletedAt: null }, select: { name: true }, take: 2 });
    if (行们.length === 1 && 行们[0].name) 名.set(片, 行们[0].name);
  }
  return rows.map((r) => ({ ...r, title: 标题去ID(r.title, (片) => 名.get(片)) }));
}

function 解析(s: string | null): unknown {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    // 存坏了就当没有：翻历史时少一行轨迹，总好过整页打不开
    return null;
  }
}

/**
 * 列对话。
 *
 * @param 筛 不给 = 全部，**首页那条列表走的就是这条路**：在哪一页问的都列出来，
 *   那是要的（用户原话「每个页面的聊天独立，但是记录可以留存在首页的 list 里面」）。
 *   给 scope = 只列在那一页问过的，面板头上那枚「历史」走这条。
 *
 * scope 是 NULL 的那些（这一列之前落的库）**不会出现在任何一个 scope 的结果里**：
 * 不知道在哪问的就别猜，见 migrations/006。它们在首页那条列表里照旧。
 */
export async function 列对话(筛?: { scope?: string; 条数?: number }): Promise<对话概要[]> {
  const me = await requireUser();
  if (await 正在切换视图()) return [];
  const rows = await prisma.aiConversation.findMany({
    where: { ownerId: me.id, archivedAt: null, ...(筛?.scope ? { scope: 筛.scope } : {}) },
    // createdAt 是兜底的排序键：同一毫秒里建的两条，按 lastAskedAt 分不出先后
    orderBy: [{ pinnedAt: "desc" }, { lastAskedAt: "desc" }, { createdAt: "desc" }],
    take: Math.min(Math.max(筛?.条数 ?? 200, 1), 200),
    select: { id: true, title: true, lastAskedAt: true, pinnedAt: true, _count: { select: { messages: true } } },
  });
  const 打 = await 名字打码器(me.id); // 标题是自由文字（T-1099）
  return 打.深(await 去掉标题里的ID(rows.map((r) => ({
    id: r.id,
    title: r.title,
    lastAskedAt: r.lastAskedAt.toISOString(),
    pinnedAt: r.pinnedAt?.toISOString() ?? null,
    条数: r._count.messages,
  }))).then((行们) => 行们.map((r) => ({ ...r, title: 认不出也打(打, r.title) }))), null, 打.全藏);
}

type 存的客户卡 = { id?: unknown; [k: string]: unknown };
type 存的引用 = { n?: unknown; id?: unknown; [k: string]: unknown };

/**
 * 翻历史时，引用卡按「现在看不看得到」重算（T-0730，红队 r2 P1-8）：refs 存的是回答那一刻的快照
 * （涉及的客户：名字 / 负责人 / 状态 / 上次跟进；引用的沟通：摘录），客户转走、回公海（原负责人回避）、
 * 离职交接之后原样回给浏览器就是越权。现在看不到的那张卡留着位置（不删历史、[n] 不变成死号），
 * 只剩 id 和「无权限」，界面写「已无权限查看」；看得到的照旧。
 * 客户走限定层 prisma（含公海回避、按组织看），沟通再叠 跨客户跟进可见条件（同首页 AI 搜沟通那把尺）。
 * 再叠两道公海的规矩（审修 1，同 get_customer / customer-follow-feed 汇总段）：
 * - 「公海按业务线」开着、别线公海客户（P-公海-21）：客户卡只留 id 和名字（名字过 公海名打码），挂在它名下的沟通卡一律「无权限」；
 * - 看得到但在公海里的客户（回避期过了、管理层、系统管理员）：名字过 公海名打码、摘录过 公海文字打码，负责人 / 上次跟进清掉。
 * 公海判断、别线判断各一次批量查，不按条查。回答正文不在这里遮（口径没覆盖，T-0730 交回「请定」）。
 */
async function 引用按现在可见(各条: unknown[], me: { id: string; role?: string }): Promise<unknown[]> {
  const 客户ids = new Set<string>();
  const 沟通ids = new Set<string>();
  for (const r of 各条) {
    if (!r || typeof r !== "object") continue;
    const { customers, records } = r as { customers?: unknown; records?: unknown };
    if (Array.isArray(customers)) for (const c of customers as 存的客户卡[]) if (typeof c?.id === "string") 客户ids.add(c.id);
    if (Array.isArray(records)) for (const x of records as 存的引用[]) if (typeof x?.id === "string") 沟通ids.add(x.id);
  }
  // 同名序号表过一遍形状：旧样子（键是名字）整份丢掉，不带回浏览器
  各条 = 各条.map((r) => {
    if (!r || typeof r !== "object" || !("同名" in r)) return r;
    const { 同名, ...其余 } = r;
    return { ...其余, ...出同名({ 同名: 收同名表(同名) }) };
  });
  if (!客户ids.size && !沟通ids.size) return 各条;
  const 看得到客户 = new Set(
    (await 分段查([...客户ids], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true } }))).map((c) => c.id),
  );
  // 看得到的沟通 → 它挂在哪位客户名下（公海 / 别线要按客户判）
  const 沟通属于 = new Map<string, string>();
  let 沟通行: { id: string; customerId: string; ownerId: string }[] = [];
  if (沟通ids.size) {
    const 可见 = await 跨客户跟进可见条件(me);
    沟通行 = await 分段查([...沟通ids], (段) => prisma.followUp.findMany({ where: { AND: [{ id: { in: 段 } }, { customer: { deletedAt: null } }, ...(可见 ? [可见] : [])] }, select: { id: true, customerId: true, ownerId: true } }));
    for (const x of 沟通行) 沟通属于.set(x.id, x.customerId);
  }
  const 涉及客户 = [...new Set([...看得到客户, ...沟通属于.values()])];
  const 公海客户 = await 在公海的客户们(涉及客户);
  const 别线 = await 别线公海客户们(me, 涉及客户, 公海客户);
  // 沟通挂的项目在别线公海（T-0803）：别人写的收起，自己写的打码
  const 给看 = await 别线沟通给看(me, 沟通行, 公海客户);
  return 各条.map((r) => {
    if (!r || typeof r !== "object") return r;
    const o = r as { customers?: unknown; records?: unknown };
    return {
      ...o,
      ...(Array.isArray(o.customers)
        ? {
            customers: (o.customers as 存的客户卡[]).map((c) => {
              if (typeof c?.id !== "string" || !看得到客户.has(c.id)) return { id: typeof c?.id === "string" ? c.id : "", name: "", followStatus: "", 无权限: true };
              if (别线.has(c.id)) return { id: c.id, name: 公海名打码(typeof c.name === "string" ? c.name : "", true) };
              if (!公海客户.has(c.id)) return c;
              const { owner: _o, lastFollowAt: _l, ...其余 } = c;
              return { ...其余, name: 公海名打码(typeof c.name === "string" ? c.name : "", true) };
            }),
          }
        : {}),
      ...(Array.isArray(o.records)
        ? {
            records: (o.records as 存的引用[]).map((x) => {
              const 客户 = typeof x?.id === "string" ? 沟通属于.get(x.id) : undefined;
              if (typeof x?.id !== "string" || !客户 || 别线.has(客户) || 收起话(给看.get(x.id))) return { n: x?.n, id: typeof x?.id === "string" ? x.id : "", date: "", label: "", excerpt: "", 无权限: true };
              return (公海客户.has(客户) || 给看.get(x.id)?.打码) && typeof x.excerpt === "string" ? { ...x, excerpt: 公海文字打码(x.excerpt, true) } : x;
            }),
          }
        : {}),
    };
  });
}

export async function 读对话(id: string): Promise<{ id: string; title: string; messages: 历史消息[] } | null> {
  const me = await requireUser();
  if (await 正在切换视图()) return null;
  const c = await prisma.aiConversation.findFirst({
    where: { id, ownerId: me.id },
    select: {
      id: true,
      title: true,
      // 聊得很长的只取最近 200 条：刷新以后接着聊要的是后头那些（T-1865）
      messages: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200 },
    },
  });
  if (!c) return null;
  c.messages.reverse();
  const [标题行] = await 去掉标题里的ID([{ title: c.title }]);
  const 引用们 = await 引用按现在可见(c.messages.map((m) => 解析(m.refs)), { id: me.id, role: me.role });
  const 标带卡 = 有规矩("首页和外壳");
  const 建了 = 标带卡 ? await 认已建卡(me.id, c.messages.map((m) => 解析(m.refs)), c.messages.map((m) => m.createdAt)) : [];
  const 打 = await 名字打码器(me.id);
  const 出 = 打.深({
    id: c.id,
    title: 认不出也打(打, 标题行.title),
    messages: c.messages.map((m, i) => ({
      id: m.id,
      role: (m.role === "user" ? "user" : "assistant") as 历史消息["role"],
      text: m.text,
      model: m.model,
      ms: m.ms,
      steps: 解析(m.steps),
      refs: 引用们[i],
      createdAt: m.createdAt.toISOString(),
      ...(标带卡 && m.role !== "user" && 带过确认卡(解析(m.steps), 引用们[i]) ? { 带过卡: true } : {}),
    })),
  }, null, 打.全藏);
  // 打完码再挂（链接里只有编号）：写成了几张带几行，整轮的卡都写成了才不再说已失效（T-1449）
  if (建了.some(Boolean)) 出.messages = 出.messages.map((m, i) => (建了[i] ? { ...m, 已写入: 建了[i]!.已写入, ...(建了[i]!.全写了 ? { 带过卡: undefined } : {}) } : m));
  // 步骤明细和当场那份一致（库里存的就是当场给这个人看的）：步骤不带客户编号，再打一遍会把本人名下的也打了；电话整个是「藏」的人照打
  if (!打.全藏) 出.messages = 出.messages.map((m, i) => ({ ...m, steps: 解析(c.messages[i].steps) }));
  // 纯教练：以前落库的回答和步骤里可能还有沟通原文带的座机、微信号，回放时打掉（库里不动）；自己问的原话照旧（T-1209 丙）
  if (打.纯教练) {
    // 站内链接和编号先摘出来：编号里碰巧有「vx…」会被当成微信号，打了就点不开（带 7 位以上连号的照打，免得夹着号码混过去）
    const 打字 = (v: string) => v.split(/((?:\/[a-z-]+)+\/[\w-]{20,}|(?<![\w-])c[a-z0-9]{24}(?![\w-]))/).map((x, i) => (i % 2 && !/\d{7}/.test(x) ? x : 正文号打码(x))).join("");
    const 打串 = (k: string, v: unknown) => (typeof v === "string" && !/^(?:href|url|去)$|id$/i.test(k) ? 打字(v) : v);
    出.messages = 出.messages.map((m) => (m.role === "user" ? m : { ...m, text: 打字(m.text), steps: m.steps && JSON.parse(JSON.stringify(m.steps, 打串)) }));
  }
  return 出;
}

/** @param scope 在哪一页问的（lib/home-thread 的 scope）。不给 = 不知道，见 migrations/006 */
export async function 新建对话(标题 = "新对话", 标题前缀?: string | null, scope?: string | null): Promise<{ id: string }> {
  const me = await requireUser();
  const c = await prisma.aiConversation.create({
    data: { title: 取标题((await 去掉标题里的ID([{ title: 标题 }]))[0].title, 标题前缀), ownerId: me.id, scope: scope ?? null },
    select: { id: true },
  });
  return c;
}

/**
 * 答完一轮，落库。
 *
 * 没给 conversationId（或者给的那条不是自己的）就新开一条，标题取这一问——
 * 首页那个输入框永远能直接问，不该逼人先「新建对话」。
 * 返回落到了哪条，调用方据此把地址栏的 ?c= 对上。
 */
export async function 落一轮(input: {
  conversationId?: string | null;
  question: string;
  answer: string;
  model?: string | null;
  ms?: number | null;
  steps?: unknown;
  refs?: unknown;
  /** 问这一句时人在哪一页（「线索」）。首页不传 */
  标题前缀?: string | null;
  /**
   * 这一屏归哪儿：`home` 或 pathname（lib/home-thread 的 scope）。
   *
   * 只在**新建**那条对话时写进去，接着往已有对话里落的轮不改它——
   * 一条对话是在哪一页开的，之后不会变。
   * 和 `标题前缀` 的分工：前缀是给人看的字符串（能被重命名、会被截断），
   * 这一列才是键。见 migrations/006。
   */
  scope?: string | null;
  /** 停下的那条回答重新答过了：原地顶掉它（只认本人这条对话里 refs.停了 的那一行），不多出一轮 */
  换掉?: string;
}): Promise<{ conversationId: string; messageId?: string }> {
  const me = await requireUser();

  let id = input.conversationId ?? null;
  if (id) {
    const 有 = await prisma.aiConversation.count({ where: { id, ownerId: me.id } });
    if (!有) id = null;
  }
  if (!id) id = (await 新建对话(input.question, input.标题前缀, input.scope)).id;

  const 串 = (v: unknown) => (v == null ? null : JSON.stringify(v));
  // 函数式事务：数组式在托管版的工作区代理下会抛错（2026-10-02 排查 A3）
  const 答 = { text: input.answer, model: input.model ?? null, ms: input.ms ?? null, steps: 串(input.steps), refs: 串(input.refs) };
  const messageId = await prisma.$transaction(async (tx) => {
    let 行 = 是编号(input.换掉)
      ? (await tx.aiMessage.findFirst({ where: { id: input.换掉, conversationId: id, role: "assistant", refs: { contains: '"停了":true' } }, select: { id: true } }))?.id
      : undefined;
    if (行) await tx.aiMessage.update({ where: { id: 行 }, data: 答 });
    else {
      await tx.aiMessage.create({ data: { conversationId: id, role: "user", text: input.question } });
      行 = (await tx.aiMessage.create({ data: { conversationId: id, role: "assistant", ...答 }, select: { id: true } })).id;
    }
    await tx.aiConversation.update({ where: { id }, data: { lastAskedAt: new Date() } });
    return 行;
  });
  // 只有停下的那种要行号（之后可能被重新回答顶掉）
  return { conversationId: id, ...((input.refs as { 停了?: unknown } | undefined)?.停了 || input.换掉 ? { messageId } : {}) };
}

/** 浏览器传来的可能是空的：Prisma 把 undefined 当没写这个条件，会改到本人全部对话（T-0979） */
const 是编号 = (id: unknown) => typeof id === "string" && !!id;

export async function 重命名对话(id: string, 标题: string): Promise<{ ok: boolean }> {
  const me = await requireUser();
  if (!标题.trim() || !是编号(id)) return { ok: false };
  // 改名框里的初值可能是打过码的：星号照库里原标题还原再存（T-1099，同联系人、项目改名）
  const 原 = 标题.includes("*") ? await prisma.aiConversation.findFirst({ where: { id, ownerId: me.id }, select: { title: true } }) : null;
  const t = 名字打码还原(标题.trim(), 原?.title).slice(0, 60);
  const r = await prisma.aiConversation.updateMany({ where: { id, ownerId: me.id }, data: { title: t } });
  return { ok: r.count > 0 };
}

/**
 * 删一条对话。消息跟着级联删。
 *
 * 真删，不是归档：这是自己的对话，人说删就是删。**不记操作日志**——
 * 那张表是给团队追溯业务改动的，而这里没有别人要追溯的东西。
 */
export async function 删除对话(id: string): Promise<{ ok: boolean }> {
  const me = await requireUser();
  if (!是编号(id)) return { ok: false };
  const r = await prisma.aiConversation.deleteMany({ where: { id, ownerId: me.id } });
  // 本来就没有的（别的标签页先删了）也算删好；还在的是别人的，删不掉
  return { ok: r.count > 0 || (await prisma.aiConversation.count({ where: { id } })) === 0 };
}
