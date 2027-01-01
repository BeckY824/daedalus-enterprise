/**
 * 停用成员、离职交接时把没确认的客户转让了结掉，该知道的人发站内通知（T-1220）。
 * 改状态都带「还待确认」条件，和接手人点确认（了结）同时发生只成一个；通知一律事务提交后发。
 * 停用作废的行在 counts 里记「停用作废」：交接页据此带出原来选的接手人，「我发起的」里不把它说成超时作废。
 */
import type { Prisma } from "@/generated/prisma";
import { getBusiness } from "@/lib/business";
import { 停用分拣 } from "@/lib/biz-core/offboard-db";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 待审核, 已作废, 在路上条件, 读ids, 离职范围of, 离职盖住的客户, 离职盖住的项目, 是分线行 } from "@/lib/biz-core/handover-db";
import type { 离职待交接 } from "./offboard-handover";
import { 去掉过的, 点名客户 } from "./handover-missed";
import { 是项目单, 移交落点, 移交物 } from "@/lib/biz-core/handover-object";
import { 读组织于 } from "@/lib/biz-core/org";
import type { 组织 } from "@/lib/project-core/org-core";
import { 能改后台设置, 只读角色, 没设业务角色, 只看的人, type 谁 } from "@/lib/biz-core/permissions";
import { notify } from "./notify";
import { 待我接手链接 } from "./handover-link";

export const 停用作废记号 = "停用作废";
const 本次记号 = `"${停用作废记号}":`;

export type 了结掉的 = { id: string; fromUserId: string; toUserId: string; byUserId: string; 去掉: string[]; 余: number; 待审: boolean; /** 单独转项目的单（T-1777）：通知说「项目」 */ 物?: "项目" | "客户"; /** 发起人、接手人点开去哪；不带 = 客户列表 */ 落点?: { 发起: string; 接手: string } };

const 列 = { id: true, fromUserId: true, toUserId: true, byUserId: true, customerIds: true, projectIds: true, kind: true, counts: true, status: true } as const;
const 停用条件 = (id: string) => ({ kind: "转让", status: 在路上条件, OR: [{ toUserId: id }, { fromUserId: id }] });

/** 停用这位会作废哪几笔（确认框数笔数用） */
export async function 停用会作废的转让(id: string): Promise<string[]> {
  return (await 看全部(() => prisma.entHandover.findMany({ where: 停用条件(id), select: { id: true } }))).map((h) => h.id);
}

/** 停用事务里调：转给 TA 的、TA 名下正转给别人的，整笔作废。回真作废了的那几笔 */
export async function 停用作废转让(tx: Prisma.TransactionClient, id: string, 操作人: string): Promise<了结掉的[]> {
  return 看全部(async () => {
    const 出: 了结掉的[] = [];
    // 上一次停用（后来恢复过）作废的记号改名：交接页的默认接手人只认这次的；「停用作废」字样还在，「我发起的」照旧不列
    for (const h of await tx.entHandover.findMany({ where: { kind: "转让", status: 已作废, fromUserId: id, counts: { contains: 本次记号 } }, select: { id: true, counts: true } })) {
      await tx.entHandover.update({ where: { id: h.id }, data: { counts: h.counts.replace(本次记号, `"${停用作废记号}过":`) } });
    }
    for (const h of await tx.entHandover.findMany({ where: 停用条件(id), select: 列 })) {
      const 客户 = 读ids(h.customerIds);
      const r = await tx.entHandover.updateMany({
        where: { id: h.id, status: h.status },
        data: { status: 已作废, doneAt: new Date(), doneById: 操作人, counts: JSON.stringify({ ...(是项目单(h) ? { 项目: 读ids(h.projectIds).length } : { 客户: 客户.length }), [停用作废记号]: 1 }) },
      });
      if (r.count === 1) 出.push({ id: h.id, fromUserId: h.fromUserId, toUserId: h.toUserId, byUserId: h.byUserId, 去掉: 客户, 余: 0, 待审: h.status === 待审核, 物: 移交物(h), 落点: { 发起: 移交落点(h, h.byUserId), 接手: 移交落点(h, null) } });
    }
    return 出;
  });
}

/** 离职交接发起的事务里调：这几位客户上还挂着的转让先了结（只去掉这几位，余下的照旧等确认），一位客户只留一笔待确认 */
export async function 离职前了结旧转让(tx: Prisma.TransactionClient, 客户ids: readonly string[], 操作人: string): Promise<了结掉的[]> {
  const 要 = new Set(客户ids);
  return 看全部(async () => {
    const 出: 了结掉的[] = [];
    for (const h of await tx.entHandover.findMany({ where: { kind: "转让", status: 在路上条件 }, select: 列 })) {
      const 全 = 读ids(h.customerIds);
      const 去掉 = 全.filter((c) => 要.has(c));
      if (!去掉.length) continue;
      const 余 = 全.filter((c) => !要.has(c));
      const r = await tx.entHandover.updateMany({
        where: { id: h.id, status: h.status },
        data: 余.length
          ? { customerIds: JSON.stringify(余), counts: JSON.stringify({ 客户: 余.length, 去掉: [...去掉过的(h.counts), ...去掉] }) }
          : { status: 已作废, doneAt: new Date(), doneById: 操作人, counts: JSON.stringify({ 客户: 全.length, [停用作废记号]: 1 }) },
      });
      if (r.count === 1) 出.push({ id: h.id, fromUserId: h.fromUserId, toUserId: h.toUserId, byUserId: h.byUserId, 去掉, 余: 余.length, 待审: h.status === 待审核 });
    }
    return 出;
  });
}

/**
 * 作废通知：发起人（停用场景叫他另选接手人）和接手人。停用的人、操作人自己不发；接手人那条「发起」标已读（还剩客户的不标）。
 * 停用的 = 被停那位（离职交接发起时 = 原负责人）。任何错只记日志
 */
export async function 旧转让作废通知(行: readonly 了结掉的[], 停用的: string, 操作人: string): Promise<void> {
  if (!行.length) return;
  try {
    const 人 = new Map((await 分段查([停用的, ...行.flatMap((h) => [h.byUserId, h.toUserId])], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, active: true } }))).map((u) => [u.id, u]));
    const 名 = 人.get(停用的)?.name ?? "";
    for (const h of 行) {
      const 这笔 = h.余 ? `这笔转让里的 ${h.去掉.length} 位客户` : "这笔转让";
      const key = `handover:${h.id}:停用作废${h.余 ? `:${[...h.去掉].sort().join(",")}` : ""}`;
      const 收 = (u: string) => u !== 操作人 && !!人.get(u)?.active;
      // 只去掉一部分的：写到名字（按收的人打码，T-1226）
      const 哪几位 = async (u: string) => { const 话 = h.余 ? await 点名客户(h.去掉, u) : ""; return 话 ? `作废的是：${话}。` : ""; };
      if (收(h.byUserId)) await notify([h.byUserId], { kind: "交接", title: `${名}已停用，${这笔}已作废${h.toUserId === 停用的 ? "，请另选接手人" : ""}`, body: (await 哪几位(h.byUserId)) + (h.toUserId === 停用的 ? `${h.物 ?? "客户"}仍在原负责人名下。` : `这些${h.物 ?? "客户"}走离职交接，不用你再处理。`), link: h.落点?.发起 ?? "/customers", key });
      if (!h.余) await prisma.entNotice.updateMany({ where: { dedupeKey: { in: [`handover:${h.id}:发起`, `handover:${h.id}:审核`] }, readAt: null }, data: { readAt: new Date() } });
      if (!h.待审 && h.toUserId !== h.byUserId && 收(h.toUserId)) await notify([h.toUserId], { kind: "交接", title: `${名}已停用，发给你的${h.余 ? `转让里有 ${h.去掉.length} 位客户` : "转让"}已作废`, body: h.余 ? `${await 哪几位(h.toUserId)}其余仍待你确认。` : "不用再确认。", link: h.余 ? 待我接手链接 : h.落点?.接手 ?? "/customers", key });
    }
  } catch (e) {
    console.warn("[停用] 转让作废通知没发成：", e instanceof Error ? e.message : e);
  }
}

/** 只读管理员、没设业务角色的、设了「只看某人」的：一律不能处理离职交接（手填直属上级是他也不行；审核 11-18 权限 P2-9） */
export function 不能处理离职(me: 谁, org: 组织): boolean {
  return 只读角色(me, org) || 没设业务角色(org, me.id) || !!只看的人(org, me.id);
}

/** 能收「等交接」的总管理（能改后台设置的系统管理员），条件同交接页的 能交接 */
export const 能办的总管理 = (org: 组织) => [...org.成员.keys()].filter((u) => !不能处理离职({ id: u }, org) && 能改后台设置({ id: u }, org));

const 待交接标题 = (名: string, 数: { 客户: number; 项目: number }) => `${名}已停用，名下 ${数.客户 ? `${数.客户} 位客户` : `${数.项目} 个项目`}等交接`;

/**
 * 停用提交后：告诉办得了的人有人等交接（收件条件同交接页的 能交接）。直属上级在用且办得了只给他；
 * 否则给总管理（能改后台设置的），不往隔级上级找：隔级打开交接页看不到人。
 * 被停的这位若是别的停用成员的直属上级，下属那几条一起补给总管理（T-1223）。
 * 读组织于 现读：请求里缓存的组织还当他在职
 */
export async function 停用待交接通知(id: string, 名: string, 数: { 客户: number; 项目: number }, 操作人: string): Promise<void> {
  try {
    const org = await 读组织于(prisma);
    if (数.客户 || 数.项目) {
      const 上 = org.离职上级?.get(id);
      const 给上级 = !!上 && org.成员.has(上) && !不能处理离职({ id: 上 }, org);
      await notify((给上级 ? [上!] : 能办的总管理(org)).filter((u) => u !== 操作人), {
        kind: "交接",
        title: 待交接标题(名, 数),
        body: 给上级 ? "到离职交接里交给接手人。" : `TA ${上 ? "的直属上级办不了交接" : "没有直属上级"}，请到离职交接里交给接手人。`,
        link: "/projects/handover",
        key: `停用待交接:${id}:${Date.now()}`,
      });
    }
    await 下属待交接补发(org, id, 操作人);
  } catch (e) {
    console.warn("[停用] 待交接通知没发成：", e instanceof Error ? e.message : e);
  }
}

/**
 * 上级停用了：他手下先停用、还没交完的，原来只发给了他的那条补给总管理。
 * 沿用下属那次停用的键：已经收到过的（notify 按人 + 键去重）不再发
 */
async function 下属待交接补发(org: 组织, 上级: string, 操作人: string): Promise<void> {
  const 下属 = [...(org.离职上级 ?? [])].filter(([, 上]) => 上 === 上级).map(([u]) => u);
  const 全 = 能办的总管理(org);
  // 全公司只有一位总管理、又是本人停的：也发给本人，不然补发没人收
  const 收 = 全.length === 1 ? 全 : 全.filter((u) => u !== 操作人);
  if (!下属.length || !收.length) return;
  const 带项目 = (await getBusiness()).projectMode === true;
  for (const u of await 分段查(下属, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))) {
    // 看全部：操作人不是总管理时，停用下级主管后那位主管手下的可能不在他可见范围里
    const 分 = await 看全部(() => 停用分拣(prisma, u.id, "转交", true));
    const 数 = { 客户: 分.客户.length, 项目: 带项目 ? 分.项目.length : 0 };
    if (!数.客户 && !数.项目) continue;
    const 前缀 = `停用待交接:${u.id}:`;
    const 上次 = await prisma.entNotice.findFirst({ where: { dedupeKey: { startsWith: 前缀 } }, orderBy: { createdAt: "desc" }, select: { dedupeKey: true } });
    await notify(收, { kind: "交接", title: 待交接标题(u.name, 数), body: "TA 的直属上级也停用了，请到离职交接里交给接手人。", link: "/projects/handover", key: 上次?.dedupeKey ?? `${前缀}补` });
  }
}

/** 交接页：这几位离职成员名下，停用时（或发起交接时）作废掉的转让原来选的接手人。客户 id → 接手人 id，取最近一笔 */
export async function 作废前接手人(fromIds: readonly string[]): Promise<Map<string, string>> {
  // 一个原负责人只落在一段里，段内的时间顺序就够「取最近一笔」
  const 行 = await 看全部(() => 分段查([...new Set(fromIds)], (段) => prisma.entHandover.findMany({ where: { kind: "转让", status: 已作废, fromUserId: { in: 段 }, counts: { contains: 本次记号 } },
    select: { fromUserId: true, toUserId: true, customerIds: true },
    orderBy: { createdAt: "asc" },
  })));
  return new Map(行.flatMap((h) => 读ids(h.customerIds).map((c) => [`${h.fromUserId}|${c}`, h.toUserId] as const)));
}

/**
 * 交接页的两句提示（只提示，不改谁能办），都用现有 EntHandover 行算：
 * 原定 = 停用作废的那笔转让原来选的接手人名字；他拒收过这位的离职交接就不再预填（去掉 原接手）。
 * 拒收过 = 拒收过、且那笔里的东西还没有交成的接手人：那几位 / 那几个还在名下，之后也没有一笔「全部」被确认
 */
export async function 加交接提示(单: 离职待交接[]): Promise<离职待交接[]> {
  if (!单.length) return 单;
  const 行 = await 看全部(() => 分段查(单.map((p) => p.id), (段) => prisma.entHandover.findMany({ where: { kind: "离职", status: { in: ["已拒收", "已确认"] }, fromUserId: { in: 段 } },
    select: { fromUserId: true, toUserId: true, status: true, way: true, customerIds: true, projectIds: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  })));
  const 拒 = 行.filter((h) => h.status === "已拒收");
  const 要名 = [...new Set([...拒.map((h) => h.toUserId), ...单.flatMap((p) => p.客户.flatMap((c) => c.原接手 ?? []))])];
  const 名 = new Map((await 分段查(要名, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  return 单.map((p) => {
    const 我的 = 拒.filter((h) => h.fromUserId === p.id);
    const 还在 = 我的.filter((h) => {
      if (行.some((x) => x.status === "已确认" && x.fromUserId === p.id && 离职范围of(x.way) === "全部" && !是分线行(x.way) && x.createdAt > h.createdAt)) return false;
      const [客, 项] = [离职盖住的客户(h), 离职盖住的项目(h)];
      return p.客户.some((c) => 客?.has(c.id) ?? true) || p.项目.some((x) => 项?.has(x.id) ?? true) || (客 === null && 项 === null); // 整包的：卡上只剩线索这些也算没交成
    });
    const 拒收过 = [...new Set(还在.flatMap((h) => 名.get(h.toUserId) ?? []))];
    return {
      ...p,
      ...(拒收过.length ? { 拒收过 } : {}),
      客户: p.客户.map((c) => {
        const { 原接手, ...余 } = c;
        if (!原接手) return c;
        const 拒过 = 我的.some((h) => h.toUserId === 原接手 && (离职盖住的客户(h)?.has(c.id) ?? true));
        return { ...(拒过 ? 余 : c), ...(名.has(原接手) ? { 原定: 名.get(原接手)! } : {}) };
      }),
    };
  });
}

/** 撤回跨负责人合并后：当初点了同意的人收到一条，写明撤回了、TA 的项目回到哪位客户。撤回的人自己不发 */
export async function 撤回合并告知同意人(mergeId: string, me: { id: string; name: string }): Promise<void> {
  try {
    const 单 = await 看全部(() => prisma.entMergeRequest.findFirst({ where: { mergeId }, select: { id: true, fromId: true, intoId: true, approvers: { where: { status: "同意" }, select: { userId: true, projects: true } } } }));
    if (!单) return;
    const 他们 = 单.approvers.filter((a) => a.userId !== me.id);
    if (!他们.length) return;
    const 项目ids = (s: string): string[] => { try { return (JSON.parse(s) as { id: string }[]).map((p) => p.id); } catch { return []; } };
    await 看全部(async () => {
      const 客户 = new Map((await prisma.customer.findMany({ where: { id: { in: [单.fromId, 单.intoId] } }, select: 显名列 })).map((c) => [c.id, 客户显名(c)]));
      const 们 = 他们.map((a) => a.userId);
      const { 打得开链接的 } = await import("./notice-open");
      // 两家分开判：打不开的那家不写名字、不给链接；拆回来的（TA 当初同意并掉的）那家优先（同 告诉收过客户并入的）
      const 开B = await 打得开链接的(们, `/customers/${单.fromId}`), 开A = await 打得开链接的(们, `/customers/${单.intoId}`);
      for (const a of 他们) {
        const 见B = 开B.has(a.userId), 见A = 开A.has(a.userId);
        const ps = await 分段查(项目ids(a.projects), (段) => prisma.project.findMany({ where: { id: { in: 段 }, ownerId: a.userId }, select: { name: true, customer: { select: 显名列 } } }));
        await notify([a.userId], {
          kind: (await import("./merge-request")).合并申请通知种类,
          title: `${me.name} 撤回了合并：${见B ? `「${客户.get(单.fromId) ?? ""}」` : "一位客户"}已从${见A ? `「${客户.get(单.intoId) ?? ""}」` : "另一位客户"}拆回`,
          body: ps.length ? ps.map((p) => `你的项目「${p.name}」回到客户「${客户显名(p.customer)}」`).join("；") : "两家客户已各归各。",
          link: 见B ? `/customers/${单.fromId}` : 见A ? `/customers/${单.intoId}` : null,
          key: `merge-undo:${mergeId}`,
        });
      }
    });
  } catch (e) {
    console.warn("[撤回合并] 同意人通知没发成：", e instanceof Error ? e.message : e);
  }
}
