"use server";

/**
 * 企业版「交接中」（2026-10-26，测试清单 D10）：接手人确认 / 拒收，发起人或总管理撤回，客户页顶上列出等确认的交接。
 * 发起见 projects/handover/actions.ts（离职交接，11-13 起交一位客户 / 交一个项目 / 全部交给都要接手人确认）和 customers/actions.ts assignSalesOwner（转让），
 * 规矩见 lib/enterprise/handover-db.ts。
 * 不是企业版一律什么都不做：列表回空，确认 / 撤回 / 拒收回错
 */
import type { Prisma } from "@/generated/prisma";
import { 离职会跳过, 离职说, 离职确认说明, 读个数, 列几位 } from "@/lib/enterprise/handover-will-skip";
import { 客户冷却问题, 项目冷却问题, 名下冷却问题 } from "@/lib/biz-core/return-cooldown-db";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 看全部, 只读错误 } from "@/lib/team-scope";
import { 名字打码器, 点名打过码 } from "@/lib/biz-core/name-mask";
import { 有规矩 } from "@/lib/house-rules";
import { 交接分出后只能销售 } from "@/lib/biz-core/owner-sales-only";
import { 交接跨线挡 } from "@/lib/enterprise/handover-line-confirm";
import { 选过线了, 选过线不能换话 } from "@/lib/enterprise/handover-line-chosen";
import { 两边都做 } from "@/lib/biz-core/owner-same-line-core";
import { 改接手确认线, 旧单要确认话 } from "@/lib/enterprise/cross-line-transfer";
import { 权限组织 } from "@/lib/biz-core/org";
import { 条线的线 } from "@/lib/biz-core/line-viewer";
import { 拒绝原因上限 } from "@/lib/enterprise/merge-request-words";
import { 线撤交接不能, 本线停用成员, 理由上限 } from "@/lib/enterprise/line-withdraw";
import { 算市场转客户 } from "@/lib/enterprise/market-transfer";
import { 待审核, 在路上条件, 待确认, 已作废, 了结, 读ids, 能撤回别人的交接, 是分线行, 分线记, type 交接种类 } from "@/lib/biz-core/handover-db";
import { 我相关的交接, 等我接的, 我发起在等的 } from "@/lib/biz-core/handover-mine";
import { 离职段, 能交接 } from "@/lib/enterprise/offboard-handover";
import { 公海分不给话 } from "@/lib/biz-core/permissions";
import { 是项目单, 移交几个, 移交名单, 移交审计, 移交物, 移交落点 } from "@/lib/biz-core/handover-object";
import { 发起时审核人, 审核通知, 自己转不另审 } from "@/lib/enterprise/handover-review";
import { 移交作废天数, 移交作废说法, 移交预告键 } from "@/lib/enterprise/handover-expire";
import { 交接通知 } from "@/lib/enterprise/notice-sources"; import { 交接客户名 } from "@/lib/enterprise/handover-names";
import { 不能当负责人 } from "@/lib/enterprise/owners";
import { 回收暂停问题 } from "@/lib/enterprise/recycle-cap";
import { 是人工指定 } from "@/lib/enterprise/leave-manual-assign";
import { notify } from "@/lib/enterprise/notify";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 分段查 } from "@/lib/sql-chunk";
import { 接手, 刷新, 已处理, type 结果 } from "@/actions/handover-accept";
export type { 接手名单 } from "@/lib/enterprise/handover-taken-list";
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
  /** 单独转项目的单（T-1777）：交的是哪几个项目；客户的单不带 */
  项目们?: string[];
  /** T-1363：离职交接待确认、有客户已转走或进了公海（确认时会跳过） */
  有会跳过?: boolean;
  createdAt: string;
  我能确认: boolean;
  我能撤回: boolean;
  /** 申请移交的发起人本人：可以改接手人（X-46 ⑥）；接手人 id 给下拉排除当前那位 */
  我能改接手人: boolean;
  /** 离职交接发起时已经逐处选过业务线：选的是给原来那位的，不能换人，只能撤回重交 */
  选过线?: boolean;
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
    const 其余条件 = { OR: [{ status: 在路上条件, toUserId: { not: me.id } }, { status: 待审核, toUserId: me.id, byUserId: me.id }, 作废的] };
    // 停用作废、上级直接转走作废的另发过通知（T-1220、T-1777），不列进来冒充「超时作废」
    const 停用作废的 = (h: { status: string; counts: string }) => h.status === 已作废 && (h.counts.includes("停用作废") || h.counts.includes("直转作废"));
    const 查 = (where: Prisma.EntHandoverWhereInput, take?: number) => prisma.entHandover.findMany({ where, orderBy: { createdAt: "desc" }, ...(take ? { take } : {}) });
    // 别人这两样都只沾自己，和审核那三组合成一句取回来再分（handover-mine.ts）；管理员那支是全库的，要在库里截 50 条，还分两句
    const [给我的, 其余] = 管
      ? [await 查(给我条件), (await 查(其余条件, 50)).filter((h) => !停用作废的(h))]
      : await 我相关的交接(me.id).then((们) => [们.filter((h) => 等我接的(h, me.id)), 们.filter((h) => 我发起在等的(h, me.id) && !停用作废的(h)).slice(0, 50)]);
    // 条线总管理（P-转-59）：本线同事发起的待生效转让交接也列出来，可撤回（理由必填）
    const 线 = !管 && org ? 条线的线(org, me.id) : null;
    const 本线待生效 = 线
      ? (await 分段查([...[...org!.成员].filter(([id, m]) => m.line === 线 && id !== me.id).map(([id]) => id), ...(await 本线停用成员(org!, 线))], (段) => prisma.entHandover.findMany({ where: { status: 在路上条件, kind: "转让", toUserId: { not: me.id }, byUserId: { in: 段 } }, orderBy: { createdAt: "desc" }, take: 50 }))).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 50)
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
    const 项目ids = 行.filter((h) => h.kind === "离职" || 是项目单(h)).flatMap((h) => 读ids(h.projectIds).slice(0, 列几位));
    const 项目名 = new Map((await 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customerId: true } }))).map((p) => [p.id, 打.名(p.name, p.customerId)]));
    const 成行 = (h: (typeof 行)[number]): 交接行 => {
      const ids = 现名单(h);
      const 等 = h.status === 待确认;
      const 审中 = h.status === 待审核;
      return {
        id: h.id, kind: h.kind as 交接种类, way: h.way, reason: h.reason,
        从: 人.get(h.fromUserId) ?? "（已删除的成员）", 给: 人.get(h.toUserId) ?? "（已删除的成员）", 发起人: 人.get(h.byUserId) ?? "（已删除的成员）",
        自己的: h.fromUserId === h.byUserId,
        // 转让里市场转给销售的待办、计划不搬（P-转-10）；离职和别的转让都带走。确认时只转不在公海的，这里同样按不在公海判。
        // 转让：名下自己的项目转（同事待分配的照旧跟着；同事在推的 12-22 起不随客户转）；离职：在职同事负责的不动（P-转-14）
        ...(是项目单(h) ? { 项目们: 读ids(h.projectIds).slice(0, 列几位).map((id) => 项目名.get(id)).filter((x): x is string => !!x) } : {}),
        确认说明: 是项目单(h) ? "确认后这些项目，连同原负责人没做完的待办和计划，都转到你名下。" : (h.kind !== "转让"
          ? 离职确认说明(h)
          : org && 算市场转客户(org, { salesOwnerId: h.fromUserId, pool: null }, h.toUserId)
            ? `确认后这些客户和名下的联系人、沟通记录、${项目句.get(h.id)}，都转到你名下；原负责人没做完的待办和计划不转过来，你也能看到。`
            : `确认后这些客户和名下的联系人、沟通记录、${项目句.get(h.id)}，连同原负责人没做完的待办和计划，都转到你名下。`) + (h.kind === "转让" && h.keepInTeam ? "原负责人会留在项目组。" : ""),
        个数: 读个数(h.counts), 客户: ids.slice(0, 列几位).map((id) => 名.get(id)).filter((x): x is string => !!x), 客户总数: ids.length,
        离职说: h.kind === "离职" ? 离职说(h, 名, 项目名, 列序(h), 会跳.get(h.id)) : "",
        ...(会跳.get(h.id)?.size ? { 有会跳过: true } : {}),
        createdAt: h.createdAt.toISOString(),
        我能确认: 等 && h.toUserId === me.id, 我能撤回: (等 || 审中) && (h.kind === "离职" ? 离职能管(h) : h.byUserId === me.id || 管 || 本线待生效.some((x) => x.id === h.id)), 要理由: (等 || 审中) && h.kind === "转让" && h.byUserId !== me.id && !管,
        // 申请移交：发起人本人；离职交接：发起人或总管理（11-13）
        我能改接手人: 等 && (h.kind === "转让" ? h.byUserId === me.id && h.fromUserId === me.id && !是项目单(h) : 离职能管(h)), ...(h.kind === "离职" && 选过线了(h) ? { 选过线: true } : {}), 接手人id: h.toUserId,
        状态: 等 ? 待确认 : 审中 ? 待审核 : 移交作废说法,
      };
    };
    return { 等我确认: 行.filter((h) => h.status === 待确认 && h.toUserId === me.id).map(成行), 我发起的: 行.filter((h) => h.status !== 待确认 || h.toUserId !== me.id).map(成行) };
  });
}

/**
 * 接手人确认：到这时才真转。离职按此刻重新分拣（发起之后他名下又多出、少了的都对得上），给接手人的那半照离职老规矩转；
 * 转让只转此刻还归原负责人的（中间被人改给了别人的不动），名下的活照老规矩一起走（项目只转自己的，同事在推的不随客户转，12-22）。
 * 「待确认 → 已确认」带着条件改，和撤回、拒收同时点只成一个
 */
export async function 确认交接(id: string, 附言?: string): Promise<结果> {
  return 接手(await requireUser(), id, 待确认, undefined, 附言);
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
  if (是项目单(h)) return { ok: false, error: "项目移交不能改接手人，请撤回后重新发起" }; // T-1777
  if (toUserId === h.toUserId) return { ok: false, error: "接手人没变" };
  if (离职 && toUserId === h.fromUserId) return { ok: false, error: "不能交回给离职的成员" };
  if (!离职 && toUserId === me.id) return { ok: false, error: "不能改成自己；不想移交了就撤回申请" };
  if (离职 && 选过线了(h)) return { ok: false, error: 选过线不能换话 }; // T-1752：线是给原来那位选的
  const 新 = await prisma.user.findUnique({ where: { id: toUserId }, select: { name: true, active: true } });
  if (!新?.active) return { ok: false, error: "该成员不存在或已停用，请选择一位在职成员" };
  const 不行 = (离职 ? await 公海分不给话(me, await 权限组织(), toUserId) : await 不能当负责人(toUserId)) ?? (await 回收暂停问题(toUserId, undefined, 离职 ? "管理员交接" : "被动"));
  if (不行) return { ok: false, error: 不行 };
  if (是分线行(h.way)) { // 按地址判线的客户，下面的跨线判定看不出来：直接核接手人的线
    const org = await 权限组织();
    const { 线 } = 分线记(h.counts);
    const 人线 = org && 两边都做(org, toUserId) ? 线 : org?.成员.get(toUserId)?.line;
    if (!人线) return { ok: false, error: `「${新.name}」还没设业务线，先在设置里补上` };
    if (人线 !== 线) return { ok: false, error: `${新.name}是${人线}线的，不能接${线}这一笔` };
  }
  { // T-0226：改接手人也核已分出只能给销售
    const 非销售 = await 交接分出后只能销售(toUserId, { 客户: 读ids(h.customerIds), 项目: 读ids(h.projectIds), ...(离职 && h.way === "全部" ? { 名下全部: h.fromUserId } : {}) });
    if (非销售) return { ok: false, error: 非销售 };
  }
  const 要核 = 离职 ? null : await 权限组织();
  const 已确认线 = 要核 ? await 改接手确认线(prisma, 要核, toUserId, { fromUserId: h.fromUserId, customerIds: 读ids(h.customerIds), projectIds: 读ids(h.projectIds) }) : [];
  if (已确认线 === null) return { ok: false, error: `${旧单要确认话}，不能改给这位；请撤回后重新发起` };
  if (!已确认线.length) { // 1212A-70：改接手人同样不跨业务线
    const 点: { 字?: string; 编号?: string } = {};
    const 跨线 = await 交接跨线挡(toUserId, h.fromUserId, { 客户: 读ids(h.customerIds), 项目: 是分线行(h.way) ? [] : 读ids(h.projectIds), ...(离职 && h.way === "全部" ? { 名下客户: h.fromUserId } : {}), 还归: h.fromUserId }, undefined, undefined, 点);
    if (跨线) return { ok: false, error: await 点名打过码(跨线, 点, me.id) };
  }
  {
    const 经上级 = 离职 || h.byUserId !== h.fromUserId;
    const 冷 = (离职 && h.way === "全部" ? await 名下冷却问题(h.fromUserId, toUserId, me.id, undefined, 经上级) : null) ?? (await 客户冷却问题(读ids(h.customerIds), toUserId, me.id, undefined, 经上级)) ?? (await 项目冷却问题(读ids(h.projectIds), toUserId, me.id, undefined, 经上级)); // E-926 二
    if (冷) return { ok: false, error: 冷 };
  }
  // T-1752：上级批的是原来那位，换人要重新审。reviewedAt 先记此刻 = 这一轮从现在起算 7 天，审过时再盖成审核那一刻
  const 要审 = !!要核 && !自己转不另审(要核, me.id);
  const 重审 = 要审 ? { status: 待审核, reviewerId: 发起时审核人(要核!, me.id), reviewedAt: new Date() } : {};
  const r = await 看全部(() => prisma.entHandover.updateMany({ where: { id, status: 待确认, toUserId: h.toUserId, ...(离职 ? { lineConfirm: h.lineConfirm } : { byUserId: me.id }) }, data: { toUserId, ...重审, ...(要核 && !已确认线.length ? { lineConfirm: null } : {}), ...(离职 && 是人工指定(h.reason) ? { reason: null } : {}) } })); // 人工指定的放行只给当时指定的那位：改给别人就清掉（原因仍在发起时的操作日志里），否则新接手人也照被暂停放行（T-0384 审后改）
  if (r.count !== 1) return { ok: false, error: 已处理 };
  const 原 = await prisma.user.findUnique({ where: { id: h.toUserId }, select: { name: true } });
  const n = 读ids(h.customerIds).length;
  await recordAudit({
    user: me, action: "assign", entity: "Customer", entityId: null,
    ...(离职 ? { action: "handover", entity: "User", entityId: h.fromUserId } : {}),
    summary: 离职
      ? `把离职交接的接手人从「${原?.name ?? h.toUserId}」改成「${新.name}」，等对方确认`
      : `把移交申请（${n} 位客户）的接手人从「${原?.name ?? h.toUserId}」改成「${新.name}」，${要审 ? "等直属上级重新审核" : "等对方确认"}`,
    detail: { 交接: h.id, 改接手人: true, 原接手人: h.toUserId, toUserId, 客户: 读ids(h.customerIds), ...(离职 ? { 项目: 读ids(h.projectIds) } : {}) },
    targets: { entity: "Customer", ids: 读ids(h.customerIds) }, // 1213A-B3：离职交接的日志对象是用户，涉及的客户另记进清单
  });
  // 原接手人：「等你确认」标已读，再说一句不用管了（key 带时间：来回改也每次都说）
  await prisma.entNotice.updateMany({ where: { userId: h.toUserId, dedupeKey: `handover:${h.id}:发起`, readAt: null }, data: { readAt: new Date() } });
  await notify([h.toUserId], { kind: "交接", title: (离职 ? `${me.name} 把离职交接改给了别人，不用确认了` : `${me.name} 把移交申请改给了别人，不用确认了`) + (await 交接客户名(读ids(h.customerIds))), link: "/customers", key: `handover:${h.id}:改走:${Date.now()}` });
  // 新接手人：改回以前收过「等你确认」的那位，把那条重新标未读（唯一键挡着不会再记一条）
  if (要审) {
    // 上一轮发过的到期预告让开键：重审这一轮重新起算 7 天，到期前照样再预告
    for (const 键 of [移交预告键(h.id), `${移交预告键(h.id)}:审核`]) await prisma.entNotice.updateMany({ where: { dedupeKey: 键 }, data: { dedupeKey: `${键}:换人前:${h.toUserId}:${Date.now()}` } });
    await 审核通知(me, h.id); // 审过了才告诉新接手人
  }
  else {
    await prisma.entNotice.updateMany({ where: { userId: toUserId, dedupeKey: `handover:${h.id}:发起` }, data: { readAt: null } });
    await 交接通知(me, h.id, "发起");
  }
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
  if (!h || (h.status !== 待确认 && !(状态 === "已撤回" && h.status === 待审核))) return { ok: false, error: 已处理 };
  const 话 = await 不能(h);
  if (话) return { ok: false, error: 话 };
  try {
    if (!(await 看全部(() => 了结(prisma, h.id, 状态, me, !!线撤?.理由)))) return { ok: false, error: 已处理 };
  } catch (e) {
    // 发起后被改成只能看的：说清找谁，别只报一个错误（T-1588）
    if (e instanceof 只读错误) return { ok: false, error: `${e.message}；这笔交接请找总管理或系统管理员${状态 === "已撤回" ? "撤回" : "处理"}` };
    throw e;
  }
  // 读和撤回之间审核刚通过的：接手人已经收过「等你确认」，按待确认撤回通知他
  const 原待审 = h.status === 待审核 && (await 看全部(() => prisma.entHandover.findUnique({ where: { id: h.id }, select: { reviewedAt: true } })))?.reviewedAt?.getTime() === h.reviewedAt?.getTime(); // 换过接手人重审的，reviewedAt 本来就有值：比前后有没有变
  const 人 = new Map((await prisma.user.findMany({ where: { id: { in: [h.fromUserId, h.toUserId] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  await recordAudit({
    user: me, action: h.kind === "离职" ? "deactivate" : "assign", entityId: h.kind === "离职" ? h.fromUserId : null,
    ...(h.kind === "离职" ? { entity: "User" as const } : 移交审计(h)),
    summary: `${状态 === "已撤回" ? "撤回" : "拒收"}了「${人.get(h.fromUserId) ?? h.fromUserId}」交给「${人.get(h.toUserId) ?? h.toUserId}」的${h.kind}交接（${h.kind === "离职" ? 离职段(读个数(h.counts)) || "名下剩下的" : 移交几个(h)}），数据留在原负责人名下`,
    detail: { 交接: h.id, kind: h.kind, 状态, fromUserId: h.fromUserId, toUserId: h.toUserId, ...移交名单(h), ...(线撤?.理由 ? { 条线总管理撤回: true, 操作人身份: "条线总管理", 理由: 线撤.理由, 发起人: h.byUserId } : {}), ...(拒因 ? { 原因: 拒因 } : {}) },
  });
  if (线撤?.理由) {
    // 条线总管理撤回：发起人和接手方都收一条带理由的通知（不再另发通用的「已撤回」，免得接手方收两条）
    const 发 = (await prisma.user.findUnique({ where: { id: h.byUserId }, select: { name: true } }))?.name ?? "发起人";
    await notify([h.byUserId, h.toUserId].filter((u) => u !== me.id), {
      kind: "交接", title: `转让交接被条线总管理撤回：${人.get(h.fromUserId) ?? "原负责人"} → ${人.get(h.toUserId) ?? "接手人"}${await 交接客户名(读ids(h.customerIds))}`,
      body: `${me.name} 撤回了 ${发} 发起的这笔转让交接（${移交几个(h)}），${移交物(h)}仍归 ${人.get(h.fromUserId) ?? "原负责人"}。理由：${线撤.理由}`,
      link: 移交落点(h, null), key: `line-withdraw-handover:${h.id}`,
    }).catch((e) => console.warn("[通知] 撤回交接没发出：", e));
  } else await 交接通知(me, h.id, 状态, undefined, undefined, undefined, 拒因, 原待审);
  刷新();
  revalidatePath("/projects/handover");
  return { ok: true, 客户: 0 };
}
