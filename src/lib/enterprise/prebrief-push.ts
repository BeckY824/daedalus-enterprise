/**
 * 见客户前 1 小时提醒（T-0738，付费、默认关）：排了跟进计划、方式是见面 / 线上会议、填了钟点的，开会前 1 小时给计划本人发一条，
 * 点开到项目页（上面就是现有「战前速览」钮）。推送时不生成、不花 AI 次数。没填钟点、客户在公海、停用的人、没有进行中项目、本人打不开 = 不发。
 * 过了开始时间不补；打开那一刻已经过了提醒点的不补。改了时间键跟着变，到点再发一次。不看夜间、周末、接收设置（跟会议时间走）。
 * 站内逐条；飞书走 digest-round（同一人同一轮 1 条），单独一条时发原文。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { getSetting, setSetting } from "@/lib/settings";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 还在走 } from "@/lib/project-core/pending-claim-db";
import { 创建人只读看带豁免 } from "@/lib/biz-core/pool-owner";
import { 项目页去向 } from "@/lib/biz-core/project-page-where";
import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 带已加入, 权限项目选 } from "@/lib/biz-core/permissions";
import { 权限组织 } from "@/lib/biz-core/org";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 记或发, 列项, type 汇总种 } from "./digest-round";
import { 分段查 } from "@/lib/sql-chunk";

export const 见面提醒kind = "见面提醒";
export const 见面提醒起点key = "enterprise.prebrief_push.since";
export const 见面提前分钟 = 60;
/** 表单常用的两种 + 沟通方式字典里当面的三种；手填的别的字不认 */
export const 见面方式们 = ["上门拜访", "线上会议", "线下拜访", "客户来访", "展会面聊"];

/** 本开关和战前速览都开着才发（速览关着，点开没东西可看） */
export const 见面提醒开着 = (): boolean => 新功能开着(能力表.见面提醒) && 新功能开着(能力表.战前速览);

type 收件人 = { id: string; name: string; email: string; role: string; title: string; avatar: string | null };

const 见面汇总种: 汇总种 = {
  种: "见面提醒",
  kind: 见面提醒kind,
  文: (条们, 数) => ({ 标题: `见面提醒 ${数} 条`, 正文: 列项(条们).join("\n"), 链接: "/dashboard" }),
  类行: (条们, 数) => `见面提醒 ${数} 条：${列项(条们).join("；")}`,
  // 条名以钟点开头，钟上按开会时间从早到晚攒，头一条就是最近一场
  题首: (条们) => `${条们[0].名.slice(0, 5)} 有见面`,
};

/** 这位此刻点开项目页能看到「战前速览」钮（口径同生成动作 lib/agent/prebrief.ts） */
async function 能速览(me: 收件人, projectId: string, customerId: string): Promise<boolean> {
  return 以谁的身份(me.id, async () => {
    const 去 = await 项目页去向(me, projectId);
    if (去.种 !== "客户页" && 去.种 !== "留") return false;
    const 权限行 = await prisma.project.findUnique({ where: { id: projectId }, select: 权限项目选 });
    if (!权限行) return false;
    if (await 创建人只读看带豁免(prisma, me, 带已加入({ ...权限行, id: projectId }), await 权限组织())) return false;
    return (await 看得到的客户([customerId])).has(customerId);
  });
}

/** 挂在夜扫那个每分钟的钟上。开关关着清掉起点；开着而没记起点（含脚本直接写库打开的）= 这一遍记下。返回新发几条 */
export async function 钟上见面提醒(现在: Date = new Date()): Promise<number> {
  const 存 = await getSetting<string>(见面提醒起点key);
  if (!见面提醒开着()) {
    if (存 && !(await 视图中跳过())) await setSetting(见面提醒起点key, "");
    记夜扫没跑("见面提醒");
    return 0;
  }
  if (await 视图中跳过()) { 记夜扫没跑("见面提醒"); return 0; }
  const 起 = 存 ? new Date(存) : 现在;
  if (!存) await setSetting(见面提醒起点key, 现在.toISOString());

  const 提前 = 见面提前分钟 * 60_000;
  const 计划们 = (await 看全部(() =>
    分段查(见面方式们, (段) => prisma.followPlan.findMany({ where: { method: { in: 段 }, done: false,
        plannedHasTime: true,
        plannedAt: { gt: 现在, gte: new Date(起.getTime() + 提前), lte: new Date(现在.getTime() + 提前) },
        customer: { pool: null, deletedAt: null },
        owner: { active: true },
      },
      select: {
        id: true, plannedAt: true, method: true, projectId: true, customerId: true,
        customer: { select: 显名列 },
        owner: { select: { id: true, name: true, email: true, role: true, title: true, avatar: true } },
      },
      orderBy: [{ plannedAt: "asc" }, { id: "asc" }],
    })),
  )).sort((a, b) => a.plannedAt.getTime() - b.plannedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const 键 = (p: (typeof 计划们)[number]) => `prebrief:${p.id}:${p.plannedAt.getTime()}`;
  // 发过的先跳过，不再每分钟重判权限
  const 已发 = new Set(
    // 两个 in 同在一句：各按 400 一段，合起来不过 999
    (await 分段查([...new Set(计划们.map((p) => p.owner.id))], (人段) => 分段查(计划们.map(键), (段) => prisma.entNotice.findMany({ where: { userId: { in: 人段 }, dedupeKey: { in: 段 } }, select: { userId: true, dedupeKey: true } }), { 每段: 400 }), { 每段: 400 })).map((n) => `${n.userId}\n${n.dedupeKey}`),
  );
  let 发了 = 0;
  for (const p of 计划们) {
    if (已发.has(`${p.owner.id}\n${键(p)}`)) continue;
    // 一条出错只记日志，后面的照发
    try {
      const 项目 = await 看全部(async () => {
        const 在走 = { ...还在走, customerId: p.customerId };
        const 指定 = p.projectId ? await prisma.project.findFirst({ where: { ...在走, id: p.projectId }, select: { id: true } }) : null;
        return 指定 ?? prisma.project.findFirst({ where: { ...在走, ownerId: p.owner.id }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], select: { id: true } });
      });
      if (!项目 || !(await 能速览({ ...p.owner, title: p.owner.title ?? "" }, 项目.id, p.customerId))) continue;
      // 停机、迟建的计划进窗口时离开会不足 1 小时：照实写还剩几分钟
      const 分 = Math.ceil((p.plannedAt.getTime() - 现在.getTime()) / 60_000);
      const 多久 = 分 >= 见面提前分钟 - 5 ? "1 小时后" : `${分} 分钟后`;
      const 钟点 = 时刻转北京墙钟(p.plannedAt)!.slice(11);
      const 见谁 = `和${客户显名(p.customer)}的${p.method}`;
      发了 += await 记或发([p.owner.id], 见面汇总种, `${钟点} ${见谁}`, {
        kind: 见面提醒kind,
        title: `${多久}（${钟点}）${见谁}`,
        body: "点开项目，用「战前速览」看一眼",
        link: `/projects/${项目.id}`,
        key: 键(p),
      });
    } catch (e) {
      console.error(`[见面提醒] 跟进计划 ${p.id} 出错，下一遍再试`, e);
    }
  }
  return 发了;
}
