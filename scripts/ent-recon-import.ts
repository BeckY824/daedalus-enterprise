/**
 * 财务核对表导入（T-0576）。服务方脚本，不属于上线代码；比对在 src/lib/project/recon-import.ts，页面（T-0611）用的是同一份。
 * **现在只有预演**：列出要改哪几单哪几格，不写库。写入和撤回还没做，带 --write / --undo 一律不跑。
 *
 *   CRM_ENTERPRISE=1 DATABASE_URL=file:<库> node ent-recon-import.cjs <表.xlsx> --as <用户编号> [--dry-run] [--detail <明细文件>]
 *
 *   --as      用谁的身份跑：权限照查，不绕过（系统管理员或名单里的财务）
 *   --detail  逐格的原 / 新 / 现写进这个文件（含金额，不含客户名和备注；写绝对路径，不能放进代码目录，已有同名文件不覆盖）
 *   屏幕上只有编号、列名、数目和原因。
 * 退出码：0 预演出来了 / 1 这张表整张不收 / 2 参数不对，没动手。
 * 打包同 ent-money-switches.ts 头注（esbuild 打成一个 cjs，用服务器自带 node 跑）。
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import "@/lib/capability"; // 加载即把「新功能开着」注册给权限判断；不加载 = 全当关着
import { 接上能力授权 } from "@/lib/capability-license";
import { 载入能力开关 } from "@/lib/capability-store";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 比对核对表, 计划摘要, 读核对表 } from "@/lib/project/recon-import";

const 退 = (话: string): never => { console.error(`${话}，不跑（什么都没写）`); process.exit(2); };
const 参 = new Map<string, string>();
const 位: string[] = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith("--")) { 位.push(a); continue; }
  if (a === "--dry-run") continue;
  if (a === "--write" || a === "--undo") 退("写入和撤回还没做，现在只能预演");
  if (a !== "--as" && a !== "--detail") 退(`不认识参数 ${a}`);
  if (!argv[i + 1] || argv[i + 1].startsWith("--")) 退(`${a} 后面要跟值`);
  参.set(a, argv[++i]);
}
if (位.length !== 1 || !参.get("--as")) 退("用法：<表.xlsx> --as <用户编号> [--dry-run] [--detail <明细文件>]");
if (process.env.CRM_ENTERPRISE !== "1" || !process.env.DATABASE_URL) 退("先设 CRM_ENTERPRISE=1 和 DATABASE_URL");
const 明细 = 参.get("--detail");
if (明细 && (!path.isAbsolute(明细) || !path.relative(process.cwd(), 明细).startsWith(".."))) 退("--detail 要写绝对路径，且不能在代码目录里");

async function main() {
  const 库 = await prisma.$queryRawUnsafe<{ file: string }[]>("SELECT file FROM pragma_database_list WHERE name = 'main'");
  console.log(`库文件：${库[0]?.file || "（读不到）"}`);
  // 和服务启动（src/instrumentation.ts）同一套接线，开关才和服务看到的一样
  await 接上能力授权();
  await 载入能力开关();
  const me = await prisma.user.findUnique({ where: { id: 参.get("--as")! }, select: { id: true, name: true, role: true } }) ?? 退("--as 这个用户不在库里");
  const 表 = 读核对表(new Uint8Array(readFileSync(位[0])));
  const r = 表.ok ? await 以谁的身份(me.id, () => 比对核对表(me, 表)) : 表;
  if (!r.ok) { console.error(`整张不收：${r.error}`); process.exitCode = 1; return; }
  for (const 行 of 计划摘要(r)) console.log(行);
  if (明细) writeFileSync(明细, JSON.stringify({ 指纹: r.指纹, 格们: r.格们 }, null, 1), { flag: "wx", mode: 0o600 });
}
main().catch((e) => { console.error(`出错了：${(e as { code?: string }).code ?? (e as Error).name}`); process.exitCode = 2; }).finally(() => prisma.$disconnect());
