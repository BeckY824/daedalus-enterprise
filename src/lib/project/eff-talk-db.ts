import { 统计起算沟通条件, 统计起算条件 } from "@/lib/enterprise/stats-start";
import { 别线公海客户们, 别线内容不显示 } from "@/lib/enterprise/pool-line-view";
import { 冷却内容不显示, 冷却收起的沟通 } from "@/lib/enterprise/cooldown-talk-hide";
import type { 谁 as 看的人 } from "@/lib/enterprise/permissions";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 成员表有效沟通, 沟通没删, 只算无效 } from "@/lib/enterprise/meaningless-dup";
import { 不是同号留痕 } from "@/lib/enterprise/same-number-mark";
import { 公海文字打码, 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import type { 组织 } from "@/lib/enterprise/org";
import { 系统 as 系统操作人, 超时自动转理由 } from "./timeout";
import { 复盘列表每页, 夹页 } from "./review-tabs";
import { 最近几周, 拼人行, 收到这一组, 看得到的组们, 组长of, type 周, type 周计数, type 有效沟通数 } from "./eff-talk";
import { dayjs } from "@/lib/utils";
import { 跟进方式名 } from "@/lib/follow-method";

/**
 * 有效沟通一档的取数（T-0206）：按库里分组算，不逐行拉回；句数 = 周数 × 3（有效、无效、超时被转各按人分组数一次），不随人数涨
 * （人多到 500 以上才多一段，分段查）。判定用现成那一处：有效 = 成员表有效沟通（没删、不是任务 / 提醒、不是同号再次录入留痕、没有无效标记），
 * 无效 = 同样三条 + 有无效标记（EntFollowUpInvalid）；导入 / 同步撞号写的备注也是同号留痕（P-沟通-06），两边都不算。
 * 沟通按 occurredAt 落周（同复盘「沟通」页签）；按记录人（FollowUp.ownerId）算，不是按项目负责人。
 * 超时被转 = 项目留痕 transfer、操作人系统、原因含「超时未跟进自动转」，按 fromOwnerId（转走那一刻的负责人）、at 落周；主动放弃转不算。
 * 范围 谁 = 看板的人 给的那一圈（undefined = 不限人）；这里不另判权限，只在企业版复盘页里调（页面那边判），所以一律 看全部（范围由 谁 明说，不靠限定层）。
 */
const 沟通基 = { ...沟通没删, type: 成员表有效沟通.type, ...不是同号留痕 };
const 有效条件 = 成员表有效沟通;
const 无效条件 = { ...沟通基, ...只算无效 };

export async function 有效沟通of(
  谁: readonly string[] | undefined,
  q: { 周数: number; 组?: string; org: 组织; now?: Date },
): Promise<有效沟通数> {
  const 周们 = 最近几周(q.now ?? new Date(), q.周数);
  // 数据核算起始时间（228）：沟通按所属客户建档日截；没设 = 条件逐字不变
  const 沟通起算 = await 统计起算沟通条件(); // 264-3：挂项目按项目建档日、没挂按客户建档日
  const 客户截 = 沟通起算 ? { AND: [沟通起算] } : {};
  // 转走（节点记录）按所属项目建档日截，同沟通；没设 = 不加
  const 项目起算 = await 统计起算条件();
  const 收 = 收到这一组(q.org, 谁, q.组);
  const 范围 = 收.谁;
  const 组选项 = 看得到的组们(q.org, 谁);
  const 取沟通 = (where: object) => prisma.followUp.groupBy({ by: ["ownerId"], where, _count: { _all: true } }).then((rs) => rs.map((r) => ({ id: r.ownerId as string | null, n: r._count._all })));
  const 取转走 = (where: object) => prisma.projectNodeLog.groupBy({ by: ["fromOwnerId"], where, _count: { _all: true } }).then((rs) => rs.map((r) => ({ id: r.fromOwnerId, n: r._count._all })));
  const 落计数 = (行们: { id: string | null; n: number }[]) => {
    const m = new Map<string, number>();
    for (const r of 行们) if (r.id) m.set(r.id, (m.get(r.id) ?? 0) + r.n);
    return m;
  };
  const 沟通们 = (条件: object): Promise<Map<string, number>[]> =>
    Promise.all(周们.map(async (w) => {
      const 基 = { ...条件, ...客户截, occurredAt: { gte: w.始, lt: w.止 } };
      return 落计数(范围 ? await 分段查(范围, (段) => 取沟通({ ...基, ownerId: { in: 段 } })) : await 取沟通(基));
    }));
  const 转走们 = (): Promise<Map<string, number>[]> =>
    Promise.all(周们.map(async (w) => {
      const 基 = { kind: "transfer", userId: 系统操作人.id, reason: { contains: 超时自动转理由 }, at: { gte: w.始, lt: w.止 }, ...(项目起算 ? { project: 项目起算 } : {}) };
      return 落计数(范围 ? await 分段查(范围, (段) => 取转走({ ...基, fromOwnerId: { in: 段 } })) : await 取转走({ ...基, fromOwnerId: { not: null } }));
    }));

  const 计数: 周计数 = await 看全部(async () => {
    const [有效, 无效, 转走] = await Promise.all([沟通们(有效条件), 沟通们(无效条件), 转走们()]);
    return { 有效, 无效, 转走 };
  });
  // 要摆的人：范围里的人（没记也摆一行）；不限人时摆在职的销售 / 销售管理，再加上有数的人（含已停用的）
  const 要摆 = 范围 ?? [...q.org.成员.values()].filter((m) => m.角色们.includes("sales") || m.角色们.includes("sales_mgr")).map((m) => m.userId);
  const 有数的 = new Set<string>();
  for (const 类 of [计数.有效, 计数.无效, 计数.转走]) for (const m of 类) for (const id of m.keys()) 有数的.add(id);
  const 组们 = new Set<string>();
  for (const id of [...要摆, ...有数的]) { const g = 组长of(q.org, id); if (g) 组们.add(g); }
  for (const g of 组选项) 组们.add(g);
  const 要名 = [...new Set([...要摆, ...有数的, ...组们])];
  const users = await 看全部(() => 分段查(要名, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, email: true } })));
  const 名们 = new Map(users.map((u) => [u.id, u.name || u.email] as const));
  const 组名们 = new Map([...组们].map((g) => [g, `${名们.get(g) ?? "—"} 组`] as const));
  const 行 = 拼人行(周们, 计数, 要摆, 名们, 组名们, (id) => 组长of(q.org, id));
  return {
    周们, ...行,
    组选项: 组选项.map((g) => ({ value: g, label: 组名们.get(g) ?? "—" })).sort((a, b) => a.label.localeCompare(b.label, "zh-CN")),
    当前组: 收.组,
  };
}

export type 钻取行 = { id: string; 时间: string; 客户id: string; 客户: string; 方式: string; 内容: string; 无效原因: string | null };
export type 钻取数 = { 总数: number; 页: number; 行: 钻取行[] };

/**
 * 点某人的数进去看那些沟通：记录人 = 他（必须在范围 谁 里，不在 = 空，不扩大范围）、落在这一周（不给周 = 整个区间）、有效 / 无效（不给 = 两种都列）。
 * 内容、客户名打公海码同「沟通」页签（复盘沟通of）。看的人还在 90 天回避期的，正文收起、行和条数照给（T-0771）
 */
export async function 有效沟通钻取of(
  谁: readonly string[] | undefined,
  q: { 人: string; 周们: readonly 周[]; 哪周?: string; 状态?: "ok" | "bad" | ""; 页?: number; 每页?: number; 我?: 看的人; now?: Date },
): Promise<钻取数> {
  const 每页 = q.每页 ?? 复盘列表每页;
  if (谁 && !谁.includes(q.人)) return { 总数: 0, 页: 1, 行: [] };
  const 选 = q.哪周 ? q.周们.filter((w) => w.起 === q.哪周) : [...q.周们];
  if (!选.length) return { 总数: 0, 页: 1, 行: [] };
  const 沟通起算 = await 统计起算沟通条件();
  const where = {
    ...(q.状态 === "ok" ? 有效条件 : q.状态 === "bad" ? 无效条件 : 沟通基),
    ...(沟通起算 ? { AND: [沟通起算] } : {}),
    ownerId: q.人,
    occurredAt: { gte: 选[0].始, lt: 选[选.length - 1].止 },
  };
  return 看全部(async () => {
    const 总数 = await prisma.followUp.count({ where });
    const 页 = 夹页(q.页 ?? 1, 总数, 每页);
    if (!总数) return { 总数, 页, 行: [] };
    const 们 = await prisma.followUp.findMany({
      where, orderBy: [{ occurredAt: "desc" }, { id: "asc" }], skip: (页 - 1) * 每页, take: 每页,
      select: { id: true, ownerId: true, customerId: true, occurredAt: true, title: true, content: true, type: true, method: true, customer: { select: 显名列 }, invalid: { select: { reason: true } } },
    });
    const 公海们 = await 在公海的客户们(们.map((f) => f.customerId));
    const 别线 = q.我 && q.我.id !== q.人 ? await 别线公海客户们(q.我, [...公海们], 公海们) : new Set<string>(); // 别线公海客户只给客户名（同 复盘沟通of）
    const 收起 = await 冷却收起的沟通(q.我, 们, q.now ?? new Date()); // 对本人也判，不能并进上面别线那个条件
    return {
      总数, 页,
      行: 们.map((f) => {
        const 海 = 公海们.has(f.customerId);
        const 文 = [f.title, f.content].filter((s) => s && s.trim()).join("：");
        return {
          id: f.id, 时间: dayjs(f.occurredAt).format("YYYY-MM-DD HH:mm"), 客户id: f.customerId,
          客户: f.customer ? 公海名打码(客户显名(f.customer), 海) : "—", 方式: 跟进方式名(f), 内容: 收起.has(f.id) ? 冷却内容不显示 : 别线.has(f.customerId) ? 别线内容不显示 : 公海文字打码(文, 海), 无效原因: f.invalid?.reason ?? null,
        };
      }),
    };
  });
}
