/**
 * 超时转「负责人跟过的」：去重客户 > 999 时不能带 type / title 的否定进 SQL（Prisma 6 大 IN + NOT 报 P2029、整遍被吞掉）。
 * 否定放内存滤，语义不变。数据全是编造的。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 负责人跟过的 } from "@/lib/enterprise/reply-overdue";
import { 同号标题, 同号节点 } from "@/lib/enterprise/same-number-mark";

let 甲id = "", 乙id = "";
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  甲id = (await prisma.user.create({ data: { email: "a", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  乙id = (await prisma.user.create({ data: { email: "b", name: "乙", title: "", role: "SALES", password: "x" } })).id;
});

async function 客户们(n: number) {
  await prisma.customer.createMany({ data: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `客户${i}`, phone: "", salesOwnerId: 甲id })) });
  return Array.from({ length: n }, (_, i) => ({ id: `p${i}`, ownerId: 甲id, customerId: `c${i}` }));
}
const 记 = (customerId: string, ownerId: string, o: { type?: string; title?: string; content?: string } = {}) =>
  prisma.followUp.create({ data: { type: o.type ?? "PHONE", content: o.content ?? "客户要了报价和目录，约好周三再聊", title: o.title ?? "", status: "已完成", customerId, ownerId } });

describe("负责人跟过的：大 IN", () => {
  it("小数据：真沟通算、TASK / REMIND / 同号标题不算、别人记的不算（语义不变）", async () => {
    const 们 = await 客户们(6);
    await 记("c0", 甲id);
    await 记("c1", 甲id, { type: "TASK" });
    await 记("c2", 甲id, { type: "REMIND" });
    await 记("c3", 甲id, { title: `${同号标题}xx` });
    await 记("c4", 乙id);
    expect([...(await 负责人跟过的(们))].sort()).toEqual(["p0"]);
  });

  it("1100 个去重客户：不报 P2029，结果与只看有沟通的那几位一致", async () => {
    const 们 = await 客户们(1100);
    await 记("c0", 甲id);
    await 记("c1099", 甲id);
    await 记("c5", 甲id, { type: "TASK" });
    await 记("c6", 甲id, { title: `${同号标题}yy` });
    expect([...(await 负责人跟过的(们))].sort()).toEqual(["p0", "p1099"]);
  });
});

async function 项目们(n: number) {
  const 们 = await 客户们(n);
  await prisma.project.createMany({ data: 们.map((p) => ({ id: p.id, name: p.id, customerId: p.customerId, ownerId: 甲id, creatorId: 乙id })) as never });
  return 们;
}
async function 挂(projectId: string, customerId: string, node: string, at: Date) {
  const f = await prisma.followUp.create({ data: { type: "PHONE", content: "客户要了报价和目录，约好周三再聊", title: "", status: "已完成", customerId, ownerId: 甲id, createdAt: at } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId, node } as never });
}

describe("分配后沟通过的 / 已回复的：大 IN 不带 node 否定", () => {
  it.each([[6], [1100]])("%i 个项目：只含真沟通的（同号节点不算）", async (n) => {
    const 们 = await 项目们(n);
    const 基 = new Date(Date.now() - 86400000);
    const 后 = new Date(基.getTime() + 3600000);
    const last = `p${n - 1}`;
    await 挂("p0", "c0", "跟进", 后);
    await 挂(last, `c${n - 1}`, "跟进", 后);
    await 挂("p1", "c1", 同号节点, 后);
    const { 分配后沟通过的 } = await import("@/lib/enterprise/reply-overdue");
    const { 已回复的 } = await import("@/lib/enterprise/reply-notice");
    const a = await 分配后沟通过的(们.map((p) => ({ ...p, creatorId: 乙id, createdAt: 基, 基 })));
    expect([...a].sort()).toEqual(["p0", last].sort());
    const b = await 已回复的(们.map((p) => ({ ...p, replyStartAt: null, replyEndAt: new Date(基.getTime() + 1800000) })) as never);
    expect([...b].sort()).toEqual(["p0", last].sort());
  });
});
