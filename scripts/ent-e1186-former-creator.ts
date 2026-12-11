/**
 * E-1186（Even E-1184 第 1、2 条）：给原表标「离职」的创建人建停用账号，再按原表「创建人」列回挂 CustomerCreator。一次性数据脚本。
 *
 * 范围（未删客户、CustomerCreator 没有记录，且满足其一）：
 *   甲 名下未删项目的创建人都是 'system' 或没有项目（E-1163 复核「补后仍空」口径，c2 为 21,016）；
 *   乙 名下未删项目里「最早建的真人创建人」是共用管理员账号（邮箱 admin；E-1182 复核「68 条」口径，c2 为 68）。
 *   真人 = 邮箱不以 placeholder.local 结尾（含已停用）。
 * 创建人姓名：客户的外部对照（EntExternalRef entity=customer，一位客户可有几条）原始记录的「创建人」列，
 *   去掉末尾「(离职)」/「（离职）」、去空白、NFKC 后当姓名；全空 → 留空；几条给出不止一个姓名 → 冲突，不写（列在汇总里）。
 *   同名当同一人（原表没有工号，分不出同名不同人；原表只有姓名）。写法不同（括号别名、全半角）按去标注后的全文各算一人，不合并。
 * 冲突裁决（E-1194，Even 点名）：--裁决 <客户编号>=<姓名>[,<客户编号>=<姓名>…] 显式列出的客户，若上面算出冲突且裁决姓名正是冲突姓名之一，按裁决姓名回挂；
 *   不在列表里的冲突照旧不写；裁决姓名不在冲突姓名里 → 停（不猜）。姓名不写进脚本，由命令行传入。
 * 账号：同名账号只有 former-…@placeholder.local 的 → 复用；没有 → 新建；有同名「真人」账号（在职 / 停用）或几个同名 → 不写、列出（预期 0）。
 *   新建 = User 一行：id = former + 22 位 hex、邮箱 former-<姓名 sha1 前 12 位>@placeholder.local（同 11-03 沟通归回脚本的写法）、
 *   active = 0（停用 = 不能登录）、password = '!former'（核对密码串对不上任何输入）、title = 离职人员；不建 EntMember（无业务角色、不在组织里）。
 *   「不进成员列表」靠的是什么，见交回说明：现行 SettingsBody 只排除 no-owner@placeholder.local 一个邮箱，former-* 目前会在成员表里显示为已停用。
 * 回挂：INSERT CustomerCreator (customerId, userId, at = 客户建档时间) 带 NOT EXISTS：只补空、不覆盖；每家一条带批次前缀的 AuditLog；不动 Customer 行。
 *
 * 默认空跑（--dry-run，只读）。写：CONFIRM=yes + --write + --expect-accounts <新建账号数> + --expect-attach <回挂条数> + --backup-dir <目录> + --回滚目录 <目录>。
 *   写之前：VACUUM INTO 一份写前备份；每批写前先落回滚文件（accounts.jsonl、bNNNN.jsonl，fsync）；先一个事务建账号，再每 --批大小（默认 2000）条一个事务回挂。
 * 撤销：--undo <批次号> --回滚目录 <目录> [--只看]：逐条比对「现值 = 写后值」才还原（删 CustomerCreator），再删本批新建且已无引用的账号；写后被改的跳过单列。
 * 输出只写计数（--名单 / --明细 才写含姓名的文件，不进交回）。
 * 用法（代码副本根目录）：
 *   npx tsx scripts/ent-e1186-former-creator.ts <crm.db> --basis E-1184 --操作人 <userId> [--dry-run] [--名单 <csv>] [--明细 <csv>]
 *   CONFIRM=yes npx tsx scripts/ent-e1186-former-creator.ts <crm.db> --write --expect-accounts N --expect-attach M --backup-dir <目录> --回滚目录 <目录> --basis E-1184 --操作人 <userId>
 *   CONFIRM=yes npx tsx scripts/ent-e1186-former-creator.ts <crm.db> --undo <批次号> --回滚目录 <目录> --basis E-1184 --操作人 <userId> [--只看]
 * 服务器上（没有 tsx）：npx esbuild scripts/ent-e1186-former-creator.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/e1186.cjs
 * 测试时钟：E1186_NOW=<毫秒>。
 */
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import * as 前缀件 from "./ent-batch-audit-prefix";

const 脚本 = "ent-e1186-former-creator.ts";
const 件名 = "E-1186 离职创建人停用账号回挂";
const 开关 = ["--dry-run", "--write", "--只看"];
const 带值 = ["--basis", "--操作人", "--expect-accounts", "--expect-attach", "--backup-dir", "--回滚目录", "--批大小", "--undo", "--名单", "--明细", "--裁决"];
前缀件.核参数(process.argv.slice(2), 开关, 带值);
const argv = process.argv.slice(2);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 库路径 = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && 带值.includes(argv[i - 1])));
const 写 = argv.includes("--write");
const 撤销批 = 取("--undo");
const 只看 = argv.includes("--只看");
const 回滚目录 = 取("--回滚目录");
const 备份目录 = 取("--backup-dir");
const 批大小 = Number(取("--批大小") ?? "2000");
const 现在 = process.env.E1186_NOW ? Number(process.env.E1186_NOW) : Date.now();
const 北京 = (ms: number) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");

if (!库路径) { console.error("用法：<crm.db> [--write …|--undo <批次号> …] --basis <E-编号> --操作人 <userId>"); process.exit(2); }
if (写 && 撤销批) { console.error("--write 和 --undo 不能一起"); process.exit(2); }
if (写 && argv.includes("--dry-run")) { console.error("--write 和 --dry-run 不能一起"); process.exit(2); }
if (!Number.isInteger(批大小) || 批大小 < 1) { console.error("--批大小 要写成正整数"); process.exit(2); }
if ((写 || (撤销批 && !只看)) && process.env.CONFIRM !== "yes") { console.error("写库 / 撤销要带 CONFIRM=yes（只写副本 / 测试库；正式库写入另走流程：先报 Even 再写）"); process.exit(2); }
if ((写 || 撤销批) && !回滚目录) { console.error("--write / --undo 要带 --回滚目录 <目录>"); process.exit(2); }
if (写 && !备份目录) { console.error("--write 要带 --backup-dir <目录>（写前 VACUUM INTO 一份备份）"); process.exit(2); }
for (const k of ["--expect-accounts", "--expect-attach"]) {
  const v = 取(k);
  if (v != null && !/^\d+$/.test(v)) { console.error(`${k} 要写成条数（空跑汇总里照抄）`); process.exit(2); }
  if (写 && v == null) { console.error(`写库要带 ${k} <条数>（先空跑，照抄汇总）`); process.exit(2); }
}
if (撤销批 && !/^e1186-[0-9a-z-]+$/.test(撤销批)) { console.error("--undo 要写批次号（写入时打印的 e1186-…）"); process.exit(2); }
const 裁决 = new Map<number, string>();
for (const 项 of (取("--裁决") ?? "").split(",").filter(Boolean)) {
  const m = /^(\d+)=(.+)$/.exec(项);
  if (!m) { console.error("--裁决 要写成 <客户编号>=<姓名>，多个用逗号隔开"); process.exit(2); }
  裁决.set(Number(m[1]), m[2].replace(/\s+/g, "").normalize("NFKC"));
}
const 依据号 = 前缀件.取依据(argv);
const 操作人id = 前缀件.取操作人(argv);

const 打开 = DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync;
const db = new 打开(库路径, { readOnly: !(写 || (撤销批 && !只看)) });
db.exec("PRAGMA busy_timeout = 15000");
type 行 = Record<string, unknown>;
const 一 = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as 行 | undefined;
const 全 = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as 行[];
const 停 = (m: string): never => { console.log(`停：${m}`); process.exit(1); };
const 说 = (s: string) => console.log(s);
const OP = 一('SELECT id, name FROM "User" WHERE id = ?', 操作人id) as { id: string; name: string } | undefined;
if (!OP) 停(`找不到操作人「${操作人id}」（--操作人 要填账号的 userId）`);
const 批次 = 撤销批 ?? `e1186-${北京(现在).replace(/[-: ]/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;
const 写日志 = () => db.prepare('INSERT INTO "AuditLog" (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
let 日志序 = 0;
const 日志id = () => `c${现在.toString(36)}${(日志序++).toString(36).padStart(6, "0")}${randomBytes(8).toString("hex")}`;
const csv格 = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/* ---------- 姓名 ---------- */
export const 清姓名 = (v: unknown): string =>
  String(v ?? "").replace(/[（(]\s*离职\s*[）)]\s*$/, "").replace(/\s+/g, "").normalize("NFKC");
const 占位邮箱 = (姓名: string) => `former-${createHash("sha1").update(姓名).digest("hex").slice(0, 12)}@placeholder.local`;

/* ---------- 撤销 ---------- */
if (撤销批) {
  const 目录 = path.join(回滚目录 ?? "", 撤销批);
  if (!回滚目录 || !existsSync(目录)) 停(`找不到回滚文件目录 ${目录}`);
  const 文件们 = readdirSync(目录).filter((f) => /^b\d+\.jsonl$/.test(f)).sort().reverse();
  说(`# ${件名} · 撤销 ${撤销批}${只看 ? "（只比对，不写）" : ""} · 北京 ${北京(现在)}`);
  let 还原 = 0, 跳过 = 0, 总 = 0;
  const 查 = db.prepare('SELECT "userId" v FROM "CustomerCreator" WHERE "customerId" = ?');
  const 删 = db.prepare('DELETE FROM "CustomerCreator" WHERE "customerId" = ? AND "userId" = ?');
  for (const f of 文件们) {
    const 行们 = readFileSync(path.join(目录, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { 客户: string; 新: string });
    if (!只看) db.exec("BEGIN IMMEDIATE");
    try {
      let 本还原 = 0, 本跳 = 0;
      for (const x of 行们) {
        总++;
        const 现 = (查.get(x.客户) as { v: string } | undefined)?.v;
        if (现 !== x.新) { 本跳++; continue; }
        if (!只看) {
          const r = 删.run(x.客户, x.新) as { changes: number | bigint };
          if (Number(r.changes) !== 1) throw new Error(`客户 ${x.客户} 还原不了`);
          写日志().run(日志id(), 现在, OP!.id, OP!.name, "delete", "Customer", x.客户,
            前缀件.加前缀(撤销批, 依据号, `[${件名}] 撤销：删掉回挂的创建人`),
            JSON.stringify(前缀件.加键({ 脚本, 批次: 撤销批, 操作: "undo", 旧: { userId: x.新 }, 新: null }, 撤销批, 依据号, { CustomerCreator: x.客户 })));
        }
        本还原++;
      }
      if (!只看) db.exec("COMMIT");
      还原 += 本还原; 跳过 += 本跳;
      说(`${f}\t${只看 ? "可还原" : "已还原"} ${本还原}\t写后被改、跳过 ${本跳}`);
    } catch (e) {
      if (!只看) { try { db.exec("ROLLBACK"); } catch { /* 已回滚 */ } }
      停(`${f} 出错，该批已回滚：${(e as Error).message}`);
    }
  }
  // 账号：只删本批新建、且已经没有任何引用的
  const 账号文件 = path.join(目录, "accounts.jsonl");
  let 删号 = 0, 留号 = 0;
  if (existsSync(账号文件)) {
    const 号们 = readFileSync(账号文件, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id: string; 新建: boolean });
    if (!只看) db.exec("PRAGMA foreign_keys = ON");
    for (const a of 号们.filter((x) => x.新建)) {
      const 引用 = Number(一('SELECT count(*) n FROM "CustomerCreator" WHERE "userId" = ?', a.id)?.n ?? 0)
        + Number(一('SELECT count(*) n FROM "Project" WHERE "creatorId" = ? OR "ownerId" = ?', a.id, a.id)?.n ?? 0)
        + Number(一('SELECT count(*) n FROM "Customer" WHERE "salesOwnerId" = ?', a.id)?.n ?? 0);
      if (引用 > 0) { 留号++; continue; }
      if (只看) { 删号++; continue; }
      try {
        db.exec("BEGIN IMMEDIATE");
        const r = db.prepare('DELETE FROM "User" WHERE id = ? AND "email" LIKE \'former-%@placeholder.local\' AND "active" = 0').run(a.id) as { changes: number | bigint };
        if (Number(r.changes) === 1) {
          写日志().run(日志id(), 现在, OP!.id, OP!.name, "delete", "User", a.id,
            前缀件.加前缀(撤销批, 依据号, `[${件名}] 撤销：删掉本批新建的停用账号`),
            JSON.stringify(前缀件.加键({ 脚本, 批次: 撤销批, 操作: "undo-account" }, 撤销批, 依据号, { User: a.id })));
          删号++;
        } else 留号++;
        db.exec("COMMIT");
      } catch { try { db.exec("ROLLBACK"); } catch { /* */ } 留号++; }
    }
  }
  说(`汇总：回挂 ${总} 行；${只看 ? "可还原" : "已还原"} ${还原}；写后被改、跳过 ${跳过}；本批新建账号 ${只看 ? "可删" : "已删"} ${删号}、因仍有引用或不符留着 ${留号}`);
  db.close();
  process.exit(0);
}

/* ---------- 算计划（只读） ---------- */
const 管理员 = 一(`SELECT id FROM "User" WHERE "email" = 'admin'`) as { id: string } | undefined;
type 候 = { id: string; no: number | null; 建档: number; 类: "甲" | "乙" };
type 计划 = {
  新账号: Map<string, { 姓名: string; 邮箱: string; id: string }>; // 姓名 → 要新建的
  复用: Map<string, string>; // 姓名 → 已有 former 账号 id
  回挂: { 客户: string; no: number | null; 建档: number; 类: "甲" | "乙"; 姓名: string }[];
  空: 候[]; 冲突: { c: 候; 名们: string[] }[]; 同名真人: { c: 候; 姓名: string; 原因: string }[]; 无对照: 候[];
};
const 已裁决 = new Set<number>();
function 算计划(): 计划 {
  已裁决.clear();
  const 候们: 候[] = [];
  const 基 = `FROM "Customer" c WHERE c."deletedAt" IS NULL AND NOT EXISTS (SELECT 1 FROM "CustomerCreator" x WHERE x."customerId" = c.id)`;
  const 甲 = 全(`SELECT c.id, c."customerNo" no, c."createdAt" 建档 ${基}
    AND NOT EXISTS (SELECT 1 FROM "Project" p WHERE p."customerId" = c.id AND p."deletedAt" IS NULL AND p."creatorId" <> 'system') ORDER BY c.id`);
  const 甲集 = new Set<string>();
  for (const r of 甲) { 候们.push({ id: String(r.id), no: r.no == null ? null : Number(r.no), 建档: Number(r.建档), 类: "甲" }); 甲集.add(String(r.id)); }
  if (管理员) {
    const 乙 = 全(`SELECT c.id, c."customerNo" no, c."createdAt" 建档 ${基}
      AND (SELECT p."creatorId" FROM "Project" p JOIN "User" u ON u.id = p."creatorId" WHERE p."customerId" = c.id AND p."deletedAt" IS NULL
           AND u."email" NOT LIKE '%placeholder.local' ORDER BY p."createdAt", p.id LIMIT 1) = ? ORDER BY c.id`, 管理员.id);
    for (const r of 乙) if (!甲集.has(String(r.id))) 候们.push({ id: String(r.id), no: r.no == null ? null : Number(r.no), 建档: Number(r.建档), 类: "乙" });
  }
  const 取对照 = db.prepare(`SELECT raw FROM "EntExternalRef" WHERE "entity" = 'customer' AND "targetId" = ?`);
  const 人们 = new Map<string, { id: string; email: string; active: number }[]>();
  for (const u of 全(`SELECT id, name, email, active FROM "User"`)) {
    const k = 清姓名(u.name);
    (人们.get(k) ?? 人们.set(k, []).get(k)!).push({ id: String(u.id), email: String(u.email), active: Number(u.active) });
  }
  const P: 计划 = { 新账号: new Map(), 复用: new Map(), 回挂: [], 空: [], 冲突: [], 同名真人: [], 无对照: [] };
  const 判过 = new Map<string, "新" | "复用" | "真人" | "多">();
  for (const c of 候们) {
    const refs = 取对照.all(c.id) as { raw: string }[];
    if (refs.length === 0) { P.无对照.push(c); continue; }
    const 名们 = new Set<string>();
    for (const r of refs) { try { const n = 清姓名((JSON.parse(r.raw) as Record<string, unknown>)["创建人"]); if (n) 名们.add(n); } catch { /* 坏行当没有 */ } }
    if (名们.size === 0) { P.空.push(c); continue; }
    let 姓名 = [...名们][0];
    if (名们.size > 1) {
      const 裁 = c.no == null ? undefined : 裁决.get(c.no);
      if (裁 === undefined) { P.冲突.push({ c, 名们: [...名们] }); continue; }
      if (!名们.has(裁)) 停(`裁决的姓名不在客户 ${c.no} 的冲突姓名里，不猜`);
      姓名 = 裁; 已裁决.add(c.no as number);
    }
    let 况 = 判过.get(姓名);
    if (!况) {
      const 同 = 人们.get(姓名) ?? [];
      if (同.length === 0) 况 = "新";
      else if (同.every((u) => /^former-.*@placeholder\.local$/.test(u.email)) && 同.length === 1) { 况 = "复用"; P.复用.set(姓名, 同[0].id); }
      else 况 = 同.length > 1 && 同.every((u) => /^former-.*@placeholder\.local$/.test(u.email)) ? "多" : "真人";
      判过.set(姓名, 况);
      if (况 === "新") P.新账号.set(姓名, { 姓名, 邮箱: 占位邮箱(姓名), id: `former${randomBytes(11).toString("hex")}` });
    }
    if (况 === "真人" || 况 === "多") { P.同名真人.push({ c, 姓名, 原因: 况 === "真人" ? "库里已有同名账号（在职或停用的真人）" : "库里有几个同名占位账号" }); continue; }
    P.回挂.push({ 客户: c.id, no: c.no, 建档: c.建档, 类: c.类, 姓名 });
  }
  return P;
}

说(`# ${件名} · ${写 ? "写" : "空跑（只读）"} · 北京 ${北京(现在)} · 操作人 ${OP!.name}（执行：${前缀件.执行}）· 依据 ${依据号}${写 ? ` · 批次 ${批次}` : ""}`);
if (!管理员) 说("提示：库里没有邮箱 admin 的共用管理员账号，乙类（68 口径）按 0 算");
let P = 算计划();
const 数 = (类: "甲" | "乙") => P.回挂.filter((x) => x.类 === 类).length;

if (写) {
  if (String(P.新账号.size) !== 取("--expect-accounts") || String(P.回挂.length) !== 取("--expect-attach")) {
    停(`--expect（新建账号 ${取("--expect-accounts")} / 回挂 ${取("--expect-attach")}）和算出来的（新建账号 ${P.新账号.size} / 回挂 ${P.回挂.length}）不一致（空跑之后库又变了？）一行不写`);
  }
  if (P.同名真人.length > 0) 停(`有 ${P.同名真人.length} 条创建人姓名对上库里已有的真人账号，要先定口径，一行不写`);
  const 根 = path.join(回滚目录 as string, 批次);
  mkdirSync(根, { recursive: true, mode: 0o700 });
  mkdirSync(备份目录 as string, { recursive: true, mode: 0o700 });
  const 备份 = path.join(备份目录 as string, `${批次}-写前.db`);
  if (existsSync(备份)) 停(`备份文件已存在 ${备份}`);
  db.exec(`VACUUM INTO '${备份.replace(/'/g, "''")}'`);
  说(`写前备份：${备份}`);
  // 1 账号
  const 号们 = [...P.新账号.values()];
  {
    const 文件 = path.join(根, "accounts.jsonl");
    const fd = openSync(文件, "w", 0o600);
    writeSync(fd, [...号们.map((a) => JSON.stringify({ id: a.id, 新建: true })), ...[...P.复用.values()].map((id) => JSON.stringify({ id, 新建: false }))].join("\n") + "\n");
    fsyncSync(fd); closeSync(fd);
    db.exec("BEGIN IMMEDIATE");
    try {
      const 加号 = db.prepare(`INSERT INTO "User" (id, email, password, name, title, active, "createdAt", "updatedAt") VALUES (?, ?, ?, ?, '离职人员', 0, ?, ?)`);
      for (const a of 号们) {
        加号.run(a.id, a.邮箱, "!former", a.姓名, 现在, 现在);
        写日志().run(日志id(), 现在, OP!.id, OP!.name, "create", "User", a.id,
          前缀件.加前缀(批次, 依据号, `[${件名}] 新建停用账号（原表标离职的创建人，不能登录、无业务角色）`),
          JSON.stringify(前缀件.加键({ 脚本, 批次, 操作: "create-account", 新: { active: false } }, 批次, 依据号, { User: a.id })));
      }
      const 日志 = 前缀件.核本批(db, 批次, 依据号, 现在);
      if (日志.错 !== 0) throw new Error(`账号日志前缀 / 键不对 ${日志.错} 条`);
      db.exec("COMMIT");
      说(`建账号 ${号们.length}`);
    } catch (e) { try { db.exec("ROLLBACK"); } catch { /* */ } 停(`建账号出错，已回滚：${(e as Error).message}`); }
  }
  const 号id = (姓名: string) => P.新账号.get(姓名)?.id ?? P.复用.get(姓名)!;
  // 2 回挂
  const 加 = db.prepare(`INSERT INTO "CustomerCreator" ("customerId", "userId", "at") SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM "CustomerCreator" WHERE "customerId" = ?)`);
  let 已挂 = 0, 被抢 = 0;
  for (let i = 0, 批号 = 1; i < P.回挂.length; i += 批大小, 批号++) {
    const 本批 = P.回挂.slice(i, i + 批大小);
    const 文件 = path.join(根, `b${String(批号).padStart(4, "0")}.jsonl`);
    const fd = openSync(文件, "w", 0o600);
    writeSync(fd, 本批.map((x) => JSON.stringify({ 客户: x.客户, 新: 号id(x.姓名) })).join("\n") + "\n");
    fsyncSync(fd); closeSync(fd);
    db.exec("BEGIN IMMEDIATE");
    try {
      let 本挂 = 0, 本抢 = 0;
      for (const x of 本批) {
        const r = 加.run(x.客户, 号id(x.姓名), x.建档, x.客户) as { changes: number | bigint };
        if (Number(r.changes) !== 1) { 本抢++; continue; }
        本挂++;
        写日志().run(日志id(), 现在, OP!.id, OP!.name, "create", "Customer", x.客户,
          前缀件.加前缀(批次, 依据号, `[${件名}] 客户创建人补空（原表创建人列，停用账号）`),
          JSON.stringify(前缀件.加键({ 脚本, 批次, 表: "CustomerCreator", 操作: "create", 旧: null, 新: { userId: 号id(x.姓名) } }, 批次, 依据号, { CustomerCreator: x.客户 })));
      }
      const 日志 = 前缀件.核本批(db, 批次, 依据号, 现在);
      if (日志.错 !== 0) throw new Error(`本批日志前缀 / 键不对 ${日志.错} 条`);
      db.exec("COMMIT");
      已挂 += 本挂; 被抢 += 本抢;
      说(`批 ${批号}\t回挂 ${本挂}\t被别人先补、跳过 ${本抢}\t回滚文件 ${path.basename(文件)}`);
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch { /* */ }
      停(`批 ${批号} 出错，该批已回滚；账号已建、前面 ${批号 - 1} 批已提交，撤销用 --undo ${批次}：${(e as Error).message}`);
    }
  }
  说(`已写，批次 ${批次}：建账号 ${号们.length}（复用 ${P.复用.size}）、回挂 ${已挂}；被别人先补而跳过 ${被抢}；回滚文件在 ${根}`);
  P = 算计划(); // 写完再算：应是 0 回挂
}

说(`\n# 汇总${写 ? "（写后重算：应无可回挂）" : ""}`);
说(`要新建停用账号 ${P.新账号.size}；复用已有占位账号 ${P.复用.size}`);
说(`可回挂 ${P.回挂.length}（甲 21,016 口径 ${数("甲")}；乙 68 口径 ${数("乙")}）`);
说(`留空：原表创建人列为空 ${P.空.length}（甲 ${P.空.filter((x) => x.类 === "甲").length} / 乙 ${P.空.filter((x) => x.类 === "乙").length}）`);
说(`留空：几条原表行给出不同的创建人（冲突，不猜） ${P.冲突.length}`);
说(`留空：创建人姓名对上库里已有真人账号 ${P.同名真人.length}`);
说(`没有原表对照（EntExternalRef）的候选 ${P.无对照.length}`);
if (裁决.size > 0) {
  const 没用上 = [...裁决.keys()].filter((n) => !已裁决.has(n));
  说(`按 Even 裁决回挂 ${已裁决.size} 位客户（列了 ${裁决.size}）${没用上.length ? `；没用上的裁决客户编号：${没用上.join("、")}` : ""}`);
}
说(`口径合计：甲 + 乙候选 ${P.回挂.length + P.空.length + P.冲突.length + P.同名真人.length + P.无对照.length}`);
if (取("--名单")) {
  const cnt = new Map<string, number>();
  for (const x of P.回挂) cnt.set(x.姓名, (cnt.get(x.姓名) ?? 0) + 1);
  writeFileSync(取("--名单") as string, "﻿姓名,待回挂客户数\n" + [...cnt].sort((a, b) => b[1] - a[1]).map(([n, k]) => `${csv格(n)},${k}`).join("\n") + "\n", { mode: 0o600 });
}
if (取("--明细")) {
  const 行 = [
    ...P.回挂.map((x) => [x.no, x.类, "可回挂", x.姓名]),
    ...P.空.map((x) => [x.no, x.类, "原表创建人为空", ""]),
    ...P.冲突.map((x) => [x.c.no, x.c.类, "原表几行创建人不一致", x.名们.join("|")]),
    ...P.同名真人.map((x) => [x.c.no, x.c.类, x.原因, x.姓名]),
    ...P.无对照.map((x) => [x.no, x.类, "没有原表对照", ""]),
  ];
  writeFileSync(取("--明细") as string, "﻿客户编号,口径,结果,姓名\n" + 行.map((r) => r.map(csv格).join(",")).join("\n") + "\n", { mode: 0o600 });
}
说(写 ? `写入结束，AuditLog 的 detail 记旧 / 新` : "空跑结束，一行没写");
db.close();
