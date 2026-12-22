/**
 * 跟账号走的界面偏好的读写（T-0289）。收 userId，所以不放在 "use server" 文件里（那里的导出浏览器能直接调）；
 * 写只有 app/(app)/pref-actions.ts 一处调，userId 取会话。
 */
import { prisma } from "@/lib/prisma";
import { 偏好键类, 读偏好文, type 偏好值 } from "@/lib/user-pref";

/** 这个人存过的全部偏好 { 键: 值 }：一条查询。布局随页面带下去 */
export async function 读账号偏好(userId: string): Promise<Record<string, 偏好值>> {
  const 行们 = await prisma.userPref.findMany({ where: { userId }, select: { key: true, value: true } });
  const 出: Record<string, 偏好值> = {};
  for (const r of 行们) {
    const 类 = 偏好键类(r.key);
    const 值 = 类 && 类 !== "chips" ? 读偏好文(r.value) : undefined;
    if (值 !== undefined) 出[r.key] = 值;
  }
  return 出;
}

/** 整键覆盖，后写的为准 */
export async function 写账号偏好(userId: string, key: string, value: string): Promise<void> {
  await prisma.userPref.upsert({ where: { userId_key: { userId, key } }, create: { userId, key, value }, update: { value } });
}

/** 不存在才插入（首次带上本机旧勾选）；已有行一个字不动。回库里最后那一份 */
export async function 首次带上(userId: string, key: string, value: string): Promise<string> {
  const 取 = () => prisma.userPref.findUnique({ where: { userId_key: { userId, key } }, select: { value: true } });
  const 有 = await 取();
  if (有) return 有.value;
  try {
    await prisma.userPref.create({ data: { userId, key, value } });
    return value;
  } catch (e) {
    // 两台设备同时第一次进来：另一台先插进去了，以它为准
    if ((e as { code?: string }).code !== "P2002") throw e;
    return (await 取())?.value ?? value;
  }
}
