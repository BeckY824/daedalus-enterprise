/**
 * E-494 公海按业务线看和领（第 1 阶段）：判线各分支、各角色看 / 领、服务端领取拒。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 领取 } from "@/app/(app)/customers/pool-actions";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 领公海项目准备 } from "@/lib/project/db";
import { 公海线of, 公海客户线们, 忘掉公海线缓存 } from "@/lib/enterprise/pool-line";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 内贸销管: 人, 外贸条线: 人, 内贸销售: 人, 外贸销售: 人, 没线销售: 人;
const 造人 = async (key: string, name: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
type 选 = { 国?: string; 省?: string; 市?: string; 项目地址?: { 国?: string; 省?: string }; 首次?: string | null; 手填?: string | null };
const 公海客户 = async (o: 选 = {}) => {
  序号 += 1;
  const 占位 = await 无负责人占位Id(prisma);
  const c = await prisma.customer.create({
    data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: 占位, bizLine: o.手填 ?? null, addrCountry: o.国 ?? null, addrProvince: o.省 ?? null, addrCity: o.市 ?? null },
  });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
  if (o.项目地址) await prisma.project.create({ data: { name: `项目${序号}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, addrCountry: o.项目地址.国 ?? null, addrProvince: o.项目地址.省 ?? null } });
  if (o.首次) await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: o.首次, fromOwnerId: o.首次, toOwnerId: 占位, kind: "pool-release" } });
  return c;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  忘掉公海线缓存();
  系统管理员 = await 造人("dir", "系统管理员", "ADMIN", "director", null);
  内贸销管 = await 造人("nm", "内贸销管", "SALES", "sales_mgr", "内贸");
  外贸条线 = await 造人("wd", "外贸条线", "SALES", "director", "外贸");
  内贸销售 = await 造人("ns", "内贸销售", "SALES", "sales", "内贸");
  外贸销售 = await 造人("ws", "外贸销售", "SALES", "sales", "外贸");
  没线销售 = await 造人("xs", "没线销售", "SALES", "sales", null);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("公海线of（纯函数）", () => {
  it("客户地址优先：大陆内贸、外国外贸、港澳台外贸", () => {
    expect(公海线of({ 地址们: [{ addrCountry: "中国", addrProvince: "广东省" }], 首次负责人线: "外贸", 手填线: "外贸" })).toBe("内贸");
    expect(公海线of({ 地址们: [{ addrCountry: "美国" }], 首次负责人线: "内贸" })).toBe("外贸");
    expect(公海线of({ 地址们: [{ addrCountry: "中国", addrProvince: "香港" }] })).toBe("外贸");
    expect(公海线of({ 地址们: [{ addrCountry: "中国台湾" }] })).toBe("外贸");
  });
  it("客户没地址退项目所在地", () => {
    expect(公海线of({ 地址们: [{}, { addrCountry: "德国" }], 首次负责人线: "内贸" })).toBe("外贸");
  });
  it("都没地址：首次负责人线 → 手填线（暂不分配不算）→ null", () => {
    expect(公海线of({ 地址们: [{}, null], 首次负责人线: "外贸", 手填线: "内贸" })).toBe("外贸");
    expect(公海线of({ 地址们: [{}], 首次负责人线: null, 手填线: "内贸" })).toBe("内贸");
    expect(公海线of({ 地址们: [{}], 手填线: "暂不分配" })).toBeNull();
    expect(公海线of({ 地址们: [], 手填线: null })).toBeNull();
  });
});

describe("公海客户线们（批量取料）", () => {
  it("各分支：客户地址、只有项目地址、首次负责人、占位账号不算、都取不到", async () => {
    const 占位 = await 无负责人占位Id(prisma);
    const a = await 公海客户({ 国: "中国", 省: "浙江省" });
    const b = await 公海客户({ 项目地址: { 国: "日本" } });
    const c = await 公海客户({ 首次: 外贸销售.id });
    const d = await 公海客户({ 首次: 占位 });
    const e = await 公海客户({});
    const 港 = await 公海客户({ 国: "中国", 省: "香港特别行政区" });
    const 表 = await 公海客户线们(prisma, null);
    expect(表.get(a.id)).toBe("内贸");
    expect(表.get(b.id)).toBe("外贸");
    expect(表.get(c.id)).toBe("外贸");
    expect(表.get(d.id)).toBeNull();
    expect(表.get(e.id)).toBeNull();
    expect(表.get(港.id)).toBe("外贸");
    // 给 ids 只算这几位
    expect([...(await 公海客户线们(prisma, [a.id])).keys()]).toEqual([a.id]);
  });
  it("首次负责人取最早一条真人记录", async () => {
    const c = await 公海客户({});
    await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 外贸销售.id, fromOwnerId: 外贸销售.id, kind: "assign", at: new Date("2026-01-01") } });
    await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 内贸销售.id, fromOwnerId: 内贸销售.id, kind: "assign", at: new Date("2026-02-01") } });
    expect((await 公海客户线们(prisma, [c.id])).get(c.id)).toBe("外贸");
  });
});

const 页名们 = async (u: 人) => {
  忘掉公海线缓存();
  const r = await 以(u, () => 读公海页(u, {} as never, 1, 100, undefined, {}));
  return r.行.map((x) => x.客户名).sort();
};

describe("公海列表按线看", () => {
  it("销售 / 销管 / 条线总管理只看本线 + 两线都可；系统管理员和没设线的看全部", async () => {
    const 内 = await 公海客户({ 国: "中国", 省: "广东省" });
    const 外 = await 公海客户({ 国: "美国" });
    const 无 = await 公海客户({});
    const 名 = (c: { id: string; name: string }) => c.name;
    expect(await 页名们(内贸销售)).toEqual([内, 无].map(名).sort());
    expect(await 页名们(内贸销管)).toEqual([内, 无].map(名).sort());
    expect(await 页名们(外贸销售)).toEqual([外, 无].map(名).sort());
    expect(await 页名们(外贸条线)).toEqual([外, 无].map(名).sort());
    expect(await 页名们(系统管理员)).toEqual([内, 外, 无].map(名).sort());
    expect(await 页名们(没线销售)).toEqual([内, 外, 无].map(名).sort());
  });
  it("总数和列表一致（分组数也按线）", async () => {
    await 公海客户({ 国: "中国", 省: "广东省" });
    await 公海客户({ 国: "美国" });
    忘掉公海线缓存();
    const r = await 以(外贸销售, () => 读公海页(外贸销售, {} as never, 1, 100, undefined, {}));
    expect(r.总数).toBe(1);
    expect(r.行.length).toBe(1);
  });
});

describe("领取按线（服务端拒）", () => {
  it("本线能领；别线被拒、还在公海；批量混线整批不领", async () => {
    const 内 = await 公海客户({ 国: "中国", 省: "广东省" });
    const 外 = await 公海客户({ 国: "美国" });
    const r1 = await 以(外贸销售, () => 领取([内.id]));
    expect(r1).toMatchObject({ ok: false, error: expect.stringContaining("不是外贸线") });
    expect(await prisma.customerPool.findUnique({ where: { customerId: 内.id } })).not.toBeNull();
    const r2 = await 以(外贸销售, () => 领取([外.id, 内.id]));
    expect(r2.ok).toBe(false);
    expect(await prisma.customerPool.findUnique({ where: { customerId: 外.id } })).not.toBeNull();
    const r3 = await 以(外贸销售, () => 领取([外.id]));
    expect(r3.ok).toBe(true);
    expect(await prisma.customerPool.findUnique({ where: { customerId: 外.id } })).toBeNull();
  });
  it("没设线的销售两线都能领", async () => {
    const 外 = await 公海客户({ 国: "美国" });
    expect((await 以(没线销售, () => 领取([外.id]))).ok).toBe(true);
  });
});

describe("领取项目按线（服务端拒）", () => {
  it("别线项目被拒、本线通过", async () => {
    const 项目 = async (国: string) => {
      序号 += 1;
      const c = await prisma.customer.create({ data: { name: `客${序号}`, phone: `138${String(序号).padStart(8, "0")}`, salesOwnerId: 内贸销售.id, addrCountry: 国 } });
      return prisma.project.create({ data: { name: `公海项目${序号}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date() } });
    };
    const 外 = await 项目("美国");
    const 内 = await 项目("中国");
    const r = await 以(内贸销售, () => 领公海项目准备(内贸销售, [外.id]));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不是内贸线") });
    expect((await 以(内贸销售, () => 领公海项目准备(内贸销售, [内.id]))).ok).toBe(true);
  });
});
