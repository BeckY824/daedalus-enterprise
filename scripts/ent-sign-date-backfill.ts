/**
 * T-0504（E-1303 第四条 A、E-1305 第 4 条、E-1377）老订单「签约日期」回填：把备注里登记的签订日期补进 Project.signDate。
 * 一次性数据脚本，只依赖 node:sqlite（Node ≥ 22.13）。答应过客户：先把笔数和名单报过去，点头了再写。
 *
 * 用法（顺序不能换）：
 *   1 出名单：npx tsx scripts/ent-sign-date-backfill.ts <crm.db> --dry-run [--list-out <名单文件>] [--missing-out <没签订日期的名单>] [--log <文件>]
 *   2 客户点头后，拿批准的名单再空跑一次，记下指纹：… --dry-run --ids <批准的名单>
 *   3 写：CONFIRM=yes … --write --ids <批准的名单> --fingerprint <第 2 步的指纹> --approver <批准人> --basis <E-编号> [--log <文件>] [--backup-dir <目录>]
 *   撤：CONFIRM=yes … --undo <写入时的日志> --approver <批准人> --basis <E-编号> [--log <文件>] [--backup-dir <目录>]
 * 名单：每行「项目id 日期」（空格或制表符隔开，日期 = 年-月-日）；# 往后是给人看的（客户编号、晚于建单几天），写入时忽略；空行忽略。批准的是「这个项目写这一天」，
 *   写的时候备注认出来的日期和名单不一样就不写、报出来。名单外的一概不写。
 * --missing-out：备注里没有签订日期、要负责人补的，每行「项目id 客户编号 现在按哪天算」（进订单那天 / 两样都没有，后一种现在不算进业绩）。
 * --fingerprint：「可补个数-哈希」，哈希盖住名单里每个项目的 id、怎么处理、写哪天；空跑后任何一个变了就停，重新空跑。
 * 服务器上没有 tsx：本机 npx esbuild scripts/ent-sign-date-backfill.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/sign-date.cjs，再用 node 跑。
 *
 * 只补空：只写在订单阶段、没删、signDate 为空的；怎么认日期、哪些归「要人看」见 ent-sign-date-parse.ts。
 * 只动一列：直接 UPDATE signDate，不经过应用代码，所以不触发任何提醒 / 通知，updatedAt（列表排序用）不变，写完逐行核。
 *   Project 上如果有触发器就停（现在没有；有的话「只动一列」不成立）。
 * 写和撤都是：先 VACUUM INTO 备份 → 一个 BEGIN IMMEDIATE 事务（事务里重算一遍）→ 核实数 → 操作日志（同一事务，entityId = 批次，每 500 个项目一条）→ 逐行日志落盘 → 提交；任一不过整批回滚、退出码 1。
 * 看这批写没写：有 committed = 已改；有 rolled-back = 没改；停在 prepare = 看库里有没有 entityId = 批次 的 AuditLog。
 * 撤销只清本批写的、现在的值还是当时写下的、且写入后没人在系统里改过签约日期的（改走又改回来也算人动过）；别的不动、报出来。
 * 逐行日志丢了：操作日志的 detail 里也有每个项目的 id、日期、写入值（「写入」）。把下面这句的结果一行行存成文件，就是能给 --undo 用的日志：
 *   SELECT json_object('批次', a.entityId, '操作', 'fill', 'id', json_extract(j.value, '$[0]'), '新', json_extract(j.value, '$[2]'), '时刻', a.at) 行
 *     FROM AuditLog a, json_each(a.detail, '$."写入"') j WHERE a.entity = 'Project' AND a.entityId = '<批次>'
 * 参数不对退出码 2，库都不打开。日志、名单和提示只有项目 id、客户编号、日期、时刻、数目，没有客户名、项目名、备注、号码。
 */
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as 前缀件 from "./ent-batch-audit-prefix";
import { 认备注, 要人看类, type 要人看, type 没登记 } from "./ent-sign-date-parse";
import { beijingDay } from "../src/lib/business-clock";
import { 历史分析来源 } from "../src/lib/project-core/system-created";

/* ---------- 参数 ---------- */
const argv = process.argv.slice(2);
const 带值参数 = ["--ids", "--list-out", "--missing-out", "--undo", "--log", "--backup-dir", "--approver", "--basis", "--fingerprint"];
前缀件.核参数(argv, ["--dry-run", "--write"], 带值参数);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 用错 = (m: string): never => { console.error(`${m}，不跑（什么都没写）`); process.exit(2); };
const 库路径 = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && 带值参数.includes(argv[i - 1])));
const 空跑 = argv.includes("--dry-run"), 要写 = argv.includes("--write"), 撤日志 = 取("--undo");
const 名单文件 = 取("--ids"), 出名单 = 取("--list-out"), 出没登记 = 取("--missing-out"), 指纹参 = 取("--fingerprint"), 批准人 = 取("--approver")?.trim();
if (!库路径 || [空跑, 要写, 撤日志 != null].filter(Boolean).length !== 1) 用错("用法：<crm.db> 加 --dry-run、--write、--undo <日志> 三选一");
if (!空跑) {
  if (process.env.CONFIRM !== "yes") 用错("写库 / 撤销要带 CONFIRM=yes");
  if (!批准人) 用错("写库 / 撤销要带 --approver <批准人>");
}
if (要写 && !名单文件) 用错("写入要带 --ids <客户批准的名单>");
if (要写 && !/^\d+-[0-9a-f]{16}$/.test(指纹参 ?? "")) 用错("写入要带 --fingerprint <拿批准的名单空跑时打印的指纹>");
if (!要写 && 指纹参 != null) 用错("--fingerprint 只配 --write");
if (撤日志 != null && 名单文件) 用错("--undo 按日志撤，不要带 --ids");
if (!空跑 && (出名单 || 出没登记)) 用错("--list-out、--missing-out 只配 --dry-run");
if (出没登记 && 名单文件) 用错("--missing-out 数的是全部订单，不要带 --ids");
if (出没登记 && 出没登记 === 出名单) 用错("--list-out 和 --missing-out 不能是同一个文件");
const 依据 = 空跑 ? "" : 前缀件.取依据(argv);
const 库: string = 库路径!;
if (!existsSync(库)) 用错(`库文件不存在：${库}`);
for (const f of [出名单, 出没登记]) if (f && existsSync(f)) 用错(`名单文件已存在，不覆盖：${f}`);

/* ---------- 日志 ---------- */
const 北京 = (ms: number) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
const 批次 = `sign-date-${北京(Date.now()).replace(/[-: ]/g, "")}-${randomBytes(3).toString("hex")}`;
/** 空跑不给 --log 就不落日志，免得在正式库旁边留文件 */
const 日志文件 = 取("--log") ?? (空跑 ? null : join(dirname(库), `${批次}.log.jsonl`));
const 缓冲: string[] = [];
const 说 = (s: string) => console.log(s);
const 记行 = (o: Record<string, unknown>) => 缓冲.push(JSON.stringify({ 批次, ...o }));
/** 原内容 + 攒着的行 → 临时文件 → fsync → 改名 → fsync 目录；写不成就抛，原日志不动 */
function 落盘() {
  if (!缓冲.length || !日志文件) return;
  const 目录 = dirname(日志文件);
  mkdirSync(目录, { recursive: true });
  const 原 = existsSync(日志文件) ? readFileSync(日志文件, "utf8") : "";
  const 临时 = `${日志文件}.tmp-${批次}`;
  try {
    const f = openSync(临时, "wx");
    try { writeFileSync(f, `${原}${原 && !原.endsWith("\n") ? "\n" : ""}${缓冲.join("\n")}\n`); fsyncSync(f); } finally { closeSync(f); }
    renameSync(临时, 日志文件);
  } catch (e) { rmSync(临时, { force: true }); throw e; }
  const d = openSync(目录, "r");
  try { fsyncSync(d); } finally { closeSync(d); }
  缓冲.length = 0;
}
const 停 = (m: string): never => {
  说(`停：${m}`);
  记行({ 操作: "stop", 原因: m });
  try { 落盘(); } catch (e) { 说(`日志也没写成：${(e as Error).message}`); }
  process.exit(1);
};
function 读文件(文件: string, 叫: string): string {
  try { return readFileSync(文件, "utf8"); } catch (e) { return 停(`读不了${叫}「${文件}」：${(e as Error).message}`); }
}

/* ---------- 库 ---------- */
const db = new (DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync)(库, { readOnly: 空跑 });
db.exec("PRAGMA busy_timeout = 15000");
type 行 = Record<string, unknown>;
type 参 = string | number | null;
const 一 = (sql: string, ...p: 参[]) => db.prepare(sql).get(...p) as 行 | undefined;
const 数 = (sql: string, ...p: 参[]) => Number(一(sql, ...p)!.n);
const 改 = (sql: string, ...p: 参[]) => Number((db.prepare(sql).run(...p) as { changes: number | bigint }).changes);
const 已填总数 = () => 数("SELECT count(*) n FROM Project WHERE signDate IS NOT NULL");
const 项目总数 = () => 数("SELECT count(*) n FROM Project");
const 更新时刻 = (id: string) => 一("SELECT updatedAt v FROM Project WHERE id = ?", id)?.v;
const 库里有这批 = (哪批: string) => 数("SELECT count(*) n FROM AuditLog WHERE entity = 'Project' AND entityId = ?", 哪批) > 0;

function 备份(): string {
  if (数("SELECT count(*) n FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'Project'")) 停("Project 表上有触发器，写这一列可能连带改别的，先查清");
  const 目录 = 取("--backup-dir") ?? dirname(库);
  mkdirSync(目录, { recursive: true });
  const 文件 = join(目录, `${basename(库)}.before-${批次}.db`);
  if (existsSync(文件)) 停(`备份文件已存在，拒绝覆盖：${文件}`);
  db.exec(`VACUUM INTO '${文件.replace(/'/g, "''")}'`);
  说(`已备份 → ${文件}`);
  记行({ 操作: "backup", 文件 });
  return 文件;
}
/** 操作日志的操作人名（userName）；正文前缀里的「执行：」仍用共用件的写法，两处口径不同 */
const 操作人名 = "Becky（服务方）";
/** 一条操作日志最多记这么多个项目（约 30 KB），多了分条；整批和数据同一个事务 */
const 每条上限 = 500;
type 逐个 = [id: string, 日: string, 值: number];
function 记审计(动作: "回填" | "撤销回填", 键: "写入" | "清空", 行们: 逐个[], 改前: string, 改后: string, 备份文件: string) {
  const 条数 = Math.ceil(行们.length / 每条上限);
  for (let i = 0; i < 条数; i++) {
    const n = 改("INSERT INTO AuditLog (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?,?,?,?,?,?,?,?,?)",
      randomBytes(12).toString("hex"), Date.now(), "system", 操作人名, "update", "Project", 批次,
      前缀件.加前缀(批次, 依据, `老订单签约日期${动作} ${行们.length} 个项目（${批准人} 批准${条数 > 1 ? `，第 ${i + 1} / ${条数} 条` : ""}）`),
      JSON.stringify(前缀件.加键({ 批准人, 改前, 改后, 逐行日志: basename(日志文件!), 备份: basename(备份文件), [键]: 行们.slice(i * 每条上限, (i + 1) * 每条上限) }, 批次, 依据)));
    if (n !== 1) throw new Error("操作日志没写进去");
  }
}
/** 一个事务做完一批：核总行数、日志先落盘再提交；出错整批回滚 */
function 一批(动: () => void) {
  const 总数前 = 项目总数();
  db.exec("BEGIN IMMEDIATE");
  try {
    动();
    if (项目总数() !== 总数前) throw new Error("Project 总行数变了");
    记行({ 操作: "prepare", 说明: "马上提交；后面没有 committed / rolled-back 时，看库里有没有 entityId = 本批次 的 AuditLog" });
    落盘();
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* 提交失败时可能已经自己回滚了 */ }
    if (库里有这批(批次)) 停(`提交时报错，但库里已有本批的操作日志，算已提交，请按日志核对：${(e as Error).message}`);
    记行({ 操作: "rolled-back", 原因: (e as Error).message });
    停(`整批回滚，库没动：${(e as Error).message}`);
  }
  记行({ 操作: "committed" });
  try { 落盘(); } catch (e) { 说(`注意：库已经写好，只是日志尾行没补上（${(e as Error).message}）；逐行日志提交前已落盘，照样能撤：${日志文件}`); }
}

/* ---------- 撤销 ---------- */
if (撤日志 != null) {
  type 记 = { 批次: string; 操作: string; id: string; 新: number; 时刻: number };
  const 记们 = 读文件(撤日志, "日志").split(/\r?\n/).filter((l) => l.trim()).map((l): 记 => { try { return JSON.parse(l) as 记; } catch { return 停("日志里有一行读不出来，不撤"); } });
  const 写过 = 记们.filter((x) => x.操作 === "fill");
  const 批们 = [...new Set(写过.map((x) => x.批次))];
  if (批们.length !== 1) 停(批们.length ? `日志里有 ${批们.length} 个批次，一次只撤一个，请按批次拆开` : "日志里没有写入的行，没什么可撤");
  // 操作日志和数据同一个事务：库里没有这批 = 没提交或已回滚（也可能拿错了库）
  if (!库里有这批(批们[0])) 停(`库里没有批次 ${批们[0]} 的操作日志：这批没提交，或不是写入的那个库，不撤`);
  const 备 = 备份();
  const 清们: 逐个[] = [];
  const 跳: string[] = [];
  一批(() => {
    const 写前 = 已填总数();
    for (const x of 写过) {
      const r = 一("SELECT signDate v, updatedAt u FROM Project WHERE id = ?", x.id);
      const 原因 = !r ? "项目不在库里" : r.v !== x.新 ? "现在的值不是当时写下的"
        : 数("SELECT count(*) n FROM AuditLog WHERE entity = 'Project' AND entityId = ? AND at >= ? AND summary LIKE '%签约日期%'", x.id, x.时刻) ? "写入后有人在系统里改过签约日期" : null;
      if (原因) { 跳.push(x.id); 记行({ 操作: "undo-skip", id: x.id, 原因 }); continue; }
      if (改("UPDATE Project SET signDate = NULL WHERE id = ? AND signDate = ?", x.id, x.新) !== 1) throw new Error(`撤 ${x.id} 不是 1 行`);
      if (更新时刻(x.id) !== r!.u) throw new Error(`${x.id} 的 updatedAt 变了`);
      清们.push([x.id, beijingDay(new Date(x.新)), x.新]);
      记行({ 操作: "undo", id: x.id, 旧: x.新, 新: null });
    }
    if (已填总数() !== 写前 - 清们.length) throw new Error("核实数不对：撤后已填总数对不上");
    记审计("撤销回填", "清空", 清们, `批次 ${批们[0]} 写过 ${写过.length} 个`, `清空 ${清们.length} 个，跳过 ${跳.length} 个`, 备);
  });
  说(`撤销完成：清空 ${清们.length} 个，跳过 ${跳.length} 个${跳.length ? `（被人改过或不在了：${跳.join("、")}）` : ""}`);
  process.exit(0);
}

/* ---------- 算计划（空跑 / 写） ---------- */
type 不写 = 要人看 | 没登记 | "已有值" | "和名单日期不同" | "不在订单阶段" | "已删" | "不进统计" | "不存在";
type 项 = { id: string; 类: "可补" | 不写; 日: string | null; 值: number | null; 客户编号: string; 公海: boolean; 早一年: boolean; 晚建单天: number; 进订单: string | null };
function 读名单(文件: string): Map<string, string> {
  const 名单 = new Map<string, string>();
  for (const l of 读文件(文件, "名单").split(/\r?\n/).map((x) => x.replace(/#.*$/, "").trim()).filter(Boolean)) {
    const [id, 日, ...多] = l.split(/\s+/);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(日 ?? "") || 多.length) 停("名单每行要写成「项目id 年-月-日」，有一行不是");
    if (名单.has(id)) 停(`名单里 ${id} 出现了两次`);
    名单.set(id, 日);
  }
  if (!名单.size) 停("名单是空的");
  return 名单;
}
const 名单 = 名单文件 ? 读名单(名单文件) : null;
const 现在 = new Date();
const 列们 = `p.id, p.remark, p.phase, p.signDate, p.createdAt, p.closedAt, p.balanceSettledAt, p.deletedAt, p.pooledAt, p.source, p.historyHideAt,
  (SELECT c.customerNo FROM Customer c WHERE c.id = p.customerId) 客户编号,
  (SELECT min(l.at) FROM ProjectNodeLog l WHERE l.projectId = p.id AND l.kind = 'node' AND l.fromPhase = '商机' AND l.toPhase = '订单') 进订单`;
/** 只认数字、字母、短横的编号，别的不往名单里带 */
const 编号 = (v: unknown) => (/^[0-9A-Za-z-]{1,32}$/.test(String(v ?? "")) ? String(v) : "无编号");
const 日期of = (v: unknown) => (v == null ? null : new Date(Number(v)));
function 算计划(): 项[] {
  const 起 = 一("SELECT min(v) v FROM (SELECT min(createdAt) v FROM Customer UNION ALL SELECT min(createdAt) FROM Project)")!.v;
  const 业务起始 = new Date(Number(起));
  const 行们 = 名单
    ? [...名单.keys()].map((id) => 一(`SELECT ${列们} FROM Project p WHERE p.id = ?`, id) ?? { id, 不存在: true })
    : (db.prepare(`SELECT ${列们} FROM Project p WHERE p.phase = '订单' AND p.deletedAt IS NULL ORDER BY p.id`).all() as 行[]);
  return 行们.map((r: 行): 项 => {
    const id = String(r.id);
    const 基 = { id, 日: null, 值: null, 公海: r.pooledAt != null, 早一年: false, 晚建单天: 0, 客户编号: 编号(r.客户编号), 进订单: r.进订单 == null ? null : beijingDay(日期of(r.进订单)!) };
    if (r.不存在) return { ...基, 类: "不存在" };
    if (r.deletedAt != null) return { ...基, 类: "已删" };
    if (r.signDate != null) return { ...基, 类: "已有值" };
    if (r.phase !== "订单") return { ...基, 类: "不在订单阶段" };
    // 「仅记录用」建的推到订单就照常进统计（system-created.ts 是仅记录用），不在这里排
    if (r.source === 历史分析来源 || r.historyHideAt != null) return { ...基, 类: "不进统计" };
    const 建单 = 日期of(r.createdAt)!;
    const 认 = 认备注(r.remark as string | null, { 现在, 建单, 结清: [日期of(r.closedAt), 日期of(r.balanceSettledAt)], 业务起始 });
    if (认.类 !== "可补") return { ...基, 类: 认.类 };
    if (名单 && 名单.get(id) !== 认.日) return { ...基, 类: "和名单日期不同" };
    return { ...基, 类: "可补", 日: 认.日, 值: 认.值.getTime(), 早一年: 建单.getTime() - 认.值.getTime() > 366 * 864e5, 晚建单天: 认.晚建单天 };
  });
}
const 算指纹 = (们: 项[]) => {
  const 行们 = 们.map((x) => JSON.stringify([x.id, x.类, x.值])).sort();
  return `${们.filter((x) => x.类 === "可补").length}-${createHash("sha256").update(JSON.stringify([!!名单, 行们])).digest("hex").slice(0, 16)}`;
};

const 计划 = 算计划();
const 指纹 = 算指纹(计划);
const 可补 = 计划.filter((x) => x.类 === "可补");
const 几个 = (类: string) => 计划.filter((x) => x.类 === 类).length;
const 看们 = 计划.filter((x) => (要人看类 as readonly string[]).includes(x.类));
说(`${名单 ? "名单里" : "订单阶段"} ${计划.length} 个：可补 ${可补.length}，要人看 ${看们.length}，备注没登记 ${几个("备注空") + 几个("没写签订日期")}（备注空 ${几个("备注空")}、没写 ${几个("没写签订日期")}），已有值不动 ${几个("已有值")}`);
for (const 类 of 要人看类) if (几个(类)) 说(`  要人看 · ${类}：${几个(类)}`);
for (const 类 of ["和名单日期不同", "不在订单阶段", "已删", "不进统计", "不存在"] as const) if (几个(类)) 说(`  不写 · ${类}：${几个(类)}${名单 ? `（${计划.filter((x) => x.类 === 类).map((x) => x.id).join("、")}）` : ""}`);
说(`可补的里：没有「进入订单」记录、补了才开始算业绩的 ${可补.filter((x) => !x.进订单).length}；有记录、会从进订单那天挪到签约日期的 ${可补.filter((x) => x.进订单).length}；在公海 ${可补.filter((x) => x.公海).length}；比建单早一年以上、建议核一眼 ${可补.filter((x) => x.早一年).length}；晚于建单 ${可补.filter((x) => x.晚建单天).length}`);
const 按年 = new Map<string, number>();
for (const x of 可补) 按年.set(x.日!.slice(0, 4), (按年.get(x.日!.slice(0, 4)) ?? 0) + 1);
if (按年.size) 说(`可补的按签约年份：${[...按年].sort().map(([y, n]) => `${y} 年 ${n}`).join("、")}`);
for (const x of 计划.filter((y) => y.类 !== "可补")) 记行({ 操作: "skip", id: x.id, 原因: x.类 });
if (几个("不存在")) 停("名单里有库里找不到的项目，整批不写");

if (空跑) {
  for (const x of 可补) 记行({ 操作: "dry-fill", id: x.id, 新: x.值 });
  记行({ 操作: "summary", 可补: 可补.length, 要人看: 看们.length, 指纹 });
  if (出名单) {
    writeFileSync(出名单, [...可补.map((x) => `${x.id}\t${x.日}\t# 客户编号 ${x.客户编号}${x.晚建单天 ? `\t晚于建单 ${x.晚建单天} 天` : ""}`), ...看们.map((x) => `# 要人看\t${x.id}\t客户编号 ${x.客户编号}\t${x.类}`)].join("\n") + "\n", { flag: "wx" });
    说(`名单已写到 ${出名单}（要人看的以 # 开头，写入时忽略）`);
  }
  if (!名单) {
    const 没登记们 = 计划.filter((x) => x.类 === "备注空" || x.类 === "没写签订日期"), 有进 = 没登记们.filter((x) => x.进订单).length;
    说(`没有签订日期、要负责人补 ${没登记们.length}：现在按进订单那天算 ${有进}，两样都没有 ${没登记们.length - 有进}`);
    if (出没登记) {
      writeFileSync(出没登记, ["# 项目id\t客户编号\t现在按哪天算", ...没登记们.map((x) => `${x.id}\t${x.客户编号}\t${x.进订单 ? `进订单那天 ${x.进订单}` : "两样都没有"}`)].join("\n") + "\n", { flag: "wx" });
      说(`没有签订日期的名单已写到 ${出没登记}`);
    }
  }
  说(`指纹：${指纹}`);
  if (!名单) 说("写之前：客户点头后拿批准的名单带 --ids 再空跑一次，用那次的指纹写");
  说("空跑：什么都没写");
  try { 落盘(); } catch (e) { 停(`日志写不进：${(e as Error).message}`); }
  process.exit(0);
}

/* ---------- 写 ---------- */
if (指纹 !== 指纹参) 停(`对不上空跑时的指纹（空跑 ${指纹参}，现在 ${指纹}）：名单或库变了，重新空跑核过再写；什么都没写`);
if (!可补.length) { 说("没有要写的，库没动"); 落盘(); process.exit(0); }
const 备 = 备份();
一批(() => {
  if (算指纹(算计划()) !== 指纹) throw new Error("备份到加锁之间库变了，重新空跑");
  const 写前 = 已填总数();
  const 时刻 = Date.now();
  for (const x of 可补) {
    const 前 = 更新时刻(x.id);
    if (改("UPDATE Project SET signDate = ? WHERE id = ? AND signDate IS NULL", x.值, x.id) !== 1) throw new Error(`写 ${x.id} 不是 1 行`);
    const 后 = 一("SELECT signDate v, updatedAt u FROM Project WHERE id = ?", x.id)!;
    if (beijingDay(new Date(Number(后.v))) !== x.日 || 后.u !== 前) throw new Error(`${x.id} 写完核对不上`);
    记行({ 操作: "fill", id: x.id, 旧: null, 新: x.值, 时刻 });
  }
  if (已填总数() !== 写前 + 可补.length) throw new Error("核实数不对：写后已填总数对不上");
  记审计("回填", "写入", 可补.map((x): 逐个 => [x.id, x.日!, x.值!]), `${可补.length} 个项目签约日期为空（全库已填 ${写前}）`, `按备注登记的签订日期补上（全库已填 ${写前 + 可补.length}）`, 备);
});
说(`写完：补了 ${可补.length} 个；撤销用日志 ${日志文件}`);
