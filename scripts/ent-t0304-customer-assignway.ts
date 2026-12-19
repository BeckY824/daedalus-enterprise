/**
 * T-0304（Even E-1111 第 1 题 + E-1112 更正）：客户档案「分配方式」（Customer.assignWay）旧值统一成五值（指定分配 / 自动分配 / 公海捞取 / 暂不分配 / 个人自持）。
 * 映射（总控按 Even 口径定）：
 *   「自持」→ 个人自持；「出公海归您（含他人分配）」/ 老叫法「公海领取」→ 公海捞取（复用 dict-kinds 的 旧分配方式转五值）；
 *   「非自持」→ 该客户未删项目（Project.deletedAt 为空）的 assignMode 只有一种（非空）时照抄它；否则（项目都空 / 无项目 / 多种）→ 指定分配；
 *   空值（NULL / 空串）不动；已是五值之一的不动；其他意外值不动、单列报数。
 * 不碰：updatedAt（不动乐观锁版本）、Project、字典；Customer 软删的行也一并转（口径按整表）。
 *
 * 写前必须整库备份（拷 crm.db 连同 -wal / -shm，或 sqlite3 .backup）；回滚 = 还原这份备份，或按 AuditLog 的 detail「旧」整行回写（批次前缀可筛出本批）。
 * **只写副本 / 测试库**：正式库写入另走流程（先报 Even 再写）。
 * 用法（代码副本根目录）：
 *   npx tsx scripts/ent-t0304-customer-assignway.ts <crm.db> --dry-run --basis E-1111 --操作人 <userId>      --ids-out <清单.json>  （--dry 同义）空跑：出 旧值 × 新值 计数表 + 意外值，并把将改的客户 ID 落成清单，一行不写
 *   CONFIRM=yes npx tsx scripts/ent-t0304-customer-assignway.ts <crm.db> --write --expect <总条数> --ids-from <空跑的清单.json> --basis E-1111 --操作人 <userId>
 * --ids-from（T-0581）：写时必带，事务里把真正改到的客户 ID 集合和空跑清单逐个比对，多一个少一个都整批回滚、报出差异的 ID（只比条数会漏「一进一出」）。
 * --expect：写时必带，照抄空跑的「写入时带：--expect N」；事务里重算的数不一致整批不写、退出码 1。分段写（每段 ≤500 个客户）、整批一个事务。
 * 可以重复跑：转完的值已是五值，再跑 0 条。输出只写计数，不写客户名、号码。
 * 服务器上（没有 tsx）：本机先打成 cjs 再 scp：
 *   npx esbuild scripts/ent-t0304-customer-assignway.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/t0304-customer-assignway.cjs
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import * as 前缀件 from "./ent-batch-audit-prefix";
import * as 差分件 from "./ent-batch-dry-diff";
import { 旧分配方式转五值, 出公海归您叫法 } from "../src/lib/enterprise/dict-kinds";

const 脚本 = "ent-t0304-customer-assignway.ts";
const 件名 = "T-0304 分配方式统一五值";
const 五值 = ["指定分配", "自动分配", "公海捞取", "暂不分配", "个人自持"] as const;
const 段大小 = 500;
const 非自持 = "非自持";

前缀件.核参数(process.argv.slice(2), ["--dry-run", "--dry", "--write"], ["--basis", "--操作人", "--expect", "--ids-out", "--ids-from"]);
const argv = process.argv.slice(2);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 库路径 = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && ["--basis", "--操作人", "--expect", "--ids-out", "--ids-from"].includes(argv[i - 1])));
const 写 = argv.includes("--write");
const 空跑 = argv.includes("--dry-run") || argv.includes("--dry");
if (!库路径 || 写 === 空跑) {
  console.error("用法：<crm.db> --dry-run|--dry | (CONFIRM=yes ... --write --expect <总条数>) --basis <E-编号> --操作人 <userId>");
  process.exit(2);
}
if (写 && process.env.CONFIRM !== "yes") { console.error("写库要带 CONFIRM=yes（只写副本 / 测试库；正式库写入另走流程）"); process.exit(2); }
const 期望参 = 取("--expect");
if (期望参 != null && !/^\d+$/.test(期望参)) { console.error("--expect 要写成总条数（空跑汇总里照抄）"); process.exit(2); }
if (写 && 期望参 == null) { console.error("写库要带 --expect <总条数>（先空跑，照抄汇总）"); process.exit(2); }
const 依据号 = 前缀件.取依据(argv);
const 清单出 = 写 ? undefined : 差分件.取清单路径(argv, "--ids-out");
const 清单入 = 写 ? 差分件.取清单路径(argv, "--ids-from") : undefined;
const 操作人id = 前缀件.取操作人(argv);

const 打开 = DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync;
const db = new 打开(库路径, { readOnly: !写 });
db.exec("PRAGMA busy_timeout = 15000");

type 行 = Record<string, unknown>;
const 一 = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as 行 | undefined;
const 全 = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as 行[];
const 现在 = Date.now();
const 北京 = (ms: number) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
const 批次 = `t0304-${北京(现在).replace(/[-: ]/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;
const 停 = (m: string): never => { console.log(`停：${m}`); process.exit(1); };

const OP = 一('SELECT id, name FROM "User" WHERE id = ?', 操作人id) as { id: string; name: string } | undefined;
if (!OP) 停(`找不到操作人「${操作人id}」（--操作人 要填账号的 userId）`);

type 项 = { id: string; 旧: string; 新: string; 因: string };
type 计划 = { 改: 项[]; 意外: Map<string, number>; 空: number; 已五值: number };

/** 纯映射：旧值 + 该客户未删项目的 assignMode 集合 → 新值（null = 不动） */
function 映射(旧: string, 项目模式们: ReadonlySet<string>): { 新: string; 因: string } | null {
  if (旧 !== 非自持) {
    // 复用 dict-kinds 的「旧分配方式转五值」（自持 / 出公海归您 / 公海领取），避免两份映射分叉；非自持在下面按项目细分
    const 转 = 旧分配方式转五值[旧];
    return 转 ? { 新: 转, 因: 旧 === 出公海归您叫法 ? "出公海归您" : 旧 } : null;
  }
  {
    if (项目模式们.size === 1) return { 新: [...项目模式们][0], 因: "非自持·跟项目" };
    return { 新: "指定分配", 因: 项目模式们.size === 0 ? "非自持·兜底（无项目或项目都空）" : "非自持·兜底（项目多种）" };
  }
  return null;
}

function 算计划(): 计划 {
  const 模式们 = new Map<string, Set<string>>();
  for (const r of 全(`SELECT "customerId" c, "assignMode" m FROM "Project" WHERE "deletedAt" IS NULL AND "assignMode" IS NOT NULL AND trim("assignMode") <> ''`)) {
    const s = 模式们.get(String(r.c)) ?? new Set<string>();
    s.add(String(r.m));
    模式们.set(String(r.c), s);
  }
  const p: 计划 = { 改: [], 意外: new Map(), 空: 0, 已五值: 0 };
  for (const r of 全(`SELECT id, "assignWay" w FROM "Customer" ORDER BY id`)) {
    const w = r.w == null ? "" : String(r.w);
    if (w.trim() === "") { p.空++; continue; }
    if ((五值 as readonly string[]).includes(w)) { p.已五值++; continue; }
    const m = 映射(w, 模式们.get(String(r.id)) ?? new Set());
    if (!m) { p.意外.set(w, (p.意外.get(w) ?? 0) + 1); continue; }
    p.改.push({ id: String(r.id), 旧: w, 新: m.新, 因: m.因 });
  }
  return p;
}

function 写入(p: 计划): string[] {
  const 写到: string[] = [];
  const 写日志 = db.prepare('INSERT INTO "AuditLog" (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const 改 = db.prepare(`UPDATE "Customer" SET "assignWay" = ? WHERE id = ? AND "assignWay" = ?`);
  let 序 = 0;
  for (let i = 0; i < p.改.length; i += 段大小) {
    for (const x of p.改.slice(i, i + 段大小)) {
      const r = 改.run(x.新, x.id, x.旧) as { changes: number | bigint };
      if (Number(r.changes) !== 1) throw new Error(`Customer ${x.id} 改不到`);
      写到.push(x.id);
      写日志.run(`c${现在.toString(36)}${(序++).toString(36).padStart(6, "0")}${randomBytes(8).toString("hex")}`, 现在, OP!.id, OP!.name, "update", "Customer", x.id,
        前缀件.加前缀(批次, 依据号, `[${件名}] 分配方式 ${x.旧} → ${x.新}`),
        JSON.stringify(前缀件.加键({ 脚本, 批次, 表: "Customer", 依据: 依据号, 操作: "update", 因: x.因, 旧: { assignWay: x.旧 }, 新: { assignWay: x.新 } }, 批次, 依据号, { Customer: x.id })));
    }
  }
  return 写到;
}

const 说 = (s: string) => console.log(s);
说(`# ${件名} · ${写 ? "写" : "空跑（只读）"} · 北京 ${北京(现在)} · 操作人 ${OP!.name}（执行：${前缀件.执行}）· 依据 ${依据号}${写 ? ` · 批次 ${批次}` : ""}`);
let P: 计划;
if (!写) {
  P = 算计划();
  const 清单 = 差分件.写ID清单(清单出!, { 脚本, 批次, 依据: 依据号, 生成于: 现在 }, P.改.map((x) => x.id));
  说(`将改的客户 ID 清单（${清单.条数} 条）已写到 ${清单出}；真写时带 --ids-from 它`);
} else {
  db.exec("BEGIN IMMEDIATE");
  try {
    P = 算计划();
    const 期望 = 期望参!;
    if (String(P.改.length) !== 期望) throw new Error(`--expect ${期望} 和算出来的 ${P.改.length} 不一致（空跑之后库又变了？）整批不写`);
    const 写到 = 写入(P);
    差分件.核对清单或抛(清单入!, 脚本, 写到);
    const 日志 = 前缀件.核本批(db, 批次, 依据号, 现在);
    if (日志.错 !== 0) throw new Error(`本批日志前缀 / 键不对 ${日志.错} 条`);
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* 已回滚 */ }
    停(`出错，已回滚，库不变：${(e as Error).message}`);
  }
}
const 表 = new Map<string, number>();
for (const x of P!.改) { const k = `${x.旧}\t→\t${x.新}\t${x.因}`; 表.set(k, (表.get(k) ?? 0) + 1); }
说(`旧值\t\t新值\t原因\t条数（${写 ? "已写" : "将写"}）`);
for (const [k, n] of [...表].sort()) 说(`${k}\t${n}`);
for (const [v, n] of [...P!.意外].sort()) 说(`意外值（不动）\t${v}\t${n}`);
const 意外合 = [...P!.意外.values()].reduce((a, b) => a + b, 0);
说(`汇总：改 ${P!.改.length} 条；空值不动 ${P!.空}；已是五值不动 ${P!.已五值}；意外值不动 ${意外合}（${P!.意外.size} 种）`);
if (!写) 说(`写入时带：--expect ${P!.改.length} --ids-from ${清单出}`);
说(写 ? `已写，批次 ${批次}；AuditLog 的 detail「旧」记着改前值，要恢复照它回写` : "空跑结束，一行没写");
db.close();
