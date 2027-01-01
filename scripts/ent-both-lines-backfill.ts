/**
 * T-1755 存量：以前在组织架构里从内贸 / 外贸改成「两边都做」的人，当时只清空了业务线，和「没设」分不开了；按操作日志认出来补 bothLines。只依赖 node:sqlite。
 *
 * 用法（在项目根目录）：
 *   空跑（默认，只列人数和账号编号）：npx tsx scripts/ent-both-lines-backfill.ts <crm.db>
 *   写：CONFIRM=yes npx tsx scripts/ent-both-lines-backfill.ts <crm.db> --write --expect-rows <空跑出的人数> --approver <批准人> --basis <E-编号> [--backup-dir <目录>]
 *   撤：CONFIRM=yes npx tsx scripts/ent-both-lines-backfill.ts <crm.db> --undo <批次号> --approver <批准人> --basis <E-编号> [--backup-dir <目录>]
 * 服务器上没有 tsx：npx esbuild scripts/ent-both-lines-backfill.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/both-lines.cjs
 *
 * 认谁：这个人最后一条改业务线的日志是设成「两边都做」（旧页面只在改动时才传业务线、空着显示的就是两边都做，所以传了空 = 从内贸或外贸改过来的），
 *   现在业务线仍空、bothLines 未勾、在职、业务角色含销售或销售管理，且不含总管理 / 教练 / 市场管理（这三种空着是看全部）。
 * 只动 EntMember.bothLines 一列；一人一条操作日志。撤回只退本批写的、现在还勾着、写后没人再改过业务线的。
 * 输出和日志只有账号编号和数目，没有名字。参数不对退出码 2；对不上退出码 1，库没动。
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as 前缀件 from "./ent-batch-audit-prefix";
import { 拆角色 } from "../src/lib/enterprise/org-core";

const argv = process.argv.slice(2);
const 带值参数 = ["--expect-rows", "--undo", "--approver", "--basis", "--backup-dir"];
前缀件.核参数(argv, ["--write"], 带值参数);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 用错 = (m: string): never => { console.error(`${m}，不跑（什么都没写）`); process.exit(2); };
const 库们 = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && 带值参数.includes(argv[i - 1])));
const 要写 = argv.includes("--write"), 撤批次 = 取("--undo"), 预期 = 取("--expect-rows"), 批准人 = 取("--approver")?.trim();
const 空跑 = !要写 && 撤批次 == null;
if (库们.length !== 1) 用错("用法：<crm.db> [--write --expect-rows N | --undo <批次号>]");
if (要写 && 撤批次 != null) 用错("--write 和 --undo 只能选一个");
if (要写 && !/^\d+$/.test(预期 ?? "")) 用错("写入要带 --expect-rows <空跑出的人数>");
if (!要写 && 预期 != null) 用错("--expect-rows 只配 --write");
if (!空跑) {
  if (process.env.CONFIRM !== "yes") 用错("写库 / 撤销要带 CONFIRM=yes");
  if (!批准人) 用错("写库 / 撤销要带 --approver <批准人>");
}
const 依据 = 空跑 ? "" : 前缀件.取依据(argv);
const 库 = 库们[0];
if (!existsSync(库)) 用错(`库文件不存在：${库}`);

const db = new (DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync)(库, { readOnly: 空跑 });
db.exec("PRAGMA busy_timeout = 15000");
type 参 = string | number | null;
const 全 = <T>(sql: string, ...p: 参[]) => db.prepare(sql).all(...p) as T[];
const 改 = (sql: string, ...p: 参[]) => Number((db.prepare(sql).run(...p) as { changes: number | bigint }).changes);
const 停 = (m: string): never => { console.log(`停：${m}`); process.exit(1); };
const 批次 = `both-lines-${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, "")}-${randomBytes(3).toString("hex")}`;
const 业务线空 = "(line IS NULL OR line NOT IN ('内贸', '外贸'))";

type 日志 = { seq: number; userId: string; detail: Record<string, unknown> };
/** 成员的操作日志，按先后（同一毫秒按写入顺序） */
function 成员日志(): (日志 & { 对象: string })[] {
  return 全<{ seq: number; 对象: string; userId: string; detail: string }>(
    `SELECT rowid seq, entityId "对象", userId, detail FROM AuditLog WHERE entity = 'EntMember' AND detail IS NOT NULL ORDER BY at, rowid`)
    .map((l) => ({ ...l, detail: (JSON.parse(l.detail) ?? {}) as Record<string, unknown> }));
}
const 改了业务线 = (d: Record<string, unknown>) => "line" in d || "bothLines" in d || d["字段"] === "line";

function 算计划() {
  const 最后 = new Map<string, Record<string, unknown>>();
  for (const l of 成员日志()) if (改了业务线(l.detail)) 最后.set(l.对象, l.detail);
  const 行们 = 全<{ id: string; bizRole: string }>(
    `SELECT m.userId id, m.bizRole bizRole FROM EntMember m JOIN User u ON u.id = m.userId
     WHERE u.active = 1 AND m.bothLines = 0 AND ${业务线空} ORDER BY m.userId`);
  const 写: string[] = [], 看全部: string[] = [];
  for (const r of 行们) {
    const d = 最后.get(r.id);
    if (!d || d.line !== null || d.bothLines === false) continue;
    const 角 = 拆角色(r.bizRole);
    if (!角.includes("sales") && !角.includes("sales_mgr")) continue;
    if (角.some((x) => x === "director" || x === "coach" || x === "marketing_mgr")) 看全部.push(r.id);
    else 写.push(r.id);
  }
  return { 写, 看全部 };
}

function 出数({ 写, 看全部 }: ReturnType<typeof 算计划>) {
  console.log(`要写 ${写.length} 人`);
  for (const id of 写) console.log(`  账号 ${id}`);
  console.log(`设过两边都做、但兼总管理 / 教练 / 市场管理，不写：${看全部.length} 人${看全部.map((id) => `\n  账号 ${id}`).join("")}`);
}

function 备份() {
  if (全("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'EntMember'").length) 停("EntMember 表上有触发器，先查清");
  const 目录 = 取("--backup-dir") ?? dirname(库);
  mkdirSync(目录, { recursive: true });
  const 文件 = join(目录, `${basename(库)}.before-${批次}.db`);
  db.exec(`VACUUM INTO '${文件.replace(/'/g, "''")}'`);
  console.log(`已备份 → ${文件}`);
}

function 记审计(哪批: string, id: string, 改后: boolean) {
  const 动作 = 改后 ? "补记两边都做" : "撤销补记两边都做";
  const n = 改("INSERT INTO AuditLog (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?,?,?,?,?,?,?,?,?)",
    randomBytes(12).toString("hex"), Date.now(), "system", "Becky（服务方）", "update", "EntMember", id,
    前缀件.加前缀(哪批, 依据, `组织架构：${动作}（${批准人} 批准）`),
    JSON.stringify(前缀件.加键({ 批准人, 字段: "bothLines", 改前: !改后, 改后 }, 哪批, 依据, { EntMember: id })));
  if (n !== 1) throw new Error("操作日志没写进去");
}

/** 一个事务做完；出错整批回滚 */
function 事务(动: () => void) {
  db.exec("BEGIN IMMEDIATE");
  try {
    动();
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* 提交失败时可能已经自己回滚了 */ }
    停(`整批回滚，库没动：${(e as Error).message}`);
  }
}

if (!全("SELECT 1 FROM pragma_table_info('EntMember') WHERE name = 'bothLines'").length) 停("库里没有 bothLines 这一列，先升级");

if (空跑) {
  出数(算计划());
  console.log("空跑，什么都没写");
} else if (要写) {
  const 先 = 算计划();
  出数(先);
  if (先.写.length !== Number(预期)) 停(`要写 ${先.写.length} 人，和 --expect-rows ${预期} 对不上，什么都没写`);
  if (!先.写.length) console.log("没有要写的");
  else {
    备份();
    let 写了 = 0;
    事务(() => {
      const { 写 } = 算计划();
      if (写.length !== Number(预期)) throw new Error(`加锁后要写 ${写.length} 人，和预期对不上`);
      for (const id of 写) {
        // 写前再读现值（条件放在 UPDATE 里）：变了就跳过
        if (改(`UPDATE EntMember SET bothLines = 1 WHERE userId = ? AND bothLines = 0 AND ${业务线空}`, id) !== 1) continue;
        记审计(批次, id, true);
        写了++;
      }
    });
    console.log(`写完 ${写了} 人，跳过 ${先.写.length - 写了} 人。批次号：${批次}`);
  }
} else {
  const 哪批 = 撤批次!;
  const 本批 = () => 成员日志().filter((l) => l.userId === "system" && l.detail["批次"] === 哪批);
  if (!哪批.startsWith("both-lines-") || !本批().some((l) => l.detail["改后"] === true)) 停(`库里没有批次 ${哪批} 的补记日志，不撤`);
  备份();
  let 退了 = 0, 跳 = 0;
  事务(() => {
    const 全部 = 成员日志(), 本 = 本批();
    const 撤过 = new Set(本.filter((l) => l.detail["改后"] === false).map((l) => l.对象));
    for (const 记 of 本.filter((l) => l.detail["改后"] === true)) {
      const 后来改过 = 全部.slice(全部.findIndex((l) => l.seq === 记.seq) + 1).some((l) => l.对象 === 记.对象 && 改了业务线(l.detail));
      if (撤过.has(记.对象) || 后来改过 || 改(`UPDATE EntMember SET bothLines = 0 WHERE userId = ? AND bothLines = 1 AND ${业务线空}`, 记.对象) !== 1) { 跳++; continue; }
      记审计(哪批, 记.对象, false);
      退了++;
    }
  });
  console.log(`撤回：退回 ${退了} 人，跳过 ${跳} 人（已撤过、写后改过或不在了）`);
}
db.close();
