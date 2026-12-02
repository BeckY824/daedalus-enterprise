/**
 * 六万历史导入项目：结束 + 隐藏标记（客户 E-672 … E-687，以最后一条为准）的正式库一次性写入脚本。服务方数据脚本，不属于上线代码。
 * 方案：Opensource_CRM/05-反馈与复盘/客户-Even/草稿-E62k/写入方案-草稿.md（第三、四、五、八节）。必须先上代码（Project.historyHideAt 这一列已存在）。
 *
 * 认批：Project.source = 'history-analysis' 且 importBatch = 批次来源（默认 20261118T181620-b9a6f4）、没进回收站（deletedAt 空）、
 *   pooledAt 非空、ownerId 空（无负责人）、客户没删且在客户公海（CustomerPool）。再去掉「不动」的客户（按客户编号，整个客户的项目都不进）：
 *   - 没有联系方式（Customer.phone / ContactMethod / 没删联系人的 phone·wechat / CustomerExtra 的 wechat·whatsapp·email 全空）
 *   - 名字不是单个字、又是占位名（纯数字、test、测试CRM）
 *   - --不动名单 <csv> 里的客户编号（第一列或表头「客户编号」那列；方案里 449 位的清单；写入时必给，兜住「巴林」这类规则认不出的）
 *   以上三类取并集 = 方案里不动的 449 位；单字名（702 位）照常进本批。用 --expect 61629 卡总数。
 * 写什么（每个项目按现状分四类）：
 *   线索进行中（phase 线索、result 空）→ result = 线索流失、closedAt = H，加节点记录；
 *   商机进行中（phase 商机、result 空）→ result = 丢单、closedAt = H，加节点记录；
 *   线索 / 商机早已有结局（result 已是线索流失 / 丢单）→ 只加 historyHideAt，结局、closedAt 不改，不加节点记录。
 *   别的形态（订单阶段、成功交付、异常状态、phase 不认识）整批不写，退出码 1。
 *   四类都写 historyHideAt = H（整数毫秒，整批同一个 H；H = 开写那一秒的毫秒值，批次号里的时间就是 H）。phase / node / ownerId / pooledAt /
 *   updatedAt / 客户表 / 公海表 / 沟通记录 一行不动。
 *   节点记录（ProjectNodeLog，仅新结束的）：kind = node、userId = system、at = H、阶段节点同原来、toResult = 结局、reason =「无效原因：历史导入・非在跟」；
 *   执行人写在 AuditLog 批次汇总行和 jsonl 里：Becky（服务方），说明含「服务方账号本身没有正式库管理员权限」。
 *   企业字典 EntDictItem（kind = invalid）新增「历史导入・非在跟」，停用（不给销售在页面上选）；已有且停用就沿用，已有且启用就整批不写。
 *   AuditLog 只写批次汇总 1 行（撤回另写 1 行），不逐项目写；逐项目的改前 / 改后写 jsonl（--log）。
 * 用法（本机，代码副本根目录；服务器没有 tsx，先 esbuild 打成 cjs 再 scp，同 ent-e218-two-status-write.ts 头注）：
 *   空跑：npx tsx scripts/ent-62k-hide-write.ts <crm.db> --dry --不动名单 <449.csv> [--expect 61629] [--列表 <out.csv>]
 *   正式上线执行命令：CONFIRM=yes npx tsx scripts/ent-62k-hide-write.ts <crm.db> --expect 61629 --不动名单 <449.csv> --待写名单 <csv> --基准 <空跑时刻> --允许跳过 0 --分段 5000 --备份 <备份.db> --log <批次.jsonl>
 *   （注：正式上线一律用上面「正式上线执行命令」那一行；下面的「写入」只是参数全集，不用来上线。）
 *   写入：CONFIRM=yes npx tsx scripts/ent-62k-hide-write.ts <crm.db> --expect 61629 --不动名单 <449.csv> --基准 <空跑时刻> --备份 <备份.db> --log <批次.jsonl> [--待写名单 <csv>] [--分段 5000] [--限 200] [--允许跳过 0]
 *   撤回：CONFIRM=yes npx tsx scripts/ent-62k-hide-write.ts <crm.db> --撤回 <批次号> --读日志 <原批次.jsonl> --备份 <备份.db> --log <撤回.jsonl> [--分段 N]
 *        （--dry 同样可用：只列要撤的和要跳过的，不写）
 *   --基准 Ms    空跑时打印的基准时刻（整数毫秒）；真写必传，每行核 Customer.lastFollowAt <= 基准时刻，晚于它则跳过并写入跳过清单
 *   --待写名单   可选传入空跑 --列表 导出的 csv；真写逐行再核公海 / 无负责人 / lastFollowAt <= 基准时刻，任一不满足写入跳过清单（以上客户三条件为预期跳过，不计入 --允许跳过）
 *   --expect N   实写前核待写行数（有 --限 时核限后的数），不等整批不写、连备份都不做，退出码 1
 *   --分段 N     每 N 个项目一个事务（默认单事务）。段间若有项目状态被动过（已结束/改阶段/来源批次不符等）：超过 --允许跳过（默认 0）就停并退回当段，已提交的段留着，用 --撤回 回退
 *   --限 N       只写前 N 个项目（按客户编号、项目 id 排序），小批试写用；取满 N 个后，当前这位客户剩下的项目一并带上（同一位客户只落一个批次），
 *                所以实数可能多于 N；--expect 核的、dry 打印的都是截断后的实数。写完「再算一遍待写」显示不受 --限 截断的剩余总数。撤回照样按批次号
 *   --撤回       只动「当前值仍等于本批写入值」的行：result / closedAt / historyHideAt 仍是写入值、仍无负责人、pooledAt 没变、客户没有新跟进、节点记录还在；
 *                其余跳过并列清单（退出码仍 0）。撤回汇总行 detail 带「完成」：中途某段出错则为 false，可再跑撤回补完（判() 幂等，已撤的自动跳过，--log 换新文件名）；
 *                已「完成: true」的再撤退出码 1。字典项照旧停用
 *   --log 指向的文件已存在也退出码 2（不追加）。开头先用 PRAGMA table_info 核用到的列，缺了退出码 1（在备份之前）。
 *   参数不认识 / 缺必填一律退出码 2，库都不打开。出问题整批（或本段）回滚、退出码 1。
 * 顺序：备份 → --dry → 小批 --限 200 --expect 200 并回读 → 全量（--expect 剩余数）→ 再 --dry 应为 0。
 * 日志不含客户名，只有客户编号和项目 id。
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import * as 前缀件 from "./ent-batch-audit-prefix";

const 脚本 = "ent-62k-hide-write.ts";
const 件名 = "六万历史导入项目 结束并隐藏";
const 执行人 = "Becky（服务方）";
const 无权限句 = "服务方账号本身没有正式库管理员权限，本次由服务方按客户 E-672 … E-687 的口径写入";
const 依据 = "E-679/E-685/E-687";
const 原因字典名 = "历史导入・非在跟";
const 节点原因 = `无效原因：${原因字典名}`;
const 默认来源批次 = "20261118T181620-b9a6f4";
const 批次式 = /^e62k-\d{14}-[0-9a-f]{6}$/;
const 前缀 = (批次: string) => `[批次 ${批次} · 执行：${执行人} · 依据 ${依据}]`;

/* ---------- 参数 ---------- */
const argv = process.argv.slice(2);
const 带值 = ["--expect", "--分段", "--撤回", "--log", "--备份", "--不动名单", "--读日志", "--列表", "--限", "--允许跳过", "--批次来源", "--基准", "--待写名单"];
前缀件.核参数(argv, ["--dry"], 带值);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 库 = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && 带值.includes(argv[i - 1])));
const 空跑 = argv.includes("--dry");
const 撤参 = 取("--撤回");
const 日志文件 = 取("--log");
const 备份文件 = 取("--备份");
const 不动名单 = 取("--不动名单");
const 读日志 = 取("--读日志");
const 列表文件 = 取("--列表");
const 待写名单 = 取("--待写名单");
const 来源批次 = 取("--批次来源") ?? 默认来源批次;
const 整数参 = (k: string, 最小: number): number | undefined => {
  const v = 取(k);
  if (v === undefined) return undefined;
  if (!/^\d+$/.test(v) || Number(v) < 最小) { console.error(`${k} 要填 >= ${最小} 的整数，「${v}」不是，不跑（什么都没写）`); process.exit(2); }
  return Number(v);
};
const 预期 = 整数参("--expect", 0);
const 段 = 整数参("--分段", 1);
const 限 = 整数参("--限", 1);
const 允许跳过 = 整数参("--允许跳过", 0) ?? 0;
const 基准参 = 整数参("--基准", 0);
const 用法错 = (m: string): never => { console.error(`${m}，不跑（什么都没写）`); process.exit(2); };
if (!库) 用法错("缺库路径。用法：<crm.db> --dry | --expect N … | --撤回 <批次号> …（见脚本头注）");
if (撤参 != null) {
  if (!批次式.test(撤参)) 用法错(`--撤回 要填本脚本写入的批次号（e62k-<14 位北京时间>-<6 位>），「${撤参}」不是`);
  if (!读日志) 用法错("撤回要带 --读日志 <原批次的 jsonl>（逐项目的写入值都在里面）");
  if (!空跑 && (!备份文件 || !日志文件)) 用法错("撤回写库要带 --备份 <备份.db> 和 --log <撤回日志.jsonl>");
} else {
  if (!空跑 && (预期 === undefined || 基准参 === undefined || !备份文件 || !日志文件 || !不动名单)) 用法错("写库要带 --expect N、--基准 <空跑毫秒>、--备份 <备份.db>、--log <批次.jsonl>、--不动名单 <csv>");
}
if (日志文件 && existsSync(日志文件)) 用法错(`--log 指向的文件已存在：${日志文件}（不追加，换个名字）`);
if (!空跑 && process.env.CONFIRM !== "yes") 用法错("写库要带 CONFIRM=yes");

const 打开 = DatabaseSync as unknown as new (路径: string, 选项?: { readOnly: boolean }) => DatabaseSync;
const db = 空跑 ? new 打开(库!, { readOnly: true }) : new 打开(库!);
db.exec("PRAGMA busy_timeout = 15000");

type 行 = Record<string, unknown>;
const 一 = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as 行 | undefined;
const 全 = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as 行[];
const 北京 = (ms: number) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
const 毫秒或空 = (v: unknown): number | null => (v == null ? null : Number(v));
const 新id = (T: number) => "c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24);
const 日志们: string[] = [];
const 记 = (s: string) => { console.log(s); 日志们.push(s); };
const 停 = (m: string): never => { console.log(`停：${m}`); process.exitCode = 1; db.close(); process.exit(1); };
const 写jsonl = (o: Record<string, unknown>) => { if (日志文件) appendFileSync(日志文件, JSON.stringify(o) + "\n"); };
if (日志文件) { mkdirSync(dirname(日志文件), { recursive: true }); }

/* ---------- 列核对 ---------- */
const 要用的列: Record<string, string[]> = {
  Project: ["id", "customerId", "ownerId", "phase", "node", "result", "closedAt", "pooledAt", "historyHideAt", "source", "importBatch", "deletedAt"],
  Customer: ["id", "customerNo", "name", "phone", "lastFollowAt", "deletedAt"],
  CustomerPool: ["customerId"],
  ContactMethod: ["customerId", "value"],
  Contact: ["customerId", "phone", "wechat", "deletedAt"],
  CustomerExtra: ["customerId", "wechat", "whatsapp", "email"],
  ProjectNodeLog: ["id", "projectId", "userId", "at", "fromPhase", "fromNode", "fromResult", "toPhase", "toNode", "toResult", "reason", "categoryId", "kind"],
  AuditLog: ["id", "at", "userId", "userName", "action", "entity", "entityId", "summary", "detail"],
  EntDictItem: ["id", "kind", "name", "sort", "active", "createdAt"],
};
function 核列() {
  const 缺: string[] = [];
  for (const [表, 列们] of Object.entries(要用的列)) {
    const 有 = new Set(全(`PRAGMA table_info("${表}")`).map((r) => String(r.name)));
    for (const 列 of 列们) if (!有.has(列)) 缺.push(`${表}.${列}`);
  }
  if (缺.length) 停(`库里缺脚本要用的列：${缺.join("、")}（先上代码 / 迁移），什么都没写`);
}

/* ---------- 选批 ---------- */
type 分类 = "线索进行中" | "商机进行中" | "线索已结" | "商机已结";
type 待写 = {
  项目id: string; 客户id: string; 客户编号: number; 分类: 分类; 阶段: string; 节点: string;
  result: string | null; closedAt: number | null; pooledAt: number; 客户最后跟进: number | null;
};
const 结局 = (c: 分类): string => (c.startsWith("线索") ? "线索流失" : "丢单");
const 进行中 = (c: 分类) => c.endsWith("进行中");

function 读不动名单(): Set<number> {
  const s = new Set<number>();
  if (!不动名单) return s;
  const 行们 = readFileSync(不动名单, "utf8").replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  let 列 = 0;
  const 头 = 行们[0]?.split(",") ?? [];
  const 头位 = 头.findIndex((h) => h.trim() === "客户编号");
  if (头位 >= 0) { 列 = 头位; 行们.shift(); }
  for (const l of 行们) {
    const v = l.split(",")[列]?.trim();
    if (v && /^\d+$/.test(v)) s.add(Number(v));
    else if (v) 停(`不动名单里有不是客户编号的值「${v}」`);
  }
  return s;
}

const 占位名 = (n: string) => { const t = n.trim(); return [...t].length !== 1 && (/^\d+$/.test(t) || /^(test|测试crm)$/i.test(t)); };

// 名单 csv 里「类」列（空跑 --列表 导出）：项目 id → 空跑时的分类；没有「类」列就不核
const 名单类 = new Map<string, string>();
function 读待写名单(): string[] {
  if (!待写名单) return [];
  const 行们 = readFileSync(待写名单, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  const 头 = 行们[0]?.split(",") ?? [];
  const 头位 = 头.findIndex((h) => h.trim() === "项目编号");
  const 列 = 头位 >= 0 ? 头位 : 1;
  const 类位 = 头.findIndex((h) => h.trim() === "类");
  if (头位 >= 0) 行们.shift();
  名单类.clear();
  if (类位 >= 0) for (const l of 行们) { const c = l.split(","); const id = c[列]?.trim(); const 类 = c[类位]?.trim(); if (id && 类) 名单类.set(id, 类); }
  return [...new Set(行们.map((l) => l.split(",")[列]?.trim()).filter((x): x is string => Boolean(x)))];
}

const 联系方式SQL = `(CASE WHEN (c.phone IS NOT NULL AND trim(c.phone) <> '')
  OR EXISTS (SELECT 1 FROM ContactMethod m WHERE m.customerId = c.id AND trim(m.value) <> '')
  OR EXISTS (SELECT 1 FROM Contact t WHERE t.customerId = c.id AND t.deletedAt IS NULL AND ((t.phone IS NOT NULL AND trim(t.phone) <> '') OR (t.wechat IS NOT NULL AND trim(t.wechat) <> '')))
  OR EXISTS (SELECT 1 FROM CustomerExtra e WHERE e.customerId = c.id AND ((e.wechat IS NOT NULL AND trim(e.wechat) <> '') OR (e.whatsapp IS NOT NULL AND trim(e.whatsapp) <> '') OR (e.email IS NOT NULL AND trim(e.email) <> '')))
  THEN 1 ELSE 0 END) AS has`;

type 选批 = { 待写: 待写[]; 底数: number; 不动: { 无联系方式: number; 占位名: number; 名单: number; 合计: number }; 名单多出: number; 形态不符: string[]; 限前: number };
function 选(不截断 = false, 过滤基准?: number): 选批 {
  const 名单 = 读不动名单();
  const 指定项目 = !不截断 && 待写名单 ? 读待写名单() : [];
  if (!不截断 && 待写名单 && !指定项目.length) return { 待写: [], 底数: 0, 限前: 0, 形态不符: [], 名单多出: 名单.size, 不动: { 无联系方式: 0, 占位名: 0, 名单: 0, 合计: 0 } };
  const 底 = 指定项目.length
    ? (() => {
        db.exec("CREATE TEMP TABLE IF NOT EXISTS _plan_ids (id TEXT PRIMARY KEY); DELETE FROM _plan_ids;");
        const ins = db.prepare("INSERT OR IGNORE INTO _plan_ids (id) VALUES (?)");
        for (const pid of 指定项目) ins.run(pid);
        const 非批 = 全(`
          SELECT ids.id AS pid, p.id AS found, p.source, p.importBatch, p.deletedAt, c.deletedAt AS cdel, p.historyHideAt
          FROM _plan_ids ids
          LEFT JOIN Project p ON p.id = ids.id
          LEFT JOIN Customer c ON c.id = p.customerId
          WHERE p.id IS NULL OR c.id IS NULL OR p.source IS NOT 'history-analysis' OR p.importBatch IS NOT ?
            OR p.deletedAt IS NOT NULL OR c.deletedAt IS NOT NULL OR p.historyHideAt IS NOT NULL`, 来源批次);
        if (非批.length) {
          for (const x of 非批.slice(0, 20)) 记(`  名单不合规：项目 ${x.pid}（found=${x.found ?? "无"}, source=${x.source ?? "无"}, importBatch=${x.importBatch ?? "无"}, deletedAt=${x.deletedAt ?? "空"}, historyHideAt=${x.historyHideAt ?? "空"}）`);
          停(`--待写名单 里有 ${非批.length} 个项目不符合批次/来源/状态要求，整批不写`);
        }
        return 全(`
          SELECT p.id AS pid, p.customerId AS cid, c.customerNo AS no, c.name AS cname, p.phase, p.node, p.result, p.closedAt, p.pooledAt, c.lastFollowAt AS lf,
            ${联系方式SQL}
          FROM _plan_ids ids
          JOIN Project p ON p.id = ids.id
          JOIN Customer c ON c.id = p.customerId
          LEFT JOIN CustomerPool cp ON cp.customerId = c.id
          WHERE p.source = 'history-analysis' AND p.importBatch = ? AND p.deletedAt IS NULL AND c.deletedAt IS NULL AND p.historyHideAt IS NULL
          ORDER BY c.customerNo, p.id`, 来源批次);
      })()
    : 全(`
    SELECT p.id AS pid, p.customerId AS cid, c.customerNo AS no, c.name AS cname, p.phase, p.node, p.result, p.closedAt, p.pooledAt, c.lastFollowAt AS lf,
      ${联系方式SQL}
    FROM Project p JOIN Customer c ON c.id = p.customerId JOIN CustomerPool cp ON cp.customerId = c.id
    WHERE p.source = 'history-analysis' AND p.importBatch = ? AND p.deletedAt IS NULL AND p.pooledAt IS NOT NULL
      AND (p.ownerId IS NULL OR p.ownerId = '') AND c.deletedAt IS NULL AND p.historyHideAt IS NULL
      ${过滤基准 !== undefined ? `AND (c.lastFollowAt IS NULL OR c.lastFollowAt <= ?)` : ""}
    ORDER BY c.customerNo, p.id`, ...(过滤基准 !== undefined ? [来源批次, 过滤基准] : [来源批次]));
  const 不动客户 = { 无: new Set<number>(), 占: new Set<number>(), 单: new Set<number>(), 并: new Set<number>() };
  const 在底 = new Set<number>();
  const 待: 待写[] = [];
  const 不符: string[] = [];
  for (const r of 底) {
    const no = Number(r.no);
    在底.add(no);
    const 无 = Number(r.has) === 0, 占 = 占位名(String(r.cname ?? "")), 单 = 名单.has(no);
    if (无) 不动客户.无.add(no);
    if (占) 不动客户.占.add(no);
    if (单) 不动客户.单.add(no);
    if (无 || 占 || 单) { 不动客户.并.add(no); continue; }
    const phase = String(r.phase), result = (r.result as string | null) ?? null;
    let 类: 分类 | null = null;
    if (phase === "线索" && result == null) 类 = "线索进行中";
    else if (phase === "商机" && result == null) 类 = "商机进行中";
    else if (phase === "线索" && result === "线索流失") 类 = "线索已结";
    else if (phase === "商机" && result === "丢单") 类 = "商机已结";
    if (!类) { 不符.push(`项目 ${r.pid}（客户 NO.${no}）阶段「${phase}」结局「${result ?? "空"}」`); continue; }
    待.push({
      项目id: String(r.pid), 客户id: String(r.cid), 客户编号: no, 分类: 类, 阶段: phase, 节点: String(r.node),
      result, closedAt: 毫秒或空(r.closedAt), pooledAt: Number(r.pooledAt ?? 0), 客户最后跟进: 毫秒或空(r.lf),
    });
    if (进行中(类) && r.closedAt != null) 不符.push(`项目 ${r.pid}（客户 NO.${no}）没结局却有 closedAt`);
    if (!进行中(类) && r.closedAt == null) 不符.push(`项目 ${r.pid}（客户 NO.${no}）已有结局却没有 closedAt`);
  }
  if (指定项目.length && 不动客户.单.size > 0) {
    const 列表 = [...不动客户.单].sort((a, b) => a - b).slice(0, 20).map((n) => `NO.${n}`).join("、");
    停(`--待写名单 里混进 ${不动客户.单.size} 位不动名单客户（${列表}），整批停下不写`);
  }
  const 多 = [...名单].filter((n) => !在底.has(n)).length;
  const 限前 = 待.length;
  let 截 = 待.length;
  if (限 && !不截断 && 待.length > 限) {
    截 = 限;
    while (截 < 待.length && 待[截].客户编号 === 待[截 - 1].客户编号) 截 += 1; // 同一位客户的项目不拆进两个批次
  }
  return {
    待写: 待.slice(0, 截), 底数: 底.length, 限前, 形态不符: 不符, 名单多出: 多,
    不动: { 无联系方式: 不动客户.无.size, 占位名: 不动客户.占.size, 名单: 不动客户.单.size, 合计: 不动客户.并.size },
  };
}

function 统计(待: 待写[]): Record<分类, number> {
  const o: Record<分类, number> = { 线索进行中: 0, 商机进行中: 0, 线索已结: 0, 商机已结: 0 };
  for (const r of 待) o[r.分类] += 1;
  return o;
}
function 分段切(n: number, 段长: number | undefined): [number, number][] {
  const 长 = 段长 ?? Math.max(n, 1);
  const o: [number, number][] = [];
  for (let i = 0; i < n; i += 长) o.push([i, Math.min(n, i + 长)]);
  return o;
}
function 备份(去: string) {
  if (existsSync(去)) 停(`备份文件已存在：${去}（不覆盖，换个名字）`);
  mkdirSync(dirname(去), { recursive: true });
  const t = performance.now();
  db.exec(`VACUUM INTO '${去.replace(/'/g, "''")}'`);
  记(`写前备份（VACUUM INTO）：${去}，${Math.round(performance.now() - t)} ms`);
}

/* ---------- 写入 / 空跑 ---------- */
function 写入或空跑() {
  const 开始 = performance.now();
  const T0 = Date.now();
  const H = Math.floor(T0 / 1000) * 1000;
  const 基准时刻 = 基准参 ?? T0;
  const 批次 = `e62k-${北京(H).replace(/[-: ]/g, "")}-${randomBytes(3).toString("hex")}`;
  记(`# ${件名} · ${空跑 ? "空跑（只读）" : "写"} · 北京 ${北京(T0)} · 库 ${库} · 执行 ${执行人} · 依据 ${依据} · 基准时刻=${基准时刻}${空跑 ? "" : ` · 批次 ${批次} · H=${H}`}`);
  核列();
  const s = 选(false, 基准参);
  const 类数 = 统计(s.待写);
  记(`认批：来源批次 ${来源批次}，公海无负责人且客户在公海的项目 ${s.底数} 个`);
  记(`不动的客户（按客户编号）：无联系方式 ${s.不动.无联系方式}、非单字占位名 ${s.不动.占位名}、名单文件 ${s.不动.名单}，并集 ${s.不动.合计} 位${不动名单 ? "" : "（没给 --不动名单）"}；名单文件里不在底数里的 ${s.名单多出} 位`);
  记(`待写 ${s.待写.length} 个${限 ? `（--限 ${限}，同一位客户的项目一并带上后的实数；限前 ${s.限前}）` : ""}：线索进行中→线索流失 ${类数.线索进行中}、商机进行中→丢单 ${类数.商机进行中}、线索已结只加隐藏 ${类数.线索已结}、商机已结只加隐藏 ${类数.商机已结}；其中新结束 ${类数.线索进行中 + 类数.商机进行中}，新增节点记录同数`);
  const 字典 = 一("SELECT id, active FROM EntDictItem WHERE kind = 'invalid' AND name = ?", 原因字典名);
  记(`无效原因字典「${原因字典名}」：${字典 ? (Number(字典.active) ? "已有且启用（写入会停下）" : "已有，停用，沿用") : "没有，写入时新增（停用）"}`);
  if (s.形态不符.length) {
    for (const m of s.形态不符.slice(0, 20)) 记(`  形态不符：${m}`);
    停(`${s.形态不符.length} 个项目形态不符，整批不写`);
  }
  if (字典 && Number(字典.active) && !空跑) 停(`字典「${原因字典名}」已是启用状态，方案要求停用，整批不写`);
  if (列表文件) {
    mkdirSync(dirname(列表文件), { recursive: true });
    writeFileSync(列表文件, "客户编号,项目编号,类\n" + s.待写.map((r) => `${r.客户编号},${r.项目id},${r.分类}`).join("\n") + "\n");
    记(`名单已写：${列表文件}`);
  }
  if (预期 !== undefined && s.待写.length !== 预期) 停(`待写 ${s.待写.length} 个，--expect ${预期}，不等，整批不写`);
  if (空跑) {
    记(`空跑结束，一行没写；真写可带 --基准 ${基准时刻}；耗时 ${Math.round(performance.now() - 开始)} ms`);
    return;
  }
  if (!s.待写.length) { 记("待写 0 个，不用写"); return; }

  备份(备份文件!);
  const 切 = 分段切(s.待写.length, 段);
  写jsonl({ 类: "批次", 批次, H, 基准时刻, 北京: 北京(H), 执行: 执行人, 说明: 无权限句, 依据, 来源批次, 库, 备份: 备份文件, 待写: s.待写.length, 分类: 类数, 段数: 切.length, 限 });
  const 读行 = db.prepare(`SELECT p.ownerId, p.pooledAt, p.result, p.closedAt, p.historyHideAt, p.deletedAt, c.lastFollowAt AS lf,
    p.phase, p.node, p.source, p.importBatch, c.deletedAt AS cdel, EXISTS(SELECT 1 FROM CustomerPool cp WHERE cp.customerId = p.customerId) AS 在池
    FROM Project p JOIN Customer c ON c.id = p.customerId WHERE p.id = ?`);
  const 写结束 = db.prepare("UPDATE Project SET result = ?, closedAt = ?, historyHideAt = ? WHERE id = ? AND result IS NULL AND closedAt IS NULL AND historyHideAt IS NULL");
  const 只隐藏 = db.prepare("UPDATE Project SET historyHideAt = ? WHERE id = ? AND historyHideAt IS NULL");
  const 写节点 = db.prepare("INSERT INTO ProjectNodeLog (id, projectId, userId, at, fromPhase, fromNode, fromResult, toPhase, toNode, toResult, reason, categoryId, kind) VALUES (?, ?, 'system', ?, ?, ?, NULL, ?, ?, ?, ?, NULL, 'node')");
  let 写了 = 0, 结束了 = 0;
  const 跳过们: string[] = [];
  const 异常跳过们: string[] = [];
  const 跳过清单: { 项目id: string; 客户编号: number; 原因: string; 预期: boolean }[] = [];
  const 写前核行 = (r: 待写): { 原因: string; 预期: boolean } | null => {
    const 现 = 读行.get(r.项目id) as 行 | undefined;
    if (!现) return { 原因: "项目或客户不在了", 预期: false };
    if (现.deletedAt != null || 现.cdel != null) return { 原因: "项目或客户进了回收站", 预期: false };
    if (现.source !== "history-analysis" || 现.importBatch !== 来源批次) return { 原因: "项目来源或批次不符", 预期: false };
    if (Number(现.在池) !== 1) return { 原因: "客户已不在公海（CustomerPool 无行）", 预期: true };
    if (!((现.ownerId ?? "") === "")) return { 原因: "项目已有负责人（已被领取或分配）", 预期: true };
    const 现跟进 = 毫秒或空(现.lf);
    if (现跟进 !== null && 现跟进 > 基准时刻) return { 原因: "空跑后客户补过跟进（lastFollowAt 晚于基准时刻）", 预期: true };
    if (现跟进 !== r.客户最后跟进) return { 原因: "写入前客户最后跟进时间变化", 预期: false };
    if (现.historyHideAt != null) return { 原因: "项目已有历史隐藏标记", 预期: false };
    const 名单里的类 = 名单类.get(r.项目id);
    if (名单里的类 !== undefined && 名单里的类 !== r.分类) return { 原因: `项目类别与待写名单不符（名单「${名单里的类}」，现为「${r.分类}」）`, 预期: false };
    if (毫秒或空(现.pooledAt) !== r.pooledAt || (现.result ?? null) !== r.result || 毫秒或空(现.closedAt) !== r.closedAt
      || String(现.phase) !== r.阶段 || String(现.node) !== r.节点) return { 原因: "项目状态在计划后被动过", 预期: false };
    return null;
  };
  切.forEach(([a, b], 序) => {
    const 行们: string[] = [];
    db.exec("BEGIN IMMEDIATE");
    try {
      if (序 === 0) {
        // 字典项、批次汇总放在第一段：之后哪一段出事，批次都认得
        if (!字典) {
          const 序号 = Number(一("SELECT coalesce(max(sort), 0) + 1 AS n FROM EntDictItem WHERE kind = 'invalid'")?.n);
          db.prepare("INSERT INTO EntDictItem (id, kind, name, sort, active, createdAt) VALUES (?, 'invalid', ?, ?, 0, ?)").run(新id(H), 原因字典名, 序号, H);
        }
        db.prepare("INSERT INTO AuditLog (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?, ?, 'system', ?, 'update', 'Project', NULL, ?, ?)")
          .run(新id(H), H, 执行人,
            `${前缀(批次)} ${件名}：计划 ${s.待写.length} 个项目（新结束 ${类数.线索进行中 + 类数.商机进行中}、只加隐藏 ${类数.线索已结 + 类数.商机已结}），${无权限句}`,
            JSON.stringify({ 批次, 执行: 执行人, 依据, 脚本, 类: "写入", H, 基准时刻, 北京: 北京(H), 说明: 无权限句, 来源批次, 计划: s.待写.length, 分类: 类数, 逐行日志: 日志文件, 备份: 备份文件 }));
      }
      for (const r of s.待写.slice(a, b)) {
        const 核结果 = 写前核行(r);
        if (核结果) {
          const { 原因: 跳过原因, 预期: 是预期 } = 核结果;
          const 记句 = `项目 ${r.项目id}（客户 NO.${r.客户编号}）${跳过原因}，跳过`;
          跳过们.push(记句);
          if (!是预期) 异常跳过们.push(记句);
          跳过清单.push({ 项目id: r.项目id, 客户编号: r.客户编号, 原因: 跳过原因, 预期: 是预期 });
          记(`  跳过\t项目 ${r.项目id}\t客户 NO.${r.客户编号}\t${跳过原因}${是预期 ? "（预期跳过）" : ""}`);
          行们.push(JSON.stringify({ 类: "跳过", 批次, H, 项目id: r.项目id, 客户编号: r.客户编号, 原因: 跳过原因, 预期: 是预期 }));
          if (异常跳过们.length > 允许跳过) {
            if (日志文件) appendFileSync(日志文件, 行们.filter((l) => l.includes('"类":"跳过"')).join("\n") + "\n");
            throw new Error(`${异常跳过们.length} 个项目状态被动过，超过 --允许跳过 ${允许跳过}：${异常跳过们.slice(0, 5).join("；")}`);
          }
          continue;
        }
        const 新结果 = 进行中(r.分类) ? 结局(r.分类) : r.result;
        let 节点id: string | null = null;
        if (进行中(r.分类)) {
          if (Number((写结束.run(新结果, H, H, r.项目id) as { changes: number | bigint }).changes) !== 1) throw new Error(`项目 ${r.项目id} 结束不是 1 行`);
          节点id = 新id(H);
          写节点.run(节点id, r.项目id, H, r.阶段, r.节点, r.阶段, r.节点, 新结果, 节点原因);
          结束了 += 1;
        } else if (Number((只隐藏.run(H, r.项目id) as { changes: number | bigint }).changes) !== 1) throw new Error(`项目 ${r.项目id} 加隐藏不是 1 行`);
        写了 += 1;
        行们.push(JSON.stringify({
          类: "行", 批次, H, 北京: 北京(H), 项目id: r.项目id, 客户编号: r.客户编号, 分类: r.分类, 阶段: r.阶段, 节点: r.节点,
          改前: { result: r.result, closedAt: r.closedAt, historyHideAt: null }, 改后: { result: 新结果, closedAt: 进行中(r.分类) ? H : r.closedAt, historyHideAt: H },
          pooledAt: r.pooledAt, 客户最后跟进: r.客户最后跟进, 节点记录id: 节点id,
        }));
      }
      if (日志文件 && 行们.length) appendFileSync(日志文件, 行们.join("\n") + "\n");
      db.exec("COMMIT");
      记(`第 ${序 + 1}/${切.length} 段已提交：${b - a} 个${段 ? "" : "（单事务）"}`);
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch { /* 已回滚 */ }
      写jsonl({ 类: "回滚", 批次, 段: 序 + 1, 原因: (e as Error).message });
      停(`第 ${序 + 1}/${切.length} 段出错，本段已回滚${序 ? `；前 ${序} 段已提交，要退回用 --撤回 ${批次}` : "，库不变"}：${(e as Error).message}`);
    }
    if (序 + 1 < 切.length) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  });
  // 回读：整数毫秒、结局有 closedAt、节点记录数
  const 核 = { 条: Number(一("SELECT count(*) n FROM Project WHERE historyHideAt = ?", H)?.n),
    非整数: Number(一("SELECT count(*) n FROM Project WHERE historyHideAt IS NOT NULL AND typeof(historyHideAt) <> 'integer'")?.n),
    有结局无结束时间: Number(一("SELECT count(*) n FROM Project WHERE historyHideAt = ? AND result IS NOT NULL AND closedAt IS NULL", H)?.n),
    节点: Number(一("SELECT count(*) n FROM ProjectNodeLog WHERE kind = 'node' AND userId = 'system' AND at = ? AND reason = ?", H, 节点原因)?.n),
    非整时刻: Number(一(`SELECT (SELECT count(*) FROM Project WHERE closedAt = ? AND typeof(closedAt) <> 'integer')
      + (SELECT count(*) FROM ProjectNodeLog WHERE at = ? AND userId = 'system' AND typeof(at) <> 'integer')
      + (SELECT count(*) FROM AuditLog WHERE at = ? AND userName = ? AND typeof(at) <> 'integer')
      + (SELECT count(*) FROM EntDictItem WHERE kind = 'invalid' AND name = ? AND typeof(createdAt) <> 'integer') AS n`, H, H, H, 执行人, 原因字典名)?.n),
    一位: 一("SELECT historyHideAt h, typeof(historyHideAt) t FROM Project WHERE historyHideAt = ? LIMIT 1", H) };
  记(`回读：带隐藏标记 ${核.条}（应 ${写了}）、非整数 ${核.非整数}（应 0）、有结局无结束时间 ${核.有结局无结束时间}（应 0）、新节点记录 ${核.节点}（应 ${结束了}）、closedAt/节点 at/审计 at/字典 createdAt 非整数 ${核.非整时刻}（应 0）、抽一位 historyHideAt = ${核.一位?.h} 类型 ${核.一位?.t}`);
  const 坏 = 核.条 !== 写了 || 核.非整数 !== 0 || 核.有结局无结束时间 !== 0 || 核.节点 !== 结束了 || 核.非整时刻 !== 0 || (写了 > 0 && (核.一位?.t !== "integer" || Number(核.一位?.h) !== H));
  const 再 = 选(true, 基准参 !== undefined ? 基准时刻 : undefined);
  记(`再算一遍待写：${再.待写.length}（剩余总数，不受 --限 截断；全部写完应为 0；跳过 ${跳过们.length} 个）`);
  if (坏) 停(`回读不对，请按批次 ${批次} 撤回并查：${JSON.stringify(核)}`);
  写jsonl({ 类: "完成", 批次, H, 基准时刻, 写了, 结束了, 跳过: 跳过们, 跳过清单 });
  记(`已写：${写了} 个项目（新结束 ${结束了}），批次 ${批次}，H=${H}（${北京(H)}）；耗时 ${Math.round(performance.now() - 开始)} ms。撤回：--撤回 ${批次} --读日志 ${日志文件}`);
}

/* ---------- 撤回 ---------- */
type 日志行 = { 项目id: string; 客户编号: number; 分类: 分类; 改前: { result: string | null; closedAt: number | null }; 改后: { result: string | null; closedAt: number | null; historyHideAt: number }; pooledAt: number; 客户最后跟进: number | null; 节点记录id: string | null };
function 撤回() {
  const 批次 = 撤参!;
  const 开始 = performance.now();
  const T0 = Date.now();
  const m = /^e62k-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-/.exec(批次)!;
  const H = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - 8 * 3600e3;
  记(`# ${件名} · 撤回 ${批次} · ${空跑 ? "空跑（只读）" : "写"} · 北京 ${北京(T0)} · 库 ${库} · 执行 ${执行人}`);
  const 汇总 = 全("SELECT id, detail FROM AuditLog WHERE at >= ? AND json_valid(detail) AND json_extract(detail, '$.批次') = ?", H, 批次);
  if (!汇总.some((r) => JSON.parse(String(r.detail)).类 === "写入")) 停(`AuditLog 里没有批次 ${批次} 的写入汇总，不撤`);
  核列();
  const 撤过 = 全("SELECT detail FROM AuditLog WHERE at >= ? AND json_valid(detail) AND json_extract(detail, '$.撤的批次') = ?", H, 批次);
  const 撤完 = 撤过.filter((r) => JSON.parse(String(r.detail)).完成 === true);
  if (撤完.length) 停(`批次 ${批次} 已经撤回过（完成的撤回记录 ${撤完.length} 条），不再撤`);
  if (撤过.length) 记(`注意：批次 ${批次} 有 ${撤过.length} 条未完成的撤回记录（中途出过错），本次接着补，已撤的行会自动跳过`);
  const 行们: 日志行[] = readFileSync(读日志!, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as 行 & { 批次?: string; 类?: string })
    .filter((o) => o.类 === "行" && o.批次 === 批次) as unknown as 日志行[];
  if (!行们.length) 停(`--读日志 里没有批次 ${批次} 的逐行记录`);
  const 读行 = db.prepare(`SELECT p.ownerId, p.pooledAt, p.result, p.closedAt, p.historyHideAt, p.deletedAt, c.lastFollowAt AS lf,
      (SELECT count(*) FROM ProjectNodeLog l WHERE l.id = ? AND l.projectId = p.id AND l.kind = 'node' AND l.userId = 'system' AND l.at = ?) AS 节点在
    FROM Project p JOIN Customer c ON c.id = p.customerId WHERE p.id = ?`);
  /** 现在是不是仍是写入时的样子；不是返回原因 */
  const 判 = (r: 日志行): string | null => {
    const x = 读行.get(r.节点记录id ?? "", H, r.项目id) as 行 | undefined;
    if (!x) return "项目不在了";
    if (x.deletedAt != null) return "项目进了回收站";
    if ((x.ownerId ?? "") !== "") return "写后已被领走 / 分配（有负责人了）";
    if (毫秒或空(x.pooledAt) !== r.pooledAt) return "进公海时刻变了（领走后又放回或被改过）";
    if (毫秒或空(x.lf) !== r.客户最后跟进) return "写后客户补过跟进";
    if (毫秒或空(x.historyHideAt) !== r.改后.historyHideAt) return "隐藏标记已不是本批写入值";
    if ((x.result ?? null) !== r.改后.result || 毫秒或空(x.closedAt) !== r.改后.closedAt) return "结局或结束时间已被改过";
    if (r.节点记录id && Number(x.节点在) !== 1) return "本批的节点记录已不在";
    return null;
  };
  const 清单: { r: 日志行; 因: string }[] = [];
  const 可撤: 日志行[] = [];
  for (const r of 行们) { const 因 = 判(r); if (因) 清单.push({ r, 因 }); else 可撤.push(r); }
  记(`逐行记录 ${行们.length} 个：可撤 ${可撤.length}、跳过 ${清单.length}`);
  for (const { r, 因 } of 清单) 记(`  跳过\t项目 ${r.项目id}\t客户 NO.${r.客户编号}\t${因}`);
  if (空跑) { 记(`空跑结束，一行没写；耗时 ${Math.round(performance.now() - 开始)} ms`); return; }
  const 撤号 = `${批次}-undo-${randomBytes(2).toString("hex")}`;
  备份(备份文件!);
  写jsonl({ 类: "撤回批次", 撤号, 撤的批次: 批次, H, 北京: 北京(T0), 执行: 执行人, 说明: 无权限句, 可撤: 可撤.length, 跳过: 清单.length });
  for (const { r, 因 } of 清单) 写jsonl({ 类: "跳过", 撤号, 撤的批次: 批次, 项目id: r.项目id, 客户编号: r.客户编号, 原因: 因 });
  const 还原结局 = db.prepare("UPDATE Project SET result = ?, closedAt = ?, historyHideAt = NULL WHERE id = ? AND historyHideAt = ? AND result IS ? AND closedAt IS ?");
  const 删节点 = db.prepare("DELETE FROM ProjectNodeLog WHERE id = ? AND projectId = ? AND kind = 'node' AND userId = 'system' AND at = ?");
  const 切 = 分段切(可撤.length, 段);
  let 撤了 = 0, 又跳过 = 0;
  const 汇总id = 新id(T0);
  const 摘要 = (撤n: number, 跳n: number) => `${前缀(撤号)} 撤回批次 ${批次}：撤 ${撤n} 个、跳过 ${跳n} 个（写后被动过）；${无权限句}`;
  const 详情 = (撤n: number, 跳n: number, 完成: boolean) => JSON.stringify({ 批次: 撤号, 执行: 执行人, 依据, 脚本, 类: "撤回", 撤的批次: 批次, 完成, H, 撤: 撤n, 跳过: 跳n, 逐行日志: 日志文件, 备份: 备份文件 });
  const 空段 = 切.length ? 切 : ([[0, 0]] as [number, number][]);
  空段.forEach(([a, b], 序) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (序 === 0) db.prepare("INSERT INTO AuditLog (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?, ?, 'system', ?, 'update', 'Project', NULL, ?, ?)")
        .run(汇总id, T0, 执行人, 摘要(可撤.length, 清单.length), 详情(可撤.length, 清单.length, false));
      for (const r of 可撤.slice(a, b)) {
        const 因 = 判(r); // 事务里再核一遍
        if (因) { 又跳过 += 1; 写jsonl({ 类: "跳过", 撤号, 撤的批次: 批次, 项目id: r.项目id, 客户编号: r.客户编号, 原因: 因 }); 记(`  跳过\t项目 ${r.项目id}\t客户 NO.${r.客户编号}\t${因}`); continue; }
        if (Number((还原结局.run(r.改前.result, r.改前.closedAt, r.项目id, r.改后.historyHideAt, r.改后.result, r.改后.closedAt) as { changes: number | bigint }).changes) !== 1) throw new Error(`项目 ${r.项目id} 还原不是 1 行`);
        if (r.节点记录id && Number((删节点.run(r.节点记录id, r.项目id, H) as { changes: number | bigint }).changes) !== 1) throw new Error(`项目 ${r.项目id} 节点记录删除不是 1 行`);
        撤了 += 1;
        写jsonl({ 类: "撤", 撤号, 撤的批次: 批次, 项目id: r.项目id, 客户编号: r.客户编号, 改前: { result: r.改后.result, closedAt: r.改后.closedAt, historyHideAt: r.改后.historyHideAt }, 改后: { result: r.改前.result, closedAt: r.改前.closedAt, historyHideAt: null }, 节点记录id: r.节点记录id });
      }
      if (序 === 空段.length - 1) db.prepare("UPDATE AuditLog SET summary = ?, detail = ? WHERE id = ?").run(摘要(撤了, 清单.length + 又跳过), 详情(撤了, 清单.length + 又跳过, true), 汇总id);
      db.exec("COMMIT");
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch { /* 已回滚 */ }
      停(`撤回第 ${序 + 1}/${空段.length} 段出错，本段已回滚${序 ? "（前面的段已提交，可再跑同一条撤回补完，--log 换新文件名）" : "，库不变"}：${(e as Error).message}`);
    }
  });
  记(`已撤 ${撤了} 个，跳过 ${清单.length + 又跳过} 个（清单见上，也在 ${日志文件}）；撤回批次 ${撤号}；字典项「${原因字典名}」照旧停用；耗时 ${Math.round(performance.now() - 开始)} ms`);
}

if (撤参 != null) 撤回(); else 写入或空跑();
db.close();
void 日志们;
