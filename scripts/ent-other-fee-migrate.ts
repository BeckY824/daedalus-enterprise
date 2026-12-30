/**
 * 「其他费用」迁成同名自定义费用字段（T-0499，E-1146 第 4 条）。规则、撤回条件见 src/packs/finance/lib/other-fee-migrate.ts 头注。
 * 默认只数不写（不改库、不落文件）。输出只有条数和项目 id，不写名称、号码、具体金额。
 *
 * 用法：库只由环境变量 DATABASE_URL 指定（不接受库路径参数）；CRM_ENTERPRISE=1 和 DATABASE_URL 缺一个就停。开头第一行打印连到的库文件真实路径，先核再往下。
 *   只数：   node ent-other-fee-migrate.cjs
 *   写入：   CONFIRM=yes node ent-other-fee-migrate.cjs --apply --basis E-1146 --操作人 <userId> --list <改前名单路径> [--fill-roles finance_roster,sales_mgr] \
 *              --expect-projects N
 *            期望数和实际对不上就停、什么都不写；不给 --fill-roles = 字段权限里「商机金额」级别为「改」的角色（去管理员、销售教练；规则关着 = 全部可填角色），空跑会列出这份；
 *            迁移不许改可开票金额（E-1147）：「开票按金额」开着时只取消「其他费用」勾、不勾新字段；空跑和事务里重算，会变的项目数必须 0，否则不写 / 整批回滚；
 *            已迁过（有标记）再跑只补新冒出来的值，不动算法设置；
 *            名单文件权限 600、已存在不覆盖；整批一个事务，任一步失败整批回滚。重跑：已迁的不在范围里，期望数写 0。
 *   撤回只数：node ent-other-fee-migrate.cjs --revert <名单文件> --expect <名单行数>
 *   撤回：   CONFIRM=yes node ent-other-fee-migrate.cjs --revert <名单文件> --apply --expect <名单行数> --basis E-1146 --操作人 <userId>
 * 不改 Project.otherFee 列（原值保留）。
 *
 * c2 部署目录是 standalone 构建、没有 tsx / esbuild：本机打成一个 cjs 放 app 目录下用服务器自带 node 跑（做法同 ent-settle-history.ts 头注）。
 */
import { prisma } from "@/lib/prisma";
import { 数其他费用, 迁其他费用, 撤回其他费用迁移, 默认可填角色 } from "@/packs/finance/lib/other-fee-migrate";

const 开关 = ["--apply"];
const 带值 = ["--basis", "--操作人", "--list", "--revert", "--expect", "--expect-projects", "--fill-roles"];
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
function 核参数() {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("-")) {
      if (带值.includes(a)) i += 1;
      else if (!开关.includes(a)) { console.error(`不认识的参数 ${a}`); process.exit(2); }
      continue;
    }
    console.error(`多出来的参数「${a}」：这个脚本不接受库路径，库由 DATABASE_URL 指定，不跑（什么都没写）`);
    process.exit(2);
  }
}
async function 找操作人(): Promise<{ id: string; name: string }> {
  const id = 取("--操作人");
  if (!id) { console.error("写入 / 撤回要带 --操作人 <userId>"); process.exit(2); }
  const u = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!u) { console.error("--操作人 不在库里"); process.exit(2); }
  return { id: u.id, name: u.name };
}

async function main() {
  核参数();
  if (!process.env.CRM_ENTERPRISE) { console.error("只给企业版用：先设 CRM_ENTERPRISE=1"); process.exit(2); }
  if (!process.env.DATABASE_URL) { console.error("先设 DATABASE_URL（指向要处理的库）；不设不跑"); process.exit(2); }
  console.log(`# 连的库文件：${await 库文件()}`);
  const 写 = argv.includes("--apply");
  if (写 && process.env.CONFIRM !== "yes") { console.error("写库要带 CONFIRM=yes（正式库写入：先报再写、写前整库备份）"); process.exit(2); }
  const 撤路径 = 取("--revert");
  if (撤路径) {
    const 期望 = 数字("--expect");
    const r = await 撤回其他费用迁移({ 名单路径: 撤路径, 期望行数: 期望, apply: 写, 现在: new Date(), 操作人: 写 ? await 找操作人() : { id: "", name: "" } });
    if (r.状态 === "停") { console.log(`# 撤回停：${r.原因.join("；")}`); process.exitCode = 1; return; }
    if (r.状态 === "只数") { console.log(`# 撤回只数：名单 ${r.行数} 行`); return; }
    console.log(`# 已撤 ${r.撤了} 个；跳过：值被改过 ${r.跳过.值被改过.length}${r.跳过.值被改过.length ? `（${r.跳过.值被改过.join("、")}）` : ""}，已无值 ${r.跳过.已无值.length}；设置${r.设置已变没动 ? "迁后被改过、没动" : "已还原"}；字段${r.字段已删 ? "已删" : "保留"}`);
    return;
  }
  if (!写) {
    const 数 = await 数其他费用();
    console.log("# 其他费用迁移 · 只数（没写任何东西）");
    console.log(`其他费用非 0 的项目 ${数.项目数} 个（其中已软删 ${数.已删项目数}）；币种分布 ${JSON.stringify(数.币种分布)}`);
    console.log(`写入后可开票金额会变的项目 ${数.可开票会变项目数} 个（必须是 0，否则不写）`);
    console.log(数.只补值 ? "之前迁过：本次只补值，不动算法设置" : 数.勾新字段 ? "算法设置：取消「其他费用」勾，并勾上新字段" : "算法设置：取消「其他费用」勾；没勾新字段（E-1147：开票按金额开着，其他费用本来就不扣）");
    console.log(`新字段可填角色（不给 --fill-roles 时用）：${(await 默认可填角色()).join("、") || "（空，要自己给 --fill-roles）"}`);
    console.log(数.已迁字段Id ? "之前迁过：本次只算标记之后新冒出来的" : "之前没迁过");
    if (数.项目数) console.log(`项目 id：${数.项目们.map((p) => p.id).join("、")}`);
    return;
  }
  const r = await 迁其他费用({
    现在: new Date(), apply: true, 期望项目数: 数字("--expect-projects"),
    名单路径: 取("--list"), 批次: undefined, 依据: 取("--basis"), 操作人: await 找操作人(),
    可填角色: 取("--fill-roles") === undefined ? undefined : 取("--fill-roles")!.split(",").map((s) => s.trim()).filter(Boolean),
  });
  if (r.状态 === "停") { console.log(`# 停（什么都没写）：${r.原因.join("；")}`); process.exitCode = 1; return; }
  if (r.状态 === "已写") console.log(`# 已写 ${r.写了} 个项目；名单：${r.名单路径 ?? "（0 条，没落名单）"}${r.写了 ? (r.数.只补值 ? "；只补值，没动算法设置" : r.数.勾新字段 ? "；算法设置已勾新字段" : "；没勾新字段（E-1147）") : ""}；新字段可填角色：${r.可填角色.join("、")}`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); }).finally(() => prisma.$disconnect());
