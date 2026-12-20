/**
 * 金额第二刀 G 单：两万项目、每项目 0–3 份合同，看板列头 / 数据页那几句分组数的开 / 关耗时（只打印，不断言时间）。
 * 默认跳过；PERF_AMT_G=1 才跑（mini 上手动点名）。测试数据都是编的。
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 按展示金额分组含待核, 展示外币条件, 带合同行的外币个数 } from "@/lib/project/order-amount";

const 跑 = process.env.PERF_AMT_G === "1" ? describe : describe.skip;
跑("perf：两万项目 × 0–3 份合同", () => {
  it("开 / 关各跑 3 次", async () => {
    await resetDb();
    const u = await prisma.user.create({ data: { email: "perf@x", name: "测试甲", title: "", role: "SALES", password: "x" } });
    const cu = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000008", salesOwnerId: u.id } });
    const N = 20000;
    const 阶段 = ["线索", "商机", "订单"];
    await prisma.project.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `pf${i}`, name: `项目${i}`, customerId: cu.id, ownerId: u.id, creatorId: u.id, phase: 阶段[i % 3], node: "需求沟通", amount: 10 + (i % 7), currency: "CNY", contractAmount: i % 3 === 2 ? 100 : null, contractCurrency: i % 3 === 2 ? "CNY" : null })) });
    const 合同: { projectId: string; kind: string; amount: number; currency: string }[] = [];
    for (let i = 0; i < N; i++) for (let k = 0; k < i % 4; k++) 合同.push({ projectId: `pf${i}`, kind: k === 0 ? "主合同" : "补充协议", amount: 50 + k, currency: k === 2 ? "USD" : "CNY" });
    for (let i = 0; i < 合同.length; i += 5000) await prisma.entProjectContract.createMany({ data: 合同.slice(i, i + 5000) });
    const 键 = ["phase", "node", "result", "currency", "ownerId"] as const;
    const 量 = async (开: boolean) => {
      const 次: number[] = [];
      for (let r = 0; r < 3; r++) {
        const t = performance.now();
        await Promise.all([按展示金额分组含待核(prisma, {}, 键, false, 开), prisma.project.count({ where: 展示外币条件("CNY", false, 开) }), 开 ? 带合同行的外币个数(prisma, {}, "CNY", false) : Promise.resolve(0)]);
        次.push(Math.round(performance.now() - t));
      }
      return 次;
    };
    const 关 = await 量(false);
    const 开 = await 量(true);
    console.log(`PERF_AMT_G 关(ms)=${关.join(",")} 开(ms)=${开.join(",")} 合同行=${合同.length}`);
    expect(关.length).toBe(3);
  }, 600_000);
});
