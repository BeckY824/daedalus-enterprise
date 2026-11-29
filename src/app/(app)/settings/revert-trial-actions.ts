"use server";

/**
 * 设置 → 项目：改必填清单前试算（C-05）、组织规则「改回上一版」（C-02）。
 * 试算只读：谁能改必填清单（后台设置谁能改·必填字段）谁能算，只数算的人自己看得到的项目。
 * 改回上一版：只有系统管理员（业务角色，服务端判）；预览（差异 + 必填试算）和执行分两步，执行时再核一遍，回退本身留一行日志。
 * 回的只是 orgRules 这一个键（组织规则、必填清单、里面的开关）；别的 Setting 键日志没存旧值，不回（lib/project/org-rules-revert.ts）
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 企业版 } from "@/lib/enterprise/switch";
import { 挡改设置 } from "@/lib/enterprise/edit-perm";
import { 最高管理 } from "@/lib/enterprise/import-perm";
import { 合上改动 } from "@/lib/project/org-rules";
import { 读组织规则, 存组织规则 } from "@/lib/project/org-rules-store";
import { 组织规则改动摘要 } from "@/lib/project/org-rules-diff";
import { 回退摘要头, 读上一版 } from "@/lib/project/org-rules-revert";
import { 试算必填, type 试算结果 } from "@/lib/project/required-trial";

const 只有系统管理员话 = "只有系统管理员能改回上一版";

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
  | { ok: true; 谁: string; at: string; 话们: string[]; 试算: 试算结果 | null }
  | { ok: false; error: string };

export async function 预览回退Action(): Promise<回退预览> {
  const me = await requireUser();
  try {
    if (!企业版()) return { ok: false, error: "组织规则是企业版的功能" };
    if (!(await 最高管理(me))) return { ok: false, error: 只有系统管理员话 };
    const r = await 读上一版();
    if (!r.ok) return { ok: false, error: r.原因 };
    // 必填清单有变才试算（没变就不扫项目）
    const 试算 = JSON.stringify(r.现在.节点推进.必填) !== JSON.stringify(r.上一版.节点推进.必填) ? await 试算必填(r.现在, r.上一版) : null;
    return { ok: true, 谁: r.谁, at: r.at, 话们: r.话们, 试算 };
  } catch {
    return { ok: false, error: "没读出上一版，请稍后再试" };
  }
}

export async function 回退上一版Action(): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (!企业版()) return { ok: false, error: "组织规则是企业版的功能" };
    if (!(await 最高管理(me))) return { ok: false, error: 只有系统管理员话 };
    const r = await 读上一版();
    if (!r.ok) return { ok: false, error: r.原因 };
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
