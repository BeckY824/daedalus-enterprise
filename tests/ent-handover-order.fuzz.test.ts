/**
 * T-0086 离职交接的随机顺序测试：停用 / 启用账号、发起、确认、拒收、撤回、超期作废扫描任意穿插。
 * 把人恢复启用时，还没确认的离职交接整批撤回（这是现有规矩，模型照着记）。
 * 不变量（每一步后查）：
 *   1. 一位客户最多一笔待确认的交接
 *   2. 客户负责人只在确认成功时换成那笔的接手人（不丢人、不提前转）
 *   3. 交接单状态和成功的操作一一对应：被拒的操作不改单子；离职交接不会被超期扫描作废
 *   4. 被拒的操作不发通知；同一步里同一人不收两条一样的
 * 挂了会打印种子和删到不能再删的动作序列。长测：FUZZ_SEEDS=30 FUZZ_STEPS=200
 */
import { describe, it, expect, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { reactivateUser } from "@/app/(app)/settings/member-status-actions";
import { 交接客户 } from "@/app/(app)/projects/handover/actions";
import { 确认交接, 撤回交接, 拒收交接 } from "@/app/(app)/customers/handover-actions";
import { 挂起移交作废 } from "@/lib/enterprise/handover-expire";
import { 等通知推完 } from "@/lib/enterprise/notify";

const 种子数 = Number(process.env.FUZZ_SEEDS ?? 3);
const 步数 = Number(process.env.FUZZ_STEPS ?? 30);
const 固定种子: number[] = [];
const 天 = 86_400_000;
const 基 = 1_760_000_000_000; // 固定时钟，不依赖今天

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

const 动作名 = ["停用", "启用", "发起", "确认", "拒收", "撤回", "超期扫描"] as const;
type 步 = { 做: (typeof 动作名)[number]; 客: number; 接: number };
const 造步 = (seed: number): 步[] => {
  const r = 随机(seed);
  // 停用、发起、确认多给几份，走得到转成
  const 袋 = [0, 0, 0, 1, 2, 2, 2, 2, 3, 3, 3, 4, 5, 6].map((i) => 动作名[i]);
  // 末尾固定补一轮停用、发起、确认：随机段一次都没转成时三位客户都还在离职人名下，这一轮必定转成
  const 收尾 = (["停用", "发起", "确认"] as const).map((做) => ({ 做, 客: 0, 接: 0 }));
  return [{ 做: "停用", 客: 0, 接: 0 }, ...Array.from({ length: 步数 }, () => ({ 做: 袋[r(袋.length)], 客: r(3), 接: r(2) })), ...收尾];
};

async function 跑(步们: 步[]): Promise<string[]> {
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (email: string, bizRole: string, managerId: string | null = null, role = "SALES") => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
    return id;
  };
  const 系统 = await 建人("sys", "director", null, "ADMIN");
  const 上级 = await 建人("mgr", "sales_mgr");
  const 离 = await 建人("leaver", "sales", 上级);
  const 接手们 = [await 建人("taker1", "sales", 上级), await 建人("taker2", "sales", 上级)];
  const 客们: string[] = [];
  for (let i = 0; i < 3; i++) 客们.push((await prisma.customer.create({ data: { name: `客户${i}`, phone: `1390000000${i}`, salesOwnerId: 离 } })).id);
  const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id, role: id === 系统 ? "ADMIN" : "SALES" }; };

  const 归: string[] = 客们.map(() => 离);
  const 单: { id: string; 客: number; 接: string; 态: string }[] = [];
  const 见过 = new Set<string>();
  const 轨: string[] = [];
  let 在职 = true;
  for (const [n, s] of 步们.entries()) {
    const 说 = `第 ${n} 步 ${s.做}（客户${s.客}）`;
    const 现在 = new Date(基 + n * 天);
    vi.setSystemTime(现在);
    const 待 = 单.find((d) => d.客 === s.客 && d.态 === "待确认");
    const 上一张 = 单.filter((d) => d.客 === s.客).at(-1); // 没有待确认时拿已了结的单子重放一次
    const d = 待 ?? 上一张;
    let ok = true;
    if (s.做 === "停用") { 当(系统); ok = (await deactivateUser(离, "")).ok; if (ok) 在职 = false; }
    else if (s.做 === "启用") {
      当(系统); ok = (await reactivateUser(离)).ok;
      // 本来就在职的再点一次什么都不动
      if (ok && !在职) { 在职 = true; for (const x of 单) if (x.态 === "待确认") x.态 = "已撤回"; }
    }
    else if (s.做 === "发起") {
      当(上级);
      // 人在职时页面上没有这个入口，接口直接挡
      const r = 在职 ? await 交接客户(离, 客们[s.客], 接手们[s.接]).catch((e: Error) => { if (e.message !== "FORBIDDEN") throw e; return { ok: false as const, error: e.message }; })
        : await 交接客户(离, 客们[s.客], 接手们[s.接]);
      if (在职) expect(r.ok, `${说}：在职的人也能交接`).toBe(false);
      ok = r.ok;
      if (r.ok) 单.push({ id: (r as { 交接: string }).交接, 客: s.客, 接: 接手们[s.接], 态: "待确认" });
    } else if (s.做 === "超期扫描") await 挂起移交作废(现在);
    else if (d) {
      当(s.做 === "撤回" ? 上级 : d.接);
      const r = s.做 === "确认" ? await 确认交接(d.id) : s.做 === "拒收" ? await 拒收交接(d.id, "测试原因") : await 撤回交接(d.id);
      ok = r.ok;
      if (r.ok) {
        expect(d.态, `${说}：已了结的单子又处理成功了`).toBe("待确认");
        d.态 = s.做 === "确认" ? "已确认" : s.做 === "拒收" ? "已拒收" : "已撤回";
        if (s.做 === "确认") 归[d.客] = d.接;
      }
    } else ok = false;
    await 等通知推完();

    const 库单 = await prisma.entHandover.findMany({ select: { id: true, status: true } });
    expect(库单.length, `${说}：交接单数对不上`).toBe(单.length);
    for (const x of 单) expect(库单.find((y) => y.id === x.id)?.status, `${说}：单子状态对不上`).toBe(x.态);
    for (let i = 0; i < 3; i++) {
      expect(单.filter((x) => x.客 === i && x.态 === "待确认").length, `${说}：客户${i} 同时有两笔待确认`).toBeLessThanOrEqual(1);
      const c = await prisma.customer.findUniqueOrThrow({ where: { id: 客们[i] }, select: { salesOwnerId: true } });
      expect(c.salesOwnerId, `${说}：客户${i} 负责人对不上`).toBe(归[i]);
    }
    const 新 = (await prisma.entNotice.findMany({ select: { id: true, userId: true, title: true, body: true } })).filter((x) => !见过.has(x.id));
    for (const x of 新) 见过.add(x.id);
    if (!ok) expect(新.map((x) => x.title), `${说}：被拒的操作发了通知`).toEqual([]);
    expect(new Set(新.map((x) => `${x.userId}|${x.title}|${x.body}`)).size, `${说}：同一人收了两条一样的`).toBe(新.length);
    轨.push(`${s.做}|${s.客}|${ok}|${新.length}|${单.map((x) => x.态).join(",")}`);
  }
  return 轨;
}

/** 挂了就一步步删，删到还能挂的最短序列 */
async function 缩短(步们: 步[], 原错: string) {
  // 只认同一种失败（去掉「第几步 谁」之后的话一样），不然会缩到另一个毛病上
  const 类 = (m: string) => m.replace(/第 \d+ 步 [^：]*：/g, "").replace(/客户\d/g, "客户");
  let 最短 = 步们;
  for (let i = 最短.length - 1; i >= 0; i--) {
    const 试 = 最短.filter((_, j) => j !== i);
    try { await 跑(试); } catch (e) { if (类((e as Error).message) === 类(原错)) 最短 = 试; }
  }
  return 最短.map((s) => `${s.做}(客户${s.客},接手${s.接})`).join(" → ");
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("离职交接：随机顺序下不变量都成立", () => {
  for (const seed of [...固定种子, ...Array.from({ length: 种子数 }, (_, i) => 1000 + i * 7919)]) {
    it(`种子 ${seed}：跑两遍结果一致`, async () => {
      vi.stubEnv("CRM_ENTERPRISE", "1");
      vi.useFakeTimers({ toFake: ["Date"] });
      const 步们 = 造步(seed);
      let 一: string[];
      try { 一 = await 跑(步们); }
      catch (e) { throw new Error(`种子 ${seed}：${(e as Error).message}\n最短顺序：${await 缩短(步们, (e as Error).message)}`); }
      expect(await 跑(步们)).toEqual(一);
      expect(一.some((x) => x.startsWith("确认|") && x.includes("|true|")), "这个种子一次都没确认成，没测到转人").toBe(true);
    }, 280_000);
  }
});
