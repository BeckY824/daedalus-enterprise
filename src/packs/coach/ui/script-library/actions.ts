"use server";

/**
 * 话术库的写入口（6.3，12-11）：新建 / 编辑 / 删除话术、新增 / 改名 / 停用场景。
 * 每个动作先看功能开关（能力 script-library 关着一律拒绝），再看视图模式（只读），再按 script-perm.ts 判权限，最后写库并记审计。
 */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { 读组织 } from "@/lib/biz-core/org";
import { 读线部门 } from "@/lib/enterprise/assign-eta";
import { 能写话术, 能改话术, 能管场景, 能看这条话术, 新建可选业务线 } from "@/packs/coach/lib/script-perm";
import { 能改后台设置 } from "@/lib/biz-core/permissions";
import { 角色名 } from "@/lib/role-policy";
import { 读话术库角色, 存话术库角色, 能进话术库, 话术库可选角色 } from "@/packs/coach/lib/script-roles";
import { 新建话术, 改话术, 删话术, 读一条, 新增场景, 改场景名, 停用场景, 读场景 } from "@/packs/coach/lib/script-lib";

type 结果 = { ok: true } | { ok: false; error: string };
const 没开话 = "话术库没有开通";

async function 门() {
  const me = await requireUser();
  if (!新功能开着(能力表.话术库)) return { ok: false, 错: 没开话 } as const;
  if (me.视图由) return { ok: false, 错: "视图模式下不能改话术库" } as const;
  const org = await 读组织();
  if (!(await 能进话术库(me, org))) return { ok: false, 错: 没开话 } as const;
  return { ok: true, me, org, 设: await 读线部门() } as const;
}

const 文 = (v: unknown) => (typeof v === "string" ? v : "");
const 场景值 = (v: unknown) => (typeof v === "string" && v ? v : null);

export async function 存新话术(title: string, body: string, sceneId: string | null, bizLine: string | null = null): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门();
    if (!g.ok) return { ok: false, error: g.错 };
    if (!能写话术(g.me, g.org)) return { ok: false, error: "你的角色不能写话术" };
    if (!能看这条话术(g.me, g.org, { bizLine: 场景值(bizLine) }, g.设)) return { ok: false, error: "你不能把话术放到自己看不到的业务线" };
    const 线 = 场景值(bizLine);
    if (线 && !新建可选业务线(g.me, g.org, g.设).includes(线)) return { ok: false, error: "新建话术只能选你自己的业务线或通用" };
    const r = await 新建话术(g.me.id, { title: 文(title), body: 文(body), sceneId: 场景值(sceneId), bizLine: 场景值(bizLine) });
    if (!r.ok) return r;
    await recordAudit({ user: g.me, action: "create", entity: "EntScript", entityId: r.id, summary: `新建话术「${文(title).trim()}」，业务线 ${文(bizLine)}` });
    revalidatePath("/script-library");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 存话术修改(id: string, title: string, body: string, sceneId: string | null, bizLine: string | null = null): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门();
    if (!g.ok) return { ok: false, error: g.错 };
    const 条 = await 读一条(文(id));
    if (!条) return { ok: false, error: "这条话术已经不在了，刷新看看" };
    if (!能改话术(g.me, g.org, 条, g.设)) return { ok: false, error: "你不能改这条话术（销售只能改自己写的，也不能动自己看不到的业务线）" };
    if (!能看这条话术(g.me, g.org, { bizLine: 场景值(bizLine) }, g.设)) return { ok: false, error: "你不能把话术改到自己看不到的业务线" };
    const 线 = 场景值(bizLine);
    if (线 && 线 !== 条.bizLine && !新建可选业务线(g.me, g.org, g.设).includes(线)) return { ok: false, error: "业务线只能改成你自己的业务线或通用" };
    const r = await 改话术(条.id, { title: 文(title), body: 文(body), sceneId: 场景值(sceneId), bizLine: 场景值(bizLine) });
    if (!r.ok) return r;
    // 业务线每次改都留痕（谁、从什么改成什么、何时 = 审计里的人、摘要、时间）
    if ((条.bizLine ?? "") !== 文(bizLine)) {
      await recordAudit({ user: g.me, action: "update", entity: "EntScript", entityId: 条.id, summary: `话术「${条.title}」业务线 ${条.bizLine ?? "（空）"} → ${文(bizLine)}` });
    }
    await recordAudit({ user: g.me, action: "update", entity: "EntScript", entityId: 条.id, summary: `修改话术「${条.title === 文(title).trim() ? 条.title : `${条.title}→${文(title).trim()}`}」` });
    revalidatePath("/script-library");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 删一条话术(id: string): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门();
    if (!g.ok) return { ok: false, error: g.错 };
    const 条 = await 读一条(文(id));
    if (!条) return { ok: false, error: "这条话术已经不在了，刷新看看" };
    if (!能改话术(g.me, g.org, 条, g.设)) return { ok: false, error: "你不能删这条话术（销售只能删自己写的，也不能动自己看不到的业务线）" };
    await 删话术(条.id, new Date());
    await recordAudit({ user: g.me, action: "delete", entity: "EntScript", entityId: 条.id, summary: `删除话术「${条.title}」` });
    revalidatePath("/script-library");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 加场景(name: string): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门();
    if (!g.ok) return { ok: false, error: g.错 };
    if (!能管场景(g.me, g.org)) return { ok: false, error: "只有销售管理及以上能增改场景" };
    const r = await 新增场景(g.me.id, 文(name));
    if (!r.ok) return r;
    await recordAudit({ user: g.me, action: "create", entity: "EntScriptScene", entityId: r.id, summary: `新增话术场景「${文(name).trim()}」` });
    revalidatePath("/script-library");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 改场景(id: string, name: string): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门();
    if (!g.ok) return { ok: false, error: g.错 };
    if (!能管场景(g.me, g.org)) return { ok: false, error: "只有销售管理及以上能增改场景" };
    const 旧名 = (await 读场景(true)).find((x) => x.id === 文(id))?.name ?? "（未知）";
    const r = await 改场景名(文(id), 文(name));
    if (!r.ok) return r;
    await recordAudit({ user: g.me, action: "update", entity: "EntScriptScene", entityId: 文(id), summary: `话术场景「${旧名}」改名为「${文(name).trim()}」` });
    revalidatePath("/script-library");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 停场景(id: string): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门();
    if (!g.ok) return { ok: false, error: g.错 };
    if (!能管场景(g.me, g.org)) return { ok: false, error: "只有销售管理及以上能增改场景" };
    const r = await 停用场景(文(id), new Date());
    if (!r.ok) return r;
    await recordAudit({ user: g.me, action: "update", entity: "EntScriptScene", entityId: 文(id), summary: "停用话术场景" });
    revalidatePath("/script-library");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/** 谁能用话术库（名单）：只有系统管理员能改；默认总管理 + 销售管理，要加人（如销售）在这里勾，写审计 */
export async function 存话术库名单(角色们: string[]): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  try {
    const me = await requireUser();
    if (me.视图由) return { ok: false, error: "视图模式下不能改话术库" };
    const org = await 读组织();
    if (!新功能开着(能力表.话术库)) return { ok: false, error: 没开话 };
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改谁能用话术库" };
    const 要存 = Array.isArray(角色们) ? 话术库可选角色.filter((r) => 角色们.includes(r)) : [];
    if (!要存.length) return { ok: false, error: "至少选一个角色" };
    const 旧 = await 读话术库角色();
    const 新 = await 存话术库角色(要存);
    await recordAudit({ user: me, action: "update", entity: "EntScript", entityId: "roles", summary: `话术库可用角色 ${旧.map((r) => 角色名[r]).join("、") || "（无）"} → ${新.map((r) => 角色名[r]).join("、") || "（无）"}` });
    revalidatePath("/script-library");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
