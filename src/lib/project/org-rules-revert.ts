/**
 * 组织规则「改回上一版」（C-02，只服务端用）：操作日志里 orgRules 每次保存都存了改后整份规则（detail），
 * 所以最近一次的「上一版」= 它前面那一行的 detail。组织规则 / 必填清单 / 这个键下的开关都在这一个键里，一起能回；
 * 单键开关（别的 Setting 键）日志只写「打开 / 关掉」没存旧值，这里不做。
 * 只回最近一次：最近一行本身就是「改回上一版」时不让连着再回（再回等于改回去，要的话自己改）；
 * 现在的设置和最近一行留的整份对不上（脚本直接改过库）也不回，免得把别人的改动一起抹掉。
 */
import { prisma } from "../prisma";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 规整组织规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 组织规则改动 } from "./org-rules-diff";
import { 读组织规则 } from "@/lib/project-core/org-rules-store";

export const 回退摘要头 = "改回上一版";

/**
 * 一行 orgRules 日志的 detail（改后整份）：读不出来 = null。只认四大块都是对象的整份。
 * 界面保存的行 detail 就是整份；后台脚本写的行把整份放在 `新`（{来源,备份文件,改动,新}）或 `整份新值`（{批次Id,整份旧值,整份新值}）里，也认
 */
export function 读规则行(detail: string | null): 组织规则 | null {
  if (!detail) return null;
  const 是对象 = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v);
  const 解 = (v: unknown): unknown => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return null; } };
  const 整份 = (v: unknown) => 是对象(v) && ["公海", "超时回收", "节点推进", "阶段"].every((k) => 是对象((v as Record<string, unknown>)[k]));
  try {
    const raw = 解(detail);
    if (!是对象(raw)) return null;
    const o = raw as Record<string, unknown>;
    const 取 = [raw, 解(o["新"]), 解(o["整份新值"])].find(整份);
    return 取 ? 规整组织规则(取, 字典of(true)) : null;
  } catch {
    return null;
  }
}

/** 这行留痕是不是后台脚本写的（整份放在 `新` / `整份新值` 里，不是界面保存的顶层整份） */
export function 行来自后台(detail: string | null): boolean {
  if (!detail) return false;
  try {
    const o = JSON.parse(detail) as unknown;
    if (typeof o !== "object" || o === null || Array.isArray(o)) return false;
    return !["公海", "超时回收", "节点推进", "阶段"].every((k) => typeof (o as Record<string, unknown>)[k] === "object");
  } catch {
    return false;
  }
}

export type 上一版结果 =
  | { ok: true; 现在: 组织规则; 上一版: 组织规则; 谁: string; 后台: boolean; 行id: string; at: string; 话们: string[] }
  | { ok: false; 原因: string };

export async function 读上一版(): Promise<上一版结果> {
  const 行们 = await prisma.auditLog.findMany({
    where: { entity: "Setting", entityId: "orgRules" },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take: 2,
    select: { id: true, userName: true, at: true, summary: true, detail: true },
  });
  if (行们.length < 2) return { ok: false, 原因: "还没有更早的一版留痕，没有可以改回去的" };
  const [最近, 更早] = 行们;
  if (最近.summary.startsWith(回退摘要头)) return { ok: false, 原因: "最近一次已经是「改回上一版」，不能连着再回；要改回去请直接改设置" };
  const 最近规则 = 读规则行(最近.detail), 上一版 = 读规则行(更早.detail);
  if (!最近规则 || !上一版) return { ok: false, 原因: "上一次是后台改的，没留可回的版本；请直接改设置" };
  const 现在 = await 读组织规则();
  if (JSON.stringify(现在) !== JSON.stringify(最近规则)) return { ok: false, 原因: "现在的设置和最近一次留痕对不上（可能有人在后台直接改过），不能一键改回；请直接改设置" };
  return { ok: true, 现在, 上一版, 谁: 最近.userName || "系统", 后台: !最近.userName || 行来自后台(最近.detail), 行id: 最近.id, at: 最近.at.toISOString(), 话们: 组织规则改动(现在, 上一版).map((x) => x.话) };
}

/** 回退前后超时回收 / 三态天数不一样吗（不一样时预览要多告诉「会回收几个 / 几位进公海」） */
export const 超时有变 = (现在: 组织规则, 上一版: 组织规则) => JSON.stringify(现在.超时回收) !== JSON.stringify(上一版.超时回收);
export const 三态有变 = (现在: 组织规则, 上一版: 组织规则) => JSON.stringify(现在.三态) !== JSON.stringify(上一版.三态);
/** 三态开关两版不同（预览单独写一句，不走「天数变」那句） */
export const 三态开关有变 = (现在: 组织规则, 上一版: 组织规则) => 现在.三态.开 !== 上一版.三态.开;
