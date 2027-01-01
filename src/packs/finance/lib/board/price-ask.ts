/**
 * 参考底价请财务填（T-1056）：财务待办「待填参考底价」、进方案敲定时通知、销售点「请财务填」、填好通知负责人。
 * 板块关着一律什么都不做。通知里不写金额。
 */
import { 存通知, 查一条通知 } from "@/lib/pack-write/notice";
import { 事务里读, 读项目 } from "@/lib/pack-read";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 看全部, 照限定, 系统写 } from "@/lib/team-scope";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织, 读组织于 } from "@/lib/enterprise/org";
import type { 组织 } from "@/lib/project-core/org-core";
import { 能看项目, 权限项目选, 带已加入, type 谁 } from "@/lib/enterprise/permissions";
import { 读离职交接批 } from "@/lib/enterprise/offboard-trace";
import { notify } from "@/lib/enterprise/notify";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 同名们 } from "@/lib/project-core/stage-dict";
import { 财务名单们 } from "@/packs/finance/lib/finance-required-db";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 方案敲定老单, 方案敲定老单们 } from "@/packs/finance/lib/board/order-age-db";
import { 没设财务 } from "@/packs/finance/lib/board/price-rules";
import { 底价情况, 底价情况们, 免参考底价, 结清要底价 } from "@/packs/finance/lib/board/price-relief";
import { 发到了, 财务收件于 } from "@/packs/finance/lib/board/finance-send";
import { 打得开项目, 打得开的 } from "@/lib/project/finance-board/visible";
import { 建议价落点, 汇率链 } from "@/lib/project/finance-board/price-words";
import { 按财务页分 } from "@/packs/finance/lib/board/invoicing-link";
import { 是币种, 默认币种 } from "@/lib/currency";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 发项目通知 } from "@/packs/finance/lib/board/owner-notify";

const prisma = 包库("财务");

const 价格子链 = (id: string) => `/projects/${encodeURIComponent(id)}?card=${建议价落点}#${建议价落点}`;

/**
 * 停在尾款结算、有人点结清被必填拦下过的单 → 最早一次的时间。认拦截记录，不认财务收到的通知：换了财务、当时没财务也找得到（T-1683）。
 * 没点过的不列：停着的老单多，不催财务一单单补。不看当时缺什么（10 分钟内再拦不重记），现在还要不要由下面判
 */
async function 结清被拦过的(): Promise<Map<string, Date>> {
  const 们 = await 分段查(同名们("尾款结算"), (段) => 看全部(() => prisma.entRequiredBlock.findMany({ where: { node: { in: 段 } }, orderBy: { at: "desc" }, select: { projectId: true, at: true } })));
  return new Map(们.map((x) => [x.projectId, x.at]));
}

/**
 * 还没填参考底价、停在方案敲定、我打得开的单；另加老项目结清时缺它被拦过的（结清被拦过的）。公海、取消 / 结束（有结局）、打开前就停在这步的老单不列。
 * 打得开 = 详情页那套 能看项目，且数据范围里数得到（存价时 按身份写 核的那道），两样都过才列
 */
export async function 待填底价们(me: 谁, org: 组织) {
  const 名们 = 同名们("方案敲定");
  const 选 = { id: true, name: true, node: true, createdAt: true, currency: true, importBatch: true, importedAt: true, productNeeds: true, customer: { select: { name: true } }, ...权限项目选 } as const;
  const 拦过 = await 结清被拦过的(), 尾款名们 = 同名们("尾款结算");
  const 停着 = [
    ...await 看全部(() => 读项目("财务").project.findMany({ where: { deletedAt: null, ...项目不在公海, result: null, ...(名们.length ? { OR: 名们.map((n) => ({ node: n })) } : { id: { in: [] } }) }, select: 选 })),
    ...(await 分段查([...拦过.keys()], (段) => 看全部(() => 读项目("财务").project.findMany({ where: { id: { in: 段 }, deletedAt: null, ...项目不在公海, result: null }, select: 选 })))).filter((p) => 尾款名们.includes(p.node)),
  ];
  if (!停着.length) return [];
  const 填了 = new Set((await 分段查(停着.map((p) => p.id), (段) => 看全部(() => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 }, suggestedPrice: { not: null } }, select: { projectId: true } })))).map((x) => x.projectId));
  const 没填 = 停着.filter((p) => !填了.has(p.id));
  const 老 = await 方案敲定老单们(没填.map((p) => p.id), 包库("财务"));
  const 情 = await 底价情况们(没填, 包库("财务"));
  const 结算价有了 = new Set((await 分段查(没填.filter((p) => 拦过.has(p.id)).map((p) => p.id), (段) => 看全部(() => prisma.entCommission.findMany({ where: { projectId: { in: 段 }, basePrice: { not: null } }, select: { projectId: true } })))).map((x) => x.projectId));
  // 停在尾款结算的只认老项目；没选需求类型的先等负责人选，两处都不列给财务
  const 新 = 没填.filter((p) => { const x = 情.get(p.id)!; if (x.类 === "没选") return false; return 尾款名们.includes(p.node) ? 结清要底价(x) && !结算价有了.has(p.id) : !老.has(p.id) && !免参考底价(x); });
  const 范围内 = new Set((await 分段查(新.map((p) => p.id), (段) => 照限定(() => 读项目("财务").project.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true } })))).map((p) => p.id));
  const 交接 = await 读离职交接批(org, me.id, 新);
  const 列 = 新.filter((p) => 范围内.has(p.id) && 能看项目(me, { ...带已加入(p), 离职交接自: 交接.get(p.id) ?? [] }, org));
  const 进来 = new Map<string, Date>();
  for (const r of await 分段查(列.map((p) => p.id), (段) => 看全部(() => 读项目("财务").projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: "node", ...(名们.length ? { OR: 名们.map((n) => ({ toNode: n })) } : { id: { in: [] } }) }, orderBy: { at: "asc" }, select: { projectId: true, at: true } })))) 进来.set(r.projectId, r.at);
  return 列.map((p) => ({ id: p.id, name: p.name, ownerId: p.ownerId, 客户: p.customer?.name ?? null, 币种: p.currency, 起: (尾款名们.includes(p.node) ? 拦过.get(p.id) : 进来.get(p.id)) ?? p.createdAt, 链: 价格子链(p.id) }));
}

/** 节点走进方案敲定这一刻（事务里）：没填价就记一条给财务名单里的人，同一单只记一次。事务里不能走 notify()，直接写站内，不推飞书 */
export async function 进方案敲定问财务(tx: 包库型<"财务">, projectId: string, 从: { node: string }, 到: { node: string; result: string | null }, byId?: string): Promise<void> {
  const 名们 = 同名们("方案敲定");
  if (!财务板块开着() || 到.result || !名们.includes(到.node) || 名们.includes(从.node) || (await 视图中跳过())) return;
  await 系统写(() => 看全部(async () => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, pooledAt: true } });
    if (!p || p.pooledAt) return;
    const f = await tx.entProjectFinance.findUnique({ where: { projectId }, select: { suggestedPrice: true } });
    if (f?.suggestedPrice != null || await 方案敲定老单(projectId, tx)) return;
    const 情 = await 底价情况(projectId, tx);
    if (情 && (免参考底价(情) || 情.类 === "没选")) return; // 没选需求类型的先等负责人选；选成定制后财务待办里就有
    const dedupeKey = `price-need:${projectId}`;
    const org = await 读组织于(tx);
    const 链 = 价格子链(projectId);
    for (const userId of (await 财务收件于(tx, org, (await 财务名单们(tx, org)).map((u) => u.id), projectId)).filter((u) => u !== byId)) {
      await 存通知("财务", tx, {
        where: { userId_dedupeKey: { userId, dedupeKey } }, update: {},
        create: { userId, dedupeKey, feishuStatus: "没推", feishuError: "只发站内", kind: "财务待办", title: 通知文字打码(`项目「${p.name}」到了方案敲定，待填参考底价`), body: "请填好参考底价，项目才能往下走。", link: 按财务页分(org, [userId], 链, "待办", `底价:${projectId}`)[0].link },
      });
    }
  }));
}

export type 请财务填态 = "可请" | "已提醒" | "没设财务" | "没人能打开";

/** 销售这边的钮：板块开着、是这单负责人、不在公海、没结局、还没填价才给；别人回 null（不出钮） */
async function 请填底(me: 谁, projectId: string, 现在: Date, 币种?: unknown) {
  if (!财务板块开着()) return null;
  const org = await 读组织();
  const p = await 看全部(() => 读项目("财务").project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true, name: true, ownerId: true, pooledAt: true, result: true } }));
  // 带币种 = 请财务补比价用汇率：已成交的单确认订单、发起变更也会被拦，不看结局
  const 缺 = 币种 === undefined ? null : Array.isArray(币种) && 币种.length > 0 && 币种.length <= 5 && 币种.every((c) => 是币种(c) && c !== 默认币种) ? [...new Set(币种 as string[])].sort() : [];
  if (缺 && !缺.length) return null;
  if (!p || p.ownerId !== me.id || p.pooledAt || (!缺 && p.result) || !(await 打得开项目(me, org, p.id))) return null;
  const f = await 看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { suggestedPrice: true } }));
  if (缺 ? f?.suggestedPrice == null : f?.suggestedPrice != null) return null;
  if (!缺 && (await 底价情况(p.id, 包库("财务")))?.类 === "标品") return null;
  const key = 缺 ? `price-rate:${p.id}:${缺.join(",")}:${北京日(现在)}` : `price-ask:${p.id}:${北京日(现在)}`;
  const 提过 = !!(await 看全部(() => 查一条通知("财务", prisma, { where: { dedupeKey: key }, select: { id: true } })));
  const 收 = (await 打得开的(org, await 财务名单们(prisma, org), p.id)).filter((u) => u.id !== me.id);
  const 态: 请财务填态 = 没设财务(org) ? "没设财务" : !收.length ? "没人能打开" : 提过 ? "已提醒" : "可请";
  return { p, key, 态, 收, 缺 };
}

export async function 读请财务填(me: 谁, projectId: string, 现在: Date = new Date(), 币种?: unknown): Promise<请财务填态 | null> {
  return (await 请填底(me, projectId, 现在, 币种))?.态 ?? null;
}

export async function 请财务填(me: 谁, projectId: string, 现在: Date = new Date(), 币种?: unknown): Promise<请财务填态 | "没发出去" | null> {
  const x = await 请填底(me, projectId, 现在, 币种);
  if (!x) return null;
  if (x.态 !== "可请") return x.态;
  const 到了 = await 发到了(x.收.map((u) => u.id), x.缺
    ? { kind: "财务待办", title: `项目「${x.p.name}」请财务补比价用汇率（${x.缺.join("、")}）`, body: "成交币种和参考底价不同，补好才能往下走。", link: 汇率链(x.p.id, x.缺), key: x.key }
    : { kind: "财务待办", title: `项目「${x.p.name}」请财务填参考底价`, body: "负责人在等参考底价，填好才能往下走。", link: 价格子链(x.p.id), key: x.key });
  return 到了 ? "已提醒" : "没发出去";
}

export async function 汇率改好通知(me: 谁, p: { id: string; name: string; ownerId: string; pooledAt: Date | null }, 现在: Date): Promise<void> {
  if (p.pooledAt || p.ownerId === me.id) return;
  await 发项目通知(p, [p.ownerId], { kind: "财务待办", title: `项目「${p.name}」比价用汇率改好了，可以再试一次`, link: 价格子链(p.id), key: `price-rate-done:${p.id}:${现在.getTime()}` });
}

/** 财务填好 / 改了以后告诉负责人（本人填的、项目在公海或已结束的不发） */
export async function 底价填好通知(me: 谁, p: { id: string; name: string; ownerId: string; pooledAt: Date | null; result: string | null }, 现在: Date, 原来有价 = false): Promise<void> {
  if (p.pooledAt || p.result || p.ownerId === me.id) return;
  await 发项目通知(p, [p.ownerId], { kind: "财务待办", title: `项目「${p.name}」参考底价${原来有价 ? "改了，请重新看一眼" : "填好了，可以往下走"}`, link: 价格子链(p.id), key: `price-done:${p.id}:${现在.getTime()}` });
}
