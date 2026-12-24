/**
 * 团队版的权限（2026-10-04 用户：「做最极简的权限，老板和业务员即可」；业务员只看自己的 + 公海。2026-10-20 加一档业务主管）。
 *
 *   - **老板** = 建团队的人（中转那边的 owner），本机 User.role = ADMIN：看全部、管成员、改业务配置
 *   - **业务主管** = 老板在设置 → 团队里设的（中转 role = manager），本机 User.role = MANAGER：「看全部，不管人」——
 *     全队客户和跟进都看得到、能改（分配、指派公海、合并重复），不受互看开关影响；这里不限定。
 *     加人、移除、邀请码、互看开关、业务配置、设别人的角色都不归他（界面不给 + 中继拒）
 *   - **业务员** = 其余成员，本机 User.role = SALES：只看自己负责的客户（销售负责人或渠道负责人是自己）和公海里的客户，
 *     以及这些客户的跟进、商机、签约、联系人、计划；操作日志只看自己的
 *
 * 角色不同步（lib/sync/tables.ts 不同步列 User.role），每台按中转的成员名单自己对（lib/sync/client.ts 对齐角色），
 * 谁也不能在自己电脑上把自己改成老板再同步给别人。
 *
 * 拦在 Prisma 这一层（lib/prisma.ts 的 $extends），不在一个个页面里加：读的地方有上百处——列表、详情、搜索、
 * 首页、数据页、AI 的工具、MCP、导出——漏一处就是业务员看到了别人的客户。
 * 只管桌面端本地模式：桌面端的本地服务只有这台电脑的主人一个人在用，「我」是谁不用按请求去认。
 *
 * 端侧隔离分两档（2026-10-13 更新，Sam F2 证据：旧协议下业务员 crm.db 里有老板私客）：
 *   - 旧协议（团队未迁移）：全队复制，这里只是界面/AI 层的过滤，直接打开库文件仍看得到同事的客户；
 *   - v4 范围同步（lib/sync/client.ts 范围一轮，老板迁移完成后）：服务端按归属只下发本人 + 公海的密文，
 *     业务员本机每轮清掉失权副本（lib/sync/scoped-local.ts 清理失权副本）。这里的过滤仍保留，作为第二道防线。
 *   升级前已落到旧设备、手工备份、AI 历史里的资料技术上收不回；对外说法照这个说。
 *
 * 同步自己（推、拉、回放、改身份）和查重要看全部：包在 看全部() 里。
 *
 * **互看**（2026-10-20，客户需求）：老板在设置 → 团队里打开「同事之间互相看得到客户」（存在中继，每轮同步写进 .team.json）。
 * 开着时业务员**读**不再限定客户（列表、详情、搜索、首页、AI 工具、MCP、导出跟着放开，服务端也把全队客户范围下发给他）；
 * **改、删**照旧只限自己的 + 公海；同事的客户下面只许新建跟进（scope-policy 互看可加，服务端同一份规矩）。
 * 未归属联系人、没挂客户的线索、操作日志照旧只看自己的。关掉后服务端目录里没了同事的客户，本机清理失权副本删掉。
 *
 * **企业版**（2026-10-24，私有部署网页）：「按组织架构看客户」规则开着时也走这一层，范围由 lib/enterprise/visibility.ts 按请求算——
 * 我 是一组人（自己 + 实线下属），读 比 我 多出虚线下属那几位；他们的客户只能看，下面什么都不能建（全拦）。
 * 10-31 加「市场成员」：市场 = 按哪几位市场成员放开读（lib/enterprise/market.ts）；他们建的、负责的客户和项目也只能看，同样全拦。
 */
import fs from "node:fs";
import path from "node:path";
import { 全进程上下文 } from "@/lib/process-als";
import { Prisma, type PrismaClient } from "@/generated/prisma";
import { 读 as 读云端凭据 } from "./desktop/cloud";
import { 团队身份id } from "./desktop/me";
import { 互看可加, 范围父表 } from "./sync/scope-policy";
import { 企业版 } from "./enterprise/switch";
import { 分片 } from "./sql-chunk";
import { 去掉已删, 去掉待确认, 在看已删 } from "./enterprise/soft-delete-core";
import { 市场相关客户 } from "./enterprise/market";
import { 停用建项目条件 } from "./enterprise/offboard-creator";
import { 视图写拦, 会写库的SQL, 原文SQL } from "./enterprise/view-as";
import { 记一次写库 } from "./enterprise/pool-count-cache";
import { 核对账放行 } from "./project/recon-scope";
import { 为空或不是我, 创建人客户条件 } from "./enterprise/pool-prev-owner-where";
import { 项目不在公海, 项目在公海 } from "@/lib/project/pool-cond";
import { 按人提成比例键 } from "@/lib/project/commission";

const 不限 = 全进程上下文<true>("看全部");

/** 兼教练在同事的客户下建项目那一笔事务的标记（project-actions.ts 给客户建项目）：客户 = 这位客户，项目 = 这一笔新建的项目（建出来才有） */
export type 教练建事务状态 = { 客户: string; 项目?: string };
const 教练建这笔 = 全进程上下文<教练建事务状态>("教练建项目这笔事务");
/** 开了就在这一段里挂上标记，数据层写入口按它再卡一道（核教练建事务的写）；没开原样跑 */
export function 在教练建事务里<T>(开: boolean, 状态: 教练建事务状态, fn: () => Promise<T>): Promise<T> {
  return 开 ? 教练建这笔.run(状态, async () => await fn()) : fn();
}
const 教练建只许改客户的 = new Set(["lastFollowAt", "custStatus"]);
/**
 * 教练建项目那笔事务里的写再收一道（放开范围只为了新项目、它的首条沟通、这位客户的最近跟进 / 状态重算）：
 * 别的项目（新建的这个除外）、联系人、待办一律拒；客户只许改这一位的最近跟进 / 客户状态、按名下项目重算的分配方式；不许新建 / 删客户
 */
function 核教练建事务的写(model: string, operation: string, args: unknown, 状态: 教练建事务状态): void {
  const where = ((args ?? {}) as { where?: { id?: unknown } }).where;
  const 话 = "这一步只能新建项目和它的首条沟通，不能改别的项目、联系人、待办或客户资料";
  const 拒 = () => { throw new 只读错误(话); };
  const 只这一位 = (id: unknown) => {
    if (id === 状态.客户) return true;
    const 键值 = id && typeof id === "object" ? Object.entries(id) : [];
    const 们 = 键值.length === 1 && 键值[0][0] === "in" ? 键值[0][1] : undefined;
    return Array.isArray(们) && 们.length > 0 && 们.every((x) => x === 状态.客户);
  };
  if (model === "Contact" || model === "Task") return 拒();
  if (model === "Project" && operation !== "create") {
    if (!(["update", "updateMany", "delete", "deleteMany"].includes(operation) && 状态.项目 && where?.id === 状态.项目)) return 拒();
  }
  if (model === "Customer") {
    if (!["update", "updateMany"].includes(operation) || !只这一位(where?.id)) return 拒();
    const data = ((args ?? {}) as { data?: Record<string, unknown> }).data ?? {};
    // 建完项目按名下项目重算客户的分配方式（assign-write.ts 项目变了，1213A-B4）：只放「updateMany 只写这一格」这一种写法，和别的字段一起写照拦
    if (operation === "updateMany" && Object.keys(data).join() === "assignWay") return;
    if (Object.keys(data).some((k) => !教练建只许改客户的.has(k))) return 拒();
  }
}

/**
 * 这一段照常按限定，外面包了 看全部 也一样（11-21）：按某个人的身份（以谁的身份）数「他看得到的」时用，
 * 不然调用方在 看全部 里，数出来的是全部（待分配提醒收件人，lib/project/list.ts 待分配看得到的）
 */
export function 照限定<T>(fn: () => Promise<T>): Promise<T> {
  return (不限 as unknown as { run<R>(v: undefined, f: () => R): R }).run(undefined, async () => await fn());
}

/** 这一段里的查询不加限定（同步、查重、角色对齐） */
export function 看全部<T>(fn: () => Promise<T>): Promise<T> {
  // 在 run 里 await：Prisma 的查询是懒的，拿到 then 才真正发出去——不 await 就跑到 run 外面去了
  return 不限.run(true, async () => await fn());
}

const 系统写这段 = 全进程上下文<true>("系统写");
/** 正在 prisma.$transaction 里（加上限定 包的那层设）：限定层不再用 db 另查，SQLite 只有一条连接 */
const 事务里 = 全进程上下文<true>("限定层事务里");
/**
 * 这一段里的写是系统顺手做的（字典第一次读时建默认项这类），不算谁在改数据：企业版管理员（admin，只读）读页面时照样建得上。
 * 只给这种幂等的种子写用，用户动作别包
 */
export function 系统写<T>(fn: () => Promise<T>): Promise<T> {
  return 系统写这段.run(true, async () => await fn());
}
/** 管理员（admin）只读时，这几张表的写照样放：留痕、自己的 AI 对话、自己的账号（登录改密、改名；别人的账号在设置 action 里按 能改后台设置 拦）、铃铛通知（标已读，只改得到自己那几行）、
 *  撞号台账（查重撞了系统记一笔，也是留痕；11-10）、自己的界面偏好（T-0289，只有 pref-actions.ts 写，存谁的只认会话） */
const 只读也能写 = new Set(["AuditLog", "AiConversation", "AiMessage", "AiProject", "User", "EntNotice", "EntDupeHit", "UserPref"]);
/**
 * 切换视图的写拦：系统写这段**也拦**（11-12 起；原来放行，第一次读字典要建默认项）。
 * 页面渲染时顺手的种子写（字典、角色、异常类别）在切换视图时自己跳过、内存里给默认（dict.ts、project/db.ts；渠道页补主渠道 11-17 已拿掉，改在建渠道时挂），
 * 走到这里的就是漏网的写，一律拒，库里一笔不落
 */
async function 视图拦(动作: string): Promise<void> {
  await 视图写拦(动作);
}
const 主题写这段 = 全进程上下文<true>("主题写");
/**
 * 教练主题的两张表（11-17）：只读角色（销售教练）也要能发主题、回复、关自己的。只认 主题写 包着的写。
 * 录音点评的录音表（11-22，迁移 162）同理：销售教练能传录音，判定在 lib/enterprise/coach-rec.ts，写在 coach-rec-db.ts 里包 主题写
 */
const 主题表 = new Set(["EntCoachTopic", "EntCoachReply", "EntCoachRecording"]);
/**
 * 这一段里写教练主题两张表：已经过了 lib/enterprise/coach-topic.ts 的判定（coach-topic-db.ts 才调），只读角色的写也放。
 * 只放 主题表 那几张；包在里面写别的表照样拦。直接拿 prisma 写这几张表（没包）照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 主题写<T>(fn: () => Promise<T>): Promise<T> {
  return 主题写这段.run(true, async () => await fn());
}
const 结算写这段 = 全进程上下文<true>("结算写");
/**
 * 这一段里写 Project / EntCommission（金额第一刀 1212A-67C）：财务（业务角色是只读管理员）填 / 确认结算、订单阶段补底价、确认当场固定提成。
 * 身份已在 lib/project/settle-write.ts / commission-db.ts 存项目底价 里按 能填结算 判过；只放这两张表，包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 结算写<T>(fn: () => Promise<T>): Promise<T> {
  return 结算写这段.run(true, async () => await fn());
}
const 比例写这段 = 全进程上下文<true>("比例写");
/**
 * 这一段里写 Setting（提成比例那一格）：财务（业务角色是只读管理员）配每人提成比例（T-0697，E-1486 第 4 点 B）。
 * 身份已在 lib/project/commission-db.ts 改按人提成比例 里按 能配每人提成比例 判过；只放 Setting 表里 key = 按人提成比例键 那一个键（按键放行，写别的键照样拦），
 * 包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 比例写<T>(fn: () => Promise<T>): Promise<T> {
  return 比例写这段.run(true, async () => await fn());
}
const 合同写这段 = 全进程上下文<true>("合同写");
/**
 * 这一段里写 EntProjectContract（金额第二刀 A 单）：财务名单里的人（业务角色是只读管理员）录 / 作废多份合同。
 * 身份已在 lib/project/contracts-db.ts 里按 能写合同 判过（项目负责人、系统管理员、财务名单）；只放这一张表，包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 合同写<T>(fn: () => Promise<T>): Promise<T> {
  return 合同写这段.run(true, async () => await fn());
}
const 回款汇率写这段 = 全进程上下文<true>("回款汇率写");
/**
 * 这一段里写 EntProjectPayment（金额第二刀 C 单）：财务名单里的人（业务角色是只读管理员）手填 / 补回款汇率。
 * 身份已在 lib/project/payment-fx-db.ts 里按 能填结算 / 系统管理员 判过、已确认的拒改也在那里；只放这一张表，包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 回款汇率写<T>(fn: () => Promise<T>): Promise<T> {
  return 回款汇率写这段.run(true, async () => await fn());
}
const 凭证写这段 = 全进程上下文<true>("凭证写");
const 凭证表 = new Set(["EntProjectInvoice", "EntProjectPayment", "Attachment"]); // 发票、回款、附件（回款凭证 / 发票附件）
/**
 * 这一段里写发票、回款确认、凭证附件（金额第二刀 B1 单）：财务名单里的人（业务角色是只读管理员）录 / 改 / 作废发票、确认回款、传凭证。
 * 身份已在 lib/project/proof-db.ts 里按 能写发票 / 能传回款凭证 / 能确认回款 判过；只放 凭证表 那三张，包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 凭证写<T>(fn: () => Promise<T>): Promise<T> {
  return 凭证写这段.run(true, async () => await fn());
}
type 财务段 = { 岗位: "财务" | "生产" | "发运"; 项目: readonly string[] };
const 财务板块写这段 = 全进程上下文<财务段>("财务板块写");
/** 财务板块的新表（T-1056）。回款、发票、附件、合同仍走 凭证写 / 合同写，不在这里 */
const 财务板块表 = new Set(["EntProjectFinance", "EntPriceLog", "EntRefund", "EntContractChange", "EntPaymentStage", "EntPaymentAlloc", "EntInvoiceRequest", "EntCustomerBilling", "EntPlatformSettle", "EntPlatformSettleItem", "EntPlatformReceipt", "EntShipment"]);
/** 发货单上各岗位只改自己那几步：能改的列、能改成的状态。发货申请是负责人建的，谁在这一段里都不能新建、不能删 */
const 发货段: Record<财务段["岗位"], { 列: readonly string[]; 状态: readonly string[] }> = {
  财务: { 列: ["status", "verdict", "verdictById", "verdictAt", "verdictReason", "owedAmount", "owedCurrency", "promisedPayAt", "chasedById", "adminDoneById"], 状态: ["已放行", "不同意"] },
  生产: { 列: ["status", "readyById", "readyAt", "adminDoneById"], 状态: ["已备好"] },
  发运: { 列: ["status", "arrangedById", "arrangedAt", "pickupAt", "arrangeNote", "trackingNo", "shippedById", "shippedAt", "adminDoneById"], 状态: ["已安排", "已发货"] },
};
/** 这几张不挂项目（挂客户 / 结算批次）；别的都有 projectId */
const 不挂项目的表 = new Set(["EntCustomerBilling", "EntPlatformSettle", "EntPlatformReceipt"]);
const 改数操作 = new Set(["update", "updateMany", "updateManyAndReturn"]);
const 数运算 = new Set(["set", "increment", "decrement", "multiply", "divide"]);
/** data 里带关联写法（connect / create / update 关联表）：嵌套写不过限定钩子，看表名拦不住 */
const 带嵌套 = (d: Record<string, unknown>) => Object.values(d).some((v) => !!v && typeof v === "object" && !(v instanceof Date) && Object.keys(v).some((k) => !数运算.has(k)));
const 段外话 = "这一步只能改财务板块里自己管的那几项";
/**
 * 财务板块写段里的每一笔写都在这里认（不管业务角色是不是只读）：岗位能写哪张表、哪几列。
 * 财务写挂项目的表只限 按身份写 报上来（并核过看得到）的项目：新建看 projectId，改删把条件并进 where。回传要用的参数。
 */
function 核财务板块写段<T>(段: 财务段, model: string, operation: string, args: T): T {
  const 拒 = () => { throw new 只读错误(段外话); };
  if (!财务板块表.has(model)) {
    // 只读也能写的（日志、通知）和同时包着的凭证写 / 合同写照它们自己的规矩
    if (只读也能写.has(model) || 系统写这段.getStore() || (凭证表.has(model) && 凭证写这段.getStore()) || (model === "EntProjectContract" && 合同写这段.getStore()) || ((model === "EntProjectPayment" || model === "EntFxRate" || model === "EntProjectFx") && 回款汇率写这段.getStore())) return args;
    return 拒();
  }
  const a = (args ?? {}) as { where?: Record<string, unknown>; data?: unknown; create?: Record<string, unknown>; update?: Record<string, unknown> };
  const 新建 = (operation === "upsert" ? [a.create] : operation.startsWith("create") ? [a.data].flat() : []) as Record<string, unknown>[];
  const 改的 = (operation === "upsert" ? [a.update] : 改数操作.has(operation) ? [a.data] : []) as Record<string, unknown>[];
  if ([...新建, ...改的].some(带嵌套)) return 拒();
  if (model === "EntShipment") {
    const 许 = 发货段[段.岗位];
    if (!改数操作.has(operation) || 改的.some((d) => Object.entries(d).some(([k, v]) => v !== undefined && (!许.列.includes(k) || (k === "status" && !许.状态.includes(v as string)))))) return 拒();
  } else if (段.岗位 !== "财务") return 拒();
  if (段.岗位 !== "财务" || 不挂项目的表.has(model)) return args;
  if (新建.some((d) => !段.项目.includes(d.projectId as string)) || 改的.some((d) => d.projectId !== undefined && !段.项目.includes(d.projectId as string))) return 拒();
  return (operation.startsWith("create") ? args : { ...a, where: 并限定(a.where, { projectId: { in: [...段.项目] } }) }) as T;
}
/**
 * 这一段里写财务板块的新表：财务名单、生产管理、发运里业务角色是只读管理员的人也要写得进去。
 * 别直接调，走 lib/project/finance-board/write.ts 的 按身份写（先判身份、核项目再包）；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 财务板块写<T>(岗位: 财务段["岗位"], 项目: readonly string[], fn: () => Promise<T>): Promise<T> {
  return 财务板块写这段.run({ 岗位, 项目 }, async () => await fn());
}
const 加精写这段 = 全进程上下文<true>("加精确认写");
/** 录音加精确认写的三张表：提名、投票、进话术库的那条话术（只读的销售教练勾了「销售教练」确认人后，确认时写这三张） */
const 加精表 = new Set(["EntRecordingStar", "EntRecordingStarVote", "EntScript"]);
/**
 * 这一段里写录音加精确认的三张表：已过 recording-star.ts 我的确认角色 的判定（勾了「销售教练」确认人、负责人在他名单内），只读角色的写也放。
 * 只放 加精表 那几张；包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 加精写<T>(fn: () => Promise<T>): Promise<T> {
  return 加精写这段.run(true, async () => await fn());
}
const 开票写这段 = 全进程上下文<true>("开票写");
/**
 * 这一段里写 Project（只改已开票那三个字段）：只读管理员里「财务的」勾 / 取消已开票（E-593），身份已在 lib/project/invoiced.ts 勾已开票 里判过（能标已开票 / 取消已开票不给）。
 * 只放 Project 一张表；包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 开票写<T>(fn: () => Promise<T>): Promise<T> {
  return 开票写这段.run(true, async () => await fn());
}
const 恢复写这段 = 全进程上下文<true>("恢复写");
/**
 * 这一段里写的是「恢复」：公海回收站恢复无效客户、系统回收站恢复一条（P-删-02：回收站副手可以是只读管理员，他们能看和恢复，彻底删只给系统管理员）。
 * 只给两个入口用（pool/actions.ts 恢复有效客户、soft-delete.ts 恢复），且都在 能恢复 / 能管回收站 判过之后才进；领取、分配、彻底删、别的写不包。
 * 切换视图照样拦（视图拦 在前、不看这里）
 */
export function 恢复写<T>(fn: () => Promise<T>): Promise<T> {
  return 恢复写这段.run(true, async () => await fn());
}
/** 比例写 只放这一个键：where.key（和 upsert 的 create.key）都得是 按人提成比例键；没带键、带的是条件对象（in / startsWith 等）的写一律不放 */
function 是按人提成比例的写(args: unknown): boolean {
  const a = (args ?? {}) as { where?: { key?: unknown }; create?: { key?: unknown } };
  return a.where?.key === 按人提成比例键 && (a.create === undefined || a.create.key === 按人提成比例键);
}
async function 只读拦(db: PrismaClient, model?: string, args?: unknown): Promise<void> {
  if (系统写这段.getStore() || (model && 只读也能写.has(model))) return;
  if (!model && 财务板块写这段.getStore()) throw new 只读错误(段外话); // 裸 SQL 认不出写哪张表
  if (恢复写这段.getStore() || 核对账放行(model)) return;
  if (model === "Project" && 开票写这段.getStore()) return;
  if ((model === "Project" || model === "EntCommission") && 结算写这段.getStore()) return;
  if (model === "Setting" && 比例写这段.getStore() && 是按人提成比例的写(args)) return;
  if (model === "EntProjectContract" && 合同写这段.getStore()) return;
  if ((model === "EntProjectPayment" || model === "EntFxRate" || model === "EntProjectFx") && 回款汇率写这段.getStore()) return; // EntFxRate：取到的汇率进缓存，财务（只读的管理员）点「重取」也要能写
  if (model && 凭证表.has(model) && 凭证写这段.getStore()) return;
  if (model && 财务板块表.has(model) && 财务板块写这段.getStore()) return;
  if (model && 主题表.has(model) && 主题写这段.getStore()) return;
  if (model && 加精表.has(model) && 加精写这段.getStore()) return;
  const 只读 = await 只读的话(db);
  if (只读) throw new 只读错误(只读);
}
/**
 * 这个请求的人是不是只读的管理员：不看 看全部()——那是「查全部」不是「谁都能写」，包在里面的写照样要拦。
 * 不是企业版网页（桌面端、团队版）没有这个角色
 */
async function 只读的话(db: PrismaClient): Promise<string | undefined> {
  if (process.env.DESKTOP_LOCAL === "1" || !企业版()) return undefined;
  return (await (await import("./enterprise/visibility")).企业版范围(db))?.只读;
}

/** 限定成谁：团队版是一个人的 id；企业版是一组人（自己 + 实线下属） */
export type 谁 = string | readonly string[];
/** 谁们 里去掉 一些人（教练范围名单那几位）；去完留着至少原来的第一位以外的人，不会空（本人一定在） */
const 去掉人们 = (w: 谁, 去: readonly string[]): 谁 => (typeof w === "string" ? w : w.filter((x) => !去.includes(x)));
const 等于 = (w: 谁) => (typeof w === "string" ? w : { in: [...w] });

/**
 * 我：业务员本机的 id（老板等 = null）；互看：团队开了同事互看；别人的：只能看的客户（互看时同事负责、不在公海的；
 * 企业版是虚线下属的），拦在它们下面新建。
 * 企业版另有：读 = 看得到谁的客户（比 我 多出虚线下属）；全拦 = 只能看的客户下面跟进也不许建；话 = 挡下时给人看的那句；
 * 线索全看 = 线索按 线索圈 限定（市场管理开着线索分配时要看、要分线索，F9 10-25）：没分的 + 线索圈里的人负责的（11-05 收窄到市场圈）；
 *   没带 线索圈 = 不限定。客户那条线照旧；
 * 市场 = 市场成员（10-31）：读另外放开这几位市场成员相关的客户（创建人、负责人、建过 / 负责项目），只读，别人的 里也有它们；
 * 按线 = 管理员设了业务线（11-02，enterprise/line-viewer.ts）：读另外按这条线放开，where 在范围里算好带下来（这里不认组织）；
 * 市场全看 = 市场管理（11-05 客户定）：本人 + 直属下级建的项目（线索）不管什么状态都看得到（公海、已转、判无效都算），只读
 */
export type 按线读 = { 本人: string; 项目: Record<string, unknown>; 客户: Record<string, unknown> };
/**
 * 条线总管理补「创建人在本线」（P-看-18，用户 11-24）：详情 能看项目 认负责人或创建人在本线，列表原来只按负责人（读）带。
 * 范围里算好带下来（visibility.ts，判定同 line-viewer.ts 本线的项目）：项目 = 本线建的项目 where；客户 = 名下有本线建的项目的客户编号，
 * 过上限是 null，退回 客户条件（按关联写的子查询），裸 SQL 快路回 null 走 Prisma（有市场只读）。只读：只在读里并进去，写照旧只按 我；这些客户在 别人的 里
 */
/**
 * 创建人只读（E-602 / F-058）：自己创建、现由别人负责、不在公海的客户，任何身份的创建人都看得到、只能看（visibility.ts 创建人客户编号）。
 * 名单 = 算好的客户编号，过上限是 null，退回 {creator.userId = 本人, 不在公海}（比名单宽：含负责人是自己下属的，那些本来就看得到，OR 起来一样）。
 * 只放开客户本身、联系人、客户档案（限定条件 的 Customer / Contact 那几张），不放开沟通、计划、线索、合同；项目在客户页项目区另读
 */
export type 创建人客户读 = { 名单: string[] | null; 本人: string; /** 名单过上限时带：本人还在 90 天回避期的那几位，退回的条件里要去掉（T-0796） */ 冷却?: readonly string[]; /** 只因创建人身份看得到的客户（不含组员客户、本线建的）；名单过上限时仍是全的 */ 仅: ReadonlySet<string> };
export type 条线建的读 = { 项目: Record<string, unknown>; 客户: string[] | null; 客户条件: Record<string, unknown> };
/**
 * 原负责人回避（11-03 用户定：原负责人退到公海，他就看不到客户和项目）。范围里算好带下来，钩子里不现查（enterprise/visibility.ts 公海回避of）。
 * E-417 包 2 起认 Customer / Project 的 poolPrevOwnerId 两列（放进公海时写的最近一次放进公海的人）：
 * 客户 = 他放走的公海客户 + 他放回项目所在的公海客户；项目 = 他放回的公海项目 + 他放走的公海客户下面的项目。
 * 名单过上限是 null：退回按列写的条件（和名单同一口径，不再多挡、没有例外），裸 SQL 快路走回 Prisma。没东西要回避的人没有这一项，查询不多任何条件。
 */
export type 公海回避 = { 本人: string; /** E-978 原负责人 90 天冷却的起点：进公海时刻 >= 它的才回避，更早的（满 90 天）放行；名单过上限退回按列写的条件时用 */ 冷却起点?: Date; 客户: string[] | null; 项目: string[] | null; /** 市场成员创建人：自己建的项目不被回避挡（E-855 / E-857） */ 创建人豁免?: boolean };
export type 限定 = {
  我: 谁 | null; 互看: boolean; 别人的: ReadonlySet<string>; /** P-看-01：别人的 里只因「虚线下属（含其实线下属）负责」只读的那几位；只用来拦 Project 新建，其余只读来源不并入 */ 虚线客户?: ReadonlySet<string>; 教练?: boolean; 读?: 谁; 全拦?: boolean; 话?: string; 线索全看?: boolean; 线索圈?: readonly string[]; 市场?: readonly string[]; 按线?: 按线读; 市场全看?: readonly string[];
  /** 市场成员创建的客户被合并走后留下的那家客户编号（E-575，visibility.ts 并入留下客户）：并进 市场相关客户，只读、不在公海 */
  市场并入?: readonly string[];
  /** 市场成员创建的项目被合并走后留下的那个项目编号（visibility.ts 并入留下项目）：并进 看得到的项目 的市场那段，只读、不在公海 */
  市场并入项目?: readonly string[];
  /** 停用（离职）直属下级编号（T-0565，仅市场管理）：他们建的、没交接走的客户 / 项目按条件并进 市场相关客户 / 看得到的项目，只读 */
  停用建?: readonly string[];
  /** 岗位账号（T-1056，visibility.ts 岗位账号空）：受限定的表一条都不给，公海也不给 */
  全空?: true;
  /** 企业版管理员（业务角色 admin，11-01）：看全部、写一律拒，这一句就是拒的时候给人看的话（加上限定 统一拦） */
  只读?: string;
  /** 条线总管理的「创建人在本线」（P-看-18），见 条线建的读 */
  条线建的?: 条线建的读;
  /** 创建人只读（E-602），见 创建人客户读 */
  创建人客户?: 创建人客户读; /** 只因「市场下级（含隔级）建过项目」才看得到的客户（visibility.ts 算原；T-0527）：号码一律藏、沟通只给本人记的 */ 市管建仅?: ReadonlySet<string>;
  /** 创建人读自己建的项目（E-846 / E-857）：只有市场成员有；非市场成员创建人转出后看不到 */
  创建人读?: boolean;
  公海回避?: 公海回避;
  /**
   * 项目组员（V3.5.1）级联看得到的客户编号，范围里算好带下来（enterprise/visibility.ts 组员客户of）：读时并进「看得到」那一句。
   * 不是组员的人没有这一项，查询不多任何条件（11-03 速度闸门：只看公海的人每条读都带组员子查询，客户列表 p95 过线）；
   * 名单过上限是 null：退回按关联写的子查询
   */
  /** 兼教练（P-教练-26）：自己已加入（JOINED）的项目组挂的客户；在这些客户下建项目和非教练组员一样放行（待批申请不算）。只有兼教练才带 */
  教练已入组客户?: ReadonlySet<string>;
  组员客户?: string[] | null;
  /**
   * 组员条件认的人（可见范围修复单 11-24 ②）：项目「点了同意的组员」、组员的客户（名单过上限退回的子查询）、卡点、裸 SQL 快路都只认这一位，
   * 同详情 permissions.ts 能看项目 只认 p.已加入.includes(me.id)——管理者不按下属、虚线下属、条线成员进组认（P-看-01、P-看-08）。
   * 企业版有 我 的分支都带；只看某人带本人 id（P-看-19：自己进组的项目和挂着的客户列表、详情都认，被盯的人进组的不认）。没带的（团队版、只看公海）按 我 认
   */
  本人?: string;
  /**
   * 待分配对本线管理放开（P-转-42，用户 11-21 定）：销售管理、条线总管理读项目时多放这一段——还在待分配、本线（含暂不分配）的新线索
   * （enterprise/await-assign-open.ts 本线放开条件）。只放读，写照旧只按 我；客户不跟着放开。「线索分配」关着、不是这两类的人没有这一项
   */
  待分配放开?: Record<string, unknown>;
  /** 只因「教练范围名单」（coach-scope.ts）才并进 读 的人：跟进计划、待办的负责人那一支不认他们（教练那部分只按客户判），卡点的客户那一支也不认（只按项目负责人判） */
  教练名单?: readonly string[];
  /** 这位教练在收窄中（visibility.ts 标，统计按未收窄范围算 才另算一份；没标的直接用平时那份） */
  教练收窄?: true;
  /** 教练名单那部分在已结束项目上的修正（按结束时的负责人认，coach-scope.ts 教练结项修正）：加 = 补进来、减 = 剔出去的项目编号 */
  教练结项?: { 加: readonly string[]; 减: readonly string[] };
};
/** 全空：平时会加限定的表、合同、回款、财务板块那几张换成查不到任何一条；别的（账号、设置、通知）照旧 */
const 全空条件 = (model: string): Record<string, unknown> | null => (限定条件(model, "__无") || model === "EntProjectContract" || model === "EntProjectPayment" || 财务板块表.has(model) ? { OR: [] } : null);
const 不限定: 限定 = { 我: null, 互看: false, 别人的: new Set() };
/** 待分配对本线管理放开（P-转-42）的新线索：只能看和分配，直接改 / 删读得到、改不到时那一句（不说成「不在了」） */
export const 待分配只能看话 = "改不了：这一条是还在待分配的新线索，你只能看和分配（改、推进、删要先分给负责人），或者已经在别处删了，刷新看看";
const g = globalThis as unknown as { __限定?: 限定 & { 到: number }; __限定刷新?: Promise<限定> };

/** 角色刚对过 / 刚进出团队：别等缓存过期 */
export function 忘掉限定() {
  g.__限定 = undefined;
  g.__限定刷新 = undefined;
}

function 在团队(): boolean {
  const dir = process.env.CRM_DATA_DIR;
  return !!dir && fs.existsSync(path.join(dir, ".team.json"));
}

/** .team.json 里记的互看开关（lib/sync/client.ts 记互看）。读不出 = 关 */
function 团队开了互看(): boolean {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.env.CRM_DATA_DIR ?? "", ".team.json"), "utf8")).互看 === true;
  } catch {
    return false;
  }
}

/**
 * 现在要不要限定、限定成谁：业务员返回本机我的 id，其余（老板、没进团队、网页版、托管版）返回 null。
 * 缓存 3 秒：每条查询都会问一次，不能每次都读库。
 *
 * **到期了先用旧的、后台再认一次**（2026-10-08 发版前审查）：这一句常常落在交互式事务里，
 * 而 SQLite 只开一个连接（lib/sqlite-url.ts）——拿 db 现查要等事务自己放连接，5 秒后事务超时、保存报错。
 * 后台那一查排在事务后面，事务提交了它才跑。忘掉限定() 清空后的那一次仍现查（进出团队、角色刚对过要马上生效），
 * 那是一个请求的第一句查询，在事务外面。
 */
export async function 限定的我(db: PrismaClient): Promise<谁 | null> {
  return (await 现在的限定(db)).我;
}

/**
 * 「看得到哪些客户」用的我（2026-10-20 互看）：开了互看 = null（全队都看得到），否则同 限定的我。
 * 查重、比价这些「看全部取回来再按 看得到() 筛」的地方用它；判「能不能改」照旧用 限定的我
 */
export async function 读的我(db: PrismaClient): Promise<谁 | null> {
  const x = await 现在的限定(db);
  return x.读 ?? (x.互看 ? null : x.我);
}

/**
 * 这位客户只能看、不能改：「加跟进」= 团队版互看时同事负责、不在公海的（还能加跟进）；
 * 「全」= 企业版虚线下属的（跟进也不能加）、市场成员相关的（10-31）、只因进了项目组看得到的（V3.5.1；后两种按 别人的 认，要带 id）。老板、没进团队、自己的、公海的都是 false
 */
export async function 只读客户(db: PrismaClient, c: { id?: string; salesOwnerId: string | null; channelOwnerId?: string | null; pool?: unknown }): Promise<false | "加跟进" | "全"> {
  const { 我, 互看, 读, 市场, 别人的 } = await 现在的限定(db);
  if (!我 || 看得到(c, 我)) return false;
  if (读) return "全";
  // 市场成员相关的、只因进了项目组看得到的（V3.5.1）：只认 别人的（自己负责的项目挂着的客户不算只读，在项目下记沟通）
  if (市场 || !互看) return c.id && 别人的.has(c.id) ? "全" : false;
  return "加跟进";
}

/** 按编号认「这是同事的客户」（互看时只读）：用缓存里的名单，不现查。保存、改一格之前先问，给人话而不是等数据库回找不到 */
export async function 同事的客户(db: PrismaClient, id: string): Promise<boolean> {
  const x = await 现在的限定(db);
  return x.别人的.has(id);
}

/**
 * 兼教练（P-教练-26）：这位客户名下有项目、自己已加入（JOINED）项目组 = 可以在这位客户下建项目（只放这一件，改客户 / 联系人 / 待办 / 沟通 / 转让照拦）。
 * 待批申请、纯教练、别的客户都是 false。和数据层 拦同事客户下新建 用同一份名单，页面按钮、服务端先拦、数据层三处同口径
 */
export async function 教练可建项目(db: PrismaClient, id: string): Promise<boolean> {
  const x = await 现在的限定(db);
  return !!x.教练 && !!x.教练已入组客户?.has(id);
}

/** 只读客户被挡时那一句：企业版虚线下属用 虚线只读话、市场成员相关用 市场只读话，团队版互看用 只读错误 的默认话 */
export async function 只读话(db: PrismaClient): Promise<string> {
  return (await 现在的限定(db)).话 ?? new 只读错误().message;
}

/**
 * 企业版虚线下属的、市场成员相关的客户（只能看，全拦）里，这一批中了哪几位。批量改、删之前先问：
 * 不问的话限定层把它们静静滤掉，界面上报「已不存在 / 已经在别处删掉了」，原因说错（10-25 实测 F4）。
 * 团队版互看不走这里，照原样
 */
export async function 虚线只读的(db: PrismaClient, ids: string[]): Promise<string[]> {
  const x = await 现在的限定(db);
  return x.全拦 ? ids.filter((id) => x.别人的.has(id)) : [];
}

/**
 * 企业版虚线上级看得到虚线下属没转客户的线索（读按负责人放开），改线索却走写的范围、改不动：
 * 线索上的附件（联系人附件 10-28）按同一个口径挡传、删。挂了客户的线索照旧按 同事的客户 认；市场管理全看线索时不挡。
 * 只看 读（虚线）：市场成员那条（10-31）不放开线索，没挂客户的线索照旧只看自己的
 */
export async function 虚线只读线索(db: PrismaClient, l: { ownerId: string | null; customerId: string | null }): Promise<boolean> {
  const x = await 现在的限定(db);
  if (!x.读 || x.线索全看 || !x.我 || l.customerId) return false;
  return !l.ownerId || !(typeof x.我 === "string" ? l.ownerId === x.我 : x.我.includes(l.ownerId));
}

/**
 * 有 我 时改 / 删按哪个范围（加上限定 里写的那一支）：线索全看（市场管理开着线索分配）时线索按 线索圈（没分的 + 圈里的人负责的，读写同一句），
 * 别的照只按 我（不带读放开的虚线、市场、组员）
 */
function 写范围条件(model: string, x: Pick<限定, "我" | "线索全看" | "线索圈" | "公海回避" | "本人"> & { 我: 谁 }): Record<string, unknown> | null {
  if (x.线索全看 && model === "Lead") return x.线索圈 ? { OR: [{ ownerId: null }, { ownerId: { in: [...x.线索圈] } }] } : null;
  return 限定条件(model, x.我, false, undefined, undefined, x.公海回避, undefined, undefined, false, undefined, x.本人);
}

/**
 * 这条线索改不改得了：和改线索（leads/actions.ts saveLead 的 prisma.lead.updateMany）同一道——只读管理员一律拒（只读拦），
 * 再看在不在写的范围里（加上限定 里 Lead 写的那一支：没限定的人只剩原负责人回避，有 我 的走 写范围条件）。
 * 给不经线索表写、却要按「能不能改这条线索」判的地方用（没挂客户的线索附件传、删，P-删-04）。db 传底层 defaultClient
 */
export async function 改得了线索(db: PrismaClient, id: string): Promise<boolean> {
  if (await 只读的话(db)) return false;
  const x = await 现在的限定(db);
  const 条件 = x.我 ? 写范围条件("Lead", { ...x, 我: x.我 }) : x.公海回避 ? 只回避条件("Lead", x.公海回避) : null;
  return (await db.lead.count({ where: 条件 ? { AND: [{ id }, 条件] } : { id } })) > 0;
}

/**
 * 这位客户我改不改得了：和客户页保存（saveFollowUp 最后 tx.customer.update 刷最近跟进）同一道——限定层写 Customer 的那一支（写范围条件）。
 * 市场成员在这位客户下有自己负责的项目时 只读客户 认「不是只读」，可客户本身不在他的写范围，保存会被拒「改不了：这一条在只读的客户下面」。
 * 给不经客户表写、却要和保存对齐的地方用（记沟通框的复制读法，E-843）。db 传底层 defaultClient；不限定的人（老板、没进团队）一律改得了。
 * 只给非公海客户用：公海客户保存是先领再记（领了就是自己的），不走这道写范围核，别拿它判公海客户
 */
export async function 改得了客户(db: PrismaClient, id: string): Promise<boolean> {
  const x = await 现在的限定(db);
  if (!x.我) return true;
  const 条件 = 写范围条件("Customer", { ...x, 我: x.我 });
  return (await db.customer.count({ where: 条件 ? { AND: [{ id }, 条件] } : { id } })) > 0;
}

/** 选中的里有虚线下属的、市场成员相关的客户：挡下时给人看的那句；没有回 null */
export async function 虚线只读挡(db: PrismaClient, ids: string[]): Promise<string | null> {
  const 中 = await 虚线只读的(db, ids);
  if (!中.length) return null;
  const x = await 现在的限定(db);
  // 多选那句跟单选那句（话）说同一个原因（条线总管理说本线、组员说加入的项目……）；话 不是「这是…：只能看」那样的照原来
  const 是 = x.话?.match(/^这是(.+?)：只能看/)?.[1] ?? (x.话?.includes("创建人") ? "你创建的、同事负责的客户" : x.读 && x.市场 ? "虚线下属或市场成员相关的客户" : x.市场 ? "市场成员相关的客户" : "虚线下属的客户");
  return ids.length === 1 ? x.话 ?? "" : `选中的有 ${中.length} 位是${是}：只能看，不能改、不能转、不能删。去掉${中.length > 1 ? "这几位" : "这位"}再试`;
}

/**
 * 这个请求有没有「市场成员相关」的只读放开（10-31）。裸 SQL 的快路（scope-sql.ts、客户关键词分页）只会按负责人算范围，
 * 有它时回 null 让调用方走 Prisma（限定层带着市场那一段）
 */
export async function 有市场只读(db: PrismaClient): Promise<boolean> {
  const x = await 现在的限定(db);
  // 条线建的客户名单过上限（null）：裸 SQL 不另写关联子查询，同样走 Prisma
  // 创建人只读名单过上限（null）同理
  return !!x.全空 || !!x.市场?.length || !!x.市场全看?.length || x.条线建的?.客户 === null || x.创建人客户?.名单 === null;
}

/** 这批客户里哪些「只因创建人身份看得到」（E-602）：沟通 / 最近一句不放开，按它挡（enterprise/customer-follow-feed.ts） */
export async function 仅创建人看得到的(db: PrismaClient, ids: readonly string[]): Promise<Set<string>> {
  const 仅 = (await 现在的限定(db)).创建人客户?.仅;
  return 仅 ? new Set(ids.filter((i) => 仅.has(i))) : new Set();
}

/** 这个请求创建人只读多看得到的客户编号（E-602；裸 SQL 快路自己拼上，见 限定.创建人客户）。没有回 undefined；过上限 null（有市场只读 已让快路回 null） */
export async function 现在的创建人客户(db: PrismaClient): Promise<string[] | null | undefined> {
  return (await 现在的限定(db)).创建人客户?.名单;
}

/** 这个请求条线总管理按「创建人在本线」多看得到的客户编号（P-看-18；裸 SQL 快路自己拼上，见 限定.条线建的）。没有回 undefined；过上限 null（有市场只读 已让快路回 null） */
export async function 现在的条线建的客户(db: PrismaClient): Promise<string[] | null | undefined> {
  return (await 现在的限定(db)).条线建的?.客户;
}

/** 这个请求项目组员级联看得到哪些客户（裸 SQL 快路自己拼上；见 限定.组员客户） */
export async function 现在的组员客户(db: PrismaClient): Promise<string[] | null | undefined> {
  return (await 现在的限定(db)).组员客户;
}

/** 这个请求组员条件认谁（裸 SQL 快路组员名单过上限退回子查询时用；见 限定.本人）：没带 本人 的按 我 认 */
export async function 现在的组员本人(db: PrismaClient): Promise<谁 | null> {
  const x = await 现在的限定(db);
  return x.本人 ?? x.我;
}

/** 这个请求要回避哪些公海客户和项目（裸 SQL 快路自己拼上；见 公海回避） */
export async function 现在的公海回避(db: PrismaClient): Promise<公海回避 | undefined> {
  return (await 现在的限定(db)).公海回避;
}

/**
 * 这个请求「读客户」时限定层并进去的那一句（和 加上限定 里 Customer 的读同一个分支），null = 不限定、全看得到。
 * 给要把「客户看不看得到」写进别的表 where 里的地方用（关联条件里的 customer 不过限定层）：
 * 项目列表按客户名 / 号码 / 客户来源筛时，客户不露的不算中（lib/project/list.ts 露客户条件），总数和分页才能在库里算
 */
export async function 客户读条件(db: PrismaClient): Promise<Record<string, unknown> | null> {
  return 读条件of(db, "Customer");
}

/**
 * 同 客户读条件，「读项目」那一句（和 加上限定 里 Project 的读同一个分支，含待分配对本线管理放开）。
 * 给跨客户按项目滤跟进的地方用（首页 AI search_followups，lib/enterprise/customer-follow-feed.ts 跨客户跟进可见条件）
 */
export async function 项目读条件(db: PrismaClient): Promise<Record<string, unknown> | null> {
  return 读条件of(db, "Project");
}

async function 读条件of(db: PrismaClient, model: "Customer" | "Project"): Promise<Record<string, unknown> | null> {
  const { 我, 读, 互看, 市场, 按线, 公海回避, 组员客户, 市场全看, 待分配放开, 本人, 条线建的, 市场并入, 市场并入项目, 停用建, 创建人客户, 创建人读, 教练名单, 教练结项, 全空 } = await 现在的限定(db);
  if (全空) return 全空条件(model);
  if (!我) return 公海回避 ? 只回避条件(model, 公海回避) : null;
  return 限定条件(model, 读 ?? 我, !读 && 互看, 市场, 按线, 公海回避, 组员客户, 市场全看, false, model === "Project" ? 待分配放开 : undefined, 本人, 条线建的, 市场并入, 市场并入项目, 停用建, 创建人客户, !!创建人读, 教练名单, 教练结项);
}

/**
 * 现在这个人是企业版管理员（admin，只读）：页面渲染时顺手做的写（每天一扫这类）跳过，不然一读就报错。
 * db 要传底层 defaultClient：传带限定的 prisma 时，算范围的查询又走回限定钩子、等自己那份范围，缓存冷着就一直卡住
 */
export async function 只读身份中(db: PrismaClient): Promise<boolean> {
  return !!(await 只读的话(db));
}

export async function 现在的限定(db: PrismaClient): Promise<限定> {
  if (不限.getStore()) return 不限定;
  if (process.env.DESKTOP_LOCAL !== "1") {
    if (!企业版()) return 不限定;
    return (await (await import("./enterprise/visibility")).企业版范围(db)) ?? 不限定;
  }
  // 文件丢失不能等缓存到期，更不能把「认不出我」解释成老板。
  if (在团队() && !读云端凭据()?.accountId) throw new Error("团队身份缺失，请重新登录");
  const 现 = g.__限定;
  if (现 && 现.到 > Date.now()) return 现;
  if (现) {
    void 认一次(db).catch(() => {});
    return 现;
  }
  return 认一次(db);
}

function 认一次(db: PrismaClient): Promise<限定> {
  if (g.__限定刷新) return g.__限定刷新;
  const 票 = { p: undefined as Promise<限定> | undefined };
  const 是这次 = () => g.__限定刷新 === 票.p;
  票.p = (async () => {
    await Promise.resolve(); // 让 票.p 先挂上，下面的「是这次」才认得出
    let 我: string | null = null;
    let 互看 = false;
    let 别人的: ReadonlySet<string> = 不限定.别人的;
    if (在团队()) {
      const 账号 = 读云端凭据()?.accountId;
      if (账号) {
        const u = await 不限.run(true, () => db.user.findUnique({ where: { id: 团队身份id(账号) }, select: { id: true, role: true, active: true } }));
        if (!u || !u.active) throw new Error("团队身份不存在或已停用，请重新登录");
        if (u.role !== "ADMIN" && u.role !== "MANAGER") 我 = u.id;
      }
      // 只拿编号：钩子里不能现查（SQLite 只开一个连接，交互式事务里再查会等到事务超时），新建前按这份判
      if (我 && 团队开了互看()) {
        互看 = true;
        const 我的 = 我;
        // 不用 where NOT(可见客户)：channelOwnerId 是 NULL 时 SQL 里 NOT(… OR NULL …) 算不出真，同事的客户一个都捞不到
        const 全部 = await 不限.run(true, () => db.customer.findMany({ select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } }));
        别人的 = new Set(全部.filter((c) => !看得到(c, 我的)).map((c) => c.id));
      }
    }
    const 新: 限定 = { 我, 互看, 别人的 };
    // 认的过程中被忘掉过（刚进出团队 / 角色刚对过）：这次的结果可能是旧的，不写，下一句再认
    if (是这次()) g.__限定 = { ...新, 到: Date.now() + 3000 };
    return 新;
  })()
    .catch((e) => {
      console.warn("[team-scope] 认不出我：", e?.message ?? e);
      // 有旧的用旧的；一次都没认出来就让这句查询报错——不能悄悄当成「不限定」，业务员会看到全队
      // 只有旧的业务员限定可继续使用；旧的「不限」不能作为身份失败时的退路。
      if (g.__限定?.我 && !/身份不存在或已停用/.test(String(e?.message))) return g.__限定;
      g.__限定 = undefined;
      throw e;
    })
    .finally(() => {
      if (是这次()) g.__限定刷新 = undefined;
    });
  g.__限定刷新 = 票.p;
  return 票.p;
}

/**
 * E-1218（Even 12-11，P-看-08 / P-看-22）：项目组员（不是客户负责人、不是项目负责人）在「跟进计划」页只放他自己名下的待办、计划，
 * 别人在这位客户上建的，他只在客户页里只读看。读范围 限定条件 里组员那一支把整位客户的待办、计划都放给了他（客户页要看），
 * 所以计划页另加这一句收窄：事项负责人是我（本人，用 ownerId 判「自己的」），或客户是 非组员那几支（负责人 / 下属 / 公海 / 市场 / 本线…）看得到的，
 * 或我是这位客户上没进公海的项目的负责人。不是组员的人（组员客户 没有）、个人版 / 团队版、看全部的返回 null，什么都不多加。
 * 只收窄读：写入口照旧（客户事项挡）；客户页、首页 AI、提醒不走这里
 */
export function 组员只看自己条件of(限: 限定): Record<string, unknown> | null {
  const { 我, 读, 互看, 市场, 按线, 公海回避, 组员客户, 市场全看, 本人, 条线建的, 市场并入, 市场并入项目, 停用建, 创建人客户, 创建人读, 教练名单, 教练结项 } = 限;
  if (!我 || 组员客户 === undefined || !本人) return null; // 组员客户 只在企业版范围里才有，不另判企业版
  const 非组员 = 限定条件("Task", 读 ?? 我, !读 && 互看, 市场, 按线, 公海回避, undefined, 市场全看, false, undefined, 本人, 条线建的, 市场并入, 市场并入项目, 停用建, 创建人客户, !!创建人读, 教练名单, 教练结项);
  return { OR: [{ ownerId: 本人 }, ...(非组员 ? [非组员] : []), { customer: { projects: { some: { ownerId: 本人, ...项目不在公海, deletedAt: null } } } }] };
}

/** 这个请求在计划页上要多加的「组员只看自己」那一句（见 组员只看自己条件of）；null = 不加 */
export async function 组员只看自己条件(db: PrismaClient): Promise<Record<string, unknown> | null> {
  return 组员只看自己条件of(await 现在的限定(db));
}

/** 点了同意的组员所在项目（没进回收站）挂的客户 */
export const 组员的客户 = (我: string | { in: string[] }) => ({ projects: { some: { deletedAt: null, members: { some: { userId: 我, inviteStatus: "JOINED" } } } } });
/**
 * 业务员看得到的客户：自己是销售负责人或渠道负责人，或者在公海里（企业版：负责人是这组人里的一位）。
 * 企业版不认渠道负责人（11-04 用户定：销售 = 仅自身作为负责人的数据；企业版界面也不出渠道负责人，导入带进来的渠道负责人不再让人看到别人的客户）。
 * 公海这条留着给「公海」页签；个人列表、「我的客户」另外排掉公海（customers/query.ts）
 */
export const 可见客户 = (我: 谁, 不在公海 = false): Record<string, unknown> => {
  const 或: Record<string, unknown>[] = [{ salesOwnerId: 等于(我) }, ...(企业版() ? [] : [{ channelOwnerId: 等于(我) }]), ...(不在公海 ? [] : [{ pool: { isNot: null } }])];
  return 或.length === 1 ? 或[0] : { OR: 或 };
};

/**
 * 这句客户查询自己已经限死「不在公海」（顶层或 AND 链上有 pool: { is: null } / pool: null；客户列表「客户」页签、窄名单、我的客户……）。
 * 8.5 万客户提速第二轮（11-14）：这时范围里「OR 在公海」那一支恒假，带着它 SQLite 用不上负责人的索引、只能顺着翻页索引扫整表再挑
 * （名下没几位非公海客户的业务员「我的客户」第 1 页 62 ms）。去掉那一支结果集一模一样：(名下 ∨ 公海 ∨ …) ∧ ¬公海 = (名下 ∨ …) ∧ ¬公海。
 * 只认 AND 这一路（顶层的键本来就是 AND），OR / NOT 里的不认；认不出就照原样带着公海那支（tests/scope-not-pool.test.ts 逐身份对拍）
 */
export function 限在非公海(w: unknown): boolean {
  if (!w || typeof w !== "object" || Array.isArray(w)) return false;
  const x = w as Record<string, unknown>;
  const p = x.pool;
  if (p === null) return true;
  if (p && typeof p === "object" && !Array.isArray(p) && Object.keys(p).length === 1 && "is" in p && (p as { is: unknown }).is === null) return true;
  const a = x.AND;
  return Array.isArray(a) ? a.some(限在非公海) : 限在非公海(a);
}

/** 一位客户业务员看不看得到（查重时看全部取回来的行，再按这个判）；企业版不认渠道负责人，同 可见客户 */
export function 看得到(c: { salesOwnerId: string | null; channelOwnerId?: string | null; pool?: unknown }, 我: 谁 | null): boolean {
  if (!我) return true;
  const 是 = (x: string | null | undefined) => !!x && (typeof 我 === "string" ? x === 我 : 我.includes(x));
  return 是(c.salesOwnerId) || (!企业版() && 是(c.channelOwnerId)) || !!c.pool;
}

/**
 * 每个要限定的模型加的那一句 where。互看读 = 开了互看时的读（查、数、汇总）：客户这条线不再限定，
 * 计划 / 待办都挂在客户上、全放开；线索只放开挂了客户的；未归属联系人、操作日志照旧只看自己的。
 * 本人 = 组员条件认的那一位（见 限定.本人）；不传按 谁们 认。条线建的 = 条线总管理补「创建人在本线」（P-看-18），只在读时传
 */
export function 限定条件(model: string, 谁们: 谁, 互看读 = false, 市场?: readonly string[], 按线?: 按线读, 回避?: 公海回避, 组员?: string[] | null, 市场全看?: readonly string[], 不在公海 = false, 待分配放开?: Record<string, unknown>, 本人?: string, 条线建的?: 条线建的读, 市场并入?: readonly string[], 市场并入项目?: readonly string[], 停用建?: readonly string[], 创建人客户?: 创建人客户读, 读创建人 = false, 教练名单?: readonly string[], 教练结项?: { 加: readonly string[]; 减: readonly string[] }): Record<string, unknown> | null {
  const 我 = 等于(谁们);
  // 教练范围名单（E-1220）：待办 / 计划的负责人那支、卡点的客户那支，教练那部分另算（见下面 Task / EntBlocker）
  const 去教练 = 教练名单?.length ? 去掉人们(谁们, 教练名单) : null;
  const 项目我 = 去教练 ? 等于(去教练) : 我;
  const 教练项 = 教练名单?.length ? { 名单: 教练名单, 加: 教练结项?.加 ?? [], 减: 教练结项?.减 ?? [] } : undefined;
  // 组员条件只认本人（11-24 ②）：项目、组员的客户、卡点里「点了同意的组员」那一支
  const 组员人 = 本人 ?? 我;
  if (互看读) {
    switch (model) {
      case "Lead":
        return { OR: [{ ownerId: 我 }, { customerId: { not: null } }] };
      case "AuditLog":
        return { userId: 我 };
      case "UnassignedContact":
        return { ownerId: 我 };
      // 卡点不跟互看放开：同事的客户看得到，卡点还是只给项目上的人（E11）
      case "EntBlocker":
        return 看得到的卡点(我, 可见客户(谁们), undefined, undefined, 组员人);
      case "EntBlockerLog":
      case "EntBlockerClaim":
      case "EntBlockerReasonLink":
        return { blocker: 看得到的卡点(我, 可见客户(谁们), undefined, undefined, 组员人) };
      default:
        return null;
    }
  }
  // 市场成员（10-31）：读另外放开他们相关的客户，客户下面挂的（项目、跟进、联系人……）跟着放开；只在读时传进来，写照旧只按 我
  // 不在公海（只给 Customer 顶层读，见 限在非公海）：「在公海」那一支去掉，回避那段只剩名单（另外两段在公海外恒真）
  const 去公海 = 不在公海 && model === "Customer";
  const 按人: Record<string, unknown>[] = 市场?.length || 停用建?.length ? [可见客户(谁们, 去公海), 市场相关客户(市场 ?? [], 市场并入, 停用建)] : [可见客户(谁们, 去公海)];
  // 企业版项目组员（V3.5.1）：加入的项目级联——读时项目挂的客户（和下面的联系人、沟通……）跟着看得到；写照旧只按 我（不传 组员）。
  // 名单是算好的编号；过上限（null）退回子查询；空名单不加
  if (企业版() && 组员 === null) 按人.push(组员的客户(组员人));
  else if (企业版() && 组员?.length) 按人.push({ id: { in: 组员 } });
  // 条线总管理（P-看-18）：名下有本线建的项目的客户，只读；名单过上限退回关联子查询
  if (企业版() && 条线建的) {
    if (条线建的.客户 === null) 按人.push(条线建的.客户条件);
    else if (条线建的.客户.length) 按人.push({ id: { in: 条线建的.客户 } });
  }
  const 原客户 = 按线 ? { OR: [...按人, 按线.客户] } : 按人.length > 1 ? { OR: 按人 } : 按人[0];
  // 原负责人回避（11-03）：客户这条线全跟着收窄，项目、卡点另外按项目名单收窄
  const 避客 = 回避 ? (去公海 ? 非公海的回避条件(回避) : 回避客户条件(回避)) : null;
  const 避项 = 回避 ? 回避项目条件(回避) : null;
  const 客户 = 避客 ? { AND: [原客户, 避客] } : 原客户;
  // 创建人只读（E-602）：只并进客户、联系人、客户档案这几张；沟通、计划、线索、合同不放开（创建人不看别人的过程数据）。创建的客户不在公海、不是回避的，不过 避客
  const 创建段 = 企业版() && 创建人客户 ? (创建人客户.名单 === null ? 创建人客户条件(创建人客户) : 创建人客户.名单.length ? { id: { in: 创建人客户.名单 } } : null) : null;
  const 带创建 = 创建段 ? { OR: [客户, 创建段] } : 客户;
  // 卡点那一支「看得到这位客户的」：教练那部分只按项目的负责人判（负责人在名单里的项目另有 ownerId 那支），名单里的人的客户不再连带放开别的项目上的卡点
  const 卡点客户 = () => (去教练 ? 限定条件("Customer", 去教练, 互看读, 市场, 按线, 回避, 组员, 市场全看, false, undefined, 本人, 条线建的, 市场并入, 市场并入项目, 停用建, 创建人客户, 读创建人) ?? 带创建 : 带创建);
  switch (model) {
    case "Customer":
      return 带创建;
    case "Contact":
    case "ContactCustomer":
    case "CustomerExtra":
      return { customer: 带创建 };
    case "Task":
    case "FollowPlan": {
      // 教练范围名单（E-1220）：名单里的人自己负责的待办 / 计划不单独放开，只按客户判（客户看得到才看得到）；别的范围的负责人那支照旧
      const 负责人 = 去教练 ? 等于(去教练) : 我;
      // 回避的客户上，负责人还是我的待办、计划也不出（客户都看不到，点进去是空的）
      return 避客 ? { AND: [{ OR: [{ ownerId: 负责人 }, { customer: 原客户 }] }, { customer: 避客 }] } : { OR: [{ ownerId: 负责人 }, { customer: 客户 }] };
    }
    // 线索照旧（10-31 市场成员不放开线索）；按线的（11-02）跟这条线的客户走
    case "Lead":
      {
        const 线索 = { OR: [{ ownerId: 我 }, { customer: 可见客户(谁们) }, ...(按线 ? [{ customer: 按线.客户 }] : [])] };
        // 回避的客户上，负责人还是我的线索也不出；没挂客户的线索和回避无关
        return 避客 ? { AND: [线索, { OR: [{ customerId: null }, { customer: 避客 }] }] } : 线索;
      }
    case "AuditLog":
      return { userId: 我 };
    case "UnassignedContact":
      return { ownerId: 我 };
    // 项目模式 1a（2026-10-23）：项目跟客户走；负责人不是这位客户的销售时，自己负责的项目也看得到；
    // 放在项目公海里的谁都看得到（才能领）。企业版（10-26）：点了同意的组员也看得到，只是邀请着的不算
    case "Project":
      return 看得到的项目(项目我, 客户, 市场, 按线, 避项, 市场全看, 待分配放开, 组员人, 条线建的, 市场并入项目, 停用建, 读创建人, 教练项);
    // 企业版卡点（10-26，11-01 改）：项目负责人、点了同意的组员、看得到这位客户的、认领了的、发布的；
    // 项目放在公海里时卡点不跟着公开（E11：无关的人直连接口也拿不到）
    case "EntBlocker":
      return 看得到的卡点(项目我, 卡点客户(), 按线, 避项, 组员人, 教练项);
    case "EntBlockerLog":
    case "EntBlockerClaim":
    case "EntBlockerReasonLink":
      return { blocker: 看得到的卡点(项目我, 卡点客户(), 按线, 避项, 组员人, 教练项) };
    default:
      return 跟客户走(model, 客户) ?? (跟项目的表.has(model) ? { project: 看得到的项目(项目我, 客户, 市场, 按线, 避项, 市场全看, 待分配放开, 组员人, 条线建的, 市场并入项目, 停用建, 读创建人, 教练项) } : null);
  }
}

/** 挂在客户下面的表：where 怎么挂到客户上。不是这些表回 null */
function 跟客户走(model: string, 客户: Record<string, unknown>): Record<string, unknown> | null {
  switch (model) {
    case "FollowUp":
    case "Opportunity":
    case "Contract":
    case "Contact":
    case "CustomerExtra":
    case "CustomerPool":
    case "CustomerClaim":
    case "CustomerOwnerLog":
    // 企业版联系人挂靠（2026-10-29 P13）：跟挂到的那位客户走
    case "ContactCustomer":
      return { customer: 客户 };
    case "FollowUpSource":
      return { followUp: { customer: 客户 } };
    case "OpportunityClose":
    case "OpportunityMoney":
    case "Quote":
      return { opportunity: { customer: 客户 } };
    case "QuoteLine":
      return { quote: { opportunity: { customer: 客户 } } };
    case "ContractMoney":
    case "ContractOwner":
      return { contract: { customer: 客户 } };
    case "ContractWin":
      return { opportunity: { customer: 客户 }, contract: { customer: 客户 } };
    default:
      return null;
  }
}

/** 挂在项目下面的表。企业版项目关联客户 / 联系人（2026-10-29 P17）也跟项目走——看得到项目就看得到关联了谁 */
const 跟项目的表 = new Set(["ProjectMember", "ProjectNodeLog", "FollowUpProject", "EntFollowUpMeta", "ProjectCustomer", "ProjectContact"]);

/**
 * 他看不到的公海客户（E-417 包 2 起认 poolPrevOwnerId 两列）。名单不过上限：id NOT IN 名单（id 非空，不踩 NULL）。
 * 名单超上限（null）退回按列写：不在公海，或「客户列为空或不是他」（只认客户列，11-27；名下公海项目列是他的不回避客户）。
 * 「不是他」是可空列，NOT (列 = 他) 遇到空值得 NULL、空列的行会被一起挡掉，所以用公共写法 为空或不是我（enterprise/pool-prev-owner-where.ts）；
 * 公海里的客户人人看得到，只有回避挡得掉
 */
function 回避客户条件(避: 公海回避): Record<string, unknown> {
  if (避.客户 === null) {
    return {
      OR: [
        { pool: { is: null } },
        为空或不是我(避.本人),
        ...(避.冷却起点 ? [{ pool: { is: { at: { lt: 避.冷却起点 } } } }] : []),
      ],
    };
  }
  return 避.客户.length ? { NOT: { id: { in: 避.客户 } } } : {};
}

/**
 * 回避客户条件 在「不在公海」的查询里化简：只认客户列：名单那段、名单过上限那段 NOT (在公海 ∧ …) 都恒真，只剩名单那段；
 * 名单空或过上限（null）就什么都不加（null）
 */
function 非公海的回避条件(避: 公海回避): Record<string, unknown> | null {
  return 避.客户?.length ? { NOT: { id: { in: 避.客户 } } } : null;
}

/**
 * 他看不到的项目：他放回的公海项目 + 他放走的公海客户下面的项目（E-417 包 2 起认 poolPrevOwnerId）。
 * 名单不过上限：按项目 id 不留空 NOT，空名单返回 {}。过上限（null）按列写：
 * 「不在公海，或项目列为空或不是他」且「所在客户不在公海 / 已删，或客户列为空或不是他」，同样用 为空或不是我 防空列被挡
 */
function 回避项目条件(避: 公海回避): Record<string, unknown> {
  const 原 = 回避项目条件原(避);
  return 避.创建人豁免 ? { OR: [{ creatorId: 避.本人 }, 原] } : 原;
}
function 回避项目条件原(避: 公海回避): Record<string, unknown> {
  if (避.项目 === null) {
    return {
      AND: [
        { OR: [项目不在公海, 为空或不是我(避.本人), ...(避.冷却起点 ? [{ pooledAt: { lt: 避.冷却起点 } }] : [])] },
        { customer: { OR: [{ pool: { is: null } }, { deletedAt: { not: null } }, 为空或不是我(避.本人), ...(避.冷却起点 ? [{ pool: { is: { at: { lt: 避.冷却起点 } } } }] : [])] } },
      ],
    };
  }
  return 避.项目.length ? { NOT: { id: { in: 避.项目 } } } : {};
}

/**
 * 规则「按组织看客户」关着时（别人一律不限定）原负责人照样回避：不限定别的，只加回避这一段。
 * 跟 限定条件 同一批表；线索没挂客户的不挡（同 限定条件），操作日志、未归属联系人和回避无关
 */
export function 只回避条件(model: string, 避: 公海回避, 不在公海 = false): Record<string, unknown> | null {
  if (不在公海 && model === "Customer") return 非公海的回避条件(避);
  const 客 = 回避客户条件(避);
  const 项 = 回避项目条件(避);
  switch (model) {
    case "Customer":
      return 客;
    case "Task":
    case "FollowPlan":
      return { customer: 客 };
    case "Lead":
      return { OR: [{ customerId: null }, { customer: 客 }] };
    case "Project":
      return 项;
    case "EntBlocker":
      return { project: 项 };
    case "EntBlockerLog":
    case "EntBlockerClaim":
    case "EntBlockerReasonLink":
      return { blocker: { project: 项 } };
    default:
      return 跟客户走(model, 客) ?? (跟项目的表.has(model) ? { project: 项 } : null);
  }
}

function 看得到的项目(我: string | { in: string[] }, 客户: Record<string, unknown>, 市场?: readonly string[], 按线?: 按线读, 避项?: Record<string, unknown> | null, 市场全看?: readonly string[], 待分配放开?: Record<string, unknown>, 组员人: string | { in: string[] } = 我, 条线建的?: 条线建的读, 并入项目?: readonly string[], 停用建?: readonly string[], 读创建人 = false, 教练?: { 名单: readonly string[]; 加: readonly string[]; 减: readonly string[] }) {
  // 自己建的（E-846，不分角色）只在读里有：写（改、删）不带，创建人只读
  if (按线) return { OR: [项目在公海, { members: { some: { userId: 按线.本人, inviteStatus: "JOINED" } } }, 按线.项目, ...(读创建人 ? [{ creatorId: 组员人 }] : [])] };
  if (企业版()) {
    // 11-01 只认业务角色（lib/enterprise/permissions.ts 能看项目）：企业版项目不再跟客户走——
    // 负责人是自己（或实线 / 虚线下属，范围已按业务线筛过）、在公海、自己点了同意进的组（只认本人，11-24 ②：下属进组的同 详情不露）；市场成员看自己负责的、
    // 自己建的且负责人不为空（不在公海）的项目（只读，11-04 用户定：市场成员 = 自身为创建人且负责人不为空的数据）。
    // 同一位客户下同事负责的项目看不到
    // 自己建的（不分角色，E-846，同详情 能看项目；只认本人，不跟下属链走，和组员同一个 组员人）：只读，进公海后也在
    // 教练名单那部分（E-1220）：名单里的人现在负责的算，已结束的项目按结束时的负责人认（加 = 结束时在名单、现在转走了；减 = 现在在名单、结束时不在）
    const 教练段 = 教练项段(教练);
    const 或: Record<string, unknown>[] = [{ ownerId: 我 },  ...教练段, ...(读创建人 ? [{ creatorId: 组员人 }] : []), 项目在公海, { members: { some: { userId: 组员人, inviteStatus: "JOINED" } } }];
    // 本人是创建人只给市场成员（E-857 / E-861）：不是市场成员（读创建人 假）时「建的」这一支把本人剔掉（只看某人带的 市场 = 本人 + 那个人，本人自建不算）
    const 市场建 = 市场?.filter((x) => 读创建人 || typeof 组员人 !== "string" || x !== 组员人);
    if (市场?.length) 或.push({ ownerId: { in: [...市场] } }, { creatorId: { in: [...(市场建 ?? [])] }, ...项目不在公海, ownerId: { not: "" } });
    // 市场成员建的项目被合并走后留下的那个（E-575 同类，P-看-05 跟着合并走）：视同自己建的、已有负责人，不在公海；只读，撤回合并即消失
    if (市场?.length && 并入项目?.length) 或.push({ id: { in: [...并入项目] }, ...项目不在公海 });
    if (停用建?.length) 或.push(...停用建项目条件(停用建));
    // 市场管理（11-05 客户定）：本人 + 直属下级建的，不管在公海、已转给销售还是判了无效
    if (市场全看?.length) 或.push({ creatorId: { in: [...市场全看] } });
    // 待分配对本线管理放开（P-转-42）：只在读里有（写走 限定条件 不带这一项）
    if (待分配放开) 或.push(待分配放开);
    // 条线总管理（P-看-18）：创建人在本线的，同详情 能看项目 的 本线的项目；只在读里有
    if (条线建的) 或.push(条线建的.项目);
    // 原负责人回避（11-03）：挡在整段外面，他自己是组员、下属负责的也不例外——不在公海了才从名单里出来
    return 避项 ? { AND: [{ OR: 或 }, 避项] } : { OR: 或 };
  }
  return { OR: [{ ownerId: 我 }, { customer: 客户 }, 项目在公海] };
}

/** 教练名单那部分在项目上的条件（看得到的项目、看得到的卡点共用）：名单里的人现在负责的 − 减 + 加（已结束的按结束时的负责人认） */
function 教练项段(教练?: { 名单: readonly string[]; 加: readonly string[]; 减: readonly string[] }): Record<string, unknown>[] {
  const 段们: Record<string, unknown>[] = [];
  if (!教练) return 段们;
  const 名单们: Record<string, unknown>[] = [];
  const 减们: Record<string, unknown>[] = [];
  for (const 段 of 分片(教练.名单)) 名单们.push({ ownerId: { in: 段 } });
  for (const 段 of 分片(教练.减)) 减们.push({ id: { notIn: 段 } });
  段们.push({ AND: [{ OR: 名单们 }, ...减们] });
  for (const 段 of 分片(教练.加)) 段们.push({ id: { in: 段 } });
  return 段们;
}

function 看得到的卡点(我: string | { in: string[] }, 客户: Record<string, unknown>, 按线?: 按线读, 避项?: Record<string, unknown> | null, 组员人: string | { in: string[] } = 我, 教练?: { 名单: readonly string[]; 加: readonly string[]; 减: readonly string[] }) {
  const 项目 = 按线
    ? { OR: [{ AND: [项目不在公海, 按线.项目] }, { members: { some: { userId: 按线.本人, inviteStatus: "JOINED" } } }] }
    : { OR: [{ ownerId: 我 }, ...教练项段(教练), { customer: 客户 }, { members: { some: { userId: 组员人, inviteStatus: "JOINED" } } }] };
  // 11-01 起没有处理人，认领人一人一行（claims）；角色「可看全部」、直属上级在 lib/project/blocker.ts 里另算（那边绕开这层）
  const 卡点 = { OR: [{ claims: { some: { userId: 我 } } }, { creatorId: 我 }, { project: 项目 }] };
  return 避项 ? { AND: [卡点, { project: 避项 }] } : 卡点;
}

/** 带 where 的操作。create / upsert 不限（新建的本来就是自己的；upsert 限了会在别人的行上再建一条） */
export const 限定的操作 = new Set([
  "findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany",
  "count", "aggregate", "groupBy",
  "update", "updateMany", "updateManyAndReturn", "delete", "deleteMany",
]);

type 查询参数 = Record<string, unknown>;
const 关系们 = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m.fields.filter((f) => f.kind === "object")]));
function 并限定(where: unknown, 条件: 查询参数): 查询参数 {
  const w = (where ?? {}) as 查询参数;
  const 旧 = w.AND ? (Array.isArray(w.AND) ? w.AND : [w.AND]) : [];
  return { ...w, AND: [...旧, 条件] };
}

/** Prisma 扩展只拦顶层操作：关联列表、可空关联和关联计数也必须补同一范围。互看时带出来的关联都是读，按读放开 */
function 限定关联(model: string, args: 查询参数, 条件of: (model: string) => Record<string, unknown> | null): 查询参数 {
  const 关系 = 关系们.get(model) ?? [];
  const out = { ...args };
  for (const 模式 of ["include", "select"] as const) {
    const 原 = args[模式];
    if (!原 || typeof 原 !== "object") continue;
    const 选 = { ...原 } as 查询参数;
    for (const f of 关系) {
      const v = 选[f.name];
      if (!v) continue;
      let a = 限定关联(f.type, v === true ? {} : v as 查询参数, 条件of);
      const 条件 = 条件of(f.type);
      // Prisma 允许列表与可空单关联带 where；必填关联由父模型的限定保证。
      if (条件 && (f.isList || !f.isRequired)) a = { ...a, where: 并限定(a.where, 条件) };
      选[f.name] = a;
    }
    if (选._count) {
      const 计数 = 选._count === true ? {} : 选._count as 查询参数;
      const 原计数 = 计数.select as 查询参数 | undefined;
      const 列 = 原计数 ?? Object.fromEntries(关系.filter((f) => f.isList).map((f) => [f.name, true]));
      const 数 = { ...列 };
      for (const f of 关系.filter((f) => f.isList)) {
        const v = 数[f.name];
        const 条件 = 条件of(f.type);
        if (!v || !条件) continue;
        const a = v === true ? {} : v as 查询参数;
        数[f.name] = { ...a, where: 并限定(a.where, 条件) };
      }
      选._count = { ...计数, select: 数 };
    }
    out[模式] = 选;
  }
  return out;
}

/** 写库：前后各记一次写库版本（见 enterprise/pool-count-cache.ts） */
function 写着<T>(fn: () => Promise<T>): Promise<T> {
  记一次写库();
  return fn().finally(记一次写库);
}

/** 只读的那几种（查、数、聚合、分组）：「不在公海」化简只用在这些上，改 / 删照原样 */
const 读操作 = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy"]);
const 写操作 = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany"]);
const 新建操作 = new Set(["create", "createMany", "createManyAndReturn", "upsert"]);
const 单条改删 = new Set(["update", "delete"]);

/** 互看时改 / 删 / 在同事的客户下新建被挡（不在了() 认 code，给人看 message） */
export class 只读错误 extends Error {
  code = "CRM_READONLY";
  constructor(message = "这是同事的客户：只能看和加跟进。改资料、删除、转交请找负责人或老板") {
    super(message);
  }
}

/** 新建的行挂在哪位客户下：直接带 customerId / connect 的那几张表（商机下面的报价等更深的，靠界面不给入口 + 服务端拒收） */
function 挂的客户(d: unknown): string | null {
  const x = d as { customerId?: unknown; customer?: { connect?: { id?: unknown } } } | null;
  const id = x?.customerId ?? x?.customer?.connect?.id;
  return typeof id === "string" ? id : null;
}
function 拦同事客户下新建(model: string, operation: string, args: 查询参数, 别人的: ReadonlySet<string>, 全拦 = false, 话?: string, 教练 = false, 虚线客户?: ReadonlySet<string>, 教练已入组客户?: ReadonlySet<string>) {
  // 只管会同步、挂在客户下面的表（收藏、AI 对话这些只在本机，随便建）；企业版虚线下属的客户下面跟进也不许建
  // 兼教练（E-821）：读到全部、写只在别的角色那一圈，同事客户下连项目也不能直接建（数据层，AI / MCP / server action 都过这里）
  // 虚线上级（P-看-01 虚线下属只读，12-11 总控定）：纯销售管理在虚线下属负责的客户下也不能直接建项目（#699）；只拦 虚线客户（虚线下属及其实线下属负责的那批），市场成员 / 组员（非教练）不受影响
  if ((!范围父表[model] && !((教练 || !!虚线客户?.size) && model === "Project")) || (!全拦 && 互看可加.has(model))) return;
  const 数据 = operation === "upsert" ? [args.create, args.where] : Array.isArray(args.data) ? args.data : [args.data];
  for (const d of 数据) {
    const c = 挂的客户(d);
    // Project 不在 范围父表：兼教练拦全部只读客户，其余只拦虚线下属那批（其他只读来源——组员、线建、创建人、市场、兼管理员的读=全员——保持原行为不拦）
    const 拦 = model === "Project" && !范围父表[model] && !教练 ? 虚线客户 : 别人的;
    // 兼教练已加入该客户名下项目的项目组：建项目按项目组员算（P-教练-26），其余表、其余客户照拦
    if (c && 拦?.has(c) && !(教练 && model === "Project" && 教练已入组客户?.has(c))) throw new 只读错误(话);
  }
}
const 推 = globalThis as unknown as { __推送计时?: ReturnType<typeof setTimeout> };

/**
 * 「这是同步自己那一轮里的写」（回放别人的改动）。2026-10-04 多台实测脚本抓到：原来用一个全进程共用的 __同步中 标记，
 * 同步那一轮跑着的时候，**用户自己**写的也被当成回放、一条推送都不排——同事最长十几秒才看到。
 * 换成异步上下文：只有在 在同步里() 里面发生的写才不算（lib/sync/client.ts 同步一轮 用它包住 跑一轮）
 */
const 同步这一轮 = 全进程上下文<true>("在同步里");
export function 在同步里<T>(fn: () => Promise<T>): Promise<T> {
  return 同步这一轮.run(true, async () => await fn());
}

/**
 * 一改完就推（2026-10-04 五人实测：写的那台要等自己的下一轮才推，看的那台再等它的下一轮才拉，平均十几秒）。
 * 本机在团队里、有人写了库：1.5 秒后（连着改只算一次）推一下，同事那边下一次拉就看得到。
 * 同步自己回放时写的不算（在同步里()），不然收一轮又推一轮。
 * 到点时上一轮还没跑完：推一下() 记「欠一轮」，那一轮结束马上补一轮——原来直接复用那一轮，而它早推完了，这次的改动就被吞了
 */
function 改完推一下() {
  if (process.env.DESKTOP_LOCAL !== "1" || 同步这一轮.getStore() || !在团队()) return;
  clearTimeout(推.__推送计时);
  推.__推送计时 = setTimeout(() => {
    void import("./sync/client").then((m) => m.推一下()).catch(() => undefined);
  }, 1500);
  推.__推送计时.unref?.();
}

/** 给一个客户端套上业务员限定（lib/prisma.ts 用；测试拿拷出来的库套同一层） */
export function 加上限定(db: PrismaClient): PrismaClient {
  const c = db.$extends({
    query: {
      // 裸 SQL 绕得过模型层：切换视图期间 $executeRaw* 一律拒，$queryRaw* 原文会写库的也拒（M-权限-08）
      // 管理员（admin）只读也在这一层拦（只读拦）
      async $executeRaw({ args, query }) {
        if (企业版()) await 视图拦("$executeRaw");
        if (企业版()) await 只读拦(db);
        return 写着(() => query(args));
      },
      async $executeRawUnsafe({ args, query }) {
        if (企业版()) await 视图拦("$executeRawUnsafe");
        if (企业版()) await 只读拦(db);
        return 写着(() => query(args));
      },
      async $queryRaw({ args, query }) {
        const 写 = 会写库的SQL(原文SQL(args));
        if (企业版() && 写) await 视图拦("$queryRaw");
        if (企业版() && 写) await 只读拦(db);
        return 写 ? 写着(() => query(args)) : query(args);
      },
      async $queryRawUnsafe({ args, query }) {
        const 写 = 会写库的SQL(原文SQL(args));
        if (企业版() && 写) await 视图拦("$queryRawUnsafe");
        if (企业版() && 写) await 只读拦(db);
        return 写 ? 写着(() => query(args)) : query(args);
      },
      $allModels: {
        async $allOperations({ model, operation, args: 原参数, query }) {
          // 企业版切换视图（M-权限-08）：总管理员以别人的视图查看期间，服务端一律只读
          if (写操作.has(operation) && 企业版()) await 视图拦(`${model}.${operation}`);
          // 企业版管理员（admin，11-01）：看全部、任何写都拒——客户、项目、线索、沟通、待办、卡点、设置、分配、删除、导入都走这里
          if (写操作.has(operation) && 企业版()) await 只读拦(db, model, 原参数);
          const 财务段中 = 写操作.has(operation) && 企业版() ? 财务板块写这段.getStore() : undefined;
          if (财务段中) 原参数 = 核财务板块写段(财务段中, model, operation, 原参数);
          if (写操作.has(operation)) { const 教练状态 = 教练建这笔.getStore(); if (教练状态) 核教练建事务的写(model, operation, 原参数, 教练状态); }
          if (写操作.has(operation)) 改完推一下();
          // 写库版本前后各加一次（公海分组计数的短时缓存认它作废，enterprise/pool-count-cache.ts）：写着的时候开始读、读到旧数的那份也作废
          if (写操作.has(operation)) 记一次写库(model);
          // 企业版软删（P9）：回收站里的统一滤掉，比业务员范围先算（老板也看不到删了的，除非在 看已删() 里）
          const args = (企业版() ? (!在看已删() ? 去掉已删(model, operation, 原参数) : 去掉待确认(model, operation, 原参数)) : 原参数) as typeof 原参数;
          const { 我, 互看, 别人的, 虚线客户, 教练, 教练已入组客户, 读, 全拦, 话, 线索全看, 线索圈, 市场, 按线, 公海回避, 组员客户, 市场全看, 待分配放开, 本人, 条线建的, 市场并入, 市场并入项目, 停用建, 创建人客户, 创建人读, 教练名单, 教练结项, 全空 } = await 现在的限定(db);
          if (全空) {
            const a = 限定关联(model, (args ?? {}) as 查询参数, 全空条件);
            // 岗位账号过了 按身份写 的更新要改得到自己那一步，不能被全空条件挡成 0 行
            const 条件 = 限定的操作.has(operation) && !(财务段中 && 财务板块表.has(model)) ? 全空条件(model) : null;
            const q0 = query((条件 ? { ...a, where: 并限定(a.where, 条件) } : a) as typeof args);
            return 写操作.has(operation) ? q0.finally(() => 记一次写库(model)) : q0;
          }
          if (!我) {
            if (!公海回避) return 写操作.has(operation) ? query(args).finally(() => 记一次写库(model)) : query(args);
            // 规则关着（别人都不限定）：只加原负责人回避这一段，读写都挡
            const 条件of = (m: string) => 只回避条件(m, 公海回避);
            const a = 限定关联(model, (args ?? {}) as 查询参数, 条件of);
            const 条件 = 限定的操作.has(operation) ? (读操作.has(operation) && 限在非公海(a.where) ? 只回避条件(model, 公海回避, true) : 条件of(model)) : null;
            const q0 = query((条件 ? { ...a, where: 并限定(a.where, 条件) } : a) as typeof args);
            return 写操作.has(operation) ? q0.finally(() => 记一次写库(model)) : q0;
          }
          // 有只读的客户：团队版互看、企业版虚线下属、市场成员相关（10-31）、待分配对本线管理放开的新线索（P-转-42，读得到改不到）。
          // 读谁 / 读互看 = 查、数、带出来的关联按哪个范围放开
          const 有只读 = 互看 || !!读 || !!市场 || !!市场全看 || !!待分配放开 || !!条线建的 || !!创建人客户 || 别人的.size > 0;
          const 读谁 = 读 ?? 我;
          const 读互看 = !读 && 互看;
          if (有只读 && 新建操作.has(operation)) 拦同事客户下新建(model, operation, (args ?? {}) as 查询参数, 别人的, 全拦, 话, 教练, 虚线客户, 教练已入组客户);
          // 只读的客户这一张：一眼认得出，不用等数据库回「找不到」
          if (有只读 && model === "Customer" && 单条改删.has(operation)) {
            const id = ((args ?? {}) as { where?: { id?: unknown } }).where?.id;
            if (typeof id === "string" && 别人的.has(id)) throw new 只读错误(话);
          }
          // 带出来的关联都是读：市场那段跟着放开。写（改、删）照旧只按 我，市场相关的改不到
          const a = 限定关联(model, (args ?? {}) as 查询参数, (m) => 限定条件(m, 读谁, 读互看, 市场, 按线, 公海回避, 组员客户, 市场全看, false, 待分配放开, 本人, 条线建的, 市场并入, 市场并入项目, 停用建, 创建人客户, !!创建人读, 教练名单, 教练结项));
          const 线索放 = 线索全看 && model === "Lead";
          const 条件 = !限定的操作.has(operation) ? null : 线索放 || 写操作.has(operation) ? 写范围条件(model, { 我, 线索全看, 线索圈, 公海回避, 本人 }) : 限定条件(model, 读谁, 读互看, 市场, 按线, 公海回避, 组员客户, 市场全看, model === "Customer" && 限在非公海(a.where), 待分配放开, 本人, 条线建的, 市场并入, 市场并入项目, 停用建, 创建人客户, !!创建人读, 教练名单, 教练结项);
          // 原来的 where 原样摊开、条件并进 AND：findUnique / update / delete 要求唯一键留在最外层
          const q0 = query((条件 ? { ...a, where: 并限定(a.where, 条件) } : a) as typeof args);
          const q = 写操作.has(operation) ? q0.finally(() => 记一次写库(model)) : q0;
          if (!有只读 || !条件 || !单条改删.has(operation)) return q;
          try {
            return await q;
          } catch (e) {
            // 读得到、改不到：多半是只读客户下面的那一条（也可能真在别处删了）
            if ((e as { code?: string } | null)?.code === "P2025") {
              // 只因待分配放开才算「有只读」的（销售管理、条线总管理没别的只读范围）：只读的只有那几条项目和挂在项目上的，别的表照旧原样抛
              const 只因待分配 = !!待分配放开 && !互看 && !读 && !市场 && !市场全看 && !条线建的 && 别人的.size === 0;
              if (只因待分配 && model !== "Project" && !跟项目的表.has(model)) throw e;
              // 要说「待分配的只能看和分配」之前，先按读范围数一下这一条（#392 审查）：数不到 = 真不在了、或本来就看不到（不是放开的那条），原样抛，
              // 免得没有可分配的也提示「只能分配」。交互式事务里不数（SQLite 只开一条连接，事务外再查要等到事务超时），照旧直接提示
              if (!市场 && !读 && !话 && 待分配放开 && !事务里.getStore()) {
                const 读条件 = 限定条件(model, 读谁, 读互看, 市场, 按线, 公海回避, 组员客户, 市场全看, false, 待分配放开, 本人, 条线建的, 市场并入, 市场并入项目, 停用建, 创建人客户, !!创建人读, 教练名单, 教练结项);
                const 表 = (db as unknown as Record<string, { count?: (x: unknown) => Promise<number> }>)[model[0].toLowerCase() + model.slice(1)];
                const 有 = 表?.count ? await 表.count({ where: 读条件 ? 并限定(a.where, 读条件) : a.where }).catch(() => 1) : 1;
                if (!有) throw e;
              }
              throw new 只读错误(
                市场 ? "改不了：这一条在只读的客户下面（虚线下属或市场成员相关的，只能看），或者已经在别处删了，刷新看看"
                : 读 ? "改不了：这一条在虚线下属的客户下面（只能看），或者已经在别处删了，刷新看看"
                : 话 ? "改不了：这一条在只读的客户下面（只能看），或者已经在别处删了，刷新看看"
                : 待分配放开 ? 待分配只能看话
                : "改不了：这一条在同事的客户下面（只能看和加跟进），或者已经在别处删了，刷新看看",
              );
            }
            throw e;
          }
        },
      },
    },
  }) as unknown as PrismaClient;
  // 交互式事务占着连接（SQLite 只有一条）。范围缓存是冷的（刚改完组织、刚换人）时，事务里第一条查询
  // 要拿 db 现算范围，等的正是事务手里那条连接，15 秒后超时。开事务之前先把范围算好
  return new Proxy(c, {
    get(t, prop) {
      const v = Reflect.get(t, prop);
      if (prop !== "$transaction" || typeof v !== "function") return v;
      return async (...a: unknown[]) => {
        await 现在的限定(db).catch(() => {});
        // 看全部() 里开事务：上面那句直接回不限定、没算真身的范围，管理员只读拦要的那份也先算好
        await 只读的话(db).catch(() => {});
        // 交互式事务里的写一做完就加了写库版本，可事务还没提交：这期间别人读到的提交前旧数会带着新版本号进公海分组缓存。
        // 事务结束（提交或回滚）再记一次，那份就作废（enterprise/pool-count-cache.ts）。数组式的同样收尾，多记一次无妨
        try {
          // 标上「在事务里」：限定层里要另查一句的（待分配只读提示前的数一下）看到它就不查，免得等事务手里那条连接
          return await 事务里.run(true, () => (v as (...x: unknown[]) => Promise<unknown>).apply(t, a));
        } finally {
          记一次写库();
        }
      };
    },
  });
}
