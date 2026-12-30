/**
 * 不允许跨业务线当负责人（1212A-70，E-1245-回 01 选 A）：各写入口 同线过、跨线拒、暂不分配过、存量保存过；确认那一刻线已变的拒并通知发起人。
 * 公海领取本件不拦。数据全是编的，不依赖真实今天。
 */
import { 缺确认话 } from "@/lib/enterprise/cross-line-confirm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目 } from "@/app/(app)/pool/actions";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 待确认 } from "@/lib/enterprise/handover-db";
import { 客户跨线问题, 项目跨线问题, 交接跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 同线话, 对象的线, 只留同线 } from "@/lib/enterprise/owner-same-line-core";
import { 新建跨线问题 } from "@/lib/enterprise/owner-same-line-new";
import type { 组织 } from "@/lib/enterprise/org-core";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 内甲: 人, 内乙: 人, 外甲: 人, 无线: 人;
const ids: Record<string, string> = {};

const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 建 = async (key: string, owner: string, bizLine: string | null, 公海 = false) => {
  const c = await prisma.customer.create({ data: { name: `客户${key}`, phone: "", salesOwnerId: owner, bizLine, ...(公海 ? { pool: { create: { reason: "手动" } } } : {}) } });
  const p = await prisma.project.create({ data: { name: `项目${key}`, customerId: c.id, ownerId: owner, creatorId: owner, bizLine, phase: "商机", node: "痛点挖掘", ...(公海 ? { pooledAt: new Date(0) } : {}) } });
  ids[`c${key}`] = c.id; ids[`p${key}`] = p.id;
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  管 = await 造人("dir", "ADMIN", "director", null);
  内甲 = await 造人("n1", "SALES", "sales", "内贸");
  内乙 = await 造人("n2", "SALES", "sales", "内贸");
  外甲 = await 造人("w1", "SALES", "sales", "外贸");
  无线 = await 造人("x1", "SALES", "sales", null);
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  await 建("N1", 内甲.id, "内贸"); // 转让：内贸标签 → 外贸人拒
  await 建("N2", 内甲.id, "内贸"); // 转让：同线过
  await 建("N3", 内甲.id, "暂不分配"); // 暂不分配：不拦
  await 建("N4", 内甲.id, null); // 标签空：按负责人的线（内贸）
  await 建("S1", 外甲.id, "内贸"); // 存量：外贸负责人名下的内贸客户（跨线存量）
  await 建("P1", 内甲.id, "内贸"); // 编辑项目
  await 建("G1", 内甲.id, "内贸", true); // 公海分配
  await 建("H1", 内甲.id, "内贸"); // 在途移交确认
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("纯判定", () => {
  const org = { 成员: new Map([["a", { line: "内贸" }], ["b", { line: "外贸" }], ["c", { line: null }]]) } as unknown as 组织;
  it("标签优先；暂不分配不拦；标签空按负责人的线；没线的负责人当内贸", () => {
    expect(对象的线({ bizLine: "外贸", ownerId: "a" }, org)).toBe("外贸");
    expect(对象的线({ bizLine: "暂不分配", ownerId: "a" }, org)).toBeNull();
    expect(对象的线({ bizLine: null, ownerId: "b" }, org)).toBe("外贸");
    expect(对象的线({ bizLine: null, ownerId: "c" }, org)).toBe("内贸");
    expect(对象的线({ bizLine: null, ownerId: "p", 在公海: true, 公海前负责人们: ["b"] }, org)).toBe("外贸");
    expect(对象的线({ bizLine: null, ownerId: "p", 在公海: true, 公海前负责人们: [] }, org)).toBeNull();
  });
  it("话：同线 null；跨线点名两条线并给邀请组员；没设线提示去设；对象线 null 不拦", () => {
    expect(同线话("内贸", "内贸", "客户")).toBeNull();
    expect(同线话(null, "外贸", "客户")).toBeNull();
    expect(同线话("内贸", "外贸", "客户")).toContain("邀请他做组员");
    expect(同线话("内贸", null, "项目")).toContain("设好业务线");
  });
  it("候选名单只留同线的人；对象线 null 不筛", () => {
    const 人们 = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(只留同线(人们, org, "内贸").map((x) => x.id)).toEqual(["a"]);
    expect(只留同线(人们, org, null)).toHaveLength(3);
  });
});

describe("P-转-65 各写入口", () => {
  it("转让（批量 / 单个 / 客户页 / 申请移交发起）：同线过、跨线拒、没设线拒", async () => {
    const 拒 = await 以(管, () => assignSalesOwner([ids.cN1], 外甲.id, null, undefined, { 说明: "摘要" }));
    // T-1752：上级跨线转要带线确认，不带就一行不写
    expect(拒).toEqual({ ok: false, error: 缺确认话 });
    expect((await prisma.customer.findUnique({ where: { id: ids.cN1 } }))?.salesOwnerId).toBe(内甲.id);
    // T-1752：接手人没设线、客户和项目的线一致 = 直接放行；转完还原，后面的用例还按内甲的客户用
    const 无 = await 以(管, () => assignSalesOwner([ids.cN1], 无线.id, null, undefined, { 说明: "摘要" }));
    expect(无.ok).toBe(true);
    expect((await prisma.customer.findUnique({ where: { id: ids.cN1 } }))?.salesOwnerId).toBe(无线.id);
    await prisma.customer.update({ where: { id: ids.cN1 }, data: { salesOwnerId: 内甲.id } });
    await prisma.project.updateMany({ where: { customerId: ids.cN1 }, data: { ownerId: 内甲.id } });
    const 过 = await 以(管, () => assignSalesOwner([ids.cN2], 内乙.id, null, undefined, { 说明: "摘要" }));
    expect(过.ok).toBe(true);
  });
  it("暂不分配的客户转给谁都不被线拦；标签空的按负责人的线", async () => {
    expect(await 客户跨线问题(外甲.id, [ids.cN3])).toBeNull();
    expect(await 客户跨线问题(外甲.id, [ids.cN4])).not.toBeNull();
    expect(await 客户跨线问题(内乙.id, [ids.cN4])).toBeNull();
  });
  it("存量跨线：负责人没换就不拦（客户 / 项目保存没改负责人的表单）", async () => {
    expect(await 客户跨线问题(外甲.id, [ids.cS1])).toBeNull();
    expect(await 项目跨线问题(外甲.id, [ids.pS1])).toBeNull();
    const 存 = await 以(管, () => 编辑项目(ids.pS1, { name: "改个名字" }));
    expect(存.ok).toBe(true);
  });
  it("编辑项目换负责人：跨线拒、同线过", async () => {
    const 拒 = await 以(管, () => 编辑项目(ids.pP1, { ownerId: 外甲.id }));
    // T-1752：系统管理员可带确认跨线转，不带就一行不写
    expect(拒).toEqual({ ok: false, error: 缺确认话 });
    expect((await prisma.project.findUnique({ where: { id: ids.pP1 } }))?.ownerId).toBe(内甲.id);
    expect((await 以(管, () => 编辑项目(ids.pP1, { ownerId: 内乙.id }))).ok).toBe(true);
  });
  it("公海分配（客户、项目）：跨线拒；公海领取本件不拦（交给 pool_by_line 开关）", async () => {
    const 拒客 = await 以(管, () => 分配公海([ids.cG1], 外甲.id));
    expect(String((拒客 as { error?: string }).error)).toContain("邀请他做组员");
    const 拒项 = await 以(管, () => 分配公海项目([ids.pG1], 外甲.id));
    expect(String((拒项 as { error?: string }).error)).toContain("邀请他做组员");
  });
  it("在途移交：确认那一刻客户的线已被改成外贸 → 拒、交接留在待确认、通知发起人", async () => {
    const h = await prisma.entHandover.create({ data: { kind: "转让", way: null, fromUserId: 内甲.id, toUserId: 内乙.id, byUserId: 内甲.id, customerIds: JSON.stringify([ids.cH1]), projectIds: "[]", status: 待确认, counts: "{}" } });
    await prisma.customer.update({ where: { id: ids.cH1 }, data: { bizLine: "外贸" } });
    const 拒 = await 以(内乙, () => 确认交接(h.id));
    expect(拒).toMatchObject({ ok: false });
    expect(String((拒 as { error: string }).error)).toContain("已通知发起人");
    expect((await prisma.entHandover.findUnique({ where: { id: h.id } }))?.status).toBe(待确认);
    expect((await prisma.customer.findUnique({ where: { id: ids.cH1 } }))?.salesOwnerId).toBe(内甲.id);
    expect(await prisma.entNotice.count({ where: { userId: 内甲.id } })).toBeGreaterThan(0);
  });
  it("离职交接 / 停用交接 / 导入共用：名下全部 = 客户 + 项目都要同线；平均移交候选只留整包同线的人", async () => {
    expect(await 交接跨线问题(外甲.id, { 名下全部: 内甲.id })).not.toBeNull();
    expect(await 交接跨线问题(内乙.id, { 名下全部: 外甲.id })).toBeNull(); // 外贸人名下的存量客户标的是内贸，交给内贸的人同线放行
  });
  it("新建时指定别人：按所选业务线判；自己负责的这一个函数不管（创建人别线另有 新建别线问题，见 owner-same-line-create.test.ts）", async () => {
    expect(await 新建跨线问题(内甲.id, 外甲.id, "内贸")).not.toBeNull();
    expect(await 新建跨线问题(内甲.id, 内乙.id, "内贸")).toBeNull();
    expect(await 新建跨线问题(内甲.id, 外甲.id, "暂不分配")).toBeNull();
    expect(await 新建跨线问题(外甲.id, 外甲.id, "内贸")).toBeNull();
  });
});
