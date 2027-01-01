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
import { 只留最新, type 包名, type 消息现况, type 状态行, type 段, type 项目行, type 现况条 as 条 } from "@/lib/pack-slots";
import { 只看, 要办, 已办, 问号, 按状态, 单状态, 交接去向 } from "./notice-live-base";
import { 合并行键前缀, 到期计划了结, 到期下一步了结 } from "./due-notice";
import { 到期记号键前缀 } from "./notify";
import { 删除申请状态 } from "./delete-request-core";
import { 入组申请状态, 申请已过期 } from "@/lib/project-core/db";
import { 各人待认领数 } from "@/lib/project-core/pending-claim-db";
import { 已回复的, 回复提醒时刻, 回复提前分钟 } from "./reply-notice";
import { 分堆, 认在等的, 回执窗毫秒, 申请动作, 驳回动作 } from "./restore-request";
import { 状态 as 划转状态 } from "./legacy-transfer";
import { 异议待裁定, 异议待手工退回 } from "@/lib/biz-core/objection-core";
import { 读组织 } from "@/lib/biz-core/org";
import { 在职负责人或上级, 是系统管理员of } from "@/lib/project-core/org-core";
import { 能处理 } from "./share-confirm-who";
import { 审批发运现况, 审批发运键式 } from "./notice-live-ship";
import { 交接指定现况, 交接指定键式 } from "./notice-live-hand";

export type { 消息现况 };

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
  ["交接审核", /^handover:([^:]+):审核$/], // 发给直属上级的，审完就算办了
  ["合并", /^merge-req:([^:]+):收到$/], // 同意 / 结束 / 升级是结果和告知，只看
  ["共享", /^share-confirm:(?:ask|remind):([^:]+)/],
  ["重复", /^repeat-todo(?:-remind)?:([^:]+)(?::\d+)?$/], // 超时发负责人那条是结果，只看
  ["安排回客户", /^repeat-todo-timeout:([^:]+):安排$/], // 不带「:安排」的是上线前的旧通知，保持只看
  ["邀请", /^invite:([^:]+):([^:]+):\d+$/],
  ["申请入组", /^apply:([^:]+):([^:]+):\d+$/],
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
  ...审批发运键式,
  ...交接指定键式,
];

/** 复核的两步、销售的两步：步骤之间会改派（实际待 按当下的开关认交给谁），同一组里停着都算还要办 */
const 复核步 = ["市场复核", "总管理终判"];
const 销售步 = ["销售终验", "销售认领"];

/**
 * 状态类的事并成一句查（UNION ALL）：列名统一 t 哪类 / id / s 状态 / by 谁办的 / x 另一格，全部按字取。
 * 只按编号查自己消息指到的那几行，话里只有状态词，所以不过 看全部 / 限定层。
 */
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

export async function 消息现况们(me: { id: string; role: string }, 行们: readonly { id: string }[], 现在: Date = new Date(), 装?: (包: 包名) => boolean): Promise<Record<string, 消息现况>> {
  const 出: Record<string, 消息现况> = Object.fromEntries(行们.map((r) => [r.id, 只看]));
  if (!行们.length) return 出;
  // 动态载：装配表引到的文件会回头引到这里
  const { 装着, 通知判表 } = await import("@/packs/assembly");
  const 在装 = 通知判表.filter((p) => (装 ?? 装着)(p.包));
  const 没装 = 通知判表.filter((p) => !(装 ?? 装着)(p.包));
  // 只认自己的消息
  const 底 = await 分段查(行们.map((r) => r.id), (段) => prisma.entNotice.findMany({ where: { userId: me.id, id: { in: 段 } }, select: { id: true, kind: true, dedupeKey: true, title: true, body: true, createdAt: true, readAt: true } }));

  const 组 = new Map<string, 条[]>();
  const 旧到期: (到期条 & { 消息: string })[] = [];
  const 合并: { 消息: string; 日: string }[] = [];
  const 全键式 = [...在装.flatMap((p) => p.键式), ...键式];
  for (const r of 底) {
    const 缺 = 没装.find((p) => p.种类?.includes(r.kind) || p.键式.some(([, 式]) => 式.test(r.dedupeKey)));
    if (缺) { 出[r.id] = 缺.没装时; continue; }
    if (r.dedupeKey.startsWith(合并行键前缀)) { 合并.push({ 消息: r.id, 日: r.dedupeKey.slice(合并行键前缀.length) }); continue; }
    const 到 = 解到期(r.dedupeKey);
    if (到) { 旧到期.push({ ...到, 消息: r.id }); continue; }
    for (const [事, 式] of 全键式) {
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
    ...在装.flatMap((p) => p.段?.(件们) ?? []),
    { t: "relgone", ids: 件们("放回"), id: `a."id" || ''`, s: `b."id"`, from: `EntReleaseCap a JOIN EntReleaseCap b ON b."userId" = a."userId" AND b."kind" = a."kind" AND b."createdAt" = a."createdAt" LEFT JOIN Project p ON b."kind" = 'project' AND p."id" = b."targetId" LEFT JOIN Customer c ON b."kind" = 'customer' AND c."id" = b."targetId"`, 尾: { sql: `a."id" IN (${问号(件们("放回").length)}) AND (p."deletedAt" IS NOT NULL OR c."deletedAt" IS NOT NULL)`, 参: [] } },
    { t: "delete", ids: 件们("删除"), id: "batchId", s: "status", by: "decidedById", from: "EntDeleteRequest" },
    { t: "linefix", ids: 件们("分错线"), id: "id", s: "status", by: "decidedById", from: "EntLineFix" },
    { t: "legacy", ids: 件们("划转"), id: "id", s: "status", by: "decidedById", from: "EntLegacyTransfer" },
    { t: "objection", ids: 件们("异议", "手退"), id: "id", s: "status", from: "EntTransferObjection" },
    { t: "handover", ids: 件们("交接", "交接审核"), id: "id", s: "status", by: "doneById", x: "toUserId", from: "EntHandover" },
    { t: "merge", ids: 件们("合并"), id: "id", s: "status", from: "EntMergeRequest" },
    { t: "approver", ids: 件们("合并"), id: "requestId", s: "status", from: "EntMergeApprover", 尾: { sql: `"requestId" IN (${问号(件们("合并").length)}) AND "userId" = ?`, 参: [me.id] } },
    { t: "share", ids: 件们("共享"), id: `c."projectId" || ''`, s: "c.state", by: `c."decidedById"`, x: `c."creatorId" || '|' || COALESCE(k."salesOwnerId", '')`, from: `EntShareConfirm c JOIN Customer k ON k."id" = c."customerId"`, 尾: { sql: `c."projectId" IN (${问号(件们("共享").length)})`, 参: [] } },
    { t: "repeat", ids: 件们("重复"), id: "id", s: "status", by: `(SELECT p."deletedAt" FROM Project p WHERE p."id" = EntRepeatTodo."projectId")`, x: "ownerId", from: "EntRepeatTodo" },
    { t: "takeover", ids: 件们("安排回客户"), id: "id", s: "projectId", x: "ownerId", from: "EntRepeatTodo" },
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
  ]);
  const 一 = (t: string, id: string) => 状(t, id)[0];

  // 项目一句查完：分配、超时、指定回复、底价、提成、下一步到期都从这份认
  const 项目ids = [...new Set([...分项目ids, ...件们("超时", "指定回复"), ...条们("验证").filter((x) => 销售步.includes(x.二)).map((x) => x.件), ...[...旧到期].filter((x) => x.型 === "next").map((x) => x.id), ...件们("安排回客户").flatMap((id) => 一("takeover", id)?.s ?? []), ...在装.flatMap((p) => p.项目?.({ 条们, 件们, 批们, 组, 一 }) ?? [])])];
  const 项目们 = new Map(await 读项目们(项目ids));
  await 判到期(me.id, 旧到期, 合并, 出, 现在, 项目们);

  const 单 = 单状态(判, 状, me.id);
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
  for (const x of 条们("交接")) if (出[x.id].态 === "要办" && 交接去向({ status: "待确认", to: 一("handover", x.件)?.x }, me.id) === "已改给别人") 出[x.id] = 已办("已改给别人");
  // 换人后重新审核的：还是我就只看（等审完），已换成别人就算完
  for (const x of 条们("交接")) { const h = 一("handover", x.件); if (h?.s === "待审核") 出[x.id] = h.x === me.id ? 只看 : 已办("已改给别人"); }
  单("交接审核", "handover", "待审核", { 待确认: "已通过", 已确认: "已通过", 已驳回: "已退回", 已撤回: "已撤回", 已作废: "已作废" });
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
  const 申请最新 = 只留最新(条们("申请入组"), (x) => `${x.件}|${x.二}`);
  // 各包的
  for (const p of 在装) await p.判({ me, 现在, 条们, 件们, 批们, 组, 状, 一, 项目们, 出, 判 });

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
  const 复核交给 = 复核org ? await (await import("@/lib/biz-core/lead-verify-route")).无效交给(复核org) : null;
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
  const 在走 = (p?: 项目行) => !!p && !p.result && !p.pooledAt;
  for (const 们 of await Promise.all([审批发运现况(me, 条们, 现在), 交接指定现况(me, 条们)])) for (const [id, 况] of 们) 出[id] = 况;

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
  for (const p of 在装) p.收尾?.(底, 出);
  return 出;
}


async function 读项目们(ids: string[]): Promise<[string, 项目行][]> {
  if (!ids.length) return [];
  const 行 = await 看全部(() => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, result: true, exceptionCategoryId: true, pooledAt: true, deletedAt: true, nextStepAt: true, awaitAssignAt: true, replyStartAt: true, replyEndAt: true, commissionOfflinePendingAt: true, commissionOfflineSettledAt: true } })));
  return 行.map((p) => [p.id, p]);
}

/** 原句查回来的时间是按字取的（库里存毫秒数） */
const 时刻 = (v: string | null) => new Date(/^\d+$/.test(v ?? "") ? Number(v) : v ?? 0);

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
