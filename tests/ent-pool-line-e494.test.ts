/**
 * E-494 公海按业务线看和领（第 1 阶段）：判线各分支、各角色看 / 领、服务端领取拒。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 领取, 设公海业务线, 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 分配线索 } from "@/app/(app)/leads/assign-actions";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 领公海项目准备, 领取公海项目 } from "@/lib/project/db";
import { 设公海线, 报公海线判错, 公海线待处理报错, 未定线, 公海线of, 号码线, 电话定线, 公海客户线们, 公海判不出的, 领取按线拦, 忘掉公海线缓存, 滤掉别线公海项目, 分配带线, 一个都不带, 只带判得出线 } from "@/lib/enterprise/pool-line";
import { 公海按线拦, 公海别线的, 公海详情态of } from "@/lib/enterprise/pool-line-guard";
import { 别线只读话, 公海写入拦 } from "@/lib/enterprise/pool-line-guard";
import { 改客户挡 } from "@/lib/enterprise/follow-perm";
import { 编辑项目, 改项目节点, 记项目沟通Action } from "@/app/(app)/projects/actions";
import { 全局搜索 } from "@/app/(app)/global-search";
import { TOOLS, 公海放大轻量列 } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 读项目详情, 项目页去向 } from "@/app/(app)/projects/[id]/load";
import { 权限组织 } from "@/lib/enterprise/org";
import { 标无效客户, 恢复有效客户, 分配公海项目 } from "@/app/(app)/pool/actions";
import { 客户页签数 } from "@/lib/pool-db";
import { 看得到的客户数 } from "@/lib/scope-sql";
import { 公海名单条件 } from "@/lib/project/list";
import { 项目现在 } from "@/app/(app)/overview/project-stats";
import { 公海规则 } from "@/lib/enterprise/pool-rules";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 公海看领范围 } from "@/lib/enterprise/pool-line";
import { 带走并记下 } from "@/lib/carry-over-db";
import { 公海项目线们, 整个公海客户线们, 整个公海项目线们 } from "@/lib/enterprise/pool-line";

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
    data: { name: `公海客户${序号}`, phone: `010${String(序号).padStart(8, "0")}`, salesOwnerId: o.现 ?? 占位, bizLine: o.手填 ?? null, addrCountry: o.国 ?? null, addrProvince: o.省 ?? null, addrCity: o.市 ?? null },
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
      const c = await prisma.customer.create({ data: { name: `客${序号}`, phone: `010${String(序号).padStart(8, "0")}`, salesOwnerId: 内贸销售.id, addrCountry: 国 } });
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
    const c = await prisma.customer.create({ data: { name: "判不出", phone: "01000009999", salesOwnerId: await 无负责人占位Id(prisma), flowLine: "外贸" } });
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
    for (const 动作 of ["撤销分配", "标无效", "恢复"]) expect(await 公海按线拦(prisma, 系统管理员, await 权限组织(), { 客户: [内.id, 外.id, 无.id] }, 动作)).toBeNull();
    // 分配：系统管理员不限线，但判不出的要先设线（E-494 r2）
    expect(await 公海按线拦(prisma, 系统管理员, await 权限组织(), { 客户: [内.id, 外.id] }, "分配")).toBeNull();
    expect(await 公海按线拦(prisma, 系统管理员, await 权限组织(), { 客户: [内.id, 外.id, 无.id] }, "分配")).toContain("先设业务线再分配");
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
      const c = await prisma.customer.create({ data: { name: `客${序号}`, phone: `010${String(序号).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma), addrCountry: 国 } });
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
    const c = await prisma.customer.create({ data: { name: 名 ?? `客${序号}`, phone: `010${String(序号).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma), addrCountry: 国 } });
    return prisma.project.create({ data: { name: 名 ? `${名}项目` : `池项目${序号}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), addrCountry: 国 } });
  };
  it("详情态：本线可操作；别线 / 判不出对业务员只读；系统管理员照常、判不出的给设线；没设线的人全只读", async () => {
    const 内 = await 公海客户({ 国: "中国", 省: "浙江省" });
    const 外 = await 公海客户({ 国: "美国" });
    const 无 = await 公海客户({});
    const 态 = async (u: 人, id: string) => 公海详情态of(prisma, u, await 权限组织(), { 客户: [id] });
    expect(await 态(内贸销售, 内.id)).toEqual({ 只读: false, 判不出: false, 能设线: false, 无权: false, 能报错: true });
    expect(await 态(内贸销售, 外.id)).toEqual({ 只读: true, 判不出: false, 能设线: false, 无权: false, 能报错: true });
    expect(await 态(内贸销售, 无.id)).toEqual({ 只读: true, 判不出: true, 能设线: false, 无权: false, 能报错: true });
    expect(await 态(内贸销管, 外.id)).toMatchObject({ 只读: true });
    // E-494 r3：系统管理员判得出的行也摆「改业务线」（poolLine 最先认），带当前线和待处理报错
    expect(await 态(系统管理员, 外.id)).toEqual({ 只读: false, 判不出: false, 能设线: true, 无权: false, 线: "外贸", 待报错: null });
    expect(await 态(系统管理员, 无.id)).toEqual({ 只读: false, 判不出: true, 能设线: true, 无权: false, 线: 未定线, 待报错: null });
    expect(await 态(没线销售, 内.id)).toMatchObject({ 只读: true, 无权: true });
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
    expect(await 公海详情态of(prisma, 外贸销售, await 权限组织(), { 项目: [无.id] })).toEqual({ 只读: false, 判不出: false, 能设线: false, 无权: false, 能报错: true });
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
    expect((await 以(没线销售, () => 全局搜索("查重"))).客户.find((x) => x.name.includes("查重乙"))?.附注).toContain("你还没设业务线");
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
    const c = await prisma.customer.create({ data: { name: `S8客${序号}`, phone: `010${String(序号).padStart(8, "0")}`, salesOwnerId: 占位, addrCountry: 客户国 } });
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

describe("E-494 r2：首页 AI / 搜索联系人 / 设线 / 没设线 / 分配", () => {
  const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
    以(me, () => TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [], 页面: "公海" } as never));
  const 池项目 = async (国: string | null, 名: string) => {
    const c = await prisma.customer.create({ data: { name: `${名}客`, phone: `010${String(序号 += 1).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma), addrCountry: 国 } });
    await prisma.customerPool.create({ data: { customerId: c.id } });
    return prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), addrCountry: 国 } });
  };
  const 造 = async () => {
    const 外 = await 公海客户({ 国: "美国" });
    const 无 = await 公海客户({});
    const 内 = await 公海客户({ 国: "中国", 省: "浙江省" });
    await prisma.customer.update({ where: { id: 外.id }, data: { name: "甲外贸公司", school: "外校", remark: "外贸备注" } });
    await prisma.customer.update({ where: { id: 无.id }, data: { name: "乙未定公司", school: "未校" } });
    await prisma.customer.update({ where: { id: 内.id }, data: { name: "丙内贸公司", school: "内校" } });
    await prisma.followUp.create({ data: { customerId: 外.id, ownerId: 外贸销售.id, type: "call", title: "电话", content: "外贸跟进原文XYZ", occurredAt: new Date() } });
    return { 外, 无, 内 };
  };

  it("首页 AI search_customers scope=pool：别线 / 判不出只给名字（无号码、学校），本线、系统管理员照旧；没设线的全按别线", async () => {
    const { 外, 无, 内 } = await 造();
    const 行们 = async (u: 人) => ((await 跑("search_customers", { scope: "pool" }, u)).data as { customers: Record<string, unknown>[] }).customers;
    const a = await 行们(内贸销售);
    const 甲 = a.find((x) => x.id === 外.id)!, 乙 = a.find((x) => x.id === 无.id)!, 丙 = a.find((x) => x.id === 内.id)!;
    for (const x of [甲, 乙]) { expect(x.phone).toBeUndefined(); expect(x.school).toBeUndefined(); expect(x.说明).toContain("只能告诉你名字"); }
    expect(甲.name).toBe("甲外贸公司");
    expect(丙.school).toBe("内校");
    const b = await 行们(系统管理员);
    expect(b.find((x) => x.id === 外.id)!.school).toBe("外校");
    expect(b.find((x) => x.id === 无.id)!.school).toBe("未校");
    const c = await 行们(没线销售);
    expect(c.every((x) => x.phone === undefined && x.school === undefined)).toBe(true);
  });
  it("首页 AI get_customer：按 id / 按名字都不给别线 / 判不出公海客户的档案、跟进原文；本线、系统管理员给", async () => {
    const { 外, 无, 内 } = await 造();
    for (const 参 of [{ id: 外.id }, { name: "甲外贸公司" }, { id: 无.id }]) {
      const r = await 跑("get_customer", 参, 内贸销售);
      const 文 = JSON.stringify(r);
      expect(文).not.toContain("外贸跟进原文XYZ");
      expect(文).not.toContain(外.phone ?? "不会出现");
      expect(文).toContain("只能告诉你名字");
    }
    expect(JSON.stringify(await 跑("get_customer", { id: 内.id }, 内贸销售))).toContain("内校");
    expect(JSON.stringify(await 跑("get_customer", { id: 外.id }, 系统管理员))).toContain("外贸跟进原文XYZ");
    expect(JSON.stringify(await 跑("get_customer", { id: 外.id }, 没线销售))).not.toContain("外贸跟进原文XYZ");
  });
  it("首页 AI query_records「公海」表：别线 / 判不出的行只给客户名，不给原因、退回人、时间", async () => {
    const { 外, 内 } = await 造();
    await prisma.customerPool.update({ where: { customerId: 外.id }, data: { reason: "别线原因ABC" } });
    await prisma.customerPool.update({ where: { customerId: 内.id }, data: { reason: "本线原因DEF" } });
    const r = await 跑("query_records", { 表: "公海" }, 内贸销售);
    const 文 = JSON.stringify(r.data);
    expect(文).toContain("甲外贸公司");
    expect(文).not.toContain("别线原因ABC");
    expect(文).toContain("本线原因DEF");
    expect(JSON.stringify((await 跑("query_records", { 表: "公海" }, 系统管理员)).data)).toContain("别线原因ABC");
  });
  it("首页 AI list_projects pooled：别线、没设线的不列不数；判不出的和公海页一样列名字、数进去，不给阶段 / 节点 / 金额（r3 口径对齐）", async () => {
    await 池项目("美国", "外项1");
    await 池项目("美国", "外项2");
    const 未 = await 池项目(null, "未项1");
    await prisma.project.update({ where: { id: 未.id }, data: { phase: "商机", node: "需求确认", amount: 12345 } });
    await 池项目("中国", "内项1");
    const 总 = async (u: 人) => ((await 跑("list_projects", { pooled: true, result: "全部" }, u)).data as { 总数: number; 项目: Record<string, unknown>[] });
    const a = await 总(内贸销售);
    expect(a.总数).toBe(2);
    expect(a.项目.map((p) => p.名称).sort()).toEqual(["内项1", "未项1"]);
    const 行 = a.项目.find((p) => p.名称 === "未项1")!;
    expect(行.阶段).toBeUndefined();
    expect(行.节点).toBeUndefined();
    expect(行.金额).toBeUndefined();
    expect(String(行.说明)).toContain("判不出");
    expect(a.项目.find((p) => p.名称 === "内项1")!.阶段).toBeDefined();
    expect((await 总(外贸销售)).总数).toBe(3);
    const 管 = await 总(系统管理员);
    expect(管.总数).toBe(4);
    expect(管.项目.find((p) => p.名称 === "未项1")!.节点).toBeUndefined();
    expect((await 总(没线销售)).总数).toBe(0);
  });
  it("全局搜索联系人组：别线 / 判不出 / 没设线看的公海客户，联系人只给客户名，不给职务和打码号码；本线、系统管理员照旧", async () => {
    const 外 = await 公海客户({ 国: "美国" });
    const 内 = await 公海客户({ 国: "中国", 省: "浙江省" });
    await prisma.customer.update({ where: { id: 外.id }, data: { name: "甲外贸公司" } });
    await prisma.customer.update({ where: { id: 内.id }, data: { name: "丙内贸公司" } });
    await prisma.contact.create({ data: { customerId: 外.id, name: "外联系人阿", position: "外总监", phone: "13912345678" } });
    await prisma.contact.create({ data: { customerId: 内.id, name: "内联系人阿", position: "内总监", phone: "13987654321" } });
    const 找 = async (u: 人) => (await 以(u, () => 全局搜索("联系人阿"))).联系人;
    const a = await 找(内贸销售);
    expect(a.find((x) => x.name === "外联系人阿")?.附注).toBe("甲外贸公司");
    expect(a.find((x) => x.name === "内联系人阿")?.附注).toContain("内总监");
    expect((await 找(没线销售)).find((x) => x.name === "内联系人阿")?.附注).toBe("丙内贸公司");
    expect((await 找(系统管理员)).find((x) => x.name === "外联系人阿")?.附注).toContain("外总监");
    // 号码搜到也一样不露
    const 按号 = (await 以(内贸销售, () => 全局搜索("1391234"))).联系人.find((x) => x.name === "外联系人阿");
    expect(按号?.附注).toBe("甲外贸公司");
  });
  it("全局搜索项目组：别线公海项目附注不给阶段 / 节点 / 所属客户", async () => {
    const 外 = await 池项目("美国", "搜索外项目Q");
    await prisma.project.update({ where: { id: 外.id }, data: { phase: "商机", node: "需求确认" } });
    const r = await 以(内贸销售, () => 全局搜索("搜索外项目Q"));
    const x = r.项目.find((p) => p.id === 外.id);
    expect(x?.附注).toContain("别的业务线");
    expect(x?.附注).not.toContain("需求确认");
    expect((await 以(外贸销售, () => 全局搜索("搜索外项目Q"))).项目.find((p) => p.id === 外.id)?.附注).toContain("需求确认");
  });
  it("设线：判得出线的行（地址已说了算）不能设，整批拒、不写库、不留日志；判不出的设成功并留日志（谁、哪行、原线 → 新线）", async () => {
    const 外 = await 公海客户({ 国: "美国" });
    const 无 = await 公海客户({});
    const 拒 = await 设公海线(系统管理员, await 权限组织(), { 客户: [外.id, 无.id] }, "内贸");
    expect(拒).toMatchObject({ ok: false });
    expect((拒 as { error: string }).error).toContain("已经按地址或负责人判出");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 无.id } })).poolLine).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "pool-line" } })).toBe(0);
    const 项 = await 池项目("美国", "已判项目");
    expect(await 设公海线(系统管理员, await 权限组织(), { 项目: [项.id] }, "内贸")).toMatchObject({ ok: false });
    expect(await 以(系统管理员, () => 设公海业务线([无.id], [], "外贸"))).toMatchObject({ ok: true, 客户: 1 });
    const 日志 = await prisma.auditLog.findMany({ where: { action: "pool-line" } });
    expect(日志).toHaveLength(1);
    expect(日志[0]).toMatchObject({ userId: 系统管理员.id, userName: "系统管理员", entity: "Customer", entityId: 无.id });
    expect(JSON.parse(日志[0].detail!)).toEqual({ from: 未定线, to: "外贸", report: null });
    expect(日志[0].summary).toContain("外贸");
  });
  it("没设线的人：公海项目详情按无权限（读项目详情 / 项目页去向 回 无线），本线销售照旧；话说「你还没设业务线」", async () => {
    const 项 = await 池项目("中国", "无线项目");
    expect(await 以(没线销售, () => 读项目详情(没线销售, 项.id))).toEqual({ 种: "无线" });
    expect(await 以(没线销售, () => 项目页去向(没线销售, 项.id))).toEqual({ 种: "无线" });
    expect((await 以(内贸销售, () => 读项目详情(内贸销售, 项.id))).种).not.toBe("无线");
    expect(await 公海写入拦(prisma, 没线销售, await 权限组织(), { 项目: [项.id] })).toBe("你还没设业务线，暂时不能看公海");
  });
  it("系统管理员分配：判不出的项目也拦，设线后能分", async () => {
    const 无项 = await 池项目(null, "未定项目");
    expect(await 公海按线拦(prisma, 系统管理员, await 权限组织(), { 项目: [无项.id] }, "分配")).toContain("先设业务线再分配");
    await 以(系统管理员, () => 设公海业务线([], [无项.id], "内贸"));
    expect(await 公海按线拦(prisma, 系统管理员, await 权限组织(), { 项目: [无项.id] }, "分配")).toBeNull();
  });
});


describe("E-494 r3 阶段 1：判线看电话 + 单人两线", () => {
  it("号码线：大陆手机（含 +86 / 86）内贸；+ / 00 开头非 86 外贸（852 / 853 / 886）；座机、占位号、空不判", () => {
    for (const v of ["13812345678", "+86 138 1234 5678", "8613812345678", "138-1234-5678"]) expect(号码线(v)).toBe("内贸");
    for (const v of ["+85212345678", "+853 6212 3456", "+886 912 345 678", "0085212345678", "+1 415 555 0132", "+44 20 7946 0958"]) expect(号码线(v)).toBe("外贸");
    for (const v of ["01012345678", "010-12345678", "+861012345678", "13800000000", "", null, undefined, "12345"]) expect(号码线(v as never)).toBeNull();
  });
  it("电话定线：同线一致、混线冲突、都不判 null", () => {
    expect(电话定线(["13812345678", "13912345678", "01012345678"])).toBe("内贸");
    expect(电话定线(["+85212345678", "+14155550132"])).toBe("外贸");
    expect(电话定线(["13812345678", "+85212345678"])).toBe("冲突");
    expect(电话定线(["01012345678", null])).toBeNull();
  });
  it("公海线of：地址 > 电话 > 首次负责人；冲突开关两种都覆盖", () => {
    expect(公海线of({ 地址们: [{ addrCountry: "美国" }], 电话们: ["13812345678"] })).toBe("外贸");
    expect(公海线of({ 地址们: [{}], 电话们: ["13812345678"], 首次负责人线: "外贸" })).toBe("内贸");
    expect(公海线of({ 地址们: [{}], 电话们: ["+85212345678"], 现负责人线: "内贸" })).toBe("外贸");
    expect(公海线of({ 地址们: [{}], 电话们: ["01012345678"], 首次负责人线: "外贸" })).toBe("外贸");
    const 打架 = { 地址们: [{}], 电话们: ["13812345678", "+85212345678"], 首次负责人线: "外贸", 现负责人线: "内贸" } as const;
    // 默认（E-509）：整条判不出，不往下看首次负责人
    expect(公海线of(打架)).toBe(未定线);
    expect(公海线of(打架, true)).toBe(未定线);
    // 开关关掉：这一步当没判出，接着看首次负责人
    expect(公海线of(打架, false)).toBe("外贸");
    // 冲突时管理设线仍认（系统管理员救）
    expect(公海线of({ ...打架, 管理设线: "内贸" }, true)).toBe("内贸");
  });
  it("批量取料：客户电话 + 联系人电话一起看；冲突判不出；联系人单个境外号判外贸", async () => {
    const 甲 = await 公海客户({ 现: 内贸销售.id });
    await prisma.customer.update({ where: { id: 甲.id }, data: { phone: "13812345678" } });
    const 乙 = await 公海客户({ 现: 内贸销售.id });
    await prisma.customer.update({ where: { id: 乙.id }, data: { phone: "13812345679" } });
    await prisma.contact.create({ data: { customerId: 乙.id, name: "境外联系人", phone: "+85212345678" } });
    const 丙 = await 公海客户({ 现: 外贸销售.id });
    await prisma.contact.create({ data: { customerId: 丙.id, name: "联系人", phone: "+14155550132" } });
    const 丁 = await 公海客户({ 国: "美国" });
    await prisma.customer.update({ where: { id: 丁.id }, data: { phone: "13812345670" } });
    const 表 = await 公海客户线们(prisma, null);
    expect(表.get(甲.id)).toBe("内贸");
    expect(表.get(乙.id)).toBe(未定线);
    expect(表.get(丙.id)).toBe("外贸");
    expect(表.get(丁.id)).toBe("外贸");
    expect((await 公海客户线们(prisma, [乙.id])).get(乙.id)).toBe(未定线);
    // 不看首次负责人：冲突的行有首次负责人也判不出
    await prisma.customerOwnerLog.create({ data: { customerId: 乙.id, userId: 外贸销售.id, fromOwnerId: 外贸销售.id, toOwnerId: 内贸销售.id, kind: "pool-release" } });
    expect((await 公海客户线们(prisma, [乙.id])).get(乙.id)).toBe(未定线);
  });
  it("没勾「公海两线都看」且没设线的人照旧看不到；勾了两线都看都领、判不出的仍领不了；设了线的人勾无效；线索分配不读它", async () => {
    const 内 = await 公海客户({ 国: "中国", 省: "广东省" });
    const 外 = await 公海客户({ 国: "美国" });
    const 无 = await 公海客户({});
    expect(await 页名们(没线销售)).toEqual([]);
    await prisma.entMember.update({ where: { userId: 没线销售.id }, data: { poolBoth: true } });
    忘掉企业版范围(); 忘掉公海线缓存();
    expect(await 页名们(没线销售)).toEqual([内, 外, 无].map((c) => c.name).sort());
    const 拦 = async (id: string) => 以(没线销售, async () => 领取按线拦(prisma, 没线销售, await 权限组织(), { 客户: [id] }));
    expect(await 拦(内.id)).toBeNull();
    expect(await 拦(外.id)).toBeNull();
    expect(await 拦(无.id)).toContain("还没判出");
    // 设了线的人勾了也只看本线
    await prisma.entMember.update({ where: { userId: 内贸销售.id }, data: { poolBoth: true } });
    忘掉企业版范围(); 忘掉公海线缓存();
    expect(await 页名们(内贸销售)).toEqual([内, 无].map((c) => c.name).sort());
    // 线索分配读的线字段没动
    expect((await prisma.entMember.findUnique({ where: { userId: 没线销售.id } }))?.line).toBeNull();
  });
});

describe("E-494 r3 阶段 2：判错报错、管理员改线、两线同步 + 日志", () => {
  const 组 = async () => (await 权限组织())!;
  const 列名们 = async (u: 人) => (await 页名们(u)).sort();
  it("纯函数：管理设线压过地址 / 电话 / 负责人；没设线照旧", () => {
    expect(公海线of({ 地址们: [{ addrCountry: "美国" }], 管理设线: "内贸" })).toBe("内贸");
    expect(公海线of({ 地址们: [{}], 电话们: ["13800138000", "+85212345678"], 管理设线: "外贸" })).toBe("外贸");
    expect(公海线of({ 地址们: [{ addrCountry: "美国" }], 管理设线: "未知" })).toBe("外贸");
  });
  it("报错：本线 / 别线销售都能报；写日志 + 通知系统管理员；不改线；手填线不动", async () => {
    const 错 = await 公海客户({ 国: "美国", 手填: "内贸" });
    const r = await 报公海线判错(内贸销售, await 组(), { 客户: 错.id }, "  这是国内公司  ");
    expect(r).toEqual({ ok: true });
    expect(await 报公海线判错(外贸销售, await 组(), { 客户: 错.id }, "我看着也像")).toEqual({ ok: true });
    const 日志 = await prisma.auditLog.findMany({ where: { action: "pool-line-report" }, orderBy: { at: "asc" } });
    expect(日志).toHaveLength(2);
    expect(日志[0]).toMatchObject({ userId: 内贸销售.id, entity: "Customer", entityId: 错.id });
    expect(JSON.parse(日志[0].detail!)).toEqual({ line: "外贸", reason: "这是国内公司" });
    const 通知 = await prisma.entNotice.findMany({ where: { kind: "公海线报错" } });
    expect(通知).toHaveLength(2);
    expect(new Set(通知.map((n) => n.userId))).toEqual(new Set([系统管理员.id]));
    expect(通知[0].link).toBe(`/customers/${错.id}`);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: 错.id } });
    expect(c.poolLine).toBeNull();
    expect(c.bizLine).toBe("内贸");
    expect([...(await 公海线待处理报错(prisma, { 客户: [错.id] })).values()][0]).toMatchObject({ by: "外贸销售", reason: "我看着也像" });
  });
  it("报错的拦：没理由、太长、系统管理员、没设线的人、不在公海、没有这一行", async () => {
    const 错 = await 公海客户({ 国: "美国" });
    expect(await 报公海线判错(内贸销售, await 组(), { 客户: 错.id }, "   ")).toMatchObject({ ok: false });
    expect(await 报公海线判错(内贸销售, await 组(), { 客户: 错.id }, "长".repeat(201))).toMatchObject({ ok: false });
    expect(await 报公海线判错(系统管理员, await 组(), { 客户: 错.id }, "x")).toMatchObject({ ok: false });
    expect(await 报公海线判错(没线销售, await 组(), { 客户: 错.id }, "x")).toMatchObject({ ok: false });
    await prisma.customerPool.deleteMany({ where: { customerId: 错.id } });
    expect(await 报公海线判错(内贸销售, await 组(), { 客户: 错.id }, "x")).toMatchObject({ ok: false });
    expect(await 报公海线判错(内贸销售, await 组(), {}, "x")).toMatchObject({ ok: false });
    expect(await prisma.auditLog.count({ where: { action: "pool-line-report" } })).toBe(0);
    expect(await prisma.entNotice.count()).toBe(0);
  });
  it("报错项目：写项目日志、通知链到项目页", async () => {
    const c = await prisma.customer.create({ data: { name: "报项目客", phone: "01099990000", salesOwnerId: await 无负责人占位Id(prisma), addrCountry: "美国" } });
    const p = await prisma.project.create({ data: { name: "错线项目", customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), addrCountry: "美国" } });
    expect(await 报公海线判错(内贸销售, await 组(), { 项目: p.id }, "其实是国内")).toEqual({ ok: true });
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "pool-line-report" } })).entity).toBe("Project");
    expect((await prisma.entNotice.findFirstOrThrow({ where: { kind: "公海线报错" } })).link).toBe(`/projects/${p.id}`);
  });
  it("管理员改线：报错 → 改线 → 两线可见 / 领取权限切换、计数同步、日志带依据、手填线不变；非系统管理员改不了", async () => {
    const 错 = await 公海客户({ 国: "美国", 手填: "内贸" });
    await 公海客户({ 国: "中国", 省: "浙江省" });
    expect(await 列名们(外贸销售)).toContain(错.name);
    expect(await 列名们(内贸销售)).not.toContain(错.name);
    await 报公海线判错(内贸销售, await 组(), { 客户: 错.id }, "国内公司，地址填错了");
    expect(await 设公海线(内贸销管, await 组(), { 客户: [错.id] }, "内贸", { 改线: true })).toMatchObject({ ok: false });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 错.id } })).poolLine).toBeNull();
    expect(await 以(系统管理员, () => 设公海业务线([错.id], [], "内贸"))).toMatchObject({ ok: true, 客户: 1 });
    // 没清缓存也同步：设公海线 自己忘掉了线缓存
    expect(await 列名们(内贸销售)).toContain(错.name);
    expect(await 列名们(外贸销售)).not.toContain(错.name);
    expect(await 以(外贸销售, () => 领取([错.id]))).toMatchObject({ ok: false });
    expect(await 以(内贸销售, () => 领取([错.id]))).toMatchObject({ ok: true });
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: 错.id } });
    expect([c.poolLine, c.bizLine]).toEqual(["内贸", "内贸"]);
    const 改 = await prisma.auditLog.findFirstOrThrow({ where: { action: "pool-line", entityId: 错.id } });
    expect(改).toMatchObject({ userId: 系统管理员.id, userName: "系统管理员" });
    expect(JSON.parse(改.detail!)).toMatchObject({ from: "外贸", to: "内贸", report: { by: "内贸销售", reason: "国内公司，地址填错了" } });
    expect(改.summary).toContain("外贸 → 内贸");
    expect(改.summary).toContain("内贸销售");
    expect((await 公海线待处理报错(prisma, { 客户: [错.id] })).size).toBe(0);
  });
  it("改线再改回；已经是这条线整批拒；名下项目一起；判不出的行用同一入口设线", async () => {
    const 错 = await 公海客户({ 国: "美国" });
    await prisma.project.create({ data: { name: "错线名下项目", customerId: 错.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date() } });
    const 管 = async (l: string) => 以(系统管理员, () => 设公海业务线([错.id], [], l));
    expect(await 管("外贸")).toMatchObject({ ok: false });
    expect(await 管("内贸")).toMatchObject({ ok: true, 项目: 1 });
    expect((await prisma.project.findFirstOrThrow({ where: { customerId: 错.id } })).poolLine).toBe("内贸");
    expect(await 管("外贸")).toMatchObject({ ok: true });
    expect((await 公海客户线们(prisma, [错.id])).get(错.id)).toBe("外贸");
    expect(await 管("乱写")).toMatchObject({ ok: false });
    const 无 = await 公海客户({});
    expect(await 以(系统管理员, () => 设公海业务线([无.id], [], "外贸"))).toMatchObject({ ok: true });
    expect(await prisma.auditLog.count({ where: { action: "pool-line" } })).toBe(3);
  });
});

describe("E-494 阶段 3：分配也只出本线（客户照给，别线项目留公海）", () => {
  const 造 = async (客户国: string, 项目们: { 国: string }[], 在客户公海 = true, 现?: string) => {
    序号 += 1;
    const 占位 = await 无负责人占位Id(prisma);
    const c = await prisma.customer.create({ data: { name: `S3客${序号}`, phone: `136${String(序号).padStart(8, "0")}`, salesOwnerId: 现 ?? 占位, addrCountry: 客户国 } });
    if (在客户公海) await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
    const ps = [];
    for (const [i, x] of 项目们.entries()) {
      ps.push(await prisma.project.create({ data: { name: `S3项目${序号}-${i}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), phase: "线索", addrCountry: x.国, createdAt: new Date(Date.now() + i * 1000) } }));
    }
    return { c, ps };
  };
  const 状 = (id: string) => prisma.project.findUnique({ where: { id }, select: { ownerId: true, pooledAt: true } });
  it("分配公海（客户行）：销管分给本线销售，客户 + 本线项目归他，别线项目仍在公海；别线销售能领走，两边各自可见", async () => {
    const { c, ps: [内, 外] } = await 造("中国", [{ 国: "中国" }, { 国: "美国" }]);
    expect(await 以(内贸销管, () => 分配公海([c.id], 内贸销售.id))).toMatchObject({ ok: true, updated: 1 });
    expect(await 状(内.id)).toMatchObject({ ownerId: 内贸销售.id, pooledAt: null });
    expect((await 状(外.id))?.pooledAt).not.toBeNull();
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内贸销售.id);
    忘掉公海线缓存();
    expect((await 以(外贸销售, () => 领取公海项目(外贸销售, 外.id))).ok).toBe(true);
    expect(await 状(外.id)).toMatchObject({ ownerId: 外贸销售.id, pooledAt: null });
    expect(await 状(内.id)).toMatchObject({ ownerId: 内贸销售.id, pooledAt: null });
  });
  it("分配公海：系统管理员分给外贸销售，按接手人的线带（内贸项目留下）", async () => {
    const { c, ps: [内, 外] } = await 造("美国", [{ 国: "中国" }, { 国: "美国" }]);
    expect(await 以(系统管理员, () => 分配公海([c.id], 外贸销售.id))).toMatchObject({ ok: true, updated: 1 });
    expect(await 状(外.id)).toMatchObject({ ownerId: 外贸销售.id, pooledAt: null });
    expect((await 状(内.id))?.pooledAt).not.toBeNull();
  });
  it("分配公海项目：客户在客户公海，分本线项目，客户整包给他但别线项目留公海", async () => {
    const { c, ps: [内, 外] } = await 造("中国", [{ 国: "中国" }, { 国: "美国" }]);
    expect(await 以(内贸销管, () => 分配公海项目([内.id], 内贸销售.id))).toMatchObject({ ok: true, 分到: [内.id] });
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内贸销售.id);
    expect(await prisma.customerPool.findUnique({ where: { customerId: c.id } })).toBeNull();
    expect(await 状(内.id)).toMatchObject({ ownerId: 内贸销售.id, pooledAt: null });
    expect((await 状(外.id))?.pooledAt).not.toBeNull();
    忘掉公海线缓存();
    expect((await 以(外贸销售, () => 领取公海项目(外贸销售, 外.id))).ok).toBe(true);
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内贸销售.id);
  });
  it("P-公海-11：客户还在市场成员手里，分本线项目给销售，客户整体给他，别线公海项目不跟着走", async () => {
    const 市 = await 造人("mk", "渠运", "SALES", "channel_ops", null);
    const { c, ps: [内, 外] } = await 造("中国", [{ 国: "中国" }, { 国: "美国" }], false, 市.id);
    expect(await 以(内贸销管, () => 分配公海项目([内.id], 内贸销售.id))).toMatchObject({ ok: true, 分到: [内.id] });
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内贸销售.id);
    expect(await 状(内.id)).toMatchObject({ ownerId: 内贸销售.id, pooledAt: null });
    expect((await 状(外.id))?.pooledAt).not.toBeNull();
    忘掉公海线缓存();
    expect((await 以(外贸销售, () => 领取公海项目(外贸销售, 外.id))).ok).toBe(true);
  });
  it("项目转负责人走公海（分配线索 projectId）：客户整包出公海，别线项目留公海", async () => {
    const { c, ps: [内, 外] } = await 造("中国", [{ 国: "中国" }, { 国: "美国" }]);
    await setSetting(规则.线索分配.key, true);
    invalidateSettingsCache();
    const r = await 以(内贸销管, () => 分配线索({ projectId: 内.id, toUserId: 内贸销售.id }));
    expect(JSON.stringify(r)).toContain('"ok":true');
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内贸销售.id);
    expect(await 状(内.id)).toMatchObject({ ownerId: 内贸销售.id, pooledAt: null });
    expect((await 状(外.id))?.pooledAt).not.toBeNull();
  });
});

describe("E-494 r3 审查必改（r3-r4）", () => {
  const 组 = async () => (await 权限组织())!;
  const 项目 = (客户id: string, 名: string, o: { 国?: string | null; 池?: boolean } = {}) =>
    prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: "", creatorId: 内贸销售.id, pooledAt: o.池 === false ? null : new Date(), phase: "线索", addrCountry: o.国 ?? null } });
  const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
    以(me, () => TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [], 页面: "公海" } as never));
  const 勾两线 = async (u: 人) => { await prisma.entMember.update({ where: { userId: u.id }, data: { poolBoth: true } }); 忘掉企业版范围(); 忘掉公海线缓存(); };

  it("必改 1：勾了「公海两线都看」的人不是系统管理员：范围 管 = false，详情态没有设线入口、能报错；系统管理员照旧", async () => {
    await 勾两线(没线销售);
    expect((await 公海看领范围(没线销售, await 组())).管).toBe(false);
    expect((await 公海看领范围(没线销售, await 组())).限).toBeNull();
    expect((await 公海看领范围(系统管理员, await 组())).管).toBe(true);
    expect((await 公海看领范围(内贸销售, await 组())).管).toBe(false);
    const 内 = await 公海客户({ 国: "中国", 省: "浙江省" });
    const 外 = await 公海客户({ 国: "美国" });
    const 无 = await 公海客户({});
    const 态 = async (u: 人, id: string) => 公海详情态of(prisma, u, await 组(), { 客户: [id] });
    expect(await 态(没线销售, 内.id)).toEqual({ 只读: false, 判不出: false, 能设线: false, 无权: false, 能报错: true });
    expect(await 态(没线销售, 外.id)).toEqual({ 只读: false, 判不出: false, 能设线: false, 无权: false, 能报错: true });
    // 判不出的谁都领不了：他也只读、不能动，醒目提示去找系统管理员
    expect(await 态(没线销售, 无.id)).toEqual({ 只读: true, 判不出: true, 能设线: false, 无权: false, 能报错: true });
    expect(await 态(系统管理员, 无.id)).toMatchObject({ 能设线: true, 判不出: true });
    // 服务端：他领 / 分判不出的整批拦，判得出的两线都放行；他不能设线
    expect(await 公海按线拦(prisma, 没线销售, await 组(), { 客户: [无.id] }, "领取")).toContain("还没判出");
    expect(await 公海按线拦(prisma, 没线销售, await 组(), { 客户: [内.id, 外.id] }, "领取")).toBeNull();
    expect(await 以(没线销售, async () => 设公海线(没线销售, await 组(), { 客户: [无.id] }, "内贸"))).toMatchObject({ ok: false });
    expect(await 以(没线销售, async () => 报公海线判错(没线销售, await 组(), { 客户: 外.id }, "这是国内公司"))).toEqual({ ok: true });
  });

  it("必改 2：首页 AI query_records 的「项目」表，别线 / 判不出的公海项目只给名字；本线、系统管理员照给", async () => {
    const 客 = async (国: string | null, 名: string) => {
      const c = await 公海客户({ 国: 国 ?? undefined });
      return { c, p: await 项目(c.id, 名, { 国 }) };
    };
    const 外 = await 客("美国", "外项A");
    const 无 = await 客(null, "未项B");
    const 内 = await 客("中国", "内项C");
    await prisma.project.update({ where: { id: 外.p.id }, data: { node: "别线节点XYZ", amount: 98765 } });
    await prisma.project.update({ where: { id: 无.p.id }, data: { node: "未定节点QQQ" } });
    await prisma.project.update({ where: { id: 内.p.id }, data: { node: "本线节点OK" } });
    const 文 = async (u: 人) => JSON.stringify((await 跑("query_records", { 表: "项目" }, u)).data);
    const a = await 文(内贸销售);
    expect(a).toContain("外项A");
    expect(a).toContain("未项B");
    expect(a).not.toContain("别线节点XYZ");
    expect(a).not.toContain("98765");
    expect(a).not.toContain("未定节点QQQ");
    expect(a).toContain("本线节点OK");
    const 管 = await 文(系统管理员);
    expect(管).toContain("别线节点XYZ");
    expect(管).toContain("本线节点OK");
  });

  it("必改 2：「联系人」「跟进记录」表，所属客户在别线 / 判不出公海的行只给所属客户名；本线、系统管理员照给", async () => {
    const 外 = await 公海客户({ 国: "美国" });
    const 内 = await 公海客户({ 国: "中国", 省: "浙江省" });
    await prisma.contact.create({ data: { customerId: 外.id, name: "外联系人甲", position: "别线职务QWE" } });
    await prisma.contact.create({ data: { customerId: 内.id, name: "内联系人乙", position: "本线职务ASD" } });
    await prisma.followUp.create({ data: { customerId: 外.id, ownerId: 外贸销售.id, type: "call", title: "电话", content: "别线跟进原文ZXC", occurredAt: new Date() } });
    const 文 = async (表: string, u: 人) => JSON.stringify((await 跑("query_records", { 表 }, u)).data);
    const 联 = await 文("联系人", 内贸销售);
    expect(联).not.toContain("别线职务QWE");
    expect(联).toContain("本线职务ASD");
    expect(联).toContain(外.name);
    expect(await 文("联系人", 系统管理员)).toContain("别线职务QWE");
    const 跟 = await 文("跟进记录", 内贸销售);
    expect(跟).not.toContain("别线跟进原文ZXC");
    expect(await 文("跟进记录", 系统管理员)).toContain("别线跟进原文ZXC");
  });

  it("必改 3：没设线的系统管理员 / 勾了两线都看的人领客户，名下判不出的公海项目不带走（只带判得出的）", async () => {
    // 客户没地址但项目 A 有美国地址：客户按项目所在地判外贸；项目 B 没地址、客户也没地址 → 项目 B 判不出
    const 造 = async () => {
      const c = await 公海客户({});
      const a = await 项目(c.id, "判得出A", { 国: "美国" });
      const b = await 项目(c.id, "判不出B");
      return { c, a, b };
    };
    const 状 = (id: string) => prisma.project.findUnique({ where: { id }, select: { ownerId: true, pooledAt: true } });
    const x = await 造();
    expect((await 以(系统管理员, () => 领取([x.c.id]))).ok).toBe(true);
    expect(await 状(x.a.id)).toMatchObject({ ownerId: 系统管理员.id, pooledAt: null });
    expect((await 状(x.b.id))?.pooledAt).not.toBeNull();
    await 勾两线(没线销售);
    const y = await 造();
    expect((await 以(没线销售, () => 领取([y.c.id]))).ok).toBe(true);
    expect(await 状(y.a.id)).toMatchObject({ ownerId: 没线销售.id, pooledAt: null });
    expect((await 状(y.b.id))?.pooledAt).not.toBeNull();
  });

  it("必改 4：管理员给客户改线，名下项目只改没有项目地址判出线的；项目地址已判出的保持自己的线", async () => {
    const c = await 公海客户({ 国: "中国", 省: "浙江省" });
    const 有址 = await 项目(c.id, "有址项目", { 国: "中国" });
    const 无址 = await 项目(c.id, "无址项目");
    expect(await 以(系统管理员, async () => 设公海线(系统管理员, await 组(), { 客户: [c.id] }, "外贸", { 改线: true }))).toEqual({ ok: true, 客户: 1, 项目: 1 });
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.poolLine).toBe("外贸");
    expect((await prisma.project.findUnique({ where: { id: 有址.id } }))?.poolLine).toBeNull();
    expect((await prisma.project.findUnique({ where: { id: 无址.id } }))?.poolLine).toBe("外贸");
    忘掉公海线缓存();
    const 线 = await 公海项目线们(prisma, [有址.id, 无址.id]);
    expect(线.get(有址.id)).toBe("内贸");
    expect(线.get(无址.id)).toBe("外贸");
    // 项目自己的设线（对项目改线）照样压过项目地址
    expect(await 以(系统管理员, async () => 设公海线(系统管理员, await 组(), { 项目: [有址.id] }, "外贸", { 改线: true }))).toMatchObject({ ok: true });
    忘掉公海线缓存();
    expect((await 公海项目线们(prisma, [有址.id])).get(有址.id)).toBe("外贸");
  });

  describe("必改 5：销售自己领单个公海项目，客户在客户公海时只带本线", () => {
    const 原 = 公海规则.领项目带走单项目客户;
    beforeEach(() => { 公海规则.领项目带走单项目客户 = true; });
    afterEach(() => { 公海规则.领项目带走单项目客户 = 原; });
    const 造 = async () => {
      const c = await 公海客户({ 国: "中国" });
      const 内 = await 项目(c.id, "内项目", { 国: "中国" });
      const 外 = await 项目(c.id, "外项目", { 国: "美国" });
      return { c, 内, 外 };
    };
    it("领本线项目：客户整包给他，别线项目留公海，外贸销售还能单独领", async () => {
      const { c, 内, 外 } = await 造();
      expect((await 以(内贸销售, () => 领取公海项目(内贸销售, 内.id))).ok).toBe(true);
      expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内贸销售.id);
      expect(await prisma.customerPool.findUnique({ where: { customerId: c.id } })).toBeNull();
      expect((await prisma.project.findUnique({ where: { id: 内.id } }))?.pooledAt).toBeNull();
      expect((await prisma.project.findUnique({ where: { id: 外.id } }))?.pooledAt).not.toBeNull();
      忘掉公海线缓存();
      expect((await 以(外贸销售, () => 领取公海项目(外贸销售, 外.id))).ok).toBe(true);
    });
    it("持有上限只数本线：上限 2、已有 1 个，领本线项目（别线的不算）通过", async () => {
      await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 2 } });
      invalidateSettingsCache();
      const 他处 = await 公海客户({ 国: "中国" });
      await prisma.customerPool.deleteMany({ where: { customerId: 他处.id } });
      await prisma.customer.update({ where: { id: 他处.id }, data: { salesOwnerId: 内贸销售.id } });
      await prisma.project.create({ data: { name: "已持有", customerId: 他处.id, ownerId: 内贸销售.id, creatorId: 内贸销售.id, phase: "线索" } });
      const { c, 内, 外 } = await 造();
      const r = await 以(内贸销售, () => 领取公海项目(内贸销售, 内.id));
      expect(r.ok).toBe(true);
      expect((await prisma.project.findUnique({ where: { id: 外.id } }))?.pooledAt).not.toBeNull();
      expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内贸销售.id);
    });
  });
});

describe("E-494 r4 审查必改（r5）", () => {
  const 项目 = (客户id: string, 名: string, o: { 国?: string | null; 池?: boolean; 创建?: string } = {}) =>
    prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: "", creatorId: 内贸销售.id, pooledAt: o.池 === false ? null : new Date(), phase: "线索", addrCountry: o.国 ?? null } });
  const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
    以(me, () => TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [], 页面: "公海" } as never));
  const 勾两线 = async (u: 人) => { await prisma.entMember.update({ where: { userId: u.id }, data: { poolBoth: true } }); 忘掉企业版范围(); 忘掉公海线缓存(); };
  const 仍在公海 = async (id: string) => (await prisma.project.findUnique({ where: { id } }))?.pooledAt != null;
  /** 客户不在客户公海、负责人 = 负责人id，名下三个线索公海项目：内贸 / 外贸 / 判不出 */
  const 非公海客户带三项目 = async (负责人id: string) => {
    序号 += 1;
    const c = await prisma.customer.create({ data: { name: `R5客${序号}`, phone: `010${String(序号).padStart(8, "0")}`, salesOwnerId: 负责人id } });
    const 内 = await 项目(c.id, "R5内项目", { 国: "中国" });
    const 外 = await 项目(c.id, "R5外项目", { 国: "美国" });
    const 无 = await 项目(c.id, "R5未定项目", { 国: null });
    return { c, 内, 外, 无 };
  };

  it("必改 2：客户不在客户公海，管理 / 批量转负责人给内贸销售：名下公海项目只带本线，别线、判不出的留公海", async () => {
    const { c, 内, 外, 无 } = await 非公海客户带三项目(内贸销管.id);
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 内贸销售.id } });
    await 以(内贸销管, () => 带走并记下([{ customerId: c.id, 旧: 内贸销管.id }], 内贸销售.id, 内贸销管.id, "assign"));
    expect(await 仍在公海(内.id)).toBe(false);
    expect((await prisma.project.findUnique({ where: { id: 内.id } }))?.ownerId).toBe(内贸销售.id);
    expect(await 仍在公海(外.id)).toBe(true);
    expect(await 仍在公海(无.id)).toBe(true);
  });
  it("必改 2：市场成员手里的客户转给内贸销售（市场转客户）：同样只带本线公海项目", async () => {
    const 市 = await 造人("mk2", "渠运二", "SALES", "channel_ops", null);
    const { c, 内, 外, 无 } = await 非公海客户带三项目(市.id);
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 内贸销售.id } });
    await 以(内贸销管, () => 带走并记下([{ customerId: c.id, 旧: 市.id }], 内贸销售.id, 内贸销管.id, "assign"));
    expect(await 仍在公海(内.id)).toBe(false);
    expect(await 仍在公海(外.id)).toBe(true);
    expect(await 仍在公海(无.id)).toBe(true);
  });

  it("必改 3：勾了两线都看的人全局搜判不出线的公海客户的联系人：只给所属客户名；本线客户的联系人照给", async () => {
    const 无 = await 公海客户({});
    const 内 = await 公海客户({ 国: "中国", 省: "浙江省" });
    await prisma.contact.create({ data: { customerId: 无.id, name: "判不出联系人阿", position: "未定总监", phone: "02012345678" } });
    await prisma.contact.create({ data: { customerId: 内.id, name: "内线联系人阿", position: "内线总监", phone: "13987654321" } });
    await 勾两线(没线销售);
    const 找 = async (u: 人) => (await 以(u, () => 全局搜索("联系人阿"))).联系人;
    const a = await 找(没线销售);
    expect(a.find((x) => x.name === "判不出联系人阿")?.附注).toBe(无.name);
    expect(a.find((x) => x.name === "内线联系人阿")?.附注).toContain("内线总监");
    expect((await 找(系统管理员)).find((x) => x.name === "判不出联系人阿")?.附注).toContain("未定总监");
  });

  describe("必改 4：首页 AI 带条件 / 分组 / 只计数，以及挂在项目下的表", () => {
    it("分组、只计数、按条件：别线 / 判不出的公海项目不进分组值、条数、条件命中；系统管理员照常", async () => {
      const c1 = await 公海客户({ 国: "美国" }); const c2 = await 公海客户({ 国: "中国", 省: "浙江省" }); const c3 = await 公海客户({});
      const 外 = await 项目(c1.id, "R5外甲", { 国: "美国" });
      const 内 = await 项目(c2.id, "R5内乙", { 国: "中国" });
      const 无 = await 项目(c3.id, "R5未丙", { 国: null });
      await prisma.project.update({ where: { id: 外.id }, data: { node: "别线节点XYZ", amount: 98765 } });
      await prisma.project.update({ where: { id: 无.id }, data: { node: "未定节点QQQ", amount: 55555 } });
      await prisma.project.update({ where: { id: 内.id }, data: { node: "本线节点OK", amount: 11111 } });
      const 文 = async (args: Record<string, unknown>, u: 人) => JSON.stringify((await 跑("query_records", { 表: "项目", ...args }, u)).data);
      const 组 = await 文({ 分组: "金额" }, 内贸销售);
      expect(组).not.toContain("98765");
      expect(组).not.toContain("55555");
      expect(组).toContain("11111");
      expect(await 文({ 分组: "金额" }, 系统管理员)).toContain("98765");
      const 数 = JSON.parse(await 文({ 只计数: true }, 内贸销售));
      expect(数.总数).toBe(1);
      expect(JSON.parse(await 文({ 只计数: true }, 系统管理员)).总数).toBe(3);
      // 按金额条件查：别线那条不命中（不能用条件确认别线项目的内容）
      const 条 = JSON.parse(await 文({ 条件: [{ 字段: "金额", 运算: "等于", 值: 98765 }] }, 内贸销售));
      expect(条.总数).toBe(0);
      expect(JSON.parse(await 文({ 条件: [{ 字段: "金额", 运算: "等于", 值: 98765 }] }, 系统管理员)).总数).toBe(1);
    });
    it("联系人按电话条件查：别线公海客户的联系人不命中（不确认号码属于谁）；本线命中", async () => {
      const 外 = await 公海客户({ 国: "美国" });
      const 内 = await 公海客户({ 国: "中国", 省: "浙江省" });
      await prisma.contact.create({ data: { customerId: 外.id, name: "外联系人甲", phone: "13911112222" } });
      await prisma.contact.create({ data: { customerId: 内.id, name: "内联系人乙", phone: "13933334444" } });
      const 文 = async (号: string, u: 人) => JSON.stringify((await 跑("query_records", { 表: "联系人", 条件: [{ 字段: "电话", 运算: "包含", 值: 号 }] }, u)).data);
      expect(await 文("13911112222", 内贸销售)).not.toContain(外.name);
      expect(JSON.parse(await 文("13911112222", 内贸销售)).总数).toBe(0);
      expect(JSON.parse(await 文("13933334444", 内贸销售)).总数).toBe(1);
      expect(JSON.parse(await 文("13911112222", 系统管理员)).总数).toBe(1);
    });
    it("节点记录：别线 / 判不出的公海项目的节点记录只给所属项目名；本线照给；带条件时别线的不命中", async () => {
      const 外c = await 公海客户({ 国: "美国" }); const 内c = await 公海客户({ 国: "中国", 省: "浙江省" }); const 无c = await 公海客户({});
      const 外 = await 项目(外c.id, "R5外节点", { 国: "美国" });
      const 内 = await 项目(内c.id, "R5内节点", { 国: "中国" });
      const 无 = await 项目(无c.id, "R5未节点", { 国: null });
      for (const [p, r] of [[外, "别线原因ABC"], [内, "本线原因DEF"], [无, "未定原因GHI"]] as const) await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 内贸销售.id, kind: "pool-release", reason: r, toPhase: "线索", toNode: "潜客培育" } });
      const 文 = async (args: Record<string, unknown>, u: 人) => JSON.stringify((await 跑("query_records", { 表: "节点记录", ...args }, u)).data);
      const a = await 文({}, 内贸销售);
      expect(a).not.toContain("别线原因ABC");
      expect(a).not.toContain("未定原因GHI");
      expect(a).toContain("本线原因DEF");
      expect(a).toContain("R5外节点");
      const 管 = await 文({}, 系统管理员);
      expect(管).toContain("别线原因ABC");
      const 条 = JSON.parse(await 文({ 条件: [{ 字段: "原因", 运算: "包含", 值: "别线原因" }] }, 内贸销售));
      expect(条.总数).toBe(0);
    });
  });

  describe("必改 5：市场转客户随客户带走的本线公海项目算进持有数", () => {
    it("接手人已持有 2 个、上限 3：市场客户名下有 2 个本线公海项目，领其中 1 个（连同另 1 个本线共 2 个新进）被拦；只有别线的不拦", async () => {
      await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 3 } });
      await setSetting(规则.线索分配.key, true);
      invalidateSettingsCache();
      for (const i of [1, 2]) {
        const 他 = await 公海客户({ 国: "中国" });
        await prisma.customerPool.deleteMany({ where: { customerId: 他.id } });
        await prisma.customer.update({ where: { id: 他.id }, data: { salesOwnerId: 内贸销售.id } });
        await prisma.project.create({ data: { name: `已持有${i}`, customerId: 他.id, ownerId: 内贸销售.id, creatorId: 内贸销售.id, phase: "线索" } });
      }
      const 市 = await 造人("mk3", "渠运三", "SALES", "channel_ops", null);
      const { c, 内, 外 } = await 非公海客户带三项目(市.id);
      const 内2 = await 项目(c.id, "R5内项目二", { 国: "中国" });
      const r = await 以(内贸销管, () => 分配线索({ projectId: 内.id, toUserId: 内贸销售.id }));
      expect(JSON.stringify(r)).toContain("上限");
      expect(await 仍在公海(内.id)).toBe(true);
      expect(await 仍在公海(内2.id)).toBe(true);
      // 只剩别线的：本线只有手上这一个，2 + 1 = 3 不超
      await prisma.project.update({ where: { id: 内2.id }, data: { addrCountry: "美国" } });
      忘掉公海线缓存();
      const r2 = await 以(内贸销管, () => 分配线索({ projectId: 内.id, toUserId: 内贸销售.id }));
      expect(JSON.stringify(r2)).toContain('"ok":true');
      expect(await 仍在公海(外.id)).toBe(true);
      expect(await 仍在公海(内2.id)).toBe(true);
    });
  });
});

describe("E-494 r5 审查必改（r6）", () => {
  const 项目 = (客户id: string, 名: string, o: { 国?: string | null } = {}) =>
    prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), phase: "线索", addrCountry: o.国 ?? null } });
  const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
    以(me, () => TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [], 页面: "公海" } as never));
  const 仍在公海 = async (id: string) => (await prisma.project.findUnique({ where: { id } }))?.pooledAt != null;
  const 开上限 = async (n: number) => {
    await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: n } });
    invalidateSettingsCache();
  };
  /** 接手人先持有 n 个线索项目 */
  const 先持有 = async (人: 人, n: number) => {
    for (let i = 0; i < n; i++) {
      const 他 = await prisma.customer.create({ data: { name: `已持有客${序号 += 1}`, phone: `011${String(序号).padStart(8, "0")}`, salesOwnerId: 人.id } });
      await prisma.project.create({ data: { name: `已持有${序号}`, customerId: 他.id, ownerId: 人.id, creatorId: 人.id, phase: "线索" } });
    }
  };

  describe("必改 1：首页 AI 公海行不封顶（超过 3000 也照算，本线公海行在内存里筛）", () => {
    it("项目表：只计数 / 分组 / 带条件，本线公海项目都算进来，别线的不算；公海表带条件能查到本线客户；说明那句属实", async () => {
      const 外c = await 公海客户({ 国: "美国" }); const 内c1 = await 公海客户({ 国: "中国", 省: "浙江省" }); const 内c2 = await 公海客户({ 国: "中国", 省: "江苏省" });
      const 外 = await 项目(外c.id, "R6外甲", { 国: "美国" });
      const 内1 = await 项目(内c1.id, "R6内乙", { 国: "中国" });
      const 内2 = await 项目(内c2.id, "R6内丙", { 国: "中国" });
      await prisma.project.update({ where: { id: 外.id }, data: { amount: 98765 } });
      await prisma.project.update({ where: { id: 内1.id }, data: { amount: 11111 } });
      await prisma.project.update({ where: { id: 内2.id }, data: { amount: 11111 } });
      // 一个不在公海的项目也在里面
      const 非 = await prisma.customer.create({ data: { name: "R6非公海客", phone: "01099990000", salesOwnerId: 内贸销售.id } });
      await prisma.project.create({ data: { name: "R6在手", customerId: 非.id, ownerId: 内贸销售.id, creatorId: 内贸销售.id, phase: "线索", amount: 11111 } });
      const 文 = async (表: string, args: Record<string, unknown>, u: 人) => (await 跑("query_records", { 表, ...args }, u)).data as Record<string, unknown> & { 总数: number; 分组?: Record<string, unknown>[] };
      const 数 = await 文("项目", { 只计数: true }, 内贸销售);
      expect(数.总数).toBe(3);
      expect(JSON.stringify(数)).toBeDefined();
      const 组 = await 文("项目", { 分组: "金额" }, 内贸销售);
      expect(JSON.stringify(组)).not.toContain("98765");
      expect(组.分组).toEqual([{ 商机金额: 11111, 条数: 3 }]);
      expect((await 文("项目", { 条件: [{ 字段: "金额", 运算: "等于", 值: 11111 }] }, 内贸销售)).总数).toBe(3);
      expect((await 文("项目", { 条件: [{ 字段: "金额", 运算: "等于", 值: 98765 }] }, 内贸销售)).总数).toBe(0);
      expect((await 文("项目", { 只计数: true }, 系统管理员)).总数).toBe(4);
      // 带条件的列表：滤完不够 take 条也能凑够（先放大再取）
      const 列 = await 文("项目", { 条件: [{ 字段: "金额", 运算: "等于", 值: 11111 }] }, 内贸销售);
      expect((列 as unknown as { 结果: unknown[] }).结果).toHaveLength(3);
      // 公海表带条件：本线客户查得到、别线客户没有
      const 公 = await 文("公海", { 条件: [{ 字段: "原因", 运算: "包含", 值: "手动" }] }, 内贸销售);
      expect(公.总数).toBe(2);
      const 说 = JSON.stringify((await 跑("query_records", { 表: "项目", 只计数: true }, 内贸销售)).summary);
      expect(说).toContain("你看不到的");
      // 联系人（挂在客户下）：本线公海客户的联系人计入
      await prisma.contact.create({ data: { customerId: 内c1.id, name: "R6联甲", phone: "13955550001" } });
      await prisma.contact.create({ data: { customerId: 外c.id, name: "R6联乙", phone: "13955550002" } });
      expect((await 文("联系人", { 只计数: true }, 内贸销售)).总数).toBe(1);
      expect((await 文("联系人", { 只计数: true }, 系统管理员)).总数).toBe(2);
    });
  });

  it("必改 1：本线公海项目超过 3000 条（旧版封顶后整体不算）：计数、分组、带条件、列表照样算对，别线的一条都不进", async () => {
    const c = await 公海客户({ 国: "中国", 省: "浙江省" });
    const e = await 公海客户({ 国: "美国" });
    const 行 = (客: string, 数: number, 国: string, 金额: number) => Array.from({ length: 数 }, (_, i) => ({ name: `批量${国}${金额}-${i}`, customerId: 客, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), phase: "线索", addrCountry: 国, amount: 金额 }));
    await prisma.project.createMany({ data: [...行(c.id, 3100, "中国", 5), ...行(e.id, 50, "美国", 7)] });
    忘掉公海线缓存();
    const 文 = async (args: Record<string, unknown>, u: 人) => (await 跑("query_records", { 表: "项目", ...args }, u)).data as { 总数: number; 分组?: Record<string, unknown>[]; 结果?: unknown[] };
    expect((await 文({ 只计数: true }, 内贸销售)).总数).toBe(3100);
    expect((await 文({ 分组: "金额" }, 内贸销售)).分组).toEqual([{ 商机金额: 5, 条数: 3100 }]);
    expect((await 文({ 条件: [{ 字段: "金额", 运算: "等于", 值: 7 }] }, 内贸销售)).总数).toBe(0);
    expect((await 文({ 条件: [{ 字段: "金额", 运算: "等于", 值: 5 }] }, 内贸销售)).结果).toHaveLength(20);
    expect((await 文({ 只计数: true }, 系统管理员)).总数).toBe(3150);
    const 公 = (await 跑("query_records", { 表: "公海", 条件: [{ 字段: "原因", 运算: "包含", 值: "手动" }] }, 内贸销售)).data as { 总数: number };
    expect(公.总数).toBe(1);
  }, 60_000);

  describe("必改 2：公海分配客户 / 分配项目 / 分配线索一律按接手人的线带", () => {
    const 造 = async (项目们: { 国: string }[]) => {
      序号 += 1;
      const 占位 = await 无负责人占位Id(prisma);
      const c = await prisma.customer.create({ data: { name: `R6客${序号}`, phone: `137${String(序号).padStart(8, "0")}`, salesOwnerId: 占位, addrCountry: "中国" } });
      await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
      const ps = [];
      for (const [i, x] of 项目们.entries()) ps.push(await prisma.project.create({ data: { name: `R6项目${序号}-${i}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), phase: "线索", addrCountry: x.国, createdAt: new Date(Date.now() + i * 1000) } }));
      return { c, ps };
    };
    it("公海分配客户：内贸销管分给外贸销售，客户照给、内贸和外贸项目都不带（接手人线和操作人范围对不上）", async () => {
      const { c, ps: [内, 外] } = await 造([{ 国: "中国" }, { 国: "美国" }]);
      expect(await 以(内贸销管, () => 分配公海([c.id], 外贸销售.id))).toMatchObject({ ok: true, updated: 1 });
      expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(外贸销售.id);
      expect(await 仍在公海(内.id)).toBe(true);
      expect(await 仍在公海(外.id)).toBe(true);
    });
    it("公海分配项目：内贸销管分给外贸销售，客户照给、客户名下别的公海项目一个都不带", async () => {
      const { c, ps: [内, 内2, 外] } = await 造([{ 国: "中国" }, { 国: "中国" }, { 国: "美国" }]);
      const r = await 以(内贸销管, () => 分配公海项目([内.id], 外贸销售.id));
      expect(JSON.stringify(r)).toContain('"ok":true');
      expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(外贸销售.id);
      expect(await 仍在公海(内2.id)).toBe(true);
      expect(await 仍在公海(外.id)).toBe(true);
    });
    it("分配线索入口同一个函数（分配带线）：领给自己按操作人的线；分给别人按接手人的线；对不上 = 一个都不带；没设线的接手人只带判得出线的", async () => {
      const org = await 权限组织();
      expect(分配带线(内贸销售, org, 内贸销售.id)).toBe("内贸");
      expect(分配带线(内贸销管, org, 内贸销售.id)).toBe("内贸");
      expect(分配带线(内贸销管, org, 外贸销售.id)).toBe(一个都不带);
      expect(分配带线(系统管理员, org, 外贸销售.id)).toBe("外贸");
      expect(分配带线(系统管理员, org, 没线销售.id)).toBe(只带判得出线);
      expect(分配带线(内贸销管, org, 没线销售.id)).toBe(只带判得出线);
    });
    it("线对得上照带：内贸销管分给内贸销售，内贸项目随客户走；没设线的接手人只带判得出线的", async () => {
      const { c, ps: [内, 外] } = await 造([{ 国: "中国" }, { 国: "美国" }]);
      expect(await 以(系统管理员, () => 分配公海([c.id], 内贸销售.id))).toMatchObject({ ok: true });
      expect(await 仍在公海(内.id)).toBe(false);
      expect(await 仍在公海(外.id)).toBe(true);
    });
  });

  describe("必改 4：持有数补两处漏拦（客户页新建项目指定给销售；客户层批量转 / 市场转客户）", () => {
    const 市场客户带本线公海项目 = async () => {
      const 市 = await 造人("mk6", "渠运六", "SALES", "channel_ops", null);
      序号 += 1;
      const c = await prisma.customer.create({ data: { name: `R6市场客${序号}`, phone: `012${String(序号).padStart(8, "0")}`, salesOwnerId: 市.id } });
      const 内 = await 项目(c.id, "R6市场客内项目", { 国: "中国" });
      const 外 = await 项目(c.id, "R6市场客外项目", { 国: "美国" });
      return { 市, c, 内, 外 };
    };
    it("客户页新建项目指定给销售：接手人差 1 个到上限，客户名下有 1 个本线公海项目 → 被拦，项目没建；只有别线的 → 过", async () => {
      await 开上限(2);
      await 先持有(内贸销售, 1);
      const { 市, c, 内 } = await 市场客户带本线公海项目();
      const 建 = (名: string) => 以(市, () => 给客户建项目({ customerId: c.id, 项目: { name: 名, amount: 0, currency: "CNY", ownerId: 内贸销售.id, 分配方式: 0, 业务线: "内贸" }, 跟进: { type: "PHONE", content: "聊了需求", occurredAt: "2026-10-20 10:00", 节点: "潜客培育", 明确回复: false } } as Parameters<typeof 给客户建项目>[0]));
      const 前 = await prisma.project.count();
      const r = await 建("R6页新建一");
      expect(JSON.stringify(r)).toContain("上限");
      expect(await prisma.project.count()).toBe(前);
      expect(await 仍在公海(内.id)).toBe(true);
      // 本线那条改成别线后不再算：新建的 1 个 + 已有 1 个 = 2，刚好到上限
      await prisma.project.update({ where: { id: 内.id }, data: { addrCountry: "美国" } });
      忘掉公海线缓存();
      expect(await 建("R6页新建二")).toMatchObject({ ok: true });
    });
    it("客户列表批量转给销售：接手人差 1 个到上限，客户名下有 1 个本线公海项目 → 被拦，客户没转；只有别线的 → 过", async () => {
      await 开上限(2);
      await 先持有(内贸销售, 1);
      const { c, 内 } = await 市场客户带本线公海项目();
      await prisma.project.create({ data: { name: "R6再一个", customerId: c.id, ownerId: "", creatorId: 内贸销售.id, phase: "线索", pooledAt: new Date(), addrCountry: "中国" } });
      const r = await 以(系统管理员, () => assignSalesOwner([c.id], 内贸销售.id));
      expect(JSON.stringify(r)).toContain("上限");
      expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).not.toBe(内贸销售.id);
      expect(await 仍在公海(内.id)).toBe(true);
      await prisma.project.updateMany({ where: { customerId: c.id }, data: { addrCountry: "美国" } });
      忘掉公海线缓存();
      expect(await 以(系统管理员, () => assignSalesOwner([c.id], 内贸销售.id))).toMatchObject({ ok: true, updated: 1 });
    });
  });
});

describe("E-494 r7（r6 审查必改 1 + 可改）", () => {
  const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
    以(me, () => TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [], 页面: "公海" } as never));
  const 仍在公海 = async (id: string) => (await prisma.project.findUnique({ where: { id } }))?.pooledAt != null;
  type 列出 = { data: { 总数: number; 结果: Record<string, unknown>[] } };

  it("必改 1：项目表列出，排前面的 200 条是别线公海项目、后面 25 条本线：放大后凑够 20 条且全是本线，顺序同系统管理员按本线滤后的顺序", async () => {
    const e = await 公海客户({ 国: "美国" });
    const c = await 公海客户({ 国: "中国", 省: "浙江省" });
    const 行 = (客: string, 前缀: string, 数: number, 国: string) => Array.from({ length: 数 }, (_, i) => ({ name: `R7批${前缀}${String(i).padStart(3, "0")}`, customerId: 客, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), phase: "线索", addrCountry: 国, amount: 77 }));
    await prisma.project.createMany({ data: [...行(e.id, "A", 200, "美国"), ...行(c.id, "B", 25, "中国")] });
    忘掉公海线缓存();
    const 参 = { 表: "项目", 条件: [{ 字段: "金额", 运算: "等于", 值: 77 }], 排序: { 字段: "名称", 降序: false }, 取: 20 };
    const 起 = Date.now();
    const 内 = (await 跑("query_records", 参, 内贸销售)) as unknown as 列出;
    const 耗时 = Date.now() - 起;
    console.log(`[r7] 项目表放大场景耗时 ${耗时}ms`);
    expect(内.data.结果).toHaveLength(20);
    expect(内.data.结果.every((r) => String(r["项目名称"]).startsWith("R7批B"))).toBe(true);
    expect(内.data.结果.map((r) => r["项目名称"])).toEqual(Array.from({ length: 20 }, (_, i) => `R7批B${String(i).padStart(3, "0")}`));
    // 整行字段还在（放大取的是轻量列，最后按主键补整行）
    expect(内.data.结果[0]).toHaveProperty("阶段");
    expect(内.data.总数).toBe(25);
    const 管 = (await 跑("query_records", 参, 系统管理员)) as unknown as 列出;
    expect(管.data.结果.map((r) => r["项目名称"])).toEqual(Array.from({ length: 20 }, (_, i) => `R7批A${String(i).padStart(3, "0")}`));
  }, 60_000);

  it("必改 1：联系人表（挂客户）列出，判「客户在公海」那条分支：别线公海客户的 200 位联系人排前面，本线公海客户 25 位在后；不在公海的客户联系人照给", async () => {
    const e = await 公海客户({ 国: "美国" });
    const c = await 公海客户({ 国: "中国", 省: "浙江省" });
    const 活 = await prisma.customer.create({ data: { name: "R7活客户", phone: "01077770000", salesOwnerId: 内贸销售.id } });
    const 联 = (客: string, 前缀: string, 数: number) => Array.from({ length: 数 }, (_, i) => ({ customerId: 客, name: `R7联${前缀}${String(i).padStart(3, "0")}`, phone: `1${前缀 === "A" ? 3 : 5}${String(900000 + i).padStart(9, "0")}` }));
    await prisma.contact.createMany({ data: [...联(e.id, "A", 200), ...联(c.id, "B", 25), ...联(活.id, "C", 3)] });
    忘掉公海线缓存();
    const 参 = { 表: "联系人", 条件: [{ 字段: "姓名", 运算: "包含", 值: "R7联" }], 排序: { 字段: "姓名", 降序: false }, 取: 20 };
    const 内 = (await 跑("query_records", 参, 内贸销售)) as unknown as 列出;
    expect(内.data.结果).toHaveLength(20);
    expect(内.data.结果.every((r) => String(r["姓名"]).startsWith("R7联B"))).toBe(true);
    expect(内.data.总数).toBe(28);
    const 大 = (await 跑("query_records", { ...参, 取: 28 }, 内贸销售)) as unknown as 列出;
    expect(大.data.结果.map((r) => String(r["姓名"]).slice(0, 4))).not.toContain("R7联A");
    expect(大.data.结果.filter((r) => String(r["姓名"]).startsWith("R7联C"))).toHaveLength(3);
  }, 60_000);

  describe("可改：转负责人和分配同一口径（分配带线）", () => {
    const 三项目 = async (负责人id: string) => {
      序号 += 1;
      const c = await prisma.customer.create({ data: { name: `R7客${序号}`, phone: `010${String(序号).padStart(8, "0")}`, salesOwnerId: 负责人id } });
      const p = (名: string, 国: string | null) => prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), phase: "线索", addrCountry: 国 } });
      return { c, 内: await p("R7内", "中国"), 外: await p("R7外", "美国"), 无: await p("R7未定", null) };
    };
    it("内贸销管把非公海客户转给外贸销售（线和操作人范围对不上）：客户照转，名下公海项目一个都不带", async () => {
      const { c, 内, 外, 无 } = await 三项目(内贸销管.id);
      await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 外贸销售.id } });
      await 以(内贸销管, () => 带走并记下([{ customerId: c.id, 旧: 内贸销管.id }], 外贸销售.id, 内贸销管.id, "assign"));
      for (const p of [内, 外, 无]) expect(await 仍在公海(p.id)).toBe(true);
    });
    it("接手人没设线：判得出线的（内贸、外贸两条线）都带，判不出的留公海；两处持有数和带走同一个口径", async () => {
      const { c, 内, 外, 无 } = await 三项目(内贸销管.id);
      await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 没线销售.id } });
      await 以(内贸销管, () => 带走并记下([{ customerId: c.id, 旧: 内贸销管.id }], 没线销售.id, 内贸销管.id, "assign"));
      expect(await 仍在公海(内.id)).toBe(false);
      expect(await 仍在公海(外.id)).toBe(false);
      expect(await 仍在公海(无.id)).toBe(true);
    });
  });
});

describe("E-494 r8（r7 审查可改 3 条 + r6 跟进记录挂项目公海）", () => {
  const 项目 = (客户id: string, 名: string, o: { 国?: string | null; 池?: boolean } = {}) =>
    prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: "", creatorId: 内贸销售.id, pooledAt: o.池 === false ? null : new Date(), phase: "线索", addrCountry: o.国 ?? null } });
  const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
    以(me, () => TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [], 页面: "公海" } as never));
  const 跟 = (客: string, 正文: string, 项?: string) =>
    prisma.followUp.create({ data: { customerId: 客, ownerId: 外贸销售.id, type: "call", title: "电话", content: 正文, occurredAt: new Date(), ...(项 ? { projectNode: { create: { projectId: 项, node: "潜客培育" } } } : {}) } });
  const 文 = async (args: Record<string, unknown>, u: 人) => (await 跑("query_records", { 表: "跟进记录", ...args }, u)).data as unknown as { 总数: number; 结果: Record<string, unknown>[] };

  it("跟进记录挂项目：判在公海、判可不可领都按所属项目；没挂项目才看客户（列出 + 计数同口径）", async () => {
    const 外c = await 公海客户({ 国: "美国" });
    const 内c = await 公海客户({ 国: "中国", 省: "浙江省" });
    序号 += 1;
    const 活 = await prisma.customer.create({ data: { name: `R8活客${序号}`, phone: `010${String(序号).padStart(8, "0")}`, salesOwnerId: 内贸销售.id } });
    const 外p = await 项目(活.id, "R8外项目", { 国: "美国" }); // 客户不在公海、项目在别线项目公海
    const 外c2 = await 公海客户({ 国: "美国" });
    const 外c3 = await 公海客户({ 国: "美国" });
    const 内p = await 项目(外c2.id, "R8内项目", { 国: "中国" }); // 客户在别线客户公海、项目是本线公海项目
    const 活p = await 项目(外c3.id, "R8在推项目", { 池: false }); // 客户在别线客户公海、项目不在公海（负责人是我）
    await prisma.project.update({ where: { id: 活p.id }, data: { ownerId: 内贸销售.id } });
    await 跟(活.id, "R8正文A别线项目", 外p.id);
    await 跟(外c2.id, "R8正文B本线项目", 内p.id);
    await 跟(外c3.id, "R8正文C在推项目", 活p.id);
    await 跟(外c.id, "R8正文D无项目别线客户");
    await 跟(内c.id, "R8正文E无项目本线客户");
    await 跟(活.id, "R8正文F无项目活客户");
    忘掉公海线缓存();
    const 条 = { 条件: [{ 字段: "内容", 运算: "包含", 值: "R8正文" }] };
    const 内 = await 文({ ...条, 取: 20 }, 内贸销售);
    const 内文 = JSON.stringify(内.结果);
    expect(内文).not.toContain("R8正文A");
    expect(内文).not.toContain("R8外项目");
    for (const k of ["B", "C", "E", "F"]) expect(内文).toContain(`R8正文${k}`);
    expect(内文).not.toContain("R8正文D");
    expect(内.总数).toBe(4);
    expect((await 文({ ...条, 只计数: true }, 内贸销售)).总数).toBe(4);
    const 管 = JSON.stringify((await 文({ ...条, 取: 20 }, 系统管理员)).结果);
    for (const k of ["A", "B", "C", "D", "E", "F"]) expect(管).toContain(`R8正文${k}`);
  }, 60_000);

  it("放大轮的 select 抽成纯函数：只有主键 + 判线键 + 判公海列 + 排序列 + 日历列，没有正文列", () => {
    const 轻 = 公海放大轻量列({ 主键: "id", 选键: { customerId: true, projectNode: { select: { projectId: true } } }, 表: "跟进记录", 挂项目: false, 挂客户: true, 跟进挂项目: true, 排序列: "occurredAt", 内部日历列: [] });
    expect(Object.keys(轻).sort()).toEqual(["customer", "customerId", "id", "occurredAt", "projectNode"]);
    expect(JSON.stringify(轻)).not.toMatch(/content|remark|title|phone/);
    const 项 = 公海放大轻量列({ 主键: "id", 选键: { id: true }, 表: "项目", 挂项目: false, 挂客户: false, 跟进挂项目: false, 排序列: "name", 内部日历列: [] });
    expect(Object.keys(项).sort()).toEqual(["id", "name", "pooledAt"]);
  });

  it("挂项目表（节点记录）列出：别线公海项目的 120 条排前面，本线 25 条在后：放大后凑够 20 条且全是本线", async () => {
    const 外c = await 公海客户({ 国: "美国" });
    const 内c = await 公海客户({ 国: "中国", 省: "浙江省" });
    const 外p = await 项目(外c.id, "R8外节点项目", { 国: "美国" });
    const 内p = await 项目(内c.id, "R8内节点项目", { 国: "中国" });
    const 行 = (p: string, 前缀: string, 数: number) => Array.from({ length: 数 }, (_, i) => ({ projectId: p, userId: 内贸销售.id, kind: "pool-release", reason: `R8${前缀}${String(i).padStart(3, "0")}`, toPhase: "线索", toNode: "潜客培育" }));
    await prisma.projectNodeLog.createMany({ data: [...行(外p.id, "A", 120), ...行(内p.id, "B", 25)] });
    忘掉公海线缓存();
    const 参 = { 表: "节点记录", 条件: [{ 字段: "原因", 运算: "包含", 值: "R8" }], 排序: { 字段: "原因", 降序: false }, 取: 20 };
    const r = (await 跑("query_records", 参, 内贸销售)).data as unknown as { 总数: number; 结果: Record<string, unknown>[] };
    expect(r.结果).toHaveLength(20);
    expect(r.结果.every((x) => String(x["原因"]).startsWith("R8B"))).toBe(true);
    expect(r.总数).toBe(25);
  }, 60_000);
});

describe("整个公海判线表与读者无关（原负责人回避不污染共享缓存）", () => {
  const 造 = async () => {
    // 内贸销管自己放回公海的客户（没地址，靠首次负责人定线 = 内贸）；回避会把这条留痕对他自己藏起来
    const c = await 公海客户({ 首次: 内贸销管.id });
    return c;
  };
  const 读 = async (谁先: 人, 谁后: 人) => {
    忘掉公海线缓存();
    const 先 = await 以(谁先, () => 整个公海客户线们());
    const 先表 = new Map(先);
    忘掉公海线缓存();
    await 以(谁后, () => 整个公海客户线们());
    return 先表;
  };
  it("客户：内贸销管先读、总管理先读，判线表一致", async () => {
    const c = await 造();
    const 甲 = await 读(内贸销管, 系统管理员);
    const 乙 = await 读(系统管理员, 内贸销管);
    expect(甲.get(c.id)).toBe("内贸");
    expect([...甲]).toEqual([...乙]);
  });
  it("项目：内贸销管先读、总管理先读，判线表一致", async () => {
    const c = await 造();
    const p = await prisma.project.create({ data: { name: "回避项目", customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date() } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, kind: "pool-release", toPhase: "x", toNode: "x", fromOwnerId: 内贸销管.id, userId: 内贸销管.id } as never });
    const 读项目 = async (谁: 人) => { 忘掉公海线缓存(); return new Map(await 以(谁, () => 整个公海项目线们())); };
    const 甲 = await 读项目(内贸销管);
    const 乙 = await 读项目(系统管理员);
    expect([...甲]).toEqual([...乙]);
    expect(甲.get(p.id)).toBe("内贸");
  });
});
