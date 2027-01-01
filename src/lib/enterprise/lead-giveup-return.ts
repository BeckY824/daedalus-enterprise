/**
 * 豁免 · 没开自动分配时（T-0737，E-1413 第 9 条）：不挑下一位，线索退回待分配。
 *   - 负责人一格放回建线索的人；他停用了 / 就是豁免的人自己 / 是别线的：本线市场管理 → 没设线的市场管理 → 系统管理员。
 *     设了「只看某人」的只能看，三种人里都跳过（T-0819）。不放给别线的（客户跨线不跟着走，会留在豁免的人名下）；一个都没有 = 不成、不扣次数
 *   - 换负责人、标待分配、转让痕、占的那次写上接手人、停超时链：同一个事务；负责人已不是本人（先被转走 / 改派）= 不成
 *   - 客户随线索（同超时转那套判法，只多一条：占位的人没设线，客户也跟着走）；通知能分配的人和豁免的人；不记待补（没有自动分配就没有「下一条先补」）
 */
import { 名下挂着移交, 客户移交中项目话 } from "./transfer-recheck";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { 放弃转理由 } from "@/lib/project-core/timeout";
import { 勾掉将回收提醒 } from "@/lib/project-core/reclaim-day"; import { 记转让 } from "@/lib/biz-core/owner-trace-write";
import { 将回收提醒跟着换人 } from "@/lib/project-core/db";
import { 换负责人待办, 待办痕, 接上待办痕 } from "@/lib/biz-core/carry-tasks";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 验证中不能改派 } from "@/lib/project-core/lead-verify-guard";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 读线部门 } from "./assign-eta";
import { 超时转的线 } from "./flow-line-core";
import { 管理员类别们of } from "@/lib/project-core/org-core";
import { 读组织于 } from "@/lib/biz-core/org";
import { 接手人的线 } from "@/lib/biz-core/owner-same-line-core";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 只看的人 } from "@/lib/biz-core/permissions";
import { 系统操作人 } from "./scheduled-assign";
import { 客户随线索, type 客户去向 } from "./reply-overdue";
import { 发待分配提醒 } from "./lead-full-notice";
import { 放弃通知种类 } from "./lead-giveup-core";
import { notify } from "./notify";

const 没扣话 = "没扣本月豁免次数";
const 不在手上了 = `这条线索已经不在你名下了，刷新看看（${没扣话}）`;

export async function 豁免退回待分配(
  me: SessionUser, p: { id: string; name: string; creatorId: string; customerId: string }, 占: string, 原因: string, 现在: Date,
): Promise<{ ok: true; 接手人: string; 客户去向: 客户去向 } | { ok: false; error: string }> {
  if (!(await 规则开着("线索分配"))) return { ok: false, error: `规则「线索分配」关着，这条没退成。${没扣话}，线索还在你手上` };
  // 都在进事务前读好：事务占着库的唯一连接
  const org = await 读组织于(prisma);
  const [设, 规则, 存] = await Promise.all([读线部门(), 生效组织规则(), prisma.project.findUnique({ where: { id: p.id }, select: { flowLine: true } })]);
  const 线 = 超时转的线(org, 设, 存?.flowLine, me.id);
  // 不用整个 不能当负责人话：占位可以是系统管理员（只读管理员那条会把他们也排掉），只取「只看某人」这一条
  const 能占 = (id: string) => id !== me.id && !只看的人(org, id);
  const 市场们 = [...org.成员.keys()].filter((id) => 能占(id) && 管理员类别们of(org, id).has("市场管理")).sort();
  const 线of = (id: string) => 接手人的线(org, id);
  const 别线 = (id: string) => !!线of(id) && 线of(id) !== 线;
  const 建的人能接 = 能占(p.creatorId) && org.成员.has(p.creatorId) && !(线 && 别线(p.creatorId));
  const 回给 = 建的人能接
    ? p.creatorId
    : 市场们.find((id) => 线 && 线of(id) === 线) ?? 市场们.find((id) => !线of(id)) ?? 系统管理员们(org).filter((id) => 能占(id) && !别线(id)).sort()[0];
  if (!回给) return { ok: false, error: `这条退不回去：建线索的人接不了，也没有${线 ? `${线}线或` : ""}没设业务线的市场管理、系统管理员能接，请找管理员处理。${没扣话}，线索还在你手上` };
  const 错 = await 看全部(() => 查完再写(async (tx): Promise<string | null> => {
    const 行 = await tx.project.findUnique({ where: { id: p.id } });
    if (!行 || 行.deletedAt || 行.ownerId !== me.id) return 不在手上了;
    const 验证中 = await 验证中不能改派(tx, p.id);
    if (验证中) return 验证中;
    if (await 名下挂着移交(tx, [行.customerId], me.id)) return `${客户移交中项目话}（${没扣话}）`;
    const 改 = await tx.project.updateMany({
      where: { id: p.id, ownerId: me.id, phase: "线索", result: null, ...项目不在公海, awaitAssignAt: null },
      data: { ...换负责人(回给), awaitAssignAt: 现在 },
    });
    if (改.count !== 1) return 不在手上了;
    await 将回收提醒跟着换人(tx, 行, me.id, 回给);
    const 几条 = await 换负责人待办(tx, 行, me.id, 回给, true);
    // 操作人 系统 + 豁免那几个字：同转出，不重置回收起点（timeout.ts 是超时自动转痕）
    await 记转让(tx, 行, 系统操作人.id, me.id, 回给, "transfer", 接上待办痕(`${me.name} ${放弃转理由}，原因：${原因}，已退回待分配`, 待办痕(true, 几条)));
    await 勾掉将回收提醒(tx, 规则, { ...行, ownerId: 回给 }, 现在);
    await tx.entLeadGiveUp.update({ where: { id: 占 }, data: { toUserId: 回给 } });
    await tx.entReplyOverdue.updateMany({ where: { projectId: p.id, stoppedAt: null }, data: { stoppedAt: 现在 } });
    return null;
  }));
  if (错) return { ok: false, error: 错 };
  // 线索已经退了、次数已经扣了：下面出错只记日志，照常回成功（不能让调用方把次数退掉）
  const 记错 = (哪步: string) => (e: unknown) => console.error(`[豁免] ${p.id} ${哪步}`, e);
  let 去向: 客户去向 = "不动";
  let 名们 = new Map<string, string>();
  try {
    去向 = (await 客户随线索(p.id, p.customerId, me.id, 回给, undefined, true)).去向;
  } catch (e) {
    记错("客户没跟过去")(e);
  }
  try {
    名们 = new Map((await prisma.user.findMany({ where: { id: { in: [回给, p.creatorId] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    await recordAudit({
      user: { id: me.id, name: me.name }, action: "giveup", entity: "Project", entityId: p.id,
      summary: `豁免：「${p.name}」退回待分配，原因：${原因}`,
      detail: { 原负责人: me.id, 退回待分配: true, 占位: 回给, 原因, 客户: 去向 },
    });
  } catch (e) {
    记错("操作日志没记上")(e);
  }
  await 发待分配提醒(org, [{ id: p.id, 名: p.name }], 名们.get(p.creatorId) ?? "已停用的同事", `${me.name} 按豁免退回，原因：${原因}`, 现在).catch(记错("待分配提醒没发出去"));
  await notify([me.id], {
    kind: 放弃通知种类,
    title: `已豁免：${p.name}`,
    body: `已退回待分配（原因：${原因}），由能分配的人重新分`,
    key: `giveup:${p.id}:${me.id}:${占}`,
  }).catch(记错("确认通知没发出去"));
  return { ok: true, 接手人: 名们.get(回给) ?? 回给, 客户去向: 去向 };
}
