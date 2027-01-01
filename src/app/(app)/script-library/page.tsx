import { 名字打码页 } from "@/lib/enterprise/name-mask";
import NoAccessPage from "@/components/NoAccessPage";
import { requireUser } from "@/lib/auth";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { 读组织, 权限组织, 是系统管理员of } from "@/lib/enterprise/org";
import { 读线部门 } from "@/lib/enterprise/assign-eta";
import { 能写话术, 能改话术, 能管场景, 能看这条话术, 我的业务线, 新建可选业务线 } from "@/packs/coach/lib/script-perm";
import { 查话术, 读场景 } from "@/packs/coach/lib/script-lib";
import { 角色名 } from "@/lib/role-policy";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 能进话术库, 读话术库角色, 话术库可选角色 } from "@/packs/coach/lib/script-roles";
import NoScriptAccess from "@/packs/coach/ui/script-library/NoScriptAccess";
import ScriptRolesCard from "@/packs/coach/ui/script-library/ScriptRolesCard";
import { 读附件 } from "@/lib/pack-read";
import { 认附件父记录 } from "@/app/api/attachments/access";
import { 录音加精开着, 能进待确认 } from "@/packs/coach/lib/recording-star";
import ScriptLibraryView from "@/packs/coach/ui/script-library/ScriptLibraryView";
import StarPending from "@/packs/coach/ui/script-library/StarPending";
import StarTabs from "@/packs/coach/ui/script-library/StarTabs";
import { PageHead } from "@/components/ui";
import PlaybookTab from "@/packs/coach/ui/script-library/PlaybookTab";
import { 能看打法页, 能写教练打法, 能写行业打法, 能审打法, 读我跟的教练 } from "@/packs/coach/lib/playbook-gate";
import { 有业务角色 } from "@/lib/enterprise/permissions";
import { 销售角色们 } from "@/lib/role-policy";
import "@/packs/coach/ui/script-library/playbook.css";
import "@/packs/coach/ui/script-library/script-library-page.css";


export const dynamic = "force-dynamic";

/**
 * 话术库（6.3 组织内教练·话术库）：只有名单里的角色能看（默认总管理、销售管理，script-roles.ts），按角色增改（script-perm.ts）。功能开关（能力 script-library）关着 = 说「还没打开」、开着但没权限 = 说明页（NoScriptAccess），
 * 和飞书待挑页同一写法。搜索、场景筛选走地址栏（q、scene），服务端查。
 */
async function ScriptLibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; scene?: string; tab?: string }> }) {
  const me = await requireUser();
  if (!新功能开着(能力表.话术库)) return <NoAccessPage 类型="未打开" />;
  const org = await 读组织();
  const 进库 = await 能进话术库(me, org);
  // 没话术库权限、只因勾了录音确认角色或打法进来的人：不显示「话术」页签、不给话术列表
  const 只待确认 = !进库 && (await 能进待确认(me, org));
  const 打法页 = await 能看打法页(me, 进库);
  // 开关开着但这位没权限（不在名单里、也不是录音确认人）：说清原因，不落到通用的「没有找到这条记录」
  if (!进库 && !只待确认 && !打法页) return <NoScriptAccess />;
  const sp = await searchParams;
  const 加精开 = 录音加精开着();
  const 有待确认 = 只待确认 || (进库 && 加精开);
  const 页签 = (当前: "library" | "pending" | "playbook") => ([进库, 有待确认, 打法页].filter(Boolean).length > 1 ? <StarTabs 当前={当前} 库={进库} 待确认={有待确认} 打法={打法页} /> : null);
  if (打法页 && (sp.tab === "playbook" || (!进库 && !只待确认))) {
    const [能写行业, 能写教练, 能审, 跟谁, 组织] = await Promise.all([能写行业打法(me), 能写教练打法(me), 能审打法(me), 读我跟的教练(me.id), 权限组织()]);
    return (<div className="wmod-page"><PageHead title="话术库" subtitle="遇到什么情况、怎么判断、怎么说" />{页签("playbook")}<PlaybookTab 我={me.id} 能写行业={能写行业} 能写教练={能写教练} 能审={能审} 是管理员={!!组织 && 是系统管理员of(组织, me.id)} 销售={有业务角色(me, org, ...销售角色们)} 跟谁={跟谁} /></div>);
  }
  if (只待确认 || (加精开 && sp.tab === "pending")) {
    const 场景们 = await 读场景(false);
    return (<div className="wmod-page"><PageHead title="话术库" subtitle="大家提名的录音，听过确认了才进话术库" />{页签("pending")}<StarPending 场景们={场景们} 视图中={!!me.视图由} /></div>);
  }
  const q = (sp.q ?? "").slice(0, 100);
  const scene = sp.scene ?? "";
  const [场景们, 话术们, 设] = await Promise.all([读场景(false), 查话术({ q, sceneId: scene || null }), 读线部门()]);
  const 视图中 = !!me.视图由;
  // 来源录音能不能听：按附件同一个可见判定（看不到那条沟通记录的人只看文字）
  const 可听 = async (id: string | null) => {
    if (!id) return false;
    const a = await 读附件("教练").attachment.findFirst({ where: { id } });
    return !!a && !("错" in (await 认附件父记录(a, false)));
  };
  const 行们 = await Promise.all(话术们.filter((r) => 能看这条话术(me, org, r, 设)).map(async (r) => ({ ...r, 能改: !视图中 && 能改话术(me, org, r, 设), 来源可听: await 可听(r.来源录音) })));
  const 看名单 = !视图中 && 能改后台设置(me, org);
  const 名单 = 看名单 ? await 读话术库角色() : [];
  return (
    <div className="wmod-page">
    <ScriptLibraryView
      页头下={<>
        {看名单 ? <ScriptRolesCard 可选={话术库可选角色.map((k) => ({ 键: k, 名: 角色名[k] }))} 当前={[...名单]} /> : null}
        {页签("library")}
      </>}
      行们={行们}
      库空={!q && !scene && 话术们.length === 0}
      场景们={场景们}
      条件={{ q, scene }}
      能写={!视图中 && 能写话术(me, org)}
      默认业务线={我的业务线(me, org)}
      可选业务线={新建可选业务线(me, org, 设)}
      能管场景={!视图中 && 能管场景(me, org)}
    />
    </div>
  );
}

export default 名字打码页(ScriptLibraryPage);
