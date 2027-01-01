/**
 * 撤销后收回「改给了别人」类通知（T-0443，同 notice-sources.ts 里 收回分给你通知 / 收回自动分配通知 的做法：只收未读的，已读的不动）。
 * 单独一个文件：notice-sources.ts 已经很长。键的写法在 notice-sources.ts 的 改负责人通知（owner-change）和 市场改分通知（market-reassign）。
 */
import { prisma } from "@/lib/prisma";
import { 撤销时限毫秒 } from "@/lib/biz-core/owner-log-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 项目不在公海, 项目在公海 } from "@/lib/project-core/pool-cond";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { notify } from "./notify";
import { 通知里的客户名, 通知里的项目名 } from "@/lib/biz-core/notice-mask";
import { 合同口 } from "@/packs/contract-steps";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 名单, 公海分给你文案, 公海分给你键头, 拆键尾, 拼键尾 } from "./notice-pool-assign";

/** 同 notice-sources.ts 的 稳：库错只记日志不抛（撤销主流程不能因为收通知失败而报错）；通知行只有企业版才有，非企业版自然查不到 */
async function 稳收回(名: string, 做: () => Promise<unknown>): Promise<void> {
  try {
    await 做();
  } catch (e) {
    console.warn(`[通知] ${名}没收回：`, e instanceof Error ? e.message : e);
  }
}

/**
 * 撤销转让后，收回原负责人那条还没读的「名下客户改给了别人」（改负责人通知，键 `owner-change:<这批客户 id 排序>:<原负责人>:<新负责人>:<分钟>`）：
 * 只认这一批 id + 这位原负责人 + 这位新负责人；撤销时限内最近一条，已读不动；从不抛。
 * 自 = 被撤那次转让的时刻（撤销事务里删换负责人记录前读出，owner-log-db.ts 删被撤的换负责人记录 回的）：只收不早于它的，
 * 前一次转让（同一批客户、同一位原负责人又被改走过，如 甲→丙、丙→丁 再撤第二次）留下的通知不动。
 * 键带新负责人：同一分钟 甲→丙、撤、甲→丁 不会被当成同一条而吞掉。键是 T-0443 起才有：之前发出去的同类通知认不出，不收；飞书已推出去的收不回
 */
export async function 收回改负责人通知(原负责人: string, customerIds: readonly string[], 新负责人: string, 自?: Date, 现在: Date = new Date()): Promise<number> {
  const ids = [...new Set(customerIds)];
  if (!原负责人 || !新负责人 || !ids.length) return 0;
  let 收回 = 0;
  await 稳收回("撤销后收回改负责人通知", async () => {
    const 起 = Math.max(现在.getTime() - 撤销时限毫秒, 自?.getTime() ?? 0);
    const 近 = await prisma.entNotice.findFirst({
      where: { userId: 原负责人, kind: "交接", createdAt: { gte: new Date(起) }, dedupeKey: { startsWith: `owner-change:${[...ids].sort().join(",").slice(0, 400)}:${原负责人}:${新负责人}:` } },
      orderBy: { createdAt: "desc" }, select: { id: true },
    });
    if (近) 收回 = (await prisma.entNotice.deleteMany({ where: { id: 近.id, readAt: null } })).count;
  });
  return 收回;
}

/** 键里 id 串最长留这么多字（notice-sources.ts 的 slice(0, 400)）：到了这个长度，最后一段可能只剩半截 */
const 键id最长 = 400;

/** 键里的 id 们是否都落在这次撤销的集合里；键被截断时最后一段按前缀比（集合里还没出现的、有一位对得上就算：候选都在这次撤销里，同一毫秒建的几位前缀会相同；误收另有「前面各位全对上」和「不早于转让时刻」挡着） */
function 键id都在集里(键ids: string, 集: ReadonlySet<string>, 最长 = 键id最长): boolean {
  const 段们 = 键ids.split(",").filter(Boolean);
  if (!段们.length) return false;
  const 截了 = 键ids.length >= 最长;
  const 末 = 截了 ? 段们[段们.length - 1] : "";
  const 整的 = 截了 && !集.has(末) ? 段们.slice(0, -1) : 段们;
  if (!整的.every((x) => 集.has(x))) return false;
  if (整的.length === 段们.length) return true;
  const 前面 = new Set(整的);
  return [...集].some((x) => !前面.has(x) && x.startsWith(末));
}

/**
 * 撤销转让 / 撤销自动分配后，收回市场管理改分发给原负责人和他直属上级的「改分给了别人」（市场改分通知，键 `market-reassign:<id 们>:<收件人>:<新负责人们>:<分钟>`）：
 * 收件人不止一位、各人那条里的 id 可能只是这批的一部分，所以按键里的 id 全落在这次撤销的 id 里认（一批太大键被截断时，最后一段按前缀比）；
 * 每位收件人撤销时限内最近一条、未读才删；从不抛。
 * 自 = 被撤那次转让的时刻：只收不早于它的，前一次转让（市场改分、再被总管转走又撤）留下的不动。
 * 键本来就有，生效前发的也收得到；飞书已推出去的收不回
 */
export async function 收回市场改分通知(ids: readonly string[], 现在: Date = new Date(), 自?: Date): Promise<number> {
  const 集 = new Set(ids.filter(Boolean));
  if (!集.size) return 0;
  let 收回 = 0;
  await 稳收回("撤销后收回市场改分通知", async () => {
    const 起 = Math.max(现在.getTime() - 撤销时限毫秒, 自?.getTime() ?? 0);
    const 行们 = await prisma.entNotice.findMany({
      where: { kind: "分配", createdAt: { gte: new Date(起) }, dedupeKey: { startsWith: "market-reassign:" } },
      orderBy: { createdAt: "desc" }, select: { id: true, userId: true, dedupeKey: true, readAt: true },
    });
    const 已有 = new Set<string>();
    const 删: string[] = [];
    for (const r of 行们) {
      if (!键id都在集里((r.dedupeKey ?? "").split(":")[1] ?? "", 集) || 已有.has(r.userId)) continue;
      已有.add(r.userId); // 最近一条已读就不动，不往前翻更早的
      if (!r.readAt) 删.push(r.id);
    }
    for (const id of 删) 收回 += (await prisma.entNotice.deleteMany({ where: { id, readAt: null } })).count;
  });
  return 收回;
}

/**
 * 撤销转让（customers/actions.ts 撤销改负责人）提交后一起收：各位原负责人的改负责人通知 + 市场改分那几条；
 * 转让时刻 = 各客户被撤那次转让的时刻（删记录前读出），只收不早于它的；没有转让记录的客户不带下限
 */
export async function 收回撤销转让的通知(退了: readonly { id: string; salesOwnerId: string }[], 新负责人: string, 转让时刻: ReadonlyMap<string, Date>): Promise<void> {
  const 最早 = (们: readonly string[]) => {
    const ts = 们.flatMap((c) => { const t = 转让时刻.get(c); return t ? [t.getTime()] : []; });
    return ts.length ? new Date(Math.min(...ts)) : undefined;
  };
  const 按原 = new Map<string, string[]>();
  for (const x of 退了) if (x.salesOwnerId) 按原.set(x.salesOwnerId, [...(按原.get(x.salesOwnerId) ?? []), x.id]);
  for (const [原, 们] of 按原) await 收回改负责人通知(原, 们, 新负责人, 最早(们));
  const 全 = 退了.map((x) => x.id);
  await 收回市场改分通知(全, new Date(), 最早(全));
  await 更正同事项目通知(全, 最早(全));
  await 合同口.收回接手退回开票(新负责人);
}

/** notice-sources.ts 这两种键是 slice(0, 300) */
const 同事键最长 = 300;
/**
 * 撤销转让后，同事那两种也跟着更正（T-1548）：「你的项目随客户给了某某」（键 awaiting-carry）、「负责人换成了某某，你的项目不变」（键 colleague-keep）。
 * 没读的收掉；读过「给了别人」、项目现在又回到他名下的，告诉一声。只认键里的项目都在这几位客户名下、不早于被撤那次转让的
 */
async function 更正同事项目通知(customerIds: readonly string[], 自?: Date): Promise<void> {
  await 稳收回("撤销后更正同事项目通知", async () => {
    const 起 = 自 ?? new Date(Date.now() - 撤销时限毫秒);
    const 们 = await prisma.entNotice.findMany({ where: { kind: "交接", createdAt: { gte: 起 }, OR: [{ dedupeKey: { startsWith: "awaiting-carry:" } }, { dedupeKey: { startsWith: "colleague-keep:" } }] }, select: { id: true, userId: true, dedupeKey: true, readAt: true } });
    if (!们.length) return;
    const 项 = await 看全部(() => 分段查([...customerIds], (段) => prisma.project.findMany({ where: { customerId: { in: 段 } }, select: { id: true, name: true, ownerId: true, customer: { select: 显名列 } } })));
    const 表 = new Map(项.map((p) => [p.id, p]));
    for (const n of 们) {
      const [头, , 串 = ""] = n.dedupeKey.split(":");
      if (!键id都在集里(串, new Set(表.keys()), 同事键最长)) continue;
      const 截了 = 串.length >= 同事键最长;
      // 键截断时末尾半截的按前缀认
      const 指的 = [...new Set(串.split(",").flatMap((id) => { const p = 表.get(id) ?? (截了 ? 项.find((x) => x.id.startsWith(id)) : undefined); return p ? [p] : []; }))];
      const 回 = 头 === "awaiting-carry" ? 指的.filter((p) => p.ownerId === n.userId) : [];
      // 「给了某某」没读的：都回到他名下才收；接手方又转给别人、没还回来的留着，那是他唯一知道的地方
      if (!n.readAt && 头 === "awaiting-carry" && 回.length < 指的.length) continue;
      if (!n.readAt) { await prisma.entNotice.deleteMany({ where: { id: n.id, readAt: null } }); continue; }
      if (!回.length) continue;
      const 名们 = 回.map((p) => `「${通知里的项目名(p.name, p.customer)}」`);
      await notify([n.userId], { kind: "交接", title: `转让撤销了，项目${名们.slice(0, 3).join("")}${名们.length > 3 ? (截了 ? " 等" : ` 等 ${名们.length} 个`) : ""}仍归你负责`, link: 回.length === 1 ? `/projects/${回[0].id}` : "/projects", key: `carry-undone:${n.id}` });
    }
  });
}

/** 接手人已经读过「公海分给你」，分配又撤了：真回到公海的那几个另发一条，免得还去跟（T-1550）。同一条通知、同一批只发一次 */
async function 告诉读过的分配撤了(谁点的: { name: string }, 接手人: string, 对象: "客户" | "项目", 撤的: readonly string[], 原通知: string): Promise<void> {
  if (!撤的.length) return;
  const 回公海 = await 看全部(async () => 对象 === "客户"
    ? (await 分段查([...撤的], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, pool: { isNot: null } }, select: 显名列 }))).map((c) => ({ id: c.id, 名: 通知里的客户名(c) }))
    : (await 分段查([...撤的], (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...项目在公海 }, select: { id: true, name: true, customer: { select: 显名列 } } }))).map((p) => ({ id: p.id, 名: 通知里的项目名(p.name, p.customer) })));
  if (!回公海.length) return;
  const n = 回公海.length, 名们 = 回公海.map((x) => x.名);
  await notify([接手人], {
    kind: "分配", link: "/pool",
    title: n === 1 ? `${谁点的.name} 撤销了分配，${对象}「${名们[0]}」已回公海，不用跟了` : `${谁点的.name} 撤销了分配，${n} 个${对象}已回公海，不用跟了`,
    body: n === 1 ? "" : 名单(名们),
    key: `pool-assign-undone:${原通知}:${回公海.map((x) => x.id).sort().join(",").slice(0, 300)}`,
  });
}

/**
 * 撤销公海分配后（T-0993）：接手人那条未读的「公海分给你」改成只列这批里现在还在他名下的（已转走、已撤回的不列），一个不剩就收回。
 * 键按 没撤完（再点一次只交这几个）拼，再点时认得出；没有要再点的，键不动。
 * 这批里不再点、但还在他名下的（移交没了结）记在键尾（拼键尾）：再点撤完后通知留着、只列他们，不让接手人以为没有了。
 * 一起给的 = 分配时跟着过来的公海项目、整包出公海的客户，正文那句「也一起给你了」按还在他名下的数。已读的那条不动，另告诉他撤了（T-1550），从不抛
 */
export async function 改小公海分给你通知(谁点的: { name: string }, 接手人: string, 对象: "客户" | "项目", 这批: readonly string[], 没撤完: readonly string[], 一起给的: { 项目?: readonly string[]; 客户?: readonly string[] } = {}, 现在: Date = new Date()): Promise<void> {
  await 稳收回("撤销一部分后改小公海分给你通知", async () => {
    const ids = [...new Set(这批)];
    if (!接手人 || !ids.length) return;
    const 近 = await prisma.entNotice.findFirst({
      where: { userId: 接手人, kind: "分配", createdAt: { gte: new Date(现在.getTime() - 撤销时限毫秒) }, dedupeKey: { startsWith: 公海分给你键头(对象, ids, 接手人) } },
      orderBy: { createdAt: "desc" }, select: { id: true, dedupeKey: true, readAt: true },
    });
    if (!近?.dedupeKey) return;
    if (近.readAt) {
      await 告诉读过的分配撤了(谁点的, 接手人, 对象, ids.filter((id) => !没撤完.includes(id)), 近.id);
      // 再点一次只交没撤完的几个：键跟着改小，那次才认得出这条
      if (没撤完.length) await prisma.entNotice.updateMany({ where: { id: 近.id }, data: { dedupeKey: 公海分给你键头(对象, 没撤完, 接手人) + 近.dedupeKey.slice(公海分给你键头(对象, ids, 接手人).length) } });
      return;
    }
    const 头 = 公海分给你键头(对象, ids, 接手人);
    const 上次 = 拆键尾(近.dedupeKey.slice(头.length));
    const 全 = [...new Set([...ids, ...上次.这批])];
    const 客户在 = (们: readonly string[]) => 看全部(() => 分段查([...new Set(们)], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: 接手人, pool: null }, select: 显名列 })));
    const 项目在 = (们: readonly string[]) => 看全部(() => 分段查([...new Set(们)], (段) => prisma.project.findMany({ where: { id: { in: 段 }, ownerId: 接手人, ...项目不在公海 }, select: { id: true, name: true } })));
    const 名 = new Map(对象 === "客户"
      ? (await 客户在(全)).map((c) => [c.id, 公海名打码(客户显名(c), false)] as const)
      : (await 项目在(全)).map((p) => [p.id, p.name] as const));
    const 仍在 = 全.filter((id) => 名.has(id));
    if (!仍在.length) { await prisma.entNotice.deleteMany({ where: { id: 近.id, readAt: null } }); return; }
    const 跟来 = (await 项目在([...(一起给的.项目 ?? []), ...上次.项目])).map((p) => p.id);
    const 连客户 = (await 客户在([...(一起给的.客户 ?? []), ...上次.客户])).map((c) => c.id);
    await prisma.entNotice.updateMany({
      where: { id: 近.id, readAt: null },
      data: {
        ...公海分给你文案(谁点的.name, 对象, 仍在, 仍在.map((id) => 名.get(id)!), 跟来.length, 连客户.length),
        dedupeKey: (没撤完.length ? 公海分给你键头(对象, 没撤完, 接手人) : 头) + 上次.分钟 + 拼键尾({ 这批: 仍在, 项目: 跟来, 客户: 连客户 }),
      },
    });
  });
}
