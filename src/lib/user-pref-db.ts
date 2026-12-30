/**
 * 跟账号走的界面偏好的读写（T-0289）。收 userId，所以不放在 "use server" 文件里（那里的导出浏览器能直接调）；
 * 写只有 app/(app)/pref-actions.ts 一处调，userId 取会话。
 */
import { prisma } from "@/lib/prisma";
import { 提交号前缀 } from "@/lib/enterprise/submit-once";
import { randomUUID } from "node:crypto";
import { 偏好值上限, 偏好键类, 读偏好文, type 存着的值 } from "@/lib/user-pref";
import { 读想法偏好, type 想法偏好 } from "@/lib/project/ideas-rules";
import { 改胶囊, 读胶囊文, type 胶囊, type 胶囊页 } from "@/lib/quick-chips";

/** 这个人存过的全部偏好 { 键: 值 }：一条查询。布局随页面带下去 */
export async function 读账号偏好(userId: string): Promise<Record<string, 存着的值>> {
  const 行们 = await prisma.userPref.findMany({ where: { userId, NOT: { key: { startsWith: 提交号前缀 } } }, select: { key: true, value: true } });
  const 出: Record<string, 存着的值> = {};
  for (const r of 行们) {
    const 类 = 偏好键类(r.key);
    const 值 = 类 === "chips" ? 读胶囊文(r.key.slice("chips:".length) as 胶囊页, r.value) : 类 ? 读偏好文(r.value) : undefined;
    if (值 !== undefined) 出[r.key] = 值;
  }
  return 出;
}

/** 整键覆盖，后写的为准（列显示、外露筛选；胶囊走 改账号常用） */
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

/**
 * 常用筛选胶囊改一步（T-0860）：每次都从库里最新那份改起，只动这一颗；写的时候库里那份要还是刚读到的，不是就重读再来。
 * 所以两台设备同时存，两颗都在；同一颗两边都改名，后写的为准。没改成也回库里最新那份，界面跟着对上
 */
export async function 改账号常用(userId: string, 页: 胶囊页, 操作: unknown): Promise<{ ok: true; 值: 胶囊[] } | { ok: false; error: string; 值: 胶囊[] }> {
  const key = `chips:${页}`;
  let 旧: 胶囊[] = [];
  for (let i = 0; i < 20; i++) {
    const 行 = await prisma.userPref.findUnique({ where: { userId_key: { userId, key } }, select: { value: true } });
    旧 = (行 && 读胶囊文(页, 行.value)) || [];
    const r = 改胶囊(页, 旧, 操作, randomUUID);
    if (!r.ok) return { ...r, 值: 旧 };
    const value = JSON.stringify(r.值);
    if (new TextEncoder().encode(value).length > 偏好值上限) return { ok: false, error: "存的条件太长，放不下；少选几项或先删一个", 值: 旧 };
    if (行) {
      if ((await prisma.userPref.updateMany({ where: { userId, key, value: 行.value }, data: { value } })).count > 0) return r;
    } else {
      try {
        await prisma.userPref.create({ data: { userId, key, value } });
        return r;
      } catch (e) {
        // 另一台先插进去了：重读再来
        if ((e as { code?: string }).code !== "P2002") throw e;
      }
    }
  }
  return { ok: false, error: "别的设备正在改，请再点一次", 值: 旧 };
}

/** 首页新想法的那一项（T-1691）。不进 读账号偏好：别的页用不上 */
const 想法键 = "ideas";
export async function 读想法偏好of(userId: string): Promise<想法偏好> {
  return 读想法偏好((await prisma.userPref.findUnique({ where: { userId_key: { userId, key: 想法键 } }, select: { value: true } }))?.value);
}
export async function 改想法偏好(userId: string, 改: (旧: 想法偏好) => 想法偏好): Promise<void> {
  await 写账号偏好(userId, 想法键, JSON.stringify(改(await 读想法偏好of(userId))));
}
