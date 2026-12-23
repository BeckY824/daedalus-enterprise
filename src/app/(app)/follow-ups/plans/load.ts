import { scheduleValue, calendarDay } from "@/lib/schedule-date";
import { prisma, defaultClient } from "@/lib/prisma";
import { 限定的我 } from "@/lib/team-scope";
import { 计划页收窄 } from "./plan-scope";
import { 缓存着 } from "@/lib/home-cache";
import { 带过来的客户 } from "@/lib/options";
import { 取计划页 } from "@/lib/plans-page";
import { 压轻 } from "@/lib/plans-light";
import { 读每组 } from "@/lib/plans-groups";
import { 下一步有效时刻, 下一步墙钟, 进行中有下一步 } from "@/lib/project/next-step-time";
import { 分段查 } from "@/lib/sql-chunk";
import { 北京今天零点 } from "@/lib/roster-week";
import { 能改项目下一步时间 } from "@/lib/project/db";
import { 权限组织 } from "@/lib/enterprise/org";
import { 是系统管理员, 只读角色, 只看的人, 只看某人要改话 } from "@/lib/enterprise/permissions";
import { 别线计划们 } from "@/lib/enterprise/pool-line-ai";
import { 别线内容不显示 } from "@/lib/enterprise/pool-line-view";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 企业版 } from "@/lib/enterprise/switch";
import { 名下事项够不着 } from "@/lib/enterprise/follow-perm";
import { 市场进不了详情的 } from "@/lib/enterprise/market-view-db";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";
import { 带回访去处 } from "@/lib/project/after-sale-plan-link";

import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码, 公海文字打码 } from "@/lib/enterprise/phone-mask";

import type { ComponentProps } from "react";
import type { requireUser } from "@/lib/auth";
import type PlansView from "./PlansView";

/** 跟进计划页 / 客户页右侧抽屉共用的取数（抽屉走 plans-drawer-actions.ts）。可见范围、口径与整页完全一致；两个函数型 prop（存下一步、补详情）不能跨服务端动作返回，由调用方补 */
export type 计划页属性 = Omit<ComponentProps<typeof PlansView>, "存下一步" | "补详情">;
export type 计划页参数 = { customer?: string; new?: string; scope?: string; n?: string };

export async function 取计划页属性(me: Awaited<ReturnType<typeof requireUser>>, sp: 计划页参数): Promise<计划页属性> {
  const 每组 = 读每组(sp.n);
  // E-1218：项目组员（不是客户负责人 / 项目负责人）在计划页只放自己名下的；别人建的他到客户页只读看
  const 组员收窄 = await 计划页收窄(me);
  const 收窄 = 组员收窄 ? { AND: [组员收窄] } : {};

  // Fetch team and personal windows separately: a busy team must not push my history out.
  const 已完成上限 = 200;
  const completedPlans = (ownerId?: string) => prisma.followPlan.findMany({
    where: { done: true, ...收窄, ...(ownerId ? { ownerId } : {}) },
    orderBy: [{ doneAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
    take: 已完成上限,
    include: { customer: { select: { ...显名列, pool: { select: { customerId: true } } } }, owner: { select: { id: true, name: true } } },
  });
  const completedTasks = (ownerId?: string) => prisma.task.findMany({
    where: { done: true, ...收窄, ...(ownerId ? { ownerId } : {}) },
    orderBy: [{ doneAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
    take: 已完成上限,
    include: { customer: { select: { ...显名列, pool: { select: { customerId: true } } } }, owner: { select: { id: true, name: true } } },
  });
  /*
    团队那份没取满 200 条 = 看得到的已完成全在里面了；「我的」那份（ownerId = 我）的条件只比团队那份多一个 ownerId，
    走同一个按范围收窄的 prisma，取到的必然是团队那份的子集，不用再查一次（11-14：业务员每次省两句带可见范围的查询）。
    取满了才另查「我的」，免得忙的团队把我自己的挤出去
  */
  const 团队和我的 = async <T,>(取: (ownerId?: string) => Promise<T[]>): Promise<[T[], T[]]> => {
    const 团队 = await 取();
    return [团队, 团队.length < 已完成上限 ? [] : await 取(me.id)];
  };
  // 企业版：项目上填的下一步时间一起摆进来（只读，标「来自项目」）。进行中、不在公海的；看得到哪些项目跟着按团队范围收窄的 prisma
  const 是企业版 = 企业版();
  /*
    T-0615：原来按 nextStepAt 升序 take 500、没有下界，c2 上逾期约 420 且还在涨，全量可见的角色只看到最老的约 500 条，本周到期的被截掉。
    现在与客户名单「本周要跟」（F-085）同排序：北京今天 00:00 起按时间升序在前（最快到期的先摆），逾期按时间降序在后（最近逾期的先摆），两段各取 项目下一步每段上限。
    上限依据：c2 进行中有下一步约 1,500（逾期约 420 + 今起约 1,080），页面每行还要查一次可见性 / 链接，所以每段 600（共 ≤1,200 行，比原来 500 多约 700 行读；整表 1,500 都读才是上限）；
    超出时页面写总数（项目下一步总数 = 带范围的 count，只在某一段取满时才多问一句）。库里北京 00:00 的老数据与当天 08:30 同日，按日历日分组不受影响
  */
  const 项目下一步每段上限 = 600;
  let 项目总数: number | undefined;
  const 项目下一步们 = async () => {
    if (!是企业版) return [];
    const 零点 = 北京今天零点(new Date());
    // P-看-03 只说个人视角不含公海：「我的」范围（及红数）排除客户在公海的项目；团队 / 全部范围保留，项目名与下一步文字按公海口径打码（联动-B）
    const 基 = { ...进行中有下一步 };
    // 只扫一遍库：先轻取「进行中有下一步」的 id / 时间 / 负责人（c2 约 1,500 行；nextStepAt 没有索引，原来 4 句各扫一遍全表），在内存里分两段并各取上限，再按 id 取详情（主键）
    const 轻 = await prisma.project.findMany({ where: 基, select: { id: true, nextStepAt: true, ownerId: true, customer: { select: { pool: { select: { customerId: true } } } } } });
    const 比 = (序: 1 | -1) => (x: { id: string; nextStepAt: Date | null }, y: { id: string; nextStepAt: Date | null }) =>
      序 * ((x.nextStepAt!.getTime() - y.nextStepAt!.getTime()) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const 分段 = (行: typeof 轻) => ({ 今起: 行.filter((r) => r.nextStepAt!.getTime() >= 零点.getTime()).sort(比(1)), 逾期: 行.filter((r) => r.nextStepAt!.getTime() < 零点.getTime()).sort(比(-1)) });
    const 全 = 分段(轻), 我 = 分段(轻.filter((r) => r.ownerId === me.id));
    const 详情 = (ids: string[]) => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, nextStepAt: true, nextStepText: true, ownerId: true, customer: { select: { pool: { select: { customerId: true } } } } } }));
    // 「我的」排公海：轻取时带上公海标记，先在内存里选出两组各段上限（全员 / 我的），合并去重后一次分段取详情（不再把我名下全部项目详情都取出）
    const 我不公海 = (段: typeof 轻) => 段.filter((r) => !r.customer.pool).slice(0, 项目下一步每段上限);
    const 全选 = [...全.今起.slice(0, 项目下一步每段上限), ...全.逾期.slice(0, 项目下一步每段上限)];
    const 已有 = new Set(全选.map((r) => r.id));
    const 我选 = [...我不公海(我.今起), ...我不公海(我.逾期)].filter((r) => !已有.has(r.id));
    const 详情们 = new Map((await 详情([...全选, ...我选].map((r) => r.id))).map((r) => [r.id, r]));
    // 轻取与取详情之间项目被删：详情缺的行直接不出现（不抛错）
    const rows = [...全选, ...我选].flatMap((r) => { const d = 详情们.get(r.id); return d ? [d] : []; });
    if (全.今起.length >= 项目下一步每段上限 || 全.逾期.length >= 项目下一步每段上限) 项目总数 = 轻.length;
    const 名 = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.ownerId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    // 查询已保证没结局；在公海的带标记，页面「我的」范围滤掉、团队范围打码。一页一次问组织和切换视图，行内同步算，不按行查库
    const [进不了, 链, 跳过, org] = await Promise.all([市场进不了详情的(me.id, rows.map((r) => r.id)), 项目链接们(me, rows.map((r) => r.id)), 视图中跳过(), 权限组织()]);
    return rows.map((r) => ({
      key: `project:${r.id}`, id: r.id, 项目名: 公海文字打码(r.name, !!r.customer.pool), 下一步: 公海文字打码(r.nextStepText, !!r.customer.pool), 在公海: !!r.customer.pool, 时间: calendarDay(r.nextStepAt!), 有效时刻: 下一步有效时刻(r.nextStepAt)!.toISOString(),
      墙钟: 下一步墙钟(r.nextStepAt), 能改下一步: !跳过 && 能改项目下一步时间(me, { ownerId: r.ownerId, pooledAt: null, result: null }, org),
      ownerId: r.ownerId, ownerName: 名.get(r.ownerId) ?? "已不在的成员", 进不了: 进不了.has(r.id), 地址: 链.get(r.id),
    }));
  };
  // T-0615：先单独读一次组织（带出已结项转手 = 轻指纹两句并写缓存），再并发其余；否则下面几路并发读者缓存没写就各算一遍指纹（冷开多花约 1 s）
  await 权限组织();
  const [{ plans, tasks, 轻, 负责人 }, [teamPlans, myPlans], [teamTasks, myTasks], 预选客户, 项目下一步, 够不着] = await Promise.all([
    // 不限定（老板、个人版、企业版没开按组织看）时轻列表走短时缓存（lib/plans-page.ts）
    (async () => 取计划页(prisma, 每组, me.id, (await 限定的我(defaultClient)) ? undefined : 缓存着, 组员收窄))(),
    团队和我的(completedPlans), 团队和我的(completedTasks),
    带过来的客户(sp.customer),
    项目下一步们(),
    名下事项够不着(me),
  ]);
  const 当前组织 = await 权限组织();
  const 我是系统管理员 = 是系统管理员(me, 当前组织);

  // 轻列表按列压紧再给页面（lib/plans-light.ts）：企业版 1.5 万条时页面小一半；压不了的照原样给
  const 紧 = 轻 && 负责人 ? 压轻(轻, 负责人) : null;
  // 回访计划（E-283 第 3 条）：核得过的带 回访去，行上的客户名点了去那个交付结清项目（lib/project/after-sale-plan-link.ts）
  // 同事挂在别线公海项目上的计划（T-0803）：行和条数不变，主题不给
  const 别线计划 = await 别线计划们(me, [...plans, ...teamPlans]);
  const 计划们 = (await 带回访去处(me, plans)).map((p) => (别线计划.has(p.id) ? { ...p, subject: 别线内容不显示 } : p));

  return {
    meId: me.id,
    我是系统管理员,
    只能看: 是企业版 && 只读角色(me, 当前组织),
    新建挡话: 是企业版 && 只看的人(当前组织, me.id) ? 只看某人要改话 : undefined,
    公海事项锁: 是企业版,
    预选客户,
    直接新建: sp.new === "1",
    全员: sp.scope === "all",
    只看我的: sp.scope === "mine",
    plans: 计划们,
    tasks,
    项目下一步,
    ...(项目总数 !== undefined && 项目总数 > 项目下一步.length ? { 项目下一步总数: 项目总数 } : {}),
    进不了的客户: 够不着.进不了,
    改不了的客户: 够不着.改不了,
    我负责项目的客户: 够不着.我负责项目的客户,
    ...(轻 ? { ...(紧 ? { 紧 } : { 轻, 负责人 }), 每组 } : {}),
    done: [
        ...[...new Map([...teamPlans, ...myPlans].map(p => [p.id, p])).values()].map((p) => ({
          key: `plan:${p.id}`,
          kind: "plan" as const,
          标题: 别线计划.has(p.id) ? 别线内容不显示 : p.subject,
          方式: p.method,
          计划时间: scheduleValue(p.plannedAt, p.plannedOn)!,
          完成时间: p.doneAt?.toISOString() ?? null,
          customerId: p.customer.id,
          customerName: 公海名打码(客户显名(p.customer), !!p.customer.pool),
          ownerId: p.owner.id,
          ownerName: p.owner.name,
        })),
        ...[...new Map([...teamTasks, ...myTasks].map(t => [t.id, t])).values()].map((t) => ({
          key: `task:${t.id}`,
          kind: "task" as const,
          标题: t.title,
          方式: undefined,
          计划时间: scheduleValue(t.dueAt, t.dueOn),
          完成时间: t.doneAt?.toISOString() ?? null,
          customerId: t.customer.id,
          customerName: 公海名打码(客户显名(t.customer), !!t.customer.pool),
          ownerId: t.owner.id,
          ownerName: t.owner.name,
        })),
      ].sort((a, b) => (b.完成时间 ?? "").localeCompare(a.完成时间 ?? "") || a.key.localeCompare(b.key)),
  };
}
