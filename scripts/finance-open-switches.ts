/**
 * 打开 / 撤回财务板块（T-1056）：写三个能力开关 finance-proof、invoice-by-amount、finance-board，并记启用时间。服务方脚本，不属于上线代码。
 * 「发票自动识别」invoice-ocr 不在这里开也不在这里撤（样票校准好、打开前先报 Even，T-1030 单独开）；写的时候它已经开着就停下。
 *
 *   看（含打开前核对）：  npx tsx scripts/finance-open-switches.ts <crm.db>
 *   打开：                npx tsx scripts/finance-open-switches.ts <crm.db> --write --已备份 <备份文件> --依据 <E 编号> --批准人 <名>
 *   看撤回：              npx tsx scripts/finance-open-switches.ts <crm.db> --revert
 *   撤回：                npx tsx scripts/finance-open-switches.ts <crm.db> --revert --write --已备份 <备份文件> --依据 <E 编号> --批准人 <名> [--仍撤 <总件数>]
 *
 * 不带 --write 不写。「财务管理」要先打开（这里不替它开，撤回也不碰它）。开关、启用时间、操作日志写在一个事务里。
 * 写的样子同 写能力开关()、记启用时间()、recordAudit()。运行中的服务过几秒自己读到，刷新两次页面再看。
 *
 * 打开前四条核对，不过就一个键都不写：财务名单里至少一位在职；名单里在职财务都看得到全部项目；没有勾过已开票却没填金额的单；
 * 没有「外币回款缺汇率且回款汇率没开」。后两条和 ent-money-switches 用同一份数（看现状()）。
 *
 * 撤回只有一种：本脚本改过的键全部还原到打开前（原来没有键就删掉）；打开前就开着的、不是本脚本写的不动；打开后有人改过就停下不写。
 * 有在职岗位账号时 --write 一律拒，先停用；有没处理完的单也拒，急撤带 --仍撤 <总件数>，和当场数出来的完全一样才放行，件数记进日志，业务数据一条不动。
 * 回收站里项目的单、已发货未签收只报数。启用时间：只删本脚本写的那个值，且财务没有任何业务记录；应用自己记的（含提醒扫描补记的）一律保留。
 * 整库备份（sqlite 的 .backup）要自己先做，这里核文件存在、不为空，文件名记进日志。
 * 退出码：0 好 / 1 没写 / 2 用法错。
 *
 * 服务器上没有 tsx，本机打成一个 cjs，放 app 目录下用服务器自带 node 跑（同 ent-money-switches.ts 头注）：
 *   npx esbuild scripts/finance-open-switches.ts --bundle --platform=node --format=cjs --target=node22 --alias:@=./src \
 *     --external:./src/generated/prisma --external:@/generated/prisma --external:@opentelemetry/api --outfile=finance-open-switches.cjs
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { 待核取消SQL, 挑待核取消 } from "@/packs/finance/lib/board/cancel-rule.mjs";
import { 平台待核取消SQL, 平台待确认退货SQL } from "@/packs/finance/lib/board/platform-rule.mjs";

/** 软链、硬链接都认得出 */
const 同一文件 = (a: string, b: string) => { const x = statSync(a), y = statSync(b); return x.dev === y.dev && x.ino === y.ino; };
const 岗位名 = "在职岗位账号";
const 开关们 = [["finance-proof", "财务确认"], ["invoice-by-amount", "按金额开票"], ["finance-board", "财务板块"]] as const;
const 能力键 = (k: string) => `enterprise.cap.${k}`;
const 启用时间键 = "enterprise.finance_board_since";
const 来源 = "finance-open-switches";
const 执行人 = "Becky（服务方）";
const 用法 = "用法：npx tsx scripts/finance-open-switches.ts <crm.db> [--revert] [--write --已备份 <备份文件> --依据 <E 编号> --批准人 <名>] [--仍撤 <总件数>，只给撤回]（库文件要存在）";

const [库, ...参] = process.argv.slice(2);
const 用错: () => never = () => { console.error(用法); process.exit(2); };
if (!库 || !existsSync(库)) 用错();
let 写 = false, 撤 = false, 仍撤: number | null = null;
const 值参 = new Map<string, string>();
for (let i = 0; i < 参.length; i++) {
  const x = 参[i], 下 = 参[i + 1];
  const 有值 = !!下 && !下.startsWith("-");
  if (x === "--write" && !写) 写 = true;
  else if (x === "--revert" && !撤) 撤 = true;
  else if (x === "--仍撤" && 仍撤 === null && 有值 && /^\d+$/.test(下)) 仍撤 = Number(参[++i]);
  else if (["--已备份", "--依据", "--批准人"].includes(x) && !值参.has(x) && 有值) 值参.set(x, 参[++i]);
  else 用错();
}
if (!撤 && 仍撤 !== null) 用错();
const 备份 = 值参.get("--已备份") ?? null, 依据 = 值参.get("--依据") ?? "", 批准人 = 值参.get("--批准人") ?? "";
const 批次号 = `${来源}-${randomUUID().slice(0, 8)}`;

let db: DatabaseSync, 事务开着 = false;
const 读行 = (键: string) => (db.prepare(`SELECT "value", "updatedAt" FROM "Setting" WHERE "key" = ?`).get(键) ?? null) as { value: string; updatedAt: number | string } | null;
const 读 = (键: string) => 读行(键)?.value ?? null;
const 全部 = (sql: string) => db.prepare(sql).all() as Record<string, unknown>[];
const 件 = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
/** Prisma 在 SQLite 里存毫秒整数；手写 SQL 默认值可能是文字 */
const 毫秒 = (v: unknown) => (v === null || v === undefined ? NaN : typeof v === "string" ? Date.parse(v) : Number(v));
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 库里的 JSON 形状各不相同
const 解 = (v: unknown): any => { try { return v === null ? null : JSON.parse(v as string); } catch { return null; } };
const 值话 = (v: string | null) => v ?? "没有这个键";

function 摆现值() {
  console.log(`库文件：${库}`);
  console.log(`财务管理：${读(能力键("finance-mgmt")) === "true" ? "开" : "没开"}`);
  for (const [k, 名] of [...开关们, ["invoice-ocr", "发票自动识别，本脚本不动"]]) console.log(`${k}（${名}）：库里 ${读(能力键(k)) ?? "没有这个键"}`);
  console.log(`启用时间：${读(启用时间键) ?? "还没记"}`);
}

/** 现口径（E-1631）：低价一律不能低于、两道拦是提醒；没设过 = 默认值就是这个。明确存成别的只提示，不代改 */
function 摆口径() {
  const 项 = [["低价办法", "enterprise.finance_low_price", "一律不能低于"], ["首款到账拦法", "enterprise.finance_gate_first", "提醒"], ["交付结清拦法", "enterprise.finance_gate_settle", "提醒"]];
  for (const [名, 键, 口径] of 项) {
    const v = 解(读(键));
    if (读(键) === null) console.log(`${名}：没设过，按默认「${口径}」`);
    else if (v === 口径) console.log(`${名}：${口径}`);
    else console.log(`!!! 注意：${名}现在是「${typeof v === "string" ? v : 读(键)}」，和口径「${口径}」不一样。脚本不改，要改去设置页`);
  }
}

/** 打开前四条核对。名单和可见范围用应用自己的函数，两个件数用 ent-money-switches-core.ts 的 看现状() */
async function 核对(): Promise<{ 过: boolean; 话: string }[]> {
  process.env.CRM_ENTERPRISE = "1";
  process.env.DATABASE_URL = `file:${path.resolve(库)}`;
  const { prisma } = await import("@/lib/prisma");
  try {
    const { 接上能力授权 } = await import("@/lib/capability-license");
    const { 看现状 } = await import("./ent-money-switches-core");
    const { 读组织于 } = await import("@/lib/biz-core/org");
    const { 开票列表财务, 板块开着时在名单 } = await import("@/lib/project-core/finance-board/people");
    const { 能看全部, 兼读全部, 只看的人 } = await import("@/lib/biz-core/permissions");
    await 接上能力授权();
    const s = await 看现状();
    const org = await 读组织于(prisma);
    const 名单 = [...(org.指定人?.财务 ?? 开票列表财务)].filter((id) => org.成员.has(id) && 板块开着时在名单(id, org));
    const 看不全 = 名单.filter((id) => !((能看全部({ id } as never, org) || 兼读全部({ id } as never, org)) && !只看的人(org, id))).length;
    const 汇率开着 = s.开关.find((x) => x.k === "payment-fx")!.生效, 缺率 = s.数.外币没汇率没确认;
    return [
      { 过: 名单.length > 0, 话: `财务名单里至少一位在职：在职 ${名单.length} 位` },
      { 过: 名单.length > 0 && 看不全 === 0, 话: `名单里在职财务都看得到全部项目：看不全 ${看不全} 位` },
      { 过: s.数.勾过没填金额 === 0, 话: `勾过「已开票」没填金额的项目：${s.数.勾过没填金额} 件` },
      { 过: 汇率开着 || 缺率 === 0, 话: 汇率开着 ? `外币回款缺汇率：${缺率} 笔${缺率 ? "（回款汇率已开，不挡；财务确认前要先补）" : ""}` : `外币回款缺汇率、回款汇率又没开：${缺率} 件` },
    ];
  } finally {
    await prisma.$disconnect();
  }
}

function 打开(核: { 过: boolean; 话: string }[]) {
  摆现值();
  摆口径();
  console.log("【打开前核对】");
  for (const x of 核) console.log(`  ${x.过 ? "过" : "没过"}  ${x.话}`);
  const 没过 = 核.filter((x) => !x.过).length;
  if (读(能力键("finance-mgmt")) !== "true") {
    console.log("财务管理没打开，先到设置里打开。什么都没写");
    return 写 ? 1 : 0;
  }
  if (读(能力键("invoice-ocr")) === "true") {
    console.log("!!! invoice-ocr（发票自动识别）已经开着：它要单独报过 Even 才开，先查清是谁开的。什么都没写");
    return 写 ? 1 : 0;
  }
  const 要改 = 开关们.filter(([k]) => 读(能力键(k)) !== "true");
  const 要记 = 读(启用时间键) === null;
  if (!写) {
    console.log(`只看，没写。加 --write 会打开：${要改.map(([, 名]) => 名).join("、") || "（无）"}${要记 ? "，并记启用时间" : ""}${没过 ? `；核对有 ${没过} 条没过，现在 --write 会拒` : ""}`);
    return 0;
  }
  if (!要改.length && !要记) {
    console.log("没有要改的");
    return 0;
  }
  if (没过) {
    console.log(`!!! 打开前核对有 ${没过} 条没过，什么都没写`);
    return 1;
  }
  const 现在 = Date.now();
  for (const [k, 名] of 要改) {
    const 键 = 能力键(k), 前 = 读(键);
    写键(键, "true", 现在);
    记日志(键, `打开${名}`, { 动作: "打开", 前, 后: "true" }, 现在);
  }
  if (要记) {
    const 值 = JSON.stringify(new Date(现在).toISOString());
    写键(启用时间键, 值, 现在);
    记日志(启用时间键, "打开财务板块，记启用时间", { 动作: "打开", 前: null, 后: 值 }, 现在);
  }
  console.log(`已写：${要改.map(([, 名]) => 名).join("、") || "（开关原来就开着）"}${要记 ? "；记了启用时间" : ""}`);
  return 0;
}

const 写键 = (键: string, 值: string, 现在: number) => db.prepare(`INSERT INTO "Setting" ("key", "value", "updatedAt") VALUES (?, ?, ?) ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value", "updatedAt" = excluded."updatedAt"`).run(键, 值, 现在);
/** 一个改动的键一条，照写库规矩：操作人固定服务方，写批准人、依据、批次号、改前改后、备份文件 */
const 记日志 = (键: string, 话: string, 详: Record<string, unknown>, 现在: number) => db.prepare(`INSERT INTO "AuditLog" ("id", "at", "userId", "userName", "action", "entity", "entityId", "summary", "detail") VALUES (?, ?, 'system', ?, 'update', 'Setting', ?, ?, ?)`)
  .run(randomUUID(), 现在, 执行人, 键, `${话}（依据 ${依据}）`, JSON.stringify({ 来源, ...详, 键, 执行人, 批准人, 依据, 批次号, 已备份: 备份, 说明: "服务方按客户方批准与指令执行，服务方账号本身没有正式库管理员权限" }));

/** 本脚本在这个键上最近记的一条 */
function 自己的日志(键: string) {
  for (const r of db.prepare(`SELECT "id", "at", "detail" FROM "AuditLog" WHERE "entity" = 'Setting' AND "entityId" = ? ORDER BY "at" DESC, rowid DESC`).all(键) as { id: string; at: unknown; detail: string | null }[]) {
    const 详 = 解(r.detail);
    if (详?.来源 === 来源) return { id: r.id, at: 毫秒(r.at), 详 };
  }
  return null;
}

/** 启用时间；没记过就用本脚本打开财务板块那一刻；都没有 = 0（全算打开后，宁可多拦） */
function 起点() {
  const t = Date.parse(解(读(启用时间键)) ?? "");
  if (!Number.isNaN(t)) return t;
  const 志 = 自己的日志(能力键("finance-board"));
  return 志?.详.动作 === "打开" ? 志.at : 0;
}

/**
 * 岗位账号（同 lib/biz-core/finance-people-fill.ts）：在财务 / 生产 / 发运名单里或从名单里拿掉过、在职、没有业务角色。
 * 财务名单没设过 = 写死的两位（lib/project-core/finance-board/people.ts）。板块一关，应用就不认这类账号，他们会当普通账号进全站
 */
function 岗位账号数() {
  const 原 = 解(读("enterprise.finance_people")) ?? {};
  const 列 = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").map((x: string) => x.trim()) : null);
  const ids = new Set<string>([...(列(原.财务) ?? ["cd4eh1t1dxiqop5iqcxxrhn83", "cac5a486e2a309fe20889da44"]), ...(列(原.生产) ?? []), ...(列(原.发运) ?? []), ...(列(原.拿掉的) ?? [])]);
  const 查 = db.prepare(`SELECT m."bizRole" AS 角 FROM "User" u LEFT JOIN "EntMember" m ON m."userId" = u."id" WHERE u."id" = ? AND u."active" = 1`);
  return [...ids].filter((id) => { const r = 查.get(id) as { 角: string | null } | undefined; return r && !String(r.角 ?? "").replace(/[,，\s]/g, ""); }).length;
}

function 数件() {
  const 起 = 起点();
  const 起后 = (表: string, 列: string, 条件: string) => 全部(`SELECT "${列}" AS t FROM "${表}" WHERE ${条件}`).filter((r) => 毫秒(r.t) >= 起).length;
  const 发货 = (条件: string) => 件(`SELECT COUNT(*) AS n FROM "EntShipment" WHERE ${条件}`);
  // 系统自动建、没人动过的发货单不算要处理（同 has-records.ts）
  const 没人动过 = `("createdById" = '系统:进生产备货' AND "requestedAt" IS NULL AND "readyAt" IS NULL)`;
  // 回收站里项目的单页面打不开、待办也不列（waiting.ts 活着），不拦，另报件数
  const 在回收站 = `"projectId" IN (SELECT "id" FROM "Project" WHERE "deletedAt" IS NOT NULL)`;
  let 回收站件 = 0;
  const 挂项目 = (数: (条件: string) => number, 条件: string) => { 回收站件 += 数(`${条件} AND ${在回收站}`); return 数(`${条件} AND NOT ${在回收站}`); };
  const 表件 = (表: string) => (条件: string) => 件(`SELECT COUNT(*) AS n FROM "${表}" WHERE ${条件}`);
  // 同一个判定（cancel-rule.mjs）；没记过启用时间 = 一件都没有
  const 取消们 = 挑待核取消(全部(待核取消SQL) as { deletedAt: unknown; cancelledAt: unknown; closedAt: unknown; loggedAt: unknown }[], 解(读(启用时间键)));
  const 取消件 = 取消们.filter((r) => r.deletedAt == null).length;
  回收站件 += 取消们.length - 取消件;
  const 甲 = [
    ["已确认回款（确认仍锁着）", 件(`SELECT COUNT(*) AS n FROM "EntProjectPayment" WHERE "confirmedAt" IS NOT NULL`)],
    ["平台批次已确认到账、没作废", 件(`SELECT COUNT(*) AS n FROM "EntPlatformSettle" s WHERE s."voidedAt" IS NULL AND EXISTS (SELECT 1 FROM "EntPlatformReceipt" r WHERE r."settleId" = s."id" AND r."confirmedAt" IS NOT NULL AND r."voidedAt" IS NULL)`)],
    ["已作废的平台批次（作废也改不回）", 件(`SELECT COUNT(*) AS n FROM "EntPlatformSettle" WHERE "voidedAt" IS NOT NULL`)],
    ["已放行 / 已发出的发货单", 发货(`"status" IN ('已放行', '已安排', '已发货', '已签收')`)],
    ["已生效的改合同（项目金额已变）", 件(`SELECT COUNT(*) AS n FROM "EntContractChange" WHERE "status" = '已生效'`)],
    ["发货带动过节点推进（次）", 件(`SELECT COUNT(*) AS n FROM "AuditLog" WHERE "entity" = 'Project' AND "action" = 'shipment-push' AND instr("detail", '"到":') > 0`)],
    ["红字发票", 件(`SELECT COUNT(*) AS n FROM "EntProjectInvoice" WHERE "amount" < 0 AND "voidedAt" IS NULL`)],
    ["已确认退款", 件(`SELECT COUNT(*) AS n FROM "EntRefund" WHERE "status" = '已确认'`)],
    ["低价成交记录", 件(`SELECT COUNT(*) AS n FROM "EntPriceLog" WHERE "kind" = '低价'`)],
  ];
  const 乙: [string, number, string][] = [
    ["没走完的发货单", 挂项目(发货, `"status" NOT IN ('已发货', '已签收', '已取消') AND NOT ${没人动过}`), "发运或财务按状态办完或取消"],
    ["待审 / 待重审的改合同", 挂项目(表件("EntContractChange"), `"status" IN ('待审', '待重审')`), "财务审（或发起人撤回）"],
    ["待签回的改合同", 挂项目(表件("EntContractChange"), `"status" = '已同意'`), "发起人上传签回件生效，或撤回"],
    ["在途开票申请", 挂项目(表件("EntInvoiceRequest"), `"status" = '待开'`), "财务开票或退回"],
    ["待确认退款单", 挂项目(表件("EntRefund"), `"status" = '待确认'`), "财务确认或退回"],
    ["没结的平台批次", 件(`SELECT COUNT(*) AS n FROM "EntPlatformSettle" WHERE "status" = '待核' AND "voidedAt" IS NULL`), "财务结清或作废"],
    ["待确认的平台到账", 件(`SELECT COUNT(*) AS n FROM "EntPlatformReceipt" r JOIN "EntPlatformSettle" s ON s."id" = r."settleId" WHERE r."confirmedAt" IS NULL AND r."voidedAt" IS NULL AND s."voidedAt" IS NULL`), "财务确认或作废"],
    ["打开后记的、待确认的回款", 挂项目((条) => 起后("EntProjectPayment", "createdAt", 条), `"confirmedAt" IS NULL`), "财务确认"],
    ["打开后录的、待确认的发票", 挂项目((条) => 起后("EntProjectInvoice", "createdAt", 条), `"confirmedAt" IS NULL AND "voidedAt" IS NULL`), "财务确认或作废"],
    ["待确认的订单取消", 取消件 + 全部(平台待核取消SQL).length, "财务确认"],
    ["待确认的平台退货", 全部(平台待确认退货SQL).length, "财务确认"],
    [岗位名, 岗位账号数(), "系统管理员先停用（或给业务角色）：板块一关他们会当普通账号进全站"],
  ];
  const 业务表 = ["EntProjectFinance", "EntPriceLog", "EntRefund", "EntContractChange", "EntPaymentStage", "EntPaymentAlloc", "EntInvoiceRequest", "EntCustomerBilling", "EntPlatformSettle", "EntPlatformSettleItem", "EntPlatformReceipt", "EntShipment"];
  // 打开后录的合同、回款、发票（没确认也算）、有节点推进的单都算（首款到账在商机阶段，只认订单会漏）：删了启用时间，再打开时这些新单会变成老单，两道拦就放过了
  const 有业务 = 业务表.some((t) => 件(`SELECT COUNT(*) AS n FROM "${t}"`) > 0)
    || 起后("EntProjectPayment", "createdAt", "1 = 1") > 0 || 起后("EntProjectInvoice", "createdAt", "1 = 1") > 0 || 起后("EntProjectContract", "createdAt", "1 = 1") > 0
    || 起后("ProjectNodeLog", "at", `"kind" = 'node'`) > 0
    || 起后("EntProjectPayment", "confirmedAt", `"confirmedAt" IS NOT NULL`) > 0 || 起后("EntProjectInvoice", "confirmedAt", `"confirmedAt" IS NOT NULL`) > 0;
  const 已发货 = 发货(`"status" = '已发货' AND NOT ${在回收站}`);
  const 旧勾没勾 = 件(`SELECT COUNT(*) AS n FROM "Project" p WHERE p."deletedAt" IS NULL AND COALESCE(p."invoiced", 0) = 0 AND (SELECT COALESCE(SUM(i."amount"), 0) FROM "EntProjectInvoice" i WHERE i."projectId" = p."id" AND i."voidedAt" IS NULL) > 0`);
  return { 甲, 乙, 有业务, 回收站件, 已发货, 旧勾没勾 };
}

function 撤回() {
  摆现值();
  const { 甲, 乙, 有业务, 回收站件, 已发货, 旧勾没勾 } = 数件();
  console.log("【甲 退不回：撤回后仍在、照样生效】");
  for (const [名, n] of 甲) console.log(`  ${名}：${n}`);
  console.log("【乙 关之前要先处理：关了界面就没有处理入口】");
  for (const [名, n, 谁办] of 乙) console.log(`  ${名}：${n}${n ? `（${谁办}）` : ""}`);
  // 岗位账号单算：要关板块时一律拒、不能用 --仍撤 放过；这次不关板块就不相干
  const 要急撤的 = 乙.filter(([名]) => 名 !== 岗位名);
  const 总 = 要急撤的.reduce((和, [, n]) => 和 + n, 0);
  console.log(`  乙类合计（不含岗位账号）：${总}`);
  console.log("【只报数，不拦】");
  console.log(`  已发货未签收（项目负责人签收）：${已发货}`);
  console.log(`  回收站里项目的上述单据（页面打不开）：${回收站件}`);
  console.log(`  有有效发票、旧勾选没勾：${旧勾没勾} 单，撤后请财务核，别重开`);

  // 财务确认排在按金额开票前面撤
  const 档 = (["finance-board", "finance-proof", "invoice-by-amount"] as const).map((k) => 开关们.find((x) => x[0] === k)!);
  const 要改: { k: string; 名: string; 键: string; 后: string | null; 撤的日志: string }[] = [], 停: string[] = [];
  for (const [k, 名] of 档) {
    const 键 = 能力键(k), 行 = 读行(键), 志 = 自己的日志(键);
    if (!志) { console.log(`${名}：不是这个脚本打开的，不动（现在 ${值话(行?.value ?? null)}）`); continue; }
    const 改过 = 行 ? 毫秒(行.updatedAt) > 志.at : false;
    if (志.详.动作 !== "打开") {
      if (改过 && 行?.value === "true") 停.push(`${名}：撤回过之后又有人打开了`);
      else console.log(`${名}：已经撤回过，不动`);
      continue;
    }
    if (!行 || 行.value !== "true" || 改过 || 志.详.前 === undefined) 停.push(`${名}：打开之后有人改过（现在 ${值话(行?.value ?? null)}）`);
    else 要改.push({ k, 名, 键, 后: 志.详.前, 撤的日志: 志.id });
  }
  if (停.length) {
    for (const 话 of 停) console.log(`!!! ${话}，先查清。什么都没写`);
    return 写 ? 1 : 0;
  }
  if (!要改.length) {
    console.log("没有要撤的");
    return 0;
  }
  const 板块还开 = !要改.some((x) => x.k === "finance-board") && 读(能力键("finance-board")) === "true";
  // 只删本脚本写进去、现在还是那个值的；打开前就有的、应用自己记的（waiting.ts 扫描补记）保留
  const 时志 = 自己的日志(启用时间键), 现时 = 读(启用时间键);
  const 我写的 = 现时 !== null && 时志?.详.动作 === "打开" && 时志.详.后 === 现时;
  const 删时间 = !板块还开 && !有业务 && 我写的;
  const 时间话 = 板块还开 ? "启用时间：财务板块还开着，不动" : 现时 === null ? "启用时间：本来就没记" : !我写的 ? "启用时间：不是这个脚本写的，保留" : 有业务
    ? "启用时间：已经有财务业务记录，保留（再打开时新老单仍按第一次算）" : "启用时间：没有任何财务业务记录，删掉";
  for (const x of 要改) console.log(`${x.名}：true → ${值话(x.后)}`);
  console.log(时间话);
  const 挡 = 要急撤的.filter(([, n]) => n > 0);
  // 岗位账号不能急撤放过：板块一关他们按普通账号进全站，看得到公海客户
  const 岗 = 要改.some((x) => x.k === "finance-board") ? 乙.find(([名]) => 名 === 岗位名)?.[1] ?? 0 : 0, 岗话 = `在职岗位账号 ${岗} 个：板块一关他们会当普通账号进全站，请系统管理员先停用（或给业务角色），急撤也不能跳过`;
  if (!写) {
    console.log(岗 ? `只看，没写。${岗话}` : 总 ? `只看，没写。乙类还有 ${挡.length} 项共 ${总} 件没处理，现在 --write 会拒；急撤加 --仍撤 ${总}` : "只看，没写。真撤要加 --write --已备份 <备份文件> --依据 <E 编号> --批准人 <名>");
    return 0;
  }
  if (岗) {
    console.log(`!!! 不撤：${岗话}。什么都没写`);
    return 1;
  }
  if (仍撤 !== null && 仍撤 !== 总) {
    console.log(`!!! 不撤：--仍撤 ${仍撤} 和现在数出来的 ${总} 件不一样。什么都没写`);
    return 1;
  }
  if (总 && 仍撤 === null) {
    console.log(`!!! 不撤：先处理 ${挡.map(([名, n, 谁办]) => `${名} ${n}（${谁办}）`).join("；")}。急撤加 --仍撤 ${总}。什么都没写`);
    return 1;
  }
  const 强撤 = 总 ? { 仍撤件数: 总, 仍撤明细: Object.fromEntries(挡.map(([名, n]) => [名, n])) } : {};
  if (总) console.log(`!!! 带着 ${总} 件没处理的撤回：数据一条不动，再打开还在`);
  const 现在 = Date.now();
  for (const x of 要改) {
    if (x.后 === null) db.prepare(`DELETE FROM "Setting" WHERE "key" = ?`).run(x.键);
    else 写键(x.键, x.后, 现在);
    记日志(x.键, `撤回${x.名}，回到打开前`, { 动作: "撤回", 前: "true", 后: x.后, 撤的日志: x.撤的日志, ...强撤 }, 现在);
  }
  if (删时间) {
    const 前 = 读(启用时间键);
    db.prepare(`DELETE FROM "Setting" WHERE "key" = ?`).run(启用时间键);
    记日志(启用时间键, "撤回财务板块，删启用时间", { 动作: "撤回", 前, 后: null, ...强撤 }, 现在);
  }
  console.log(`已撤回：${要改.map((x) => x.名).join("、")}`);
  return 0;
}

async function 跑() {
  if (写) {
    const 缺 = !备份 ? "先做整库备份，带上 --已备份 <备份文件>" : !existsSync(备份) || !statSync(备份).isFile() || statSync(备份).size === 0 ? "--已备份 的文件不存在或是空的" : 同一文件(备份, 库) ? "--已备份 填的就是库文件自己，不算备份"
      : !依据 || !批准人 ? "带上 --依据 <E 编号> 和 --批准人 <名>" : "";
    if (缺) { console.error(`${缺}。什么都没写`); process.exitCode = 1; return; }
  }
  try {
    const 核 = 撤 ? [] : await 核对();
    db = new DatabaseSync(库, { readOnly: !写 });
    db.exec("PRAGMA busy_timeout = 5000");
    if (写) { db.exec("BEGIN IMMEDIATE"); 事务开着 = true; }
    const 码 = 撤 ? 撤回() : 打开(核);
    if (写) { db.exec("COMMIT"); 事务开着 = false; }
    process.exitCode = 码;
  } catch (e) {
    if (事务开着) db.exec("ROLLBACK");
    console.error(`没写成：${(e as Error).message}`);
    process.exitCode = 1;
  } finally {
    db?.close();
  }
}

void 跑();
