/** T-1086：公海标无效归成「重复线索」，确认通知只发给点得开、有按钮的人；上级点不开就发系统管理员。例句都是编造的 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability-data";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 放进公海 } from "@/app/(app)/customers/pool-actions";
import { 标无效客户 } from "@/app/(app)/pool/actions";
import { 归原因 } from "@/lib/enterprise/reason-class-run";
import { 权限组织 } from "@/lib/enterprise/org";
import { 读公海类别 } from "@/lib/enterprise/reason-class-edit";
import { 别线客户页 } from "@/app/(app)/customers/[id]/pool-line-gate";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";

const 句 = "客户今年预算没批下来，明年再联系看看";
const 基 = 1_800_000_000_000; // 固定毫秒常量
const 天 = 86_400_000;

type 人 = { id: string; name: string; role: string };
let 总管: 人, 上级: 人, 销售: 人, 市场: 人;
let 序 = 0;
async function 造人(email: string, role: string, bizRole: string, managerId: string | null = null): Promise<人> {
  const u = await raw.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  // 总管理不设业务线 = 系统管理员（恢复无效客户要它）
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId, line: bizRole === "director" ? null : "内贸" } });
  return { id: u.id, name: email, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
const 客户 = async (ownerId = 销售.id) => (await raw.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: ownerId, createdAt: new Date(基 - 60 * 天), contacts: { create: { name: "联系人甲", phone: `139${String(10000000 + 序)}`, isPrimary: true } } } })).id;
const 开 = async (v = true) => { await 写能力开关(能力表.原因填写, v); await 载入能力开关(); };
/** 这条类别行按读法回原文对得上指纹（有 = Map 里有这个键） */

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  总管 = await 造人("dir@x", "ADMIN", "director");
  上级 = await 造人("mgr@x", "MANAGER", "sales_mgr");
  销售 = await 造人("sa@x", "SALES", "sales", 上级.id);
  市场 = await 造人("mkt@x", "SALES", "marketing_mgr");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  当(销售);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); });


describe("重复线索确认通知发给谁", () => {
  const 设线 = (u: 人, line: string | null, managerId: string | null = null) => raw.entMember.update({ where: { userId: u.id }, data: { line, managerId } });
  const 标 = async (谁: 人, bizLine = "内贸") => {
    const c = await 客户();
    await raw.customer.update({ where: { id: c }, data: { bizLine } });
    expect(await 以(销售, () => 放进公海([c], "客户今年预算没批下来，明年再联系看看"))).toMatchObject({ ok: true });
    expect(await 以(谁, () => 标无效客户([c], 句))).toMatchObject({ ok: true, updated: 1 });
    await 归原因(null, { 判官: async () => "重复线索" });
    return c;
  };
  const 收到的 = async (c: string) => (await raw.entNotice.findMany({ where: { kind: "重复线索确认" } })).filter((x) => x.link?.includes(c)).map((x) => x.userId);
  const 点开 = async (u: 人, c: string) => 以(u, async () => {
    const org = await 权限组织();
    const 看得到 = !!(await prisma.customer.findFirst({ where: { id: c }, select: { id: true } }));
    const 只读页 = !!(await 别线客户页({ ...mocks.user, id: u.id } as never, c, true, "客户", {}));
    const x = await 读公海类别(u, org, c, false);
    return { 看得到, 只读页, 小条: x?.状态 ?? null, 能改: x?.能改 ?? false };
  });
  for (const 按线 of [false, true]) it(`收通知的人点开都有按钮：公海按线 ${按线}`, async () => {
    await 开(); await setSetting(公海按线开关key, 按线); invalidateSettingsCache();
    const 外总 = await 造人("wai@x", "ADMIN", "director"); await 设线(外总, "外贸");
    const 内总 = await 造人("nei@x", "ADMIN", "director"); await 设线(内总, "内贸");
    const 出: Record<string, unknown> = {};
    for (const [名, 上] of [["没上级", null], ["同线总管理", 内总], ["别线总管理", 外总]] as const) {
      await 设线(上级, "内贸", 上?.id ?? null); 忘掉企业版范围(); 清能力缓存(); await 载入能力开关();
      const c = await 标(上级);
      const 收 = await 收到的(c);
      出[名] = await Promise.all(收.map(async (id) => ({ 谁: (await raw.user.findUniqueOrThrow({ where: { id } })).email })));
      const 开的 = []; for (const id of 收) { const u = [总管, 内总, 外总, 上级].find((x) => x.id === id)!; 开的.push({ 谁: u.name, ...(await 点开(u, c)) }); }
      出[名] = 开的;
    }
    expect((出.同线总管理 as { 谁: string }[]).map((x) => x.谁)).toEqual(["nei@x"]);
    expect((出.别线总管理 as { 谁: string }[]).map((x) => x.谁)).toEqual([按线 ? "dir@x" : "wai@x"]);
    for (const [名, 们] of Object.entries(出)) for (const x of 们 as { 只读页: boolean; 看得到: boolean; 能改: boolean }[]) expect(x, 名).toMatchObject({ 看得到: true, 只读页: false, 能改: true });
  });
  it("上级原来是这位客户的负责人（回避期内）：改发系统管理员", async () => {
    await 开();
    const 内总 = await 造人("nei@x", "ADMIN", "director"); await 设线(内总, "内贸"); await 设线(上级, "内贸", 内总.id); 忘掉企业版范围();
    const c = await 客户(内总.id); await raw.customer.update({ where: { id: c }, data: { bizLine: "内贸" } });
    expect(await 以(内总, () => 放进公海([c], "客户今年预算没批下来，明年再联系看看"))).toMatchObject({ ok: true });
    expect(await 以(上级, () => 标无效客户([c], 句))).toMatchObject({ ok: true, updated: 1 });
    await 归原因(null, { 判官: async () => "重复线索" });
    expect(await 收到的(c)).toEqual([总管.id]);
    const x = await 点开(总管, c);
    expect(x).toMatchObject({ 看得到: true, 只读页: false, 能改: true });
  });
});
