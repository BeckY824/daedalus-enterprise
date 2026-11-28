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
import { 领取, 设公海业务线 } from "@/app/(app)/customers/pool-actions";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 领公海项目准备, 领取公海项目 } from "@/lib/project/db";
import { 未定线, 公海线of, 公海客户线们, 公海判不出的, 忘掉公海线缓存, 滤掉别线公海项目 } from "@/lib/enterprise/pool-line";
import { 公海按线拦, 公海别线的, 公海详情态of } from "@/lib/enterprise/pool-line-guard";
import { 别线只读话, 公海写入拦 } from "@/lib/enterprise/pool-line-guard";
import { 改客户挡 } from "@/lib/enterprise/follow-perm";
import { 编辑项目, 改项目节点, 记项目沟通Action } from "@/app/(app)/projects/actions";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 权限组织 } from "@/lib/enterprise/org";
import { 标无效客户, 恢复有效客户 } from "@/app/(app)/pool/actions";
import { 客户页签数 } from "@/lib/pool-db";
import { 看得到的客户数 } from "@/lib/scope-sql";
import { 公海名单条件 } from "@/lib/project/list";
import { 项目现在 } from "@/app/(app)/overview/project-stats";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 内贸销管: 人, 外贸条线: 人, 内贸销售: 人, 外贸销售: 人, 没线销售: 人;
const 造人 = async (key: string, name: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
type 选 = { 现?: string; 国?: string; 省?: string; 市?: string; 项目地址?: { 国?: string; 省?: string }; 首次?: string | null; 手填?: string | null };
const 公海客户 = async (o: 选 = {}) => {
  序号 += 1;
  const 占位 = await 无负责人占位Id(prisma);
  const c = await prisma.customer.create({
    data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: o.现 ?? 占位, bizLine: o.手填 ?? null, addrCountry: o.国 ?? null, addrProvince: o.省 ?? null, addrCity: o.市 ?? null },
  });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
  if (o.项目地址) await prisma.project.create({ data: { name: `项目${序号}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, addrCountry: o.项目地址.国 ?? null, addrProvince: o.项目地址.省 ?? null } });
  if (o.首次) await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: o.首次, fromOwnerId: o.首次, toOwnerId: 占位, kind: "pool-release" } });
  return c;
};

beforeEach(async () => {
  (globalThis as { __公海按线测试?: boolean }).__公海按线测试 = true;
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
afterEach(() => { delete (globalThis as { __公海按线测试?: boolean }).__公海按线测试; vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("公海线of（纯函数）", () => {
  it("客户地址优先（手填线不参与）", () => {
    expect(公海线of({ 地址们: [{ addrCountry: "中国", addrProvince: "广东省" }], 首次负责人线: "外贸" })).toBe("内贸");
    expect(公海线of({ 地址们: [{ addrCountry: "美国" }], 首次负责人线: "内贸" })).toBe("外贸");
    expect(公海线of({ 地址们: [{ addrCountry: "中国", addrProvince: "香港" }] })).toBe("外贸");
    expect(公海线of({ 地址们: [{ addrCountry: "中国台湾" }] })).toBe("外贸");
  });
  it("项目地址优先于客户地址", () => {
    expect(公海线of({ 地址们: [{ addrCountry: "德国" }, { addrCountry: "中国", addrProvince: "广东省" }], 首次负责人线: "内贸" })).toBe("外贸");
    expect(公海线of({ 地址们: [{}, { addrCountry: "德国" }], 首次负责人线: "内贸" })).toBe("外贸");
  });
  it("没地址：首次负责人 → 现负责人 → 管理设线 → 判不出（手填线不参与）", () => {
    expect(公海线of({ 地址们: [{}, null], 首次负责人线: "外贸", 现负责人线: "内贸" })).toBe("外贸");
    expect(公海线of({ 地址们: [{}], 首次负责人线: null, 现负责人线: "内贸" })).toBe("内贸");
    expect(公海线of({ 地址们: [{}], 管理设线: "外贸" })).toBe("外贸");
    expect(公海线of({ 地址们: [{}], 首次负责人线: null })).toBe(未定线);
    expect(公海线of({ 地址们: [] })).toBe(未定线);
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
    expect(表.get(d.id)).toBe(未定线);
    expect(表.get(e.id)).toBe(未定线);
    expect(表.get(港.id)).toBe("外贸");
    // 给 ids 只算这几位
    expect([...(await 公海客户线们(prisma, [a.id])).keys()]).toEqual([a.id]);
  });
  it("项目地址优先客户地址；首次负责人没线 / 市场类时看现负责人；手填线不参与", async () => {
    const 甲 = await 公海客户({ 国: "中国", 省: "广东省", 项目地址: { 国: "美国" } });
    const 市 = await prisma.user.create({ data: { email: "mk@x", name: "市场", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 市.id, bizRole: "marketing_mgr", line: "外贸" } });
    const 乙 = await 公海客户({ 首次: 市.id, 现: 内贸销售.id });
    const 丙 = await 公海客户({ 现: 外贸销售.id, 手填: "内贸" });
    const 丁 = await 公海客户({ 手填: "内贸" });
    const 表 = await 公海客户线们(prisma, null);
    expect(表.get(甲.id)).toBe("外贸");
    expect(表.get(乙.id)).toBe("内贸");
    expect(表.get(丙.id)).toBe("外贸");
    expect(表.get(丁.id)).toBe(未定线);
  });
  it("首次负责人跳过市场 / 没设线，取日志里下一位合格的（E-500）", async () => {
    const 市 = await prisma.user.create({ data: { email: "mk2@x", name: "市场二", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 市.id, bizRole: "marketing_mgr", line: "外贸" } });
    const 记 = (customerId: string, from: string, at: string) => prisma.customerOwnerLog.create({ data: { customerId, userId: from, fromOwnerId: from, kind: "assign", at: new Date(at) } });
    // 市场 → 内贸销售 → 进公海（现负责人占位）= 内贸
    const a = await 公海客户({});
    await 记(a.id, 市.id, "2026-01-01"); await 记(a.id, 内贸销售.id, "2026-02-01");
    // 市场 → 没设线 → 外贸销售 = 外贸（现负责人是内贸，不能落到现负责人）
    const b = await 公海客户({ 现: 内贸销售.id });
    await 记(b.id, 市.id, "2026-01-01"); await 记(b.id, 没线销售.id, "2026-02-01"); await 记(b.id, 外贸销售.id, "2026-03-01");
    // 全跳完才落到现负责人
    const c = await 公海客户({ 现: 外贸销售.id });
    await 记(c.id, 市.id, "2026-01-01"); await 记(c.id, 没线销售.id, "2026-02-01");
    const 表 = await 公海客户线们(prisma, null);
    expect(表.get(a.id)).toBe("内贸");
    expect(表.get(b.id)).toBe("外贸");
    expect(表.get(c.id)).toBe("外贸");
  });
  it("项目：项目日志里市场 → 销售取销售；项目日志全不合格回退客户首次", async () => {
    const 市 = await prisma.user.create({ data: { email: "mk3@x", name: "市场三", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 市.id, bizRole: "marketing_mgr", line: "外贸" } });
    const 占位 = await 无负责人占位Id(prisma);
    const c = await 公海客户({});
    await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 外贸销售.id, fromOwnerId: 外贸销售.id, kind: "assign", at: new Date("2026-01-01") } });
    const 项 = (name: string) => prisma.project.create({ data: { name, customerId: c.id, ownerId: 占位, creatorId: 内贸销售.id, pooledAt: new Date() } });
    const p1 = await 项("p1"); const p2 = await 项("p2");
    const 日 = (projectId: string, from: string, at: string) => prisma.projectNodeLog.create({ data: { projectId, userId: from, fromOwnerId: from, kind: "transfer", at: new Date(at), toPhase: "lead", toNode: "x" } });
    await 日(p1.id, 市.id, "2026-01-01"); await 日(p1.id, 内贸销售.id, "2026-02-01");
    await 日(p2.id, 市.id, "2026-01-01");
    const { 公海项目线们 } = await import("@/lib/enterprise/pool-line");
    const 表 = await 公海项目线们(prisma, [p1.id, p2.id]);
    expect(表.get(p1.id)).toBe("内贸");
    expect(表.get(p2.id)).toBe("外贸");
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
  it("销售 / 销管 / 条线总管理只看本线 + 判不出的；系统管理员看全部；没设线的看不到公海", async () => {
    const 内 = await 公海客户({ 国: "中国", 省: "广东省" });
    const 外 = await 公海客户({ 国: "美国" });
    const 无 = await 公海客户({});
    const 名 = (c: { id: string; name: string }) => c.name;
    expect(await 页名们(内贸销售)).toEqual([内, 无].map(名).sort());
    expect(await 页名们(内贸销管)).toEqual([内, 无].map(名).sort());
    expect(await 页名们(外贸销售)).toEqual([外, 无].map(名).sort());
    expect(await 页名们(外贸条线)).toEqual([外, 无].map(名).sort());
    expect(await 页名们(系统管理员)).toEqual([内, 外, 无].map(名).sort());
    expect(await 页名们(没线销售)).toEqual([]);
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
  it("判不出：谁都领不了（含系统管理员）；系统管理员设线后才进对应线", async () => {
    const 无 = await 公海客户({ 手填: "内贸" });
    expect((await 以(内贸销售, () => 领取([无.id]))).ok).toBe(false);
    expect((await 以(系统管理员, () => 领取([无.id]))).ok).toBe(false);
    expect(await 以(内贸销售, () => 设公海业务线([无.id], [], "外贸"))).toMatchObject({ ok: false });
    expect(await 以(系统管理员, () => 设公海业务线([无.id], [], "外贸"))).toMatchObject({ ok: true, 客户: 1 });
    忘掉公海线缓存();
    expect((await 以(内贸销售, () => 领取([无.id]))).ok).toBe(false);
    expect((await 以(外贸销售, () => 领取([无.id]))).ok).toBe(true);
  });
  it("没设业务线的人没有公海权限：领不了、看不到", async () => {
    const 外 = await 公海客户({ 国: "美国" });
    expect(await 以(没线销售, () => 领取([外.id]))).toMatchObject({ ok: false });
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

describe("设线写专用列 poolLine（不复用 flowLine）", () => {
  it("flowLine 不参与判线；系统管理员设线只写 poolLine，flowLine 原样；非系统管理员设不了", async () => {
    const c = await prisma.customer.create({ data: { name: "判不出", phone: "13900009999", salesOwnerId: await 无负责人占位Id(prisma), flowLine: "外贸" } });
    await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
    expect((await 公海客户线们(prisma, [c.id])).get(c.id)).toBe(未定线);
    expect(await 以(内贸销管, () => 设公海业务线([c.id], [], "内贸"))).toMatchObject({ ok: false });
    expect(await 以(系统管理员, () => 设公海业务线([c.id], [], "内贸"))).toMatchObject({ ok: true, 客户: 1 });
    const 后 = await prisma.customer.findUniqueOrThrow({ where: { id: c.id }, select: { flowLine: true, poolLine: true } });
    expect(后).toEqual({ flowLine: "外贸", poolLine: "内贸" });
    忘掉公海线缓存();
    expect((await 公海客户线们(prisma, [c.id])).get(c.id)).toBe("内贸");
  });
});

describe("管理动作改认新判线（分配、撤销分配、标无效、恢复有效同一把尺）", () => {
  it("别线、判不出都拦；本线放行；手填线不再参与；系统管理员不限；没设线的人没有权限", async () => {
    const 内 = await 公海客户({ 国: "中国", 省: "广东省", 手填: "外贸" });
    const 外 = await 公海客户({ 国: "美国", 手填: "内贸" });
    const 无 = await 公海客户({});
    expect(await 公海按线拦(prisma, 内贸销管, await 权限组织(), { 客户: [内.id] }, "分配")).toBeNull();
    expect(await 公海按线拦(prisma, 内贸销管, await 权限组织(), { 客户: [外.id] }, "分配")).toContain("不是内贸线");
    const 未话 = await 公海按线拦(prisma, 内贸销管, await 权限组织(), { 客户: [无.id] }, "标无效");
    expect(未话).toContain("请系统管理员设线");
    expect(await 公海按线拦(prisma, 外贸条线, await 权限组织(), { 客户: [内.id, 外.id] }, "分配")).toContain("整批没有分配");
    for (const 动作 of ["分配", "撤销分配", "标无效", "恢复"]) expect(await 公海按线拦(prisma, 系统管理员, await 权限组织(), { 客户: [内.id, 外.id, 无.id] }, 动作)).toBeNull();
    expect(await 公海按线拦(prisma, 没线销售, await 权限组织(), { 客户: [内.id] }, "分配")).toContain("还没有设业务线");
    const 别 = await 公海别线的(prisma, 内贸销管, await 权限组织(), { 客户: [内.id, 外.id, 无.id] });
    expect(别.客户.map((x) => [x.name, !!x.未定])).toEqual(expect.arrayContaining([[外.name, false], [无.name, true]]));
    expect(别.客户.length).toBe(2);
    // 设线之后判不出的进对应线
    await 以(系统管理员, () => 设公海业务线([无.id], [], "内贸"));
    expect(await 公海按线拦(prisma, 内贸销管, await 权限组织(), { 客户: [无.id] }, "分配")).toBeNull();
    expect(await 公海按线拦(prisma, 外贸条线, await 权限组织(), { 客户: [无.id] }, "分配")).toContain("不是外贸线");
  });
  it("真动作：标无效 / 恢复有效，别线和判不出被拒、本线通过", async () => {
    const 内 = await 公海客户({ 国: "中国", 省: "广东省" });
    const 外 = await 公海客户({ 国: "美国" });
    const 无 = await 公海客户({});
    expect(await 以(内贸销管, () => 标无效客户([外.id]))).toMatchObject({ ok: false });
    expect(await 以(内贸销管, () => 标无效客户([无.id]))).toMatchObject({ ok: false, error: expect.stringContaining("设线") });
    const 通 = await 以(内贸销管, () => 标无效客户([内.id]));
    expect(通).toMatchObject({ ok: true });
    expect(await 以(外贸条线, () => 恢复有效客户([内.id]))).toMatchObject({ ok: false });
  });
});

describe("计数同一个可见范围", () => {
  it("客户页签数的公海 / 非公海、左栏角标（客户总数）和公海列表条数一致", async () => {
    await 公海客户({ 国: "中国", 省: "广东省" });
    await 公海客户({ 国: "中国", 省: "北京市" });
    await 公海客户({ 国: "美国" });
    await 公海客户({});
    const 数 = (u: 人) => 以(u, async () => { 忘掉公海线缓存(); const 页 = await 客户页签数(); return { ...页, 角标: await 看得到的客户数(), 列表: (await 读公海页(u, {} as never, 1, 100, undefined, {})).总数 }; });
    expect(await 数(内贸销售)).toMatchObject({ 公海: 3, 非公海: 0, 角标: 3, 列表: 3 });
    expect(await 数(外贸销售)).toMatchObject({ 公海: 2, 角标: 2, 列表: 2 });
    expect(await 数(系统管理员)).toMatchObject({ 公海: 4, 角标: 4, 列表: 4 });
    expect(await 数(没线销售)).toMatchObject({ 列表: 0 });
  });
  it("渠道名单（公海名单条件）和概览公海数不数别线项目", async () => {
    const 渠 = await prisma.channel.create({ data: { name: "渠道A", channelOwnerId: 内贸销售.id } });
    const 项目 = async (国: string) => {
      序号 += 1;
      const c = await prisma.customer.create({ data: { name: `客${序号}`, phone: `137${String(序号).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma), addrCountry: 国 } });
      await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
      return prisma.project.create({ data: { name: `渠道项目${序号}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), channelId: 渠.id } });
    };
    await 项目("中国"); await 项目("美国"); await 项目("美国");
    const 渠数 = (u: 人) => 以(u, async () => { 忘掉公海线缓存(); return (await 滤掉别线公海项目(u, await 权限组织(), await prisma.project.findMany({ where: await 公海名单条件(u, { channelId: 渠.id }), select: { id: true } }))).length; });
    expect(await 渠数(内贸销售)).toBe(1);
    expect(await 渠数(外贸销售)).toBe(2);
    expect(await 渠数(系统管理员)).toBe(3);
    const 概览 = (u: 人) => 以(u, async () => { 忘掉公海线缓存(); return (await 项目现在("CNY")).公海; });
    expect(await 概览(内贸销售)).toBe(1);
    expect(await 概览(外贸销售)).toBe(2);
    expect(await 概览(系统管理员)).toBe(3);
  });
  it("别线公海项目超过 1000 条：渠道名单、公海页渠道名单不报错（不拼 NOT IN）", async () => {
    const 渠 = await prisma.channel.create({ data: { name: "渠道B", channelOwnerId: 内贸销售.id } });
    const 占位 = await 无负责人占位Id(prisma);
    const c = await prisma.customer.create({ data: { name: "大客", phone: "13700000001", salesOwnerId: 占位, addrCountry: "美国" } });
    const n = 1100;
    await prisma.project.createMany({ data: Array.from({ length: n }, (_, i) => ({ name: `别线${i}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), channelId: 渠.id, addrCountry: "美国" })) });
    const 数 = (u: 人) => 以(u, async () => { 忘掉公海线缓存(); return (await 滤掉别线公海项目(u, await 权限组织(), await prisma.project.findMany({ where: await 公海名单条件(u, { channelId: 渠.id }), select: { id: true } }))).length; });
    expect(await 数(内贸销售)).toBe(0);
    expect(await 数(外贸销售)).toBe(n);
    expect(await 数(系统管理员)).toBe(n);
    expect(await 数(没线销售)).toBe(0);
    const 页 = (u: 人) => 以(u, async () => { 忘掉公海线缓存(); return (await 读公海页(u, {} as never, 1, 50, { channelId: 渠.id }, {})).总数; });
    expect(await 页(内贸销售)).toBe(0);
    expect(await 页(外贸销售)).toBe(n);
  }, 60_000);
});

describe("E-494 2b：详情页只读 / 设线入口 / 全局搜索 / 缓存补缺", () => {
  const 池项目 = async (国: string | null, 名?: string) => {
    序号 += 1;
    const c = await prisma.customer.create({ data: { name: 名 ?? `客${序号}`, phone: `136${String(序号).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma), addrCountry: 国 } });
    return prisma.project.create({ data: { name: 名 ? `${名}项目` : `池项目${序号}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), addrCountry: 国 } });
  };
  it("详情态：本线可操作；别线 / 判不出对业务员只读；系统管理员照常、判不出的给设线；没设线的人全只读", async () => {
    const 内 = await 公海客户({ 国: "中国", 省: "浙江省" });
    const 外 = await 公海客户({ 国: "美国" });
    const 无 = await 公海客户({});
    const 态 = async (u: 人, id: string) => 公海详情态of(prisma, u, await 权限组织(), { 客户: [id] });
    expect(await 态(内贸销售, 内.id)).toEqual({ 只读: false, 判不出: false, 能设线: false });
    expect(await 态(内贸销售, 外.id)).toEqual({ 只读: true, 判不出: false, 能设线: false });
    expect(await 态(内贸销售, 无.id)).toEqual({ 只读: true, 判不出: true, 能设线: false });
    expect(await 态(内贸销管, 外.id)).toMatchObject({ 只读: true });
    expect(await 态(系统管理员, 外.id)).toEqual({ 只读: false, 判不出: false, 能设线: true });
    expect(await 态(系统管理员, 无.id)).toEqual({ 只读: false, 判不出: true, 能设线: true });
    expect(await 态(没线销售, 内.id)).toMatchObject({ 只读: true });
  });
  it("项目详情态同一把尺；公海判不出的只认判不出的", async () => {
    const 外 = await 池项目("美国");
    const 无 = await 池项目(null);
    const 态 = async (u: 人, id: string) => 公海详情态of(prisma, u, await 权限组织(), { 项目: [id] });
    expect(await 态(内贸销售, 外.id)).toMatchObject({ 只读: true, 判不出: false });
    expect(await 态(外贸销售, 外.id)).toMatchObject({ 只读: false });
    expect(await 态(内贸销售, 无.id)).toMatchObject({ 只读: true, 判不出: true });
    expect(await 态(系统管理员, 无.id)).toMatchObject({ 只读: false, 判不出: true, 能设线: true });
    const 未 = await 公海判不出的(prisma, { 项目: [外.id, 无.id] });
    expect([...未.项目]).toEqual([无.id]);
  });
  it("系统管理员设线后详情态跟着变（判不出 → 本线）", async () => {
    const 无 = await 池项目(null);
    expect(await 以(系统管理员, () => 设公海业务线([], [无.id], "外贸"))).toMatchObject({ ok: true, 项目: 1 });
    忘掉公海线缓存();
    expect(await 公海详情态of(prisma, 外贸销售, await 权限组织(), { 项目: [无.id] })).toEqual({ 只读: false, 判不出: false, 能设线: false });
    expect(await 公海详情态of(prisma, 内贸销售, await 权限组织(), { 项目: [无.id] })).toMatchObject({ 只读: true, 判不出: false });
  });
  it("服务端兜底：别线 / 判不出的公海客户、项目，业务员改资料、改阶段、记沟通都拦成只读话；本线、系统管理员不是这句", async () => {
    const 外客 = await 公海客户({ 国: "美国" });
    const 无客 = await 公海客户({});
    const 内客 = await 公海客户({ 国: "中国", 省: "浙江省" });
    expect(await 以(内贸销售, () => 改客户挡(内贸销售, 外客.id))).toBe(别线只读话);
    expect(await 以(内贸销售, () => 改客户挡(内贸销售, 无客.id))).toBe(别线只读话);
    expect(await 以(内贸销售, () => 改客户挡(内贸销售, 内客.id))).not.toBe(别线只读话);
    expect(await 以(系统管理员, () => 改客户挡(系统管理员, 无客.id))).not.toBe(别线只读话);
    const 外项 = await 池项目("美国");
    const 无项 = await 池项目(null);
    const 内项 = await 池项目("中国");
    for (const p of [外项, 无项]) {
      expect(await 以(内贸销售, () => 编辑项目(p.id, { name: "改名" }))).toEqual({ ok: false, error: 别线只读话 });
      expect(await 以(内贸销售, () => 改项目节点(p.id, { phase: "商机", node: "需求确认" } as never))).toEqual({ ok: false, error: 别线只读话 });
      expect(await 以(内贸销售, () => 记项目沟通Action(p.id, { content: "电话沟通了需求", type: "call" } as never))).toEqual({ ok: false, error: 别线只读话 });
    }
    const 内 = await 以(内贸销售, () => 编辑项目(内项.id, { name: "改名" }));
    expect(内).toMatchObject({ ok: false });
    expect((内 as { error?: string }).error).not.toBe(别线只读话);
    const 管 = await 以(系统管理员, () => 编辑项目(无项.id, { name: "改名" }));
    expect((管 as { error?: string }).error).not.toBe(别线只读话);
    expect(await 公海写入拦(prisma, 内贸销售, await 权限组织(), { 项目: [外项.id] })).toBe(别线只读话);
    expect(await 公海写入拦(prisma, 系统管理员, await 权限组织(), { 项目: [外项.id] })).toBeNull();
  });
  it("全局搜索：别线公海的客户 / 项目只露名字（附注不给），本线、不在公海的照旧", async () => {
    const 外 = await 公海客户({ 国: "美国" });
    await prisma.customer.update({ where: { id: 外.id }, data: { name: "查重甲公司", school: "某某大学" } });
    const 内 = await 公海客户({ 国: "中国", 省: "浙江省" });
    await prisma.customer.update({ where: { id: 内.id }, data: { name: "查重乙公司", school: "某某大学" } });
    const r = await 以(内贸销售, () => 全局搜索("查重"));
    const 甲 = r.客户.find((x) => x.name.includes("查重甲"));
    const 乙 = r.客户.find((x) => x.name.includes("查重乙"));
    expect(甲?.附注).toContain("别的业务线");
    expect(乙?.附注).toBe("某某大学");
    expect((await 以(系统管理员, () => 全局搜索("查重"))).客户.find((x) => x.name.includes("查重甲"))?.附注).toBe("某某大学");
    expect((await 以(没线销售, () => 全局搜索("查重"))).客户.find((x) => x.name.includes("查重乙"))?.附注).toContain("别的业务线");
  });
  it("S3：缓存里缺的项目当场算线（20 秒内新进公海的别线项目也滤掉）", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const 老 = await 池项目("中国");
      忘掉公海线缓存();
      const 组织 = await 权限组织();
      expect((await 滤掉别线公海项目(内贸销售, 组织, [老])).length).toBe(1);
      const 新 = await 池项目("美国");
      expect((await 滤掉别线公海项目(内贸销售, 组织, [老, 新])).map((x) => x.id)).toEqual([老.id]);
      expect((await 滤掉别线公海项目(外贸销售, 组织, [老, 新])).map((x) => x.id)).toEqual([新.id]);
    } finally { vi.unstubAllEnvs(); vi.stubEnv("CRM_ENTERPRISE", "1"); }
  });
});

describe("E-494 S8：领客户只带本线公海项目，别线项目可单独领", () => {
  const 造 = async (客户国: string, 项目们: { 国: string }[]) => {
    序号 += 1;
    const 占位 = await 无负责人占位Id(prisma);
    const c = await prisma.customer.create({ data: { name: `S8客${序号}`, phone: `137${String(序号).padStart(8, "0")}`, salesOwnerId: 占位, addrCountry: 客户国 } });
    await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
    const ps = [];
    for (const [i, x] of 项目们.entries()) {
      ps.push(await prisma.project.create({ data: { name: `S8项目${序号}-${i}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), addrCountry: x.国, createdAt: new Date(Date.now() + i * 1000) } }));
    }
    return { c, ps };
  };
  it("内贸领客户：内贸项目随客户走，外贸项目仍在公海；外贸销售能单独领它，客户负责人不变", async () => {
    const { c, ps: [内, 外] } = await 造("中国", [{ 国: "中国" }, { 国: "美国" }]);
    expect((await 以(内贸销售, () => 领取([c.id]))).ok).toBe(true);
    const 内后 = await prisma.project.findUnique({ where: { id: 内.id } });
    const 外后 = await prisma.project.findUnique({ where: { id: 外.id } });
    expect(内后).toMatchObject({ ownerId: 内贸销售.id, pooledAt: null });
    expect(外后?.pooledAt).not.toBeNull();
    expect(外后?.ownerId).toBe("");
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内贸销售.id);
    忘掉公海线缓存();
    // 内贸销售领不了别线项目；外贸销售可以单独领，不被「客户已有负责人」挡
    expect((await 以(内贸销售, () => 领取公海项目(内贸销售, 外.id))).ok).toBe(false);
    expect((await 以(外贸销售, () => 领取公海项目(外贸销售, 外.id))).ok).toBe(true);
    expect(await prisma.project.findUnique({ where: { id: 外.id } })).toMatchObject({ ownerId: 外贸销售.id, pooledAt: null });
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内贸销售.id);
  });
  it("反过来：外贸先领客户，内贸项目留在公海，内贸销售单独领成功", async () => {
    const { c, ps: [外, 内] } = await 造("美国", [{ 国: "美国" }, { 国: "中国" }]);
    expect((await 以(外贸销售, () => 领取([c.id]))).ok).toBe(true);
    expect(await prisma.project.findUnique({ where: { id: 外.id } })).toMatchObject({ ownerId: 外贸销售.id, pooledAt: null });
    expect((await prisma.project.findUnique({ where: { id: 内.id } }))?.pooledAt).not.toBeNull();
    忘掉公海线缓存();
    expect((await 以(内贸销售, () => 领取公海项目(内贸销售, 内.id))).ok).toBe(true);
    expect(await prisma.project.findUnique({ where: { id: 内.id } })).toMatchObject({ ownerId: 内贸销售.id, pooledAt: null });
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(外贸销售.id);
  });
  it("系统管理员领客户：不限线，按接手人（自己无线 = 全带）", async () => {
    const { c, ps: [内, 外] } = await 造("中国", [{ 国: "中国" }, { 国: "美国" }]);
    expect((await 以(系统管理员, () => 领取([c.id]))).ok).toBe(true);
    expect((await prisma.project.findUnique({ where: { id: 内.id } }))?.pooledAt).toBeNull();
    expect((await prisma.project.findUnique({ where: { id: 外.id } }))?.pooledAt).toBeNull();
  });
});
