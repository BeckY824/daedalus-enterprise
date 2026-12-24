/**
 * T-1071：计划页 / 抽屉的「项目下一步」分批下发。新旧对照：全部行的顺序、日期、负责人、各组条数和改前一样（改前 = 今天起按时间升序、逾期按时间降序，整份下发）；
 * 首次只带各组前 100 行的详情，其余点「再看」再取，取回来的和整份下发一字不差。时间用注入的固定时钟。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { calendarDay } from "@/lib/schedule-date";
import { 分组, 组名 } from "@/lib/plans-groups";
import { 合项目 } from "@/lib/plans-project-light";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 补计划详情 } from "@/app/(app)/follow-ups/plans/plan-rows";

const 现在 = 1_700_000_000_000;
const 时 = 3_600_000;
const 天 = 24 * 时;
const 零点 = Math.floor((现在 + 8 * 时) / 天) * 天 - 8 * 时;
let 别人 = "";
let 库里: { id: string; nextStepAt: Date; ownerId: string; name: string }[] = [];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 造人 = (k: string) => prisma.user.create({ data: { email: `${k}@x`, name: k, title: "", role: "ADMIN", password: "x" } });
  const me = await 造人("me");
  别人 = (await 造人("other")).id;
  mocks.user = { ...mocks.user, id: me.id, name: "me" };
  const 客 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000000", salesOwnerId: me.id } })).id;
  let 序 = 0;
  const 造 = async (数: number, 起: number, ownerId: string) => {
    for (let i = 0; i < 数; i++) {
      序 += 1;
      await prisma.project.create({ data: { customerId: 客, name: `项目${序}`, ownerId, creatorId: ownerId, nextStepAt: new Date(起 + i * 60_000), nextStepText: `下一步${序}` } });
    }
  };
  await 造(130, 零点 - 3 * 天, me.id); // 我逾期
  await 造(120, 零点 + 10 * 时, me.id); // 我今天
  await 造(30, 零点 + 40 * 天, me.id); // 我以后
  await 造(115, 零点 - 2 * 天, 别人); // 别人逾期
  库里 = (await prisma.project.findMany({ select: { id: true, nextStepAt: true, ownerId: true, name: true } })) as typeof 库里;
});
afterAll(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

const 改前顺序 = () => {
  const t = (r: (typeof 库里)[number]) => r.nextStepAt.getTime();
  return [
    ...库里.filter((r) => t(r) >= 零点).sort((a, b) => t(a) - t(b)),
    ...库里.filter((r) => t(r) < 零点).sort((a, b) => t(b) - t(a)),
  ].map((r) => ({ key: `project:${r.id}`, 时间: calendarDay(r.nextStepAt), ownerId: r.ownerId }));
};
const 轻样 = (行: { key: string; 时间: string; ownerId: string }[]) => 行.map(({ key, 时间, ownerId }) => ({ key, 时间, ownerId }));
const 各组 = (行: { 时间: string }[]) => { const g = 分组(行); return 组名.map((n) => g[n].length); };

describe("项目下一步分批下发", () => {
  it("抽屉（只看我的）：清单和改前逐项一样，详情只给我名下各组前 100 行", async () => {
    const p = await 取计划页属性(mocks.user as never, { scope: "mine" });
    const 全 = 合项目(p.项目下一步!, p.项目轻);
    const 旧 = 改前顺序();
    expect(轻样(全)).toEqual(旧);
    expect(各组(全)).toEqual(各组(旧));
    const 我旧 = 旧.filter((r) => r.ownerId === mocks.user.id);
    expect(各组(全.filter((r) => r.ownerId === mocks.user.id))).toEqual(各组(我旧));
    const g = 分组(我旧);
    expect(new Set(p.项目下一步!.map((r) => r.key))).toEqual(new Set(组名.flatMap((n) => g[n].slice(0, 100).map((r) => r.key))));
  });

  it("再看取回来的行和整份下发的一字不差", async () => {
    const 整 = await 取计划页属性(mocks.user as never, { scope: "mine" }, { "我的:逾期": 999, "我的:今天": 999, "我的:本周": 999, "我的:以后": 999, "全部成员:逾期": 999, "全部成员:今天": 999, "全部成员:本周": 999, "全部成员:以后": 999 });
    expect(整.项目轻).toBeUndefined();
    expect(轻样(整.项目下一步!)).toEqual(改前顺序());
    const p = await 取计划页属性(mocks.user as never, { scope: "mine" });
    const 缺 = 合项目(p.项目下一步!, p.项目轻).filter((r) => "待取" in r).map((r) => r.key);
    expect(缺.length).toBeGreaterThan(0);
    const 补 = (await 补计划详情(缺)).项目下一步!;
    const 有 = new Map([...p.项目下一步!, ...补].map((r) => [r.key, r]));
    expect(整.项目下一步!.map((r) => 有.get(r.key))).toEqual(整.项目下一步!);
  });

  it("抽屉开回：原来展开到第几条就带到第几条；整页两种看法各带头一批", async () => {
    const 开回 = await 取计划页属性(mocks.user as never, { scope: "mine" }, { "我的:今天": 200 });
    expect(分组(开回.项目下一步!)["今天"]).toHaveLength(120);
    const 整页 = await 取计划页属性(mocks.user as never, {});
    const g = 分组(改前顺序());
    for (const r of g["逾期"].slice(0, 100)) expect(整页.项目下一步!.some((x) => x.key === r.key)).toBe(true);
  });
});
