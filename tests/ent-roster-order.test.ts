/**
 * 项目详情中栏名单的顺序（T-1761）：和项目列表默认序一样，新建的在前、再按编号。
 * 记沟通、改下一步、改进程（都会动 updatedAt）那条留在原位。时间都是相对现在算的，不写日期
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "总管理", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表, 读名单项目 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 字典of } from "@/lib/project-core/stage-dict";

const 总 = 12;
// 固定时钟（过去的时间戳，只用于排先后）：库里默认填的建立时间走真实时钟、一定比它晚，「新建的在最前」才成立
const 现在 = 1_700_000_000_000;
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(现在);
let 改钟 = 现在;
let 客户 = "";
const 名 = (i: number) => `项目${String(i).padStart(2, "0")}`;
/** 建得越晚越靠前；00 和 01 同一时刻建的，按编号倒着排 */
const 应序 = Array.from({ length: 总 }, (_, i) => 名(总 - 1 - i));
const 名单 = async () => (await 以谁的身份(mocks.user.id, () => 读名单项目(mocks.user, 字典of(true)))).rows.map((r) => r.name);
const 列表 = async () => (await 以谁的身份(mocks.user.id, () => 读项目列表(mocks.user, { pageSize: "100" }, 公海超时收回))).行.map((r) => r.name);
const 改 = (name: string, data: object) => prisma.project.updateMany({ where: { name }, data: { ...data, updatedAt: new Date((改钟 += 1000)) } });

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const id = (await prisma.user.create({ data: { email: "a@t", name: "总管理", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole: "director" } });
  mocks.user.id = id;
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  忘掉企业版范围();
  客户 = (await prisma.customer.create({ data: { name: "客", phone: "", salesOwnerId: id } })).id;
  for (let i = 0; i < 总; i++) {
    await prisma.project.create({
      data: { id: `p${名(i).slice(2)}`, name: 名(i), customerId: 客户, ownerId: id, creatorId: id, phase: "线索", node: "潜客培育", createdAt: new Date(现在 - (总 - Math.max(i, 1)) * 3600_000), updatedAt: new Date(现在 - (总 - i) * 3600_000) },
    });
  }
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  忘掉企业版范围();
  await prisma.$disconnect();
});

describe("项目中栏名单的顺序", () => {
  it("记沟通、改下一步、改进程后这个项目位置不变，和项目列表同序", async () => {
    expect(await 名单()).toEqual(应序);
    for (const data of [{}, { nextStepAt: new Date(现在 + 86400_000), nextStepText: "回电" }, { node: "线索验证" }]) {
      await 改(应序[6], data);
      expect(await 名单()).toEqual(应序);
      expect(await 列表()).toEqual(应序);
    }
  });

  it("新建一个项目排在最前", async () => {
    await prisma.project.create({ data: { name: "新建的", customerId: 客户, ownerId: mocks.user.id, creatorId: mocks.user.id, phase: "线索", node: "潜客培育" } });
    await 改(名(0), {});
    expect(await 名单()).toEqual(["新建的", ...应序]);
  });
});
