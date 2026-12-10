/**
 * 透支清零（E-771 第 3 条）——只在我方用，不随客户程序发。
 * 「只记账」切回正常扣点之前，把企业池的负余额补到 0（透支不收费、从 0 开始扣）。切换由换授权文件触发，所以由签发授权那一步手工跑。
 *
 *   node scripts/credit-zero-out.mjs --db <库文件路径> --dry [--license <授权文件>]
 *   node scripts/credit-zero-out.mjs --db <库文件路径> --key <请求号> --yes-normal-mode --expect <点数> [--operator <userId>] [--license <授权文件>]
 *   node scripts/credit-zero-out.mjs --db <库文件路径> --key <请求号> --undo        （撤回这次清零：删入账行、余额减回、写审计）
 *   （清零加 --again：库里已有未撤回的清零行时仍要再清一次才用；--undo 不用）
 *   （两条都可加 --json：输出一行 JSON 结果，给别的脚本 / 测试读）
 *
 * - 余额为负：入账一笔来源「透支清零」、金额 = 负数绝对值、备注「只记账期间透支不收费（E-771）；原值 N；清零时刻；来源」，余额回到 0；余额 ≥ 0 不动
 * - 写前备份：真写 / --undo 之前先 VACUUM INTO 一份 <库>.zero-out-<请求号>-<毫秒>.bak（只有确定要写才备份；备份失败就不写；--dry 不备份）
 * - 审计：入账、余额、审计三行在同一个事务里（AuditLog，action credit_zero_out / credit_zero_out_undo，detail 带原值），要么都在要么都没有
 * - --expect <点数>：真写必带——事务里读到的透支点数不等于它就拒绝（预演报多少点就填多少），防止预演之后余额又动了
 * - 注意：.bak 覆盖库文件会丢掉备份之后线上新写的数据，只作最后手段；--undo 不查冻结中，也不查授权，用之前自己确认
 * - 回滚：脚本在 COMMIT 前任何一步失败 = 整个事务回滚，库没有任何变化；已提交后发现不对，用 --undo（同一请求号）撤回；最坏情况停服务、用 .bak 覆盖库文件
 * - 分段：账户只有 pool 一行，一次清零就是 1 行入账 + 1 行余额 + 1 行审计，没有 IN 列表，不需要走 sql-chunk 分段
 * - 请求号（--key，默认 北京日期 YYYYMMDD）放进入账行的 id（透支清零-<请求号>），同一请求号只清一次；
 *   库里已有未撤回的「透支清零」入账行（不管哪个请求号）就报「已清过」+ 那次请求号、不动账（防止次日默认请求号把正常扣点阶段的负余额也补成 0）；确要再清一次才加 --again；撤回会删行，撤回后可重清
 * - 真写要带 --yes-normal-mode：表示新授权文件已换成正常扣点（点数只记账 = false）
 * - 读服务器授权文件，不验签，只防手滑：--license，否则 ENT_LICENSE_PATH → CRM_DATA_DIR/license.json → DATABASE_URL 所在目录/license.json（都没有再看 --db 旁边）。
 *   「点数只记账」仍为 true 就拒绝；按上面规则找不到文件不拦（仍要 --yes-normal-mode）；点了 --license 但文件不在、或文件读不懂，也拒绝
 * - --dry 输出「冻结中 N 笔 / M 点」（不写）。真跑时有冻结中就拒绝，提示等跑完
 * - 真写在 BEGIN IMMEDIATE 事务里（--dry 只读打开、不开事务、不占写锁），和线上进程的写互斥；--db 指向的文件不存在就拒绝（不凭空建库）
 * 规则和 src/lib/enterprise/credit.ts 的 透支清零 是同一套（tests/ent-credit-zero-out.test.ts 两边都测）
 * 退出码：0 成功（含不用清零 / 已清过）；2 用法不对，或拒绝（仍是只记账 / 有冻结中 / 授权文件读不懂）
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

export const 清零备注 = "只记账期间透支不收费（E-771）";
/** 和 src/lib/enterprise/credit.ts 的 清零备注全 同一个写法 */
export const 清零备注全 = (原值, 现在, 来源) => `${清零备注}；原值 ${原值}；清零时刻 ${new Date(现在).toISOString()}；来源 ${来源}`;
export const 清零行id = (请求号) => `透支清零-${请求号}`;

function 北京日期(现在 = Date.now()) {
  return new Date(现在 + 8 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "");
}

/** 授权文件位置。显式路径优先；其余和 src/lib/license.ts 的 授权文件路径 同一条，最后才看 --db 旁边 */
export function 授权文件在哪(db, 指定) {
  if (指定) return 指定;
  if (process.env.ENT_LICENSE_PATH) return process.env.ENT_LICENSE_PATH;
  if (process.env.CRM_DATA_DIR) return path.join(process.env.CRM_DATA_DIR, "license.json");
  const url = process.env.DATABASE_URL ?? "";
  const 库 = url.startsWith("file:") ? url.slice(5).split("?")[0] : "";
  if (库) return path.join(path.dirname(path.resolve(库)), "license.json");
  if (db) return path.join(path.dirname(path.resolve(db)), "license.json");
  return null;
}

/**
 * 不验签。外层 { 授权: "<JSON 字符串>", 签名 } 里只看 点数只记账 是不是 true。
 * 读不懂就抛，不当成「没文件」放过去。
 */
export function 授权只记账(文本) {
  let 外;
  try {
    外 = JSON.parse(文本);
  } catch {
    throw new Error("授权文件不是合法 JSON");
  }
  if (!外 || typeof 外 !== "object" || typeof 外.授权 !== "string") throw new Error("授权文件缺少「授权」字段");
  let 内;
  try {
    内 = JSON.parse(外.授权);
  } catch {
    throw new Error("授权内容不是合法 JSON");
  }
  if (!内 || typeof 内 !== "object" || typeof 内.点数只记账 !== "boolean") throw new Error("授权内容里「点数只记账」不是布尔值");
  return 内.点数只记账 === true;
}

function 看授权只记账(db, 指定) {
  const 路径 = 授权文件在哪(db, 指定);
  if (!路径) return false;
  if (!fs.existsSync(路径)) {
    if (指定) throw new Error(`授权文件不存在：${路径}`);
    return false;
  }
  return 授权只记账(fs.readFileSync(路径, "utf8"));
}

function 数冻结中(d) {
  const 行 = d.prepare('SELECT COUNT(*) AS "笔数", COALESCE(SUM("points"), 0) AS "点数" FROM "EntCreditHold" WHERE "status" = \'冻结中\'').get();
  return { 笔数: Number(行?.笔数 ?? 0), 点数: Number(行?.点数 ?? 0) };
}

/** 写前备份：另开连接 VACUUM INTO，不在事务里。失败抛错，调用方不写 */
function 备份库(db, 请求号, 现在) {
  const 备份 = `${db}.zero-out-${请求号}-${现在}.bak`;
  const d = new DatabaseSync(db);
  try {
    d.exec("PRAGMA busy_timeout = 5000");
    d.exec(`VACUUM INTO '${备份.replace(/'/g, "''")}'`);
  } catch (e) {
    // 失败留下的半截文件删掉，免得被当成可用备份
    try { fs.rmSync(备份, { force: true }); } catch { /* 删不掉就算了，错误照抛 */ }
    throw e;
  } finally {
    d.close();
  }
  return 备份;
}

/** 库里已有未撤回的「透支清零」入账行（撤回会删行）就返回那次的请求号；本请求号的行永远算（主键，--again 也不能重复）。--again 才放行别的请求号 */
function 找已清过(d, 请求号, again) {
  const 前缀 = 清零行id("");
  const 本 = d.prepare('SELECT "id" FROM "EntCreditGrant" WHERE "id" = ?').get(清零行id(请求号));
  if (本) return 请求号;
  if (again) return null;
  const 他 = d.prepare('SELECT "id" FROM "EntCreditGrant" WHERE "source" = \'透支清零\' ORDER BY "createdAt" DESC LIMIT 1').get();
  return 他 ? String(他.id).slice(前缀.length) : null;
}

function 写审计(d, { action, summary, detail, operator, 现在 }) {
  d.prepare('INSERT INTO "AuditLog" ("id","at","userId","userName","action","entity","entityId","summary","detail") VALUES (?,?,?,?,?,\'EntCreditAccount\',\'pool\',?,?)').run(randomUUID(), 现在, operator ?? "system", "透支清零", action, summary, JSON.stringify(detail));
}

/** 撤回一次清零（按请求号）。先备份，再在一个写事务里：删入账行、余额减回、写审计 */
export function 撤回({ db, key, operator, now = Date.now }) {
  if (!db || !fs.existsSync(db)) throw new Error("库文件不存在");
  if (!key || /\s/.test(key)) throw new Error("请求号不能为空、不能带空白");
  const 现在 = now();
  const 看 = new DatabaseSync(db, { readOnly: true });
  let 有;
  try {
    有 = 看.prepare('SELECT 1 FROM "EntCreditGrant" WHERE "id" = ? AND "source" = \'透支清零\'').get(清零行id(key));
  } finally {
    看.close();
  }
  if (!有) return { 状态: "没有这条", 请求号: key };
  const 备份 = 备份库(db, key, 现在);
  const d = new DatabaseSync(db);
  d.exec("PRAGMA busy_timeout = 5000");
  try {
    d.exec("BEGIN IMMEDIATE");
    try {
      const g = d.prepare('SELECT "points","note" FROM "EntCreditGrant" WHERE "id" = ? AND "source" = \'透支清零\'').get(清零行id(key));
      if (!g) {
        d.exec("ROLLBACK");
        return { 状态: "没有这条", 请求号: key, 备份 };
      }
      d.prepare('DELETE FROM "EntCreditGrant" WHERE "id" = ?').run(清零行id(key));
      d.prepare('UPDATE "EntCreditAccount" SET "balance" = "balance" - ?, "updatedAt" = ? WHERE "id" = \'pool\'').run(g.points, 现在);
      const a = d.prepare('SELECT "balance" FROM "EntCreditAccount" WHERE "id" = \'pool\'').get();
      写审计(d, { action: "credit_zero_out_undo", summary: `撤回透支清零，减回 ${g.points} 点`, detail: { 请求号: key, 点数: g.points, 撤回后余额: Number(a.balance), 来源: "脚本", 原备注: g.note }, operator, 现在 });
      d.exec("COMMIT");
      return { 状态: "已撤回", 请求号: key, 点数: Number(g.points), 余额: Number(a.balance), 备份 };
    } catch (e) {
      try { d.exec("ROLLBACK"); } catch { /* 已经回滚过 */ }
      throw e;
    }
  } finally {
    d.close();
  }
}

export function 清零({ db, key, operator, dry = false, 已换正常授权 = false, license, expect, again = false, now = Date.now, 备份后 }) {
  if (!db || !fs.existsSync(db)) throw new Error("库文件不存在");
  const 请求号 = key ?? 北京日期();
  if (!请求号 || /\s/.test(请求号)) throw new Error("请求号不能为空、不能带空白");
  if (!dry && !已换正常授权) throw new Error("真写要带 --yes-normal-mode（确认新授权文件已是正常扣点）；只想看用 --dry");
  if (expect !== undefined && !/^[1-9]\d*$/.test(String(expect))) throw new Error("--expect 要正整数（预演报多少点就填多少）");
  if (看授权只记账(db, license)) throw new Error("仍是只记账：授权文件里点数只记账还是 true，先换成正常扣点再清");
  const 现在 = now();
  let 备份;
  if (!dry) {
    // 只有确定要写才备份：已清过 / 不用清零 / 有冻结中都不产生备份文件。事务里还会再核一遍，这里只决定要不要备份
    const 看 = new DatabaseSync(db, { readOnly: true });
    let 要写;
    try {
      const 旧 = 找已清过(看, 请求号, again);
      const 余 = 看.prepare('SELECT "balance" FROM "EntCreditAccount" WHERE "id" = \'pool\'').get()?.balance ?? 0;
      要写 = !旧 && 余 < 0 && 数冻结中(看).笔数 === 0;
      if (要写 && expect === undefined) throw new Error("真写要带 --expect <点数>（先 --dry 看会补多少点）");
      if (要写 && Number(expect) !== -余) throw new Error(`--expect ${expect} 和实际透支 ${-余} 点不一致，这次没动账`);
    } finally {
      看.close();
    }
    if (要写) 备份 = 备份库(db, 请求号, 现在);
    if (要写 && 备份后) 备份后(备份); // 测试缝：模拟备份之后、事务之前余额又动了
  }
  // 空跑只读：只读打开、不开写事务，不占写锁（正式库上空跑不能让线上写入等）；真写才 BEGIN IMMEDIATE
  const d = new DatabaseSync(db, dry ? { readOnly: true } : {});
  d.exec("PRAGMA busy_timeout = 5000");
  try {
    if (!dry) d.exec("BEGIN IMMEDIATE");
    try {
      const 冻 = 数冻结中(d);
      const 旧 = 找已清过(d, 请求号, again);
      if (旧) {
        if (!dry) d.exec("ROLLBACK");
        return dry ? { 状态: "已清过", 请求号: 旧, 冻结中笔数: 冻.笔数, 冻结中点数: 冻.点数 } : { 状态: "已清过", 请求号: 旧 };
      }
      if (!dry && 冻.笔数 > 0) throw new Error(`冻结中 ${冻.笔数} 笔 / ${冻.点数} 点，等跑完再清，这次没动账`);
      const a = d.prepare('SELECT "balance" FROM "EntCreditAccount" WHERE "id" = \'pool\'').get();
      const 余 = a?.balance ?? 0;
      if (余 >= 0) {
        if (!dry) d.exec("ROLLBACK");
        return dry ? { 状态: "不用清零", 余额: 余, 冻结中笔数: 冻.笔数, 冻结中点数: 冻.点数 } : { 状态: "不用清零", 余额: 余 };
      }
      const 补 = -余;
      if (!dry && (expect === undefined || Number(expect) !== 补)) throw new Error(`--expect ${expect} 和实际透支 ${补} 点不一致，这次没动账`);
      if (dry) {
        return { 状态: "预演", 点数: 补, 冻结中笔数: 冻.笔数, 冻结中点数: 冻.点数 };
      }
      // 现在 是整数毫秒，和 Prisma 写 DateTime 的格式一样
      d.prepare('INSERT INTO "EntCreditGrant" ("id","accountId","points","source","note","operatorId","createdAt") VALUES (?,\'pool\',?,\'透支清零\',?,?,?)').run(清零行id(请求号), 补, 清零备注全(余, 现在, "脚本"), operator ?? null, 现在);
      d.prepare('UPDATE "EntCreditAccount" SET "balance" = "balance" + ?, "updatedAt" = ? WHERE "id" = \'pool\'').run(补, 现在);
      写审计(d, { action: "credit_zero_out", summary: `只记账切回正常扣点：透支 ${补} 点清零`, detail: { 请求号, 原值: 余, 补, 来源: "脚本" }, operator, 现在 });
      d.exec("COMMIT");
      return { 状态: "已清零", 点数: 补, 余额: 0, 备份 };
    } catch (e) {
      if (!dry) try { d.exec("ROLLBACK"); } catch { /* 已经回滚过，或事务没开成 */ }
      throw e;
    }
  } finally {
    d.close();
  }
}

function 冻结句(r) {
  if (typeof r.冻结中笔数 !== "number") return "";
  const 句 = `冻结中 ${r.冻结中笔数} 笔 / ${r.冻结中点数} 点`;
  return r.冻结中笔数 > 0 ? `${句}。有冻结中，等跑完再真跑` : 句;
}

function 参数(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, "");
    if (k === "dry" || k === "yes-normal-mode" || k === "json" || k === "undo" || k === "again") o[k] = true;
    else o[k] = argv[++i];
  }
  return o;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  try {
    const a = 参数(process.argv.slice(2));
    if (a.undo === true) {
      const u = 撤回({ db: a.db, key: a.key, operator: a.operator });
      console.log(a.json ? JSON.stringify(u) : u.状态 === "已撤回" ? `已撤回：补的 ${u.点数} 点已减回，余额现在 ${u.余额}。备份 ${u.备份}` : `没有这条清零（请求号 ${u.请求号}），没动账`);
      process.exit(0);
    }
    const r = 清零({ db: a.db, key: a.key, operator: a.operator, dry: a.dry === true, 已换正常授权: a["yes-normal-mode"] === true, license: a.license, expect: a.expect, again: a.again === true });
    const 冻 = 冻结句(r);
    const 说 = {
      已清零: `已清零：补 ${r.点数} 点，余额现在 0。备份 ${r.备份}`,
      预演: `预演：余额为负，真跑会补 ${r.点数} 点（没写）。${冻}`,
      不用清零: `不用清零：余额 ${r.余额}${冻 ? `。${冻}` : ""}`,
      已清过: `已清过（请求号 ${r.请求号}），没动账。确要再清一次请换 --key 并加 --again${冻 ? `。${冻}` : ""}`,
    };
    console.log(a.json ? JSON.stringify(r) : 说[r.状态]);
  } catch (e) {
    console.error(`清零失败：${e.message}`);
    process.exit(2);
  }
}
