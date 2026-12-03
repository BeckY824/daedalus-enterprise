/**
 * 透支清零（E-771 第 3 条）——只在我方用，不随客户程序发。
 * 「只记账」切回正常扣点之前，把企业池的负余额补到 0（透支不收费、从 0 开始扣）。切换由换授权文件触发，所以由签发授权那一步手工跑。
 *
 *   node scripts/credit-zero-out.mjs --db <库文件路径> --dry                                  只看：余额多少、会补多少点，不写
 *   node scripts/credit-zero-out.mjs --db <库文件路径> --key <请求号> --yes-normal-mode [--operator <userId>]
 *   （两条都可加 --json：输出一行 JSON 结果，给别的脚本 / 测试读）
 *
 * - 余额为负：入账一笔来源「透支清零」、金额 = 负数绝对值、备注「只记账期间透支不收费（E-771）」，余额回到 0；余额 ≥ 0 不动
 * - 请求号（--key，默认 北京日期 YYYYMMDD）放进入账行的 id（透支清零-<请求号>），同一请求号只清一次；再跑一遍报「已清过」不动账
 * - 真写要带 --yes-normal-mode：表示新授权文件已换成正常扣点（点数只记账 = false）；脚本自己不验签，这一句是人的确认
 * - 写在 BEGIN IMMEDIATE 事务里，和线上进程的写互斥；--db 指向的文件不存在就拒绝（不凭空建库）
 * 规则和 src/lib/enterprise/credit.ts 的 透支清零 是同一套（tests/ent-credit-zero-out.test.ts 两边都测）
 * 退出码：0 成功（含不用清零 / 已清过）；2 用法不对
 */
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

export const 清零备注 = "只记账期间透支不收费（E-771）";
export const 清零行id = (请求号) => `透支清零-${请求号}`;

function 北京日期(现在 = Date.now()) {
  return new Date(现在 + 8 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "");
}

export function 清零({ db, key, operator, dry = false, 已换正常授权 = false }) {
  if (!db || !fs.existsSync(db)) throw new Error("库文件不存在");
  const 请求号 = key ?? 北京日期();
  if (!请求号 || /\s/.test(请求号)) throw new Error("请求号不能为空、不能带空白");
  if (!dry && !已换正常授权) throw new Error("真写要带 --yes-normal-mode（确认新授权文件已是正常扣点）；只想看用 --dry");
  const d = new DatabaseSync(db);
  d.exec("PRAGMA busy_timeout = 5000");
  try {
    d.exec("BEGIN IMMEDIATE");
    try {
      const 旧 = d.prepare('SELECT 1 FROM "EntCreditGrant" WHERE "id" = ?').get(清零行id(请求号));
      if (旧) { d.exec("ROLLBACK"); return { 状态: "已清过", 请求号 }; }
      const a = d.prepare('SELECT "balance" FROM "EntCreditAccount" WHERE "id" = \'pool\'').get();
      const 余 = a?.balance ?? 0;
      if (余 >= 0) { d.exec("ROLLBACK"); return { 状态: "不用清零", 余额: 余 }; }
      const 补 = -余;
      if (dry) { d.exec("ROLLBACK"); return { 状态: "预演", 点数: 补 }; }
      const 现在 = Date.now(); // 整数毫秒，和 Prisma 写 DateTime 的格式一样
      d.prepare('INSERT INTO "EntCreditGrant" ("id","accountId","points","source","note","operatorId","createdAt") VALUES (?,\'pool\',?,\'透支清零\',?,?,?)').run(清零行id(请求号), 补, 清零备注, operator ?? null, 现在);
      d.prepare('UPDATE "EntCreditAccount" SET "balance" = "balance" + ?, "updatedAt" = ? WHERE "id" = \'pool\'').run(补, 现在);
      d.exec("COMMIT");
      return { 状态: "已清零", 点数: 补, 余额: 0 };
    } catch (e) {
      try { d.exec("ROLLBACK"); } catch {}
      throw e;
    }
  } finally {
    d.close();
  }
}

function 参数(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, "");
    if (k === "dry" || k === "yes-normal-mode" || k === "json") o[k] = true;
    else o[k] = argv[++i];
  }
  return o;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  try {
    const a = 参数(process.argv.slice(2));
    const r = 清零({ db: a.db, key: a.key, operator: a.operator, dry: a.dry === true, 已换正常授权: a["yes-normal-mode"] === true });
    const 说 = { 已清零: `已清零：补 ${r.点数} 点，余额现在 0`, 预演: `预演：余额为负，真跑会补 ${r.点数} 点（没写）`, 不用清零: `不用清零：余额 ${r.余额}`, 已清过: `已清过（请求号 ${r.请求号}），没动账` };
    console.log(a.json ? JSON.stringify(r) : 说[r.状态]);
  } catch (e) {
    console.error(`清零失败：${e.message}`);
    process.exit(2);
  }
}
