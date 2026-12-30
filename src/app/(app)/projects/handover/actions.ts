"use server";

/**
 * 「项目 → 离职交接」（11-03 B7-2）的服务端动作：交一位客户、交一个项目、全部交给一个人。
 * 谁能交、交给谁、怎么交见 lib/enterprise/offboard-handover.ts。不是企业版一律 FORBIDDEN。
 * 11-13 起（客户原话「离职交接也必须接手人点确认才生效」，不做开关）：这里只发起，记一行待确认交接、数据留在离职的人名下，
 * 接手人收到「等你确认」（交接通知，站内待办 + 飞书，P-转-05）；接手人在客户页确认了才转，确认 / 拒收 / 撤回 / 改接手人走
 * customers/handover-actions.ts。持有上限（M-公海-18）在确认那一刻核（offboard-handover.ts 确认离职交接）
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 待确认 } from "@/lib/enterprise/handover-db";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";
import { type 交接对象, 交接挡, 能交接, 离职交接留别线数, 平均接手人们, 发起交一位客户, 发起交一个项目, 发起全部交给, 发起平均交给, 发起分线交给 } from "@/lib/enterprise/offboard-handover";
import { 整理线筛选 as 整理筛选, 筛了 as 筛选了, type 线筛选 as 交接筛选 } from "@/lib/enterprise/handover-line-filter";
import { 留别线话 } from "@/lib/enterprise/owner-same-line-core";
import { 交接通知 } from "@/lib/enterprise/notice-sources";
import { 人工指定闸, 记人工原因 } from "@/lib/enterprise/leave-manual-assign";

import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 平均走整包 } from "@/lib/enterprise/handover-average";
type 结果 = { ok: true; message: string; 交接?: string; /** 别线项目留在原负责人名下的个数（1212A-70f） */ 留别线?: number } | { ok: false; error: string };

const 刷新 = () => {
  for (const p of ["/projects/handover", "/projects", "/customers", "/leads", "/channels", "/settings"]) revalidatePath(p);
};

const 查移交开着 = () => {
  if (!有规矩("移交")) throw new Error("FORBIDDEN");
};

async function 先挡(fromId: string, toId: string, 对象?: 交接对象, 确认?: 线确认[]) {
  查移交开着();
  const me = await requireUser();
  const 话 = await 交接挡(me, fromId, toId, 对象, undefined, { 确认 });
  if (话 === "FORBIDDEN") throw new Error("FORBIDDEN");
  const 名 = new Map((await prisma.user.findMany({ where: { id: { in: [fromId, toId].filter((x) => typeof x === "string" && x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return { me, 话, 从: 名.get(fromId) ?? "", 给: 名.get(toId) ?? "" };
}

const 等确认 = (给: string) => `已交给 ${给}，等 TA 确认后才转过去`;

export async function 交接客户(fromId: string, customerId: string, toId: string, 确认?: 线确认[]): Promise<结果> {
  const { me, 话, 从, 给 } = await 先挡(fromId, toId, typeof customerId === "string" && customerId ? { 客户: customerId } : undefined, 确认);
  if (话) return { ok: false, error: 话 };
  if (typeof customerId !== "string" || !customerId) return { ok: false, error: "这位客户已不在 TA 名下" };
  const r = await 发起交一位客户(me, fromId, customerId, toId, undefined, 确认);
  if (!r.ok) return r;
  const 客户行 = await prisma.customer.findUnique({ where: { id: customerId }, select: 显名列 });
  const 客户 = 客户行 ? 客户显名(客户行) : "";
  await recordAudit({ user: me, action: "handover", entity: "Customer", entityId: customerId, summary: `离职交接：客户「${客户}」从「${从}」交给「${给}」，等对方确认${r.留别线 ? `；${留别线话(r.留别线)}` : ""}`, detail: { from: fromId, to: toId, 交接: r.交接, 待确认: true, ...(r.留别线 ? { 留别线: r.留别线 } : {}) } });
  await 交接通知(me, r.交接, "发起");
  刷新();
  return { ok: true, message: 等确认(给) + (r.留别线 ? `；${留别线话(r.留别线)}` : ""), 交接: r.交接, ...(r.留别线 ? { 留别线: r.留别线 } : {}) };
}

export async function 交接项目(fromId: string, projectId: string, toId: string, 确认?: 线确认[]): Promise<结果> {
  const { me, 话, 从, 给 } = await 先挡(fromId, toId, typeof projectId === "string" && projectId ? { 项目: projectId } : undefined, 确认);
  if (话) return { ok: false, error: 话 };
  if (typeof projectId !== "string" || !projectId) return { ok: false, error: "这个项目已不在 TA 名下，刷新看看" };
  const r = await 发起交一个项目(me, fromId, projectId, toId, undefined, 确认);
  if (!r.ok) return r;
  const 项目 = (await prisma.project.findUnique({ where: { id: projectId }, select: { name: true } }))?.name ?? "";
  await recordAudit({ user: me, action: "handover", entity: "Project", entityId: projectId, summary: `离职交接：项目「${项目}」从「${从}」交给「${给}」，等对方确认`, detail: { from: fromId, to: toId, 交接: r.交接, 待确认: true } });
  await 交接通知(me, r.交接, "发起");
  刷新();
  return { ok: true, message: 等确认(给), 交接: r.交接 };
}

export async function 交接全部(fromId: string, toId: string, 筛选?: 交接筛选, 确认?: 线确认[]): Promise<结果> {
  // 筛选条件服务端自己整理、自己重算名单（E-805 第二阶段）：前端只传条件，不传客户名单
  const 筛 = 整理筛选(筛选);
  // E-926：带筛选的「全部交给」冷却只按筛中的客户核（项目不跟着走，不核）；没筛按名下全部
  const { me, 话, 从, 给 } = await 先挡(fromId, toId, { 全部: true, 筛 }, 确认);
  if (话) return { ok: false, error: 话 };
  const r = await 发起全部交给(me, fromId, toId, 筛, undefined, 确认);
  if (!r.ok) return r;
  if (!r.交接) return { ok: true, message: "TA 名下已经没有要交的了" };
  await recordAudit({
    user: me, action: "handover", entity: "User", entityId: fromId,
    summary: `离职交接：「${从}」名下${r.段}${筛选了(筛) ? "（按筛选）" : "全部"}交给「${给}」，等对方确认${r.留别线 ? `；${留别线话(r.留别线)}` : ""}`,
    detail: { to: toId, 交接: r.交接, 待确认: true, 客户: r.客户.length, 项目: r.项目.length, ...(r.留别线 ? { 留别线: r.留别线 } : {}), ...(筛选了(筛) ? { 筛选: 筛 } : {}) },
  });
  await 交接通知(me, r.交接, "发起");
  刷新();
  return { ok: true, message: `已把 ${r.段} 交给 ${给}，等 TA 确认后才转过去${r.留别线 ? `；${留别线话(r.留别线)}` : ""}`, 交接: r.交接, ...(r.留别线 ? { 留别线: r.留别线 } : {}) };
}

/**
 * 分线交给（T-1734）：他名下全部按业务线分成两笔，内贸、外贸接手人各自点确认。两位都过 交接挡（身份、暂停接收、只能销售）；
 * 冷却、接手人的线按每一笔实际内容在 发起分线交给 事务里判
 */
export async function 交接分线(fromId: string, 接手: { 内贸: string; 外贸: string; 其余给?: "内贸" | "外贸" }): Promise<结果 & { 跳过?: number; 跨线项目?: number }> {
  查移交开着();
  const 内贸 = typeof 接手?.内贸 === "string" ? 接手.内贸 : "";
  const 外贸 = typeof 接手?.外贸 === "string" ? 接手.外贸 : "";
  const 甲 = await 先挡(fromId, 内贸, { 平均: true }); // 先认人、先挡没资格的，再校验参数
  if (!内贸 || !外贸) return { ok: false, error: "先选接手人" };
  if (甲.话) return { ok: false, error: 甲.话 };
  const 乙 = await 先挡(fromId, 外贸, { 平均: true });
  if (乙.话) return { ok: false, error: 乙.话 };
  const 其余给 = 接手.其余给 === "内贸" || 接手.其余给 === "外贸" ? 接手.其余给 : undefined;
  const r = await 发起分线交给(甲.me, fromId, { 内贸, 外贸, 其余给 });
  if (!r.ok) return r;
  const 名 = { 内贸: 甲.给, 外贸: 乙.给 };
  for (const x of r.发起) {
    await recordAudit({
      user: 甲.me, action: "handover", entity: "User", entityId: fromId,
      summary: `离职交接：「${甲.从}」名下${x.线}这一笔（${x.段}）交给「${名[x.线]}」，等对方确认`,
      detail: { to: x.接手人, 交接: x.交接, 待确认: true, 线: x.线, 客户: x.客户.length, 项目: x.项目.length },
    });
    await 交接通知(甲.me, x.交接, "发起");
  }
  刷新();
  const 话 = r.发起.map((x) => `${x.段}交给 ${名[x.线]}`).join("；");
  const 尾 = (r.跳过 ? `；${r.跳过} 位客户已在别的待确认交接里，这次没算` : "") + (r.跨线项目 ? `；${r.跨线项目} 个项目标的业务线和客户不同，跟客户走` : "");
  return { ok: true, message: `已把 ${话}，等对方确认后才转过去${尾}`, 跳过: r.跳过, 跨线项目: r.跨线项目 };
}

/**
 * 平均移交（E-805）：他名下的客户平均分给 toIds 每一位（每人最多差 1 位，先按级别从高到低排再轮流发），一人一笔待确认交接，接手人各自点确认才生效。
 * 每个接手人都过 交接挡（= 全部交给和逐条选人下拉用的同一份候选，不能只靠前端）；整批一个事务，一笔不成整批不发。
 * 确认 / 分法：有人分到别线时要带（交接平均预看 回的那两样）。只有 1 位接手人 = 全部交给。排除 = 页面上已经单独选了接手人的客户 id，不参与平均；筛选 = 国家 / 省 / 市 / 区 / 级别条件（只传条件、服务端自己重算名单），筛了只平均筛出的
 */
export async function 交接平均(fromId: string, toIds: string[], 排除: string[] = [], 筛选?: 交接筛选, 确认?: 线确认[], 分法?: { 接手人: string; 客户: string[] }[]): Promise<结果 & { 分?: { 接手人: string; 客户数: number }[] }> {
  查移交开着();
  await 先挡(fromId, Array.isArray(toIds) && typeof toIds[0] === "string" ? toIds[0] : "", { 平均: true }); // 先认人、先挡没资格的，再校验参数（权限表：未登录 401、非交接人 403）
  if (!Array.isArray(toIds) || !toIds.length || toIds.some((x) => typeof x !== "string" || !x)) return { ok: false, error: "先选接手人" };
  const 们 = [...new Set(toIds)];
  const 筛 = 整理筛选(筛选);
  const 去 = Array.isArray(排除) ? 排除.filter((x): x is string => typeof x === "string") : [];
  const 名: Map<string, string> = new Map();
  let me: Awaited<ReturnType<typeof requireUser>> | null = null;
  let 从 = "";
  for (const to of 们) {
    // E-926：冷却不在这里整批挡（接手人只对其中几位在冷却很常见）：发起时逐位客户跳过冷却中的接手人，谁都接不了的单列
    // 1212A-70f：跨线只按这次实际分到每个人的那批判（发起平均交给 事务里判），这里不再按名下全部预判、也不逐人重查全部客户
    const 挡 = await 先挡(fromId, to, { 平均: true });
    if (挡.话) return { ok: false, error: 挡.话 };
    me = 挡.me; 从 = 挡.从; 名.set(to, 挡.给);
  }
  // 接手人只能在「TA 直属上级的下属里具备承接资格的人」里选（前端名单只能减人、不能加人；服务端按同一份核）
  const 范围 = new Set(((await 平均接手人们(me!, [fromId])).get(fromId) ?? []).map((u) => u.id));
  if (!范围.size) return { ok: false, error: "TA 的直属上级名下没有具备承接资格的成员，没法平均移交" };
  if (们.some((to) => !范围.has(to))) return { ok: false, error: "接手人只能是 TA 直属上级名下具备承接资格的成员，刷新页面再选" };
  // 只有 1 位接手人：没有单独指定的、没筛选才是整包「全部交给」；有排除名单或筛选就照平均那一笔发（预览写的「已单独指定的不动」「只交筛出的」才和实际一致）
  // 离职者名下已有单条交接在等：整包「全部交给」会被拦（还有 N 笔单条交接在等），这种情况照平均那一笔发（一笔客户类、跳过被盖住的），预览和实际才一致
  const 在等笔数 = await prisma.entHandover.count({ where: { kind: "离职", fromUserId: fromId, status: 待确认 } });
  if (平均走整包({ 接手数: 们.length, 单独指定数: 去.length, 筛着: 筛选了(筛), 在等笔数 })) return 交接全部(fromId, 们[0], undefined, 确认);
  const r = await 发起平均交给(me!, fromId, 们, 去, 筛, undefined, undefined, { 确认, 分法 });
  if (!r.ok) return r;
  for (const x of r.发起) {
    await recordAudit({
      user: me!, action: "handover", entity: "User", entityId: fromId,
      summary: `离职交接（平均移交）：「${从}」名下 ${x.客户.length} 位客户交给「${名.get(x.接手人) ?? ""}」，等对方确认`,
      detail: { to: x.接手人, 交接: x.交接, 待确认: true, 客户: x.客户.length, 平均: 们.length, ...(筛选了(筛) ? { 筛选: 筛 } : {}) },
    });
    await 交接通知(me!, x.交接, "发起");
  }
  刷新();
  const 单列话 = r.单列.length ? `；另有 ${r.单列.length} 位客户接手人都在冷却期内，这几位需单独交接` : "";
  const 留话 = r.留别线 ? `；${留别线话(r.留别线)}` : "";
  return { ok: true, message: `已平均交给 ${r.发起.length} 位，等 TA 们确认后才转过去${单列话}${留话}`, ...(r.留别线 ? { 留别线: r.留别线 } : {}), 分: r.发起.map((x) => ({ 接手人: x.接手人, 客户数: x.客户.length })) };
}

/** 发起前的后果提示（1212A-70f）：这次交会留下几个别线项目、留在原负责人名下；没有 = null。和发起时回执同一句 */
export async function 交接前留别线(fromId: string, toId: string, 对象?: 交接对象): Promise<{ 数: number; 话: string } | null> {
  const me = await requireUser();
  if (!(await 能交接(me, typeof fromId === "string" ? fromId : ""))) throw new Error("FORBIDDEN"); // 先认人、先挡没资格的（同 交接平均）
  if (typeof fromId !== "string" || typeof toId !== "string" || !fromId || !toId) return null;
  const 筛 = 对象?.筛 ? 整理筛选(对象.筛) : null;
  return 离职交接留别线数(fromId, toId, 对象 ? { ...(typeof 对象.客户 === "string" ? { 客户: 对象.客户 } : {}), ...(typeof 对象.项目 === "string" ? { 项目: 对象.项目 } : {}), ...(对象.全部 ? { 全部: true as const } : {}), 筛 } : undefined);
}

/**
 * 全公司找不到别的能接手的人时，系统管理员人工指定一位（T-0384，规矩见 lib/enterprise/leave-manual-assign.ts）。
 * 服务端重判：不是系统管理员 FORBIDDEN；还找得到人 / 没填原因 / 选的人不是「被暂停的在职成员」都拒；
 * 身份、公海回避冷却、已分出只能销售、跨线照旧由 交接挡 判（回避 90 天绕不过去）。发起后仍要接手人确认；原因写进交接记录、操作日志、确认后的客户备注。
 * 范围：一位客户 / 一个项目 / 全部（不带筛选）
 */
export async function 交接人工指定(fromId: string, toId: string, 范围: { 客户?: string; 项目?: string; 全部?: true }, 原因: string, 确认?: 线确认[]): Promise<结果> {
  // 不是企业版：权限组织为空，人工指定闸 一律 FORBIDDEN（不另写 企业版() 判断，省一处调用）
  const me = await requireUser();
  const 闸 = await 人工指定闸(me, typeof fromId === "string" ? fromId : "", toId, 原因);
  if (闸 === "FORBIDDEN") throw new Error("FORBIDDEN");
  // 先认人再看别的：不是能交接这位的人也 FORBIDDEN（和别的动作同一口径）
  const 对象: 交接对象 = typeof 范围?.客户 === "string" && 范围.客户 ? { 客户: 范围.客户 } : typeof 范围?.项目 === "string" && 范围.项目 ? { 项目: 范围.项目 } : { 全部: true, 筛: null };
  const 话 = await 交接挡(me, fromId, toId, 对象, undefined, { 人工放行: true, 确认 });
  if (话 === "FORBIDDEN") throw new Error("FORBIDDEN");
  if (闸) return { ok: false, error: 闸 };
  if (话) return { ok: false, error: 话 };
  const 名 = new Map((await prisma.user.findMany({ where: { id: { in: [fromId, toId] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const 从 = 名.get(fromId) ?? "", 给 = 名.get(toId) ?? "";
  const reason = 记人工原因(原因);
  let r: Awaited<ReturnType<typeof 发起交一位客户>>;
  let 实体: { entity: "Customer" | "Project" | "User"; id: string; 说: string };
  if (对象.客户) {
    r = await 发起交一位客户(me, fromId, 对象.客户, toId, reason, 确认);
    const 行 = await prisma.customer.findUnique({ where: { id: 对象.客户 }, select: 显名列 });
    实体 = { entity: "Customer", id: 对象.客户, 说: `客户「${行 ? 客户显名(行) : ""}」` };
  } else if (对象.项目) {
    r = await 发起交一个项目(me, fromId, 对象.项目, toId, reason, 确认);
    实体 = { entity: "Project", id: 对象.项目, 说: `项目「${(await prisma.project.findUnique({ where: { id: 对象.项目 }, select: { name: true } }))?.name ?? ""}」` };
  } else {
    r = await 发起全部交给(me, fromId, toId, null, reason, 确认);
    实体 = { entity: "User", id: fromId, 说: `名下${r.ok ? r.段 : ""}全部` };
  }
  if (!r.ok) return r;
  if (!r.交接) return { ok: true, message: "TA 名下已经没有要交的了" };
  await recordAudit({
    user: me, action: "handover", entity: 实体.entity, entityId: 实体.id,
    summary: `离职交接（人工指定）：「${从}」${实体.说}交给「${给}」，等对方确认；全公司找不到别的能接手的人，系统管理员放行「${给}」（暂停接收），原因：${原因.trim()}${r.留别线 ? `；${留别线话(r.留别线)}` : ""}`,
    detail: { from: fromId, to: toId, 交接: r.交接, 待确认: true, 人工指定: true, 原因: 原因.trim(), ...(r.留别线 ? { 留别线: r.留别线 } : {}) },
  });
  await 交接通知(me, r.交接, "发起");
  刷新();
  return { ok: true, message: 等确认(给) + (r.留别线 ? `；${留别线话(r.留别线)}` : ""), 交接: r.交接, ...(r.留别线 ? { 留别线: r.留别线 } : {}) };
}
