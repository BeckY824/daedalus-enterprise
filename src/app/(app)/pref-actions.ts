"use server";

import { requireUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 不在了 } from "@/lib/not-there";
import { 读偏好文, 验偏好, type 偏好值 } from "@/lib/user-pref";
import { 是胶囊页, type 胶囊, type 胶囊操作, type 胶囊页 } from "@/lib/quick-chips";
import { 写账号偏好, 改账号常用, 首次带上 } from "@/lib/user-pref-db";
import { 改想法偏好 } from "@/lib/project-core/ideas-pref";
import { getBusiness } from "@/lib/business";
import { 开关类别, 想法类别, 是想法键, 记看过, type 想法类 } from "@/lib/project-core/ideas-rules";

/**
 * 存自己的一项界面偏好（T-0289，UserPref 的写入口都在本文件）。存谁的只认会话，不收编号；切换视图时拒。
 * 仅首次 = 把这台电脑的旧勾选带上账号：账号已有这一项就不动。回库里现在的值。
 * 不记操作日志（界面偏好）、不 revalidate（界面已是刚点的样子，重取整页会闪）。
 */
export async function 存我的偏好(键: string, 值: 偏好值, 仅首次 = false): Promise<{ ok: true; 值: 偏好值 } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (!有规矩("首页和外壳")) return { ok: false, error: "这个版本的偏好只存在本机" };
    await 视图写拦("UserPref");
    const 验 = 验偏好(键, 值);
    if (!验.ok) return 验;
    if (仅首次 === true) return { ok: true, 值: 读偏好文(await 首次带上(me.id, 验.键, 验.文)) ?? null };
    await 写账号偏好(me.id, 验.键, 验.文);
    return { ok: true, 值 };
  } catch (e) {
    return 不在了(e);
  }
}

/** 常用筛选胶囊存 / 改名 / 删一颗（T-0860）。规矩同上；没改成也回库里最新那份（另一台设备可能刚改过） */
export async function 改我的常用筛选(页: 胶囊页, 操作: 胶囊操作): Promise<{ ok: true; 值: 胶囊[] } | { ok: false; error: string; 值?: 胶囊[] }> {
  const me = await requireUser();
  try {
    if (!有规矩("首页和外壳")) return { ok: false, error: "这个版本没有常用筛选" };
    await 视图写拦("UserPref");
    if (!是胶囊页(页)) return { ok: false, error: "这一页没有常用筛选" };
    return await 改账号常用(me.id, 页, 操作);
  } catch (e) {
    return 不在了(e);
  }
}

/** 首页「新想法」（T-1691）打开过的几条：当周不再出 */
export async function 记想法看过(键们: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if ((await getBusiness()).projectMode !== true) return { ok: false, error: "这个版本没有新想法" };
    await 视图写拦("UserPref");
    const 认得 = Array.isArray(键们) ? 键们.slice(0, 10).filter(是想法键) : [];
    if (!认得.length) return { ok: false, error: "没有这条想法" };
    await 改想法偏好(me.id, (旧) => 记看过(旧, 认得, new Date()));
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/** 哪一类想法出不出，自己定 */
export async function 开关想法类(类: 想法类, 开: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if ((await getBusiness()).projectMode !== true) return { ok: false, error: "这个版本没有新想法" };
    await 视图写拦("UserPref");
    if (!想法类别.includes(类)) return { ok: false, error: "没有这一类想法" };
    await 改想法偏好(me.id, (旧) => 开关类别(旧, 类, 开 === true));
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
