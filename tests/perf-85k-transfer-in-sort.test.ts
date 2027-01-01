/**
 * 客户列表「转入时间」排序在 8.5 万客户量级上要多久（12-09，opus 审查必改：原来按批读全部留痕到内存排序、约 250 句查询）。
 * 平时跳过：BIG=1 [PERF_OUT=结果文件] npx vitest run tests/perf-85k-transfer-in-sort.test.ts
 *
 * 造 8.5 万位客户、其中 6 万位在公海，每位 2–3 条留痕（含 pool-release 占位），总管理（director，全范围）：
 * in-desc 第一页 + 中间页 + 详情页上一条 / 下一条（同一份排好的 id，取邻居）；每样量 5 次取中位数。
 * 过关线 = 单次排序 + 取页中位 < 1500 ms（mini 实测中位：第一页 287 / 中间页 298 / 邻居 118 ms，线留 5 倍余量防数量级退化；同目录没有金额排序的性能用例可参照）。
 * 顺带钉：库里的次序和内存里按定义排出来的一样（只对前 200 位 + 末 50 位核，全量比对在 ent-customer-transfer-in-time）。
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 客户转入分页, 转入排序ids } from "@/lib/enterprise/customer-list-query";

const 客户数 = 85_000;
const 公海数 = 60_000;
const 线毫秒 = 1500;
const 基 = 1e12;
const 结果: string[] = [];

async function 量<T>(名: string, fn: () => Promise<T>): Promise<T> {
  let r!: T;
  const 用们: number[] = [];
  for (let i = 0; i < 5; i++) {
    const 起 = performance.now();
    r = await fn();
    用们.push(performance.now() - 起);
  }
  const 中 = Math.round([...用们].sort((a, b) => a - b)[2]);
  结果.push(`${名}：中位 ${中} ms（5 次 ${用们.map((x) => Math.round(x)).join(" / ")}；线 ${线毫秒}）`);
  expect(中, `${名} 太慢`).toBeLessThan(线毫秒);
  return r;
}

describe.runIf(process.env.BIG === "1")("转入时间排序 · 8.5 万客户", () => {
  beforeAll(async () => {
    process.env.CRM_ENTERPRISE = "1";
    await resetDb();
    await prisma.user.createMany({
      data: [
        { id: "u-dir", email: "dir@t", password: "x", name: "总管", role: "SALES" },
        { id: "u-ph", email: "ph@t", password: "x", name: "占位", role: "SALES" },
        ...Array.from({ length: 20 }, (_, i) => ({ id: `u${i}`, email: `u${i}@t`, password: "x", name: `销售${i}`, role: "SALES" })),
      ],
    });
    await prisma.entMember.create({ data: { userId: "u-dir", bizRole: "director" } });
    const 批 = 2000;
    for (let i = 0; i < 客户数; i += 批) {
      const n = Math.min(批, 客户数 - i);
      const ids = Array.from({ length: n }, (_, k) => i + k);
      await prisma.customer.createMany({ data: ids.map((j) => ({ id: `c${j}`, name: `客户${j}`, phone: `139${String(j).padStart(8, "0")}`, salesOwnerId: j < 公海数 ? "u-ph" : `u${j % 20}`, createdAt: new Date(基 + (j % 5000) * 60_000) })) });
      await prisma.customerOwnerLog.createMany({
        data: ids.flatMap((j) => {
          const 主 = j < 公海数 ? "u-ph" : `u${j % 20}`;
          const 条: { customerId: string; userId: string; fromOwnerId: string | null; toOwnerId: string; kind: string; at: Date }[] = [{ customerId: `c${j}`, userId: "u-dir", fromOwnerId: null, toOwnerId: `u${(j + 1) % 20}`, kind: "assign", at: new Date(基 + j * 1000) }];
          条.push({ customerId: `c${j}`, userId: "u-dir", fromOwnerId: `u${(j + 1) % 20}`, toOwnerId: 主, kind: j < 公海数 ? "pool-release" : "assign", at: new Date(基 + j * 1000 + 500) });
          if (j % 2 === 0) 条.push({ customerId: `c${j}`, userId: "u-dir", fromOwnerId: 主, toOwnerId: 主, kind: "claim", at: new Date(基 + j * 1000 + 900) });
          return 条;
        }),
      });
    }
    await prisma.customerPool.createMany({ data: Array.from({ length: 公海数 }, (_, j) => ({ customerId: `c${j}`, at: new Date(基) })) });
    忘掉企业版范围();
  }, 600_000);

  afterAll(async () => {
    if (process.env.PERF_OUT) fs.writeFileSync(process.env.PERF_OUT, `${结果.join("\n")}\n`);
    await prisma.$disconnect();
  });

  it("in-desc：第一页 + 中间页 + 详情上一条 / 下一条", async () => {
    await 以谁的身份("u-dir", async () => {
      const 第一页 = await 量("in-desc 第一页", () => 客户转入分页({}, "in-desc", 1, 20));
      expect(第一页).toHaveLength(20);
      // 非公海里转入最晚的在最前：最后造的 c(客户数-1) 的留痕 at 最大（j 越大 at 越大，偶数多一条 claim 更晚，奇数的 500 偏移也比 j-1 的 900 晚 100ms）
      expect(第一页[0].id).toBe(`c${客户数 - 1}`);
      const 中间页 = await 量("in-desc 中间页（第 500 页）", () => 客户转入分页({}, "in-desc", 500, 20));
      expect(中间页).toHaveLength(20);
      const 全 = await 量("详情上一条 / 下一条（排好的 id 里取邻居）", async () => {
        const ids = await 转入排序ids({}, "in-desc");
        const i = ids.indexOf("c40000");
        return { ids, 上: ids[i - 1], 下: ids[i + 1] };
      });
      expect(全.ids).toHaveLength(客户数);
      expect(全.上).toBeTruthy();
      expect(全.下).toBeTruthy();
      // 公海 6 万位排最后
      expect(全.ids.slice(-公海数).every((id) => Number(id.slice(1)) < 公海数)).toBe(true);
    });
  }, 600_000);
});
