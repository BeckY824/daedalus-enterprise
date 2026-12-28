/**
 * 付费能力随客户全开（E-1143 / E-1144 / E-1150）：正式库「只给 enterprise.cap.* 这 9 键置开」的写入脚本。服务方数据脚本，不属于上线代码。
 * 9 键：guide-agent（首页引导助手）、mobile-bottom-nav（手机底栏）、attach-usage（附件占比）、onboarding-guide（新成员上手引导）、
 *   prebrief（战前速览）、review-card（项目复盘卡）、dedup-trace-card（查重留痕卡）、scene-pack（场景包）、home-paste-direct-write（粘贴聊天自动写跟进）。
 *   --含写前确认：再加第 10 键 home-paste-confirm-first（头几天建议同开，Even 可随时叫停）。
 * 见面提醒单独打开，不在这里。
 * 不碰：feishu-inbound（飞书入站）、personal-export（个人资产导出）、AI 点数（本来就不是能力键）。库里这些键现在是什么就是什么，只在报告里列出。
 * 默认空跑（只读打开库，不写）。写入口径：库里这键已是 true = 跳过（幂等）；没有 / false / 坏值 = 写 true，并把「改前原文」记进 --log（jsonl）。
 * 回滚：--撤回 <批次号> --读日志 <原 jsonl>：只动「当前值仍是 true」的键，改回改前原文（改前没有这一键就删掉）；已不是 true 的跳过并列出。
 * 不看日期：开关值只靠这份脚本 / 设置页；运行中的服务最多 3 秒后读到新值（进程内缓存兜底），不用重启。
 * 用法（服务器没有 tsx，先 esbuild 打成 cjs 再 scp，同 ent-e218-two-status-write.ts 头注）：
 *   空跑：node paid-switches.cjs <crm.db> [--含写前确认]
 *   写入：CONFIRM=yes node paid-switches.cjs <crm.db> --写入 --备份 <备份.db> --log <批次.jsonl> [--含写前确认]
 *   撤回：CONFIRM=yes node paid-switches.cjs <crm.db> --撤回 <批次号> --读日志 <原批次.jsonl> --备份 <备份.db> --log <撤回.jsonl>
 *   --log / --备份 指向已存在的文件一律退出码 2（不追加、不覆盖）。参数不认识 / 缺必填退出码 2，库都不打开。出问题整批回滚、退出码 1。
 * 日志只有键名和开关原文，不含客户名。
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

const 脚本 = "ent-paid-switches.ts";
const 前缀 = "enterprise.cap.";
const 执行人 = "Becky（服务方）";
const 九键 = [
  "guide-agent", "mobile-bottom-nav", "attach-usage", "onboarding-guide", "prebrief", "review-card", "dedup-trace-card", "scene-pack", "home-paste-direct-write",
] as const;
const 确认键 = "home-paste-confirm-first";
const 不碰 = ["feishu-inbound", "personal-export"] as const;
const 批次式 = /^paid-\d{14}-[0-9a-f]{6}$/;

const argv = process.argv.slice(2);
const 带值 = ["--备份", "--log", "--撤回", "--读日志"];
const 无值 = ["--写入", "--含写前确认"];
const 用法错 = (m: string): never => { console.error(`${m}，不跑（什么都没写）`); process.exit(2); };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) {
    if (带值.includes(a)) { if (argv[i + 1] === undefined || argv[i + 1].startsWith("--")) 用法错(`${a} 后面要跟值`); i++; }
    else if (!无值.includes(a)) 用法错(`不认识的参数 ${a}`);
  }
}
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 库 = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && 带值.includes(argv[i - 1])));
const 写 = argv.includes("--写入");
const 撤参 = 取("--撤回");
const 读日志 = 取("--读日志");
const 备份文件 = 取("--备份");
const 日志文件 = 取("--log");
const 含确认 = argv.includes("--含写前确认");
if (!库) 用法错("缺库路径");
if (写 && 撤参 != null) 用法错("--写入 和 --撤回 不能同时用");
const 动手 = 写 || 撤参 != null;
if (撤参 != null) {
  if (!批次式.test(撤参)) 用法错(`--撤回 要填本脚本写入的批次号（paid-<14 位时间>-<6 位>），「${撤参}」不是`);
  if (!读日志) 用法错("撤回要带 --读日志 <原批次的 jsonl>");
}
if (动手) {
  if (!备份文件 || !日志文件) 用法错("写库要带 --备份 <备份.db> 和 --log <日志.jsonl>");
  if (process.env.CONFIRM !== "yes") 用法错("写库要带 CONFIRM=yes");
  if (existsSync(备份文件!)) 用法错(`--备份 指向的文件已存在：${备份文件}`);
  if (existsSync(日志文件!)) 用法错(`--log 指向的文件已存在：${日志文件}（不追加，换个名字）`);
}

const 打开 = DatabaseSync as unknown as new (路径: string, 选项?: { readOnly: boolean }) => DatabaseSync;
const db = 动手 ? new 打开(库!) : new 打开(库!, { readOnly: true });
db.exec("PRAGMA busy_timeout = 15000");
type 行 = Record<string, unknown>;
const 全 = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as 行[];
const 停 = (m: string): never => { console.log(`停：${m}`); db.close(); process.exit(1); };
const 北京 = (ms: number) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");

for (const [表, 列们] of Object.entries({ Setting: ["key", "value", "updatedAt"], AuditLog: ["id", "at", "userId", "userName", "action", "entity", "entityId", "summary", "detail"] })) {
  const 有 = new Set(全(`PRAGMA table_info("${表}")`).map((r) => String(r.name)));
  const 缺 = 列们.filter((c) => !有.has(c));
  if (缺.length) 停(`库里缺脚本要用的列：${缺.map((c) => `${表}.${c}`).join("、")}，什么都没写`);
}

const 目标 = [...九键, ...(含确认 ? [确认键] : [])] as string[];
const 读 = (键: string): string | null => {
  const r = db.prepare("SELECT value FROM Setting WHERE key = ?").get(前缀 + 键) as { value?: string } | undefined;
  return r ? String(r.value) : null;
};
const 是真 = (raw: string | null) => { try { return JSON.parse(raw ?? "") === true; } catch { return false; } };
const 写日志 = (o: Record<string, unknown>) => { if (日志文件) appendFileSync(日志文件, JSON.stringify(o) + "\n"); };
const 新id = (T: number) => "c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24);
const 备份 = () => { mkdirSync(dirname(备份文件!), { recursive: true }); db.exec(`VACUUM INTO '${备份文件!.replace(/'/g, "''")}'`); };
const 审计 = (T: number, 摘要: string, 详情: Record<string, unknown>) =>
  db.prepare("INSERT INTO AuditLog (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?, ?, 'system', ?, 'update', 'Setting', NULL, ?, ?)")
    .run(新id(T), T, 执行人, 摘要, JSON.stringify({ 脚本, 执行: 执行人, ...详情 }));

function 报不碰() {
  for (const k of 不碰) console.log(`不碰\t${k}\t库里现值：${读(k) ?? "（没有）"}`);
}

if (撤参 == null) {
  const 计划 = 目标.map((k) => ({ k, 前: 读(k) })).map((x) => ({ ...x, 动作: 是真(x.前) ? "已开，跳过" : "写 true" }));
  console.log(`${写 ? "写入" : "空跑"}：${库}`);
  for (const p of 计划) console.log(`${p.动作 === "写 true" ? "写" : "跳"}\t${p.k}\t现值：${p.前 ?? "（没有）"}`);
  报不碰();
  const 要写 = 计划.filter((p) => p.动作 === "写 true");
  console.log(`合计：要写 ${要写.length} 键、已开跳过 ${计划.length - 要写.length} 键`);
  if (写) {
    const T = Date.now();
    const 批次 = `paid-${北京(T).replace(/[- :]/g, "")}-${randomBytes(3).toString("hex")}`;
    备份();
    mkdirSync(dirname(日志文件!), { recursive: true });
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const p of 要写) {
        db.prepare("INSERT INTO Setting (key, value, updatedAt) VALUES (?, 'true', ?) ON CONFLICT(key) DO UPDATE SET value = 'true', updatedAt = excluded.updatedAt").run(前缀 + p.k, T);
        写日志({ 类: "写入", 批次, 键: p.k, 改前: p.前, 改后: "true" });
      }
      if (要写.length) 审计(T, `[批次 ${批次} · 执行：${执行人}] 付费能力随客户全开：写 true ${要写.length} 键（${要写.map((p) => p.k).join("、")}）`, { 批次, 类: "写入", 键: 要写.map((p) => p.k), 备份: 备份文件, 逐键日志: 日志文件 });
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      停(`写入失败已整批回滚：${e instanceof Error ? e.message : e}`);
    }
    console.log(`批次号：${批次}（撤回要用）`);
    for (const p of 要写) if (!是真(读(p.k))) 停(`回读 ${p.k} 不是 true`);
    console.log("回读：全部为 true");
  } else {
    console.log("（空跑，没写）");
  }
} else {
  if (!existsSync(读日志!)) 用法错(`--读日志 文件不存在：${读日志}`);
  const 原 = readFileSync(读日志!, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as { 类: string; 批次: string; 键: string; 改前: string | null });
  const 本批 = 原.filter((r) => r.类 === "写入" && r.批次 === 撤参);
  if (!本批.length) 用法错(`日志里没有批次 ${撤参} 的写入行`);
  const T = Date.now();
  const 已撤 = db.prepare("SELECT 1 AS x FROM AuditLog WHERE summary LIKE ? LIMIT 1").get(`%撤回批次 ${撤参}%`) as { x?: number } | undefined;
  if (已撤) 停(`批次 ${撤参} 已经撤回过`);
  备份();
  mkdirSync(dirname(日志文件!), { recursive: true });
  const 撤: string[] = [];
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const r of 本批) {
      if (!是真(读(r.键))) { console.log(`跳过\t${r.键}\t现值已不是 true：${读(r.键) ?? "（没有）"}`); 写日志({ 类: "跳过", 键: r.键 }); continue; }
      if (r.改前 === null) db.prepare("DELETE FROM Setting WHERE key = ?").run(前缀 + r.键);
      else db.prepare("UPDATE Setting SET value = ?, updatedAt = ? WHERE key = ?").run(r.改前, T, 前缀 + r.键);
      撤.push(r.键);
      写日志({ 类: "撤回", 撤的批次: 撤参, 键: r.键, 改回: r.改前 });
      console.log(`撤\t${r.键}\t改回：${r.改前 ?? "（删键）"}`);
    }
    审计(T, `[撤回批次 ${撤参} · 执行：${执行人}] 付费能力开关回滚：${撤.length} 键`, { 类: "撤回", 撤的批次: 撤参, 键: 撤, 备份: 备份文件, 逐键日志: 日志文件 });
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    停(`撤回失败已整批回滚：${e instanceof Error ? e.message : e}`);
  }
  报不碰();
  console.log(`撤回完成：${撤.length} 键`);
}
db.close();
