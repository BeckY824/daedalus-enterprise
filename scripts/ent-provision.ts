/**
 * 企业版新客户开通（2.1）：在「已装好服务、库为空」的实例上一次做完：建组织 → 建第一个总管理账号 → 轻量能力默认 → 授权文件（可选）→ 基础字典。
 * 装服务器那半是 ent-bootstrap.sh（①–⑨）；这一步在它之后、在实例代码目录里跑，不连服务器。
 *
 * 用法（代码目录根；DATABASE_URL 指向要开通的库，授权文件落在库所在目录 / CRM_DATA_DIR / ENT_LICENSE_PATH 三选一指定的位置）：
 *   先导入实例环境文件（让 DATABASE_URL 等就位）；DATABASE_URL 的 file: 路径必须是绝对路径，相对路径直接报错退出 2。
 *   npx tsx scripts/ent-provision.ts --org <公司代号> --admin <总管理员用户名> [--name <显示名>] [--license <授权文件路径>] [--used-fingerprints <已用账号指纹清单>] [--force-empty-check-skip]
 *   npx tsx scripts/ent-provision.ts --print-fingerprints   （在已有客户的实例上跑，只读：打印它的第三方账号指纹，存成上面那份清单；没有原值）
 *   口令只从环境变量 ENT_PROVISION_PASSWORD 读；没设且在终端里就交互输入（不回显，推荐）；从不打印、不落盘。至少 10 位，不许是 admin123。
 *   要走环境变量时不要把口令写进命令行（会进 shell 历史），用：read -rs ENT_PROVISION_PASSWORD && export ENT_PROVISION_PASSWORD
 *   --license：先用「读授权」同一验签校验，通过才复制到数据目录的 license.json（写同目录临时文件 → chmod 600 → rename；复制排在写库之前，复制后不带公钥再验一遍，不是「有效」就删掉目标文件、退出 1）；不给就跳过（现状模式）。目标位置已有不同的授权文件时拒绝覆盖，内容相同放行
 *   --used-fingerprints：腾讯云 / 钉钉 / 飞书账号必须是新客户自己的（T-0230）。没填就留空、照常开通；填了就要带这份清单核对，和已有客户的相同、或没法核对就停（ent-provision-accounts.ts）
 *     实例环境文件里填了、当前进程没导入的，开通和出清单都停（退出码 1），导入后再跑
 *   --force-empty-check-skip：库里已有数据时也往下走，但只补缺的、绝不覆盖已有的（同名账号、已有组织名都拒绝）
 *
 * 做什么：
 *   1. 组织：Setting enterprise.orgName = 公司代号（有它就是「已开通」）；企业版模式靠实例环境 CRM_ENTERPRISE=1（run.sh / systemd 里已有），这里不写
 *   2. 总管理账号：User(role ADMIN, 称谓「总管理员」) + EntMember(bizRole director)。口令存 bcrypt。仓库目前没有「首次登录强制改密」机制，没有就不造：开通后请本人登录马上改密
 *   3. 能力开关：按场景包「轻量」（scene-packs 的 包能力值.轻量）逐项写 enterprise.cap.<key>：新客户默认关七项（E-771 五项 + E-1018 两项），恒开和底线恒开
 *      授权含 scene-pack 等「增强但不入轻量包」的能力（二阶段新功能）时，另按授权 `启用功能` 明列的写 true（授权没有的不写；已有的不覆盖，客户手动关过的不被补开通重新打开）。
 *      授权含 "*" / 试验田时只写 scene-pack（入口），不替没签字的新功能开。否则新客户默认关的七项没有入口可开
 *      新客户另默认开 settle-pick（每人选结算口径）、settle-base-off（隐藏结算底价，前一项的子项）（T-0700，E-1486）：只在空库开通时写；库里已有数据的强制补开通不写，已有的值不覆盖。
 *      两项都随「财务管理」生效，财务管理仍由人在设置里手动开，开之前这两项存着不起作用
 *   4. 基础字典：调字典自己的 企业字典(kind, tx) 逐类补默认项（仓库里字典就是这么第一次读时补的），在同一笔事务里，不重写一份。节点模板没有库表，是代码里的常量，不用补
 *   5. 授权文件：见上
 * 幂等：Setting enterprise.orgName 已有 = 已开通，一行不动。库里已有数据（客户、成员、除装机初始 admin 之外的账号）拒绝，除非 --force-empty-check-skip。
 *   装机（ent-bootstrap ⑦）建的初始 admin 账号（email=admin、role=ADMIN、名下无客户、无成员行）不算「有数据」；开通后它保留不停用，自检会醒目提醒确认已改密或销毁记录口令的文件
 *   冒烟（scripts/ent-provision-smoke.sh）不要用客户真实初始口令
 * 退出码：0 开通成功；3 已开通（没动）；1 失败 / 拒绝；2 用法不对
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { 每人选口径键, 隐底价键 } from "@/lib/project-core/settle-pick-switch";
import { 查第三方账号, 出指纹清单 } from "./ent-provision-accounts";

export type 开通选项 = {
  组织: string;
  用户名: string;
  显示名?: string;
  口令: string;
  授权路径?: string;
  跳过空库检查?: boolean;
  /** 已有客户的第三方账号指纹清单（--print-fingerprints 出的） */
  已用指纹路径?: string;
  /** 仅供测试（命令行没有这个参数） */
  公钥?: string;
};
export type 开通结果 = {
  码: 0 | 3 | 1;
  话: string[];
  摘要?: { 组织: string; 账号数: number; 关掉的能力: string[]; 能力总数: number; 授权模式: string; 装机admin在: boolean };
};

export const 口令最短 = 10;
export const 组织键 = "enterprise.orgName";
/** 新客户默认开（E-1486：以后新开通的客户默认开）。两项都登记在能力表（T-0810），但不入场景包、也在 scene-packs「开通不写的能力」里，所以由这里写；按授权模式还要授权文件含它们才生效 */
export const 新客户默认开 = [每人选口径键, 隐底价键] as const;

async function 摘要of(): Promise<NonNullable<开通结果["摘要"]>> {
  const { prisma } = await import("@/lib/prisma");
  const { 读授权 } = await import("@/lib/license");
  const 行 = await prisma.setting.findUnique({ where: { key: 组织键 } });
  const 开关 = await prisma.setting.findMany({ where: { key: { startsWith: "enterprise.cap." } } });
  const 关 = 开关.filter((r) => r.value === "false").map((r) => r.key.slice("enterprise.cap.".length)).sort();
  const 授权 = 读授权();
  const 授权模式 = 授权.状态 === "有效" ? `按授权（客户 ${授权.授权.客户}，启用 ${授权.授权.启用功能.length} 项，席位 ${授权.授权.席位 ?? "不限"}）` : 授权.状态 === "缺失" ? "现状模式（没有授权文件）" : `授权文件有问题（${授权.状态}）`;
  const 装机 = await prisma.user.findFirst({ where: { email: "admin" }, select: { id: true } });
  return { 组织: 行?.value ?? "", 账号数: await prisma.user.count(), 关掉的能力: 关, 能力总数: 开关.length, 授权模式, 装机admin在: !!装机 };
}

export async function 开通(o: 开通选项): Promise<开通结果> {
  process.env.CRM_ENTERPRISE = "1";
  const 话: string[] = [];
  const 组织 = o.组织.trim();
  const 用户名 = o.用户名.trim();
  if (!组织 || 组织.length > 60) return { 码: 1, 话: ["公司代号不能空、不超过 60 个字"] };
  if (!/^[A-Za-z0-9_.-]{2,40}$/.test(用户名)) return { 码: 1, 话: ["总管理员用户名只许 2–40 位字母、数字、_ . -"] };
  if (o.口令.length < 口令最短 || o.口令 === "admin123") return { 码: 1, 话: [`初始口令至少 ${口令最短} 位，且不能是出厂口令`] };

  const { prisma } = await import("@/lib/prisma");
  const { 读授权, 授权文件路径 } = await import("@/lib/license");

  // 已开通：整个不动
  const 已有组织 = await prisma.setting.findUnique({ where: { key: 组织键 } });
  if (已有组织) {
    const 摘要 = await 摘要of();
    return { 码: 3, 话: [`已开通：组织「${已有组织.value}」，没有做任何改动`], 摘要 };
  }

  // 空库检查：客户、成员、除装机初始 admin 之外的账号都算有数据
  const [用户们, 客户数, 成员们] = await Promise.all([prisma.user.findMany({ select: { id: true, email: true, role: true } }), prisma.customer.count(), prisma.entMember.findMany({ select: { userId: true } })]);
  const 成员数 = 成员们.length;
  const 是装机admin = async (u: { id: string; email: string; role: string }) =>
    u.email === "admin" && u.role === "ADMIN" && !成员们.some((m) => m.userId === u.id) && (await prisma.customer.count({ where: { OR: [{ salesOwnerId: u.id }, { channelOwnerId: u.id }] } })) === 0;
  let 非装机账号 = 0;
  for (const u of 用户们) if (!(await 是装机admin(u))) 非装机账号++;
  const 有数据 = 非装机账号 > 0 || 客户数 > 0 || 成员数 > 0;
  if (!o.跳过空库检查 && 有数据) {
    return { 码: 1, 话: [`库里已有数据（账号 ${用户们.length}、客户 ${客户数}、成员 ${成员数}），拒绝开通。确认要在这个库上补开通就加 --force-empty-check-skip（只补缺的，不覆盖）`] };
  }
  if (用户们.some((u) => u.email === 用户名)) return { 码: 1, 话: [`账号 ${用户名} 已存在，不覆盖；换一个用户名`] };

  // 第三方账号：不是新客户自己的就停（没提供 = 留空放行）；排在复制授权、写库之前
  const 账号 = await 查第三方账号(o.已用指纹路径);
  if (!账号.过) return { 码: 1, 话: 账号.话 };
  话.push(...账号.话);

  // 授权文件：先验；复制排在写库之前（组织名是最后一笔，复制失败时库里没有「已开通」记号，重跑能补完）
  let 授权来源: string | null = null;
  let 授权目标: string | null = null;
  let 授权启用: string[] = [];
  let 授权试验田 = false;
  if (o.授权路径) {
    const 验 = 读授权({ 路径: o.授权路径, ...(o.公钥 ? { 公钥: o.公钥 } : {}) });
    if (验.状态 === "缺失") return { 码: 1, 话: [`找不到授权文件：${o.授权路径}（检查 --license 的路径；不想带授权文件就去掉 --license），不开通、不复制`] };
    if (验.状态 !== "有效") return { 码: 1, 话: [`授权文件验签没过（${验.状态}：${验.原因}），不开通、不复制`] };
    授权启用 = 验.授权.启用功能;
    授权试验田 = 验.授权.试验田 === true;
    授权目标 = 授权文件路径();
    if (!授权目标) return { 码: 1, 话: ["找不到授权文件该放的位置：设 DATABASE_URL（file:）或 CRM_DATA_DIR 或 ENT_LICENSE_PATH"] };
    授权来源 = o.授权路径;
    if (fs.existsSync(授权目标) && !fs.readFileSync(授权目标).equals(fs.readFileSync(授权来源))) return { 码: 1, 话: [`${授权目标} 已有不同的授权文件，不覆盖`] };
  } else {
    话.push("没给 --license：跳过授权文件，现状模式");
  }
  if (授权来源 && 授权目标) {
    const 已在 = fs.existsSync(授权目标); // 走到这里已在 = 内容相同，放行（幂等）
    if (!已在) {
      const 临时文件 = path.join(path.dirname(授权目标), `.${path.basename(授权目标)}.${process.pid}.tmp`);
      try {
        fs.mkdirSync(path.dirname(授权目标), { recursive: true });
        fs.writeFileSync(临时文件, fs.readFileSync(授权来源), { mode: 0o600 });
        fs.chmodSync(临时文件, 0o600);
        fs.renameSync(临时文件, 授权目标);
      } catch (e) {
        try {
          fs.rmSync(临时文件, { force: true });
        } catch {
          /* 临时文件没建出来，不用清 */
        }
        return { 码: 1, 话: [`授权文件复制失败（${(e as NodeJS.ErrnoException).code ?? "未知错误"}），没有写库，排除原因后可直接重跑`] };
      }
    }
    // 复制后不带测试公钥再验一遍（正式运行时 公钥 本来就没有，用内置公钥）
    const 再验 = 读授权({ 路径: 授权目标, ...(o.公钥 ? { 公钥: o.公钥 } : {}) });
    if (再验.状态 !== "有效") {
      if (!已在) fs.rmSync(授权目标, { force: true });
      return { 码: 1, 话: [`授权文件复制后复验没过（${再验.状态}），已删掉目标文件，没有写库`] };
    }
    话.push(`授权文件已验签并复制到 ${授权目标}`);
  }

  const bcrypt = (await import("bcryptjs")).default;
  const 口令哈希 = await bcrypt.hash(o.口令, 10);
  const { 包能力值, 授权要写的能力 } = await import("@/lib/enterprise/scene-packs");
  const { 能力键前缀 } = await import("@/lib/capability-store");

  const { 企业字典, 字典种类们 } = await import("@/lib/enterprise/dict");
  await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { email: 用户名, password: 口令哈希, name: o.显示名?.trim() || 用户名, title: "总管理员", role: "ADMIN" }, select: { id: true } });
    await tx.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    for (const [key, 值] of Object.entries(包能力值.轻量)) {
      const 库键 = 能力键前缀 + key;
      await tx.setting.upsert({ where: { key: 库键 }, update: {}, create: { key: 库键, value: JSON.stringify(值) } }); // 已有的不覆盖
    }
    // 授权含、但不在场景包「轻量」里的增强能力（scene-pack 入口、二阶段新功能）：授权有就写 true，授权没有的不写。
    // 已有的不覆盖：补开通（--force-empty-check-skip）时，客户或我们手动关掉的不该被重新打开。
    for (const key of 授权要写的能力(授权启用, 授权试验田)) {
      const 库键 = 能力键前缀 + key;
      await tx.setting.upsert({ where: { key: 库键 }, update: {}, create: { key: 库键, value: "true" } });
    }
    // 库里已有数据 = 可能是在用的老实例，没设 = 关，不替它打开
    if (!有数据) {
      for (const key of 新客户默认开) {
        const 库键 = 能力键前缀 + key;
        await tx.setting.upsert({ where: { key: 库键 }, update: {}, create: { key: 库键, value: "true" } });
      }
    }
    // 基础字典：字典自己的第一次读逻辑，同一笔事务
    for (const k of 字典种类们) await 企业字典(k, tx);
    await tx.setting.create({ data: { key: 组织键, value: 组织 } }); // 最后写：它就是「已开通」的记号
  }, { timeout: 60_000, maxWait: 30_000 });
  话.push(`已建组织「${组织}」、总管理账号 ${用户名}（口令来自环境变量，不显示；请本人登录后马上改密）`);

  话.push(有数据 ? "库里已有数据：「每人选结算口径」「隐藏结算底价」保持现状，没写" : "「每人选结算口径」「隐藏结算底价」已默认打开（在设置里打开「财务管理」后才生效）");
  话.push(`基础字典已补默认项（${字典种类们.length} 类）`);
  return { 码: 0, 话, 摘要: await 摘要of() };
}

function 解析(argv: string[]): Record<string, string | true> {
  const o: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith("--")) throw new Error(`多余参数：${k}`);
    const 名 = k.slice(2);
    if (名 === "force-empty-check-skip" || 名 === "print-fingerprints") o[名] = true;
    else if (["org", "admin", "name", "license", "used-fingerprints"].includes(名)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`--${名} 缺少值`);
      o[名] = v;
    } else throw new Error(`不认识的参数 --${名}`);
  }
  return o;
}

function 读口令(): Promise<string> {
  const 环 = process.env.ENT_PROVISION_PASSWORD;
  if (环) return Promise.resolve(环);
  if (!process.stdin.isTTY) return Promise.reject(new Error("没有口令：设环境变量 ENT_PROVISION_PASSWORD，或在终端里运行按提示输入"));
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.on("SIGINT", () => process.exit(2));
    const 原写 = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput;
    process.stdout.write("总管理员初始口令：");
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => {};
    rl.question("", (a) => {
      (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = 原写;
      rl.close();
      process.stdout.write("\n");
      resolve(a);
    });
  });
}

async function main() {
  const 库 = process.env.DATABASE_URL ?? "";
  if (库.startsWith("file:") && !path.isAbsolute(库.slice(5).split("?")[0])) {
    console.error("DATABASE_URL 的 file: 路径必须是绝对路径（先导入实例环境文件再跑）");
    process.exit(2);
  }
  let a: Record<string, string | true>;
  try {
    a = 解析(process.argv.slice(2));
    if (a["print-fingerprints"] !== true && (typeof a.org !== "string" || typeof a.admin !== "string")) throw new Error("--org 和 --admin 必填");
  } catch (e) {
    console.error(`${(e as Error).message}\n用法：npx tsx scripts/ent-provision.ts --org <公司代号> --admin <用户名> [--name <显示名>] [--license <路径>] [--used-fingerprints <清单>] [--force-empty-check-skip]`);
    process.exit(2);
  }
  if (a["print-fingerprints"] === true) {
    const { 行, 解不开, 停, 提示 } = await 出指纹清单();
    if (停) {
      console.error(停);
      process.exit(1);
    }
    if (提示) console.error(提示);
    for (const l of 行) console.log(l);
    if (解不开.length) console.error(`解不开、没出指纹：${解不开.join("、")}（先导入实例环境文件，含 AUTH_SECRET）`);
    else if (!行.length) console.error("这个实例没填第三方账号（确认已导入实例环境文件）");
    process.exit(行.length && !解不开.length ? 0 : 1);
  }
  let 口令: string;
  try {
    口令 = await 读口令();
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }
  const r = await 开通({
    组织: a.org as string,
    用户名: a.admin as string,
    显示名: typeof a.name === "string" ? a.name : undefined,
    口令,
    授权路径: typeof a.license === "string" ? a.license : undefined,
    已用指纹路径: typeof a["used-fingerprints"] === "string" ? a["used-fingerprints"] : undefined,
    跳过空库检查: a["force-empty-check-skip"] === true,
  });
  for (const l of r.话) console.log(l);
  if (r.摘要) {
    console.log(`—— 自检 ——\n组织：${r.摘要.组织}\n账号数：${r.摘要.账号数}\n能力开关：写了 ${r.摘要.能力总数} 项，关 ${r.摘要.关掉的能力.length} 项（${r.摘要.关掉的能力.join("、") || "无"}）\n授权模式：${r.摘要.授权模式}`);
  }
  if (r.摘要?.装机admin在) console.log("⚠️⚠️ 装机账号 admin 仍在，请确认已改密或已销毁记录口令的文件 ⚠️⚠️");
  console.log(r.码 === 0 ? "结果：开通成功（退出码 0）" : r.码 === 3 ? "结果：已开通（退出码 3）" : "结果：失败（退出码 1）");
  const { prisma } = await import("@/lib/prisma");
  await prisma.$disconnect();
  process.exit(r.码);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    const err = e as { code?: string; name?: string };
    console.error(`失败：${err.code ?? err.name ?? "未知错误"}（详情不在此打印；查实例日志或重跑核对）`);
    process.exit(1);
  });
}
