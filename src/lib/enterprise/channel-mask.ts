/**
 * 选渠道清单下发前打码（T-1200）。打码后两个主渠道可能撞名，撞上的行带上主渠道负责人名（没有给 null），
 * 下拉里组名后加「· 负责人」区分（components/ChannelPicker.tsx）。不撞名的行不带这一格。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 名字打过码 } from "@/lib/biz-core/name-mask";
import { 主渠道显示名 } from "@/lib/biz-core/channel-main-core";

export async function 渠道清单打过码<T extends { name: string; platform: string | null; mainId?: string | null }>(行们: T[]): Promise<(T & { 主负责人?: string | null })[]> {
  const 打过 = await 名字打过码(行们);
  if (打过 === 行们) return 行们;
  const 名下主 = new Map<string, Set<string>>();
  for (const c of 打过) {
    const p = 主渠道显示名(c.name, c.platform);
    if (c.mainId) 名下主.set(p, (名下主.get(p) ?? new Set()).add(c.mainId));
  }
  const 撞 = new Set([...名下主.values()].filter((s) => s.size > 1).flatMap((s) => [...s]));
  if (!撞.size) return 打过;
  const 主们 = await 分段查([...撞], (段) => prisma.entChannelMain.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true } }));
  const 人 = new Map((await 分段查(主们.flatMap((m) => (m.ownerId ? [m.ownerId] : [])), (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 负责人 = new Map(主们.map((m) => [m.id, (m.ownerId && 人.get(m.ownerId)) || null]));
  return 打过.map((c) => (c.mainId && 撞.has(c.mainId) ? { ...c, 主负责人: 负责人.get(c.mainId) ?? null } : c));
}
