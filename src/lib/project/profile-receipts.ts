/**
 * 补画像回执刷新后恢复（D2，11-29）：原来回执（逐项退回 / 撤销 / 查看）只在浏览器内存里，刷新就没了。
 * 现在项目页加载时从操作日志取回：本人确认写入的（ai_apply · project_profile）、没撤完且至少还有一项能退的，不限时间。
 * 只恢复最近 3 条：再老的回执从操作记录 / 项目画像那块进（同一个撤回函数）；回执只是入口之一，不堆满屏。
 * 项目态按库里此刻的值和 ai_undo 留痕判：退过的 = 已退，没经撤回被改回旧值 = 回原值，写入后被人改成别的 = 改过，其余仍可退。
 */
import { 还在冷却 } from "@/lib/biz-core/pool-cooldown";
import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import { 带交接痕于 } from "@/lib/biz-core/offboard-trace";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 项目画像项, 字典定义 } from "@/lib/biz-core/dict-kinds";
import { 读现值, 同值 } from "./profile-suggest";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 权限组织 } from "@/lib/biz-core/org";
import { 没设业务角色, 能领公海, 只读角色, 能进设置, 能看项目, 权限项目选, 带已加入, 只看的人, 只看某人话 } from "@/lib/biz-core/permissions";
import { 公海规则 } from "@/lib/project-core/pool-rules";
import { 项目冷却问题 } from "@/lib/biz-core/return-cooldown-db";
import { 历史负责人 } from "@/lib/project-core/pool-owner";
import { 项目管不了话, 写入人管不了话, 推进下一步, 改过下一步, type 撤销指引 } from "@/lib/project-core/profile-undo-hint";
import { 原负责人挡着 } from "@/lib/biz-core/pool-owner";
import { 合同锁列, 合同锁着 } from "./node-back";
import { 改写合同列 } from "./contracts-db";
import { 项目异议入口of } from "@/lib/biz-core/objection-entry";
import { dayjs } from "@/lib/utils";
import type { 项目卡 } from "@/lib/biz-core/project-card-types";

type 画像卡 = Extract<项目卡, { kind: "project_profile" }>;

export const 最多恢复条数 = 3;
/** 客户详情上的只读回执：我写入的补画像，项目已转走 / 进公海 / 我此刻管不了。只给项目名、现负责人名、下一步，不出退回 / 撤销按钮 */
export type 转走回执 = { 项目名: string; 状态: string; 下一步: string; 异议id?: string; 待裁定?: boolean };

/**
 * 写入人在项目转走后进不了项目页、刷新恢复的回执（取恢复回执Action 对管不了的人返回空）到不了他眼前：
 * 客户详情项目区（他还能看到这位客户时）补一条只读回执。只出「项目已转给别人」这一种（客户 E-543：告诉他找新负责人）；
 * 进公海、角色变了不出；我此刻还能看到的项目（已在页签里，传 已看到）不出，避免说两遍。
 * 查询：项目 id 一次、审计一次（没写过就不再往下）；再逐个有写的项目取记录，凑满 最多恢复条数 条就停。
 */
export async function 取转走回执(me: Parameters<typeof 能管项目>[0], customerId: string, 已看到?: ReadonlySet<string>): Promise<转走回执[]> {
  // 限定层下转走的项目写入人看不到，列出来只为和自己的写入留痕对号（只用 id，不出库）；按更新时间新的在前
  const 项目们 = await 看全部(() => prisma.project.findMany({ where: { customerId, deletedAt: null }, select: { id: true }, orderBy: { updatedAt: "desc" }, take: 50 }));
  if (!项目们.length) return [];
  const 行们 = await prisma.auditLog.findMany({
    where: { action: "ai_apply", entity: "Ai", entityId: "project_profile", userId: me.id, OR: 项目们.map((p) => ({ detail: { contains: `"项目":${JSON.stringify(p.id)}` } })) },
    select: { detail: true }, take: 100,
  });
  const 有写 = 项目们.filter((p) => !已看到?.has(p.id) && 行们.some((x) => (x.detail ?? "").includes(`"项目":${JSON.stringify(p.id)}`)));
  const 出: 转走回执[] = [];
  for (const p of 有写) {
    if (出.length >= 最多恢复条数) break;
    // 转走后限定层下写入人读不到这个项目：包 看全部 才取得到项目名 / 现负责人；记录里只给他自己的行，人和现值照 能看 守着（看不到不发）
    const r = (await 看全部(() => 取补画像记录们(p.id, { 谁: me.id }, me))).find((x) => x.指引.项目);
    if (r?.指引.项目 && r.指引.项目.状态.startsWith("项目已转给")) 出.push({ 项目名: r.项目名, ...r.指引.项目 });
  }
  return 出;
}

/** 项目画像那块「AI 补画像记录」最多取多少条（新到旧；再老的从操作记录进） */
export const 记录最多条数 = 50;

/** 补画像每一项的去向：已退 = ai_undo 里有这一项；回原值 = 没经撤回、被人改回了旧值（不可退）；改过 = 写入后改成别的（不可退）；没有 = 还在，可退 */
export type 项去向 = "已退" | "回原值" | "改过";

/** 一次 AI 补画像的记录（ai_apply 留痕 + 库里此刻的值 + ai_undo 留痕算出每一项的去向） */
export type 补画像记录 = {
  审计号: string; at: string; 号: string; 项目: string; 项目名: string; customerId: string; customerName: string;
  /** 确认写入的人 */
  谁: string; 谁名: string;
  画像项: { 键: string; 名: string; 旧文: string; 新文: string }[];
  项态: Record<string, 项去向>;
  /** 写入时没带自动推进 = 撤销凭据存在（带了推进的不能从界面撤） */
  可撤: boolean;
  写入: 写入项[];
  /** 此刻撤不掉的几种各自的下一步（找谁改、从哪个入口改；三个入口共用，见 profile-undo-hint.ts） */
  指引: 撤销指引;
  /** 只读：项目已转走 / 进了公海，此刻本人管不了这个项目（只在 取撤销态 里带；true 时不出退回按钮） */
  只读?: boolean;
};

export type 恢复回执 = {
  /** ai_apply 留痕的 id：前端按它记「×关掉了」 */
  审计号: string;
  /** 确认写入的时刻（ISO） */
  at: string;
  号: string;
  卡: 画像卡;
  画像项: { 键: string; 名: string; 旧文: string; 新文: string }[];
  项态: Record<string, 项去向>;
  /** 「又改过」各项的下一步（键 → 一句） */
  项说明: Record<string, string>;
  /** 项目已转走 / 进了公海 / 本人此刻管不了：刷新后回执上也要写原因 + 下一步（找谁、从哪改），不出退回按钮；可看 = false 时「项目画像」不做链接 */
  项目指引?: { 状态: string; 下一步: string; 可看?: boolean; 异议id?: string; 待裁定?: boolean };
};

const 项名 = (键: string): string => { const 项 = 项目画像项.find((x) => x.键 === 键); return 项 ? 字典定义[项.种类].名 : 键; };

type 写入项 = { 键: string; 旧: string[]; 新: string[] };


/**
 * 一个项目上的补画像记录们（新的在前）。三个入口（刷新恢复的回执、操作记录、项目画像那块）都从这里取，
 * 撤销 / 退回都走 undoProposal → 撤回画像卡（同一个服务端函数、同一套权限校验），这里只读。
 */
export async function 取补画像记录们(projectId: string, 筛?: { 谁?: string; 审计号?: string; 条数?: number }, 看?: Parameters<typeof 能管项目>[0]): Promise<补画像记录[]> {
  if (!projectId) return [];
  const 项目号 = `"项目":${JSON.stringify(projectId)}`;
  const 项目 = await prisma.project.findFirst({ where: { id: projectId }, select: { id: true, ...权限项目选, ...合同锁列, name: true, customerId: true, customer: { select: { name: true } }, ...Object.fromEntries(项目画像项.map((x) => [x.键, true])) } });
  if (!项目) return [];
  const org = await 权限组织();
  const 能管 = !!看 && 能管项目(看, 项目, org);
  // 看者打不开这个项目（没权限 / 放回公海后原负责人看不到）：不下发改过的人和现值
  const 能看 = 能管 || (!!看 && 能看项目(看, await 带交接痕于(org, 看.id, 带已加入(项目)), org) && !(await 原负责人挡着(prisma, 看, { id: projectId, pooledAt: 项目.pooledAt })));
  // 操作日志对非管理员只给自己的行（限定层 AuditLog = userId 本人）：别人确认 / 退回的补画像不包 看全部 就读不到（E-541「这个项目所有 AI 补的都在这里」）。
  // 只在 调用方传了看者且他能看这个项目 时放开；查询条件始终限定 entityId=project_profile + detail 含这个项目号（不扩到别的项目）。
  // 看者传了但看不到这个项目：只留他自己确认的行（本人的回执 / 撤销态照旧），别人的不给 = 第三人取到空
  const 读 = <T,>(f: () => Promise<T>) => (能看 ? 看全部(f) : f());
  const 只自己 = !能看 && !!看 ? { userId: 看.id } : {};
  const 行们 = await 读(() => prisma.auditLog.findMany({
    where: { action: "ai_apply", entity: "Ai", entityId: "project_profile", detail: { contains: 项目号 }, ...(筛?.谁 ? { userId: 筛.谁 } : {}), ...只自己, ...(筛?.审计号 ? { id: 筛.审计号 } : {}) },
    orderBy: { at: "desc" }, take: Math.min(筛?.条数 ?? 30, 记录最多条数), select: { id: true, at: true, detail: true, userId: true, userName: true },
  }));
  if (!行们.length) return [];
  // 这个项目上的撤回留痕：号 → 退过的键
  const 退们 = await 读(() => prisma.auditLog.findMany({
    where: { action: "ai_undo", entity: "Ai", entityId: "project_profile", detail: { contains: 项目号 } },
    select: { detail: true },
  }));
  const 退过 = new Map<string, Set<string>>();
  for (const u of 退们) {
    try {
      const d = JSON.parse(u.detail ?? "null") as { 号?: string; 项们?: { 键?: string }[] } | null;
      if (!d?.号 || !Array.isArray(d.项们)) continue;
      const s = 退过.get(d.号) ?? new Set<string>();
      for (const x of d.项们) if (x?.键) s.add(x.键);
      退过.set(d.号, s);
    } catch { /* 读不出的留痕当没有 */ }
  }
  // 「又改过」的指引要查：谁、什么时候改的（画像编辑的操作日志只记改了哪几项，现值取库里此刻的）
  const 现 = 读现值(项目 as unknown as Record<string, unknown>);
  const 在公海 = !!项目.pooledAt;
  const 合同锁 = 合同锁着((await 改写合同列([项目]))[0]); // 多合同开着：合同金额认合同表合计
  // 自己负责 = 仍是这个项目的负责人、只是角色变了没有编辑权：不写「已转给 <自己>」
  const 自己负责 = !!看 && !在公海 && 项目.ownerId === 看.id;
  const 负责人名 = 项目.ownerId && !在公海 && !自己负责 ? (await prisma.user.findUnique({ where: { id: 项目.ownerId }, select: { name: true } }))?.name ?? null : null;
  // 编辑留痕只在真有「改过」项时才查（先把各行各项的去向算完，见下）
  let 改动们: { at: Date; userId: string | null; userName: string | null; summary: string }[] | null = null;
  // 操作日志对非管理员只给自己的行（限定层 AuditLog = userId 本人）：别人改的留痕不包 看全部 就读不到，销售本人在项目画像卡上看不到「<人> <时间> 改过」（11-29，3706 实操）。
  // 只在 能看 时才走到这里（谁改的 前有 能看 守着），看不到项目的人不会拿到人和时间
  const 取改动们 = async () => 改动们 ??= await 看全部(() => prisma.auditLog.findMany({
    where: { action: "update", entity: "Project", entityId: projectId, summary: { contains: "：改了" } },
    orderBy: { at: "desc" }, take: 200, select: { at: true, userId: true, userName: true, summary: true },
  }));
  const 各次写入键 = 行们.map((x) => { try { return { id: x.id, at: x.at, 谁Id: x.userId ?? "", 谁: x.userName ?? "", 键们: new Set(((JSON.parse(x.detail ?? "null") as { 画像?: { 写入?: { 键?: string }[] } } | null)?.画像?.写入 ?? []).map((w) => String(w?.键 ?? ""))) }; } catch { return { id: x.id, at: x.at, 谁Id: x.userId ?? "", 谁: x.userName ?? "", 键们: new Set<string>() }; } });
  const 谁改的 = async (键: string, 之后: Date, 本行: string): Promise<{ 谁?: string; 时?: string; 本人改的?: boolean }> => {
    const 名 = 项名(键);
    const 手改 = (await 取改动们()).find((x) => x.at > 之后 && x.summary.split("：改了").at(-1)?.split("、").includes(名));
    const 再补 = 各次写入键.find((x) => x.id !== 本行 && x.at > 之后 && x.键们.has(键));
    const 取 = 手改 && 再补 ? (手改.at >= 再补.at ? { at: 手改.at, 谁Id: 手改.userId ?? "", 谁: 手改.userName ?? "" } : { at: 再补.at, 谁Id: 再补.谁Id, 谁: 再补.谁 }) : 手改 ? { at: 手改.at, 谁Id: 手改.userId ?? "", 谁: 手改.userName ?? "" } : 再补 ? { at: 再补.at, 谁Id: 再补.谁Id, 谁: 再补.谁 } : null;
    return 取?.谁 ? { 谁: 取.谁, 时: dayjs(取.at).format("MM-DD HH:mm"), ...(!!看 && !!取.谁Id && 取.谁Id === 看.id ? { 本人改的: true } : {}) } : {};
  };
  let 领情况: { 能领: boolean; 自己放的: boolean } | null = null;
  const 取领情况 = async () => {
    if (领情况) return 领情况;
    const 自己放的 = !!看 && (await 自己放的还在冷却(看.id, projectId, 项目.pooledAt));
    领情况 = { 能领: !!看 && !自己放的 && !没设业务角色(org, 看.id) && !只读角色(看, org) && 能领公海(看, org), 自己放的 };
    return 领情况;
  };
  // 包一层：查不到也要记住，不然 null 会让下一条再查（和取领情况一样，一次调用只问一次）
  let 异议缓存: { 值: Awaited<ReturnType<typeof 项目异议入口of>> } | null = null;
  const 取异议 = async () => {
    if (异议缓存) return 异议缓存.值;
    异议缓存 = { 值: 负责人名 && 看 ? await 项目异议入口of(看.id, projectId) : null };
    return 异议缓存.值;
  };
  const 出: 补画像记录[] = [];
  for (const 行 of 行们) {
    let d: { 画像?: { 号?: string; 项目?: string; 写入?: 写入项[]; 可撤?: boolean } } | null = null;
    try { d = JSON.parse(行.detail ?? "null"); } catch { continue; }
    const 画 = d?.画像;
    if (!画 || 画.项目 !== projectId || !画.号 || !/^[0-9a-f-]{36}$/.test(画.号)) continue;
    const 写入 = Array.isArray(画.写入) ? 画.写入.filter((w) => w && 项目画像项.some((x) => x.键 === w.键) && Array.isArray(w.旧) && Array.isArray(w.新)) : [];
    if (!写入.length) continue;
    const 退 = 退过.get(画.号);
    const 项态: Record<string, 项去向> = {};
    for (const w of 写入) {
      const v = 现[w.键 as keyof typeof 现];
      // 只有撤回留痕里有这一项才算「已退」；没经撤回、现值恰好等于旧值 = 被人改回了原值（不可退）
      if (退?.has(w.键)) 项态[w.键] = "已退";
      else if (同值(v, w.旧)) 项态[w.键] = "回原值";
      else if (!同值(v, w.新)) 项态[w.键] = "改过";
    }
    const 指引: 撤销指引 = { 改过: {}, ...(能看 ? {} : { 可看: false }) };
    const 还能退 = 画.可撤 !== false && 写入.some((w) => !项态[w.键]);
    if (还能退 && 看 && 行.userId === 看.id && !能管) {
      const 异议 = await 取异议();
      指引.项目 = 项目管不了话({ 负责人名, 在公海, 自己负责, 只看话: 只看的人(org, 看.id) && 只看某人话, ...(await 取领情况()), ...(异议 ? { 异议 } : {}) });
    }
    if (画.可撤 === false) 指引.推进 = 推进下一步({ 合同锁, 能管, 能看, 负责人名, 在公海, 自己负责, ...(在公海 && !能管 ? await 取领情况() : { 能领: false, 自己放的: false }) });
    for (const w of 写入) {
      if (项态[w.键] !== "改过") continue;
      指引.改过[w.键] = 改过下一步({
        ...(能看 ? await 谁改的(w.键, 行.at, 行.id) : {}), ...(能看 ? { 现值: (现[w.键 as keyof typeof 现] ?? []).join("、") } : { 现值: "" }),
        能管, 能看, 负责人名, 在公海, 自己负责, ...(在公海 && !能管 ? await 取领情况() : { 能领: false, 自己放的: false }),
      });
    }
    出.push({
      指引,
      审计号: 行.id, at: 行.at.toISOString(), 号: 画.号, 项目: projectId, 项目名: 项目.name, customerId: 项目.customerId, customerName: 项目.customer?.name ?? "",
      谁: 行.userId ?? "", 谁名: 行.userName ?? "", 画像项: 写入.map((w) => ({ 键: w.键, 名: 项名(w.键), 旧文: w.旧.join("、") || "—", 新文: w.新.join("、") || "—" })),
      项态, 可撤: 画.可撤 !== false, 写入,
    });
  }
  return 出;
}

const 能退 = (r: 补画像记录) => r.可撤 && !r.画像项.every((x) => r.项态[x.键]);

export async function 取恢复回执(me: { id: string }, projectId: string, 上限 = 最多恢复条数): Promise<恢复回执[]> {
  // 每一项都退回去 / 又改过了 = 没有能退的了，不再摆回执
  const 们 = (await 取补画像记录们(projectId, { 谁: me.id }, me as Parameters<typeof 能管项目>[0])).filter(能退).slice(0, 上限);
  return 们.map((r) => ({
    审计号: r.审计号, at: r.at, 号: r.号, 项态: r.项态, 画像项: r.画像项, 项说明: r.指引.改过, ...(r.指引.项目 ? { 项目指引: { ...r.指引.项目, ...(r.指引.可看 === false ? { 可看: false } : {}) } } : {}),
    卡: {
      id: `project_profile-restored-${r.审计号}`, kind: "project_profile", customerId: r.customerId, customerName: r.customerName, reason: "按你刚记的这条沟通补画像",
      targetId: r.项目, targetName: r.项目名, projectId: r.项目, followUpId: "",
      条们: r.写入.map((w) => ({ 键: w.键 as 画像卡["条们"][number]["键"], 名: 项名(w.键), 多选: !!项目画像项.find((x) => x.键 === w.键)?.多选, 值: w.新, 现值: w.旧, 覆盖: false, 勾: true, 来源: "", 选项: w.新 })),
    },
  }));
}

/**
 * 操作记录里那条 ai_apply：确认写入的本人拿到每一项的去向和撤销入口；系统管理员（操作日志只给他）拿到同一份记录，
 * 只用来看每一项的去向和「下一步」（本人 = false，不出退回按钮）；别人返回 null
 */
export type 补画像撤销态 = 补画像记录 & { 本人: boolean };
export async function 取撤销态(me: Parameters<typeof 能管项目>[0], 审计号: string): Promise<补画像撤销态 | null> {
  const 行 = await prisma.auditLog.findFirst({ where: { id: 审计号, action: "ai_apply", entity: "Ai", entityId: "project_profile" }, select: { userId: true, detail: true } });
  if (!行) return null;
  const 本人 = 行.userId === me.id;
  if (!本人 && !能进设置(me, await 权限组织())) return null;
  let 项目 = "";
  try { 项目 = String((JSON.parse(行.detail ?? "null") as { 画像?: { 项目?: string } } | null)?.画像?.项目 ?? ""); } catch { /* 读不出就没有 */ }
  const r = (await 取补画像记录们(项目, { 审计号 }, me))[0] ?? null;
  if (!r) return null;
  // 项目已转走 / 进了公海：此刻本人管不了它，只读、不出按钮（服务端撤回函数照样会拦，并说下一步）
  const 项 = await prisma.project.findFirst({ where: { id: 项目 }, select: { ownerId: true, pooledAt: true } });
  // 本人看：此刻自己管不管得了；系统管理员看别人的：按写入人算（写入人此刻还管得了就不是「不能撤」，只是管理员自己不出按钮）
  const org = await 权限组织();
  const 写入人 = 本人 || !项 || !行.userId ? me : await prisma.user.findUnique({ where: { id: 行.userId }, select: { id: true, role: true, active: true } });
  // 写入人已停用 / 已删（查不到）：他不可能再退回，第三人称句改写「写入人已停用」
  const 写入人停用 = !本人 && !!项 && !!行.userId && (!写入人 || (写入人 as { active?: boolean }).active === false);
  const 只读 = !项 || !写入人 || 写入人停用 || !能管项目(写入人, 项, org);
  // 管理员看别人写入、写入人此刻管不了：上方也要有原因 + 下一步（第三人称；本人看的那句在记录里已有）。不出按钮
  let 指引 = r.指引;
  if (!本人 && 只读 && 项 && r.可撤 && !指引.项目 && r.画像项.some((x) => !r.项态[x.键])) {
    const 在公海 = !!项.pooledAt;
    const 负责人名 = 项.ownerId && !在公海 && 项.ownerId !== 行.userId ? (await prisma.user.findUnique({ where: { id: 项.ownerId }, select: { name: true } }))?.name ?? null : null;
    // 异议行按写入人判（异议是写入人的）；管理员自己的 /objections 看不到那一行，不给链接
    const 有异议 = !!负责人名 && !!行.userId && !!(await 项目异议入口of(行.userId, 项目));
    // 不把待裁定传进去：这句话是给管理员看的，主语不能变成「你已提异议」；链接本来也不给
    指引 = { ...指引, 项目: 写入人管不了话({ 负责人名, 在公海, 写入人停用, ...(有异议 ? { 异议: {} } : {}) }) };
  }
  return { ...r, 指引, 本人, 只读 };
}

/** 项目画像那块「AI 补画像记录」：这个项目全部 ai_apply（新到旧，最多 50 条；任何人补的都显示，撤销入口前端按「是不是本人」决定给不给，服务端撤回函数照样只认本人） */
export async function 取项目补画像记录们(projectId: string, 看?: Parameters<typeof 能管项目>[0]): Promise<补画像记录[]> {
  return 取补画像记录们(projectId, { 条数: 记录最多条数 }, 看);
}

/** 项目是他放回公海的、还在冷却里（满天数那天起他也能领，不能再说「还在冷却期」，T-1722）。算法只用 pool-cooldown 那一份；没记进公海时刻的照旧算在冷却 */
async function 自己放的还在冷却(我: string, projectId: string, 进公海: Date | null): Promise<boolean> {
  if (公海规则.原负责人能领回) return false;
  if (还在冷却(进公海, undefined, await 读冷却天数()) && (await 历史负责人(prisma, projectId)) === 我) return true;
  // 他更早那次放回、或所在客户还在他冷却里：真去领也会被挡，和领取问同一处（T-1724）
  return !!进公海 && !!(await 项目冷却问题([projectId], 我, 我, undefined, false));
}

/** 撤销现况：这个人此刻管不管得了这个项目、现在谁负责、能不能领回（服务端撤销接口的失败文案用，口径和记录里的指引同一套） */
export async function 取撤销现况(me: Parameters<typeof 能管项目>[0], projectId: string) {
  const 项 = await prisma.project.findFirst({ where: { id: projectId }, select: { id: true, ...权限项目选, ...合同锁列 } });
  if (!项) return null;
  const org = await 权限组织();
  const 在公海 = !!项.pooledAt;
  const 能管 = 能管项目(me, 项, org);
  // 看的人打不开这个项目：现负责人名照写（P-界面-74 ①），改它的人和现值不写（口径同记录里的指引）
  const 能看 = 能管 || (能看项目(me, await 带交接痕于(org, me.id, 带已加入(项)), org) && !(await 原负责人挡着(prisma, me, { id: projectId, pooledAt: 项.pooledAt })));
  const 自己负责 = !在公海 && 项.ownerId === me.id;
  const 负责人名 = !在公海 && 项.ownerId && !自己负责 ? (await prisma.user.findUnique({ where: { id: 项.ownerId }, select: { name: true } }))?.name ?? null : null;
  const 自己放的 = 在公海 && (await 自己放的还在冷却(me.id, projectId, 项.pooledAt));
  const 能领 = 在公海 && !自己放的 && !没设业务角色(org, me.id) && !只读角色(me, org) && 能领公海(me, org);
  const 口 = 负责人名 ? await 项目异议入口of(me.id, projectId) : null;
  return { 合同锁: 合同锁着((await 改写合同列([项]))[0]), 能管, 能看, 在公海, 负责人名, 自己负责, 只看话: 只看的人(org, me.id) && 只看某人话, 自己放的, 能领, 异议id: 口 && !口.待裁定 ? 口.id : null, 待裁定: !!口?.待裁定 };
}

/** 一次补画像里「又改过」的各项的下一步（键 → 第二行；谁、什么时候改成了什么，查得到才写） */
export async function 取改过说明(me: Parameters<typeof 能管项目>[0], projectId: string, 号: string): Promise<Record<string, string>> {
  const r = (await 取补画像记录们(projectId, { 谁: me.id }, me)).find((x) => x.号 === 号);
  return r?.指引.改过 ?? {};
}
