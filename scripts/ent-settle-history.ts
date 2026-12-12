/**
 * 金额第一刀·结算金额历史迁移（1212A-67E，拆单第 5 节）。规则、分档、撤回条件见 src/lib/project/settle-history.ts 头注。
 * 默认只数不写（不改库、不落文件）。输出只有条数和项目 id，不写名称、号码、具体金额（金额只报合计差）。
 *
 * 用法（代码副本根目录，CRM_ENTERPRISE=1，DATABASE_URL 指向要处理的库）：
 *   只数：   npx tsx scripts/ent-settle-history.ts
 *   写入：   CONFIRM=yes npx tsx scripts/ent-settle-history.ts --apply --basis E-1250 --操作人 <userId> --list <改前名单路径> \
 *              --expect-total N --expect-confirmed N --expect-currency N --expect-pending N
 *            四个期望数（总数 / 已确认 / 待确认·币种不同 / 待确认）一个都不能少，和实际对不上就停、什么都不写；名单文件权限 600、已存在不覆盖。
 *            整批一个事务，任一行写的当时已变就整批回滚。重跑：已写过的不在范围里，重跑 = 0 条（期望数写 0）。
 *   撤回只数：npx tsx scripts/ent-settle-history.ts --revert <名单文件>
 *   撤回：   CONFIRM=yes npx tsx scripts/ent-settle-history.ts --revert <名单文件> --apply --basis E-1250 --操作人 <userId>
 *            只撤来源仍是历史迁移、结算各列和写入时一模一样的行；财务改过 / 确认过 / 被撤销确认的、迁移之后固定了提成的、项目已不在的跳过并分类列出条数和 id。
 * 不碰提成：不写 EntCommission，不触发固定。
 */
import { prisma } from "@/lib/prisma";
import { 跑迁移, 跑撤回 } from "@/lib/project/settle-history-run";
import { 档们 } from "@/lib/project/settle-history";
import * as 前缀件 from "./ent-batch-audit-prefix";
import { randomBytes } from "node:crypto";

const 开关 = ["--apply"];
const 带值 = ["--basis", "--操作人", "--list", "--revert", "--expect-total", "--expect-confirmed", "--expect-currency", "--expect-pending"];
const argv = process.argv.slice(2).flatMap((a) => (a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a]));
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 数字 = (k: string): number | undefined => {
  const v = 取(k);
  if (v === undefined) return undefined;
  if (!/^\d+$/.test(v)) { console.error(`${k} 要写非负整数`); process.exit(2); }
  return Number(v);
};

async function main() {
  前缀件.核参数(argv, 开关, 带值);
  if (!process.env.CRM_ENTERPRISE) { console.error("只给企业版用：先设 CRM_ENTERPRISE=1"); process.exit(2); }
  const 写 = argv.includes("--apply");
  if (写 && process.env.CONFIRM !== "yes") { console.error("写库要带 CONFIRM=yes（正式库写入：先报再写、写前整库备份）"); process.exit(2); }
  const 现在 = new Date();
  let 操作 = undefined as { id: string; name: string } | undefined;
  let 依据 = "";
  if (写) {
    依据 = 前缀件.取依据(argv);
    const id = 前缀件.取操作人(argv);
    const u = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!u) { console.error(`找不到操作人「${id}」（--操作人 要填账号的 userId）`); process.exit(2); }
    操作 = u;
  }
  const 批次 = `settle-hist-${现在.toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;
  const 写法 = 依据 ? {
    加前缀: (s: string) => 前缀件.加前缀(批次, 依据, s),
    加详情: (d: Record<string, unknown>, id: string) => 前缀件.加键(d, 批次, 依据, { Project: id }),
  } : undefined;

  const 名单 = 取("--revert");
  if (名单) {
    const r = await 跑撤回({ 现在, 名单路径: 名单, apply: 写, 批次, 依据, 操作, 写法 });
    if (r.状态 === "停") { console.log(`停：${r.原因.join("；")}`); process.exitCode = 1; return; }
    console.log(`# 结算历史迁移撤回 · ${写 ? "写" : "只数（一行没写）"}${写 ? ` · 批次 ${批次}` : ""}`);
    console.log(r.状态 === "已撤" ? `已撤 ${r.撤了} 条` : `可撤 ${r.可撤} 条`);
    for (const [k, n] of Object.entries(r.跳过)) console.log(`跳过\t${k}\t${n}`);
    for (const s of r.跳过ids.filter((x) => x.原因 !== "已是改前")) console.log(`跳过项\t${s.id}\t${s.原因}`);
    return;
  }

  const 期 = { 总: 数字("--expect-total"), 已确认: 数字("--expect-confirmed"), 币种不同: 数字("--expect-currency"), 待确认: 数字("--expect-pending") };
  const 期全 = Object.values(期).every((v) => v !== undefined);
  const r = await 跑迁移({
    现在, apply: 写, 期望: 期全 ? (期 as { 总: number; 已确认: number; 币种不同: number; 待确认: number }) : undefined,
    名单路径: 取("--list"), 批次, 依据, 操作, 写法,
  });
  console.log(`# 结算历史迁移 · ${r.状态 === "已写" ? `写 · 批次 ${批次}` : r.状态 === "停" ? "停（什么都没写）" : "只数（一行没写）"}`);
  console.log(`范围内 ${r.数.总} 条；排掉「历史成交・无合同」${r.数.排掉老单} 条`);
  for (const d of 档们) console.log(`档\t${d}\t${r.数.档数[d]}`);
  console.log(`已确认档 合同金额合计 − 结算金额合计 = ${r.数.已确认档合同减结算}（同币种）`);
  if (r.状态 === "停") { for (const l of r.原因) console.log(l); process.exitCode = 1; return; }
  if (r.状态 === "已写") {
    console.log(`已写 ${r.写了} 条（一个事务）；回读不一致 ${r.回读不符.length} 条${r.名单路径 ? `；改前名单 ${r.名单路径}（权限 600）` : "；0 条，没落名单"}`);
    for (const id of r.回读不符) console.log(`回读不符\t${id}`);
    if (r.回读不符.length) process.exitCode = 1;
  }
}
main().finally(() => prisma.$disconnect());
