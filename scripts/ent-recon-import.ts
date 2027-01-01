/**
 * 财务核对表导入（T-0576）。服务方脚本，不属于上线代码；比对、写、撤都在 src/packs/finance/lib/recon-import.ts、recon-batch.ts，页面（T-0611）用的是同一份。
 * 库只由 DATABASE_URL 指定，还要 CRM_ENTERPRISE=1；开头打印连到的库文件，先核再往下。
 *
 *   预演：node ent-recon-import.cjs <表.xlsx> --as <用户编号> [--dry-run] [--with-confirm] [--detail <明细文件>]
 *   写：  CONFIRM=yes … <表.xlsx> --as <用户编号> --write --fingerprint <预演打印的> --approver <批准人> --basis <E-编号> [--with-confirm] [--backup-dir <目录>]
 *   接着写：CONFIRM=yes … --as <用户编号> --continue <批次号> --approver … --basis …      写到一半断了用；断了 5 分钟后才能接
 *   撤：  CONFIRM=yes … --as <用户编号> --undo <批次号> --approver … --basis …            只还仍是这一批写进去的；没撤完再跑一次
 *
 *   --as            用谁的身份跑：权限照查，不绕过（系统管理员或名单里的财务）
 *   --with-confirm  确认结算、已确认单补底价也写（会当场固定提成）；预演和写要一样，不然指纹对不上
 *   --detail        逐格的原 / 新 / 现写进这个文件（含金额，不含客户名和备注；写绝对路径，不能放进代码目录，已有同名文件不覆盖）
 *   写、接着写、撤之前都先 VACUUM INTO 备份（默认放在库旁边）。屏幕上只有编号、列名、数目和原因，没有金额和名字。
 * 退出码：0 好 / 1 整张不收、指纹对不上、有一批正在写：这次什么都没写 / 2 参数不对，没动手 / 3 做完了，但有没写成或没撤的（逐条列出）/ 4 中途出错，已写的都记着账，用 --continue 接着写或 --undo 撤。
 * 打包同 ent-money-switches.ts 头注（esbuild 打成一个 cjs，用服务器自带 node 跑）。
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import "@/lib/capability"; // 加载即把「新功能开着」注册给权限判断；不加载 = 全当关着
import { 接上能力授权 } from "@/lib/capability-license";
import { 载入能力开关 } from "@/lib/capability-store";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 比对核对表, 没取到汇率不固定话, 计划摘要, 读核对表 } from "@/packs/finance/lib/recon-import";
import { 带确认拒话, 接着写拒话 } from "@/packs/finance/lib/recon-formula-note";
import { 开核对批次, 写核对批次, 撤核对批次, type 没成 } from "@/packs/finance/lib/recon-batch";
import { 改成, 页名 } from "@/packs/finance/lib/recon-sheet";

const 退 = (话: string): never => { console.error(`${话}，不跑（什么都没写）`); process.exit(2); };
const 带值 = ["--as", "--detail", "--fingerprint", "--approver", "--basis", "--backup-dir", "--continue", "--undo"];
const 参 = new Map<string, string>();
const 位: string[] = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith("--")) { 位.push(a); continue; }
  if (["--dry-run", "--write", "--with-confirm"].includes(a)) { 参.set(a, "是"); continue; }
  if (!带值.includes(a)) 退(`不认识参数 ${a}`);
  if (!argv[i + 1] || argv[i + 1].startsWith("--")) 退(`${a} 后面要跟值`);
  参.set(a, argv[++i]);
}
const 续 = 参.get("--continue"), 撤 = 参.get("--undo"), 写 = 参.has("--write");
if ([写, !!续, !!撤, 参.has("--dry-run")].filter(Boolean).length > 1) 退("--dry-run、--write、--continue、--undo 只能选一个");
if (!参.get("--as") || 位.length !== (续 || 撤 ? 0 : 1)) 退("用法：<表.xlsx> --as <用户编号> [--dry-run | --write …]，或 --as <用户编号> --continue / --undo <批次号>");
if (process.env.CRM_ENTERPRISE !== "1" || !process.env.DATABASE_URL) 退("先设 CRM_ENTERPRISE=1 和 DATABASE_URL");
const 要动 = 写 || !!续 || !!撤;
if (要动 && process.env.CONFIRM !== "yes") 退("写和撤要带 CONFIRM=yes");
if (要动 && (!参.get("--approver")?.trim() || !/^E-\d+$/.test(参.get("--basis") ?? ""))) 退("写和撤要带 --approver <批准人> 和 --basis <E-编号>");
if (写 && !参.get("--fingerprint")) 退("写要带 --fingerprint <预演打印的指纹>");
if (!写 && 参.has("--fingerprint")) 退("--fingerprint 只配 --write");
if ((续 || 撤) && (参.has("--with-confirm") || 参.has("--detail"))) 退("--with-confirm、--detail 只配预演和 --write");
const 在代码里 = (p: string) => !path.isAbsolute(p) || !path.relative(process.cwd(), p).startsWith("..");
const 明细 = 参.get("--detail");
if (明细 && 在代码里(明细)) 退("--detail 要写绝对路径，且不能在代码目录里");

const 列 = (们: 没成[], 名: string) => { for (const x of 们) console.log(`${名}｜${页名[x.页]} 第 ${x.行号} 行｜${x.行编号}｜${x.字段.map((f) => (名 === "没写" ? 改成(f) : f)).join("、")}｜${x.因}`); };
async function 备份(库: string) {
  const 目录 = 参.get("--backup-dir") ?? path.dirname(库);
  const 文件 = path.join(目录, `${path.basename(库)}.before-recon-${Date.now()}.db`);
  if (existsSync(文件)) 退("备份文件已存在，不覆盖");
  await prisma.$executeRawUnsafe(`VACUUM INTO '${文件.replace(/'/g, "''")}'`);
  console.log(`已备份：${文件}`);
}

async function main() {
  const 库 = (await prisma.$queryRawUnsafe<{ file: string }[]>("SELECT file FROM pragma_database_list WHERE name = 'main'"))[0]?.file;
  console.log(`库文件：${库 || "（读不到）"}`);
  // 和服务启动（src/instrumentation.ts）同一套接线，开关才和服务看到的一样
  await 接上能力授权();
  await 载入能力开关();
  const me = await prisma.user.findUnique({ where: { id: 参.get("--as")! }, select: { id: true, name: true, role: true } }) ?? 退("--as 这个用户不在库里");
  const 我 = <T,>(f: () => Promise<T>) => 以谁的身份(me.id, f);
  const 不成 = (话: string) => { console.error(话); process.exitCode = 1; };
  if (要动 && !库) return 不成("读不到库文件的位置，没法备份，没写");
  const 说 = `${参.get("--basis")}（${参.get("--approver")} 批准）`;

  if (撤) {
    await 备份(库);
    for (;;) {
      const r = await 我(() => 撤核对批次(me, 撤, 说));
      if (!r.ok) return 不成(`没撤：${r.error}`);
      if (!r.完了) continue;
      console.log(`批次 ${r.批次Id}：撤了 ${r.撤了步} 步，留下 ${r.留下.length} 处`);
      列(r.留下, "留下");
      if (r.留下.length) process.exitCode = 3;
      return;
    }
  }

  let 批次 = 续;
  if (!批次) {
    const 表 = 读核对表(new Uint8Array(readFileSync(位[0])));
    if (!表.ok) return 不成(`整张不收：${表.error}`);
    const 带确认 = 参.has("--with-confirm"), 拒 = 带确认 ? 带确认拒话() : null;
    if (拒) return 不成(拒);
    const 预 = await 我(() => 比对核对表(me, 表, new Date(), { 带确认 }));
    if (!预.ok) return 不成(`整张不收：${预.error}`);
    for (const 行 of 计划摘要(预)) console.log(行);
    if (明细) writeFileSync(明细, JSON.stringify({ 指纹: 预.指纹, 格们: 预.格们 }, null, 1), { flag: "wx", mode: 0o600 });
    if (!写) return;
    if (预.指纹 !== 参.get("--fingerprint")) return 不成("指纹和预演的时候不一样（有人在系统里改过、换了表，或 --with-confirm 不一致），请重新预演；没写");
    await 备份(库);
    const 开 = await 我(() => 开核对批次(me, 表, { 依据: 参.get("--basis")!, 指纹: 参.get("--fingerprint"), 带确认 }));
    if (!开.ok) return 不成(`没写：${开.error}`);
    for (const id of 预.会固定) if (!开.计划.会固定.includes(id)) console.log(`预演会固定、这次没固定｜${id}｜${没取到汇率不固定话}`);
    if (!开.批次Id) return void console.log("没有要写的，什么都没写");
    批次 = 开.批次Id;
    for (const g of 开.计划.格们) if (g.结果 === "不写" && 预.格们.some((x) => x.页 === g.页 && x.行编号 === g.行编号 && x.字段 === g.字段 && x.结果 === "要写")) { 列([{ ...g, 字段: [g.字段], 因: g.因 ?? "" }], "没写"); process.exitCode = 3; }
  } else {
    const 拒 = await 接着写拒话(批次, "脚本");
    if (拒) return 不成(拒);
    await 备份(库);
  }
  console.log(`批次 ${批次}`);
  for (;;) {
    const r = await 我(() => 写核对批次(me, 批次!));
    if (!r.ok) return 不成(`没接上：${r.error}`);
    if (!r.完了) { console.log(`写成 ${r.写成步} / ${r.总步} 步`); continue; }
    console.log(`写成 ${r.写成步} 步，没写成 ${r.没写.length} 步；固定提成 ${r.固定了} 单，预演算的是 ${r.预演会固定} 单${r.固定了 === r.预演会固定 ? "" : "，对不上，请查"}`);
    for (const id of r.没固定) console.log(`预演会固定、这次没固定｜${id}`);
    列(r.没写, "没写");
    if (r.没写.length || r.固定了 !== r.预演会固定) process.exitCode = 3;
    return;
  }
}
main().catch((e) => { console.error(`出错了：${(e as { code?: string }).code ?? (e as Error).name}`); process.exitCode = 要动 ? 4 : 2; }).finally(() => prisma.$disconnect());
