/**
 * 编辑项目「打开时看到的」写入侧（lib/project/db.ts 改项目 用；比对要在写的那个事务里调）：收下看到的、公海打码换回、撞车不写
 */
import { 公海码换回 } from "@/lib/enterprise/pool-mask-restore";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 旧整份提交, 旧页面话, 库里这行, 撞上的键, type 看到值 } from "@/lib/project-core/edit-seen";

/** 打开时看到的（lib/project-core/edit-seen.ts）：和要写的格分开拿。没带的旧编辑框整份提交，改得动任何一格就不收 */
export function 分出看到的<P extends object>(patch: P & { 看到的?: 看到值 }) {
  const { 看到的: 交来看到, ...要改 } = patch;
  const 看到: 看到值 | null = 交来看到 && typeof 交来看到 === "object" ? { ...交来看到 } : null;
  const 旧整份 = !看到 && 旧整份提交(要改);
  return { 要改: 要改 as unknown as P, 看到, 旧整份 };
}

/** 客户在公海时页面上的备注是打码样子（转给、编辑弹窗会原样带回来）：没动的换回原文，动过还带码的拒，绝不落库。回换好的 patch；传、看到 原地改；null = 打码不能存 */
type 可打码格 = "name" | "remark" | "painPoints" | "dealDemand";
type 打码格 = Partial<Record<可打码格, string | null>>;
export async function 换回公海打码<P extends 打码格>(
  p: { name: string; remark: string | null; painPoints: string | null; dealDemand: string | null }, patch: P, 传: 打码格, 看到: 看到值 | null, 在公海: () => Promise<boolean>,
): Promise<P | null> {
  for (const 格 of ["name", "remark", "painPoints", "dealDemand"] as const) {
    const v = patch[格];
    if (typeof v !== "string") continue;
    const 换 = 格 === "name" && v.trim() === 公海名打码(p.name, true) ? p.name : await 公海码换回(v, p[格], 在公海);
    if (换 === null) return null;
    if (换 === v) continue;
    patch = { ...patch, [格]: 换 };
    if (格 === "name" || 格 === "remark") 传[格] = 换;
  }
  for (const 格 of ["name", "remark", "painPoints", "dealDemand"] as const) {
    const v = 看到?.[格];
    if (看到 && typeof v === "string") 看到[格] = 格 === "name" && v.trim() === 公海名打码(p.name, true) ? p.name : (await 公海码换回(v, p[格], 在公海)) ?? v;
  }
  return patch;
}

/** 别人刚改过的格整次不写（比对和写在同一个事务里）；排在权限、字段权限之后，改不了的人拿不到现值。回 null = 可以写 */
export async function 撞车不写(p: object, 看到: 看到值 | null, 旧整份: boolean, 变了: readonly string[], 在公海: () => Promise<boolean>) {
  if (旧整份) return { ok: false as const, error: 旧页面话 };
  if (看到) {
    const 库 = 库里这行(p);
    const 撞 = 撞上的键(看到, 库, 变了);
    if (撞.length) return { ok: false as const, error: "别人刚改过，这次没保存", 撞: { 键: 撞, 现: Object.fromEntries(撞.map((k) => [k, 库[k] ?? null])), 在公海: await 在公海() } };
  }
  return null;
}
