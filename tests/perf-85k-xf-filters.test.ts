/**
 * 客户列表「更多筛选」新条目（xf）在 8.6 万客户上翻第 1 / 3 页要多久（1216A-41）。
 * 平时跳过：BIG=1 [PERF_OUT=结果文件] npx vitest run tests/perf-85k-xf-filters.test.ts
 * 每个筛选：取条件 + 数总数 + 取第 N 页（20 条，默认序），各量 PERF_RUNS 次（默认 20）取中位；线 = 不带筛选的同一页中位 × 1.3 且不过 300 毫秒（写进结果，超线的断言挂）。
 * 造数（T-0171 改）：约一半客户没有邮箱；三分之一客户有第二位联系人、其中两成带邮箱（约 2,900 位「第一位没有、第二位有」的例外，电话例外约 7,200 位）；五分之一客户有签约。
 * 每次打开前先写一笔客户，量的是没有暂存的那一次。
 * 数据全是编造的；时间用固定起点往后排，不跟真实今天走。
 */
import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 客户筛选条件, 客户行字段 } from "@/app/(app)/customers/query";

const 客户数 = 86_000;
const 线 = 300;
const 基准: Record<number, number> = {};
const 结果: string[] = [];
const 起点 = 946_684_800_000;
const 天 = 86_400_000;
const 中位 = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const 方式 = ["指定分配", "自动分配", "公海捞取", "暂不分配", "个人自持"];
const 线们 = ["内贸", "外贸", "通用"];
const enc = encodeURIComponent;
const 次数 = Number(process.env.PERF_RUNS ?? 20);
const 筛们: [string, string][] = [
  ["不带筛选（基准）", ""],
  ["最近跟进 日期段", "lastfollow:2000-03-01~2000-04-30"],
  ["预计签约 日期段", "expectedsign:2000-06-01~2000-09-30"],
  ["分配方式 多选", `assignway:${enc("指定分配")},${enc("自动分配")}`],
  ["业务线 多选", `bizline:${enc("外贸")}`],
  ["邮箱 有", "hasemail:1"], ["邮箱 无", "hasemail:0"],
  ["微信 有", "haswechat:1"], ["微信 无", "haswechat:0"],
  ["官网 有", "haswebsite:1"],
  ["地址 有", "hasaddress:1"], ["地址 无", "hasaddress:0"],
  ["介绍人 有", "hasreferrer:1"],
  ["联系电话 有", "hasphone:1"], ["联系电话 无", "hasphone:0"],
  ["金额区间", "amount:20000~60000"],
  ["多项叠加", `hasemail:1;assignway:${enc("指定分配")};lastfollow:2000-02-01~2000-06-30;hasphone:1`],
];

describe.runIf(process.env.BIG === "1")("客户列表 xf 筛选 · 8.6 万客户", () => {
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    忘掉企业版范围();
    await prisma.user.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ id: `u${i}`, email: `u${i}@t`, password: "x", name: `销售${i}`, role: i === 0 ? "ADMIN" : "SALES" })) });
    await prisma.entMember.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ userId: `u${i}`, bizRole: i === 0 ? "director" : "sales" })) });
    const 批 = 2000;
    for (let i = 0; i < 客户数; i += 批) {
      const n = Math.min(批, 客户数 - i);
      const 号 = (k: number) => i + k;
      await prisma.customer.createMany({
        data: Array.from({ length: n }, (_, k) => ({
          id: `c${号(k)}`, name: `客户${号(k)}`, phone: "", salesOwnerId: `u${号(k) % 20}`,
          assignWay: 号(k) % 7 === 0 ? null : 方式[号(k) % 5], bizLine: 号(k) % 4 === 0 ? null : 线们[号(k) % 3],
          addrDetail: 号(k) % 3 === 0 ? "示例路 1 号" : 号(k) % 5 === 0 ? "" : null,
          lastFollowAt: 号(k) % 6 === 0 ? null : new Date(起点 + (号(k) % 400) * 天),
          expectedSignAt: 号(k) % 3 ? null : new Date(起点 + (号(k) % 500) * 天),
          referrerCustomerId: 号(k) > 100 && 号(k) % 9 === 0 ? `c${号(k) % 100}` : null,
          createdAt: new Date(起点 + 号(k) * 1000),
        })),
      });
      await prisma.customerExtra.createMany({
        data: Array.from({ length: n }, (_, k) => ({
          customerId: `c${号(k)}`, email: 号(k) % 20 === 1 ? `x${号(k)}@example.test` : null, wechat: 号(k) % 3 ? "wx" : "",
          website: 号(k) % 7 === 0 ? "example.test" : null,
        })).filter((_, k) => 号(k) % 10 !== 0),
      });
      await prisma.contact.createMany({
        data: Array.from({ length: n }, (_, k) => ({ id: `t${号(k)}`, customerId: `c${号(k)}`, name: "联系人", isPrimary: true, phone: 号(k) % 4 === 0 ? null : `139${String(号(k)).padStart(8, "0")}` })),
      });
      // 联系方式几行：一半客户的主联系人有邮箱、三成有微信，每三位客户多一位没标主的联系人带号
      await prisma.contactMethod.createMany({
        data: Array.from({ length: n }, (_, k) => 号(k)).flatMap((g) => [
          ...(g % 2 === 0 ? [{ id: `me${g}`, customerId: `c${g}`, contactId: `t${g}`, kind: "email", value: `m${g}@example.test`, numberKey: `me${g}` }] : []),
          ...(g % 10 < 3 ? [{ id: `mw${g}`, customerId: `c${g}`, contactId: `t${g}`, kind: "wechat", value: `wx_${g}`, numberKey: `mw${g}` }] : []),
        ]),
      });
      await prisma.contact.createMany({
        data: Array.from({ length: n }, (_, k) => 号(k)).filter((g) => g % 3 === 0).map((g) => ({ id: `v${g}`, customerId: `c${g}`, name: "另一位", isPrimary: false, phone: `138${String(g).padStart(8, "0")}` })),
      });
      await prisma.contactMethod.createMany({ data: Array.from({ length: n }, (_, k) => 号(k)).filter((g) => g % 15 === 0).map((g) => ({ id: `mv${g}`, customerId: `c${g}`, contactId: `v${g}`, kind: "email", value: `v${g}@example.test`, numberKey: `mv${g}` })) });
      const 签 = Array.from({ length: n }, (_, k) => 号(k)).filter((g) => g % 5 === 0);
      await prisma.contract.createMany({ data: 签.map((g) => ({ id: `h${g}`, customerId: `c${g}`, amount: (g % 1000) * 100, signedAt: new Date(起点) })) });
      await prisma.contractMoney.createMany({ data: 签.filter((g) => g % 10 === 0).map((g) => ({ contractId: `h${g}`, currency: "USD", amountExact: (g % 1000) * 100 })) });
    }
    mocks.user = { ...mocks.user, id: "u0" };
  }, 900_000);

  for (const [名, xf] of 筛们) {
    it(名, async () => {
      for (const 页 of [1, 3]) {
        const 用: number[] = [];
        for (let r = 0; r < 次数; r++) {
          await prisma.customer.updateMany({ where: { id: "c0" }, data: { remark: `第 ${r} 次` } });
          const 起 = performance.now();
          await 以谁的身份("u0", async () => {
            const where = await 客户筛选条件(xf ? { xf } : {}, "u0");
            await Promise.all([
              prisma.customer.count({ where }),
              prisma.customer.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (页 - 1) * 20, take: 20, select: 客户行字段 }),
            ]);
          });
          用.push(performance.now() - 起);
        }
        const 中 = Math.round(中位(用));
        结果.push(`${名} 第 ${页} 页：${中} ms（原列表 ${基准[页] ?? "-"}；${用.map(Math.round).join(" / ")}）${中 > 线 ? " ← 超 300" : ""}${基准[页] && 中 > 基准[页] * 1.3 ? " ← 超 1.3 倍" : ""}`);
        if (process.env.PERF_OUT) fs.writeFileSync(process.env.PERF_OUT, 结果.join("\n") + "\n");
        if (!xf) 基准[页] = 中;
        // 只量不挡（PERF_ASSERT=1 才断言）：改前改后对照时要把每一项都量完
        if (process.env.PERF_ASSERT === "1") {
          if (xf) expect(中, `${名} 第 ${页} 页比原列表慢过 1.3 倍`).toBeLessThanOrEqual(Math.max(基准[页] * 1.3, 30));
          expect(中, `${名} 第 ${页} 页太慢`).toBeLessThan(线);
        }
      }
      console.log(结果.slice(-2).join("\n"));
    }, 120_000);
  }
});
