/**
 * E-564 第 1 条（做法 A）存量打标：把名单里的项目标成「提成已线下结清」（Project.commissionOfflineSettledAt，迁移 196）或「提成待判定」，
 * 标了的项目 固定实际提成（src/lib/project/commission-db.ts）不再生成提成记录。一次性数据脚本，只依赖 node:sqlite（Node ≥ 22.13）。
 *
 * 用法（先空跑，拿它打印的指纹再写）：
 *   npx tsx scripts/ent-commission-offline-mark.ts <crm.db> --ids <项目id名单> --dry-run [--mode offline|pending] [--allow-settled] [--exclude-ids <排除名单>] [--basis <依据>] [--log <文件>]
 *   CONFIRM=yes npx tsx scripts/ent-commission-offline-mark.ts <crm.db> --ids <项目id名单> --write --mode offline|pending --fingerprint <空跑打印的指纹> --approver <批准人> [--allow-settled] [--exclude-ids <排除名单>] [--basis <依据>] [--log <文件>] [--backup-dir <目录>]
 *   CONFIRM=yes npx tsx scripts/ent-commission-offline-mark.ts <crm.db> --undo <写入时的日志文件> --approver <批准人> [--basis <依据>] [--log <文件>] [--backup-dir <目录>]
 * --mode：offline 写「提成已线下结清」（commissionOfflineSettledAt），只收已交付结清（含旧名成功交付）和异常状态的，名单里有在推 / 丢单等就整批停；
 *   pending 写「待判定」（commissionOfflinePendingAt，E-566：还在推进的老订单，不阻断、不算默认提成，结清时提醒销售管理选线下 / 系统算）。
 *   写入必须显式带（不带退出码 2）；空跑不带按 offline 数。两个标记互斥：offline 模式遇到已待判定的、pending 模式遇到已线下结清的都跳过并报出来；
 *   --undo 不用带 --mode，按日志里每行写下的那一列清。
 * --allow-settled：只配 --mode pending。默认待判定只写还在推的；带上它，名单里已交付结清的也写（其他结局照旧跳过），这时 --basis 必填。
 *   已结清的打上待判定后系统不会自动发提醒（提醒只在推到交付结清那一刻发），要另外把名单给销售管理。
 * --basis：操作日志里的依据，写成「E-566 第 1 条、E-568 第 1 条」这样；不传时线下结清 = E-566 / E-568 第 1 条，待判定（在推）= E-566 第 1 条。
 * --fingerprint：空跑打印的「<将标个数>-<哈希>」，写入必带。哈希盖住模式、排除名单和名单里每个项目的 id + 结局 + 是否已固定 + 会怎么处理；空跑之后任何一个变了
 *   （个数一样、换了人也算）就停，重新空跑、重新核。要跳过的在空跑里逐个报 id，核过再拿指纹写。
 * --exclude-ids：另一份「不能打标」的名单（定了走系统算的那些），和 --ids 有交集、或里面有库里找不到的 id 就停。空跑带了、写时漏带，指纹对不上也停。
 * --approver：批准人，照传入的原样写进操作日志（要写身份就一起传，如「某某（总管理）」），脚本不替他安身份。
 * 名单（--ids、--exclude-ids）：每行一个项目 id，空行和 # 开头的行忽略，重复的 id 只算一次。
 * 服务器上没有 tsx：本机先 npx esbuild scripts/ent-commission-offline-mark.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/mark.cjs，scp 过去用 node 跑。
 *
 * 只设一列：UPDATE Project SET commissionOfflineSettledAt（updatedAt、谁标的那列、别的表一概不碰）。
 * 另在同一个事务里往 AuditLog 写一条能落到具体人的操作日志（E-577：写入成功一条、撤销成功一条；userName「Becky（服务方）」，detail 带 执行人 / 批准人 / 依据指令 / 改前 / 改后 / 备份）；空跑不写。
 *   - 只处理名单里的项目；名单里有库里找不到的 id 整批不写（退出码 1）
 *   - 已删的、来源是「仅记录用」的（只当历史记录看，不管停在哪个阶段）：两种模式都跳过，各自计数；待判定模式另跳过在公海的（线下结清模式照标，只报数）
 *   - 已经标过的：跳过，不改时刻（也不记进撤销名单）；已经固定了实际提成的：跳过并报出来（要改金额走「更正」，不标）
 *   - 写：先 VACUUM INTO 备份（默认放在库文件同目录），再一个 BEGIN IMMEDIATE 事务里逐行写、逐行记日志（JSON Lines，每行一个项目），
 *     写完核实数（被标行数 = 将标数；库里已标总数 = 写前 + 将标；Project 总行数、updatedAt 没变），任一不过整批回滚、退出码 1
 *   - 日志在提交之前落盘（写临时文件、fsync、改名），写不进就回滚。怎么看这一批到底写没写：
 *       有 committed 行 = 库已改；有 rolled-back 行 = 库没改；只到 prepare 行（进程在提交前后被杀）= 看库里有没有 entityId = 批次 的 AuditLog（和数据同一个事务）：有 = 已改，没有 = 没改
 *   - 撤销（--undo <日志>）：已回滚的、没提交的批次不认；只清日志里「mark」的那些行，且现在的值还是当时写下的才清（被人撤销过又重标的不动、报出来）；同样先备份、一个事务、核实数、提交前落盘。
 *     一份日志里有几个批次（写、撤、再写）的停下，按批次拆开再撤。
 *     撤完报出已在订单、还没固定的项目 id：有底价的分「期间补的 / 写之前就有的 / 旧日志没记、无法判断」；没底价的另列（开着「每人选结算口径」、负责人按结算金额口径的不需要底价，
 *     界面上撤销会当场补固定）。脚本只报不补，系统也不会自动补。
 *     头部没填底价标会自动回来；脚本不补发补底价提醒。
 * 不认识的参数、缺值、多出来的路径一律退出码 2，库都不打开。
 * 日志和提示只写项目 id、时刻、数目，不写客户名、项目名、号码。
 */
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as 前缀件 from "./ent-batch-audit-prefix";
import { 仅记录用来源 } from "../src/lib/project/system-created";

const argv = process.argv.slice(2);
const 带值参数 = ["--ids", "--undo", "--log", "--backup-dir", "--mode", "--approver", "--basis", "--fingerprint", "--exclude-ids"];
前缀件.核参数(argv, ["--dry-run", "--write", "--allow-settled"], 带值参数);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 库路径 = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && 带值参数.includes(argv[i - 1])));
const 空跑 = argv.includes("--dry-run");
const 要写 = argv.includes("--write");
const 撤日志 = 取("--undo");
const 名单文件 = 取("--ids");
const 备份目录参 = 取("--backup-dir");
const 模式参 = 取("--mode");
const 批准人参 = 取("--approver");
if (模式参 != null && 模式参 !== "offline" && 模式参 !== "pending") { console.error("--mode 只认 offline 或 pending"); process.exit(2); }
if (模式参 != null && 取("--undo") != null) { console.error("--undo 按日志里的列撤，不要带 --mode"); process.exit(2); }
const 待判定模式 = 模式参 === "pending";
const 允许已结清 = argv.includes("--allow-settled");
const 依据参 = 取("--basis")?.trim();
const 指纹参 = 取("--fingerprint");
const 排除文件 = 取("--exclude-ids");
if (允许已结清 && !待判定模式) { console.error("--allow-settled 只配 --mode pending 用"); process.exit(2); }
if (依据参 != null && !/^E-\d{3,}(?: 第 \d+ 条)?(?:、E-\d{3,}(?: 第 \d+ 条)?)*$/.test(依据参)) { console.error("--basis 要写成「E-566 第 1 条、E-568 第 1 条」这样"); process.exit(2); }
if (允许已结清 && !依据参) { console.error("--allow-settled 要带 --basis <依据>（给已结清的打待判定是另一次批准，不能沿用默认依据）"); process.exit(2); }
if (指纹参 != null && (!/^\d+-[0-9a-f]{16}$/.test(指纹参) || !要写)) { console.error("--fingerprint 要是空跑打印的那一串（个数-哈希），且只配 --write 用"); process.exit(2); }
if (排除文件 != null && 撤日志 != null) { console.error("--exclude-ids 只配 --ids 用"); process.exit(2); }
type 列名 = "commissionOfflineSettledAt" | "commissionOfflinePendingAt";
const 写的列: 列名 = 待判定模式 ? "commissionOfflinePendingAt" : "commissionOfflineSettledAt";
const 模式数 = [空跑, 要写, 撤日志 != null].filter(Boolean).length;
if (!库路径 || 模式数 !== 1) {
  console.error("用法：<crm.db> (--ids <名单> --dry-run | --ids <名单> --write | --undo <日志>)（写和撤销要带 CONFIRM=yes）[--mode offline|pending（写入必带）] [--fingerprint <空跑的指纹>（写入必带）] [--allow-settled] [--exclude-ids <排除名单>] [--basis <依据>] [--approver <批准人>] [--log <文件>] [--backup-dir <目录>]");
  process.exit(2);
}
if ((要写 || 撤日志 != null) && !批准人参) { console.error("写库 / 撤销要带 --approver <批准人姓名>（审计里写谁批准的；名字不进仓库，运行时传入）"); process.exit(2); }
if (要写 && 模式参 == null) { console.error("写入要显式带 --mode offline 或 --mode pending，不带不写"); process.exit(2); }
if (要写 && 指纹参 == null) { console.error("写入要带 --fingerprint <空跑打印的指纹>：先 --dry-run 核过再写"); process.exit(2); }
if (撤日志 == null && !名单文件) { console.error("缺 --ids <项目 id 名单>，不跑"); process.exit(2); }
if (撤日志 != null && 名单文件) { console.error("--undo 按日志撤，不要再带 --ids"); process.exit(2); }
if ((要写 || 撤日志 != null) && process.env.CONFIRM !== "yes") { console.error("写库 / 撤销要带 CONFIRM=yes"); process.exit(2); }
const 库: string = 库路径;
if (!existsSync(库)) { console.error(`库文件不存在：${库}`); process.exit(2); }

const 批次 = `offline-mark-${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, "")}-${randomBytes(3).toString("hex")}`;
const 日志文件 = 取("--log") ?? join(dirname(库), `${批次}.log.jsonl`);
const 北京 = (ms: number) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");

const 缓冲: string[] = [];
const 说 = (s: string) => { console.log(s); };
/** 逐行日志：一行一个 JSON（项目 id、操作、旧、新），先攒着，由 落盘() 一次写下去 */
const 记行 = (o: Record<string, unknown>) => 缓冲.push(JSON.stringify({ 批次, ...o }));
/** 原有内容 + 攒着的行 → 临时文件 → fsync → 改名 → fsync 目录；写不成就抛，原日志不动、攒着的行还在 */
function 落盘() {
  if (!缓冲.length) return;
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
  try { 落盘(); } catch (e) { 说(`日志也没写成（${日志文件}）：${(e as Error).message}`); }
  process.exit(1);
};

// 只读打开（Node 22 起支持 readOnly）
const 打开 = DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync;
const db = new 打开(库, { readOnly: 空跑 });
db.exec("PRAGMA busy_timeout = 15000");
type 行 = Record<string, unknown>;
const 一 = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as 行 | undefined;
const 数 = (sql: string, ...p: (string | number | null)[]) => Number(一(sql, ...p)!.n);

const 已标总数 = (列: 列名 = 写的列) => 数(`SELECT count(*) n FROM Project WHERE ${列} IS NOT NULL`);
const 项目总数 = () => 数("SELECT count(*) n FROM Project");

function 备份() {
  const 目录 = 备份目录参 ?? dirname(库);
  mkdirSync(目录, { recursive: true });
  const 文件 = join(目录, `${basename(库)}.before-${批次}.db`);
  if (existsSync(文件)) 停(`备份文件已存在，拒绝覆盖：${文件}`);
  db.exec(`VACUUM INTO '${文件.replace(/'/g, "''")}'`);
  本次备份 = 文件;
  说(`已备份 → ${文件}`);
  记行({ 操作: "backup", 文件 });
}

const 执行人 = "Becky（服务方）";
const 批准人 = 批准人参 ?? "（空跑未指定）";
let 本次备份 = "";
/** E-577：脚本动正式库留一条落到人的 AuditLog，和数据写入同一个事务（调用处在 BEGIN 之后、COMMIT 之前） */
function 记审计(动作: "写入" | "撤销", 列: 列名, 条数: number, 依据: string, 依据说: string, 前: string, 后: string) {
  const 名 = 列 === "commissionOfflinePendingAt" ? "待判定" : "已线下结清";
  const 时 = 北京(Date.now());
  const 日志名 = basename(日志文件);
  const 行 = {
    summary: `提成「${名}」标记${动作} ${条数} 个项目（批次 ${批次}，${执行人} 执行，${批准人参 ?? ""}批准，依据 ${依据}）`,
    detail: JSON.stringify({
      执行人: `${执行人}：用运维脚本在正式库${动作 === "写入" ? `给项目打提成「${名}」标记` : `把本批项目的提成「${名}」标记清掉（撤销）`}（北京 ${时}）`,
      批准人,
      依据指令: 依据说,
      改前: 前,
      改后: `${后}（逐行日志：${日志名}）`,
      备份: 本次备份 ? basename(本次备份) : "无",
      批次,
    }),
  };
  const r = db.prepare("INSERT INTO AuditLog (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(randomBytes(12).toString("hex"), Date.now(), "system", 执行人, "update", "Project", 批次, 行.summary, 行.detail) as { changes: number | bigint };
  if (Number(r.changes) !== 1) throw new Error("操作日志没写进去");
}

/** 某一批在库里有没有操作日志：它和数据同一个事务，有 = 那批提交了 */
const 库里有这批 = (哪批: string) => 数("SELECT count(*) n FROM AuditLog WHERE entity = 'Project' AND entityId = ?", 哪批) > 0;
/** 先把日志落盘再提交：落盘失败会抛，由外面回滚 */
function 落盘再提交() {
  记行({ 操作: "prepare", 说明: "日志已落盘、马上提交；后面没有 committed / rolled-back 行时，以库里有没有 entityId = 本批次 的 AuditLog 为准" });
  落盘();
  db.exec("COMMIT");
}
/** 提交之后补尾行：库已经改了，这里写不进只提醒，不当失败 */
function 提交后补(行们: Record<string, unknown>[]) {
  for (const o of [{ 操作: "committed" }, ...行们]) 记行(o);
  try { 落盘(); } catch (e) { 说(`注意：库已经写好，只是日志尾行没补上（${(e as Error).message}）；逐行日志提交前已落盘，照样能用来核对和撤销：${日志文件}`); }
}
function 回滚并停(e: unknown): never {
  try { db.exec("ROLLBACK"); } catch { /* 提交失败时 SQLite 可能已经自己回滚了 */ }
  if (库里有这批(批次)) return 停(`提交时报错，但库里已有本批的操作日志，这批算已提交，请按日志核对：${(e as Error).message}`);
  记行({ 操作: "rolled-back", 原因: (e as Error).message });
  return 停(`整批回滚，库没动：${(e as Error).message}`);
}

const 依据 = 依据参 ?? (待判定模式 ? "E-566 第 1 条" : "E-566 第 1 条、E-568 第 1 条");
/** 这批项目按结局分各几个，照库里实际的数写 */
type 类别 = "在推" | "已交付结清" | "异常状态" | "其他结局";
const 归类 = (r: unknown): 类别 => (r == null || r === "" ? "在推" : r === "交付结清" || r === "成功交付" ? "已交付结清" : r === "异常状态" ? "异常状态" : "其他结局");
const 组成 = (们: { 类: 类别 }[]) => (["在推", "已交付结清", "异常状态", "其他结局"] as const)
  .map((k) => [k, 们.filter((x) => x.类 === k).length] as const).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n} 个`).join("、");

/* ---------- 撤销 ---------- */
if (撤日志 != null) {
  let 文: string;
  try { 文 = readFileSync(撤日志 as string, "utf8"); } catch (e) { 文 = ""; 停(`读不了日志「${撤日志}」：${(e as Error).message}`); }
  const 日志们 = 文.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l) as { 批次: string; 操作: string; id: string; 新: number; 列?: 列名; 依据?: string; 写时有底价?: boolean });
  const 有行 = (操作: string) => new Set(日志们.filter((x) => x.操作 === 操作).map((x) => x.批次));
  const 回滚的 = 有行("rolled-back"), 备好的 = 有行("prepare"), 提交的 = 有行("committed");
  const 有标的 = [...有行("mark")];
  const 没提交的 = 有标的.filter((b) => !回滚的.has(b) && 备好的.has(b) && !提交的.has(b) && !库里有这批(b));
  for (const b of 有标的) {
    if (回滚的.has(b)) 说(`批次 ${b} 已回滚，不认`);
    else if (没提交的.includes(b)) 说(`批次 ${b} 没提交（日志没有 committed 行，库里也没有这批的操作日志），不认`);
    else if (备好的.has(b) && !提交的.has(b)) 说(`批次 ${b} 的日志停在 prepare，但库里有这批的操作日志：已提交，照撤`);
  }
  // 旧日志没有 prepare 行，照旧认
  const 标过 = 日志们.filter((x) => x.操作 === "mark" && !回滚的.has(x.批次) && !没提交的.includes(x.批次));
  if (!标过.length) 停(有标的.length ? "日志里的批次都已回滚或没提交，没什么可撤" : "日志里没有 mark 行，没什么可撤");
  // 先看批次：同一份日志写、撤、再写，同一个项目会有两条 mark，那是两个批次，不是日志坏了
  const 日志批次 = new Set(标过.map((x) => x.批次));
  if (日志批次.size !== 1) 停(`日志里有 ${日志批次.size} 个批次（${[...日志批次].join("、")}），一次只撤一个：请按批次拆，把要撤的那个批次的行单独存成一份日志，再拿它 --undo`);
  if (new Set(标过.map((x) => x.id)).size !== 标过.length) 停("同一个批次里同一个项目有多条 mark，日志不对");
  // 撤过的日志再撤：现在的值都不是当时写下的，下面逐行都会跳过
  备份();
  // 每行按自己写下的那一列清（旧日志没有「列」= 线下结清那一列）
  const 列of = (x: { 列?: 列名 }): 列名 => (x.列 === "commissionOfflinePendingAt" ? "commissionOfflinePendingAt" : "commissionOfflineSettledAt");
  const 用到的列 = [...new Set(标过.map(列of))];
  const 写前总: Record<string, number> = Object.fromEntries(用到的列.map((c) => [c, 已标总数(c)]));
  const 清数: Record<string, number> = Object.fromEntries(用到的列.map((c) => [c, 0]));
  const 总数前 = 项目总数();
  let 清 = 0;
  const 跳: string[] = [];
  const 期间补: string[] = [], 原就有: string[] = [], 判不了: string[] = [], 没底价: string[] = [];
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const x of 标过) {
      const 列 = 列of(x);
      const r = 一(`SELECT ${列} v FROM Project WHERE id = ?`, x.id);
      if (!r) { 跳.push(x.id); 记行({ 操作: "undo-skip", id: x.id, 原因: "项目不在库里" }); continue; }
      if (r.v !== x.新) { 跳.push(x.id); 记行({ 操作: "undo-skip", id: x.id, 原因: "现在的值不是当时写下的（被改过），不动", 现: r.v ?? null }); continue; }
      const c = db.prepare(`UPDATE Project SET ${列} = NULL WHERE id = ? AND ${列} = ?`).run(x.id, x.新) as { changes: number | bigint };
      if (Number(c.changes) !== 1) throw new Error(`撤 ${x.id} 不是 1 行`);
      清 += 1;
      清数[列] += 1;
      记行({ 操作: "undo", id: x.id, 列, 旧: x.新, 新: null });
      // 和界面上撤销时的补固定同一个前提：已在订单、没固定；异常状态、另一种标记还在的本来就不固定。
      // 没底价的（含没有提成行的）也报：结算金额口径不需要底价（commission-db.ts 固定实际提成），脚本不读口径设置，另列一行让人核
      const 待补 = 一(`SELECT c.basePrice 底价 FROM Project p LEFT JOIN EntCommission c ON c.projectId = p.id WHERE p.id = ? AND p.phase = '订单' AND COALESCE(p.result, '') <> '异常状态'
        AND p.commissionOfflineSettledAt IS NULL AND p.commissionOfflinePendingAt IS NULL AND c.fixedAt IS NULL`, x.id);
      if (待补) {
        const 有底价 = 待补.底价 != null;
        (!有底价 ? 没底价 : x.写时有底价 == null ? 判不了 : x.写时有底价 ? 原就有 : 期间补).push(x.id);
        记行({ 操作: 有底价 ? "need-fix" : "maybe-need-fix", id: x.id, 现在有底价: 有底价, 写时有底价: x.写时有底价 ?? null });
      }
    }
    for (const c of 用到的列) if (已标总数(c) !== 写前总[c] - 清数[c]) throw new Error(`核实数不对：撤后「${c}」已标总数 ${已标总数(c)}，应为 ${写前总[c] - 清数[c]}`);
    if (项目总数() !== 总数前) throw new Error("Project 总行数变了");
    // 旧日志没记依据，就只说撤哪一批
    const 当初 = 标过[0].依据 ? `当初写入依据 ${标过[0].依据}` : "当初写入的日志没记依据";
    if (清 > 0) 记审计("撤销", 用到的列[0], 清, 依据参 ?? 标过[0].依据 ?? "写入时没记", `${依据参 ? `${依据参}：` : ""}撤回批次 ${标过[0].批次} 写的标记（${当初}）`, `${清} 个项目带着标记（写入时的日志里 ${标过.length} 个）`, `已清掉 ${清} 个，跳过 ${跳.length} 个；库里该标记总数 ${写前总[用到的列[0]]} → ${已标总数(用到的列[0])}`);
    落盘再提交();
  } catch (e) { 回滚并停(e); }
  说(`撤销完成：清掉 ${清} 个，跳过 ${跳.length} 个${跳.length ? `（${跳.join("、")}）` : ""}`);
  if (期间补.length) 说(`标记期间补了底价、需要补固定的 ${期间补.length} 个：${期间补.join("、")}`);
  if (原就有.length) 说(`写标记之前就有底价、还没固定的 ${原就有.length} 个：${原就有.join("、")}`);
  if (判不了.length) 说(`有底价、还没固定，但旧日志没记当时有没有底价，无法判断是不是期间补的 ${判不了.length} 个：${判不了.join("、")}`);
  if (没底价.length) 说(`没有底价、还没固定的 ${没底价.length} 个（开着「每人选结算口径」、负责人按结算金额口径的不需要底价，可能要补）：${没底价.join("、")}`);
  if (期间补.length + 原就有.length + 判不了.length + 没底价.length) 说("以上脚本不补固定，系统也不会自动补；能不能固定还要看比例、币种和结算确认");
  if (清) 说("头部没填底价标会自动回来；脚本不补发补底价提醒。");
  提交后补([{ 操作: "summary", 清, 跳过: 跳.length, 需补固定: 期间补.length, 原就有底价: 原就有.length, 无法判断: 判不了.length, 没底价可能要补: 没底价.length }]);
  process.exit(0);
}

/* ---------- 打标（空跑 / 写） ---------- */
function 读名单(文件: string, 叫: string): { ids: string[]; 重复: number } {
  let 文 = "";
  try { 文 = readFileSync(文件, "utf8"); } catch (e) { 停(`读不了${叫}「${文件}」：${(e as Error).message}`); }
  const 全 = 文.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  if (!全.length) 停(`${叫}是空的`);
  const ids = [...new Set(全)];
  return { ids, 重复: 全.length - ids.length };
}
const { ids, 重复 } = 读名单(名单文件!, "名单");
if (重复) 说(`名单里有 ${重复} 个重复 id，只算一次`);
const 排除ids = 排除文件 != null ? 读名单(排除文件, "排除名单").ids : [];
if (排除文件 != null) {
  const 没有 = 排除ids.filter((id) => !一("SELECT id FROM Project WHERE id = ?", id));
  if (没有.length) 停(`排除名单里有 ${没有.length} 个 id 库里找不到，拦不住东西，请核对：${没有.join("、")}`);
  const 撞 = ids.filter((id) => 排除ids.includes(id));
  if (撞.length) 停(`名单里有 ${撞.length} 个在排除名单里的：${撞.join("、")}，整批不写`);
  说(`排除名单 ${排除ids.length} 个，和名单没有交集`);
} else if (!待判定模式) 说("没带 --exclude-ids，没核「走系统算」的那份名单");

type 状态 = "将标" | "已标过" | "已固定" | "已有另一种标记" | "已结清" | "已有结局" | "结局不收" | "已删" | "在公海" | "仅记录用" | "不存在";
type 计划项 = { id: string; 状态: 状态; 类: 类别; 公海: boolean; 结局: string | null; 固定: boolean };
function 算计划(): 计划项[] {
  const 另一列: 列名 = 待判定模式 ? "commissionOfflineSettledAt" : "commissionOfflinePendingAt";
  return ids.map((id): 计划项 => {
    const p = 一(`SELECT result r, deletedAt d, pooledAt g, source s, ${写的列} v, ${另一列} o FROM Project WHERE id = ?`, id);
    const 类 = 归类(p?.r);
    const 固定 = 数("SELECT count(*) n FROM EntCommission WHERE projectId = ? AND fixedAt IS NOT NULL", id) > 0;
    const 判 = (): 状态 => {
      if (!p) return "不存在";
      if (p.d != null) return "已删";
      // 只看来源：这些项目推到订单后 是仅记录用() 就不认了（它还要求停在潜客培育），这里照样要跳过
      if (p.s === 仅记录用来源) return "仅记录用";
      if (p.v != null) return "已标过";
      if (p.o != null) return "已有另一种标记";
      if (固定) return "已固定";
      if (待判定模式) {
        if (p.g != null) return "在公海";
        if (类 === "已交付结清") return 允许已结清 ? "将标" : "已结清";
        if (类 !== "在推") return "已有结局";
      } else if (类 !== "已交付结清" && 类 !== "异常状态") return "结局不收";
      return "将标";
    };
    return { id, 状态: 判(), 类, 公海: p?.g != null, 结局: (p?.r ?? null) as string | null, 固定 };
  });
}
/** 将标个数-哈希：盖住模式、排除名单、每个项目的 id + 结局 + 是否已固定 + 会怎么处理；和名单里的顺序无关 */
function 算指纹(们: 计划项[]): string {
  const 行们 = 们.map((x) => JSON.stringify([x.id, x.结局, x.固定, x.状态])).sort();
  const 哈希 = createHash("sha256").update(JSON.stringify([写的列, 允许已结清, [...排除ids].sort(), 行们])).digest("hex").slice(0, 16);
  return `${们.filter((x) => x.状态 === "将标").length}-${哈希}`;
}
const 汇总 = (计: 计划项[]) => {
  const 按 = (s: 状态) => 计.filter((x) => x.状态 === s);
  return {
    将标: 按("将标"), 已标过: 按("已标过"), 已固定: 按("已固定"), 另一种: 按("已有另一种标记"), 已结清: 按("已结清"), 已有结局: 按("已有结局"), 结局不收: 按("结局不收"),
    已删: 按("已删"), 在公海: 按("在公海"), 仅记录用: 按("仅记录用"), 不存在: 按("不存在"),
  };
};
const 报 = (c: ReturnType<typeof 汇总>) => {
  const 可无 = (们: 计划项[], 话: string) => (们.length ? `，${话} ${们.length}` : "");
  说(`名单 ${ids.length} 个（${待判定模式 ? "待判定" : "线下结清"}）：将标 ${c.将标.length}，已标过 ${c.已标过.length}，已固定提成跳过 ${c.已固定.length}，库里找不到 ${c.不存在.length}`
    + 可无(c.另一种, "已有另一种标记跳过") + 可无(c.已结清, "已交付结清跳过") + 可无(c.已有结局, "已有其他结局跳过") + 可无(c.结局不收, "在推或其他结局")
    + 可无(c.已删, "已删跳过") + 可无(c.在公海, "在公海跳过") + 可无(c.仅记录用, "仅记录用跳过"));
  if (c.将标.length) 说(`将标的 ${c.将标.length} 个：${组成(c.将标)}`);
  const 公海数 = c.将标.filter((x) => x.公海).length;
  if (公海数) 说(`将标的里有 ${公海数} 个在公海（线下结清照标）`);
  const 列 = (们: 计划项[], 话: string) => { if (们.length) 说(`${话}：${们.map((x) => x.id).join("、")}`); };
  列(c.另一种, "已有另一种标记（不标）");
  列(c.已结清, "已交付结清（不打待判定）");
  列(c.已有结局, "已有其他结局（丢单 / 流失等，不打待判定）");
  列(c.结局不收, "在推 / 丢单 / 流失等（线下结清不收）");
  列(c.已删, "已删（不标）");
  列(c.在公海, "在公海（不打待判定）");
  列(c.仅记录用, "仅记录用（只当历史记录，不标）");
  列(c.已固定, "已固定提成（不标）");
  列(c.不存在, "库里找不到");
};

const 计划 = 算计划();
const 计 = 汇总(计划);
const 指纹 = 算指纹(计划);
报(计);
for (const x of Object.values(计).flat().filter((x) => x.状态 !== "将标")) 记行({ 操作: "skip", id: x.id, 原因: x.状态, 结局: x.结局, 已固定: x.固定 });
if (计.不存在.length) 停(`名单里有 ${计.不存在.length} 个 id 库里找不到，整批不写`);
if (计.结局不收.length) 停(`线下结清只收已交付结清和异常状态的，名单里有 ${计.结局不收.length} 个不是（${组成(计.结局不收)}），整批不写；丢单、流失、在推的从名单删掉再空跑（在推的要打待判定另用 --mode pending）`);

if (空跑) {
  for (const x of 计.将标) 记行({ 操作: "dry-mark", id: x.id, 列: 写的列, 结局: x.结局, 已固定: x.固定 });
  记行({ 操作: "summary", 将标: 计.将标.length, 指纹 });
  if (计.将标.length !== ids.length) 说(`对账：名单 ${ids.length} 个、能写 ${计.将标.length} 个，差 ${ids.length - 计.将标.length} 个都在上面的跳过里；核过没问题再写`);
  说(`指纹：${指纹}`);
  说(`写的时候参数照旧，另带 --mode ${待判定模式 ? "pending" : "offline"} --fingerprint ${指纹}`);
  说("空跑：什么都没写");
  try { 落盘(); } catch (e) { 停(`日志写不进「${日志文件}」：${(e as Error).message}`); }
  process.exit(0);
}

if (指纹 !== 指纹参) 停(`名单 ${ids.length} 个，能写 ${计.将标.length} 个，对不上空跑时的指纹（空跑 ${指纹参}，现在 ${指纹}）：名单、参数或库里的结局 / 固定变了，重新空跑核过再写；什么都没写`);
if (!计.将标.length) { 说("没有要写的，库没动"); 记行({ 操作: "summary", 标了: 0, 已标总数: 已标总数() }); 落盘(); process.exit(0); }

备份();
const 写前总 = 已标总数();
const 总数前 = 项目总数();
const 时刻 = Date.now();
const 标数 = 计.将标.length;
db.exec("BEGIN IMMEDIATE");
try {
  // 事务里重算一遍（备份到加锁之间库可能变了）
  const 事务计划 = 算计划();
  const 事务计 = 汇总(事务计划);
  if (算指纹(事务计划) !== 指纹) throw new Error(`备份到加锁之间库变了：将标 ${计.将标.length} → ${事务计.将标.length}（个数一样就是换了项目或结局变了）`);
  const 前更新 = new Map<string, unknown>();
  for (const x of 事务计.将标) 前更新.set(x.id, 一("SELECT updatedAt v FROM Project WHERE id = ?", x.id)!.v);
  for (const x of 事务计.将标) {
    const c = db.prepare(`UPDATE Project SET ${写的列} = ? WHERE id = ? AND ${写的列} IS NULL`).run(时刻, x.id) as { changes: number | bigint };
    if (Number(c.changes) !== 1) throw new Error(`标 ${x.id} 不是 1 行`);
    记行({ 操作: "mark", id: x.id, 列: 写的列, 旧: null, 新: 时刻, 结局类: x.类, 写时有底价: 数("SELECT count(*) n FROM EntCommission WHERE projectId = ? AND basePrice IS NOT NULL", x.id) > 0, 依据, 北京时间: 北京(时刻) });
  }
  // 写完核实数
  const 被标 = 数(`SELECT count(*) n FROM Project WHERE ${写的列} = ? AND id IN (${事务计.将标.map(() => "?").join(",") || "NULL"})`, 时刻, ...事务计.将标.map((x) => x.id));
  if (被标 !== 事务计.将标.length) throw new Error(`核实数不对：被标 ${被标}，应为 ${事务计.将标.length}`);
  if (已标总数() !== 写前总 + 事务计.将标.length) throw new Error(`核实数不对：已标总数 ${已标总数()}，应为 ${写前总 + 事务计.将标.length}`);
  if (项目总数() !== 总数前) throw new Error("Project 总行数变了");
  for (const [id, v] of 前更新) if (一("SELECT updatedAt v FROM Project WHERE id = ?", id)!.v !== v) throw new Error(`${id} 的 updatedAt 变了（只该动那一列）`);
  记审计("写入", 写的列, 事务计.将标.length, 依据, `${依据}：给 ${事务计.将标.length} 个项目打「${待判定模式 ? "提成待判定" : "提成已线下结清"}」标记（${组成(事务计.将标)}）`, `${事务计.将标.length} 个项目没有该标记（库里已标总数 ${写前总}）`, `已标 ${事务计.将标.length} 个，库里已标总数 ${写前总} → ${已标总数()}`);
  落盘再提交();
} catch (e) { 回滚并停(e); }
说(`写完：标了 ${标数} 个（${北京(时刻)}），库里已标总数 ${写前总} → ${写前总 + 标数}；撤销用日志 ${日志文件}`);
提交后补([{ 操作: "summary", 标了: 标数, 已标总数: 写前总 + 标数 }]);
