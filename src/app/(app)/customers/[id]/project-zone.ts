import { 别线公海项目只给名 } from "@/lib/biz-core/pool-line-view";
import { 读离职交接批, 带交接痕 } from "@/lib/biz-core/offboard-trace";
import { 回避期中的创建客户, 回避期中的项目 } from "@/lib/biz-core/return-cooldown-db";
import { 离职交接走了 } from "@/lib/biz-core/offboard-scope";
import { 原底价名, 结算底价名 } from "@/lib/project-core/settle-names";
import type { SessionUser } from "@/lib/auth";
import { defaultClient, prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 在推项目条件 } from "@/lib/project-core/active";
import { 仅记录用的 } from "@/lib/project-core/system-created";
import { 创建人只读看带豁免, 我回避的公海项目, 回避豁免 } from "@/lib/biz-core/pool-owner";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/biz-core/permissions";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 读市场并入项目, 读本人并入项目, 读市场停用建 } from "@/lib/biz-core/market-view-db"; import { 读市场身份, 等我复核的 } from "@/lib/biz-core/market-detail-db";
import { 读市场成员们 } from "@/lib/biz-core/market-members-db";
import { 部门市场无市场角色, 部门市场无市场角色该转向 } from "@/lib/biz-core/market-view"; import { 只看进度 } from "@/lib/biz-core/market-view-core";
import { 取转走回执 } from "@/lib/project/profile-receipts";
import { 读项目详情 } from "../../projects/[id]/load";
import { 短时刻 } from "@/lib/project-core/time-fields";
import { 显示节点名 } from "@/lib/project-core/stage-dict";
import { 企业版字典 } from "@/lib/project-core/nodes";
import { 能一键建培育 } from "@/actions/customer-project-actions";
import { 沟通都不能记话 } from "@/lib/project-core/follow-needs-project-text";
import type { 项目区数据 } from "./ProjectZone";
import type { 同事项目行 } from "./ColleagueProjectRows";
import { 默认页签 } from "@/lib/project/customer-detail-href";
// 页签上写的当前节点（有结局写结局，异常写「异常 · 节点」），和客户列表「当前节点」一列同一句
import { 节点字 } from "@/lib/project-core/customer-list-projects";
import { 后售项目们 } from "@/lib/project-core/after-sale";
import { 后售培育名 } from "@/lib/project-core/stage-dict";
import { 结算金额列, 计入别币 } from "@/lib/project/order-amount";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 换合同合计 } from "@/lib/project/contracts-db";
import type { 问过收回 } from "@/lib/enterprise/customer-follow-feed";

type 列表项目 = { id: string; name: string; phase: string; node: string; result: string | null; pooledAt: Date | null; createdAt?: Date };


/**
 * 客户详情列哪些项目（页签的底）：这位客户名下、过了限定层的，去掉我回避的公海项目（C-01，lib/project/pool-owner.ts；总管理 / 管理员照列，回避豁免）。
 * 页面（page.tsx）和「历史变更」弹窗的项目块（history-data.ts 客户页可看项目）都走这里，再各自过 能看的项目
 */
export async function 客户页项目列表(me: SessionUser, customerId: string) {
  // F-057：回避名单（退过上千个项目的人）不塞进 notIn（过 SQLite 参数上限 P2029）：先取这位客户的项目（量小），在内存里去掉回避的
  const 回避 = new Set((await 回避豁免(me)) ? [] : await 我回避的公海项目(prisma, me.id));
  // 订单金额读合同合计（多合同开着时；关着原样返回、不查库），和看板、开票页同一个数
  const 原行 = await 换合同合计(await prisma.project.findMany({
    where: { customerId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, phase: true, node: true, result: true, pooledAt: true, amount: true, currency: true, contractAmount: true, contractCurrency: true, ...(结算开着() ? 结算金额列 : {}), updatedAt: true, createdAt: true, ownerId: true, awaitAssignAt: true, deletedAt: true },
  }));
  // 别的币种只在金额取自合同那一支时带（已确认结算的单只显示结算金额）
  const 行 = 原行.map(({ 别币, ...p }) => { const 别 = 计入别币({ ...p, 别币 }, 结算开着()); return 别.length ? { ...p, 别币: 别 } : p; });
  // 项目自己在别线公海（T-0759）：只留名字，阶段、金额不带给浏览器；点页签转到项目页的只读页
  const 只名 = await 别线公海项目只给名(me.id, 行.filter((p) => p.pooledAt).map((p) => p.id));
  const 出 = 行.map((p) => (只名.has(p.id) ? { ...清看不到项目的金额([p], new Set())![0], phase: "", node: "别业务线公海", result: null } : p));
  return 回避.size ? 出.filter((p) => !回避.has(p.id)) : 出;
}

/** 结算相关的钱数列名（行里带着就一并清）：已开票金额、底价（两种写法） */
const 结算钱数列们 = ["invoicedAmount", "basePrice", "settleBasePrice", 原底价名, 结算底价名] as const;

/**
 * 客户页传给浏览器的项目行（page.tsx 的 项目们）逐项目清金额：不在「我能看」集合里的行，预计成交金额、合同金额各带币种全清。界面不显示不等于没有——页面数据（RSC payload）里照样带着。
 * 可看ids 用项目区页签那份（读项目区 里 能看的项目 已排除「只因是创建人才看得到」的只读项目，E-846 / E-1122）：
 * 按项目判，不按客户整体判——市场成员（市场管理、渠道运营）建档的客户恒不走「仅创建」，整体判会一行都清不掉；
 * 同一客户下我自己负责的项目照常带钱。看不到的同事项目本来就不该把钱带给浏览器，一并清
 */
export function 清看不到项目的金额<T extends { id: string; amount: number; currency: string }>(行们: T[] | null, 可看ids: ReadonlySet<string>): T[] | null {
  if (!行们) return 行们;
  return 行们.map((p) => {
    if (可看ids.has(p.id)) return p;
    const q: Record<string, unknown> = { ...p, amount: 0, currency: "" };
    if ("contractAmount" in q) q.contractAmount = null;
    if ("contractCurrency" in q) q.contractCurrency = null;
    delete q.别币;
    // 结算金额、币种、状态（结算开着才带）和已开票金额、结算底价一个不留（后两样现在页面不取，将来谁加进行里也先清）
    for (const k of [...Object.keys(结算金额列), ...结算钱数列们]) if (k in q) q[k] = null;
    return q as T;
  });
}

/** 列表里哪些项目我能看（同项目详情页那道 能看项目）：项目区页签、「历史变更」项目块同一把尺 */
export async function 能看的项目(me: SessionUser, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const org = await 权限组织();
  // 能看项目 要的列同一份（含待分配本线放开那几格，P-转-42）：少带了这里会把项目页刚放行跳过来的那条筛掉
  // 分段查（F-057）：一位客户挂上千个项目时整串 in 过 SQLite 参数上限（限定层还带回避否定条件，Prisma 拆不了批 → P2029）
  const 行们 = await 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, poolPrevOwnerId: true, ...权限项目选 } }), { 每段: 400 }); // 限定层另带下属 / 市场 / 回避名单参数，留 F-057 实测时的 400 余量
  const 能看们 = new Set<string>();
  // 只靠「自己是创建人」才看得到的（E-846 只读视图）不进客户页项目区页签：客户页会摆客户名下的项目，只读视图只给项目详情
  const 痕 = await 读离职交接批(org, me.id, 行们); // T-0643
  for (const r of 行们) if (能看项目(me, 带交接痕(带已加入(r), 痕), org) && !(await 创建人只读看带豁免(prisma, me, 带交接痕(带已加入(r), 痕), org))) 能看们.add(r.id);
  return 能看们;
}

/**
 * 看不到的同事在推项目个数（P-看-12）：这位客户名下、在推（没结束、不在公海）、没删的，去掉我看得到的那几个。
 * 项目区的锁数、「历史变更」弹窗项目块底下那句「还有 N 个同事在推的项目你看不到」都用这一个，两处数一样。
 * 仅记录用的（X-147，还停在潜客培育）不算在推，不数
 */
export function 看不到的在推数(customerId: string, 可看ids: readonly string[]): Promise<number> {
  // 不把 可看ids 整串放进 notIn（F-057：上千个会过 SQLite 参数上限）：取这位客户名下在推项目的 id，在内存里去掉我看得到的
  const 可看 = new Set(可看ids);
  return 看全部(() => prisma.project.findMany({ where: { customerId, ...在推项目条件, deletedAt: null, NOT: 仅记录用的 }, select: { id: true } }))
    .then((行) => 行.filter((r) => !可看.has(r.id)).length);
}

/** 客户页项目区这一行最多列几个，再多写「等共 N 个」（E-1016） */
export const 同事项目区列几个 = 20;

/**
 * E-1016（Even 12-08 选 A）：客户负责人本人看这位客户名下他看不到的同事项目，一行一个——项目名、到哪一步（当前节点显示名，有结局写结局）、
 * 负责人、最近推进时间（最近一次换节点的时间，没换过用建项目时间；改项目名等别的写入不算）、在推 / 已结束。纯文字，不给项目链接、不给金额 / 联系人 / 沟通。
 * 只给客户负责人本人：调用方（页面）判「我是这位客户的负责人、客户不在公海」才传 true；这里再不做第二套判断，别的角色不调。
 * 不含：公海里的（没有负责人）、删了的、仅记录用的（X-147，还停在潜客培育，和锁数同口径）；已结束的算「已结束」。
 * 今 = 注入的时钟（测试固定），时间写「MM-DD」（今年）/「YYYY-MM-DD」（别的年），同页上其它短时刻的写法
 */
export async function 客户负责人看的同事项目(customerId: string, 可看ids: readonly string[], 今 = new Date()): Promise<{ 行们: 同事项目行[]; 共: number }> {
  const 可看 = new Set(可看ids);
  const 行 = (await 看全部(() => prisma.project.findMany({
    where: { customerId, deletedAt: null, pooledAt: null, NOT: 仅记录用的 },
    select: { id: true, name: true, phase: true, node: true, result: true, ownerId: true, createdAt: true },
  }))).filter((p) => !可看.has(p.id));
  if (!行.length) return { 行们: [], 共: 0 };
  // 最近推进 = 最近一次换节点（projectNodeLog kind=node 的 at），没有换过用建项目的时间，口径同 tri-state-db.ts 的「推进」（不用 updatedAt：改个项目名也会刷）。
  // 排序：先把全部同事项目查出的基本列取回，再对全部（量小，一位客户名下的项目）取最近换节点时间，在内存里按「最近推进」倒序后截前 20；这样排序和显示的时间同一把尺
  const 全部推进 = new Map<string, Date>();
  for (const g of await 分段查(行.map((p) => p.id), (段) => 看全部(() => prisma.projectNodeLog.groupBy({ by: ["projectId"], where: { projectId: { in: 段 }, kind: "node" }, _max: { at: true } })))) {
    if (g._max.at) 全部推进.set(g.projectId, g._max.at);
  }
  const 推进 = (p: { id: string; createdAt: Date }) => 全部推进.get(p.id) ?? p.createdAt;
  const 切 = [...行].sort((a, b) => 推进(b).getTime() - 推进(a).getTime()).slice(0, 同事项目区列几个);
  const [人们, 后售们] = await Promise.all([
    分段查([...new Set(切.map((p) => p.ownerId).filter(Boolean))], (段) => 看全部(() => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))),
    后售项目们(切.map((p) => ({ ...p, customerId }))),
  ]);
  const 名 = new Map(人们.map((u) => [u.id, u.name]));
  return {
    共: 行.length,
    行们: 切.map((p) => ({
      名: p.name.trim() || "—",
      节点: 节点字({ node: 显示节点名(p.node, 后售们.has(p.id), 企业版字典), result: p.result }),
      负责人: 名.get(p.ownerId)?.trim() || "—",
      时间: (短时刻(推进(p), 今) ?? "—").split(" ")[0],
      在推: p.result === null,
    })),
  };
}

/**
 * 我（市场成员 / 市场管理 / 按部门认的市场成员）自己建、已分给销售的项目：不当页签、点不进详情，只在客户页「我分出去的」里看进度。
 * 项目区空状态要说「有 N 个项目已分给销售」，不说「还没有项目」。口径同 lib/biz-core/project-page-where.ts 市场去向 和列表的 只看进度（lib/project/list.ts）：
 * 不在公海、有别的负责人、建的人在我的圈里（或被合并留下的）、不是等我拍板的市场复核。
 * 可看ids = 页签上摆着的（进得了详情的）；不是市场身份的人（绝大多数）只读一次缓存的身份、不查项目。
 */
export async function 只看进度的项目们(me: SessionUser, customerId: string, 可看ids: readonly string[]): Promise<{ id: string; name: string; 在推: boolean }[]> {
  const 身份 = await 读市场身份(me.id);
  let org = 身份?.org ?? null;
  let 成员集 = 身份?.成员集 ?? null;
  if (!身份) {
    org = await 权限组织();
    成员集 = org ? await 读市场成员们(org) : null;
    if (!org || !成员集 || !部门市场无市场角色(org, me.id, 成员集)) return [];
  }
  const 可看 = new Set(可看ids);
  const 行 = (await 看全部(() => prisma.project.findMany({
    where: { customerId, deletedAt: null, pooledAt: null, NOT: { ownerId: me.id } },
    select: { id: true, name: true, ownerId: true, creatorId: true, pooledAt: true, result: true, updatedAt: true, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } },
    orderBy: { updatedAt: "desc" },
  }))).map(带已加入).filter((p) => p.ownerId && !可看.has(p.id));
  if (!行.length) return [];
  if (身份) {
    const 并入 = new Set(await 读市场并入项目(me.id));
    const 停用建 = new Set(await 读市场停用建(me.id));
    const 痕 = 停用建.size ? await 读离职交接批(身份.org, me.id, 行.filter((p) => 停用建.has(p.creatorId))) : new Map<string, string[]>(); // 停用直属下级建的、没离职交接走的也算（T-0565 审后①，同 lib/biz-core/project-page-where.ts 市场去向）
    const 候选 = 行.filter((p) => 身份.圈.includes(p.creatorId) || 并入.has(p.id) || (停用建.has(p.creatorId) && !离职交接走了(p.creatorId, 痕.get(p.id))));
    if (!候选.length) return [];
    const 复核 = await 等我复核的(me.id, 身份.org, 候选.map((p) => p.id));
    return 候选.filter((p) => 只看进度(身份.圈, me.id, { ownerId: p.ownerId, 已加入: p.已加入 }, 复核.has(p.id))).map((p) => ({ id: p.id, name: p.name, 在推: !p.result }));
  }
  const 并入 = await 读本人并入项目(me.id);
  return 行.filter((p) => 部门市场无市场角色该转向(org, me.id, 成员集!, p, 并入)).map((p) => ({ id: p.id, name: p.name, 在推: !p.result }));
}

/**
 * 创建人只读（E-602 / F-058）：我创建、现由别人负责、不在公海的客户，名下的项目不当页签（进不了详情），在项目区只列一行行的只读摘要：
 * 项目名、负责人、阶段 / 节点（和客户列表的项目行同口径）。只给这三样，不给金额、沟通、合同。我负责的客户、公海的客户不适用，回空。
 * 可看ids = 页签上摆着的（进得了详情的），不重复列
 */
export async function 创建人看的项目们(me: SessionUser, customerId: string, 可看ids: readonly string[]) {
  // 市场成员走市场那条原规则（P-看-20），不多给负责人 / 阶段 / 节点
  const org = await 权限组织();
  if (org && (await 读市场成员们(org)).has(me.id)) return [];
  const 客 = await 看全部(() => prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null, creator: { userId: me.id }, pool: { is: null }, NOT: { salesOwnerId: me.id } },
    select: { id: true },
  }));
  if (!客 || (await 回避期中的创建客户(defaultClient, me.id, [customerId])).size) return []; // 本人还在 90 天回避期：回避优先于创建人能看（T-0796）
  const 可看 = new Set(可看ids);
  const 全 = (await 看全部(() => prisma.project.findMany({
    where: { customerId, deletedAt: null, pooledAt: null },
    select: { id: true, name: true, phase: true, node: true, result: true, ownerId: true, creatorId: true, pooledAt: true },
    orderBy: { updatedAt: "desc" },
  }))).filter((p) => !可看.has(p.id));
  // 本人放回、还在 90 天里的项目不列（T-0804，E-978 第 5 条、E-857 二）；市场成员上面已经返回
  const 避 = await 回避期中的项目(me.id, 全, false), 行 = 全.filter((p) => !避.has(p.id));
  if (!行.length) return [];
  const 人们 = await 看全部(() => prisma.user.findMany({ where: { id: { in: [...new Set(行.map((p) => p.ownerId))] } }, select: { id: true, name: true } }));
  const 名 = new Map(人们.map((u) => [u.id, u.name]));
  return 行.map((p) => ({ id: p.id, 名: p.name, 负责人: 名.get(p.ownerId) ?? "—", 阶段: p.phase, 节点: 节点字(p) }));
}

/**
 * 客户详情的项目区（11-12 客户详情合并第 2 批）：
 *   - 页签 = 这位客户名下我能看的项目（列表已经过限定层、去掉了我回避的公海项目；这里再按 能看项目 挡一遍，同项目详情页）
 *   - 锁数 = 看不到的同事在推项目个数（只给个数，P-看-12）；客户负责人本人（选项.客户负责人）另得 同事项目行：一行一个项目（E-1016）
 *   - 当前 = 选中那个项目的详情数据，和项目详情页同一个取数（projects/[id]/load.ts），权限 props 一个算法
 *   - 不数锁：受限客户详情（restricted.ts，只负责项目的人）连同事在推项目的个数也不给，锁数恒 0
 *   - 不取留痕：客户详情右栏不摆「项目进程变更」卡（挪进「历史变更」弹窗，11-24），当前项目不取那 200 条节点记录（load.ts 读项目详情）
 *   - 不取回执：受限客户详情不出「项目已转走」回执（会带出别的项目名和现负责人名）
 *   - 页签 = 可看去掉读详情时读不了的那几个（过得了能看、读详情被拦的转向类，点了会跳回默认项目，不摆）；「历史变更」弹窗按可看算，极少数情况下比页签多几条（11-24 定，不改现有页签行为）
 */
export async function 读项目区(me: SessionUser, customerId: string, 列表: readonly 列表项目[], 要的: string | null, 选项?: { 不数锁?: boolean; 不取留痕?: boolean; 没收回问过?: Promise<问过收回 | undefined>; 不取回执?: boolean; /** T-0838：名下没有在推项目时，问一句能不能从沟通卡头「新建沟通」一键建培育；只有客户页传 */ 问新建沟通?: boolean; /** E-1016：我是这位客户的负责人（客户不在公海）= 看得到同事项目一行行的名单；只有页面传 */ 客户负责人?: boolean; 今?: Date }): Promise<项目区数据> {
  const 能看 = await 能看的项目(me, 列表.map((p) => p.id));
  const 可看 = 列表.filter((p) => 能看.has(p.id));

  // 先读要的那个；读不到（看不了、不是这位客户的、删了）就换默认的那个，再不行再往下找，不报「没有找到」
  const 顺序 = [
    ...(要的 && 可看.some((p) => p.id === 要的) ? [要的] : []),
    ...(() => { const d = 默认页签(可看); return d && d.id !== 要的 ? [d.id] : []; })(),
    ...可看.map((p) => p.id),
  ];
  // 锁数和下面读当前项目详情并行（审查 #4）；读详情里的负责人候选、组织、组织规则是请求内缓存，和客户页同一份
  const 同事行P = 选项?.客户负责人 && !选项?.不数锁 ? 客户负责人看的同事项目(customerId, 可看.map((p) => p.id), 选项.今) : Promise.resolve(null);
  同事行P.catch(() => undefined);
  const 锁数P = 选项?.不数锁 ? Promise.resolve(0) : 看不到的在推数(customerId, 可看.map((p) => p.id));
  锁数P.catch(() => undefined); // 下面读详情先抛错时别留一个没人接的 rejection；结果照样在后面 await
  // 我看得到的有在推的就不问（卡头照项目自己的「新建沟通」）；都结束了 / 一个没有才问，判断同记沟通框里「建一个培育项目」那一份
  const 新建沟通P = 选项?.问新建沟通 && 列表.every((p) => p.result || p.pooledAt) ? 能一键建培育(customerId) : Promise.resolve(null);
  新建沟通P.catch(() => undefined);
  let 当前: 项目区数据["当前"] = null;
  const 读不了 = new Set<string>();
  for (const id of [...new Set(顺序)]) {
    const r = await 读项目详情(me, id, { 不取留痕: 选项?.不取留痕, 没收回问过: 选项?.没收回问过 });
    if (r.种 === "有" && r.customerId === customerId) { 当前 = r.props; break; }
    if (r.种 !== "只给名") 读不了.add(id);
  }
  // 合同金额那一格旁写出别的币种（T-1058）：钱遮住的（金额遮 / 创建人只读，同 load.ts 那一格）不取、不下发
  if (当前?.p.成交钱 && !当前.p.钱不给) {
    const [{ 别币 }] = await 换合同合计([{ id: 当前.p.id, contractAmount: null, contractCurrency: null, currency: 当前.p.currency }]);
    if (别币?.length) 当前 = { ...当前, p: { ...当前.p, 成交钱: { ...当前.p.成交钱, 别币 } } };
  }
  const 页签们 = 可看.filter((p) => !读不了.has(p.id));
  let 锁数 = await 锁数P;
  // 只看进度的（我分出去的）：不当页签。「能看项目 过、读详情被转向」的已不在锁数里；能看项目 不过的（按部门认的市场成员）在锁数里，要扣掉，
  // 不然空状态同一句里又说「已分给销售」又说「看不到」。受限客户详情（不数锁）不查
  const 只看 = 选项?.不数锁 || 当前 ? [] : await 只看进度的项目们(me, customerId, 页签们.map((p) => p.id));
  // T-0893：在推的只有我分出去、只能看进度的，沟通卡要说由项目负责人记。当前页签自己在推的不查；停在已结束页签上的补查一次，另有自己真能看的在推项目不算
  const 在推们 = 列表.filter((p) => !p.result && !p.pooledAt), 当前id = 当前?.p.id;
  const 看进度 = !选项?.问新建沟通 || (当前id && 在推们.some((p) => p.id === 当前id)) ? [] : 当前id ? await 只看进度的项目们(me, customerId, [当前id]) : 只看;
  const 只看进度在推 = 看进度.some((p) => p.在推) && 在推们.every((p) => 看进度.some((x) => x.id === p.id));
  const 可看ids = new Set(可看.map((p) => p.id));
  const 在锁里 = 只看.filter((p) => !可看ids.has(p.id));
  if (在锁里.length) 锁数 = await 看不到的在推数(customerId, [...可看ids, ...在锁里.map((p) => p.id)]);
  const 按部门 = 只看.length > 0 && !(await 读市场身份(me.id)); // 没有市场角色、按部门认的市场成员：客户页没有「我分出去的」切换（身份读过一次已缓存）
  // 后售培育（P-界面-63）：页签上的节点字同列表，一次判完这位客户的几个页签（后售项目们；没有停在潜客培育的不查库）
  // 我写入的补画像、项目已转走 / 进公海：写入人进不了项目页，在客户详情项目区给一条只读回执（企业版；出错当没有）
  const [转走回执, 后售们] = await Promise.all([
    有规矩("项目") && !选项?.不取回执 ? 取转走回执(me, customerId, new Set(可看.map((p) => p.id))).catch(() => []) : Promise.resolve([]),
    后售项目们(页签们.map((p) => ({ ...p, customerId }))),
  ]);
  // 创建人只读（E-602）：页签空着才查，别的人只多一次判断都不进库；受限客户详情（不数锁）不给
  const 创建人看 = 选项?.不数锁 || 当前 || 页签们.length ? [] : await 创建人看的项目们(me, customerId, [...可看ids]);
  const [同事, 能新建] = await Promise.all([同事行P, 新建沟通P]);
  // 在推的全是我看不到的（上面锁着的、只看进度的已写了个数）：说清为什么没有「新建沟通」，不带项目名和负责人。只看进度的里已结束的不算在推；客户在公海的由 RecordView 换成先领取那句（T-0846）
  const 新建沟通 = 能新建 && !能新建.能 && !能新建.原因 && (锁数 > 0 || 只看.some((p) => p.在推)) ? { ...能新建, 原因: 沟通都不能记话 } : 能新建;
  return { customerId, ...(新建沟通 ? { 新建沟通 } : {}), ...(只看进度在推 ? { 只看进度在推 } : {}), ...(同事?.行们.length ? { 同事项目行: 同事.行们, 同事项目共: 同事.共 } : {}), ...(创建人看.length ? { 创建人看的项目: 创建人看 } : {}), 页签们: 页签们.map((p) => ({ id: p.id, name: p.name, 节点: 节点字(后售们.has(p.id) ? { ...p, node: 后售培育名 } : p), 阶段: p.phase, 结局: p.result })), 锁数, 当前, ...(只看.length ? { 只看进度数: 只看.length, ...(按部门 ? { 只看进度按部门: true } : {}), 只看进度去: `/customers?q=${encodeURIComponent(只看[0].name)}&hl=${encodeURIComponent(只看[0].id)}` } : {}), ...(转走回执.length ? { 转走回执 } : {}) };
}
