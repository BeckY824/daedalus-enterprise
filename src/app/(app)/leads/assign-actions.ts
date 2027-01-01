"use server";
/**
 * 企业版线索分配的写操作（2026-10-24）：分配线索、设每人每月配额、看我分出去的线索、看本月分配情况。
 *
 * 生效条件 = 企业版() 且规则「线索分配和配额」开着（lib/enterprise/rules.ts），否则一律拒。
 * 企业版只用项目（10-26「线索也要去项目里面作为三阶段」）：分的是线索阶段的项目，传 projectId；老的 Lead 传 leadId，两条路配额、留痕一样。
 * 规则判断（谁能分、能分给谁、算不算数）都在 lib/enterprise/lead-assign.ts 的纯函数里，这里读库、写库、留痕。
 */
import { 原因填写开着, 收可不填原因 } from "@/lib/enterprise/reason-text-db"; import { 按客户打过码, 名字打码器, 名字打过码 } from "@/lib/enterprise/name-mask";
import { 随日志登原因 } from "@/lib/enterprise/reason-class-run";
import { 同线可选人, 各对象的线 } from "@/lib/enterprise/owner-same-line-pick";
import { 项目变了 } from "@/lib/enterprise/assign-write";
import { 项目分配跨线问题, 自动候选只留同线, 客户跨线问题, 项目目标线, 项目线是推的, 标签冲突话 } from "@/lib/enterprise/owner-same-line";
import { 标签相反话, 只留同线, 换成本人话 } from "@/lib/enterprise/owner-same-line-core";
import { 待认领提醒开着, 写待认领提醒开关 } from "@/lib/enterprise/pending-claim-remind";
import { 市场判定开着, 写市场判定开关 } from "@/lib/enterprise/market-judge";
import { 市场判定开关key } from "@/lib/enterprise/market-judge-core";
import { 待认领提醒开关key } from "@/lib/enterprise/pending-claim-remind-core";
import { revalidatePath } from "next/cache";
import { 部门路径 } from "@/lib/enterprise/settings-page";
import { 分段查 } from "@/lib/sql-chunk";
import { prisma, defaultClient } from "@/lib/prisma";
import { requireUser, type SessionUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则, 规则开着 } from "@/lib/enterprise/rules"; import { 规则名话 } from "@/lib/enterprise/rules-table";
import { 等确认的分错线 } from "@/lib/enterprise/objection-guard"; import { 名下挂着移交, 客户移交中项目话 } from "@/lib/enterprise/transfer-recheck"; import { 读组织, type 组织 } from "@/lib/enterprise/org";
import { 能改后台设置, 只看的人, 是系统管理员, 是市场角色, 是销售角色, 能管公海, 虚线上级只读改派, 虚线上级只读转让话 } from "@/lib/enterprise/permissions";
import { 已被分配, 已被分配之后, 待分配已被分走 } from "@/lib/enterprise/assign-stale";
import { 查完再写 } from "@/lib/check-then-write";
import { 读改权限, 谁能改的话 } from "@/lib/enterprise/edit-perm";
import { 有规矩 } from "@/lib/house-rules";
import { 扫库检测开着, 扫库检测开关key } from "@/lib/enterprise/scan-query";
import { 恢复过要计数 } from "@/lib/enterprise/restore-count";
import { 进出公海重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 分配方式叫法, 挡分配方式, 选的原因 } from "@/lib/enterprise/dict";
import { 能自动分配客户, 不是市场话, 不能转话, 市场分配限指定 } from "@/lib/enterprise/cust-auto-assign";
import { 已经转走话, 还看得到这位 } from "@/lib/enterprise/already-moved";
import { 交接中的客户 } from "@/lib/enterprise/handover-db";
import { 发满额提醒, 发待分配提醒 } from "@/lib/enterprise/lead-full-notice";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 刚放回过 } from "@/lib/enterprise/pool-just-released";
import { 项目冷却问题, 项目冷却中的人们, 客户冷却问题, 客户冷却中的人们 } from "@/lib/enterprise/return-cooldown-db";
import { 回收暂停问题, 回收暂停们, 读回收上限, 存回收上限, 解除回收暂停, 回收上限key, 能解除回收暂停, 确认恢复人of, type 回收次数 } from "@/lib/enterprise/recycle-cap";
import { 暂停可指定的人 } from "@/lib/enterprise/leave-manual-assign";
import { 读线部门, 手拨参与状态表, 不参与名单, 不设配额开着, 自动分配池, 读挑人底子, 挑并照记, 读照记, 写照记, 清照记日常, type 照记表, 本月分配行, 补记销售管理起算, 指定问题, 可指定的人, 估算轮到, 本月夜间条数们, 能看轮到, 当前时段, type 轮到, type 分配时段 } from "@/lib/enterprise/assign-eta";
import { 找待用补位, 用掉补位, 待用补位行, 待补数们, 本月另补们 } from "@/lib/enterprise/invalid-makeup";
import { 标待分配 } from "@/lib/enterprise/await-assign";
import { 验证中不能改派, 客户有验证中线索 } from "@/lib/project/lead-verify-guard";
import { 分配通知, 分配后估算推送, 收回自动分配通知, 同事待分配随客户通知, type 分配条, type 留下的活, type 同事待分配条 } from "@/lib/enterprise/notice-sources";
import { 收回市场改分通知 } from "@/lib/enterprise/notice-recall";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 待认领条件 } from "@/lib/project/pending-claim";
import { 超上限n, 算一个持有含待认领, 记转让, 将回收提醒跟着换人, 勾掉将回收提醒 } from "@/lib/project/db";
import { 单项目客户跟着领, 领项目连带超上限, 客户整包出公海 } from "@/lib/enterprise/pool-link";
import { 写项目公海捞取 } from "@/lib/enterprise/pool-way";
import { 拦客户公海里的项目, 客户在公海项目不单领提示, 客户在公海找销管提示 } from "@/lib/enterprise/pool-rules";
import { 钉住老签约 } from "@/lib/contract-owner";
import { 原负责人在市场手里, 客户在市场手里, 算市场转客户, 客户是豁免带来的, 转客户给销售, 同批勾选记成分配, type 同批勾选, 暂不分配叫法们, 重复咨询不转客户 } from "@/lib/enterprise/market-transfer";
import { 超时跟随人, 同客户多条的, 同客户一起分记号, 记超时回收, 在客户上占过名额 } from "@/lib/enterprise/overdue-follow";
import { 算市场分给销售, 市场分配进线索验证 } from "@/lib/enterprise/market-assign-node";
import { 分配带走的同事项目, 数进手的持有项目 } from "@/lib/carry-over-db";
import type { 转走项目预览 } from "@/lib/carry-over";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 项目业务线, 线部门key, 规整线部门, 线勾了部门, 按部门候选, 自动可接, 在不进自动分配部门, 两条线, 是业务线, type 线部门, type 项目线 } from "@/lib/enterprise/assign-line";
import { 历史负责人, 原负责人回避, 原负责人挡着, 项目回避人 } from "@/lib/project/pool-owner";
import { 回避分配话 } from "@/lib/enterprise/pool-say";
import { 公海按线拦 } from "@/lib/enterprise/pool-line-guard";
import { 超时转的线 } from "@/lib/enterprise/flow-line-core";
import { 换人定线 } from "@/lib/enterprise/flow-line";
import { 按区域分配of, 默认分配方向, 认分配方向, 认交来的方向, 方向分配理由, 本人事业部, type 分配方向 } from "@/lib/enterprise/customer-region";
import { 项目号们, 客户默认分配方向 } from "@/lib/enterprise/assign-direction-db";
import { 要按方向指定, 指定方向候选表, 指定方向暂停灰显表, type 指定候选表 } from "@/lib/enterprise/assign-direction-pick";
import type { 客户地址 } from "@/lib/enterprise/customer-v2";
import { 换负责人待办, 待办痕, 接上待办痕, 带待办勾, type 搬走的 } from "@/lib/project/carry-tasks";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 拼还原单, 规整还原单, 撤回自动分配, 自动分配撤销对不上, type 自动分配还原 } from "@/lib/enterprise/auto-assign-undo";
import {
  企划线索计数key, 我分出去的, 月份, 月初of, 本月已分, 本月加额们, 生效配额, 查满额, 接手问题, 岗位问题, 管这条线的人, 能分配, 能设配额, 能设配额同线, 能改参与, 线索种类, 计不计数, 挑的理由, 自动分配不参与key, 参与改动挡, 参与可选,
  认参与状态, 参与状态of, 是参与状态, type 参与状态, 不设配额key, 自动候选人们, 起算时刻key,
  type 分出去的线索, type 线, type 候选人,
} from "@/lib/enterprise/lead-assign";
import { 换负责人 } from "@/lib/project/owner-write";
import { 定时分配令牌, 超时转令牌, 重复咨询转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 重复咨询沉睡开着, 重复咨询沉睡开关key } from "@/lib/enterprise/repeat-sleep-switch";
import { 公海按线开着, 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 刷新页面 } from "@/lib/revalidate-safe";
import { 客户显名, 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 自动分配写时能用, 自动分配没开通话, 自动分配能用 } from "@/lib/enterprise/auto-assign-on";
import { 不显配额标, 挑人理由话, 批量转让写时能用, 每人限额能用, 没开通批量转让话, 没开通限额话 } from "@/lib/enterprise/paid-assign";
import { 认勾的客户 } from "./batch-picked";
import { 状态说法 } from "./participation-words";
type 结果 = { ok: true } | { ok: false; error: string };
/** 分哪一条：老的线索表，或者企业版「新线索」= 线索阶段的项目 */
type 目标 = { leadId: string; projectId?: undefined } | { projectId: string; leadId?: undefined; /** 分错业务线同意后系统改派（T-0435）：商机也能分，不被「等确认」那道闸拦 */ 分错线改派?: true };
const 目标of = (x: { leadId?: unknown; projectId?: unknown }): 目标 | null =>
  typeof x.projectId === "string" && x.projectId ? { projectId: x.projectId } : typeof x.leadId === "string" && x.leadId ? { leadId: x.leadId } : null;
const 没开 = (): { ok: false; error: string } => ({ ok: false, error: `规则「${规则名话("线索分配", !每人限额能用())}」没开：总管理在 设置 → 组织架构 里打开` });
/** 规则开着才放行 */
async function 进门() {
  if (!(await 规则开着("线索分配"))) return null;
  return requireUser();
}

const 是线 = (x: unknown): x is 线 => x === "内贸" || x === "外贸";
/** 能点分配的人（A7 / A9，lead-assign 的 能分配） */
const 能分配的话 = "只有总管理员、市场管理、销售管理能分配线索";
/** 手动指派新线索时挑的人不在可选范围里（11-01 16:1x：只列正常参与、业务线对得上的销售） */
const 不能指派的话 = "只能指派给正常参与自动分配、业务线对得上的销售：他暂停 / 禁止了，或者不在这条线上";
/** 业务线选了「暂不分配」的新线索不进自动分配 */
const 暂不分配不自动 = "这条新线索的业务线是「暂不分配」：不自动分，请手动指派";
/** 乐观锁没对上（QA #4）：打开弹窗 / 点按钮时看到的负责人，写库时已经变了 = 别人先分走了，不覆盖 */
/**
 * 界面交来的「我看到的负责人」：字符串 = 那个人，null / 空 = 看到的时候没有负责人；别的（没传、乱传）= undefined，不按它比
 */
const 认原负责人 = (x: unknown): string | null | undefined => (x === null || x === "" ? null : typeof x === "string" ? x : undefined);

/**
 * 分给某条线时还查不查接手人的内贸 / 外贸标记：这条线勾了部门 = 不查（人是按部门挑的，标记可能没填）；没勾 = 照旧查
 */
function 查哪条线(org: 组织, 设: 线部门, line: 线 | null): 线 | null {
  return line && 线勾了部门(org, 设, line) ? null : line;
}

/**
 * 新线索（项目）手动指派时能挑的人（11-01 16:1x，A9）：当前「正常」参与自动分配的销售，按项目业务线过滤——
 * 内贸 / 外贸 = 这条线的人（勾了部门按部门，没勾按成员标记，同自动分配的候选），再加本人事业部是这条线的销售
 * （11-18 第 8 题 B：义乌档口整组不进自动分配、部门没勾，但参与状态正常的照样能被指定；和新建线索「指定分配」同一条）；
 * 暂不分配 = 全部正常参与的销售。暂停、禁止的都不列
 */
async function 指派可选(org: 组织, 线: 项目线): Promise<string[]> {
  const [设, 不参与] = await Promise.all([读线部门(), 不参与名单()]);
  const 不 = new Set(不参与);
  const 人们 = 是业务线(线)
    ? [...new Set([...按部门候选(org, null, 线, 设, 自动候选人们), ...自动候选人们(org, null, null).filter((id) => 本人事业部(org, 设, id) === 线)])]
    : 自动候选人们(org, null, null);
  return 人们.filter((id) => !不.has(id));
}

/**
 * 手动指派。原负责人 = 界面上看到的负责人（乐观锁，QA #4）：写库时负责人已经不是他了 = 被别人先分走，回「已被分配」不覆盖。
 * 带待办（企业版 C-06）：分的是新线索（项目）、项目不在公海时，原负责人没做完的待办、计划一律跟着转给接手人（P-转-53，不看勾）；项目在公海里（出公海）才按弹窗的勾，没传按默认勾。
 * 市场首次分给销售（X-18）不看这个勾：待办、计划还归原负责人（P-转-10，见 分项目给）
 */
export async function 分配线索(input: { leadId?: string; projectId?: string; toUserId: string; line?: 线 | null; kind?: 线索种类; 原负责人?: string | null; 原待分配?: boolean; 带待办?: boolean }): Promise<结果 | { ok: false; error: string; 已被分配: true }> {
  const me = await 进门();
  if (!me) return 没开();
  const 哪条 = 目标of(input ?? {});
  if (!哪条) return { ok: false, error: "要分哪一条？刷新看看" };
  const line = input.line ?? null;
  const kind = input.kind ?? "营销";
  if (line !== null && !是线(line)) return { ok: false, error: "业务线只能是内贸或外贸" };
  if (!线索种类.includes(kind)) return { ok: false, error: "线索种类只能是营销或营销企划" };
  const 看到的 = 认原负责人(input.原负责人);
  try {
    const org = await 读组织();
    if (!能分配(org, me)) return { ok: false, error: 能分配的话 };
    // 还要看分配方式字典的「谁能用」（assign-use.ts）：指定分配
    const 方式挡 = await 挡分配方式(me, 0);
    if (方式挡) return { ok: false, error: 方式挡 };
    // 新线索（项目）走哪条线看项目业务线（A1：三选一，老项目按负责人的线、再没有按内贸），不认界面传来的；
    // 只能指派给正常参与、业务线对得上的销售（暂不分配 = 全部正常参与的销售）
    if (哪条.projectId !== undefined) {
      // 客户在客户公海里：销售管理 / 总管理指定分配 = 客户连名下公海项目整包给这位销售（P-公海-10），市场管理照拦、提示找销售管理
      const 公海客户 = 能管公海(me, org) ? "整包" as const : "找销管" as const;
      const 看 = await 分前看(哪条, org, 公海客户);
      if (!看.ok) return 看;
      const 虚线挡 = await 虚线只读挡(me, org, 哪条.projectId);
      if (虚线挡) return { ok: false, error: 虚线挡 };
      if (!(await 指派可选(org, 看.线 ?? "暂不分配")).includes(input.toUserId)) {
        // 不是销售、停用了这类更具体的原因先说
        return { ok: false, error: 接手问题(org, input.toUserId, null) ?? 不能指派的话 };
      }
      const 用线 = 是业务线(看.线) ? 看.线 : null;
      // 人已经按线（部门 / 标记）筛过了，这里不再查标记
      // 界面没交看到的负责人（老页面）：按这次请求开头读到的比
      const 原负责人 = 看到的 === undefined ? 看.实际负责人 : 看到的;
      const r = await 分给(me, org, { ...哪条, toUserId: input.toUserId, line: 用线, 查线: null, kind, 自动: false, 原负责人, 原待分配: input.原待分配, 带待办: 带待办勾(input.带待办), 公海客户 });
      if (r.ok) await 分配通知(me, [{ ...哪条, toUserId: input.toUserId, ...通知字段(r) }], false);
      return r.ok ? { ok: true } : r.已被分配 ? { ...已被分配, error: r.error } : { ok: false, error: r.error };
    }
    const r = await 分给(me, org, { ...哪条, toUserId: input.toUserId, line, kind, 自动: false, 原负责人: 看到的, 带待办: 带待办勾(input.带待办) });
    if (r.ok) await 分配通知(me, [{ ...哪条, toUserId: input.toUserId, ...通知字段(r) }], false);
    // 原名下只给分配通知用，不回给浏览器
    return r.ok ? { ok: true } : r.已被分配 ? { ...已被分配, error: r.error } : { ok: false, error: r.error };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 虚线上级只读（E-1226 二）：新线索（项目）已有负责人、不在公海、不是待分配（= 已分给人）时，对负责人只是虚线上级的人不能改派 / 重新分配（和转让同一条：只能看）。
 * 公海里的、待分配的、没负责人的照旧能分；系统管理员、市场管理（P-转-40）、实线直属上级、本线总管理照旧（判定在 permissions.ts 虚线上级只读改派）。
 * 不挡的是系统动作：定时分配、超时转出、重复咨询转出这几条是系统按设置在分，不是某个人在改别人的下属名下的线索，不走这里。
 * 只挡「点了换负责人」的这几个口子：分配线索、自动分配线索、批量自动分配。回话 = 现成的 虚线上级只读转让话；不拦 = null
 */
async function 虚线只读挡(me: SessionUser, org: 组织, projectId: string): Promise<string | null> {
  const p = await prisma.project.findFirst({ where: { id: projectId }, select: { ownerId: true, pooledAt: true, awaitAssignAt: true } });
  if (!p || !p.ownerId || p.pooledAt || p.awaitAssignAt) return null;
  return 虚线上级只读改派(me, p.ownerId, org) ? 虚线上级只读转让话 : null;
}

/**
 * 分配线索()、自动分配线索() 共用的那一段：进门、能不能分已经查过。
 * 配额检查和写入在同一个事务里（查完再写）：两个人同时把线索分给同一个人，后到的那个查的时候先到的已经写完，不会超配额。
 * 分满了（配额满、或项目的持有上限到了）带 满: true，自动分配据此顺延到下一个人。
 * 乐观锁（QA #4）：原负责人 = 分的人看到的负责人（undefined = 不比）；事务里读到的负责人不是他、或写的时候负责人已经变了，
 * 都回 已被分配: true，不覆盖别人刚分的
 */
/** 原名下 = 分之前这条在谁名下（在职与否不管；公海里的、待分配的、没负责人的不带）：分配通知据此判市场管理改分要不要告诉原负责人和上级（11-19） */
type 分给结果 = { ok: true; 留下?: 留下的活; 还原?: 自动分配还原; 原名下?: string } | { ok: false; error: string; 满?: true; 已被分配?: true; 换人?: true };
/**
 * 自动分配在写库的事务里复核挑人（审核 11-18 P1-1：同一刻两条自动分配给了同一人）：事务是 BEGIN IMMEDIATE、多进程也排队，
 * 进来以后按事务里重读的本月分配数再挑一遍，挑出来的不是他 = 先到的那条已经写了，回 换人 让 自动分给 重读再挑
 */
type 复核挑人 = (tx: Prisma.TransactionClient) => Promise<boolean>;
/**
 * 这次自动分配用判无效待补（invalid-makeup.ts）：写分配记录的同一个事务里，接手人有方向对得上 线 的待补 = 补发：
 * 分配记录 counted=false（不算本月已分、不影响轮转）、不查满额，用掉最早那个待补、记用在这条分配上。
 * 只有自动分给 传（算本月已分的新线索自动分配）；指定分配、公海分配不传
 */
type 用补位 = { 线: 线 | null };
const 换人: { ok: false; error: string; 换人: true } = { ok: false, error: "刚才同时有别的分配，按最新的数重挑", 换人: true };
async function 分给(
  me: SessionUser, org: 组织, input: 目标 & { toUserId: string; 标准版转?: true; line: 线 | null; kind: 线索种类; 自动: boolean; 查线?: 线 | null; 原负责人?: string | null; 原待分配?: boolean; 带待办?: boolean; 公海客户?: 公海客户分法; 沉睡收回?: { 算名额: boolean }; 备注?: string; 复核?: 复核挑人; 写照记?: (tx: Prisma.TransactionClient, 行id: string) => Promise<void>; 用补位?: 用补位; 定线?: 定线法; 月?: string; 时段?: 分配时段; 同批?: 同批勾选; 跟着?: true },
): Promise<分给结果> {
  // 查线：核对接手人内贸 / 外贸标记用的线；这条线勾了部门时传 null（按部门挑，不看标记）。没传 = 就用 line
  const 问题 = 接手问题(org, input.toUserId, input.查线 === undefined ? input.line : input.查线);
  if (问题) return { ok: false, error: 问题 };
  // E-926：回收次数已满的人暂停接收（指定、改分、公海分配线索、自动分配的下一位都走这里）
  const 回收满 = await 回收暂停问题(input.toUserId);
  if (回收满) return { ok: false, error: 回收满 };
  // E-926 二：公海转回冷却（项目；先回收暂停、再冷却）。指定、改分、公海分配、定时分配、自动分配的下一位都走这里
  if (input.projectId !== undefined) {
    const 冷却满 = await 项目冷却问题([input.projectId], input.toUserId, me.id, undefined, input.自动 ? true : undefined);
    if (冷却满) return { ok: false, error: 冷却满 };
    // 客户在公海、或整包分（客户连名下公海项目整包出公海，换了客户负责人）：客户也按它自己的名单挡
    const 客 = await 看全部(() => prisma.project.findUnique({ where: { id: input.projectId! }, select: { customerId: true, customer: { select: { pool: { select: { customerId: true } } } } } }));
    if (客 && (客.customer?.pool || input.公海客户 === "整包")) {
      const 客冷却满 = await 客户冷却问题([客.customerId], input.toUserId, me.id, undefined, true);
      if (客冷却满) return { ok: false, error: 客冷却满 };
    }
  }
  // 1212A-70：不跨业务线当负责人（新线索指定 / 改分 / 公海分配 / 定时到点 / 自动分配的下一位都走这里）。
  // 没同线候选时自动分配走原来的「分不出去」；这里是手动、定时指定的闸。公海整包带走客户：手动时客户也要同线
  if (input.projectId !== undefined) {
    const 跨线 = await 项目分配跨线问题(input.toUserId, input.projectId, input.line, input.自动, prisma, org);
    if (跨线) return { ok: false, error: 换成本人话(跨线, input.toUserId === me.id) };
    if (!input.自动 && input.公海客户 === "整包") {
      const 看的 = await 看全部(() => prisma.project.findUnique({ where: { id: input.projectId! }, select: { id: true, customerId: true, ownerId: true, awaitAssignAt: true, pooledAt: true, customer: { select: { salesOwnerId: true, pool: { select: { customerId: true } } } } } }));
      // 客户是豁免退回带到占位人名下的（T-0737）：按这次分配的方向判，同 分项目给 事务里那道
      const 占位 = !!看的 && (await 看全部(() => 客户是豁免带来的(prisma, 看的, 看的.customer)));
      const 客跨线 = 看的 ? await 客户跨线问题(input.toUserId, [看的.customerId], prisma, org, undefined, 占位 ? input.line : undefined, 占位) : null;
      if (客跨线) return { ok: false, error: 换成本人话(客跨线, input.toUserId === me.id) };
    }
  }
  // 分配方式（10-27，字典「分配方式」前两项的叫法）：事务外读好，记进分配记录和审计
  const way = await 分配方式叫法(input.自动 ? 1 : 0);
  if (input.projectId !== undefined) return 分项目给(me, org, { ...input, projectId: input.projectId, way, 时段: input.时段 ?? await 当前时段() }); // 时段事务外读好（assign-slot.ts）

  // 走限定过的连接：「按组织架构看客户」开着时，看不到的线索当不在
  const lead = await prisma.lead.findFirst({ where: { id: input.leadId }, select: { id: true, name: true } });
  if (!lead) return { ok: false, error: "这条线索已经不在了（或者你看不到它），刷新看看" };

  const counted = 计不计数(input.kind, await getSetting<boolean>(企划线索计数key));
  // 不设配额开着：照样记数（算不算数不变），只是不查满额
  const 查额 = counted && !(await 不设配额开着());
  const 月 = input.月 ?? 月份(), 时段 = input.时段 ?? await 当前时段(); // 时段（日常 / 夜间 / 休息日，assign-slot.ts）和手动指派、自动分配一样按此刻记，事务外读好
  // 能不能分在入口查过（能分配）、这条看得到也查过：事务里看全部——市场管理分别人名下的，按「我」限定的写一行都改不到（11-03 A3-4）
  const 落库 = await 看全部(() => 查完再写(async (tx): Promise<{ ok: true; fromUserId: string | null } | Exclude<分给结果, { ok: true }>> => {
    // 负责人、状态在事务里再读一次：同一条线索两边同时分，后到的看到的是先到的写完的
    if (input.自动 && !(await 自动分配写时能用(tx))) return { ok: false, error: 自动分配没开通话 };
    const 现在 = await tx.lead.findUnique({ where: { id: lead.id }, select: { ownerId: true, status: true } });
    if (!现在) return { ok: false, error: "这条线索已经不在了（或者你看不到它），刷新看看" };
    if (input.原负责人 !== undefined && 现在.ownerId !== input.原负责人) return 已被分配;
    if (现在.status === "已转化") return { ok: false, error: "已转化的线索不用再分" };
    if (现在.ownerId === input.toUserId) return { ok: false, error: "这条线索已经在他名下了" };
    if (input.复核 && !(await input.复核(tx))) return 换人;
    if (查额) {
      const 满话 = await 查满额(input.toUserId, 月, tx);
      if (满话) return { ok: false, 满: true, error: 满话 };
    }
    // 写的时候 where 带上刚读到的负责人：中间被别人改了就一行都不动
    const 改 = await tx.lead.updateMany({ where: { id: lead.id, ownerId: 现在.ownerId }, data: { ownerId: input.toUserId } });
    if (改.count !== 1) return 已被分配;
    const 记 = await tx.entLeadAssign.create({
      data: { leadId: lead.id, toUserId: input.toUserId, fromUserId: 现在.ownerId, byUserId: me.id, line: input.line, kind: input.kind, counted, month: 月, way, slot: 时段 },
    });
    if (counted) await input.写照记?.(tx, 记.id); // 不算数的这条不动轮次，照记也不写
    return { ok: true, fromUserId: 现在.ownerId };
  }));
  if (!落库.ok) return 落库;
  const 原名下 = 落库.fromUserId ?? undefined;

  const { line } = input;
  const 接手 = await prisma.user.findUnique({ where: { id: input.toUserId }, select: { name: true } });
  await recordAudit({
    user: me, action: "update", entity: "Lead", entityId: lead.id,
    summary: `分配线索「${lead.name}」给 ${接手?.name ?? input.toUserId}${line ? `（${line}）` : ""}${counted ? "" : "，不计数"}`,
    detail: { toUserId: input.toUserId, fromUserId: 落库.fromUserId, line, kind: input.kind, counted, month: 月, 分配方式: way },
  });
  revalidatePath("/leads");
  return { ok: true, ...(原名下 ? { 原名下 } : {}) };
}

const 项目不在 = "这条新线索已经不在了（或者你看不到它），刷新看看";

/**
 * 分配线索阶段的项目（企业版「新线索」）：转了商机、线索流失的不用再分；配额同老线索（默认不限额），手动分另外还要过持有上限（超上限）；
 * 自动分配不看持有上限（11-01 清单 A10 / A11：不限额）。
 * 换负责人 = 转让：下一步跟着项目走（11-03 A2-3，超时回收从接手那天重新算），在公海里的出公海、待分配的清掉待分配，记一行转让痕。
 * 带待办（C-06）：手动分才有；项目不在公海一律搬，在公海里出公海才按勾（带过去或关掉，见 lib/project/carry-tasks.ts）；自动分配不传、不碰。
 * 市场首次分给销售（X-18，手动、自动都一样）：服务端不信传来的勾，待办、计划不搬、不关，还归原负责人（P-转-10）；
 * 回 留下 = 这一下走了这条路，分配通知据此告诉接手人客户上还有多少原负责人的活
 */
const 留下字段 = (留下: 留下的活 | undefined): { 留下?: 留下的活 } => (留下 ? { 留下 } : {});
/** 分配通知要的两样：留下（X-18 留在原负责人名下的活）、原名下（市场管理改分已在销售名下的，11-19 通知原负责人和上级） */
const 通知字段 = (r: { 留下?: 留下的活; 原名下?: string }): { 留下?: 留下的活; 原名下?: string } => ({ ...留下字段(r.留下), ...(r.原名下 ? { 原名下: r.原名下 } : {}) });

const 公海只给管的话 = "线索公海里的项目只有总管理和销售管理能分配：请找销售管理";

/**
 * 线索公海里的项目（11-18 审核「分配与归属」P0-3）：项目列表上的「分配 / 自动分配」也是在分公海，
 * 和公海页 分配公海项目 同一套判（pool/actions.ts）：
 * - 能管公海（总管理、销售管理；市场管理不能，P-转-02、P-公海-10）
 * - 销管、条线总管理只能动本业务线的（P-公海-07，公海按线拦）
 * - 自己放回公海的回避（P-公海-04；系统管理员、只读管理员豁免，条线总管理照样回避）
 * 接手人是不是原负责人不在这里管（90 天内由公海转回冷却拦，E-928）；自动分配的候选里去掉他见 自动分给。
 * 不在公海的回 null
 */
async function 线索公海挡(me: SessionUser, org: 组织, projectId: string): Promise<string | null> {
  if (!有规矩("线索分配")) return null;
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, pooledAt: true } }));
  if (!p?.pooledAt) return null;
  if (!能管公海(me, org)) return 公海只给管的话;
  const 别线 = await 公海按线拦(prisma, me, org, { 项目: [p.id] }, "分配");
  if (别线) return 别线;
  return (await 原负责人挡着(prisma, me, p)) ? 回避分配话(p.id, me.id) : null;
}

/**
 * 这次分配怎么定流转线（32G，flow-line-core.ts 换人后的线）：不改 = 超时自动转（线跟着线索走，不因转出改线）；
 * 方向 = 市场自动分配按 P-转-26 定的方向（判不出 null，按接收人事业部）。没交 = 自动分配按 line、手动指定按操作人认（管理 / 市场指定写接收人的线）
 */
type 定线法 = "不改" | { 方向: 线 | null };

async function 分项目给(
  me: SessionUser, org: 组织, input: { projectId: string; 分错线改派?: true; toUserId: string; 标准版转?: true; line: 线 | null; kind: 线索种类; way: string; 自动?: boolean; 原负责人?: string | null; 原待分配?: boolean; 带待办?: boolean; 公海客户?: 公海客户分法; 沉睡收回?: { 算名额: boolean }; 备注?: string; 复核?: 复核挑人; 写照记?: (tx: Prisma.TransactionClient, 行id: string) => Promise<void>; 用补位?: 用补位; 定线?: 定线法; 月?: string; 时段: 分配时段; 同批?: 同批勾选; 跟着?: true },
): Promise<分给结果> {
  const p0 = await prisma.project.findFirst({ where: { id: input.projectId }, select: { id: true, name: true, customerId: true, awaitAssignAt: true } });
  if (!p0) return { ok: false, error: 项目不在 };
  // 线索公海里的：按公海页的判定（能管公海、本线、自己放的回避），指定分配、自动分配、定时 / 超时转都走这里
  // 重复咨询沉睡支（E-850）：系统收回公海后自动分，不是人在管公海，不过这道人的判定（原负责人回避由挑人时排除）
  const 公海挡 = input.沉睡收回 ? null : await 线索公海挡(me, org, p0.id);
  if (公海挡) return { ok: false, error: 公海挡 };
  // 客户负责人是市场、接手的是销售：这一下算转客户（见事务里那段），换负责人之前钉住老签约（事务外，它用全局连接）
  const 客户0 = await 看全部(() => prisma.customer.findUnique({ where: { id: p0.customerId }, select: { salesOwnerId: true } }));
  if ((客户0 && 是市场角色(org, 客户0.salesOwnerId) && 是销售角色(org, input.toUserId)) || p0.awaitAssignAt || input.公海客户 === "整包") await 钉住老签约();
  const counted = 计不计数(input.kind, await getSetting<boolean>(企划线索计数key));
  // 规则在进事务前读好：事务占着库的唯一连接，事务里再读设置会等到超时
  const 规则 = await 生效组织规则();
  const 查额 = counted && !(await 不设配额开着());
  const 月 = input.月 ?? 月份();
  // 流转线（32G）要的线部门设置：事务外读好（事务占着唯一连接）
  const 线设 = input.定线 === "不改" ? null : await 读线部门();
  // 同老线索：入口查过能分配、看得到，事务里看全部（11-03 A3-4 市场管理分别人名下的假报「已被分配」）
  const 落库 = await 看全部(() => 查完再写(async (tx): Promise<{ ok: true; fromUserId: string | null; 整包: boolean; 原名下?: string; 留下?: 留下的活; 同事待分配?: 同事待分配条[]; 还原: 自动分配还原; 算数: boolean; 补发: boolean } | Exclude<分给结果, { ok: true }>> => {
    // 付费开关（T-0577）：自动分配以写入这一刻库里的为准；超时自动转是标准版，不看
    if (input.自动 && !input.标准版转 && !(await 自动分配写时能用(tx))) return { ok: false, error: 自动分配没开通话 };
    const p = await tx.project.findUnique({ where: { id: p0.id } });
    if (!p) return { ok: false, error: 项目不在 };
    // 分前看查过一次；这里再查：弹框开着时客户可能刚被放进公海（放在乐观锁前面，说的是真原因）
    const 在公海 = await tx.customerPool.findUnique({ where: { customerId: p.customerId }, select: { customerId: true } });
    // 销售管理 / 总管理指定分配：客户连名下公海项目整包出公海给这位销售（P-公海-10）；别的入口照拦
    const 整包 = 有规矩("线索分配") && !!在公海 && input.公海客户 === "整包";
    const 沉睡算数 = !!input.沉睡收回?.算名额;
    if (!整包 && 拦客户公海里的项目(!!在公海)) return { ok: false, error: 公海客户拦的话(input.公海客户) };
    // 进公海清了负责人的（C-01）ownerId 是空串，和界面交来的「没人」(null) 当一回事
    if (input.原负责人 !== undefined && (p.ownerId || null) !== input.原负责人) return 已被分配之后(tx, p, { me, org, p });
    // 界面看到的是「待分配」、现在已不是（别人刚分好，接手人没变也算）：不覆盖，说清现在在谁名下
    if (input.原待分配 === true && !p.awaitAssignAt && !p.pooledAt) return 已被分配之后(tx, p, { me, org, p });
    if (p.phase !== "线索" && !(input.分错线改派 && p.phase === "商机")) return { ok: false, error: "已经转了商机，不用再分：去「项目」里转让负责人" };
    const 等错线 = input.分错线改派 ? null : await 等确认的分错线(tx, [p.customerId]); if (等错线) return { ok: false, error: 等错线 };
    // T-1777：超时自动转也停，等移交了结
    if (p.ownerId && !p.pooledAt && !p.awaitAssignAt && (await 名下挂着移交(tx, [p.customerId], p.ownerId))) return { ok: false, error: 客户移交中项目话 };
    if (p.result) return { ok: false, error: `这条新线索已经${p.result}，不用再分` };
    // 验证中不能改派（X-77）：分前看查过一次，弹框开着时可能刚进验证，事务里再查
    const 验证中 = await 验证中不能改派(tx, p.id);
    if (验证中) return { ok: false, error: 验证中 };
    if (p.ownerId === input.toUserId && !p.pooledAt && !p.awaitAssignAt) return { ok: false, error: "这条新线索已经在他名下了" };
    if (input.复核 && !(await input.复核(tx))) return 换人;
    // 公海分配不计名额（11-18 客户定第 2 题：「本月已分」只数市场分出去的新线索；公海页、项目列表两处都不算）：
    // 线索公海里分出来的照记一行分配记录（我分出去的、撤销自动分配要用），counted=false、不查满额
    // 判无效补发（invalid-makeup.ts，用户 11-20）：自动分配给了有方向对得上的待补的人 = 补发，同样 counted=false、不查满额，不影响轮转。例外（E-666 七）：无效客户恢复后分的，恢复也是分配，照新线索计本月已分、查满额（restore-count.ts）
    const 恢复算数 = (整包 && (await 恢复过要计数(tx, p.customerId))) || (整包 && 沉睡算数);
    const 补位id = input.用补位 && counted && !p.pooledAt ? await 找待用补位(tx, input.toUserId, input.用补位.线) : null;
    const 跟着免 = !!input.跟着 && await 在客户上占过名额(tx, input.toUserId, p.customerId); // 跟第一条的名额按客户算一份（T-0844）；人手转来的没占过：照记、照查满额
    const 这条算数 = counted && (!p.pooledAt || 恢复算数) && !补位id && !跟着免;
    if (查额 && (!p.pooledAt || 恢复算数) && !补位id && !跟着免) {
      const 满话 = await 查满额(input.toUserId, 月, tx);
      if (满话) return { ok: false, 满: true, error: 满话 };
    }
    // 唯一例外（规划第五节问题 1）：客户负责人有市场角色且没有销售角色（兼任按销售算）、接手人是销售角色 = 市场第一次分给销售，算转客户。
    // 其他项目层动作都不碰客户。下面改的只是项目，客户在这里先读，拦上限和后面转客户都用它
    const 客户 = await tx.customer.findUnique({ where: { id: p.customerId }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
    // 老客户重复咨询的线索（出口 C 交销售）：客户不动，不算市场转客户（market-transfer.ts 重复咨询不转客户）
    const 市场转客户 = !重复咨询不转客户(p) && 算市场转客户(org, 客户, input.toUserId);
    // 豁免退回待分配时客户随线索到了占位人名下（T-0737，占位的可能是系统管理员、销售）：再分出去客户照市场转客户那样随项目走
    const 豁免带来 = !市场转客户 && !整包 && 客户?.salesOwnerId !== input.toUserId && 是销售角色(org, input.toUserId) && (await 客户是豁免带来的(tx, p, 客户));
    const 客户随走 = 市场转客户 || 豁免带来;
    // 1212A-70d：市场第一次分给销售会把客户一起转过去，客户的线也要和接手人同线（判线放在写入的同一事务里，不留「判完到写入」之间的空窗）
    // 1212A-70f：客户整包出公海（公海分配、重复咨询沉睡后自动分出去）换负责人也一样判；沉睡那条判不过 = 这条不分、客户留在公海，原因由调用方通知
    if (客户随走 || 整包) {
      // 1212A-70i：客户没标线又在市场手里的，按这次分配的方向（input.line：项目标的线，没有就按地区）判，不按市场负责人的线推
      const 客跨线 = await 客户跨线问题(input.toUserId, [p.customerId], tx, org, undefined, input.line, 豁免带来);
      if (客跨线) return { ok: false, error: 换成本人话(客跨线, input.toUserId === me.id) };
    }
    // 项目自己的线也在事务里判（事务外 分给 那道只是提前报错）
    if (org) {
      const 项跨线 = await 项目分配跨线问题(input.toUserId, p.id, input.line, !!input.自动, tx, org);
      if (项跨线) return { ok: false, error: 换成本人话(项跨线, input.toUserId === me.id) };
    }
    if (!input.自动) {
      // 市场转客户时客户上同事待分配的项目随客户一起进手（市场转一位），照接待分配一起数（M-公海-18）；
      // 在公海里的、开关开着时还连带客户名下别的公海项目（领项目连带超上限）；这里只分线索阶段没结局的，手上这个算 1 个——
      // 仅记录用的（X-147 待定 5，停在潜客培育）不占持有数，不 +1
      const 另进 = 客户随走 ? await 数进手的持有项目([p.customerId], input.toUserId, { 同事待分配: true, 除了: [p.id] }, tx) : 0;
      const 超 = p.pooledAt || 整包 ? await 领项目连带超上限(tx, 规则, input.toUserId, p, 另进, 整包) : await 超上限n(tx, 规则, input.toUserId, ((await 算一个持有含待认领(tx, p)) ? 1 : 0) + 另进);
      if (超) return { ok: false, 满: true, error: 超 };
    }
    // 分之前的负责人：在公海里的取历史负责人（企业版进公海清了负责人，lib/project/pool-owner.ts）
    const 原 = p.pooledAt ? (await 历史负责人(tx, p.id)) ?? (p.ownerId || null) : p.ownerId;
    // 乐观锁：where 带上刚读到的负责人和公海 / 待分配状态，中间被别人分走了就一行都不动、不覆盖。
    // 下一步（时间 + 文字）跟着项目走、不清（11-03 A2-3，同 改项目 转让）
    // 「暂不分配」的分出去：分配方式写成这次的方式（审核 11-18 第 11 项，口径表没说分出去还留暂不分配）；撤销按还原单还
    const 改方式 = !!p.assignMode && (await 暂不分配叫法们(tx)).includes(p.assignMode);
    // 项目线只是系统按原负责人推的（客户没标线）、这次自动分到了另一条线：项目线跟着改，不然成了「外贸的人挂着内贸项目」，后面转让又被当跨线拦（1213A fix70b）；撤销按还原单还
    const 分到线 = input.自动 && input.定线 && input.定线 !== "不改" ? input.定线.方向 : null;
    const 改线 = 分到线 && p.bizLine && 分到线 !== p.bizLine
      && (await 项目线是推的(p, (await tx.customer.findUnique({ where: { id: p.customerId }, select: { bizLine: true } }))?.bizLine, tx)) ? 分到线 : null;
    const 改 = await tx.project.updateMany({
      where: { id: p.id, ownerId: p.ownerId, pooledAt: p.pooledAt, awaitAssignAt: p.awaitAssignAt, phase: p.phase, result: null },
      data: { ...换负责人(input.toUserId), pooledAt: null, ...(改方式 ? { assignMode: input.way } : {}), ...(改线 ? { bizLine: 改线 } : {}) },
    });
    if (改.count !== 1) return 已被分配;
    if (改方式) await 项目变了(tx, [p.customerId]); // 1213A-B4：暂不分配分出去，客户这格跟项目变（E-1236 三）
    // 从线索公海里分出来 = 又在推：客户状态按在推项目优先重算（cust-status-auto-db.ts 进出公海重算）；不在公海的分配不动阶段 / 结局，不用算
    if (p.pooledAt) await 进出公海重算(tx, [p.customerId]);
    // 市场转客户要在动待办之前判（上面判好了）：这条路径上传来的勾不算数；原负责人是市场成员的（不看客户归谁，兼任销售按销售算）也不搬不关（P-转-10），同 改项目 转让
    const 带待办 = 市场转客户 || 原负责人在市场手里(org, 原) ? undefined : p.pooledAt ? 带待办勾(input.带待办) : true; // 不在公海：手动、自动分配（含超时转）都不看勾一律搬（P-转-53，E-597 四.3 自动分配同一把尺）；出公海没传勾的按「带待办默认勾」走（客户原话：一律搬，和转让同一把尺）
    await 将回收提醒跟着换人(tx, p, 原, input.toUserId);
    const 搬走: 搬走的 = { 待办: [], 计划: [], 原标: {} };
    const 几条 = await 换负责人待办(tx, p, 原, input.toUserId, 带待办, undefined, 搬走, me.id);
    await 记转让(tx, p, me.id, 原, input.toUserId, "transfer", 接上待办痕(`分配方式：${input.way}${input.同批?.has(p.id) ? `；${同客户一起分记号}` : ""}${input.备注 ? `；${input.备注}` : ""}`, 待办痕(带待办, 几条)));
    await 勾掉将回收提醒(tx, 规则, { ...p, ownerId: input.toUserId }, new Date());
    // 只改项目，客户负责人不动（P-转-03、M-公海-06；开关 领项目带走单项目客户 关着）
    if (整包) { await 客户整包出公海(tx, p.customerId, input.toUserId, me.id, 带待办, "pool-assign"); if (p.pooledAt) await 写项目公海捞取(tx, [p.id], me.id, "分配", { [p.id]: p.assignMode ?? null }); } // 1215A-07c/07d：被点的这个项目自己也在公海才记公海捞取（原值取分之前读到的，「暂不分配」上面可能已改掉）；还在同事名下的不写、不记历史
    else if (p.pooledAt) await 单项目客户跟着领(tx, p.customerId, input.toUserId, me.id, 带待办);
    const 转 = !整包 && 客户随走 && 客户 ? await 转客户给销售(tx, p.customerId, 客户.salesOwnerId, input.toUserId, me.id, input.way, 市场转客户) : undefined;
    const 同批改的 = 转 && input.同批 ? await 同批勾选记成分配(tx, input.同批, [...(转.带过来.项目 ?? []), ...(转.带过来.公海项目 ?? [])], { toUserId: input.toUserId, byUserId: me.id, line: input.line, kind: input.kind, month: 月, way: input.way, slot: input.时段 }) : []; // T-0837
    // 流转线（32G）：市场分配 / 管理指定写线（自动按方向、手动按操作人认），超时转不改。整包出公海的，客户名下跟着进手的项目一起写
    if (线设) {
      const 跟着的 = 整包 ? (await tx.project.findMany({ where: { customerId: p.customerId, ownerId: input.toUserId }, select: { id: true } })).map((x) => x.id) : [];
      const 法 = input.定线;
      await 换人定线(tx, { 项目: [p.id, ...跟着的, ...同批改的] }, {
        操作人: me.id, 接手人: input.toUserId, 自动: !!input.自动, 方向: 法 && 法 !== "不改" ? 法.方向 : input.自动 ? input.line : null,
      }, { org, 设: 线设 });
    }
    // 市场分给销售：这条停在潜客培育的进线索验证（审核 11-18，market-assign-node.ts）；从公海里分出来的不推
    if (!p.pooledAt && 算市场分给销售(org, { 分配人: me.id, 原, 接手人: input.toUserId, 创建人: p.creatorId, 市场转客户: 市场转客户 && !!转 })) await 市场分配进线索验证(tx, [p.id], input.toUserId, me.id);
    const 记 = await tx.entLeadAssign.create({
      data: { projectId: p.id, toUserId: input.toUserId, fromUserId: 原, byUserId: me.id, line: input.line, kind: input.kind, counted: 这条算数, month: 月, way: input.way, slot: input.时段 },
      select: { id: true },
    });
    if (这条算数) await input.写照记?.(tx, 记.id); // 不算数的（公海、补发）不动轮次，照记也不写
    // 判无效补发：标这个待补用在这条分配上（撤销自动分配时退回）。没标上（事务排着队，按说不会）= 抛错整笔回滚，不留没扣待补的补发
    if (补位id && !(await 用掉补位(tx, 补位id, 记.id, p.id))) throw new Error("待补刚被别的分配用掉了，这条没分出去，请再点一次自动分配");
    // 还原单（撤销自动分配整批还原用，auto-assign-undo.ts）：分之前的负责人、待分配 / 入池时刻、市场转销售连带过去的客户和活
    const 还原 = 拼还原单({ p, 原, 改方式, 改线: !!改线, 客户带: 转 && 客户 ? { 原: 客户.salesOwnerId, 带过来: 转.带过来 } : undefined, 搬走 });
    // 分之前真在某人名下（不在公海、不是待分配、有负责人）才带原名下（11-19 市场管理改分通知）
    const 原名下 = !p.pooledAt && !p.awaitAssignAt && p.ownerId ? p.ownerId : undefined;
    return { ok: true, fromUserId: 原, 整包, ...(原名下 ? { 原名下 } : {}), 留下: 转?.留下, 同事待分配: 转?.同事待分配, 还原, 算数: 这条算数, 补发: !!补位id };
  }));
  if (!落库.ok) return 落库;
  if (落库.整包) 忘掉企业版范围(); // 客户整包出了公海，回避名单变了（范围缓存 10 秒）
  if (落库.同事待分配?.length) await 同事待分配随客户通知(me.id, input.toUserId, 落库.同事待分配);

  const { line } = input;
  const 接手 = await prisma.user.findUnique({ where: { id: input.toUserId }, select: { name: true } });
  await recordAudit({
    user: me, action: "update", entity: "Project", entityId: p0.id,
    summary: `分配新线索「${p0.name}」给 ${接手?.name ?? input.toUserId}${line ? `（${line}）` : ""}${落库.补发 ? "，判无效补发、不计数" : 落库.算数 ? "" : "，不计数"}`,
    detail: { toUserId: input.toUserId, fromUserId: 落库.fromUserId, line, kind: input.kind, counted: 落库.算数, month: 月, 分配方式: input.way, ...(落库.补发 ? { 判无效补发: true } : {}), ...(input.备注 ? { 备注: input.备注 } : {}) },
  });
  // 定时分配到点时在后台钟上跑，没有请求上下文：刷新页面缓存那一步出错不算分配失败（lib/revalidate-safe.ts）
  刷新页面("/leads", "/projects");
  return { ok: true, ...通知字段(落库), 还原: 落库.还原 };
}

/**
 * 客户在客户公海里的项目怎么分（P-公海-10）：整包 = 销售管理 / 总管理指定分配，客户和名下公海项目一起给这位销售；
 * 找销管 = 市场管理指定分配，拦下、提示找销售管理；不传 = 自动分配等别的入口，照旧拦（项目跟客户走、不单分）
 */
type 公海客户分法 = "整包" | "找销管";
function 公海客户拦的话(分法?: 公海客户分法): string {
  return 分法 === "找销管" ? 客户在公海找销管提示 : 客户在公海项目不单领提示;
}

/**
 * 分配之前看一眼：现在的负责人（挑人时跳过他）、走哪条线，不能分就给原因。
 * 新线索（项目）的线 = 项目业务线（三选一；老项目没填按负责人的线、再没有按内贸，要传 org 才看负责人）；老线索表 = null
 */
async function 分前看(
  哪条: 目标, org?: 组织, 公海客户?: 公海客户分法,
): Promise<{ ok: true; ownerId: string | null; 实际负责人: string | null; 待分配: boolean; 名: string; 线: 项目线 | null; 公海?: boolean; 区域?: { 客户: 客户地址; 项目: 客户地址 };
  /** 市场成员建档时手动选的分配方向（Project.assignDir，迁移 152）；没改过 = null */
  手选方向?: 线 | null } | { ok: false; error: string }> {
  if (哪条.projectId !== undefined) {
    const 址 = { addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true } as const;
    const p = await prisma.project.findFirst({
      where: { id: 哪条.projectId },
      select: { ownerId: true, pooledAt: true, awaitAssignAt: true, phase: true, result: true, name: true, bizLine: true, assignDir: true, ...址, customer: { select: { ...址, bizLine: true, pool: { select: { customerId: true } } } } },
    });
    if (!p) return { ok: false, error: 项目不在 };
    // 客户公海里的项目跟客户走，不单独分（M-公海-06、X-13）；线索公海（客户不在公海）照分
    // 例外：销售管理 / 总管理指定分配，客户整包出公海（P-公海-10，见 分项目给）
    if (公海客户 !== "整包" && 拦客户公海里的项目(!!p.customer.pool)) return { ok: false, error: 公海客户拦的话(公海客户) };
    if (p.phase !== "线索" && !(哪条.分错线改派 && p.phase === "商机")) return { ok: false, error: "已经转了商机，不用再分" };
    if (p.result) return { ok: false, error: `这条新线索已经${p.result}，不用再分` };
    const 验证中 = await 验证中不能改派(prisma, 哪条.projectId);
    if (验证中) return { ok: false, error: 验证中 };
    // 公海里的、待分配的（A7 / A10，负责人那一格只是建的人占着）：原负责人也能被挑中
    return {
      ok: true, ownerId: p.pooledAt || p.awaitAssignAt ? null : p.ownerId || null, 实际负责人: p.ownerId || null,
      待分配: !p.pooledAt && !!p.awaitAssignAt, 名: p.name, 线: 项目业务线(!p.bizLine && (p.customer.bizLine === "内贸" || p.customer.bizLine === "外贸") ? { ...p, bizLine: p.customer.bizLine } : p, org?.成员), // 1212A-70f：项目没标就用客户标签
       手选方向: 是业务线(p.assignDir) ? p.assignDir : null, 公海: !!p.pooledAt,
      区域: {
        客户: { addrCountry: p.customer.addrCountry, addrProvince: p.customer.addrProvince, addrCity: p.customer.addrCity, addrDistrict: p.customer.addrDistrict },
        项目: { addrCountry: p.addrCountry, addrProvince: p.addrProvince, addrCity: p.addrCity, addrDistrict: p.addrDistrict },
      },
    };
  }
  const lead = await prisma.lead.findFirst({ where: { id: 哪条.leadId }, select: { ownerId: true, status: true, name: true } });
  if (!lead) return { ok: false, error: "这条线索已经不在了（或者你看不到它），刷新看看" };
  if (lead.status === "已转化") return { ok: false, error: "已转化的线索不用再分" };
  return { ok: true, ownerId: lead.ownerId, 实际负责人: lead.ownerId, 待分配: false, 名: lead.name, 线: null };
}

/**
 * 分配弹窗打开时看这条新线索（项目）：走哪条线（只读显示，总有值）、能指派给谁（正常参与、线对得上的销售 userId）、
 * 是不是市场首次分配（X-18：可选的都是销售，客户在市场手里就是；弹窗据此不摆「待办一起转」的勾，服务端在 分项目给 里再判一次）。
 * 不能分 / 看不到 = null
 */
export async function 项目分配线(projectId: string): Promise<{ 线: 项目线; 可选: string[]; 无人话?: string; 市场转客户: boolean; 原是市场成员: boolean; 在公海: boolean; 放回过?: Record<string, string> } | null> {
  const me = await 进门();
  if (!me) return null;
  try {
    const org = await 读组织();
    if (!能分配(org, me)) return null;
    const 看 = await 分前看({ projectId: String(projectId ?? "") }, org, 能管公海(me, org) ? "整包" : "找销管");
    if (!看.ok) return null;
    const 线 = 看.线 ?? "内贸";
    const 项目 = await 看全部(() => prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { source: true, customer: { select: { salesOwnerId: true, pool: { select: { customerId: true } } } } } }));
    // 1212A-70c：候选只留和项目同一条业务线的人（服务端算好下发）；筛完没人 = 写原因
    const [指派, 同线] = await Promise.all([指派可选(org, 线), 同线可选人({ 项目: [String(projectId ?? "")] })]);
    const 同线集 = 同线.可选 ? new Set(同线.可选) : null;
    const 可选 = 同线集 ? 指派.filter((id) => 同线集.has(id)) : 指派;
    // T-1330：名下刚收回过这个项目 / 客户的人，名单上当场写出来
    const 放回过 = await 刚放回过(me, [], [String(projectId ?? "")], new Date(), true);
    return { 线, 可选, ...(Object.keys(放回过).length ? { 放回过 } : {}), ...(!可选.length && 同线.话 ? { 无人话: 同线.话 } : {}), 市场转客户: !重复咨询不转客户(项目) && 客户在市场手里(org, 项目?.customer ?? null), 原是市场成员: 原负责人在市场手里(org, 看.ownerId), 在公海: !!看.公海 };
  } catch {
    return null;
  }
}

/**
 * 分配之前列出会一起转走的项目（含同事在推的，写项目名和负责人；P-转-07、E-1016）：只有市场首次分给销售（X-18）、客户名下有同事的项目才有；别的情况 0 个 = 不弹。只读。
 * 接手人不传 = 批量 / 单条自动分配，还没挑人（挑的都是销售）；暂不分配的不进自动分配，不算。
 * 分不了的、看不到的、算不出来的都回 0 个：不拦，分的时候服务端照常查
 */
export async function 分配带走的项目(projectIds: string[], 接手人?: string): Promise<转走项目预览> {
  const 不弹: 转走项目预览 = { 项目数: 0, 项目: [] };
  const me = await 进门();
  if (!me) return 不弹;
  const ids = [...new Set(Array.isArray(projectIds) ? projectIds.filter((x) => typeof x === "string") : [])];
  if (!ids.length || ids.length > 批量最多 || (接手人 !== undefined && typeof 接手人 !== "string")) return 不弹;
  try {
    const org = await 读组织();
    if (!能分配(org, me)) return 不弹;
    const 能分的: string[] = [];
    // 市场成员（按岗位）点自动分配不看项目业务线、按客户区域定（P-转-26），「暂不分配」的也会分
    const 按区域 = 按区域分配of(org, me.id);
    for (const id of ids) {
      const 看 = await 分前看({ projectId: id }, org);
      if (看.ok && (接手人 !== undefined || 按区域 || 是业务线(看.线))) 能分的.push(id);
    }
    const 打 = await 名字打码器(); return await 看全部(async () => { // T-1099：在 看全部 外认人，一次几位客户也按每位认
      // 老客户重复咨询的线索分出去客户不动（重复咨询不转客户），不算进会一起转走的
      const 行 = (await prisma.project.findMany({ where: { id: { in: 能分的 } }, select: { id: true, source: true, customerId: true, ownerId: true, awaitAssignAt: true, pooledAt: true, customer: { select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } } } }));
      const 会转: typeof 行 = [];
      for (const p of 行) {
        const c = p.customer;
        const 市场转 = !重复咨询不转客户(p) && (接手人 === undefined ? 客户在市场手里(org, c) : 算市场转客户(org, c, 接手人));
        // 豁免退回带来的客户也随项目走（同 分项目给）
        if (市场转 || (c.salesOwnerId !== 接手人 && (接手人 === undefined || 是销售角色(org, 接手人)) && (await 客户是豁免带来的(prisma, p, c)))) 会转.push(p);
      }
      const 客户们 = [...new Map(会转.map((p) => [p.customer.id, p.customer])).values()];
      return 分配带走的同事项目(客户们, 接手人 ?? "", ids, 打);
    });
  } catch {
    return 不弹;
  }
}

export type 自动分配结果 =
  | { ok: true; toUserId: string; 接手人: string; 已分: number; 配额: number | null; /** 没开通限额（T-0813）：界面不提配额 */ 不显配额?: true; 为什么: string; 随客户?: true; 还原?: 自动分配还原; 区域未填?: true }
  | { ok: false; error: string; 都满额?: true; 暂不分配?: true; 已被分配?: true; 待分配?: true };
/**
 * 服务端自己用：多带 留下（分配通知要）、要标（挑不到人、还没待分配的新线索：调用方标待分配、发提醒，X-85），不给浏览器
 */
type 内部自动结果 = 自动分配结果 & { 留下?: 留下的活; 原名下?: string; 要标?: { 名: string; 为什么: string; /** 项目和客户的业务线标签相反：先改标签再分，回话里不写手动指派（1212A-70i） */ 冲突?: true }; 挑不到?: string };

function 对外(r: 内部自动结果): 自动分配结果 {
  const { 留下: _留下, 原名下: _原名下, 要标: _要标, 挑不到: _挑不到, ...外 } = r;
  return 外;
}

/** 挑不到人标了待分配之后回给界面的那句（X-85） */
const 标了待分配话 = (为什么: string, 冲突?: true) => `${为什么}。已标成待分配、留在新线索，已提醒能分配的人${冲突 ? "处理" : "手动指派"}`;

/**
 * 点自动分配（单条、批量）挑不到人、还没待分配的新线索：标成待分配（X-85，11-01 A10），回去的那句改成已标。
 * 提醒由调用方合成一条发（批量不按条刷屏）；建档向导不走这里，建好再分 自己标
 */
async function 挑不到就标(projectId: string, r: 内部自动结果): Promise<内部自动结果> {
  if (r.ok || !r.要标) return r;
  // 标不上（这一下被改了阶段、进了公海、有了结局）：不说「已标成」，也不发提醒（去掉 要标）
  if (!(await 标待分配(projectId, null))) {
    const { 要标: _不标, ...原样 } = r;
    return 原样;
  }
  return { ...r, error: 标了待分配话(r.要标.为什么, r.要标.冲突) };
}

/**
 * 自动分配（D-38）：在职、能接这条线、参与自动分配、填了配额（不是 0）、本月没分满的人里，挑「本月已分 / 配额」比例最低的；并列给最早进池的。
 * 规则里选了「不设配额」（10-30）：不看配额，在职、能接、参与的人里挑本月已分最少的，并列同样给最早进池的。
 * 挑中以后走 分给()，配额、留痕和手动分一样；挑完到落库之间他被别人分满了，就顺延到下一个人。
 * 成了带上接手人、分完以后本月已分几条、配额、为什么挑他，界面直接拿去提示
 */
export async function 自动分配线索(id: string, opts: { line?: 线 | null; kind?: 线索种类; 项目?: boolean; 原负责人?: string | null; 原待分配?: boolean } = {}): Promise<自动分配结果> {
  const me = await 进门();
  if (!me) return 没开();
  const line = opts.line ?? null;
  const kind = opts.kind ?? "营销";
  if (line !== null && !是线(line)) return { ok: false, error: "业务线只能是内贸或外贸" };
  if (!线索种类.includes(kind)) return { ok: false, error: "线索种类只能是营销或营销企划" };
  try {
    const org = await 读组织();
    if (!能分配(org, me)) return { ok: false, error: 能分配的话 };
    const 方式挡 = await 挡分配方式(me, 1);
    if (方式挡) return { ok: false, error: 方式挡 };
    const 哪条 = 目标of(opts.项目 ? { projectId: id } : { leadId: id });
    if (!哪条) return { ok: false, error: "要分哪一条？刷新看看" };
    const 分走 = await 待分配已被分走(哪条, opts.原待分配, { me, org }); // 别人刚分好：不覆盖（同 分配线索）
    if (分走) return 对外(分走);
    if (哪条.projectId !== undefined) {
      const 虚线挡 = await 虚线只读挡(me, org, 哪条.projectId);
      if (虚线挡) return { ok: false, error: 虚线挡 };
    }
    const r = 哪条.projectId !== undefined
      ? await 挑不到就标(哪条.projectId, await 自动分给(me, org, 哪条, line, kind, 认原负责人(opts.原负责人)))
      : await 自动分给(me, org, 哪条, line, kind, 认原负责人(opts.原负责人));
    if (r.ok) await 分配通知(me, [{ ...哪条, toUserId: r.toUserId, ...通知字段(r) }], true);
    if (!r.ok && r.要标 && 哪条.projectId !== undefined) {
      await 发待分配提醒(org, [{ id: 哪条.projectId, 名: r.要标.名 }], me.name, r.要标.为什么).catch((e) => console.error("[待分配提醒] 没发出去", e));
    } else if (!r.ok && r.都满额) {
      const 看 = await 分前看(哪条).catch(() => null);
      await 发满额提醒(org, [看?.ok ? 看.名 : id], me.name).catch((e) => console.error("[满额提醒] 没发出去", e));
    }
    return 对外(r);
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 撤销行末「自动分配」（原型 pr.autoone，6 秒撤销条；P-撤销-01 按原样回滚）：整批还原——负责人、待分配标记、将回收提醒、卡点认领，
 * 市场转销售连带过去的客户和计划 / 待办 / 项目，删被撤的转让痕和这次的分配记录（不占额度）。还原单 是 自动分配线索 回的，不可信，
 * 全靠留痕核对（auto-assign-undo.ts）；对不上整批不动、回原因。谁撤的记操作日志。接手人未读的「自动分配给你」通知跟着收回（已读 / 飞书已推的收不回），不另发撤销通知
 */
export async function 撤销自动分配(projectId: string, 还原: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await 进门();
  if (!me) return 没开();
  try {
    const org = await 读组织();
    if (!能分配(org, me)) return { ok: false, error: 能分配的话 };
    const 单 = 规整还原单(还原);
    if (!单 || typeof projectId !== "string" || !projectId) return { ok: false, error: "撤销参数不对，刷新看看" };
    let r: Awaited<ReturnType<typeof 撤回自动分配>>;
    try {
      const 方式 = await 分配方式叫法(1);
      r = await 看全部(() => 查完再写((tx) => 撤回自动分配(tx, projectId, 单, me.id, 方式)));
    } catch (e) {
      if (e instanceof 自动分配撤销对不上) return { ok: false, error: `${e.message}，要改回请手工改` };
      throw e;
    }
    if (!r.ok) return r;
    await 收回自动分配通知(r.现, projectId);
    await 收回市场改分通知([projectId], new Date(), r.转让时刻); // 市场管理改分发给原负责人 / 上级的「改给了别人」一并收回（T-0443）
    const 人 = await prisma.user.findMany({ where: { id: { in: [r.原, r.现] } }, select: { id: true, name: true } });
    const 名 = (id: string) => 人.find((u) => u.id === id)?.name ?? id;
    await recordAudit({
      user: me, action: "update", entity: "Project", entityId: projectId,
      summary: `撤销了刚才的自动分配：新线索「${r.名}」从 ${名(r.现)} 改回 ${名(r.原)}${单.客户 ? "，客户和一起转过去的活一并还原" : ""}`,
      detail: { 从: r.现, 改回: r.原, 连客户: !!单.客户 },
    });
    revalidatePath("/leads");
    revalidatePath("/projects");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 建档向导选了「自动分配」（A7，10-27）：项目刚建在我名下，按自动分配挑人转过去。只改项目，客户负责人不动（P-转-03）；
 * 市场建档分给销售例外，算转客户（分项目给 里那段，X-18）。
 * 只认我自己是负责人、线索阶段、没进公海的项目。不查「能分配」（总管理 / 市场管理 / 销售管理）：向导里能不能自动分只看分配方式的「谁能用」
 */
export async function 向导自动分配(projectId: string, 方向?: unknown): Promise<自动分配结果> {
  const me = await 进门();
  if (!me) return 没开();
  // 分配方向（11-18）：建好再分 交建档时算好的那个（手动 / 默认，审核 11-18 P2-4：和记进业务线的同一个结果）；
  // 只交「内贸 / 外贸」= 手动；没交按项目上存的手选方向 / 默认顺序现算
  const 向 = 认交来的方向(方向);
  if (!向.ok) return { ok: false, error: 向.error };
  try {
    const 方式挡 = await 挡分配方式(me, 1);
    if (方式挡) return { ok: false, error: 方式挡 };
    const p = await prisma.project.findFirst({ where: { id: String(projectId ?? "") }, select: { ownerId: true, phase: true, pooledAt: true } });
    if (!p || p.ownerId !== me.id || p.phase !== "线索" || p.pooledAt) return { ok: false, error: "只能自动分配自己名下、还在线索阶段的项目" };
    const r = await 自动分给(me, await 读组织(), { projectId }, null, "营销", undefined, undefined, undefined, undefined, 向.向);
    if (r.ok) await 分配通知(me, [{ projectId, toUserId: r.toUserId, ...通知字段(r) }], true);
    return 对外(r);
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 自动分配线索()、批量自动分配()、向导自动分配() 共用：进门、能不能分已经查过。
 * 原负责人 = 点按钮时界面上看到的负责人（乐观锁，QA #4）；没交 = 按这里刚读到的比。被别人先分走了直接回「已被分配」，不再换人分。
 * 发起人 = 按区域定事业部（P-转-26）看谁发起的；没交 = me。定时分配到点是系统在分，发起人是建线索的人。
 * 排除 = 这些人不挑（超时未跟进自动转：这一轮已经超时过的人，lib/enterprise/reply-overdue.ts）；没交 = 只排除现负责人（照旧）
 */
async function 自动分给(
  me: SessionUser, org: 组织, 哪条: 目标 & { 同批?: 同批勾选 }, line: 线 | null, kind: 线索种类, 原负责人?: string | null, 备注?: string, 发起人?: string, 排除?: readonly string[],
  /**
   * 分配方向（11-18，只对市场成员按区域那一支）：交了照用（人手选的 = 来源「手动」）；
   * 没交 = 先认项目上存的手选方向（Project.assignDir，审核 11-18 P0-1），没存再按 区域 → 电话 → 本人事业部 现算
   */
  方向?: 分配方向,
  /** 不用判无效待补：超时未跟进自动转（P-转-29 ②「超时转两人都算」，接手人照记一次算数的分配，补发 counted=false 会冲突） */
  不用补位?: true,
  /**
   * 这条线索的流转线（超时未跟进自动转，[32G]，flow-line-core.ts 超时转的线）：交了 = 线就是它，只在这条线的候选池里挑，
   * 不改线；不看项目业务线、客户区域、电话、建的人。交 null（判不出线）= 不分、回 判不出线不转话。
   * 没交（undefined）= 照旧定线
   */
  流转线?: 线 | null,
  /** 记哪个月的分配、按哪个月算本月已分：超时转 / 补跑入口传它跑的那个「现在」；没传 = 真现在 */
  现在?: Date,
  /** 重复咨询沉睡支（E-850）：客户刚被系统收回公海，整包自动分出去；算名额 = 设置 sleep_assign_counted */
  沉睡收回?: { 算名额: boolean },
  /** 超时未跟进自动转（标准版）：不看「自动分配」付费开关（T-0577）。别的一律看，写入的事务里再看一次 */
  标准版转?: true, 跟随?: (db: Prisma.TransactionClient) => Promise<string | null>, // 跟随 = 同客户第一条现在给了谁（T-0844，overdue-follow.ts），能接就给他、不另占名额
): Promise<内部自动结果> {
  if (!标准版转 && !自动分配能用()) return { ok: false, error: 自动分配没开通话 };
  const 看 = await 分前看(哪条, org, 沉睡收回 ? "整包" : undefined);
  if (!看.ok) return 看;
  const 比谁 = 原负责人 === undefined ? 看.实际负责人 : 原负责人;
  if (比谁 !== 看.实际负责人) return 已被分配;
  // 线索公海里的：先按公海页的判定拦（在挑不到人标待分配之前，不然没权限的人也能把它改成待分配）
  if (看.公海 && 哪条.projectId !== undefined && !沉睡收回) {
    const 公海挡 = await 线索公海挡(me, org, 哪条.projectId);
    if (公海挡) return { ok: false, error: 公海挡 };
  }
  // 新线索（项目）挑不到人（QA #5）：不抛错、不动它，回 待分配: true 让界面提示「留在新线索待分配，手动指派」
  // 还没待分配的带上 要标：点自动分配的调用方标待分配、提醒（X-85）；建档向导由 建好再分 标
  const 挑不到 = (为什么: string, 都满额?: true, 不提手动?: true): 内部自动结果 =>
    哪条.projectId !== undefined
      ? {
        ok: false, 待分配: true, ...(都满额 ? { 都满额 } : {}), error: `${为什么}。${看.待分配 ? "已留在新线索待分配" : "这条新线索留在原处"}${不提手动 ? "" : "，可以手动指派"}`, 挑不到: 为什么,
        ...(看.待分配 ? {} : { 要标: { 名: 看.名, 为什么, ...(不提手动 ? { 冲突: true as const } : {}) } }),
      }
      : { ok: false, ...(都满额 ? { 都满额 } : {}), error: 为什么 };

  // 1212A-70f：项目和客户的业务线标签相反 = 不知道听谁的，不硬分：当「挑不到」，标待分配、写明原因、照常提醒（不是每次点都只报错）
  if (哪条.projectId !== undefined) {
    const 冲突 = (await 项目目标线(哪条.projectId, null, true, prisma)).标签冲突;
    if (冲突) return 挑不到(标签冲突话(冲突), undefined, true); // 两边标签对不上手动指派也一样分不了：不写「可以手动指派」（1212A-70i）
  }
  // 新线索（项目）：线看项目业务线（A1，三选一；老项目按负责人的线、再没有按内贸），不认弹窗传来的；
  // 「暂不分配」不自动分。勾了部门的线按部门挑人（A4），没勾退回按成员标记
  // 例外（P-转-26 自动分配这一半，X-141）：市场成员（按岗位：市场管理、渠道运营）发起的，不看项目业务线，按客户区域定事业部——
  // 大陆 → 内贸、非大陆（含港澳台）→ 外贸，客户地址全空看项目所在地，再空 = 两条线都算、结果里提示补区域。
  // 候选都走 自动分配池：销售；另含本人事业部是这条线的销售管理（内贸 11-18 第 9 题 B、外贸 11-23，不跨线）；义乌档口整组不进（第 8 题 B）。
  // 指定分配的事业部限制（P-转-26 另一半）还没做，见 X-141
  let 人们: string[];
  let 查线: 线 | null | undefined;
  const 按区域 = 流转线 === undefined && 哪条.projectId !== undefined && 按区域分配of(org, 发起人 ?? me.id);
  let 区域未填 = false;
  let 向: 分配方向 | null = null;
  if (流转线 !== undefined) {
    // 超时转（[32G]）：线跟着线索走，内贸定的只在内贸里转、外贸定的只在外贸里转；候选、参与状态、配额照下面同一套
    if (!流转线) return { ok: false, error: 判不出线不转话 };
    const 设 = await 读线部门();
    line = 流转线;
    人们 = 自动分配池(org, 看.ownerId, line, 设);
    查线 = 查哪条线(org, 设, line);
  } else if (按区域) {
    // 候选池（自动分配池，assign-eta.ts「快轮到我」估算用的同一个）
    const 设 = await 读线部门();
    // 分配方向（11-18）：交了按交的；没交先认项目上存的手选方向（审核 11-18 P0-1：定时到点、列表 / 批量自动分配都认人改过的；超时自动转不走这里，按这条线索的流转线，[32G]），
    // 没改过按 客户区域 → 电话 → 发起人本人事业部，都判不出 = 两条线都算
    // 1212A-70d：项目标了内贸 / 外贸以标签为先（先按地区挑人再被标签筛空会把单卡住）；交来的手选方向和标签相反 = 拒
    const 标签线 = (await 项目目标线(哪条.projectId!, null, true, prisma)).线;
    if (标签线 && 方向?.线 && 方向.线 !== 标签线 && 方向.来源 === "手动") return { ok: false, error: 标签相反话(标签线) };
    向 = 标签线 ? { 线: 标签线, 来源: "业务线" } : 方向 ?? (看.手选方向 ? { 线: 看.手选方向, 来源: "手动" } : 默认分配方向({
      客户: 看.区域?.客户, 项目: 看.区域?.项目, 号们: 哪条.projectId ? await 项目号们(哪条.projectId) : [], 本人线: 本人事业部(org, 设, 发起人 ?? me.id),
    }));
    line = 向.线;
    if (line) {
      人们 = 自动分配池(org, 看.ownerId, line, 设);
      查线 = 查哪条线(org, 设, line);
    } else {
      区域未填 = true;
      人们 = [...new Set(两条线.flatMap((l) => 自动分配池(org, 看.ownerId, l, 设)))];
      查线 = null;
    }
  } else if (哪条.projectId !== undefined) {
    if (!是业务线(看.线)) return { ok: false, 暂不分配: true, error: 暂不分配不自动 };
    line = 看.线;
    const 设 = await 读线部门();
    人们 = 自动分配池(org, 看.ownerId, line, 设);
    查线 = 查哪条线(org, 设, line);
  } else {
    人们 = 自动可接(org, 自动候选人们(org, 看.ownerId, line), line, await 读线部门()).filter((id) => !在不进自动分配部门(org, id));
  }
  if (排除?.length) 人们 = 人们.filter((id) => !排除.includes(id));
  // 1212A-70：自动挑人只在同线的人里挑；项目标了内贸 / 外贸以标签为准，没标按这次定的方向。一个同线的都没有 = 走下面原来的「挑不到人」，不硬塞
  if (哪条.projectId !== undefined) 人们 = await 自动候选只留同线(人们, 哪条.projectId, line, prisma, org);
  // 1212A-70f：重复咨询沉睡自动分出去时客户整包换负责人，候选也只留和客户同线的人（没有 = 走下面「挑不到」，客户留在公海）
  if (沉睡收回 && 哪条.projectId !== undefined) {
    const 客id = (await 看全部(() => prisma.project.findUnique({ where: { id: 哪条.projectId! }, select: { customerId: true } })))?.customerId;
    const 客线 = 客id ? (await 各对象的线([客id], [])).get(`c:${客id}`) ?? null : null;
    人们 = 只留同线(人们.map((id) => ({ id })), org, 客线).map((x) => x.id);
  }
  // 公海里的项目自动分配不挑把它放回公海的人（P-公海-04 回避；上级指定分回给他另说，X-67）
  if (看.公海 && 哪条.projectId !== undefined && 原负责人回避()) {
    const 放的人 = await 项目回避人(prisma, 哪条.projectId);
    if (放的人) 人们 = 人们.filter((id) => id !== 放的人);
  }
  // E-926 二（Q5 = A）：自动挑人 / 超时转出都不挑还在冷却里的原负责人；挑不到人走原有「挑不到人」那条路
  if (哪条.projectId !== undefined) {
    const 冷 = await 项目冷却中的人们(哪条.projectId, 现在 ?? new Date());
    // 超时转出、重复咨询遇沉睡走 客户随线索 会换客户负责人：客户冷却名单里的人也跳过
    const 客 = await 看全部(() => prisma.project.findUnique({ where: { id: 哪条.projectId! }, select: { customerId: true } }));
    if (客) for (const x of await 客户冷却中的人们(客.customerId, 现在 ?? new Date())) 冷.add(x);
    if (冷.size) 人们 = 人们.filter((id) => !冷.has(id));
  }
  const 月 = 月份(现在);
  // 纯销售管理第一次进池记起算时刻（内贸 11-18 第 9 题 B、外贸 11-23，上线时不从 0 追）
  await 补记销售管理起算(org, 人们);
  // 本月已分、生效配额、进池先后、不参与、算不算数、不限额、起算补：和「快轮到我」估算读同一份（assign-eta.ts 读挑人底子）
  // 判无效待补（M-线索-02 补「优先」，invalid-makeup.ts）：新线索（项目）不在公海里的自动分配用；公海分配不计本月已分，不用
  // 超时自动转不用（P-转-29 ②）：接手那条照算本月已分，不优先、不消耗待补
  const 补位 = 哪条.projectId !== undefined && !看.公海 && !不用补位 ? { 线: line, kind } : null;
  let 底 = await 读挑人底子(人们, 月, 补位);
  const { 额, 建号, 不参与, 停接, 企划算数, 不限额 } = 底;
  let 候选: 候选人[] = 底.排位();
  const 跳过 = new Set(不参与);
  const 管理员不参与 = () => new Set([...跳过].filter((id) => !停接.has(id)));
  const 查满 = 计不计数(kind, 企划算数);
  let 重挑 = 0;
  // 每轮要么分成、要么把挑中的人加进跳过，挑接手人不会再挑他：最多轮完一遍候选；
  // 事务里复核挑人对不上（同一刻别的自动分配先写了）就重读再挑，最多重挑 5 次
  for (;;) {
    const 要跟 = 跟随 ? await 看全部(() => 跟随(prisma)) : null, 跟着 = !!要跟 && 人们.includes(要跟) && !跳过.has(要跟);
    const 谁 = 跟着 ? 要跟 : 挑并照记(候选, 管理员不参与(), 停接, 查满, 不限额, Date.now()).谁;
    if (!谁) {
      // 不设配额（默认）：没有满额一说，也不看持有上限（A10 / A11）。挑不到 = 这条线的人都暂停 / 禁止了，或者这条线没有人
      if (不限额) return 挑不到(`没有能接的人：${line ?? "这条线"}的人都暂停或禁止了自动分配，或者这条线还没有人`);
      // 参与的人里有填了配额的（含 0）、只是都分满了 →「都已满额」，提醒去调配额；
      // 参与的人都没填配额、一个参与的都没有，各是另一回事
      const 参与的 = 候选.filter((c) => !不参与.includes(c.userId));
      if (参与的.some((c) => c.配额 !== null)) {
        return 挑不到("都已满额，没有能接的人：线索留在原处，找他们的上级调配额，或者手动分", true);
      }
      return 挑不到(
        参与的.length
          ? "没有能接的人：没填配额，不参与自动分配。找他们的上级填配额，或者手动分"
          : "没有能接的人：都不参与自动分配，或者业务线对不上",
      );
    }
    const 为什么 = 跟着 ? "同一位客户的第一条给了他" : 按区域 && 向 ? `${挑的理由(候选, 跳过, 查满, 谁, 不限额)}；${方向分配理由(向)}` : 挑的理由(候选, 跳过, 查满, 谁, 不限额);
    // 事务里按重读的本月分配数再挑一遍：还是他才写（审核 11-18 P1-1）
    // 待补也在事务里重读：同一刻别的自动分配用掉了他的待补，就按最新的重挑
    // 停接的人轮到了照记（T-1814）也按事务里重读的算，写分配记录时一起写
    let 要记: 照记表 = {};
    const 复核 = async (tx: Prisma.TransactionClient): Promise<boolean> => {
      if (跟随 && (await 跟随(tx)) !== 要跟) return false;
      if (跟着) return true;
      const 新排 = 底.排位(undefined, await 本月分配行(人们, 月, tx), 底.用补位 ? await 待用补位行(人们, tx) : undefined, undefined, await 读照记(月, tx));
      const 再挑 = 挑并照记(新排, 管理员不参与(), 停接, 查满, 不限额, Date.now());
      要记 = 再挑.照记;
      return 再挑.谁 === 谁;
    };
    // 流转线（32G）：超时转不改线；别的自动分配按这次定的方向（市场按区域那一支 = 向，别的 = 项目业务线那条），判不出按接收人事业部
    const 定线: 定线法 = 流转线 !== undefined ? "不改" : { 方向: 按区域 ? (向?.线 ?? null) : line };
    const r = await 分给(me, org, { ...哪条, toUserId: 谁, line, 查线, kind, 自动: true, 原负责人: 比谁, 复核, 写照记: (tx, 行id) => 写照记(tx, 要记, 月, 行id), 定线, 月, ...(跟着 ? { 跟着 } : {}), ...(标准版转 ? { 标准版转 } : {}), ...(沉睡收回 ? { 沉睡收回, 公海客户: "整包" as const } : {}), ...(备注 ? { 备注 } : {}), ...(底.用补位 ? { 用补位: { 线: line } } : {}), 时段: 底.时段 });
    if (r.ok) {
      return { ok: true, toUserId: 谁, 接手人: 建号.find((u) => u.id === 谁)?.name ?? 谁, 已分: await 本月已分(谁, 月), 配额: 不限额 ? null : (额.get(谁) ?? null), ...不显配额标(), 为什么: 挑人理由话(为什么), ...通知字段(r), ...(r.还原 ? { 还原: r.还原 } : {}), ...(区域未填 ? { 区域未填: true as const } : {}) };
    }
    if (r.已被分配) return 已被分配;
    if (r.换人) {
      if (++重挑 > 5) return { ok: false, error: "同时分配的太多，这条没分出去，请稍后再点一次自动分配" };
      底 = await 读挑人底子(人们, 月, 补位);
      候选 = 底.排位();
      continue;
    }
    if (!r.满 && !跟着) return { ok: false, error: r.error }; // 跟第一条的那位接不了：按原规则另挑
    跳过.add(谁);
  }
}

/**
 * 定时分配执行（11-17 PR3，lib/enterprise/scheduled-assign.ts 调；钟上到点和「改成现在分配」）：不是给浏览器的 action——
 * 这个文件导出的都能被浏览器调，所以带一把服务端令牌（scheduled-assign-token.ts），对不上不干活。
 * 指定分配（接手人有值）：照建档向导的指定分配口径查接手人（接手问题，业务线不比），查持有上限；市场首次分给销售客户随行（X-18）。
 * 自动分配（接手人空）：那时再挑人（当时的候选、参与状态）。成了照常发「分给你」，多一句 附。分不出去原样回原因，项目不动（还在待分配）
 */
export async function 定时分出去(令牌: unknown, 谁: SessionUser, projectId: string, 接手人: string | null, 附: string, 分错线改派?: true): Promise<{ ok: true; 接手人: string } | { ok: false; error: string }> {
  if (令牌 !== 定时分配令牌) return { ok: false, error: "不对外：只给后台定时任务用" };
  const org = await 读组织();
  const 哪条 = { projectId, 分错线改派 };
  if (接手人) {
    const 看 = await 分前看(哪条, org);
    if (!看.ok) return 看;
    // 到点照新建「指定分配」同一条（11-18 第 8 题 B）：接手人到点时暂停 / 禁止了 = 分不出去，留待分配、提醒
    const 问题 = await 指定问题(org, 接手人);
    if (问题) return { ok: false, error: 问题 };
    const r = await 分给(谁, org, { ...哪条, toUserId: 接手人, line: 是业务线(看.线) ? 看.线 : null, 查线: null, kind: "营销", 自动: false, 原负责人: 看.实际负责人, 备注: 附 });
    if (!r.ok) return { ok: false, error: r.error };
    await 分配通知(谁, [{ ...哪条, toUserId: 接手人, ...通知字段(r) }], false, 附);
    return { ok: true, 接手人: (await prisma.user.findUnique({ where: { id: 接手人 }, select: { name: true } }))?.name ?? 接手人 };
  }
  // 按区域定事业部（P-转-26）看建线索的人：市场成员建的自动分配，到点照样按客户区域分（区域没填 = 两条线都算），不退回按内贸
  const 定 = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { creatorId: true } }));
  // 分配方向（11-18）：建的时候人手动改过的存在 Project.assignDir，到点 自动分给 照它分；没改过到点按默认顺序现算，
  // 不再把项目业务线（默认算出来的）当成手选的传进去（审核 11-18 P2-3）
  const r = await 自动分给(谁, org, 哪条, null, "营销", undefined, 附, 定?.creatorId);
  if (!r.ok) return { ok: false, error: r.error };
  await 分配通知(谁, [{ ...哪条, toUserId: r.toUserId, ...通知字段(r) }], true, 附);
  return { ok: true, 接手人: r.接手人 };
}

/** 超时未跟进自动转按流转线转（[32G]）：判不出这条线索该在哪条线流转时的原因（只进日志） */
const 判不出线不转话 = "这条线索判不出该在内贸还是外贸流转（没有定线，当时负责人也没有所在事业部），超时不转，留在原负责人手上";

/**
 * 超时未跟进自动转（11-17，lib/enterprise/reply-overdue.ts 调；钟上到点）：不是给浏览器的 action，带服务端令牌（同 定时分出去）。
 * 按自动分配挑下一位（同一套候选：参与状态、本月分得最少、并列最早进池；配额照查，不看持有上限），
 * 排除 = 现负责人 + 这一轮超时过的人。乐观锁：负责人还得是 原。不发通知（调用方把客户怎么办定好了再发，通知里要写客户在谁名下）。
 * 挑不到 = 挑不到人（排除之后没人能接），调用方据此开新一轮；别的不成（验证中、规则关着、被人先分走）原样回原因，项目不动。
 * 按这条线索的流转线转（[32G]，Even 11-20：市场分配 / 新增时定的内贸还是外贸，就一直在这条线里流转）：线 = 项目上存的流转线
 * （Project.flowLine，flow-line-core.ts）；没存按当时负责人所在事业部兜底（Even 认可的兜底）。超时转不改线，接手人换了线不变。
 * 不看项目业务线、客户业务线、客户区域、电话。判不出线 = 不转、留原负责人手上，只记日志；
 * 这条线里没人能接 = 挑不到（同上），不跨到另一条线
 */
export async function 超时转出(
  令牌: unknown, 谁: SessionUser, projectId: string, 原: string, 排除: readonly string[], 附: string, 现在?: Date, 计回收 = true, 延后记?: (记: () => Promise<void>) => void,
): Promise<{ ok: true; 接手人Id: string; 接手人: string; 留下?: 留下的活 } | { ok: false; error: string; 挑不到?: true }> {
  if (令牌 !== 超时转令牌) return { ok: false, error: "不对外：只给后台定时任务用" };
  if (!(await 规则开着("线索分配"))) return { ok: false, error: "规则「线索分配」关着" };
  const org = await 读组织();
  const 设 = await 读线部门();
  const 存的 = (await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { flowLine: true } })))?.flowLine;
  const 定的线 = 超时转的线(org, 设, 存的, 原);
  const r = await 自动分给(谁, org, { projectId }, null, "营销", 原, 附, undefined, 排除, undefined, true, 定的线, 现在, undefined, 计回收 ? true : undefined, 计回收 ? (db) => 超时跟随人(db, projectId, 原) : undefined); // 豁免（计回收 = false）借这里转出，照看付费开关
  if (!r.ok) return { ok: false, error: r.error, ...(r.待分配 ? { 挑不到: true as const } : {}) };
  // E-926：被系统超时转走，算原负责人被收回一次（撤销自动分配只认本人刚分的，撤不了系统转的，不扣回）
  // 主动放弃（lead-giveup）也走这里，但不是系统收回，传 计回收=false 不记
  if (计回收) await 记超时回收(原, projectId, 现在, 延后记); // 同一位客户一起分的几条合计只记一次（T-0844）
  return { ok: true, 接手人Id: r.toUserId, 接手人: r.接手人, ...留下字段(r.留下) };
}

/**
 * 重复咨询遇沉睡客户自动分配（E-706，lib/enterprise/repeat-sleep.ts 调；同号再次录入撞到已进沉睡的客户）：不是给浏览器的 action，带服务端令牌。
 * 写法同 超时转出：系统操作人、自动分给（候选、参与状态、本月分得最少、并列最早进池，名额照算、不看持有上限）、排除 = 现负责人、
 * 线 = 这条线索上存的流转线（不改线，同超时转）、分项目给 全套留痕（转让痕、分配记录、操作日志、待办跟着走）。
 * 另排除 = 除现项目负责人外也不挑的人（客户负责人、录入人，E-706 审查建议 2）。
 * 不发通知（调用方把客户怎么办定好了再发）；不拨三态钟（项目层转让不认）。
 * 挑不到 = 排除现负责人之后没人能接、判不出线 = 项目没定线且原负责人无事业部（都：调用方退回并到现负责人 + 通知）；已被分配 = 被别人先分走了；别的不成（验证中、规则关着、被人先分走）原样回原因，项目不动。
 */
export async function 重复咨询转出(
  令牌: unknown, 谁: SessionUser, projectId: string, 原: string, 附: string, 另排除: readonly string[] = [],
): Promise<{ ok: true; 接手人Id: string; 接手人: string; 留下?: 留下的活 } | { ok: false; error: string; 挑不到?: true; 已被分配?: true; 判不出线?: true }> {
  if (令牌 !== 重复咨询转令牌) return { ok: false, error: "不对外：只给重复咨询自动分配用" };
  if (!(await 规则开着("线索分配"))) return { ok: false, error: "规则「线索分配」关着" };
  const org = await 读组织();
  const 设 = await 读线部门();
  const 存的 = (await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { flowLine: true } })))?.flowLine;
  const 定的线 = 超时转的线(org, 设, 存的, 原);
  // 判不出线（项目没定线、原负责人也没所在事业部）：不分，单独标出，调用方照挑不到人退回原流程
  if (!定的线) return { ok: false, error: 判不出线不转话, 判不出线: true };
  // 不用补位：同超时转，接手那条照记一次算数的分配（名额照算）
  const r = await 自动分给(谁, org, { projectId }, null, "营销", 原, 附, undefined, [...new Set([原, ...另排除])], undefined, true, 定的线);
  if (!r.ok) return { ok: false, error: r.error, ...(r.待分配 ? { 挑不到: true as const } : {}), ...(r.已被分配 ? { 已被分配: true as const } : {}) };
  return { ok: true, 接手人Id: r.toUserId, 接手人: r.接手人, ...留下字段(r.留下) };
}

/**
 * 重复咨询沉睡支（E-850 v1）：客户已被系统收回公海（pool-actions.ts 重复咨询收回公海），把线索阶段那条项目按公海规则自动分出去，客户连名下公海项目整包过去。
 * 不是给浏览器的 action，带服务端令牌。系统操作人；排除 = 原负责人 + 另排除（触发人没有优先权、不给指定分配，但也不单独排除：按公海规则平等参与，E-853）；
 * 原负责人回避 = 公海里自动分配本来就不挑放回的人（历史负责人）。名额：算名额 = 设置 sleep_assign_counted（默认 true，E-855：计进接手人本月已分；显式存 false 才不计）。
 * 不发通知（调用方发）。挑不到人 = 客户留在公海（已收回），原样回原因
 */
export async function 重复咨询收回后分配(
  令牌: unknown, 谁: SessionUser, projectId: string, 原: string, 附: string, 算名额: boolean, 另排除: readonly string[] = [],
): Promise<{ ok: true; 接手人Id: string; 接手人: string } | { ok: false; error: string; 挑不到?: true; 判不出线?: true }> {
  if (令牌 !== 重复咨询转令牌) return { ok: false, error: "不对外：只给重复咨询自动分配用" };
  if (!(await 规则开着("线索分配"))) return { ok: false, error: "规则「线索分配」关着" };
  const org = await 读组织();
  const 设 = await 读线部门();
  const 存的 = (await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { flowLine: true } })))?.flowLine;
  const 定的线 = 超时转的线(org, 设, 存的, 原);
  if (!定的线) return { ok: false, error: 判不出线不转话, 判不出线: true };
  const r = await 自动分给(谁, org, { projectId }, null, "营销", undefined, 附, undefined, [...new Set([原, ...另排除])], undefined, true, 定的线, undefined, { 算名额 });
  if (!r.ok) return { ok: false, error: r.error, ...(r.待分配 ? { 挑不到: true as const } : {}) };
  return { ok: true, 接手人Id: r.toUserId, 接手人: r.接手人 };
}

export type 客户自动分配结果 = { ok: true; toUserId: string; 接手人: string; 为什么: string; 区域未填?: true; 还看得到?: boolean } | { ok: false; error: string };

type 看的客户 = { id: string; name: string; salesOwnerId: string; bizLine: string | null; pool: { customerId: string } | null };
const 看客户字段 = { ...显名列, salesOwnerId: true, bizLine: true, pool: { select: { customerId: true } } } as const;
const 客户看不到话 = "这位客户已经不在了（或者你看不到它），刷新看看";

/**
 * 客户自动分配、批量客户自动分配 共用：一位客户从「能不能自动分」判到分出去、记操作日志。进门、认人、原因已由调用方查过。
 * 不发通知：成了回 通知条，调用方发（批量合成一次，按接手人一人一条）。
 * 挑人走 自动分给：本月已分数每次现读分配记录，批里前面分出去的那几家已经写进去了，下一家自然轮到别人（不另记一份）
 */
async function 自动分一位客户(
  me: SessionUser, org: 组织, c: 看的客户, 原因值: string | null, 方向?: 线,
): Promise<(Exclude<客户自动分配结果, { ok: false }> & { 通知条: 分配条 }) | { ok: false; error: string }> {
  const 能 = await 能自动分配客户(me, org, c);
  if (!能.ok) return 能;
  // 同指定转让（assignSalesOwner）：正在移交的不能再转，名下有验证中的线索不能改派
  if ((await 交接中的客户([c.id])).size) return { ok: false, error: "这位客户正在移交（等审核或接手人确认），不能再转；要换人先撤回，或等驳回、拒收" };
  const 验证中 = await 客户有验证中线索(prisma, [c.id]);
  if (验证中) return { ok: false, error: 验证中 };
  const r = await 自动分给(me, org, { projectId: 能.projectId }, null, "营销", c.salesOwnerId, undefined, undefined, undefined, 方向 ? { 线: 方向, 来源: "手动" } : undefined);
  if (!r.ok) {
    if (r.已被分配) return { ok: false, error: "这位客户刚被别人分走了，刷新看看现在在谁名下" };
    return { ok: false, error: r.挑不到 ? `没有自动分出去：${r.挑不到}。客户还在原负责人名下，没转；可以改用指定分配` : r.error };
  }
  const 归 = 原因值 && 原因填写开着() ? 随日志登原因("转让", [c.id], 原因值, me.id) : null;
  await recordAudit({
    同笔: 归?.同笔,
    user: me, action: "assign", entity: "Customer", entityId: c.id,
    summary: `客户转让（自动分配）：把「${全称或显名(c)}」分给「${r.接手人}」${原因值 ? `（${原因值}）` : ""}`,
    detail: { 自动分配: true, 原负责人: c.salesOwnerId, salesOwnerId: r.toUserId, projectId: 能.projectId, 为什么: r.为什么, ...(原因值 ? { 转让原因: 原因值 } : {}) },
  });
  归?.交();
  return {
    ok: true, toUserId: r.toUserId, 接手人: r.接手人, 为什么: r.为什么, ...(r.区域未填 ? { 区域未填: true as const } : {}),
    通知条: { projectId: 能.projectId, toUserId: r.toUserId, ...通知字段(r) },
  };
}

/**
 * 客户转让框里选「自动分配」（客户 11-17：市场成员给暂不分配的客户分配时可选自动和指定；lib/enterprise/cust-auto-assign.ts 说谁能用、什么算暂不分配）。
 * 拿客户名下那条暂不分配的项目走新线索的自动分配（自动分给：本月分得最少的优先、配额照算，市场成员按客户区域定内贸 / 外贸，P-转-26），
 * 分项目给 里市场转销售那段把客户连名下项目、联系人一起给挑中的销售（P-转-03 例外：算分配、写分配记录，不计转客户次数），清待分配（P-转-21），
 * 只通知接手人、不走接手人确认（P-转-17）。挑不到人：什么都不动、不标待分配，回原因（框里写，可以改用指定分配）。
 * 转让原因（可不选）同指定转让，记进操作日志
 */
export async function 客户自动分配(customerId: string, 原因?: string | null, 方向?: unknown): Promise<客户自动分配结果> {
  const me = await 进门();
  if (!me) return 没开();
  try {
    const org = await 读组织();
    // 先认人再看参数：不是市场成员的直接拒（权限表按这一格记 403）
    if (!按区域分配of(org, me.id)) return { ok: false, error: 不是市场话 };
    if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要分哪一位客户？刷新看看" };
    const 选 = (await 收可不填原因(原因, "转让", true)) ?? (await 选的原因("transfer", 原因));
    if (!选.ok) return 选;
    // 分配方向（11-18）：框里改过才交，只认内贸 / 外贸；没交按默认顺序现算
    const 向 = 认分配方向(方向);
    if (!向.ok) return 向;
    // 按「我」限定着读：看不到的当不在
    const c = await prisma.customer.findFirst({ where: { id: customerId }, select: 看客户字段 });
    if (!c) return { ok: false, error: (await 已经转走话(me, [customerId])) ?? 客户看不到话 };
    const r = await 自动分一位客户(me, org, c, 选.值, 向.线);
    // T-1577：刚从我手里转走的说清楚；批量那条照旧
    if (!r.ok) return r.error === 不能转话 ? { ok: false, error: (await 已经转走话(me, [c.id])) ?? r.error } : r;
    const { 通知条, ...外 } = r;
    await 分配通知(me, [通知条], true);
    revalidatePath("/customers");
    return { ...外, 还看得到: await 还看得到这位(me, c.id) };
  } catch (e) {
    return 不在了(e);
  }
}

export type 批量客户预看 = { ok: true; 可: string[]; 不可: { customerId: string; name: string; error: string }[];
  /** 勾的里有能自动分的（框里摆「指定 / 自动」）：选指定时接手人下拉只列这些人（审核 11-18 追加，同 市场分配指定挡）；兼条线总管理 / 销售管理的不给 = 不筛 */
  可指定?: string[];
  暂停可指定?: string[];
  /**
   * 指定分配也先定方向（P-转-26，11-18）：勾的里有要按方向指定的（市场成员、暂不分配的客户）才给。
   * 候选表 = 每个方向能接的人；默认线 = 这几位默认方向都一样时那条线，不一样 / 判不出 = null（框里要人选）
   */
  定向?: { 候选表: 指定候选表; 暂停候选表?: 指定候选表; 默认线: 线 | null } } | { ok: false; error: string };

/**
 * 客户列表批量转让框：勾的这几位里哪些能选自动分配（和单个客户转让框同一个判定 能自动分配客户：市场成员、暂不分配的客户……）。
 * 可 有人 = 框里摆「指定分配 / 自动分配」；一个都不行 = 不摆，框和原来一样。不可 = 选了自动分配时框里说这几位不会自动分、为什么。
 * 只读不写
 */
export async function 批量客户自动分配预看(customerIds: string[]): Promise<批量客户预看> {
  const me = await 进门();
  if (!me) return 没开();
  try {
    const org = await 读组织();
    if (!按区域分配of(org, me.id)) return { ok: false, error: 不是市场话 };
    const 勾 = 认勾的客户(customerIds);
    if (!勾.ok) return 勾;
    const 们 = await prisma.customer.findMany({ where: { id: { in: 勾.ids } }, select: 看客户字段 });
    const 按id = new Map(们.map((c) => [c.id, c]));
    const 打 = await 名字打码器(); // T-1099
    const 可: string[] = [];
    const 不可: { customerId: string; name: string; error: string }[] = [];
    const 默认线们 = new Set<线 | null>();
    for (const id of 勾.ids) {
      const c = 按id.get(id);
      if (!c) { 不可.push({ customerId: id, name: "（看不到这位）", error: 客户看不到话 }); continue; }
      const 能 = await 能自动分配客户(me, org, c);
      if (能.ok) 可.push(id);
      else 不可.push({ customerId: id, name: 打.名(公海名打码(客户显名(c), !!c.pool), id), error: 能.error });
      const 定向项目 = await 要按方向指定(me, org, c);
      if (定向项目) 默认线们.add((await 客户默认分配方向(org, c.id, me.id, 定向项目)).线);
    }
    const 定向 = 默认线们.size ? { 候选表: await 指定方向候选表(org), 暂停候选表: await 指定方向暂停灰显表(org), 默认线: 默认线们.size === 1 ? [...默认线们][0] : null } : undefined;
    // 可指定：兼条线总管理 / 销售管理的不限（市场分配限指定，同 市场分配指定挡）
    return { ok: true, 可, 不可, ...(可.length && 市场分配限指定(org, me.id) ? { 可指定: await 可指定的人(org), 暂停可指定: await 暂停可指定的人(org) } : {}), ...(定向 ? { 定向 } : {}) };
  } catch (e) {
    return 不在了(e);
  }
}

export type 批量客户自动分配行 = { customerId: string; name: string } & 客户自动分配结果;

/**
 * 客户列表勾了几位、批量转让框选「自动分配」：一位一位按顺序分，每位和单个客户转让框的自动分配一模一样（自动分一位客户）。
 * 批内均衡：每位挑人时现读本月分配记录，前面几位刚分出去的已算进去，不会全给同一个人。
 * 混着勾了不是「暂不分配」的（或不在市场名下、别人的、公海里的……）：照单个的条件判，这几位不动、那行写原因（请用指定分配），不悄悄自动分。
 * 一位分不出去不影响别的；通知按接手人合成一条（分配通知）。转让原因一批一个，每位记一行操作日志
 */
export async function 批量客户自动分配(customerIds: string[], 原因?: string | null): Promise<{ ok: true; 结果: 批量客户自动分配行[] } | { ok: false; error: string }> {
  // E-496：一次人手操作 = 一轮，几位客户上同一位同事的待分配项目随客户走，同事飞书 1 条
  return 在一轮里(() => 批量客户自动分配内(customerIds, 原因));
}
async function 批量客户自动分配内(customerIds: string[], 原因?: string | null): Promise<{ ok: true; 结果: 批量客户自动分配行[] } | { ok: false; error: string }> {
  const me = await 进门();
  if (!me) return 没开();
  try {
    const org = await 读组织();
    // 先认人再看参数（同 客户自动分配）
    if (!按区域分配of(org, me.id)) return { ok: false, error: 不是市场话 };
    const 勾 = 认勾的客户(customerIds);
    if (!勾.ok) return 勾;
    if (勾.ids.length > 1 && !(await 批量转让写时能用(prisma))) return { ok: false, error: 没开通批量转让话 }; // T-0813
    const 选 = (await 收可不填原因(原因, "转让", true)) ?? (await 选的原因("transfer", 原因));
    if (!选.ok) return 选;
    // 结果表里叫这位（11-19 客户名称选填：没全称按简称 → 客户编号叫）
    const 打 = await 名字打码器(); // T-1099
    const 名 = new Map((await prisma.customer.findMany({ where: { id: { in: 勾.ids } }, select: { ...显名列, pool: { select: { customerId: true } } } })).map((c) => [c.id, 打.名(公海名打码(客户显名(c), !!c.pool), c.id)]));
    const 结果: 批量客户自动分配行[] = [];
    const 通知条: 分配条[] = [];
    for (const id of 勾.ids) {
      let r: Awaited<ReturnType<typeof 自动分一位客户>>;
      try {
        // 每位现读：前面那位分出去时可能把这位一起带走了（同一位销售名下同事的项目随客户走），按现在的样子判
        const c = 名.has(id) ? await prisma.customer.findFirst({ where: { id }, select: 看客户字段 }) : null;
        r = c ? await 自动分一位客户(me, org, c, 选.值) : { ok: false, error: 客户看不到话 };
      } catch (e) {
        r = 不在了(e);
      }
      if (r.ok) {
        const { 通知条: 条, ...外 } = r;
        通知条.push(条);
        结果.push({ customerId: id, name: 名.get(id) ?? "（看不到这位）", ...外 });
      } else {
        结果.push({ customerId: id, name: 名.get(id) ?? "（看不到这位）", ok: false, error: r.error });
      }
    }
    await 分配通知(me, 通知条, true);
    if (通知条.length) revalidatePath("/customers");
    return { ok: true, 结果 };
  } catch (e) {
    return 不在了(e);
  }
}

export type 批量自动分配结果 = { leadId: string; name: string } & 自动分配结果;
const 批量最多 = 200;

/**
 * 这一批前面已经把这条的客户分给了销售（X-18），这条跟着过去了：现在真在他名下、还在线索阶段就不用再分。
 * 不再挑人、不占额度（不计数的分配记录在带走那笔事务里写好了，同批勾选记成分配）。重读一次，判断落空（又被改走了、已经结束）回 null，按普通的一条分
 */
async function 本批已随客户走(id: string, 本批: ReadonlyMap<string, { toUserId: string; 接手人: string }>): Promise<自动分配结果 | null> {
  if (!本批.size) return null;
  const p = await 看全部(() => prisma.project.findUnique({ where: { id }, select: { customerId: true, ownerId: true, pooledAt: true, awaitAssignAt: true, phase: true, result: true } }));
  const 谁 = p ? 本批.get(p.customerId) : undefined;
  if (!p || !谁 || p.ownerId !== 谁.toUserId || p.pooledAt || p.awaitAssignAt || p.phase !== "线索" || p.result) return null;
  return { ok: true, toUserId: 谁.toUserId, 接手人: 谁.接手人, 已分: await 本月已分(谁.toUserId, 月份()), 配额: null, ...不显配额标(), 为什么: "同一位客户的线索，随客户一起给他，不再单算一条", 随客户: true };
}

/**
 * 勾了几条一起自动分配（D-38）：一条一条按顺序分，前一条分完再挑下一条的人；每条成没成都列出来。一次最多 200 条。
 * 市场客户按客户算一份（11-09，只在 X-18 下）：一位客户下几条线索，第一条分给谁，客户和其余几条就都归谁，后面几条结果行写「已随客户给 A」。
 * 客户负责人已是销售的不算转客户，还是一条条分（和点几次单条一样）。
 * 原负责人们 = 每行勾选时界面上看到的负责人（乐观锁，X-89 / QA #4）：哪行被别人先分走了只那行回「已被分配」；没交的行按刚读到的比
 */
export async function 批量自动分配(
  leadIds: string[], opts: { 项目?: boolean; 原负责人们?: Record<string, string | null>; 原待分配们?: Record<string, boolean> } = {},
): Promise<{ ok: true; 结果: 批量自动分配结果[] } | { ok: false; error: string }> {
  // E-496：一次人手操作 = 一轮
  return 在一轮里(() => 批量自动分配内(leadIds, opts));
}
async function 批量自动分配内(
  leadIds: string[], opts: { 项目?: boolean; 原负责人们?: Record<string, string | null>; 原待分配们?: Record<string, boolean> } = {},
): Promise<{ ok: true; 结果: 批量自动分配结果[] } | { ok: false; error: string }> {
  const me = await 进门();
  if (!me) return 没开();
  const ids = [...new Set(Array.isArray(leadIds) ? leadIds.filter((x) => typeof x === "string") : [])];
  if (!ids.length) return { ok: false, error: "先勾选要分的线索" };
  if (ids.length > 批量最多) return { ok: false, error: `一次最多自动分配 ${批量最多} 条，分几次点` };
  try {
    const org = await 读组织();
    if (!能分配(org, me)) return { ok: false, error: 能分配的话 };
    const 方式挡 = await 挡分配方式(me, 1);
    if (方式挡) return { ok: false, error: 方式挡 };
    const 项目 = opts?.项目 === true;
    const 待们: Record<string, boolean> = opts?.原待分配们 && typeof opts.原待分配们 === "object" ? opts.原待分配们 : {};
    const 原们 = opts?.原负责人们 && typeof opts.原负责人们 === "object" && !Array.isArray(opts.原负责人们) ? opts.原负责人们 : {};
    const 原of = (id: string) => (Object.prototype.hasOwnProperty.call(原们, id) ? 认原负责人(原们[id]) : undefined);
    const 名 = new Map((项目
      ? await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : await prisma.lead.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((l) => [l.id, l.name]));
    const 同批 = 项目 ? await 同客户多条的(prisma, ids) : new Set<string>(), 结果: 批量自动分配结果[] = []; // 同批：T-0837 / T-0844
    const 通知条: 分配条[] = [];
    // 本批已转给销售的客户：客户 id → 接手人。分配人看不到的那条（名 里没有）不走这里，照原样报
    const 本批随客户 = new Map<string, { toUserId: string; 接手人: string }>();
    const 标了的: { id: string; 名: string; 为什么: string }[] = [];
    for (const id of ids) {
      let r: 内部自动结果;
      try { // 先判本批已随客户走（同一位客户的第二条是被第一条带走的，不拿虚线再拦）、再判虚线上级只读、再判待分配已被分走
        r = (项目 && 名.has(id) ? await 本批已随客户走(id, 本批随客户) : null)
          // 虚线上级只读（E-1226 二）：逐行同样判，拦的这行不分，原因写进行里（界面按原因汇总几行，见 AssignLead 的 没分原因汇总）；查库出错按这一行失败处理，不放行
          ?? (项目 && 名.has(id) ? await 虚线只读挡(me, org, id).then((话) => (话 ? { ok: false as const, error: 话 } : null)) : null)
          ?? (项目 && 名.has(id) && Object.prototype.hasOwnProperty.call(待们, id) ? await 待分配已被分走({ projectId: id }, 待们[id] === true, { me, org }) : null)
          ?? (项目
            ? await 挑不到就标(id, await 自动分给(me, org, { projectId: id, 同批 }, null, "营销", 原of(id)))
            : await 自动分给(me, org, { leadId: id }, null, "营销", 原of(id)));
      } catch (e) {
        r = 不在了(e);
      }
      if (r.ok) {
        通知条.push({ toUserId: r.toUserId, [项目 ? "projectId" : "leadId"]: id, ...通知字段(r) });
        if (r.留下) 本批随客户.set(r.留下.customerId, { toUserId: r.toUserId, 接手人: r.接手人 });
      }
      if (!r.ok && r.要标) 标了的.push({ id, ...r.要标 });
      结果.push({ leadId: id, name: 名.get(id) ?? "（看不到这条）", ...对外(r) });
    }
    await 分配通知(me, 通知条, true);
    // 这一次点击合成一条提醒，不按条刷屏：这次标成待分配的发待分配（X-85）；其余因都已满额没分出去的发满额
    // 提醒没发出去不能连累已经分好的结果
    if (标了的.length) {
      const 为什么们 = [...new Set(标了的.map((x) => x.为什么))];
      await 发待分配提醒(org, 标了的.map((x) => ({ id: x.id, 名: x.名 })), me.name, 为什么们.join("；")).catch((e) => console.error("[待分配提醒] 没发出去", e));
    }
    const 标了ids = new Set(标了的.map((x) => x.id));
    await 发满额提醒(org, 结果.filter((x) => !x.ok && x.都满额 && !标了ids.has(x.leadId)).map((x) => x.name), me.name).catch((e) => console.error("[满额提醒] 没发出去", e));
    return { ok: true, 结果 };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 设某人参与自动分配：允许（正常）/ 暂停 / 禁止（10-26 三态；11-01 16:1x 拍板：只有总管理员能改，销售管理只能手动指派；直属上级只能看）。
 * 客户 11-21 选 A：市场管理也能在「允许 / 暂停」之间拨，「禁止」仍只给系统管理员（设禁止、把禁止改回来都拦，lead-assign 参与改动挡）；
 * 原状态在事务里读，按原 → 新判，两个人同时改也不会让市场管理盖掉刚设的禁止。每次改都留操作记录：谁、何时、对谁、原 → 新。
 * 暂停、禁止都不进轮转，手动分配不受影响；每月计数照旧按 EntLeadAssign.month 自动清零。
 * 老的 true / false 照收：true = 允许，false = 禁止
 */
export async function 设自动分配参与(userId: string, 状态: 参与状态 | boolean): Promise<结果> {
  const me = await 进门();
  if (!me) return 没开();
  const 新状态: 参与状态 | null = 状态 === true ? "允许" : 状态 === false ? "禁止" : 是参与状态(状态) ? 状态 : null;
  if (!新状态) return { ok: false, error: "参与只能是允许、暂停或禁止" };
  try {
    const org = await 读组织();
    // 先认人再认对象：不能改的人拿到的是「只有…能改」（原状态这时还不知道，按「允许 → 新」先挡一道；市场管理设禁止在这就拦）
    const 先挡 = 参与改动挡(org, me, "允许", 新状态);
    if (先挡) return { ok: false, error: 先挡 };
    // E-1128：市场管理只能动自己这条业务线的人（越权调接口也拒）；系统管理员不受限。线的检查在前，越权者借报错分不出别线人员是否停用
    if (!管这条线的人(org, me, userId)) return { ok: false, error: "只能管自己业务线的销售参与状态，别的线请系统管理员改" };
    if (岗位问题(org, userId, null)) return { ok: false, error: "这个人不在组织里、已经停用，或者不是销售 / 销售管理" };
    // 读-改-写放进一个事务：两个人同时改不同人的状态，后写的不会把先写的盖掉
    const 变了 = await 查完再写(async (tx) => {
      const 行 = await tx.setting.findUnique({ where: { key: 自动分配不参与key } });
      let 原值: unknown = null;
      try { 原值 = 行 ? JSON.parse(行.value) : null; } catch { /* 被手改坏：当人人允许 */ }
      const 现在 = 认参与状态(原值);
      // 按事务里读到的原状态再判一次（市场管理不能动已经禁止的人）
      const 挡 = 参与改动挡(org, me, 参与状态of(现在, userId), 新状态);
      if (挡) return { 挡 };
      const { [userId]: _, ...别人 } = 现在;
      const 新 = 新状态 === "允许" ? 别人 : { ...别人, [userId]: 新状态 };
      // 存着的跟要写的一样就不动；老格式（数组）下一次改就换成新格式，但人的状态没变不留痕
      const value = JSON.stringify(新);
      if (行 ? 行.value === value : 新状态 === "允许") return false;
      await tx.setting.upsert({ where: { key: 自动分配不参与key }, update: { value }, create: { key: 自动分配不参与key, value } }); await (await import("@/lib/enterprise/stop-clock-settings")).手拨后追加版本(tx, userId, 新状态); // 247：管理员暂停那段也要停表，同一事务追加版本
      // 从暂停 / 禁止回到正常：记下这一刻（11-18 第 3 题 B），排序按那一刻同池最少的本月已分起算（lead-assign 起算补）
      if (新状态 === "允许" && 参与状态of(现在, userId) !== "允许") {
        const 起行 = await tx.setting.findUnique({ where: { key: 起算时刻key } });
        let 起: Record<string, unknown> = {};
        try { const v: unknown = 起行 ? JSON.parse(起行.value) : {}; if (v && typeof v === "object" && !Array.isArray(v)) 起 = v as Record<string, unknown>; } catch { /* 坏了当空 */ }
        const 起值 = JSON.stringify({ ...起, [userId]: new Date().toISOString() });
        await tx.setting.upsert({ where: { key: 起算时刻key }, update: { value: 起值 }, create: { key: 起算时刻key, value: 起值 } });
        await 清照记日常(tx, userId); // 起算补已经补到同池最少，停接时照记的不重复加
      }
      const 原: 参与状态 = 参与状态of(现在, userId);
      return 原 !== 新状态 ? { 留痕: 原 } : "只换格式";
    });
    if (!变了) return { ok: true };
    if (typeof 变了 === "object" && 变了.挡) return { ok: false, error: 变了.挡 };
    invalidateSettingsCache();
    if (typeof 变了 === "object" && 变了.留痕) {
      const 人 = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
      // 谁（user）、何时（at）、对谁（entityId + 名字）、原 → 新（summary 末尾、detail）
      await recordAudit({
        user: me, action: "update", entity: "EntLeadAssign", entityId: userId,
        summary: `${状态说法[新状态](人?.name ?? userId)}，原为${变了.留痕}`,
        detail: { 对象: 人?.name ?? userId, 原: 变了.留痕, 参与: 新状态 },
      });
      // 池里的人变了，排位跟着变：照分配以后那样推一次「快轮到」（11-18 审核：凡改变排位的都走同一套提醒）
      await 分配后估算推送();
    }
    revalidatePath("/leads");
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/** 「不设配额（人人参与、不限额）」现在开着没：规则关着返回 null（设置页那一块不出现） */
export async function 读不设配额(): Promise<boolean | null> {
  if (!(await 规则开着("线索分配"))) return null;
  await requireUser();
  return 每人限额能用() ? 不设配额开着() : null; // 没开通限额（T-0813）：这个选项也不摆
}

/**
 * 拨规则「线索分配和配额」里的选项「不设配额（人人参与、不限额）」（10-30）。和拨规则开关同一道门：总管理（只认业务角色）。
 * 开了以后自动分配在参与的人里挑本月已分最少的，手动分不查满额；设过的配额留着不删，关掉就照旧生效
 */
export async function 设不设配额(on: boolean): Promise<结果> {
  const me = await 进门();
  if (!me) return 没开();
  try {
    const org = await 读组织();
    // 和拨规则开关同一道门（org-actions 能改的人）：只有总管理，勾了「不管设置」的不算（11-01）
    if (!能改后台设置(me, org)) return { ok: false, error: "只有总管理能改这个选项" };
    // 先认人再验参数：业务员拿到的是「只有…能改」，不是参数错
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    if (!每人限额能用()) return { ok: false, error: 没开通限额话 };
    if ((await 不设配额开着()) === on) return { ok: true };
    await setSetting(不设配额key, on);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 不设配额key,
      summary: on ? `规则「${规则.线索分配.名}」改成不设配额：人人参与自动分配、不限额` : `规则「${规则.线索分配.名}」改回按配额分配`,
    });
    revalidatePath("/leads");
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 设置 → 各卡里的「扫库检测」开关（E-383 ④）。和设不设配额同一道门：只有总管理（能改后台设置），勾了「不管设置」的不算。
 * 写 Setting + 操作日志（摘要「打开扫库检测 / 关掉扫库检测」打头，总览那一行的「上次：谁 · 几点」读它）
 */
export async function 设扫库检测(on: boolean): Promise<结果> {
  // 不看「线索分配」规则开没开：扫库检测是独立开关
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改这个开关" };
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    if ((await 扫库检测开着()) === on) return { ok: true };
    await setSetting(扫库检测开关key, on);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 扫库检测开关key,
      summary: on ? "打开扫库检测" : "关掉扫库检测",
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 设置 → 各卡里的「重复咨询遇沉睡客户自动分配」开关（E-706）。同 设扫库检测 一道门：只有系统管理员（能改后台设置）。
 * 默认关；写 Setting + 操作日志（摘要「打开 / 关掉」打头）
 */
export async function 设重复咨询沉睡自动分配(on: boolean): Promise<结果> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改这个开关" };
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    if ((await 重复咨询沉睡开着()) === on) return { ok: true };
    await setSetting(重复咨询沉睡开关key, on);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 重复咨询沉睡开关key,
      summary: on ? "打开重复咨询遇沉睡客户自动分配" : "关掉重复咨询遇沉睡客户自动分配",
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 设置 → 各卡里的「待认领提醒」开关（E-885）。同 设重复咨询沉睡自动分配 一道门：只有系统管理员。
 * 默认关；打开时记下打开时刻（Setting，运行时取此刻）；写 Setting + 操作日志（摘要「打开 / 关掉」打头）
 */
export async function 设待认领提醒(on: boolean): Promise<结果> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改这个开关" };
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    if ((await 待认领提醒开着()) === on) return { ok: true };
    await 写待认领提醒开关(on);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 待认领提醒开关key,
      summary: on ? "打开待认领提醒" : "关掉待认领提醒",
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 设置 →「开关总览」里的「市场建线索按去向记合格 / 不合格（MQL）」开关（E-951）。同 设待认领提醒 一道门：只有系统管理员。
 * 默认关；打开时记下打开时刻（Setting enterprise.market_judge.since）；写 Setting + 操作日志（摘要「打开 / 关掉」打头）
 */
export async function 设市场判定(on: boolean): Promise<结果> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改这个开关" };
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    if ((await 市场判定开着()) === on) return { ok: true };
    await 写市场判定开关(on, new Date());
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 市场判定开关key,
      summary: on ? "打开市场建线索按去向记合格 / 不合格（MQL）" : "关掉市场建线索按去向记合格 / 不合格（MQL）",
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/** 设置 →「开关总览」里的「公海按业务线」开关（P-公海-21）。同 设重复咨询沉睡自动分配：只有系统管理员；默认关；写 Setting + 操作日志 */
export async function 设公海按业务线(on: boolean): Promise<结果> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改这个开关" };
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    if ((await 公海按线开着()) === on) return { ok: true };
    await setSetting(公海按线开关key, on);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 公海按线开关key,
      summary: on ? "打开公海按业务线" : "关掉公海按业务线",
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

export type 线部门设置 = { 设的: 线部门; 还没勾: 线[]; 能改: boolean };

/**
 * 「各条线参与自动分配的部门」现在怎么设的（设置 → 组织架构）：还没勾 = 那条线一个还在的部门都没勾（退回按成员内贸 / 外贸标记）。
 * 规则没开、不是企业版 = null（那一块不出现）
 */
export async function 读线部门设置(): Promise<线部门设置 | null> {
  if (!有规矩("线索分配")) return null;
  const me = await 进门();
  if (!me) return null;
  const org = await 读组织();
  const 设 = await 读线部门();
  return { 设的: 设, 还没勾: 两条线.filter((l) => !线勾了部门(org, 设, l)), 能改: 能改后台设置(me, org) };
}

/**
 * 设「各条线参与自动分配的部门」（A4 / A5）：每条线一组部门（连下级部门）。只有总管理员能改（看业务角色，不看账号权限）。
 * 不存在的部门编号不收；某条线清空 = 那条线退回按成员的内贸 / 外贸标记
 */
export async function 设线部门(v: unknown): Promise<结果> {
  if (!有规矩("线索分配")) return { ok: false, error: "只有企业版有这个设置" };
  const me = await 进门();
  if (!me) return 没开();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有总管理员能改各条线参与自动分配的部门" };
    const 交来 = 规整线部门(v);
    const 不在 = 两条线.flatMap((l) => 交来[l]).filter((id) => !org.部门.has(id));
    if (不在.length) return { ok: false, error: "有部门已经不在了，刷新再选" };
    const 原 = await 读线部门();
    if (两条线.every((l) => [...原[l]].sort().join() === [...交来[l]].sort().join())) return { ok: true };
    await setSetting(线部门key, 交来);
    const 名 = (ids: string[]) => (ids.length ? ids.map((id) => org.部门.get(id)?.name ?? id).join("、") : "没勾（按成员内贸 / 外贸标记）");
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 线部门key,
      summary: `各条线参与自动分配的部门：内贸 ${名(交来.内贸)}；外贸 ${名(交来.外贸)}`,
      detail: { 原: 原, 新: 交来 },
    });
    revalidatePath("/leads");
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/** 设每月配额；quota = null 是清空配额（手动分不限，自动分配不再挑他） */
export async function 设配额(userId: string, quota: number | null): Promise<结果> {
  const me = await 进门();
  if (!me) return 没开();
  if (quota !== null && (!Number.isInteger(quota) || quota < 0 || quota > 10000)) return { ok: false, error: "配额填 0 到 10000 的整数；不设就清空" };
  try {
    const org = await 读组织();
    if (!org.成员.has(userId)) return { ok: false, error: "这个人不在组织里，或者已经停用" };
    const 改权限 = await 读改权限();
    if (!能设配额(org, me, userId, 改权限)) return { ok: false, error: `线索配额${谁能改的话(改权限, "线索配额")}` };
    // E-1128：按类放行 / 总管理员（非系统管理员）也只能给本线的人设；直属 / 虚线上级照旧不看线，系统管理员不变
    if (!能设配额同线(org, me, userId, 改权限)) return { ok: false, error: "只能管自己业务线的销售配额，别的线请系统管理员改" };
    if (!每人限额能用()) return { ok: false, error: 没开通限额话 }; // 清空也不收：存着的数留给重新打开时用
    if (quota === null) await prisma.entLeadQuota.deleteMany({ where: { userId } });
    else await prisma.entLeadQuota.upsert({ where: { userId }, update: { quota, setById: me.id }, create: { userId, quota, setById: me.id } });
    const 人 = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    await recordAudit({
      user: me, action: "update", entity: "EntLeadQuota", entityId: userId,
      summary: quota === null ? `取消 ${人?.name ?? userId} 的线索配额` : `把 ${人?.name ?? userId} 的线索配额设成每月 ${quota} 条`,
    });
    revalidatePath("/leads");
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/** 我分出去的线索和转化情况；规则没开返回 null */
export async function 我分出去的线索(): Promise<分出去的线索[] | null> {
  const me = await 进门();
  if (!me) return null;
  return 名字打过码(await 我分出去的(me.id));
}

export type 分配情况 = {
  userId: string;
  name: string;
  line: string | null; /** 部门带上级路径（定稿 3c 名单列）；没部门不带 */ 部门路径?: string;
  已分: number; /** 其中夜间、休息日接的 */ 夜间: number;
  /** 生效配额 = 设的每月配额 + 本月加额；没设 = null。规则里选了「不设配额」也是 null（不限） */
  配额: number | null;
  /** 设的每月配额（改配额的输入框改的是它） */
  设的配额: number | null;
  /** 本月因线索最终判无效加的额，月初清零；没设配额的人不加 */
  加额: number;
  /** 判无效待补几条（invalid-makeup.ts，不分月、用掉为止）：下一条自动分配优先补发给他；0 = 没有，界面不显示 */
  待补: number;
  /** 本月判无效补发了几条（不算进 已分、不影响轮转）：界面写「本月已分 N（另补 M）」；0 = 不显示 */
  另补: number;
  /** 当前持有：他名下待跟进、跟进中的线索（企业版只用项目：线索阶段、没结局、不在公海的项目），月初不清 */
  持有: number;
  /** 待认领（pending-claim.ts）：他名下 11-17 补建批次、导入时创建人不是负责人、负责人不带销售角色的导入线索、建档后一直没再跟进的（卡着）这几类里没人接手的线索，不算在 持有 里，单列让人看得见；0 = 界面不显示 */
  待认领: number;
  /** 允许才进自动分配轮转；暂停、禁止都不进 */
  参与: boolean; /** 设了「只看某人」，不当负责人：不参与（T-0819） */ 只看某人?: true;
  参与状态: 参与状态;
  能设配额: boolean;
  /** 没开通每人每月限额（T-0813）：配额那一列不显示，设的配额 / 加额也不带出来 */
  不显配额?: true;
  /** 我能改这一行的参与状态（参与可选 不空） */
  能改参与: boolean;
  /** 这一行我能选哪几态：系统管理员三态；市场管理只有允许 / 暂停，对方已经禁止的 = 空（客户 11-21 选 A） */
  参与可选: 参与状态[];
  /**
   * 自动分配「前面约几条轮到他」（11-18，assign-eta.ts）：我能看他的（本人；分配线索的人、总管理看全部；销售管理看本组）、
   * 他又是参加自动分配的销售才有；别的 = null（界面写「—」）
   */
  轮到: 轮到 | null;
  /**
   * E-926 回收次数已满的暂停（和 P-转-44 手拨的 参与状态 分开放：手拨表里没有它，不能走「恢复」改手拨）。
   * 本月次数 = 本月被收回几次（上月满了一直停着时可能是 0）；能确认恢复 = 我是他的直属上级，或他没有直属上级时我是系统管理员；null = 没暂停
   */
  回收暂停: { 本月次数: 回收次数; 能确认恢复: boolean; 由: "直属上级" | "系统管理员" } | null;
}[];

/**
 * 本月每个能接线索的人分了几条、配额多少、手上还有几条、参与没参与自动分配、前面约几条轮到他（设置 → 组织架构 →「线索分配」那一屏用）。
 * 分配的人、能改参与的人看全部；上级只看自己能设配额的那几位；都不是 = 空。规则没开返回 null
 */
export async function 本月分配情况(): Promise<分配情况 | null> {
  // 服务端写死按线收敛（不收前端参数）：设置页专用；分配弹窗走 分配候选人
  const 按线收敛 = true;
  const me = await 进门();
  if (!me) return null;
  const org = await 读组织();
  const 全看 = 能分配(org, me) || 能改参与(org, me);
  const 改权限 = await 读改权限();
  const 回收停 = await 回收暂停们();
  // 直属上级必须看得到自己被暂停的下属那一行（只给确认恢复，配额照旧只看 能设配额）
  // E-1128：按线收敛时「全看」只到自己这条业务线（系统管理员全部）；上级看下属、直属上级确认恢复不受线限
  // 不收前端参数：任何登录者自调都只到本线（分配弹窗的候选人另走 分配候选人，只给选人要用的几列）
  const 同线 = (id: string) => !按线收敛 || 管这条线的人(org, me, id);
  const 限额开 = 每人限额能用();
  const 设得了 = (id: string) => 限额开 && (按线收敛 ? 能设配额同线(org, me, id, 改权限) : 能设配额(org, me, id, 改权限));
  const 人们 = [...org.成员.values()].filter((m) => 岗位问题(org, m.userId, null) === null && ((全看 && 同线(m.userId)) || 设得了(m.userId) || (回收停.has(m.userId) && 能解除回收暂停(org, me.id, m.userId))));
  const ids = 人们.map((m) => m.userId);
  const 月 = 月份();
  const [计数, 配额, 加额, 持有, 待认领们, 名字, 状态表, 不限额, 估, 待补, 另补, 夜们] = await Promise.all([
    prisma.entLeadAssign.groupBy({ by: ["toUserId"], where: { month: 月, counted: true, toUserId: { in: ids } }, _count: { _all: true } }),
    prisma.entLeadQuota.findMany({ where: { userId: { in: ids } } }),
    本月加额们(ids, 月),
    // 持有数不受「按组织架构看客户」限定：上级看下属手上几条，本来就该看得到这个数。不限定的连接不过软删扩展，回收站里的（P9）自己排掉
    (await 企业版只用项目())
      ? defaultClient.project.groupBy({ by: ["ownerId"], where: { ownerId: { in: ids }, phase: "线索", result: null, pooledAt: null, awaitAssignAt: null, deletedAt: null, customer: { deletedAt: null }, NOT: 待认领条件() }, _count: { _all: true } })
      : defaultClient.lead.groupBy({ by: ["ownerId"], where: { ownerId: { in: ids }, status: { in: ["待跟进", "跟进中"] } }, _count: { _all: true } }),
    // 待认领：同上的范围（线索阶段）、只数待认领的，单列
    (await 企业版只用项目())
      ? defaultClient.project.groupBy({ by: ["ownerId"], where: { ownerId: { in: ids }, phase: "线索", result: null, pooledAt: null, awaitAssignAt: null, deletedAt: null, customer: { deletedAt: null }, AND: [待认领条件()] }, _count: { _all: true } })
      : Promise.resolve([] as { ownerId: string | null; _count: { _all: number } }[]),
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, createdAt: true } }),
    手拨参与状态表(),
    不设配额开着(),
    估算轮到(org),
    待补数们(ids),
    本月另补们(ids, 月初of(月)), 本月夜间条数们(ids, 月),
  ]);
  const 数 = new Map(计数.map((c) => [c.toUserId, c._count._all]));
  const 额 = new Map(配额.map((q) => [q.userId, q.quota]));
  const 持 = new Map(持有.map((c) => [c.ownerId, c._count._all]));
  const 待 = new Map(待认领们.map((c) => [c.ownerId, c._count._all]));
  // 和自动分配挑人的先后一样排：进池早的在前
  const 人 = new Map(名字.map((u) => [u.id, u]));
  return 人们
    .filter((m) => 人.has(m.userId))
    .sort((a, b) => 人.get(a.userId)!.createdAt.getTime() - 人.get(b.userId)!.createdAt.getTime())
    .map((m) => ({
      userId: m.userId, name: 人.get(m.userId)!.name, line: m.line, ...(m.deptId ? { 部门路径: 部门路径([...org.部门.values()], m.deptId) } : {}),
      已分: 数.get(m.userId) ?? 0, 夜间: 夜们.get(m.userId) ?? 0,
      配额: 不限额 ? null : 生效配额(额.get(m.userId) ?? null, 加额.get(m.userId) ?? 0),
      设的配额: 限额开 ? 额.get(m.userId) ?? null : null, ...不显配额标(),
      加额: 限额开 && 额.has(m.userId) ? (加额.get(m.userId) ?? 0) : 0,
      待补: 待补.get(m.userId) ?? 0,
      另补: 另补.get(m.userId) ?? 0,
      持有: 持.get(m.userId) ?? 0,
      待认领: 待.get(m.userId) ?? 0,
      // 参与（自动分配判定）按合并值；参与状态 / 参与可选只认手拨表，回收暂停另给字段
      参与: 参与状态of(状态表, m.userId) === "允许" && !回收停.has(m.userId) && !只看的人(org, m.userId), ...(只看的人(org, m.userId) ? { 只看某人: true as const } : {}), 参与状态: 参与状态of(状态表, m.userId), 能设配额: 设得了(m.userId),
      ...((可选) => ({ 能改参与: 可选.length > 0, 参与可选: 可选 }))(同线(m.userId) ? 参与可选(org, me, 参与状态of(状态表, m.userId)) : []),
      轮到: 能看轮到(org, me, m.userId) ? (估.get(m.userId) ?? null) : null,
      回收暂停: 回收停.has(m.userId)
        ? { 本月次数: 回收停.get(m.userId)!, 能确认恢复: 能解除回收暂停(org, me.id, m.userId), 由: 确认恢复人of(org, m.userId) ? "直属上级" : "系统管理员" }
        : null,
    }));
}

/** 分配弹窗里一行候选人：只给选人要用的（名字、线、本月已分 / 配额说法的几列），不带设配额 / 参与可选 / 持有 / 轮到 */
export type 分配候选人行 = Pick<分配情况[number], "userId" | "name" | "line" | "已分" | "配额" | "加额" | "待补" | "另补" | "不显配额"> & { /** 被管理员暂停接收：框里置灰写原因（T-0384；服务端分配时另拦） */ 暂停话?: string };

/**
 * 分配弹窗的候选人（只读、只返回候选人字段，服务端按调用者权限定范围，不收前端参数）：
 * 能分配 / 能管参与的人（总管理、市场管理、销售管理）= 能接线索的全部（分配本来可跨线：市场按内外贸方向分、P-转-08，具体能选谁由项目分配线 / 服务端分配校验再收）；
 * 其余人只看自己能设配额且同线的那几位。规则没开 null
 */
export async function 分配候选人(): Promise<分配候选人行[] | null> {
  const me = await 进门();
  if (!me) return null;
  const org = await 读组织();
  const 全看 = 能分配(org, me) || 能改参与(org, me);
  const 改权限 = await 读改权限();
  const 人们 = [...org.成员.values()].filter((m) => 接手问题(org, m.userId, null) === null && (全看 || 能设配额同线(org, me, m.userId, 改权限)));
  const ids = 人们.map((m) => m.userId);
  const 月 = 月份();
  const [计数, 配额, 加额, 不限额, 待补, 另补, 名字] = await Promise.all([
    分段查(ids, (段) => prisma.entLeadAssign.groupBy({ by: ["toUserId"], where: { month: 月, counted: true, toUserId: { in: 段 } }, _count: { _all: true } })),
    分段查(ids, (段) => prisma.entLeadQuota.findMany({ where: { userId: { in: 段 } } })),
    本月加额们(ids, 月),
    不设配额开着(),
    待补数们(ids),
    本月另补们(ids, 月初of(月)),
    分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, createdAt: true } })),
  ]);
  const 数 = new Map(计数.map((c) => [c.toUserId, c._count._all]));
  const 额 = new Map(配额.map((q) => [q.userId, q.quota]));
  const 人 = new Map(名字.map((u) => [u.id, u]));
  const { 暂停置灰话们 } = await import("@/lib/enterprise/leave-manual-assign");
  const 停话 = await 暂停置灰话们();
  return 人们
    .filter((m) => 人.has(m.userId))
    .sort((a, b) => 人.get(a.userId)!.createdAt.getTime() - 人.get(b.userId)!.createdAt.getTime())
    .map((m) => ({
      userId: m.userId, name: 人.get(m.userId)!.name, line: m.line,
      已分: 数.get(m.userId) ?? 0,
      配额: 不限额 ? null : 生效配额(额.get(m.userId) ?? null, 加额.get(m.userId) ?? 0),
      加额: 每人限额能用() && 额.has(m.userId) ? (加额.get(m.userId) ?? 0) : 0, ...不显配额标(),
      待补: 待补.get(m.userId) ?? 0,
      另补: 另补.get(m.userId) ?? 0,
      ...(停话[m.userId] ? { 暂停话: 停话[m.userId] } : {}),
    }));
}

/**
 * 回收次数上限设置块的数据（设置 → 组织架构 / 线索分配栏）：系统管理员可改，其他人只读。
 * 只认登录，不看规则「线索分配和配额」：暂停在规则关着时照样生效，设置块不能跟着消失
 */
export type 回收上限块 = { 超时: number | null; 沉睡: number | null; 能自领公海: boolean; 能改: boolean };
export async function 读回收上限块(): Promise<回收上限块> {
  const me = await requireUser();
  const 设 = await 读回收上限();
  return { 超时: 设.超时, 沉睡: 设.沉睡, 能自领公海: 设.能自领公海, 能改: 是系统管理员(me, await 读组织()) };
}

export type 回收暂停成员 = { userId: string; name: string; 本月次数: 回收次数; 能确认恢复: boolean; 由: "直属上级" | "系统管理员" };
/**
 * 「回收次数上限」块 + 被暂停成员（我能确认恢复的人；系统管理员兜底时看全部被暂停的，不能确认的灰着写等谁）。
 * 只走登录，不依赖「线索分配」规则、也不依赖 本月分配情况：规则关着时暂停照样生效，确认恢复的入口不能跟着关（E-926 二审）
 */
export async function 读回收暂停区(): Promise<{ 设置: 回收上限块; 暂停们: 回收暂停成员[] }> {
  const me = await requireUser();
  const org = await 读组织();
  const 设置 = await 读回收上限块();
  const 停 = await 回收暂停们();
  if (!停.size) return { 设置, 暂停们: [] };
  const 看全部 = 是系统管理员(me, org);
  const 名们 = new Map((await 分段查([...停.keys()], (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 暂停们 = [...停].flatMap(([userId, 本月次数]) => {
    const name = 名们.get(userId);
    if (name === undefined) return []; // 已停用的人不列
    const 能确认恢复 = 能解除回收暂停(org, me.id, userId);
    if (!能确认恢复 && !看全部) return [];
    return [{ userId, name, 本月次数, 能确认恢复, 由: 确认恢复人of(org, userId) ? "直属上级" as const : "系统管理员" as const }];
  });
  return { 设置, 暂停们 };
}

/**
 * E-926 一：回收次数上限设置（设置 → 组织架构 →「线索分配」栏）。只有系统管理员能存；市场管理能看、不能改。
 * 两格留空 = 不限；按自然月数；暂停期间能不能自己去公海领（默认不能）。首次存了次数时记启用时刻（不翻旧账）
 */
export async function 存回收上限设置(input: { 超时: number | null; 沉睡: number | null; 能自领公海: boolean }): Promise<结果> {
  const me = await requireUser();
  if (!是系统管理员(me, await 读组织())) return { ok: false, error: "只有系统管理员能设回收次数上限" };
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "参数不对" };
  const 数 = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  const 两格 = [数(input?.超时), 数(input?.沉睡)];
  if (两格.some((v) => v !== null && (!Number.isInteger(v) || v < 1 || v > 999))) return { ok: false, error: "次数要填 1–999 的整数，不限就留空" };
  const 旧 = await 读回收上限();
  const 新 = await 存回收上限({ 超时: 两格[0], 沉睡: 两格[1], 能自领公海: input?.能自领公海 === true });
  await recordAudit({
    user: me, action: "update", entity: "Setting", entityId: 回收上限key,
    summary: `回收次数上限（按自然月）：超时 ${旧.超时 ?? "不限"} → ${新.超时 ?? "不限"}，沉睡 ${旧.沉睡 ?? "不限"} → ${新.沉睡 ?? "不限"}，暂停期间自领公海 ${旧.能自领公海 ? "能" : "不能"} → ${新.能自领公海 ? "能" : "不能"}`,
  });
  return { ok: true };
}

/** 确认恢复被暂停的人：他的直属上级；没有直属上级（或已停用 / 离职）时系统管理员兜底；市场管理、非直属上级都不行（服务端判）。留操作记录 */
export async function 解除回收暂停动作(userId: string): Promise<结果> {
  const me = await requireUser();
  if (typeof userId !== "string" || !userId) return { ok: false, error: "没选人" };
  const org = await 读组织();
  if (!能解除回收暂停(org, me.id, userId)) {
    return { ok: false, error: 确认恢复人of(org, userId) ? "只有他的直属上级能确认恢复" : "他没有直属上级，只有系统管理员能确认恢复" };
  }
  if (!(await 回收暂停们()).has(userId)) return { ok: false, error: "他现在没有因为回收次数已满而暂停" };
  await 解除回收暂停(userId);
  const 人 = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  await recordAudit({ user: me, action: "update", entity: "EntLeadAssign", entityId: userId, summary: `确认恢复「${人?.name ?? userId}」的回收次数暂停（本月从现在起重新计数）` });
  return { ok: true };
}
