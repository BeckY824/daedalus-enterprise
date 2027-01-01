/**
 * 合同状态、备货状态的字典项改名 / 停用（1213A-4.1）：dict.ts 的 改字典项 遇到这两类就交到这里，一笔事务做完：
 *   1. 系统用的项不能停用（status-dict.ts 挡系统用停用）；
 *   2. 改名撞了别的默认项的值就拒（撞预设值）；
 *   3. 改名时旧名记进「旧名表」（Setting entDict.alias.<种类>，{ 旧名: 值 }），导入 / AI 写旧名还认得；
 *   4. 自己加的项（值 = 名字）改名：库里同值的项目一起改成新名，旧名表里指向旧值的也跟着指过去；默认项值不变，不动项目。
 * 只依赖 prisma，不 import dict.ts（dict.ts 反过来调这里）。
 */
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { 挡系统用停用, 撞预设值, 是默认项, 项值, 旧名表key, type 状态类 } from "@/lib/biz-core/status-dict";

type 行 = { id: string; kind: string; name: string; active: boolean };

export async function 读旧名表(kind: 状态类, db: Pick<typeof prisma, "setting"> = prisma): Promise<Record<string, string>> {
  const r = await db.setting.findUnique({ where: { key: 旧名表key(kind) } });
  if (!r) return {};
  try {
    const o = JSON.parse(r.value) as unknown;
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** 加项前的检查：名字撞了默认项的值；没撞 = null */
export const 加项挡 = (kind: 状态类, 名: string): string | null => 撞预设值(kind, 名);

export async function 状态类改项(kind: 状态类, r: 行, data: { name?: string; active?: boolean }): Promise<{ ok: true; kind: 状态类; 原名: string } | { ok: false; error: string }> {
  if (data.active === false) {
    const 挡 = 挡系统用停用(kind, r);
    if (挡) return { ok: false, error: 挡 };
  }
  const 新名 = data.name;
  if (新名 !== undefined && 新名 !== r.name) {
    const 撞 = 撞预设值(kind, 新名, r.id);
    if (撞) return { ok: false, error: 撞 };
  }
  await prisma.$transaction(async (tx) => {
    await tx.entDictItem.update({ where: { id: r.id }, data });
    if (新名 === undefined || 新名 === r.name) return;
    const 旧值 = 项值(kind, r);
    const 表 = await 读旧名表(kind, tx);
    // 指向旧值的旧名跟着指过去（自己加的项：值跟名字走）
    const 新值 = 是默认项(kind, r) ? 旧值 : 新名;
    for (const k of Object.keys(表)) if (表[k] === 旧值 && 新值 !== 旧值) 表[k] = 新值;
    表[r.name] = 新值;
    if (表[新名] === 新值 || 新名 === 新值) delete 表[新名];
    const 存 = JSON.stringify(表);
    await tx.setting.upsert({ where: { key: 旧名表key(kind) }, update: { value: 存 }, create: { key: 旧名表key(kind), value: 存 } });
    if (新值 !== 旧值) {
      // 直接写这一列：updateMany 漏回收站里的项目（恢复后显示「—」），还会刷新 updatedAt、打乱按最近修改的排序
      if (kind === "contractStatus") await tx.$executeRaw`UPDATE "Project" SET "contractStatus" = ${新值} WHERE "contractStatus" = ${旧值}`;
      else await tx.$executeRaw`UPDATE "Project" SET "stockStatus" = ${新值} WHERE "stockStatus" = ${旧值}`;
    }
  });
  invalidateSettingsCache();
  return { ok: true, kind, 原名: r.name };
}
