import { 读离职交接批, 带交接痕 } from "@/lib/enterprise/offboard-trace";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "../team-scope";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能看项目, 权限项目选, 带已加入, type 谁 } from "@/lib/enterprise/permissions";
import { 市场进不了详情的 } from "@/lib/enterprise/market-view-db";
import { 创建人只读看带豁免, 原负责人回避, 回避豁免, 一批id数, 项目回避人们含老数据 } from "./pool-owner";
import { 看得到的客户 } from "./db";
import { 别线公海客户们, 别线公海项目只给名 } from "@/lib/enterprise/pool-line-view";
import { 客户页项目地址, 录音确认参数, 带录音确认参数 } from "./customer-detail-href";
import { 仅项目客户们 } from "@/lib/enterprise/project-only-customers";
import { 有放弃参数, 带放弃参数 } from "@/lib/enterprise/lead-giveup-core";

/** 老的项目页地址：拿不准跳不跳的入口照旧给它，让项目页自己判 */
export const 项目页地址 = (id: string): string => `/projects/${encodeURIComponent(id)}`;

/**
 * 站内入口链到项目（11-12 客户详情合并第 2 批审查 #3；跳转优化 PR-A 补）：/projects/<id> 会跳去客户页项目页签的，直接给客户页地址——
 * 少一跳，也不经过 Next 的 RedirectBoundary（它接住重定向时先把正文渲染成空，约 130ms 空白）。
 * 拿不准的照旧给 /projects/<id>，让项目页自己判（projects/[id]/load.ts 项目页去向）。
 * 口径和 项目页去向 跳客户页那条一一对上（tests/ent-project-direct-link.test.ts 逐种对拍）：
 * 市场没挡、能看项目、看得到客户（或「仅项目」里有这个项目）；在公海的再过原负责人回避（回避开着、我是上一任、又不豁免 = 不给，项目页 404）。
 * 项目不在公海、客户在别线公海的（P-公海-21，T-0759）留在项目页，不给客户页地址；客户不在公海、项目在别线公海的同样（只给名）。
 * 市场挡着、列表里有那一行的（项目页 转向 客户列表高亮）不在这里算，照旧经项目页
 */
export async function 项目链接们(me: 谁, ids: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const 们 = [...new Set(ids.filter((x): x is string => !!x))];
  const 原 = new Map(们.map((id) => [id, 项目页地址(id)]));
  if (!企业版() || !们.length) return 原;
  // 分段查（F-057）：公海页把「客户池并成一行」的客户名下全部项目都带进来，一位客户挂上千个项目时整串 in 过 SQLite 参数上限；
  // 带着限定层的否定条件（回避的公海项目 notIn、软删）Prisma 拆不了批，报 P2029，所以自己一段一段查
  const 行: Awaited<ReturnType<typeof 查项目一段>> = [];
  for (let i = 0; i < 们.length; i += 一批id数) 行.push(...(await 查项目一段(们.slice(i, i + 一批id数))));
  if (!行.length) return 原;
  const [org, 市场挡, 看得到, 上一任] = await Promise.all([
    权限组织(), 市场进不了详情的(me.id, 行.map((r) => r.id)), 看得到的客户(行.map((r) => r.customerId)), 公海上一任(me, 行.filter((r) => r.pooledAt)),
  ]);
  // 只负责项目的人：客户看不到，但他自己的项目跳受限客户详情（同 项目页去向）。结果里有客户看不到、又是我负责的项目才算这份集合（全局搜索每敲一下都走这里）
  const 仅项目 = 行.some((r) => !看得到.has(r.customerId) && r.ownerId === me.id)
    ? new Set([...(await 仅项目客户们(me)).values()].flat())
    : new Set<string>();
  const 痕 = await 读离职交接批(org, me.id, 行); // T-0643
  // 项目不在公海、客户在别线公海的：项目页自己留着（T-0759），不给客户页地址；开关关着 = 空集、不查库
  const 别线客 = await 别线公海客户们(me, 行.map((r) => r.customerId)), 只名 = await 别线公海项目只给名(me.id, 行.filter((r) => r.pooledAt).map((r) => r.id));
  for (const r of 行) {
    if (市场挡.has(r.id) || (!看得到.has(r.customerId) && !仅项目.has(r.id))) continue;
    if (!能看项目(me, 带交接痕(带已加入(r), 痕), org) || (await 创建人只读看带豁免(prisma, me, { ...带交接痕(带已加入(r), 痕), ...(上一任 && r.pooledAt ? { poolPrevOwnerId: 上一任.get(r.id) ?? null } : {}) }, org))) continue; // 只靠创建人的（E-846）留在项目页，不直跳客户页；上一任表已取过的直接传下去，不再逐行补查（E-850 同单）
    if (r.pooledAt ? 只名.has(r.id) && !别线客.has(r.customerId) : 别线客.has(r.customerId)) continue;
    if (r.pooledAt && 上一任 && 上一任.get(r.id) === me.id) continue;
    原.set(r.id, 客户页项目地址(r.customerId, r.id));
  }
  return 原;
}

/**
 * 这几个人里谁打得开这个项目（点 /projects/<id> 不落 404、也不被转去客户列表）：口径同 项目页去向（市场没挡、能看项目）。
 * 给钟上发通知定链接用：不在谁的请求里，按每个收件人自己算；只管没进公海的项目（公海的回避不在这里判）
 */
export async function 打得开项目的(人们: readonly string[], projectId: string): Promise<Set<string>> {
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, ...权限项目选 } }));
  const 出 = new Set<string>();
  if (!p) return 出;
  const org = await 权限组织();
  for (const id of new Set(人们)) {
    if ((await 市场进不了详情的(id, [projectId])).has(projectId)) continue;
    if (能看项目({ id }, 带交接痕(带已加入(p), await 读离职交接批(org, id, [p])), org)) 出.add(id);
  }
  return 出;
}

const 查项目一段 = (ids: string[]) => prisma.project.findMany({
  where: { id: { in: ids } },
  select: { id: true, customerId: true, ...权限项目选 },
});

/** 公海里的项目，要判原负责人回避的：项目 id → 最近一次放公海时的负责人（没有这条痕 = 不在表里，退回项目上的 ownerId，同 项目页去向）。不用判（回避关、豁免、没有公海项目）= null */
async function 公海上一任(me: 谁, 行们: { id: string; ownerId: string }[]): Promise<Map<string, string> | null> {
  if (!行们.length || !原负责人回避() || (await 回避豁免(me))) return null;
  // 认 Project.poolPrevOwnerId（E-417 包 2），带 90 天冷却；空列的老数据退回项目上的 ownerId（同 项目页、领项目：项目回避人含老数据）
  return 项目回避人们含老数据(prisma, 行们);
}

/** 给一批行补上 项目去（这一行项目的最终地址，同 项目链接们）；id 取不到的行不补 */
export async function 补项目去<T extends object>(me: 谁, 行们: readonly T[], id: (r: T) => string | null | undefined): Promise<(T & { 项目去?: string })[]> {
  if (!行们.length) return [...行们];
  const 链 = await 项目链接们(me, 行们.map(id));
  return 行们.map((r) => {
    const i = id(r);
    const 到 = i ? 链.get(i) : undefined;
    return 到 ? { ...r, 项目去: 到 } : r;
  });
}

/** 站内存着的链接（通知、看板待办的去处）里认得出的项目页：/projects/<id>，可带 ?查询，不带 # */
const 项目页链接 = /^\/projects\/([^/?#]+)(?:\?([^#]*))?$/;

/**
 * 存好的链接（通知等）里指向项目页的，换成项目页会跳去的最终地址；别的原样。
 * 同 projects/[id]/page.tsx 那条跳转：只把 ?giveup=1、录音通知的 crec=<编号> / frec=<编号>（沟通录音）带过去，别的参数跳的时候本来就丢
 */
export async function 改直达链接们<T extends string | null>(me: 谁, 链接们: readonly T[]): Promise<(T | string)[]> {
  const 项目of = (l: string | null): string | null => {
    const m = l ? 项目页链接.exec(l) : null;
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch { return null; }
  };
  const ids = 链接们.map(项目of);
  if (!ids.some(Boolean)) return [...链接们];
  const 链 = await 项目链接们(me, ids);
  return 链接们.map((l, i) => {
    const id = ids[i];
    const 到 = id ? 链.get(id) : undefined;
    if (!l || !id || !到 || 到 === 项目页地址(id)) return l;
    const 参 = new URLSearchParams(项目页链接.exec(l)?.[2] ?? "");
    return 带录音确认参数(带录音确认参数(有放弃参数(l) ? 带放弃参数(到) : 到, 参.get(录音确认参数)), 参.get("frec"), "frec");
  });
}
