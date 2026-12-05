/**
 * 进公海天数可自定义（最小 1）：待回收提醒日(N) 纯函数、校验、夜扫 + 提醒整条（N=9：第 0 / 3 / 6 天提醒、第 9 天进公海；N=21、N=30 不变）。日子都是改出来的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";
import { 待回收提醒日, 待回收提醒次数, 算三态, 加天, type 三态事实 } from "@/lib/enterprise/tri-state";
import { 默认组织规则, 默认三态规则, 进公海最小, 合上改动, 规整组织规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 进公海理由句, 进公海理由显示 } from "@/lib/enterprise/tri-state-label";

describe("待回收提醒日(N)", () => {
  it("1、2 每天一次；3–20 三次均分；≥21 照旧 N/3 间隔", () => {
    expect(待回收提醒日(1)).toEqual([0]);
    expect(待回收提醒日(2)).toEqual([0, 1]);
    expect(待回收提醒日(3)).toEqual([0, 1, 2]);
    expect(待回收提醒日(9)).toEqual([0, 3, 6]);
    expect(待回收提醒日(20)).toEqual([0, 6, 13]);
    expect(待回收提醒日(21)).toEqual([0, 7, 14]);
    expect(待回收提醒日(30)).toEqual([0, 10, 20]);
    expect(待回收提醒日(180)).toEqual([0, 60, 120]);
    expect([1, 2, 3, 9, 30].map(待回收提醒次数)).toEqual([1, 2, 3, 3, 3]);
  });
});

describe("校验与理由句", () => {
  it("下限 1：0 被拒、1 通过；存着的 1 不退默认", () => {
    expect(进公海最小).toBe(1);
    const 改 = (n: number) => 合上改动(默认组织规则, { 三态: { 外贸: { 进公海: n } } });
    expect(改(0)).toEqual({ error: "外贸客户的进入即将回收后进公海的天数请填 1–365 的整数" });
    expect(改(1)).not.toHaveProperty("error");
    expect(规整组织规则({ 三态: { 内贸: { 沉睡: 90, 待回收: 180, 进公海: 1 } } }).三态.内贸.进公海).toBe(1);
  });
  it("理由句按次数写，老行「3 次」按现在的次数显示", () => {
    expect(进公海理由句(1)).toBe("进入即将回收满 1 天、1 次提醒都没人处理，自动进客户公海");
    expect(进公海理由显示("待回收满 2 天、3 次提醒都没人处理，自动进客户公海")).toBe("进入即将回收满 2 天、2 次提醒都没人处理，自动进客户公海");
    expect(进公海理由显示("待回收满 30 天、3 次提醒都没人处理，自动进客户公海")).toBe(进公海理由句(30));
  });
});

const 起 = "2026-11-01";
const 日 = (n: number) => 加天(起, n);
describe("纯函数推演：每天发提醒（小 N 也能进公海）", () => {
  const 跑 = (N: number, R = 100) => {
    const 规则 = { ...默认三态规则, 开: true, 内贸: { 沉睡: 60, 待回收: R, 进公海: N } };
    let 次 = 0, 最近: string | null = null;
    const 发: number[] = [];
    let 进: number | null = null;
    for (let n = R; n < R + N + 40; n++) {
      const f = { 有负责人: true, 在公海: false, 已删: false, 无效: false, 负责人是市场: false, 最近沟通日: null, 最近推进日: null, 导入完成日: null, 系统起算日: 起, 项目们: [], 成交成立日: null, 推后们: [], 换负责人们: [], 本轮待回收提醒次数: 次, 本轮最近待回收提醒日: 最近, 本轮进入沉睡提醒日: 日(60) } as unknown as 三态事实;
      const r = 算三态(f, 规则, 日(n));
      if (!r.计时) throw new Error("不计时");
      if (r.状态 === "该进公海") { 进 = n - R; break; }
      if (r.提醒?.事由 === "待回收提醒") { 次 = r.提醒.第几次!; 最近 = 日(n); 发.push(n - R); }
    }
    return { 发, 进 };
  };
  it.each([[1, [0], 1], [2, [0, 1], 2], [3, [0, 1, 2], 3], [9, [0, 3, 6], 9], [20, [0, 6, 13], 20], [21, [0, 7, 14], 21], [30, [0, 10, 20], 30], [180, [0, 60, 120], 180]])("N=%i：提醒第 %j 天，第 %i 天进公海", (N, 发, 进) => {
    expect(跑(N)).toEqual({ 发, 进 });
  });
});

describe("夜扫 + 提醒整条", () => {
  const 早 = (n: number) => new Date(`${日(n)}T00:10:00+08:00`);
  const 八点 = (n: number) => new Date(`${日(n)}T08:10:00+08:00`);
  let 乙: string, 总: string, 客户: string;
  const 待回收通知 = async () => (await prisma.entNotice.findMany({ where: { userId: 总, dedupeKey: { startsWith: "tri-daily:" }, title: { contains: "即将回收" } } })).length;
  const 在公海 = async () => !!(await prisma.customerPool.findUnique({ where: { customerId: 客户 } }));
  async function 过(n: number) {
    await 三态夜扫(早(n));
    await 钟上三态提醒(八点(n));
  }
  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
    总 = (await prisma.user.create({ data: { email: "z", name: "总", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.createMany({ data: [{ userId: 乙, bizRole: "sales", line: "内贸" }, { userId: 总, bizRole: "director", line: "内贸" }] });
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙, createdAt: new Date("2026-10-01T10:00:00+08:00") } })).id;
    await setSetting("business", { projectMode: true });
  });
  afterEach(async () => {
    await 等通知推完();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  const 设 = (N: number) => setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 }, 三态: { ...默认三态规则, 开: true, 内贸: { 沉睡: 30, 待回收: 60, 进公海: N } } });

  it("N=9：第 60 / 63 / 66 天各提醒一次、第 69 天进公海", async () => {
    await 设(9);
    const 看: number[] = [];
    let 前 = 0;
    for (let n = 0; n <= 69; n++) {
      if (n < 55 && n % 5) continue; // 前面不用天天扫
      await 过(n);
      const 后 = await 待回收通知();
      if (后 > 前) 看.push(n);
      前 = 后;
      if (n === 68) expect(await 在公海()).toBe(false);
    }
    expect(看).toEqual([60, 63, 66]);
    expect(await 在公海()).toBe(true);
    expect((await prisma.customerPool.findUniqueOrThrow({ where: { customerId: 客户 } })).reason).toBe("进入即将回收满 9 天、3 次提醒都没人处理，自动进客户公海");
  });

  it("N=21 回归：第 60 / 67 / 74 天提醒、第 81 天进公海", async () => {
    await 设(21);
    const 看: number[] = [];
    let 前 = 0;
    for (let n = 0; n <= 81; n++) {
      if (n < 55 && n % 5) continue;
      await 过(n);
      const 后 = await 待回收通知();
      if (后 > 前) 看.push(n);
      前 = 后;
      if (n === 80) expect(await 在公海()).toBe(false);
    }
    expect(看).toEqual([60, 67, 74]);
    expect(await 在公海()).toBe(true);
  });
});
