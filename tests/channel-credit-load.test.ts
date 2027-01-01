/**
 * T-1629 庚：撞单归属名单取数（现算，只读）。数据全是编造的，时刻用固定时钟。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const 遮 = vi.hoisted(() => ({ 开: false }));
vi.mock("@/lib/project/amount-mask", async (原) => ({
  ...(await 原<typeof import("@/lib/project/amount-mask")>()),
  金额遮角色: () => (遮.开 ? { 市场管理: false, 渠道运营: true } : null),
  项目金额遮: () => 遮.开,
}));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { 取归属名单 } from "@/packs/channels/lib/credit-load";

const 起 = new Date(1_700_020_000_000).getTime();
const 天 = (n: number) => new Date(起 + n * 86_400_000);
const 看的人 = { id: "看的人" };
let 序 = 0;

async function 人(id: string) {
  await prisma.user.create({ data: { id, name: id, email: `${id}@example.test`, password: "x", role: "MEMBER" } });
  return id;
}
async function 渠道(名: string, 负责人: string) {
  const c = await prisma.channel.create({ data: { name: 名, channelOwnerId: 负责人, createdById: "销" } });
  await prisma.entChannelTenure.create({ data: { channelId: c.id, userId: 负责人, startAt: 天(-200), byUserId: "销" } });
  return c;
}
type 渠 = { id: string; channelOwnerId: string | null };
async function 客户(c: 渠 | null) {
  序++;
  return prisma.customer.create({ data: { name: `编造客户${序}`, phone: "13800000001", salesOwnerId: "销", channelId: c?.id ?? null, channelOwnerId: c?.channelOwnerId ?? null, createdAt: 天(0) } });
}
async function 来访(customerId: string, c: 渠, n: number, 更多: Record<string, unknown> = {}) {
  return prisma.entChannelVisit.create({ data: { customerId, channelId: c.id, channelOwnerId: c.channelOwnerId, at: 天(n), byUserId: "销", entry: "测试", state: "活跃", ...更多 } });
}
async function 成交(customerId: string, n: number, 金额 = 1000) {
  const p = await prisma.project.create({ data: { name: "编造项目", customerId, ownerId: "销", creatorId: "销", phase: "订单", contractAmount: 金额, createdAt: 天(1) } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: "销", kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "", at: 天(n) } });
  return p;
}
const 取 = () => 取归属名单({ 看的人 });
const 摘 = async () => (await 取()).map((r) => `${r.种类}:${r.给}`).sort();

beforeEach(async () => {
  await resetDb();
  遮.开 = false;
  for (const u of ["销", "甲", "乙", "丙"]) await 人(u);
});

describe("归属名单取数", () => {
  it("没成交、有两个渠道来访：只出贡献奖、小额奖", async () => {
    const a = await 渠道("编造渠道甲", "甲"), b = await 渠道("编造渠道乙", "乙"), c = await 渠道("编造渠道丙", "丙");
    const k = await 客户(a);
    await 来访(k.id, b, 10, { state: "公海" });
    await 来访(k.id, c, 20, { diffPhone: true, mergedAt: 天(21) });
    expect(await 摘()).toEqual(["小额奖:丙", "贡献奖:甲"]);
    expect((await 取()).every((r) => r.projectId === null && r.金额 === null)).toBe(true);
  });

  it("一位客户成交两单：渠道提成两行，贡献奖一行", async () => {
    const a = await 渠道("编造渠道甲", "甲"), b = await 渠道("编造渠道乙", "乙");
    const k = await 客户(a);
    await 来访(k.id, b, 10, { state: "公海" });
    const p1 = await 成交(k.id, 20, 1000), p2 = await 成交(k.id, 30, 2000);
    const 行 = await 取();
    const 提 = 行.filter((r) => r.种类 === "渠道提成");
    expect(提.map((r) => [r.projectId, r.给, r.金额]).sort((x, y) => String(x[0]).localeCompare(String(y[0])))).toEqual(
      [[p1.id, "乙", [{ 币种: "CNY", 数: 1000 }]], [p2.id, "乙", [{ 币种: "CNY", 数: 2000 }]]].sort((x, y) => String(x[0]).localeCompare(String(y[0]))));
    expect(行.filter((r) => r.种类 === "贡献奖")).toHaveLength(1);
  });

  it("没填成交金额（库里是 0）：出一行，金额是空的，不写 0", async () => {
    const k = await 客户(await 渠道("编造渠道甲", "甲"));
    await 成交(k.id, 20, 0);
    expect((await 取()).filter((r) => r.种类 === "渠道提成").map((r) => r.金额)).toEqual([[]]);
  });

  it("渠道当时没有负责人：写由部门分配", async () => {
    const k = await 客户({ id: (await 渠道("编造无人渠道", "甲")).id, channelOwnerId: null });
    await 成交(k.id, 20);
    const 行 = await 取();
    expect(行).toHaveLength(1);
    expect(行[0].给).toBeNull();
    expect(行[0].理由).toContain("由部门分配");
  });

  it("来访没渠道的不拼进去；没渠道的客户成交不出渠道提成", async () => {
    const k = await 客户(null);
    await 来访(k.id, { id: "", channelOwnerId: "乙" }, 10);
    await 成交(k.id, 20);
    expect(await 取()).toEqual([]);
  });

  it("退单：那一单的行没了", async () => {
    const k = await 客户(await 渠道("编造渠道甲", "甲"));
    const p1 = await 成交(k.id, 20), p2 = await 成交(k.id, 30);
    expect(await 取()).toHaveLength(2);
    await prisma.project.update({ where: { id: p1.id }, data: { phase: "商机" } });
    await prisma.project.update({ where: { id: p2.id }, data: { result: "异常状态" } });
    expect(await 取()).toEqual([]);
  });

  it("改了客户归属：名单跟着变", async () => {
    const a = await 渠道("编造渠道甲", "甲"), b = await 渠道("编造渠道乙", "乙");
    const k = await 客户(a);
    await 成交(k.id, 20);
    expect(await 摘()).toEqual(["渠道提成:甲"]);
    await prisma.customer.update({ where: { id: k.id }, data: { channelId: b.id, channelOwnerId: "乙" } });
    expect(await 摘()).toEqual(["渠道提成:乙"]);
  });

  it("沉睡收回进公海：那条进公海算在来访里；标过无效没恢复的不给，恢复了照常给", async () => {
    const a = await 渠道("编造渠道甲", "甲"), b = await 渠道("编造渠道乙", "乙");
    const k = await 客户(a);
    const log = await prisma.customerOwnerLog.create({ data: { customerId: k.id, userId: "销", kind: "pool-release", at: 天(10) } });
    await 来访(k.id, b, 10, { state: "沉睡", releaseLogId: log.id });
    expect(await 摘()).toEqual(["贡献奖:甲"]);
    await prisma.customerOwnerLog.create({ data: { customerId: k.id, userId: "销", kind: "pool-release", at: 天(5) } });
    const 记 = await prisma.entPoolInvalidLog.create({ data: { customerId: k.id, at: 天(6), byUserId: "销" } });
    expect(await 取()).toEqual([]);
    await prisma.entPoolInvalidLog.update({ where: { id: 记.id }, data: { restoredAt: 天(7), restoredById: "销" } });
    expect(await 摘()).toEqual(["贡献奖:甲"]);
  });

  it("看不到金额的人：金额空，别的照出", async () => {
    const k = await 客户(await 渠道("编造渠道甲", "甲"));
    await 成交(k.id, 20);
    遮.开 = true;
    const 行 = await 取();
    expect(行).toHaveLength(1);
    expect(行[0].给).toBe("甲");
    expect(行[0].金额).toBeNull();
  });

  it("200 位客户：查库次数不随客户数变", async () => {
    const a = await 渠道("编造渠道甲", "甲"), b = await 渠道("编造渠道乙", "乙");
    const 加 = async (n: number) => {
      for (let i = 0; i < n; i++) {
        const k = await 客户(a);
        await 来访(k.id, b, 10);
        await 成交(k.id, 20);
      }
    };
    const 数查 = async () => {
      const spies = (["project", "projectNodeLog", "customer", "entChannelVisit", "customerOwnerLog", "entLeadVerify", "entChannelTenure", "entTenure", "channel", "entProjectContract"] as const)
        .flatMap((m) => [vi.spyOn(prisma[m], "findMany"), vi.spyOn(prisma[m], "findUnique"), vi.spyOn(prisma[m], "findFirst")]);
      const 行 = await 取();
      const 次 = spies.reduce((s, x) => s + x.mock.calls.length, 0);
      spies.forEach((x) => x.mockRestore());
      return { 次, 行数: 行.length };
    };
    await 加(2);
    const 少 = await 数查();
    await 加(198);
    const 多 = await 数查();
    expect(多.行数).toBe(400);
    expect(多.次).toBe(少.次);
  }, 120_000);
});
