/**
 * 名单分组提速（12-25）：新取法和改前逐位相同。随机造几百位客户（固定种子、固定时钟），「改前」那套原样抄在下面当标准答案，
 * 比归组、组内次序、各组计数——含筛选、几种权限范围、一组超过 50 位、客户回收开和关。
 * 「暂未跟进」现负责人记没记过沟通两种写法（lib/project/home-cards.ts 的条件和 SQL）也靠这里对拍
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 默认三态规则, 默认组织规则 } from "@/lib/project-core/org-rules";
import { 加天, 三态扫过键 } from "@/lib/biz-core/tri-state";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { beijingDay } from "@/lib/business-clock";
import { 分段查 } from "@/lib/sql-chunk";
import { 客户筛选条件 } from "@/lib/enterprise/customer-list-query";
import { 首页卡条件, 在推 } from "@/lib/project-core/home-cards";
import { 首页卡范围, 将回公海的客户们 } from "@/lib/enterprise/home-cards-db"; import { 首页卡的人, 暂未跟进负责人们 } from "@/lib/biz-core/home-card-people";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 补建批次, 历史分析来源, 仅记录用来源 } from "@/lib/project-core/system-created";
import { 归组, 跟进组们, type 跟进组 } from "@/lib/biz-core/roster-groups";
import { 组尺, 认组, 数各组, 分组取数, 每组上限 } from "@/app/(app)/@pane/roster-group";

// —— 改前的取法（312dda9def 的 roster-group.ts，原样） ——
async function 旧尺(me: { id: string; role: string }) {
  const [规则们, 圈, 圈的人, 回收] = await Promise.all([生效组织规则(), 首页卡范围(me), 首页卡的人(me), 将回公海的客户们(me)]);
  const 字典 = 字典of(true, 规则们.阶段.出口叫法);
  const 负责人们 = await 暂未跟进负责人们(圈的人);
  const 项目 = (条件: Prisma.ProjectWhereInput): Prisma.ProjectWhereInput => ({ AND: [条件, { deletedAt: null }, ...(圈 ? [圈] : [])] });
  const 重点: Prisma.CustomerWhereInput = { projects: { some: 项目(首页卡条件("key", 规则们, 字典)) } };
  const 没聊: Prisma.CustomerWhereInput = {
    OR: [
      { projects: { some: 项目(首页卡条件("no-follow", 规则们, 字典, undefined, 负责人们)) } },
      { followUps: { none: { deletedAt: null } }, projects: { none: { ...在推, deletedAt: null } } },
    ],
  };
  return { 回收ids: 回收.开 ? 回收.匹配.map((m) => m.id) : [], 重点, 没聊 };
}
type 旧尺 = Awaited<ReturnType<typeof 旧尺>>;
const 筛 = async (ids: readonly string[], where: Prisma.CustomerWhereInput): Promise<string[]> =>
  (await 分段查(ids, (段) => prisma.customer.findMany({ where: { AND: [where, { id: { in: 段 } }] }, select: { id: true } }), { 保序: (r) => r.id })).map((r) => r.id);
async function 旧认组(尺: 旧尺, ids: readonly string[]) {
  const 回收 = new Set(尺.回收ids);
  const [重点, 没聊] = await Promise.all([筛(ids, 尺.重点), 筛(ids, 尺.没聊)]).then((x) => x.map((a) => new Set(a)));
  return new Map(ids.map((id) => [id, 归组(id, 回收, 重点, 没聊)]));
}
async function 旧分组(尺: 旧尺, 底: Prisma.CustomerWhereInput, 总: number, orderBy: Prisma.CustomerOrderByWithRelationInput[]) {
  const select = { id: true } as const;
  const 回收 = await 筛(尺.回收ids, 底);
  const 回收集 = new Set(回收);
  const [回收里重点, 回收里没聊] = await Promise.all([筛(回收, 尺.重点), 筛(回收, 尺.没聊)]);
  const 回收里重点集 = new Set(回收里重点);
  const 重点where: Prisma.CustomerWhereInput = { AND: [底, 尺.重点] };
  const 没聊where: Prisma.CustomerWhereInput = { AND: [底, 尺.没聊, { NOT: 尺.重点 }] };
  const 其他where: Prisma.CustomerWhereInput = { AND: [底, { NOT: 尺.重点 }, { NOT: 尺.没聊 }] };
  const 取 = (where: Prisma.CustomerWhereInput) => prisma.customer.findMany({ where, orderBy, take: 每组上限 + 回收.length, select });
  const [重点数, 没聊数, 重点行, 没聊行, 其他行] = await Promise.all([
    prisma.customer.count({ where: 重点where }), prisma.customer.count({ where: 没聊where }), 取(重点where), 取(没聊where), 取(其他where),
  ]);
  const n重点 = 重点数 - 回收里重点.length;
  const n没聊 = 没聊数 - 回收里没聊.filter((id) => !回收里重点集.has(id)).length;
  const 不在回收 = (行: { id: string }[]) => 行.filter((r) => !回收集.has(r.id)).slice(0, 每组上限).map((r) => r.id);
  const 们: Record<跟进组, { n: number; ids: string[] }> = {
    "重点推进": { n: n重点, ids: 不在回收(重点行) },
    "还没聊上": { n: n没聊, ids: 不在回收(没聊行) },
    "3 天内回公海": { n: 回收.length, ids: 回收.slice(0, 每组上限) },
    "其他": { n: Math.max(0, 总 - 回收.length - n重点 - n没聊), ids: 不在回收(其他行) },
  };
  return 跟进组们.flatMap((s) => (们[s].ids.length ? [{ s, ...们[s] }] : []));
}

// —— 造数 ——
const 固定毫秒 = 946_692_000_000; // UTC 02 点 = 北京 10 点
const 天 = 86_400_000;
const 人 = {} as Record<"总" | "经理" | "甲" | "乙" | "丙", { id: string; role: string }>;
let 今天: string;

let 种 = 20261225;
const 随 = () => { 种 = (种 * 1103515245 + 12345) % 2147483648; return 种 / 2147483648; };
const 中 = (p: number) => 随() < p;
const 挑 = <T,>(xs: readonly T[]) => xs[Math.floor(随() * xs.length)];

async function 造数() {
  const 主们 = [人.总.id, 人.经理.id, 人.甲.id, 人.乙.id, 人.丙.id];
  const 客: Prisma.CustomerCreateManyInput[] = [];
  const 项: Prisma.ProjectCreateManyInput[] = [];
  const 沟: Prisma.FollowUpCreateManyInput[] = [];
  const 挂: Prisma.FollowUpProjectCreateManyInput[] = [];
  const 钟: Prisma.EntCustomerClockCreateManyInput[] = [];
  for (let i = 0; i < 600; i++) {
    // 甲名下占一半，保证他一个人也有组超过 50 位
    const id = `c${i}`, 主 = 中(0.5) ? 人.甲.id : 挑(主们);
    客.push({ id, name: `客户${i}`, phone: `p${i}`, salesOwnerId: 主, createdAt: new Date(固定毫秒 - 400 * 天 + i * 60_000), lastFollowAt: 中(0.3) ? null : new Date(固定毫秒 - Math.floor(随() * 90) * 天 - i * 1000), deletedAt: 中(0.03) ? new Date(固定毫秒) : null });
    const 项数 = 中(0.45) ? 0 : 中(0.7) ? 1 : 2;
    const 挂的: { id: string; 主: string }[] = [];
    for (let j = 0; j < 项数; j++) {
      const pid = `p${i}-${j}`, 项主 = 中(0.75) ? 主 : 挑(主们);
      项.push({
        id: pid, name: pid, customerId: id, ownerId: 项主, creatorId: 项主,
        level: 中(0.25) ? 挑(["S", "A"]) : 挑(["B", null]),
        result: 中(0.1) ? "丢单" : null,
        pooledAt: 中(0.08) ? new Date(固定毫秒 - 天) : null,
        deletedAt: 中(0.05) ? new Date(固定毫秒) : null,
        importBatch: 中(0.1) ? 补建批次 : null,
        ...(中(0.1) ? { source: 挑([历史分析来源, 仅记录用来源]), phase: "线索", node: "潜客培育" } : {}),
      });
      挂的.push({ id: pid, 主: 项主 });
    }
    const 条数 = 中(0.35) ? 0 : 1 + Math.floor(随() * 3);
    for (let j = 0; j < 条数; j++) {
      const fid = `f${i}-${j}`, p = 挂的.length && 中(0.7) ? 挑(挂的) : null;
      沟.push({ id: fid, customerId: id, ownerId: p && 中(0.6) ? p.主 : 挑(主们), type: "CALL", title: "沟通", content: "聊过", createdAt: new Date(固定毫秒 - 200 * 天), deletedAt: 中(0.08) ? new Date(固定毫秒) : null });
      if (p) 挂.push({ followUpId: fid, projectId: p.id, node: "潜客培育" });
    }
    if (中(0.2)) { const 剩 = Math.floor(随() * 8); 钟.push({ customerId: id, state: "待回收", enteredDay: 加天(今天, 剩 - 1), poolDueDay: 加天(今天, 剩) }); }
  }
  await prisma.customer.createMany({ data: 客 });
  await prisma.project.createMany({ data: 项 });
  await prisma.followUp.createMany({ data: 沟 });
  await prisma.followUpProject.createMany({ data: 挂 });
  await prisma.entCustomerClock.createMany({ data: 钟 });
}

async function 开回收(开: boolean) {
  const 三态 = { ...默认三态规则, 开, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 外贸: { 沉睡: 30, 待回收: 60, 进公海: 1 } };
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(今天, -400) }, 三态 });
  invalidateSettingsCache();
  await setSetting(三态扫过键, `${"0".repeat(11)}${JSON.stringify((await 生效组织规则()).三态)}`);
  invalidateSettingsCache();
  忘掉企业版范围();
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(固定毫秒));
  今天 = beijingDay(new Date());
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const [叫, bizRole] of [["总", "director"], ["经理", "sales_mgr"], ["甲", "sales"], ["乙", "sales"], ["丙", "sales"]] as const) {
    const u = await prisma.user.create({ data: { email: `${叫}@x`, name: 叫, title: "", role: "SALES", password: "x" } });
    人[叫] = { id: u.id, role: u.role };
  }
  await prisma.entMember.createMany({
    data: [
      { userId: 人.总.id, bizRole: "director" },
      { userId: 人.经理.id, bizRole: "sales_mgr" },
      { userId: 人.甲.id, bizRole: "sales", managerId: 人.经理.id },
      { userId: 人.乙.id, bizRole: "sales", managerId: 人.经理.id },
      { userId: 人.丙.id, bizRole: "sales" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await 造数();
}, 60_000);
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

const 排序 = [{ lastFollowAt: "desc" as const }, { createdAt: "desc" as const }];

describe("分组取数和改前逐位相同", () => {
  for (const 开 of [false, true]) {
    it(`客户回收${开 ? "开" : "关"}着`, async () => {
      await 开回收(开);
      const 出过的组 = new Set<string>();
      let 超过上限 = false;
      for (const 叫 of ["总", "经理", "甲", "丙"] as const) {
        const me = 人[叫];
        await 以谁的身份(me.id, async () => {
          const 列表条件 = await 客户筛选条件({}, me.id);
          const [旧, 新] = await Promise.all([旧尺(me), 组尺(me, 列表条件)]);
          const 底们: Prisma.CustomerWhereInput[] = [列表条件, { AND: [列表条件, { salesOwnerId: me.id }] }, { AND: [列表条件, { name: { contains: "1" } }] }];
          for (const 底 of 底们) {
            const ids = (await prisma.customer.findMany({ where: 底, orderBy: 排序, select: { id: true } })).map((c) => c.id);
            const 要 = await 旧分组(旧, 底, ids.length, 排序);
            const 得 = (await 分组取数(新, ids, ids.length, { id: true })).map((g) => ({ s: g.s, n: g.n, ids: g.行.map((r) => r.id) }));
            expect(得, 叫).toEqual(要);
            要.forEach((g) => { 出过的组.add(g.s); if (g.n > 每组上限) 超过上限 = true; });
            const 旧认 = await 旧认组(旧, ids);
            expect([...认组(新, ids)], 叫).toEqual([...旧认]);
            const 数: Record<string, number> = {};
            for (const s of 旧认.values()) 数[s] = (数[s] ?? 0) + 1;
            expect(数各组(新, ids), 叫).toEqual(数);
          }
        });
      }
      // 造出来的数确实把几种情况都走到了
      expect([...出过的组].sort()).toEqual([...跟进组们].filter((s) => 开 || s !== "3 天内回公海").sort());
      expect(超过上限).toBe(true);
    }, 120_000);
  }
});
