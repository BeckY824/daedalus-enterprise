"use server";

/** 分配时回复时间那格下面的灰字（T-1145）：只读，只回一句话 */
import { requireUser } from "@/lib/auth";
import { 算分配回复提示 } from "./assign-reply-hint";

export async function 读分配回复提示(p: { ownerId?: string; 定时?: string | null }): Promise<string | null> {
  const me = await requireUser();
  return 算分配回复提示({
    ownerId: typeof p?.ownerId === "string" ? p.ownerId : null,
    定时: typeof p?.定时 === "string" ? p.定时 : null,
    我id: me.id,
  });
}
