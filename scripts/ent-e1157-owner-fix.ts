/**
 * E-1157 ①④ 落库脚本：按回收的确认表（xlsx / csv；列：项目编号、客户编号、去向、接手人登录名、备注）把已分出、负责人不是销售的项目 / 客户逐条处理。
 * 背景：c2 上 120 个已分出项目、113 个客户挂在 2 位非销售名下（不变量「已分出的项目…负责人是销售」）。规矩与各去向做法见 src/lib/enterprise/owner-fix-e1157.ts 头注。
 *
 * 正式库写入：先报再写、写前整库备份、写后抽查、按批可回滚。
 *   - 先报再写：dry-run 的计数和校验汇总先给业务负责人抽查，她点头才 --apply。
 *   - 写前整库备份：拷 crm.db 连同 -wal / -shm（或 .backup），主回滚 = 还原这份备份。
 *   - 写后抽查：跑 check-owner-sales-only.mjs（只读）核违规数下降，并按 AuditLog 批次前缀抽几条。
 *   - 按批可回滚：--apply 会写回滚文件 <批次>.rollback.json（项目的负责人 / 公海 / 结局 / 节点、客户的负责人旧值）；
 *     回滚：npx tsx scripts/ent-e1157-owner-fix.ts --rollback <回滚文件> --basis E-1157 --操作人 <userId> --apply（只还这几格，待办 / 提成 / 通知不还）。
 *
 * 用法（代码副本根目录，CRM_ENTERPRISE=1，DATABASE_URL 指向要处理的库）：
 *   npx tsx scripts/ent-e1157-owner-fix.ts <确认表.xlsx|csv> [<第二份>…] --basis E-1157 --操作人 <userId> [--dry-run]     默认空跑，只出计数与校验，一行不写
 *   CONFIRM=yes npx tsx scripts/ent-e1157-owner-fix.ts <确认表…> --basis E-1157 --操作人 <userId> --apply [--含订单直写] [--回滚文件目录 <目录>]
 * --含订单直写：订单阶段的 ③（现有退公海函数只许线索 / 商机）和 ④（字典里丢单只在商机阶段点）要走本脚本的直写，没带这个开关订单阶段这两种去向一律不写、报「败」。
 * 输出只写项目 / 客户 id、计数，不写客户名、项目名、号码。校验有任何错 --apply 不写；去向没填的行跳过、单列计数。
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 读xlsx } from "@/lib/import/xlsx";
import { 读csv, 读确认行, 校验, 执行, 回滚, type 确认行, type 校验错, type 快照项 } from "@/lib/enterprise/owner-fix-e1157";
import * as 前缀件 from "./ent-batch-audit-prefix";

const 开关 = ["--dry-run", "--apply", "--含订单直写"];
const 带值 = ["--basis", "--操作人", "--回滚文件目录", "--rollback"];
const argv = process.argv.slice(2);

async function main() {
  前缀件.核参数(argv, 开关, 带值);
  const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const 文件们 = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && 带值.includes(argv[i - 1])));
  const 写 = argv.includes("--apply");
  const 回滚文件 = 取("--rollback");
  if (写 && argv.includes("--dry-run")) { console.error("--apply 和 --dry-run 不能同时给"); process.exit(2); }
  if (写 && process.env.CONFIRM !== "yes") { console.error("写库要带 CONFIRM=yes（正式库写入：先报再写、写前整库备份）"); process.exit(2); }
  if (!process.env.CRM_ENTERPRISE) { console.error("只给企业版用：先设 CRM_ENTERPRISE=1"); process.exit(2); }
  const 依据 = 前缀件.取依据(argv);
  const 操作人id = 前缀件.取操作人(argv);
  if (!回滚文件 && !文件们.length) { console.error("用法：<确认表…> --basis E-1157 --操作人 <userId> [--apply]"); process.exit(2); }
  const u = await prisma.user.findUnique({ where: { id: 操作人id }, select: { id: true, name: true, role: true } });
  if (!u) { console.error(`找不到操作人「${操作人id}」（--操作人 要填账号的 userId）`); process.exit(2); }
  const 批次 = `e1157-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;

  if (回滚文件) {
    const 快照 = (JSON.parse(readFileSync(回滚文件, "utf8")) as { 快照: 快照项[] }).快照;
    console.log(`回滚文件：项目 ${快照.filter((s) => s.种 === "项目").length} 个、客户 ${快照.filter((s) => s.种 === "客户").length} 位`);
    if (!写) { console.log("空跑结束，一行没写（加 --apply 才还原）"); return; }
    console.log(`已还原 ${await 回滚(快照, { 操作人: u, 批次, 依据 })} 项，批次 ${批次}-rollback`);
    return;
  }

  const 行们: 确认行[] = [];
  const 错: 校验错[] = [];
  for (const f of 文件们) {
    const 表 = /\.csv$/i.test(f) ? 读csv(readFileSync(f, "utf8")) : 读xlsx(new Uint8Array(readFileSync(f)));
    const r = 读确认行(表);
    行们.push(...r.行);
    错.push(...r.错.map((e) => ({ ...e, 项: `${path.basename(f)}·${e.项}` })));
  }
  const v = await 校验(行们);
  错.push(...v.错);
  const 数 = new Map<string, number>();
  for (const x of v.计划) { const k = `${x.阶段}\t${x.去向}`; 数.set(k, (数.get(k) ?? 0) + 1); }
  console.log(`# E-1157 负责人落库 · ${写 ? "写" : "空跑（只读）"} · 批次 ${批次} · 操作人 ${u.name}（执行：${前缀件.执行}）· 依据 ${依据}`);
  console.log(`表内 ${行们.length} 行；可写 ${v.计划.length}；未填去向 ${v.未填}；校验错 ${错.length}`);
  console.log("阶段\t去向\t条数");
  for (const [k, n] of [...数].sort()) console.log(`${k}\t${n}`);
  console.log(`涉及客户 ${new Set(v.计划.map((x) => x.客户)).size} 位；订单阶段 ③④（要 --含订单直写）${v.计划.filter((x) => x.阶段 === "订单" && (x.去向 === "退回公海" || x.去向 === "无效结束")).length} 条`);
  for (const e of 错.slice(0, 200)) console.log(`错\t行${e.行号 ?? "—"}\t${e.项}\t${e.话}`);
  if (!写) { console.log(错.length ? "空跑结束：有校验错，修好再来（一行没写）" : "空跑结束，一行没写"); process.exitCode = 错.length ? 1 : 0; return; }
  if (错.length) { console.log("停：校验有错，整批不写"); process.exit(1); }
  const r = await 执行(v.计划, { 操作人: u, 批次, 依据, 含订单直写: argv.includes("--含订单直写") });
  const 目录 = 取("--回滚文件目录") ?? ".";
  mkdirSync(目录, { recursive: true });
  const 回 = path.join(目录, `${批次}.rollback.json`);
  writeFileSync(回, JSON.stringify({ 批次, 依据, 快照: r.快照 }), { mode: 0o600 });
  console.log(`已写 ${r.成} 条；失败 ${r.败.length} 条；回滚文件 ${回}`);
  for (const b of r.败) console.log(`败\t${b.项目}\t${b.话}`);
  process.exitCode = r.败.length ? 1 : 0;
}
main().finally(() => prisma.$disconnect());
