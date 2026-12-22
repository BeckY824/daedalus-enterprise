/**
 * E-564 第 1 条（做法 A）存量打标：把名单里的项目标成「提成已线下结清」（Project.commissionOfflineSettledAt，迁移 196）或「提成待判定」，
 * 标了的项目 固定实际提成（src/lib/project/commission-db.ts）不再生成提成记录。一次性数据脚本，只依赖 node:sqlite（Node ≥ 22.13）。
 *
 * 用法：
 *   npx tsx scripts/ent-commission-offline-mark.ts <crm.db> --ids <项目id名单> --dry-run [--mode pending [--allow-settled]] [--basis <依据>] [--log <文件>]
 *   CONFIRM=yes npx tsx scripts/ent-commission-offline-mark.ts <crm.db> --ids <项目id名单> --write --approver <批准人> [--expect <个数>] [--mode pending [--allow-settled]] [--basis <依据>] [--log <文件>] [--backup-dir <目录>]
 *   CONFIRM=yes npx tsx scripts/ent-commission-offline-mark.ts <crm.db> --undo <写入时的日志文件> --approver <批准人> [--log <文件>] [--backup-dir <目录>]
 * --mode：offline（默认）写「提成已线下结清」（commissionOfflineSettledAt）；pending 写「待判定」（commissionOfflinePendingAt，E-566：还在推进的老订单，
 *   不阻断、不算默认提成，结清时提醒销售管理选线下 / 系统算）。两个标记互斥：offline 模式遇到已待判定的、pending 模式遇到已线下结清的都跳过并报出来；
 *   --undo 不用带 --mode，按日志里每行写下的那一列清。
 * --allow-settled：只配 --mode pending。默认待判定只写还在推的；带上它，名单里已交付结清的也写（其他结局照旧跳过），这时 --basis 必填。
 *   已结清的打上待判定后系统不会自动发提醒（提醒只在推到交付结清那一刻发），要另外把名单给销售管理。
 * --basis：操作日志里的依据，写成「E-566 第 1 条、E-568 第 1 条」这样；不传时线下结清 = E-566 / E-568 第 1 条，待判定（在推）= E-566 第 1 条。
 * --expect：要写的个数。不传 = 名单个数（去重后）必须等于能写的个数；有要跳过的就停，核过差额再带上空跑报的个数。
 * 名单：每行一个项目 id，空行和 # 开头的行忽略，重复的 id 只算一次。
 * 服务器上没有 tsx：本机先 npx esbuild scripts/ent-commission-offline-mark.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/mark.cjs，scp 过去用 node 跑。
 *
 * 只设一列：UPDATE Project SET commissionOfflineSettledAt（updatedAt、谁标的那列、别的表一概不碰）。
 * 另在同一个事务里往 AuditLog 写一条能落到具体人的操作日志（E-577：写入成功一条、撤销成功一条；userName「Becky（服务方）」，detail 带 执行人 / 批准人 / 依据指令 / 改前 / 改后 / 备份）；空跑不写。
 *   - 只处理名单里的项目；名单里有库里找不到的 id 整批不写（退出码 1）
 *   - 已删的、来源是「仅记录用」的（只当历史记录看，不管停在哪个阶段）：两种模式都跳过，各自计数；待判定模式另跳过在公海的（线下结清模式照标，只报数）
 *   - 已经标过的：跳过，不改时刻（也不记进撤销名单）；已经固定了实际提成的：跳过并报出来（要改金额走「更正」，不标）
 *   - 写：先 VACUUM INTO 备份（默认放在库文件同目录），再一个 BEGIN IMMEDIATE 事务里逐行写、逐行记日志（JSON Lines，每行一个项目），
 *     写完核实数（被标行数 = 将标数；库里已标总数 = 写前 + 将标；Project 总行数、updatedAt 没变），任一不过整批回滚、退出码 1
 *   - 撤销（--undo <日志>）：只清日志里「mark」的那些行，且现在的值还是当时写下的才清（被人撤销过又重标的不动、报出来）；同样先备份、一个事务、核实数
 * 不认识的参数、缺值、多出来的路径一律退出码 2，库都不打开。
 * 日志和提示只写项目 id、时刻、数目，不写客户名、项目名、号码。
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as 前缀件 from "./ent-batch-audit-prefix";
import { 仅记录用来源 } from "../src/lib/project/system-created";

const argv = process.argv.slice(2);
const 带值参数 = ["--ids", "--undo", "--log", "--backup-dir", "--mode", "--approver", "--basis", "--expect"];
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
const 预计参 = 取("--expect");
if (允许已结清 && !待判定模式) { console.error("--allow-settled 只配 --mode pending 用"); process.exit(2); }
if (依据参 != null && !/^E-\d{3,}(?: 第 \d+ 条)?(?:、E-\d{3,}(?: 第 \d+ 条)?)*$/.test(依据参)) { console.error("--basis 要写成「E-566 第 1 条、E-568 第 1 条」这样"); process.exit(2); }
if (允许已结清 && !依据参) { console.error("--allow-settled 要带 --basis <依据>（给已结清的打待判定是另一次批准，不能沿用默认依据）"); process.exit(2); }
if (预计参 != null && (!/^\d+$/.test(预计参) || !要写)) { console.error("--expect 要是非负整数，且只配 --write 用"); process.exit(2); }
type 列名 = "commissionOfflineSettledAt" | "commissionOfflinePendingAt";
const 写的列: 列名 = 待判定模式 ? "commissionOfflinePendingAt" : "commissionOfflineSettledAt";
const 模式数 = [空跑, 要写, 撤日志 != null].filter(Boolean).length;
if (!库路径 || 模式数 !== 1) {
  console.error("用法：<crm.db> (--ids <名单> --dry-run | --ids <名单> --write | --undo <日志>)（写和撤销要带 CONFIRM=yes）[--mode offline|pending] [--allow-settled] [--basis <依据>] [--expect <要写的个数>] [--approver <批准人姓名>] [--log <文件>] [--backup-dir <目录>]");
  process.exit(2);
}
if ((要写 || 撤日志 != null) && !批准人参) { console.error("写库 / 撤销要带 --approver <批准人姓名>（审计里写谁批准的；名字不进仓库，运行时传入）"); process.exit(2); }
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
/** 逐行日志：一行一个 JSON（项目 id、操作、旧、新），事务结束（提交或回滚）后一次落盘 */
const 记行 = (o: Record<string, unknown>) => 缓冲.push(JSON.stringify({ 批次, ...o }));
function 落盘() {
  if (!缓冲.length) return;
  mkdirSync(dirname(日志文件), { recursive: true });
  appendFileSync(日志文件, 缓冲.join("\n") + "\n");
  缓冲.length = 0;
}
const 停 = (m: string): never => { 说(`停：${m}`); 记行({ 操作: "stop", 原因: m }); 落盘(); process.exit(1); };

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
const 批准人 = `${批准人参 ?? "（空跑未指定）"}（客户方系统管理员）`;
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
  const 日志们 = 文.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l) as { 批次: string; 操作: string; id: string; 新: number; 列?: 列名; 依据?: string });
  const 标过 = 日志们.filter((x) => x.操作 === "mark");
  if (!标过.length) 停("日志里没有 mark 行，没什么可撤");
  if (new Set(标过.map((x) => x.id)).size !== 标过.length) 停("日志里同一个项目有多条 mark，日志不对");
  const 日志批次 = new Set(标过.map((x) => x.批次));
  if (日志批次.size !== 1) 停("日志里有多个批次，一次只撤一个批次，请只留一个批次的日志");
  // 撤过的日志再撤：现在的值都不是当时写下的，下面逐行都会跳过
  备份();
  // 每行按自己写下的那一列清（旧日志没有「列」= 线下结清那一列）
  const 列of = (x: { 列?: 列名 }): 列名 => (x.列 === "commissionOfflinePendingAt" ? "commissionOfflinePendingAt" : "commissionOfflineSettledAt");
  const 用到的列 = [...new Set(标过.map(列of))];
  const 写前总: Record<string, number> = Object.fromEntries(用到的列.map((c) => [c, 已标总数(c)]));
  const 清数: Record<string, number> = Object.fromEntries(用到的列.map((c) => [c, 0]));
  const 总数前 = 项目总数();
  db.exec("BEGIN IMMEDIATE");
  try {
    let 清 = 0;
    const 跳: string[] = [];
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
    }
    for (const c of 用到的列) if (已标总数(c) !== 写前总[c] - 清数[c]) throw new Error(`核实数不对：撤后「${c}」已标总数 ${已标总数(c)}，应为 ${写前总[c] - 清数[c]}`);
    if (项目总数() !== 总数前) throw new Error("Project 总行数变了");
    // 旧日志没记依据，就只说撤哪一批
    const 当初 = 标过[0].依据 ? `当初写入依据 ${标过[0].依据}` : "当初写入的日志没记依据";
    if (清 > 0) 记审计("撤销", 用到的列[0], 清, 依据参 ?? 标过[0].依据 ?? "写入时没记", `${依据参 ? `${依据参}：` : ""}撤回批次 ${标过[0].批次} 写的标记（${当初}）`, `${清} 个项目带着标记（写入时的日志里 ${标过.length} 个）`, `已清掉 ${清} 个，跳过 ${跳.length} 个；库里该标记总数 ${写前总[用到的列[0]]} → ${已标总数(用到的列[0])}`);
    db.exec("COMMIT");
    说(`撤销完成：清掉 ${清} 个，跳过 ${跳.length} 个${跳.length ? `（${跳.join("、")}）` : ""}`);
    记行({ 操作: "summary", 清, 跳过: 跳.length });
    落盘();
    process.exit(0);
  } catch (e) {
    db.exec("ROLLBACK");
    停(`整批回滚：${(e as Error).message}`);
  }
}

/* ---------- 打标（空跑 / 写） ---------- */
const 名单文 = (() => { try { return readFileSync(名单文件!, "utf8"); } catch (e) { return 停(`读不了名单「${名单文件}」：${(e as Error).message}`); } })();
const 全部id = 名单文.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const ids = [...new Set(全部id)];
if (!ids.length) 停("名单是空的");
if (ids.length !== 全部id.length) 说(`名单里有 ${全部id.length - ids.length} 个重复 id，只算一次`);

type 状态 = "将标" | "已标过" | "已固定" | "已有另一种标记" | "已结清" | "已有结局" | "已删" | "在公海" | "仅记录用" | "不存在";
type 计划项 = { id: string; 状态: 状态; 类: 类别; 公海: boolean };
function 算计划(): 计划项[] {
  const 另一列: 列名 = 待判定模式 ? "commissionOfflineSettledAt" : "commissionOfflinePendingAt";
  return ids.map((id): 计划项 => {
    const p = 一(`SELECT result r, deletedAt d, pooledAt g, source s, ${写的列} v, ${另一列} o FROM Project WHERE id = ?`, id);
    const 类 = 归类(p?.r);
    const 判 = (): 状态 => {
      if (!p) return "不存在";
      if (p.d != null) return "已删";
      // 只看来源：这些项目推到订单后 是仅记录用() 就不认了（它还要求停在潜客培育），这里照样要跳过
      if (p.s === 仅记录用来源) return "仅记录用";
      if (p.v != null) return "已标过";
      if (p.o != null) return "已有另一种标记";
      if (数("SELECT count(*) n FROM EntCommission WHERE projectId = ? AND fixedAt IS NOT NULL", id) > 0) return "已固定";
      if (待判定模式) {
        if (p.g != null) return "在公海";
        if (类 === "已交付结清") return 允许已结清 ? "将标" : "已结清";
        if (类 !== "在推") return "已有结局";
      }
      return "将标";
    };
    return { id, 状态: 判(), 类, 公海: p?.g != null };
  });
}
const 汇总 = (计: 计划项[]) => {
  const 按 = (s: 状态) => 计.filter((x) => x.状态 === s);
  return {
    将标: 按("将标"), 已标过: 按("已标过"), 已固定: 按("已固定"), 另一种: 按("已有另一种标记"), 已结清: 按("已结清"), 已有结局: 按("已有结局"),
    已删: 按("已删"), 在公海: 按("在公海"), 仅记录用: 按("仅记录用"), 不存在: 按("不存在"),
  };
};
const 报 = (c: ReturnType<typeof 汇总>) => {
  const 可无 = (们: 计划项[], 话: string) => (们.length ? `，${话} ${们.length}` : "");
  说(`名单 ${ids.length} 个（${待判定模式 ? "待判定" : "线下结清"}）：将标 ${c.将标.length}，已标过 ${c.已标过.length}，已固定提成跳过 ${c.已固定.length}，库里找不到 ${c.不存在.length}`
    + 可无(c.另一种, "已有另一种标记跳过") + 可无(c.已结清, "已交付结清跳过") + 可无(c.已有结局, "已有其他结局跳过")
    + 可无(c.已删, "已删跳过") + 可无(c.在公海, "在公海跳过") + 可无(c.仅记录用, "仅记录用跳过"));
  if (c.将标.length) 说(`将标的 ${c.将标.length} 个：${组成(c.将标)}`);
  const 公海数 = c.将标.filter((x) => x.公海).length;
  if (公海数) 说(`将标的里有 ${公海数} 个在公海（线下结清照标）`);
  const 列 = (们: 计划项[], 话: string) => { if (们.length) 说(`${话}：${们.map((x) => x.id).join("、")}`); };
  列(c.另一种, "已有另一种标记（不标）");
  列(c.已结清, "已交付结清（不打待判定）");
  列(c.已有结局, "已有其他结局（丢单 / 流失等，不打待判定）");
  列(c.已删, "已删（不标）");
  列(c.在公海, "在公海（不打待判定）");
  列(c.仅记录用, "仅记录用（只当历史记录，不标）");
  列(c.已固定, "已固定提成（不标）");
  列(c.不存在, "库里找不到");
};

const 计 = 汇总(算计划());
报(计);
for (const x of Object.values(计).flat().filter((x) => x.状态 !== "将标")) 记行({ 操作: "skip", id: x.id, 原因: x.状态 });
if (计.不存在.length) 停(`名单里有 ${计.不存在.length} 个 id 库里找不到，整批不写`);

if (空跑) {
  for (const x of 计.将标) 记行({ 操作: "dry-mark", id: x.id, 列: 写的列 });
  记行({ 操作: "summary", 将标: 计.将标.length });
  if (计.将标.length !== ids.length) 说(`对账：名单 ${ids.length} 个、能写 ${计.将标.length} 个，差 ${ids.length - 计.将标.length} 个都在上面的跳过里；核过没问题，写的时候带 --expect ${计.将标.length}`);
  说("空跑：什么都没写");
  落盘();
  process.exit(0);
}

const 预计 = 预计参 != null ? Number(预计参) : ids.length;
if (计.将标.length !== 预计) 停(`名单 ${ids.length} 个，能写 ${计.将标.length} 个，对不上（${预计参 != null ? `--expect 是 ${预计}` : "没带 --expect 时要求全部能写"}），什么都没写`);
if (!计.将标.length) { 说("没有要写的，库没动"); 记行({ 操作: "summary", 标了: 0, 已标总数: 已标总数() }); 落盘(); process.exit(0); }

备份();
const 写前总 = 已标总数();
const 总数前 = 项目总数();
const 时刻 = Date.now();
db.exec("BEGIN IMMEDIATE");
try {
  // 事务里重算一遍（备份到加锁之间库可能变了）
  const 事务计 = 汇总(算计划());
  const 认 = (们: 计划项[]) => 们.map((x) => `${x.id}:${x.类}`).join(",");
  if (认(事务计.将标) !== 认(计.将标)) throw new Error(`备份到加锁之间库变了：将标 ${计.将标.length} → ${事务计.将标.length}（个数一样就是换了项目或结局变了）`);
  const 前更新 = new Map<string, unknown>();
  for (const x of 事务计.将标) 前更新.set(x.id, 一("SELECT updatedAt v FROM Project WHERE id = ?", x.id)!.v);
  for (const x of 事务计.将标) {
    const c = db.prepare(`UPDATE Project SET ${写的列} = ? WHERE id = ? AND ${写的列} IS NULL`).run(时刻, x.id) as { changes: number | bigint };
    if (Number(c.changes) !== 1) throw new Error(`标 ${x.id} 不是 1 行`);
    记行({ 操作: "mark", id: x.id, 列: 写的列, 旧: null, 新: 时刻, 结局类: x.类, 依据, 北京时间: 北京(时刻) });
  }
  // 写完核实数
  const 被标 = 数(`SELECT count(*) n FROM Project WHERE ${写的列} = ? AND id IN (${事务计.将标.map(() => "?").join(",") || "NULL"})`, 时刻, ...事务计.将标.map((x) => x.id));
  if (被标 !== 事务计.将标.length) throw new Error(`核实数不对：被标 ${被标}，应为 ${事务计.将标.length}`);
  if (已标总数() !== 写前总 + 事务计.将标.length) throw new Error(`核实数不对：已标总数 ${已标总数()}，应为 ${写前总 + 事务计.将标.length}`);
  if (项目总数() !== 总数前) throw new Error("Project 总行数变了");
  for (const [id, v] of 前更新) if (一("SELECT updatedAt v FROM Project WHERE id = ?", id)!.v !== v) throw new Error(`${id} 的 updatedAt 变了（只该动那一列）`);
  记审计("写入", 写的列, 事务计.将标.length, 依据, `${依据}：给 ${事务计.将标.length} 个项目打「${待判定模式 ? "提成待判定" : "提成已线下结清"}」标记（${组成(事务计.将标)}）`, `${事务计.将标.length} 个项目没有该标记（库里已标总数 ${写前总}）`, `已标 ${事务计.将标.length} 个，库里已标总数 ${写前总} → ${已标总数()}`);
  db.exec("COMMIT");
  说(`写完：标了 ${事务计.将标.length} 个（${北京(时刻)}），库里已标总数 ${写前总} → ${已标总数()}；撤销用日志 ${日志文件}`);
  记行({ 操作: "summary", 标了: 事务计.将标.length, 已标总数: 已标总数() });
  落盘();
} catch (e) {
  db.exec("ROLLBACK");
  停(`整批回滚：${(e as Error).message}`);
}
