/**
 * T-1487 旧单补记签约负责人：在订单阶段、没删、signOwnerId 为空的，记成现在的 ownerId。以后再转手，签约业绩不跟着变。
 * 不倒推当年的签约人，所以写完现在的签约单数和金额一分不变（写前写后在事务里各核一遍）。只依赖 node:sqlite。
 *
 * 用法：
 *   空跑（默认，只出数）：npx tsx scripts/ent-sign-owner-backfill.ts <crm.db>
 *   写：CONFIRM=yes npx tsx scripts/ent-sign-owner-backfill.ts <crm.db> --write --expect-rows <空跑出的单数> --approver <批准人> --basis <E-编号> [--backup-dir <目录>]
 *   撤：CONFIRM=yes npx tsx scripts/ent-sign-owner-backfill.ts <crm.db> --undo <批次号> --approver <批准人> --basis <E-编号> [--backup-dir <目录>]
 * 服务器上没有 tsx：npx esbuild scripts/ent-sign-owner-backfill.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/sign-owner.cjs
 *
 *   撤回空跑（只读，出撤回笔数）：npx tsx … <crm.db> --undo <批次号> --dry
 * 不走骨架：一次性补一列，自带空跑、单事务、自备份、逐条日志和撤回
 * 不写、单独计数：在公海、没负责人（空或账号不在）、负责人是占位账号。已停用的负责人照写。
 * 只动 signOwnerId 一列（直接 UPDATE，updatedAt 不变，不触发通知）。操作日志一单一条（entityId = 项目 id，条数等于改动行数），detail 带批次号和「写入」[项目id, 写入值]，撤回只认它。
 * 撤回只清本批写的、值还是当时写下的、之后没进出过订单阶段、这批里没撤过的。
 * 金额按「结算已确认 → 合同 → 预计」取（和列表同一段 SQL）；一单里别的币种的合同行不在合计里。
 * 输出和日志只有项目 id、账号 id、数目、金额，没有名字。参数不对退出码 2；对不上退出码 1，库没动。
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as 前缀件 from "./ent-batch-audit-prefix";
import { 展示币种SQL, 展示金额SQL } from "../src/lib/project/order-amount";
import { 无负责人占位邮箱 } from "../src/lib/pool";

/* ---------- 参数 ---------- */
const argv = process.argv.slice(2);
const 带值参数 = ["--expect-rows", "--undo", "--approver", "--basis", "--backup-dir"];
前缀件.核参数(argv, ["--write", "--dry"], 带值参数);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 用错 = (m: string): never => { console.error(`${m}，不跑（什么都没写）`); process.exit(2); };
for (const k of 带值参数) if (argv.includes(k) && (取(k) == null || 取(k)!.startsWith("--"))) 用错(`参数「${k}」缺值`);
const 库们 = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && 带值参数.includes(argv[i - 1])));
const 要写 = argv.includes("--write"), 撤批次 = 取("--undo"), 预期 = 取("--expect-rows"), 批准人 = 取("--approver")?.trim();
const 试撤 = argv.includes("--dry");
if (试撤 && (要写 || 撤批次 == null)) 用错("--dry 只配 --undo（写入的空跑是不带 --write）");
const 空跑 = 试撤 || (!要写 && 撤批次 == null);
if (库们.length !== 1) 用错("用法：<crm.db> [--write --expect-rows N | --undo <批次号>]");
if (要写 && 撤批次 != null) 用错("--write 和 --undo 只能选一个");
if (要写 && !/^\d+$/.test(预期 ?? "")) 用错("写入要带 --expect-rows <空跑出的单数>");
if (!要写 && 预期 != null) 用错("--expect-rows 只配 --write");
if (!空跑) {
  if (process.env.CONFIRM !== "yes") 用错("写库 / 撤销要带 CONFIRM=yes");
  if (!批准人) 用错("写库 / 撤销要带 --approver <批准人>");
}
const 依据 = 空跑 ? "" : 前缀件.取依据(argv);
const 库 = 库们[0];
if (!existsSync(库)) 用错(`库文件不存在：${库}`);

/* ---------- 库 ---------- */
const db = new (DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync)(库, { readOnly: 空跑 });
db.exec("PRAGMA busy_timeout = 15000");
type 参 = string | number | null;
const 全 = <T>(sql: string, ...p: 参[]) => db.prepare(sql).all(...p) as T[];
const 改 = (sql: string, ...p: 参[]) => Number((db.prepare(sql).run(...p) as { changes: number | bigint }).changes);
const 停 = (m: string): never => { console.log(`停：${m}`); process.exit(1); };
const 批次 = `sign-owner-${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, "")}-${randomBytes(3).toString("hex")}`;
const 操作人名 = "Becky（服务方）";
const 每条上限 = 500;
type 逐个 = [id: string, 人: string];
const 分段 = <T>(x: T[]) => Array.from({ length: Math.ceil(x.length / 每条上限) }, (_, i) => x.slice(i * 每条上限, (i + 1) * 每条上限));

type 单 = { id: string; ownerId: string; 公海: number; 有账号: number; 占位: number; 数: number; 币种: string };
/** 订单阶段、没删、还没记的，分成要写的和三类跳过的 */
function 算计划() {
  const 行们 = 全<单>(
    `SELECT p.id id, p.ownerId ownerId, p.pooledAt IS NOT NULL "公海", u.id IS NOT NULL "有账号", IFNULL(u.email = ?, 0) "占位",
       ${展示金额SQL(true)} "数", ${展示币种SQL(true)} "币种"
     FROM Project p LEFT JOIN User u ON u.id = p.ownerId
     WHERE p.phase = '订单' AND p.deletedAt IS NULL AND p.signOwnerId IS NULL ORDER BY p.id`, 无负责人占位邮箱);
  const 写: 单[] = [], 跳 = { 在公海: 0, 没负责人: 0, 占位账号: 0 };
  for (const r of 行们) {
    if (r.公海) 跳.在公海++;
    else if (!r.ownerId || !r.有账号) 跳.没负责人++;
    else if (r.占位) 跳.占位账号++;
    else 写.push(r);
  }
  return { 写, 跳 };
}

/** 每位负责人现在的签约单数和金额（口径同 签约算这些人的：记了的算记的人；没记的算现负责人，公海里的不算） */
function 签约数(): string {
  return JSON.stringify([true, false].map((结算开) => 全(
    `SELECT COALESCE(p.signOwnerId, p.ownerId) "人", ${展示币种SQL(结算开)} "币种", count(*) n, round(total(${展示金额SQL(结算开)}), 2) "额"
     FROM Project p WHERE p.phase = '订单' AND p.deletedAt IS NULL AND (p.signOwnerId IS NOT NULL OR p.pooledAt IS NULL)
     GROUP BY 1, 2 ORDER BY 1, 2`)));
}

function 出数({ 写, 跳 }: ReturnType<typeof 算计划>) {
  const 人 = new Map<string, number>(), 币 = new Map<string, number>();
  for (const r of 写) { 人.set(r.ownerId, (人.get(r.ownerId) ?? 0) + 1); 币.set(r.币种, (币.get(r.币种) ?? 0) + r.数); }
  console.log(`要写 ${写.length} 单`);
  for (const [k, n] of [...人].sort()) console.log(`  负责人 ${k}：${n} 单`);
  console.log(`跳过：在公海 ${跳.在公海}，没负责人 ${跳.没负责人}，占位账号 ${跳.占位账号}`);
  console.log(`要写的按币种合计：${[...币].sort().map(([k, v]) => `${k} ${v.toFixed(2)}`).join("，") || "无"}`);
}

function 备份(): string {
  if (全("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'Project'").length) 停("Project 表上有触发器，写这一列可能连带改别的，先查清");
  const 目录 = 取("--backup-dir") ?? dirname(库);
  mkdirSync(目录, { recursive: true });
  const 文件 = join(目录, `${basename(库)}.before-${批次}.db`);
  db.exec(`VACUUM INTO '${文件.replace(/'/g, "''")}'`);
  console.log(`已备份 → ${文件}`);
  return 文件;
}

function 记审计(哪批: string, 动作: "补记" | "撤销补记", 键: "写入" | "清空", 行们: 逐个[], 备份文件: string) {
  for (const 行 of 行们) {
    const n = 改("INSERT INTO AuditLog (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?,?,?,?,?,?,?,?,?)",
      randomBytes(12).toString("hex"), Date.now(), "system", 操作人名, "update", "Project", 行[0],
      前缀件.加前缀(哪批, 依据, `旧订单签约负责人${动作}（本批共 ${行们.length} 单，${批准人} 批准）`),
      JSON.stringify(前缀件.加键({ 批准人, 字段: "signOwnerId", 改前: 键 === "写入" ? null : 行[1], 改后: 键 === "写入" ? 行[1] : null, 说明: "服务方按客户方批准与指令执行，服务方账号本身没有正式库管理员权限", 备份: basename(备份文件), [键]: [行] }, 哪批, 依据)));
    if (n !== 1) throw new Error("操作日志没写进去");
  }
}

/** 一个事务做完；出错整批回滚 */
function 事务<T>(动: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const 出 = 动();
    db.exec("COMMIT");
    return 出;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* 提交失败时可能已经自己回滚了 */ }
    return 停(`整批回滚，库没动：${(e as Error).message}`);
  }
}

if (!全("SELECT 1 FROM pragma_table_info('Project') WHERE name = 'signOwnerId'").length) 停("库里没有 signOwnerId 这一列，先升级");

if (空跑 && !试撤) {
  出数(算计划());
  console.log("空跑，什么都没写");
} else if (要写) {
  const 先 = 算计划();
  出数(先);
  if (先.写.length !== Number(预期)) 停(`要写 ${先.写.length} 单，和 --expect-rows ${预期} 对不上，什么都没写`);
  if (!先.写.length) console.log("没有要写的");
  else {
    const 备 = 备份();
    事务(() => {
      const { 写 } = 算计划();
      if (写.length !== Number(预期)) throw new Error(`加锁后要写 ${写.length} 单，和预期对不上`);
      const 前 = 签约数();
      for (const 段 of 分段(写)) {
        const n = 改(`UPDATE Project SET signOwnerId = ownerId WHERE signOwnerId IS NULL AND id IN (${段.map(() => "?").join(",")})`, ...段.map((r) => r.id));
        if (n !== 段.length) throw new Error(`一段应写 ${段.length} 行，实写 ${n} 行`);
      }
      if (签约数() !== 前) throw new Error("写后各负责人的签约单数或金额变了");
      记审计(批次, "补记", "写入", 写.map((r): 逐个 => [r.id, r.ownerId]), 备);
    });
    console.log(`写完 ${先.写.length} 单，签约单数和金额写前写后一致。批次号：${批次}`);
  }
} else {
  const 哪批 = 撤批次!;
  const 读日志 = () => 全<{ at: number; detail: string }>("SELECT at, detail FROM AuditLog WHERE entity = 'Project' AND userId = 'system' AND instr(detail, ?) > 0 ORDER BY at", JSON.stringify(哪批))
    .map((l) => ({ at: l.at, ...(JSON.parse(l.detail) as { 写入?: 逐个[]; 清空?: 逐个[] }) }));
  if (!哪批.startsWith("sign-owner-") || !读日志().some((l) => l.写入)) 停(`库里没有批次 ${哪批} 的补记日志，不撤`);
  if (试撤) {
    const { 清, 跳, 已转手 } = 算撤回();
    console.log(`撤回空跑：要清 ${清.length} 单，跳过 ${跳} 单${已转手 ? `；其中 ${已转手} 单写后转过手` : ""}`);
    console.log("空跑，什么都没写");
  } else {
    const 备 = 备份();
    const { 清, 跳, 已转手 } = 事务(() => {
      const 分 = 算撤回();
      const { 清 } = 分;
      for (const [id, 人] of 清) if (改("UPDATE Project SET signOwnerId = NULL WHERE id = ? AND signOwnerId = ?", id, 人) !== 1) throw new Error("撤回时值变了");
      if (清.length) 记审计(哪批, "撤销补记", "清空", 清, 备);
      return 分;
    });
    console.log(`撤回：清空 ${清.length} 单，跳过 ${跳} 单（已撤过、之后变过或不在了）${已转手 ? `；其中 ${已转手} 单写后转过手，撤回后按现在的负责人算` : ""}`);
  }
  /** 只读地分出要清的和跳过的；空跑和真撤走同一个 */
  function 算撤回() {
    const 日志 = 读日志();
    const 撤过 = new Set(日志.flatMap((l) => (l.清空 ?? []).map(([id]) => id)));
    const 清: 逐个[] = [];
    let 跳 = 0, 已转手 = 0;
    for (const l of 日志) for (const [id, 人] of l.写入 ?? []) {
      const 进出过 = 全("SELECT 1 FROM ProjectNodeLog WHERE projectId = ? AND at >= ? AND (IFNULL(fromPhase, '') = '订单') <> (toPhase = '订单') LIMIT 1", id, l.at).length;
      if (撤过.has(id) || 进出过 || !全("SELECT 1 FROM Project WHERE id = ? AND signOwnerId = ?", id, 人).length) { 跳++; continue; }
      清.push([id, 人]);
      if (全("SELECT 1 FROM Project WHERE id = ? AND ownerId <> ?", id, 人).length) 已转手++;
    }
    return { 清, 跳, 已转手 };
  }
}
