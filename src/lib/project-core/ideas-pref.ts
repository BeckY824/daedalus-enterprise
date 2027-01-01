/** 首页新想法的那一项偏好（T-1691）。收 userId，所以不放在 "use server" 文件里；写只有 app/(app)/pref-actions.ts 调 */
import { prisma } from "@/lib/prisma";
import { 写账号偏好 } from "@/lib/user-pref-db";
import { 读想法偏好, type 想法偏好 } from "./ideas-rules";

/** 不进 读账号偏好：别的页用不上 */
const 想法键 = "ideas";
export async function 读想法偏好of(userId: string): Promise<想法偏好> {
  return 读想法偏好((await prisma.userPref.findUnique({ where: { userId_key: { userId, key: 想法键 } }, select: { value: true } }))?.value);
}
export async function 改想法偏好(userId: string, 改: (旧: 想法偏好) => 想法偏好): Promise<void> {
  await 写账号偏好(userId, 想法键, JSON.stringify(改(await 读想法偏好of(userId))));
}
