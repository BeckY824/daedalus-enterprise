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
import { 超时预览 } from "@/lib/project/db";
import { 三态改天数预览, 三态开启预览 } from "@/lib/enterprise/tri-state-db";
import { 合上改动 } from "@/lib/project/org-rules";
import { 读组织规则, 存组织规则 } from "@/lib/project/org-rules-store";
import { 组织规则改动摘要 } from "@/lib/project/org-rules-diff";
import { 回退摘要头, 读上一版, 超时有变, 三态有变, 三态开关有变 } from "@/lib/project/org-rules-revert";
import { 试算必填, type 试算结果 } from "@/lib/project/required-trial";

const 只有系统管理员话 = "只有系统管理员能改回上一版";

/** 预览 / 回退共用的门：企业版、项目模式开着、能改必填字段（同试算口径，勾了「不管设置」的拒） */
async function 挡回退(me: Awaited<ReturnType<typeof requireUser>>): Promise<string | null> {
  if (!企业版()) return "组织规则是企业版的功能";
  if ((await getBusiness()).projectMode !== true) return "项目模式没开：请管理员在「设置 → 业务配置」里打开";
  return (await 挡改设置(me, "必填字段")) ? 只有系统管理员话 : null;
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
    // 必填清单有变才试算（没变就不扫项目）
    // 上一版节点推进是关的：回退后谁都不拦，不试算
    const 节点推进关 = r.上一版.节点推进.开 === false;
    const 试算 = !节点推进关 && JSON.stringify(r.现在.节点推进.必填) !== JSON.stringify(r.上一版.节点推进.必填) ? await 试算必填(r.现在, r.上一版) : null;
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

export async function 回退上一版Action(行id?: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    const 挡 = await 挡回退(me);
    if (挡) return { ok: false, error: 挡 };
    const 核 = await 读上一版();
    if (!核.ok) return { ok: false, error: 核.原因 };
    // 预览和执行绑同一行：预览之后又有人保存过，最近一行就不是用户看到的那次，不撤
    if (行id !== 核.行id) return { ok: false, error: "设置刚被改过，请重新点一次" };
    // 读上一版、核对、写入之间别人保存了：现值不再是核对时的值就不写，免得静默抹掉他的改动
    const r = 核;
    if (JSON.stringify(await 读组织规则()) !== JSON.stringify(r.现在)) return { ok: false, error: "刚刚有人改过设置，没改回去；请刷新后再看" };
    await 存组织规则(r.上一版);
    const 新 = await 读组织规则();
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: "orgRules",
      summary: `${回退摘要头}：${组织规则改动摘要(r.现在, 新).replace(/^组织规则：/, "")}`,
      detail: 新,
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch {
    return { ok: false, error: "没改回去，请稍后再试" };
  }
}
