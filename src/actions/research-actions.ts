"use server";

/**
 * 背调卡上那几个按钮背后的动作。**AI 不自己写库**（10-14 用户定：增删改查不靠 AI），
 * 这里每一个都是人点了按钮才调。
 *
 *   背调价目        开跑前问一句：这台机器能不能背调、扣几次、还剩几次（确认卡上那句「背调要 60 次，你还剩 N 次」）
 *   存背调到客户    存成那位客户时间线上的一条「其他记录」，标题以「背调｜」开头，正文是整份报告 + 来源链接
 *   新建客户并存背调 公司还不在 CRM 里：按查到的名字 / 国家 / 联系方式建档，再存报告
 *   找同名客户      「存进客户」先看看库里是不是已经有这家，有就让人选，不自己猜着合并
 *   最近背调        客户详情页那块「背调」：最近一次的标题、时间、正文
 *   认号码动作      只有人名 + 电话时，开跑前在本机判号码（哪国、手机还是固话）：不联网、不花钱、不扣次数
 *
 * 企业版（2026-11-12）：存进客户改存 EntCustomerResearch（ent-store.ts），不写跟进、不进沟通记录、不动客户资料；
 * 客户页发起的跑完自动存（stream.ts）。价目按每人每天的次数说（ent-limits.ts）。下面「为什么存成跟进」那段只管别的版本。
 *
 * 为什么存成跟进记录而不是新开一张表：跟进记录团队版本来就同步，老版本的同事那边也照样显示
 * （「其他记录」类型）；新开一张表要改同步协议、要等所有人升级。
 * 报告正文由这里按状态重新生成（report.ts），不收浏览器交上来的文字。
 */
import type { 名称挡, 确认单位名 } from "@/lib/enterprise/customer-name-rule";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 不挂项目也能存 } from "@/lib/biz-core/follow-needs-project";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 选通道 } from "@/lib/research/channel";
import { 认背调状态 } from "@/lib/research/state";
import { 报告文本, 背调标题 } from "@/lib/research/report";
import { 读最近背调, type 最近背调结果 } from "@/lib/research/latest";
import { 认号码, type 号码信息 } from "@/lib/research/person";
import { 有规矩 } from "@/lib/house-rules";
import { 无卡撞说法 } from "@/lib/enterprise/dupe-say";
import { 要判市场 } from "@/lib/enterprise/market-judge-entry";
import { 背调要先判话 } from "@/lib/biz-core/market-judge-core";
import { 是业务线 } from "@/lib/biz-core/assign-line";
import { 客户背调开着, 背调未开话 } from "@/lib/research/ent-switch";
import { 客户背调挡, 存企业背调, 校真实性, 最近企业背调, 能发起客户背调, type 企业上次背调, type 收起的背调 } from "@/lib/research/ent-store";
import { 今天还剩, 客户在跑, 每人每天背调上限 } from "@/lib/research/ent-limits";
import { 权限组织 } from "@/lib/biz-core/org";
import { 别线公海只读 } from "@/lib/biz-core/pool-line-view";
import { 正在切换视图 } from "@/lib/biz-core/view-as";
import { 只读客户 } from "@/lib/team-scope";
import { defaultClient } from "@/lib/prisma";

export async function 背调价目(): Promise<{ 可用: true; 扣次: number; 还剩: number | null; 模拟: boolean; 每日上限?: number } | { 可用: false; 原因: string }> {
  const me = await requireUser();
  if (有规矩("麦麦") && !(await 客户背调开着())) return { 可用: false, 原因: 背调未开话 };
  const r = await 选通道();
  if (!r.ok) return { 可用: false, 原因: r.error };
  // 企业版：一次扣 1 次，还剩 = 今天还能背调几次（每人每天，客户页和首页合计）
  if (有规矩("麦麦")) return { 可用: true, 扣次: 1, 还剩: await 今天还剩(me.id), 模拟: r.通道.名 === "模拟", 每日上限: 每人每天背调上限 };
  // 扣几次、还剩几次都问服务器（扣几次是服务器的配置，改价不用等发版）。自己填了 Key 的也照扣，所以不看本机的计次
  try {
    const p = await r.通道.价目();
    return { 可用: true, 扣次: p.扣次, 还剩: p.还剩, 模拟: r.通道.名 === "模拟" };
  } catch (e) {
    return { 可用: false, 原因: e instanceof Error ? e.message : "问不到背调的价目，稍后再试" };
  }
}

export async function 认号码动作(电话: string): Promise<号码信息 | null> {
  await requireUser();
  return typeof 电话 === "string" ? 认号码(电话.slice(0, 40)) : null;
}

export async function 存背调到客户(customerId: string, 状态原始: unknown): Promise<{ ok: true; id: string; 存成?: "背调" | "跟进" } | { ok: false; error: string }> {
  const me = await requireUser();
  const s = 认背调状态(状态原始);
  if (!s || !s.done) return { ok: false, error: "这份背调还没跑完，等它跑完再存" };
  if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要存到哪位客户？" };
  // 企业版：存进背调表（不写跟进）；能编辑这位客户的人才能存，同发起
  if (有规矩("麦麦")) {
    if (!(await 客户背调开着())) return { ok: false, error: 背调未开话 };
    const 挡 = await 客户背调挡(me, customerId);
    if (挡) return { ok: false, error: 挡 };
    // 真实性是浏览器交上来的：灯和总字服务端按项重算、完整号码换尾号（ent-store.ts 校真实性），不照单全收
    await 存企业背调(me, customerId, { ...s, 真实性: 校真实性(s.真实性), 目标: { ...s.目标, customerId } });
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, id: customerId, 存成: "背调" };
  }
  // 背调结果存档不是和客户的沟通：客户定了仍可只挂客户（11-17 沟通必须挂项目的例外，lib/project/follow-needs-project.ts）
  const r = await 不挂项目也能存(() => saveFollowUp({
    customerId,
    type: "OTHER",
    title: 背调标题(s).slice(0, 120),
    content: 报告文本(s),
    status: "已完成",
    occurredAt: new Date().toISOString(),
  }));
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, id: customerId };
}

/** 查到的「公开联系方式」那一格里认出邮箱和电话；认不出就空着，人在表单里补 */
/** 同时带一格 要先判（市场判定开着且我是要判的人）：「存进客户」卡据此不摆「新建客户并存入」，改摆一句请去「新增客户」 */
export async function 认联系方式(s: string | undefined): Promise<{ email: string; phone: string; 要先判?: boolean }> {
  const t = s ?? "";
  const email = t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0] ?? "";
  const phone = t.match(/\+?\d[\d\s()-]{6,}\d/)?.[0]?.replace(/[\s()-]/g, "") ?? "";
  const me = await requireUser();
  return { email, phone, ...((await 要判市场(me.id)) ? { 要先判: true } : {}) };
}

export async function 新建客户并存背调(
  input: { name: string; country?: string; email?: string; phone?: string; 确认单位名?: 确认单位名 },
  状态原始: unknown,
): Promise<{ ok: true; id: string } | 名称挡> {
  const me = await requireUser();
  // 开关关着先拦：不然客户建出来了、报告存不上（存背调到客户 里也判，这里是不留半截）
  if (有规矩("麦麦") && !(await 客户背调开着())) return { ok: false, error: 背调未开话 };
  // 市场判定开着、我是要判的人：这里建不了（没有判定那一格），请他去「新增客户」建；不要判的人和开关关着照旧
  if (await 要判市场(me.id)) return { ok: false, error: 背调要先判话 };
  const s = 认背调状态(状态原始);
  if (!s || !s.done) return { ok: false, error: "这份背调还没跑完，等它跑完再存" };
  const 官网 = s.fields.site?.value;
  // 「德国·汉堡」「Germany, Hamburg」只要国家那一截；国家的规整（中文名）交给 saveCustomer 里的 认国家
  const 国家 = (input.country ?? s.fields.country?.value ?? "").split(/[·,，、/]/)[0].trim();
  // 企业版客户业务线必填（M-必填-13）：这里没有这一格，同首页建档卡——跟我自己的内贸 / 外贸，我没设线就「暂不分配」，要改到客户编辑里改
  const 我的线 = 有规矩("麦麦") ? (await prisma.entMember.findUnique({ where: { userId: me.id }, select: { line: true } }))?.line : undefined;
  /*
    E-260（客户「客户没有电话这一说法」）只管电话：电话照旧交给 saveCustomer（企业版新建时落到主联系人），
    邮箱照旧写客户档案（审查 13：原来跟着把邮箱也挪去主联系人，超出需求，撤回）
  */
  const 建 = await saveCustomer({
    ...(有规矩("麦麦") ? { 企业资料: { bizLine: 是业务线(我的线) ? 我的线 : "暂不分配" } } : {}),
    name: (input.name || s.目标.name).trim(),
    确认单位名: input.确认单位名,
    phone: (input.phone ?? "").trim(),
    school: null,
    grade: null,
    major: null,
    followStatus: "待跟进",
    decisionStatus: "了解中",
    expectedSignAt: null,
    remark: 官网 ? `官网 ${官网}` : null,
    // 谁背调的归谁：和人在表单里新建时默认选自己一样（团队版里不会挂到别人名下）
    salesOwnerId: me.id,
    channelId: null,
    referrerCustomerId: null,
    extra: { country: 国家 || null, email: (input.email ?? "").trim() || null, source: "AI 背调" },
  });
  // 「存进客户」那里只显示一行字、没有确认卡：撞上已有客户用不提确认卡的说法（T-0758）
  if (!建.ok) return { ok: false, error: 无卡撞说法(建), ...(建.名称确认 ? { 名称确认: 建.名称确认 } : {}) };
  const 存 = await 存背调到客户(建.id, s);
  return 存.ok ? { ok: true, id: 建.id } : { ok: false, error: `客户建好了，但报告没存上：${存.error}` };
}

/** 名字像的前 5 位（包含关系，不分大小写）。看不到的人本来就查不到（prisma 按当前用户限定） */
export async function 找同名客户(name: string): Promise<{ id: string; name: string }[]> {
  await requireUser();
  const 词 = (name ?? "").trim().replace(/\s+(gmbh|ltd|limited|inc|llc|co\.?|corp\.?|s\.?a\.?|b\.?v\.?|ag|plc)\.?$/i, "").slice(0, 60);
  if (词.length < 2) return [];
  // Customer.updatedAt 索引（迁移 20261220100000）会影响本句：常见字（命中多）顺索引倒着走更快，生僻字（命中少、要走完索引）正式库副本实测 7 → 22 ms，可接受
  return prisma.customer.findMany({ where: { name: { contains: 词 } }, select: { id: true, name: true }, take: 5, orderBy: { updatedAt: "desc" } });
}

export async function 最近背调(customerId: string): Promise<最近背调结果> {
  const me = await requireUser();
  // 别线公海客户只给名（P-公海-21）：报告不给
  if (await 别线公海只读(me, customerId)) return null;
  return 读最近背调(me, customerId);
}

/**
 * 企业版客户详情左栏的背调卡（2026-11-12）：上次背调（最新一行）、这位客户现在有没有人在跑、我能不能发起。
 * 看不到这位客户的什么都拿不到
 */
export async function 企业客户背调(customerId: string): Promise<{ 上次: 企业上次背调 | 收起的背调 | null; 在跑: { 谁: string; 我: boolean; at: string } | null; 能发起: boolean }> {
  const me = await requireUser();
  if (!有规矩("麦麦") || typeof customerId !== "string" || !customerId || (await 别线公海只读(me, customerId))) return { 上次: null, 在跑: null, 能发起: false };
  const c = await defaultClient.customer.findUnique({ where: { id: customerId }, select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } });
  const 上次 = c ? await 最近企业背调(me, customerId) : null;
  const 锁 = c ? 客户在跑(customerId) : null;
  const 能 = !!c && (await 客户背调开着()) && !(await 正在切换视图()) && !(await 只读客户(defaultClient, c)) && 能发起客户背调(me, { salesOwnerId: c.salesOwnerId, 在公海: !!c.pool }, await 权限组织());
  return { 上次, 在跑: 锁 ? { 谁: 锁.userName, 我: 锁.userId === me.id, at: new Date(锁.at).toISOString() } : null, 能发起: 能 };
}
