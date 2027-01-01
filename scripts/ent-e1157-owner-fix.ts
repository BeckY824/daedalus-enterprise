/**
 * E-1157 ①④ 落库脚本：按回收的确认表（xlsx / csv；列：项目编号、客户编号、去向、接手人登录名、备注）把已分出、负责人不是销售的项目 / 客户逐条处理。
 * 背景：c2 上 120 个已分出项目、113 个客户挂在 2 位非销售名下（不变量「已分出的项目…负责人是销售」）。规矩与各去向做法见 src/lib/enterprise/owner-fix-e1157.ts 头注。
 *
 * 正式库写入：先报再写、写前整库备份、写后抽查、按批可回滚。
 *   - 先报再写：dry-run 的计数和校验汇总先给业务负责人抽查，她点头才 --apply。
 *   - 写前整库备份：拷 crm.db 连同 -wal / -shm（或 .backup），主回滚 = 还原这份备份。
 *   - 写后抽查：跑 check-owner-sales-only.mjs（只读）核违规数下降，并按 AuditLog 批次前缀抽几条。
 *   - 整批原子：所有校验（含订单阶段的默认拒绝）先做完，有一条错整批不写；通过后先把写前快照落盘（<批次>.rollback.json，0600），
 *     再把全部写入放进一个事务，任一条失败整批撤回；事务提交前把「这次增 / 删 / 改了哪些行」补进回滚文件。
 *   - 按批可回滚：回滚文件逐表（项目、客户、客户公海行、换负责人 / 节点 / 转让日志、组员、主题、待办、验证、培育计划等，清单见 owner-fix-snap.ts）还原，
 *     也还原 ② 时顺带转走的表外项目；只动这次写过的行；操作日志 AuditLog 保留（回滚另写一行）。
 *     回滚：npx tsx scripts/ent-e1157-owner-fix.ts --rollback <回滚文件> --basis E-1157 --操作人 <userId> --apply
 *
 * 用法（代码副本根目录，CRM_ENTERPRISE=1，DATABASE_URL 指向要处理的库）：
 *   npx tsx scripts/ent-e1157-owner-fix.ts <确认表.xlsx|csv> [<第二份>…] --basis E-1157 --操作人 <userId> --ids-out <清单.json> [--dry-run]     默认空跑，只出计数与校验，一行不写
 *   CONFIRM=yes npx tsx scripts/ent-e1157-owner-fix.ts <确认表…> --basis E-1157 --操作人 <userId> --ids-from <空跑的清单.json> --apply [--订单终止记=丢单|异常状态] [--订单退公海=允许] [--回滚文件目录 <目录>]
 * 订单阶段默认拒绝（业务负责人可能改口径：订单阶段只给 ②，或 ④ 记异常状态而非丢单）：
 *   ④ 无效结束 订单阶段：不给 --订单终止记 就是校验错「订单阶段此去向待业务负责人确认」；给了按所选写结局（原因固定「无效结束」）；
 *   ③ 退回公海 订单阶段：不给 --订单退公海=允许 同样校验错；给了也只放客户名下不止这一个项目的（客户只有这一个订单项目时整位客户会进客户公海，校验报错）。
 *   ④ 订单阶段选「异常状态」要同时给 --异常类别=<异常类别 id>（须存在且在用；同正常入口写类别、原因「无效结束」、节点变更留痕的类别），缺参 / 不在用报校验错。
 *   回滚：写入时回滚文件里也存了「写后」行；回滚前逐行比对「现在 == 写后」，有被改过的整批拒绝并列出（表:id）；--强制回滚 才跳过（默认不开；旧文件没有写后快照也要它）。
 *   参数写 --k=v 或 --k v 都行。
 * 输出只写项目 / 客户 id、计数，不写客户名、项目名、号码。校验有任何错 --apply 不写；去向没填的行跳过、单列计数。
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 读xlsx } from "@/lib/import/xlsx";
import { 读csv, 读确认行, 校验, 执行, 回滚, 拍计划, 订单终止记法们, type 确认行, type 校验错, type 订单终止记法 } from "@/lib/enterprise/owner-fix-e1157";
import type { 表快照, 改动 } from "@/lib/enterprise/owner-fix-snap";
import * as 前缀件 from "./ent-batch-audit-prefix";
import * as 差分件 from "./ent-batch-dry-diff";

const 开关 = ["--dry-run", "--apply", "--强制回滚"];
const 带值 = ["--basis", "--操作人", "--回滚文件目录", "--rollback", "--订单终止记", "--订单退公海", "--异常类别", "--ids-out", "--ids-from"];
// --k=v 拆成 --k v
const argv = process.argv.slice(2).flatMap((a) => (a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a]));

async function main() {
  // 核参数只认一个路径，确认表可以给多份：核对时只留第一份路径
  let 路径见过 = false;
  前缀件.核参数(argv.filter((a, i) => { if (a.startsWith("--") || (i > 0 && 带值.includes(argv[i - 1]))) return true; if (路径见过) return false; 路径见过 = true; return true; }), 开关, 带值);
  const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const 文件们 = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && 带值.includes(argv[i - 1])));
  const 写 = argv.includes("--apply");
  const 回滚文件 = 取("--rollback");
  if (写 && argv.includes("--dry-run")) { console.error("--apply 和 --dry-run 不能同时给"); process.exit(2); }
  if (写 && process.env.CONFIRM !== "yes") { console.error("写库要带 CONFIRM=yes（正式库写入：先报再写、写前整库备份）"); process.exit(2); }
  if (!process.env.CRM_ENTERPRISE) { console.error("只给企业版用：先设 CRM_ENTERPRISE=1"); process.exit(2); }
  const 依据 = 前缀件.取依据(argv);
  const 操作人id = 前缀件.取操作人(argv);
  const 终止记 = 取("--订单终止记") ?? null;
  if (终止记 && !(订单终止记法们 as readonly string[]).includes(终止记)) { console.error(`--订单终止记 只认：${订单终止记法们.join(" / ")}`); process.exit(2); }
  const 订单退公海值 = 取("--订单退公海");
  if (订单退公海值 != null && 订单退公海值 !== "允许") { console.error("--订单退公海 只认「允许」（不给 = 订单阶段退回公海默认拒绝）"); process.exit(2); }
  const 异常类别 = 取("--异常类别") ?? null;
  if (终止记 === "异常状态" && !异常类别) { console.error("--订单终止记=异常状态 要同时给 --异常类别=<类别 id>"); process.exit(2); }
  if (!回滚文件 && !文件们.length) { console.error("用法：<确认表…> --basis E-1157 --操作人 <userId> [--apply]"); process.exit(2); }
  // T-0581：空跑落「将处理的项目 ID」清单（--ids-out），--apply 带 --ids-from 比对；回滚不用
  const 清单出 = !回滚文件 && !写 ? 差分件.取清单路径(argv, "--ids-out") : undefined;
  const 清单入 = !回滚文件 && 写 ? 差分件.取清单路径(argv, "--ids-from") : undefined;
  const u = await prisma.user.findUnique({ where: { id: 操作人id }, select: { id: true, name: true, role: true } });
  if (!u) { console.error(`找不到操作人「${操作人id}」（--操作人 要填账号的 userId）`); process.exit(2); }
  const 批次 = `e1157-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;

  if (回滚文件) {
    const 文件 = JSON.parse(readFileSync(回滚文件, "utf8")) as { 前: 表快照; 改动: 改动 | null; 后?: 表快照 };
    const 数 = (m: Record<string, string[]> | undefined) => Object.values(m ?? {}).reduce((a, b) => a + b.length, 0);
    console.log(`回滚文件：${文件.改动 ? `增 ${数(文件.改动.增)} 行、删 ${数(文件.改动.删)} 行、改 ${数(文件.改动.改)} 行` : "没有改动记录（写入没走完），不能按它回滚"}`);
    if (!写) { console.log("空跑结束，一行没写（加 --apply 才还原）"); return; }
    console.log(`已还原 ${await 回滚(文件, { 操作人: u, 批次, 依据, 强制回滚: argv.includes("--强制回滚") })} 行，批次 ${批次}-rollback`);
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
  const v = await 校验(行们, prisma, { 订单终止记: 终止记 as 订单终止记法 | null, 订单退公海允许: 订单退公海值 === "允许", 异常类别 });
  错.push(...v.错);
  const 数 = new Map<string, number>();
  for (const x of v.计划) { const k = `${x.阶段}\t${x.去向}`; 数.set(k, (数.get(k) ?? 0) + 1); }
  console.log(`# E-1157 负责人落库 · ${写 ? "写" : "空跑（只读）"} · 批次 ${批次} · 操作人 ${u.name}（执行：${前缀件.执行}）· 依据 ${依据}`);
  console.log(`表内 ${行们.length} 行；可写 ${v.计划.length}；未填去向 ${v.未填}；校验错 ${错.length}`);
  console.log("阶段\t去向\t条数");
  for (const [k, n] of [...数].sort()) console.log(`${k}\t${n}`);
  console.log(`涉及客户 ${new Set(v.计划.map((x) => x.客户)).size} 位；其中客户在别的销售名下、只改项目不改客户 ${v.只改项目的客户.length} 位；订单阶段 ③④ ${v.计划.filter((x) => x.阶段 === "订单" && (x.去向 === "退回公海" || x.去向 === "无效结束")).length} 条（默认拒绝，要 --订单退公海=允许 / --订单终止记）`);
  for (const e of 错.slice(0, 200)) console.log(`错\t行${e.行号 ?? "—"}\t${e.项}\t${e.话}`);
  if (清单出) {
    const 清单 = 差分件.写ID清单(清单出, { 脚本: "ent-e1157-owner-fix.ts", 批次, 依据, 生成于: Date.now() }, v.计划.map((x) => x.项目));
    console.log(`将处理的项目 ID 清单（${清单.条数} 条）已写到 ${清单出}；--apply 时带 --ids-from 它`);
  }
  if (!写) { console.log(错.length ? "空跑结束：有校验错，修好再来（一行没写）" : "空跑结束，一行没写"); process.exitCode = 错.length ? 1 : 0; return; }
  if (错.length) { console.log("停：校验有错，整批不写"); process.exit(1); }
  try { 差分件.核对清单或抛(清单入!, "ent-e1157-owner-fix.ts", v.计划.map((x) => x.项目)); } catch (e) { console.log(`停：${(e as Error).message}。一行没写`); process.exit(1); }
  // 写前快照先落盘，再整批原子写入；事务提交前补进「增 / 删 / 改了哪些行」
  const 目录 = 取("--回滚文件目录") ?? ".";
  mkdirSync(目录, { recursive: true });
  const 回 = path.join(目录, `${批次}.rollback.json`);
  const 前 = await 拍计划(v.计划);
  writeFileSync(回, JSON.stringify({ 批次, 依据, 前, 改动: null }), { mode: 0o600 });
  const r = await 执行(v.计划, {
    操作人: u, 批次, 依据, 前,
    订单终止记: 终止记 as 订单终止记法 | null, 订单退公海允许: 订单退公海值 === "允许", 异常类别,
    落盘改动: (动, 后) => writeFileSync(回, JSON.stringify({ 批次, 依据, 前, 改动: 动, 后 }), { mode: 0o600 }),
  });
  if (r.败.length) {
    console.log(`整批未写（已撤回）；回滚文件 ${回} 里没有改动记录，可删`);
    for (const b of r.败) console.log(`败\t${b.项目}\t${b.话}`);
    process.exitCode = 1;
    return;
  }
  console.log(`已写 ${r.成} 条（一个事务）；其中只改项目 ${r.只改项目} 条；改了项目负责人但未发通知 ${r.通知未发} 条；回滚文件 ${回}`);
}
main().finally(() => prisma.$disconnect());
