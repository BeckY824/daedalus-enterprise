/**
 * T-0786（Even E-1540 第 11 题）：把「丢单原因」六个选项加进字典（EntDictItem，kind = lost）。只新增六行，不改已有数据。
 *
 *   CRM_ENTERPRISE=1 npx tsx --env-file=.env scripts/ent-t0786-lost-reasons.ts --user <系统管理员的用户 id>          # 预演，只读
 *   CRM_ENTERPRISE=1 npx tsx --env-file=.env scripts/ent-t0786-lost-reasons.ts --user <系统管理员的用户 id> --write  # 正式写
 *
 * - 默认预演：打印现有项数和将加的名字，库里零变化；带 --write 才写
 * - 现有不是 0 项（含停用的）就停，一项都不加，退出码 1；重跑也因此不会重复加
 * - 走设置页同一个 加字典项（带它自带的权限检查），按原话顺序逐个加；中途失败就停并报加了几项
 * - 3703 和 c2 用同一个文件（先核 sha256）。正式库先备份、先报再写。要撤：在设置的选项表里把这六项停用
 */
import { pathToFileURL } from "node:url";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 加字典项 } from "@/lib/enterprise/dict";
import { 挡改设置 } from "@/lib/enterprise/edit-perm";

export const 丢单原因六项 = ["价格超预算", "选了别家", "项目取消或延期", "需求不匹配", "联系不上", "其他"] as const;

export async function 加丢单原因(userId: string, 真写: boolean): Promise<{ ok: boolean; 现有: number; 加了: string[]; 话: string }> {
  const 拒 = (话: string, 现有 = 0, 加了: string[] = []) => ({ ok: false, 现有, 加了, 话 });
  if (!企业版()) return 拒("只给企业版用：先设 CRM_ENTERPRISE=1");
  const me = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, active: true } }) : null;
  if (!me?.active) return 拒("--user 要给一个在用的系统管理员账号 id");
  const 挡住 = await 挡改设置(me, "字典");
  if (挡住) return 拒(`这个账号不能改选项表：${挡住}`);
  const 现有 = await prisma.entDictItem.count({ where: { kind: "lost" } });
  if (现有) return 拒(`「丢单原因」已有 ${现有} 项（含停用的），没有加，请报总控`, 现有);
  if (!真写) return { ok: true, 现有, 加了: [], 话: `预演，没有写库。现有 0 项，将按顺序加：${丢单原因六项.join("、")}` };
  const 加了: string[] = [];
  for (const 名 of 丢单原因六项) {
    const r = await 加字典项(me, "lost", 名);
    if (!r.ok) return 拒(`加「${名}」没成：${r.error}；已加 ${加了.length} 项，停下，请报总控`, 0, 加了);
    加了.push(名);
  }
  const 后 = await prisma.entDictItem.findMany({ where: { kind: "lost" }, orderBy: { sort: "asc" }, select: { name: true, active: true } });
  const 对 = 后.length === 丢单原因六项.length && 后.every((x, i) => x.active && x.name === 丢单原因六项[i]);
  return { ok: 对, 现有, 加了, 话: `写后只读核对${对 ? "通过" : "不对，请报总控"}：现有 ${后.length} 项，${后.map((x) => x.name).join("、")}` };
}

async function main() {
  const i = process.argv.indexOf("--user");
  const r = await 加丢单原因(i >= 0 ? process.argv[i + 1] ?? "" : "", process.argv.includes("--write"));
  (r.ok ? console.log : console.error)(r.话);
  if (!r.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().finally(() => prisma.$disconnect());
