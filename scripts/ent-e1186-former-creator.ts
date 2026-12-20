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
 *   「不进成员列表、不能恢复启用、不能登录」靠 src/lib/pool.ts 的 是历史创建人账号 / 非历史创建人账号（#716，按 former-…@placeholder.local 邮箱认），本脚本的邮箱写法不能改。
 * 回挂：INSERT CustomerCreator (customerId, userId, at = 客户建档时间) 带 NOT EXISTS：只补空、不覆盖；每家一条带批次前缀的 AuditLog；不动 Customer 行。
 *
 * 核准名单（E-1194）：--核准名单 <csv>（第一列姓名，表头「姓名」可有可无；就是 Even 点头的 54 人名单）。写库必带：计划里不在名单里的姓名一律不建账号、不回挂（计入「名单外跳过」，汇总里有数）；
 *   名单里有、但库里算不出要建 / 复用账号的姓名也列数。空跑带上可预览名单外数。
 * 写后核（E-1194，审后改）：每批在事务里回读（挂上的行逐条核 userId 是不是预期账号），不对整批回滚；全部写完只核本批：回滚文件里每条「客户 → 预期账号」逐条查
 *   （被别人先补的单列，记在 skipped.jsonl），再核本批新建账号的属性。User / CustomerCreator 整表行数只打印，不当失败（写的过程中有人新建客户 / 账号会变）。
 *   不过：退出码 1 并提示 --undo。写完重算：可回挂不是 0 → 退出码 3；被别人先补 → 退出码 4（都先打印数）。
 * 回挂日志 action 记 update（给已有客户补一格创建人，不是新建客户；记成 create 会让首页 AI「我新建的客户」捞出来；客户「历史变更」里折成「系统批量修正」，说明是大白话）。
 * 快照与摘要还原（E-1194）：写前把 User、CustomerCreator 整表摘要（行数 + 逐行 sha1）落进 <回滚目录>/<批次>/snapshot.json；撤销做完（非 --只看）再算一遍对比，一致打「整表摘要还原：一致」。
 * 断点续写（E-1194）：--续写 <批次号>（要同一个 --回滚目录 / --backup-dir）：中途停了（建账号后、某批前、某批中）接着写剩下的，沿用原批次号、原回滚文件、原写前备份；
 *   --expect-accounts / --expect-attach 写「总数」（含已写的），脚本核 已写 + 剩余 = 总数。全部核完才动文件：没提交那批的回滚文件改名成 .作废-<时刻> 留着、不删。
 *   认库看本批痕迹（账号文件里本批新建的账号库里还有、或 AuditLog 有本批批次号的日志，任一个就对；两样都没有 = 这一批没写进这个库，停）。建账号那一笔没提交就中断：提示写明「没写，直接不带 --续写 重跑」。
 * 撤销退出码（E-1194 审后）：有写后被改跳过的、留着的账号、批号不连续、回滚文件条数少于写入总数（summary.json，写一批更新一次）任一件 → 退出码 1，写明还剩几条；整表摘要不一致只提示。
 *
 * 用法（代码副本根目录）：
 *   npx tsx scripts/ent-e1186-former-creator.ts <crm.db> --basis E-1184 --操作人 <userId> [--dry-run] --ids-out <清单.json> [--名单 <csv>] [--明细 <csv>]
 *   CONFIRM=yes npx tsx scripts/ent-e1186-former-creator.ts <crm.db> --write --expect-accounts N --expect-attach M --backup-dir <目录> --回滚目录 <目录> --ids-from <空跑的清单.json> --basis E-1184 --操作人 <userId>
 *   CONFIRM=yes npx tsx scripts/ent-e1186-former-creator.ts <crm.db> --undo <批次号> --回滚目录 <目录> --basis E-1184 --操作人 <userId> [--只看]
 * 服务器上（没有 tsx）：npx esbuild scripts/ent-e1186-former-creator.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/e1186.cjs
 * 测试时钟：E1186_NOW=<毫秒>。
 */
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import * as 前缀件 from "./ent-batch-audit-prefix";
import * as 差分件 from "./ent-batch-dry-diff";

const 脚本 = "ent-e1186-former-creator.ts";
const 件名 = "E-1186 离职创建人停用账号回挂";
const 开关 = ["--dry-run", "--write", "--只看"];
const 带值 = ["--basis", "--操作人", "--expect-accounts", "--expect-attach", "--backup-dir", "--回滚目录", "--批大小", "--undo", "--名单", "--明细", "--裁决", "--核准名单", "--续写", "--ids-out", "--ids-from"];
前缀件.核参数(process.argv.slice(2), 开关, 带值);
const argv = process.argv.slice(2);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 库路径 = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && 带值.includes(argv[i - 1])));
const 写 = argv.includes("--write");
const 撤销批 = 取("--undo");
const 续写批 = 取("--续写");
const 核准路径 = 取("--核准名单");
const 只看 = argv.includes("--只看");
const 回滚目录 = 取("--回滚目录");
const 备份目录 = 取("--backup-dir");
const 批大小 = Number(取("--批大小") ?? "2000");
const 现在 = process.env.E1186_NOW ? Number(process.env.E1186_NOW) : Date.now();
const 北京 = (ms: number) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");

if (!库路径) { console.error("用法：<crm.db> [--write …|--undo <批次号> …] --basis <E-编号> --操作人 <userId>"); process.exit(2); }
if (写 && 撤销批) { console.error("--write 和 --undo 不能一起"); process.exit(2); }
if (写 && argv.includes("--dry-run")) { console.error("--write 和 --dry-run 不能一起"); process.exit(2); }
if (续写批 && !写) { console.error("--续写 要和 --write 一起用"); process.exit(2); }
if (续写批 && !/^e1186-[0-9a-z-]+$/.test(续写批)) { console.error("--续写 要写批次号（上次写入时打印的 e1186-…）"); process.exit(2); }
if (写 && !核准路径) { console.error("--write 要带 --核准名单 <csv>（Even 点头的名单；名单外的姓名一律不写）"); process.exit(2); }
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
// T-0581：空跑落「将回挂的客户 ID」清单；真写（非续写）带 --ids-from 比对，不一致一行不写（续写只剩一部分，不比）
const 清单出 = !写 && !撤销批 ? 差分件.取清单路径(argv, "--ids-out") : undefined;
const 清单入 = 写 && !续写批 ? 差分件.取清单路径(argv, "--ids-from") : undefined;
if (续写批 && argv.includes("--ids-from")) console.log("续写不比清单：--ids-from 已忽略（续写只剩一部分，和整份空跑清单对不上；续写的数靠 --expect-* 与已写数核）");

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
const 批次 = 撤销批 ?? 续写批 ?? `e1186-${北京(现在).replace(/[-: ]/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;
const 写日志 = () => db.prepare('INSERT INTO "AuditLog" (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
let 日志序 = 0;
const 日志id = () => `c${现在.toString(36)}${(日志序++).toString(36).padStart(6, "0")}${randomBytes(8).toString("hex")}`;
const csv格 = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/* ---------- 整表摘要（快照 / 还原核对）---------- */
type 摘要 = { n: number; h: string };
function 摘要之(sql: string): 摘要 {
  const h = createHash("sha1");
  let n = 0;
  for (const r of db.prepare(sql).all() as Record<string, unknown>[]) { h.update(JSON.stringify(Object.values(r))); h.update("\n"); n++; }
  return { n, h: h.digest("hex") };
}
const 整表摘要 = () => ({
  User: 摘要之('SELECT id, email, password, name, title, active FROM "User" ORDER BY id'),
  CustomerCreator: 摘要之('SELECT "customerId", "userId", "at" FROM "CustomerCreator" ORDER BY "customerId"'),
});

/**
 * 认库（E-1194 第二轮）：看本批在这个库里留下的痕迹，不再用「最早几个账号 / 客户」（彻底删掉一位客户就误停；另一个库副本也认不出）。
 * 痕迹 = 账号文件（accounts.jsonl）里本批新建的账号，库里还有任一个；或 AuditLog 里带本批批次号前缀的日志有任一条。两样都没有 = 这一批没写进这个库。
 */
const 本批痕迹 = (目录: string): { 号: number; 日志: number } => {
  const 账号文件 = path.join(目录, "accounts.jsonl");
  let 号 = 0;
  if (existsSync(账号文件)) {
    for (const l of readFileSync(账号文件, "utf8").split("\n").filter(Boolean)) {
      const x = JSON.parse(l) as { id: string; 新建: boolean };
      if (x.新建 && 一('SELECT 1 n FROM "User" WHERE id = ?', x.id)) 号++;
    }
  }
  const 日志 = Number(一('SELECT count(*) n FROM "AuditLog" WHERE summary LIKE ?', `[批次 ${批次} %`)?.n ?? 0);
  return { 号, 日志 };
};
const 认库 = (目录: string, 动作: "撤销" | "续写") => {
  const 痕 = 本批痕迹(目录);
  if (痕.号 === 0 && 痕.日志 === 0) {
    停(`这一批在这个库里什么都没写（没有本批新建的账号，也没有本批的操作日志）。${动作 === "续写" ? "不带 --续写 重跑" : "指错库了？这一批不用撤销"}，一行不动`);
  }
};
const 读快照 = (文件: string) => JSON.parse(readFileSync(文件, "utf8")) as { 批次: string; 北京: string; 摘要: ReturnType<typeof 整表摘要> };
const 回滚行 = (文件: string) => readFileSync(文件, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { 客户: string; 新: string });
const 批文件们 = (目录: string) => readdirSync(目录).filter((f) => /^b\d+\.jsonl$/.test(f)).sort();
/** 被别人先补、本批没写的客户（写后追加；撤销不把它们当「写后被改」） */
const 读被抢 = (目录: string): Map<string, string> => {
  const m = new Map<string, string>();
  const f = path.join(目录, "skipped.jsonl");
  if (existsSync(f)) for (const l of readFileSync(f, "utf8").split("\n").filter(Boolean)) { const x = JSON.parse(l) as { 客户: string; 现: string }; m.set(x.客户, x.现); }
  return m;
};

/* ---------- 核准名单 ---------- */
const 核准 = new Set<string>();
if (核准路径) {
  if (!existsSync(核准路径)) 停(`找不到核准名单 ${核准路径}`);
  const 行们 = readFileSync(核准路径, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  for (const [i, l] of 行们.entries()) {
    const 格 = (l.startsWith('"') ? l.slice(1).split('"')[0] : l.split(",")[0]).replace(/\s+/g, "").normalize("NFKC");
    if (i === 0 && 格 === "姓名") continue;
    if (格) 核准.add(格);
  }
  if (核准.size === 0) 停("核准名单里一个姓名都没读到");
}

/* ---------- 姓名 ---------- */
export const 清姓名 = (v: unknown): string =>
  String(v ?? "").replace(/[（(]\s*离职\s*[）)]\s*$/, "").replace(/\s+/g, "").normalize("NFKC");
const 占位邮箱 = (姓名: string) => `former-${createHash("sha1").update(姓名).digest("hex").slice(0, 12)}@placeholder.local`;

/* ---------- 撤销 ---------- */
if (撤销批) {
  const 目录 = path.join(回滚目录 ?? "", 撤销批);
  if (!回滚目录 || !existsSync(目录)) 停(`找不到回滚文件目录 ${目录}`);
  const 快照文件 = path.join(目录, "snapshot.json");
  认库(目录, "撤销");
  const 文件们 = 批文件们(目录).reverse();
  const 被抢 = 读被抢(目录);
  说(`# ${件名} · 撤销 ${撤销批}${只看 ? "（只比对，不写）" : ""} · 北京 ${北京(现在)}`);
  // 批号要连续（b0001 … bN）：缺一个 = 回滚文件丢了，那一批撤不掉
  const 批号们 = 文件们.map((f) => Number(f.slice(1, 5))).sort((a, b) => a - b);
  const 缺批 = 批号们.length ? Array.from({ length: 批号们[批号们.length - 1] }, (_, i) => i + 1).filter((n) => !批号们.includes(n)) : [];
  let 还原 = 0, 跳过 = 0, 总 = 0, 本未写 = 0, 现无 = 0;
  const 跳明细: { 客户: string; 现: string }[] = [];
  const 查 = db.prepare('SELECT "userId" v FROM "CustomerCreator" WHERE "customerId" = ?');
  const 删 = db.prepare('DELETE FROM "CustomerCreator" WHERE "customerId" = ? AND "userId" = ?');
  for (const f of 文件们) {
    const 行们 = 回滚行(path.join(目录, f));
    if (!只看) db.exec("BEGIN IMMEDIATE");
    try {
      let 本还原 = 0, 本跳 = 0, 本无 = 0;
      for (const x of 行们) {
        if (被抢.has(x.客户)) { 本未写++; continue; } // 写的时候已经被别人先补，不是我们写的
        总++;
        const 现 = (查.get(x.客户) as { v: string } | undefined)?.v;
        if (现 === undefined) { 本无++; continue; } // 现在没有创建人（已撤过、该批没提交、客户被彻底删除）：不用撤，不算剩余
        if (现 !== x.新) { 本跳++; 跳明细.push({ 客户: x.客户, 现 }); continue; }
        if (!只看) {
          const r = 删.run(x.客户, x.新) as { changes: number | bigint };
          if (Number(r.changes) !== 1) throw new Error(`客户 ${x.客户} 还原不了`);
          写日志().run(日志id(), 现在, OP!.id, OP!.name, "update", "Customer", x.客户,
            前缀件.加前缀(撤销批, 依据号, `[${件名}] 撤销：删掉回挂的创建人`),
            JSON.stringify(前缀件.加键({ 脚本, 批次: 撤销批, 操作: "undo", 旧: { userId: x.新 }, 新: null }, 撤销批, 依据号, { CustomerCreator: x.客户 })));
        }
        本还原++;
      }
      if (!只看) db.exec("COMMIT");
      还原 += 本还原; 跳过 += 本跳; 现无 += 本无;
      说(`${f}\t${只看 ? "可还原" : "已还原"} ${本还原}\t写后被改、跳过 ${本跳}\t现在没有创建人、不用撤 ${本无}`);
    } catch (e) {
      if (!只看) { try { db.exec("ROLLBACK"); } catch { /* 已回滚 */ } }
      停(`${f} 出错，该批已回滚：${(e as Error).message}`);
    }
  }
  // 账号：只删本批新建、且已经没有任何引用的
  const 账号文件 = path.join(目录, "accounts.jsonl");
  let 删号 = 0, 留号 = 0, 号已无 = 0;
  if (existsSync(账号文件)) {
    const 号们 = readFileSync(账号文件, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id: string; 新建: boolean });
    if (!只看) db.exec("PRAGMA foreign_keys = ON");
    for (const a of 号们.filter((x) => x.新建)) {
      if (!一('SELECT 1 n FROM "User" WHERE id = ?', a.id)) { 号已无++; continue; } // 账号已不在（撤过了）：不算留号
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
  说(`汇总：回挂 ${总} 行（另有 ${本未写} 行写的时候已被别人先补，不是我们写的、不算）；${只看 ? "可还原" : "已还原"} ${还原}；写后被改、跳过 ${跳过}；现在没有创建人、不用撤 ${现无}；本批新建账号 ${只看 ? "可删" : "已删"} ${删号}、已经不在 ${号已无}、因仍有引用或不符留着 ${留号}`);
  // 跳过的写成文件（客户 id、现值），放回滚目录
  if (跳过 > 0) {
    const 跳文件 = path.join(目录, "撤销跳过.jsonl");
    if (!只看) {
      const fd = openSync(跳文件, "w", 0o600);
      writeSync(fd, 跳明细.map((x) => JSON.stringify(x)).join("\n") + "\n");
      fsyncSync(fd); closeSync(fd);
    }
    说(`撤销跳过 ${跳过} 条（现值是另一个人）${只看 ? "（只比对，没写文件；去掉 --只看 会写到）" : "，清单（客户 id、现值）："}${只看 ? "" : 跳文件}`);
  }
  // 退出码：任何一件没撤干净都非 0，并写明剩几条
  const 总文件 = path.join(目录, "summary.json");
  const 写入总数 = existsSync(总文件) ? (JSON.parse(readFileSync(总文件, "utf8")) as { 写入总数: number }).写入总数 : null;
  const 问题: string[] = [];
  let 剩 = 跳过;
  if (跳过 > 0) 问题.push(`${跳过} 条写后被别人改过、没动（单列给你）`);
  if (留号 > 0) 问题.push(`${留号} 个新建账号因仍有引用或不符留着`);
  if (缺批.length > 0) 问题.push(`回滚文件批号不连续，缺 ${缺批.map((n) => `b${String(n).padStart(4, "0")}`).join("、")}`);
  if (写入总数 === null) 问题.push("回滚目录里没有 summary.json（写入总数），没法核条数");
  else if (总 < 写入总数) { 问题.push(`回滚文件里只有 ${总} 条，比写入总数 ${写入总数} 少 ${写入总数 - 总} 条，那些撤不掉`); 剩 += 写入总数 - 总; }
  // 整表摘要还原：和写前快照比（只对做了还原的；写后被别人改过 / 留着的账号 / 别人写的新行 → 不一致是预期的，只提示、不当失败）
  if (!只看 && existsSync(快照文件)) {
    const 旧 = 读快照(快照文件).摘要;
    const 新 = 整表摘要();
    for (const k of ["User", "CustomerCreator"] as const) {
      说(`整表摘要还原：${k} 写前 ${旧[k].n} 行 → 现 ${新[k].n} 行，${旧[k].h === 新[k].h ? "一致" : "不一致（只提示，不当失败；别人写库、写后被改、留着的账号都会不一致，数字看上面）"}`);
    }
  }
  db.close();
  if (问题.length > 0) {
    说(`撤销没做干净：${问题.join("；")}。还剩 ${剩} 条没撤掉。退出码 1`);
    process.exit(1);
  }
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
  /** 名单外跳过（有 --核准名单 时）：姓名不在核准名单里的客户数 / 姓名数；核准名单里有、计划里没有的姓名数 */
  名单外客户: number; 名单外姓名: Set<string>; 名单有计划无: number;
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
  const P: 计划 = { 新账号: new Map(), 复用: new Map(), 回挂: [], 空: [], 冲突: [], 同名真人: [], 无对照: [], 名单外客户: 0, 名单外姓名: new Set(), 名单有计划无: 0 };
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
  if (核准.size > 0) {
    const 在 = P.回挂.filter((x) => 核准.has(x.姓名));
    P.名单外客户 = P.回挂.length - 在.length;
    for (const x of P.回挂) if (!核准.has(x.姓名)) P.名单外姓名.add(x.姓名);
    P.回挂 = 在;
    for (const 名 of [...P.新账号.keys()]) if (!核准.has(名)) P.新账号.delete(名);
    for (const 名 of [...P.复用.keys()]) if (!核准.has(名)) P.复用.delete(名);
    const 计划名 = new Set(P.回挂.map((x) => x.姓名));
    P.名单有计划无 = [...核准].filter((n) => !计划名.has(n)).length;
  }
  return P;
}

说(`# ${件名} · ${写 ? "写" : "空跑（只读）"} · 北京 ${北京(现在)} · 操作人 ${OP!.name}（执行：${前缀件.执行}）· 依据 ${依据号}${写 ? ` · 批次 ${批次}` : ""}`);
if (!管理员) 说("提示：库里没有邮箱 admin 的共用管理员账号，乙类（68 口径）按 0 算");
let P = 算计划();
if (清单出) {
  const 清单 = 差分件.写ID清单(清单出, { 脚本: "ent-e1186-former-creator.ts", 批次, 依据: 依据号, 生成于: 现在 }, P.回挂.map((x) => x.客户));
  说(`将回挂的客户 ID 清单（${清单.条数} 条）已写到 ${清单出}；真写时带 --ids-from 它`);
}
const 数 = (类: "甲" | "乙") => P.回挂.filter((x) => x.类 === 类).length;

let 末尾退出码 = 0;
if (写) {
  const 根 = path.join(回滚目录 as string, 批次);
  const 账号文件 = path.join(根, "accounts.jsonl");
  const 快照文件 = path.join(根, "snapshot.json");
  const 总文件 = path.join(根, "summary.json");
  const 被抢文件 = path.join(根, "skipped.jsonl");
  const 备份 = path.join(备份目录 as string, `${批次}-写前.db`);
  // 续写：先读出已写的（账号新建数、已挂条数、回滚批文件序号），再核 已写 + 剩余 = 总数。这一段只读，不动任何文件：全部核完才作废旧文件
  let 已有新建账号 = 0, 已挂前 = 0, 下批号 = 1, 丢过旧号 = false;
  const 旧账号行: { id: string; 新建: boolean }[] = [];
  const 要作废: string[] = [];
  if (续写批) {
    if (!existsSync(根) || !existsSync(快照文件) || !existsSync(备份)) 停(`续写要有原来的回滚目录和写前备份：${根}、${备份}`);
    认库(根, "续写");
    // 账号数按库里实际存在的算（建账号时进程被强杀：账号文件已写、账号没建成，不能把文件里的行当已建）
    let 文件里新建 = 0;
    if (existsSync(账号文件)) {
      for (const l of readFileSync(账号文件, "utf8").split("\n").filter(Boolean)) {
        const x = JSON.parse(l) as { id: string; 新建: boolean };
        if (x.新建) {
          文件里新建++;
          if (!一('SELECT 1 n FROM "User" WHERE id = ?', x.id)) continue; // 库里没有：不算已建，也不留在新账号文件里
          已有新建账号++;
        }
        旧账号行.push(x);
      }
    }
    if (文件里新建 !== 已有新建账号) 丢过旧号 = true;
    if (丢过旧号) 说(`提示：账号文件里记了 ${文件里新建} 个新建账号，库里实际只有 ${已有新建账号} 个，按实际 ${已有新建账号} 个算（缺的会按本次计划重新建）`);
    const 查挂 = db.prepare('SELECT "userId" v FROM "CustomerCreator" WHERE "customerId" = ?');
    const 旧被抢 = 读被抢(根);
    for (const f of 批文件们(根)) {
      const 行们 = 回滚行(path.join(根, f));
      const 挂了 = 行们.filter((x) => (查挂.get(x.客户) as { v: string } | undefined)?.v === x.新).length;
      if (挂了 === 0 && !行们.some((x) => 旧被抢.has(x.客户))) { 要作废.push(f); continue; } // 该批事务没提交（回滚文件是写在事务前）：作废，下面重写
      已挂前 += 挂了;
      下批号 = Number(f.slice(1, 5)) + 1;
    }
  }
  const 总账号 = 已有新建账号 + P.新账号.size, 总挂 = 已挂前 + P.回挂.length;
  if (String(总账号) !== 取("--expect-accounts") || String(总挂) !== 取("--expect-attach")) {
    停(`--expect（新建账号 ${取("--expect-accounts")} / 回挂 ${取("--expect-attach")}）和算出来的（新建账号 ${总账号}${续写批 ? `，其中已建 ${已有新建账号}` : ""} / 回挂 ${总挂}${续写批 ? `，其中已挂 ${已挂前}` : ""}）不一致（空跑之后库又变了？）一行不写。${续写批 ? "" : "要是上次写到一半被中断：用上次打印的批次号加 --续写 <批次号>；上次提示「建账号那一笔没提交、什么都没写」的才是不带 --续写 重跑"}`);
  }
  if (清单入) {
    try { 差分件.核对清单或抛(清单入, "ent-e1186-former-creator.ts", P.回挂.map((x) => x.客户)); } catch (e) { 停(`${(e as Error).message}。一行不写`); }
  }
  if (P.同名真人.length > 0) 停(`有 ${P.同名真人.length} 条创建人姓名对上库里已有的真人账号，要先定口径，一行不写`);
  // 核都过了，才动文件：作废的回滚文件改名留着（不删），排查时还能看
  for (const f of 要作废) renameSync(path.join(根, f), path.join(根, `${f}.作废-${北京(现在).replace(/[-: ]/g, "")}`));
  if (要作废.length) 说(`续写：${要作废.length} 个没提交的回滚文件作废，已改名留着（${要作废.join("、")}）`);
  说(`核准名单 ${核准.size} 人；名单外跳过 ${P.名单外客户} 位客户（${P.名单外姓名.size} 个姓名）；名单里有、这次没有要写的 ${P.名单有计划无} 人`);
  mkdirSync(根, { recursive: true, mode: 0o700 });
  mkdirSync(备份目录 as string, { recursive: true, mode: 0o700 });
  let 前 = 整表摘要();
  if (!续写批) {
    if (existsSync(备份)) 停(`备份文件已存在 ${备份}`);
    db.exec(`VACUUM INTO '${备份.replace(/'/g, "''")}'`);
    说(`写前备份：${备份}`);
    const fd = openSync(快照文件, "w", 0o600);
    writeSync(fd, JSON.stringify({ 批次, 北京: 北京(现在), 摘要: 前 }));
    fsyncSync(fd); closeSync(fd);
  } else {
    前 = 读快照(快照文件).摘要;
    说(`续写 ${批次}：已建账号 ${已有新建账号}、已挂 ${已挂前}，接着写剩下的（写前快照沿用原来的）`);
  }
  const 落总数 = (写入总数: number, 完成: boolean) => {
    const fd = openSync(总文件, "w", 0o600);
    writeSync(fd, JSON.stringify({ 批次, 写入总数, 新建账号: 已有新建账号 + P.新账号.size, 完成, 北京: 北京(现在) }));
    fsyncSync(fd); closeSync(fd);
  };
  // 1 账号
  const 号们 = [...P.新账号.values()];
  if (号们.length > 0 || !续写批 || 丢过旧号) {
    const 新行 = [...号们.map((a) => ({ id: a.id, 新建: true })), ...[...P.复用.values()].filter((id) => !旧账号行.some((x) => x.id === id)).map((id) => ({ id, 新建: false }))];
    const fd = openSync(账号文件, "w", 0o600);
    writeSync(fd, [...旧账号行, ...新行].map((x) => JSON.stringify(x)).join("\n") + "\n");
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
      // 回读：本次新建的账号逐个核（停用、密码串、title、邮箱写法、没有 EntMember）
      for (const a of 号们) {
        const u = 一('SELECT email, password, title, active, name FROM "User" WHERE id = ?', a.id);
        const 有成员 = Number(一('SELECT count(*) n FROM "EntMember" WHERE "userId" = ?', a.id)?.n ?? 0);
        if (!u || Number(u.active) !== 0 || u.password !== "!former" || u.title !== "离职人员" || u.email !== a.邮箱 || u.name !== a.姓名 || !/^former-[0-9a-f]{12}@placeholder\.local$/.test(String(u.email)) || 有成员 !== 0) {
          throw new Error(`新建账号回读不对（${a.id}）`);
        }
      }
      db.exec("COMMIT");
      说(`建账号 ${号们.length}`);
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch { /* */ }
      // 这一笔没提交 = 库里一行没写；批次目录和备份是这次留下的，换个新批次重来不受影响
      停(`建账号出错，已回滚：${(e as Error).message}。这一笔没提交，库里什么都没写（账号、回挂都是 0），${续写批 ? `修好后再跑一次 --续写 ${批次}` : "直接不带 --续写 重跑"}`);
    }
  }
  落总数(已挂前, false);
  const 号id = (姓名: string) => P.新账号.get(姓名)?.id ?? P.复用.get(姓名)!;
  // 2 回挂
  const 加 = db.prepare(`INSERT INTO "CustomerCreator" ("customerId", "userId", "at") SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM "CustomerCreator" WHERE "customerId" = ?)`);
  const 回读 = db.prepare('SELECT "userId" v, "at" t FROM "CustomerCreator" WHERE "customerId" = ?');
  let 已挂 = 0, 被抢 = 0;
  for (let i = 0, 批号 = 下批号; i < P.回挂.length; i += 批大小, 批号++) {
    const 本批 = P.回挂.slice(i, i + 批大小);
    const 文件 = path.join(根, `b${String(批号).padStart(4, "0")}.jsonl`);
    const fd = openSync(文件, "w", 0o600);
    writeSync(fd, 本批.map((x) => JSON.stringify({ 客户: x.客户, 新: 号id(x.姓名) })).join("\n") + "\n");
    fsyncSync(fd); closeSync(fd);
    db.exec("BEGIN IMMEDIATE");
    try {
      let 本挂 = 0;
      const 本抢: { 客户: string; 现: string }[] = [];
      for (const x of 本批) {
        const r = 加.run(x.客户, 号id(x.姓名), x.建档, x.客户) as { changes: number | bigint };
        if (Number(r.changes) !== 1) { 本抢.push({ 客户: x.客户, 现: String((回读.get(x.客户) as { v: string } | undefined)?.v ?? "") }); continue; }
        本挂++;
        // 回读：挂上的这一行必须是预期账号、建档时间
        const 读 = 回读.get(x.客户) as { v: string; t: number } | undefined;
        if (!读 || 读.v !== 号id(x.姓名) || Number(读.t) !== x.建档) throw new Error(`客户 ${x.客户} 回读不是预期账号`);
        // 回挂是给已有客户补一格创建人，记 update（记成 create 会让首页 AI「我新建的客户」把它们当成这个人新建的）
        写日志().run(日志id(), 现在, OP!.id, OP!.name, "update", "Customer", x.客户,
          前缀件.加前缀(批次, 依据号, `[${件名}] 客户创建人补空（原表创建人列，停用账号）`),
          JSON.stringify(前缀件.加键({ 脚本, 批次, 表: "CustomerCreator", 操作: "create", 旧: null, 新: { userId: 号id(x.姓名) } }, 批次, 依据号, { CustomerCreator: x.客户 })));
      }
      const 日志 = 前缀件.核本批(db, 批次, 依据号, 现在);
      if (日志.错 !== 0) throw new Error(`本批日志前缀 / 键不对 ${日志.错} 条`);
      db.exec("COMMIT");
      已挂 += 本挂; 被抢 += 本抢.length;
      if (本抢.length) appendFileSync(被抢文件, 本抢.map((x) => JSON.stringify(x)).join("\n") + "\n", { mode: 0o600 });
      落总数(已挂前 + 已挂, false);
      说(`批 ${批号}\t回挂 ${本挂}\t被别人先补、跳过 ${本抢.length}\t回滚文件 ${path.basename(文件)}`);
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch { /* */ }
      停(`批 ${批号} 出错，该批已回滚；账号已建、前面 ${批号 - 下批号} 批已提交，撤销用 --undo ${批次}，或修好后 --续写 ${批次}：${(e as Error).message}`);
    }
  }
  落总数(已挂前 + 已挂, true);
  说(`已写，批次 ${批次}：建账号 ${号们.length}（复用 ${P.复用.size}）、回挂 ${已挂}；被别人先补而跳过 ${被抢}；回滚文件在 ${根}`);
  // 3 写后核：只核本批——回滚文件里每一条「客户 → 预期账号」逐条查，再核本批新建账号的属性；
  //   User / CustomerCreator 整表行数只打印（写的过程中别人新建客户、新建账号会让整表行数变，不能当失败）
  const 后 = 整表摘要();
  const 全被抢 = 读被抢(根);
  const 查现 = db.prepare('SELECT "userId" v FROM "CustomerCreator" WHERE "customerId" = ?');
  let 对 = 0, 先补 = 0, 不对 = 0, 没了 = 0;
  const 客户在 = db.prepare('SELECT 1 n FROM "Customer" WHERE id = ? AND "deletedAt" IS NULL');
  for (const f of 批文件们(根)) {
    for (const x of 回滚行(path.join(根, f))) {
      const 现 = (查现.get(x.客户) as { v: string } | undefined)?.v;
      if (现 === x.新) 对++;
      else if (全被抢.has(x.客户)) 先补++;
      else if (!客户在.get(x.客户)) 没了++; // 客户被合并或彻底删除了：不是写错，单列
      else 不对++;
    }
  }
  const 本批账号 = [...旧账号行.filter((x) => x.新建).map((x) => x.id), ...号们.map((a) => a.id)];
  const 账号坏 = 本批账号.filter((id) => {
    const u = 一('SELECT email, password, title, active FROM "User" WHERE id = ?', id);
    const 有成员 = Number(一('SELECT count(*) n FROM "EntMember" WHERE "userId" = ?', id)?.n ?? 0);
    return !u || Number(u.active) !== 0 || u.password !== "!former" || u.title !== "离职人员" || !/^former-[0-9a-f]{12}@placeholder\.local$/.test(String(u.email)) || 有成员 !== 0;
  }).length;
  const 核问题: string[] = [];
  if (不对 > 0) 核问题.push(`回滚文件里有 ${不对} 条客户的创建人不是预期账号（也不是被别人先补的）`);
  if (对 + 没了 < 已挂前 + 已挂) 核问题.push(`逐条核对对上 ${对} 条（另有客户已不在 ${没了} 条），应是 ${已挂前 + 已挂} 条`);
  if (账号坏 > 0) 核问题.push(`新建账号属性不对 ${账号坏} 个`);
  if (核问题.length) { 说(`写后核不过：${核问题.join("；")}。撤销：--undo ${批次}`); db.close(); process.exit(1); }
  说(`写后核：User ${前.User.n} → ${后.User.n}；CustomerCreator ${前.CustomerCreator.n} → ${后.CustomerCreator.n}（整表行数只打印，不当失败）；本批回滚文件逐条核对 ${对 + 先补 + 没了 + 不对} 条：对 ${对}、被别人先补 ${先补}、不对 ${不对}；另有客户被合并或彻底删除 ${没了} 条（不是写错，不用撤销整批）；本批新建账号 ${本批账号.length} 个属性全对（停用、密码串、无 EntMember）`);
  P = 算计划(); // 写完再算：应是 0 回挂
  if (P.回挂.length > 0 || 全被抢.size > 0) {
    说(`写完重算：还有可回挂 ${P.回挂.length}；被别人先补而没写 ${全被抢.size}。这两项应都是 0，不是 0 请先看明细再决定（退出码 ${P.回挂.length > 0 ? 3 : 4}）`);
    末尾退出码 = P.回挂.length > 0 ? 3 : 4;
  }
}

说(`\n# 汇总${写 ? "（写后重算：应无可回挂）" : ""}`);
说(`要新建停用账号 ${P.新账号.size}；复用已有占位账号 ${P.复用.size}`);
说(`可回挂 ${P.回挂.length}（甲 21,016 口径 ${数("甲")}；乙 68 口径 ${数("乙")}）`);
说(`留空：原表创建人列为空 ${P.空.length}（甲 ${P.空.filter((x) => x.类 === "甲").length} / 乙 ${P.空.filter((x) => x.类 === "乙").length}）`);
说(`留空：几条原表行给出不同的创建人（冲突，不猜） ${P.冲突.length}`);
说(`留空：创建人姓名对上库里已有真人账号 ${P.同名真人.length}`);
说(`没有原表对照（EntExternalRef）的候选 ${P.无对照.length}`);
if (核准.size > 0) 说(`核准名单 ${核准.size} 人；名单外跳过 ${P.名单外客户} 位客户（${P.名单外姓名.size} 个姓名）；名单里有、没有要写的 ${P.名单有计划无} 人`);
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
if (末尾退出码) process.exit(末尾退出码);
