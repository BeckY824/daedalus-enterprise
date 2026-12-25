/**
 * 操作留痕。
 *
 * 「全员可见可改」这个决策成立的前提就是有据可查：不限制谁能改，
 * 但每次改了什么、谁改的、什么时候改的都留下来，出问题能追溯。
 * 因此这里记的是**写操作**，读操作不记（噪音太大，也没有追溯价值）。
 *
 * 两条硬规则：
 *   1. 写日志失败绝不能连累业务操作本身——宁可少一条日志，不能让销售存不上数据
 *   2. 日志只增不改不删，且不与 User 建外键，成员被删也不该影响历史记录
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "./prisma";
import { dayjs } from "./utils";
import { CUSTOMER_FIELD_LABELS } from "./concurrency";
import { 写批量对象 } from "./enterprise/audit-targets";
import { 项目们的客户ids } from "./enterprise/release-cap-targets";
import { 看全部 } from "./team-scope";
import { 全进程上下文 } from "./process-als";

export type Actor = { id: string; name: string };

/** 这一段里写的操作日志在摘要末尾标来源（飞书卡片上点的，T-0468）；没包住 = 摘要原样 */
const 审计来源 = 全进程上下文<string>("审计来源");
export const 带审计来源 = <T>(来源: string, fn: () => Promise<T>): Promise<T> => 审计来源.run(来源, async () => await fn());

export async function recordAudit(input: {
  user: Actor;
  /** create | update | delete | assign | convert | deactivate | ... */
  action: string;
  /** 对象类型，如 Customer / Contract / Lead / User / Channel */
  entity: string;
  entityId?: string | null;
  /** 一句话说明，直接给人看 */
  summary: string;
  /** 结构化明细，存 JSON 字符串 */
  detail?: unknown;
  /**
   * 批量操作涉及的对象（1213A-B3）：一次动了多位客户 / 多个项目时，把每一位的 id 逐个记下来（AuditLogTarget），
   * 按客户查操作记录才查得到。entity 默认取上面的 entity；和 entityId 相同的那一位不重复记
   */
  targets?: {
    entity?: string;
    ids: readonly (string | null | undefined)[];
    /** 对象是项目时（线索公海那几处）：同时把这些项目所属的客户记进清单（对象类型 Customer），按客户查得到 */
    含所属客户?: boolean;
  };
  /** 跟日志一个事务里要一起写的（原文就记在这条日志里，如手填的转让原因登待归纳）。这笔写坏时只补写日志 */
  同笔?: (tx: Prisma.TransactionClient, logId: string) => Promise<void>;
}): Promise<string | null> {
  try {
    const 来源 = 审计来源.getStore();
    const data = {
      userId: input.user.id,
      userName: input.user.name,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      summary: 来源 ? `${input.summary}（来自${来源}）` : input.summary,
      detail: input.detail === undefined ? null : JSON.stringify(input.detail),
    };
    if (!input.targets?.ids.length && !input.同笔) {
      const 行 = await prisma.auditLog.create({ data, select: { id: true } });
      return 行?.id ?? null;
    }
    // 带对象清单的批量日志：日志和清单放同一个小事务（日志已有、清单没写全 = 按客户查会漏）。
    // 这个事务是日志自己的，不是业务事务：业务动作早已提交。等锁口径同 查完再写（maxWait 10 秒、限时 15 秒）
    try {
      return await prisma.$transaction(async (tx) => {
        const 行 = await tx.auditLog.create({ data, select: { id: true } });
        await input.同笔?.(tx, 行.id);
        const t = input.targets;
        if (!t?.ids.length) return 行.id;
        await 写批量对象(tx, 行.id, t.entity ?? input.entity, t.ids, input.entityId);
        if (t.含所属客户) {
          const 项目ids = t.ids.filter((x): x is string => typeof x === "string" && !!x);
          await 写批量对象(tx, 行.id, "Customer", await 看全部(() => 项目们的客户ids(tx, 项目ids)));
        }
        return 行.id;
      }, { maxWait: 10_000, timeout: 15_000 });
    } catch (e) {
      // 清单写坏：整个小事务已回滚；补写一条不带清单的日志（内容照旧），不许整条丢（按客户查不到这条，但按操作人 / 时间查得到）
      console.error("写操作日志的对象清单失败，改写不带清单的日志：", e);
      const 行 = await prisma.auditLog.create({ data, select: { id: true } });
      return 行?.id ?? null;
    }
  } catch (e) {
    // 留痕是旁路，塌了也不能把主流程带下水
    console.error("写操作日志失败：", e);
    return null;
  }
}

/** 把「哪些字段变了、从什么变成什么」整理成人能读的明细 */
export function describeCustomerChanges(
  keys: readonly string[],
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  labels: Record<string, string> = CUSTOMER_FIELD_LABELS,
) {
  return keys.map((k) => ({
    字段: labels[k] ?? k,
    原值: 展示(k === "expectedSignAt" ? before.expectedSignOn ?? before[k] : before[k]),
    新值: 展示(k === "expectedSignAt" ? after.expectedSignOn ?? after[k] : after[k]),
  }));
}

function 展示(v: unknown): string {
  if (v == null || v === "") return "（空）";
  /**
   * 按**本地时区**渲染，不能用 toISOString().slice(0,10)。
   * 预计签约这类日期存的是当地零点，在东八区就是 UTC 前一天的 16:00——
   * 取 ISO 前十位等于记成前一天。一条写着「改成 10-14」的留痕，
   * 而库里和页面上都是 10-15，比没有留痕更糟：它会让人以为有人又改过一次。
   */
  if (v instanceof Date) return dayjs(v).format("YYYY-MM-DD");
  return String(v);
}
