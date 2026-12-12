import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { 读组织 } from "@/lib/enterprise/org";
import { 读线部门 } from "@/lib/enterprise/assign-eta";
import { 能写话术, 能改话术, 能管场景, 能看这条话术, 我的业务线 } from "@/lib/enterprise/script-perm";
import { 能进话术库 } from "@/lib/enterprise/script-roles";
import { 查话术, 读场景 } from "@/lib/enterprise/script-lib";
import { 角色名 } from "@/lib/sync/dept-policy";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 读话术库角色, 话术库可选角色 } from "@/lib/enterprise/script-roles";
import ScriptLibraryView from "./ScriptLibraryView";
import ScriptRolesCard from "./ScriptRolesCard";
import "./script-library-page.css";

export const dynamic = "force-dynamic";

/**
 * 话术库（6.3 组织内教练·话术库）：只有名单里的角色能看（默认总管理、销售管理，script-roles.ts），按角色增改（script-perm.ts）。功能开关（能力 script-library）关着 = 404，
 * 和飞书待挑页同一写法。搜索、场景筛选走地址栏（q、scene），服务端查。
 */
export default async function ScriptLibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; scene?: string }> }) {
  const me = await requireUser();
  if (!新功能开着(能力表.话术库)) notFound();
  const org = await 读组织();
  if (!(await 能进话术库(me, org))) notFound();
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100);
  const scene = sp.scene ?? "";
  const [场景们, 话术们, 设] = await Promise.all([读场景(false), 查话术({ q, sceneId: scene || null }), 读线部门()]);
  const 视图中 = !!me.视图由;
  const 行们 = 话术们.filter((r) => 能看这条话术(me, org, r, 设)).map((r) => ({ ...r, 能改: !视图中 && 能改话术(me, org, r, 设) }));
  const 看名单 = !视图中 && 是系统管理员(me, org);
  const 名单 = 看名单 ? await 读话术库角色() : [];
  return (
    <>
    {看名单 ? <ScriptRolesCard 可选={话术库可选角色.map((k) => ({ 键: k, 名: 角色名[k] }))} 当前={[...名单]} /> : null}
    <ScriptLibraryView
      行们={行们}
      场景们={场景们}
      条件={{ q, scene }}
      能写={!视图中 && 能写话术(me, org)}
      默认业务线={我的业务线(me, org)}
      能管场景={!视图中 && 能管场景(me, org)}
    />
    </>
  );
}
