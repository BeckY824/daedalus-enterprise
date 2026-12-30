/**
 * 金额第一刀·结算金额历史迁移（1212A-67E，拆单第 5 节）。规则、分档、撤回条件见 src/packs/finance/lib/settle-history.ts 头注。
 * 默认只数不写（不改库、不落文件）。输出只有条数和项目 id，不写名称、号码、具体金额（金额只报合计差）。
 *
 * 用法：库只由环境变量 DATABASE_URL 指定（不接受库路径参数，带了就拒）；CRM_ENTERPRISE=1 和 DATABASE_URL 缺一个就停。开头第一行打印连到的库文件真实路径，先核再往下。
 *   只数：   node ent-settle-history.cjs [--操作人 <userId>]  （开发副本里等价于 npx tsx scripts/ent-settle-history.ts；只数时给了 --操作人 也核在职且是系统管理员，不对就停）
 *   写入：   CONFIRM=yes node ent-settle-history.cjs --apply --basis E-1250 --操作人 <userId> --list <改前名单路径> \
 *              --expect-total N --expect-confirmed N --expect-currency N --expect-pending N
 *            四个期望数（总数 / 已确认 / 待确认·币种不同 / 待确认）一个都不能少，和实际对不上就停、什么都不写；名单文件权限 600、已存在不覆盖。
 *            整批一个事务（限时 15 秒；写、回读都在里面），任一行写的当时已变或回读不符就整批回滚，报错里带 id。重跑：已写过的不在范围里，重跑 = 0 条（期望数写 0）。
 *            --操作人 必须是在职、系统管理员的账号。
 *   核对（只读，开开关前跑）： node ent-settle-history.cjs --check
 *            ① 来源是历史迁移、且结算金额 / 币种和现在的预计不同，或合同金额 / 币种换算出的档和写入时不同的行数；② 写入时刻之后固定的提成数。两个都是 0 才退出 0。
 *            另印一行提示：写过 N 个、仍在订单阶段 M 个、状态和写入时不同 K 个（N≠M 或 K>0 时多提醒一句，不影响退出码）。
 *   撤回只数：node ent-settle-history.cjs --revert <名单文件> [--expect <名单行数>]
 *   撤回：   CONFIRM=yes node ent-settle-history.cjs --revert <名单文件> --apply --expect <名单行数> --basis E-1250 --操作人 <userId>
 *            只撤来源仍是历史迁移、结算各列和写入时一模一样的行；财务改过 / 确认过 / 被撤销确认的、写入之后有结算留痕的、迁移之后固定了提成的、项目已不在的跳过并分类列出条数和 id。
 *            算、撤、回读在同一个事务里，回读不符整批回滚；名单 N = 可撤 + 各类跳过。撤回把项目的「最近更新」写回撤回那刻读到的当前值（迁移后被正常编辑过的不退回旧值），where 也带它。
 * 不碰提成：不写 EntCommission，不触发固定。
 *
 * c2 部署目录（/opt/crm-enterprise/app）是 standalone 构建、没有 tsx / esbuild：本机打成一个 cjs，放 app 目录下用服务器自带 node 跑
 * （@/generated/prisma 留外面不打进去，运行时 require ./src/generated/prisma，即 c2 上自带 linux 引擎那份）：
 *   npx esbuild scripts/ent-settle-history.ts --bundle --platform=node --format=cjs --target=node22 --alias:@=./src \
 *     --external:./src/generated/prisma --external:@/generated/prisma --outfile=ent-settle-history.cjs
 *   cd /opt/crm-enterprise/app && CRM_ENTERPRISE=1 DATABASE_URL=file:/opt/crm-enterprise/data/crm.db /opt/crm-enterprise/node/bin/node ent-settle-history.cjs
 */
import { prisma } from "@/lib/prisma";
import { 跑迁移, 跑撤回, 跑核对 } from "@/packs/finance/lib/settle-history-run";
import { 档们 } from "@/packs/finance/lib/settle-history";
import * as 前缀件 from "./ent-batch-audit-prefix";
import { randomBytes } from "node:crypto";

const 开关 = ["--apply", "--check"];
const 带值 = ["--basis", "--操作人", "--list", "--revert", "--expect", "--expect-total", "--expect-confirmed", "--expect-currency", "--expect-pending"];
const argv = process.argv.slice(2).flatMap((a) => (a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a]));
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 数字 = (k: string): number | undefined => {
  const v = 取(k);
  if (v === undefined) return undefined;
  if (!/^\d+$/.test(v)) { console.error(`${k} 要写非负整数`); process.exit(2); }
  return Number(v);
};

/** 连着的那个库的真实文件路径（问库自己，不猜 DATABASE_URL 的相对路径） */
async function 库文件(): Promise<string> {
  const 行 = await prisma.$queryRawUnsafe<{ file: string }[]>("SELECT file FROM pragma_database_list WHERE name = 'main'");
  return 行[0]?.file || "（读不到）";
}
/** 不接受库路径这类多余参数：非 -- 开头、又不是某个带值参数后面那个值的，一律拒 */
function 拒多余参数() {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("-")) { if (带值.includes(a)) i += 1; continue; }
    console.error(`多出来的参数「${a}」：这个脚本不接受库路径，库由 DATABASE_URL 指定，不跑（什么都没写）`);
    process.exit(2);
  }
}

async function main() {
  拒多余参数();
  前缀件.核参数(argv, 开关, 带值);
  if (!process.env.CRM_ENTERPRISE) { console.error("只给企业版用：先设 CRM_ENTERPRISE=1"); process.exit(2); }
  if (!process.env.DATABASE_URL) { console.error("先设 DATABASE_URL（指向要处理的库）；不设不跑"); process.exit(2); }
  console.log(`# 连的库文件：${await 库文件()}`);
  if (argv.includes("--check")) {
    if (argv.length !== 1) { console.error("--check 是只读子命令，不能和别的参数一起用"); process.exit(2); }
    const c = await 跑核对();
    console.log("# 结算历史迁移 · 核对（只读，开开关前跑）");
    console.log(`来源仍是历史迁移的订单 ${c.迁移行} 条`);
    console.log(`① 结算金额 / 币种或合同分档和写入时不一致 ${c.变了} 条（金额或币种 ${c.变了_金额币种}；分档 ${c.变了_分档}；找不到写入留痕 ${c.变了_无留痕}）`);
    console.log(`② 写入时刻之后固定的提成 ${c.写后固定提成} 条`);
    console.log(`提示：迁移写过 ${c.写过} 个项目，其中仍在订单阶段 ${c.仍在订单} 个；这些里结算状态和写入时不同的 ${c.状态不同} 个（财务确认过 / 系统管理员撤销过确认都算，不影响通过与否）`);
    if (c.写过 !== c.仍在订单 || c.状态不同 > 0) console.log("提示：写过的数和仍在订单的数不等，或有状态变过的：说明写入之后已经有人动过，开开关前先弄清是谁动的、动了什么");
    const 过 = c.变了 === 0 && c.写后固定提成 === 0;
    console.log(过 ? "核对通过（两项都是 0）" : "核对不通过：先查清再开开关，不要开");
    if (!过) process.exitCode = 1;
    return;
  }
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
  } else if (取("--操作人")) {
    // 只数时给了 --操作人：照样核在职且是系统管理员（上线链空跑就能挑出 OP 填错）
    const u = await prisma.user.findUnique({ where: { id: 取("--操作人")! }, select: { id: true, name: true } });
    if (!u) { console.error(`找不到操作人「${取("--操作人")}」（--操作人 要填账号的 userId）`); process.exit(2); }
    操作 = u;
  }
  const 批次 = `settle-hist-${现在.toISOString().replace(/\D/g, "").slice(0, 14)}-${randomBytes(3).toString("hex")}`;
  const 写法 = 依据 && 写 ? {
    加前缀: (s: string) => 前缀件.加前缀(批次, 依据, s),
    加详情: (d: Record<string, unknown>, id: string) => 前缀件.加键(d, 批次, 依据, { Project: id }),
  } : undefined;

  const 名单 = 取("--revert");
  if (名单) {
    const r = await 跑撤回({ 现在, 名单路径: 名单, apply: 写, 批次, 依据, 操作: 写 ? 操作 : undefined, 写法, 期望名单数: 数字("--expect") });
    if (r.状态 === "停") { console.log(`停：${r.原因.join("；")}`); process.exitCode = 1; return; }
    console.log(`# 结算历史迁移撤回 · ${写 ? "写" : "只数（一行没写）"}${写 ? ` · 批次 ${批次}` : ""}`);
    const 跳总 = Object.values(r.跳过).reduce((a, b) => a + b, 0);
    const 撤数 = r.状态 === "已撤" ? r.撤了 : r.可撤;
    console.log(r.状态 === "已撤" ? `已撤 ${r.撤了} 条` : `可撤 ${r.可撤} 条`);
    console.log(`名单 ${r.名单数} = ${r.状态 === "已撤" ? "已撤" : "可撤"} ${撤数} + 跳过 ${跳总}`);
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
  if (!写 && 操作 && r.状态 === "只数") console.log("操作人核对：在职且是系统管理员（通过）");
  console.log(`范围内 ${r.数.总} 条；排掉「历史成交・无合同」${r.数.排掉老单} 条；异常状态订单（结算状态不是空也不是待确认 / 已确认）${r.数.异常状态订单} 条`);
  for (const d of 档们) console.log(`档\t${d}\t${r.数.档数[d]}`);
  console.log(`已确认档 合同金额合计 − 结算金额合计 = ${r.数.已确认档合同减结算}（同币种）`);
  if (r.状态 === "停") { for (const l of r.原因) console.log(l); process.exitCode = 1; return; }
  if (r.状态 === "已写") {
    console.log(`已写 ${r.写了} 条（一个事务）；回读不一致 ${r.回读不符.length} 条${r.名单路径 ? `；改前名单 ${r.名单路径}（权限 600）` : "；0 条，没落名单"}`);
    for (const id of r.回读不符) console.log(`回读不符\t${id}`);
    if (r.回读不符.length) process.exitCode = 1;
  }
}
main()
  .catch((e: unknown) => {
    // 事务失败（回读不符、写的当时有行已变、限时到）整批已回滚：把原因和 id 打出来，不让上线链只看到退出码
    console.error(`失败（事务内的写入已整批回滚）：${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
