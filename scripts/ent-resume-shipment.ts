/**
 * T-1870 停付费恢复：补发货单（02-开发与发版/停付费恢复步骤.md 第三节 1）。只建单，不发通知。
 * 先去掉 CRM_PACKS_PAUSED 里的「财务」（停着写不进去）。输出只有项目编号和笔数。
 *
 * 用法（--from / --to = 停用、恢复时刻，毫秒时间戳；库由 DATABASE_URL 指定）：
 *   空跑（默认，一行不写）：CRM_ENTERPRISE=1 DATABASE_URL=file:<库路径> npx tsx scripts/ent-resume-shipment.ts --from <毫秒> --to <毫秒>
 *   写：同上加 --write --approver <批准人> --basis <E-编号> [--backup-dir <目录>]
 * 写前自动整库备份；一单一个事务、一条操作日志（detail 带批次号）。写到一半出错：已写的按批次号认，再跑只补剩下的。
 */
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { prisma } from "@/lib/prisma";
import { 载入能力开关 } from "@/lib/capability-store";
import { 包停了 } from "@/lib/packs-off";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 查补发货单, 补一张发货单 } from "@/packs/finance/lib/board/resume-shipment";
import * as 前缀件 from "./ent-batch-audit-prefix";

const argv = process.argv.slice(2);
const 带值参数 = ["--from", "--to", "--approver", "--basis", "--backup-dir"];
前缀件.核参数(argv, ["--write"], 带值参数);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1]?.trim() : undefined; };
const 用错 = (m: string): never => { console.error(`${m}，不跑（什么都没写）`); process.exit(2); };
for (const k of 带值参数) if (argv.includes(k) && (!取(k) || 取(k)!.startsWith("--"))) 用错(`参数「${k}」缺值`);
if (argv.some((a, i) => !a.startsWith("--") && !带值参数.includes(argv[i - 1]))) 用错("有多出来的参数（库用 DATABASE_URL 指定）");
for (const k of ["--from", "--to"]) if (!/^\d{13}$/.test(取(k) ?? "")) 用错(`要带 ${k} <毫秒时间戳>`);
const 停用 = new Date(Number(取("--from"))), 恢复 = new Date(Number(取("--to")));
if (停用 >= 恢复) 用错("--from 要早于 --to");
const 要写 = argv.includes("--write"), 批准人 = 取("--approver");
if (要写 && !批准人) 用错("写入要带 --approver <批准人>");
const 依据 = 要写 ? 前缀件.取依据(argv) : "";
if (!process.env.CRM_ENTERPRISE || !process.env.DATABASE_URL?.startsWith("file:")) 用错("要同时设 CRM_ENTERPRISE=1 和 DATABASE_URL=file:<库路径>");

const 批次 = `resume-shipment-${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, "")}-${randomBytes(3).toString("hex")}`;

async function main(): Promise<number> {
  await 载入能力开关();
  const 名单 = await 查补发货单(停用, 恢复);
  console.log(`要补发货单 ${名单.补单.length} 单`);
  for (const id of 名单.补单) console.log(`  ${id}`);
  console.log(`停用前就在这里（停用期间没走进生产备货，不补）${名单.停用前就在.length} 单`);
  for (const id of 名单.停用前就在) console.log(`  ${id}`);
  console.log(`停用期间走过生产备货、交财务按「开通前已发货」处理（不补单）${名单.交财务.length} 单`);
  for (const id of 名单.交财务) console.log(`  ${id}`);
  const 不能写 = !财务板块开着() ? "财务板块没开" : 包停了("财务") ? "财务还停着（CRM_PACKS_PAUSED）" : "";
  if (!要写) {
    console.log(`空跑，什么都没写${不能写 ? `；注意：现在${不能写}，写不了` : ""}`);
    return 0;
  }
  if (不能写) { console.log(`停：${不能写}，什么都没写`); return 1; }
  if (!名单.补单.length) { console.log("没有要写的"); return 0; }

  const 库 = process.env.DATABASE_URL!.slice("file:".length).split("?")[0];
  const 目录 = 取("--backup-dir") ?? dirname(库);
  mkdirSync(目录, { recursive: true });
  const 备份 = join(目录, `${basename(库)}.before-${批次}.db`);
  await prisma.$executeRawUnsafe(`VACUUM INTO '${备份.replace(/'/g, "''")}'`);
  console.log(`已备份 → ${备份}\n批次号：${批次}`);

  const 写了: string[] = [];
  for (const projectId of 名单.补单) {
    const 单 = await 补一张发货单(projectId, 停用, 恢复, (d) => ({
      userId: "system", userName: "Becky（服务方）", action: "create", entity: "Project", entityId: d.projectId,
      summary: 前缀件.加前缀(批次, 依据, `停付费恢复补发货单（${批准人} 批准）`),
      detail: JSON.stringify(前缀件.加键({
        批准人, 发货单: d.shipmentId, seq: d.seq, 改前: null, 改后: d.status,
        ...(d.清了备货状态 ? { 备货状态: "已备货 → 空" } : {}),
        说明: "服务方按客户方批准与指令执行，服务方账号本身没有正式库管理员权限", 备份: basename(备份),
      }, 批次, 依据)),
    }));
    if (单) 写了.push(单.shipmentId);
  }
  // 读回：本批日志条数 = 建的单数，名单清零
  const 日志数 = await prisma.auditLog.count({ where: { entity: "Project", userId: "system", detail: { contains: JSON.stringify(批次) } } });
  const 剩 = (await 查补发货单(停用, 恢复)).补单.length;
  console.log(`写完 ${写了.length} 单；读回：日志 ${日志数} 条，还要补 ${剩} 单`);
  if (日志数 !== 写了.length || 剩) { console.log("停：读回对不上，按批次号核"); return 1; }
  return 0;
}
main().then((码) => process.exit(码), (e) => { console.error(`停：出错（批次号 ${批次}，已写的按它认，再跑接着补）：${e instanceof Error ? e.message : e}`); process.exit(1); });
