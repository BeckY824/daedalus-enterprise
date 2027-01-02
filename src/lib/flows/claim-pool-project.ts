/**
 * 领公海项目（T-1798，从 lib/project/db.ts 搬来）：单个领、批量领要串起持有上限、公海跟着领、市场转客户、通知这些企业版步骤，放在办事流程层，
 * 项目这块不用引它们。
 */
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 项目分出后只能销售 } from "@/lib/biz-core/owner-sales-only";
import { 项目冷却问题们 } from "@/lib/biz-core/return-cooldown-db";
import { 查完再写 } from "@/lib/check-then-write";
import { type 组织规则 } from "@/lib/project-core/org-rules";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织, type 组织 } from "@/lib/biz-core/org";
import { 没设业务角色, 没业务角色不能领话, 不能领公海话, 能领公海, 只读角色, 只读话of } from "@/lib/biz-core/permissions";
import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import { 公海客户放回人们 } from "@/lib/biz-core/owner-log-db";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 看全部 } from "@/lib/team-scope";
import { 公海规则, 原负责人不能领回提示, 拦单独领项目, 项目不能单独领提示, 拦客户公海里的项目, 客户在公海项目不单领提示 } from "@/lib/project-core/pool-rules";
import { 单项目客户跟着领, 领项目连带超上限 } from "@/lib/enterprise/pool-link";
import { 进出公海重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 读客户状态, 项目的客户们, 原状态记到出公海痕 } from "@/lib/biz-core/cust-status-undo";
import { 项目口 } from "@/packs/project-steps";
import { 项目放回人, 项目回避人, 回避人of } from "@/lib/biz-core/pool-owner";
import { 换负责人待办, 待办痕 } from "@/lib/biz-core/carry-tasks";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 整批或不做, type 谁 } from "@/lib/project-core/db";
import { 持有上限起点, 整批核上限 } from "@/lib/biz-core/holding-cap";
import { 记转让 } from "@/lib/biz-core/owner-trace-write";
import { 在职, type 结果 } from "@/lib/project/db";

const 领走了 = { ok: false as const, error: "这个项目已经被人领走了，刷新看看" };

/**
 * 从公海领取：除了原负责人谁都能领（企业版 10-26 定稿「非原负责人均可领取」，别的版本本来就不能自己领回）。领了就是新负责人，记一行 pool-claim。
 * 开了持有上限的，到上限了领不了。带待办（C-06）：进公海时关掉的那批待办重新打开给我，没传不碰
 */
export async function 领取公海项目(me: 谁, projectId: string, 带待办?: boolean): Promise<结果> {
  const 备 = await 领公海项目准备(me, [projectId], 带待办);
  if (!备.ok) return 备;
  const r = await 查完再写(async (tx) => {
    // 动手前记下客户存的状态，末尾记到这一下的 pool-claim 上，撤销公海项目 原样还回（同 在事务里领公海项目们，cust-status-undo.ts）
    const 动手时 = new Date();
    const 原状态 = await 读客户状态(tx, await 项目的客户们(tx, [String(projectId ?? "")]));
    const x = await 领一个公海项目(tx, me, String(projectId ?? ""), 备.上下文, true);
    if (x.ok) {
      // 领出公海 = 又在推：客户状态按在推项目优先重算（cust-status-auto-db.ts 进出公海重算）
      await 进出公海重算(tx, [x.customerId]);
      await 原状态记到出公海痕(tx, 原状态, 动手时);
    }
    return x;
  });
  if (!r.ok) return r;
  if (r.同事待分配.length) await (await import("@/lib/enterprise/notice-sources")).同事待分配随客户通知(me.id, me.id, r.同事待分配);
  return { ok: true };
}

/**
 * 批量领公海项目（公海页勾了几行项目一起领）：一个事务里逐个领，领不了的（被人领走、原负责人、已结束……）各说各的原因、不拦别的；
 * 持有上限整批核（M-公海-18，11-10）：这一批领完会超上限就一个都不领，回 超 那句话。客户行一起勾了的走 pool-actions 领取（带 项目ids），同一个事务
 */
export async function 领取公海项目们(me: 谁, projectIds: string[], 带待办?: boolean): Promise<{ ok: true; 领到: string[]; 没领到: { id: string; 原因: string }[] } | { ok: false; error: string }> {
  const ids = [...new Set(projectIds.filter((x) => typeof x === "string" && x))];
  if (!ids.length) return { ok: true, 领到: [], 没领到: [] };
  const 备 = await 领公海项目准备(me, ids, 带待办);
  if (!备.ok) return 备;
  const r = await 整批或不做(() => 查完再写(async (tx) => {
    const 起 = await 持有上限起点(tx, 备.上下文.规则, me.id);
    const 结果 = await 在事务里领公海项目们(tx, me, ids, 备.上下文);
    await 整批核上限(tx, 起, "领");
    return 结果;
  }));
  if (!r.ok) return { ok: false, error: r.超 };
  if (r.值.同事待分配.length) await (await import("@/lib/enterprise/notice-sources")).同事待分配随客户通知(me.id, me.id, r.值.同事待分配);
  return { ok: true, 领到: r.值.领到, 没领到: r.值.没领到 };
}

/**
 * 同一个事务里逐个领（不核上限，调用方整批核）。
 * 领到的项目各自客户动手前存的客户状态（领完会重算）记到这一下的 pool-claim 上，撤销公海项目 原样还回（cust-status-undo.ts）
 */
export async function 在事务里领公海项目们(
  tx: Prisma.TransactionClient, me: 谁, ids: string[], 上下文: 领项目上下文,
): Promise<{ 领到: string[]; 没领到: { id: string; 原因: string }[]; 同事待分配: 同事待分配们 }> {
  const 领到: string[] = [];
  const 没领到: { id: string; 原因: string }[] = [];
  const 同事待分配: 同事待分配们 = [];
  const 出了的客户 = new Set<string>();
  const 动手时 = new Date();
  const 原状态 = await 读客户状态(tx, await 项目的客户们(tx, ids));
  for (const id of ids) {
    const x = await 领一个公海项目(tx, me, id, 上下文, false);
    if (x.ok) {
      领到.push(id);
      同事待分配.push(...x.同事待分配);
      出了的客户.add(x.customerId);
    } else 没领到.push({ id, 原因: x.error });
  }
  // 整批领完攒齐客户一次重算客户状态（同 领取公海项目），不逐个项目算
  await 进出公海重算(tx, 出了的客户);
  await 原状态记到出公海痕(tx, 原状态, 动手时);
  return { 领到, 没领到, 同事待分配 };
}

/** 领公海项目事务外先备好的：规则、市场转客户那一套（动态引）、带不带待办 */
export type 领项目上下文 = {
  规则: 组织规则;
  市场: typeof import("@/lib/enterprise/market-transfer") | null;
  org: 组织 | null;
  way: string;
  带待办?: boolean;
  /** E-926 二：事务外先查好的公海转回冷却挡（项目 id → 提示，只写剩余天数）；没挡的不在里面。读库不进事务 */
  冷却话?: Map<string, string>;
};
type 同事待分配们 = Awaited<ReturnType<typeof import("@/lib/enterprise/market-transfer")["转客户给销售"]>>["同事待分配"];

/**
 * 领公海项目（单个、批量都走）事务外那一段：进门（业务角色、只读、能不能领）、读规则；
 * 客户创建人、负责人都是市场的，销售领了公海项目客户也给他（P-公海-11、X-60）：老签约要在事务外、换负责人之前钉住；分配方式记「公海捞取」
 */
export async function 领公海项目准备(me: 谁, projectIds: string[], 带待办?: boolean): Promise<{ ok: true; 上下文: 领项目上下文 } | { ok: false; error: string }> {
  // 没设业务角色的不能领（11-03 用户定）：权限只认业务角色。分配（别人分给他）不走这里
  // 停用的人业务角色已清，先说停用，话才准
  if (有规矩("项目") && 没设业务角色(await 权限组织(), me.id)) return { ok: false, error: (await 在职(prisma, me.id)) ? 没业务角色不能领话 : "账号已停用" };
  // 只读管理员先说只读（11-03 B2-1：原来落到「项目不能单独领」，同领客户 pool-actions 领取）
  if (有规矩("项目") && 只读角色(me, await 权限组织())) return { ok: false, error: 只读话of(me, await 权限组织()) };
  // 角色不领公海的（市管、渠运、项目组员、只看某人的，V3.5.1）
  if (有规矩("项目") && !能领公海(me, await 权限组织())) return { ok: false, error: 不能领公海话 };
  // 公海按业务线开着：只能领本线的公海项目（P-公海-21；关着不拦）
  {
    const 别线领 = await (await import("@/lib/biz-core/pool-line-guard")).公海领取按线拦(prisma, me, await 权限组织(), { 项目: projectIds.map((x) => String(x ?? "")).filter(Boolean) });
    if (别线领) return { ok: false, error: 别线领 };
  }
  const 规则 = await 生效组织规则();
  // 动态引：market-transfer → carry-over-db → 本文件
  const 市场 = 有规矩("项目") ? await import("@/lib/enterprise/market-transfer") : null;
  const org = 市场 ? await 权限组织() : null;
  if (市场 && org) {
    let 钉 = false;
    for (const id of projectIds) {
      const p0 = await 看全部(() => prisma.project.findUnique({ where: { id: String(id ?? "") }, select: { id: true, customerId: true } }));
      if (p0 && (await 市场.公海项目市场转(prisma, org, p0, me.id, true))) 钉 = true;
    }
    if (钉) await (await import("@/lib/contract-owner")).钉住老签约();
  }
  const way = 市场 ? await (await import("@/lib/biz-core/dict")).分配方式叫法(2) : "";
  // E-926 二：领取也挡公海转回冷却（本人领，经上级明确 false；先回收暂停、再冷却）。事务外一批查好（项目自己的 + 所在客户的，T-0975），事务里只查表
  const 冷却话 = await 项目冷却问题们(projectIds.map((x) => String(x ?? "")).filter(Boolean), me.id, me.id, undefined, false);
  return { ok: true, 上下文: { 规则, 市场, org, way, 带待办, 冷却话 } };
}

/**
 * 在事务里领一个公海项目。查上限 = true：这一个自己核持有上限（单个领）；批量领传 false，整批写完由调用方 整批核上限 一次核（M-公海-18，11-10 超了整批不领）
 */
export async function 领一个公海项目(
  tx: Prisma.TransactionClient, me: 谁, id: string, 上下文: 领项目上下文, 查上限: boolean,
): Promise<{ ok: true; 同事待分配: 同事待分配们; customerId: string } | { ok: false; error: string }> {
  const { 规则, 市场, org, way, 带待办 } = 上下文;
  const p = await tx.project.findUnique({ where: { id } });
  // 两人同时领：先进来的领走了，项目就落到后进来那位的范围外（业务员只看自己的 + 公海），带限定查是空的；
  // 不带限定再看一眼，还在就是被人领走了，不是删了（D-35）
  if (!p) {
    const 真 = await 看全部(() => tx.project.findUnique({ where: { id }, select: { id: true, pooledAt: true, customerId: true } }));
    if (!真) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    // 还在公海、只是我看不到：是我放回的（原负责人回避），话说准（11-03 完成度 B4-3）
    if (真.pooledAt && 有规矩("项目") && !公海规则.原负责人能领回 && (await 项目回避人(tx, id)) === me.id) return { ok: false as const, error: 原负责人不能领回提示 };
    // 所在客户还在我的冷却里，这个项目我看不到（T-0975）：说还差几天，不说成被人领走
    const 冷 = 真.pooledAt ? 上下文.冷却话?.get(id) : undefined;
    if (冷) return { ok: false as const, error: 冷 };
    // 客户还在公海、是我放回的（冷却话只管已经离开公海的客户）：一样看不到，别说成被人领走了
    if (真.pooledAt && 有规矩("项目") && !公海规则.原负责人能领回 && (await 公海客户放回人们(tx, [me.id], [真.customerId])).size) { const 天 = await 读冷却天数(tx); return { ok: false as const, error: `这个项目的客户是你放回公海的，${天 === null ? "" : `${天} 天内`}领不回来` }; }
    return 领走了;
  }
  if (!p.pooledAt) return 领走了;
  if (!(await 在职(tx, me.id))) return { ok: false as const, error: "账号已停用" };
  // 已结束的项目不能单独领（X-70、P-公海-02）：老数据里已在公海、又有结局的，要领走客户整包
  if (有规矩("项目") && p.result) return { ok: false as const, error: `这个项目已经结束（${p.result}），不能单独领取` };
  // 企业版统一公海（P7，迁移 079）：客户在客户公海里且标了无效，项目也领不了
  if (有规矩("项目")) {
    const c = await 看全部(() => tx.customer.findUnique({ where: { id: p.customerId }, select: { poolInvalidAt: true, pool: { select: { customerId: true } } } }));
    if (c?.pool && c.poolInvalidAt) return { ok: false as const, error: "这位客户已标成无效客户，领不了，要系统管理员先恢复" };
  }
  // 原负责人领不回：企业版看 公海规则（10-26 定稿「非原负责人均可领取」），别的版本照旧。
  // 原负责人 = Project.poolPrevOwnerId（最后一次进公海前的负责人，E-417 包 2；企业版进公海清了 ownerId，pool-owner.ts）
  const 列 = await 项目放回人(tx, p.id); // 原列只查这一次；下面留痕用的 原 和拦人的 拦 都从它算
  const 原 = 列 ?? (p.ownerId || null); // 列没记的老数据照旧按 ownerId 认
  // E-978：拦的判定带 90 天冷却（满 90 天原负责人能领回）；留痕 / 卡点交接仍认上面的原列（不受冷却）。和项目页同一个函数（原列非空用回避人，否则 ownerId）
  const 拦 = 回避人of({ poolPrevOwnerId: 列, pooledAt: p.pooledAt }, p.ownerId, await 读冷却天数(tx));
  if (me.id === 拦 && !(有规矩("项目") && 公海规则.原负责人能领回)) return { ok: false as const, error: 有规矩("项目") ? 原负责人不能领回提示 : "自己放回公海的项目不能自己领回" };
  // E-926 二：公海转回冷却（被系统收回 / 放回公海的，90 天内谁领都回不到原负责人）
  const 冷却话 = 上下文.冷却话?.get(id);
  if (冷却话) return { ok: false as const, error: 冷却话 };
  // 规则关着时项目不单独领（无效客户、原负责人先说更具体的原因）；11-09 起开着（M-公海-06）
  if (拦单独领项目()) return { ok: false as const, error: 项目不能单独领提示 };
  // 客户在客户公海里的，项目随整包（M-公海-06），要领客户
  if (拦客户公海里的项目(!!(await 看全部(() => tx.customerPool.findUnique({ where: { customerId: p.customerId }, select: { customerId: true } }))))) return { ok: false as const, error: 客户在公海项目不单领提示 };
  // 开关 领项目带走单项目客户 开着时客户名下别的公海项目一起来，一起数（M-公海-18）
  // 市场转客户时客户上同事待分配的项目随客户一起进手，一起数（同 分配线索，M-公海-18）
  const 转 = 市场 && org ? await 市场.公海项目市场转(tx, org, p, me.id, true) : null;
  if (查上限) {
    const 超 = await 领项目连带超上限(tx, 规则, me.id, p, 转?.另进 ?? 0);
    if (超) return { ok: false as const, error: 超 };
  }
  // T-0226：领公海项目也一样——领出来就是已分出，领的人不是销售（条线总管理）不能当负责人
  const 领非销售 = await 项目分出后只能销售(me.id, [p.id], tx, undefined, true);
  if (领非销售) return { ok: false as const, error: 领非销售 };
  await tx.project.update({ where: { id: p.id }, data: { ...换负责人(me.id), pooledAt: null } });
  await 项目口.分到人补底价提醒(tx, [p.id]); // E-797
  // 进公海时关掉的那批待办（C-06）：勾着重新打开给我；市场转客户的待办计划还归市场（P-转-10），勾不算数
  const 带 = 转 ? undefined : 带待办;
  const 几条 = await 换负责人待办(tx, p, 原, me.id, 带);
  await 记转让(tx, p, me.id, 原, me.id, "pool-claim", 待办痕(带, 几条));
  // 企业版线索公海的项目单独领，客户负责人不变（M-公海-06；开关 领项目带走单项目客户 关着，pool-link.ts）
  await 单项目客户跟着领(tx, p.customerId, me.id, me.id, 带);
  // 例外：客户创建人、负责人都是市场 → 客户整体给领的销售，记「分配」不算转客户（P-公海-11、X-60）
  // 推节点 false：销售自己领，不是市场分配，带过来的不推进线索验证（审核 11-18）
  const 同事待分配 = 转 && 市场 ? (await 看全部(() => 市场.转客户给销售(tx, p.customerId, 转.原, me.id, me.id, way, false))).同事待分配 : [];
  return { ok: true as const, 同事待分配, customerId: p.customerId };
}
