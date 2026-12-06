/**
 * 充值码签发（P2-L1 阶段 3）——只在我方用，不随客户程序发。
 *
 *   node scripts/credit-code-issue.mjs --db <库文件路径> --points <点数> --days <有效天数> [--count <张数，默认 1>]
 *
 * - 码是随机的（16 位，去掉 0/O/1/I，4-4-4-4 分组），明文只在标准输出打印这一次，库里只写 sha256；丢了只能作废重发
 * - 哈希写法和 src/lib/enterprise/credit.ts 的 码哈希 一样：去空格、横线、转大写，sha256 十六进制（tests/ent-credit-code.test.ts 钉着两边一致）
 * - 先在一个事务里全写完再打印，写失败一张都不打印；--db 指向的文件不存在就拒绝（不凭空建库）
 * 退出码：0 成功；2 用法不对
 */
import { createHash, randomInt } from "node:crypto";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const 字符 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function 码哈希(码) {
  return createHash("sha256").update(码.replace(/[\s-]/g, "").toUpperCase()).digest("hex");
}

export function 生成码() {
  let s = "";
  for (let i = 0; i < 16; i++) s += 字符[randomInt(字符.length)];
  return s.match(/.{4}/g).join("-");
}

function 参数(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) o[argv[i].replace(/^--/, "")] = argv[i + 1];
  return o;
}

export function 签发({ db, points, days, count = 1 }) {
  if (!Number.isSafeInteger(points) || points <= 0 || points > 1_000_000) throw new Error("点数要 1 ~ 1000000 的整数");
  if (!Number.isSafeInteger(days) || days <= 0 || days > 3650) throw new Error("有效天数要 1 ~ 3650 的整数");
  if (!Number.isSafeInteger(count) || count <= 0 || count > 1000) throw new Error("张数要 1 ~ 1000 的整数");
  if (!db || !fs.existsSync(db)) throw new Error("库文件不存在");
  const 到期 = Date.now() + days * 86400_000; // 整数毫秒，和 Prisma 自己写 DateTime 的格式一样
  const d = new DatabaseSync(db);
  d.exec("PRAGMA busy_timeout = 5000"); // 别的进程正写库时等最多 5 秒，不直接报 database is locked
  const 码们 = [];
  try {
    d.exec("BEGIN IMMEDIATE");
    const ins = d.prepare('INSERT INTO "EntCreditCode" ("id","codeHash","points","expiresAt","status") VALUES (?,?,?,?,\'未用\')');
    for (let i = 0; i < count; i++) {
      const 码 = 生成码();
      ins.run(randomUUID(), 码哈希(码), points, 到期);
      码们.push(码);
    }
    d.exec("COMMIT");
  } catch (e) {
    try { d.exec("ROLLBACK"); } catch {}
    throw e;
  } finally {
    d.close();
  }
  return { 码们, 到期 };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  try {
    const a = 参数(process.argv.slice(2));
    const r = 签发({ db: a.db, points: Number(a.points), days: Number(a.days), count: a.count === undefined ? 1 : Number(a.count) });
    console.log(`有效期至 ${new Date(r.到期).toISOString()}，每张 ${a.points} 点。明文只显示这一次：`);
    for (const c of r.码们) console.log(c);
  } catch (e) {
    console.error(`签发失败：${e.message}`);
    process.exit(2);
  }
}
