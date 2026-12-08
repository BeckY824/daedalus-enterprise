/**
 * 企业版新客户开通（2.1）：在「已装好服务、库为空」的实例上一次做完：建组织 → 建第一个总管理账号 → 轻量能力默认 → 授权文件（可选）→ 基础字典。
 * 装服务器那半是 ent-bootstrap.sh（①–⑨）；这一步在它之后、在实例代码目录里跑，不连服务器。
 *
 * 用法（代码目录根；DATABASE_URL 指向要开通的库，授权文件落在库所在目录 / CRM_DATA_DIR / ENT_LICENSE_PATH 三选一指定的位置）：
 *   ENT_PROVISION_PASSWORD=<初始口令> npx tsx scripts/ent-provision.ts --org <公司代号> --admin <总管理员用户名> [--name <显示名>] [--license <授权文件路径>] [--force-empty-check-skip]
 *   口令只从环境变量 ENT_PROVISION_PASSWORD 读；没设且在终端里就交互输入（不回显）；从不打印、不落盘。至少 10 位，不许是 admin123。
 *   --license：先用「读授权」同一验签校验，通过才复制到数据目录的 license.json；不给就跳过（现状模式）。目标位置已有不同的授权文件时拒绝覆盖
 *   --force-empty-check-skip：库里已有数据时也往下走，但只补缺的、绝不覆盖已有的（同名账号、已有组织名都拒绝）
 *   --public-key <PEM 路径>：仅供测试，验签用这把公钥
 *
 * 做什么：
 *   1. 组织：Setting enterprise.orgName = 公司代号（有它就是「已开通」）；企业版模式靠实例环境 CRM_ENTERPRISE=1（run.sh / systemd 里已有），这里不写
 *   2. 总管理账号：User(role ADMIN, 称谓「总管理员」) + EntMember(bizRole director)。口令存 bcrypt。仓库目前没有「首次登录强制改密」机制，没有就不造：开通后请本人登录马上改密
 *   3. 能力开关：按场景包「轻量」（scene-packs 的 包能力值.轻量）逐项写 enterprise.cap.<key>：新客户默认关七项（E-771 五项 + E-1018 两项），恒开和底线恒开
 *   4. 基础字典：调字典自己的 企业字典(kind) 逐类补默认项（仓库里字典就是这么第一次读时补的），不重写一份。节点模板没有库表，是代码里的常量，不用补
 *   5. 授权文件：见上
 * 幂等：Setting enterprise.orgName 已有 = 已开通，一行不动。库里已有数据（客户、成员、除装机初始 admin 之外的账号）拒绝，除非 --force-empty-check-skip。
 *   装机（ent-bootstrap ⑦）建的初始 admin 账号不算「有数据」，开通后它还在，是否停用由人定
 * 退出码：0 开通成功；3 已开通（没动）；1 失败 / 拒绝；2 用法不对
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

export type 开通选项 = {
  组织: string;
  用户名: string;
  显示名?: string;
  口令: string;
  授权路径?: string;
  跳过空库检查?: boolean;
  /** 仅供测试 */
  公钥?: string;
};
export type 开通结果 = {
  码: 0 | 3 | 1;
  话: string[];
  摘要?: { 组织: string; 账号数: number; 关掉的能力: string[]; 能力总数: number; 授权模式: string };
};

export const 口令最短 = 10;
export const 组织键 = "enterprise.orgName";

async function 摘要of(): Promise<NonNullable<开通结果["摘要"]>> {
  const { prisma } = await import("@/lib/prisma");
  const { 读授权 } = await import("@/lib/license");
  const 行 = await prisma.setting.findUnique({ where: { key: 组织键 } });
  const 开关 = await prisma.setting.findMany({ where: { key: { startsWith: "enterprise.cap." } } });
  const 关 = 开关.filter((r) => r.value === "false").map((r) => r.key.slice("enterprise.cap.".length)).sort();
  const 授权 = 读授权();
  const 授权模式 = 授权.状态 === "有效" ? `按授权（客户 ${授权.授权.客户}，启用 ${授权.授权.启用功能.length} 项，席位 ${授权.授权.席位 ?? "不限"}）` : 授权.状态 === "缺失" ? "现状模式（没有授权文件）" : `授权文件有问题（${授权.状态}）`;
  return { 组织: 行?.value ?? "", 账号数: await prisma.user.count(), 关掉的能力: 关, 能力总数: 开关.length, 授权模式 };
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
  const [用户们, 客户数, 成员数] = await Promise.all([prisma.user.findMany({ select: { email: true } }), prisma.customer.count(), prisma.entMember.count()]);
  const 非装机账号 = 用户们.filter((u) => u.email !== "admin").length;
  if (!o.跳过空库检查 && (非装机账号 > 0 || 客户数 > 0 || 成员数 > 1)) {
    return { 码: 1, 话: [`库里已有数据（账号 ${用户们.length}、客户 ${客户数}、成员 ${成员数}），拒绝开通。确认要在这个库上补开通就加 --force-empty-check-skip（只补缺的，不覆盖）`] };
  }
  if (用户们.some((u) => u.email === 用户名)) return { 码: 1, 话: [`账号 ${用户名} 已存在，不覆盖；换一个用户名`] };

  // 授权文件：先验、后落（任何一步失败都不写库）
  let 授权来源: string | null = null;
  let 授权目标: string | null = null;
  if (o.授权路径) {
    const 验 = 读授权({ 路径: o.授权路径, ...(o.公钥 ? { 公钥: o.公钥 } : {}) });
    if (验.状态 !== "有效") return { 码: 1, 话: [`授权文件验签没过（${验.状态}：${验.原因}），不开通、不复制`] };
    授权目标 = 授权文件路径();
    if (!授权目标) return { 码: 1, 话: ["找不到授权文件该放的位置：设 DATABASE_URL（file:）或 CRM_DATA_DIR 或 ENT_LICENSE_PATH"] };
    授权来源 = o.授权路径;
    if (fs.existsSync(授权目标) && !fs.readFileSync(授权目标).equals(fs.readFileSync(授权来源))) return { 码: 1, 话: [`${授权目标} 已有不同的授权文件，不覆盖`] };
  } else {
    话.push("没给 --license：跳过授权文件，现状模式");
  }

  const bcrypt = (await import("bcryptjs")).default;
  const 口令哈希 = await bcrypt.hash(o.口令, 10);
  const { 包能力值 } = await import("@/lib/scene-packs");
  const { 能力键前缀 } = await import("@/lib/capability-store");

  await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { email: 用户名, password: 口令哈希, name: o.显示名?.trim() || 用户名, title: "总管理员", role: "ADMIN" }, select: { id: true } });
    await tx.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    for (const [key, 值] of Object.entries(包能力值.轻量)) {
      const 库键 = 能力键前缀 + key;
      await tx.setting.upsert({ where: { key: 库键 }, update: {}, create: { key: 库键, value: JSON.stringify(值) } }); // 已有的不覆盖
    }
    await tx.setting.create({ data: { key: 组织键, value: 组织 } }); // 最后写：它就是「已开通」的记号
  });
  话.push(`已建组织「${组织}」、总管理账号 ${用户名}（口令来自环境变量，不显示；请本人登录后马上改密）`);

  // 基础字典：字典自己的第一次读逻辑
  const { 企业字典, 字典种类们 } = await import("@/lib/enterprise/dict");
  for (const k of 字典种类们) await 企业字典(k);
  话.push(`基础字典已补默认项（${字典种类们.length} 类）`);

  if (授权来源 && 授权目标) {
    fs.mkdirSync(path.dirname(授权目标), { recursive: true });
    fs.copyFileSync(授权来源, 授权目标);
    fs.chmodSync(授权目标, 0o600);
    话.push(`授权文件已验签并复制到 ${授权目标}`);
  }
  return { 码: 0, 话, 摘要: await 摘要of() };
}

function 解析(argv: string[]): Record<string, string | true> {
  const o: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith("--")) throw new Error(`多余参数：${k}`);
    const 名 = k.slice(2);
    if (名 === "force-empty-check-skip") o[名] = true;
    else if (["org", "admin", "name", "license", "public-key"].includes(名)) {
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
  let a: Record<string, string | true>;
  try {
    a = 解析(process.argv.slice(2));
    if (typeof a.org !== "string" || typeof a.admin !== "string") throw new Error("--org 和 --admin 必填");
  } catch (e) {
    console.error(`${(e as Error).message}\n用法：ENT_PROVISION_PASSWORD=… npx tsx scripts/ent-provision.ts --org <公司代号> --admin <用户名> [--name <显示名>] [--license <路径>] [--force-empty-check-skip]`);
    process.exit(2);
  }
  let 口令: string;
  try {
    口令 = await 读口令();
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }
  const 公钥 = typeof a["public-key"] === "string" ? fs.readFileSync(a["public-key"], "utf8") : undefined;
  const r = await 开通({
    组织: a.org as string,
    用户名: a.admin as string,
    显示名: typeof a.name === "string" ? a.name : undefined,
    口令,
    授权路径: typeof a.license === "string" ? a.license : undefined,
    跳过空库检查: a["force-empty-check-skip"] === true,
    公钥,
  });
  for (const l of r.话) console.log(l);
  if (r.摘要) {
    console.log(`—— 自检 ——\n组织：${r.摘要.组织}\n账号数：${r.摘要.账号数}\n能力开关：写了 ${r.摘要.能力总数} 项，关 ${r.摘要.关掉的能力.length} 项（${r.摘要.关掉的能力.join("、") || "无"}）\n授权模式：${r.摘要.授权模式}`);
  }
  console.log(r.码 === 0 ? "结果：开通成功（退出码 0）" : r.码 === 3 ? "结果：已开通（退出码 3）" : "结果：失败（退出码 1）");
  const { prisma } = await import("@/lib/prisma");
  await prisma.$disconnect();
  process.exit(r.码);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`失败：${(e as Error).message}`);
    process.exit(1);
  });
}
