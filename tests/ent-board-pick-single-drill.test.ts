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
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 存组织规则 } from "@/lib/project/org-rules-store";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 复盘待办of } from "@/packs/board/lib/board-todos-db";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 读项目列表 } from "@/lib/project/list";
import { 看板的人 } from "@/lib/project/board-member";
import { 多位串 } from "@/lib/project/board-pick";
import { ProjectNowView } from "@/packs/board/ui/overview/ProjectStatsView";
import BoardTalks from "@/packs/board/ui/overview/BoardTalks";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 公海不能点话, 带人串 } from "@/app/(app)/overview/drill-one";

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
const 条数 = async (href: string) => 以谁的身份(我.id, async () => (await 读项目列表(我 as never, 参(href) as never, href.startsWith("/leads") ? ("线索" as never) : undefined)).总数);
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
