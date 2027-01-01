"use server";
/** 设置页财务名单、可标已开票名单的写操作（从 settings/org-actions.ts 搬出，T-1798） */
import { 改完了, 能改的人, 不能改 } from "@/lib/enterprise/org-edit-gate";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { setSetting } from "@/lib/settings";
import { 名单只限财务话 } from "@/lib/project-core/invoiced-words";
import { 规整市场部门 } from "@/lib/biz-core/market";
import { 权限组织, 读组织, 名单原文ids, 可标已开票键 } from "@/lib/biz-core/org";
import { 只读角色, 能进开票名单 } from "@/lib/biz-core/permissions";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 存指定人, 指定人们 } from "@/lib/enterprise/finance-people";
import { 服务端零散口 } from "@/packs/misc-server-steps";
import { 指定人岗位们, type 指定人岗位 } from "@/lib/biz-core/finance-people-core";

/** ok 时可带一句提示 */
type 结果 = { ok: true; 提示?: string } | { ok: false; error: string };

export async function 设指定人(岗位: 指定人岗位, ids: unknown, 看到的?: unknown): Promise<结果 & { 名单?: string[] }> {
  if (!财务板块开着()) return { ok: false, error: "财务板块没开，名单改不了" }; // 非企业版恒关
  const me = await requireUser();
  const 是名单 = (xs: unknown): xs is string[] => Array.isArray(xs) && xs.every((x) => typeof x === "string"); if (!指定人岗位们.includes(岗位) || !是名单(ids) || (看到的 !== undefined && !是名单(看到的))) return { ok: false, error: "名单格式不对，刷新再试" };
  const org = await 权限组织(), 前 = 指定人们("财务", org), r = await 存指定人(me, org, 岗位, ids, 看到的);
  if (r.ok) { 改完了(); if (岗位 === "财务") await 服务端零散口.财务换人(前); }
  return r;
}

/**
 * 可标已开票（12-15 第三批，客户 E-337 / E-373）：系统管理员之外能勾项目「已开票」的人（不新增角色）；取消仍只有系统管理员、限勾后 30 天内。只能选系统管理员和 开票列表财务（E-618 按人写死）里的人（E-373 ②，permissions.ts 能进开票名单）；销售教练、设了「只看某人」的人、不在写死名单的只读管理员不能进（名单里的只读管理员可以）。空 = 清空。
 * 已在名单里、后来不再符合的人照留（设置页标「不能标，请去掉」，勾的时候服务端按当下拦），只拦新加进来的。收回（从名单去掉）记一条操作日志写清加了谁、收回了谁；他之前勾的不动（E-373 ③）
 */
export async function 设可标已开票(ids: unknown): Promise<结果> {
  const who = await 能改的人();
  if (!who) return 不能改;
  if (财务板块开着()) return { ok: false, error: "「可标已开票」已并进财务名单，请改财务名单" };
  try {
    const 设 = 规整市场部门(ids);
    if (!设) return { ok: false, error: "选的人不对，刷新再试" };
    const org = await 读组织();
    // 名单原文（含已停用的）：停用的人本来就在名单里的照留，不拦整笔保存（收回由系统管理员手动去掉，不自动剔人）
    const 原文 = 名单原文ids((await prisma.setting.findUnique({ where: { key: 可标已开票键 }, select: { value: true } }))?.value);
    const 原 = new Set(原文);
    const 新加 = 设.filter((id) => !原.has(id));
    const 不在组织 = 设.filter((id) => !org.成员.has(id) && !原.has(id));
    if (不在组织.length) {
      const 停用的 = await prisma.user.findMany({ where: { id: { in: 不在组织 }, active: false }, select: { id: true, name: true } });
      if (停用的.length) return { ok: false, error: `${停用的.map((u) => u.name).join("、")} 已停用，不能加进名单，请先去掉再保存` };
      return { ok: false, error: "选的人有的已经不在组织里了，刷新再选" };
    }
    if (新加.some((id) => org.只看某人?.has(id) || (只读角色({ id }, org) && !能进开票名单(id, org)))) return { ok: false, error: "销售教练、设了「只看某人」的人、不在开票名单的只读管理员不能标已开票，换一位" };
    if (新加.some((id) => !能进开票名单(id, org))) return { ok: false, error: `${名单只限财务话}，换一位` };
    const 收回 = [...原].filter((id) => !设.includes(id));
    const 存 = 设.length ? 设 : null;
    await setSetting(可标已开票键, 存);
    const 名 = new Map((await prisma.user.findMany({ where: { id: { in: [...新加, ...收回] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const 叫 = (xs: string[]) => xs.map((id) => 名.get(id) ?? "已不在的成员").join("、");
    const 段 = [...(新加.length ? [`加上 ${叫(新加)}`] : []), ...(收回.length ? [`收回 ${叫(收回)}（之前勾的不动）`] : [])];
    await recordAudit({ user: who.me, action: "update", entity: "Setting", entityId: 可标已开票键, summary: `改可标已开票名单：${段.join("；") || "没变"}`, detail: { 名单: 存, 加上: 新加, 收回 } });
    改完了();
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
