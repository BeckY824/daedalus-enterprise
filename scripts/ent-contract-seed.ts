/**
 * 金额四开关打开前的准备·把现有订单带入合同表（T-0399，1220A）。规则、来源标记、撤回条件见 src/lib/project/contract-seed.ts 头注。
 * 默认只数不写（不改库、不落文件）。输出只有条数、项目 id 和金额合计，不写名称、号码。时刻取运行时，不写死日期。
 *
 * 用法：库只由环境变量 DATABASE_URL 指定（不接受库路径参数，带了就拒）；CRM_ENTERPRISE=1 和 DATABASE_URL 缺一个就停。开头第一行打印连到的库文件真实路径，先核再往下。
 *   只数：   node ent-contract-seed.cjs [--dry] [--操作人 <userId>]  （开发副本里等价于 npx tsx scripts/ent-contract-seed.ts；输出带入数、待定清单、前 5 条摘要、前后一致性模拟）
 *   顺序：先开「财务管理」与「多合同」两个开关，紧接着带入；--apply 写前从库读这两个开关，没都开就停、一行不写（关着时项目上的合同金额还能改，带入行会过期）。
 *   写入：   CONFIRM=yes node ent-contract-seed.cjs --apply --basis E-1288 --已备份 <备份文件名或编号> --清单 <撤回清单路径> --expect <带入数> [--操作人 <userId，不写 = system>] [--批大小 200]
 *            先报再写、写前整库备份是前提：没给 --已备份 就不写；期望数和实际对不上、前后一致性模拟不过就停，什么都不写。清单文件权限 600、已存在不覆盖。
 *            按批各一个事务（默认 200 个项目一批）；一批失败只回滚这一批，输出写清写了几批、退出码 1。重跑：已带过的不在范围里，重跑 = 0（--expect 0）。
 *   撤回只数：node ent-contract-seed.cjs --revert <清单> [--expect <清单行数>]
 *   撤回：   CONFIRM=yes node ent-contract-seed.cjs --revert <清单> --apply --expect <清单行数> --basis E-1288 --已备份 <备份> [--操作人 ...]
 *            只撤「合同还在、生效、金额币种没变、合同号空、项目上只有这一份」的；其余分类列条数和项目 id。重跑撤回 = 0。
 *
 * c2 部署目录是 standalone 构建、没有 tsx / esbuild：本机打成一个 cjs，放 app 目录下用服务器自带 node 跑（同 ent-settle-history.ts 头注）：
 *   npx esbuild scripts/ent-contract-seed.ts --bundle --platform=node --format=cjs --target=node22 --alias:@=./src \
 *     --external:./src/generated/prisma --external:@/generated/prisma --outfile=ent-contract-seed.cjs
 */
import { prisma } from "@/lib/prisma";
import { 跑带入, 跑撤回, 系统操作人, 核操作人, type 对比结果, type 合计表 } from "@/lib/project/contract-seed";
import * as 前缀件 from "./ent-batch-audit-prefix";
import { randomBytes } from "node:crypto";

const 开关 = ["--dry", "--apply"];
const 带值 = ["--basis", "--操作人", "--已备份", "--清单", "--revert", "--expect", "--批大小"];
const argv = process.argv.slice(2).flatMap((a) => (a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a]));
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 数字 = (k: string): number | undefined => {
  const v = 取(k);
  if (v === undefined) return undefined;
  if (!/^\d+$/.test(v)) { console.error(`${k} 要写非负整数`); process.exit(2); }
  return Number(v);
};

async function 库文件(): Promise<string> {
  const 行 = await prisma.$queryRawUnsafe<{ file: string }[]>("SELECT file FROM pragma_database_list WHERE name = 'main'");
  return 行[0]?.file || "（读不到）";
}
function 拒多余参数() {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("-")) { if (带值.includes(a)) i += 1; continue; }
    console.error(`多出来的参数「${a}」：这个脚本不接受库路径，库由 DATABASE_URL 指定，不跑（什么都没写）`);
    process.exit(2);
  }
}

const 元 = (分: number) => (分 / 100).toFixed(2);
const 表话 = (t: 合计表) => { const ks = Object.keys(t).sort(); return ks.length ? ks.map((k) => `${k} ${元(t[k])}`).join("；") : "（无）"; };
function 印对比(c: 对比结果, 标: string) {
  console.log(`## 前后一致性${标}（订单展示金额 / 合计金额，结算${c.结算开 ? "开" : "关"}口径）`);
  console.log(`参与项目 ${c.项目数}（带入 ${c.带入项目数}；原本就有合同行、不参与的 ${c.排除的原有合同行项目数}）`);
  console.log(`展示金额合计 前：${表话(c.前.展示)}`);
  console.log(`展示金额合计 后：${表话(c.后.展示)}`);
  console.log(`合计金额合计 前：${表话(c.前.合计)}`);
  console.log(`合计金额合计 后：${表话(c.后.合计)}`);
  console.log(`差（后 − 前）展示：${表话(c.差.展示)}；合计：${表话(c.差.合计)}`);
  console.log(`逐项差异 ${c.逐项差异数}（带入的项目里展示金额的数 / 币种 / 来源变了）${c.差异ids.length ? `：${c.差异ids.join(" ")}` : ""}；全部项目里变了的 ${c.全部逐项差异数}`);
  console.log(c.过 ? "一致性：通过（差为 0）" : "一致性：不通过");
}

async function main() {
  拒多余参数();
  前缀件.核参数(argv, 开关, 带值);
  if (!process.env.CRM_ENTERPRISE) { console.error("只给企业版用：先设 CRM_ENTERPRISE=1"); process.exit(2); }
  if (!process.env.DATABASE_URL) { console.error("先设 DATABASE_URL（指向要处理的库）；不设不跑"); process.exit(2); }
  if (argv.includes("--dry") && argv.includes("--apply")) { console.error("--dry 和 --apply 不能一起用"); process.exit(2); }
  console.log(`# 连的库文件：${await 库文件()}`);
  const 写 = argv.includes("--apply");
  if (写 && process.env.CONFIRM !== "yes") { console.error("写库要带 CONFIRM=yes（正式库写入：先报再写、写前整库备份）"); process.exit(2); }
  const 现在 = new Date();
  const 操作id = 取("--操作人") ?? 系统操作人.id;
  let 操作 = { ...系统操作人 } as { id: string; name: string };
  if (操作id !== 系统操作人.id) {
    const 话 = await 核操作人(prisma, 操作id);
    if (话) { console.error(话); process.exit(2); }
    const u = await prisma.user.findUnique({ where: { id: 操作id }, select: { id: true, name: true } });
    操作 = { id: 操作id, name: u!.name };
  }
  const 依据 = 写 ? 前缀件.取依据(argv) : "";
  const 批次 = `contract-seed-${现在.toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;
  const 写法 = 依据 && 写 ? {
    加前缀: (s: string) => 前缀件.加前缀(批次, 依据, s),
    加详情: (d: Record<string, unknown>, id: string) => 前缀件.加键(d, 批次, 依据, { Project: id }),
  } : undefined;

  const 清单 = 取("--revert");
  if (清单) {
    const r = await 跑撤回({ 现在, 清单路径: 清单, apply: 写, 批次, 依据, 操作, 已备份: 取("--已备份"), 批大小: 数字("--批大小"), 期望清单数: 数字("--expect"), 写法 });
    if (r.状态 === "停") { console.log(`停：${r.原因.join("；")}`); process.exitCode = 1; return; }
    if (r.状态 === "部分") {
      console.log(`# 带入合同撤回 · 撤到一半停了 · 批次 ${批次}`);
      console.log(`已撤 ${r.撤了} 条（${r.已撤批数} / ${r.总批数} 批已提交）；这一批失败已整批回滚：${r.失败原因}`);
      console.log("续撤：查明原因后，用同一份清单、同样的参数再跑一遍撤回（已撤的算「合同不在」，--expect 仍是清单行数）");
      process.exitCode = 1;
      return;
    }
    console.log(`# 带入合同撤回 · ${写 ? `写 · 批次 ${批次}` : "只数（一行没写）"}`);
    const 跳总 = Object.values(r.跳过).reduce((a, b) => a + b, 0);
    console.log(r.状态 === "已撤" ? `已撤 ${r.撤了} 条` : `可撤 ${r.可撤} 条`);
    console.log(`清单 ${r.清单数} = ${r.状态 === "已撤" ? "已撤" : "可撤"} ${r.状态 === "已撤" ? r.撤了 : r.可撤} + 跳过 ${跳总}`);
    for (const [k, n] of Object.entries(r.跳过)) console.log(`跳过\t${k}\t${n}`);
    for (const s of r.跳过ids.filter((x) => x.原因 !== "合同不在")) console.log(`跳过项\t${s.id}\t${s.原因}`);
    return;
  }

  const r = await 跑带入({
    现在, apply: 写, 期望: 数字("--expect"), 清单路径: 取("--清单"), 批次, 依据, 操作, 已备份: 取("--已备份"), 批大小: 数字("--批大小"), 写法,
  });
  console.log(`# 带入现有订单合同 · ${r.状态 === "已写" ? `写 · 批次 ${批次}` : r.状态 === "部分" ? `写到一半停了 · 批次 ${批次}` : r.状态 === "停" ? "停（什么都没写）" : "只数（一行没写）"}`);
  const n = r.数;
  console.log(`带入 ${n.带入数} 个订单项目（合同金额 > 0、还没有合同行、没删）`);
  for (const [k, v] of Object.entries(n.带入按币种)) console.log(`带入币种\t${k}\t${v.个数} 个\t合计 ${v.合计.toFixed(2)}`);
  for (const [k, v] of Object.entries(n.带入按结局)) console.log(`带入结局\t${k}\t${v}`);
  console.log(`待定不带（单独列出，等定口径）：${Object.values(n.待定按原因).reduce((a, b) => a + b, 0)} 个；已删项目跳过 ${n.已删跳过}；原本就有合同行的项目 ${n.已有合同行项目数}`);
  for (const [k, v] of Object.entries(n.待定按原因)) console.log(`待定\t${k}\t${v}`);
  if (r.状态 === "只数") {
    console.log("前 5 条摘要（项目 id · 阶段 · 结局 · 币种 · 金额）：");
    for (const x of r.前5) console.log(`  ${x.项目id}\t${x.阶段}\t${x.结局 ?? "无结局"}\t${x.币种}\t${x.金额}`);
    for (const c of r.对比) 印对比(c, "（模拟：假设已带入）");
    if (!r.对比.every((c) => c.过)) process.exitCode = 1;
    return;
  }
  if (r.状态 === "停") {
    for (const l of r.原因) console.log(l);
    for (const c of r.对比) 印对比(c, "（模拟）");
    process.exitCode = 1;
    return;
  }
  if (r.状态 === "部分") {
    console.log(`已写 ${r.写了} 条（${r.已写批数} / ${r.总批数} 批已提交）；这一批失败已整批回滚：${r.失败原因}`);
    console.log(`撤回清单（覆盖整个计划，没写到的撤回时算「合同不在」）：${r.清单路径}（权限 600）`);
    process.exitCode = 1;
    return;
  }
  console.log(`已写 ${r.写了} 条（${r.批数} 批）${r.清单路径 ? `；撤回清单 ${r.清单路径}（权限 600）` : "；0 条，没落清单"}`);
  for (const c of r.写后对比) 印对比(c, "（写后，按库里真实的行）");
  if (!r.写后对比.every((c) => c.过)) { console.log("写后一致性不通过：不要开开关，先查差异项目；要回退用 --revert"); process.exitCode = 1; }
}
main()
  .catch((e: unknown) => {
    console.error(`失败：${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
