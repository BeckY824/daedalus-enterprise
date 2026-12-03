"use server";
/**
 * 场景包的服务端动作（P2-L3k 阶段 2，方案 P2-L3h.done.md 第二、三节 + 总控定）：
 *   预览场景包(包名)                         —— 按当前值出预览（含指纹），不写库
 *   应用场景包(包名, 预览指纹, 确认包名?)    —— 重判授权、重算指纹，一致才逐项写
 *
 * 门：先看 `能力("scene-pack")`（c2 现状模式下是关的，所以对 c2 没有任何影响），再看「能进设置」（系统管理员；
 * 勾了「不管设置」的不算，同 switch-actions 的做法）。不是企业版 / 没开通 = 直接拒绝，不读库、不写库。
 *
 * 逐项写不自己拼 Setting：开关项调现有的单项 action（设规则 / 设不设配额 / 设扫库检测 / 设重复咨询自动落定 / 设重复咨询沉睡自动分配 / 改组织规则），
 * 这样每一项各自的「上次谁改、几点」留痕（开关总览那一行读它）和原来手拨完全一样；能力开关写 `enterprise.cap.<key>`，各留一行 Setting 日志。
 * 最后另写一行总留痕：对象 Setting、entityId `scenePack`、动作 `scene-pack`，detail 带应用前的快照、改了哪些项、哪些没成。
 *
 * **中途失败不回滚**：已经写进去的项留着，结果里分「成功 / 失败」两张单列给调用方。理由：
 *   1. 单项 action 不在一个事务里（有的写 Setting、有的整份写 orgRules、改超时回收还会当场扫一遍公海回收），没法整体回滚；
 *   2. 手工把「已成功的项」反向写回，等于再来一轮没人看过预览的写入，比停在半路更危险（打开 / 关掉红项会动数据，反向写不一定能还原）；
 *   3. 每一项的单项留痕和总留痕里的「应用前快照」都在，管理员能看清停在哪、再点一次同一个包（已一致的项自动跳过，只补没成的）。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能进设置 } from "@/lib/enterprise/permissions";
import { 能力, 授权允许 } from "@/lib/capability";
import { 能力表, type 能力key } from "@/lib/capability-data";
import { 写能力开关, 读库能力开关 } from "@/lib/capability-store";
import { 包名们, 包能力值, 预览, type 包名, type 场景包预览, type 预览条, type 现状值 } from "@/lib/scene-packs";
import type { 开关键 } from "@/lib/enterprise/switch-table";
import type { 规则名 } from "@/lib/enterprise/rules-table";
import type { 规则改动 } from "@/lib/project/org-rules";
import { 开关现状 } from "./switch-actions";
import { 设规则 } from "./org-actions";
import { 改组织规则 } from "../projects/actions";
import { 设不设配额, 设扫库检测, 设重复咨询自动落定, 设重复咨询沉睡自动分配 } from "../leads/assign-actions";

type 单项结果 = { ok: boolean; error?: string };

export type 成功项 = { 键: string; 名: string; 从: boolean | string; 到: boolean | string };
export type 失败项 = { 键: string; 名: string; 从: boolean | string; 到: boolean | string; 错: string };
export type 应用结果 = { ok: boolean; error?: string; 提示?: string; 成功: 成功项[]; 失败: 失败项[] };
export type 预览结果 = { ok: true; 包: 包名; 预览: 场景包预览 } | { ok: false; error: string };

const 没开 = "场景包还没有开通";
const 只总管 = "只有系统管理员能用场景包";
const 改过了 = "设置已被别人改过，请重新预览";

/** 和 switch-actions 的 认人 同一判法（那份是 "use server" 文件里的私有函数，不能导出，这里照写） */
async function 认人() {
  const me = await requireUser();
  // 不是企业版时 能力() 本来就是 false，调用方已先拒绝
  if (!能进设置(me, await 权限组织())) return null;
  return me;
}

/** 规则类开关 → 规则名（同 switch-actions 的 规则开关，反过来） */
const 规则名of: Partial<Record<开关键, 规则名>> = {
  org_scope: "按组织看客户", field_perm: "字段权限", lead_assign: "线索分配", market_review: "市场复核",
  reply_overdue: "超时自动转", lead_giveup: "主动放弃", block_meaningless: "无意义沟通拦",
};
/** 整份组织规则里的开关 → 一次「改组织规则」的入参 */
const 组织规则入参: Partial<Record<开关键, (v: boolean | string) => 规则改动>> = {
  node_advance: (v) => ({ 节点推进: { 开: v === true } }),
  first_two: (v) => ({ 阶段: { 前两节点要沟通: v === true } }),
  record_only: (v) => ({ 阶段: { 仅记录用: v === true } }),
  push_perm: (v) => ({ 阶段: { 推进权限: v as NonNullable<NonNullable<规则改动["阶段"]>["推进权限"]> } }),
  hold_cap: (v) => ({ 公海: { 持有上限开: v === true } }),
  node_timeout: (v) => ({ 超时回收: { 开: v === true } }),
  record_only_recall: (v) => ({ 超时回收: { 仅记录用也回收: v === true } }),
  tri_state: (v) => ({ 三态: { 开: v === true } }),
};

/** 一个开关项走原来的单项 action；不认识的键报错（不会静默跳过） */
async function 写开关项(k: 开关键, 到: boolean | string): Promise<单项结果> {
  const 名 = 规则名of[k];
  if (名) return 设规则(到 === true, 名);
  const 入参 = 组织规则入参[k];
  if (入参) return 改组织规则(入参(到));
  if (k === "no_quota") return 设不设配额(到 === true);
  if (k === "scan_detect") return 设扫库检测(到 === true);
  if (k === "verify_autosettle") return 设重复咨询自动落定(到 === true);
  if (k === "repeat_sleep_assign") return 设重复咨询沉睡自动分配(到 === true);
  return { ok: false, error: `开关「${k}」不在场景包里` };
}

/** 现在的取值（预览和应用共用，指纹两边才对得上） */
async function 现状(): Promise<{ ok: true; 值: 现状值 } | { ok: false; error: string }> {
  const r = await 开关现状();
  if (!r.ok) return { ok: false, error: r.error };
  // 三个包 key 的并集（以后某包多一项也不漏）
  const 键们 = [...new Set(包名们.flatMap((n) => Object.keys(包能力值[n])))] as 能力key[];
  // 直接读库算有效值，不用 能力() 的进程缓存（最多滞后 3 秒，会盖掉别的进程刚改的值）；授权层仍同 能力()
  let 库值: Map<string, boolean>;
  try {
    库值 = await 读库能力开关();
  } catch {
    return { ok: false, error: "读设置失败，请稍后重试" };
  }
  const 能: Partial<Record<能力key, boolean>> = {};
  for (const k of 键们) 能[k] = 授权允许(k) && 库值.get(k) !== false;
  return {
    ok: true,
    值: { 开关: r.值, 能力: 能, 授权未含: 键们.filter((k) => !授权允许(k)), 全员: r.全员 },
  };
}

const 能力名of = (k: string): string => (Object.entries(能力表).find(([, v]) => v === k)?.[0] ?? k);

export async function 预览场景包(包: 包名): Promise<预览结果> {
  if (!能力(能力表.场景包)) return { ok: false, error: 没开 };
  const me = await 认人();
  if (!me) return { ok: false, error: 只总管 };
  if (!包名们.includes(包)) return { ok: false, error: "没有这个场景包" };
  const 现 = await 现状();
  if (!现.ok) return { ok: false, error: 现.error };
  return { ok: true, 包, 预览: 预览(包, 现.值) };
}

export async function 应用场景包(包: 包名, 预览指纹: string, 确认包名?: string): Promise<应用结果> {
  const 拒 = (error: string): 应用结果 => ({ ok: false, error, 成功: [], 失败: [] });
  // 1. 先看能力开关（c2 现状模式下是关的）：关着就不往下走，不读库
  if (!能力(能力表.场景包)) return 拒(没开);
  const me = await 认人();
  if (!me) return 拒(只总管);
  if (!包名们.includes(包)) return 拒("没有这个场景包");
  if (typeof 预览指纹 !== "string" || !预览指纹) return 拒(改过了);
  // 2. 重新判授权、按当前值重算预览和指纹，和传入的不一致就拒绝
  const 现 = await 现状();
  if (!现.ok) return 拒(现.error);
  const 预 = 预览(包, 现.值);
  if (预.指纹 !== 预览指纹) return 拒(改过了);
  // 没有要改的：不写总留痕，照样回成功
  if (预.关掉.length + 预.打开.length === 0) return { ok: true, 提示: "没有要改的，当前设置已和这个包一致", 成功: [], 失败: [] };
  // 3. 红项 / 关掉 ≥3 项：必须把包名再打一遍
  if (预.需二次确认 && 确认包名 !== 包) return 拒(`这个包会改动影响较大的项，请输入包名「${包}」再确认一次`);

  const 条们: 预览条[] = [...预.关掉, ...预.打开];
  const 成功: 成功项[] = [];
  const 失败: 失败项[] = [];
  for (const 条 of 条们) {
    let 结果: 单项结果;
    try {
      if (条.键.startsWith("cap:")) {
        const key = 条.键.slice(4) as 能力key;
        await 写能力开关(key, 条.到 === true);
        await recordAudit({
          user: me, action: "update", entity: "Setting", entityId: `enterprise.cap.${key}`,
          summary: `${条.到 === true ? "打开" : "关掉"}功能模块「${能力名of(key)}」（应用场景包「${包}」）`,
          detail: { 从: 条.从, 到: 条.到 },
        });
        结果 = { ok: true };
      } else {
        结果 = await 写开关项(条.键 as 开关键, 条.到);
      }
    } catch (e) {
      结果 = { ok: false, error: e instanceof Error ? e.message : "写入出错" };
    }
    if (结果.ok) 成功.push({ 键: 条.键, 名: 条.名, 从: 条.从, 到: 条.到 });
    else 失败.push({ 键: 条.键, 名: 条.名, 从: 条.从, 到: 条.到, 错: 结果.error ?? "没写成" });
  }

  // 4. 总留痕：应用前（只存会变的项的原值，不存全量快照和应用后的值）+ 这次改了哪些 + 哪些没成
  await recordAudit({
    user: me, action: "scene-pack", entity: "Setting", entityId: "scenePack",
    summary: `应用场景包「${包}」：改了 ${成功.length} 项${失败.length ? `，${失败.length} 项没成功` : ""}`,
    detail: {
      包,
      指纹: 预.指纹,
      需二次确认: 预.需二次确认,
      已打确认包名: 确认包名 === 包,
      应用前: Object.fromEntries(条们.map((x) => [x.键, x.从])),
      改了: 成功,
      ...(失败.length ? { 没成功: 失败 } : {}),
    },
  });
  revalidatePath("/settings");
  return { ok: 失败.length === 0, ...(失败.length ? { error: `有 ${失败.length} 项没写成，已写成的不回滚` } : {}), 成功, 失败 };
}
