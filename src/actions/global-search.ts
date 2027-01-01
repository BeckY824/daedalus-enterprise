"use server";

import { 按线找客户, 别线保底 } from "@/lib/enterprise/pool-line-search";
import { 读离职交接批, 带交接痕 } from "@/lib/biz-core/offboard-trace";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";
import { 客户关键词条件, 搜索词, 拆搜索词, 号码藏着, 联系人号码微信条件, 项目关键词条件 } from "@/lib/search-keyword";
import { 号码脱敏器按客户, 公海脱敏, 公海名打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 隔级才看得到 } from "@/lib/enterprise/market-view-db"; import { 读市场身份, 市场进不了详情的 } from "@/lib/biz-core/market-detail-db";
import { 项目页关键词落地条件 } from "@/lib/project/list";
import { 客户范围条件 } from "@/lib/enterprise/customer-scope-where";
import { 默认客户范围 } from "@/lib/enterprise/customer-scope";
import { 范围身份 } from "@/lib/enterprise/customer-scope-server";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 别线公海客户们, 别线公海项目只给名 } from "@/lib/biz-core/pool-line-view";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 并入去向们, 并入后去处 } from "@/lib/enterprise/customer-merge";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/biz-core/permissions";
import { 设置范围of } from "@/lib/enterprise/settings-scope";
import { 生效能力of } from "@/lib/enterprise/settings-effective-caps";
import { 不渲染设置项 } from "@/lib/enterprise/settings-not-rendered";
import { 全局设置命中, type 设置命中 } from "@/lib/enterprise/settings-global-search";
import type { Prisma } from "@/generated/prisma";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 名字打过码 } from "@/lib/biz-core/name-mask";

/**
 * 顶部全局搜索（U-项目-04，企业版项目模式）：⌘K / 左栏搜索框里打两个字以上，顺带搜客户、项目、联系人。
 *
 * 范围不另写：三张表都走 prisma（lib/team-scope.ts 的 加上限定），按角色只出看得到的——
 * 业务员只出自己的、上级出自己 + 下属的、老板全出；项目公海里的项目谁都看得到（本来就能领）。
 * 回收站里的（deletedAt）由软删那一层滤掉。号码照样打码；电话设成「藏」的人不按号码搜（Y27）。
 * 不是企业版一律给空：桌面端 / 团队版的 ⌘K 只跳页面，行为不变。
 */

export type 搜到的一条 = { id: string; name: string; 附注: string | null; 去: string };
export type 全局搜索结果 = { 客户: 搜到的一条[]; 项目: 搜到的一条[]; 联系人: 搜到的一条[]; /** 每组结果是否超过展示上限（T-0491「看全部」只在超了才出；范围同展示，权限不放宽）；老调用方没有这一项 */ 超?: { 客户: boolean; 项目: boolean; 联系人: boolean }; /** 设置里的项（E-1026）：只出这个身份进得去的栏，复用设置页注册表；老调用方没有这一组 */ 设置?: 设置命中[] };

const 空: 全局搜索结果 = { 客户: [], 项目: [], 联系人: [], 超: { 客户: false, 项目: false, 联系人: false } };
/**
 * 「看全部」落地的列表不含公海：客户页默认页签不含公海客户（pool 为空），项目页默认列表不含公海项目（pooledAt 为空）；联系人页含公海客户名下的联系人。
 * 所以客户、项目两组的「超」按落地列表的口径数（非公海、客户页默认范围、项目页同一份关键词条件，> 每组上限 才出「看全部」），计数和落地列表一致；组内展示照旧含公海的（打码规则不变）。
 */
/** 每组最多几条：跳转单里摆得下，要看全的点进各自列表页去搜 */
const 每组上限 = 6;
/** 项目组一批取几条、最多翻到第几条：判不过的（停用链外、市场只看进度等）多时继续往后取，不让它们把后面能看的挤掉 */
const 项目批量 = 24;
const 项目取数上限 = 480;

type 项目选 = Prisma.ProjectGetPayload<{ select: { id: true; name: true; node: true; customer: { select: typeof 显名列 } } & typeof 权限项目选 }>;
/** 一批项目里点得进详情的（市场只看进度的、链外等滤掉，点进去不会是 404） */
async function 滤能开(me: Awaited<ReturnType<typeof requireUser>>, 批: 项目选[], 市场: Awaited<ReturnType<typeof 读市场身份>>, org: Awaited<ReturnType<typeof 权限组织>>) {
  // 市场角色（11-04 P-看-06）：只看进度的那条不进搜索结果（详情页本来也挡）
  const 市场挡 = 市场 && 批.length ? await 市场进不了详情的(me.id, 批.map((p) => p.id)) : new Set<string>();
  // 隔级下级建的例外（P-看-04：搜得到，详情转只读客户页，正文遮）
  // 停用下级建的、离职交接走了的不进；接任人看得到并带交接痕（T-0565 / T-0643：按组织看客户关着时只靠这里挡；展示与「看全部」计数同走这一处）
  const 痕 = await 读离职交接批(org, me.id, 批);
  return 批.filter((p) => (!市场挡.has(p.id) || (org && 隔级才看得到(me, 带已加入(p), org))) && (!org || 能看项目(me, 带交接痕(带已加入(p), 痕), org)));
}

/**
 * 项目组：按详情同一判定（能看项目，项目列表点进去用的那个）分批取、分批滤。
 * 展示 = 能开的前 每组上限 条（含公海项目），凑满就停，不为了数「超」多翻。
 * 超 = 「看全部」落地的项目页（lib/project/list.ts 列表条件，关键词、公海、回避同一份）里点得进的条数 > 每组上限：
 * 另跑一个只取落地列表那一份的分批循环（落地列表本就不含公海项目，公海再多也不占批），数到 每组上限 + 1 条就停，最多翻到取数上限
 */
async function 取能开项目(me: Awaited<ReturnType<typeof requireUser>>, 项目条件: Prisma.ProjectWhereInput[], 落地条件: Prisma.ProjectWhereInput, 市场: Awaited<ReturnType<typeof 读市场身份>>, org: Awaited<ReturnType<typeof 权限组织>>) {
  const select = { id: true, name: true, node: true, customer: { select: 显名列 }, ...权限项目选 } satisfies Prisma.ProjectSelect;
  const orderBy: Prisma.ProjectOrderByWithRelationInput[] = [{ updatedAt: "desc" }, { id: "desc" }];
  const 出: 项目选[] = [];
  for (let 跳 = 0; 跳 < 项目取数上限 && 出.length < 每组上限; 跳 += 项目批量) {
    const 批 = await prisma.project.findMany({ where: { AND: 项目条件 }, orderBy, skip: 跳, take: 项目批量, select });
    出.push(...(await 滤能开(me, 批, 市场, org)));
    if (批.length < 项目批量) break;
  }
  let 落地数 = 0;
  // 先最多数到 每组上限 + 1 条（1 句 count）：不到就一定不超，不翻批、不查能不能开；够了再分批去掉进不了详情的
  const 粗 = await prisma.project.count({ where: { AND: [落地条件] }, take: 每组上限 + 1 });
  if (粗 <= 每组上限) return { 展示: 出.slice(0, 每组上限), 落地数: 粗 };
  for (let 跳 = 0; 跳 < 项目取数上限 && 落地数 <= 每组上限; 跳 += 项目批量) {
    const 批 = await prisma.project.findMany({ where: { AND: [落地条件] }, orderBy, skip: 跳, take: 项目批量, select });
    落地数 += (await 滤能开(me, 批, 市场, org)).length;
    if (批.length < 项目批量) break;
  }
  return { 展示: 出.slice(0, 每组上限), 落地数 };
}

async function 全局搜索未打码(关键词: string): Promise<全局搜索结果> {
  const me = await requireUser();
  if (!有规矩("首页和外壳") || typeof 关键词 !== "string") return 空;
  const 词 = 搜索词(关键词.trim().slice(0, 50));
  if (!词 || 词.length < 2) return 空;
  // 设置那一组：身份判定同设置页（设置范围of）；全局搜索只在企业版项目模式开着时挂，项目模式按开着算
  const 范围 = 设置范围of(me, await 权限组织(), true);
  const 设置 = 全局设置命中(词, 范围, true, 生效能力of(), 结算开着(), new Set(await 不渲染设置项(true, 范围.可看 && !范围.只读, me.id)));
  const [客户条件, 藏号, 市场] = await Promise.all([客户关键词条件(词, true, me.id), 号码藏着(me.id), 读市场身份(me.id)]);
  // 项目、联系人两组也按拆开的词比，每个词都要中（2F，同客户那一组 客户关键词条件）
  const 词们 = 拆搜索词(词);
  // 客户那一半全称、简称都比（11-19 客户名称选填：没全称的客户按简称也搜得到他的项目，同 relate-actions）
  const 项目条件 = await Promise.all(词们.map((w) => 项目关键词条件(w)));
  const 联系人条件 = await Promise.all(词们.map(async (w) => ({ OR: [{ name: { contains: w } }, ...(await 联系人号码微信条件(w, !藏号))] })));

  // 开关「公海按业务线」开着：别线公海客户只认名字 / 简称 / 编号 / 号码整号，排在后面按名字排（T-1153）
  const 线 = await 按线找客户(me, 词, me.id, { 联系人名: true });
  // 企业版客户没有电话（E-260）：附注不带号，号码按联系人那一组搜、那一组带
  const 取客户 = (where: Prisma.CustomerWhereInput, 按名字 = false) => prisma.customer.findMany({
    where,
    orderBy: 按名字 ? [{ name: "asc" }, { id: "asc" }] : [{ lastFollowAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: 每组上限 + 1,
    select: { ...显名列, school: true },
  });
  const 取联系人 = (where: Prisma.ContactWhereInput) => prisma.contact.findMany({
    where,
    orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }, { id: "desc" }],
    take: 每组上限 + 1,
    select: { id: true, name: true, position: true, phone: true, customerId: true, customer: { select: 显名列 } },
  });
  // 限线的人：别线公海客户的联系人不搜（只输联系人姓名当没搜到；整号、整串微信邮箱由客户组那边认，T-1153）
  const 找联系人们 = () => 取联系人(线 ? { AND: [{ AND: 联系人条件 }, { customer: { is: 线.非别 } }] } : { AND: 联系人条件 });
  const 找客户们 = async () => {
    if (!线) { const rows = await 取客户(客户条件); return { 客户们: rows, 上限: 每组上限, 本数: rows.length }; }
    // 同选客户弹窗：本线先取满，按名字认出的别线另加在后面（本线占满时也留 别线保底 个），不占本线的位置
    const 本 = await 取客户({ AND: [客户条件, 线.非别] });
    const 别 = await 分段查(await 线.别线({}, Math.max(每组上限 - 本.length, 别线保底)), (段) => 取客户({ id: { in: 段 } }, true));
    const 出 = [...本.slice(0, 每组上限), ...别];
    return { 客户们: 出, 上限: Math.max(每组上限, 出.length), 本数: 本.length };
  };

  const [{ 客户们, 上限: 客户上限, 本数 }, 联系人们] = await Promise.all([
    找客户们(),
    找联系人们(),
  ]);

  // 合并客户（E-277）：搜中已并入别家的 B（名字、编号），给留下的 A，附注写「已并入」；A 本来就在结果里的不重复
  const 并入的 = 客户们.length < 每组上限 && Object.keys(客户条件).length ? await 搜到并入的(客户条件, new Set(客户们.map((c) => c.id)), 线) : [];

  const org = await 权限组织();
  const { 展示: 能开项目, 落地数: 落地项目数 } = await 取能开项目(me, 项目条件, await 项目页关键词落地条件(me, 词), 市场, org);
  // 进得了客户详情的直接去客户页那个项目页签（第 2 批审查 #3），拿不准的照旧 /projects/<id> 由项目页判
  const 链 = await 项目链接们(me, 能开项目.map((p) => p.id));
  const 拼 = (...xs: (string | null | undefined)[]) => xs.filter(Boolean).join(" · ") || null;
  // 搜索比对仍用原值。显示时：联系人号码、以及整串是号码的客户名 / 项目名，按在不在公海打码
  const 号 = await 号码脱敏器按客户(联系人们.map((c) => c.customerId), me.id); // 只因市场下级建过项目才看得到的客户，联系人号码一律藏（T-0527）
  const 公海客户 = await 在公海的客户们([
    ...联系人们.map((c) => c.customerId),
    ...客户们.map((c) => c.id),
    ...能开项目.flatMap((p) => (p.customer ? [p.customer.id] : [])),
  ]);
  // 别线的公海客户（P-公海-21，E-881 一；开关「公海按业务线」开着才生效，关着与没有这条一样）：只给客户名，联系人名、职位、号码都不出（不是打码）。
  // 本线、判不出线的照旧；自己负责的、自己是项目组员的客户按现有可见范围照显
  const 别线客户 = await 别线公海客户们(
    me,
    [...联系人们.map((c) => c.customerId), ...客户们.map((c) => c.id), ...能开项目.flatMap((p) => (p.customer ? [p.customer.id] : []))],
    公海客户,
  );
  const 客名 = (c: Parameters<typeof 客户显名>[0], id: string) => 公海名打码(客户显名(c), 公海客户.has(id));
  // 每组多取了一条来判「超上限」（T-0491「看全部」）：先按原样拼出该组全部可见条，再切到展示上限；超 = 切之前还多出来的
  const 客户全 = [
    ...客户们.map((c) => ({ id: c.id, name: 客名(c, c.id), 附注: 别线客户.has(c.id) ? null : 拼(c.school), 去: `/customers/${c.id}` })),
    ...并入的,
  ];
  // 客户组「看全部」落地的客户页：不含公海客户，且按客户页给这个人的默认范围收窄（销售默认「我负责的」，不含组员客户、创建人只读客户；名下 0 位的默认「我参与的」，有「我可见的」的默认它、不收窄，customers/page.tsx）；
  // 计数照这个口径，不然销售的「超」比落地列表多。主命中不足 每组上限 + 1 条时落地更不会超，不多查
  const 身份 = org ? await 范围身份(me, org) : null;
  const 客户范围 = 身份 ? await 客户范围条件(默认客户范围(身份.有可见项, 身份.名下空), me.id) : null;
  const 客户非公海超 = 本数 > 每组上限 && (await prisma.customer.findMany({ where: { AND: [客户条件, { pool: { is: null } }, ...(客户范围 ? [客户范围] : [])] }, take: 每组上限 + 1, select: { id: true } })).length > 每组上限;
  // 别线按项目判（T-0759）：自己在别线公海的只给客户名；客户在别线公海、项目不在公海的照给阶段
  const 只名项目 = await 别线公海项目只给名(me.id, 能开项目.map((p) => p.id));
  const 项目全 = 能开项目.map((p) => ({
    id: p.id,
    name: 公海名打码(p.name, !!p.customer && 公海客户.has(p.customer.id)),
    附注: p.customer && 只名项目.has(p.id) ? 客名(p.customer, p.customer.id) : 拼(p.customer ? 客名(p.customer, p.customer.id) : null, p.phase, p.node),
    去: 链.get(p.id) ?? `/projects/${p.id}`,
  }));
  // 联系人没有自己的详情页，点了去所属客户。联系人自己的姓名不打
  const 联系人全 = 联系人们.filter((c) => !别线客户.has(c.customerId)).map((c) => ({ id: c.id, name: c.name, 附注: 拼(c.customer ? 客名(c.customer, c.customerId) : null, c.position, 公海脱敏(号(c.customerId), 公海客户.has(c.customerId))(c.phone)), 去: `/customers/${c.customerId}` }));
  return {
    // 全称选填（11-19）：名字空着的客户给显名（简称 → 全称 → 客户编号），结果里不出空白行
    客户: 客户全.slice(0, 客户上限),
    项目: 项目全.slice(0, 每组上限),
    联系人: 联系人全.slice(0, 每组上限),
    超: { 客户: 客户非公海超, 项目: 落地项目数 > 每组上限, 联系人: 联系人全.length > 每组上限 },
    设置,
  };
}

/** 回收站里、已并入别家（合并单没撤回）的客户命中了关键词：换成留下那家（看得到的才给） */
async function 搜到并入的(客户条件: Prisma.CustomerWhereInput, 已有: Set<string>, 线: Awaited<ReturnType<typeof 按线找客户>>): Promise<搜到的一条[]> {
  const 删了的 = await 看已删(() => prisma.customer.findMany({ where: { AND: [客户条件, { deletedAt: { not: null } }] }, take: 每组上限, select: 显名列 }));
  if (!删了的.length) return [];
  const 去向 = await 并入去向们(prisma, 删了的.map((c) => c.id));
  if (!去向.size) return [];
  const 留下 = new Map((await prisma.customer.findMany({ where: { id: { in: [...new Set([...去向.values()].map((x) => x.intoId))] } }, select: 显名列 })).map((c) => [c.id, c]));
  const 公海 = await 在公海的客户们([...删了的.map((c) => c.id), ...留下.keys()]);
  // 留下那家是别线公海客户：旧名或现名按名字对上才给（T-1153）
  const 别线的 = 线 ? await 别线公海客户们(await requireUser(), [...留下.keys()], 公海) : new Set<string>();
  const 认 = 线 && 别线的.size ? await 线.认() : null;
  const 名中 = new Set(认 ? [
    ...(await 看已删(() => 分段查(删了的.map((c) => c.id), (段) => prisma.customer.findMany({ where: { AND: [{ id: { in: 段 } }, { deletedAt: { not: null } }, 认] }, select: { id: true } })))),
    ...(await 分段查([...别线的], (段) => prisma.customer.findMany({ where: { AND: [{ id: { in: 段 } }, 认] }, select: { id: true } }))),
  ].map((c) => c.id) : []);
  const out: 搜到的一条[] = [];
  for (const b of 删了的) {
    const 去 = 去向.get(b.id);
    const a = 去 && 留下.get(去.intoId);
    if (!去 || !a || 已有.has(a.id) || (别线的.has(a.id) && !名中.has(a.id) && !名中.has(b.id))) continue;
    已有.add(a.id);
    out.push({ id: a.id, name: 公海名打码(客户显名(a), 公海.has(a.id)), 附注: `「${公海名打码(客户显名(b), 公海.has(b.id))}」已并入这位客户`, 去: 并入后去处(a.id, b.id) });
  }
  return out;
}

/**
 * ⌘K 空态「最近访问的客户」（K2-6）：浏览器只记了 id，名字在这里按当前用户的权限现查——
 * 走的是和上面搜客户同一套 prisma（限定、回收站软删都由它滤），看不到的、已删的这里查不出来就自动不显示；不放宽任何范围。
 * 号码型名字在公海里照样打码；顺序按浏览器给的（最近在前）。
 */
async function 最近客户未打码(ids: string[]): Promise<搜到的一条[]> {
  const me = await requireUser();
  if (!有规矩("首页和外壳") || !Array.isArray(ids)) return [];
  const 取 = [...new Set(ids.slice(0, 50).filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 64))].slice(0, 20);
  if (!取.length) return [];
  const 行们 = await 分段查(取, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, school: true } }));
  const 公海 = await 在公海的客户们(行们.map((c) => c.id));
  // 别线公海客户只给名，附注不出（同上面搜索结果，P-公海-21）
  const 别线 = await 别线公海客户们(me, [...公海], 公海);
  const 表 = new Map(行们.map((c) => [c.id, c]));
  return 取.flatMap((id) => {
    const c = 表.get(id);
    return c ? [{ id, name: 公海名打码(客户显名(c), 公海.has(id)), 附注: 别线.has(id) ? null : c.school || null, 去: `/customers/${id}` }] : [];
  }).slice(0, 5);
}

export async function 全局搜索(...a: Parameters<typeof 全局搜索未打码>): ReturnType<typeof 全局搜索未打码> {
  return 名字打过码(await 全局搜索未打码(...a));
}

export async function 最近客户(...a: Parameters<typeof 最近客户未打码>): ReturnType<typeof 最近客户未打码> {
  return 名字打过码(await 最近客户未打码(...a));
}
