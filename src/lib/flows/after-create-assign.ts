/**
 * 新建项目时的「分配方式」（企业版，10-27 A7；11-01 会议 §1 / §3、清单 A6–A10）：建档向导、客户页新开项目共用。
 * 不是 server action（"use server" 文件只能导出给浏览器调的 action；这两个要带 me，只能服务端自己调）。
 */
import { revalidatePath } from "next/cache";
import type { requireUser } from "@/lib/auth";
import { 我能用的分配方式, 挡分配方式, 是分配方式序号, type 分配方式序号 } from "@/lib/biz-core/dict";
import { 放回公海 } from "@/lib/flows/release-to-pool";
import { 读组织 } from "@/lib/biz-core/org";
import { 没设业务角色 } from "@/lib/biz-core/permissions";
import { 标待分配 } from "@/lib/enterprise/await-assign";
import { 待分配停线索验证 } from "@/lib/biz-core/first-node-db";
import { 挑不到原因 } from "@/lib/biz-core/await-assign-core";
import { 读市场成员们 } from "@/lib/biz-core/market-members-db";
import { 默认分配方式, 是销售角色, 算市场, type 项目线 } from "@/lib/biz-core/assign-line";
import { 角色们算市场成员 } from "@/lib/project-core/org-core";
import { 页面动作 } from "@/lib/biz-core/page-acts";
import { 服务端出错话 } from "@/lib/action-error";
import { 标定时分配 } from "@/lib/enterprise/scheduled-assign";
import { 认定时分配, 短时刻 } from "@/lib/project-core/time-fields";
import { prisma } from "@/lib/prisma";
import { 按区域分配, 区域未填提示, type 分配方向 } from "@/lib/biz-core/customer-region";
import { 本人线of } from "@/lib/enterprise/assign-direction-db";
import { 可指定的人 } from "@/lib/enterprise/assign-eta";
import { 暂停可指定的人 } from "@/lib/enterprise/leave-manual-assign";
import { 新建指定候选表, 指定方向暂停灰显表, type 指定候选表 } from "@/lib/enterprise/assign-direction-pick";
import type { 线 } from "@/lib/biz-core/lead-assign";
import { 市场判定开着 } from "@/lib/biz-core/market-judge";

/** 新线索能手动分配 / 点自动分配的（A7）：和 lead-assign.ts 能分配 同一组业务角色 */
/** 提醒谁（11-21 起按线索算，同首页「待分配新线索」：本线销售管理、条线总管理、系统管理员，市场管理只管自己圈里建的，P-转-42） */
const 能分配的人 = "能分配的人（本线销售管理、总管理员等）";

/** 选「暂不分配」建好后回的那句（P-转-03） */
export const 暂不分配提示 = "已记在你名下，在潜客培育自己跟进；之后可以再分配";

type 我 = Awaited<ReturnType<typeof requireUser>>;
export type 定好的分配 = { i: 分配方式序号; 名: string };

function 刷新(projectId: string) {
  revalidatePath("/projects");
  revalidatePath("/leads");
  revalidatePath(`/projects/${projectId}`);
}

/**
 * F-083（P-转-32）：市场成员选「指定分配」、负责人留着默认的自己 = 暂不分配（和系统代建给自己 self-assign-mode.ts 同一口径，客户转让框才摆自动分配）。
 * 市场判定（E-951）开着时它也就按暂不分配推出「不合格·潜客培育」、不再拦（12-18）；选了指定时间照拦（暂不分配不用定时）。
 * 兼销售 / 销售管理的按销售算（P-转-20）、不是市场成员的，都照旧记指定分配。新建客户弹窗、建档向导、客户页新建项目共用 定分配方式 这一处
 */
async function 市场成员选了自己(me: 我): Promise<boolean> {
  const org = await 读组织();
  const 角色们 = org.成员.get(me.id)?.角色们 ?? [];
  if (角色们.some((r) => r === "sales" || r === "sales_mgr")) return false;
  return 算市场(角色们, (await 读市场成员们(org)).has(me.id));
}

/**
 * 这次用哪种分配方式：传了就用传的；没传（老草稿、老调用）照负责人推：选了别人 / 没选 = 指定分配（没选照旧拦「请选项目负责人」），
 * 建给自己 = 个人自持，用不了个人自持的 = 暂不分配。推出来的也要过「谁能用」。
 * 界面上的默认值（市场 → 自动，销售 → 个人自持，其他 → 暂不分配；市场 = 市场管理 + 渠运 + 按部门认的市场成员，X-93）在 assign-line.ts 默认分配方式，由页面先填好
 */
export async function 定分配方式(me: 我, 项目: { 分配方式?: number | null; ownerId?: string | null; 定时分配?: unknown } | undefined): Promise<定好的分配 | { error: string }> {
  const 能用 = await 我能用的分配方式(me);
  const 传 = 项目?.分配方式;
  if (传 !== undefined && 传 !== null && !是分配方式序号(传)) return { error: "没有这种分配方式，刷新后再选" };
  const 有 = (i: 分配方式序号) => 能用.some((x) => x.i === i);
  const 自指定 = 传 === 0 && !!项目?.ownerId && 项目.ownerId === me.id && 有(3) && (await 市场成员选了自己(me));
  // 暂不分配不用定时：选了「指定时间」会被悄悄丢掉，不如当场说清
  if (自指定 && 项目?.定时分配 !== undefined && 项目.定时分配 !== null && !(typeof 项目.定时分配 === "string" && !项目.定时分配.trim())) return { error: "暂不分配不用定时：去掉「指定时间」，或把负责人改成一位销售" };
  const i: 分配方式序号 = 自指定 ? 3 : 是分配方式序号(传) ? 传 : 项目?.ownerId !== me.id ? 0 : 有(4) ? 4 : 有(3) ? 3 : 0;
  const 中 = 能用.find((x) => x.i === i);
  if (中) return 中;
  return { error: (await 挡分配方式(me, i)) ?? "这种分配方式已停用，换一种" };
}

/**
 * 建好之后：
 * - 自动分配：转给挑中的人。只改项目，客户负责人不动；例外是客户负责人是市场、挑中销售（X-18）：算转客户，客户连名下全部项目给销售（含同事在推的，P-转-07），
 *   原负责人的待办、计划留在他名下（P-转-10）。没分出去（例如这条线的人全暂停）= 留在新线索待分配，提醒市场管理、销售管理、总管理员（A11）。
 *   不看配额、不看持有上限（A10 / A11：不限额）。业务线建之前就拦了必填（A1）；选了「暂不分配」的不自动分，直接待分配、不提醒
 * - 暂不分配：建的人自己负责，项目在线索·潜客培育自己跟进（P-转-03、X-90）；不标待分配、算他持有，之后照常可以再分配
 * - 公海捞取：放进项目公海
 * - 个人自持、指定分配：建好就在负责人名下，不用再动
 * 建档本身算成了，没成的回一句提示。转走 = 项目已不在我名下
 */
export async function 建好再分(me: 我, 分配: 定好的分配, projectId: string, 项目名: string, 业务线?: 项目线 | null, 定时?: 定时分配 | null,
  /**
   * 分配方向（11-18）：市场成员选自动分配时建档那一刻算好的（手动改的 = 来源「手动」，没改 = 默认算的），和记进项目业务线的是同一个结果，
   * 原样交给 向导自动分配，不再按库里的号重算一遍（审核 11-18 P2-4）；别的角色不传
   */
  方向?: 分配方向): Promise<{ 提示: string; 转走: boolean } | null> {
  if (分配.i === 1 && 业务线 === "暂不分配") {
    await 标待分配(projectId, null);
    await 待分配停线索验证(projectId, me.id);
    刷新(projectId);
    return { 提示: `业务线是「暂不分配」，不自动分：已留在新线索待分配，等${能分配的人}分`, 转走: false };
  }
  // 指定分配时间（11-17 PR3）：选了「指定时间」= 先留在我名下待分配（定时），不发催分提醒，到点由后台分（scheduled-assign.ts）
  if (定时 && (分配.i === 0 || 分配.i === 1)) {
    await 标定时分配(projectId, 定时.at, 定时.接手人);
    await 待分配停线索验证(projectId, me.id);
    刷新(projectId);
    const 给谁 = 定时.接手人 ? `分给 ${(await prisma.user.findUnique({ where: { id: 定时.接手人 }, select: { name: true } }))?.name ?? "选的那位"}` : "按自动分配分出去";
    return { 提示: `已定时：${短时刻(定时.at)} ${给谁}；到点前留在新线索待分配`, 转走: false };
  }
  if (分配.i === 1) {
    // 分配方向（11-18）：市场成员建档时算好的那个（手动 / 默认）原样交过去。别的角色 向导自动分配 不看这一格
    // 没登记或别的原因抛错：按「没分出去」走，不让整次建档报错（T-1798）
    const r = await 页面动作("向导自动分配")(projectId, 方向).catch((e) => {
      console.error("[建好再分] 自动分配抛错", e);
      return { ok: false as const, error: 服务端出错话 };
    });
    // 市场成员按客户区域分（P-转-26）、客户没填区域时两条线都算：提示里说一句，建议补区域
    if (r.ok) return { 提示: `已按「${分配.名}」分给 ${r.接手人}${r.区域未填 ? `（${区域未填提示}）` : ""}`, 转走: true };
    // 只交原因本身：r.error 带着「这条新线索留在原处，可以手动指派」，和「已留在新线索待分配」一句里两种说法（11-21）
    // 抛错可能发生在分完之后：项目有负责人、且已经不是我，就别标待分配
    const 现 = await prisma.project.findUnique({ where: { id: projectId }, select: { ownerId: true } });
    if (现?.ownerId && 现.ownerId !== me.id) return { 提示: `已按「${分配.名}」分出去了`, 转走: true };
    const 为什么 = 挑不到原因(r.error);
    await 标待分配(projectId, { org: await 读组织(), 名: 项目名, 谁建的: me.name, 为什么 });
    await 待分配停线索验证(projectId, me.id);
    刷新(projectId);
    return { 提示: `「${分配.名}」没分出去：${为什么}。已留在新线索待分配，已提醒${能分配的人}`, 转走: false };
  }
  // 暂不分配不标待分配（P-转-03、X-90，11-10 定）：建的人自己负责、算他持有，项目落在线索·潜客培育，之后照常可以再分配。
  // 回个对象（不回 null）：客户页新建靠它判「自己留着」，不给自己发「项目分给你」
  if (分配.i === 3) return { 提示: 暂不分配提示, 转走: false };
  if (分配.i === 2) {
    const r = await 放回公海(me, projectId, null, { 分配放行: true });
    if (!r.ok) return { 提示: `项目先建在你名下，没放进公海：${r.error}`, 转走: false };
    刷新(projectId);
    return { 提示: "已放进线索公海，等人捞取", 转走: true };
  }
  return null;
}

/** 新建时选了「指定时间」（PR3）：到点的时刻；指定分配时到点分给谁（自动分配 = null） */
export type 定时分配 = { at: Date; 接手人: string | null };

/**
 * 新建时交上来的「指定分配时间」认一遍（PR3）：只认指定分配、自动分配两种（别的分配方式不出这一格，交了也不认）；
 * 空 = 现在分配（null）。认不出 / 早于现在 / 超过 30 天回 error。指定分配要带接手人（就是选的负责人）
 */
export function 认新建定时(分配: 定好的分配, 值: unknown, 接手人: string | null | undefined, 现在 = new Date()): 定时分配 | null | { error: string } {
  if (分配.i !== 0 && 分配.i !== 1) return null;
  if (值 === undefined || 值 === null || (typeof 值 === "string" && !值.trim())) return null;
  const r = 认定时分配(值, 现在);
  if (!r.ok) return { error: r.error };
  if (分配.i === 0 && !接手人) return { error: "请选项目负责人（到点分给谁）" };
  return { at: r.at, 接手人: 分配.i === 0 ? 接手人! : null };
}

/**
 * 新建线索 / 项目页面上「分配方式」那一格要的：这人能用哪几种、默认选哪种（A6，按业务角色）、是不是销售（选自动分配要再确认，A9）。
 * 业务角色只认 EntMember（组织里的 角色们），账号角色不算
 */
export async function 新建分配方式数据(me: 我): Promise<{ 分配方式们: 定好的分配[]; 默认分配方式: number | null; 是销售: boolean; 没角色: boolean; 按区域: boolean;
  /** 算市场（市场管理、渠运、按部门 / 逐人认的市场成员，X-93）：新建客户没开项目时摆「项目分配方式」（11-18，new-cust-assign.ts） */
  是市场: boolean;
  /** 市场判定（E-951）：开关开着 + 我是市场成员才 true；界面据此在分配方式里多摆「终止」，false 时界面和原来一样 */
  市场判定: boolean;
  /** 本人事业部（11-18 分配方向第三步：区域、电话都判不出时的默认）；不是按区域分配的人不算，给 null */
  本人线: 线 | null;
  /** 指定分配的负责人下拉只列这些人（审核 11-18 追加，assign-eta.ts 可指定的人；和服务端 指定问题 同一口径） */
  可指定: string[];
  /** 除了被管理员暂停其余都合格的人：下拉灰着露出、写原因，只许这些（T-0384 审后改） */
  暂停可指定: string[];
  /** 市场成员（不兼管理）指定分配按方向筛负责人下拉（P-转-26，11-20）：每条线能挑的人；别人 = null（不按方向筛）。服务端 新建指定方向挡 同一张表 */
  指定候选表: 指定候选表 | null,
  /** 暂停灰显表：同上条件、同一套线判断，只留暂停可指定的人；下拉灰着露暂停同事用 */
  暂停候选表: 指定候选表 | null }> {
  const [能用, org] = await Promise.all([我能用的分配方式(me), 读组织()]);
  const 角色们 = org.成员.get(me.id)?.角色们 ?? [];
  // 「市场」含按部门认的市场成员（X-93）
  const 部门市场 = (await 读市场成员们(org)).has(me.id);
  const 默认 = 默认分配方式(角色们, 能用.map((x) => x.i), 部门市场);
  // 没角色：向导一进来就提示、不让往下填，免得填完五步才被服务端拦（D3-6）
  // 按区域：市场成员（按岗位：市场管理、渠道运营，X-141 ②）选自动分配时业务线不用选，按客户区域定（P-转-26）
  const 按区域 = 按区域分配(角色们);
  const 表 = await 新建指定候选表(me, org);
  return { 分配方式们: 能用, 默认分配方式: 默认 ?? null, 是销售: 是销售角色(角色们, 部门市场), 是市场: 算市场(角色们, 部门市场), 市场判定: 角色们算市场成员(角色们) && (await 市场判定开着()), 没角色: 没设业务角色(org, me.id), 按区域, 本人线: 按区域 ? await 本人线of(org, me.id) : null, 可指定: await 可指定的人(org), 暂停可指定: await 暂停可指定的人(org), 指定候选表: 表, 暂停候选表: 表 ? await 指定方向暂停灰显表(org) : null };
}
