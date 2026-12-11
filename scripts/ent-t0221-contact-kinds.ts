/**
 * T-0221（Even E-1107 第 6、9 题，E-1111 第 2 题 A）：联系方式类型去掉 WhatsApp、Telegram 之后，库里老号码的一次性迁移。
 * 口径（Even 12-09 定）：WhatsApp 号码并入手机号——和同一客户已有的手机号相同的直接去重，其余转成手机号（原来挂在谁身上还挂在谁身上）；
 *   Telegram 转备注（挂着联系人的写联系人备注，没挂的写客户备注）后删掉那一行。沟通记录里的方式「WhatsApp」不动；
 *   外贸档案（CustomerExtra）的 WhatsApp 格不动（不是联系方式类型，Even 没提，见 PR 说明）。
 *
 * 每一行 ContactMethod：
 *   kind = whatsapp：
 *     - 同一客户已有手机号相同（客户电话、联系人电话、子表里的手机行，按手机号同一套键比，老行带 86 的键也认；
 *       同一客户两条 WhatsApp 同号只留最早一条）→ 删（去重）
 *     - 否则 → kind 改 phone，按手机号规矩重算 value / numberKey / region；验不过的（国外号没带 +、位数不对）照样转、值和键不动、
 *       formatStatus 记 验号码 的状态（格式错误 / 无法识别：不挡、只标，同导入老数据）
 *   kind = telegram → 「Telegram：<账号>」追加进备注（已经有这一句不重复追加）后删那一行
 *   字典 contactKind 的 WhatsApp（dict-contactKind-4）、Telegram（dict-contactKind-7）两项停用（不删行：老号显示老叫法）
 * 写前必须整库备份（拷 crm.db 连同 -wal / -shm，或 sqlite3 .backup）；回滚 = 还原这份备份，或按 AuditLog 的 detail「旧」整行回写（批次前缀可筛出本批）。
 * 「已有手机号」不含软删联系人（Contact.deletedAt 非空）的电话，也不含 contactId 指向软删联系人的子表手机行。
 * 汇总分原因出数（去重：同客户已有手机号 / 其中仅靠带不带 86 的变体认成同号 / 同客户另一条 WhatsApp 同号），另报「转手机号后与别的客户手机号相同」N 条（只报不拦，按 numberKey 比）。
 * Telegram 写进备注用「Telegram：账号」前缀；备注里认号码的函数（remark-numbers.ts 认出备注里的号码）只认 邮箱 / 微信 / 阿里国际站ID 行头，不认 Telegram，纯数字账号也不会被当号码。
 * 不碰：Contact / Customer 的电话、邮箱、微信三格，updatedAt（不动乐观锁版本），号码以外的任何表。
 *
 * **只写副本 / 测试库**：正式库写入是另一单（T-0301，先报 Even 再写），本脚本开发阶段只在空库 / 夹具上演练。
 * 用法（代码副本根目录）：
 *   npx tsx scripts/ent-t0221-contact-kinds.ts <crm.db> --dry-run --basis E-1107 --操作人 <userId>      （--dry 同义）空跑：只数、逐类列出，一行不写
 *   CONFIRM=yes npx tsx scripts/ent-t0221-contact-kinds.ts <crm.db> --write --expect <去重>/<转手机>/<Telegram> --basis E-1107 --操作人 <userId>
 * --expect：写时必带，照抄空跑汇总里「写入时带：--expect …」；事务里重算的数不一致整批不写、退出码 1。
 * 可以重复跑：转完的行已经不是 whatsapp / telegram，再跑只数到 0 行；备注不重复追加；字典项已停用不再计。
 * 留痕：每改 / 删一行一条 AuditLog（detail 记 旧整行 / 新值，要恢复可照它回写），带批次前缀（ent-batch-audit-prefix.ts）。
 * 输出只写计数、客户编号、行 id，不写号码、客户名。
 * 服务器上（没有 tsx）：本机先打成 cjs 再 scp：
 *   npx esbuild scripts/ent-t0221-contact-kinds.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/t0221-contact-kinds.cjs
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { 通号键, 号键变体 } from "@/lib/enterprise/customer-v2";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 号码归属地 } from "@/lib/enterprise/phone-region";
import * as 前缀件 from "./ent-batch-audit-prefix";

const 脚本 = "ent-t0221-contact-kinds.ts";
const 件名 = "T-0221 联系方式类型去 WhatsApp / Telegram";
const 字典项们 = [["dict-contactKind-4", "WhatsApp"], ["dict-contactKind-7", "Telegram"]] as const;

前缀件.核参数(process.argv.slice(2), ["--dry-run", "--dry", "--write"], ["--basis", "--操作人", "--expect"]);
const argv = process.argv.slice(2);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 库路径 = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && ["--basis", "--操作人", "--expect"].includes(argv[i - 1])));
const 写 = argv.includes("--write");
const 空跑 = argv.includes("--dry-run") || argv.includes("--dry");
if (!库路径 || 写 === 空跑) {
  console.error("用法：<crm.db> --dry-run|--dry | (CONFIRM=yes ... --write --expect 去重/转手机/Telegram) --basis <E-编号> --操作人 <userId>");
  process.exit(2);
}
if (写 && process.env.CONFIRM !== "yes") { console.error("写库要带 CONFIRM=yes（只写副本 / 测试库；正式库写入另走流程）"); process.exit(2); }
const 期望参 = 取("--expect");
if (期望参 != null && !/^\d+\/\d+\/\d+$/.test(期望参)) { console.error("--expect 要写成 <去重>/<转手机>/<Telegram>（空跑汇总里照抄）"); process.exit(2); }
if (写 && 期望参 == null) { console.error("写库要带 --expect <去重>/<转手机>/<Telegram>（先空跑，照抄汇总）"); process.exit(2); }
const 依据号 = 前缀件.取依据(argv);
const 操作人id = 前缀件.取操作人(argv);

const 打开 = DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync;
const db = new 打开(库路径, { readOnly: !写 });
db.exec("PRAGMA busy_timeout = 15000");

type 值 = string | number | null;
type 行 = Record<string, unknown>;
const 一 = (sql: string, ...p: 值[]) => db.prepare(sql).get(...p) as 行 | undefined;
const 全 = (sql: string, ...p: 值[]) => db.prepare(sql).all(...p) as 行[];
const 现在 = Date.now();
const 北京 = (ms: number) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
const 批次 = `t0221-${北京(现在).replace(/[-: ]/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;
const 编号 = (n: unknown) => (n == null ? "（无编号）" : `NO.${n}`);
const 停 = (m: string): never => { console.log(`停：${m}`); process.exit(1); };

const OP = 一('SELECT id, name FROM "User" WHERE id = ?', 操作人id) as { id: string; name: string } | undefined;
if (!OP) 停(`找不到操作人「${操作人id}」（--操作人 要填账号的 userId）`);

type 计划 = {
  去重: { id: string; customerId: string; 因: "同客户已有手机号" | "同客户另一条 WhatsApp 同号"; 仅变体?: boolean }[];
  转手机: { id: string; customerId: string; 撞别家?: boolean; 新: { value: string; numberKey: string; formatStatus: string; region: string | null } }[];
  转备注: { id: string; customerId: string; 去处: "联系人备注" | "客户备注"; 句: string; 新备注: string; 旧备注: string | null; 表: "Contact" | "Customer"; 表id: string }[];
  字典: string[];
};

function 算计划(): 计划 {
  const 客户们 = new Map<string, Set<string>>(); // customerId → 已有手机号的键（含老行带 86 的写法）
  const 原键们 = new Map<string, Set<string>>(); // customerId → 已有手机号的原键（不含变体）
  const 谁有 = new Map<string, Set<string>>(); // 号键 → 有这个号的客户们（未删客户；跨客户比对用）
  const 加键 = (c: string, 号: unknown, 键直接 = false) => {
    if (typeof 号 !== "string" || !号.trim()) return;
    const k = 键直接 ? 号 : 通号键(号);
    if (!k) return;
    const s = 客户们.get(c) ?? new Set<string>();
    for (const v of [...号键变体(k), ...(键直接 ? 号键变体(通号键(k) || k) : [])]) s.add(v); // 老行子表键可能带着 86：归一后的写法也认
    客户们.set(c, s);
    const o = 原键们.get(c) ?? new Set<string>();
    o.add(k);
    原键们.set(c, o);
    if (!已删客户.has(c)) for (const v of 号键变体(通号键(k) || k)) { const w = 谁有.get(v) ?? new Set<string>(); w.add(c); 谁有.set(v, w); }
  };
  const 已删客户 = new Set(全(`SELECT id FROM "Customer" WHERE "deletedAt" IS NOT NULL`).map((r) => String(r.id)));
  for (const r of 全(`SELECT id, phone FROM "Customer" WHERE phone IS NOT NULL AND phone <> ''`)) 加键(String(r.id), r.phone);
  // 软删联系人的电话、挂在软删联系人上的子表手机行都不算「已有」
  for (const r of 全(`SELECT "customerId" c, phone FROM "Contact" WHERE "deletedAt" IS NULL AND phone IS NOT NULL AND phone <> ''`)) 加键(String(r.c), r.phone);
  for (const r of 全(`SELECT "customerId" c, "numberKey" k FROM "ContactMethod" WHERE kind = 'phone'
      AND ("contactId" IS NULL OR "contactId" IN (SELECT id FROM "Contact" WHERE "deletedAt" IS NULL))`)) 加键(String(r.c), r.k, true);

  const p: 计划 = { 去重: [], 转手机: [], 转备注: [], 字典: [] };
  const 本次留 = new Map<string, Set<string>>(); // 同客户两条 WhatsApp 同号：留最早一条
  for (const m of 全(`SELECT * FROM "ContactMethod" WHERE kind = 'whatsapp' ORDER BY "createdAt", id`)) {
    const id = String(m.id), c = String(m.customerId), 键 = 通号键(String(m.value ?? "")) || String(m.numberKey ?? "");
    if (键 && 客户们.get(c)?.has(键)) { p.去重.push({ id, customerId: c, 因: "同客户已有手机号", 仅变体: !原键们.get(c)?.has(键) }); continue; }
    const 留 = 本次留.get(c) ?? new Set<string>();
    if (键 && 留.has(键)) { p.去重.push({ id, customerId: c, 因: "同客户另一条 WhatsApp 同号" }); continue; }
    if (键) { 留.add(键); 本次留.set(c, 留); }
    const r = 验号码("手机号", String(m.value ?? ""), { 放过占位: true });
    const 撞别家 = !!键 && [...(谁有.get(键) ?? [])].some((x) => x !== c);
    p.转手机.push({
      id, customerId: c, 撞别家,
      新: r.ok
        ? { value: r.值, numberKey: r.键, formatStatus: "ok", region: 号码归属地("手机号", r.值)?.文字 ?? null }
        : { value: String(m.value ?? ""), numberKey: String(m.numberKey ?? 键), formatStatus: r.状态, region: null },
    });
  }
  // Telegram：同一个备注上有多条时按顺序累加（计划里就算好最后的备注）
  const 备注们 = new Map<string, string | null>();
  for (const m of 全(`SELECT * FROM "ContactMethod" WHERE kind = 'telegram' ORDER BY "createdAt", id`)) {
    const 联系人 = m.contactId ? (一(`SELECT id, remark FROM "Contact" WHERE id = ?`, String(m.contactId)) as { id: string; remark: string | null } | undefined) : undefined;
    const 客户 = 联系人 ? null : (一(`SELECT id, remark FROM "Customer" WHERE id = ?`, String(m.customerId)) as { id: string; remark: string | null } | undefined);
    const 目标 = 联系人 ?? 客户;
    const 表 = 联系人 ? "Contact" : "Customer";
    const 键 = `${表}:${目标?.id}`;
    if (!目标) { p.转备注.push({ id: String(m.id), customerId: String(m.customerId), 去处: "客户备注", 句: "", 新备注: "", 旧备注: null, 表: "Customer", 表id: "" }); continue; }
    const 句 = `Telegram：${String(m.value ?? "").trim()}`;
    const 旧 = 备注们.has(键) ? 备注们.get(键)! : 目标.remark;
    const 新 = (旧 ?? "").includes(句) ? (旧 ?? "") : 旧 && 旧.trim() ? `${旧.trim()}；${句}` : 句;
    备注们.set(键, 新);
    p.转备注.push({ id: String(m.id), customerId: String(m.customerId), 去处: 联系人 ? "联系人备注" : "客户备注", 句, 新备注: 新, 旧备注: 目标.remark, 表, 表id: String(目标.id) });
  }
  for (const [id, 名] of 字典项们) {
    if (一(`SELECT id FROM "EntDictItem" WHERE id = ? AND kind = 'contactKind' AND active = 1`, id)) p.字典.push(`${id}（${名}）`);
  }
  return p;
}

const 计数 = (p: 计划) => `${p.去重.length}/${p.转手机.length}/${p.转备注.length}`;
const 客户数 = (p: 计划) => new Set([...p.去重, ...p.转手机, ...p.转备注].map((x) => x.customerId)).size;

function 写入(p: 计划) {
  const 写日志 = db.prepare('INSERT INTO "AuditLog" (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  let 序 = 0;
  const 记 = (action: string, entity: string, entityId: string, 话: string, 附: Record<string, unknown>) =>
    写日志.run(`c${现在.toString(36)}${(序++).toString(36).padStart(5, "0")}${randomBytes(8).toString("hex")}`, 现在, OP!.id, OP!.name, action, entity, entityId,
      前缀件.加前缀(批次, 依据号, `[${件名}] ${话}`), JSON.stringify(前缀件.加键({ 脚本, 批次, 表: entity, 依据: 依据号, ...附 }, 批次, 依据号, { [entity]: entityId })));
  const 旧行 = (id: string) => 一(`SELECT * FROM "ContactMethod" WHERE id = ?`, id);
  for (const x of p.去重) {
    const 旧 = 旧行(x.id);
    if (Number((db.prepare(`DELETE FROM "ContactMethod" WHERE id = ? AND kind = 'whatsapp'`).run(x.id) as { changes: number | bigint }).changes) !== 1) throw new Error(`ContactMethod ${x.id} 删不到`);
    记("delete", "ContactMethod", x.id, `WhatsApp 去重（${x.因}）`, { 操作: "delete", 因: x.因, 旧 });
  }
  for (const x of p.转手机) {
    const 旧 = 旧行(x.id);
    const r = db.prepare(`UPDATE "ContactMethod" SET kind = 'phone', value = ?, "numberKey" = ?, "formatStatus" = ?, region = ? WHERE id = ? AND kind = 'whatsapp'`)
      .run(x.新.value, x.新.numberKey, x.新.formatStatus, x.新.region, x.id) as { changes: number | bigint };
    if (Number(r.changes) !== 1) throw new Error(`ContactMethod ${x.id} 改不到`);
    记("update", "ContactMethod", x.id, "WhatsApp 转手机号", { 操作: "update", 旧, 新: { kind: "phone", ...x.新 } });
  }
  for (const x of p.转备注) {
    const 旧 = 旧行(x.id);
    if (x.表id && x.新备注 !== (x.旧备注 ?? "")) {
      // 同一个备注上多条 Telegram：只在最后一条写（计划里已累加好），前面的条目 新备注 是中间态，写最终值时幂等
      db.prepare(`UPDATE "${x.表}" SET remark = ? WHERE id = ?`).run(x.新备注, x.表id);
      记("update", x.表, x.表id, `Telegram 账号转${x.去处}`, { 操作: "update", 旧: { remark: x.旧备注 }, 新: { remark: x.新备注 }, 来源行: x.id });
    }
    db.prepare(`DELETE FROM "ContactMethod" WHERE id = ? AND kind = 'telegram'`).run(x.id);
    记("delete", "ContactMethod", x.id, `Telegram 转${x.去处}后删除`, { 操作: "delete", 旧 });
  }
  for (const 项 of p.字典) {
    const id = 项.split("（")[0];
    db.prepare(`UPDATE "EntDictItem" SET active = 0 WHERE id = ? AND kind = 'contactKind'`).run(id);
    记("update", "EntDictItem", id, "号码类型停用", { 操作: "update", 旧: { active: true }, 新: { active: false } });
  }
}

const 说 = (s: string) => console.log(s);
说(`# ${件名} · ${写 ? "写" : "空跑（只读）"} · 北京 ${北京(现在)} · 操作人 ${OP!.name}（执行：${前缀件.执行}）· 依据 ${依据号}${写 ? ` · 批次 ${批次}` : ""}`);
let P: 计划;
if (!写) {
  P = 算计划();
} else {
  db.exec("BEGIN IMMEDIATE");
  try {
    P = 算计划();
    const 期望 = 期望参!;
    if (计数(P) !== 期望) throw new Error(`--expect ${期望} 和算出来的 ${计数(P)} 不一致（空跑之后库又变了？）整批不写`);
    写入(P);
    // 写后回读：不该剩的都没了
    const 剩 = Number(一(`SELECT count(*) n FROM "ContactMethod" WHERE kind IN ('whatsapp','telegram')`)!.n);
    if (剩 !== 0) throw new Error(`写完还剩 ${剩} 行 whatsapp / telegram`);
    const 日志 = 前缀件.核本批(db, 批次, 依据号, 现在);
    if (日志.错 !== 0) throw new Error(`本批日志前缀 / 键不对 ${日志.错} 条`);
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* 已回滚 */ }
    停(`出错，已回滚，库不变：${(e as Error).message}`);
  }
}
for (const x of P!.去重) 说(`${编号(一(`SELECT "customerNo" n FROM "Customer" WHERE id = ?`, x.customerId)?.n)}\t${写 ? "已" : "将"}去重\t${x.id}\t${x.因}`);
for (const x of P!.转手机) 说(`${编号(一(`SELECT "customerNo" n FROM "Customer" WHERE id = ?`, x.customerId)?.n)}\t${写 ? "已" : "将"}转手机\t${x.id}\t${x.新.formatStatus === "ok" ? "格式通过" : `格式未过（${x.新.formatStatus}，照转、只标）`}`);
for (const x of P!.转备注) 说(`${编号(一(`SELECT "customerNo" n FROM "Customer" WHERE id = ?`, x.customerId)?.n)}\t${写 ? "已" : "将"}转备注\t${x.id}\t${x.表id ? x.去处 : "（联系人和客户都找不到，只删行）"}`);
for (const d of P!.字典) 说(`字典\t${写 ? "已" : "将"}停用\t${d}`);
const 未过 = P!.转手机.filter((x) => x.新.formatStatus !== "ok").length;
const 已有 = P!.去重.filter((x) => x.因 === "同客户已有手机号");
说(`汇总：WhatsApp 去重 ${P!.去重.length} 条（其中同客户已有手机号 ${已有.length}），转手机号 ${P!.转手机.length} 条（其中格式未过 ${未过}），Telegram 转备注 ${P!.转备注.length} 条；涉及客户 ${客户数(P!)} 家；字典项停用 ${P!.字典.length} 个`);
说(`去重分原因：同客户已有手机号 ${已有.length}（其中仅靠带不带 86 的号键变体认成同号 ${已有.filter((x) => x.仅变体).length}）；同客户另一条 WhatsApp 同号只留一条 ${P!.去重.length - 已有.length}`);
说(`只报不拦：转成手机号后与别的客户手机号相同 ${P!.转手机.filter((x) => x.撞别家).length} 条（按号键比，不含已删客户；写入照转）`);
if (!写) 说(`写入时带：--expect ${计数(P!)}`);
说(写 ? `已写，批次 ${批次}；AuditLog 的 detail「旧」记着改前整行，要恢复照它回写` : "空跑结束，一行没写");
db.close();
