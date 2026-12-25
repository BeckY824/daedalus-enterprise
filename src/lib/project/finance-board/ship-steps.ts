import type { SessionUser } from "@/lib/auth";

export type 发货进度数据 = object;

/** 占位：顶上一行五点（界面-15）的读法。看不看得到在这里判，回 null 就不下发、不画 */
export async function 读发货进度(_me: SessionUser, _projectId: string): Promise<发货进度数据 | null> {
  return null;
}
