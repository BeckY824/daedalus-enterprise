/**
 * T-1870 停付费恢复：停用期间进订单的单补赢单日汇率、补固定提成（02-开发与发版/停付费恢复步骤.md 第三节）。
 * 先去掉 CRM_PACKS_PAUSED 里的「财务」（停着写不进去）。输出只有项目编号、笔数、金额合计。
 *
 * 用法（--from / --to = 停用、恢复时刻，毫秒时间戳；库由 DATABASE_URL 指定）：
 *   空跑（默认，一行不写）：CRM_ENTERPRISE=1 DATABASE_URL=file:<库路径> npx tsx scripts/ent-resume-commission.ts --from <毫秒> --to <毫秒>
 *   写：同上加 --write --approver <批准人> --basis <E-编号> [--backup-dir <目录>]
 * 写前自动整库备份；一个项目一条操作日志（detail 带批次号；取到汇率时系统自动固定的那条沿用原写法，不带批次号）。写到一半出错：再跑只补剩下的。
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { prisma } from "@/lib/prisma";
import { 载入能力开关 } from "@/lib/capability-store";
import { 包停了 } from "@/lib/packs-off";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 查补提成, 写补提成 } from "@/packs/finance/lib/board/resume-commission";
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

const 批次 = `resume-commission-${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, "")}-${randomBytes(3).toString("hex")}`;

const 合计话 = (行: { 合计: number; 币种: string }[]) => {
  const 和 = new Map<string, number>();
  for (const r of 行) 和.set(r.币种, (和.get(r.币种) ?? 0) + Math.round(r.合计 * 100));
  return [...和].sort().map(([币, 分]) => `${币} ${(分 / 100).toFixed(2)}`).join("、") || "0";
};
const 列 = (题: string, ids: string[]) => { console.log(`${题} ${ids.length} 单`); for (const id of ids) console.log(`  ${id}`); };
const 归月话 = "固定时刻是补跑这一刻：提成算在补跑这个月，请财务认";

async function main(): Promise<number> {
  await 载入能力开关();
  const 名单 = await 查补提成(停用, 恢复);
  const 能 = 名单.进订单.flatMap((r) => ("合计" in r ? [r] : []));
  console.log(`停用期间进订单、没固定提成 ${名单.进订单.length} 单；按现在的数能固定 ${能.length} 单，合计 ${合计话(能)}`);
  for (const r of 名单.进订单) {
    const 注 = r.缺汇率.length ? `；缺汇率 ${r.缺汇率.join("、")}，写入时补取${"因" in r ? "后可能固定得了" : ""}` : "";
    console.log(`  ${r.projectId} ${"因" in r ? `固定不了：${r.因}` : `能固定 ${r.币种} ${r.合计}`}${注}`);
  }
  列("停用前就没固定的（不动）", 名单.停用前);
  if (!回款汇率开着()) console.log("回款汇率没开，补汇率这一步整个跳过");
  console.log(归月话);
  const 不能写 = !财务板块开着() ? "财务板块没开" : 包停了("财务") ? "财务还停着（CRM_PACKS_PAUSED）" : "";
  if (!要写) {
    console.log(`空跑，什么都没写${不能写 ? `；注意：现在${不能写}，写不了` : ""}`);
    return 0;
  }
  if (不能写) { console.log(`停：${不能写}，什么都没写`); return 1; }
  if (!名单.进订单.some((r) => "合计" in r || r.缺汇率.length)) { console.log("没有要写的"); return 0; }

  const 库 = process.env.DATABASE_URL!.slice("file:".length).split("?")[0];
  const 目录 = 取("--backup-dir") ?? dirname(库);
  mkdirSync(目录, { recursive: true });
  const 备份 = join(目录, `${basename(库)}.before-${批次}.db`);
  await prisma.$executeRawUnsafe(`VACUUM INTO '${备份.replace(/'/g, "''")}'`);
  console.log(`已备份 → ${备份}\n批次号：${批次}`);

  const 果 = await 写补提成(停用, 恢复, new Date(), (种, d) => ({
    summary: 前缀件.加前缀(批次, 依据, `停付费恢复补${种 === "汇率" ? "赢单日汇率" : "固定提成"}（${批准人} 批准）`),
    detail: 前缀件.加键({ ...d, 批准人, 说明: "服务方按客户方批准与指令执行，服务方账号本身没有正式库管理员权限", 备份: basename(备份) }, 批次, 依据),
  }));
  列("补了汇率", 果.汇率补了);
  列("汇率取不到（跳过，可再跑）", 果.汇率没取到);
  console.log(`固定了提成 ${果.固定了.length} 单，合计 ${合计话(果.固定了)}`);
  for (const r of 果.固定了) console.log(`  ${r.projectId} ${r.币种} ${r.合计}`);
  console.log(归月话);
  if (果.出错.length) { 列("停：这些单出错，核过再跑", 果.出错); return 1; }
  return 0;
}
main().then((码) => process.exit(码), (e) => { console.error(`停：出错（批次号 ${批次}，已写的按它认，再跑接着补）：${e instanceof Error ? e.message : e}`); process.exit(1); });
