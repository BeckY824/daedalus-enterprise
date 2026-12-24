"use server";

import { requireUser } from "@/lib/auth";
import { 看板的人 } from "@/lib/project/board-member";
import { 复盘点阵of } from "@/lib/project/review-tabs-db";
import type { 点阵 } from "@/lib/project/follow-dots";

/** 首页那块跟进点阵：只算本人负责的项目（和复盘「沟通」页签选了自己时同一个数）；没设业务角色的人那页什么都看不到，这里也是 0 */
export async function 我的跟进点阵(): Promise<点阵> {
  const user = await requireUser();
  const 人 = await 看板的人(user, user.id);
  return 复盘点阵of(人.谁?.length === 0 ? [] : [user.id]);
}
