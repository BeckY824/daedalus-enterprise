/**
 * 放回公海（T-1798，从 lib/project/db.ts 搬来）：一笔手动退回要串起审批额度、退回前判断、原因归类、挂靠通知等企业版步骤，放在办事流程层，
 * 项目这块不用引它们。
 */
import { 项目退回前查联系方式, 退回号码种类表, 退回微信撞号, 退回写回微信, 记退回写回, type 微信写回痕 } from "@/lib/enterprise/return-contact-check";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { 等复核拦 } from "@/lib/biz-core/lead-verify-guard";
import { 进公海清验证 } from "@/lib/project-core/lead-verify-guard";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 占额度们, 每日上限, 通知待审批, 记管理员放回, 三选一放回状态 } from "@/lib/enterprise/release-cap"; import { 额度话 } from "@/lib/biz-core/release-cap-words";
import { 归谁of, type 归谁 } from "@/lib/biz-core/release-cap-words";
import { 三选一放回复核, type 三选一放回快照 } from "@/lib/enterprise/cold-choice-release";
import { 备单条判断, 记退回判断, type 退回判断来源, type 退回判断 } from "@/lib/enterprise/return-judge";
import { beijingDay } from "@/lib/business-clock";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 收原因, 请归原因, 登放回原因, 带手写标, type 已审原因 } from "@/lib/biz-core/reason-write";
import { 标导入未沟通放回 } from "@/lib/biz-core/import-history-read";
import { 回收原因前缀 } from "@/lib/project-core/timeout";
import { 项目们撤培育计划 } from "@/lib/project-core/nurture-plan";
import { 看全部 } from "@/lib/team-scope";
import { 单项目客户跟进公海 } from "@/lib/enterprise/pool-link";
import { 移交中的项目, 项目移交中话 } from "@/lib/biz-core/handover-db";
import { 进出公海重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 人退回录音通知 } from "@/lib/enterprise/recording/rec-notice";
import { 进公海后负责人, 进公海关待办, 进公海清组员, 进公海关主题 } from "@/lib/biz-core/pool-owner";
import { 等确认的分错线 } from "@/lib/biz-core/objection-guard";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 能进公海的阶段, type 谁 } from "@/lib/project-core/db";
import { 记转让 } from "@/lib/biz-core/owner-trace-write";
import { 能放回公海 } from "@/lib/biz-core/permissions";
import type { 结果 } from "@/lib/project/db";

/**
 * 放回公海：负责人本人、上级、总管理能放（见 能放回公海），线索 / 商机阶段才行。企业版清空负责人（ownerId 写空串，pool-owner.ts），放回去的人只记在留痕里（他就是「历史负责人」，原负责人不能自己领回，企业版和别的版本一样，见 lib/project-core/pool-rules.ts）；没做完的待办关掉，
 * 记一行 pool-release。项目组、节点、交付两项都不动。
 * 选项.分配放行：建项目向导选了「公海捞取」，分配方式已由 定分配方式 按业务角色核过（建的人不一定是负责人能放的角色），
 * 这里不再按 能放回公海 拦；阶段、复核照样核
 */
export async function 放回公海(me: 谁, projectId: string, 原因?: unknown, 选项?: { 验证放行?: boolean; 分配放行?: boolean; 跳过限额?: boolean; /** 批准后再放：提交申请时的负责人，现在不是他就不放、回这句（T-0945） */ 应归?: { id: string; 话: string }; /** 冷项目三选一的放回：事务里再核「负责人仍是我、仍到档」，并在放回台账记一行「三选一放回」（不占每日额度，E-990 二） */ 三选一?: 三选一放回快照; /** 线索放回前的判断（T-0895，开关「退回前判断」开着才看）；没给 = 没选 */ 判断?: 退回判断来源; /** 批准后再放：提交时那句是手写还是字典项（T-1086） */ 已审?: 已审原因 }): Promise<结果 | { ok: true; 线索判断: 退回判断 } | { ok: true; 待审批: true; 审批人: string[]; 归: 归谁 }> {
  // 企业版可选「回收原因」（字典，开关 reason-write 开着收手写整句），事务外先核；记在 pool-release 那行的 reason
  const 选 = await 收原因("recycle", "项目退公海", 原因, 选项?.已审);
  if (!选.ok) return 选;
  const reason = 选.值 ? `${回收原因前缀}${选.值}` : null;
  const org = await 权限组织();
  // M-公海-15（11-05 用户）：手动退回先查联系方式；建项目向导「公海捞取」（分配放行）不是退回，不查
  const 号码表 = 有规矩("项目") && !选项?.分配放行 ? await 退回号码种类表() : null;
  const 额度上限 = !选项?.分配放行 && !选项?.跳过限额 ? await 每日上限() : 0; // 事务里不再另走连接读设置（非企业版时 占额度们 自己放行，不看这个数）
  const 判断闸 = await 备单条判断(选项?.分配放行 || 选项?.验证放行 || 选项?.三选一 ? { 没问过: true } : 选项?.判断); // 不问的三处见 备单条判断
  let 写回痕: 微信写回痕[] = [], 客户也进了: string | null = null, 挂起: { 审批人: string[]; 行id: string } | null = null, 归类号: string[] = [], 进于: Date | undefined;
  const r: Awaited<ReturnType<typeof 放回公海>> = await 查完再写(async (tx) => {
    客户也进了 = null; 挂起 = null; 写回痕 = []; 归类号 = [];
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") } });
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (p.pooledAt) return { ok: false as const, error: "这个项目已经在公海里了" }; if (选项?.应归 && p.ownerId !== 选项.应归.id) return { ok: false as const, error: 选项.应归.话 };
    if (!选项?.分配放行 && !能放回公海(me, p, org)) return { ok: false as const, error: "只有项目负责人、上级或总管理能退回公海" };
    if (!(能进公海的阶段 as readonly string[]).includes(p.phase)) return { ok: false as const, error: "订单阶段的项目不能退回公海" };
    if (选项?.三选一) { const 错 = await 三选一放回复核(tx, me.id, p.id, 选项.三选一); if (错) return { ok: false as const, error: 错 }; }
    // 已结束的项目（有结局）不能单独放回公海（X-70、P-公海-02）；客户整体进公海时连带进去的不在这里（M-公海-02）
    if (有规矩("项目") && p.result) return { ok: false as const, error: `这个项目已经结束（${p.result}），不能单独退回公海` };
    // 客户正在转让交接中（11-03 完成度 C3-2）：项目跟着客户走，这时放了，接手人确认后拿不到。别人发起的交接也算
    const 移交种 = 有规矩("项目") ? (await 移交中的项目([p], tx)).get(p.id) : null; if (移交种) return { ok: false as const, error: `${项目移交中话(移交种)}，先撤回交接再退回公海` };
    const 等错线 = 选项?.分配放行 ? null : await 等确认的分错线(tx, [p.customerId]); if (等错线) return { ok: false as const, error: `${等错线}，不能退回公海` };
    if (号码表) {
      const 错 = await 看全部(() => 项目退回前查联系方式(tx, p.id, 号码表)) ?? (await 退回微信撞号(tx, [p.customerId])).get(p.customerId);
      if (错) return { ok: false as const, error: 错 };
    }
    const 等着 = 选项?.验证放行 ? null : await 等复核拦(tx, p.id);
    if (等着) return { ok: false as const, error: 等着 };
    const 核 = 判断闸(p); if (!核.ok) return 核;
    // E-612：单人单日放回公海超 20 条，第 21 条起挂待直属上级审批（计数、挂起和下面的放回同一笔事务）。
    // 向导「公海捞取」不是退回、批准后照申请人再放（跳过限额）不走这里
    if (有规矩("项目") && !选项?.分配放行 && !选项?.跳过限额) {
      const 额 = await 占额度们(tx, me, org, "project", [p.id], { reason: 选.值 ? 选.值 : null, opts: 带手写标(选项?.验证放行 ? { 验证放行: true } : 核.opts, !!选.手写), 上限: 额度上限 });
      if (!额.ok) return { ok: false as const, error: 额.error };
      if (额.已挂着.length) return { ok: false as const, error: 额度话.已在审批 };
      if (额.挂起.length) {
        const 行 = await tx.entReleaseCap.findFirst({ where: { userId: me.id, kind: "project", targetId: p.id, status: "待审批" }, select: { id: true } });
        挂起 = { 审批人: 额.审批人?.收 ?? [], 行id: 行?.id ?? p.id };
        return { ok: true as const, 待审批: true as const, 审批人: 额.审批人?.收 ?? [], 归: 归谁of([p.ownerId], me.id) };
      }
    }
    const 现在 = new Date(); 进于 = 现在; if (号码表) 写回痕 = await 退回写回微信(tx, [p.customerId]);
    // 企业版进公海清空负责人（pool-owner.ts），原负责人记在这行 pool-release 的 from 上
    await tx.project.update({ where: { id: p.id }, data: { ...换负责人(进公海后负责人(p.ownerId)), pooledAt: 现在, nextStepAt: null, nextStepText: null } });
    await 进公海清组员(tx, [p.id], me.id);
    await 进公海清验证(tx, [p.id], me.id);
    await 进公海关主题(tx, [p.id], me.id, 现在);
    await 项目们撤培育计划(tx, me, [p.id]);
    await 记转让(tx, p, me.id, p.ownerId, null, "pool-release", reason, 现在); if (核.判断) await 记退回判断(tx, [p.id], 核.判断, me.id, 现在);
    // 三选一放回：台账记一行（退回记录查得到条数），状态「三选一放回」不在 今日已用 / 额度的记数状态里，不占别的入口的额度（E-990 二）
    if (选项?.三选一) await tx.entReleaseCap.create({ data: { userId: me.id, day: beijingDay(现在), kind: "project", targetId: p.id, status: 三选一放回状态, reason: 选.值 ? 选.值 : null, createdAt: 现在 } });
    // E-604 三：导入的线索、负责人没记过有效沟通就手动放回 → 公海里带「导入后未沟通即放回」小标（建项目向导公海捞取不是放回，不标）
    if (!选项?.分配放行) await 标导入未沟通放回(tx, [p.id], 现在);
    // 企业版项目退回只进线索公海，客户不动（M-公海-02；开关 单项目客户跟着进公海 关着，pool-link.ts）；p 是改之前查的，ownerId 还是原负责人
    if (await 单项目客户跟进公海(tx, p, me.id, 现在, reason)) 客户也进了 = p.customerId;
    if (选.手写) 归类号 = await 登放回原因(tx, p, !!客户也进了, 现在, 选.值!, me.id); // T-1086：手写的原因登待归类
    await 进公海关待办(tx, p, p.ownerId, 现在);
    // 进了公海不再算在推：客户状态按剩下的项目重算（cust-status-auto-db.ts 进出公海重算）
    await 进出公海重算(tx, [p.customerId]);
    // 企业版统一公海（P7，迁移 080）：客户累计主动退回 +1（超时回收、离职交接不走这里，不算）。裸 SQL 不顶 updatedAt
    if (有规矩("项目")) await tx.$executeRaw(Prisma.sql`UPDATE "Customer" SET "poolReturns" = "poolReturns" + 1 WHERE "id" = ${p.customerId}`);
    return { ok: true as const, ...(核.判断 ? { 线索判断: 核.判断 } : {}) };
  });
  // 挂了待审批：线索还在他名下，什么都没动；事务提交了再通知审批人
  if (r.ok && "待审批" in r && 挂起) {
    const 名 = (await prisma.user.findUnique({ where: { id: me.id }, select: { name: true } }))?.name ?? "";
    await 通知待审批(名, { 收: (挂起 as { 审批人: string[] }).审批人 }, 1, (挂起 as { 行id: string }).行id, r.归);
    return r;
  }
  if (r.ok) 请归原因(归类号);
  if (r.ok && 写回痕.length) await 记退回写回({ id: me.id, name: (await prisma.user.findUnique({ where: { id: me.id }, select: { name: true } }))?.name ?? "" }, 写回痕); // T-1042；下面 E-615：系统管理员不受限但留痕
  if (r.ok && !(选项?.分配放行)) await 记管理员放回(me, org, "project", [String(projectId ?? "")]);
  // 原负责人回避名单变了（11-03），这一下就要看不到，不等范围缓存的 10 秒
  if (r.ok) 忘掉企业版范围();
  if (r.ok) await 人退回录音通知(me.id, [String(projectId), ...(客户也进了 ? await 看全部(() => prisma.project.findMany({ where: { customerId: 客户也进了!, pooledAt: 进于 }, select: { id: true } })).then((x) => x.map((p) => p.id)).catch(() => []) : [])]); // T-1173：录音的人不是点退回的人，告诉 TA；客户跟着进公海时一起进的别的项目也算
  // 客户跟着进了客户公海：关掉的挂靠申请事务提交了再通知申请人（P-挂靠-01 / 02）
  if (r.ok && 客户也进了) await (await import("@/lib/enterprise/attach-approval")).进公海挂靠通知([客户也进了]);
  return r;
}
