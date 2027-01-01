/**
 * 卡点动作做成之后的收尾：拦、操作日志、刷新、通知。页面动作（src/actions/blocker-actions.ts）和 AI 卡（lib/agent/apply-project.ts）共用。
 */
import { revalidatePath } from "next/cache";
import type { SessionUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import { 业务页签名 } from "@/lib/business-tab-name";
import { 完成卡点, type 卡点结果 } from "@/lib/biz-core/blocker";
import { 卡点通知 } from "./notice-sources";

type 人 = Pick<SessionUser, "id" | "name" | "role">;

const 没开 = { ok: false as const, error: `项目模式没开：请总管理员在「设置 → ${业务页签名}」里打开` };
const 不是企业版 = { ok: false as const, error: "卡点是企业版的功能" };

export async function 拦(): Promise<{ ok: false; error: string } | null> {
  if (!((await getBusiness()).projectMode === true)) return 没开;
  if (!有规矩("跟进")) return 不是企业版;
  return null;
}

export function 刷新(projectId: string) {
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/overview");
}

/** 动作做成了：记一行操作日志、刷新项目页 */
export async function 收尾(me: 人, r: 卡点结果, 说: (code: string, 解决了: boolean) => string) {
  if (!r.ok) return r;
  await recordAudit({ user: me, action: "update", entity: "EntBlocker", entityId: r.projectId, summary: 说(r.code, !!r.解决了) });
  刷新(r.projectId);
  return { ok: true as const, 解决了: !!r.解决了 };
}

/** 我已完成：最后一位要带解决方案、解决结果 */
export async function 完成卡点并收尾(me: 人, blockerId: string, input: { note?: string; solution?: string; result?: string }) {
  try {
    const 挡 = await 拦();
    if (挡) return 挡;
    const r = await 完成卡点(me, blockerId, input ?? {});
    if (r.ok && r.解决了) await 卡点通知(me, r.code, "解决");
    return await 收尾(me, r, (c, 解决了) => (解决了 ? `卡点 ${c} 已解决` : `卡点 ${c} 我已完成`));
  } catch (e) { return 不在了(e); }
}
