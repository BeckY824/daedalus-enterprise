import type { Prisma } from "@/generated/prisma";
import { 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { prisma } from "@/lib/prisma";
import { getBusiness } from "@/lib/business";
import { 钉住老签约 } from "@/lib/contract-owner";
import { 转项目, 别线判, 留别线项目条件 } from "@/lib/carry-over-db";
import { 离职交接痕 } from "@/lib/project/carry-tasks";
import { 看全部 } from "@/lib/team-scope";
import { 无负责人占位邮箱, 是历史创建人账号, 非历史创建人账号 } from "@/lib/pool";
import { 停用分拣, 停用的同事 } from "@/lib/offboard-db";
import { 持有上限起点, 整批核上限, 整批超上限 } from "@/lib/project/db";
import { 查完再写 } from "@/lib/check-then-write";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 公海客户原负责人是 } from "@/lib/owner-log-db";
import { 离职转给接手人, 离职带走一批客户 } from "@/lib/offboard-move";
import { 规则开着 } from "@/lib/enterprise/rules";
import { 分片, 分段查 } from "@/lib/sql-chunk";
import { 建留下判 } from "@/lib/project/carry-stay";
import { 撞了, type 待确认行 } from "@/lib/enterprise/handover-clash";
import { 待确认, 了结, 读ids, 离职范围of, 是分线行, 分线记, 离职盖住的客户, 离职盖住的项目, 离职段 } from "@/lib/enterprise/handover-db";
import type { 同事待分配条 } from "@/lib/enterprise/notice-sources";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";

export { 离职段 };
import { 分线分拣, type 离职确认, type 离职确认跨线 } from "@/lib/enterprise/handover-split";
export { 发起分线交给, type 分线结果, type 离职确认, type 离职确认跨线 } from "@/lib/enterprise/handover-split";
import { 离职前了结旧转让, 旧转让作废通知, 作废前接手人, 加交接提示, 不能处理离职, type 了结掉的 } from "@/lib/enterprise/offboard-void";
import { 权限组织 } from "@/lib/enterprise/org";
import { 交接分出后只能销售, 名下有已分出的 } from "@/lib/enterprise/owner-sales-only";
import { 交接跨线问题, 批两线问题 } from "@/lib/enterprise/owner-same-line";
import { 留别线话 } from "@/lib/enterprise/owner-same-line-core";
import { 能改后台设置, 只读角色, 公海分不给话, 是总管理, 是销售角色, 没设业务角色, type 谁 } from "@/lib/enterprise/permissions";
import { 待交接理由 } from "@/lib/enterprise/tri-state-quota";
import { 差天, 工作日数, 交接挂起超了 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 级别星 } from "@/lib/enterprise/level-stars";
import { 回收暂停问题 } from "@/lib/enterprise/recycle-cap";
import { 客户冷却问题, 项目冷却问题, 名下冷却问题, 客户冷却表, 读冷却设置 } from "@/lib/enterprise/return-cooldown-db";
import { 平均分配带冷却 } from "@/lib/enterprise/handover-average";
import { 人工原因of } from "@/lib/enterprise/leave-manual-assign";
import { 发起核线确认, 确认时核线确认, 确认过的项目, type 单条对象 } from "@/lib/enterprise/handover-line-confirm";
import { 写确认线, 线已变, type 线确认 } from "@/lib/enterprise/cross-line-confirm";
import { 筛中, type 交接筛选 } from "@/lib/enterprise/handover-filter";
import { 筛了 as 筛选了, 线合, 客户交接行, 交接两线问题, type 线筛选 } from "@/lib/enterprise/handover-line-filter";
import { 沉默天数, 读交接最近有效沟通 } from "@/lib/enterprise/handover-silence";
import { 汇总待交接, type 待交接口径 } from "@/lib/enterprise/handover-count";
import { 项目不在公海 } from "@/lib/project/pool-cond";

/**
 * 离职交接看板（11-03 B7-2）：办离职时名下客户、项目原地不动（负责人仍是他，C4-4），
 * 之后由他的直属上级（手填的 managerId）或系统管理员在「项目 → 离职交接」里一条条、或一键全部交给接手人。
 *
 * - 直属上级读 EntMember.managerId：组织表（读组织）只有在职的人，离职的人在里面找不到上级
 * - 接手人候选同公海分配（公海分不给话）：在职、有业务角色、不是只读；（P-转-08 当时不限业务线；1212A-70 起同一条业务线，服务端 交接跨线问题 会拦，改接手人下拉也只列同线的人）
 * - 11-13 起（客户原话「离职交接也必须接手人点确认才生效」「避免悄悄转过去没人知道」，不做开关）：交一位客户、交一个项目、全部交给
 *   都只记一行待确认交接（EntHandover kind=离职，way = 客户 / 项目 / 全部，发起交一位客户 等），数据留在他名下，接手人在客户页
 *   「等你确认的交接」里确认了才转（确认离职交接）；接手人可拒收，发起人和总管理可撤回、可改接手人（customers/handover-actions.ts）。
 *   同一位客户、同一个项目不能同时交两笔（撞了）。离职交接不作废：挂满 7 天在看板上标「已等 N 天」
 * - 确认时照原来当场交的老规矩：客户（单条或一批）走 离职带走一批客户（和逐位 带走一位 同样的事、批量写；没做完的活跟着走、项目跟着客户、记历史负责人 kind=deactivate）；
 *   项目走 转项目（记转让痕、卡点认领跟着）；全部 = 原来办离职时的「全部转交」（停用分拣 + 离职转给接手人），
 *   线索、渠道（连他当负责人的主渠道，迁移 118）也一起给；被别的路径动过的（进了公海、换了人、结束了）跳过
 * - 没开项目模式：只列客户，不动项目（单条不带项目，一键时项目那份清空）
 * - 交过去的客户备注末尾留一行「日期 离职交接：原负责人 → 接手人（操作人）」（客户 11-13，留交接备注）：确认当天、操作人是发起人；只交项目的不写
 * - 查的、改的都包 看全部：按组织看客户开着时，上级的范围里不一定有离职下属的客户
 */

/**
 * 待交接日 / 挂起天数（三态 T12，客户 11-12 第二轮答复列为上线前置）：三态夜扫给这位客户标「待交接」的那天（上海日）、到今天挂了几个自然日；
 * 没标过（三态关着、或已在离职交接待确认里）不带。原负责人 = 这一组的人，原直属上级 = 这一组的 上级
 */
export type 交接客户 = {
  id: string; name: string; 项目数: number; 待交接日?: string; 挂起天数?: number;
  /** 客户级别（客户页显示的那个，S / A / B / C；没填 = 没有这个字段），E-805 加在交接页项目列左边 */
  级别?: string;
  /** 客户地址的国家 / 省 / 市 / 区（没填没有这个字段），E-805 第二阶段交接页筛选用 */
  国家?: string; 省?: string; 市?: string; 区?: string;
  /** 挂了几个工作日（tri-state.ts 工作日数：挂起日不早于 Setting 起日的扣法定节假日，更早的只数周一到周五）；超期 = 超过 15 个工作日或 30 个自然日（先到者，交接挂起超了，M-公海-49 / 50） */
  挂起工作日?: number; 超期?: boolean;
  /**
   * 离职交接还在等接手人确认（M-公海-49 挂起；三态界面 B 组，用户 11-12 定并进待交接表）：从发起那天算的挂起天数、工作日、超没超期，等谁确认。
   * 哪些客户算：发起时清点了客户的按清点的，没清点的按「还在他名下」（同 tri-state-db.ts 离职交接中的）
   */
  交接中?: 等确认;
  /** 距最近一条有效沟通几天（北京自然日；E-945 二，口径见 handover-silence.ts）；没有有效沟通 = 没有这个字段，页面显示「—」 */
  沉默天数?: number;
  /** 停用时作废掉的转让原来选的接手人 id：这一行默认带出（T-1220） */
  原接手?: string; 原定?: string;
};
/**
 * 一笔还在等接手人确认的离职交接（看板上这一行 / 这张卡显示「等 X 确认」，不能再交）：
 * 挂起天数从发起那天算；满 7 天看板上标「已等 N 天」提醒发起人（离职交接不作废）；我能撤回 = 我是发起人或总管理（同 了结）
 */
export type 等确认 = {
  id: string; 起日: string; 接手人: string | null; 接手人id: string; 挂起天数: number; 挂起工作日: number; 超期: boolean; 我能撤回: boolean;
  /** T-1734：分线交给的那一笔是哪条线 */
  线?: "内贸" | "外贸";
};
/** 项目去：项目页会跳去的最终地址（交接页服务端按 lib/project/customer-detail-direct.ts 算好，跳转优化 PR-A）；没给 = /projects/<id> */
export type 交接项目 = { id: string; name: string; 客户: string; 交接中?: 等确认; 项目去?: string; 沉默天数?: number };
export type 离职待交接 = {
  id: string;
  name: string;
  /** 他的直属上级（手填的）叫什么；没填 = null */
  上级: string | null; 拒收过?: string[];
  /** 有一笔「全部交给」（或办离职时发起的老行）在等接手人确认：整张卡都不让再交，等确认或撤回 */
  交接中: boolean;
  /** 那笔「全部」的明细（交接中 = true 时有） */
  整包?: 等确认;
  /** 单条交客户 / 交项目还在等确认的笔数：有的时候「全部交给」先不让点 */
  单条等确认: number;
  /** T-1734：分线交给里还在等确认的那几笔（也算在 单条等确认 里）；没有 = 缺省 */
  分线等?: 等确认[];
  客户: 交接客户[];
  /** 他负责、不跟着他名下客户走的项目（项目模式才有） */
  项目: 交接项目[];
  /** 一键全部交给时才一起走的：线索、渠道、他当负责人的主渠道（迁移 118）、挂在别人客户上的待办 */
  其余: { 线索: number; 渠道: number; 主渠道: number; 待办: number };
};

/** 我能不能处理这位离职成员：系统管理员都能；别人只能处理手填直属上级是自己的。只读管理员一律不能 */
export async function 能交接(me: 谁, fromId: string): Promise<boolean> {
  const org = await 权限组织();
  if (!org || 不能处理离职(me, org)) return false;
  if (typeof fromId !== "string" || !fromId) return false;
  const u = await prisma.user.findUnique({ where: { id: fromId }, select: { active: true, email: true } });
  if (!u || u.active || u.email === 无负责人占位邮箱 || 是历史创建人账号(u.email)) return false;
  if (能改后台设置(me, org)) return true;
  const m = await prisma.entMember.findUnique({ where: { userId: fromId }, select: { managerId: true } });
  return !!m?.managerId && m.managerId === me.id;
}

/** 我能处理的离职成员 id：系统管理员 = 全部离职的；上级 = 手填直属上级是我的。顺手带回读到的组织（看板判「我能撤回」用，不再读一遍） */
async function 我管的离职of(me: 谁): Promise<{ ids: string[]; org: Awaited<ReturnType<typeof 权限组织>> }> {
  const org = await 权限组织();
  return { ids: await 我管的离职于(me, org), org };
}
const 我管的离职 = async (me: 谁) => (await 我管的离职of(me)).ids;

async function 我管的离职于(me: 谁, org: Awaited<ReturnType<typeof 权限组织>>): Promise<string[]> {
  if (!org || 不能处理离职(me, org)) return [];
  const 全部 = 能改后台设置(me, org);
  // 下属里停用了的：组织里记着（离职上级 = 停用的人手填的直属上级），不再另查一遍 EntMember（11-12 客户页页头摆入口，省查询）
  const 下属 = 全部 ? null : org.离职上级
    ? [...org.离职上级].filter(([, 上]) => 上 === me.id).map(([id]) => id)
    : (await prisma.entMember.findMany({ where: { managerId: me.id }, select: { userId: true } })).map((m) => m.userId);
  if (下属 && !下属.length) return [];
  const 们 = await prisma.user.findMany({
    where: { active: false, email: { not: 无负责人占位邮箱 }, ...非历史创建人账号, ...(下属 ? { id: { in: 下属 } } : {}) },
    select: { id: true },
  });
  return 们.map((u) => u.id);
}

const 项目模式 = async () => (await getBusiness()).projectMode === true;

/** 一句里最多点名这么多位离职成员（每位要拼一段「负责人是他、客户不归他」的条件；再多就分几句） */
const 一批人 = 200;
/** 数客户上的项目时，客户不超过这么多位就按 id 点名 */
const 一批客户 = 400;
const 分批 = <T,>(们: readonly T[]): T[][] => Array.from({ length: Math.ceil(们.length / 一批人) }, (_, i) => 们.slice(i * 一批人, (i + 1) * 一批人));
/** 「负责人是他、挂的客户不归他」：每位离职成员一段，拼成一句（原来是每位各查一遍） */
const 挂在别人客户上 = (ids: readonly string[]) => ids.map((id) => ({ ownerId: id, customer: { salesOwnerId: { not: id } } }));
const 按人分 = <T,>(们: readonly T[], 谁: (x: T) => string | null): Map<string, T[]> => {
  const 出 = new Map<string, T[]>();
  for (const x of 们) {
    const k = 谁(x);
    if (k === null) continue;
    const 有 = 出.get(k);
    if (有) 有.push(x);
    else 出.set(k, [x]);
  }
  return 出;
};

/**
 * 看板的数据：只列名下还有东西（客户、项目、线索、渠道、待办）的人。
 * 所有离职成员一起查、内存里按人分（代码体检 5.2 N+1 第 3 条）：查库次数不随人数涨（过 一批人 位才多一轮），每位的数和原来逐位查的一样
 */
export async function 读离职交接(me: 谁, 现在: Date = new Date(), 收离职线?: Map<string, string | null>): Promise<离职待交接[]> {
  const { ids, org } = await 我管的离职of(me);
  if (!ids.length) return [];
  const 带项目 = await 项目模式();
  return 看全部(async () => {
    const 人们 = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    const 成员行 = await prisma.entMember.findMany({ where: { userId: { in: ids } }, select: { userId: true, managerId: true, line: true } });
    const 上级of = new Map(成员行.map((m) => [m.userId, m.managerId]));
    for (const m of 成员行) 收离职线?.set(m.userId, m.line);
    // 还在等接手人确认的离职交接：先读出来，接手人的名字和上级的名字一句取（不另查）；同一位有几笔的，几笔清点的客户合起来算（同 tri-state-db.ts 离职交接中的）
    const 交接们: { id: string; fromUserId: string; toUserId: string; byUserId: string; createdAt: Date; customerIds: string; projectIds: string; way: string | null; counts: string | null }[] = [];
    for (const 批 of 分批(ids)) {
      交接们.push(...(await prisma.entHandover.findMany({
        where: { kind: "离职", fromUserId: { in: 批 }, status: 待确认 },
        select: { id: true, fromUserId: true, toUserId: true, byUserId: true, createdAt: true, customerIds: true, projectIds: true, way: true, counts: true },
        orderBy: { createdAt: "asc" },
      })));
    }
    // 撤回别人发起的：总管理（同 了结 / 能撤回别人的交接），组织上面已经读过
    const 管 = !!org && 是总管理(me, org);
    const 交接of = new Map<string, (typeof 交接们)[number][]>();
    for (const h of 交接们) 交接of.set(h.fromUserId, [...(交接of.get(h.fromUserId) ?? []), h]);
    const 上级ids = [...new Set([...上级of.values(), ...交接们.map((h) => h.toUserId)].filter((x): x is string => !!x))];
    const 上级名 = new Map((await prisma.user.findMany({ where: { id: { in: 上级ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    // 同 停用分拣：客户上已停用同事进行中的项目随客户交（P-转-18），项目数算上
    const 停用 = new Set(带项目 ? await 停用的同事(prisma, []) : []);
    // M-公海-03 起进公海负责人清空：最近一次进公海时负责人是他的，客户不在他名下了，上面的活还是谁领谁带（同 停用分拣）
    const 放走的of = new Map<string, Set<string>>();
    for (const [客户id, 人] of await 公海客户原负责人是(prisma, ids)) {
      const 有 = 放走的of.get(人);
      if (有) 有.add(客户id);
      else 放走的of.set(人, new Set([客户id]));
    }
    const 没放走 = (x: { ownerId: string; customerId: string }) => !放走的of.get(x.ownerId)?.has(x.customerId);
    const 客户们of = new Map<string, { id: string; name: string; shortName: string | null; customerNo: number | null; salesOwnerId: string; addrCountry: string | null; addrProvince: string | null; addrCity: string | null; addrDistrict: string | null; extra: { level: string | null } | null }[]>();
    const 客户上的项目of = new Map<string, { ownerId: string; awaitAssignAt: Date | null; result: string | null }[]>();
    const 项目们of = new Map<string, { id: string; name: string; ownerId: string; customerId: string; customer: { id: string; name: string; shortName: string | null; customerNo: number | null; pool: { customerId: string } | null } }[]>();
    const 数 = { 线索: new Map<string, number>(), 渠道: new Map<string, number>(), 主渠道: new Map<string, number>(), 待办: new Map<string, number>() };
    for (const 批 of 分批(ids)) {
      const 人 = { in: 批 };
      // 同 停用分拣：在公海里的不算他的（谁领谁接）
      const 他的客户 = { salesOwnerId: 人, pool: { is: null } };
      const [客户们, 项目们, 线索, 渠道, 主渠道, 待办们] = await Promise.all([
        prisma.customer.findMany({ where: 他的客户, select: { ...显名列, salesOwnerId: true, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, extra: { select: { level: true } } }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
        带项目
          ? prisma.project.findMany({
              where: { ownerId: 人, ...项目不在公海, result: null, OR: 挂在别人客户上(批) },
              select: { id: true, name: true, ownerId: true, customerId: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } },
              orderBy: { name: "asc" },
            })
          : [],
        prisma.lead.groupBy({ by: ["ownerId"], where: { ownerId: 人 }, _count: { _all: true } }),
        prisma.channel.groupBy({ by: ["channelOwnerId"], where: { channelOwnerId: 人 }, _count: { _all: true } }),
        prisma.entChannelMain.groupBy({ by: ["ownerId"], where: { ownerId: 人 }, _count: { _all: true } }),
        // 同 停用分拣：他名下客户上的待办跟着客户走（在公海里的谁领谁带），这里数挂在别人客户上的
        prisma.task.findMany({ where: { ownerId: 人, done: false, OR: 挂在别人客户上(批) }, select: { ownerId: true, customerId: true } }),
      ]);
      // 每位客户的项目数：取这些客户上没进公海的项目，下面按「他自己的、待分配的、别的停用同事进行中的」数。
      // 客户不多就点名（走客户 id 的索引），多了按「他的客户」框，不拼过长的名单
      const 客户上的项目 = 带项目 && 客户们.length
        ? await prisma.project.findMany({
            where: { ...项目不在公海, ...(客户们.length <= 一批客户 ? { customerId: { in: 客户们.map((c) => c.id) } } : { customer: 他的客户 }) },
            select: { customerId: true, ownerId: true, awaitAssignAt: true, result: true },
          })
        : [];
      for (const [k, v] of 按人分(客户们, (c) => c.salesOwnerId)) 客户们of.set(k, v);
      for (const [k, v] of 按人分(客户上的项目, (p) => p.customerId)) 客户上的项目of.set(k, v);
      for (const [k, v] of 按人分(项目们.filter(没放走), (p) => p.ownerId)) 项目们of.set(k, v);
      for (const g of 线索) if (g.ownerId) 数.线索.set(g.ownerId, g._count._all);
      for (const g of 渠道) if (g.channelOwnerId) 数.渠道.set(g.channelOwnerId, g._count._all);
      for (const g of 主渠道) if (g.ownerId) 数.主渠道.set(g.ownerId, g._count._all);
      for (const [k, v] of 按人分(待办们.filter(没放走), (t) => t.ownerId)) 数.待办.set(k, v.length);
    }
    // 三态 T12 标的待交接：每位客户最早那次（这位离职成员名下的）
    const 今天 = beijingDay(new Date());
    await 刷新公司自定日();
    const 标日 = new Map<string, string>();
    for (const 批 of 分批(ids)) {
      for (const x of await prisma.entCustomerStateLog.findMany({ where: { reason: 待交接理由, fromOwnerId: { in: 批 } }, select: { customerId: true, fromOwnerId: true, at: true }, orderBy: { at: "asc" } })) {
        const k = `${x.fromOwnerId}|${x.customerId}`;
        if (!标日.has(k)) 标日.set(k, beijingDay(x.at));
      }
    }
    // E-945 二：每位客户、每个项目最近一条有效沟通（一次读完，按人分卡时只取）
    const 沟通们 = await 读交接最近有效沟通([...客户们of.values()].flat().map((c) => c.id), [...项目们of.values()].flat().map((x) => x.id), 现在);
    const 天 = (m: Map<string, number>, id: string) => { const d = 沉默天数(m.get(id), 现在); return d === null ? {} : { 沉默天数: d }; };
    const 原接手 = await 作废前接手人(ids);
    const 结果: 离职待交接[] = [];
    for (const u of 人们) {
      const 客户们 = 客户们of.get(u.id) ?? [];
      const 项目们 = 项目们of.get(u.id) ?? [];
      const [线索, 渠道, 主渠道, 待办] = [数.线索.get(u.id) ?? 0, 数.渠道.get(u.id) ?? 0, 数.主渠道.get(u.id) ?? 0, 数.待办.get(u.id) ?? 0];
      if (!客户们.length && !项目们.length && !线索 && !渠道 && !主渠道 && !待办) continue;
      // 他自己的、待分配的、别的已停用同事进行中的
      const 算项目 = (p: { ownerId: string; awaitAssignAt: Date | null; result: string | null }) =>
        p.ownerId === u.id || p.awaitAssignAt !== null || (停用.has(p.ownerId) && p.result === null);
      // 离职交接等确认：单条交客户的算列的那几位、单条交项目的算列的项目，全部的（老行没清点的）算他名下的都在等（handover-db.ts 离职盖住的客户）；
      // 几笔的合起来，一位客户落在几笔里按最早发起那笔算挂起
      const 这几笔 = (交接of.get(u.id) ?? []).map((h) => {
        const 起日 = beijingDay(h.createdAt);
        const 挂: 等确认 = {
          id: h.id, 起日, 接手人: 上级名.get(h.toUserId) ?? null, 接手人id: h.toUserId,
          挂起天数: 差天(起日, 今天), 挂起工作日: 工作日数(起日, 今天), 超期: 交接挂起超了(起日, 今天), 我能撤回: 管 || h.byUserId === me.id,
          ...(是分线行(h.way) ? { 线: 分线记(h.counts).线 } : {}),
        };
        // T-1734：分线行只盖自己清单里的那些，不算整包
        return { 整包: !是分线行(h.way) && 离职范围of(h.way) === "全部", 客户: 离职盖住的客户(h), 项目: 离职盖住的项目(h), 挂 };
      });
      const 挂of = (cid: string) => 这几笔.find((x) => !x.客户 || x.客户.has(cid))?.挂;
      const 项目挂of = (pid: string) => 这几笔.find((x) => !x.项目 || x.项目.has(pid))?.挂;
      const 整包 = 这几笔.find((x) => x.整包)?.挂;
      const 分线等 = 这几笔.filter((x) => x.挂.线).map((x) => x.挂);
      结果.push({
        ...(分线等.length ? { 分线等 } : {}),
        id: u.id,
        name: u.name,
        上级: 上级of.get(u.id) ? 上级名.get(上级of.get(u.id)!) ?? null : null,
        交接中: !!整包,
        ...(整包 ? { 整包 } : {}),
        单条等确认: 这几笔.filter((x) => !x.整包).length,
        客户: 客户们.map((c) => {
          const 标 = 标日.get(`${u.id}|${c.id}`);
          const 原 = 原接手.get(`${u.id}|${c.id}`);
          return { id: c.id, name: 客户显名(c), ...(原 ? { 原接手: 原 } : {}), ...(级别星(c.extra?.level) ? { 级别: 级别星(c.extra?.level) } : {}), ...(c.addrCountry?.trim() ? { 国家: c.addrCountry.trim() } : {}), ...(c.addrProvince?.trim() ? { 省: c.addrProvince.trim() } : {}), ...(c.addrCity?.trim() ? { 市: c.addrCity.trim() } : {}), ...(c.addrDistrict?.trim() ? { 区: c.addrDistrict.trim() } : {}), 项目数: (客户上的项目of.get(c.id) ?? []).filter(算项目).length, ...(挂of(c.id) ? { 交接中: 挂of(c.id)! } : {}), ...天(沟通们.客户, c.id), ...(标 ? { 待交接日: 标, 挂起天数: 差天(标, 今天), 挂起工作日: 工作日数(标, 今天), 超期: 交接挂起超了(标, 今天) } : {}) };
        }),
        项目: 项目们.map((p) => ({ id: p.id, name: 公海名打码(p.name, !!p.customer.pool), 客户: 公海名打码(客户显名(p.customer), !!p.customer.pool), ...(项目挂of(p.id) ? { 交接中: 项目挂of(p.id)! } : {}), ...天(沟通们.项目, p.id) })),
        其余: { 线索, 渠道, 主渠道, 待办 },
      });
    }
    return 加交接提示(结果);
  });
}

/**
 * 页头入口 / 横幅上的数：我能处理的离职成员里，待交接客户几位（N）、涉及几位同事（M，口径见 handover-count.ts，和离职交接页同一份），
 * 另带「名下还有东西（客户、项目、线索、渠道）的人数」只用来判入口摆不摆（原来的口径，谁看得见不变）。
 * 客户页每次加载都调：每样东西一句 groupBy（代码体检 5.2 N+1 第 1 条），客户那句改成带计数，查库次数不随人数涨、不比原来多
 */
export async function 待交接概况(me: 谁): Promise<待交接口径 & { 有东西的人: number }> {
  const ids = await 我管的离职(me);
  if (!ids.length) return { 客户数: 0, 人数: 0, 有东西的人: 0 };
  const 带项目 = await 项目模式();
  return 看全部(async () => {
    const 有 = new Set<string>();
    const 每人客户 = new Map<string, number>();
    for (const 批 of 分批(ids)) {
      const 人 = { in: 批 };
      const [客户, 项目, 线索, 渠道, 主渠道] = await Promise.all([
        prisma.customer.groupBy({ by: ["salesOwnerId"], where: { salesOwnerId: 人, pool: { is: null } }, _count: { _all: true } }),
        带项目 ? prisma.project.groupBy({ by: ["ownerId"], where: { ownerId: 人, ...项目不在公海, result: null, OR: 挂在别人客户上(批) } }) : [],
        prisma.lead.groupBy({ by: ["ownerId"], where: { ownerId: 人 } }),
        prisma.channel.groupBy({ by: ["channelOwnerId"], where: { channelOwnerId: 人 } }),
        prisma.entChannelMain.groupBy({ by: ["ownerId"], where: { ownerId: 人 } }),
      ]);
      for (const g of 客户) { 有.add(g.salesOwnerId); 每人客户.set(g.salesOwnerId, g._count._all); }
      for (const g of 项目) 有.add(g.ownerId);
      for (const g of 线索) if (g.ownerId) 有.add(g.ownerId);
      for (const g of 渠道) if (g.channelOwnerId) 有.add(g.channelOwnerId);
      for (const g of 主渠道) if (g.ownerId) 有.add(g.ownerId);
    }
    return { ...汇总待交接(每人客户.values()), 有东西的人: 有.size };
  });
}

/** 名下还有东西的离职成员几位（原来的「待交接人数」，入口摆不摆看它；角标的数不是它，是 待交接概况 的客户数） */
export async function 待交接人数(me: 谁): Promise<number> {
  return (await 待交接概况(me)).有东西的人;
}

/**
 * 页头「离职交接」入口：null = 不摆；数字 = 摆，>0 时角标放待交接客户数 N（不再是人数）。
 * 有待交接的就摆；没有待交接、但我是谁的手填直属上级（在这一页给下属办离职）也摆，数是 0
 * 摆不摆、给谁摆都和原来一样（名下只有线索 / 渠道的人也算有待交接：摆，角标按客户数可能是 0）。
 */
export async function 离职交接概况(me: 谁): Promise<{ 入口: number | null; 概况: 待交接口径 | null }> {
  const org = await 权限组织();
  if (!org || 只读角色(me, org)) return { 入口: null, 概况: null };
  const g = await 待交接概况(me);
  const 概况 = { 客户数: g.客户数, 人数: g.人数 };
  if (g.有东西的人 > 0) return { 入口: g.客户数, 概况 };
  if (能改后台设置(me, org)) return { 入口: null, 概况 };
  // 有在职的直属下属：组织里只收在职的人、managerId 是手填的直属上级，和原来查 EntMember + 数在职同一个口径，不再另查
  const 有下属 = [...org.成员.values()].some((m) => m.managerId === me.id && m.userId !== me.id);
  return { 入口: 有下属 ? 0 : null, 概况 };
}

export async function 离职交接入口(me: 谁): Promise<number | null> {
  return (await 离职交接概况(me)).入口;
}

/**
 * 发起时这次要交的对象（E-926：接手人对这些对象在冷却中就挡）：单个客户 / 单个项目 / 名下全部（带 筛 = 只交筛中的客户，只核这几位）。
 * 平均移交不在发起前整批挡：逐位客户跳过冷却中的接手人（发起平均交给），分完再按每人实际拿到的那批核
 */
export type 交接对象 = { 客户?: string; 项目?: string; 全部?: true; 筛?: 线筛选 | null; /** 平均移交：接手人只在这里按身份、冷却之外的闸挡，跨线按实际分到的那批在发起事务里判（1212A-70f），不按名下全部预判 */ 平均?: true };

/** 交之前的共同检查：能处理这个人、接手人能接。不行返回那句话。和已有待确认交接撞没撞在发起的事务里查（发起交接）。带 对象 = 同时挡冷却中的接手人（事务外读，和回收次数上限并排） */
export async function 交接挡(me: 谁, fromId: string, toId: string, 对象?: 交接对象, 现在: Date = new Date(), 选项?: { 人工放行?: boolean; 确认?: readonly 线确认[] }): Promise<string | null> {
  if (!(await 能交接(me, fromId))) return "FORBIDDEN";
  if (typeof toId !== "string" || !toId || toId === fromId) return "先选接手人";
  const org = await 权限组织();
  const 范围 = 对象?.客户 ? { 客户: [对象.客户] } : 对象?.项目 ? { 项目: [对象.项目] } : { 名下全部: fromId };
  // 人工放行（T-0384，leave-manual-assign.ts）：只放「管理员暂停」这一道，本人关了接收仍拦；身份、冷却、跨线、只能销售照判
  const 接收问题 = 选项?.人工放行 ? await (await import("./receive-self")).本人不接收问题(toId, undefined, "管理员交接") : await 回收暂停问题(toId, undefined, "管理员交接");
  return 公海分不给话(me, org, toId) ?? 接收问题 ?? (await 交接分出后只能销售(toId, 范围)) ?? (await 交接跨线问题待(me.id, toId, fromId, 对象, org, 选项?.确认)) ?? (await 发起冷却问题(me, fromId, toId, 对象, 现在));
}

/**
 * 1212A-70d：跨线只按这次实际交的那批判（原来筛选交也按离职者名下全部判，两条线客户都有的人用不了）。
 * 筛选交 = 筛中的那几位客户；整包全部 = 名下全部；批里两条线都有 = 说清各几位、请按业务线分两次交
 */
async function 交接跨线问题待(我: string, toId: string, fromId: string, 对象: 交接对象 | undefined, org: Awaited<ReturnType<typeof 权限组织>>, 确认?: readonly 线确认[]): Promise<string | null> {
  if (对象?.平均) return null; // 平均移交：发起事务里按每人实际分到的那批判
  if (对象?.客户 || 对象?.项目) {
    const 单条: 单条对象 = 对象.客户 ? { 客户: 对象.客户 } : { 项目: 对象.项目! };
    const 核 = await 看全部(() => 发起核线确认(prisma, org, 我, fromId, toId, 单条, 确认));
    return 核 ? 核.拒 : 交接跨线问题(toId, 对象.客户 ? { 客户: [对象.客户] } : { 项目: [对象.项目!] }, prisma, org);
  }
  if (对象?.全部 && 筛选了(对象.筛)) {
    const ids = await 筛后名下客户ids(fromId, 对象.筛, org);
    return (await 批两线问题(ids, prisma, org)) ?? (await 交接跨线问题(toId, { 客户: ids }, prisma, org));
  }
  // 整包全部：只判客户；在推的别线项目留在原负责人名下（和单条交客户、平均一致，说明 N 个，不整批拒，1212A-70i）
  return (await 批两线问题(await 名下客户ids(fromId), prisma, org)) ?? (await 交接跨线问题(toId, { 名下客户: fromId }, prisma, org));
}

async function 发起冷却问题(me: 谁, fromId: string, toId: string, 对象: 交接对象 | undefined, 现在: Date): Promise<string | null> {
  if (!对象) return null;
  if (对象.客户) return 客户冷却问题([对象.客户], toId, me.id, 现在);
  if (对象.项目) return 项目冷却问题([对象.项目], toId, me.id, 现在);
  if (对象.全部 && 筛选了(对象.筛)) return 名下冷却问题(fromId, toId, me.id, 现在, true, await 筛后名下客户ids(fromId, 对象.筛));
  if (对象.全部) return 名下冷却问题(fromId, toId, me.id, 现在);
  return null;
}

/** 带筛选的「全部交给」实际会交的客户（和 发起平均交给 同一份：名下、不在公海、按条件筛中；不扣在等确认的，那种发起时另有话说） */
async function 筛后名下客户ids(fromId: string, 筛?: 线筛选 | null, org?: Awaited<ReturnType<typeof 权限组织>>): Promise<string[]> {
  const o = org === undefined ? await 权限组织() : org;
  const 行们 = await prisma.customer.findMany({ where: { salesOwnerId: fromId, pool: { is: null } }, select: { id: true, bizLine: true, salesOwnerId: true, ownerLogs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } }, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, extra: { select: { level: true } } } });
  const 离职线 = await 离职人线of(fromId);
  return 行们.filter((c) => 筛中({ 国家: c.addrCountry, 省: c.addrProvince, 市: c.addrCity, 区: c.addrDistrict, 级别: c.extra?.level }, 筛) && 线合(客户交接行(c), 筛, o, 离职线)).map((c) => c.id);
}

/** 离职的人自己的业务线：停用的人不在 权限组织 的成员里，单查成员表 */
const 离职人线of = async (userId: string) => (await prisma.entMember.findUnique({ where: { userId }, select: { line: true } }))?.line;

async function 名下客户ids(fromId: string): Promise<string[]> {
  return (await prisma.customer.findMany({ where: { salesOwnerId: fromId, pool: { is: null } }, select: { id: true } })).map((c) => c.id);
}

/**
 * 平均移交的接手人范围（E-805，Even 原话「平均移交的成员数由操作人下属具备承接资格的成员人数来决定」）：
 * 离职者的直属上级（手填 managerId）名下、在职、能当负责人（有业务角色、不是只读、不是只看某人）的人，不含离职者本人和上级自己。
 * 上级自己办 = 他的下属；系统管理员代办 = 离职者原直属上级的下属（没填上级 = 空，要交只能用「全部交给」）。别的操作人拿不到（空）。
 * 页面列名单（默认全勾、可去人）和服务端核 toIds 都用这一份，前端只能在这个范围里减人。名字按 name、id 排，两边顺序一致
 */
export async function 平均接手人们(me: 谁, 离职们: readonly string[], 现在: Date = new Date()): Promise<Map<string, { id: string; name: string }[]>> {
  const 出 = new Map<string, { id: string; name: string }[]>(离职们.map((id) => [id, []]));
  const org = await 权限组织();
  if (!org || 不能处理离职(me, org) || !离职们.length) return 出;
  const 管 = 能改后台设置(me, org);
  const 上级of = new Map<string, string | null>();
  for (const 段 of 分片(离职们)) for (const m of await prisma.entMember.findMany({ where: { userId: { in: 段 } }, select: { userId: true, managerId: true } })) 上级of.set(m.userId, m.managerId);
  const 回收停 = await (await import("./receive-pause")).管理员暂停们(); // 1215A-06b：回收满 + 手动暂停 / 禁止都不进名单
  const 范围 = new Map<string, string[]>();
  for (const from of 离职们) {
    const 上 = 上级of.get(from);
    if (!上 || (!管 && 上 !== me.id)) continue;
    // 名单层只排除「对这批客户全部都在冷却」的人（他一位也接不了）；只对其中几位在冷却的人留在名单里，发起时逐位客户跳过他（发起平均交给）
    const 客户ids = await 名下客户ids(from);
    const 有分出 = await 名下有已分出的(from); // T-0226：名下有已分出的，接手人只能是销售
    const 冷表 = await 客户冷却表(客户ids, 现在, prisma, undefined, true); // 离职交接都是上级办，经上级
    const 全冷 = (人: string) => 客户ids.length > 0 && 客户ids.every((id) => 冷表.get(id)?.has(人));
    const 先选 = [...org.成员.values()].filter((m) => m.managerId === 上 && m.userId !== 上 && m.userId !== from && (!有分出 || 是销售角色(org, m.userId)) && !回收停.has(m.userId) && !全冷(m.userId) && 公海分不给话(me, org, m.userId) === null).map((m) => m.userId);
    // 1212A-70d：线不在名单层判（名单不知道这次筛了哪几位）：页面按参与的客户判线、两条线就说清分两次交；服务端 发起平均交给 按实际分到的那批判
    范围.set(from, 先选);
  }
  const 全 = [...new Set([...范围.values()].flat())];
  const 名 = new Map<string, string>();
  for (const 段 of 分片(全)) for (const u of await prisma.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true, name: true } })) 名.set(u.id, u.name);
  for (const [from, ids] of 范围) {
    出.set(from, ids.filter((id) => 名.has(id)).map((id) => ({ id, name: 名.get(id)! })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1)));
  }
  return 出;
}

/**
 * 平均移交预览用（E-926）：离职成员 id → 他名下客户 id → 此刻还在冷却的接手人们（只含有人冷却的客户）。
 * 和 发起平均交给 同一份算法（客户冷却表，离职交接都是上级办，经上级），页面预览拿它喂 平均分配带冷却，分得和服务端一致
 */
export async function 平均冷却们(离职们: readonly string[], 现在: Date = new Date()): Promise<Map<string, Record<string, string[]>>> {
  const 出 = new Map<string, Record<string, string[]>>();
  for (const from of 离职们) {
    const 表: Record<string, string[]> = {};
    for (const [id, 人们] of await 客户冷却表(await 名下客户ids(from), 现在, prisma, undefined, true)) 表[id] = [...人们];
    出.set(from, 表);
  }
  return 出;
}

/** 离职交接转完留在客户备注里的那一行（客户 11-13：别「悄悄转过去没人知道」）。日期是上海日 */
export function 交接备注行(日: string, 原负责人: string, 接手人: string, 操作人: string, 人工原因?: string): string {
  return `${日} 离职交接：原负责人 ${原负责人} → 接手人 ${接手人}（操作人 ${操作人}${人工原因 ? `；系统管理员人工指定，原因：${人工原因}` : ""}）`;
}

/** 备注末尾追加一行：原有内容不动，只把末尾空白规整掉再换行接上；同一行已经有了 = null（不用写） */
export function 追加备注行(原: string | null, 行: string): string | null {
  const 留 = (原 ?? "").trimEnd();
  if (留.split("\n").some((l) => l.trim() === 行)) return null;
  return 留 ? `${留}\n${行}` : 行;
}

/**
 * 交过去的客户每位备注末尾留一行「日期 离职交接：原负责人 → 接手人（操作人）」，和换负责人同一个事务。
 * 11-13 起在接手人确认那一刻写：日期是确认当天，操作人是发起的那位。只改 remark：不碰最近跟进；updatedAt 跟着换负责人那一下本来就会刷
 */
export async function 留交接备注(tx: Prisma.TransactionClient, 客户: readonly string[], fromId: string, toId: string, 操作人: string, 人工原因?: string): Promise<void> {
  if (!客户.length) return;
  const 名of = new Map((await tx.user.findMany({ where: { id: { in: [...new Set([fromId, toId, 操作人])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const 行 = 交接备注行(beijingDay(new Date()), 名of.get(fromId) ?? fromId, 名of.get(toId) ?? toId, 名of.get(操作人) ?? 操作人, 人工原因);
  // 一笔几百上千位：按 500 一段查（SQLite 参数上限 999）
  for (const 段 of 分片([...客户])) {
    for (const c of await tx.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, remark: true } })) {
      const 新 = 追加备注行(c.remark, 行);
      if (新 !== null) await tx.customer.update({ where: { id: c.id }, data: { remark: 新 } });
    }
  }
}

/* ───────────── 发起：只记一行待确认（客户 11-13「离职交接也必须接手人点确认才生效」，不做开关） ───────────── */

export type 发起结果 = { ok: true; 交接: string; 客户: string[]; 项目: string[]; 段: string; /** 别线项目不随客户交、留在原负责人名下的个数（1212A-70f）；没有 = 缺省 */ 留别线?: number } | { ok: false; error: string };

export { 留别线话 };

/**
 * 1212A-70f：这批客户名下、和接手人不同线、会留在原负责人名下的项目个数（和确认时 离职带走一批客户 的留别线同一把尺：别线判 + 原负责人自己的、没结局的，1212A-70i 四处统一）。
 * 接手人没设线 = 0。发起前提示、发起回执、确认回执都用它 / 同一句 留别线话
 */
export async function 留别线数(客户ids: readonly string[], fromId: string, toId: string, db: Pick<Prisma.TransactionClient, "entMember" | "project"> = prisma, 不算: readonly string[] = []): Promise<number> {
  if (!客户ids.length || !(await 项目模式())) return 0;
  const 判 = await 别线判(db, toId);
  if (!判) return 0;
  let 数 = 0;
  for (const 段 of 分片([...new Set(客户ids)], 400)) 数 += await db.project.count({ where: { AND: [{ customerId: { in: 段 } }, 判, 留别线项目条件([fromId]), ...(不算.length ? [{ id: { notIn: [...不算] } }] : [])] } });
  return 数;
}

/**
 * 整包「全部交给」会留下几个别线项目（1212A-70i）：他名下（含挂在别人客户上的）、没结局的、不在公海的别线项目，和确认时 留下别线项目 同一个条件。
 * 接手人没设线 / 没开项目模式 = 0
 */
export async function 全部留别线数(fromId: string, toId: string, db: Pick<Prisma.TransactionClient, "entMember" | "project"> = prisma): Promise<number> {
  if (!(await 项目模式())) return 0;
  const 判 = await 别线判(db, toId);
  if (!判) return 0;
  return db.project.count({ where: { AND: [判, 留别线项目条件([fromId])] } });
}

/**
 * 整包「全部交给」确认那一刻：分拣出来的项目里，和接手人不同线的在推项目不交，留在原负责人名下（和单条交客户、平均一致，1212A-70i；原来是整批拒）；
 * 挂着它们的待办、跟进计划也留下（照 project/carry-stay.ts）。会改 分.项目 / 分.待办 / 分.计划（调用方接着交剩下的）。返回留下的、原负责人自己的个数
 */
async function 留下别线项目(tx: Prisma.TransactionClient, 分: Awaited<ReturnType<typeof 停用分拣>>, fromId: string, toId: string): Promise<number> {
  if (!分.项目.length) return 0;
  const 判 = await 别线判(tx, toId);
  if (!判) return 0;
  const 留 = new Map<string, string>();
  for (const 段 of 分片(分.项目)) for (const p of await tx.project.findMany({ where: { AND: [{ id: { in: 段 } }, 判] }, select: { id: true, ownerId: true } })) 留.set(p.id, p.ownerId);
  if (!留.size) return 0;
  分.项目 = 分.项目.filter((id) => !留.has(id));
  const 留ids = new Set(留.keys());
  const 任务 = await 分段查(分.待办, (段) => tx.task.findMany({ where: { id: { in: 段 } }, select: { id: true, title: true, customerId: true } }));
  const 计划 = await 分段查(分.计划, (段) => tx.followPlan.findMany({ where: { id: { in: 段 } }, select: { id: true, subject: true, customerId: true, projectId: true, afterSaleProjectId: true } }));
  const 客户们 = [...new Set([...任务, ...计划].map((x) => x.customerId).filter((x): x is string => !!x))];
  const 留判 = await 建留下判(tx, 客户们, 留ids);
  if (留判) {
    const 留任务 = new Set(任务.filter((t) => t.customerId && 留判.待办({ customerId: t.customerId, title: t.title })).map((t) => t.id));
    const 留计划 = new Set(计划.filter((p) => p.customerId && 留判.计划({ customerId: p.customerId, subject: p.subject, projectId: p.projectId, afterSaleProjectId: p.afterSaleProjectId })).map((p) => p.id));
    分.待办 = 分.待办.filter((id) => !留任务.has(id));
    分.计划 = 分.计划.filter((id) => !留计划.has(id));
  }
  return [...留.values()].filter((o) => o === fromId).length;
}

/** 发起前的后果提示（界面在确认框里调）：这次交接会留下几个别线项目、那句话；没有 = null。对象同 交接挡 */
export async function 离职交接留别线数(fromId: string, toId: string, 对象?: 交接对象): Promise<{ 数: number; 话: string } | null> {
  if (对象?.项目) return null;
  // 整包全部（没筛）：项目也跟着交，数法按名下全部在推的别线项目（和确认时一致）；筛选 / 单条按筛出的客户
  const 整包 = !对象?.客户 && !!对象?.全部 && !筛选了(对象.筛);
  const 客户 = 对象?.客户 ? [对象.客户] : 对象?.全部 && 筛选了(对象.筛) ? await 筛后名下客户ids(fromId, 对象.筛) : await 名下客户ids(fromId);
  const 数 = 整包 ? await 全部留别线数(fromId, toId) : await 留别线数(客户, fromId, toId);
  return 数 ? { 数, 话: 留别线话(数) } : null;
}

/** 交一位客户（发起）：负责人还是他、不在公海才能发起；客户先不换负责人，等接手人确认 */
export async function 发起交一位客户(me: 谁, fromId: string, customerId: string, toId: string, reason?: string, 确认?: readonly 线确认[]): Promise<发起结果> {
  const r = await 发起交一位客户写(me, fromId, customerId, toId, reason, 确认);
  if (!r.ok) return r;
  const 留 = await 留别线数(r.客户, fromId, toId, prisma, 确认过的项目(确认));
  return 留 ? { ...r, 留别线: 留 } : r;
}

async function 发起交一位客户写(me: 谁, fromId: string, customerId: string, toId: string, reason?: string, 确认?: readonly 线确认[]): Promise<发起结果> {
  let 旧: 了结掉的[] = [];
  const org = await 权限组织(); // 事务外读
  const 结 = await 看全部(() => 查完再写(async (tx) => {
    const c = await tx.customer.findFirst({ where: { id: customerId, salesOwnerId: fromId, pool: { is: null } }, select: { id: true } });
    if (!c) return { ok: false as const, error: "这位客户已不在 TA 名下，刷新看看" };
    const 话 = await 撞了(tx, fromId, { 范围: "客户", id: customerId });
    if (话) return { ok: false as const, error: 话 };
    const 核 = await 发起核线确认(tx, org, me.id, fromId, toId, { 客户: customerId }, 确认);
    if (核?.拒 != null) return { ok: false as const, error: 核.拒 };
    const 个数 = { 客户: 1 };
    旧 = await 离职前了结旧转让(tx, [customerId], me.id);
    const h = await tx.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: fromId, toUserId: toId, byUserId: me.id, ...(reason ? { reason } : {}), customerIds: JSON.stringify([customerId]), counts: JSON.stringify(个数), ...(核?.确认.length ? { lineConfirm: JSON.stringify(核.确认) } : {}) } });
    return { ok: true as const, 交接: h.id, 客户: [customerId], 项目: [], 段: 离职段(个数) };
  }));
  if (结.ok) await 旧转让作废通知(旧, fromId, me.id);
  return 结;
}

/** 交一个项目（发起，项目模式才有）：还是他负责、没进公海、没结局才能发起 */
export async function 发起交一个项目(me: 谁, fromId: string, projectId: string, toId: string, reason?: string, 确认?: readonly 线确认[]): Promise<发起结果> {
  if (!(await 项目模式())) return { ok: false, error: "这个项目已不在 TA 名下，刷新看看" };
  const org = await 权限组织(); // 事务外读
  return 看全部(() => 查完再写(async (tx) => {
    const p = await tx.project.findFirst({ where: { id: projectId, ownerId: fromId, ...项目不在公海, result: null }, select: { id: true } });
    if (!p) return { ok: false as const, error: "这个项目已不在 TA 名下，刷新看看" };
    const 话 = await 撞了(tx, fromId, { 范围: "项目", id: projectId });
    if (话) return { ok: false as const, error: 话 };
    const 核 = await 发起核线确认(tx, org, me.id, fromId, toId, { 项目: projectId }, 确认);
    if (核?.拒 != null) return { ok: false as const, error: 核.拒 };
    const 个数 = { 项目: 1 };
    const h = await tx.entHandover.create({ data: { kind: "离职", way: "项目", fromUserId: fromId, toUserId: toId, byUserId: me.id, ...(reason ? { reason } : {}), projectIds: JSON.stringify([projectId]), counts: JSON.stringify(个数), ...(核?.确认.length ? { lineConfirm: JSON.stringify(核.确认) } : {}) } });
    return { ok: true as const, 交接: h.id, 客户: [], 项目: [projectId], 段: 离职段(个数) };
  }));
}

/**
 * 一键全部交给（发起）：按此刻分拣清点一遍（同原来的「全部转交」），记下客户和个数给接手人看；确认时再按那时候重新分拣。
 * 一样都没有 = 不建交接（段为空，交接 = ""）
 */
export async function 发起全部交给(me: 谁, fromId: string, toId: string, 筛?: 线筛选 | null, reason?: string): Promise<发起结果> {
  // E-805 第二阶段：筛了 = 只交筛出的客户（连同这些客户上他负责的项目、待办），走「客户」那一种交接；线索、渠道、挂在别人客户上的项目和待办不动。名单服务端按条件重算
  if (筛选了(筛)) {
    const r = await 发起平均交给(me, fromId, [toId], [], 筛);
    if (!r.ok) return r;
    const 客户 = r.发起.flatMap((x) => x.客户);
    return { ok: true as const, 交接: r.发起[0]?.交接 ?? "", 客户, 项目: [], 段: `筛出的 ${客户.length} 位客户`, ...(r.留别线 ? { 留别线: r.留别线 } : {}) };
  }
  const 带项目 = await 项目模式();
  let 旧: 了结掉的[] = [];
  const 结 = await 看全部(() => 查完再写(async (tx) => {
    const 话 = await 撞了(tx, fromId, { 范围: "全部" });
    if (话) return { ok: false as const, error: 话 };
    const 分 = await 停用分拣(tx, fromId, "转交", true);
    if (!带项目) 分.项目 = [];
    const 个数 = { 客户: 分.客户.length, 项目: 分.项目.length, 计划和待办: 分.计划.length + 分.待办.length, 线索: 分.线索.length, 渠道: 分.渠道.length, 主渠道: 分.主渠道.length };
    const 段 = 离职段(个数);
    if (!段) return { ok: true as const, 交接: "", 客户: [], 项目: [], 段: "" };
    旧 = await 离职前了结旧转让(tx, 分.客户, me.id);
    const h = await tx.entHandover.create({ data: { kind: "离职", way: "全部", fromUserId: fromId, toUserId: toId, byUserId: me.id, ...(reason ? { reason } : {}), customerIds: JSON.stringify(分.客户), counts: JSON.stringify(个数) } });
    return { ok: true as const, 交接: h.id, 客户: 分.客户, 项目: 分.项目, 段 };
  }, { timeout: 30_000 }));
  if (!结.ok || !结.交接) return 结;
  await 旧转让作废通知(旧, fromId, me.id);
  // 1212A-70i：在推的别线项目不随这笔交，留在原负责人名下，回执 / 操作日志说明 N 个
  const 留 = await 全部留别线数(fromId, toId);
  return 留 ? { ...结, 留别线: 留 } : 结;
}

export type 平均结果 = { ok: true; 发起: { 交接: string; 接手人: string; 客户: string[] }[]; 排除: number; /** 谁都接不了（每位接手人对它都在冷却）、没发起的客户：提示「这几位需单独交接」 */ 单列: string[]; /** 别线项目不随客户交、留在原负责人名下的个数（1212A-70f） */ 留别线?: number } | { ok: false; error: string };

/**
 * 平均移交（发起，E-805）：把他名下的客户按 平均分配 分给每位接手人，一人一笔「客户」交接（和单条交客户同一种，接手人各自点确认才生效）。
 * 整批在一个事务里：撞了就整批一笔都不发。客户清单在事务里自己查，不信前端传的：
 *   已经被别的待确认交接盖住的客户、前端说「已单独指定」的客户（排除）都不参与；已有「全部交给」在等 = 整批不发。
 *   不动线索、渠道、挂在别人客户上的项目和待办（只有没筛的「全部交给」才带）。筛 = 国家 / 省 / 市 / 区 / 级别条件，只在筛出的里面分。接手人是否能接由调用方先用 交接挡 逐个核
 */
export async function 发起平均交给(me: 谁, fromId: string, 接手们: readonly string[], 排除: readonly string[] = [], 筛?: 线筛选 | null, 现在: Date = new Date()): Promise<平均结果> {
  const 不带 = new Set(排除);
  const org = await 权限组织(); // 组织在事务外读好传进去：事务里读会占着唯一连接（1212A-70f）
  // E-926：冷却表和设置事务前读好（事务里读会占着唯一连接）；名单以事务里重查为准，事务前读到之后才进名下的客户没有冷却表项（= 不冷却），分完还会按每人实际拿到的那批再核一遍
  const 设置 = await 读冷却设置();
  const 冷表 = await 客户冷却表(await 名下客户ids(fromId), 现在, prisma, 设置, true);
  const 离职线 = await 离职人线of(fromId);
  let 旧: 了结掉的[] = [];
  const 结 = await 看全部(() => 查完再写(async (tx) => {
    const 行们: 待确认行[] = await tx.entHandover.findMany({ where: { kind: "离职", fromUserId: fromId, status: 待确认 }, select: { id: true, way: true, toUserId: true, customerIds: true, projectIds: true, counts: true } });
    const 整包 = 行们.find((h) => 离职范围of(h.way) === "全部" && !是分线行(h.way));
    if (整包) return { ok: false as const, error: "TA 名下的已经全部交给别人、在等确认：先撤回这笔，或等对方确认" };
    const 盖 = 行们.map((h) => 离职盖住的客户(h)).filter((x): x is Set<string> => !!x);
    const 他的 = await tx.customer.findMany({ where: { salesOwnerId: fromId, pool: { is: null } }, select: { id: true, bizLine: true, salesOwnerId: true, ownerLogs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } }, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, extra: { select: { level: true } } }, orderBy: [{ name: "asc" }, { id: "asc" }] });
    // E-805 第二阶段：筛了只在筛出的里面分（名单在这里按条件重算，前端传来的客户 id 一概不认）
    const 在内 = 他的.filter((c) => 筛中({ 国家: c.addrCountry, 省: c.addrProvince, 市: c.addrCity, 区: c.addrDistrict, 级别: c.extra?.level }, 筛) && 线合(客户交接行(c), 筛, org, 离职线));
    const 要 = 在内.filter((c) => !不带.has(c.id) && !盖.some((s) => s.has(c.id)));
    if (!要.length) return { ok: false as const, error: 筛选了(筛) ? "筛出的客户里没有可以交的（筛选后没有客户，或都已单独指定、在等确认）" : "没有可以平均移交的客户（都已单独指定或在等确认）" };
    // 1212A-70d：只按这次实际交的这批判线：两条线都有 = 不发，说清各几位、请按业务线分两次交
    const 两线 = 交接两线问题(要.map(客户交接行), 离职线, org);
    if (两线) return { ok: false as const, error: 两线 };
    const { 分, 单列 } = 平均分配带冷却(要.map((c) => ({ id: c.id, 级别: c.extra?.level })), 接手们, 冷表);
    if (单列.length === 要.length) return { ok: false as const, error: `这 ${单列.length} 位客户谁都接不了（接手人都在冷却期内），需单独交接` };
    // 先把每位接手人实际拿到的那批都核完，再一笔一笔建：中途返回 { ok: false } 不会回滚已建的行，先建后核会留下半批（1212A-70f 修）
    for (const [to, ids] of 分) {
      if (!ids.length) continue;
      // 分完核每人实际拿到的那批（和分的时候同一份冷却表，兜底：不该有被挡的；挡了 = 事务前读的冷却表之后名单变过，整批不发，让人刷新重来）
      const 冷却满 = await 客户冷却问题(ids, to, me.id, 现在, true, tx, 设置);
      if (冷却满) return { ok: false as const, error: "名单刚变过，请刷新重试" };
      const 跨线 = await 交接跨线问题(to, { 客户: ids }, tx, org);
      if (跨线) return { ok: false as const, error: 跨线 };
    }
    旧 = await 离职前了结旧转让(tx, [...分.values()].flat(), me.id);
    const 发起: { 交接: string; 接手人: string; 客户: string[] }[] = [];
    for (const [to, ids] of 分) {
      if (!ids.length) continue;
      const h = await tx.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: fromId, toUserId: to, byUserId: me.id, customerIds: JSON.stringify(ids), counts: JSON.stringify({ 客户: ids.length }) } });
      发起.push({ 交接: h.id, 接手人: to, 客户: ids });
    }
    return { ok: true as const, 发起, 排除: 他的.length - 要.length, 单列 };
  }, { timeout: 30_000 }));
  if (!结.ok) return 结;
  await 旧转让作废通知(旧, fromId, me.id);
  let 留 = 0;
  for (const x of 结.发起) 留 += await 留别线数(x.客户, fromId, x.接手人);
  return 留 ? { ...结, 留别线: 留 } : 结;
}

/* ───────────── 确认：接手人点了确认才真转（照原来当场交的老规矩） ───────────── */

/**
 * 持有上限（M-公海-18，11-09 拦；11-11 起核和交在同一个事务里；11-13 起核在确认那一刻）：确认前记下接手人名下原有几个，转完再数，
 * 比原来多了又超了上限就抛 整批超上限、整个事务回滚，一个都没转、交接还是待确认（调用方用 整批或不做 接住回那句话）；并发的两次后到的那次整批失败。
 * 拦的范围照旧：交一位客户 = 跟着客户走的他自己的（含待分配的）+ 同事待分配的 + 已停用同事进行中的（带走一位 deactivate）；
 * 交一个项目 = 这一个（待分配的交过去清掉，也算）；全部交给 = 此刻分拣给接手人的。没开项目模式不动项目，数出来不会多，自然不拦
 */
export const 确认超上限尾 = "这笔交接没有确认、还在等你确认；先推进或退回一些再确认，或者请发起人撤回后换人";

/**
 * 接手人确认一笔 11-13 起发起的离职交接（way = 客户 / 项目 / 全部），一个事务：先把「待确认 → 已确认」带条件改了（和撤回、拒收同时点只成一个），
 * 再按此刻的数据转（被别的路径动过的跳过），核持有上限（超了抛 整批超上限、整笔回滚，交接还是待确认），交过去的客户备注留一行。
 * 操作人记发起的那位（是他定的交给谁），备注日期是确认当天。改不成（已被处理）返回 null。调用方用 整批或不做 接住
 */
export async function 确认离职交接(me: { id: string; role: string }, h: { id: string; way: string | null; fromUserId: string; byUserId: string; customerIds: string; projectIds: string; reason?: string | null; lineConfirm?: string | null }): Promise<(离职确认 & { 改线?: 线确认[] }) | 离职确认跨线 | null> {
  const 范围 = 离职范围of(h.way);
  const 带项目 = await 项目模式();
  const 规则 = await 生效组织规则();
  await 钉住老签约();
  const 记分配 = 范围 === "全部" ? await 规则开着("线索分配") : false;
  const from = h.fromUserId, to = me.id, 操作人 = h.byUserId;
  const 人工原因 = 人工原因of(h.reason) || undefined; // 人工指定的单：客户备注那一行带上原因
  const org = await 权限组织(); // 事务外读好传进去（1212A-70f）
  return 看全部(() => 查完再写(async (tx) => {
    // 1212A-70f：判线和写入在同一个事务里（发起到确认之间客户 / 项目 / 接手人的线被改了，这一下还是挡得住）；先判、挡了一行不写
    // 只判此刻还归交出人的（已换人 / 进公海的下面照旧跳过，1212A-70i）；「全部」只判客户，别线在推的项目留下不整批拒
    // T-1734：分线行按清单和此刻的线核（项目跟客户走，不按项目标签拒），同时分出这一笔该搬的
    const 分线 = 是分线行(h.way) ? await 分线分拣(tx, h, to, 带项目, org) : null;
    if (分线 && "不符" in 分线) return { 跨线: 分线.不符, 点: {} };
    // T-1752：发起时确认过线的单按此刻重算；对得上就不再走旧守卫（确认的线可以和接手人的不一样）
    const 带确认 = await 确认时核线确认(tx, org, h, to);
    if (带确认?.拒 != null) return { 跨线: 带确认.拒, 点: {} };
    const 改线 = 带确认?.确认 ?? [];
    const 点: 离职确认跨线["点"] = {}; const 跨线 = 分线 || 带确认 ? null : await 交接跨线问题(to, { 客户: 读ids(h.customerIds), 项目: 读ids(h.projectIds), ...(范围 === "全部" ? { 名下客户: from } : {}), 还归: from }, tx, org, 点);
    if (跨线) return { 跨线, 点 };
    if (!(await 了结(tx, h.id, "已确认", me))) return null;
    const 起 = await 持有上限起点(tx, 规则, to);
    try { await 写确认线(tx, 改线); } catch (e) { throw e instanceof 线已变 ? new 整批超上限(e.message) : e; }
    if (范围 === "客户") {
      const 要 = 读ids(h.customerIds);
      // 几百上千位客户一笔：整批按 400 位一段批量转（离职带走一批客户），不再逐位 带走一位（每位 15–20 句 SQL，500 位会超 30 秒事务）
      const { 转了, 同事待分配, 留别线 } = await 离职带走一批客户(tx, 要, from, to, 操作人, 带项目, 确认过的项目(改线));
      await 整批核上限(tx, 起, "交接", 确认超上限尾);
      await 留交接备注(tx, 转了, from, to, 操作人, 人工原因);
      const 跳 = 要.length - 转了.length;
      return { 客户: 转了, 项目: [], 同事待分配, 段: 离职段({ 客户: 转了.length }), 跳过: 跳 ? `${跳} 位客户` : "", 改线, ...(留别线 ? { 留别线 } : {}) };
    }
    if (范围 === "项目") {
      const 要 = 读ids(h.projectIds);
      // 没开项目模式了：项目不动，按转不了跳过
      // 转项目 的 where 带 ownerId not 新、拆不了批：按 500 一段调（SQLite 参数上限 999）
      const 转了: string[] = [];
      if (带项目) for (const 段 of 分片(要)) 转了.push(...(await 转项目(tx, { id: { in: 段 }, ownerId: from, ...项目不在公海, result: null }, to, 操作人, true, 离职交接痕)));
      // 他自己占着待分配的，交过去清待分配（P-转-20、X-84）
      for (const 段 of 分片(转了)) await tx.project.updateMany({ where: { id: { in: 段 }, awaitAssignAt: { not: null } }, data: { awaitAssignAt: null } });
      await 整批核上限(tx, 起, "交接", 确认超上限尾);
      const 跳 = 要.length - 转了.length;
      return { 客户: [], 项目: 转了, 同事待分配: [], 段: 离职段({ 项目: 转了.length }), 跳过: 跳 ? `${跳} 个项目` : "", 改线 };
    }
    // 全部：按此刻重新分拣（发起之后他名下又多出、少了的都对得上；进了公海的不转，谁领谁接）
    const 分 = 分线 ? 分线.分 : await 停用分拣(tx, from, "转交", true);
    if (!带项目) 分.项目 = [];
    // 1212A-70i：别线在推的项目留在原负责人名下，不整批拒（和单条交客户、平均一致）
    const 留别线 = 带项目 ? await 留下别线项目(tx, 分, from, to) : 0;
    if (分线) { 分.项目 = [...分线.跟.项目, ...分.项目]; 分.待办 = [...分线.跟.待办, ...分.待办]; 分.计划 = [...分线.跟.计划, ...分.计划]; }
    const 同事待分配: 同事待分配条[] = [];
    const 项目 = await 离职转给接手人(tx, 分, from, to, 操作人, 记分配, 同事待分配);
    await 整批核上限(tx, 起, "交接", 确认超上限尾);
    await 留交接备注(tx, 分.客户, from, to, 操作人, 人工原因);
    const 原 = 读ids(h.customerIds);
    const 现 = new Set(分.客户);
    const 跳 = 原.filter((id) => !现.has(id)).length;
    // T-1734：分线行清单里没转成的项目（已换人、结束了）也要在回执里数出来
    const 跳项 = 分线 ? 读ids(h.projectIds).filter((id) => !项目.includes(id)).length : 0;
    return {
      客户: 分.客户, 项目, 分, 同事待分配,
      段: 离职段({ 客户: 分.客户.length, 项目: 项目.length, 计划和待办: 分.计划.length + 分.待办.length, 线索: 分.线索.length, 渠道: 分.渠道.length, 主渠道: 分.主渠道.length }),
      跳过: [跳 ? `${跳} 位客户` : "", 跳项 ? `${跳项} 个项目` : ""].filter(Boolean).join("、"),
      ...(留别线 ? { 留别线 } : {}),
    };
  }, { timeout: 30_000 }));
}
