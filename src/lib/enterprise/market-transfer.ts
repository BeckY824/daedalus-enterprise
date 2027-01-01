import type { Prisma } from "@/generated/prisma";
import { 五种分配方式 } from "@/lib/biz-core/assign-five";
import { 带走一位, 数进手的持有项目, type 带走的 } from "@/lib/enterprise/carry-over-db";
import { 看全部 } from "@/lib/team-scope";
import { 随客户痕 } from "@/lib/project-core/transfer-log-text";
import { 同客户一起分记号 } from "@/lib/project-core/transfer-log-text";
import type { 留下的活, 同事待分配条 } from "./notice-sources";
import type { 组织 } from "@/lib/project-core/org-core";
import { 是市场角色, 是销售角色 } from "@/lib/biz-core/permissions";
import { 有规矩 } from "@/lib/house-rules";
import { 编码还原, 还原客户分配, 重算客户分配 } from "@/lib/biz-core/assign-write";
import { 分配方式叫法 } from "@/lib/biz-core/dict";
import { 分配方式认名 } from "@/lib/biz-core/assign-five-db";
import { 市场分配进线索验证, 推回潜客培育 } from "@/lib/biz-core/market-assign-node";
import { 是重复咨询 } from "@/lib/project-core/system-created";
import { 分段写, 分段查 } from "@/lib/sql-chunk";
import { 算持有的项目 } from "@/lib/project-core/db";
import { 持有上限of, 规整组织规则 } from "@/lib/project-core/org-rules";
import { 字典of } from "@/lib/project-core/stage-dict";

/**
 * 市场首次分给销售 = 转客户（X-18）。分配线索、自动分配、客户页新建项目、新客户向导、首页 AI 录入（走向导）都走这一份：
 * 判定同一句，落库同一段。"use server" 文件只能导出动作，所以放这里。
 * 客户层转让（批量转、确认交接、客户页改负责人）也是这一份（X-45，11-09）：见 carry-over-db 的 带走并记下。
 */

/** 客户层没有「分配方式」这一格可选，转给销售就是指定了人（同 新客户向导 没选方式时的兜底） */
export const 客户层分配方式 = 五种分配方式[0];

/**
 * 「暂不分配」的线索分出去之后，项目「分配方式」写成这次实际的方式（审核 11-18 第 11 项）：口径表（V-分配方式、P-转-03、X-90）
 * 只说暂不分配 = 留在建的人名下、潜客培育，没说分出去还留着「暂不分配」。认暂不分配按字典当前叫法、原名、曾用名认（assign-five-db.ts 分配方式认名，同 cust-auto-assign 暂不分配项目of）
 */
export async function 暂不分配叫法们(db: Prisma.TransactionClient): Promise<string[]> {
  return 分配方式认名([3], db);
}
/** 系统替人写进去的分出方式（指定 / 自动 / 公海捞取的当前叫法，加客户层兜底名）：撤销时只还还是这几种之一的，被人手改过的不动 */
async function 分出方式叫法们(db: Prisma.TransactionClient): Promise<string[]> {
  return [...new Set([...(await 分配方式认名([0, 1, 2], db)), 客户层分配方式])];
}
/** 撤销：这次从暂不分配改成分出方式的项目还成暂不分配（字典当前叫法）；where 由调用方给（还归接手人、还在线索……） */
export async function 还成暂不分配(tx: Prisma.TransactionClient, ids: string[], where: Prisma.ProjectWhereInput & { customerId?: undefined }, 客户们?: ReadonlySet<string>): Promise<void> {
  if (!ids.length) return;
  const 叫法们 = await 分出方式叫法们(tx);
  const 新 = await 分配方式叫法(3, tx);
  await 分段写(ids, async (段) => tx.project.updateMany({ where: { ...where, id: { in: await 限客户(tx, 段, where, 客户们) }, assignMode: { in: 叫法们 } }, data: { assignMode: 新 } }));
}
/** 客户 id 数组和项目 id 数组同时过千会超参数：客户限定不进 SQL，按项目 id 分段查出归属客户、内存里对上（同 还带过来的活）。没给客户集 = 不限 */
async function 限客户(tx: Prisma.TransactionClient, 段: string[], where: Prisma.ProjectWhereInput, 客户们?: ReadonlySet<string>): Promise<string[]> {
  if (!客户们) return 段;
  return (await tx.project.findMany({ where: { ...where, id: { in: 段 } }, select: { id: true, customerId: true } })).filter((x) => 客户们.has(x.customerId)).map((x) => x.id);
}

/**
 * 客户负责人有市场角色且没有销售角色、客户不在公海；兼任的按销售算（用户 11-09）。角色只认业务角色。
 * 弹窗隐藏「待办一起转」的勾和服务端都用这一句
 */
export function 客户在市场手里(org: 组织, 客户: { salesOwnerId: string; pool: { customerId: string } | null } | null): boolean {
  return !!客户 && !客户.pool && 是市场角色(org, 客户.salesOwnerId) && !是销售角色(org, 客户.salesOwnerId);
}

/**
 * 项目原负责人在市场手里：有市场角色且没有销售角色（兼任按销售算），不看客户归谁。
 * 转让 / 分配线索换负责人时，市场成员自己的待办、跟进计划不搬不关（P-转-10）；原负责人是销售的照搬（P-转-20、C-06）
 */
export function 原负责人在市场手里(org: 组织, 原: string | null | undefined): boolean {
  return !!原 && 是市场角色(org, 原) && !是销售角色(org, 原);
}

/**
 * 老客户重复咨询的线索（Project.source = 重复咨询来源）分给销售时客户不动（客户 E-204 B 路「交销售、客户不动」、E-213 第一节 2 问）：
 * 出口 C 交销售那条路，客户在市场成员手里（渠运 / 市场管理名下）、线索按区域自动分给销售——这一下和之后每一次分配、超时转、主动放弃转出、
 * 待分配补分、批量分配、从线索公海分配或领取，都不算「市场第一次分给销售」，客户和原负责人名下的项目一律不动（P-转-03、P-公海-11 的例外）。
 * 分项目给（assign-actions.ts）、公海项目市场转（这里）、分配弹窗的两处预看都按它
 */
export function 重复咨询不转客户(p: { source?: string | null } | null | undefined): boolean {
  return !!p && 是重复咨询(p);
}

/** 这位客户分给这个接手人，算不算转客户：客户在市场手里、接手的是另一位销售 */
export function 算市场转客户(org: 组织, 客户: { salesOwnerId: string; pool: { customerId: string } | null } | null, 接手人: string): boolean {
  return 客户在市场手里(org, 客户) && 客户?.salesOwnerId !== 接手人 && 是销售角色(org, 接手人);
}

/**
 * 豁免退回待分配（lead-giveup-return.ts）时客户随线索到了占位人名下（T-0737）：占位人可能是系统管理员、销售，不算「在市场手里」，
 * 再分出去时客户照样要随项目走，不能留在占位人名下。四样都对上才算：项目待分配、不在公海；客户和项目同在这位占位人名下；
 * 这条有豁免退回给他的记录；客户最近一次换负责人就是那次豁免带过来的（本来就是他的客户、退回后又转过手的都不算，不动）。
 * 分项目给（事务里）和分配前的预看都问这一句；要放开范围调
 */
export async function 客户是豁免带来的(
  db: Pick<Prisma.TransactionClient, "entLeadGiveUp" | "customerOwnerLog">,
  p: { id: string; customerId: string; ownerId: string; awaitAssignAt: Date | null; pooledAt: Date | null },
  客户: { salesOwnerId: string; pool: { customerId: string } | null } | null,
): Promise<boolean> {
  if (!有规矩("渠道") || !p.awaitAssignAt || p.pooledAt || !p.ownerId || !客户 || 客户.pool || 客户.salesOwnerId !== p.ownerId) return false;
  const 退回 = await db.entLeadGiveUp.findMany({ where: { projectId: p.id, toUserId: p.ownerId }, select: { userId: true } });
  if (!退回.length) return false;
  const 最近 = await db.customerOwnerLog.findFirst({ where: { customerId: p.customerId }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { kind: true, fromOwnerId: true, toOwnerId: true } });
  return 最近?.kind === "overdue-assign" && 最近.toOwnerId === p.ownerId && 退回.some((r) => r.userId === 最近.fromOwnerId);
}

/**
 * 公海项目给销售时客户还在市场手里，算不算转客户（P-公海-11、X-60，11-10）：同 算市场转客户；
 * 销售自己领的还要客户创建人是市场（有市场角色、没有销售角色；兼任按销售算），没有创建人那一行的不算。管理分配不看创建人
 */
export function 公海项目算市场转(
  org: 组织,
  客户: { salesOwnerId: string; pool: { customerId: string } | null; creator: { userId: string } | null } | null,
  接手人: string,
  自己领: boolean,
): boolean {
  if (!算市场转客户(org, 客户, 接手人)) return false;
  if (!自己领) return true;
  const 建 = 客户?.creator?.userId;
  return !!建 && 是市场角色(org, 建) && !是销售角色(org, 建);
}

/**
 * 公海项目（线索公海、项目公海）领 / 分给销售之前读客户、放开范围判 公海项目算市场转：算的回原负责人和随客户另进手的持有项目数（拦持有上限用，同 分配线索）。
 * 事务外（钉住老签约 前）传全局连接、事务里传 tx；不是企业版回 null
 */
export async function 公海项目市场转(
  db: Pick<Prisma.TransactionClient, "customer" | "project" | "customerOwnerLog" | "user" | "entCustomerMerge">,
  org: 组织,
  p: { id: string; customerId: string },
  接手人: string,
  自己领: boolean,
): Promise<{ 原: string; 另进: number } | null> {
  if (!有规矩("渠道")) return null;
  // 老客户重复咨询的线索：客户不动（重复咨询不转客户）
  if (重复咨询不转客户(await 看全部(() => db.project.findUnique({ where: { id: p.id }, select: { source: true } })))) return null;
  const 客户 = await 看全部(() => db.customer.findUnique({ where: { id: p.customerId }, select: { salesOwnerId: true, pool: { select: { customerId: true } }, creator: { select: { userId: true } } } }));
  if (!客户 || !公海项目算市场转(org, 客户, 接手人, 自己领)) return null;
  return { 原: 客户.salesOwnerId, 另进: await 数进手的持有项目([p.customerId], 接手人, { 同事待分配: true, 除了: [p.id] }, db) };
}


/** 超上限标记的留痕类型（AuditLog.entity，entityId = 接手销售）：销售管理在公海分配选人框里看到「超 n」，悬停看因哪次转入 */
export const 超上限标记 = "持有上限超出";

/**
 * 市场转客户随客户走的项目算进接手销售的持有数（M-公海-18，客户 11-29：项目到了销售手里就是他自己的，不占名额等于给上限开暗门），
 * 但不拦这一步转让：转完数一遍，随客户走进手的算持有的项目让他超了上限，照样转成，只记一条「超上限」标记（谁、何时、超几个、因哪次转入）。
 * 在事务里读规则（事务占着唯一连接，不能走 getSetting）；没开上限 / 不限 / 没超 / 这次没有算持有的项目进手 = 不记
 */
export async function 记随转超上限(
  tx: Prisma.TransactionClient, 接手人: string, 客户: string, 操作人: string, 项目们: string[],
): Promise<{ 超: number; 持有: number; 上限: number } | null> {
  if (!有规矩("渠道") || !项目们.length) return null;
  const 存 = await 看全部(() => tx.setting.findUnique({ where: { key: "orgRules" } }));
  let 原: unknown = null;
  try { 原 = 存 ? JSON.parse(存.value) : null; } catch { 原 = null; }
  const 上限 = 持有上限of(规整组织规则(原 as never, 字典of(true)), 接手人);
  if (上限 === null) return null;
  const 持有条件 = { pooledAt: null, awaitAssignAt: null, ...算持有的项目() };
  const 持有 = await 看全部(() => tx.project.count({ where: { ownerId: 接手人, ...持有条件 } }));
  const 随转 = await 看全部(() => tx.project.count({ where: { id: { in: 项目们 }, ownerId: 接手人, ...持有条件 } }));
  if (!随转 || 持有 <= 上限) return null;
  const 超 = Math.min(持有 - 上限, 随转);
  const 谁 = await tx.user.findUnique({ where: { id: 接手人 }, select: { name: true } });
  const 人 = await tx.user.findUnique({ where: { id: 操作人 }, select: { name: true } });
  await tx.auditLog.create({
    data: {
      userId: 操作人, userName: 人?.name ?? "", action: "over-cap", entity: 超上限标记, entityId: 接手人,
      // 不写客户名：悬停给全组织候选人看，跨部门销管不能借它看到别部门客户名（客户在 detail.customerId）
      summary: `${谁?.name ?? "这位成员"}这次转入 ${随转} 个项目，多超 ${超} 个（转入后持有 ${持有} / 上限 ${上限}）`,
      detail: JSON.stringify({ customerId: 客户, 超, 持有, 上限, 随转 }),
    },
  });
  return { 超, 持有, 上限 };
}

/**
 * 客户连同原负责人自己的项目、公海项目、同事待分配的项目、联系人交给销售；同事的别的项目负责人不变（P-转-07）；待办、计划还归市场（P-转-10）。
 * 被带走的项目不写分配记录（不占额度），转让痕记 随客户痕，「我分出去的」靠它显示。
 * 换负责人记录记 market-assign（「分配」）：这是分配不是转客户，不计转客户次数（P-转-03、P-公海-11）。
 * 要在事务里、放开范围调（市场转走后就看不到这位客户了）；老签约要在事务外先钉住（钉住老签约 用全局连接），刚建的客户没有签约不用钉。
 * 调用前客户要已经归 接手人：这里不写客户负责人。项目入口由 转客户给销售 在同一笔事务里写；
 * 客户层是外层先改好，带走并记下 进事务后核对还归接手人才调（中间被人改走的，写在这里就把人家的改动盖掉了）。
 * 回带走了什么，连同清掉的待分配、补上的分配方式：客户层撤销按它原样还（还待分配状态）。
 * 客户档案上的「客户分配」空着就补「指定分配」（市场交给销售，11-17），补了的记在 补分配，撤销还成空；已有值的不改。
 * 推节点（审核 11-18，market-assign-node.ts）：原负责人（市场）自己的、同事待分配的项目停在潜客培育的，进线索验证，记在 推节点，撤销推回；
 * 同事在推的（P-转-07 一起带过来的，可能是销售自己建的）不推。公海领取 / 公海分配传 false，不推
 */
export async function 市场转一位(tx: Prisma.TransactionClient, customerId: string, 原: string, 接手人: string, 操作人: string, way: string, 推节点 = true, 延后重算 = false) {
  const 带走 = await 带走一位(tx, customerId, 原, 接手人, 操作人, "assign", true, { 留下待办计划: true, 项目痕: 随客户痕, 记录种类: "market-assign", 同事在推: "全带" });
  // 带过来的都有负责人了：清掉待分配，不然批量里后面几条还会被当成没分的，再分给别人
  const 待分配 = await tx.project.findMany({ where: { customerId, ownerId: 接手人, awaitAssignAt: { not: null } }, select: { id: true, awaitAssignAt: true } });
  if (待分配.length) await tx.project.updateMany({ where: { id: { in: 待分配.map((p) => p.id) } }, data: { awaitAssignAt: null } });
  // 节点必填「分配方式」靠项目上这一格（required.ts）；建的时候已选的不改
  const 带走的项目 = [...带走.项目, ...带走.公海项目];
  const 补方式 = 带走的项目.length ? (await tx.project.findMany({ where: { id: { in: 带走的项目 }, phase: "线索", assignMode: null }, select: { id: true } })).map((p) => p.id) : [];
  if (补方式.length) await tx.project.updateMany({ where: { id: { in: 补方式 } }, data: { assignMode: way } });
  // 随客户带过去的「暂不分配」线索：改成这次的方式（客户层兜底名换成字典当前的指定分配叫法），记在 转方式，撤销还回暂不分配
  const 转方式 = 带走的项目.length ? (await tx.project.findMany({ where: { id: { in: 带走的项目 }, phase: "线索", assignMode: { in: await 暂不分配叫法们(tx) } }, select: { id: true } })).map((p) => p.id) : [];
  if (转方式.length) await tx.project.updateMany({ where: { id: { in: 转方式 } }, data: { assignMode: way === 客户层分配方式 ? await 分配方式叫法(0, tx) : way } });
  // 1213A-B4（E-1230 六.1）：客户这格不再一律记「指定分配」，按名下项目推（assign-write.ts）；记下每位的旧 → 新，撤销按它还
  // 批量入口（公海分配一批项目）传 延后重算：这里不算（补分配 回空），整批做完由调用方对攒齐的客户统一 重算客户分配 一次；这条路的撤销本来就不带 带过来
  const 补分配 = 延后重算 ? [] : (await 重算客户分配(tx, [customerId])).map(编码还原);
  const 同事在推 = new Set(带走.同事待分配.filter((x) => x.在推).map((x) => x.id));
  const 推了 = 推节点 ? await 市场分配进线索验证(tx, 带走.项目.filter((id) => !同事在推.has(id)), 接手人, 操作人) : [];
  // 随客户走的项目算进接手人的持有数；超了上限不拦，只记标记给销售管理看（客户 11-29）
  await 记随转超上限(tx, 接手人, customerId, 操作人, [...带走.项目, ...带走.公海项目, ...带走.同事待分配.map((x) => x.id)]);
  return { ...带走, 清待分配: [...带走.清待分配, ...待分配.map((p) => ({ id: p.id, at: p.awaitAssignAt!.toISOString() }))], 补方式, 转方式, 补分配, 推节点: 推了 };
}

/**
 * 项目入口用：回 留下，分配通知据此告诉接手人客户上还有多少原负责人的活；
 * 同事待分配 = 随客户换了负责人的同事待分配项目，调用方事务提交后发 同事待分配随客户通知（P-转-19）
 */
export async function 转客户给销售(tx: Prisma.TransactionClient, customerId: string, 原: string, 接手人: string, 操作人: string, way: string, 推节点 = true, 延后重算 = false): Promise<{ 留下: 留下的活; 同事待分配: 同事待分配条[]; 带过来: 带走的 }> {
  await tx.customer.update({ where: { id: customerId }, data: { salesOwnerId: 接手人 } });
  const 带走 = await 市场转一位(tx, customerId, 原, 接手人, 操作人, way, 推节点, 延后重算);
  // 带过来：撤销自动分配（auto-assign-undo.ts）整批还原用，同客户层撤销的 带过来
  const { 计划, 待办, 商机, 项目, 公海项目, 清待分配, 补方式, 转方式, 补分配, 原标 } = 带走;
  return { 留下: { customerId, 原 }, 同事待分配: 带走.同事待分配, 带过来: { 计划, 待办, 商机, 项目, 公海项目, 清待分配, 补方式, 转方式, 补分配, 推节点: 带走.推节点, 原标 } };
}

/** 批量自动分配这一次勾选的、同一位客户不止一条的项目（分配人看得到的） */
export type 同批勾选 = { has(id: string): boolean };

/**
 * T-0837（P-转-41）：批量自动分配时，同一位客户被一起带走的项目里，用户也勾选了的那几条是这次分给他的，不是跟着客户过去的。
 * 把刚写的那行「随客户转走」改成「分配方式：…」（不另加一行），首次跟进从这一刻起算（reply-overdue.ts 算起算）；各补一条分配记录，
 * counted = false：名额仍按客户算一份（P-转-29），本月已分、轮转、判无效补发都不变。没勾选的、已转商机或有结局的不动。
 * 和 转客户给销售 同一笔事务里、紧跟着它调
 */
export async function 同批勾选记成分配(
  tx: Prisma.TransactionClient, 同批: 同批勾选, 带走的项目: readonly string[],
  记: { toUserId: string; byUserId: string; line: string | null; kind: string; month: string; way: string; slot: string },
): Promise<string[]> {
  const 勾了 = [...new Set(带走的项目)].filter((id) => 同批.has(id));
  if (!勾了.length) return [];
  const 们 = await 分段查(勾了, (段) => tx.project.findMany({ where: { id: { in: 段 }, ownerId: 记.toUserId, phase: "线索", result: null }, select: { id: true } }));
  const 痕们 = await 分段查(们.map((p) => p.id), (段) => tx.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: { in: ["transfer", "pool-claim"] }, userId: 记.byUserId, toOwnerId: 记.toUserId, reason: { startsWith: 随客户痕 } },
    select: { id: true, projectId: true, fromOwnerId: true, reason: true, at: true },
  }));
  // 以前也这样转过的老行不碰：每个项目只认最近一行
  const 最近 = new Map<string, (typeof 痕们)[number]>();
  for (const l of 痕们) { const 前 = 最近.get(l.projectId); if (!前 || l.at > 前.at || (+l.at === +前.at && l.id > 前.id)) 最近.set(l.projectId, l); }
  for (const l of 最近.values()) {
    await tx.projectNodeLog.update({ where: { id: l.id }, data: { reason: `分配方式：${记.way}；${同客户一起分记号}${l.reason!.slice(随客户痕.length)}` } });
    await tx.entLeadAssign.create({ data: { ...记, projectId: l.projectId, fromUserId: l.fromOwnerId, counted: false } });
  }
  return [...最近.keys()]; // 调用方和第一条一起写流转线
}

/**
 * 撤销客户层转让时还 市场转一位 动过的几格（P-撤销-01 按原样回滚）：待分配时刻、项目分配方式（补的还成空、从暂不分配改的还成暂不分配）、客户分配、推进线索验证的节点。要在 还项目 之前调：
 * 只还「现在还归接手人」的，撤销之前被人分走、推进了的不动。时刻是前端传回来的，不是合法时间的跳过。
 * 一批客户一起还：同一个时刻的一次改（一批转出去的多半是同一刻进的待分配）
 */
export async function 还待分配状态(tx: Prisma.TransactionClient, 带过来: 带走的, customerId: string | string[], 接手人: string) {
  const 客户们 = new Set(typeof customerId === "string" ? [customerId] : customerId);
  const 还归他 = { ownerId: 接手人, phase: "线索" }; // 客户限定走内存（限客户），免得 客户 IN + 项目 IN 同句过千
  const 按时刻 = new Map<number, string[]>();
  for (const { id, at } of 带过来.清待分配 ?? []) {
    const t = new Date(at).getTime();
    if (!Number.isNaN(t)) 按时刻.set(t, [...(按时刻.get(t) ?? []), id]);
  }
  for (const [t, ids] of 按时刻) {
    const 条件 = { ...还归他, result: null, pooledAt: null, awaitAssignAt: null };
    await 分段写(ids, async (段) => tx.project.updateMany({ where: { ...条件, id: { in: await 限客户(tx, 段, 条件, 客户们) } }, data: { awaitAssignAt: new Date(t) } }));
  }
  if (带过来.补方式?.length) {
    const 条件 = { ...还归他, assignMode: 客户层分配方式 };
    await 分段写(带过来.补方式, async (段) => tx.project.updateMany({ where: { ...条件, id: { in: await 限客户(tx, 段, 条件, 客户们) } }, data: { assignMode: null } }));
  }
  await 还成暂不分配(tx, 带过来.转方式 ?? [], 还归他, 客户们);
  await 还原客户分配(tx, 带过来.补分配, [...客户们]);
  // 推节点：只认 市场分配进线索验证 那一行还是最后一次节点变更的（推回潜客培育 自己核），撤销之前被人推过、判过的不动
  if (带过来.推节点?.length) await 推回潜客培育(tx, 带过来.推节点, 接手人);
}
