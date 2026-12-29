/**
 * 企业版只用项目时，导入的「商机」行落成项目（2026-10-26 用户：「把线索，商机，订单都放到项目里，是三大阶段」）。
 *
 * 对照表、冲突、报告都还按 opportunity 这一类记，只是目标 id 指向 Project：
 *   - 比对字段沿用商机那几格：stage = 项目节点、status = 结局（没结局 = "OPEN"）；probability 项目没有，恒为空；expectedDealAt 落项目上的预计成交日期（10-27 从客户挪过来）；
 *     另带项目的成交需求 / 合同金额 / 定金金额五格（迁移 097，原表空着的格子不带）
 *   - 读现值 / 改 / 撤回 先找商机、找不到再找项目，所以不用知道当时是不是项目模式
 *   - 原系统的节点名先认 2.0 的节点和结局，再认新版的叫法（旧名 表，草案，待对方确认）
 * 导入只认原系统：节点可以往回走（包括已转商机的退回线索），这一点和手动改节点不同；异常状态导进来没有类别。
 */
import { 别处补过 } from "./revert-attached";
import { 当时的签约人 } from "@/lib/project/sign-owner";
import { 有财务记录, 导入补录人 } from "@/lib/project/finance-board/has-records";
import { 发货堵走 } from "@/lib/project/finance-board/shipment-gate";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 公海码换回, 打码不能存话 } from "@/lib/enterprise/pool-mask-restore";
import { 已开票了, 开票按金额开着 } from "@/lib/project/invoiced-state";
import { 改写已开票列 } from "@/lib/project/proof-db";
import { 项目跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 项目分出后只能销售 } from "@/lib/enterprise/owner-sales-only";
import type { Prisma } from "@/generated/prisma";
import { 是结局, 本套名, 是交付, 节点序号, 企业版字典, type 阶段 } from "../project/nodes";
import { 归阶段的结局 } from "../project/stage-dict";
import { 公海无负责人 } from "../project/pool-owner";
import { 回收原因前缀 } from "../project/timeout";
import { 卡点随项目换人, 转让接手理由 } from "../project/blocker";
import { 将回收提醒跟着换人, 记放回人 } from "../project/db";
import { 规, 写不进, type 值表, type 标量 } from "./values";
import { 节点所在阶段 } from "./project-values";
import { 撤培育计划 } from "../project/nurture-plan";
import { 改项目节点 } from "../project/node-write";
import { 撤回导入放回无效 } from "../project/lead-verify-reopen";
import { 导入进订单记号, 是导入单不计 } from "../project/commission-import-skip";
import { 取消改回拦 } from "../project/finance-board/cancel-revert";
import { 换负责人 } from "@/lib/project/owner-write";
import { 新项目默认值 } from "@/lib/project/proj-fields";
import { 项目变了 } from "../enterprise/assign-write";
import { 进过订单 } from "../enterprise/legacy-transfer";
import { 签约日期开着 } from "../project/sign-date-on";
import { 项目附属改客户 } from "../enterprise/project-attached";
import { 提醒补底价, 分到人补底价提醒 } from "../project/commission-db";
import { 导入撤回填过结算话, 填过结算 } from "../project/settle-words";
import { 结算开着 } from "../project/settle-switch";
import { 合同格键们, 合同格要跳过 } from "./contract-cell-skip"; import { 判死改不了 } from "./verdict-skip";
import { 合同id前缀 } from "../project/contract-seed";

type Tx = Prisma.TransactionClient;

/**
 * 导入时没负责人、进公海记的理由（11-02，客户公海和项目公海同一句）。带上「回收原因：」前缀，统一公海的入池原因那一格才显示后半句
 * （lib/enterprise/unified-pool.ts 拆退回原因）；出公海、撤回放行也认这一句，别的原因进公海的不碰
 */
export const 无主入池理由 = `${回收原因前缀}导入时没有负责人`;

/** 进「没写进去的」、撤回 / 恢复留下来的原因（T-0219） */
export const 导入进订单缺签约话 = "这个项目以前进过订单、签约日期空着，导入不改它的阶段和结局（不然业绩会算两次）；请到项目上划转（或推进）到订单并填签约日期";
/** 原系统把已有项目换了客户：这一格不写，记进「没写进去的」（T-0767） */
export const 导入不换项目客户话 = "所属客户没改：导入不改已有项目的所属客户，要换请打开这个项目用「换客户」；这一行其余的格照写";

/** 新跟进表里写的客户和项目现在的客户不是一位：跟项目走，记进「没写进去的」（T-0767） */
export const 导入跟进随项目话 = "所属客户没按表里写：这条跟进跟着项目，挂到了项目和项目现在的客户名下；要换客户请打开这个项目用「换客户」，跟进会一起过去";

/** 比对格子 → 项目上的 phase / node / result */
function 位置(v: 值表): { phase: 阶段; node: string; result: string | null } {
  const result = 是结局(v.status) ? String(v.status) : null;
  const node = String(v.stage ?? "");
  const phase = 节点所在阶段(node);
  if (!phase) throw new 写不进(`「${node}」不是项目的进程`);
  return { phase, node, result };
}

const 日 = (v: 标量): Date | null => (v ? new Date(String(v)) : null);
const 串 = (v: 标量): string | null => (v === null ? null : String(v));
const 数 = (v: 标量): number | null => (v === null || v === "" ? null : Number(v));

/** 项目现在的样子，换成商机那几格 */
export async function 读项目(tx: Tx, id: string): Promise<值表 | null> {
  const p = await tx.project.findUnique({
    where: { id },
    select: {
      name: true,
      amount: true,
      node: true,
      result: true,
      closedAt: true,
      ownerId: true,
      remark: true,
      customerId: true,
      expectedDealAt: true,
      dealDemand: true,
      contractAmount: true,
      contractCurrency: true,
      depositAmount: true,
      depositCurrency: true,
    },
  });
  if (!p) return null;
  return Object.fromEntries(
    Object.entries({
      name: p.name,
      amount: p.amount,
      stage: p.node,
      status: p.result ?? "OPEN",
      probability: null,
      expectedDealAt: p.expectedDealAt,
      closedAt: p.result ? p.closedAt : null,
      ownerId: p.ownerId,
      remark: p.remark,
      customerId: p.customerId,
      dealDemand: p.dealDemand,
      contractAmount: p.contractAmount,
      contractCurrency: p.contractCurrency,
      depositAmount: p.depositAmount,
      depositCurrency: p.depositCurrency,
    }).map(([k, x]) => [k, 规(x)]),
  );
}

export async function 是项目(tx: Tx, id: string): Promise<boolean> {
  return !!(await tx.project.findUnique({ where: { id }, select: { id: true } }));
}

/** 进公海那条留痕（同手动放回的 pool-release）。历史负责人按 fromOwnerId 认，导入时就没负责人的是 null，谁都能领 */
function 无主留痕(p: { phase: string; node: string; result: string | null }, id: string, 记谁: string, 从: string | null, 现在: string) {
  return {
    projectId: id,
    userId: 记谁,
    kind: "pool-release",
    reason: 无主入池理由,
    fromOwnerId: 从,
    toOwnerId: null,
    fromPhase: p.phase,
    fromNode: p.node,
    fromResult: p.result,
    toPhase: p.phase,
    toNode: p.node,
    toResult: p.result,
    at: new Date(现在),
  };
}

/** 刚建的项目没负责人：进公海 + 留痕。负责人写空串，同放回公海（lib/project/pool-owner.ts），导入只有企业版 */
export async function 无主项目进公海(tx: Tx, id: string, 操作人: string, 现在: string): Promise<void> {
  const p = await tx.project.update({
    where: { id },
    data: { ...换负责人(公海无负责人), pooledAt: new Date(现在) },
    select: { phase: true, node: true, result: true },
  });
  await tx.projectNodeLog.create({ data: 无主留痕(p, id, 操作人, null, 现在) });
  await 记放回人(tx, [{ id, 从: null }]);
}

/**
 * 新建项目 + 一条起点日志；创建人记成负责人（导入的人不一定是负责人，项目页「我创建的」按它算）。
 * 没负责人（11-02，apply.ts 落值）：创建人和日志记导入的人（操作人），项目直接进公海。
 * 默认值（11-18 复盘第 5 类）：合同状态落「起草中」（原表没有这一列）；分配方式按原表那一行定（M-导入-01，调用方算好传）；
 * 项目来源不写：原表的来源挂在客户上，渠道统计回落客户来源
 */
export async function 建项目(tx: Tx, v: 值表, 现在: string, 业务线?: string, 操作人?: string, 分配方式: string | null = null): Promise<string> {
  const 位 = 位置(v);
  const 负责人 = 串(v.ownerId ?? null);
  const ownerId = 负责人 || 公海无负责人;
  const 记谁 = 负责人 || 操作人 || "";
  // 导入标记（E-577）：写进来的项目只记 importedAt；importTodo（历史待补 / 待认领）只在一次性回填里定，新导入 / 同步的一律留空
  const p = await tx.project.create({
    data: {
      importedAt: new Date(),
      name: String(v.name),
      customerId: String(v.customerId),
      ownerId,
      ...(位.phase === "订单" ? { signOwnerId: await 当时的签约人(tx, { ownerId }) } : {}), // T-1487
      creatorId: 记谁,
      amount: Number(v.amount ?? 0),
      phase: 位.phase,
      node: 位.node,
      result: 位.result,
      remark: 串(v.remark),
      expectedDealAt: 日(v.expectedDealAt),
      closedAt: 位.result ? (日(v.closedAt) ?? new Date(现在)) : null,
      dealDemand: 串(v.dealDemand ?? null),
      contractAmount: 数(v.contractAmount ?? null),
      contractCurrency: 串(v.contractCurrency ?? null),
      depositAmount: 数(v.depositAmount ?? null),
      depositCurrency: 串(v.depositCurrency ?? null),
      ...(业务线 ? { bizLine: 业务线 } : {}),
      // 导入只有企业版
      ...新项目默认值(true, { 分配方式, 项目来源: null }),
    },
    select: { id: true },
  });
  await tx.projectNodeLog.create({ data: { projectId: p.id, userId: 记谁, toPhase: 位.phase, toNode: 位.node, toResult: 位.result, ...(位.phase === "订单" ? { reason: 导入进订单记号 } : {}) } });
  // 导入的历史项目已经过了「生产备货」的：放行、标「历史补录」（T-1056），财务能退回
  if (财务板块开着() && (节点序号(位, 企业版字典) > 节点序号({ phase: "订单", node: "生产备货" }, 企业版字典) || (!!位.result && 是交付(位.result))))
    await tx.entProjectFinance.create({ data: { projectId: p.id, preShipped: true, preShippedById: 导入补录人, preShippedAt: new Date(现在) } });
  await 项目变了(tx as Prisma.TransactionClient, [String(v.customerId)]); // 1213A-B4：批量导入走 收集后重算（apply.ts 一趟），这里只登记
  if (!负责人) await 无主项目进公海(tx, p.id, 记谁, 现在);
  // 直接建在订单阶段不经 改项目节点：这里补一条「没底价进订单」提醒（无主进公海的 提醒补底价 自己判掉）
  if (位.phase === "订单") await 提醒补底价(tx, p.id, { 不发本人: true });
  return p.id;
}

/** 「财务管理」开着且项目在订单阶段：预计成交金额（amount）只读，导入一律不写（改项目 兜底，导入 / 冲突 / 撤回 / 恢复先判它好写说明） */
export async function 订单金额锁住(tx: Tx, id: string): Promise<boolean> {
  if (!结算开着()) return false;
  return (await tx.project.findUnique({ where: { id }, select: { phase: true } }))?.phase === "订单";
}

/** 项目在哪由这三格一起定：阶段不写时结局、结束时间也不写，不然商机上会挂着「交付结清」 */
const 位置格们 = ["stage", "status", "closedAt"] as const;

/**
 * 这次会把项目从别的阶段改进订单、而它以前进过订单、签约日期又空着（T-0219）：阶段不写。
 * 写了就是第二条「商机→订单」留痕，没有签约日期可认，两个月各算一单。
 * 阶段这格没变、只来订单的结局（上次已写就是尾款结算，原系统改成交付结清）也算：不拦结局会落在商机上。导入 / 冲突先判它好写说明，撤回 / 恢复整行留下，改项目 兜底
 */
export async function 进订单缺签约(tx: Tx, id: string, 改动: Record<string, unknown>): Promise<boolean> {
  if (!签约日期开着()) return false;
  const 要进订单 = 改动.stage ? 节点所在阶段(String(改动.stage)) === "订单" : !!改动.status && 归阶段的结局(企业版字典, "订单").includes(String(改动.status));
  if (!要进订单) return false;
  const p = await tx.project.findUnique({ where: { id }, select: { phase: true, signDate: true } });
  return !!p && p.phase !== "订单" && !p.signDate && (await 进过订单(tx, id));
}

export const 导入没放行话 = "财务还没同意发货，导入不把它改到「生产备货」之后；阶段和结局这几格没写，别的格照写";
/** 更新已有项目：没放行的（发货申请、开通前已发货都没有）不许导过「生产备货」。总开关关着恒 false */
async function 导入发货拦(tx: Tx, id: string, stage: unknown, status: unknown): Promise<boolean> {
  if (!财务板块开着() || (!stage && !status)) return false;
  const p = await tx.project.findUnique({ where: { id }, select: { phase: true, node: true } });
  if (!p) return false;
  const 原 = 本套名(p.node, 企业版字典), node = stage ? String(stage) : 原;
  const phase = 节点所在阶段(node);
  return !!phase && !!(await 发货堵走(tx, { id, phase: p.phase, node: 原 }, { phase, node }, !!status && 是交付(String(status))));
}

type 格们 = Record<string, unknown>;
/** 导入 / 采用原系统共用（以前进过订单缺签约、复核 / 终判判死两种）：要跳过就把位置那几格从 改动 / 冲 / before 里去掉、「上次已写」留旧值、说明记进「没写进去的」，回 true（调用方再把「金额没写」置真） */
export async function 跳过位置格(
  tx: Tx, id: string,
  m: { 改动: 格们; 冲: 格们; before: 格们; 上次: 格们; 新上次: 格们 },
  记: (话: string) => Promise<void>,
): Promise<boolean> {
  const 来的 = (k: "stage" | "status") => m.改动[k] ?? (m.冲[k] as { 原系统?: unknown } | undefined)?.原系统;
  // T-0962：阶段 / 状态有一格要动，就按表里这条要的状态判；状态没变的用「上次已写」那个，免得只改阶段把判死的线索挪走
  const 判死 = 来的("stage") || 来的("status") ? await 判死改不了(tx, id, 来的("status") ?? m.新上次.status) : null;
  const 发货 = !判死 && (await 导入发货拦(tx, id, 来的("stage"), 来的("status")));
  // 取消过、又算进确认到账批次的单不改回（T-1056）
  const 取消拦 = 来的("status") ? await 取消改回拦(tx, id, 来的("status")) : null;
  if (!判死 && !发货 && !取消拦 && !(await 进订单缺签约(tx, id, { stage: 来的("stage"), status: 来的("status") }))) return false;
  for (const k of 位置格们) {
    delete m.改动[k]; delete m.冲[k]; delete m.before[k];
    if (k in m.上次) m.新上次[k] = m.上次[k];
    else delete m.新上次[k];
  }
  await 记(判死 ?? 取消拦 ?? (发货 ? 导入没放行话 : 导入进订单缺签约话));
  return true;
}

/**
 * 改项目的这几格；节点或结局变了记一条节点日志（谁改的记负责人）。
 * 2C 第 3 批（11-29）拆两次写：负责人 / 公海 / 待分配那几列 + 普通字段先单独写（负责人只经 换负责人 写、pooledAt），
 * 再调收口 改项目节点（node-write.ts）写节点 / 结局——不经「另写」传禁列。收口补上两处联动，口径同手动（E-527 Even 11-29「两处都一致」）：
 * 进订单当场固定实际提成（手动那条路；导入进订单的单不计提成，T-1143 记节点记号、固定门拦下）；线索流失改回进行中作废没用掉的待补（已用掉的不回收）。
 * 还有一处副作用（r3 审查必改 1，总控定保留）：导入把项目改出订单会清掉已固定的实际提成，再进订单按当时的比例重算——同手动那支兜底，
 * 撤回「改进订单」的导入后才不会剩一条没赢单却有实际提成的记录。
 * 撤回导入时作废的待补不复原（线索流失改回 → 撤回 → 结局回到线索流失，待补仍是作废）：与撤培育计划撤回不重建同一种刻意不对称。
 */
// 迁移导入不和建议成交价比（T-1056 总控定：搬旧系统已经成交的数，不是谁在现在报低价）
export async function 改项目(tx: Tx, id: string, 改动: 值表, 现值: 值表, 现在: string, 操作人?: string, 撤回导入 = false, 放行换客户 = 撤回导入, 改回撤前 = false): Promise<void> {
  // 「财务管理」开着：订单阶段的预计成交金额只读（金额第一刀 E-1250 回 2）。导入、冲突「采用原系统」、撤回、恢复四条路都经这一处：这一格不写，别的格照写。
  // 调用方要记「没写进去」的说明、不把它记成已写，先用 订单金额锁住 判（同一个条件）；这里是兜底，谁漏判也写不进
  if ("amount" in 改动 && (await 订单金额锁住(tx, id))) {
    改动 = Object.fromEntries(Object.entries(改动).filter(([k]) => k !== "amount")) as 值表;
  }
  // 兜底（调用方先判 合同格要跳过 好写说明）：多合同开着、项目已有合同行，合同金额 / 币种不写；别的格照写
  if (await 合同格要跳过(tx, id, 改动, {})) 改动 = Object.fromEntries(Object.entries(改动).filter(([k]) => !(合同格键们 as readonly string[]).includes(k))) as 值表;
  // 兜底（调用方先用 跳过位置格 写说明）：以前进过订单、签约日期空着的不改进订单；复核 / 终判判死的不改回（撤回导入是还原，不拦）；别的格照写
  if ((await 进订单缺签约(tx, id, 改动)) || (!撤回导入 && ((await 判死改不了(tx, id, 改动.status)) || (await 导入发货拦(tx, id, 改动.stage, 改动.status))))) 改动 = Object.fromEntries(Object.entries(改动).filter(([k]) => !(位置格们 as readonly string[]).includes(k))) as 值表;
  // 兜底：取消过、算进确认到账批次的不改回进行中（调用方先判好写说明，T-1056）
  const 取消拦 = 改动.status ? await 取消改回拦(tx, id, 改动.status) : null; if (取消拦) throw new 写不进(取消拦);
  // T-0767：导入不改已有项目的所属客户（要换到项目上用「换客户」，那边有交接、业务线、公海、合并几道拦）。撤回 / 恢复老批次是还原，放行。
  // 调用方先判好写说明（apply.ts 对照、resolve.ts 定冲突），这里是兜底
  if ("customerId" in 改动 && !放行换客户) 改动 = Object.fromEntries(Object.entries(改动).filter(([k]) => k !== "customerId")) as 值表;
  const 有 = (k: string) => k in 改动;
  // 导入 / 同步直接把结局写成交付结清时，不发「提成待判定」提醒（E-566）：提醒只在 lib/project/db.ts 改节点（人在界面上推到交付结清）那一处发，
  // 批量写进来的结清项目不逐个打扰销售管理；已打待判定的项目导入后需要判定，由财务在提成卡上选，或按 AI 项目表「提成待判定」列自己查
  const 原 = await tx.project.findUnique({ where: { id }, select: { name: true, remark: true, customerId: true, phase: true, node: true, result: true, closedAt: true, ownerId: true, creatorId: true, pooledAt: true } });
  if (!原) throw new 写不进("项目不在了");
  // 导出表里公海客户的备注是打码样子，再导回来：没动的换回原文，动过还带码的不写。撤回导入是还原库里存过的，不判
  if (!撤回导入 && typeof 改动.remark === "string") {
    const 换 = await 公海码换回(改动.remark, 原.remark, async () => !!(await tx.customerPool.findUnique({ where: { customerId: 原.customerId }, select: { customerId: true } })));
    if (换 === null) throw new 写不进(打码不能存话);
    改动 = { ...改动, remark: 换 };
  }
  const 新 = 位置({ stage: 有("stage") ? 改动.stage : 现值.stage, status: 有("status") ? 改动.status : 现值.status });
  // 库里存着旧名（10-31 改名前的 明确需求、成功交付…）的先对到新名再比：同一个节点不算改，不白记一条节点变更
  const 原节点 = 本套名(原.node, 企业版字典);
  const 原结局 = 原.result ? 本套名(原.result, 企业版字典) : null;
  const 节点变了 = 新.node !== 原节点 || 新.result !== 原结局;
  // T-0226：导入改已分出项目的负责人，新负责人只能是销售（只拦改；库里原有的违规行不动，由 scripts/check-owner-sales-only.mjs 列出）
  if (有("ownerId") && 串(改动.ownerId ?? null) && 串(改动.ownerId ?? null) !== 原.ownerId) {
    const 非销售 = 改回撤前 ? null : await 项目分出后只能销售(串(改动.ownerId ?? null)!, [id], tx); // 改回撤前：同一趟撤回里刚退掉的再放回去，不是新换人（T-0935）
    if (非销售) throw new 写不进(非销售);
    const 跨线 = 撤回导入 ? null : await 项目跨线问题(串(改动.ownerId ?? null)!, [id], tx); // 1212A-70：导入改项目负责人不跨业务线；撤回导入是还原，不判（1212A-70i）
    if (跨线) throw new 写不进(跨线);
  }
  const 新负责人 = 串(改动.ownerId ?? null) || 公海无负责人; // 撤回、采用原系统改回「没负责人」是空的，别写成字符串 null
  // 负责人从有到无、从无到有，公海跟着走（11-02）：指定默认负责人再导一遍就出公海，撤回、采用原系统改回没负责人就回公海
  const 进 = 有("ownerId") && 新负责人 === 公海无负责人 && !原.pooledAt;
  const 出 = 有("ownerId") && 新负责人 !== 公海无负责人 && 原.ownerId === 公海无负责人 && !!原.pooledAt;
  const 记谁 = String((有("ownerId") ? 新负责人 : "") || 原.ownerId || 原.creatorId); // 公海项目负责人是空的，记创建人
  const 要写closedAt = !新.result || 新.result !== 原结局 || 有("closedAt");
  const 新closedAt = !新.result ? null : (日(有("closedAt") ? 改动.closedAt : 现值.closedAt) ?? 原.closedAt ?? new Date(现在));
  // 第一次写：负责人 / 公海 / 待分配列 + 普通字段（不含节点、结局）。data 写成字面量、条件摊开，project-node-write-guard 一眼扫得到没写节点
  const 第一次列们 = ["name", "ownerId", "amount", "remark", "expectedDealAt", "dealDemand", "contractAmount", "contractCurrency", "depositAmount", "depositCurrency", "customerId"];
  const 有第一次 = 第一次列们.some(有) || (节点变了 && 新.result !== "异常状态") || 要写closedAt || 进 || 出;
  if (有第一次) await tx.project.update({ where: { id }, data: {
    ...(有("name") ? { name: String(改动.name) } : {}),
    ...(有("ownerId") ? 换负责人(新负责人) : {}),
    ...(有("amount") ? { amount: Number(改动.amount ?? 0) } : {}),
    ...(有("remark") ? { remark: 串(改动.remark) } : {}),
    ...(有("expectedDealAt") ? { expectedDealAt: 日(改动.expectedDealAt) } : {}),
    // 成交需求 / 合同金额 / 定金金额（迁移 097）：清洗时金额和币种成对带，这里照落
    ...(有("dealDemand") ? { dealDemand: 串(改动.dealDemand) } : {}),
    ...(有("contractAmount") ? { contractAmount: 数(改动.contractAmount) } : {}),
    ...(有("contractCurrency") ? { contractCurrency: 串(改动.contractCurrency) } : {}),
    ...(有("depositAmount") ? { depositAmount: 数(改动.depositAmount) } : {}),
    ...(有("depositCurrency") ? { depositCurrency: 串(改动.depositCurrency) } : {}),
    // 换了客户，原来选的联系人就不是这家的了
    ...(有("customerId") ? { customerId: String(改动.customerId), contactId: null } : {}),
    ...(要写closedAt ? { closedAt: 新closedAt } : {}),
    ...(进 ? { pooledAt: new Date(现在) } : {}),
    ...(出 ? { pooledAt: null } : {}),
  } });
  // 只有撤回 / 恢复老批次走得到：项目上挂着的跟着换，不落在另一位客户名下
  if (有("customerId") && String(改动.customerId) !== 原.customerId) await 项目附属改客户(tx, id, 原.customerId, String(改动.customerId));
  if (节点变了) {
    // 收口：写节点 / 结局 → 提成（进订单固定）→ 撤培育计划（导入把项目从潜客培育改走、或在潜客培育上落线索流失；整批撤回导入时计划不会重建，硬删的）→ 线索流失改回作废补位 → 留痕
    // 操作日志记导入的人，没给记负责人；节点日志的 userId 记新负责人（没换就记原负责人 / 创建人）
    // T-1143：经导入改进订单的记一笔，不固定提成。撤回 / 恢复是还原：照上一次进订单时是不是导入单，手动单带回订单照原来算
    const 进订单 = 原.phase !== "订单" && 新.phase === "订单";
    const 记导入 = 进订单 && (!(放行换客户 || 改回撤前) || (await 是导入单不计(tx, id)));
    await 改项目节点(tx, {
      projectId: id,
      从: { phase: 原.phase, node: 原节点, result: 原结局 },
      到: 新,
      操作人: { id: 操作人 || 记谁 },
      // 和结局一次写掉：先清了类别，改项目节点就认不出原来是取消着的，会再叫停一次（T-1526）
      另写: 新.result !== "异常状态" ? { exceptionCategoryId: null, exceptionReason: null } : {},
      留痕: { userId: 记谁, ...(记导入 ? { reason: 导入进订单记号 } : {}) },
      不提醒点评人: true, // F-072：导入批量改数据不是人推进
      补底价不发本人: true,
      导入不固定: true,
      不建发货单: true,
    });
    if (撤回导入 && !原结局 && 新.result === "线索流失") await 撤回导入放回无效(tx, id); // T-0885
  }
  const 位 = { phase: 节点变了 ? 新.phase : 原.phase, node: 节点变了 ? 新.node : 原.node, result: 节点变了 ? 新.result : 原.result };
  if (进) {
    await tx.projectNodeLog.create({ data: 无主留痕(位, id, 原.ownerId || 原.creatorId, 原.ownerId || null, 现在) });
    // E-978 第 5 条：导入放进公海不记原负责人（留痕上面照记），不受 90 天冷却
    await 记放回人(tx, [{ id, 从: null }]);
  }
  // 导入把负责人清空使项目进公海：自动培育计划一起撤（E-396；撤回导入不重建）
  if (进) await 撤培育计划(tx, { id: 操作人 || 原.ownerId || 原.creatorId }, id);
  if (出) {
    await tx.projectNodeLog.create({
      data: { projectId: id, userId: 新负责人, kind: "transfer", fromOwnerId: null, toOwnerId: 新负责人, fromPhase: 位.phase, fromNode: 位.node, fromResult: 位.result, toPhase: 位.phase, toNode: 位.node, toResult: 位.result, at: new Date(现在) },
    });
  }
  // 导入把负责人从一个人换成另一个人（11-03 A2-3）：卡点认领行、「再不跟进就回公海」的提醒跟着项目给新负责人（同转让）；
  // 下一步、沟通本来就挂在项目上不动
  const 换人 = 有("ownerId") && !!原.ownerId && 原.ownerId !== 公海无负责人 && 新负责人 !== 公海无负责人 && 新负责人 !== 原.ownerId;
  if (换人) {
    await 卡点随项目换人(tx, id, 原.ownerId, 新负责人, 新负责人, 转让接手理由);
    await 将回收提醒跟着换人(tx, 原, 原.ownerId, 新负责人);
  }
  // E-797 第 3 条：订单项目导入时分到（或换到）在职的人，没发过底价提醒就补发一次（每项目最多一次，去重键按项目）
  if (有("ownerId") && 新负责人 !== 公海无负责人 && 新负责人 !== 原.ownerId) await 分到人补底价提醒(tx, [id]);
}

/* ───────────────────────── 撤回用 ───────────────────────── */

async function 导入进的公海没动过(tx: Tx, id: string, ownerId: string): Promise<boolean> {
  if (ownerId !== 公海无负责人) return false;
  const 痕 = await tx.projectNodeLog.findMany({ where: { projectId: id, kind: { in: ["pool-release", "pool-claim", "transfer"] } }, select: { kind: true, reason: true } });
  return 痕.length === 1 && 痕[0].kind === "pool-release" && 痕[0].reason === 无主入池理由;
}

/**
 * 这一批建的项目还能不能删：被人接着用过 → 拦的原因；没有 = null。
 * 这一批自己挂上的跟进这时已经先退掉了（倒着退），还挂着的就是外面的
 */
export async function 项目挂件(tx: Tx, id: string, 批次Id: string): Promise<string | null> {
  const p = await tx.project.findUnique({
    where: { id },
    select: {
      contactId: true,
      contractAmount: true,
      contractCurrency: true,
      currency: true,
      ownerId: true,
      pooledAt: true,
      nextStepAt: true,
      nextStepText: true,
      balanceSettled: true,
      acceptancePassed: true,
      invoiced: true,
      settleStatus: true,
      settleAmount: true,
      invoicedAmount: true,
      exceptionCategoryId: true,
      _count: { select: { followUps: true, processNotes: true, members: true, entInvoices: true, entContracts: true, entPayments: { where: { confirmedAt: { not: null } } } } },
    },
  });
  if (!p) return null;
  if (p._count.followUps) return "项目下面有这一批以外的跟进";
  if (p._count.processNotes) return "项目下记过项目进程";
  if (p._count.members) return "项目拉了成员";
  // 金额第二刀 B1：发票、财务确认过的回款（含凭证）挂在项目上，删项目会一起抹掉；不看开关，录过就是录过。没确认过的回款照旧（撤回导入带走）
  // 带入脚本（T-0399）写的「cseed-」+项目 id 那一行、没被动过（主合同、生效、合同号空、金额币种等于项目上那一格）只是项目上那一格的副本，不算录过：不然带入后导入批次就撤不掉
  if (p._count.entContracts) {
    const 其他 = await tx.entProjectContract.count({ where: { projectId: id, id: { not: `${合同id前缀}${id}` } } });
    const 带入行 = await tx.entProjectContract.findUnique({ where: { id: `${合同id前缀}${id}` }, select: { projectId: true, kind: true, status: true, contractNo: true, amount: true, currency: true } });
    const 原样 = !!带入行 && 带入行.projectId === id && 带入行.kind === "主合同" && 带入行.status === "生效" && 带入行.contractNo === null
      && 带入行.amount === p.contractAmount && 带入行.currency === (p.contractCurrency || p.currency);
    if (其他 || !原样) return "项目下录过合同";
  }
  if (p._count.entInvoices) return "项目下录过发票";
  if (await tx.project.count({ where: { id, ...有财务记录 } })) return "项目下有财务记录"; // 财务板块（T-1056）
  if (p._count.entPayments) return "项目下有财务确认过的回款";
  if (await tx.entLeadAssign.findFirst({ where: { projectId: id }, select: { id: true } })) return "项目分配过";
  // 这一批没负责人直接进的公海（11-02）、之后没人动过，不算被接着用：只有那一条进公海留痕，没人领过、转过
  if (p.pooledAt && !(await 导入进的公海没动过(tx, id, p.ownerId))) return "项目在公海里";
  // 导入的线索建项目时挂的是同一批建的联系人（apply.ts 线索落项目），那不算导入后补的
  const 自己的联系人 =
    !!p.contactId && !!(await tx.entImportRow.findFirst({ where: { batchId: 批次Id, entity: "contact", targetId: p.contactId, kind: "create" }, select: { id: true } }));
  if ((p.contactId && !自己的联系人) || p.nextStepAt || p.nextStepText || p.exceptionCategoryId) return "导入之后又补过项目（联系人、下一步、异常类别）";
  if (p.balanceSettled || p.acceptancePassed) return "项目勾过尾款结清或验收通过";
  // 去勾选开着：读已开票金额 > 0（金额第二刀 D）；关着读旧勾选
  const 按金额 = 开票按金额开着();
  if (已开票了((await 改写已开票列([{ ...p, id }]))[0], 按金额)) return 按金额 ? "项目已有已开票金额" : "项目勾过已开票";
  // 财务填过的钱不能被撤回导入带走（金额第一刀）：删项目会把填过的结算（含待确认的）、已开票金额、固定的提成一起抹掉。不看开关：填过就是填过
  if (填过结算(p)) return 导入撤回填过结算话;
  return 别处补过(tx, "project", id); // 附件、关联的联系人和客户、费用、卡点、点评（T-1600）
}

/** 撤回前存一份：项目本身 + 节点日志、项目进程（跟进挂项目那条跟着跟进存） */
export async function 项目快照(tx: Tx, id: string): Promise<Record<string, unknown> | null> {
  const p = await tx.project.findUnique({ where: { id }, include: { logs: true, processNotes: true } });
  return p ? { ...p, __项目: true } : null;
}

export async function 建回项目(tx: Tx, data: Record<string, unknown>): Promise<void> {
  const { logs, processNotes, __项目: _, ...主 } = data as { logs?: Prisma.ProjectNodeLogCreateManyInput[]; processNotes?: Prisma.EntProjectNoteCreateManyInput[]; __项目?: boolean } & Prisma.ProjectUncheckedCreateInput;
  await tx.project.create({ data: 主 });
  if (logs?.length) await tx.projectNodeLog.createMany({ data: logs });
  if (processNotes?.length) await tx.entProjectNote.createMany({ data: processNotes });
}
