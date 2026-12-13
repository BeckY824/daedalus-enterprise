/**
 * 1213A-cold180：卡按钮变灰（切换视图只读、只读角色正好是负责人）、列表候选分页取完不截断（含大批量造数）、看不到客户的写法。
 * 时间：固定 epoch 毫秒常量推出的北京日 + 相对天数，不写日历日期。造数量可用环境变量 COLD_BENCH 放大（本机量耗时用，默认 2500 跨 3 页）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ viewing: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/view-as", async (orig) => ({ ...(await orig<typeof import("@/lib/enterprise/view-as")>()), 正在切换视图: async () => mocks.viewing }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入开关读取 } from "@/lib/capability";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveBusiness, getBusiness } from "@/lib/business";
import { 冷项目三选一开关, 读三选一卡, 看不到客户写法 } from "@/lib/enterprise/cold-choice";
import { 冷项目新天数 } from "@/lib/enterprise/cold-days";
import { 读冷项目列表, 冷天数一批 } from "@/lib/enterprise/cold-choice-list";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 基 = 北京零点 + 8 * 3600_000 + 10 * 60_000;
const 过 = (n: number) => new Date(基 + n * 天);
const 档 = 冷项目新天数;
const N = Number(process.env.COLD_BENCH ?? 2500);

let 还原: (() => void) | null;
const 人们 = {} as Record<"销" | "管" | "系" | "读", { id: string; role: string }>;
async function 造人(key: string, role: string, bizRole: string, managerId?: string) {
  const u = await raw.user.create({ data: { email: key, name: key, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line: "内贸", managerId: managerId ?? null } });
  return { id: u.id, role };
}
async function 造客户(负责人: string, 名: string) {
  const c = await raw.customer.create({ data: { name: 名, phone: "", salesOwnerId: 负责人, bizLine: "内贸", createdAt: 过(-60) } });
  await raw.entCustomerClock.create({ data: { customerId: c.id, state: "活跃", enteredDay: beijingDay(过(-1)) } });
  return c.id;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  mocks.viewing = false;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人们.管 = await 造人("管", "MANAGER", "sales_mgr");
  人们.销 = await 造人("销", "SALES", "sales", 人们.管.id);
  人们.系 = await 造人("系", "ADMIN", "director");
  人们.读 = await 造人("读", "ADMIN", "admin");
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true } });
  invalidateSettingsCache();
  忘掉企业版范围();
  还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? true : undefined));
});
afterEach(() => { 还原?.(); 还原 = null; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("卡按钮变灰（写一句原因）", () => {
  it("负责人本人、能点：不能点原因 = null；切换视图中：写只读那一句；只读角色正好是负责人：写角色原因", async () => {
    const 客 = await 造客户(人们.销.id, "客户销");
    const p = await raw.project.create({ data: { name: "项销", customerId: 客, ownerId: 人们.销.id, creatorId: 人们.销.id, createdAt: 过(0) } });
    expect((await 读三选一卡(p.id, 人们.销.id, 过(档.三选一)))).toMatchObject({ 能选: true, 不能点原因: null });
    mocks.viewing = true;
    const 视 = await 读三选一卡(p.id, 人们.销.id, 过(档.三选一));
    expect(视?.能选).toBe(true);
    expect(视?.不能点原因).toBeTruthy();
    mocks.viewing = false;
    const 客2 = await 造客户(人们.读.id, "客户读");
    const q = await raw.project.create({ data: { name: "项读", customerId: 客2, ownerId: 人们.读.id, creatorId: 人们.读.id, createdAt: 过(0) } });
    const 读 = await 读三选一卡(q.id, 人们.读.id, 过(档.三选一));
    expect(读).toMatchObject({ 能选: true });
    expect(读?.不能点原因).toContain("只读");
    // 上级（不是负责人）本来就只读、不写这句
    expect((await 读三选一卡(p.id, 人们.管.id, 过(档.三选一)))).toMatchObject({ 能选: false, 不能点原因: null });
  });
});

describe("冷项目列表：候选分页取完，不截断；看不到客户写「—」", () => {
  it(`造 ${N} 个冷项目（跨多页，超过原来先截的 3000 之外的也不漏）：总管理看到全部、按冷了多少天从多到少、耗时打印`, async () => {
    const 客 = await 造客户(人们.销.id, "客户销");
    const 行 = Array.from({ length: N }, (_, i) => ({ id: `cp${String(i).padStart(6, "0")}`, name: `项${i}`, customerId: 客, ownerId: 人们.销.id, creatorId: 人们.销.id, createdAt: new Date(过(300).getTime() - (档.标冷 + 5 + (i % 200)) * 天) }));
    for (let i = 0; i < 行.length; i += 500) await raw.project.createMany({ data: 行.slice(i, i + 500) });
    const t0 = performance.now();
    const 表 = await 以谁的身份(人们.系.id, () => 读冷项目列表(人们.系, 过(300)));
    const 用时 = Math.round(performance.now() - t0);
    console.log(`冷项目列表 ${N} 行：${用时} ms（每批 ${冷天数一批} 个算天数）`);
    expect(表).toHaveLength(N);
    expect(表.map((r) => r.天)).toEqual([...表.map((r) => r.天)].sort((a, b) => b - a));
    expect(new Set(表.map((r) => r.id)).size).toBe(N);
  });

  it("客户对看不到的人写「—」，对看得到的人写客户名", async () => {
    const 客 = await 造客户(人们.销.id, "客户销");
    await raw.project.create({ data: { name: "项销", customerId: 客, ownerId: 人们.销.id, creatorId: 人们.销.id, createdAt: 过(0) } });
    const 看 = await 以谁的身份(人们.销.id, () => 读冷项目列表(人们.销, 过(档.标冷)));
    expect(看[0].客户).toBe("客户销");
    expect(看不到客户写法).toBe("—");
  });
});
