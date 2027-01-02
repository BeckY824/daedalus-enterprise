import type { ReactNode } from "react";
import { 签约日期开着 } from "@/lib/project-core/sign-date-on";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma";
import type { SessionUser } from "@/lib/auth";
import { 看板分列 } from "@/lib/project/board";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 读项目列表, 数待分配 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 待分配筛 } from "@/lib/biz-core/await-assign-core";
import { 有规矩 } from "@/lib/house-rules";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 读组织, 权限组织 } from "@/lib/biz-core/org";
import { 能管公海, 能新建 } from "@/lib/biz-core/permissions"; import { 只看新建挡话 } from "@/lib/enterprise/create-why";
import { 能分配 } from "@/lib/biz-core/lead-assign";
import { 离职交接入口 } from "@/lib/enterprise/offboard-handover";
import { 看板口 } from "@/packs/board-steps";
import UnsignedDateNote from "@/components/UnsignedDateNote";
import { 数没填签约两类 } from "@/lib/enterprise/home-cards-db"; import { 首页卡的人 } from "@/lib/biz-core/home-card-people";
import { 读批次, 批次参数, 批次条件 } from "@/lib/project-core/import-batch";
import { 读统计起算日, 统计起算条件 } from "@/lib/biz-core/stats-start";
import ProjectsView from "./ProjectsViewLazy";
import { 改项目下一步时间 } from "@/actions/project-actions";
import { 项目页筛选 } from "./page-query";
import { 自动分配能用 } from "@/lib/biz-core/auto-assign-on";
import { 本月起止 } from "@/lib/project-core/home-cards";
import { 看不到的签约单数, 看不到的签约话 } from "@/lib/project/sign-stats-db";
import { 名字打过码 } from "@/lib/biz-core/name-mask";

/** 项目页（看板 / 列表）认的地址栏参数 */
export type 项目页参数 = { keyword?: string; ownerId?: string; pool?: string; recycled?: string; f?: string; phase?: string; node?: string; creator?: string; channelId?: string; channelIds?: string; level?: string; projTag?: string; source?: string; createdFrom?: string; createdTo?: string; onlyNew?: string; stat?: string; open?: string; dz?: string; ss?: string; phone?: string; page?: string; pageSize?: string; sort?: string; q?: string; hl?: string };


/**
 * 项目页的取数和画法：/projects 和企业版客户页的「看板」视图（11-12 客户详情合并第 3 批）共用这一份，取数、可见范围、
 * 批量分配、项目组邀请、线索复核都一样（「我的卡点」那块 11-19 拿掉，只在复盘页「卡点」页签看）。
 * 客户页：只画看板那一块（页头、筛选行是客户页的，C17 / C18），项目按客户页那一行筛出来的客户收窄（客户 = null 是没筛客户）。
 * 落在：整页画在别的地址上（X-107：市场角色的客户页就是这一整页，筛选、翻页留在 /customers，页头叫客户）
 */
async function 项目页未打码(me: SessionUser, 原: 项目页参数, 客户页?: { 客户: Prisma.CustomerWhereInput | null; 仅项目客户: Prisma.CustomerWhereInput | null }, 落在?: { 基址: string; 标题: string; 换回客户列表?: boolean; 能新建客户?: boolean; 项目视图?: boolean; 顶条?: ReactNode }) {
  // 能新建（D29，设计语言 E2）：/projects 也按 能新建和领取 摆「新增项目」——只读管理员、没设业务角色的不摆，同新线索页、客户页
  // 落在.能新建客户 = 能新建和领取：市场角色客户页「新建 ▾」两项（新建客户、新建项目）服务端都按这一条拒，两项共用
  // 地址栏 → 条件：和看板列底「再看」同一份（page-query.ts）
  const { sp, hl } = 项目页筛选(原);
  // 企业版：项目公海统一在 /pool（P7），?pool=1 的老链接（含页签、带 recycled 收回次数筛的）转过去，关键词带上
  if (有规矩("项目") && sp.pool === "1") redirect(sp.keyword ? `/pool?${new URLSearchParams({ keyword: sp.keyword })}` : "/pool");
  // 企业版阶段筛到「线索」：分配入口也摆在项目列表（11-01 会议 §5），谁能分照新线索页（leads/page.tsx）同一个口径
  const 筛线索 = 有规矩("项目") && sp.phase === "线索";
  const 线索分配开着 = 筛线索 && (await 规则开着("线索分配"));
  const 能自动分配 = 线索分配开着 && 能分配(await 读组织(), me);
  /*
    看板每列各自取数（11-12 用户：「如果有的话为什么不安排在首页？」→「按建议改，每列各自取数」）：每列按最近改过各取前 20，
    列底「再看 20 个」接着取（客户页 actions/customer-board-actions.ts，别处 projects/board-actions.ts）。
    客户页看板服务端知道画的是看板：整页共用的那一页只在能「分配」时取（分配会临时切到项目列表，ProjectsView 去分配）。
    /projects、市场角色「我分出去的」的看板 / 列表是浏览器里切的，服务端不知道画哪个：两份都取，列表视图照旧
  */
  const d = await 读项目列表(me, 客户页 ? { ...sp, 客户: 客户页.客户, 仅项目客户: 客户页.仅项目客户 } : sp, 公海超时收回, undefined, { 每列: true, 要列表页: !客户页 || 能自动分配 });
  // 客户页「项目」视图、市场角色从线索入口进来的：原新线索页那一行「待分配 N 条」搬到这里
  const 待分配 = (落在?.项目视图 || (落在?.换回客户列表 && 筛线索)) && sp.f !== 待分配筛 ? await 数待分配(me).catch((e) => { console.error("[待分配] 项目视图没数出来", e); return null; }) : null;
  // 客户页看板（C5，P-界面-19 ②）：卡片客户名后的三态色点，这一屏看得到的卡片（每列的 + 列表页的）一次取钟；三态关着、不是客户页不取
  // 本月赢单筛选头上补两句没填签约日期的说明（暂按 X 单 / 没算 N 单；N 和 ?f=no-sign-date 名单同条件同圈人），都为 0 不显示
  // 257：地址栏选了人 / 批次的，数和链接都跟着；人 = 地址栏的人 ∩ 本人那一圈（不信地址栏：不在圈里的 = 空，数 0），不给 = 本人那一圈
  let 没填: Awaited<ReturnType<typeof 数没填签约两类>> | null = null;
  let 转走 = 0; // 签约算这圈人的、已转给同事看不到的：只写一句几单（T-1487）
  let 没填链接: { ownerId?: string; batch?: string; ss?: boolean } = {};
  if (!客户页 && 签约日期开着() && sp.f === "month-won") {
    const 圈 = typeof sp.ownerId === "string" && sp.ownerId ? await 首页卡的人(me) : undefined;
    const 人 = typeof sp.ownerId === "string" && sp.ownerId ? (圈 === undefined || 圈.includes(sp.ownerId) ? sp.ownerId : []) : undefined;
    const 批 = 读批次(sp.batch);
    const 签约人 = 人 ?? (await 首页卡的人(me));
    const 截 = sp.ss === "1" ? await 统计起算条件() : undefined, 批条 = 批次条件(批), 月 = 本月起止(new Date());
    if (签约人 !== undefined) 转走 = await 看不到的签约单数(签约人, { gte: 月.起, lt: 月.止 }, [...(截 ? [截] : []), ...(批条 ? [批条] : [])]);
    没填 = await 数没填签约两类(me, { 本月赢单: new Date(), ...(人 !== undefined ? { 人 } : {}), 批, 按起算: sp.ss === "1" });
    没填链接 = { ...(typeof 人 === "string" ? { ownerId: 人 } : {}), ...(批 ? { batch: 批次参数(批) } : {}), ...(sp.ss === "1" && (await 读统计起算日()) ? { ss: true } : {}) };
  }
  const 赢单注 = 没填 ? <><UnsignedDateNote n={没填.没算} 暂按={没填.暂按} 链接={没填链接} />{转走 > 0 && <p className="chart-tip">{看不到的签约话(转走)}</p>}</> : null;
  const 三态点 = 客户页 ? await 看板口.看板三态点([...d.行, ...Object.values(d.每列 ?? {}).flat()]) : undefined;
  return <ProjectsView 我id={me.id} 新建挡话={只看新建挡话(await 权限组织(), me.id)} 三态点={三态点} {...d} 存下一步={改项目下一步时间} 列={看板分列(d.行, 有规矩("项目") ? 字典of(true, d.出口叫法) : undefined, sp.phase, d.看板合计, d.每列)} 线索分配开着={线索分配开着} 能自动分配={能自动分配} 没开通自动={!自动分配能用()} 能分公海客户项目={能自动分配 && 能管公海(me, await 读组织())} 待交接={有规矩("项目") && !客户页 ? await 离职交接入口(me) : null} 高亮={typeof hl === "string" && hl ? hl : undefined} 客户页={!!客户页} 基址={落在?.基址} 标题={落在?.标题} 换回客户列表={!!落在?.换回客户列表} 项目视图={!!落在?.项目视图} 待分配={待分配} 能新建客户={!!落在?.能新建客户} 顶条={赢单注 ? (落在?.顶条 ? <>{落在.顶条}{赢单注}</> : 赢单注) : 落在?.顶条} 能新建={落在?.换回客户列表 ? !!落在.能新建客户 : 客户页 ? undefined : 能新建(me, await 权限组织())} />;
}

export async function 项目页(...a: Parameters<typeof 项目页未打码>): ReturnType<typeof 项目页未打码> {
  return 名字打过码(await 项目页未打码(...a));
}
