/**
 * T-0086 公海计时的随机顺序测试：三态夜扫、领取、退回任意穿插，时间往前走。
 * 「夜扫」= 当天夜里那遍加早间提醒：提醒没发够三次，夜扫不收客户。
 * 永远成立：客户不丢；要么在公海、要么有且只有一位负责人，和按操作记下来的一致；
 * 夜扫收走的客户，从接手那天起（扣掉驻场暂缓冻结的天数）至少走满 沉睡到进公海 的天数；
 * 同一位不收两遍到通知两遍；被拒的操作什么都不改、不发通知。
 * 挂了会打印种子和删到不能再删的动作序列。长测：FUZZ_SEEDS=30 FUZZ_STEPS=200
 */
import { describe, it, expect, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { saveBusiness, getBusiness } from "@/lib/business";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 退回原因选项 } from "@/app/(app)/customers/pool-actions"; import { 领取 } from "@/actions/pool-claim-actions";
import { 三态夜扫, 三态扫过键 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { beijingDay } from "@/lib/business-clock";
import { 补内贸线 } from "./helpers/seed-line";

const 天 = 86_400_000;
const 基 = 1_550_021_600_000; // 固定时钟，北京时间上午（过了早间提醒时刻）
const 满 = 默认三态规则.内贸.待回收 + 默认三态规则.内贸.进公海;
const 客数 = 3;
const 步数 = Number(process.env.FUZZ_STEPS ?? 30);
const 种子数 = Number(process.env.FUZZ_SEEDS ?? 3);
/** 挂过的种子：固定下来当回归用例 */
const 固定种子: number[] = [];

function 随机(seed: number) {
  let a = seed >>> 0;
  return (n: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296 * n) | 0;
  };
}

const 袋 = ["夜扫", "夜扫", "夜扫", "夜扫", "领取", "领取", "领取", "退回"] as const;
type 步 = { 做: (typeof 袋)[number]; 客: number; 人: number; 过: number };
/** 每个种子开头固定走一遍关键动作：发满三次提醒后被夜扫收走，再领、退、领 */
const 垫步: 步[] = [
  ...[180, 10, 10, 9, 1].map((过) => ({ 做: "夜扫" as const, 客: 0, 人: 0, 过 })),
  ...([["领取", 0], ["退回", 0], ["领取", 2]] as const).map(([做, 客]) => ({ 做, 客, 人: 1, 过: 0 })),
];
const 造步 = (seed: number): 步[] => {
  const r = 随机(seed);
  return [...垫步, ...Array.from({ length: 步数 }, () => ({ 做: 袋[r(袋.length)], 客: r(客数), 人: r(2), 过: [0, 1, 30, 100, 200][r(5)] }))];
};
const 写步 = (s: 步) => `${s.做}(客户${s.客},销售${s.人},过${s.过}天)`;

async function 跑(步们: 步[]): Promise<string[]> {
  vi.setSystemTime(new Date(基));
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 建人 = async (email: string, bizRole: string, managerId: string | null = null, role = "SALES") => {
    const id = (await raw.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await raw.entMember.create({ data: { userId: id, bizRole, managerId, line: "内贸" } });
    return id;
  };
  const 总管 = await 建人("dir@x", "director", null, "ADMIN");
  const 上级 = await 建人("mgr@x", "sales_mgr");
  const 销 = [await 建人("a@x", "sales", 上级), await 建人("b@x", "sales", 上级)];
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id, role: id === 总管 ? "ADMIN" : "SALES" }; 忘掉企业版范围(); };
  const 以 = <T,>(id: string, fn: () => Promise<T>) => { 当(id); return 以谁的身份(id, fn); };
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await 补内贸线();
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(new Date(基)) }, 三态: { ...默认三态规则, 开: true } });
  invalidateSettingsCache();
  忘掉企业版范围();

  const 客们: string[] = [];
  for (let i = 0; i < 客数; i++) {
    客们.push((await raw.customer.create({ data: { name: `客户${i}`, phone: "", salesOwnerId: 销[i % 2], contacts: { create: { name: `联系人${i}`, phone: `1390000000${i}`, isPrimary: true } } } })).id);
  }
  const 归: (number | null)[] = 客们.map((_, i) => i % 2);
  const 接手天 = 客们.map(() => 0);
  const 见过 = new Set<string>();
  const 新通知 = async () => {
    await 等通知推完();
    const 新 = (await raw.entNotice.findMany({ select: { id: true, userId: true, title: true, body: true } })).filter((x) => !见过.has(x.id));
    for (const x of 新) 见过.add(x.id);
    return 新.map((x) => `${x.userId}|${x.title}|${x.body}`);
  };
  const 在公海 = async () => new Set((await raw.customerPool.findMany({ select: { customerId: true } })).map((p) => p.customerId));
  const 轨: string[] = [];
  let 今 = 0;
  for (const [n, s] of 步们.entries()) {
    const 说 = `第 ${n} 步 ${写步(s)}`;
    今 += s.过;
    const 现在 = new Date(基 + 今 * 天);
    vi.setSystemTime(现在);
    const i = s.客;
    let ok = true;
    let 收了: number[] = [];
    let 通知: string[] = [];
    if (s.做 === "夜扫") {
      当(总管);
      await 三态夜扫(现在);
      通知 = await 新通知();
      const 池 = await 在公海();
      收了 = 客们.flatMap((c, k) => (归[k] !== null && 池.has(c) ? [k] : []));
      for (const k of 收了) {
        expect(今 - 接手天[k], `${说}：客户${k} 接手没走满天数就被夜扫收走`).toBeGreaterThanOrEqual(满);
        归[k] = null;
      }
      // 当天停机重来（扫过记号丢了）：不再收、不再通知
      await raw.setting.deleteMany({ where: { key: 三态扫过键 } });
      invalidateSettingsCache();
      await 三态夜扫(现在);
      expect(await 新通知(), `${说}：同一天重扫又发了通知`).toEqual([]);
      expect((await 在公海()).size, `${说}：同一天重扫又收了客户`).toBe(池.size);
      await 钟上三态提醒(现在);
      通知 = [...通知, ...(await 新通知())];
    } else {
      if (s.做 === "领取") {
        const r = await 以(销[s.人], () => 领取([客们[i]]));
        ok = r.ok && (r.updated ?? 0) > 0;
        if (ok) { expect(归[i], `${说}：不在公海的客户被领走`).toBeNull(); 归[i] = s.人; 接手天[i] = 今; }
      } else {
        const r = await 以(销[s.人], async () => 放进公海([客们[i]], (await 退回原因选项())[0]));
        ok = r.ok && (r.updated ?? 0) > 0;
        if (ok) { expect(归[i], `${说}：不是自己名下的客户退进了公海`).toBe(s.人); 归[i] = null; }
      }
      通知 = await 新通知();
      if (!ok) expect(通知, `${说}：没办成的操作发了通知`).toEqual([]);
    }
    expect(new Set(通知).size, `${说}：同一人收了两条一样的`).toBe(通知.length);

    const 池 = await 在公海();
    for (let k = 0; k < 客数; k++) {
      const c = await raw.customer.findUnique({ where: { id: 客们[k] }, select: { salesOwnerId: true } });
      expect(c, `${说}：客户${k} 丢了`).not.toBeNull();
      const 谁 = 销.indexOf(c!.salesOwnerId ?? "");
      expect({ 池: 池.has(客们[k]), 主: 谁 < 0 ? null : 谁 }, `${说}：客户${k} 归属对不上`).toEqual({ 池: 归[k] === null, 主: 归[k] });
    }
    轨.push(`${s.做}|${今}|${i}|${ok}|${收了.join("")}|${通知.length}|${归.join(",")}`);
  }
  return 轨;
}

/** 挂了就一步步删，删到还能挂的最短序列 */
async function 缩短(步们: 步[], 原错: string) {
  // 只认同一种失败（去掉「第几步 …」之后的话一样），不然会缩到另一个毛病上
  const 类 = (m: string) => m.replace(/第 \d+ 步 [^：]*：/g, "").replace(/客户\d/g, "客户");
  let 最短 = 步们;
  for (let i = 最短.length - 1; i >= 0; i--) {
    const 试 = 最短.filter((_, j) => j !== i);
    try { await 跑(试); } catch (e) { if (类((e as Error).message) === 类(原错)) 最短 = 试; }
  }
  return 最短.map(写步).join(" → ");
}

afterEach(async () => { await 等通知推完(); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("公海计时：随机顺序下不变量都成立", () => {
  for (const seed of [...固定种子, ...Array.from({ length: 种子数 }, (_, i) => 1000 + i * 7919)]) {
    it(`种子 ${seed}：跑两遍结果一致`, async () => {
      vi.stubEnv("CRM_ENTERPRISE", "1");
      vi.useFakeTimers({ toFake: ["Date"] });
      const 步们 = 造步(seed);
      let 一: string[];
      try { 一 = await 跑(步们); }
      catch (e) { throw new Error(`种子 ${seed}：${(e as Error).message}\n最短顺序：${await 缩短(步们, (e as Error).message)}`); }
      // 客户 id 每遍不同，轨迹里只有下标，可直接比
      expect(await 跑(步们)).toEqual(一);
      const 分 = 一.map((x) => x.split("|"));
      expect({
        夜扫收过: 分.some((x) => x[4] !== ""),
        领成过: 分.some((x) => x[0] === "领取" && x[3] === "true"),
        退成过: 分.some((x) => x[0] === "退回" && x[3] === "true"),
      }, "这个种子没走到关键动作").toEqual({ 夜扫收过: true, 领成过: true, 退成过: true });
    }, 280_000);
  }
});
