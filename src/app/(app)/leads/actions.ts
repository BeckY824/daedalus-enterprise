"use server";

import { 首条沟通闸 } from "@/lib/enterprise/follow-contact-gate"; import { 记成进程话, type 缺联系人 } from "@/lib/enterprise/follow-contact-gate-words"; import { 照原样搬 } from "@/lib/enterprise/name-restore";
import { 带出下一步 } from "@/lib/enterprise/follow-next-step";
import { 只用项目挡老入口 } from "@/lib/enterprise/project-only";
import { hasVisibleText } from "@/lib/form-validation";
import { 新建客户名必填话 } from "@/lib/enterprise/fullname-hint";
import { 判客户名, 核客户名, 已确认单位名话, type 确认单位名 } from "@/lib/enterprise/customer-name-rule";

import { 规整外贸档案 } from "@/lib/customer-extra";
import { 写外贸档案 } from "@/lib/customer-extra-db";

import { revalidatePath } from "next/cache";
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部, 看得到, 限定的我, 读的我 } from "@/lib/team-scope";
import { 认回打码号, 查电话, 录入电话, 号键 } from "@/lib/phone";
import { 同号条件, 分机留存起 } from "@/lib/phone-dedupe";
import { 同邮箱条件 } from "@/lib/email-dedupe";
import { 线索邮箱占着, 邮箱没带话 } from "@/lib/enterprise/lead-email";

/** 外贸线索没有电话时拿来认人的邮箱（格式对才算）；有电话、或不是外贸，返回 null */
function 线索认人邮箱(lead: { phone: string | null; email: string | null }, 外贸: boolean): string | null {
  if (!外贸 || lead.phone?.trim()) return null;
  const r = 规整外贸档案({ email: lead.email });
  return r.ok && r.data.email ? r.data.email : null;
}
import { 版本冲突, 版本条件 } from "@/lib/edit-version";
import { requireUser } from "@/lib/auth";
import { LEAD_STATUSES } from "@/lib/constants";
import { recordAudit, type Actor } from "@/lib/audit";
import { getBusiness } from "@/lib/business";
import { 线索转档案 } from "@/lib/lead-convert";
import { 有规矩 } from "@/lib/house-rules";
import { 自建不接收问题 } from "@/lib/enterprise/receive-create";
import { 公海线索先领取话 } from "@/lib/project-core/pool-rules";
import { 公海客户要先领取 } from "@/lib/enterprise/pool-customer-guard";
import { 公海名打码 } from "@/lib/pool-phone-mask"; import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 真删挡 } from "@/lib/enterprise/soft-delete";
import { 认跟进方式 } from "@/lib/enterprise/dict";
import { 线索建项目 } from "@/lib/project/from-lead";
import { 系统建项目分配方式 } from "@/lib/project/self-assign-mode";
import { 规整沟通, type 向导跟进 } from "@/lib/project/wizard";
import { type 规整好的沟通 } from "@/lib/project-core/wizard";
import { 超上限 } from "@/lib/project/db";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 客户存了推项目 } from "@/lib/project/auto-advance";
import { 项目变了重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 规则开着 } from "@/lib/enterprise/rules"; import { 挡缺手机号 } from "@/lib/enterprise/wa-need-phone";
import { 读组织, 权限组织 } from "@/lib/enterprise/org";
import { 被新建限角色拦, 角色不能新建话 } from "@/lib/enterprise/permissions";
import { 能分配 } from "@/lib/enterprise/lead-assign";
import { 线索附件转给联系人 } from "@/lib/attachments";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 全公司查号 } from "@/lib/enterprise/contact-dedupe";
import type { Prisma } from "@/generated/prisma";
import { 客户名拆人名 } from "@/lib/enterprise/contact-name-from-customer";
import { 记卡记号 } from "@/lib/enterprise/ai-card-once";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 带客户编号 } from "@/lib/customer-no";
import { 记主客户挂靠 } from "@/lib/enterprise/contact-main-link";

/**
 * 企业版「线索分配和配额」开着时，负责人只能经「分配」换（F2，10-25 实测）：编辑、新建里随手改负责人
 * 不查接手人角色、不查配额、不查谁能分，也不记分配。返回挡下的话；null = 照常存
 */
async function 改负责人不给(user: { id: string; role: string }, 原负责人: string | null | undefined, 新负责人: string): Promise<string | null> {
  if (新负责人 === 原负责人) return null;
  if (!(await 规则开着("线索分配"))) return null;
  return 能分配(await 读组织(), user)
    ? "改负责人请用线索列表里的「分配」：会查接手人的角色、配额，并记进分配记录"
    : "只有总管理、销售管理、市场管理能分配线索";
}

export async function saveLead(input: {
  id?: string;
  name: string;
  contact?: string | null;
  phone?: string | null;
  email?: string | null;
  industry?: string | null;
  source: string;
  status: string;
  remark?: string | null;
  ownerId?: string | null;
  /** 打开编辑框那一刻的 updatedAt。给了就当闸门：期间有人改过不盖掉（排查 D3） */
  版本?: string | null;
}) {
  const user = await requireUser();
  // 1212A-71（E-1251）：「新建客户限角色」开着，角色不在 销售 / 渠道运营 / 项目运营 里的不能新建线索（只管新建，编辑不拦；关着一行不动）。
  // 放在 只用项目挡老入口 前面：企业版这个入口本来整个拒，先说角色这句，免得以后老入口放开时漏拦
  if (!input.id && 被新建限角色拦(user, await 权限组织())) return { ok: false as const, error: 角色不能新建话 };
  // 企业版只用项目：老线索表不再写（X-88，审核 11-18 权限 P1-9）
  const 老入口 = await 只用项目挡老入口("线索");
  if (老入口) return { ok: false as const, error: 老入口 };
  // 名字只有空格不收（第二轮 r2-data：原来存出一条没有名字的）
  if (!hasVisibleText(input.name)) return { ok: false as const, error: "请填写线索名称" };
  if (!LEAD_STATUSES.includes(input.status as (typeof LEAD_STATUSES)[number])) {
    return { ok: false as const, error: `线索状态「${input.status}」不是合法取值` };
  }
  // 来源不再预填（审查 M13）：没选就是数据库默认的「其他」，三套预设里都有这一项
  input = { ...input, source: input.source?.trim() || "其他" };
  /*
    没改过的旧来源照样放行（排查 D5）：设置里换了预设、删了某个来源以后，
    带着旧来源的线索连改个备注都存不了，报「不是合法取值」。新选的来源才必须在当前列表里。
  */
  const 原 = input.id ? await prisma.lead.findUnique({ where: { id: input.id }, select: { source: true, phone: true, ownerId: true } }) : null;
  const 原来源 = input.id ? 原?.source : null;
  /*
    共享试用区的线索页给的是打码号码（2026-10-02 排查 A6）：交回来的正是原号打码的样子就认回原号；
    别的带 * 的（AI 卡照抄的打码号）不收——星号进库就再也找不回真号
  */
  const 号 = 认回打码号(input.phone?.trim() || null, 原?.phone);
  if (号 && 号.includes("*")) return { ok: false as const, error: "电话里不能有 *" };
  /*
    未改的历史号码与准确打码返回保持原文；只规范新填写/更改的号码。
    号码以外的字（字母、「微信同号」、第二个号）不再截掉、原文悄悄塞进备注（11-17 复盘第 4 类）：整格拦下，说清为什么（录入电话）
  */
  const 电话 = 号 === 原?.phone ? { ok: true as const, phone: 号 ?? "" } : 录入电话(号, { 必填: false });
  if (!电话.ok) return { ok: false as const, error: 电话.error, 字段: "phone" as const };
  input = { ...input, phone: 电话.phone, remark: input.remark?.trim() || "" };
  /*
    来源能选也能填（2026-10-02 用户定）：不在业务配置列表里的也收——没有程序按来源的值去判断什么，
    人手上的说法（「视频号直播间」「老板朋友圈」）只让选等于逼他挑一个不对的。只限个长度
  */
  if (input.source.length > 30) return { ok: false as const, error: "线索来源太长了，30 个字以内" };
  const data = {
    name: input.name.trim(),
    contact: input.contact || null,
    phone: input.phone || null,
    email: input.email || null,
    industry: input.industry || null,
    source: input.source,
    status: input.status,
    remark: input.remark || null,
    ownerId: input.ownerId || user.id,
  };
  // 新建、没人管的线索，原负责人都当作「我」：建给自己、认领照常，给别人要走分配
  const 不给 = input.id && !原 ? null : await 改负责人不给(user, 原?.ownerId ?? user.id, data.ownerId);
  if (不给) return { ok: false as const, error: 不给 };
  // 企业版新建：号码已在有人跟的客户上 = 同号再次录入，来源和备注写进现有项目、不另建线索；公海、占位、停用的照常建
  if (有规矩("线索分配") && !input.id) {
    for (const 号 of [验号码("手机号", data.phone ?? ""), 验号码("邮箱", data.email ?? "")]) {
      if (!号.ok) continue;
      const 协同 = await 同号再次录入(user, 号, { 入口: "新建线索", 来源: data.source, 内容: data.remark });
      if (协同.走) return { ok: false as const, error: 协同.反馈, 同号协同: true as const };
    }
  }
  // T-0222 余项：关了接收的人不能新建负责人是自己的线索（同号协同之后、写库之前判：关着的人录已有人跟的号，只记一笔）
  const 自建挡 = input.id ? null : await 自建不接收问题(user.id, data.ownerId);
  if (自建挡) return { ok: false as const, error: 自建挡 };
  // 新建的线索编号：企业版名片建档拿它挂名片原图（联系人附件）
  let 新id: string | undefined;
  if (input.id) {
    const 写了 = await prisma.lead.updateMany({ where: { id: input.id, ...版本条件(input.版本) }, data });
    if (写了.count === 0) return { ok: false as const, error: 原来源 === undefined ? "这条线索已经不在了（可能已删除）" : 版本冲突 };
    await recordAudit({
      user, action: "update", entity: "Lead", entityId: input.id,
      summary: `修改线索「${data.name}」：${data.source} · ${data.status}`,
      detail: { 名称: data.name, 来源: data.source, 状态: data.status, 联系人: data.contact, 电话: data.phone },
    });
  } else {
    // T-1361：AI 建客户卡的记号和线索同一事务
    const l = await prisma.$transaction(async (tx) => {
      const l = await tx.lead.create({ data });
      await 记卡记号(tx, user.id, { 记录: l.id, 客户: "", 种类: "线索" });
      return l;
    });
    新id = l.id;
    await recordAudit({
      user, action: "create", entity: "Lead", entityId: l.id,
      summary: `新建线索「${data.name}」：${data.source} · ${data.status}`,
      detail: { 名称: data.name, 来源: data.source, 状态: data.status, 联系人: data.contact, 电话: data.phone },
    });
  }

  revalidatePath("/leads");
  revalidatePath("/dashboard");
  return { ok: true as const, id: input.id ?? 新id };
}

export async function deleteLeads(ids: string[]) {
  const me = await requireUser();
  // 企业版：线索是真删、没有回收站，只给系统管理员（V3.5.1）
  const 挡 = await 真删挡(me);
  if (挡) return { ok: false as const, error: 挡 };
  const 待删 = await prisma.lead.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const res = await prisma.lead.deleteMany({ where: { id: { in: ids } } });
  if (res.count) {
    await recordAudit({
      user: me, action: "delete", entity: "Lead",
      summary: `删除 ${res.count} 条线索：${待删.map((l) => l.name).join("、")}`,
      detail: 待删,
    });
  }
  revalidatePath("/leads");
  return { ok: true as const, deleted: res.count };
}

/**
 * 企业版开了项目模式：转化时顺手建项目（10-25 F6，lib/project/from-lead.ts）。负责人是别人时先按持有上限查一遍，
 * 规则要在事务外读（事务里读设置会卡住）。返回 null = 不建；{ error } = 超上限或首条跟进不对，转化整个不做。
 * 首条跟进必带（10-26 验收 #13），和建档向导同一套规整：开了超时回收要填下一步时间，没开时选填
 */
async function 转项目前查(b: { projectMode?: boolean }, me: { id: string }, ownerId: string, 跟进: 向导跟进 | undefined, 号: { phone: string | null; customerId?: string }): Promise<null | { 建: true; 跟进: 规整好的沟通; 联系人Id?: string | null; 记进程?: boolean } | { error: string; 缺手机号?: true; 缺联系人?: 缺联系人 }> {
  if (!有规矩("线索分配") || b.projectMode !== true) return null;
  if (!跟进 || typeof 跟进 !== "object") return { error: "转成项目要记一条首条跟进：这次和对方聊了什么" };
  const 规则 = await 生效组织规则();
  const 要下一步 = 规则.超时回收.开;
  const 认 = await 认跟进方式(跟进);
  if ("error" in 认) return 认;
  const 好 = 规整沟通(认, { 要下一步, 叫法: "首条" });
  if ("error" in 好) return 好;
  const 缺号 = await 挡缺手机号({ 沟通: 好, 记录人: me.id, customerId: 号.customerId, 新项目: { ownerId }, 新号们: [{ 类型: "手机号", 值: 号.phone }] }); if (缺号) return 缺号; if (ownerId !== me.id) {
    const 超 = await 超上限(prisma, 规则, ownerId, { phase: "线索", result: null });
    if (超) return { error: 超 };
  }
  // 沟通须有联系人（T-0727）：新建客户的不挡（建得出联系人就带上，建不出就记进程，线索建项目里定）；挂已有客户的几位认不出才让人点
  if (!号.customerId) return { 建: true, 跟进: 好 };
  const 首联 = await 首条沟通闸(号.customerId, 好.type, 跟进);
  if (!首联.ok) return { error: 首联.error, 缺联系人: 首联.缺联系人 };
  return { 建: true, 跟进: 好, 联系人Id: 首联.contactId, 记进程: 首联.记进程 };
}

/** 这次建的项目，首条那句话是不是记成了进程（刚建的项目上只有建时那一条） */
const 记成了进程 = async (tx: Pick<Prisma.TransactionClient, "entProjectNote">, projectId: string) => (await tx.entProjectNote.count({ where: { projectId } })) > 0;

async function 转项目之后(user: Actor, lead: { name: string }, customerId: string, projectId: string | undefined, 跟进?: Parameters<typeof 带出下一步>[1]) {
  if (!projectId) return;
  // 客户三态：转项目带了首条跟进，马上重算这位的钟（关着不查库，出错不影响转化）
  await 存沟通后重算三态(customerId);
  await recordAudit({
    user, action: "create", entity: "Project", entityId: projectId,
    summary: `线索「${lead.name}」转化时新建项目，连同首条跟进`,
    detail: { 项目: lead.name, customerId, ...带出下一步(projectId, 跟进) },
  });
  // 企业版客户状态跟着项目算：多了一个线索阶段的项目
  await 项目变了重算([customerId]);
  await 客户存了推项目(user, customerId, { 新建的: projectId });
  revalidatePath("/projects");
}

/**
 * 企业版线索转客户 / 并入已有客户认的是哪几位客户（E-260 客户没有电话 + P-全局-09 联系人号码全公司查重）：
 * 不再比 Customer.phone，号码按联系人的号（主表电话、号码几行、记成别的类型的）全公司比，和建档向导同一个 全公司查号；
 * 邮箱照旧连客户档案的邮箱一起比。老线索上验不过格式的号（放过占位照旧认）退回号键当键，照样能比主表电话
 */
async function 企业线索撞的(db: Parameters<typeof 全公司查号>[0], phone: string, 邮箱: string | null): Promise<Prisma.CustomerWhereInput> {
  const [类型, 原] = phone ? (["手机号", phone] as const) : (["邮箱", 邮箱 ?? ""] as const);
  const v = 验号码(类型, 原, { 放过占位: true });
  const 键 = v.ok ? v.键 : 类型 === "手机号" ? 号键(原) : 原.trim().toLowerCase();
  return { id: { in: await 看全部(() => 全公司查号(db, 类型, v.ok ? v.值 : 原.trim(), 键)) } };
}

/**
 * 线索转客户：建客户 + 建联系人 + 标记线索已转化。
 *
 * 三步必须在同一个事务里，且要有并发闸门。原本是「先查 customerId 是否为空，
 * 再建客户，再回写线索」——两个人同时点转化，双方都会看到 customerId 为空、
 * 双方都建档成功，于是同一个人在学员库里出现两条，回写又只留下后一条的关联，
 * 另一条变成没人知道来历的孤儿记录。
 *
 * 闸门是那句 updateMany：只有把线索从「未关联」翻过来的那一次会影响到行，
 * 另一次影响 0 行、直接退出。SQLite 的写锁保证两句 updateMany 不会同时生效。
 */
/**
 * 转客户时撞了号，撞的是谁（J-024）。业务员撞到同事的客户：**只给负责人**，不给名字、不给 id、不能并
 * （10-04 用户拍板，和客户表单查重一个口径）；看得到那位客户的人（老板、负责人自己、公海里的）可以「并到这位客户」。
 */
/** 先领取：企业版撞上的客户在客户公海里，不能并，要先去公海领取（P-公海-08）。界面只提示、不摆「并到」 */
export type 线索撞号 = { 客户名: string | null; 负责人: string; customerId: string | null; 能并: boolean; 在公海?: boolean; 先领取?: boolean };

export async function convertLead(id: string, 跟进?: 向导跟进, 确认?: 确认单位名): Promise<
  { ok: true; customerId: string; projectId?: string; 提示?: string } | { ok: false; error: string; 撞号?: 线索撞号; 名称确认?: string }
> {
  const user = await requireUser();
  // 1212A-71：线索转化 = 新建客户，同一道拦（开着才判；放在 只用项目挡老入口 前面，理由同 saveLead）
  if (被新建限角色拦(user, await 权限组织())) return { ok: false as const, error: 角色不能新建话 };
  const 老入口 = await 只用项目挡老入口("线索");
  if (老入口) return { ok: false as const, error: 老入口 };
  const b = await getBusiness();
  const lead = await prisma.lead.findUnique({ where: { id } });
  if (!lead) return { ok: false as const, error: "线索不存在" };
  if (lead.customerId) return { ok: false as const, error: "该线索已转化" };
  const 是企业版 = 有规矩("线索分配");
  // E-1033：企业版新建客户名称必填，线索转化建客户也一样；项目模式关着也挡，放在任何写库之前
  if (是企业版 && !hasVisibleText(lead.name)) return { ok: false as const, error: 新建客户名必填话 };
  // T-0724：线索名就是要建的客户名，按三档判；落在拦的先改线索名
  const 名挡 = 是企业版 ? 核客户名(lead.name, [lead.contact], 确认) : null;
  if (名挡) return 名挡;
  const 确认了 = 是企业版 && 判客户名({ 名: lead.name }).档 === "提醒";
  // 外贸：没有电话、有邮箱的线索按邮箱认人建档（2026-10-07，同客户表单和导入，lib/email-dedupe.ts）
  const 邮箱 = 线索认人邮箱(lead, b.template === "trade");
  // 手机号是学员的查重主键，没有就无法建档
  if (!lead.phone?.trim() && !邮箱) {
    return { ok: false as const, error: b.template === "trade" ? "该线索没有电话也没有邮箱，请先补充一样再转化" : "该线索没有联系电话，请先补充后再转化" };
  }
  /*
    先规整再查重，和客户表单、导入同一条规矩（lib/phone.ts）。原来只 trim 就拿去精确比：
    线索上写「138 0000 1111」，库里已有「13800001111」，认不出来，同一个人建出第二份档案，
    号码格式还和其他客户都不一样（2026-10-01 排查 A8）
  */
  const 电话 = 邮箱 ? { ok: true as const, phone: "" } : 查电话(lead.phone, { 必填: true });
  if (!电话.ok) return { ok: false as const, error: `线索上的电话「${lead.phone}」${电话.error.replace(/^电话/, "")}，先改一下再转化` };
  const phone = 电话.phone;
  const 依据 = phone ? "号码" : "邮箱";

  const 起 = await 分机留存起();
  const 我 = await 限定的我(defaultClient);
  // 团队开了互看：同事的客户看得到、但并不过去（并 = 改那位客户）
  const 读我 = await 读的我(defaultClient);
  const 自建挡 = await 自建不接收问题(user.id, lead.ownerId ?? user.id); // 转化 = 建出负责人是线索负责人的客户
  if (自建挡) return { ok: false as const, error: 自建挡 };
  const 项目 = await 转项目前查(b, user, lead.ownerId ?? user.id, 跟进, { phone: lead.phone });
  if (项目 && "error" in 项目) return { ok: false as const, error: 项目.error, ...(项目.缺手机号 ? { 缺手机号: true as const } : {}) };
  const 打 = await 名字打码器(); // T-1099：事务里不另读库，先认好看的人
  const outcome = await 照原样搬(() => prisma.$transaction(async (tx) => {
    // 看全部：同事的客户也算已经有了（团队版业务员，lib/team-scope.ts）
    const dup = await 看全部(async () =>
      tx.customer.findFirst({
        where: 是企业版 ? await 企业线索撞的(tx, phone, 邮箱) : phone ? await 同号条件(tx, phone, 起) : await 同邮箱条件(tx, 邮箱!),
        // 企业版撞了好几位认建档最早的那位（同 首条撞的）
        ...(是企业版 ? { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] } : {}),
        select: { id: true, name: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } }, salesOwner: { select: { name: true } } },
      }),
    );
    if (dup) {
      /*
        原来只报「请勿重复建档」，这条线索就永远转不了（J-024）。现在说清撞的是谁、给一条路：
        看得到那位就能并过去；看不到（业务员撞同事的）指路——线索负责人改成那位同事由他来并，或者请老板并
      */
      const 能并 = 看得到(dup, 我);
      // 公海里的客户没有负责人：salesOwner 还挂着原负责人或占位账号「（无负责人）」，别说成现负责人（11-03 测试 B7-5）
      const 在公海 = !!dup.pool || /^（.*）$/.test(dup.salesOwner.name);
      const 负责人 = 在公海 ? "公海" : dup.salesOwner.name;
      // T-1123：公海客户名整串是号码要打码；只认公海行（在公海 还含占位负责人，不拿它判）
      const 客户名 = 打.名(公海名打码(dup.name, !!dup.pool), dup.id);
      // P-公海-08：客户公海里的客户并不过去，先领取（只认公海行；占位负责人但不在公海的照旧能并）。判断共用 pool-customer-guard
      const 先领取 = 能并 && !!(await 公海客户要先领取(tx, dup.id));
      return {
        ok: false as const,
        error: 先领取
          ? `${phone ? "电话" : "邮箱"}已经是${b.customer}「${客户名}」（在公海里）的${依据}。${公海线索先领取话}`
          : 能并
          ? `${phone ? "电话" : "邮箱"}已经是${b.customer}「${客户名}」（${在公海 ? "在公海里" : `负责人：${负责人}`}）的${依据}，可以把这条线索并到这位${b.customer}，不用另建档案`
          : 看得到(dup, 读我)
          ? `${phone ? "电话" : "邮箱"}已经是同事 ${负责人} 的${b.customer}「${客户名}」的${依据}。同事的${b.customer}只能看，并不过去：可以把线索负责人改成 ${负责人} 由他来并，或者请${有规矩("线索分配") ? "总管理" : "老板"}并`
          : `${phone ? "电话" : "邮箱"}已经是同事 ${负责人} 名下一位${b.customer}的${依据}。你看不到这位${b.customer}，并不过去：可以把线索负责人改成 ${负责人} 由他来并，或者请${有规矩("线索分配") ? "总管理" : "老板"}并`,
        撞号: { 客户名: 能并 ? 客户名 : null, 负责人, customerId: 能并 ? dup.id : null, 能并, ...(在公海 ? { 在公海 } : {}), ...(先领取 ? { 先领取 } : {}) } satisfies 线索撞号,
      };
    }

    const gate = await tx.lead.updateMany({
      where: { id, customerId: null },
      data: { status: "已转化", convertedAt: new Date() },
    });
    // 没抢到闸门说明别人刚刚转化过，此处尚未写入任何数据，直接退出即可
    if (gate.count === 0) {
      return { ok: false as const, error: "这条线索刚刚已经转化过了，刷新看看" };
    }

    // T-1064：有电话的线索，邮箱被别的客户占着就照转、不带过去（线索上原样留着）。上面的闸门已经写过一行、拿到写锁，
    // 两人同时转同一个邮箱只有先提交的那家带上。没电话靠邮箱认人的上面查重过了，不在这里
    const 邮箱占着 = 邮箱 === null && (await 线索邮箱占着(tx, lead.email, user.id, 读我));
    const 带的 = 邮箱占着 ? { ...lead, email: null } : lead;

    // 线索名 → 公司、联系人 → 姓名、行业和来源一起带过去（审查 M13），规则在 lib/lead-convert.ts
    // 企业版客户名是单位（T-0724）：用线索名，不拿联系人姓名当客户名
    const 转 = 线索转档案(带的, b.fields, b.template === "trade");
    const 档案 = 是企业版 ? { ...转, name: lead.name.trim() } : 转;
    /*
      企业版客户没有电话（E-260，客户「客户没有电话这一说法」）：客户主表电话存空串，号记在主要联系人上；
      线索没写联系人、带着号的也建一位主要联系人，姓名按客户名拆（同老线索转项目 lead-to-project.ts）。企业版只用项目时这条路挡着，项目模式关着才走得到
    */
    const 企 = 有规矩("线索分配");
    const 建联系人 = Boolean(lead.contact?.trim()) || (企 && Boolean(phone || lead.email?.trim()));
    const 联系人名 = lead.contact?.trim() || (确认了 ? "" : 客户名拆人名(档案.name));
    const customer = await tx.customer.create({
      data: await 带客户编号(tx, {
        name: 档案.name,
        phone: 企 ? "" : phone,
        school: 档案.school,
        grade: null,
        major: 档案.major,
        followStatus: "待跟进",
        decisionStatus: "了解中",
        remark: 档案.remark,
        salesOwnerId: lead.ownerId ?? user.id,
        // 只有空格的联系人当没有（2026-10-04 L-016）：和 线索转档案 一个判法，邮箱那时已进了备注
        contacts: 建联系人
          ? {
              create: {
                name: 联系人名,
                // 联系人就是客户本人时写明「本人」，联系人表里一眼看得出这条是谁
                position: lead.contact?.trim() && 档案.name === lead.contact.trim() && 档案.school ? "本人" : null,
                phone: phone || null,
                email: 带的.email,
                isPrimary: true,
              },
            }
          : undefined,
      }),
      include: { contacts: { select: { id: true } } },
    });
    // 企业版联系人附件：线索上的名片原图跟到新建的联系人上（线索没写联系人就只留在线索上，导出按客户照样数得到）
    if (customer.contacts[0]) await 记主客户挂靠(tx, customer.contacts[0].id, customer.id); // 主客户挂靠行（T-0445）
    if (有规矩("线索分配") && customer.contacts[0]) await 线索附件转给联系人(tx, id, customer.contacts[0].id);

    // 外贸模版：来源、邮箱进客户的外贸档案（2026-10-05）。规整不过（邮箱格式怪）就不带那一格，原文还在线索上
    if (b.template === "trade") {
      const 规 = 规整外贸档案(档案.档案);
      await 写外贸档案(tx, customer.id, 规.ok ? 规.data : { source: 规整外贸档案({ source: 档案.档案.source }).ok ? 档案.档案.source : null }, false);
    }
    await tx.lead.update({ where: { id }, data: { customerId: customer.id } });
    const projectId = 项目 ? await 线索建项目(tx, { 线索名: lead.name, leadId: id, customerId: customer.id, ownerId: lead.ownerId ?? user.id, creatorId: user.id, 跟进: 项目.跟进, 分配方式: await 系统建项目分配方式(tx, lead.ownerId ?? user.id, user.id) }) : undefined;
    const 提示 = [邮箱占着 ? 邮箱没带话 : null, projectId && await 记成了进程(tx, projectId) ? 记成进程话() : null].filter(Boolean).join("；");
    return { ok: true as const, customerId: customer.id, projectId, ...(提示 ? { 提示 } : {}) };
  }));

  if (!outcome.ok) return outcome;

  await recordAudit({
    user, action: "convert", entity: "Lead", entityId: id,
    summary: `线索「${lead.name}」转为${b.customer}${确认了 ? 已确认单位名话([lead.name.trim()]) : ""}`,
    detail: { leadId: id, customerId: outcome.customerId, phone },
  });
  await 转项目之后(user, lead, outcome.customerId, outcome.projectId, 项目?.跟进);

  revalidatePath("/leads");
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  return outcome;
}

/**
 * 把线索并到已有的那位客户（J-024）：线索标成已转化、关联过去，**不另建档案、不改那位客户的资料**。
 *
 * 只能并到电话对得上的那位（就是转客户时撞上的那位），只有看得到那位客户的人能并——
 * 限定层（lib/team-scope.ts）下业务员按 id 找同事的客户本来就是 null，这里就照「看不到」答。
 *
 * Lead.customerId 是唯一的：那位客户已经关联着另一条线索（同一个人从两个渠道来过）时，
 * 原来那条的关联不动，这一条只标已转化、备注里写明并到了谁。
 */
export async function mergeLeadInto(leadId: string, customerId: string, 跟进?: 向导跟进): Promise<{ ok: true; customerId: string; projectId?: string; 提示?: string } | { ok: false; error: string; 缺联系人?: 缺联系人 }> {
  const user = await requireUser();
  const 老入口 = await 只用项目挡老入口("线索");
  if (老入口) return { ok: false as const, error: 老入口 };
  const b = await getBusiness();
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) return { ok: false, error: "线索不存在" };
  if (lead.customerId || lead.status === "已转化") return { ok: false, error: "该线索已转化" };
  const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } });
  if (!customer) return { ok: false, error: `你看不到这位${b.customer}，并不过去：请找负责人或${有规矩("线索分配") ? "总管理" : "老板"}` };
  // 同事的客户：看得到也不能并（并 = 改那位客户），同 convertLead 的 能并 口径，事务前先给能看懂的话
  if (!看得到(customer, await 限定的我(defaultClient))) return { ok: false, error: `这位${b.customer}是同事在跟的，并不过去：可以把线索负责人改成那位同事由他来并，或者请管理者并` };
  // P-公海-08（11-09 X-40）：客户在客户公海里不能并，先领取——并了会在公海客户名下建出有负责人的项目。
  // 判断和批量转项目、导入共用（pool-customer-guard）；提示用线索页那句，服务端和页面同一句
  if (await 公海客户要先领取(prisma, customerId)) return { ok: false, error: 公海线索先领取话 };
  const 邮箱 = 线索认人邮箱(lead, b.template === "trade");
  const 电话 = 查电话(lead.phone, { 必填: true });
  // 企业版按联系人号码比（E-260，同 convertLead 的 企业线索撞的）：并的那位得是转客户时撞上的那位
  const 条件 = 有规矩("线索分配") && (邮箱 || 电话.ok)
    ? await 企业线索撞的(prisma, 邮箱 ? "" : (电话.ok ? 电话.phone : ""), 邮箱)
    : 邮箱 ? await 同邮箱条件(prisma, 邮箱) : 电话.ok ? await 同号条件(prisma, 电话.phone, await 分机留存起()) : null;
  const 对得上 = 条件 !== null && (await prisma.customer.count({ where: { AND: [{ id: customerId }, 条件] } })) > 0;
  if (!对得上) return { ok: false, error: `线索${邮箱 ? "邮箱" : "电话"}和${b.customer}「${(await 名字打码器()).名(customer.name, customerId)}」对不上，不能并` };
  const 项目 = await 转项目前查(b, user, lead.ownerId ?? user.id, 跟进, { phone: lead.phone, customerId });
  if (项目 && "error" in 项目) return { ok: false, error: 项目.error, ...(项目.缺手机号 ? { 缺手机号: true as const } : {}), ...(项目.缺联系人 ? { 缺联系人: 项目.缺联系人 } : {}) };
  const 自建挡 = 项目 ? await 自建不接收问题(user.id, lead.ownerId ?? user.id) : null; // 并进现有客户只在建项目时才算新增
  if (自建挡) return { ok: false, error: 自建挡 };

  const 结果 = await 照原样搬(() => prisma.$transaction(async (tx) => {
    // 唯一约束不分人：要看全部（关联着那位的线索可能是同事的）
    const 已关联 = await 看全部(() => tx.lead.findFirst({ where: { customerId }, select: { id: true } }));
    const 备注 = 已关联 ? [lead.remark?.trim(), `已并入${b.customer}「${customer.name}」`].filter(Boolean).join("\n") : undefined;
    // 闸门：只有把线索从「没转化」翻过来的那一次算数（两个人同时点，和 convertLead 一个道理）
    const gate = await tx.lead.updateMany({
      where: { id: leadId, customerId: null, status: { not: "已转化" } },
      data: { status: "已转化", convertedAt: new Date(), ...(已关联 ? { remark: 备注 } : { customerId }) },
    });
    if (!gate.count) return null;
    // 企业版联系人附件：线索上的名片原图挂到那位客户的联系人上——电话 / 邮箱对得上的那位，没有就关键联系人，再没有就最早那位
    if (有规矩("线索分配")) {
      const 号 = 电话.ok ? 电话.phone : null;
      const 认人 = [...(号 ? [{ phone: 号 }] : []), ...(邮箱 ? [{ email: 邮箱 }] : [])];
      const 人 = (认人.length ? await tx.contact.findFirst({ where: { customerId, OR: 认人 }, select: { id: true } }) : null)
        ?? await tx.contact.findFirst({ where: { customerId }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true } });
      if (人) await 线索附件转给联系人(tx, leadId, 人.id);
    }
    return { projectId: 项目 ? await 线索建项目(tx, { 线索名: lead.name, leadId, customerId, ownerId: lead.ownerId ?? user.id, creatorId: user.id, 跟进: 项目.跟进, ...(项目.联系人Id ? { 联系人Id: 项目.联系人Id } : 项目.记进程 ? { 联系人Id: null } : {}), 记进程: 项目.记进程, 分配方式: await 系统建项目分配方式(tx, lead.ownerId ?? user.id, user.id) }) : undefined };
  }));
  if (!结果) return { ok: false, error: "这条线索刚刚已经转化过了，刷新看看" };

  await recordAudit({
    user, action: "convert", entity: "Lead", entityId: leadId,
    summary: `线索「${lead.name}」并入${b.customer}「${customer.name}」`,
    detail: { leadId, customerId, 并入: true },
  });
  await 转项目之后(user, lead, customerId, 结果.projectId, 项目?.跟进);
  revalidatePath("/leads");
  revalidatePath("/customers");
  revalidatePath(`/customers/${customerId}`);
  return { ok: true, customerId, projectId: 结果.projectId, ...(项目?.记进程 ? { 提示: 记成进程话() } : {}) };
}
