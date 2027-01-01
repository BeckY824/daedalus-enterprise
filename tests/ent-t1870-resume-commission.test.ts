/** T-1870 停付费恢复：补汇率、补固定提成。跑在用例库上，数据都是编的；汇率源是假的，不连网 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { 载入能力开关 } from "@/lib/capability-store";
import type { FxDeps } from "@/lib/fx/rate";
import { 查补提成, 写补提成, type 日志文 } from "@/packs/finance/lib/board/resume-commission";
import { resetDb } from "./reset";

const 根 = path.resolve(__dirname, "..");
const 停用 = new Date(1_700_000_000_000), 恢复 = new Date(1_700_020_000_000), 现在 = new Date(1_701_000_000_000);
const 期间 = new Date(1_700_010_000_000), 之前 = new Date(1_699_000_000_000);
let 甲 = "", 客 = "";

/** 假汇率源：只有美元取得到（走缓存），别的一律断网 */
const 假源: Partial<FxDeps> = {
  now: () => 现在, attempts: 1,
  cache: { get: async (k: string) => (k.includes("USD") ? { rate: 7, rateDate: "d", source: "x" } : undefined), set: async () => {} } as never,
  fetchImpl: (async () => { throw new Error("断网"); }) as typeof fetch,
};
const 说: 日志文 = (种, d) => ({ summary: `批次测试 ${种}`, detail: { 批次: "测试批", ...d } });

async function 造(币 = "CNY", 底价: number | null = 500, at = 期间) {
  const id = (await prisma.project.create({ data: {
    name: "编的项目", customerId: 客, ownerId: 甲, creatorId: 甲, bizLine: "内贸", phase: "订单", node: "生产备货",
    amount: 1000, currency: 币, settleAmount: 1000, settleCurrency: 币, settleStatus: "已确认", settleConfirmedAt: at,
  } as never })).id;
  await prisma.projectNodeLog.create({ data: { projectId: id, userId: 甲, at, fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货" } });
  if (底价 != null) await prisma.entCommission.create({ data: { projectId: id, basePrice: 底价, basePriceCurrency: 币 } });
  return id;
}
const 快照 = async () => JSON.stringify([await prisma.entCommission.findMany({ orderBy: { projectId: "asc" } }), await prisma.entProjectFx.findMany(), await prisma.auditLog.count()]);
const 固定了 = async (projectId: string) => !!(await prisma.entCommission.findUnique({ where: { projectId } }))?.fixedAt;
const 写 = () => 写补提成(停用, 恢复, 现在, 说, 假源);

beforeEach(async () => {
  await resetDb();
  await prisma.setting.createMany({ data: ["finance-mgmt", "finance-board", "payment-fx"].map((k) => ({ key: `enterprise.cap.${k}`, value: "true" })) });
  await 载入能力开关();
  甲 = (await prisma.user.create({ data: { email: "jia@x", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  客 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 甲 } })).id;
});
afterAll(async () => { await prisma.$disconnect(); });

describe("停付费恢复：补汇率和提成", () => {
  it("空跑只读：能固定的给合计，缺底价给原因，停用前的单独列", async () => {
    const 本币 = await 造(), 没底价 = await 造("CNY", null), 老 = await 造("CNY", 500, 之前);
    const 前 = await 快照();
    const r = await 查补提成(停用, 恢复);
    expect(r.停用前).toEqual([老]);
    expect(r.进订单.find((x) => x.projectId === 本币)).toMatchObject({ 缺汇率: [], 币种: "CNY" });
    expect(r.进订单.find((x) => x.projectId === 没底价)).toHaveProperty("因");
    const 脚本 = spawnSync("npx", ["tsx", "scripts/ent-resume-commission.ts", "--from", String(停用.getTime()), "--to", String(恢复.getTime())], {
      cwd: 根, encoding: "utf8", env: { ...process.env, CRM_ENTERPRISE: "1", DATABASE_URL: `file:${path.join(根, "prisma/test.db")}`, CRM_PACKS_PAUSED: "" },
    });
    expect(脚本.status, 脚本.stderr).toBe(0);
    expect(脚本.stdout).toContain("能固定 1 单");
    expect(脚本.stdout).toContain("空跑，什么都没写");
    expect(脚本.stdout).not.toMatch(/编的/);
    expect(await 快照()).toBe(前);
  });

  it("写：补汇率、固定、记日志；取不到的列出来、别的照跑；停用前的不动；再跑不重复写", async () => {
    const 本币 = await 造(), 美元 = await 造("USD"), 欧元 = await 造("EUR"), 没底价 = await 造("CNY", null), 老 = await 造("USD", 500, 之前);
    const r = await 写();
    expect(r.出错).toEqual([]);
    expect(r.汇率没取到).toEqual([欧元]);
    expect([...r.汇率补了].sort()).toEqual([美元, 欧元].sort());
    expect([await 固定了(本币), await 固定了(美元), await 固定了(没底价), await 固定了(老)]).toEqual([true, true, false, false]);
    expect((await prisma.entProjectFx.findFirstOrThrow({ where: { projectId: 美元 } })).rate).toBe(7);
    expect(await prisma.entProjectFx.count({ where: { projectId: { in: [本币, 老] } } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: 本币, detail: { contains: "测试批" } } })).toBe(1);
    const 前 = await 快照();
    const 二 = await 写();
    expect(二.汇率补了).toEqual([]);
    expect(await 快照()).toBe(前);
  });
});
