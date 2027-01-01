import { 号码脱敏器按客户 } from "@/lib/biz-core/phone-mask";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 线索关键词条件 } from "@/lib/biz-core/search-keyword";
import { getBusiness } from "@/lib/business";
import LeadsView from "./LeadsView";
import type { Prisma } from "@/generated/prisma";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 读组织, 权限组织 } from "@/lib/biz-core/org";
import { 能新建, 能管公海 } from "@/lib/biz-core/permissions"; import { 只看新建挡话 } from "@/lib/enterprise/create-why";
import { 能分配 } from "@/lib/biz-core/lead-assign";
import { 有规矩 } from "@/lib/house-rules";
import { 企业版只用项目 } from "@/lib/biz-core/project-only";
import { 读项目列表, 数待分配 } from "@/lib/project/list";
import { 先收超时的 } from "@/lib/project-core/timeout-sweep-port";
import { 待分配筛 } from "@/lib/biz-core/await-assign-core";
import { 看板分列 } from "@/lib/project/board";
import ProjectsView from "../projects/ProjectsView";
import { 改项目下一步时间 } from "@/actions/project-actions";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 自动分配能用 } from "@/lib/biz-core/auto-assign-on";
import { 每人限额能用 } from "@/lib/biz-core/paid-assign";
import { 名字打码页 } from "@/lib/biz-core/name-mask";

export const dynamic = "force-dynamic";

async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ f?: string; keyword?: string; status?: string; ownerId?: string; source?: string; pool?: string; recycled?: string; node?: string; page?: string; pageSize?: string; sort?: string; ss?: string; open?: string; dz?: string }>;
}) {
  const me = await requireUser();
  const sp = await searchParams;
  /*
    企业版只用项目：「新线索」= 项目的线索阶段（10-26 用户：「线索也要去项目里面作为三阶段」）。
    老的 Lead 表在企业版不再列；新建走项目向导，落在潜客培育。
  */
  if (await 企业版只用项目()) {
    const d = await 读项目列表(me, sp, 先收超时的, "线索");
    // 分配照老线索页的口径（下面那段），只是分的是线索阶段的项目
    const 线索分配开着 = await 规则开着("线索分配");
    const 能自动分配 = 线索分配开着 && 能分配(await 读组织(), me);
    // 「待分配新线索 N 条」那一行（11-21，替原来一事一张的黄色大卡）：同首页；正筛着它（f=await-assign）时页头已有标签，不再摆
    const 待分配 = sp.f === 待分配筛 ? null : await 数待分配(me).catch((e) => { console.error("[待分配] 新线索页没数出来", e); return null; });
    return <ProjectsView 我id={me.id} 新建挡话={只看新建挡话(await 权限组织(), me.id)} {...d} 存下一步={改项目下一步时间} 列={看板分列(d.行, undefined, undefined, d.看板合计)} 阶段="线索" 线索分配开着={线索分配开着} 能自动分配={能自动分配} 没开通自动={!自动分配能用()} 能分公海客户项目={能自动分配 && 能管公海(me, await 读组织())} 待分配={待分配} 能新建={能新建(me, await 权限组织())} />;
  }
  const where: Prisma.LeadWhereInput = {
    AND: [await 线索关键词条件(sp.keyword)],
    ...(sp.status ? { status: sp.status } : {}),
    ...(sp.ownerId ? { ownerId: sp.ownerId } : {}),
    ...(sp.source ? { source: sp.source } : {}),
  };

  const [总数, rows, users, 用着的来源, b] = await Promise.all([
    /*
      **总数要单独数一次。** 下面那条 `take: 300` 取回来的行数不是总数，
      而 DataList 的分页条会照着行数写「共 N 条」——库里 500 条线索的人
      看到的是「共 300 条」，一个错的总数（2026-09-19 报上来的）。
      count 走的是同一个 where，和列表是同一个口径。
    */
    prisma.lead.count({ where }),
    prisma.lead.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 300,
      include: { owner: { select: { name: true } } },
    }),
    负责人候选(),
    // 来源能选也能填：筛选下拉要把库里用着、设置里没有的也给出来（和客户列表的「旧职位」一个做法）。
    // 用 groupBy 让库去重：distinct 是把每条线索的来源都取回来再在 Node 里去重，
    // 5 万条线索时这一条 25 ms → 8 ms（2026-10-28 量的）。范围扩展对 groupBy 同样加限定
    prisma.lead.groupBy({ by: ["source"] }),
    getBusiness(),
  ]);
  const 来源们 = [...new Set([...b.sources, ...用着的来源.map((l) => l.source).filter(Boolean)])];
  /**
   * 新建线索默认归「我」（LeadsView 里 ownerId: me）。我不在候选名单里时——桌面端单人用，
   * 你就是管理员，灌了演示数据之后名单里只剩那四个销售——下拉会显示成一串 id
   * （2026-09-17 在真机上看到的就是 `cmu58lup…`），编辑一条归管理员的线索也是同样的显示。
   * 服务端本来就收管理员当负责人，所以把我补进名单只是让它显示成名字。
   * 这一页原来直接查 可担任负责人 而不是走 负责人候选()，连单人工作区那条回退都没有。
   */
  const 候选 = users.some((u) => u.id === me.id) ? users : [...users, { id: me.id, name: me.name, email: me.email }];

  const 按 = await 号码脱敏器按客户(rows.map((l) => l.customerId).filter((x): x is string => !!x)); // 线索挂着的客户若只因市场下级建过项目才看得到，号码一律藏（T-0527）
  // 企业版「线索分配和配额」开着、我能分配（老板、总管理员、市场管理）才摆「分配」「自动分配」；服务端还会再查一遍
  const 线索分配开着 = await 规则开着("线索分配");
  const 能自动分配 = 线索分配开着 && 能分配(await 读组织(), me);
  // 企业版转项目要记首条跟进；开了超时回收，下一步时间必填（验收 #13，服务端 转项目前查 也拦）
  const 企业版项目 = 有规矩("线索分配") && b.projectMode === true;
  const 要下一步 = 企业版项目 && (await 生效组织规则()).超时回收.开;
  return (
    <LeadsView
      总数={总数}
      me={me.id}
      users={候选}
      filters={{ keyword: sp.keyword ?? "", status: sp.status ?? "", ownerId: sp.ownerId ?? "", source: sp.source ?? "" }}
      来源们={来源们}
      能自动分配={能自动分配}
      没开通自动={!自动分配能用()}
      不显配额={!每人限额能用()}
      企业版项目={企业版项目}
      要下一步={要下一步}
      线索分配开着={线索分配开着}
      联系人附件={有规矩("线索分配")}
      rows={rows.map((l) => ({
        id: l.id,
        name: l.name,
        contact: l.contact,
        // 共享试用区打码，和客户、联系人同一个出口（2026-10-02 排查 A6）
        phone: 按(l.customerId)(l.phone),
        email: l.email,
        industry: l.industry,
        source: l.source,
        status: l.status,
        remark: l.remark,
        ownerId: l.ownerId,
        ownerName: l.owner?.name ?? "—",
        customerId: l.customerId,
        createdAt: l.createdAt.toISOString(),
        updatedAt: l.updatedAt.toISOString(),
      }))}
    />
  );
}

/** 名字里的手机号按看的人打码（T-1099） */
export default 名字打码页(LeadsPage);
