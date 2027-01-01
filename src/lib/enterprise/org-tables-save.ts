/** 组织设置里三张整份存的卡：字段权限、后台设置谁能改、回收站副手（T-1594：两人先后存不互相盖）。能不能改由调用处先判 */
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 合着存设置 } from "@/lib/settings-merge-save";
import { 角色名 } from "@/lib/role-policy";
import { 字段, 字段名们, 字段级别of, 字段权限key, 规整字段配置, type 字段配置, type 字段名 } from "@/lib/biz-core/field-perm-table";
import { 改权限key, 规整改权限, 设置项, 设置项们, 谁能改, 谁能改的话, type 改权限配置, type 设置项名 } from "@/lib/biz-core/edit-perm-table";
import { 规整市场部门 } from "@/lib/biz-core/market";

type 人 = { id: string; name: string };
type 结果 = { ok: true } | { ok: false; error: string };
const 级别名 = { 改: "能改", 看: "只能看", 藏: "看不到" } as const;
const 角色叫 = (r: string) => (角色名 as Record<string, string>)[r] ?? r;

export async function 合存字段权限(me: 人, 配置: unknown, 看到的?: unknown): Promise<结果> {
  const r = await 合着存设置<字段配置>(字段权限key, 规整字段配置(配置), 看到的 === undefined ? undefined : 规整字段配置(看到的), {
    读: 规整字段配置,
    摊: (v) => Object.fromEntries(字段名们.map((f) => [f, { ...v[f] }])),
    收: (合) => 规整字段配置(合),
    叫: ([f, 角]) => `${字段[f as 字段名]?.名 ?? f}（${角色叫(角)}）`,
  });
  if ("error" in r) return { ok: false, error: r.error };
  const 变 = 字段名们.flatMap((f) => [...new Set([...Object.keys(r.旧[f] ?? {}), ...Object.keys(r.新[f] ?? {})])].flatMap((角) => {
    const [前, 后] = [r.旧, r.新].map((t) => 字段级别of(t, f, 角 as never));
    return 前 === 后 ? [] : [`${字段[f].名}（${角色叫(角)}）${级别名[前]} → ${级别名[后]}`];
  }));
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 字段权限key, summary: `改字段权限表：${变.join("；") || "没变"}`.slice(0, 480), detail: { 改了: 变, 存成: r.新 } });
  return { ok: true };
}

export async function 合存改权限(me: 人, 配置: unknown, 看到的?: unknown): Promise<结果> {
  const r = await 合着存设置<改权限配置>(改权限key, 规整改权限(配置), 看到的 === undefined ? undefined : 规整改权限(看到的), {
    读: 规整改权限,
    // 没存过的项按默认比；合完和原来一样的不写进库，默认以后变了还跟着走
    摊: (v) => Object.fromEntries(设置项们.map((项) => [项, [...谁能改(v, 项)]])),
    收: (合, 最新) => {
      const 新 = 规整改权限(合);
      if (看到的 === undefined) return 规整改权限(配置);
      return Object.fromEntries(设置项们.flatMap((项) => {
        const 值 = 新[项]?.join() === 谁能改(最新, 项).join() ? 最新[项] : 新[项];
        return 值 ? [[项, 值]] : [];
      })) as 改权限配置;
    },
    叫: ([项]) => 设置项[项 as 设置项名]?.名 ?? 项,
  });
  if ("error" in r) return { ok: false, error: r.error };
  const 说 = 设置项们.map((项) => `${设置项[项].名}：${谁能改的话(r.新, 项).replace(/^只有|能改$/g, "")}`).join("；");
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 改权限key, summary: `改后台设置谁能改（${说}）`, detail: r.新 });
  return { ok: true };
}

export async function 合存副手(me: 人, 键: string, 设: string[], 看到的?: unknown): Promise<结果> {
  const r = await 合着存设置<string[]>(键, 设, 看到的 === undefined ? undefined : (规整市场部门(看到的) ?? []), {
    读: (x) => 规整市场部门(x) ?? [],
    摊: (v) => ({ 人: v }),
    收: (合) => (合.人 as string[] | undefined) ?? [],
    叫: () => "回收站副手",
    存成: (v) => (v.length ? v : null),
  });
  if ("error" in r) return { ok: false, error: r.error };
  const 名 = r.新.length ? (await 分段查(r.新, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { name: true } }))).map((u) => u.name).join("、") : "清空";
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 键, summary: `改回收站副手（${名}）`, detail: r.新.length ? r.新 : null });
  return { ok: true };
}
