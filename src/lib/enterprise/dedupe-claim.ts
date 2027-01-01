/**
 * 市场成员经号码查重领公海客户（员工反馈 F-016，客户 11-19 口径）：
 *   「市场成员通过号码查重验证来咨询的项目/客户已在公海中，可以进行该公海项目/客户的领取，
 *    但领取时有以下两个必要限制：1.必须写沟通记录；2.只能自动分配」
 *
 * 只开这一个入口：新建线索 / 新建客户向导、首页查重框、首页 AI 建档卡片查重撞上「公海待捞」时。公海页的「领取」对市场成员照旧不开（P-公海-01）。
 * 两条路（查重领取口径.新建线索项目 切，集中在这一处）：
 *   - 新建线索项目（现行，用户 11-19：「客户来源以首次永不变更，项目来源以每次新建的为主……项目对接人以录入为主」）：
 *     客户整体出公海、名下公海里的旧项目照「领客户带走名下公海项目」一起走；另建一条线索项目（起点节点、渠道 = 这次选的、
 *     对接人 = 选的那位客户联系人、创建人 = 市场成员、分配方式 = 自动分配），沟通记在它上面，按市场分给销售进线索验证；
 *     不补潜客培育（新项目就是在推项目）。客户的渠道、联系人一律不改，不新建联系人。
 *     为什么不领旧项目：公海客户最近那条项目多半是历史沟通分析回填的或已结束，回填项目渠道统计不算，领旧项目这次咨询在渠道页上看不到
 *   - 只领旧项目（关掉开关退回这条）：名下在线索公海的项目取最近进公海的一条；没有就补潜客培育那一条；都没有取名下最近建的在推项目
 *   「多建一条线索」还等客户确认；不同意就把开关关掉，两条路的测试都在 tests/ent-dedupe-claim.test.ts
 * 动作本身在 customers/pool-actions.ts 查重领取（要和公海领取共用 公海客户出手 那一个事务）；这里放它要的几样：
 *   - 谁能走：市场成员（是市场成员of：渠道运营 / 市场管理、不兼销售、没设只看某人）
 *   - 原负责人回避（P-公海-04）：用户 11-19「仅对创建人豁免，对其他人有效」——客户创建人例外，别人照常回避
 *   - 挑谁：照新线索自动分配（assign-actions.ts 自动分给，市场成员发起那一支）：按客户区域 → 电话 → 本人事业部定内贸 / 外贸（P-转-26），
 *     候选 = 自动分配池（销售；内贸含销售管理；义乌档口整组不进，P-转-27），参与状态、配额、本月已分最少优先（P-转-29）
 *   - 沟通写进领到的那条项目（P-沟通-03），和领取同一个事务
 */
import { 别线公海只给名 } from "@/lib/biz-core/pool-line-view";
import { 市场不分线 } from "./pool-line-search";
import type { 缺手机号回 } from "@/lib/biz-core/wa-need-phone-text";
import { 还在冷却 } from "@/lib/biz-core/pool-cooldown";
import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 有规矩 } from "@/lib/house-rules";
import { 是市场成员of, type 组织 } from "@/lib/project-core/org-core";
import { 自动分配池, 读线部门, 读挑人底子, 补记销售管理起算, 本月分配行 } from "./assign-eta";
import { 挑并照记, 读照记, 写照记, type 照记表 } from "./assign-skip";
import { 待用补位行 } from "@/lib/biz-core/invalid-makeup";
import { 两条线 } from "@/lib/biz-core/assign-line";
import { 真两边 } from "@/lib/biz-core/owner-same-line-core";
import { 计不计数, 月份, type 线 } from "@/lib/biz-core/lead-assign";
import { 方向分配理由, type 分配方向 } from "@/lib/biz-core/customer-region";
import { 客户默认分配方向 } from "./assign-direction-db";
import { 本套名, 字典of } from "@/lib/project-core/nodes";
import { 新项目起点 } from "@/lib/biz-core/first-node-db";
import { 重复咨询来源 } from "@/lib/project-core/system-created";
import { 记沟通编号 } from "@/lib/project-core/followup-meta";
import { 记沟通标记 } from "@/lib/project-core/stage-gates";
import { 建时记进程 } from "@/lib/project-core/process-note";
import { 项目沟通闸 } from "@/lib/biz-core/follow-contact-gate";
import { 项目名上限, type 规整好的沟通 } from "@/lib/project-core/wizard";
import { 新项目默认值 } from "@/lib/project-core/proj-fields";
import { 项目变了 } from "@/lib/biz-core/assign-write";
import { 默认币种 } from "@/lib/currency";
import { 号键 } from "@/lib/phone";
import { 号键SQL } from "@/lib/biz-core/phone-dedupe";
import { getBusiness } from "@/lib/business";
import { 权限组织 } from "@/lib/biz-core/org";
import { 全公司查号, 首条撞的, 我回避的, type 验好的号 } from "./contact-dedupe";
import { 记重复标记 } from "@/lib/enterprise/meaningless-dup";
import { 能恢复, 占着待分配, type 谁 } from "@/lib/biz-core/permissions";
import { 待分配不能动 } from "@/lib/biz-core/await-assign";
import { 能往项目记沟通 } from "@/lib/biz-core/follow-needs-project";
import { 沟通不是组员话 } from "@/lib/project-core/follow-needs-project-text";
import { 公海别线的 } from "@/lib/biz-core/pool-line-guard";
import { 清历史隐藏标记 } from "@/lib/biz-core/history-hide";
import { 点评后有进展 } from "@/lib/biz-core/review-progress-notice";

type 库 = Prisma.TransactionClient | typeof prisma;

/**
 * 两条路的开关（见文件头）。新建线索项目 = true：另建一条线索项目挂这次的渠道、对接人、沟通（用户 11-19 口径）；
 * false：退回只领旧项目（领最近进公海的那条 / 补潜客培育）。「多建一条线索」待客户确认，不同意就改成 false。
 * 写成对象（不是 const 布尔）：测试两条路都要跑
 */
export const 查重领取口径 = { 新建线索项目: true };

/**
 * 查重撞公海按触发人的业务角色分两种卡（F-061 r2，Even 12-03，权限只认 bizRole）：
 *   销售 = 有销售 / 销售管理：弹卡问「是否领取该线索」，领了归自己（公海页「领取」同一条逻辑）；
 *   自动分配 = 市场成员（渠道运营 / 市场管理，不兼销售）、总管理（director；只设了系统管理员 admin 角色、没兼总管理的账号不放行，权限只认业务角色，E-843 收尾实测）：提示「按系统规则自动分配」，点了才分配；
 *   null = 没业务角色 / 只看某人 / 别的角色：不出卡，照「号码已在某人项目里」告知
 */
export type 查重撞公海卡 = "销售" | "自动分配";
export function 查重领取角色(org: 组织 | null, userId: string): 查重撞公海卡 | null {
  if (!org || !有规矩("查重合并") || org.只看某人?.has(userId)) return null;
  const 们 = org.成员.get(userId)?.角色们 ?? [];
  if (们.some((r) => r === "sales" || r === "sales_mgr")) return "销售";
  if (是市场成员of(org, userId) || 们.includes("director")) return "自动分配";
  return null;
}

/** 自动分配那种卡的人（市场成员、总管理）：服务端 查重领取 只给他们走；销售领自己的走 领取 */
export function 能查重领取(org: 组织 | null, userId: string): boolean {
  return 查重领取角色(org, userId) === "自动分配";
}

export const 不是市场成员查重领取话 = "查重撞公海按规则分配只给市场成员（渠道运营、市场管理）和总管理；你可以去公海页领取";
export const 没撞上公海话 = "这个号码现在没撞上公海里的客户（可能刚被别人领走），按最新的查重结果来";
export const 名没撞上公海话 = "这个客户名现在没撞上公海里的客户（可能刚被别人领走），按最新的查重结果来";

/** 事务里发现对不上（被人先领走、项目刚被动过）：抛出来整笔回滚，调用方接住说人话 */
export class 查重领取作废 extends Error {
  /** 缺号：因为没手机号拦下的，原样回给界面（带「去补」的标记） */
  constructor(话: string, readonly 缺号?: 缺手机号回) { super(话); }
}
/** 事务里复核：挑的人刚被别的分配分满了 / 不再是排第一的：整笔回滚，调用方换人重挑 */
export class 查重领取换人 extends Error {
  constructor(readonly 满: boolean) { super(满 ? "分满了" : "换人"); }
}

/**
 * 公海客户的原负责人 = 最近一次把它放进公海的人（P-公海-04、M-公海-03）：认 Customer.poolPrevOwnerId（E-417 包 2，放进公海时写的列，
 * 向导里「原负责人是我」和这里一个口径）。认不出（空列）= null。整个包 看全部：公海回避会把「我放进公海的客户」藏起来，读成 null 就等于放行原负责人领回
 */
export async function 公海客户的原负责人(db: 库, customerId: string): Promise<string | null> {
  return 看全部(async () => {
    const c = await db.customer.findUnique({ where: { id: customerId }, select: { poolPrevOwnerId: true, pool: { select: { at: true } } } });
    // E-978：进公海满 90 天的原负责人不再回避；不在公海（没有进公海时刻）照旧回列
    return c?.poolPrevOwnerId && (!c.pool || 还在冷却(c.pool.at, undefined, await 读冷却天数(db))) ? c.poolPrevOwnerId : null;
  });
}

/** 客户创建人（CustomerCreator）；没记 = null */
export async function 客户创建人(db: 库, customerId: string): Promise<string | null> {
  return (await 看全部(() => db.customerCreator.findUnique({ where: { customerId }, select: { userId: true } })))?.userId ?? null;
}

/**
 * 原负责人回避（P-公海-04）在查重领取里怎么算：用户 11-19「仅对创建人豁免，对其他人有效」。
 * 原负责人是客户创建人 = 不回避（他发起领取能领、自动分配也能挑到他）；别的原负责人照常回避
 */
export function 要回避(原负责人: string | null, 创建人: string | null): boolean {
  return !!原负责人 && 原负责人 !== 创建人;
}

/**
 * 发起领取的这位是不是「原负责人领不回」（P-公海-04）：和查重向导的「原负责人是我」同一个判断（contact-dedupe.ts 我回避的：
 * 客户列是我、换到占位账号的最近一条是我放的、公海回避名单里有它），再按用户 11-19「仅对创建人豁免」放过客户创建人。
 * 这样向导里「原负责人是我」和「市场可领」不会同时为真
 */
export async function 发起人领不回(db: 库, 挑: { id: string; salesOwnerId: string | null }, meId: string): Promise<boolean> {
  if (!(await 我回避的(db, 挑, meId))) return false;
  return (await 客户创建人(db, 挑.id)) !== meId;
}

async function 查重撞公海客户(meId: string, 号: 验好的号, 要: 查重撞公海卡): Promise<string | null> {
  if ((await getBusiness()).projectMode !== true) return null;
  if (查重领取角色(await 权限组织(), meId) !== 要) return null;
  const 挑 = await 首条撞的(prisma, await 全公司查号(prisma, 号.类型, 号.值, 号.键));
  if (!挑?.pool) return null;
  if (挑.poolInvalidAt) return null; // 标了无效的谁都领不了（X-137）：不摆领取，摆「已标无效」和恢复入口
  // 销售卡跟公海页「领取」同一口径：原负责人领不回，创建人也不放行（我回避的）。
  // 自动分配仍按用户 11-19「仅对创建人豁免」走 发起人领不回。
  // 别业务线的公海客户销售（兼着市场也一样）、条线总管理领不了：不摆领取，也不把客户 id 带给界面；只有自动分配卡对市场角色照旧
  if ((要 === "销售" || !(await 市场不分线(meId))) && (await 别线公海只给名(meId, [挑.id])).size) return null;
  if (要 === "销售") return (await 我回避的(prisma, 挑, meId)) ? null : 挑.id;
  return (await 发起人领不回(prisma, 挑, meId)) ? null : 挑.id;
}

/**
 * 查重撞上「公海待捞」时这位能不能就地走「自动分配」那张卡（市场成员、总管理；查号码的 市场可领、AI 建档卡片的 公海号）：同 查重领取 进门那几道——
 * 项目模式、角色、首条撞的还在客户公海、原负责人回避只豁免客户创建人。只给界面摆不摆键，领的时候 查重领取 再判一遍
 */
export async function 查重可领(meId: string, 号: 验好的号): Promise<boolean> {
  return !!(await 查重撞公海客户(meId, 号, "自动分配"));
}

/**
 * 同名客户撞上公海（T-0704、E-1513 第 4 条）：不能领公海的市场成员（渠运、市场管理）和总管理也走「按系统规则自动分配」那张卡，
 * 钥匙是客户名 / 公司名（E-850 第三条：市场成员录入、创建人是他本人）。只给界面摆不摆键，领的时候 pool-actions 查重领取 用 同名客户们 再复查一遍。
 * 条件同 查重撞公海客户：项目模式、自动分配卡的角色、客户还在公海且没标无效、原负责人回避只豁免创建人
 */
export async function 名查重可领(meId: string, 客户id: string): Promise<boolean> {
  if ((await getBusiness()).projectMode !== true) return false;
  if (查重领取角色(await 权限组织(), meId) !== "自动分配") return false;
  const 挑 = await 首条撞的(prisma, [客户id]);
  if (!挑?.pool || 挑.poolInvalidAt) return false;
  return !(await 发起人领不回(prisma, 挑, meId));
}

/** 销售、销售管理撞公海：回公海客户 id（卡上「领取该线索」调公海 领取 用），不能领回 null；服务端 领取 动手时再判一遍 */
export async function 查重可领销售(meId: string, 号: 验好的号): Promise<string | null> {
  return 查重撞公海客户(meId, 号, "销售");
}

/**
 * 查重撞上「已标无效」的客户时这位能不能就地恢复（X-137）：权限和公海页、详情页的「恢复有效」同一把——
 * 系统管理员、回收站副手（能恢复），设了业务线的副手只恢复本线的（公海别线的）；服务端 恢复有效客户 动手时再判一遍。
 * 回客户 id（只给服务端内部、界面只拿「能」）；不是无效客户、没权限、别线的回 null
 */
export async function 查重可恢复(me: 谁, 号: 验好的号): Promise<string | null> {
  if ((await getBusiness()).projectMode !== true) return null; // 恢复有效客户 只在项目模式里有，跟 查重可领 一样
  const org = await 权限组织();
  if (!能恢复(me, org)) return null;
  const 挑 = await 首条撞的(prisma, await 全公司查号(prisma, 号.类型, 号.值, 号.键));
  if (!挑?.pool || !挑.poolInvalidAt) return null;
  if ((await 公海别线的(prisma, me, org, { 客户: [挑.id] })).客户.length) return null;
  return 挑.id;
}

/** 名下在线索公海里的项目（回收站里的不算，显式 deletedAt: null：软删扩展平时已滤，包在 看已删 里时靠这句）：取最近进公海的一条（同一刻按建得晚的、id 大的）。多条时只认这一条挂沟通、记分配，别的照「领客户带走公海里的项目」一起归接手人 */
export async function 最近的公海项目(db: 库, customerId: string): Promise<{ id: string; name: string } | null> {
  return 看全部(() => db.project.findFirst({
    where: { customerId, pooledAt: { not: null }, deletedAt: null },
    orderBy: [{ pooledAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    select: { id: true, name: true },
  }));
}

/** 出公海以后挂沟通的退路：客户名下归接手人、在推（没结局、不在公海）的最近建的一条 */
export async function 最近的在推项目(tx: Prisma.TransactionClient, customerId: string, ownerId: string): Promise<string | null> {
  return (await tx.project.findFirst({ where: { customerId, ownerId, pooledAt: null, result: null, deletedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } }))?.id ?? null;
}

/** 接着存（客户已归我、不走领取事务）挂沟通前的核对，同平常记沟通（customers/[id]/actions.ts 挂项目）。传 null = 这次刚领的，不核 */
export async function 接着存核记(me: 谁 | null): Promise<(tx: Prisma.TransactionClient, projectId: string) => Promise<string | null>> {
  if (!me) return async () => null;
  const org = await 权限组织();
  return async (tx, projectId) => {
    const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { ownerId: true, pooledAt: true, awaitAssignAt: true } });
    return 能往项目记沟通(me, p, org, null) ? null : 占着待分配(me, p) ? 待分配不能动 : 沟通不是组员话;
  };
}

export type 查重领取候选 = {
  人们: string[];
  向: 分配方向;
  底: Awaited<ReturnType<typeof 读挑人底子>>;
  查满: boolean;
  月: string;
  /** 读挑人底子 的补位参数（判无效待补）：重读底子时照传；null = 这次不用待补 */
  补位: { 线: 线 | null } | null;
};

/**
 * 自动分配的候选（照 自动分给 市场成员按区域那一支）：方向按 客户区域 → 项目所在地 → 客户的号 → 发起人本人事业部，
 * 都判不出两条线都算；回避 = 不挑的人（原负责人回避，见 要回避）。
 * 用补位 = 这次算本月已分（新建线索项目、或没有公海项目可挂），判无效待补的人优先（invalid-makeup.ts）；只领旧的公海项目那条不算数、不用
 */
export async function 查重领取候选们(org: 组织, 发起人: string, customerId: string, projectId: string | null, 回避: readonly string[], 用补位 = false): Promise<查重领取候选> {
  const 向 = await 客户默认分配方向(org, customerId, 发起人, projectId);
  const 设 = await 读线部门();
  const 池 = 向.线 ? 自动分配池(org, null, 向.线, 设) : [...new Set(两条线.flatMap((l) => 自动分配池(org, null, l, 设)))];
  const 人们 = 池.filter((id) => !回避.includes(id) && !真两边(org, id)); // 两边都做的人只由人手动指（T-1755）
  await 补记销售管理起算(org, 人们);
  const 月 = 月份();
  const 补位 = 用补位 ? { 线: 向.线 } : null;
  const 底 = await 读挑人底子(人们, 月, 补位);
  return { 人们, 向, 底, 查满: 计不计数("营销", 底.企划算数), 月, 补位 };
}

/**
 * 挑接手人：本人停接的轮到了照记、给下一位（T-1814，同 assign-actions 自动分给）。
 * 给 tx = 事务里复核：本月分配、待补、照记都按这一刻重读。跳过 里除了不参与的，还有这次超了持有上限、满了的
 */
export async function 查重领取挑(
  候: 查重领取候选, 底: 查重领取候选["底"], 跳过: ReadonlySet<string>, 查满: boolean, tx?: Prisma.TransactionClient,
): Promise<{ 谁: string | null; 照记: 照记表 }> {
  const 管理员不参与 = new Set([...跳过].filter((id) => !底.停接.has(id)));
  let 排 = 底.排位();
  if (tx) {
    排 = 底.排位(undefined, await 本月分配行(候.人们, 候.月, tx), 底.用补位 ? await 待用补位行(候.人们, tx) : undefined, undefined, await 读照记(候.月, tx));
  }
  return 挑并照记(排, 管理员不参与, 底.停接, 查满, 底.不限额, Date.now());
}

/** 事务里再挑一遍，还是 谁 才往下写（回这次要写的照记）；不是就抛换人，整笔回滚重挑 */
export async function 查重领取复核(
  tx: Prisma.TransactionClient, 候: 查重领取候选, 底: 查重领取候选["底"], 跳过: ReadonlySet<string>, 查满: boolean, 谁: string,
): Promise<照记表> {
  const 再挑 = await 查重领取挑(候, 底, 跳过, 查满, tx);
  if (再挑.谁 !== 谁) throw new 查重领取换人(false);
  return 再挑.照记;
}
export { 写照记 as 查重领取写照记 };

export const 查重领取理由 = (c: 查重领取候选, 原因: string) => `${原因}；${方向分配理由(c.向)}`;

/**
 * 挑接手人 挑不到人时为什么（查重领取、出口 C 交销售同一句）：没人在这条线上 / 都暂停或禁止 / 都满额 / 都没填配额。
 * 底 = 这一刻的挑人底子（重挑后重读过的就传重读的）；只说原因，不带别人的数
 */
export function 候选挑不到为什么(c: Pick<查重领取候选, "人们" | "向">, 底: 查重领取候选["底"]): string {
  const 参与的 = 底.排位().filter((x) => !底.不参与.includes(x.userId));
  return !c.人们.length ? `${c.向.线 ?? "两条线"}上没有能接的销售（或业务线对不上）`
    : !参与的.length ? "能接的销售都暂停或禁止了自动分配"
    : !底.不限额 && 参与的.some((x) => x.配额 !== null) ? "能接的销售本月都已满额"
    : "能接的销售都没填配额，不参与自动分配";
}

/**
 * 挑不到人时那一句（照 P-转-38 定时分配分不出去的说法：说清原因，不领、不动）
 */
export function 挑不到话(为什么: string): string {
  return `没有自动分出去：${为什么}。这次没领，客户还在公海，沟通也没记；请找销售管理处理`;
}

/**
 * 在领到的项目上记那条沟通（事务里，查重领取用）：记的人 = 市场成员，挂这条项目当时的节点；下一步是负责人的格，不写（同组员记，11-19）。
 * 不过 记项目沟通 那道「谁能记」：这一笔就是 F-016 开的例外，事务里刚把项目给了接手人。
 * 挂到原有项目、认不出联系人（项目没有主联系人、客户也不是只有一位，T-0727「闸不挡主动作」）：领取照成，那句话记成这个项目的进程，
 * 回空串（没有沟通可挂附件、不动最近跟进时间）。
 * 建项目带出（必传，不给默认值：新调用方得自己说清）：项目是同一个事务里刚建的（查重领取建线索项目）传 true——M-公海-54 建项目 + 首条沟通合计 1 次，
 * 沟通日期补录早了也照样回满额度（FollowUpProject.withProjectCreate，tri-state-quota.ts 额度沟通日of）；挂的是原有项目传 false
 */
export async function 查重领取记沟通(tx: Prisma.TransactionClient, 记的人: string, projectId: string, 好: 规整好的沟通, now: Date, 建项目带出: boolean, /** 认好的联系人；不给按项目上的 */ 联系人?: string | null): Promise<string> {
  return 看全部(async () => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, customerId: true, contactId: true, node: true, phase: true, pooledAt: true, result: true } });
    if (!p || p.pooledAt || p.result) throw new 查重领取作废("要挂沟通的项目刚被人动过（结束了或回了公海），这次没领");
    let contactId = 联系人 ?? p.contactId;
    if (!建项目带出) { // 有编号也过闸：项目上设的那位可能已经删掉了（T-1583）
      const 判 = await 项目沟通闸(tx, p, 好.type, contactId);
      if (!判.ok) {
        await 建时记进程(tx, { projectId: p.id, node: p.node, ownerId: 记的人, content: 好.content, occurredAt: 好.occurredAt });
        await 清历史隐藏标记(tx, p.customerId);
        return "";
      }
      contactId = 判.contactId;
    }
    const 跟进 = await tx.followUp.create({
      data: { type: 好.type, method: 好.method, initiator: 好.initiator, content: 好.content, occurredAt: 好.occurredAt, title: "", status: "已完成", customerId: p.customerId, contactId, ownerId: 记的人 },
    });
    // 二期（P-沟通-16 ③）：E-564 定 5 个入口都标，重复标记和「未计入」标签都走正常判定
    await 记重复标记(tx, 跟进.id);
    await tx.followUpProject.create({ data: { followUpId: 跟进.id, projectId: p.id, node: 本套名(p.node, 字典of(有规矩("查重合并"))), withProjectCreate: 建项目带出 } });
    await 记沟通编号(tx, 跟进.id, p.id, 好.nextStepAt ?? null, now);
    if (!建项目带出) await 点评后有进展(tx, { projectId: p.id, 谁: 记的人, 事件: { 种: "跟进" }, 现在: now }); // F-072：挂到原有项目才算进展
    await 记沟通标记(tx, 跟进.id, p.id, p.phase, false);
    const c = await tx.customer.findUnique({ where: { id: p.customerId }, select: { lastFollowAt: true } });
    if (!c?.lastFollowAt || c.lastFollowAt < 好.occurredAt) await tx.customer.update({ where: { id: p.customerId }, data: { lastFollowAt: 好.occurredAt } });
    await 清历史隐藏标记(tx, p.customerId);
    return 跟进.id;
  });
}

/**
 * 号码撞上的那位联系人（新建线索项目的对接人默认是他）：联系人自己的电话 / 邮箱 / 微信对得上的，或号码子表里挂在联系人身上的；
 * 撞的不是联系人身上的号（客户档案的邮箱 / 微信、没挂联系人的号码行）= 主要联系人；都没有 = null。回收站里的联系人不算。
 * 客户电话格不再比（E-260 客户没有电话，号在主联系人身上，按上面联系人那几路就认得到）
 */
export async function 撞上的联系人(db: 库, customerId: string, 号: 验好的号, 只认号?: boolean /* 对不上号不退到主要联系人 */): Promise<string | null> {
  return 看全部(async () => {
    const kind = 号.类型 === "手机号" ? "phone" : 号.类型 === "邮箱" ? "email" : 号.类型 === "微信" ? "wechat" : 号.类型 === "旺旺ID" ? "wangwang" : null;
    if (kind && 号.键) {
      const m = await db.contactMethod.findFirst({ where: { customerId, kind, numberKey: 号.键, contactId: { not: null }, contact: { deletedAt: null } }, select: { contactId: true }, orderBy: { createdAt: "asc" } });
      if (m?.contactId) return m.contactId;
    }
    if (号.类型 === "手机号") {
      const 键 = 号键(号.值);
      const 键们 = /^\d{11}$/.test(键) ? [键, `86${键}`] : [键];
      const r = await db.$queryRawUnsafe<{ id: string }[]>(
        `SELECT "id" FROM "Contact" WHERE "customerId" = ? AND "deletedAt" IS NULL AND ${号键SQL('"phone"')} IN (${键们.map(() => "?").join(", ")}) ORDER BY "isPrimary" DESC, "createdAt" ASC LIMIT 1`, customerId, ...键们);
      if (r[0]) return r[0].id;
    } else if (号.类型 === "邮箱" || 号.类型 === "微信") {
      const 列 = 号.类型 === "邮箱" ? "email" : "wechat";
      const r = await db.$queryRawUnsafe<{ id: string }[]>(
        `SELECT "id" FROM "Contact" WHERE "customerId" = ? AND "deletedAt" IS NULL AND lower(trim("${列}")) = ? ORDER BY "isPrimary" DESC, "createdAt" ASC LIMIT 1`, customerId, 号.键);
      if (r[0]) return r[0].id;
    }
    return 只认号 ? null : (await db.contact.findFirst({ where: { customerId, deletedAt: null }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true } }))?.id ?? null;
  });
}

/** 领取框里录的对接人：原id = 选的客户名下已有的那位（号码撞上的那位先带出来，可换）；原id 空 = 「新的人」，名字必填、职务可空 */
export type 录的对接人 = { 原id?: string | null; 名字?: string | null; 职务?: string | null };
export const 对接人名上限 = 100;
/** 认好的：挂客户名下已有的那位（不改他的信息）；或在客户下新建一位（不设主联系人） */
export type 认好的对接人 = { 挂: string } | { 建: { name: string; position: string | null } };

/**
 * 认对接人（用户 11-19「客户联系人不变，项目对接人以录入为主」；导入的规矩「认人锁手机号」）：
 *   - 选的是客户名下已有的联系人（带原id）：直接挂他——不拿名字重新认人、不强制有名字（号码撞上的那位没名字照样挂）、他原有的信息一律不改
 *   - 选「新的人」：名字必填，在这位客户下新建一位联系人（不设主联系人），只挂到这条新项目上
 * 带出来的那位要还在这位客户名下（回收站的不算）；事务里 落对接人 再核一遍。客户的主联系人不换
 */
export async function 认对接人(db: 库, customerId: string, 录: unknown): Promise<认好的对接人 | { error: string }> {
  const r = (录 && typeof 录 === "object" ? 录 : {}) as Partial<录的对接人>;
  const 原id = typeof r.原id === "string" && r.原id ? r.原id : null;
  if (原id) {
    const 在 = await 看全部(() => db.contact.findFirst({ where: { id: 原id, customerId, deletedAt: null }, select: { id: true } }));
    return 在 ? { 挂: 在.id } : { error: "选的对接人已经不在这位客户名下了，关掉重新打开" };
  }
  const 名字 = typeof r.名字 === "string" ? r.名字.trim() : "";
  if (!名字) return { error: "请填写这次的对接人：选客户原有的联系人，或填新的人的名字" };
  if (名字.length > 对接人名上限) return { error: `对接人名字最多 ${对接人名上限} 个字` };
  const 职务 = typeof r.职务 === "string" && r.职务.trim() ? r.职务.trim().slice(0, 对接人名上限) : null;
  return { 建: { name: 名字, position: 职务 } };
}

/**
 * 事务里落对接人：挂的先在事务里再核一遍还在这位客户名下（事务外认完到这一刻被删 / 被移走：抛 查重领取作废 整笔回滚）；
 * 建的在客户下新建（同受限详情新增联系人：不设主联系人、挂客户行、记谁建的）
 */
export async function 落对接人(tx: Prisma.TransactionClient, customerId: string, 认: 认好的对接人, 建的人: string): Promise<string> {
  if ("挂" in 认) {
    // 看全部：出口 C 挂的是同事客户名下的联系人，发起人的限定读看不到（3703 实操：报「刚被删了」）
    const 在 = await 看全部(() => tx.contact.findFirst({ where: { id: 认.挂, customerId, deletedAt: null }, select: { id: true } }));
    if (!在) throw new 查重领取作废("选的对接人刚被删了或不在这位客户名下了，这次没领；关掉重新打开");
    return 在.id;
  }
  const c = await tx.contact.create({ data: { ...认.建, isPrimary: false, customerId, createdById: 建的人 }, select: { id: true } });
  await tx.contactCustomer.create({ data: { contactId: c.id, customerId } });
  return c.id;
}

/**
 * 新建线索项目那条路（查重领取口径.新建线索项目）：事务里给这位刚出公海的客户另建一条线索项目，直接建在接手人名下。
 * 起点节点（同新建线索，第一个节点）、项目来源 = 这次选的渠道（客户来源不动，P-删-03 项目来源各记各的）、对接人 = 选的客户联系人（不新建、不改联系人）、
 * 创建人 = 市场成员、分配方式 = 自动分配；业务线 = 这次的分配方向，判不出按接手人的线、再没有内贸（同 补潜客培育，X-86 A1）。记第一行节点变更。
 * 项目来源标记（Project.source）= 老客户重复咨询（重复咨询第一步：撞上公海客户另建的这条同样打标，客户 11-22）。
 * 「市场分给销售进线索验证」由调用方接着推（同新线索自动分配）。
 * 出口 C（repeat-inquiry.ts）也用它建：接手人 = 客户负责人（交销售那条路 = 系统挑中的销售，同一个事务里直接建在他名下，不经过市场成员名下）、分配方式 = 指定分配 / 自动分配、
 * 线 = 调用方算好传进来；项目名由调用方给：查重领取 = 客户全称（市场成员领了能看这位客户）；出口 C = 「重复咨询-客户编号[-序号]」（同事的客户，名称不露给市场成员）。
 * 只读来源字段（迁移 163，客户 E-218）：repeatOfCustomerId = 这位客户（两条路都写，留来源标记）；repeatSeq = 他的第几次重复咨询（重复咨询下一序号），
 * 序号只给出口 C 记（项目名按序号起 = 传函数的那条路）：查重领取（项目名 = 客户全称）写空、不占号，客户先被查重领取过、出口 C 第一次照样是「重复咨询-NO.x」不带序。
 * 建时写、之后没有入口改
 */
export async function 查重领取建线索项目(
  tx: Prisma.TransactionClient,
  a: { customerId: string; 项目名: string | ((序: number) => string); 接手人: string; 创建人: string; 渠道: string | null; 对接人: string | null; 线: "内贸" | "外贸" | null; 分配方式: string },
): Promise<string> {
  const 接手人线 = a.线 ?? (await tx.entMember.findUnique({ where: { userId: a.接手人 }, select: { line: true } }))?.line ?? null;
  // 只有出口 C（项目名按序号起）取号；查重领取 repeatSeq 写空（唯一索引里空值互不相撞，同一位客户领几次都不撞）
  let 序: number | null = null;
  let 名: string;
  if (typeof a.项目名 === "function") { 序 = await 重复咨询下一序号(tx, a.customerId); 名 = a.项目名(序); } else 名 = a.项目名;
  // 1212A-70d：重复咨询（出口 C、补建）不算新建别线客户 / 项目，不按创建人的线拦，照常走（客户的负责人本来就在那条线）
  const 落 = await 新项目起点(a.分配方式, { db: tx });
  const p = await tx.project.create({
    data: {
      name: 名.trim().slice(0, 项目名上限) || "新线索", customerId: a.customerId, contactId: a.对接人,
      ownerId: a.接手人, creatorId: a.创建人, amount: 0, currency: 默认币种, bizLine: 接手人线 === "外贸" ? "外贸" : "内贸",
      phase: 落.phase, node: 落.node,
      ...新项目默认值(true, { 分配方式: a.分配方式, 项目来源: a.渠道 }),
      source: 重复咨询来源, repeatOfCustomerId: a.customerId, repeatSeq: 序,
    },
  });
  await tx.projectNodeLog.create({ data: { projectId: p.id, userId: a.创建人, toPhase: 落.phase, toNode: 落.node } });
  await 项目变了(tx, [a.customerId]); // 1213A-B4：客户分配方式跟项目走
  return p.id;
}

/**
 * 这位客户下一次重复咨询是第几次（迁移 163，客户 E-218）：已有的带这位原始客户的线索里非空 repeatSeq 最大的 + 1，第一次 = 1。
 * 只出口 C 取号；查重领取建的 repeatSeq 是空（_max 不算空值），不占号。
 * 读字段、不解析项目名（负责人改了名照样对）；回收站里的、已结束的都算进去（看已删 + 看全部：同事名下的、删了的都要数到），保证不重号。
 * 同一位客户下 (repeatOfCustomerId, repeatSeq) 有唯一索引兜底：两边同时交撞了号，后到的那笔抛唯一约束整笔回滚，调用方重来一次（出口C建线索）。
 * 已知边界：回收站 30 天到期真删掉的那条不在库里了，它要是最大的那个号，下一次会再用一次这个号（那条线索已经不存在）
 */
export async function 重复咨询下一序号(tx: Prisma.TransactionClient, customerId: string): Promise<number> {
  const r = await 看全部(() => 看已删(() => tx.project.aggregate({ where: { repeatOfCustomerId: customerId }, _max: { repeatSeq: true } })));
  return (r._max.repeatSeq ?? 0) + 1;
}

/** 查重领取刚新建的线索项目算「刚领取」的窗口：领取后卡片又被确认一次（F-061）的几分钟内 */
const 刚领取窗 = 30 * 60 * 1000;

/**
 * 这位客户上有没有「我刚查重领取新建」的线索项目（创建人 = 我、来源 = 重复咨询、repeatSeq 空 = 查重领取建的，出口 C 有序号不算、30 分钟内）。
 * 有 = 这次撞号撞的是我自己刚领的，不是别人的重复：不发组员邀请、不记撞号留痕、不通知、不给原负责人加「疑似重复」待办（F-061）。
 */
export async function 我刚领取新建(我id: string, 客户id: string): Promise<boolean> {
  const p = await 看全部(() =>
    prisma.project.findFirst({
      where: { customerId: 客户id, creatorId: 我id, source: 重复咨询来源, repeatSeq: null, createdAt: { gte: new Date(Date.now() - 刚领取窗) }, deletedAt: null },
      select: { id: true },
    }),
  );
  return !!p;
}
