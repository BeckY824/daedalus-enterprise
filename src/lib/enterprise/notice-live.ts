/**
 * 总原则：宁可少标，不可误标。一条消息只有它说的事全部了结才算已办；结果类消息一律只看；拿不准就只看。
 * 消息现况（12-26）：消息不另存「办没办」，每次读时按那件事现在的状态判，所以在首页、待办、项目页、飞书、别人那里办的都一样算。
 * 只读、不写库、不加表列。认不出是哪件事的一律「只看」，不猜。状态类并成一句，一页 30 条不逐条查（这一页真有哪类才查哪类）。
 * 话里只有状态词，不带客户名（名字打码不用再过一遍）。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { calendarDay } from "@/lib/schedule-date";
import { dayjs } from "@/lib/utils";
import { 合并行键前缀, 到期计划了结, 到期下一步了结 } from "./due-notice";
import { 到期记号键前缀 } from "./notify";
import { 财务合并行式, 财务要办的提醒 } from "@/lib/project/finance-board/remind-live";
import { 删除申请状态 } from "./delete-request-core";
import { 异议待裁定, 异议待手工退回 } from "./objection-core";
import { 入组申请状态, 申请已过期 } from "@/lib/project/db";
import { 各人待认领数 } from "@/lib/project/pending-claim-db";
import { 读比价汇率 } from "@/lib/project/finance-board/price-words";
import { 已回复的, 回复提醒时刻, 回复提前分钟 } from "./reply-notice";
import { 分堆, 认在等的, 回执窗毫秒, 申请动作, 驳回动作 } from "./restore-request";
import { 状态 as 划转状态 } from "./legacy-transfer";
import { 待核取消们 } from "@/lib/project/finance-board/cancel-pending";
import { 平台待核取消们, 待确认退货们 } from "@/lib/project/finance-board/platform-todo";
import { 还等重提的 } from "@/lib/project/finance-board/invoice-ask-again";
import { 退回凭证现况 } from "@/lib/project/finance-board/proof-return-live";
import { 能办 } from "./finance-people";
import { 读组织 } from "./org";
import { 能判待判定 } from "@/lib/project/commission-db";
import { 在职负责人或上级, 是系统管理员of } from "./org-core";
import { 能处理 } from "./share-confirm-who";
import { 已取消项目 } from "@/lib/project/finance-board/states";
import { 丢了 } from "@/lib/project/finance-board/change-guard";
import { 关着办不了, 财务关着话 } from "./finance-off";
import { 审批发运现况, 审批发运键式 } from "./notice-live-ship";
import { 交接指定现况, 交接指定键式 } from "./notice-live-hand";
import { 发货旧的, 财务事现况, 财务事键式 } from "./notice-live-money";

export type 消息现况 = { 态: "要办" | "已办" | "只看"; 话?: string };

const 只看: 消息现况 = { 态: "只看" };
const 要办: 消息现况 = { 态: "要办" };
const 已办 = (话: string): 消息现况 => ({ 态: "已办", 话 });

/** 一张状态表：还停在待办状态 = 要办；别的状态 = 已办（别人办的统一说「已处理」，自己办的说结果） */
const 按状态 = (r: { status: string; by?: string | null } | undefined, 待: string, meId: string, 话: Record<string, string> = {}): 消息现况 =>
  !r ? 已办("已处理") : r.status === 待 ? 要办 : 已办(r.by && r.by !== meId ? "已处理" : 话[r.status] ?? "已处理");

type 到期条 = { 到期: boolean; 型: string; id: string; 日: string };
const 到期键式 = /^(?:dueitem:)?(due|overdue):(plan|next):(.+):(\d{4}-\d{2}-\d{2})$/;
const 解到期 = (k: string): 到期条 | null => {
  const m = 到期键式.exec(k);
  return m ? { 到期: m[1] === "due", 型: m[2], id: m[3], 日: m[4] } : null;
};

/** 单件事的键 → [事, 编号, 第二段] */
const 键式: readonly (readonly [string, RegExp])[] = [
  ["放回", /^release-cap:([^:]+)$/],
  ["删除", /^delete-request:([^:]+)$/],
  ["分错线", /^line-fix(?:-remind)?:([^:]+)$/],
  ["划转", /^legacy-transfer:([^:]+)$/],
  ["异议", /^objection(?:-remind)?:([^:]+)(?::\d+)?$/],
  ["手退", /^objection-hand:([^:]+)$/],
  ["交接", /^handover:([^:]+):发起$/],
  ["合并", /^merge-req:([^:]+):收到$/], // 同意 / 结束 / 升级是结果和告知，只看
  ["共享", /^share-confirm:(?:ask|remind):([^:]+)/],
  ["重复", /^repeat-todo(?:-remind)?:([^:]+)(?::\d+)?$/], // 超时发负责人那条是结果，只看
  ["安排回客户", /^repeat-todo-timeout:([^:]+):安排$/], // 不带「:安排」的是上线前的旧通知，保持只看
  ["邀请", /^invite:([^:]+):([^:]+):\d+$/],
  ["申请入组", /^apply:([^:]+):([^:]+):\d+$/],
  ["开票", /^invoice-ask:([^:]+)$/],
  ["开票退回", /^invoice-ask-return:([^:]+)$/],
  ["接手开票", /^invoice-ask-taken:([^:]+):/], // 一串项目 id
  ["凭证退回", /^proof-return:([^:]+)$/],
  ["退款", /^refund-new:([^:]+)$/],
  ["到账", /^pay-confirm:([^:]+)$/],
  ["平台到账", /^plat-pay:([^:]+)$/],
  ["结算", /^settle-todo:([^:]+):\d+$/],
  ["取消", /^cancel-todo:([^:]+):\d+$/],
  ["平台取消", /^plat-cancel:([^:]+):\d+$/],
  ["退货", /^plat-return:([^:]+):\d+$/],
  ["合同", /^contract-change:([^:]+):(待审|待重审|已同意):\d+(?::接手)?$/],
  ["主题", /^coach-topic:([^:]+):(?:发起|追问)(?::|$)/], // 关闭、回复只看
  // 分配类：编号那段是一批 id（逗号分开）
  ["分项目", /^assign:(?:auto|manual):([^:]+):/],
  ["分项目", /^(?:project-assign|pool-assign:project):([^:]+):/],
  ["分客户", /^(?:owner-assign|pool-assign:customer):([^:]+):/],
  ["待认领", /^pcr:[^:]+:([^:]+)$/],
  ["超时", /^reply-overdue:([^:]+):([^:]+):/],
  ["指定回复", /^reply-due:([^:]+):(.+)$/],
  ["验证", /^verify:([^:]+):(市场复核|总管理终判|销售终验|销售认领):\d+$/],
  ["恢复", /^restore-request:([^:]+):/],
  ["放行", /^ship-ask:([^:]+):\d+$/],
  ["备货", /^ship-(?:ready-ask|goods|reready):([^:]+)(?::.*)?$/],
  ["停下", /^ship-stop:([^:]+):\d+$/],
  ["代办", /^ship-admin:([^:]+):([^:]+):\d+$/],
  ["底价", /^price-(?:need|ask):([^:]+)(?::.*)?$/],
  ["汇率", /^price-rate:([^:]+):([A-Z,]+):[^:]+$/],
  ["待判定", /^commission-pending:([^:]+):(\d+)$/],
  ["提成底价", /^commission-base-price:([^:]+)$/],
  ...审批发运键式,
  ...交接指定键式,
  ...财务事键式,
];

/** 复核的两步、销售的两步：步骤之间会改派（实际待 按当下的开关认交给谁），同一组里停着都算还要办 */
const 复核步 = ["市场复核", "总管理终判"];
const 销售步 = ["销售终验", "销售认领"];

/**
 * 状态类的事并成一句查（UNION ALL）：列名统一 t 哪类 / id / s 状态 / by 谁办的 / x 另一格，全部按字取。
 * 只按编号查自己消息指到的那几行，话里只有状态词，所以不过 看全部 / 限定层。
 */
type 状态行 = { t: string; id: string; s: string | null; by: string | null; x: string | null };
type 段 = { t: string; ids: string[]; id: string; s: string; by?: string; x?: string; from: string; 尾?: { sql: string; 参: string[]; 先参?: boolean } };
export async function 查状态(段们: 段[]): Promise<(t: string, id: string) => 状态行[]> {
  const 要 = 段们.filter((d) => d.ids.length);
  if (!要.length) return () => [];
  const 参: string[] = [];
  const sql = 要.map((d) => {
    参.push(...(d.尾?.先参 ? [...d.尾.参, ...d.ids] : [...d.ids, ...(d.尾?.参 ?? [])]));
    const 字 = (v?: string) => (v ? `CAST(${v} AS TEXT)` : "CAST(NULL AS TEXT)");
    const 键 = d.id.includes("||") ? d.id : `"${d.id}"`;
    return `SELECT '${d.t}' AS t, ${键} AS id, ${字(d.s)} AS s, ${字(d.by)} AS "by", ${字(d.x)} AS x FROM ${d.from} WHERE ${d.尾 ? d.尾.sql : `${键} IN (${d.ids.map(() => "?").join(",")})`}`;
  }).join(" UNION ALL ");
  const 行 = await prisma.$queryRawUnsafe<状态行[]>(sql, ...参);
  const 按 = new Map<string, 状态行[]>();
  for (const r of 行) 按.set(`${r.t}\n${r.id}`, [...(按.get(`${r.t}\n${r.id}`) ?? []), r]);
  return (t, id) => 按.get(`${t}\n${id}`) ?? [];
}
const 问号 = (n: number) => Array.from({ length: n }, () => "?").join(",");

/**
 * 放回审批一条消息管一批、键只挂在首行上：同一人、同一类、同一刻建的行是一批（一句 createMany）。现况和 放回办结 共用。
 * 回的行 id = 传进来的那行、x = 批里每一行的 id、s / by = 那行的状态和谁批的
 */
export const 放回批段 = (ids: string[]): 段 => ({
  t: "release", ids, id: `a."id" || ''`, s: "b.status", by: `b."decidedById"`, x: `b."id"`,
  from: `EntReleaseCap a JOIN EntReleaseCap b ON b."userId" = a."userId" AND b."kind" = a."kind" AND b."createdAt" = a."createdAt"`,
  尾: { sql: `a."id" IN (${问号(ids.length)})`, 参: [] },
});
export const 放回还等 = (批: readonly { s: string | null }[]) => 批.some((r) => r.s === "待审批");

/** 键里 id 串最长留这么多字（发送处的 slice(0, 400)）：到了这个长度，后面还有多少件不知道 */
const 键id最长 = 400;

export async function 消息现况们(me: { id: string; role: string }, 行们: readonly { id: string }[], 现在: Date = new Date()): Promise<Record<string, 消息现况>> {
  const 出: Record<string, 消息现况> = Object.fromEntries(行们.map((r) => [r.id, 只看]));
  if (!行们.length) return 出;
  // 只认自己的消息
  const 底 = await 分段查(行们.map((r) => r.id), (段) => prisma.entNotice.findMany({ where: { userId: me.id, id: { in: 段 } }, select: { id: true, kind: true, dedupeKey: true, title: true, body: true, createdAt: true, readAt: true } }));

  type 条 = { id: string; 读: boolean; 件: string; 二: string; 建: Date; 题: string; 文: string; 键: string };
  const 组 = new Map<string, 条[]>();
  const 旧到期: (到期条 & { 消息: string })[] = [];
  const 合并: { 消息: string; 日: string }[] = [];
  const 财务合并: { 消息: string; 日: string }[] = [];
  for (const r of 底) {
    const 财 = 财务合并行式.exec(r.dedupeKey);
    if (财) { 财务合并.push({ 消息: r.id, 日: 财[1] }); continue; }
    if (r.dedupeKey.startsWith(合并行键前缀)) { 合并.push({ 消息: r.id, 日: r.dedupeKey.slice(合并行键前缀.length) }); continue; }
    const 到 = 解到期(r.dedupeKey);
    if (到) { 旧到期.push({ ...到, 消息: r.id }); continue; }
    for (const [事, 式] of 键式) {
      const m = 式.exec(r.dedupeKey);
      if (!m) continue;
      组.set(事, [...(组.get(事) ?? []), { id: r.id, 读: !!r.readAt, 件: m[1], 二: m[2] ?? "", 建: r.createdAt, 题: r.title, 文: r.body ?? "", 键: r.dedupeKey }]);
      break;
    }
  }
  const 条们 = (...事们: string[]) => 事们.flatMap((事) => 组.get(事) ?? []);
  const 件们 = (...事们: string[]) => [...new Set(条们(...事们).map((x) => x.件))];
  const 批们 = (事: string) => [...new Set(件们(事).flatMap((x) => x.split(",")))];
  const 判 = (事: string, f: (x: 条) => 消息现况) => { for (const x of 条们(事)) 出[x.id] = f(x); };

  const 分项目ids = 批们("分项目");
  const 员件 = 条们("邀请", "申请入组");
  const 员项目 = [...new Set(员件.map((x) => x.件))], 员人 = [...new Set(员件.map((x) => x.二))];
  const 状 = await 查状态([
    放回批段(件们("放回")),
    { t: "relgone", ids: 件们("放回"), id: `a."id" || ''`, s: `b."id"`, from: `EntReleaseCap a JOIN EntReleaseCap b ON b."userId" = a."userId" AND b."kind" = a."kind" AND b."createdAt" = a."createdAt" LEFT JOIN Project p ON b."kind" = 'project' AND p."id" = b."targetId" LEFT JOIN Customer c ON b."kind" = 'customer' AND c."id" = b."targetId"`, 尾: { sql: `a."id" IN (${问号(件们("放回").length)}) AND (p."deletedAt" IS NOT NULL OR c."deletedAt" IS NOT NULL)`, 参: [] } },
    { t: "delete", ids: 件们("删除"), id: "batchId", s: "status", by: "decidedById", from: "EntDeleteRequest" },
    { t: "linefix", ids: 件们("分错线"), id: "id", s: "status", by: "decidedById", from: "EntLineFix" },
    { t: "legacy", ids: 件们("划转"), id: "id", s: "status", by: "decidedById", from: "EntLegacyTransfer" },
    { t: "objection", ids: 件们("异议", "手退"), id: "id", s: "status", from: "EntTransferObjection" },
    { t: "handover", ids: 件们("交接"), id: "id", s: "status", by: "doneById", x: "toUserId", from: "EntHandover" },
    { t: "merge", ids: 件们("合并"), id: "id", s: "status", from: "EntMergeRequest" },
    { t: "approver", ids: 件们("合并"), id: "requestId", s: "status", from: "EntMergeApprover", 尾: { sql: `"requestId" IN (${问号(件们("合并").length)}) AND "userId" = ?`, 参: [me.id] } },
    { t: "share", ids: 件们("共享"), id: `c."projectId" || ''`, s: "c.state", by: `c."decidedById"`, x: `c."creatorId" || '|' || COALESCE(k."salesOwnerId", '')`, from: `EntShareConfirm c JOIN Customer k ON k."id" = c."customerId"`, 尾: { sql: `c."projectId" IN (${问号(件们("共享").length)})`, 参: [] } },
    { t: "repeat", ids: 件们("重复"), id: "id", s: "status", by: `(SELECT p."deletedAt" FROM Project p WHERE p."id" = EntRepeatTodo."projectId")`, x: "ownerId", from: "EntRepeatTodo" },
    { t: "takeover", ids: 件们("安排回客户"), id: "id", s: "projectId", x: "ownerId", from: "EntRepeatTodo" },
    { t: "invoice", ids: 件们("开票"), id: `r."id" || ''`, s: "r.status", by: "r.handledById", from: `EntInvoiceRequest r JOIN Project p ON p."id" = r."projectId"`, 尾: { sql: `r."id" IN (${问号(件们("开票").length)}) AND p."deletedAt" IS NULL`, 参: [] } },
    { t: "askback", ids: 件们("开票退回"), id: "id", s: "projectId", from: "EntInvoiceRequest" },
    { t: "refund", ids: 件们("退款"), id: `r."id" || ''`, s: "r.status", by: "r.confirmedById", from: `EntRefund r JOIN Project p ON p."id" = r."projectId"`, 尾: { sql: `r."id" IN (${问号(件们("退款").length)}) AND p."deletedAt" IS NULL`, 参: [] } },
    // 到账、退款、结算、合同变更：项目在回收站里办不了，查不到就算已处理，恢复后再出来（T-1318）
    { t: "pay", ids: 件们("到账"), id: `r."id" || ''`, s: "r.confirmedAt", from: `EntProjectPayment r JOIN Project p ON p."id" = r."projectId"`, 尾: { sql: `r."id" IN (${问号(件们("到账").length)}) AND p."deletedAt" IS NULL`, 参: [] } },
    { t: "plat", ids: 件们("平台到账"), id: `r."id" || ''`, s: "r.confirmedAt", x: "r.voidedAt", by: "s.status", from: `EntPlatformReceipt r JOIN EntPlatformSettle s ON s.id = r.settleId`, 尾: { sql: `r."id" IN (${问号(件们("平台到账").length)})`, 参: [] } },
    { t: "settle", ids: 件们("结算"), id: "id", s: "settleStatus", x: "result", from: "Project", 尾: { sql: `"id" IN (${问号(件们("结算").length)}) AND "deletedAt" IS NULL`, 参: [] } },
    { t: "change", ids: 件们("合同"), id: `r."id" || ''`, s: "r.status", by: "r.byUserId", x: `r."projectId"`, from: `EntContractChange r JOIN Project p ON p."id" = r."projectId"`, 尾: { sql: `r."id" IN (${问号(件们("合同").length)}) AND p."deletedAt" IS NULL`, 参: [] } },
    { t: "member", ids: 员项目, id: `"projectId" || '|' || "userId"`, s: "inviteStatus", by: `(SELECT p."deletedAt" FROM Project p WHERE p."id" = ProjectMember."projectId")`, x: "createdAt", from: "ProjectMember", 尾: { sql: `"projectId" IN (${问号(员项目.length)}) AND "userId" IN (${问号(员人.length)})`, 参: 员人 } },
    { t: "coach", ids: 件们("主题"), id: `t."id" || ''`, s: "t.status", by: "p.ownerId", x: "t.deletedAt", from: `EntCoachTopic t JOIN Project p ON p."id" = t."projectId"`, 尾: { sql: `t."id" IN (${问号(件们("主题").length)})`, 参: [] } },
    { t: "giveup", ids: 分项目ids.length || 组.has("超时") ? [...分项目ids, ...件们("超时")] : [], id: "projectId", s: "userId", from: "EntLeadGiveUp", 尾: { sql: `"projectId" IN (${问号(分项目ids.length + 件们("超时").length)}) AND "userId" = ?`, 参: [me.id] } },
    { t: "cust", ids: 批们("分客户"), id: "id", s: "salesOwnerId", from: "Customer" },
    { t: "verify", ids: 件们("验证"), id: `v."projectId" || ''`, s: "v.pending", by: `p."deletedAt"`, from: `EntLeadVerify v JOIN Project p ON p."id" = v."projectId"`, 尾: { sql: `v."projectId" IN (${问号(件们("验证").length)})`, 参: [] } },
    { t: "invalid", ids: 件们("恢复"), id: "id", s: "poolInvalidAt", from: "Customer" },
    // 申请恢复办没办结的料：申请 / 驳回两种操作日志，加已发出的回执、驳回通知键
    { t: "areq", ids: 件们("恢复"), id: "entityId", s: "userId", by: "at", x: "id", from: "AuditLog", 尾: { sql: `"action" = ? AND "entityId" IN (${问号(件们("恢复").length)})`, 参: [申请动作], 先参: true } },
    { t: "arej", ids: 件们("恢复"), id: "entityId", s: "detail", by: "at", from: "AuditLog", 尾: { sql: `"action" = ? AND "entityId" IN (${问号(件们("恢复").length)})`, 参: [驳回动作], 先参: true } },
    { t: "aback", ids: 件们("恢复"), id: `a."entityId" || ''`, s: `n."dedupeKey"`, from: `AuditLog a JOIN EntNotice n ON n."dedupeKey" IN ('restore-request-done:' || a."id", 'restore-reject:' || a."id")`, 尾: { sql: `a."action" = ? AND a."entityId" IN (${问号(件们("恢复").length)})`, 参: [申请动作], 先参: true } },
    { t: "ship", ids: 件们("放行", "备货", "代办"), id: "id", s: "status", by: "adminDoneById", x: "adminAsked", from: "EntShipment" },
    { t: "shipproj", ids: 件们("放行", "备货", "代办", "停下"), id: `h."id" || ''`, s: "p.result", x: `p."exceptionCategoryId"`, by: `p."deletedAt"`, from: `EntShipment h JOIN Project p ON p."id" = h."projectId"`, 尾: { sql: `h."id" IN (${问号(件们("放行", "备货", "代办", "停下").length)})`, 参: [] } },
    { t: "fin", ids: 件们("底价", "汇率"), id: "projectId", s: "suggestedPrice", x: "compareRates", from: "EntProjectFinance" },
    { t: "com", ids: 件们("提成底价"), id: "projectId", s: "basePrice", x: "fixedAt", from: "EntCommission" },
  ]);
  const 一 = (t: string, id: string) => 状(t, id)[0];

  // 项目一句查完：分配、超时、指定回复、底价、提成、下一步到期都从这份认
  const 项目ids = [...new Set([...分项目ids, ...件们("超时", "指定回复", "底价", "汇率", "待判定", "提成底价"), ...条们("验证").filter((x) => 销售步.includes(x.二)).map((x) => x.件), ...[...旧到期].filter((x) => x.型 === "next").map((x) => x.id), ...件们("安排回客户").flatMap((id) => 一("takeover", id)?.s ?? []), ...件们("开票退回").flatMap((id) => 一("askback", id)?.s ?? []), ...批们("接手开票"), ...件们("合同").flatMap((id) => 一("change", id)?.x ?? [])])];
  const 项目们 = new Map(await 读项目们(项目ids));
  await 判到期(me.id, 旧到期, 合并, 出, 现在, 项目们);
  for (const id of await 财务要办的提醒(me, 财务合并)) 出[id] = 要办;

  const 单 = (事: string, t: string, 待: string, 话: Record<string, string> = {}) => 判(事, (x) => {
    const 批 = 状(t, x.件);
    const r = 批.find((y) => y.s === 待) ?? 批[0];
    return 按状态(r && { status: r.s ?? "", by: r.by }, 待, me.id, 话);
  });
  判("放回", (x) => {
    const 批 = 状("release", x.件);
    // 一行都没查到（键退用了别的编号等）：认不出，不算办了
    if (!批.length) return 只看;
    // 待审批的对象全在回收站里：批不了（T-1318），恢复了又回来
    const 删了 = new Set(状("relgone", x.件).map((r) => r.s));
    if (放回还等(批)) return 批.some((r) => r.s === "待审批" && !删了.has(r.x)) ? 要办 : 已办("已处理");
    // 话只认首行和批过的：当场就放掉的那几行不算「批」
    const 裁 = 批.filter((r) => r.x === x.件 || r.s === "已批准" || r.s === "已驳回");
    if (!裁.length || 裁.some((r) => r.s !== 裁[0].s)) return 已办("已处理");
    const by = 裁.find((r) => r.by && r.by !== me.id)?.by ?? 裁[0].by;
    return 按状态({ status: 裁[0].s ?? "", by }, "待审批", me.id, { 已批准: "已同意", 已驳回: "已退回", 已作废: "已作废" });
  });
  单("删除", "delete", 删除申请状态.待, { [删除申请状态.同意]: "已同意", [删除申请状态.拒绝]: "已退回", [删除申请状态.撤回]: "已撤回" });
  单("分错线", "linefix", "待确认", { 已同意: "已同意", 已退回: "已退回", 已撤回: "已撤回", 已作废: "已作废" });
  单("划转", "legacy", 划转状态.待, { [划转状态.生效]: "已同意", [划转状态.驳回]: "已退回", [划转状态.撤回]: "已撤回", [划转状态.作废]: "已作废" });
  单("异议", "objection", 异议待裁定);
  单("手退", "objection", 异议待手工退回); // 裁定撤回、等系统管理员手工退回：退回做完才算办了
  单("交接", "handover", "待确认");
  // 确认前改了接手人用的还是同一笔交接：不再交给我的，我这条就算完
  for (const x of 条们("交接")) if (出[x.id].态 === "要办" && 一("handover", x.件)?.x !== me.id) 出[x.id] = 已办("已改给别人");
  // 申请还在等别人、本人那行已经点过 = 他的事办了
  判("合并", (x) => {
    const r = 一("merge", x.件);
    if (r?.s === "执行中") return 只看; // 执行失败会放回待同意
    if (r?.s !== "待同意") return 已办("已处理");
    const 我的 = 一("approver", x.件)?.s;
    return !我的 || 我的 === "待同意" ? 要办 : 已办(我的 === "同意" ? "已同意" : "已处理");
  });
  单("共享", "share", "待确认", { 已同意: "已同意", 已拒绝: "已拒绝", 已作废: "已作废" });
  // 满 90 分钟的提醒也发给建的人、负责人的上级：点不了同意的只看
  const 等确认 = 条们("共享").filter((x) => 出[x.id].态 === "要办");
  if (等确认.length) {
    const org = await 读组织();
    for (const x of 等确认) {
      const [建的人, 客户负责人] = (一("share", x.件)?.x ?? "").split("|");
      if (!能处理(org, me.id, 客户负责人 || null, 建的人)) 出[x.id] = 只看;
    }
  }
  // 没选就换了负责人（T-1585）：待办已跟着走，原来那位不再要处理
  判("重复", (x) => { const r = 一("repeat", x.件); return r?.s === "待选" && r.x && r.x !== me.id ? 已办("已转给别人") : r?.s === "待选" && r.by ? 已办("已处理") : 按状态(r && { status: r.s ?? "", by: null }, "待选", me.id); });
  单("开票", "invoice", "待开", { 已开: "已开票", 已退回: "已退回", 已撤回: "已撤回" });
  // 开票申请被退回（T-1557）：项目最近一张还是退回的、还要票、没丢单，项目归我（停用了归上级，同「验证」）才要办
  if (组.has("开票退回") || 组.has("接手开票")) {
    const 项ids = (x: 条) => (x.键.startsWith("invoice-ask-taken:") ? x.件.split(",") : [一("askback", x.件)?.s ?? ""]);
    const 项 = [...new Set(条们("开票退回", "接手开票").flatMap(项ids))].flatMap((id) => { const p = 项目们.get(id); return p && !p.pooledAt && !p.deletedAt ? [p] : []; });
    const 等 = await 还等重提的(项);
    const org = 项.some((p) => p.ownerId !== me.id) ? await 读组织() : null;
    const 归我 = (id: string) => { const 主 = 项目们.get(id)?.ownerId; return !!主 && (主 === me.id || (!!org && 在职负责人或上级(org, 主).includes(me.id))); };
    // 转走又转回会有几条说同一个项目：只认本人最新的一条接手提醒，比它早的退回那条也让给它
    const 最新接 = new Map<string, { id: string; 建: Date }>();
    for (const n of await prisma.entNotice.findMany({ where: { userId: me.id, dedupeKey: { startsWith: "invoice-ask-taken:" } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, dedupeKey: true, createdAt: true } }))
      for (const id of n.dedupeKey.split(":")[1].split(",")) 最新接.set(id, { id: n.id, 建: n.createdAt });
    判("开票退回", (x) => { const [id] = 项ids(x); const 接 = 最新接.get(id); return !归我(id) ? 已办(项目们.has(id) ? "已转走" : "已处理") : 等.get(id)?.id === x.件 && !(接 && 接.建 > x.建) ? 要办 : 已办("已处理"); });
    // 接手后重提又被退回的，另有「退回」那条，这条不重复算
    判("接手开票", (x) => (项ids(x).some((id) => { const r = 等.get(id); return !!r && 归我(id) && (最新接.get(id)?.id ?? x.id) === x.id && !(r.handledAt && r.handledAt > x.建); }) ? 要办 : 已办("已处理")));
  }
  if (组.has("凭证退回")) {
    const 况 = await 退回凭证现况(me, 件们("凭证退回"));
    判("凭证退回", (x) => { const 话 = 况.get(x.件); return !话 ? 只看 : 话 === "要办" ? 要办 : 已办(话); });
  }
  单("退款", "refund", "待确认");
  判("到账", (x) => { const r = 一("pay", x.件); return r && r.s == null ? 要办 : 已办(r ? "已确认" : "已处理"); });
  判("平台到账", (x) => { const r = 一("plat", x.件); return r && r.s == null && r.x == null && r.by !== "已作废" ? 要办 : 已办(r?.s != null ? "已确认" : "已作废"); });
  // 退回再结清、拒了再申请（T-1646）：同一件事只有最新那条要办，旧的不跟着冒回来。只在手上这批行里比，同「邀请」
  const 最新的 = (组名: string, 键of: (x: 条) => string) => {
    const m = new Map<string, 条>();
    for (const x of 条们(组名)) { const 前 = m.get(键of(x)); if (!前 || x.建 >= 前.建) m.set(键of(x), x); }
    return (x: 条) => m.get(键of(x)) === x;
  };
  const 结算最新 = 最新的("结算", (x) => x.件), 申请最新 = 最新的("申请入组", (x) => `${x.件}|${x.二}`);
  判("结算", (x) => { if (!结算最新(x)) return 已办("已处理"); const r = 一("settle", x.件); return r?.s === "已确认" ? 已办("已确认") : r?.x === "交付结清" || r?.x === "成功交付" ? 要办 : 已办("已处理"); });
  if (组.has("取消")) {
    const 等 = new Set(await 看全部(() => 待核取消们()));
    判("取消", (x) => (等.has(x.件) ? 要办 : 已办("已处理")));
  }
  if (组.has("平台取消")) {
    const 等 = new Set(await 看全部(() => 平台待核取消们()));
    判("平台取消", (x) => (等.has(x.件) ? 要办 : 已办("已处理")));
  }
  if (组.has("退货")) {
    const 等 = new Set((await 看全部(() => 待确认退货们())).map((r) => r.id));
    判("退货", (x) => (等.has(x.件) ? 要办 : 已办("已处理")));
  }
  if (组.has("合同")) {
    // 待重审那条发起人、负责人也收得到：只有能办财务、又不是发起人的算要办
    const 财 = 能办("财务", me, await 读组织());
    // 同意了还没传签好件：现任负责人要办（T-1716），丢单、取消的收掉；换手来回收过几条只认最新那条
    const 合同最新 = 最新的("合同", (x) => x.件);
    判("合同", (x) => {
      const r = 一("change", x.件);
      if (r?.s !== x.二) return 已办("已处理");
      if (x.二 !== "已同意") return 财 && r.by !== me.id ? 要办 : 只看;
      const p = 项目们.get(r.x ?? "");
      return !p || 丢了(p) || 已取消项目(p) ? 已办("已处理") : p.ownerId === me.id && 合同最新(x) ? 要办 : 只看;
    });
  }

  // 邀请只有被邀请人自己要办
  // 拒了又邀：同一人同一项目只有最新那条要办
  const 最新邀请 = new Map<string, 条>();
  for (const x of 条们("邀请")) {
    const 前 = 最新邀请.get(`${x.件}|${x.二}`);
    if (!前 || x.建 >= 前.建) 最新邀请.set(`${x.件}|${x.二}`, x);
  }
  for (const x of 条们("邀请")) {
    if (x.二 !== me.id) continue;
    const m = 一("member", `${x.件}|${x.二}`);
    出[x.id] = !m || (m.s === "INVITED" && (m.by || (最新邀请.has(`${x.件}|${x.二}`) && 最新邀请.get(`${x.件}|${x.二}`) !== x))) ? 已办("已处理") : m.s === "INVITED" ? 要办 : 已办(m.s === "JOINED" ? "已接受" : "已处理");
  }
  判("申请入组", (x) => {
    if (!申请最新(x)) return 已办("已处理");
    const m = 一("member", `${x.件}|${x.二}`);
    if (!m || m.by) return 已办("已处理"); // by = 项目进回收站的时刻（T-1318）
    if (m.s !== 入组申请状态) return 已办(m.s === "JOINED" ? "已接受" : "已处理");
    return 申请已过期(时刻(m.x), 现在.getTime()) ? 已办("已过期") : 要办;
  });
  // 主题：只有项目负责人要回；别人（教练收到回复之类）只看
  判("主题", (x) => {
    const t = 一("coach", x.件);
    if (!t || t.by !== me.id) return 只看;
    return t.x ? 已办("已处理") : t.s === "待回复" ? 要办 : 已办(t.s === "已关闭" ? "已关闭" : "已回复");
  });

  // 规则关了、市场管理都走了的，存着「市场复核」也按终判算（lead-verify.ts 实际待）
  const 复核org = 条们("验证").some((x) => 一("verify", x.件)?.s && x.二 === "市场复核") ? await 读组织() : null;
  const 复核交给 = 复核org ? await (await import("@/lib/project/lead-verify")).无效交给(复核org) : null;
  // 同一项目再次进复核，只有最新一条要办。只在手上这批行里比、不另查库：最新那条不在这一批（翻页）时，旧的照按现状判、仍可能算要办
  const 最新复核 = new Map<string, 条>();
  for (const x of 条们("验证")) {
    const 组键 = `${销售步.includes(x.二) ? "销售" : "复核"}:${x.件}`, 前 = 最新复核.get(组键);
    if (!前 || x.建 >= 前.建) 最新复核.set(组键, x);
  }
  判("验证", (x) => {
    if (最新复核.get(`${销售步.includes(x.二) ? "销售" : "复核"}:${x.件}`) !== x) return 已办("已处理");
    if (一("verify", x.件)?.by) return 已办("已处理"); // 项目在回收站里复核不了（T-1318）
    const 存的 = 一("verify", x.件)?.s, 待 = 存的 === "市场复核" && 复核交给 === "总管理终判" ? 复核交给 : 存的;
    // 终判只有系统管理员办得了：复核过又被提异议的，市场那条旧消息不再算
    if (待 === "总管理终判" && x.二 === "市场复核" && !(复核org && 是系统管理员of(复核org, me.id))) return 已办("已处理");
    return 待 && (销售步.includes(x.二) ? 销售步 : 复核步).includes(待) ? 要办 : 已办("已处理");
  });
  // 销售那两步归现在的负责人（停用了归上级，同发通知那处）：项目转走了，原负责人那条不再算要办
  const 换了人 = 条们("验证").filter((x) => {
    const p = 项目们.get(x.件);
    return 销售步.includes(x.二) && 出[x.id].态 === "要办" && !!p && p.ownerId !== me.id;
  });
  if (换了人.length) {
    const org = await 读组织();
    for (const x of 换了人) if (!在职负责人或上级(org, 项目们.get(x.件)!.ownerId).includes(me.id)) 出[x.id] = 已办("已转走");
  }
  const 单取消了 = (id: string) => { const r = 一("shipproj", id); return !!r && 已取消项目({ result: r.s, exceptionCategoryId: r.x }); };
  /** 项目取消了、或删进了回收站：这批货不用再办（T-1506） */
  const 单停了 = (id: string) => 单取消了(id) || !!一("shipproj", id)?.by;
  判("放行", (x) => (一("ship", x.件)?.s === "待放行" && !单停了(x.件) ? 要办 : 已办("已处理")));
  判("备货", (x) => (一("ship", x.件)?.s === "待备货" && !单停了(x.件) ? 要办 : 已办("已处理")));
  for (const [事, 头们] of [["放行", ["ship-ask"]], ["备货", ["ship-ready-ask", "ship-goods", "ship-reready"]]] as const)
    for (const id of await 发货旧的(me.id, 条们(事).filter((x) => 出[x.id].态 === "要办"), 头们)) 出[id] = 已办("已处理");
  // 先停下（T-1506）：没办结的动作，读了就算；项目改回进程的不用停了
  判("停下", (x) => (!x.读 && 单取消了(x.件) && !一("shipproj", x.件)?.by ? 要办 : 已办("已处理")));
  判("代办", (x) => { const r = 一("ship", x.件); return r && r.s === x.二 && !r.by && 真(r.x) && !单停了(x.件) ? 要办 : 已办("已处理"); });

  const 在走 = (p?: 项目行) => !!p && !p.result && !p.pooledAt;
  判("底价", (x) => (一("fin", x.件)?.s != null ? 已办("已填") : 在走(项目们.get(x.件)) ? 要办 : 已办("已处理")));
  // 汇率：消息里点名的币种还有没填的
  判("汇率", (x) => {
    const 率 = 读比价汇率(一("fin", x.件)?.x);
    if (x.二.split(",").every((c) => 率[c])) return 已办("已填");
    const p = 项目们.get(x.件);
    return p && !p.pooledAt ? 要办 : 已办("已处理");
  });
  // 待判定：还没判也要这个人现在还能判才算要办（T-1486：以前发给销售管理的那些不再挂着）
  const 判定org = 件们("待判定").length ? await 读组织() : null;
  判("待判定", (x) => {
    const p = 项目们.get(x.件);
    if (!p?.commissionOfflinePendingAt || p.commissionOfflineSettledAt) return 已办(p ? "已判定" : "已处理");
    // 在回收站里、结清又退回了、重新打过标的旧那条：现在都不用判（T-1318）；再结清时原来那条自己回来
    if (p.deletedAt || (p.result !== "交付结清" && p.result !== "成功交付") || +x.二 !== p.commissionOfflinePendingAt.getTime()) return 已办("已处理");
    return 能判待判定(me, 判定org) ? 要办 : 已办("不由你判");
  });
  判("提成底价", (x) => {
    const c = 一("com", x.件);
    if (c && (c.s != null || c.x != null)) return 已办("已填");
    const p = 项目们.get(x.件);
    return p && !p.pooledAt ? 要办 : 已办("已处理");
  });

  for (const 们 of await Promise.all([审批发运现况(me, 条们, 现在), 交接指定现况(me, 条们), 财务事现况(me, 条们)])) for (const [id, 况] of 们) 出[id] = 况;

  // 分给我的客户：换了人认得出；还在名下时办没办认不出，只看
  判("分客户", (x) => {
    const ids = x.件.split(",");
    const 们 = ids.map((id) => 一("cust", id)).filter((r) => !!r);
    // 键被截断、有查不到的：剩下那些不知道，不判已办
    return x.件.length < 键id最长 && 们.length === ids.length && 们.every((r) => r.s !== me.id) ? 已办("已转走") : 只看;
  });

  // 分配 / 超时 / 指定回复：记没记过沟通一次问完（超时、分配只认本人的有效沟通；指定回复照首页待办的口径，谁记的都算）
  const 豁免了 = (id: string) => !!一("giveup", id);
  const 从 = (t: Date) => ({ replyStartAt: new Date(t.getTime() + 回复提前分钟 * 60_000), replyEndAt: null });
  const 问: Parameters<typeof 已回复的>[0][number][] = [];
  const 我的在走 = (id: string) => { const p = 项目们.get(id); return 在走(p) && p!.ownerId === me.id && !豁免了(id); };
  for (const x of 条们("分项目")) for (const id of x.件.split(",")) if (我的在走(id)) 问.push({ id: `${x.id}\n${id}`, 项目: id, ownerId: me.id, 只认负责人: true, ...从(x.建) });
  for (const x of 条们("超时")) if (x.二 === me.id && 我的在走(x.件)) 问.push({ id: x.id, 项目: x.件, ownerId: me.id, 只认负责人: true, ...从(x.建) });
  for (const x of 条们("指定回复")) {
    const p = 项目们.get(x.件);
    if (p && 在走(p) && 回复提醒时刻(p)?.toISOString() === x.二) 问.push({ id: x.id, 项目: x.件, replyStartAt: p.replyStartAt, replyEndAt: p.replyEndAt });
  }
  /** 安排回客户：待办那个项目；谁在上面记了有效沟通都算办了（上级可以安排别人去回） */
  const 安排 = (x: 条) => { const r = 一("takeover", x.件); return { p: r?.s ? 项目们.get(r.s) : undefined, 原负责人: r?.x }; };
  for (const x of 条们("安排回客户")) {
    const { p } = 安排(x);
    if (p && 在走(p)) 问.push({ id: x.id, 项目: p.id, 只认负责人: true, 谁记都算: true, ...从(x.建) });
  }
  const 回了 = 问.length ? await 看全部(() => 已回复的(问)) : new Set<string>();

  /** 这个项目上，分给我这件事了结成什么；null = 还要办，undefined = 认不出 */
  const 手上 = (id: string, 回键: string): string | null | undefined => {
    if (豁免了(id)) return "已豁免";
    const p = 项目们.get(id);
    if (!p) return undefined;
    if (p.pooledAt || p.ownerId !== me.id) return "已转走";
    if (p.result) return "已处理";
    return 回了.has(回键) ? "已沟通" : null;
  };
  判("分项目", (x) => {
    const s = x.件.split(",").map((id) => 手上(id, `${x.id}\n${id}`));
    if (s.includes(null)) return 要办;
    // 键被截断、有认不出的（老线索等）：可能还有没办的
    if (x.件.length >= 键id最长 || s.includes(undefined)) return 只看;
    return 已办(s.every((y) => y === s[0]) ? s[0]! : "已处理");
  });
  判("安排回客户", (x) => {
    const { p, 原负责人 } = 安排(x);
    if (!p || p.deletedAt || p.result || p.pooledAt) return 已办("已处理");
    if (p.ownerId !== 原负责人) return 已办("已转走");
    return 回了.has(x.id) ? 已办("已沟通") : 要办;
  });
  判("超时", (x) => {
    if (x.二 !== me.id) return 只看; // 抄给上级的
    const s = 手上(x.件, x.id);
    return s === undefined ? 只看 : s === null ? 要办 : 已办(s);
  });
  判("指定回复", (x) => {
    const p = 项目们.get(x.件);
    if (!p) return 只看;
    if (!在走(p)) return 已办("已处理");
    if (回复提醒时刻(p)?.toISOString() !== x.二) return 已办("已改期");
    if (回了.has(x.id)) return 已办("已回复");
    return p.awaitAssignAt || p.ownerId === me.id ? 要办 : 已办("已转走");
  });

  // 待认领提醒：自己那份（标题「你有 N 个」）按现在名下还有没有认；抄给上级的不猜
  const 认 = 条们("待认领").filter((x) => x.件 === me.id && x.题.startsWith("你有"));
  if (认.length) {
    const 数 = (await 各人待认领数([me.id]))[me.id] ?? 0;
    // 正文不止一行 = 还带着别人名下的（代收的要他安排），自己认完了也只看
    for (const x of 认) 出[x.id] = 数 ? 要办 : x.文.trim().includes("\n") ? 只看 : 已办("已认领");
  }

  // 申请恢复：客户此刻还是无效、这条说的那次申请还在等才要办（同铃铛的「驳回」，同一套 分堆）；超过回执窗的认不出办没办结，只看
  判("恢复", (x) => {
    if (现在.getTime() - x.建.getTime() > 回执窗毫秒) return 只看;
    const 无效于 = 一("invalid", x.件)?.s;
    if (无效于 == null) return 已办("已处理");
    const 窗内 = (v: string | null) => 时刻(v).getTime() >= 现在.getTime() - 回执窗毫秒;
    const 申请们 = 状("areq", x.件).filter((r) => 窗内(r.by)).map((r) => ({ id: r.x!, userId: r.s!, at: 时刻(r.by) })).sort((p, q) => p.at.getTime() - q.at.getTime());
    const { 待, 结 } = 分堆(申请们, 驳过的(状("arej", x.件).filter((r) => 窗内(r.by))), new Set(状("aback", x.件).map((r) => r.s!)), 时刻(无效于));
    return 认在等的([{ id: x.id, dedupeKey: x.键, createdAt: x.建 }], x.件, 待, 结, 现在.getTime()).size ? 要办 : 已办("已处理");
  });
  // 财务板块关着：这类事现在办不了，没办完的降为只看；办完了的照旧说已办
  for (const r of 底) if (出[r.id].态 !== "已办" && 关着办不了(r)) 出[r.id] = { 态: "只看", 话: 财务关着话 };
  return 出;
}

type 项目行 = { id: string; ownerId: string; result: string | null; exceptionCategoryId: string | null; pooledAt: Date | null; deletedAt: Date | null; nextStepAt: Date | null; awaitAssignAt: Date | null; replyStartAt: Date | null; replyEndAt: Date | null; commissionOfflinePendingAt: Date | null; commissionOfflineSettledAt: Date | null };

async function 读项目们(ids: string[]): Promise<[string, 项目行][]> {
  if (!ids.length) return [];
  const 行 = await 看全部(() => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, result: true, exceptionCategoryId: true, pooledAt: true, deletedAt: true, nextStepAt: true, awaitAssignAt: true, replyStartAt: true, replyEndAt: true, commissionOfflinePendingAt: true, commissionOfflineSettledAt: true } })));
  return 行.map((p) => [p.id, p]);
}

/** 原句查回来的时间是按字取的（库里存毫秒数） */
const 时刻 = (v: string | null) => new Date(/^\d+$/.test(v ?? "") ? Number(v) : v ?? 0);
const 真 = (v: string | null) => v === "1" || v === "true";

/** 驳回那行日志的明细里记着驳回了哪几次申请 */
function 驳过的(行们: 状态行[]): Set<string> {
  return new Set(行们.flatMap((r) => {
    try {
      const ids = (JSON.parse(r.s ?? "null") as { 申请ids?: unknown } | null)?.申请ids;
      return Array.isArray(ids) ? ids.filter((i): i is string => typeof i === "string") : [];
    } catch { return []; }
  }));
}

/** 到期 / 逾期：旧的一事一条按键判；按天合并行看当天那些记号行，自己名下还有没了结的 = 要办 */
async function 判到期(meId: string, 旧: (到期条 & { 消息: string })[], 合并: { 消息: string; 日: string }[], 出: Record<string, 消息现况>, 现在: Date, 已查: Map<string, 项目行>): Promise<void> {
  if (!旧.length && !合并.length) return;
  const 记 = 合并.length
    ? await prisma.entNotice.findMany({
        where: { userId: meId, dedupeKey: { startsWith: 到期记号键前缀 }, OR: 合并.map((x) => ({ createdAt: { gte: dayjs(x.日).startOf("day").toDate(), lt: dayjs(x.日).add(1, "day").startOf("day").toDate() } })) },
        select: { dedupeKey: true, createdAt: true },
      })
    : [];
  const 合条 = 合并.map((x) => ({ 消息: x.消息, 条们: 记.filter((r) => calendarDay(r.createdAt) === x.日).map((r) => 解到期(r.dedupeKey)).filter((y): y is 到期条 => !!y) }));
  const 全 = [...旧, ...合条.flatMap((x) => x.条们)];
  const ids = (型: string) => [...new Set(全.filter((x) => x.型 === 型).map((x) => x.id))];
  const 缺项目 = ids("next").filter((id) => !已查.has(id)); // 只有合并行里带出来的才要补查
  const [计划们, 补] = await Promise.all([
    看全部(() => 分段查(ids("plan"), (段) => prisma.followPlan.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, done: true, plannedOn: true, plannedAt: true } }))),
    读项目们(缺项目),
  ]);
  const 项目们 = new Map([...已查, ...补]);
  const 今 = calendarDay(现在);
  /** null = 自己名下且还没了结；字 = 了结的话；undefined = 下属的（只看） */
  const 了结 = (x: 到期条): string | null | undefined => {
    const p = x.型 === "plan" ? 计划们.find((y) => y.id === x.id) : 项目们.get(x.id);
    if (!p) return "已处理";
    const 话 = "done" in p ? 到期计划了结(p, x, 今) : 到期下一步了结(p, x.日);
    if (话) return 话;
    return p.ownerId === meId ? null : undefined;
  };
  // 一事一条的旧提醒：计划还在但换了人 = 不归我了（上级那份本来就是下属的，只看）
  for (const x of 旧) {
    const s = 了结(x);
    出[x.消息] = s === null ? 要办 : s === undefined ? 只看 : 已办(s);
  }
  for (const x of 合条) {
    if (!x.条们.length) continue;
    const s = x.条们.map(了结);
    出[x.消息] = s.includes(null) ? 要办 : s.includes(undefined) ? 只看 : 已办(s.every((y) => y === s[0]) ? s[0]! : "已处理");
  }
}
