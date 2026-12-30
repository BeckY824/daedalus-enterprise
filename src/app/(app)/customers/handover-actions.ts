"use server";

/**
 * 企业版「交接中」（2026-10-26，测试清单 D10）：接手人确认 / 拒收，发起人或总管理撤回，客户页顶上列出等确认的交接。
 * 发起见 projects/handover/actions.ts（离职交接，11-13 起交一位客户 / 交一个项目 / 全部交给都要接手人确认）和 customers/actions.ts assignSalesOwner（转让），
 * 规矩见 lib/enterprise/handover-db.ts。
 * 不是企业版一律什么都不做：列表回空，确认 / 撤回 / 拒收回错
 */
import type { Prisma } from "@/generated/prisma";
import { 离职会跳过, 离职说, 离职确认说明, 读个数, 列几位 } from "@/lib/enterprise/handover-will-skip";
import { 客户冷却问题, 项目冷却问题, 名下冷却问题 } from "@/lib/enterprise/return-cooldown-db";
import { 客户历史口 } from "@/packs/customer-history";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 钉住老签约 } from "@/lib/contract-owner";
import { 看全部, 只读错误 } from "@/lib/team-scope";
import { 名字打码器, 点名打过码 } from "@/lib/enterprise/name-mask";
import { 去掉过的, 少转了 } from "@/lib/enterprise/handover-missed";
import { 待分配转让不能生效, 待分配占位的客户 } from "@/lib/enterprise/await-assign";
import { 有规矩 } from "@/lib/house-rules";
import { 进公海挂靠通知 } from "@/lib/enterprise/attach-approval";
import { 规则开着 } from "@/lib/enterprise/rules";
import { 停用分拣, 停用方式们, type 停用方式 } from "@/lib/offboard-db";
import { 离职转给接手人, 离职放进公海 } from "@/lib/offboard-move"; import { 人退回录音通知 } from "@/lib/enterprise/recording/rec-notice";
import { 交接卡点 } from "@/lib/project/blocker";
import { 带走并记下在事务里 } from "@/lib/carry-over-db";
import { 交接分出后只能销售 } from "@/lib/enterprise/owner-sales-only";
import { 交接跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 旧单跨线, 旧单要确认话 } from "@/lib/enterprise/cross-line-transfer";
import { 写确认线, 线已变, type 线确认 } from "@/lib/enterprise/cross-line-confirm";
import { 留别线话, 换成本人话 } from "@/lib/enterprise/owner-same-line-core";
import { 持有上限起点, 整批核上限, 整批或不做, 整批超上限 } from "@/lib/project/db";
import { 查完再写 } from "@/lib/check-then-write";
import { 客户有验证中线索 } from "@/lib/project/lead-verify-guard";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 权限组织 } from "@/lib/enterprise/org";
import { 条线的线 } from "@/lib/enterprise/line-viewer";
import { 拒绝原因上限 } from "./merge-request-words";
import { 线撤交接不能, 本线停用成员, 理由上限 } from "@/lib/enterprise/line-withdraw";
import { 算市场转客户 } from "@/lib/enterprise/market-transfer";
import { 待确认, 已作废, 了结, 读ids, 能撤回别人的交接, 离职范围of, 分线全部, 是分线行, 分线记, type 交接种类 } from "@/lib/enterprise/handover-db";
import { 确认离职交接, 确认超上限尾, 留交接备注, 离职段, 能交接 } from "@/lib/enterprise/offboard-handover";
import { 公海分不给话 } from "@/lib/enterprise/permissions";
import { 移交作废天数, 移交作废说法 } from "@/lib/enterprise/handover-expire";
import { getBusiness } from "@/lib/business";
import type { 同事待分配条 } from "@/lib/enterprise/notice-sources";
import { 交接通知, 同事待分配随客户通知, 离职带走待分配通知 } from "@/lib/enterprise/notice-sources"; import { 交接客户名 } from "@/lib/enterprise/handover-names";
import { 不能当负责人 } from "@/lib/owners";
import { 回收暂停问题 } from "@/lib/enterprise/recycle-cap";
import { 本人不接收问题 } from "@/lib/enterprise/receive-self";
import { 是人工指定 } from "@/lib/enterprise/leave-manual-assign";
import { notify } from "@/lib/enterprise/notify";
import { 客户有未裁定异议 } from "@/lib/enterprise/objection-guard";

import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 交接渠道名 } from "@/lib/enterprise/handover-channel-names";
import { 分片, 分段查 } from "@/lib/sql-chunk";
export type 交接行 = {
  id: string;
  kind: 交接种类;
  /** 条线总管理撤回本线同事发起的：撤回要填理由（P-转-59） */
  要理由: boolean;
  从: string;
  给: string;
  发起人: string;
  /** 发起人转的是自己名下的（横幅不写两遍名字，11-03 C3-4） */
  自己的: boolean;
  /** 离职的「转交 / 公海」 */
  way: string | null;
  /** 企业版转让原因（字典「转让原因」，没选为空） */
  reason: string | null;
  个数: Record<string, number>;
  /** 确认框里那句：这笔确认后什么转给接手人、什么留下，和 确认交接 实际做的一致 */
  确认说明: string;
  /** 前几位客户的名字（接手人确认前要知道接的是谁）；客户总数另给 */
  客户: string[];
  客户总数: number;
  /**
   * 离职交接交的是什么（11-13）：「N 位客户：甲、乙」/「1 个项目：X」/「全部：N 位客户、M 个项目…」，横幅和确认框直接用；转让为空
   */
  离职说: string;
  /** T-1363：离职交接待确认、有客户已转走或进了公海（确认时会跳过） */
  有会跳过?: boolean;
  createdAt: string;
  我能确认: boolean;
  我能撤回: boolean;
  /** 申请移交的发起人本人：可以改接手人（X-46 ⑥）；接手人 id 给下拉排除当前那位 */
  我能改接手人: boolean;
  接手人id: string;
  /** 待确认；系统作废的申请移交 =「已作废（超 7 天未处理）」，只给发起人看、没有可点的（11-10） */
  状态: string;
};

/**
 * 每笔待确认的转让，确认那一刻会一起转来几个项目（「全部 N 个项目（同事在推的项目不随客户转）」那半句）。
 * 口径同原来逐笔调的 数转走的项目（carry-over-db.ts，企业版那一支）：只数此刻还归原负责人、不在公海的客户；
 * 线索公海里的 + 原负责人（客户挂占位账号的：进公海前负责人）自己的 + 同事占着待分配的，去掉已经归接手人的；同事在推的不算（12-22 起不随客户转）。
 * 原来每笔查一轮、每位客户再查一条进公海记录，客户页每次加载都调（代码体检 5.2 N+1 第 2 条）：
 * 改成所有笔的客户、进公海记录、项目各一次 in 查，内存里按笔分，查库次数不随笔数、客户数涨。在 看全部 里调
 */
async function 转让项目句(行: { id: string; fromUserId: string; toUserId: string; customerIds: string }[]): Promise<{ 句: Map<string, string>; 还归: Map<string, string[]> }> {
  const 句 = new Map<string, string>(行.map((h) => [h.id, "全部项目"]));
  const 还归 = new Map<string, string[]>(); // 确认那一刻真会转的那几位（T-1226）；一位都没有的不进表，行上照原名单
  const 全部 = [...new Set(行.flatMap((h) => 读ids(h.customerIds)))];
  if (!全部.length) return { 句, 还归 };
  const 负责人 = new Map((await 分段查(全部, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, pool: null }, select: { id: true, salesOwnerId: true } }))).map((c) => [c.id, c.salesOwnerId]));
  // 接手人就是原负责人的不用数（没有换人的）
  const 每笔 = 行.map((h) => ({ h, 还归他: h.fromUserId === h.toUserId ? [] : [...new Set(读ids(h.customerIds))].filter((id) => 负责人.get(id) === h.fromUserId) }));
  const 要数 = [...new Set(每笔.flatMap((x) => x.还归他))];
  if (!要数.length) return { 句, 还归 };
  for (const x of 每笔) if (x.还归他.length) 还归.set(x.h.id, x.还归他);
  // 进公海前负责人（同 公海前负责人）：最近一条「换到现负责人」的进公海记录的 from，没有就是现负责人
  const 进公海前 = new Map<string, string | null>();
  const 记录 = await 分段查(要数, (段) => prisma.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, kind: "pool-release" },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { customerId: true, toOwnerId: true, fromOwnerId: true, at: true, id: true },
  }));
  // 分段查出来的各段各自有序，合起来再排一遍，保证每位取到的是最近那条
  记录.sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  for (const r of 记录) if (!进公海前.has(`${r.customerId}|${r.toOwnerId}`)) 进公海前.set(`${r.customerId}|${r.toOwnerId}`, r.fromOwnerId);
  const 项目 = new Map<string, { ownerId: string; pooledAt: Date | null; awaitAssignAt: Date | null; result: string | null }[]>();
  for (const p of await 分段查(要数, (段) => prisma.project.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, ownerId: true, pooledAt: true, awaitAssignAt: true, result: true } }))) {
    const 组 = 项目.get(p.customerId);
    if (组) 组.push(p);
    else 项目.set(p.customerId, [p]);
  }
  for (const { h, 还归他 } of 每笔) {
    let 列名的 = 0;
    for (const c of 还归他) {
      const 主人 = 进公海前.get(`${c}|${h.fromUserId}`) ?? h.fromUserId;
      for (const p of 项目.get(c) ?? []) {
        if (p.ownerId !== h.toUserId && (p.pooledAt || p.ownerId === 主人 || p.awaitAssignAt)) 列名的++;
        // 12-22 起同事在推的项目不随客户转（负责人本人转客户一律不带，E-339:6），不再数
      }
    }
    const 项目数 = 列名的;
    if (项目数) 句.set(h.id, `全部 ${项目数} 个项目（同事在推的项目不随客户转）`);
  }
  return { 句, 还归 };
}

/**
 * 客户页顶上那条：等我确认的 + 我发起、还没确认的（管理员看全部还没确认的）。
 * 我发起的申请移交被系统作废了的（挂满 7 天没人处理）也列在「我发起的」里，状态「已作废（超 7 天未处理）」，作废后留 7 天
 */
export async function 待确认的交接(): Promise<{ 等我确认: 交接行[]; 我发起的: 交接行[] }> {
  const me = await requireUser();
  if (!有规矩("移交")) return { 等我确认: [], 我发起的: [] };
  // 看全部还没确认的：总管理（11-01 只认业务角色，同 能撤回别人的交接）
  const 管 = await 能撤回别人的交接(me);
  const org = await 权限组织();
  const 打 = await 名字打码器(); // T-1099：在 看全部 外认人
  // 看全部：交接里的客户还不归接手人，限定着查他一个名字都拿不到
  return 看全部(async () => {
    const 作废的 = { status: 已作废, byUserId: me.id, doneAt: { gte: new Date(Date.now() - 移交作废天数 * 24 * 3_600_000) } };
    // 等我确认的单独按接手人查、不设上限（11-13 审查：全库待确认多了，接手人自己的那笔不能被前 50 条挤掉）
    // 管理员看全部还没确认的；别人只看自己发起的（OR 里放空对象 Prisma 不当「全部」，分开写）；其余最多 50 条
    const 给我条件 = { status: 待确认, toUserId: me.id };
    const 其余条件 = { OR: [管 ? { status: 待确认, toUserId: { not: me.id } } : { status: 待确认, toUserId: { not: me.id }, byUserId: me.id }, 作废的] };
    // 停用作废的另发过通知（T-1220），不列进来冒充「超时作废」
    const 停用作废的 = (h: { status: string; counts: string }) => h.status === 已作废 && h.counts.includes("停用作废");
    const 查 = (where: Prisma.EntHandoverWhereInput, take?: number) => prisma.entHandover.findMany({ where, orderBy: { createdAt: "desc" }, ...(take ? { take } : {}) });
    // 别人这两样都只沾自己，合成一句取回来再分；管理员那支是全库的，要在库里截 50 条，还分两句
    const [给我的, 其余] = 管
      ? [await 查(给我条件), (await 查(其余条件, 50)).filter((h) => !停用作废的(h))]
      : await 查({ OR: [给我条件, 其余条件] }).then((们) => {
          const 是给我的 = (h: (typeof 们)[number]) => h.status === 待确认 && h.toUserId === me.id;
          return [们.filter(是给我的), 们.filter((h) => !是给我的(h) && !停用作废的(h)).slice(0, 50)];
        });
    // 条线总管理（P-转-59）：本线同事发起的待生效转让交接也列出来，可撤回（理由必填）
    const 线 = !管 && org ? 条线的线(org, me.id) : null;
    const 本线待生效 = 线
      ? (await 分段查([...[...org!.成员].filter(([id, m]) => m.line === 线 && id !== me.id).map(([id]) => id), ...(await 本线停用成员(org!, 线))], (段) => prisma.entHandover.findMany({ where: { status: 待确认, kind: "转让", toUserId: { not: me.id }, byUserId: { in: 段 } }, orderBy: { createdAt: "desc" }, take: 50 }))).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 50)
      : [];
    const 已有 = new Set([...给我的, ...其余].map((h) => h.id));
    const 行 = [...给我的, ...其余.filter((h) => !(h.status === 待确认 && h.toUserId === me.id)), ...本线待生效.filter((h) => !已有.has(h.id))];
    if (!行.length) return { 等我确认: [], 我发起的: [] };
    // 离职交接：发起人这条路还得此刻还管这位离职成员（换了上级的不能再撤回、改人），总管理不受限
    const 还管 = new Set<string>();
    if (!管) for (const from of new Set(行.filter((h) => h.kind === "离职" && h.byUserId === me.id && h.status === 待确认).map((h) => h.fromUserId))) if (await 能交接(me, from)) 还管.add(from);
    const 离职能管 = (h: (typeof 行)[number]) => 管 || (h.byUserId === me.id && 还管.has(h.fromUserId));
    const 人 = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(行.flatMap((h) => [h.fromUserId, h.toUserId, h.byUserId]))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    // 转让：确认那一刻会一起转来的项目，按此刻的数据数（同 确认交接：还归原负责人、不在公海的才转）；同事在推的 12-22 起不随客户转、不再数（原 P-转-07、X-49）
    const { 句: 项目句, 还归 } = await 转让项目句(行.filter((h) => h.kind === "转让"));
    const 现名单 = (h: (typeof 行)[number]) => 还归.get(h.id) ?? 读ids(h.customerIds);
    const 会跳 = await 离职会跳过(行.filter((h) => h.kind === "离职" && h.status === 待确认));
    // 会跳过的排前面，前 10 位里看得到
    const 列序 = (h: (typeof 行)[number]) => {
      const 跳 = 会跳.get(h.id);
      return 跳?.size ? [...跳.keys(), ...现名单(h).filter((id) => !跳.has(id))] : 现名单(h);
    };
    const 前几位 = 行.flatMap((h) => 列序(h).slice(0, 列几位));
    const 名 = new Map((await 分段查(前几位, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } }))).map((c) => [c.id, 打.名(公海名打码(客户显名(c), !!c.pool), c.id)]));
    // 离职单条交项目：项目名（看板上交的是挂在别人客户上的项目，接手人要知道是哪个）
    const 项目ids = 行.filter((h) => h.kind === "离职").flatMap((h) => 读ids(h.projectIds).slice(0, 列几位));
    const 项目名 = new Map((await 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customerId: true } }))).map((p) => [p.id, 打.名(p.name, p.customerId)]));
    const 成行 = (h: (typeof 行)[number]): 交接行 => {
      const ids = 现名单(h);
      const 等 = h.status === 待确认;
      return {
        id: h.id, kind: h.kind as 交接种类, way: h.way, reason: h.reason,
        从: 人.get(h.fromUserId) ?? "（已删除的成员）", 给: 人.get(h.toUserId) ?? "（已删除的成员）", 发起人: 人.get(h.byUserId) ?? "（已删除的成员）",
        自己的: h.fromUserId === h.byUserId,
        // 转让里市场转给销售的待办、计划不搬（P-转-10）；离职和别的转让都带走。确认时只转不在公海的，这里同样按不在公海判。
        // 转让：名下自己的项目转（同事待分配的照旧跟着；同事在推的 12-22 起不随客户转）；离职：在职同事负责的不动（P-转-14）
        确认说明: h.kind !== "转让"
          ? 离职确认说明(h)
          : org && 算市场转客户(org, { salesOwnerId: h.fromUserId, pool: null }, h.toUserId)
            ? `确认后这些客户和名下的联系人、沟通记录、${项目句.get(h.id)}，都转到你名下；原负责人没做完的待办和计划不转过来，你也能看到。`
            : `确认后这些客户和名下的联系人、沟通记录、${项目句.get(h.id)}，连同原负责人没做完的待办和计划，都转到你名下。`,
        个数: 读个数(h.counts), 客户: ids.slice(0, 列几位).map((id) => 名.get(id)).filter((x): x is string => !!x), 客户总数: ids.length,
        离职说: h.kind === "离职" ? 离职说(h, 名, 项目名, 列序(h), 会跳.get(h.id)) : "",
        ...(会跳.get(h.id)?.size ? { 有会跳过: true } : {}),
        createdAt: h.createdAt.toISOString(),
        我能确认: 等 && h.toUserId === me.id, 我能撤回: 等 && (h.kind === "离职" ? 离职能管(h) : h.byUserId === me.id || 管 || 本线待生效.some((x) => x.id === h.id)), 要理由: 等 && h.kind === "转让" && h.byUserId !== me.id && !管,
        // 申请移交：发起人本人；离职交接：发起人或总管理（11-13）
        我能改接手人: 等 && (h.kind === "转让" ? h.byUserId === me.id && h.fromUserId === me.id : 离职能管(h)), 接手人id: h.toUserId,
        状态: 等 ? 待确认 : 移交作废说法,
      };
    };
    return { 等我确认: 行.filter((h) => h.status === 待确认 && h.toUserId === me.id).map(成行), 我发起的: 行.filter((h) => h.status !== 待确认 || h.toUserId !== me.id).map(成行) };
  });
}

/** 接手后落点（F-078）：最多前 3 位的 id 与名字 + 总数，横幅「已转到你名下：…」用 */
export type 接手名单 = { 总数: number; 客户: { id: string; name: string }[]; /** 只交项目 / 全部交给带了项目时：项目总数和前几个（横幅给项目链接） */ 项目总数?: number; 项目?: { id: string; name: string }[] };
type 结果 = { ok: true; 客户: number; 说?: string; 接手?: 接手名单; /** 少转了时：真转成的名单，行上的「N 位客户」跟着换 */ 现名单?: string[] } | { ok: false; error: string };
const 落点几位 = 3;
/** 确认成功后读接手的前几位名字（公海名照样打码）；读不到的跳过，总数照给 */
async function 读接手名单(ids: readonly string[], 项目ids: readonly string[] = []): Promise<接手名单> {
  const 前 = ids.slice(0, 落点几位);
  const 行 = await 分段查([...前], (段) => 看全部(() => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } })));
  const 名 = new Map(行.map((c) => [c.id, 公海名打码(客户显名(c), !!c.pool)]));
  const 项目前 = 项目ids.slice(0, 落点几位);
  const 项目行 = 项目前.length ? await 分段查([...项目前], (段) => 看全部(() => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customer: { select: { pool: { select: { customerId: true } } } } } }))) : [];
  const 项目名 = new Map(项目行.map((p) => [p.id, 公海名打码(p.name, !!p.customer.pool)]));
  return {
    总数: ids.length, 客户: 前.flatMap((id) => (名.has(id) ? [{ id, name: 名.get(id)! }] : [])),
    ...(项目ids.length ? { 项目总数: 项目ids.length, 项目: 项目前.flatMap((id) => (项目名.has(id) ? [{ id, name: 项目名.get(id)! }] : [])) } : {}),
  };
}
/**
 * 确认成功后事务已提交、客户已经转了：后面的通知、取落点名单出错不能再让前端看到「没办成，刷新再试」（F-078b / T-0305）。
 * 通知失败只记日志；名单失败就不返回 接手（横幅照样出「已接手」，只是不列落点）
 */
async function 尽力(名: string, 做: () => Promise<unknown>): Promise<void> {
  try { await 做(); } catch (e) { console.error(`[确认交接] ${名}失败（客户已转成，只记日志）`, e); }
}
async function 尽力读名单(ids: readonly string[], 项目ids: readonly string[] = []): Promise<{ 接手?: 接手名单 }> {
  try { return { 接手: await 读接手名单(ids, 项目ids) }; } catch (e) { console.error("[确认交接] 取落点名单失败（客户已转成，不返回接手名单）", e); return {}; }
}
const 已处理 = "这笔交接已经处理过了（被确认、撤回或拒收），刷新看看";

function 刷新() {
  // 事务已提交，刷新缓存出错不能让前端看到「没办成」：只记日志
  try {
    revalidatePath("/customers");
    revalidatePath("/projects");
    revalidatePath("/settings");
  } catch (e) { console.error("[确认交接] 刷新缓存失败（客户已转成，只记日志）", e); }
}
/** 原负责人名：只用在审计一句话里，查不到不影响已办成，退回 id */
async function 读原负责人名(id: string): Promise<string> {
  try { return (await prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? id; } catch (e) { console.error("[确认交接] 取原负责人名失败（只记日志）", e); return id; }
}

/**
 * 确认了超持有上限（M-公海-18，11-09 拦；11-11 起核和转在同一个事务里）：交接回滚成待确认，那句话的后半句。
 * 拦的范围照旧：离职 = 此刻分拣给接手人的、转让 = 此刻还归原负责人的客户一起带过来的（他自己的、线索公海里的、同事待分配的；同事在推的 12-22 起不转），
 * 都是真转进接手人手上的，所以写完再数（整批核上限）就是原来事务外先数的那个数
 */

/**
 * 接手人确认：到这时才真转。离职按此刻重新分拣（发起之后他名下又多出、少了的都对得上），给接手人的那半照离职老规矩转；
 * 转让只转此刻还归原负责人的（中间被人改给了别人的不动），名下的活照老规矩一起走（项目只转自己的，同事在推的不随客户转，12-22）。
 * 「待确认 → 已确认」带着条件改，和撤回、拒收同时点只成一个
 */
export async function 确认交接(id: string): Promise<结果> {
  const me = await requireUser();
  if (!有规矩("移交") || typeof id !== "string" || !id) return { ok: false, error: 已处理 };
  const h = await 看全部(() => prisma.entHandover.findUnique({ where: { id } }));
  if (!h || h.status !== 待确认) return { ok: false, error: 已处理 };
  if (h.toUserId !== me.id) return { ok: false, error: "只有接手人自己能确认" };
  // 接手人此刻还得能接（发起之后被停用、摘了业务角色、改成只读的，确认不了），同看板发起时那道闸；交接留在待确认。
  // 转让 / 申请移交同样复查（审核 11-18 权限 P2-6：原来只查离职）
  {
    const 不行 = (await prisma.user.findUnique({ where: { id: me.id }, select: { active: true } }))?.active === false
      ? "该成员已停用"
      : (公海分不给话(me, await 权限组织(), me.id) ?? (h.kind === "离职" && 是人工指定(h.reason) ? await 本人不接收问题(me.id, undefined, "主动") : await 回收暂停问题(me.id, undefined, "主动"))); // 本人确认交接 = 主动：休息日不拦，只拦「接收 = 关」；系统管理员人工指定的单（T-0384）管理员暂停那一道不再拦，否则被暂停的人永远确认不了
    if (不行) {
      // 1215A-06b：确认那一刻才被暂停 / 禁止 / 回收满：交接留在待确认，通知发起人原因（和跨业务线拒收同一做法）
      await notify([...new Set([h.byUserId, h.fromUserId])].filter((u) => u !== me.id), { kind: "交接", title: `${me.name} 现在接不了你发起的${h.kind === "离职" ? "离职交接" : "移交"}：${不行}。请改接手人或撤回`, link: "/customers", key: `handover:${h.id}:暂停:${me.id}` }).catch((e) => console.warn("[通知] 暂停拒收没发出：", e));
      return { ok: false, error: `你现在接不了这笔${h.kind === "离职" ? "离职" : ""}交接（${不行}）；交接还在等确认，已通知发起人改接手人或撤回` };
    }
  }
  // T-0226：已分出的客户 / 项目，接手人只能是销售（确认那一刻再核；发起时没拦住的、发起后被改了角色的都在这里挡）
  {
    const 非销售 = await 交接分出后只能销售(me.id, { 客户: 读ids(h.customerIds), 项目: 读ids(h.projectIds), ...(h.kind === "离职" && h.way === "全部" ? { 名下全部: h.fromUserId } : {}) });
    if (非销售) return { ok: false, error: `你现在接不了这笔${h.kind === "离职" ? "离职" : ""}交接（${非销售}）；交接还在等确认，请发起人改接手人或撤回` };
  }
  // T-1752：旧转让单按现在的线重算，需确认而单上没对上的拒；对上了的不再走下面的旧守卫（确认的线可以和接手人的不一样）
  const 要核 = h.kind === "转让" ? await 权限组织() : null;
  const 单 = { fromUserId: h.fromUserId, customerIds: 读ids(h.customerIds), projectIds: 读ids(h.projectIds), lineConfirm: h.lineConfirm };
  const 已确认线 = 要核 ? await 旧单跨线(prisma, 要核, me.id, 单) : [];
  if (已确认线 === null) {
    await notify([...new Set([h.byUserId, h.fromUserId])].filter((u) => u !== me.id), { kind: "交接", title: `${me.name} 现在接不了你发起的移交：${旧单要确认话}。请撤回，请直属上级重新转让`, link: "/customers", key: `handover:${h.id}:跨线:${me.id}` }).catch((e) => console.warn("[通知] 跨线拒收没发出：", e));
    return { ok: false, error: `你现在接不了这笔交接（${旧单要确认话}）；交接还在等确认，已通知发起人撤回、请上级重转` };
  }
  // 1212A-70：不跨业务线当负责人——发起后客户 / 项目的线被改了、或接手人的线被改了，在确认这一刻再判；拒了通知发起人，交接留在待确认、线索不丢
  if (!已确认线.length) {
    // 只判此刻还归交出人的（交接期间已换人 / 进公海的照旧跳过，不拦确认，1212A-70i）；离职「全部」的项目不判，别线在推的留在原负责人名下
    const 点: { 字?: string; 编号?: string } = {};
    const 原跨线 = await 交接跨线问题(me.id, { 客户: 读ids(h.customerIds), 项目: 是分线行(h.way) ? [] : 读ids(h.projectIds), ...(h.kind === "离职" && h.way === "全部" ? { 名下客户: h.fromUserId } : {}), 还归: h.fromUserId }, undefined, undefined, 点);
    const 跨线 = 原跨线 === null ? null : 换成本人话(原跨线, true);
    if (跨线) {
      await notify([...new Set([h.byUserId, h.fromUserId])].filter((u) => u !== me.id), { kind: "交接", title: `${me.name} 现在接不了你发起的${h.kind === "离职" ? "离职交接" : "移交"}（跨业务线）：${跨线}。请改接手人或撤回`, link: "/customers", key: `handover:${h.id}:跨线:${me.id}` }).catch((e) => console.warn("[通知] 跨线拒收没发出：", e));
      return { ok: false, error: `你现在接不了这笔${h.kind === "离职" ? "离职" : ""}交接（${await 点名打过码(跨线, 点, me.id)}）；交接还在等确认，已通知发起人改接手人或撤回` };
    }
  }
  // E-926 二：公海转回冷却（先回收暂停、再冷却）：这笔里有被收回过的、冷却期内的，接手人不能是原负责人
  {
    const 经上级 = h.byUserId !== h.fromUserId;
    const 冷 = (h.kind === "离职" && h.way === "全部" ? await 名下冷却问题(h.fromUserId, me.id, h.byUserId, undefined, 经上级) : null) ?? (await 客户冷却问题(读ids(h.customerIds), me.id, h.byUserId, undefined, 经上级)) ?? (await 项目冷却问题(读ids(h.projectIds), me.id, h.byUserId, undefined, 经上级));
    if (冷) return { ok: false, error: `你现在接不了这笔${h.kind === "离职" ? "离职" : ""}交接（${冷}）；交接还在等确认，请发起人改接手人或撤回` };
  }
  const b = await getBusiness();
  // 规则、组织在事务外读（事务占着库的唯一连接，事务里读设置会等到超时）
  const 规则 = await 生效组织规则();
  await 钉住老签约();

  // 11-13 起「项目 → 离职交接」发起的（交一位客户 / 交一个项目 / 全部交给）：照当场交的老规矩转，转不了的跳过并说清
  if (h.kind === "离职" && ["客户", "项目", "全部", 分线全部].includes(h.way ?? "")) {
    const 整批 = await 整批或不做(() => 确认离职交接(me, h));
    if (!整批.ok) return { ok: false, error: 整批.超 };
    if (!整批.值) return { ok: false, error: 已处理 };
    if ("跨线" in 整批.值) {
      // 1212A-70f：写入同一事务里判到跨线（事务外那道闸之后线又被改了）：整笔没写，交接还在等确认；通知发起人，和事务外那道一样
      await notify([...new Set([h.byUserId, h.fromUserId])].filter((u) => u !== me.id), { kind: "交接", title: `${me.name} 现在接不了你发起的离职交接（跨业务线）：${整批.值.跨线}。请改接手人或撤回`, link: "/customers", key: `handover:${h.id}:跨线:${me.id}` }).catch((e) => console.warn("[通知] 跨线拒收没发出：", e));
      return { ok: false, error: `你现在接不了这笔离职交接（${await 点名打过码(整批.值.跨线, 整批.值.点, me.id)}）；交接还在等确认，已通知发起人改接手人或撤回` };
    }
    const r = 整批.值;
    const 从 = await 读原负责人名(h.fromUserId);
    const 渠道名 = await 交接渠道名(r.分).catch(() => ({}));
    await 尽力("写审计", () => recordAudit({
      user: me, action: "handover", entity: "User", entityId: h.fromUserId,
      summary: `确认接手离职成员「${从}」的交接：${r.段 || "没有转成的"}` + (r.跳过 ? `（${r.跳过}在交接期间已退回公海、换了人或结束了，没转）` : "") + (r.留别线 ? `；${留别线话(r.留别线)}` : ""),
      detail: { 留别线: r.留别线 ?? 0, 交接: h.id, way: h.way, from: h.fromUserId, to: me.id, 发起人: h.byUserId, 客户: r.客户, 项目: r.项目, 跳过: r.跳过, ...(r.分 ? { 待办: r.分.待办.length, 计划: r.分.计划.length, 线索: r.分.线索.length, 渠道: r.分.渠道.length, 主渠道: r.分.主渠道.length, 渠道清单: r.分.渠道, 主渠道清单: r.分.主渠道, ...渠道名 } : {}) },
    }));
    // 随客户带走了在职同事待分配的项目：事务提交了告诉这位同事（E-339）
    if (r.同事待分配.length) await 尽力("带走待分配通知", () => 离职带走待分配通知(h.fromUserId, me.id, r.同事待分配));
    await 尽力("交接通知", () => 交接通知(me, h.id, "已确认", undefined, r.客户, { 段: r.段, 跳过: r.跳过 }));
    await 客户历史口.告诉接手人退回的开票(me.id, r);
    刷新();
    try { revalidatePath("/projects/handover"); } catch (e) { console.error("[确认交接] 刷新缓存失败（客户已转成，只记日志）", e); }
    const 说 = r.段 ? `已接手 ${r.段}` : "这笔交接里的都在交接期间已被处理（退回公海、换了人或结束了），没有转到你名下";
    const 留话 = r.留别线 ? `；${留别线话(r.留别线)}` : "";
    return { ok: true, 客户: r.客户.length, 说: (r.段 && r.跳过 ? `${说}；另有 ${r.跳过}在交接期间已被处理，没转` : 说) + 留话, ...(await 尽力读名单(r.客户, r.项目)) };
  }

  if (h.kind === "离职") {
    const 方式: 停用方式 = (停用方式们 as readonly string[]).includes(h.way ?? "") ? (h.way as 停用方式) : "转交";
    const 记分配 = await 规则开着("线索分配");
    // 持有上限和转在同一个事务里（M-公海-18）：先记下接手人名下原有几个，全部转完再数，超了抛错整笔回滚，交接还是待确认
    const 同事待分配: 同事待分配条[] = [];
    let 录音项目: string[] = [];
    const 整批 = await 整批或不做(() => 看全部(() => 查完再写(async (tx) => {
      同事待分配.length = 0; // 重试时清掉上一轮收的
      if (!(await 了结(tx, h.id, "已确认", me))) return null;
      const 起 = await 持有上限起点(tx, 规则, me.id);
      const 分 = await 停用分拣(tx, h.fromUserId, 方式, true);
      const 项目 = await 离职转给接手人(tx, 分, h.fromUserId, me.id, h.byUserId, 记分配, 同事待分配);
      // 发起到确认之间又该进公海的（方式 = 公海），这时一起放
      录音项目 = await 离职放进公海(tx, 分, h.byUserId);
      // 企业版卡点：确认了才跟着转给接手人；项目在公海里的回看板
      await 交接卡点(tx, h.fromUserId, me.id, h.byUserId, 分.进公海项目);
      await 整批核上限(tx, 起, "交接", 确认超上限尾);
      // 老行确认也在客户备注留一行（客户 11-13：别「悄悄转过去没人知道」）
      await 留交接备注(tx, 分.客户, h.fromUserId, me.id, h.byUserId);
      return { 分, 项目 };
    }, { timeout: 30_000 })));
    if (!整批.ok) return { ok: false, error: 整批.超 };
    if (!整批.值) return { ok: false, error: 已处理 };
    const { 分, 项目 } = 整批.值;
    await 人退回录音通知(h.byUserId, 录音项目); // T-1173：放进公海是发起人选的
    await 尽力("进公海挂靠通知", () => 进公海挂靠通知(分.进公海客户)); // 进公海关掉的挂靠申请，事务提交了再通知申请人（P-挂靠-01 / 02）
    if (同事待分配.length) await 尽力("带走待分配通知", () => 离职带走待分配通知(h.fromUserId, me.id, 同事待分配)); // E-339
    const 从 = await 读原负责人名(h.fromUserId);
    await 尽力("写审计", () => recordAudit({
      user: me, action: "deactivate", entity: "User", entityId: h.fromUserId,
      summary: `确认接手离职成员「${从}」的交接：${分.客户.length} 位${b.customer}、${分.商机.length} 个进行中商机、` +
        `${分.计划.length + 分.待办.length} 条没完成的计划和待办、${分.线索.length} 条线索、${分.渠道.length} 个渠道` + (项目.length ? `、${项目.length} 个项目` : ""),
      detail: { 交接: h.id, userId: h.fromUserId, transferToId: me.id, 方式, 客户: 分.客户, 商机: 分.商机, 待办: 分.待办, 计划: 分.计划, 线索: 分.线索, 渠道: 分.渠道, 项目, 进公海客户: 分.进公海客户, 进公海项目: 分.进公海项目 },
    }));
    await 尽力("交接通知", () => 交接通知(me, h.id, "已确认", undefined, 分.客户));
    await 客户历史口.告诉接手人退回的开票(me.id, { 客户: 分.客户, 项目 });
    刷新();
    return { ok: true, 客户: 分.客户.length, ...(await 尽力读名单(分.客户, 项目)) };
  }

  const ids = 读ids(h.customerIds);
  // 待分配期间建的人不能转让（P-转-21、29M）：他自己发起的这笔，确认那一刻客户下他还占着待分配项目就不生效；交接留在待确认，分配后他再发起。
  // 只看他本人发起的（byUserId = fromUserId）：上级发起的老转让交接不受这条管
  if (h.byUserId === h.fromUserId && (await 待分配占位的客户(prisma, h.fromUserId, ids)).size) return { ok: false, error: 待分配转让不能生效 };
  // 发起之后名下线索进了验证（X-77）：先不确认，验证走完或撤回验证再来；交接留在待确认
  const 验 = await 客户有验证中线索(prisma, (await 分段查(ids, (段) => 看全部(() => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: h.fromUserId }, select: { id: true } })))).map((c) => c.id));
  if (验) return { ok: false, error: 验 };
  const org = await 权限组织();
  // 改客户负责人、名下的活和项目跟着走、核持有上限，一个事务做完（M-公海-18，11-11）：超了整笔回滚，交接还是待确认、什么都没转
  const 整批 = await 整批或不做(() => 看全部(() => 查完再写(async (tx) => {
    // 名单以事务里这一刻为准：上面读完之后，离职交接可能从这笔旧转让里去掉了几位（离职前了结旧转让），去掉的不归接手人
    const 现行 = await tx.entHandover.findUnique({ where: { id: h.id }, select: { customerIds: true, counts: true } });
    const 名单 = 读ids(现行?.customerIds ?? "[]");
    // 12-22 审查 M5：交出人名下这几位客户（或名下随客户走的项目）上有转让异议还在「待裁定」的，不能再转；裁定后再确认，交接留在待确认。
    // 查在事务里、了结之前（拦下就什么都不写）；只查此刻还归交出人的（已换了人的本来就不转）。离职交接（上面两条分支）照常放行：人走了总要有人接，撤回时转手工退回（口径 B3 默认）
    const 名下 = await 分段查(名单, (段) => tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: h.fromUserId }, select: { ...显名列, pool: { select: { customerId: true } } } }));
    // 整批查一次（交接几十上百位时不逐位各查一次）；命中了才逐位找第一个，名字用在拦话里
    if (名下.length && (await 客户有未裁定异议(tx, 名下.map((c) => c.id)))) {
      for (const c of 名下) {
        const 拦 = await 客户有未裁定异议(tx, [c.id]);
        if (拦) return { 名: { 字: 公海名打码(客户显名(c), !!c.pool), 编号: c.id }, 话: `「${公海名打码(客户显名(c), !!c.pool)}」有${拦.includes("合并异议") ? "合并" : "转让"}异议待裁定；交接留在待确认，裁定后再确认` };
      }
    }
    // 1212A-70f：判线和写入在同一个事务里（了结之前判，挡了一行不写；组织事务外读好）；事务外那道（上面，会通知发起人）是提前拦
    // 只判此刻还归交出人的（已换人 / 进公海的下面照旧跳过，不拦确认，1212A-70i）
    const 点: { 字?: string; 编号?: string } = {};
    const 改线: 线确认[] | null = org ? await 旧单跨线(tx, org, me.id, { ...单, customerIds: 名单 }) : [];
    if (改线 === null) return { 名: undefined, 话: `你现在接不了这笔交接（${旧单要确认话}）；交接还在等确认，请发起人撤回、请上级重转` };
    const 原跨线 = org && !改线.length ? await 交接跨线问题(me.id, { 客户: 名单, 项目: 读ids(h.projectIds), 还归: h.fromUserId }, tx, org, 点) : null;
    const 跨线 = 原跨线 === null ? null : 换成本人话(原跨线, true);
    if (跨线) return { 名: 点.编号 ? (点 as { 字: string; 编号: string }) : undefined, 话: `你现在接不了这笔交接（${跨线}）；交接还在等确认，请发起人改接手人或撤回` };
    if (!(await 了结(tx, h.id, "已确认", me))) return null;
    const 起 = await 持有上限起点(tx, 规则, me.id);
    // 交接期间进了公海的不转（11-03 完成度 C3-2）：转了负责人是接手人、人却在公海里，他看不到也领不到
    const 还归他 = (await 分段查(名单, (段) => tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: h.fromUserId, pool: null }, select: { id: true } }))).map((c) => c.id);
    try { await 写确认线(tx, 改线); } catch (e) { throw e instanceof 线已变 ? new 整批超上限(e.message) : e; }
    for (const 段 of 分片(还归他)) await tx.customer.updateMany({ where: { id: { in: 段 } }, data: { salesOwnerId: me.id } });
    // 名下的活、项目跟着走，每位记一行换负责人（操作人记发起的那位：是他定的转给谁）
    const 带 = await 带走并记下在事务里(tx, 还归他.map((customerId) => ({ customerId, 旧: h.fromUserId })), me.id, h.byUserId, "assign", org);
    await 整批核上限(tx, 起, "交接", 确认超上限尾);
    return { 换: 还归他, 带, 名单, 改线, 去掉: 去掉过的(现行?.counts ?? "") };
  }, { timeout: 30_000 })));
  if (!整批.ok) return { ok: false, error: 整批.超 };
  if (!整批.值) return { ok: false, error: 已处理 };
  if ("话" in 整批.值 && 整批.值.话 !== undefined) { const { 话, 名 } = 整批.值 as { 话: string; 名?: { 字: string; 编号: string } }; return { ok: false, error: await 点名打过码(话, 名 ?? {}, me.id) }; } // 拦话里的客户名按看的人打：在 看全部 和事务外认人
  const { 换, 名单, 去掉, 改线, 带: { 数, 记下, 没转成, 留下, 同事待分配 } } = 整批.值;
  // 转客户带走了同事的项目（待分配的、在推的）：事务提交了才告诉这位同事（P-转-19）
  if (同事待分配.length) await 尽力("同事待分配通知", () => 同事待分配随客户通知(h.byUserId, me.id, 同事待分配));
  // 确认后又被别人改走的不算接手（带走并记下 什么都没动）
  const 转成了 = 换.filter((id) => !没转成.includes(id));
  const 从 = await 读原负责人名(h.fromUserId);
  await 尽力("写审计", () => recordAudit({
    user: me, action: "assign", entity: "Customer", targets: { ids: 转成了 },
    summary: `确认接手「${从}」转来的 ${转成了.length} 名${b.customer}，销售负责人改为「${me.name}」` + (名单.length > 转成了.length ? `（${名单.length - 转成了.length} 名在交接期间已换了人或进了公海，没动）` : ""),
    detail: { 交接: h.id, ids: 转成了, salesOwnerId: me.id, 原负责人: 转成了.map((id) => ({ id, salesOwnerId: h.fromUserId })), 带走: 数, 带过来: 记下, ...(改线.length ? { 改线: 改线.map((x) => ({ 种: x.种, id: x.id, 原线: x.原线, 新线: x.新线 })), 确认人: me.id } : {}) },
  }));
  await 尽力("交接通知", () => 交接通知(me, h.id, "已确认", 留下, 转成了));
  await 客户历史口.告诉接手人退回的开票(me.id, { 客户: 转成了 });
  刷新();
  return { ok: true, 客户: 转成了.length, ...(await 尽力读名单(转成了)), ...(await 少转了(me.id, [...去掉, ...名单], 转成了)) };
}

/** 发起人或总管理撤回：什么都不转，数据留在原负责人名下。离职的成员仍是停用的（要换接手人就再办一次离职，或恢复成员） */
export async function 撤回交接(id: string, 理由?: string): Promise<结果> {
  const me = await requireUser();
  const 别人的也能撤 = await 能撤回别人的交接(me);
  // 条线总管理撤回本线同事发起的待生效转让交接（P-转-59）：理由必填、留痕、通知发起人和接手方
  const 线撤 = { 理由: "" };
  return 了结一笔(me, id, "已撤回", async (h) => {
    if (h.kind === "离职") return 离职不能管(me, h);
    if (h.byUserId === me.id || 别人的也能撤) return null;
    const 不能 = await 线撤交接不能(me, h);
    if (不能) return 不能;
    线撤.理由 = (理由 ?? "").trim().slice(0, 理由上限);
    return 线撤.理由 ? null : "撤回要写理由";
  }, 线撤);
}

/**
 * 离职交接的撤回、改接手人谁能做（11-13）：总管理都能；发起人还得此刻还管这位离职成员（能交接：仍是他手填的直属上级、或是系统管理员），
 * 换了上级、被改成只读的不能再动。能 = null，不能 = 那句话（说「撤回」，改接手人那边换词）
 */
async function 离职不能管(me: Awaited<ReturnType<typeof requireUser>>, h: { byUserId: string; fromUserId: string }): Promise<string | null> {
  if (await 能撤回别人的交接(me)) return null;
  if (h.byUserId !== me.id) return "只有发起人或总管理能撤回";
  return (await 能交接(me, h.fromUserId)) ? null : "你现在已经不管这位离职成员了（不是 TA 的直属上级），不能撤回；请找总管理";
}

/** 接手人拒收：同撤回，数据留在原负责人名下；原因必填（T-1565，同 E-428、E-1139），进操作日志和给发起人的通知。旧页面不带原因也走「请写拒绝原因」 */
export async function 拒收交接(id: string, 原因: string): Promise<结果> {
  const me = await requireUser();
  const 拒因 = typeof 原因 === "string" ? 原因.trim() : "";
  return 了结一笔(me, id, "已拒收", (h) => {
    if (h.toUserId !== me.id) return "只有接手人自己能拒收";
    if (!拒因) return "请写拒绝原因";
    return 拒因.length > 拒绝原因上限 ? `拒绝原因最多 ${拒绝原因上限} 字` : null;
  }, undefined, 拒因);
}

/**
 * 申请移交改接手人（X-46 ⑥）：负责人本人发起的申请移交还没确认时，发起人可以换一位接手人，申请接着等新接手人确认。
 * 只有发起人本人（= 原负责人）能改；管理发起的转让交接不在这里改（要换就撤回重发）。
 * 新接手人同发起时的闸：在职、有业务角色、不是只读管理员，不能是自己、不能是原接手人。
 * 离职交接（11-13）：发起人或总管理能改；新接手人同离职交接看板的闸（公海分不给话），不能是离职的那位
 * 带着 status、toUserId 条件改，和接手人同时确认 / 拒收只成一个。原接手人那条「等你确认」标已读并告诉他不用管了，新接手人收「等你确认」
 */
export async function 改接手人(id: string, toUserId: string): Promise<结果> {
  const me = await requireUser();
  if (!有规矩("移交") || typeof id !== "string" || !id || typeof toUserId !== "string" || !toUserId) return { ok: false, error: 已处理 };
  const h = await 看全部(() => prisma.entHandover.findUnique({ where: { id } }));
  if (!h || h.status !== 待确认) return { ok: false, error: 已处理 };
  const 离职 = h.kind === "离职";
  if (离职) {
    const 不能管 = await 离职不能管(me, h);
    if (不能管) return { ok: false, error: 不能管.replace("撤回", "改接手人") };
  } else if (h.kind !== "转让" || h.byUserId !== me.id || h.fromUserId !== me.id) return { ok: false, error: "只有发起申请移交的负责人本人能改接手人" };
  if (toUserId === h.toUserId) return { ok: false, error: "接手人没变" };
  if (离职 && toUserId === h.fromUserId) return { ok: false, error: "不能交回给离职的成员" };
  if (!离职 && toUserId === me.id) return { ok: false, error: "不能改成自己；不想移交了就撤回申请" };
  const 新 = await prisma.user.findUnique({ where: { id: toUserId }, select: { name: true, active: true } });
  if (!新?.active) return { ok: false, error: "该成员不存在或已停用，请选择一位在职成员" };
  const 不行 = (离职 ? await 公海分不给话(me, await 权限组织(), toUserId) : await 不能当负责人(toUserId)) ?? (await 回收暂停问题(toUserId, undefined, 离职 ? "管理员交接" : "被动"));
  if (不行) return { ok: false, error: 不行 };
  if (是分线行(h.way)) { // 按地址判线的客户，下面的跨线判定看不出来：直接核接手人的线
    const 人线 = (await 权限组织())?.成员.get(toUserId)?.line;
    const { 线 } = 分线记(h.counts);
    if (!人线) return { ok: false, error: `「${新.name}」还没设业务线，先在设置里补上` };
    if (人线 !== 线) return { ok: false, error: `${新.name}是${人线}线的，不能接${线}这一笔` };
  }
  { // T-0226：改接手人也核已分出只能给销售
    const 非销售 = await 交接分出后只能销售(toUserId, { 客户: 读ids(h.customerIds), 项目: 读ids(h.projectIds), ...(离职 && h.way === "全部" ? { 名下全部: h.fromUserId } : {}) });
    if (非销售) return { ok: false, error: 非销售 };
  }
  const 要核 = 离职 ? null : await 权限组织();
  const 已确认线 = 要核 ? await 旧单跨线(prisma, 要核, toUserId, { fromUserId: h.fromUserId, customerIds: 读ids(h.customerIds), projectIds: 读ids(h.projectIds), lineConfirm: h.lineConfirm }) : [];
  if (已确认线 === null) return { ok: false, error: `${旧单要确认话}，不能改给这位；请撤回，请直属上级重新转让` };
  if (!已确认线.length) { // 1212A-70：改接手人同样不跨业务线
    const 点: { 字?: string; 编号?: string } = {};
    const 跨线 = await 交接跨线问题(toUserId, { 客户: 读ids(h.customerIds), 项目: 是分线行(h.way) ? [] : 读ids(h.projectIds), ...(离职 && h.way === "全部" ? { 名下客户: h.fromUserId } : {}), 还归: h.fromUserId }, undefined, undefined, 点);
    if (跨线) return { ok: false, error: await 点名打过码(跨线, 点, me.id) };
  }
  {
    const 经上级 = 离职 || h.byUserId !== h.fromUserId;
    const 冷 = (离职 && h.way === "全部" ? await 名下冷却问题(h.fromUserId, toUserId, me.id, undefined, 经上级) : null) ?? (await 客户冷却问题(读ids(h.customerIds), toUserId, me.id, undefined, 经上级)) ?? (await 项目冷却问题(读ids(h.projectIds), toUserId, me.id, undefined, 经上级)); // E-926 二
    if (冷) return { ok: false, error: 冷 };
  }
  const r = await 看全部(() => prisma.entHandover.updateMany({ where: { id, status: 待确认, toUserId: h.toUserId, ...(离职 ? {} : { byUserId: me.id }) }, data: { toUserId, ...(离职 && 是人工指定(h.reason) ? { reason: null } : {}) } })); // 人工指定的放行只给当时指定的那位：改给别人就清掉（原因仍在发起时的操作日志里），否则新接手人也照被暂停放行（T-0384 审后改）
  if (r.count !== 1) return { ok: false, error: 已处理 };
  const 原 = await prisma.user.findUnique({ where: { id: h.toUserId }, select: { name: true } });
  const n = 读ids(h.customerIds).length;
  await recordAudit({
    user: me, action: "assign", entity: "Customer", entityId: null,
    ...(离职 ? { action: "handover", entity: "User", entityId: h.fromUserId } : {}),
    summary: 离职
      ? `把离职交接的接手人从「${原?.name ?? h.toUserId}」改成「${新.name}」，等对方确认`
      : `把移交申请（${n} 位客户）的接手人从「${原?.name ?? h.toUserId}」改成「${新.name}」，等对方确认`,
    detail: { 交接: h.id, 改接手人: true, 原接手人: h.toUserId, toUserId, 客户: 读ids(h.customerIds), ...(离职 ? { 项目: 读ids(h.projectIds) } : {}) },
    targets: { entity: "Customer", ids: 读ids(h.customerIds) }, // 1213A-B3：离职交接的日志对象是用户，涉及的客户另记进清单
  });
  // 原接手人：「等你确认」标已读，再说一句不用管了（key 带时间：来回改也每次都说）
  await prisma.entNotice.updateMany({ where: { userId: h.toUserId, dedupeKey: `handover:${h.id}:发起`, readAt: null }, data: { readAt: new Date() } });
  await notify([h.toUserId], { kind: "交接", title: (离职 ? `${me.name} 把离职交接改给了别人，不用确认了` : `${me.name} 把移交申请改给了别人，不用确认了`) + (await 交接客户名(读ids(h.customerIds))), link: "/customers", key: `handover:${h.id}:改走:${Date.now()}` });
  // 新接手人：改回以前收过「等你确认」的那位，把那条重新标未读（唯一键挡着不会再记一条）
  await prisma.entNotice.updateMany({ where: { userId: toUserId, dedupeKey: `handover:${h.id}:发起` }, data: { readAt: null } });
  await 交接通知(me, h.id, "发起");
  刷新();
  revalidatePath("/projects/handover");
  return { ok: true, 客户: 0 };
}

async function 了结一笔(
  me: Awaited<ReturnType<typeof requireUser>>,
  id: string,
  状态: "已撤回" | "已拒收",
  /** 能做 = null，不能 = 那句话 */
  不能: (h: { kind: string; byUserId: string; toUserId: string; fromUserId: string }) => string | null | Promise<string | null>,
  线撤?: { 理由: string },
  拒因?: string,
): Promise<结果> {
  if (!有规矩("移交") || typeof id !== "string" || !id) return { ok: false, error: 已处理 };
  const h = await 看全部(() => prisma.entHandover.findUnique({ where: { id } }));
  if (!h || h.status !== 待确认) return { ok: false, error: 已处理 };
  const 话 = await 不能(h);
  if (话) return { ok: false, error: 话 };
  try {
    if (!(await 看全部(() => 了结(prisma, h.id, 状态, me, !!线撤?.理由)))) return { ok: false, error: 已处理 };
  } catch (e) {
    // 发起后被改成只能看的：说清找谁，别只报一个错误（T-1588）
    if (e instanceof 只读错误) return { ok: false, error: `${e.message}；这笔交接请找总管理或系统管理员${状态 === "已撤回" ? "撤回" : "处理"}` };
    throw e;
  }
  const 人 = new Map((await prisma.user.findMany({ where: { id: { in: [h.fromUserId, h.toUserId] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const n = 读ids(h.customerIds).length;
  await recordAudit({
    user: me, action: h.kind === "离职" ? "deactivate" : "assign", entity: h.kind === "离职" ? "User" : "Customer", entityId: h.kind === "离职" ? h.fromUserId : null,
    ...(h.kind === "离职" ? {} : { targets: { ids: 读ids(h.customerIds) } }),
    summary: `${状态 === "已撤回" ? "撤回" : "拒收"}了「${人.get(h.fromUserId) ?? h.fromUserId}」交给「${人.get(h.toUserId) ?? h.toUserId}」的${h.kind}交接（${h.kind === "离职" ? 离职段(读个数(h.counts)) || "名下剩下的" : `${n} 位客户`}），数据留在原负责人名下`,
    detail: { 交接: h.id, kind: h.kind, 状态, fromUserId: h.fromUserId, toUserId: h.toUserId, 客户: 读ids(h.customerIds), ...(线撤?.理由 ? { 条线总管理撤回: true, 操作人身份: "条线总管理", 理由: 线撤.理由, 发起人: h.byUserId } : {}), ...(拒因 ? { 原因: 拒因 } : {}) },
  });
  if (线撤?.理由) {
    // 条线总管理撤回：发起人和接手方都收一条带理由的通知（不再另发通用的「已撤回」，免得接手方收两条）
    const 发 = (await prisma.user.findUnique({ where: { id: h.byUserId }, select: { name: true } }))?.name ?? "发起人";
    await notify([h.byUserId, h.toUserId].filter((u) => u !== me.id), {
      kind: "交接", title: `转让交接被条线总管理撤回：${人.get(h.fromUserId) ?? "原负责人"} → ${人.get(h.toUserId) ?? "接手人"}${await 交接客户名(读ids(h.customerIds))}`,
      body: `${me.name} 撤回了 ${发} 发起的这笔转让交接（${n} 位客户），客户仍归 ${人.get(h.fromUserId) ?? "原负责人"}。理由：${线撤.理由}`,
      link: "/customers", key: `line-withdraw-handover:${h.id}`,
    }).catch((e) => console.warn("[通知] 撤回交接没发出：", e));
  } else await 交接通知(me, h.id, 状态, undefined, undefined, undefined, 拒因);
  刷新();
  revalidatePath("/projects/handover");
  return { ok: true, 客户: 0 };
}
