/**
 * 首页「可能性」（T-1691）的读数。走带限定的 prisma（看得到哪些由限定层说了算），不用看全部。
 * 只给本人：切换视图时一条库都不查。规则在 ideas-rules.ts。
 */
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/enterprise/org";
import { 跟进方式名 } from "@/lib/follow-method";
import { 端口 } from "@/packs/agent-ports";
import { 项目口 } from "@/packs/project-steps";
import { 在推项目条件 } from "./active";
import { 想法规则, 北京日, type 想法料 } from "./ideas-rules";

const 天 = 86_400_000;
/** 商机里算「报过价」的节点：进了成交推进及之后；报价时间 = 进成交推进那次 */
const 报价节点 = ["成交推进", "合同审批", "签订合同", "首款到账"];
/** 同类成交单最多看最近几单（逐单过金额那把尺） */
const 同类上限 = 30;

export async function 读想法料(me: { id: string; role: string; 视图由?: unknown }, 现在: Date): Promise<想法料 | null> {
  if (me.视图由) return null;
  const 在推们 = await prisma.project.findMany({
    where: { ...在推项目条件, ownerId: me.id, deletedAt: null, customer: { pool: { is: null } } },
    select: {
      id: true, name: true, phase: true, node: true, createdAt: true, bizLine: true, currency: true, contractCurrency: true,
      logs: { where: { kind: "node" }, orderBy: { at: "desc" }, select: { toNode: true, at: true } },
      followUps: { where: { followUp: { deletedAt: null } }, orderBy: { followUp: { occurredAt: "desc" } }, take: 想法规则.连续同方式次数, select: { followUp: { select: { type: true, method: true, occurredAt: true } } } },
    },
  });
  const 跟进 = 在推们.map((p) => ({
    id: p.id, 名: p.name, 阶段: p.node,
    节点停自: p.logs.find((l) => l.toNode === p.node)?.at ?? p.createdAt,
    沟通们: p.followUps.map(({ followUp: f }) => ({ 方式: 跟进方式名(f, "") || null, at: f.occurredAt })),
  }));

  const 打法们: 想法料["打法们"] = 跟进.some((p) => p.沟通们.length >= 想法规则.连续同方式次数)
    ? (await 端口.取打法({ userId: me.id, 业务线: null, 阶段: null, 问题: "" })).flatMap((x) => (x.层 === "本人" ? [] : [{ 层: x.层, 阶段: x.阶段, 标题: x.标题, 怎么说: x.怎么说 }]))
    : [];

  return { 跟进, 打法们, 报价: await 读报价(me, 在推们, 现在), 见面: await 读见面(me.id, 现在) };
}

type 在推 = { id: string; name: string; phase: string; node: string; bizLine: string | null; currency: string; contractCurrency: string | null; logs: { toNode: string; at: Date }[]; followUps: { followUp: { occurredAt: Date } }[] };

async function 读报价(me: { id: string; role: string }, 在推们: 在推[], 现在: Date): Promise<想法料["报价"]> {
  // 先挑静默够久的，没有就一条不多查
  const 候选 = 在推们.flatMap((p) => {
    if (p.phase !== "商机" || !报价节点.includes(p.node)) return [];
    const 报价于 = p.logs.find((l) => l.toNode === 报价节点[0])?.at;
    if (!报价于) return [];
    const 最后沟通 = p.followUps[0]?.followUp.occurredAt ?? null;
    const 起 = 最后沟通 && 最后沟通 > 报价于 ? 最后沟通 : 报价于;
    return 现在.getTime() - 起.getTime() > 想法规则.报价静默天数 * 天 ? [{ p, 报价于, 最后沟通 }] : [];
  });
  if (!候选.length) return [];
  const org = await 权限组织();
  const 口 = 项目口();
  const 看得到 = async (id: string) => !!(await 口.看得到金额(me, org, id));
  const 出: 想法料["报价"] = [];
  for (const { p, 报价于, 最后沟通 } of 候选) {
    const 币种 = p.contractCurrency ?? p.currency;
    const 能看 = await 看得到(p.id);
    const 同类: number[] = [];
    if (能看) {
      // 同类 = 同币种、同业务线（本单填了才比）、已进订单且没出异常
      const 行们 = await prisma.project.findMany({
        where: { deletedAt: null, phase: "订单", OR: [{ result: null }, { result: "交付结清" }], ...(p.bizLine ? { bizLine: p.bizLine } : {}) },
        orderBy: { updatedAt: "desc" }, take: 同类上限,
        select: { id: true, amount: true, amountPending: true, currency: true, contractAmount: true, contractCurrency: true },
      });
      for (const r of 行们) {
        const 额 = r.contractAmount ?? (r.amountPending ? 0 : r.amount);
        if (额 > 0 && (r.contractAmount != null ? r.contractCurrency ?? r.currency : r.currency) === 币种 && (await 看得到(r.id))) 同类.push(额);
      }
    }
    出.push({ id: p.id, 名: p.name, 报价于, 最后沟通, 看得到金额: 能看, 币种, 同类 });
  }
  return 出;
}

async function 读见面(我: string, 现在: Date): Promise<想法料["见面"]> {
  const 两天 = [北京日(现在), 北京日(new Date(现在.getTime() + 天))];
  const 计划 = await prisma.followPlan.findMany({
    where: { ownerId: 我, done: false, method: { in: [...想法规则.面谈方式] }, OR: [{ plannedOn: { in: 两天 } }, { plannedOn: null, plannedAt: { gte: new Date(现在.getTime() - 天), lt: new Date(现在.getTime() + 2 * 天) } }] },
    select: { id: true, method: true, plannedOn: true, plannedAt: true, customerId: true, projectId: true },
  });
  if (!计划.length) return [];
  const 项目ids = 计划.flatMap((p) => (p.projectId ? [p.projectId] : []));
  const [客户们, 在推的] = await Promise.all([
    prisma.customer.findMany({ where: { id: { in: 计划.map((p) => p.customerId) }, pool: { is: null } }, select: { id: true, name: true, contacts: { where: { deletedAt: null }, select: { name: true, birthday: true, hobby: true, remark: true } } } }),
    项目ids.length ? prisma.project.findMany({ where: { id: { in: 项目ids }, ...在推项目条件, deletedAt: null }, select: { id: true } }) : [],
  ]);
  const 在推 = new Set(在推的.map((p) => p.id));
  return 计划.flatMap((p) => {
    const c = 客户们.find((x) => x.id === p.customerId);
    if (!c || (p.projectId && !在推.has(p.projectId))) return [];
    return [{ id: p.id, 日: p.plannedOn ?? 北京日(p.plannedAt), 方式: p.method, 客户: c.name, 联系人们: c.contacts.map((x) => ({ 姓名: x.name, 生日: x.birthday, 爱好: x.hobby, 备注: x.remark })) }];
  });
}
