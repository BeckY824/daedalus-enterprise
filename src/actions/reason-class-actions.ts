"use server";
/** 手填原因的类别（T-1041）：改类别、确认「重复线索」。规矩在 lib/enterprise/reason-class-edit.ts；这里取身份、拦切换视角、记操作日志 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 原因填写开着 } from "@/lib/enterprise/reason-text-db";
import { 定类别, type 类别入参 } from "@/lib/enterprise/reason-class-edit";

type 回 = { ok: true } | { ok: false; error: string };

async function 做(入: 类别入参, 类别: string | null): Promise<回> {
  const me = await requireUser();
  await 视图写拦(类别 === null ? "EntReasonClass.confirm" : "EntReasonClass.edit");
  if (!原因填写开着()) return { ok: false, error: "这项功能没开" };
  const r = await 定类别(me, await 权限组织(), 入, 类别, new Date());
  if (!r.ok) return r;
  await recordAudit({
    user: me, action: 类别 === null ? "reason-dup-confirm" : "reason-class-edit", entity: r.实体, entityId: r.id,
    summary: 类别 === null ? `确认${入.来源}原因是「${r.到}」` : `改${入.来源}原因的类别：${r.从} → ${r.到}`,
    detail: { 来源: 入.来源, 从: r.从, 到: r.到 },
  });
  revalidatePath(r.链接.split("#")[0]);
  return { ok: true };
}

export async function 改原因类别(入: 类别入参, 类别: string): Promise<回> {
  try { return await 做(入, String(类别 ?? "")); } catch (e) { return 不在了(e); }
}

export async function 确认重复线索(入: 类别入参): Promise<回> {
  try { return await 做(入, null); } catch (e) { return 不在了(e); }
}
