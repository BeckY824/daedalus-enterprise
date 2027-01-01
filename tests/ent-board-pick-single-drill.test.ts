/** T-1767 复盘只看一个人时点进去：名单链接带上这个人、公海停掉，点开的条数和卡上的数一样 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "sd_boss", name: "测试老板", email: "sd_boss@example.com", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/overview",
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 存组织规则 } from "@/lib/project-core/org-rules-store";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 复盘待办of } from "@/packs/board/lib/board-todos-db";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 教练范围开关key, 教练范围名单key } from "@/lib/biz-core/coach-scope";
import { 看板的人 } from "@/lib/biz-core/board-member";
import { 多位串 } from "@/lib/biz-core/board-pick";
import { ProjectNowView } from "@/packs/board/ui/overview/ProjectStatsView";
import BoardTalks from "@/packs/board/ui/overview/BoardTalks";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 公海不能点话, 带人串 } from "@/components/overview/drill-one";

const 天 = 86_400_000;
const 此刻 = 北京时刻(`${北京日期(0)} 12:00`);
const 前 = (n: number) => new Date(此刻.getTime() - n * 天);
const 链们 = (el: unknown) => [...renderToStaticMarkup(el as never).replaceAll("&amp;", "&").matchAll(/href="([^"]*)"/g)].map((m) => decodeURIComponent(m[1]));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  for (const id of ["sd_boss", "sd_a", "sd_b"]) await prisma.user.create({ data: { id, name: `测试${id}`, email: `${id}@example.com`, password: "x", role: id === "sd_boss" ? "ADMIN" : "SALES" } });
  await prisma.entMember.create({ data: { userId: "sd_boss", bizRole: "director" } });
  for (const id of ["sd_a", "sd_b"]) await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
  await 存组织规则({ ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 开: true, 起算日: null, 节点天数: {}, 外贸节点天数: {} } });
  // 甲：线索 1、商机 2、订单 1；乙各多一个，漏带人就数多
  const 几 = { sd_a: { 线索: 1, 商机: 2, 订单: 1 }, sd_b: { 线索: 2, 商机: 3, 订单: 2 } } as const;
  for (const [人, 各] of Object.entries(几)) for (const [phase, n] of Object.entries(各)) for (let i = 0; i < n; i++) {
    const id = `${人}_${phase}${i}`;
    await prisma.customer.create({ data: { id: `c_${id}`, name: `测试客户${id}`, phone: "", salesOwnerId: 人 } });
    await prisma.project.create({ data: { id, name: `测试项目${id}`, customerId: `c_${id}`, ownerId: 人, creatorId: 人, phase, node: phase === "线索" ? "线索验证" : phase === "商机" ? "方案敲定" : "合同签订", createdAt: 前(5) } });
    if (phase === "商机") await prisma.task.create({ data: { title: "测试任务", ownerId: 人, customerId: `c_${id}`, dueAt: 前(2) } });
  }
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await resetDb(); 忘掉企业版范围(); });

const 我 = mocks.user;
const 页 = async (ownerId?: string) => 以谁的身份(我.id, async () => {
  const 人 = await 看板的人(我, ownerId ? { ownerId } : undefined);
  const 范围 = 人.只看 ?? 人.谁;
  const 带人 = 带人串(多位串(人.选, 人.只看), !!人.选, 人.只看);
  const [数, 概况] = await Promise.all([项目现在("CNY", 范围 as never, undefined as never, 我 as never), 复盘概况of(范围 as never, 我 as never, "CNY")]);
  return { 数, 概况, 链: 链们(h(ProjectNowView, { 数, 概况, 本位币: "CNY", 单人: !!人.只看, 多位: 带人 } as never)) };
});
const 参 = (href: string) => Object.fromEntries(new URL(href, "http://x").searchParams);
const 条数 = async (href: string) => 以谁的身份(我.id, async () => (await 读项目列表(我 as never, 参(href) as never, 公海超时收回, href.startsWith("/leads") ? ("线索" as never) : undefined)).总数);
const 找 = (链: string[], 头: string) => 链.find((x) => x.startsWith(头))!;

describe("只看一个人", () => {
  it.each(["sd_a", "sd_b"])("%s：阶段、在跟、将回公海、逾期，点开的条数 = 卡上的数", async (人) => {
    const { 数, 概况, 链 } = await 页(人);
    for (const x of 链.filter((y) => /^\/(projects|leads)(\?|$)/.test(y))) expect(参(x).ownerId, x).toBe(人);
    const 段 = (p: string) => 数.阶段.find((x) => x.phase === p)?.count ?? 0;
    expect(段("商机")).toBe(人 === "sd_a" ? 2 : 3);
    expect(await 条数(找(链, "/leads"))).toBe(段("线索"));
    expect(await 条数(找(链, "/projects?phase=商机"))).toBe(段("商机"));
    expect(await 条数(找(链, "/projects?phase=订单"))).toBe(段("订单"));
    expect(await 条数(找(链, "/projects?open=1"))).toBe(概况.概况.在跟);
    expect(概况.概况.将回公海).toBeGreaterThan(0);
    expect(await 条数(找(链, "/projects?f=due-soon"))).toBe(概况.概况.将回公海);
    const 逾 = 参(找(链, "/overview?tab=todo"));
    expect(逾.ownerId).toBe(人);
    expect(概况.概况.逾期任务).toBeGreaterThan(0);
    expect((await 以谁的身份(我.id, () => 复盘待办of(逾.ownerId as never, { 卡: "overdue", 页: 1, 我 } as never))).总数).toBe(概况.概况.逾期任务);
  });

  it("没选人：链接一个都不带 ownerId", async () => {
    const { 链 } = await 页();
const 名单 = 链.filter((x) => /^\/(projects|leads|overview\?tab=todo)/.test(x));
    expect(名单.length).toBeGreaterThan(3);
    // dz=1 = 按人分行的那几条，本来就带各自的人
    expect(名单.filter((x) => 参(x).ownerId && 参(x).dz !== "1")).toEqual([]);
    expect(找(链, "/projects?open=1")).not.toContain("ownerId");
  });

  it("业务员看自己：不算选了人，不带", () => {
    expect(带人串(undefined, false, "sd_a")).toBeUndefined();
    expect(带人串("ownerId=a%2Cb", true, undefined)).toBe("ownerId=a%2Cb");
  });

  it("沟通页签也带；去公海的停掉、写明原因", async () => {
    const 沟通 = 链们(h(BoardTalks, { 数: { 总数: 0, 页: 1, 行: [] }, 段: "all", 方式: "", 只看自己: false, 缺: { 总数: 7, 行: [] }, 多位: "只:sd_a" } as never));
    expect(沟通).toContain("/projects?f=no-follow&ownerId=sd_a");
    const { 数, 概况 } = await 页("sd_a");
    const s = renderToStaticMarkup(h(ProjectNowView, { 数: { ...数, 公海: 4 }, 概况, 本位币: "CNY", 单人: true, 多位: "只:sd_a" } as never) as never);
    expect(s).not.toContain('href="/pool');
    expect(s).toContain(公海不能点话);
  });
});

describe("没带人（业务员看自己、销售管理看本组）：阶段卡点开只列卡上数到的人名下的", () => {
  const 看 = (id: string, role: string) => Object.assign(mocks.user, { id, role });
  const 阶段链 = async () => {
    const 人 = await 以谁的身份(我.id, () => 看板的人(我));
    const 范围 = 人.只看 ?? 人.谁;
    const 带人 = 带人串(多位串(人.选, 人.只看), !!人.选, 人.只看);
    const [数, 概况] = await 以谁的身份(我.id, () => Promise.all([项目现在("CNY", 范围 as never, undefined as never, 我 as never), 复盘概况of(范围 as never, 我 as never, "CNY")]));
    const 链 = 链们(h(ProjectNowView, { 数, 概况, 本位币: "CNY", 单人: !!人.只看, 多位: 带人, 限人: !带人 && 范围 !== undefined } as never));
    const 头 = ["/leads?stat=3", "/projects?phase=商机", "/projects?phase=订单&dz", "/projects?phase=订单&node=异常状态"];
    const 卡 = 头.map((t) => 链.find((x) => (t.endsWith("&dz") ? x.startsWith("/projects?phase=订单") && !x.includes("node=") : x.startsWith(t)))!);
    const 段 = (p: string) => 数.阶段.find((x) => x.phase === p)?.count ?? 0;
    const 异常 = 数.结局.find((r) => r.result === "异常状态")?.count ?? 0;
    return { 卡, 数们: [段("线索"), 段("商机"), 段("订单"), 异常] };
  };

  beforeAll(async () => {
    await prisma.user.create({ data: { id: "sd_mgr", name: "测试销管", email: "sd_mgr@example.com", password: "x", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: "sd_mgr", bizRole: "sales_mgr" } });
    await prisma.entMember.update({ where: { userId: "sd_a" }, data: { managerId: "sd_mgr" } });
    // sd_b 不在本组；他的项目把 sd_a、sd_mgr 拉进组，各阶段和异常各一个
    const 加 = async (id: string, ownerId: string, phase: string, node: string, result: string | null = null) => {
      await prisma.customer.create({ data: { id: `c_${id}`, name: `测试客户${id}`, phone: "", salesOwnerId: ownerId } });
      await prisma.project.create({ data: { id, name: `测试项目${id}`, customerId: `c_${id}`, ownerId, creatorId: ownerId, phase, node, result, createdAt: 前(5) } });
    };
    for (const [i, [phase, node, result]] of ([["线索", "线索验证"], ["商机", "方案敲定"], ["订单", "合同签订"], ["订单", "合同签订", "异常状态"]] as const).entries()) {
      await 加(`join${i}`, "sd_b", phase, node, result ?? null);
      for (const userId of ["sd_a", "sd_mgr"]) await prisma.projectMember.create({ data: { projectId: `join${i}`, userId, inviteStatus: "JOINED" } });
    }
    await 加("own_abn", "sd_a", "订单", "合同签订", "异常状态");
    忘掉企业版范围();
  });
  afterAll(() => { 看("sd_boss", "ADMIN"); });

  it.each(["sd_a", "sd_mgr"])("%s：四张卡点开的条数 = 卡上的数", async (人) => {
    看(人, "SALES");
    const { 卡, 数们 } = await 阶段链();
    expect(数们).toEqual([1, 2, 1, 1]);
    for (const [i, x] of 卡.entries()) {
      expect(await 条数(x), x).toBe(数们[i]);
      expect(参(x).open, x).toBe("mine");
      expect(参(x).ownerId, x).toBeUndefined();
    }
    // 去掉「只看」标签（open 清掉）= 回到看得见的全部，进组的别人项目在里面
    expect(await 条数(卡[1].replace("open=mine", "open=1"))).toBeGreaterThan(数们[1]);
  });

  const 名下 = async (href: string) => 以谁的身份(我.id, async () => (await 读项目列表(我 as never, 参(href) as never, 公海超时收回, href.startsWith("/leads") ? ("线索" as never) : undefined)).名下);

  it.each([["sd_a", "自己"], ["sd_mgr", "本组"]] as const)("%s：四张卡的名单都告诉页头收到了「%s」", async (人, 话) => {
    看(人, "SALES");
    for (const x of (await 阶段链()).卡) expect(await 名下(x), x).toBe(话);
    expect(await 名下("/projects?open=1")).toBeUndefined();
  });

  it("总管理手改地址加 open=mine：没有范围可收，和 open=1 同一批", async () => {
    看("sd_boss", "ADMIN");
    expect(await 名下("/projects?open=mine")).toBeUndefined();
    expect(await 条数("/projects?open=mine")).toBe(await 条数("/projects?open=1"));
  });

  it("收窄中的教练手改地址加 open=mine：不比不带时多看到，看板卡链接（带 dz=1）照旧", async () => {
    await prisma.user.create({ data: { id: "sd_coach", name: "测试教练", email: "sd_coach@example.com", password: "x", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: "sd_coach", bizRole: "coach" } });
    for (const [key, v] of [[教练范围开关key, true], [教练范围名单key, { sd_coach: ["sd_a"] }]] as const) await prisma.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
    invalidateSettingsCache(); 忘掉企业版范围();
    看("sd_coach", "SALES");
    const 不带 = await 条数("/projects");
    expect(await 条数("/projects?open=1")).toBeGreaterThan(不带); // 汇总点开的名单按未收窄范围列（原有口径）
    expect(await 条数("/projects?open=mine")).toBeLessThanOrEqual(不带);
    expect(await 条数("/projects?open=mine&dz=1")).toBeGreaterThan(不带);
  });

  it("总管理没选人：链接一字不变", async () => {
    看("sd_boss", "ADMIN");
    const { 卡 } = await 阶段链();
    expect(卡.join(" ")).not.toContain("open=mine");
    expect(参(卡[3]).open).toBeUndefined();
    expect(参(卡[1]).open).toBe("1");
  });
});
