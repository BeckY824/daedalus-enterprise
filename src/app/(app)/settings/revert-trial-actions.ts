"use server";

/**
 * 设置 → 项目：改必填清单前试算（C-05）、组织规则「改回上一版」（C-02）。
 * 试算只读：谁能改必填清单（后台设置谁能改·必填字段）谁能算，只数算的人自己看得到的项目。
 * 改回上一版：只有能改「必填字段」的人（同试算：系统管理员、没勾「不管设置」，服务端判）、项目模式开着才行；预览（差异 + 必填试算）和执行分两步，执行时再核一遍，回退本身留一行日志。
 * 回的只是 orgRules 这一个键（组织规则、必填清单、里面的开关）；别的 Setting 键日志没存旧值，不回（lib/project/org-rules-revert.ts）
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 企业版 } from "@/lib/enterprise/switch";
import { 挡改设置 } from "@/lib/enterprise/edit-perm";
import { getBusiness } from "@/lib/business";
import { 超时预览, 公海超时收回 } from "@/lib/project/db";
import { 三态改天数预览, 三态开启预览 } from "@/lib/enterprise/tri-state-db";
import { 合上改动, type 组织规则 } from "@/lib/project/org-rules";
import { 读组织规则, 条件存组织规则 } from "@/lib/project/org-rules-store";
import { 查完再写 } from "@/lib/check-then-write";
import { invalidateSettingsCache } from "@/lib/settings";
import type { 设置项名 } from "@/lib/enterprise/edit-perm";
import { 组织规则改动摘要 } from "@/lib/project/org-rules-diff";
import { 回退摘要头, 读上一版, 超时有变, 三态有变, 三态开关有变 } from "@/lib/project/org-rules-revert";
import { 试算必填, type 试算结果 } from "@/lib/project/required-trial";

const 只有系统管理员话 = "只有系统管理员能改回上一版";

/** 回退涉及的几块各过哪道「谁能改」（同保存时 projects/actions.ts 挡组织规则 的对应：公海 = 持有上限，超时回收 / 三态 = 节点时限，节点推进 = 必填字段，阶段 = 阶段规则） */
const 块们: [keyof Pick<组织规则, "公海" | "超时回收" | "节点推进" | "阶段" | "三态">, 设置项名][] = [["公海", "持有上限"], ["超时回收", "节点时限"], ["节点推进", "必填字段"], ["阶段", "阶段规则"], ["三态", "节点时限"]];

type 我 = Awaited<ReturnType<typeof requireUser>>;

/** 预览 / 回退共用的第一道门：企业版、项目模式开着、至少有一块能改（读上一版之前先拦，不给没权限的人看留痕） */
async function 挡回退(me: 我): Promise<string | null> {
  if (!企业版()) return "组织规则是企业版的功能";
  if ((await getBusiness()).projectMode !== true) return "项目模式没开：请管理员在「设置 → 业务配置」里打开";
  for (const [, 项] of 块们) if (!(await 挡改设置(me, 项))) return null;
  return 只有系统管理员话;
}

/** 第二道门：读到上一版以后，按现在和上一版真不一样的那几块逐块过 挡改设置；一块都没变就按必填字段那道 */
async function 挡回退涉及的块(me: 我, 现在: 组织规则, 上一版: 组织规则): Promise<string | null> {
  const 涉及 = 块们.filter(([k]) => JSON.stringify(现在[k]) !== JSON.stringify(上一版[k]));
  for (const [, 项] of 涉及.length ? 涉及 : [块们[2]]) {
    const 挡 = await 挡改设置(me, 项);
    if (挡) return 挡.replace(/能改$/, "能改回上一版");
  }
  return null;
}

export async function 试算必填Action(必填: Record<string, string[] | null>): Promise<{ ok: true; 结果: 试算结果 } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (!企业版()) return { ok: false, error: "组织规则是企业版的功能" };
    const 挡 = await 挡改设置(me, "必填字段");
    if (挡) return { ok: false, error: `进程必填字段${挡}` };
    const 旧 = await 读组织规则();
    const 新 = 合上改动(旧, { 节点推进: { 必填 } });
    if ("error" in 新) return { ok: false, error: 新.error };
    return { ok: true, 结果: await 试算必填(旧, 新) };
  } catch {
    return { ok: false, error: "试算没算出来，请稍后再试" };
  }
}

export type 回退预览 =
  | { ok: true; 谁: string; 后台: boolean; 行id: string; at: string; 话们: string[]; 试算: 试算结果 | null; 节点推进关: boolean; 回收: { 超时: number | null; 三态: { 变: number; 进公海: number } | null; 三态开关: { 到: "开" | "关"; 进公海: number | null } | null } }
  | { ok: false; error: string };

export async function 预览回退Action(): Promise<回退预览> {
  const me = await requireUser();
  try {
    const 挡 = await 挡回退(me);
    if (挡) return { ok: false, error: 挡 };
    const r = await 读上一版();
    if (!r.ok) return { ok: false, error: r.原因 };
    const 块挡 = await 挡回退涉及的块(me, r.现在, r.上一版);
    if (块挡) return { ok: false, error: 块挡 };
    // 必填清单有变才试算（没变就不扫项目）
    // 上一版节点推进是关的：回退后谁都不拦，不试算
    const 节点推进关 = r.上一版.节点推进.开 === false;
    // 节点推进从关变开：现在没拦过任何项目，清单没变也要按上一版整份清单对全部节点试算（旧 = 空清单）
    const 关到开 = r.现在.节点推进.开 === false && r.上一版.节点推进.开 === true;
    const 试算基: 组织规则 = 关到开 ? { ...r.现在, 节点推进: { ...r.现在.节点推进, 必填: {} } } : r.现在;
    const 试算 = !节点推进关 && (关到开 || JSON.stringify(r.现在.节点推进.必填) !== JSON.stringify(r.上一版.节点推进.必填)) ? await 试算必填(试算基, r.上一版) : null;
    // 三态开关两版不同：单独一句；两边都开、天数不同才走「约 X 位进客户公海」
    const 开关变 = 三态开关有变(r.现在, r.上一版);
    const 三态开关 = 开关变 ? (r.上一版.三态.开 ? { 到: "开" as const, 进公海: (await 三态开启预览(r.上一版.三态)).进公海 } : { 到: "关" as const, 进公海: null }) : null;
    // 超时回收 / 三态天数和现在不同：回退后下一次扫库会按上一版收项目 / 客户，先数一数（同保存时的预览）
    const 回收 = {
      超时: 超时有变(r.现在, r.上一版) && r.上一版.超时回收.开 ? await 超时预览(r.上一版) : null,
      三态开关,
      三态: !开关变 && r.现在.三态.开 && 三态有变(r.现在, r.上一版) ? await 三态改天数预览(r.上一版.三态) : null,
    };
    return { ok: true, 谁: r.谁, 后台: r.后台, 行id: r.行id, at: r.at, 话们: r.话们, 试算, 节点推进关, 回收 };
  } catch {
    return { ok: false, error: "没读出上一版，请稍后再试" };
  }
}

export async function 回退上一版Action(行id?: string): Promise<{ ok: true; 收回?: number } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    const 挡 = await 挡回退(me);
    if (挡) return { ok: false, error: 挡 };
    const 核 = await 读上一版();
    if (!核.ok) return { ok: false, error: 核.原因 };
    const 块挡 = await 挡回退涉及的块(me, 核.现在, 核.上一版);
    if (块挡) return { ok: false, error: 块挡 };
    // 预览和执行绑同一行：预览之后又有人保存过，最近一行就不是用户看到的那次，不撤
    if (行id !== 核.行id) return { ok: false, error: "设置刚被改过，请重新点一次" };
    // 读上一版、核对、写入之间别人保存了：比较和写入在同一个事务里，现值不再是核对时的值（或最近一行留痕换了）就不写，免得静默抹掉他的改动
    const r = 核;
    const 写了 = await 查完再写((tx) => 条件存组织规则(tx, r.现在, r.上一版, r.行id));
    if (!写了) return { ok: false, error: "刚刚有人改过设置，没改回去；请刷新后再看" };
    invalidateSettingsCache(); // 条件存组织规则 直写库、不走 setSetting，缓存里还是旧值（org-rules-store 约定调用方清）
    const 新 = await 读组织规则();
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: "orgRules",
      summary: `${回退摘要头}：${组织规则改动摘要(r.现在, 新).replace(/^组织规则：/, "")}`,
      detail: 新,
    });
    // 超时回收有变：同正常保存，当场按上一版扫一遍（预览里说的「会收回几个」就是这一遍）；扫失败不让回退算失败，下次扫库照收
    let 收回 = 0;
    if (超时有变(r.现在, r.上一版)) {
      try { 收回 = await 公海超时收回(me); } catch (e) { console.error("[改回上一版] 超时回收没扫成，等下次扫库", e); }
    }
    revalidatePath("/settings");
    if (收回) revalidatePath("/projects");
    return 收回 ? { ok: true, 收回 } : { ok: true };
  } catch {
    return { ok: false, error: "没改回去，请稍后再试" };
  }
}
