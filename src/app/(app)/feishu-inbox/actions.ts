"use server";

/**
 * 飞书入站「待确认」两个动作（5.1 首通）：忽略、标为已看。只改入站表状态，不写跟进 / 客户记录。
 * 能力 feishu-inbound 关着时一律拒绝；可见范围见 lib/enterprise/feishu-inbox.ts。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 处理入站, type 入站动作, type 入站动作结果 } from "@/lib/enterprise/feishu-inbox";

export async function 处理飞书入站(id: string, 动作: 入站动作): Promise<入站动作结果> {
  const me = await requireUser();
  const r = await 处理入站(me, id, 动作);
  if (r.ok) revalidatePath("/feishu-inbox");
  return r;
}
