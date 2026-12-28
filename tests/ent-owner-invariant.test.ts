/**
 * 客户归属和公海不变量（T-1401）：固定种子随机做 领取、退回公海、分配、转让、停用后交接、项目丢单、改回、合并、撤回合并，每步后逐条核。
 * 红了按打出来的种子和步骤复现。OWNER_INV_GROUPS 放大组数。动作都走产品入口，被拒绝的跳过。测试数据都是编的。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 持有数 } from "@/lib/project/db";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 领取, 放进公海, 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 待确认的交接, 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 交接客户 } from "@/app/(app)/projects/handover/actions";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 组数 = Number(process.env.OWNER_INV_GROUPS) || 30, 步数 = 12, 上限 = 3, T0 = 1_700_000_000_000;
const 规矩 = ["唯一归属", "项目跟客户", "持有上限", "冷却", "撤回合并", "不丢东西", "留痕"] as const;
type 规矩名 = (typeof 规矩)[number];
const 违: Record<规矩名, string[]> = Object.fromEntries(规矩.map((k) => [k, [] as string[]])) as never;
const 次: Record<string, number> = {};

/** mulberry32 */
function 随机(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const 造人 = async (key: string, bizRole: string, role = "SALES"): Promise<人> => {
  const u = await raw.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "director" ? null : "内贸" } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

let 老板: 人, 销售: 人[] = [], 占位 = "", 客们: string[] = [];
const 停了 = new Set<string>();

async function 造一组() {
  await 等通知推完();
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围(); 停了.clear();
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 上限 } });
  老板 = await 造人("boss", "director", "ADMIN");
  销售 = [await 造人("s1", "sales"), await 造人("s2", "sales"), await 造人("s3", "sales")];
  占位 = (await raw.user.upsert({ where: { email: 无负责人占位邮箱 }, update: {}, create: { email: 无负责人占位邮箱, name: "无负责人", title: "", role: "SALES", password: "x", active: false } })).id;
  客们 = [];
  for (let i = 0; i < 4; i++) {
    const o = 销售[i % 3];
    const c = await raw.customer.create({ data: { name: `编造客户${i}`, phone: "", salesOwnerId: o.id, contacts: { create: { name: `联系人${i}`, phone: `1390000000${i}`, isPrimary: true } } } });
    await raw.followUp.create({ data: { customerId: c.id, ownerId: o.id, type: "电话", title: `编造沟通${i}`, content: "编造内容" } });
    await raw.project.create({ data: { name: `编造项目${i}`, customerId: c.id, ownerId: o.id, creatorId: o.id, bizLine: "内贸", phase: "商机", node: "首款到账" } });
    客们.push(c.id);
  }
}

/** 现在库里的样子（合并掉的客户在回收站里，默认读不到） */
async function 拍照() {
  const [客, 项, 联数, 沟数, 痕] = await Promise.all([
    raw.customer.findMany({ where: { id: { in: 客们 }, deletedAt: null }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } }),
    raw.project.findMany({ where: { deletedAt: null }, select: { id: true, customerId: true, ownerId: true, pooledAt: true, result: true } }),
    raw.contact.count(),
    raw.followUp.count(),
    raw.customerOwnerLog.groupBy({ by: ["customerId"], _count: true }),
  ]);
  return { 客, 项, 联数, 沟数, 痕: new Map(痕.map((x) => [x.customerId, x._count])) };
}
type 照 = Awaited<ReturnType<typeof 拍照>>;

/** 每步后核账：返回破了哪几条 */
async function 核(前: 照, 后: 照, 冷: Map<string, Set<string>>, 撤回中 = false) {
  const 破: [规矩名, string][] = [];
  for (const c of 后.客) {
    const 号 = 客们.indexOf(c.id);
    if (!!c.pool !== (c.salesOwnerId === 占位) || !c.salesOwnerId) 破.push(["唯一归属", `客户${号} 在公海=${!!c.pool} 负责人是占位=${c.salesOwnerId === 占位}`]);
    if (c.pool) for (const p of 后.项.filter((x) => x.customerId === c.id && !x.result)) {
      if (!p.pooledAt) 破.push(["项目跟客户", `客户${号} 在公海，名下没结束的项目不在公海`]);
    }
    const 原 = 前.客.find((x) => x.id === c.id);
    if (!原 || 原.salesOwnerId === c.salesOwnerId) continue;
    if ((后.痕.get(c.id) ?? 0) <= (前.痕.get(c.id) ?? 0)) 破.push(["留痕", `客户${号} 换了负责人没有新记录`]);
    if (!撤回中 && 冷.get(c.id)?.has(c.salesOwnerId)) 破.push(["冷却", `客户${号} 冷却期内回到原负责人`]);
  }
  for (const [i, s] of 销售.entries()) {
    const n = await 持有数(prisma, s.id);
    if (n > 上限) 破.push(["持有上限", `s${i + 1} 持有 ${n} > ${上限}`]);
  }
  if (后.联数 < 前.联数 || 后.沟数 < 前.沟数) 破.push(["不丢东西", `联系人 ${前.联数}→${后.联数} 沟通 ${前.沟数}→${后.沟数}`]);
  return 破;
}
const 条数 = (ids: string[]) => Promise.all(ids.map(async (id) => [
  await raw.contact.count({ where: { customerId: id } }), await raw.followUp.count({ where: { customerId: id } }), await raw.project.count({ where: { customerId: id, deletedAt: null } }),
]));

const 动作们 = ["领取", "退回", "分配", "转让", "交接", "丢单", "改回", "合并", "撤回合并"] as const;

async function 跑一组(seed: number) {
  const r = 随机(seed), 挑 = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  await 造一组();
  const 冷 = new Map<string, Set<string>>(), 步: string[] = [];
  for (let n = 0; n < 步数; n++) {
    vi.setSystemTime(T0 + (seed * 步数 + n) * 3_600_000);
    const 前 = await 拍照(), 动 = 挑(动作们);
    const 在职 = 销售.filter((s) => !停了.has(s.id)), 谁 = 挑(在职);
    const 号of = (id: string) => 客们.indexOf(id), 名 = (u: 人) => u.name.slice(2);
    const 在池 = 前.客.filter((c) => c.pool), 有主 = 前.客.filter((c) => !c.pool);
    let 成 = false, 话 = "", 撤回中 = false;
    const 补: [规矩名, string][] = [];
    try {
      if (动 === "领取" && 在池.length) {
        const c = 挑(在池); 话 = `${名(谁)} 领取 客户${号of(c.id)}`;
        成 = (await 以(谁, () => 领取([c.id]))).ok;
      } else if ((动 === "退回" || 动 === "转让") && 有主.length) {
        const c = 挑(有主), 主 = 在职.find((s) => s.id === c.salesOwnerId) ?? 老板;
        if (动 === "退回") { 话 = `${名(主)} 退回 客户${号of(c.id)}`; const 因 = (await 以(主, () => 退回原因选项()))[0]; 成 = (await 以(主, () => 放进公海([c.id], 因))).ok; }
        else { 话 = `${名(主)} 把 客户${号of(c.id)} 转给 ${名(谁)}`; 成 = (await 以(主, () => assignSalesOwner([c.id], 谁.id))).ok; }
      } else if (动 === "分配" && 前.客.length) {
        const c = 挑(前.客); 话 = `老板 把 客户${号of(c.id)} 分给 ${名(谁)}`;
        成 = (await 以(老板, () => assignSalesOwner([c.id], 谁.id))).ok;
      } else if (动 === "交接") {
        if (!停了.size && r() < 0.5) {
          话 = `停用 ${名(谁)}`;
          成 = (await 以(老板, () => deactivateUser(谁.id, ""))).ok;
          if (成) 停了.add(谁.id);
        } else {
          const 从 = 销售.find((s) => 停了.has(s.id)), 件 = 有主.filter((c) => c.salesOwnerId === 从?.id);
          if (从 && 件.length) {
            const c = 挑(件); 话 = `交接 客户${号of(c.id)} ${名(从)}→${名(谁)} 并确认`;
            if ((await 以(老板, () => 交接客户(从.id, c.id, 谁.id))).ok) {
              for (const h of (await 以(谁, () => 待确认的交接())).等我确认) 成 = (await 以(谁, () => 确认交接(h.id))).ok || 成;
            }
          }
        }
      } else if (动 === "丢单" || 动 === "改回") {
        const 件 = 前.项.filter((p) => !p.pooledAt && (动 === "丢单" ? !p.result : p.result === "丢单"));
        const p = 件.length ? 挑(件) : null, 主 = 在职.find((s) => s.id === p?.ownerId);
        if (p && 主) {
          话 = `${名(主)} ${动} 客户${号of(p.customerId)} 的项目`;
          成 = (await 以(主, () => 改项目节点(p.id, { phase: "商机", node: "首款到账", ...(动 === "丢单" ? { result: "丢单" } : {}) }, { 备注: "编造原因" }))).ok;
        }
      } else if (前.客.length >= 2) {
        const a = 挑(前.客), b = 挑(前.客.filter((x) => x.id !== a.id));
        话 = `${动} 客户${号of(b.id)} 并入 客户${号of(a.id)}`;
        const 原数 = await 条数([a.id, b.id]);
        const m = await 以(老板, () => 执行合并(prisma, a.id, b.id, 老板, { 已核对: true, 现在: new Date() }));
        成 = m.ok;
        if (m.ok && 动 === "撤回合并") {
          补.push(...await 核(前, await 拍照(), 冷));
          const u = await 以(老板, () => 撤回合并(prisma, m.mergeId, 老板, new Date()));
          成 = u.ok; 撤回中 = true;
          if (u.ok) {
            const 现数 = await 条数([a.id, b.id]), 现 = await 拍照();
            if (JSON.stringify(现数) !== JSON.stringify(原数) || 现.客.length !== 前.客.length) 补.push(["撤回合并", `联系人/沟通/项目 ${JSON.stringify(原数)} → ${JSON.stringify(现数)}`]);
          }
        }
      }
    } catch (e) {
      throw new Error(`种子 ${seed} ${话}\n${步.join("；")}\n${String((e as Error).stack ?? e)}`);
    }
    if (!话) continue;
    步.push(`${话}${成 ? "" : "（拒）"}`);
    if (成) 次[动] = (次[动] ?? 0) + 1;
    const 后 = await 拍照();
    // 合并又撤回：中间那一段已经核过，这里只核撤回后的样子
    const 破 = [...补, ...await 核(前, 后, 冷, 撤回中)];
    if (成 && 动 === "退回") for (const c of 后.客) {
      const 原 = 前.客.find((x) => x.id === c.id);
      if (c.pool && 原 && !原.pool) 冷.set(c.id, (冷.get(c.id) ?? new Set()).add(原.salesOwnerId));
    }
    for (const [k, m] of 破) if (违[k].length < 3) 违[k].push(`种子 ${seed}：${m}\n  步骤：${步.join("；")}`);
  }
}

describe("客户归属和公海不变量（随机）", () => {
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.useFakeTimers({ toFake: ["Date"], now: T0 });
    for (let seed = 1; seed <= 组数; seed++) await 跑一组(seed);
    await 等通知推完();
  }, 150_000);
  afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

  it("每种动作都真做成过（不是全被拒）", () => {
    console.log("做成次数", JSON.stringify(次));
    for (const k of 动作们) expect(次[k] ?? 0, k).toBeGreaterThan(0);
  });
  for (const k of 规矩) it(`每步后：${k}`, () => { expect(违[k]).toEqual([]); });

  it("核法自检：直接写库弄坏，每条都能报出来", async () => {
    await 造一组();
    const [c0, c1] = 客们, 前 = await 拍照();
    await raw.customerPool.create({ data: { customerId: c0, userId: 销售[0].id, reason: "手动" } });
    await raw.customer.update({ where: { id: c1 }, data: { salesOwnerId: 销售[0].id } });
    for (let i = 0; i < 上限; i++) await raw.project.create({ data: { name: `多的${i}`, customerId: c1, ownerId: 销售[0].id, creatorId: 销售[0].id, phase: "商机", node: "首款到账" } });
    await raw.followUp.deleteMany({ where: { customerId: c1 } });
    const 破 = new Set((await 核(前, await 拍照(), new Map([[c1, new Set([销售[0].id])]]))).map(([k]) => k));
    for (const k of 规矩.filter((x) => x !== "撤回合并")) expect([...破], k).toContain(k);
  });
});
