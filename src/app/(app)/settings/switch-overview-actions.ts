"use server";
/**
 * 设置 →「场景包」页的只读数据（P2-3.3 阶段一）：开关全览 + 现在大致是哪个包。
 * 门同场景包动作：先看 `能力("scene-pack")`（c2 现状模式下是关的，等于没这个入口），再看「能进设置」（系统管理员；勾了「不管设置」的不算）。
 * 不写库。套用走 scene-pack-actions.ts 的 预览场景包 / 应用场景包。
 */
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能进设置 } from "@/lib/enterprise/permissions";
import { 能力, 授权允许 } from "@/lib/capability";
import { 能力表, 能力层级, type 能力key } from "@/lib/capability-data";
import { 读库能力开关 } from "@/lib/capability-store";
import { 包名们, type 包名 } from "@/lib/scene-packs";
import { 全览, type 全览行, type 最近包 } from "@/lib/switch-overview";
import { 开关现状, 读开关改动 } from "./switch-actions";

export type 全览结果 =
  | { ok: true; 行们: 全览行[]; 最近包: { 包: 包名; at: string } | null; 全员: number }
  | { ok: false; error: string };

export async function 读开关全览(): Promise<全览结果> {
  if (!能力(能力表.场景包)) return { ok: false, error: "场景包还没有开通" };
  const me = await requireUser();
  if (!能进设置(me, await 权限组织())) return { ok: false, error: "只有系统管理员能看开关全览" };
  const [现, 改, 库值, 行] = await Promise.all([
    开关现状(),
    读开关改动(),
    读库能力开关().catch(() => null),
    prisma.auditLog.findFirst({ where: { entity: "Setting", entityId: "scenePack", action: "scene-pack" }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { at: true, detail: true } }),
  ]);
  if (!现.ok) return { ok: false, error: 现.error };
  if (!库值) return { ok: false, error: "读设置失败，请稍后重试" };
  let 最近: 最近包 = null;
  if (行?.detail) {
    try {
      const d = JSON.parse(行.detail) as { 包?: unknown; 改了?: unknown };
      if (typeof d.包 === "string" && (包名们 as readonly string[]).includes(d.包) && Array.isArray(d.改了)) {
        最近 = { 包: d.包 as 包名, at: 行.at.toISOString(), 改了: d.改了.map((x) => String((x as { 键?: unknown }).键 ?? "")) };
      }
    } catch {
      最近 = null;
    }
  }
  const 能: Partial<Record<能力key, { 有效: boolean; 授权允许: boolean; 库值: boolean | undefined }>> = {};
  for (const k of Object.values(能力表)) {
    const 允 = 授权允许(k);
    能[k] = { 授权允许: 允, 库值: 库值.get(k), 有效: 能力层级(k) === "增强" ? 允 && 库值.get(k) !== false : 允 };
  }
  return {
    ok: true,
    行们: 全览({
      值: 现.值,
      上次: 改.ok ? 改.上次 : {},
      最近包: 最近,
      持有上限: 现.持有上限.默认上限,
      节点范围: 现.节点推进.范围,
      三态: { 内贸: 现.组织规则.三态.内贸, 外贸: 现.组织规则.三态.外贸 },
      字段权限表改过: 现.字段权限表改过,
      能力: 能,
    }),
    最近包: 最近 ? { 包: 最近.包, at: 最近.at } : null,
    全员: 现.全员,
  };
}
