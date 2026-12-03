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
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 分片 } from "@/lib/sql-chunk";
import { chatJSON } from "@/lib/llm";
import { dayjs, 现在带周几 } from "@/lib/utils";
import { formatTimeline } from "@/lib/ai-context";
import { scheduleValue, scheduleOrder, earliestScheduled } from "@/lib/schedule-date";
import { getBusiness } from "@/lib/business";
import { statusLabel } from "@/lib/business-config";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 公海文字打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 逐个号码 } from "@/lib/enterprise/notice-mask";
import { 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 企业版 } from "@/lib/enterprise/switch";
import { 本套位置, 字典of } from "@/lib/project/nodes";
import { 后售项目们 } from "@/lib/project/after-sale";
import { 显示节点名 } from "@/lib/project/stage-dict";
import { 是历史分析, 是仅记录用 } from "@/lib/project/system-created";
import { 计量回执, 计量调用, 预估点数 } from "@/lib/enterprise/credit-meter";
import type { 授权状态 } from "@/lib/license";

export type 战前速览 = {
  一句话现状: string;
  上次聊到: string;
  对方关注点: string[];
  这次建议问: string[];
  风险提醒: string[];
  依据记录ids: string[];
};
export type 战前速览回执 = { ok: true; 速览: 战前速览 } | { ok: false; error: string };
export type 战前速览入参 = { customerId?: string; projectId?: string };

/** 每个数组字段最多留几条、每条最多多少字（模型啰嗦也不往界面倒） */
const 条数上限 = { 对方关注点: 5, 这次建议问: 5, 风险提醒: 3 } as const;
const 句长 = 120;
const 跟进条数 = 20;
const 项目最多 = 5;

const 拒话 = "找不到这位客户或项目，或你没有权限查看";

/** 联系方式的值抹掉：号码（含公海码样子）、邮箱、「微信：xxx」这类账号。占位符不带任何原值 */
export function 抹联系方式<T extends string | null | undefined>(s: T): T {
  if (!s) return s;
  let 出: string = 逐个号码(s, () => "[号码]");
  出 = 出.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[邮箱]");
  出 = 出.replace(/((?:微信号?|wechat|weixin|wx|whatsapp|line|skype|qq)\s*[:：=是]?\s*)[A-Za-z0-9][-_A-Za-z0-9]{4,}/gi, "$1[账号]");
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

/**
 * 生成战前速览。userId = 发起人（server action 传当前登录人）；整段按他的范围查，看不到就拒。
 * 计量：计量模式（点数）下冻结 / 结算一笔「ai-prebrief」，非计量（c2 现状）不碰账本；点数不足等错转成 { ok:false, error }。
 * `授权状态` 只给测试注入，生产不传。
 */
export async function 生成战前速览(input: 战前速览入参, userId: string, 选项: { 授权状态?: 授权状态 } = {}): Promise<战前速览回执> {
  const 客户id = typeof input?.customerId === "string" ? input.customerId.trim() : "";
  const 项目id = typeof input?.projectId === "string" ? input.projectId.trim() : "";
  if (!客户id && !项目id) return { ok: false, error: "请先选择客户或项目" };
  if (客户id.length > 200 || 项目id.length > 200) return { ok: false, error: "请求格式不正确，请重新选择" };
  if (!userId) return { ok: false, error: "请先登录" };
  return 计量回执(
    计量调用({ 入口: "ai-prebrief", 用户: userId, 预估点数: 预估点数["ai-prebrief"], 授权状态: 选项.授权状态 }, () =>
      以谁的身份(userId, () => 生成(客户id, 项目id, userId)),
    ),
  );
}

async function 生成(客户id: string, 项目id: string, userId: string): Promise<战前速览回执> {
  const b = await getBusiness();
  // 先按项目找（带限定的 prisma：看不到的项目 = 查不到）
  const 项目本体 = 项目id
    ? await prisma.project.findUnique({
        where: { id: 项目id },
        select: { id: true, name: true, customerId: true, ownerId: true, phase: true, node: true, result: true, contactId: true, nextStepAt: true, nextStepText: true, pooledAt: true, source: true, expectedDealAt: true, painPoints: true },
      })
    : null;
  if (项目id && !项目本体) return { ok: false, error: 拒话 };
  if (项目本体 && 客户id && 项目本体.customerId !== 客户id) return { ok: false, error: 拒话 };
  const cid = 项目本体?.customerId ?? 客户id;

  const 可见跟进 = await 客户跟进可见条件({ id: userId }, cid);
  const 项目线 = 项目本体 ? [{ projectNode: null }, { projectNode: { projectId: 项目本体.id } }] : null;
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
      plans: { where: { done: false }, select: { subject: true, plannedAt: true, plannedOn: true, method: true } },
      followUps: {
        where: { AND: [...(可见跟进 ? [可见跟进] : []), ...(项目线 ? [{ OR: 项目线 } as Prisma.FollowUpWhereInput] : [])] },
        orderBy: { occurredAt: "desc" },
        take: 跟进条数,
        select: { id: true, type: true, title: true, content: true, occurredAt: true, duration: true, owner: { select: { name: true } }, source: { select: { text: true } } },
      },
    },
  });
  if (!customer) return { ok: false, error: 拒话 };

  const 公 = (await 在公海的客户们([customer.id])).has(customer.id);
  const 净 = <T extends string | null | undefined>(x: T): T => 抹联系方式(公海文字打码(x, 公));

  // 项目：按项目点进来给这一个，按客户点进来给最近动过的几个进行中的
  const 项目行 = 项目本体
    ? [项目本体]
    : await prisma.project.findMany({
        where: { customerId: customer.id, result: null, ...(企业版() ? { pooledAt: null } : {}) },
        orderBy: { updatedAt: "desc" },
        take: 项目最多,
        select: { id: true, name: true, customerId: true, ownerId: true, phase: true, node: true, result: true, contactId: true, nextStepAt: true, nextStepText: true, pooledAt: true, source: true, expectedDealAt: true, painPoints: true },
      });
  const 展示项目 = 项目行.filter((p) => !是历史分析(p) && !是仅记录用(p) || 项目本体?.id === p.id);
  const 后售们 = 展示项目.length ? await 后售项目们(展示项目.map((p) => ({ ...p, customerId: customer.id }))) : new Set<string>();
  const 字典 = 字典of(企业版());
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

  if (customer.followUps.length === 0 && !项目们.length) return { ok: false, error: "还没有沟通记录和项目，暂时没有可速览的内容" };

  const followUps = customer.followUps.map((f) => ({ ...f, title: 净(f.title), content: 净(f.content), source: f.source ? { ...f.source, text: 净(f.source.text) } : f.source }));
  const 编号表 = new Map<number, string>(followUps.map((f, i) => [i + 1, f.id]));
  const timeline = followUps.length ? formatTimeline(followUps, { numbered: true }) : "（还没有沟通记录）";

  const 人名 = (c: 联系人读) => `${c.name}${c.position ? `（${c.position}）` : ""}`;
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
          const 角 = 角色行.filter((r) => r.projectId === p.id).map((r) => `${人名(r.contact)}：${角色字(r.roles) || "未标角色"}${r.stance ? `，立场${r.stance}` : ""}`);
          const 主 = p.contactId ? customer.contacts.find((c) => c.id === p.contactId) : null;
          return [
            `- 项目「${净(p.name)}」：${p.phase} / ${p.节点显示}${p.result ? `（结局：${p.result}）` : "（进行中）"}`,
            p.pooledAt ? "  在公海" : null,
            `  上次承诺 / 下一步：${p.nextStepText ? 净(p.nextStepText) : "（没记）"}${p.nextStepAt ? `，约定 ${dayjs(p.nextStepAt).format("YYYY-MM-DD")}` : ""}`,
            p.expectedDealAt ? `  预计成交：${dayjs(p.expectedDealAt).format("YYYY-MM-DD")}` : null,
            p.painPoints ? `  痛点：${净(p.painPoints).slice(0, 200)}` : null,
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
    ? customer.tasks.map((t) => `- ${净(t.title)}${t.dueAt ? `（截止 ${dayjs(scheduleValue(t.dueAt, t.dueOn)).format(t.dueOn ? "MM-DD" : "MM-DD HH:mm")}）` : ""}`).join("\n")
    : "（无）";
  const 计划 = earliestScheduled(customer.plans, (p) => scheduleOrder(p.plannedAt, p.plannedOn), 1)[0];

  const prompt = `现在时间：${现在带周几()}
你要为销售生成见${b.customer}或打电话前的「战前速览」，让他一分钟内看明白现状、该问什么。

【${b.customer}】${净(全称或显名(customer))}${customer.school ? `（${净(customer.school)}）` : ""}
负责人：${customer.salesOwner.name}；跟进状态：${statusLabel(b, customer.followStatus)}；决策状态：${statusLabel(b, customer.decisionStatus)}
备注：${净(customer.remark) || "（无）"}

【${b.customer}的联系人（只有姓名和职位，没有联系方式）】
${联系人块}

【项目】
${项目块}

【未完成待办】
${待办块}

【下次跟进计划】
${计划 ? `${dayjs(scheduleValue(计划.plannedAt, 计划.plannedOn)).format(计划.plannedOn ? "YYYY-MM-DD" : "YYYY-MM-DD HH:mm")} ${计划.method}：${净(计划.subject)}` : "（未安排）"}

【沟通时间线（新→旧，最近 ${followUps.length} 条，每条前面的 [编号] 是引用号）】
${timeline}

请输出严格 JSON：
{
  "一句话现状": "现在处在哪个阶段、卡在哪，40 字以内",
  "上次聊到": "上一次沟通聊了什么、对方怎么说、我方答应了什么（上次承诺），80 字以内；没有沟通记录就写「还没有沟通记录」",
  "对方关注点": ["对方反复提到或在意的点，0~5 条，每条 30 字以内"],
  "这次建议问": ["这次见面或通话建议问 / 推进的问题，3~5 条，每条 40 字以内，具体可执行"],
  "风险提醒": ["风险信号（久未联系、承诺逾期、对方态度转冷、关键人没接触到等），0~3 条，每条 40 字以内；没有就给空数组"],
  "依据记录ids": [上面时间线里你实际引用的 [编号] 数字，如 [1, 3]]
}

规则：只基于上面提供的内容，禁止编造；没有依据的字段宁可给空数组；用口语化中文；不要输出任何电话、邮箱、微信号等联系方式（上面也没有给）。`;

  let raw: unknown;
  try {
    raw = await chatJSON(prompt, { timeoutMs: 120_000, feature: "brief" });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "战前速览生成失败，请稍后重试" };
  }
  const 速览 = 校验速览(raw, 编号表);
  if (!速览) return { ok: false, error: "战前速览生成失败（AI 返回的格式不对），请稍后重试" };
  return { ok: true, 速览 };
}
