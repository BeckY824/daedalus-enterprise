/**
 * 首页「可能性」（T-1691）的读数。走带限定的 prisma（看得到哪些由限定层说了算），不用看全部。
 * 只给本人：切换视图时一条库都不查。规则在 ideas-rules.ts。
 */
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/enterprise/org";
import { 跟进方式名 } from "@/lib/follow-method";
import { 端口 } from "@/packs/agent-ports";
import { 分段查 } from "@/lib/sql-chunk";
import { 没装的 } from "@/lib/packs-off";
import { 在推项目条件 } from "./active";
import { 待核算数, 订单展示金额, 订单金额列 } from "./order-amount";
import { 能看项目, 带已加入, 权限项目选 } from "@/lib/enterprise/permissions";
import { 读离职交接批, 带交接痕 } from "@/lib/enterprise/offboard-trace";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 创建人只读看带豁免 } from "./pool-owner";
import { 项目金额遮 } from "./amount-mask";
import { 想法规则, 北京日, 出想法, type 想法料, type 想法偏好 } from "./ideas-rules";

const 天 = 86_400_000;
/** 商机里算「报过价」的节点：进了成交推进及之后；报价时间 = 进成交推进那次 */
const 报价节点 = ["成交推进", "合同审批", "签订合同", "首款到账"];
/** 同类成交单最多看最近几单（逐单过金额那把尺） */
const 同类上限 = 30;

/** 金额那把尺要读的列：和项目行一起带回来，整批判，不一单查一次 */
const 尺列 = { ...权限项目选, id: true, poolPrevOwnerId: true } as const;
const 空料 = (): 想法料 => ({ 跟进: [], 打法们: [], 报价: [], 见面: [] });

/** 按 见面 → 报价 → 换思路 读，关掉的类不查，本周看过的不算数，凑够条数后面的就不读了 */
export async function 读想法料(me: { id: string; role: string; 视图由?: unknown }, 现在: Date, 偏好: 想法偏好 = { 关: [], 看过: {} }): Promise<想法料 | null> {
  if (me.视图由) return null;
  const 料 = 空料();
  const 开着 = (类: (typeof 偏好.关)[number]) => !偏好.关.includes(类);
  const 还差 = () => 想法规则.每次最多 - 出想法(料, 偏好, 现在).length;

  if (开着("见面")) 料.见面 = await 读见面(me.id, 现在);
  if ((!开着("报价") && !开着("换思路")) || 还差() <= 0) return 料;

  const 在推们 = await prisma.project.findMany({
    where: { ...在推项目条件, ownerId: me.id, deletedAt: null, customer: { pool: { is: null } } },
    select: {
      ...尺列, name: true, phase: true, node: true, createdAt: true, bizLine: true, currency: true,
      followUps: { where: { followUp: { deletedAt: null } }, orderBy: { followUp: { occurredAt: "desc" } }, take: 想法规则.连续同方式次数, select: { followUp: { select: { type: true, method: true, occurredAt: true } } } },
    },
  });
  const 进节点于 = await 读进节点时间(在推们);

  if (开着("报价")) 料.报价 = await 读报价(me, 在推们, 进节点于, 偏好, 现在, 还差());
  if (!开着("换思路") || 还差() <= 0) return 料;

  料.跟进 = 在推们.map((p) => ({
    id: p.id, 名: p.name, 阶段: p.node,
    节点停自: 进节点于(p.id, p.node) ?? p.createdAt,
    沟通们: p.followUps.map(({ followUp: f }) => ({ 方式: 跟进方式名(f, "") || null, at: f.occurredAt })),
  }));
  // 出不了这一类就不取打法
  if (出想法({ ...空料(), 跟进: 料.跟进 }, 偏好, 现在).length) {
    料.打法们 = (await 端口.取打法({ userId: me.id, 业务线: null, 阶段: null, 问题: "" })).flatMap((x) => (x.层 === "本人" ? [] : [{ 层: x.层, 阶段: x.阶段, 标题: x.标题, 怎么说: x.怎么说 }]));
  }
  return 料;
}

type 尺行 = Omit<Parameters<typeof 带已加入>[0], "members"> & { members: { userId: string }[]; id: string; ownerId: string; creatorId: string | null; pooledAt: Date | null; poolPrevOwnerId: string | null };
type 在推 = 尺行 & { name: string; phase: string; node: string; bizLine: string | null; currency: string; createdAt: Date; followUps: { followUp: { occurredAt: Date } }[] };

/** 每个项目只取两条节点记录的时间：进当前节点最近那次、进成交推进最近那次。在库里聚合，不带回全部日志 */
async function 读进节点时间(在推们: 在推[]): Promise<(id: string, 节点: string) => Date | undefined> {
  const 表 = new Map<string, Date>();
  // 一段里同一个编号最多出现两回，段开小一点
  const 行们 = await 分段查(在推们, (段) => {
    const 按节点 = new Map<string, string[]>();
    const 要 = (节点: string, id: string) => 按节点.set(节点, [...(按节点.get(节点) ?? []), id]);
    for (const p of 段) {
      要(p.node, p.id);
      if (p.phase === "商机" && p.node !== 报价节点[0] && 报价节点.includes(p.node)) 要(报价节点[0], p.id);
    }
    return prisma.projectNodeLog.groupBy({
      by: ["projectId", "toNode"],
      where: { kind: "node", OR: [...按节点].map(([toNode, ids]) => ({ toNode, projectId: { in: ids } })) },
      _max: { at: true },
    });
  }, { 每段: 400 });
  for (const r of 行们) if (r._max.at) 表.set(`${r.projectId}\n${r.toNode}`, r._max.at);
  return (id, 节点) => 表.get(`${id}\n${节点}`);
}

/** 整批判「看得到金额」，条件和财务包 看得到金额 一样（用例对着它比）。行是带限定的 prisma 查回来的、没删的 */
async function 看得到金额的(me: { id: string; role: string }, org: 组织 | null, 行们: 尺行[]): Promise<Set<string>> {
  const 痕们 = await 读离职交接批(org, me.id, 行们);
  const 出 = new Set<string>();
  for (const r of 行们) {
    const p = 带交接痕(带已加入(r), 痕们);
    if (能看项目(me, p, org) && !(await 创建人只读看带豁免(prisma, me, p, org)) && !项目金额遮(me, org, p)) 出.add(r.id);
  }
  return 出;
}

async function 读报价(me: { id: string; role: string }, 在推们: 在推[], 进节点于: (id: string, 节点: string) => Date | undefined, 偏好: 想法偏好, 现在: Date, 要几条: number): Promise<想法料["报价"]> {
  // 先挑静默够久的，没有就一条不多查
  const 候选 = 在推们.flatMap((p) => {
    if (p.phase !== "商机" || !报价节点.includes(p.node)) return [];
    const 报价于 = 进节点于(p.id, 报价节点[0]);
    if (!报价于) return [];
    const 最后沟通 = p.followUps[0]?.followUp.occurredAt ?? null;
    const 起 = 最后沟通 && 最后沟通 > 报价于 ? 最后沟通 : 报价于;
    return 现在.getTime() - 起.getTime() > 想法规则.报价静默天数 * 天 ? [{ p, 报价于, 最后沟通 }] : [];
  });
  // 同类金额是财务包的东西，没装就不出这一类
  if (!候选.length || 没装的().has("财务")) return [];
  const org = await 权限组织();
  const 能看的 = await 看得到金额的(me, org, 候选.map((x) => x.p));
  /** 业务线 → 看得到金额的同类单。同一业务线只查一次，币种在内存里分 */
  const 同类缓存 = new Map<string, { 数: number; 币种: string }[]>();
  const 读同类 = async (业务线: string | null) => {
    const 键 = 业务线 ?? "";
    let 有 = 同类缓存.get(键);
    if (!有) {
      // 同类 = 同业务线（本单填了才比）、已进订单且没出异常
      const 行们 = await prisma.project.findMany({
        where: { deletedAt: null, phase: "订单", OR: [{ result: null }, { result: "交付结清" }], ...(业务线 ? { bizLine: 业务线 } : {}) },
        orderBy: { updatedAt: "desc" }, take: 同类上限,
        select: { ...尺列, amountPending: true, ...订单金额列 },
      });
      const 可 = await 看得到金额的(me, org, 行们);
      有 = 行们.flatMap((r) => {
        if (待核算数(r) || !可.has(r.id)) return [];
        const 额 = 订单展示金额(r);
        return 额.数 > 0 ? [额] : [];
      });
      同类缓存.set(键, 有);
    }
    return 有;
  };
  const 出: 想法料["报价"] = [];
  for (const { p, 报价于, 最后沟通 } of 候选) {
    if (出.length >= 要几条) break;
    if (!能看的.has(p.id)) continue;
    const 币种 = p.currency; // 还在商机，没有合同币种
    const q = { id: p.id, 名: p.name, 报价于, 最后沟通, 看得到金额: true, 币种, 同类: (await 读同类(p.bizLine)).filter((x) => x.币种 === 币种).map((x) => x.数) };
    // 看过的、同类不够的先去掉
    if (出想法({ ...空料(), 报价: [q] }, 偏好, 现在).length) 出.push(q);
  }
  return 出;
}

async function 读见面(我: string, 现在: Date): Promise<想法料["见面"]> {
  const 两天 = [北京日(现在), 北京日(new Date(现在.getTime() + 天))];
  const 计划 = (await prisma.followPlan.findMany({
    where: { ownerId: 我, done: false, OR: [{ plannedOn: { gte: 两天[0], lte: 两天[1] } }, { plannedOn: null, plannedAt: { gte: new Date(现在.getTime() - 天), lt: new Date(现在.getTime() + 2 * 天) } }] },
    select: { id: true, method: true, plannedOn: true, plannedAt: true, customerId: true, projectId: true, tagProjectId: true },
  })).filter((p) => 想法规则.面谈方式.includes(p.method));
  if (!计划.length) return [];
  // 挂着的项目和人手选的项目，有一个已结束就不出
  const 挂的 = (p: (typeof 计划)[number]) => [p.projectId, p.tagProjectId].filter((x): x is string => !!x);
  const 项目ids = [...new Set(计划.flatMap(挂的))];
  const [客户们, 在推的] = await Promise.all([
    分段查([...new Set(计划.map((p) => p.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, pool: { is: null } }, select: { id: true, name: true, contacts: { where: { deletedAt: null }, select: { name: true, birthday: true, hobby: true, remark: true } } } })),
    分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...在推项目条件, deletedAt: null }, select: { id: true } })),
  ]);
  const 在推 = new Set(在推的.map((p) => p.id));
  return 计划.flatMap((p) => {
    const c = 客户们.find((x) => x.id === p.customerId);
    if (!c || 挂的(p).some((id) => !在推.has(id))) return [];
    return [{ id: p.id, 日: p.plannedOn ?? 北京日(p.plannedAt), 方式: p.method, 客户: c.name, 联系人们: c.contacts.map((x) => ({ 姓名: x.name, 生日: x.birthday, 爱好: x.hobby, 备注: x.remark })) }];
  });
}
