/**
 * 包写人员账号的写口（解耦，T-1808）：只有飞书身份这一格，包不直接写 user 表。
 * 拒一种：这个包没装。条件、可见范围、切换视图只读都和直接调一样。
 */
import type { PrismaClient } from "@/generated/prisma";
import { 包没装 } from "@/lib/packs-off";
import type { 包名 } from "@/lib/pack-slots";

type 账号库 = { user: PrismaClient["user"] };

function 准写(包: 包名): void {
  if (包没装(包)) throw new Error(`${包}包没装，不能改账号`);
}

/** 只在还没绑时绑上，回改了几个：两个请求同时到，后到的改不到行 */
export function 绑飞书身份(包: 包名, db: 账号库, id: string, openId: string) {
  准写(包);
  return db.user.updateMany({ where: { id, feishuOpenId: null }, data: { feishuOpenId: openId } });
}

export function 清飞书身份(包: 包名, db: 账号库, id: string) {
  准写(包);
  return db.user.update({ where: { id }, data: { feishuOpenId: null }, select: { id: true } });
}
