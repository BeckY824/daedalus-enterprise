"use server";

/**
 * 「重复客户处理」页：已批准的查看申请，申请人打开只读卡（P-看-13，lib/enterprise/attach-approval.ts）。
 * 查看申请的批准 / 拒绝已取消（E-850）。只读卡只在点开时取，卡内容不进页面数据
 */
import { requireUser } from "@/lib/auth";
import { 读挂靠只读卡 } from "@/lib/enterprise/attach-approval";
import type { 客户只读卡 } from "@/lib/enterprise/customer-readonly-card";

export async function 打开挂靠只读卡(撞号id: string): Promise<{ ok: true; 卡: 客户只读卡 } | { ok: false; error: string }> {
  const me = await requireUser();
  const 卡 = await 读挂靠只读卡(me, String(撞号id ?? ""));
  return 卡 ? { ok: true, 卡 } : { ok: false, error: "这张客户卡现在打不开了，刷新页面看看" };
}
