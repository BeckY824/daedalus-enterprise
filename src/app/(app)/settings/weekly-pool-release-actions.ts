"use server";

/** 设置 → 职责分工「每周放回名单推给谁」（T-1914）：只有能改后台设置的系统管理员看得见、改得了 */
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { setSetting } from "@/lib/settings";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能改后台设置 } from "@/lib/biz-core/permissions";
import { 名单接收人key, 读名单接收人 } from "@/lib/enterprise/weekly-pool-release";

export async function 读名单接收人Action(): Promise<string[] | null> {
  const me = await requireUser();
  const org = await 权限组织();
  return org && 能改后台设置(me, org) ? (await 读名单接收人()).filter((id) => org.成员.has(id)) : null;
}

export async function 设名单接收人Action(ids: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  const org = await 权限组织();
  if (!org || !能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改名单推给谁" };
  if (!Array.isArray(ids) || !ids.every((x): x is string => typeof x === "string" && org.成员.has(x))) return { ok: false, error: "选的人不对，刷新再选" };
  const 新 = [...new Set(ids)];
  await setSetting(名单接收人key, 新);
  const 名 = (await 分段查(新, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { name: true } }))).map((u) => u.name).join("、");
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 名单接收人key, summary: `每周放回名单推给：${名 || "清空（不推）"}` });
  return { ok: true };
}
