/**
 * 手填原因的类别（T-1041）：每种来源的类别名单，和按来源回原处读原文的登记处。原文不进 EntReasonClass，那张表只存指纹。
 * 接一种新来源：在 来源登记 加一条。没登记的来源不问 AI，也不能改类别。
 */
import { 分段查 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";
import { 放弃原因们 } from "./lead-giveup-core";
import { 企业字典, 可选项, 页面字典, 页面可选项 } from "@/lib/biz-core/dict";
import type { 字典种类 } from "@/lib/biz-core/dict-kinds";
import { 发票作废原因选项, 发票改金额原因选项, 撤销确认原因选项, 退回原因选项 } from "@/lib/project-core/proof-card";
import { 作废原因选项 } from "@/lib/project-core/contract-card";
import { 拆退回原因 } from "./unified-pool";
import { 留痕号, 无效说明前缀, 留痕原文, 丢单原文 } from "@/lib/biz-core/reason-class-read";
export { 留痕号, 无效说明前缀 };
import type { 原因来源 } from "@/lib/biz-core/reason-text";

export const 类别状态 = { 待: "待归纳", 归: "已归", 不出: "归不出", 确认: "待确认" } as const;
export type 类别项 = { 名: string; id: string | null };

/** 丢单字典空着时用的六项（M-节点-13） */
export const 默认丢单类别 = ["价格超预算", "选了别家", "项目取消或延期", "需求不匹配", "联系不上", "其他"] as const;
export const 删除类别 = ["建错了", "重复了", "测试数据", "要不到联系方式", "其他"] as const;
const 字典来源: Partial<Record<原因来源, 字典种类>> = { 判无效: "invalid", 终止或丢单: "lost", 客户退公海: "recycle", 项目退公海: "recycle", 转让: "transfer" };
const 固定来源: Partial<Record<原因来源, readonly string[]>> = {
  删除: 删除类别, 终止或丢单: 默认丢单类别, 豁免: 放弃原因们, 凭证退回: 退回原因选项, 发票作废: 发票作废原因选项, 改发票金额: 发票改金额原因选项, 撤销回款: 撤销确认原因选项, 作废合同: 作废原因选项,
};

/** 这种来源能归到哪几类（字典里启用着的）。事务外读 */
export async function 类别名单(来源: 原因来源, 页面渲染 = false): Promise<类别项[]> {
  const 种 = 字典来源[来源];
  if (种) {
    // 页面渲染走请求内缓存（项目详情已预读过这几类，一句不多查）；改类别、AI 归类照旧现读
    const 名们 = await (页面渲染 ? 页面可选项 : 可选项)(种);
    const 行 = await (页面渲染 ? 页面字典 : 企业字典)(种);
    if (名们.length) return 名们.map((名) => ({ 名, id: 行.find((r) => r.active && r.name === 名)?.id ?? null }));
  }
  return (固定来源[来源] ?? []).map((名) => ({ 名, id: null }));
}

export type 原处 = { 原文: string | null; 客户: string | null };
export type 来源读法 = {
  /** 按 sourceId 读现在的原文和它属于哪位客户；ids 不超过 500 个 */
  读: (db: Prisma.TransactionClient, ids: string[]) => Promise<Map<string, 原处>>;
  /** 记操作日志用的那个东西 */
  对象: (sourceId: string) => { 实体: string; id: string };
  链接: (sourceId: string) => string;
};
/**
 * sourceId 的样子（T-1086）：
 *   删除 = 删除申请行的 id（直接删也记一行）
 *   判无效 = 项目编号（线索验证里的原因）；项目编号:留痕行（终止进程 / 改成线索流失）；cust:客户编号（公海标无效）
 *   终止或丢单、项目退公海 = 项目编号:留痕行；客户退公海 = 客户编号
 * 读回来的原文是人写的那句本身（去掉存的时候拼上的前缀、补充说明），指纹按它对
 */
export const 公海标号 = (customerId: string): string => `cust:${customerId}`;
/** 客户页类别小条的页内锚点：公海标无效的确认通知点进来落在它上面 */
export const 类别条锚 = "reason-class";
const 按项目 = { 对象: (id: string) => ({ 实体: "Project", id: id.split(":")[0] }), 链接: (id: string) => `/projects/${id.split(":")[0]}` };
const 读留痕 = async (db: Prisma.TransactionClient, ids: string[], 取: (reason: string | null) => string | null): Promise<[string, 原处][]> => {
  const 号 = new Map(ids.map((s) => [s.split(":")[1], s]));
  const 行 = await 分段查([...号.keys()], (段) => db.projectNodeLog.findMany({ where: { id: { in: 段 } }, select: { id: true, reason: true, project: { select: { customerId: true } } } }));
  return 行.map((r) => [号.get(r.id)!, { 原文: 取(r.reason), 客户: r.project.customerId }]);
};

/** 判无效的三种来处 */
async function 读判无效(db: Prisma.TransactionClient, ids: string[]): Promise<Map<string, 原处>> {
  const 出 = new Map<string, 原处>();
  const 标 = ids.filter((x) => x.startsWith("cust:"));
  const 痕 = ids.filter((x) => !x.startsWith("cust:") && x.includes(":"));
  const 验 = ids.filter((x) => !x.includes(":"));
  if (验.length) {
    for (const r of await 分段查(验, (段) => db.entLeadVerify.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, invalidReason: true, project: { select: { customerId: true } } } }))) 出.set(r.projectId, { 原文: r.invalidReason, 客户: r.project.customerId });
  }
  if (痕.length) for (const [k, v] of await 读留痕(db, 痕, 留痕原文)) 出.set(k, v);
  // 公海标无效的原因只记在那一次的操作记录里：取最近一次
  for (const sid of 标) {
    const 客户 = sid.slice("cust:".length);
    const 批 = (await db.auditLogTarget.findMany({ where: { entity: "Customer", entityId: 客户 }, select: { auditLogId: true } })).map((r) => r.auditLogId);
    const 单 = await db.auditLog.findFirst({ where: { action: "pool-invalid", entityId: 客户 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, at: true, detail: true } });
    const 批里 = await 分段查(批, (段) => db.auditLog.findMany({ where: { action: "pool-invalid", id: { in: 段 } }, orderBy: [{ at: "desc" }, { id: "desc" }], take: 1, select: { id: true, at: true, detail: true } }));
    const 行 = [...(单 ? [单] : []), ...批里].sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1))[0];
    const 原 = (() => { try { return (JSON.parse(行?.detail ?? "null") as { 原因?: string } | null)?.原因 ?? null; } catch { return null; } })();
    出.set(sid, { 原文: 原, 客户 });
  }
  return 出;
}

/** 原文记在操作日志里的几种：sourceId = 单据编号:操作日志编号。客户 = 项目的客户；单据本身是客户时（转让）就是它 */
const 读日志原文 = (键: "原因" | "转让原因", 单据是客户 = false): 来源读法["读"] => async (db, ids) => {
  const 志 = new Map((await 分段查(ids.map((s) => s.slice(s.indexOf(":") + 1)), (段) => db.auditLog.findMany({ where: { id: { in: 段 } }, select: { id: true, entityId: true, detail: true } }))).map((r) => [r.id, r]));
  const 项 = 单据是客户 ? [] : await 分段查([...new Set([...志.values()].flatMap((r) => (r.entityId ? [r.entityId] : [])))], (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }));
  const 客 = new Map(项.map((p) => [p.id, p.customerId]));
  const 出 = new Map<string, 原处>();
  for (const sid of ids) {
    const [单据, 号] = sid.split(":");
    const r = 志.get(号);
    if (!r) continue;
    let 原文: string | null = null;
    try { 原文 = (JSON.parse(r.detail ?? "null") as Record<string, string> | null)?.[键] ?? null; } catch { /* 读不懂的留痕当没有原文 */ }
    出.set(sid, { 原文, 客户: 单据是客户 ? 单据 : (r.entityId && 客.get(r.entityId)) || null });
  }
  return 出;
};
export const 来源登记: Partial<Record<原因来源, 来源读法>> = {
  转让: { 读: 读日志原文("转让原因", true), 对象: (sid) => ({ 实体: "Customer", id: sid.split(":")[0] }), 链接: (id) => `/customers/${id.split(":")[0]}` },
  改发票金额: { 读: 读日志原文("原因"), 对象: (sid) => ({ 实体: "EntProjectInvoice", id: sid.split(":")[0] }), 链接: () => "/projects" },
  撤销回款: { 读: 读日志原文("原因"), 对象: (sid) => ({ 实体: "EntProjectPayment", id: sid.split(":")[0] }), 链接: () => "/projects" },
  作废合同: { 读: 读日志原文("原因"), 对象: (sid) => ({ 实体: "EntProjectContract", id: sid.split(":")[0] }), 链接: () => "/projects" },
  // sourceId = 豁免记录编号
  豁免: {
    读: async (db, ids) => {
      const 行 = await 分段查(ids, (段) => db.entLeadGiveUp.findMany({ where: { id: { in: 段 } }, select: { id: true, reason: true, projectId: true } }));
      const 项 = await 分段查([...new Set(行.map((r) => r.projectId))], (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }));
      const 客 = new Map(项.map((p) => [p.id, p.customerId]));
      return new Map(行.map((r) => [r.id, { 原文: r.reason, 客户: 客.get(r.projectId) ?? null }]));
    },
    对象: (sid) => ({ 实体: "EntLeadGiveUp", id: sid.split(":")[0] }),
    链接: () => "/projects",
  },
  // sourceId = 删除申请行的 id（直接删也记一行）
  删除: {
    读: async (db, ids) => new Map((await 分段查(ids, (段) => db.entDeleteRequest.findMany({ where: { id: { in: 段 } }, select: { id: true, reason: true, customerId: true } }))).map((r) => [r.id, { 原文: r.reason, 客户: r.customerId }])),
    对象: (id) => ({ 实体: "EntDeleteRequest", id }),
    链接: () => "/delete-requests", // delete-request-core 的 删除申请页；那边引着本文件，这里不反引
  },
  判无效: {
    读: 读判无效,
    对象: (id) => (id.startsWith("cust:") ? { 实体: "Customer", id: id.slice("cust:".length) } : 按项目.对象(id)),
    链接: (id) => (id.startsWith("cust:") ? `/customers/${id.slice("cust:".length)}#${类别条锚}` : 按项目.链接(id)),
  },
  终止或丢单: { 读: async (db, ids) => new Map(await 读留痕(db, ids, 丢单原文)), ...按项目 },
  项目退公海: { 读: async (db, ids) => new Map(await 读留痕(db, ids, 拆退回原因)), ...按项目 },
  客户退公海: {
    读: async (db, ids) => new Map((await 分段查(ids, (段) => db.customerPool.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, reason: true } }))).map((r) => [r.customerId, { 原文: 拆退回原因(r.reason), 客户: r.customerId }])),
    对象: (id) => ({ 实体: "Customer", id }),
    链接: (id) => `/customers/${id}`,
  },
  // sourceId = 凭证附件编号
  凭证退回: {
    读: async (db, ids) => {
      const 行 = await 分段查(ids, (段) => db.attachment.findMany({ where: { id: { in: 段 } }, select: { id: true, returnReason: true, projectId: true } }));
      const 项 = await 分段查([...new Set(行.flatMap((r) => (r.projectId ? [r.projectId] : [])))], (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }));
      const 客 = new Map(项.map((p) => [p.id, p.customerId]));
      return new Map(行.map((r) => [r.id, { 原文: r.returnReason, 客户: (r.projectId && 客.get(r.projectId)) || null }]));
    },
    对象: (sid) => ({ 实体: "Attachment", id: sid.split(":")[0] }),
    链接: () => "/projects",
  },
  // sourceId = 发票编号
  发票作废: {
    读: async (db, ids) => new Map((await 分段查(ids, (段) => db.entProjectInvoice.findMany({ where: { id: { in: 段 } }, select: { id: true, voidReason: true, project: { select: { customerId: true } } } }))).map((r) => [r.id, { 原文: r.voidReason, 客户: r.project.customerId }])),
    对象: (sid) => ({ 实体: "EntProjectInvoice", id: sid.split(":")[0] }),
    链接: () => "/projects",
  },
};
/** 类别没有页面和统计在读、也没有改类别入口的：原句和类别行照记，不问 AI、不发确认通知。哪天要读了从这里拿掉，攒下的行会接着归 */
const 没人读的来源: readonly 原因来源[] = ["转让", "豁免", "凭证退回", "发票作废", "改发票金额", "撤销回款", "作废合同", "客户退公海"];
export const 接上的来源 = (): 原因来源[] => (Object.keys(来源登记) as 原因来源[]).filter((x) => !没人读的来源.includes(x));
