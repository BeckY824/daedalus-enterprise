/**
 * 冷项目 / 回收节奏属性测试（Even 位清单第 4 条）：任意起算日、任意经过天数、跨月 / 跨年 / 闰日，同一条节奏。
 * 口径（M-公海-22 / M-公海-41 / E-990 / E-1019）：>=90 天没动静标冷（含端点）；43 天起放回不限量；
 * 读冷项目起算日 = 计时起算日({系统起算日, 导入完成日})，导入完成日 + 30。
 * 不写日历日期常量当「今天」：时刻一律由「自 1970 起的天数」这类相对整数生成，期望值跟着输入算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fc from "fast-check";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海 } from "@/app/(app)/projects/actions";
import { saveBusiness, getBusiness } from "@/lib/business";
import { beijingDay } from "@/lib/business-clock";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 冷项目新节奏key, 新节奏档 } from "@/lib/enterprise/cold-rhythm";
import { 读冷项目 } from "@/lib/enterprise/tri-state-detail";
import { 计时起算日, 差天, 加天, 导入豁免天数 } from "@/lib/enterprise/tri-state";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 合收回次数, 收回次数筛, 收回次数筛们, 数收回次数 } from "@/lib/project/recycle-count";

const 天 = 86_400_000;
/** 起算时刻：自 1970 起的天数（相对整数，覆盖几十年里所有闰日、月末、年末），加一天内的毫秒 */
const 起点天 = fc.integer({ min: 0, max: 25_000 });
const 日内毫秒 = fc.integer({ min: 0, max: 天 - 1 });
const 时刻 = fc.tuple(起点天, 日内毫秒).map(([d, ms]) => new Date(d * 天 + ms));
const 经过 = fc.integer({ min: 0, max: 800 });
const 次数 = { numRuns: 100 };

describe("日期算术：任意起算日、跨月 / 跨年 / 闰日不跳号", () => {
  it("差天(d, 加天(d, n)) = n；加天 单调（n 大的日子不早于 n 小的）", () => {
    fc.assert(fc.property(时刻, 经过, 经过, (t, a, b) => {
      const d = beijingDay(t);
      expect(差天(d, 加天(d, a))).toBe(a);
      expect(加天(d, a) <= 加天(d, a + b)).toBe(true);
      expect(差天(加天(d, a), 加天(d, a + b))).toBe(b);
    }), 次数);
  });

  it("逐日 +1 天不跳号、不重号（任意起算日起连走 400 天，含闰日 / 月末 / 年末）", () => {
    fc.assert(fc.property(时刻, (t) => {
      let 前 = beijingDay(t);
      for (let i = 1; i <= 400; i++) {
        const 今 = 加天(前, 1);
        expect(差天(前, 今)).toBe(1);
        expect(今 > 前).toBe(true);
        前 = 今;
      }
    }), 次数);
  });

  it("北京日：同一时刻加整天，日期字符串差 = 加的天数（跨时区边界：任意时刻点都一样）", () => {
    fc.assert(fc.property(时刻, 经过, (t, n) => {
      expect(差天(beijingDay(t), beijingDay(new Date(t.getTime() + n * 天)))).toBe(n);
    }), 次数);
  });
});

describe("E-1019 起算日：max(系统起算日, 导入完成日 + 30)", () => {
  it("计时起算日 = 两者较晚的；都没有 = null；纯函数，不依赖真实今天", () => {
    const 可空日 = fc.option(时刻.map(beijingDay), { nil: null });
    fc.assert(fc.property(可空日, 可空日, (系统, 导入) => {
      const 得 = 计时起算日({ 系统起算日: 系统 ?? undefined, 导入完成日: 导入 });
      const 候选 = [系统, 导入 ? 加天(导入, 导入豁免天数) : null].filter((x): x is string => !!x).sort();
      expect(得).toBe(候选.length ? 候选[候选.length - 1] : null);
    }), 次数);
  });

  it("导入豁免恰为 30 天，且导入越晚起算日不会越早（单调）", () => {
    expect(导入豁免天数).toBe(30);
    fc.assert(fc.property(时刻, 经过, (t, n) => {
      const a = beijingDay(t);
      const b = 加天(a, n);
      expect(计时起算日({ 导入完成日: a })! <= 计时起算日({ 导入完成日: b })!).toBe(true);
    }), 次数);
  });
});

/* ---- 以下要库：每轮造数，轮数收小以保单文件 <60 秒 ---- */
type 人 = { id: string; name: string; role: string };
const 还原: (() => void)[] = [];
let 序号 = 0;
let 乙: 人;
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 开 = () => {
  还原.push(注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 试验田: true, 签发时间: new Date().toISOString() } })));
  还原.push(注入开关读取((k) => (k === 冷项目新节奏key ? true : undefined)));
};
const 造人 = async (email: string, role: string, bizRole: string): Promise<人> => {
  const u = await raw.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: email, role };
};
const 造冷项目 = async (owner: 人, 老天: number, 建于?: Date) => {
  const c = await raw.customer.create({ data: { name: `属性客户${++序号}`, phone: "", salesOwnerId: owner.id, contacts: { create: { name: "联", phone: `138${String(20000000 + 序号)}`, isPrimary: true } } } });
  const p = await raw.project.create({ data: { name: "冷线索", customerId: c.id, ownerId: owner.id, creatorId: owner.id } });
  await raw.project.update({ where: { id: p.id }, data: { createdAt: new Date((建于 ?? new Date()).getTime() - 老天 * 天) } });
  return { c: c.id, p: p.id };
};

describe("库内属性（E-990 / E-1019）", () => {
  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    const 总管 = await 造人("dir@x", "ADMIN", "director");
    乙 = await 造人("yi@x", "SALES", "sales");
    当(总管);
    await saveBusiness({ ...(await getBusiness()), projectMode: true });
    await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: JSON.stringify(true) }, create: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
    await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: true } });
    invalidateSettingsCache();
    忘掉企业版范围();
    开();
  });
  afterEach(() => {
    while (还原.length) 还原.pop()!();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    忘掉企业版范围();
  });

  it("E-1019：读冷项目 在任意「现在」、任意导入日下 = 差天(计时起算日 vs 项目最近动静日, 今天)，没导入记录 = 项目建档日起的天数", async () => {
    const 系统起算日 = (await 生效组织规则()).超时回收.起算日 || undefined;
    await fc.assert(fc.asyncProperty(时刻, fc.integer({ min: 新节奏档.标冷, max: 400 }), fc.option(fc.integer({ min: 0, max: 400 }), { nil: null }), async (现在, 老, 导入前) => {
      const { c, p } = await 造冷项目(乙, 老, 现在);
      let 起算: string | null = 系统起算日 ?? null;
      if (导入前 !== null) {
        const 导入于 = new Date(现在.getTime() - 导入前 * 天);
        const 批 = await raw.entImportBatch.create({ data: { source: "excel", status: "done", finishedAt: 导入于 } });
        await raw.entImportRow.create({ data: { batchId: 批.id, entity: "customer", externalId: `x${序号}`, targetId: c, kind: "create", written: "{}" } });
        起算 = 计时起算日({ 系统起算日, 导入完成日: beijingDay(导入于) });
      }
      const 建档日 = beijingDay(new Date(现在.getTime() - 老 * 天));
      const 今天 = beijingDay(现在);
      const 预期 = 差天(起算 && 建档日 < 起算 ? 起算 : 建档日, 今天);
      const 得 = (await 读冷项目([p], 现在))[p];
      if (预期 >= 新节奏档.标冷) expect(得).toBe(预期); else expect(得).toBeUndefined();
    }), { numRuns: 12 });
  }, 55_000);

  it("E-990：当天已放满任意条（0~40），冷天数 >= 三选一档的项目任意批量放回，一条都不被数量上限挡", async () => {
    const 原因 = (await 退回原因选项())[0];
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: 40 }), fc.array(fc.integer({ min: 新节奏档.三选一, max: 300 }), { minLength: 1, maxLength: 4 }), async (已放, 老们) => {
      const 人 = await 造人(`b${++序号}@x`, "SALES", "sales");
      const day = beijingDay(new Date());
      if (已放) await raw.entReleaseCap.createMany({ data: Array.from({ length: 已放 }, (_, i) => ({ userId: 人.id, day, kind: "customer", targetId: `垫-${人.id}-${i}`, status: "已放回" })) });
      for (const 老 of 老们) {
        const { p } = await 造冷项目(人, 老);
        当(人);
        const r = await 以谁的身份(人.id, () => 放回项目公海(p, 原因));
        expect(r).not.toMatchObject({ 待审批: true });
        expect(!!(await raw.project.findUnique({ where: { id: p } }))?.pooledAt).toBe(true);
        expect(await raw.entReleaseCap.count({ where: { userId: 人.id, targetId: p } })).toBe(0);
      }
    }), { numRuns: 8 });
  }, 55_000);
});

describe("回收计数 recycle-count.ts", () => {
  /** 假库：只回 projectNodeLog.findMany 的行，行数由生成器定；不看时间，所以任意起算日、跨月 / 跨年 / 闰日都不影响计数 */
  const 假库 = (行们: { projectId: string }[]) => ({ projectNodeLog: { findMany: async (a: { where: { projectId: { in: string[] } } }) => 行们.filter((r) => a.where.projectId.in.includes(r.projectId)) } }) as never;
  const 项目ids = fc.uniqueArray(fc.constantFrom("a", "b", "c", "d", "e"), { minLength: 1, maxLength: 5 });

  it("数收回次数 = 每个项目的留痕行数：不出负数、没收回的不在表里、重复传同一 id 不重复计", async () => {
    await fc.assert(fc.asyncProperty(项目ids, fc.array(fc.constantFrom("a", "b", "c", "d", "e", "z"), { maxLength: 40 }), async (ids, 行ids) => {
      const 得 = await 数收回次数([...ids, ...ids], 假库(行ids.map((projectId) => ({ projectId }))));
      for (const id of ids) expect(得.get(id) ?? 0).toBe(行ids.filter((x) => x === id).length);
      for (const [k, v] of 得) { expect(v).toBeGreaterThan(0); expect(ids).toContain(k); }
    }), 次数);
  });

  it("单调：多一次收回，计数 +1（不减、不跳号）；起算日 / 时刻不参与", async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: 30 }), 时刻, async (n, _t) => {
      const 前 = (await 数收回次数(["a"], 假库(Array.from({ length: n }, () => ({ projectId: "a" })))))?.get("a") ?? 0;
      const 后 = (await 数收回次数(["a"], 假库(Array.from({ length: n + 1 }, () => ({ projectId: "a" })))))?.get("a") ?? 0;
      expect(前).toBe(n);
      expect(后 - 前).toBe(1);
    }), 次数);
  });

  it("空列表不查库、返回空表", async () => {
    const 得 = await 数收回次数([], { projectNodeLog: { findMany: async () => { throw new Error("不该查库"); } } } as never);
    expect(得.size).toBe(0);
  });

  it("筛选：0 / 1 / 2 正好、3 及以上；空 = 不限；乱传当不限；任意非负次数恰好落进一档", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 1000 }), (n) => {
      expect(合收回次数(n, "")).toBe(true);
      expect(合收回次数(n, "3")).toBe(n >= 3);
      for (const v of ["0", "1", "2"]) expect(合收回次数(n, v)).toBe(n === Number(v));
      const 命中 = ["0", "1", "2", "3"].filter((v) => 合收回次数(n, v));
      expect(命中.length).toBe(1);
    }), 次数);
    fc.assert(fc.property(fc.anything(), (x) => {
      const r = 收回次数筛(x);
      expect(收回次数筛们.some((o) => o.value === r)).toBe(true);
      if (typeof x !== "string" || !收回次数筛们.some((o) => o.value === x)) expect(r).toBe("");
    }), 次数);
  });
});
