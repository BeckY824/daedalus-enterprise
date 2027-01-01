"use server";

/**
 * 企业版「接外部 AI 工具」（T-1029）：本人生成、撤销自己的钥匙；总管理开关、勾人、看谁有钥匙、撤别人的。
 * 切换视图时能看状态（回的是被看的人的），写一律拒。日志只记谁做了什么，不记钥匙。团队版 / 个人版走 actions.ts 那把共用令牌。
 */
import { requireUser, type SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import {
  读开通, 设总开关, 设可接, 身份不让接的原因, 不能接的原因, 生成钥匙, 撤钥匙, 撤别人钥匙, 读我的钥匙, 钥匙们, type 我的钥匙,
} from "@/lib/mcp/ent-keys";

type 结果 = { ok: true } | { ok: false; error: string };
export type 接入管理 = {
  on: boolean;
  人: { id: string; name: string; 可接: boolean; 钥匙: { createdAt: string; lastUsedAt: string | null } | null }[];
};

const 记 = (me: SessionUser, entityId: string, summary: string) => recordAudit({ user: me, action: "update", entity: "Setting", entityId, summary });
async function 能改接入的(me: SessionUser) {
  const org = await 权限组织(); // 非企业版是 null
  return !!org && 能改后台设置(me, org);
}

/** null = 本人那块整个不出现（非企业版、总开关关着、没被勾选） */
export async function 查我的外部接入(): Promise<{ 钥匙: 我的钥匙 } | null> {
  const me = await requireUser();
  if (!有规矩("对外接口") || (await 不能接的原因(me.id))) return null;
  return { 钥匙: await 读我的钥匙(me.id) };
}

export async function 生成我的钥匙(): Promise<{ ok: true; 令牌: string } | { ok: false; error: string }> {
  const me = await requireUser();
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  const 原因 = 有规矩("对外接口") ? await 不能接的原因(me.id) : "这个版本没有这项";
  if (原因) return { ok: false, error: 原因 };
  const 令牌 = await 生成钥匙(me.id);
  await 记(me, "mcpKey", "生成了自己的外部 AI 工具钥匙（旧的同时作废）");
  return { ok: true, 令牌 };
}

/** 撤自己的：开关关了、取消勾选了也让撤 */
export async function 撤销我的钥匙(): Promise<结果> {
  const me = await requireUser();
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  if (!有规矩("对外接口")) return { ok: false, error: "这个版本没有这项" };
  if (await 撤钥匙(me.id)) await 记(me, "mcpKey", "撤销了自己的外部 AI 工具钥匙");
  return { ok: true };
}

/** null = 看的人改不了（只读管理员、普通成员、非企业版），管理块不出现 */
export async function 查接入管理(): Promise<接入管理 | null> {
  const me = await requireUser();
  if (!(await 能改接入的(me))) return null;
  const 开 = await 读开通();
  const 钥匙 = new Map((await 钥匙们()).map(({ userId, ...k }) => [userId, k]));
  const 人: 接入管理["人"] = [];
  for (const u of await prisma.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })) {
    // 勾不了的不列；已经有钥匙的照列，好撤
    if (!钥匙.has(u.id) && (await 身份不让接的原因(u.id))) continue;
    人.push({ id: u.id, name: u.name, 可接: 开.users.includes(u.id), 钥匙: 钥匙.get(u.id) ?? null });
  }
  return { on: 开.on, 人 };
}

/** 三个总管理写动作的门：先认人、再认切换视图 */
async function 总管理门(): Promise<{ me: SessionUser } | { 拒: { ok: false; error: string } }> {
  const me = await requireUser();
  if (!(await 能改接入的(me))) return { 拒: { ok: false, error: "只有总管理能改外部 AI 工具接入" } };
  const 拒 = await 视图外部拒();
  return 拒 ? { 拒 } : { me };
}

export async function 设接入总开关(on: boolean): Promise<结果> {
  const 门 = await 总管理门();
  if ("拒" in 门) return 门.拒;
  await 设总开关(on === true);
  await 记(门.me, "mcpAccess", on === true ? "打开了外部 AI 工具接入" : "关掉了外部 AI 工具接入");
  return { ok: true };
}

export async function 设可接人(userId: string, 可: boolean): Promise<结果> {
  const 门 = await 总管理门();
  if ("拒" in 门) return 门.拒;
  const u = typeof userId === "string" && userId ? await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }) : null;
  if (!u) return { ok: false, error: "没找到这个人" };
  if (可 === true) {
    const 原因 = await 身份不让接的原因(userId);
    if (原因) return { ok: false, error: 原因 };
  }
  await 设可接(userId, 可 === true);
  await 记(门.me, "mcpAccess", `${可 === true ? "开通了" : "取消了"}「${u.name}」的外部 AI 工具接入`);
  return { ok: true };
}

export async function 撤别人的钥匙(userId: string): Promise<结果> {
  const 门 = await 总管理门();
  if ("拒" in 门) return 门.拒;
  const u = typeof userId === "string" && userId ? await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }) : null;
  if (!u) return { ok: false, error: "没找到这个人" };
  if (await 撤别人钥匙(userId)) await 记(门.me, "mcpKey", `撤销了「${u.name}」的外部 AI 工具钥匙`);
  return { ok: true };
}
