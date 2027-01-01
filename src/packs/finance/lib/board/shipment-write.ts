/**
 * 发货单唯一的改口（T-1056）：全仓改 EntShipment 只在这里（建单除外）。
 * 事务里重读单和项目 → 查 states.ts 发货表 → 带原状态写；改到 0 行 = 别人先点了。清备货、节点退回也按表在这里做
 */
import { 改项目 } from "@/lib/pack-write/project";
import type { Prisma } from "@/generated/prisma"; import { 事务里读 } from "@/lib/pack-read";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 是交付 } from "@/lib/project-core/nodes";
import { 已备货的备货状态 } from "@/lib/project/proj-fields";
import { 发货停了, 放行依据, 放过了, 还要备货, 查真发过, 读备着的货, 记备着的货 } from "@/packs/finance/lib/board/shipment-gate";
import { 退回推进, 强退备货, 放行时已过, 记放行前货, 放行前的货 } from "@/packs/finance/lib/board/shipment-push";
import { 发货表, 原状态, type 发货动作, type 发货原状态, type 发货格, type 发货分支 } from "@/lib/project/finance-board/states";
import type { 包库型 } from "@/lib/pack-db";

type 事务 = 包库型<"财务">;

export const 发货话 = {
  关着: "财务板块没打开",
  只负责人: "只有项目负责人能办这一步",
  只订单: "订单阶段、还在进行中的项目才能申请发货",
  处理过: "这张发货单已经被别人处理过了，刷新看看",
  只备货: "进了生产备货、还在进行中的项目才能先存货物",
  在途: "这一单已经有一张在走的发货单，要改直接改它",
  款没到: "款没到，选「款没到同意先发」或「不同意」",
  // 这是单子状态不对，不是没权限：别用「只有…能」的句式（会被当成 403）
  只老单: "这一单不能点「开通前已发货」：开通前成交、停在生产备货或物流运输的单才行",
  不能退: "这一单没有标「开通前已发货」",
  只自提: "只有自提的单由负责人填到车时间",
  只叫车: "自提的单由负责人填到车时间",
  要单号: "叫车发货要填物流单号",
  物流改过: "物流状态在放行后改过，没有退回，请核对",
  停了: "这个项目不在订单阶段或标了异常结局，发货单不能往下走（负责人可以取消发货单）",
  内容改过: "内容刚改过，刷新再看",
  先改回: "先把进程改回去",
  分批: "这次没处理，请分批",
} as const;

export const 项目列 = { id: true, name: true, ownerId: true, pooledAt: true, phase: true, node: true, result: true, stockStatus: true, closedAt: true, customer: { select: { id: true, name: true, shortName: true, customerNo: true } } } satisfies Prisma.ProjectSelect;
export type 项目 = Prisma.ProjectGetPayload<{ select: typeof 项目列 }>;
export const 结清了 = (p: { result: string | null }) => !!p.result && 是交付(p.result);
/** 交付以后才提的补发单：撤回、取消不挡，节点和结局本来就不动 */
const 交付后提的 = (p: 项目, x: { requestedAt: Date | null }) => !!p.closedAt && !!x.requestedAt && x.requestedAt >= p.closedAt;
/** 客户退回那三列（T-1386-五）：带着读到的状态写，和签收、撤发货同时点只成一个 */
export async function 写退回(tx: 事务, 见: { id: string; status: string; returnedAt: Date | null }, data: { returnedAt: Date | null; returnedById: string | null; returnReason: string | null }) {
  return (await tx.entShipment.updateMany({ where: { id: 见.id, status: 见.status, returnedAt: 见.returnedAt }, data })).count > 0;
}
/** 项目停了（不在订单阶段、标了异常）就办不了的几步 */
const 停了不许: readonly 发货动作[] = ["备好", "放行", "安排", "填自提时间", "发货"];

/** 生产、发运、财务改项目上这三格：只放这三列。它们看不到项目、有的是只读账号，身份和状态已在调用处判过 */
const 岗位可写列 = ["stockStatus", "logisticsStatus", "trackingNo"];
export async function 写项目货(tx: 事务, id: string, data: { stockStatus?: string | null; logisticsStatus?: string | null; trackingNo?: string | null }) {
  const 多 = Object.keys(data).filter((k) => !岗位可写列.includes(k));
  if (多.length) throw new Error(`发货这条路改项目只许三列，多出：${多.join("、")}`);
  if (await 视图中跳过()) return null;
  return 系统写(() => 看全部(() => 改项目("财务", tx, id, { stockStatus: data.stockStatus, logisticsStatus: data.logisticsStatus, trackingNo: data.trackingNo })));
}

/** 要重新备货时：项目上的「已备货」跟着清掉（提申请新建单时也用） */
export async function 清备货(tx: 事务, projectId: string) {
  const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { stockStatus: true } });
  if (p?.stockStatus === 已备货的备货状态) await 写项目货(tx, projectId, { stockStatus: null });
}
const 没备 = { readyById: null, readyAt: null };

/** 备好时单子还没填内容的，头一回带内容过了（不用重备）就补上 */
export async function 补备着的货(tx: 事务, me: { id: string; name: string }, projectId: string, 单号: string, 内容: string | null) {
  const 记 = 内容 === null ? null : await 读备着的货(tx, projectId);
  if (记 && 记.货 === null) await 记备着的货(tx, me, projectId, { 货: 内容, 单: 单号 });
}

type 单行 = NonNullable<Awaited<ReturnType<事务["entShipment"]["findUnique"]>>>;
export type 改单入参 = {
  动作: Exclude<发货动作, "退回标记">;
  id: string;
  me: { id: string; name: string };
  /** 调用方判版本时看到的单：状态变了就回「处理过」 */
  见?: { status: string };
  /** 版本条件（内容、申请时刻、安排时刻），和原状态一起进写库条件 */
  条件?: Prisma.EntShipmentWhereInput;
  /** 这次要发的货；格子分 备着 / 重备 时用，不给按单上的 */
  内容?: string | null;
  data?: Prisma.EntShipmentUncheckedUpdateManyInput | ((重备: boolean) => Prisma.EntShipmentUncheckedUpdateManyInput);
  拒话?: string;
};
export type 改单结果 = { ok: true; 原: 单行; 项目: 项目; 分支: 发货分支; 重备: boolean; 客户: string | null; 物流改过: boolean } | { ok: false; error: string };

export async function 改单(tx: 事务, x: 改单入参): Promise<改单结果> {
  const 拒 = (error: string) => ({ ok: false as const, error });
  const 现 = await 看全部(() => tx.entShipment.findUnique({ where: { id: x.id } }));
  const p = 现 && (await 看全部(() => 事务里读("财务", "项目", tx).project.findFirst({ where: { id: 现.projectId, deletedAt: null }, select: 项目列 })));
  if (!现 || !p || (x.见 && x.见.status !== 现.status)) return 拒(发货话.处理过);
  const 格 = (发货表[x.动作] as Partial<Record<发货原状态, 发货格>>)[原状态(现)];
  if (!格) return 拒(x.拒话 ?? 发货话.处理过);
  if (停了不许.includes(x.动作) && 发货停了(p)) return 拒(发货话.停了);
  const 货 = x.内容 === undefined ? 现.content : x.内容;
  const 分 = "备着" in 格 ? ((await 还要备货(tx, p.id, 货)) ? 格.重备 : 格.备着) : 格;
  const 重备 = "备着" in 格 ? 分 === 格.重备 : 分.清备货;
  // 放行过的单要撤：交付结清的节点退不动，先不让撤
  if (分.退 !== "不动" && 放过了(现.status) && 结清了(p) && !交付后提的(p, 现)) return 拒(发货话.先改回);
  const data = typeof x.data === "function" ? x.data(重备) : x.data;
  const 赢 = await tx.entShipment.updateMany({
    where: { id: 现.id, status: 现.status, ...x.条件 },
    data: { ...data, ...(重备 ? 没备 : {}), ...(分.到 !== 现.status ? { status: 分.到 } : {}) },
  });
  if (!赢.count) return 拒(发货话.处理过);
  if (分.清备货) await 清备货(tx, p.id);
  // 备着的货：点备好记下；发走了、备好的单改货退回作废
  if (x.动作 === "备好") await 记备着的货(tx, x.me, p.id, { 货: 现.content, 单: 现.id });
  else if (x.动作 === "发货" || (x.动作 === "改货" && "备着" in 格 && 重备)) await 记备着的货(tx, x.me, p.id, null);
  else if ("备着" in 格 && !重备) await 补备着的货(tx, x.me, p.id, 现.id, 货);
  if (x.动作 === "放行") await 记放行前货(tx, x.me, p.id, 现.id, data?.verdictAt as Date);
  const 退了 = 分.退 === "不动" ? { 客户: null, 物流改过: false } : await 撤后退回(tx, x.me, p.id, 现, 分.退);
  return { ok: true, 原: 现, 项目: p, 分支: 分, 重备, ...退了 };
}

/** 撤回 / 取消以后项目停在哪（单子状态已经改过；单 = 改之前读到的）。回要重算状态的客户、放行后物流有没有被改过 */
async function 撤后退回(tx: 事务, me: { id: string; name: string }, projectId: string, 单: 单行, 退: "退推" | "强退"): Promise<{ 客户: string | null; 物流改过: boolean }> {
  const 强 = 退 === "强退" && !(await 看全部(() => 放行依据(tx, projectId))) && !(await 过了还认(tx, projectId, 单));
  const 物流改过 = 退 === "强退" && (await 放行后改过物流(tx, projectId, 单));
  return { 客户: await (强 ? 强退备货(tx, me, projectId) : 退回推进(tx, me, projectId, 单.id)), 物流改过 };
}

/**
 * 别的单真发过货时，项目上的物流状态和单号说的是发出去的那批。放行后有人手改或签收过的保留现在的值，只提醒核对
 * （没改过的和放行时一样，用不着放回）。一批都没真发过的不算：强退备货会照旧清掉
 */
async function 放行后改过物流(tx: 事务, projectId: string, 单: 单行): Promise<boolean> {
  const 前 = await 放行前的货(tx, projectId, 单.id, 单.verdictAt);
  if (!前 || !(await 看全部(() => 查真发过(tx, projectId)))) return false;
  const 现 = await 看全部(() => 事务里读("财务", "项目", tx).project.findUniqueOrThrow({ where: { id: projectId }, select: { logisticsStatus: true, trackingNo: true } }));
  return 现.logisticsStatus !== 前.logisticsStatus || 现.trackingNo !== 前.trackingNo;
}

/** 「放行时已过」：放行不是它走到现在这一格的依据。走到这一格靠的是标记、而标记在这次放行之后被财务退回了就不认；另有别的单真发过货的仍然认 */
async function 过了还认(tx: 事务, projectId: string, 单: 单行): Promise<boolean> {
  if (!(await 放行时已过(tx, projectId, 单.id, 单.verdictAt))) return false;
  const f = await tx.entProjectFinance.findUnique({ where: { projectId }, select: { preShipped: true, preShippedBackAt: true } });
  if (!(f && !f.preShipped && f.preShippedBackAt && 单.verdictAt && f.preShippedBackAt >= 单.verdictAt)) return true;
  // 撤的这张状态已经改掉，数不到它自己
  return 查真发过(tx, projectId);
}
