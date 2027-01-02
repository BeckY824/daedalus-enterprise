/**
 * 金额四个开关：看现状、打开、撤回、试取汇率（T-0485，依据 E-1508 第 09 条）。服务方脚本，不属于上线代码。逻辑和前置见 ent-money-switches-core.ts。
 * 库只由 DATABASE_URL 指定，还要 CRM_ENTERPRISE=1；开头打印连到的库文件，先核再往下。一次只动一个开关；不带 CONFIRM=yes 一律只看。
 * 顺序：multi-contract（紧接着跑 ent-contract-seed）→ payment-fx → invoice-by-amount → finance-proof；撤回倒着来。
 *
 *   现状：    node ent-money-switches.cjs check
 *   试汇率：  node ent-money-switches.cjs probe-fx [--币种 USD] [--日 YYYY-MM-DD]     不写 --日 = 北京昨天；不写库，不打印汇率
 *   打开：    CONFIRM=yes node ent-money-switches.cjs on <开关> --已备份 <备份文件名> [--basis "E-1508 第 09 条"]
 *             finance-proof 另查财务名单、缺汇率的外币回款、当前目录的构建里有没有 T-0573；查不了构建时要人工核过再加 --t0573-已上线
 *   撤回：    CONFIRM=yes node ent-money-switches.cjs revert <开关> --已备份 <备份文件名>   回到打开前（原来没有键就删掉）
 *   写后读回在同一次里做；要再看一遍跑 check。
 * 退出码：0 好 / 1 没写成（开关和日志一起回滚了）、写了但读回不对（日志也在，能撤回），或汇率没取到 / 2 没动手。
 * 运行中的服务不用重启，但不是「最多旧 3 秒」：每个进程的值过了 3 秒，下一次读仍先给旧的、同时在后台重读，再下一次才是新的；
 *   闲着的进程隔多久都一样，第一次读是旧值。所以开（撤）完等 10 秒、把页面刷新两次再看；多合同开完也这样，再跑带入。
 *
 * 服务器上没有 tsx，本机打成一个 cjs，放 app 目录下用服务器自带 node 跑（同 ent-contract-seed.ts 头注）：
 *   npx esbuild scripts/ent-money-switches.ts --bundle --platform=node --format=cjs --target=node22 --alias:@=./src \
 *     --external:./src/generated/prisma --external:@/generated/prisma --external:@opentelemetry/api --outfile=ent-money-switches.cjs
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { prisma } from "@/lib/prisma";
import { 接上能力授权 } from "@/lib/capability-license";
import { 开关们, 打开开关, 撤回开关, 看现状, 查T0573, 探汇率, 前一天, type 开关名 } from "./ent-money-switches-core";

const 退 = (话: string): never => { console.error(`${话}，不跑（什么都没写）`); process.exit(2); };
const [动作, ...余] = process.argv.slice(2);
if (!["check", "on", "revert", "probe-fx"].includes(动作 ?? "")) 退("用法：check | probe-fx | on <开关> | revert <开关>");
const 允许: Record<string, string[]> = { check: [], on: ["--已备份", "--basis", "--t0573-已上线"], revert: ["--已备份"], "probe-fx": ["--币种", "--日"] };
const 参 = new Map<string, string>();
const 位: string[] = [];
for (let i = 0; i < 余.length; i++) {
  if (!余[i].startsWith("-")) { 位.push(余[i]); continue; }
  if (!允许[动作].includes(余[i])) 退(`${动作} 不认识参数 ${余[i]}`);
  if (余[i] === "--t0573-已上线") { 参.set(余[i], "1"); continue; }
  if (!余[i + 1] || 余[i + 1].startsWith("-")) 退(`${余[i]} 后面要跟值`);
  参.set(余[i], 余[++i]);
}
const 要开关 = 动作 === "on" || 动作 === "revert";
if (位.length !== (要开关 ? 1 : 0)) 退(要开关 ? "一次只写一个开关" : `${动作} 后面不跟别的`);
if (参.has("--t0573-已上线") && 位[0] !== "finance-proof") 退("--t0573-已上线 只给 finance-proof 用");
if (要开关 && !开关们.some((x) => x.k === 位[0])) 退(`开关只能是 ${开关们.map((x) => x.k).join(" / ")}`);
if (process.env.CRM_ENTERPRISE !== "1" || !process.env.DATABASE_URL) 退("先设 CRM_ENTERPRISE=1 和 DATABASE_URL");

async function main() {
  if (动作 === "probe-fx") {
    const 币 = 参.get("--币种") ?? "USD", 日 = 参.get("--日") ?? 前一天(new Date());
    if (币 === "CNY") 退("人民币不用取");
    const r = await 探汇率(币, 日);
    console.log(`取汇率 ${币} ${日}：${r.成 ? "成功" : `没取到（${r.原因}）`}，${r.毫秒} 毫秒`);
    process.exitCode = r.成 ? 0 : 1;
    return;
  }
  const 库 = await prisma.$queryRawUnsafe<{ file: string }[]>("SELECT file FROM pragma_database_list WHERE name = 'main'");
  console.log(`库文件：${库[0]?.file || "（读不到）"}`);
  await 接上能力授权(); // 和服务启动同一处接线，下面的「生效」才等于服务看到的
  if (动作 === "check") {
    const s = await 看现状();
    console.log(`财务管理：${s.财务管理 ? "开" : "关"}；授权模式：${s.授权模式}`);
    for (const x of s.开关) console.log(`${x.k}（${x.名}）：库里 ${x.库值 ?? "没有这个键"}；${x.生效 ? "已生效" : "没生效"}；授权${x.授权放行 ? "放行" : "不含"}`);
    console.log(Object.entries(s.数).map(([k, n]) => `${k} ${n}`).join("；"));
    console.log(`T-0573（看当前目录的构建）：${查T0573(process.cwd())}`);
    return;
  }
  const 写 = process.env.CONFIRM === "yes";
  const k = 位[0] as 开关名;
  const r = 动作 === "on"
    ? await 打开开关(k, { 写, 依据: 参.get("--basis") ?? "E-1508 第 09 条", 已备份: 参.get("--已备份"), t0573已上线: 参.has("--t0573-已上线") })
    : await 撤回开关(k, { 写, 已备份: 参.get("--已备份") });
  (r.码 ? console.error : console.log)(r.话.join("\n"));
  process.exitCode = r.码;
}
main().catch((e) => { console.error("出错：", e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect().catch(() => {}));
