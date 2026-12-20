/**
 * T-0384 第二轮复审必改（离职交接 / 手拨暂停的下拉灰显）：
 *   1. 市场成员选了方向，同方向被手拨暂停的同事要灰着露出（暂停灰显表），别的方向、不是销售 / 销售管理的暂停同事不露。
 *      用服务端真实返回的表：新建分配方式数据（新建向导）、批量客户自动分配预看（批量转让框）；服务端校验表（指定候选表）照旧不含暂停的人
 *   2. 系统管理员手工退回给异议人：异议人是手拨暂停时下拉放开；非系统管理员、异议已结、回收满仍灰；批量要全是退给同一位才放开
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
  回收满: new Set<string>(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/enterprise/recycle-cap", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/recycle-cap")>();
  return { ...m, 回收暂停们: async () => new Map([...mocks.回收满].map((id) => [id, { 超时: 1, 沉睡: 0 }])) as Awaited<ReturnType<typeof m.回收暂停们>> };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 新建分配方式数据 } from "@/lib/project/after-create-assign";
import { 批量客户自动分配预看, 设线部门 } from "@/app/(app)/leads/assign-actions";
import { 指定选项, 方向可指定, 手工退回放灰 } from "@/lib/enterprise/designate-options";
import { 按方向挑 } from "@/lib/enterprise/assign-direction-pick-core";
import { 暂停置灰话们, 手工退回放行们 } from "@/lib/enterprise/leave-manual-assign";
import { 成员选项, 带暂停 } from "@/lib/utils";

afterAll(() => prisma.$disconnect());

let 总管: string, 市场: string, 甲: string, 乙: string, 外: string, 老板: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, name: id, role }; };
const 暂停 = async (...ids: string[]) => {
  await setSetting(自动分配不参与key, Object.fromEntries(ids.map((i) => [i, "暂停"])));
  invalidateSettingsCache();
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  mocks.回收满.clear();
  const 部 = async (name: string) => (await prisma.entDept.create({ data: { name } })).id;
  const 外贸部 = await 部("外贸事业部");
  const 内贸部 = await 部("内贸事业部");
  const 人 = async (email: string, bizRole: string, deptId: string | null, line: string | null, role = "SALES") => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, deptId, line } });
    return id;
  };
  老板 = await 人("boss", "director", null, null, "ADMIN");
  总管 = await 人("gm", "director", null, null, "ADMIN");
  市场 = await 人("mkt", "marketing_mgr", 内贸部, null);
  甲 = await 人("a", "sales", 内贸部, "内贸");
  乙 = await 人("b", "sales", 内贸部, "内贸");
  外 = await 人("w", "sales", 外贸部, "外贸");
  await setSetting(规则.线索分配.key, true);
  当(老板, "ADMIN");
  expect(await 设线部门({ 内贸: [内贸部], 外贸: [外贸部] })).toEqual({ ok: true });
  await 暂停(甲, 外, 总管);
  当(市场);
});
afterEach(() => { vi.unstubAllEnvs(); });

const 全员 = () => [老板, 总管, 市场, 甲, 乙, 外].map((id) => ({ id, name: id, email: `${id}@x` }));

describe("1 方向下拉灰显暂停同事（服务端真实返回的表）", () => {
  it("新建分配方式数据：校验表不含暂停的人；灰显表 内贸 = 甲、外贸 = 外、不含总管；选内贸 → 乙可选、甲灰、外和总管不出现", async () => {
    const 数 = await 新建分配方式数据({ id: 市场, name: "mkt", email: "", role: "SALES", title: "" } as never);
    expect(数.指定候选表).not.toBeNull();
    expect(数.指定候选表!.内贸).toEqual([乙]);
    expect(数.指定候选表!.外贸).toEqual([]);
    expect(数.暂停候选表).toEqual({ 内贸: [甲], 外贸: [外] });
    expect(new Set(数.暂停可指定)).toEqual(new Set([甲, 外]));
    const 灰 = 成员选项(带暂停(全员(), await 暂停置灰话们()));
    const 内贸 = 指定选项(灰, 方向可指定(数.可指定, 数.指定候选表, "内贸"), null, null, 方向可指定(数.暂停可指定, 数.暂停候选表, "内贸"));
    expect(内贸.map((o) => [o.value, !!o.disabled])).toEqual([[甲, true], [乙, false]]);
    expect(内贸.find((o) => o.value === 甲)!.label).toContain("暂停");
    const 外贸 = 指定选项(灰, 方向可指定(数.可指定, 数.指定候选表, "外贸"), null, null, 方向可指定(数.暂停可指定, 数.暂停候选表, "外贸"));
    expect(外贸.map((o) => [o.value, !!o.disabled])).toEqual([[外, true]]);
  });

  it("兼管理的（不给候选表）不按方向筛：灰显表也是 null，暂停可指定原样", async () => {
    const 数 = await 新建分配方式数据({ id: 老板, name: "boss", email: "", role: "ADMIN", title: "" } as never);
    expect(数.指定候选表).toBeNull();
    expect(数.暂停候选表).toBeNull();
  });

  it("批量客户自动分配预看：定向里带灰显表（内贸 = 甲、外贸 = 外），校验表仍不含暂停；按方向并集挑 = 乙 + 甲", async () => {
    当(市场);
    const c = await prisma.customer.create({ data: { name: "客户01", phone: "13900000001", salesOwnerId: 市场, bizLine: "内贸", addrCountry: "中国", addrProvince: "浙江省", addrCity: "杭州市" } });
    await prisma.project.create({ data: { name: "项目01", customerId: c.id, ownerId: 市场, creatorId: 市场, bizLine: "内贸", assignMode: "暂不分配" } });
    const 看 = await 批量客户自动分配预看([c.id]);
    expect(看.ok).toBe(true);
    if (!看.ok) return;
    expect(看.定向?.候选表.内贸).toEqual([乙]);
    expect(看.定向?.暂停候选表).toEqual({ 内贸: [甲], 外贸: [外] });
    expect(new Set(看.暂停可指定)).toEqual(new Set([甲, 外]));
    const 可挑 = new Set([...按方向挑(看.定向!.候选表, "内贸"), ...按方向挑(看.定向!.暂停候选表!, "内贸")]);
    expect(可挑).toEqual(new Set([甲, 乙]));
  });
});

describe("2 系统管理员手工退回：异议人手拨暂停时放开", () => {
  const 记 = async (customerId: string, 异议人: string, status = "待手工退回", projectId: string | null = null) => prisma.entTransferObjection.create({
    data: { ownerLogId: `log${++号}`, customerId, projectId, kind: projectId ? "项目" : "客户", targetKey: projectId ?? "customer", targetName: "某对象", objectorUserId: 异议人, operatorUserId: 老板, toOwnerId: 乙, status, expiresAt: new Date(0) },
  });
  const 客 = async () => (await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1380000${String(号).padStart(4, "0")}`, salesOwnerId: 乙 } })).id;

  it("系统管理员：客户待手工退回给手拨暂停的甲 → 放行名单有甲；放灰后甲的暂停话没了，别的暂停人照灰", async () => {
    const c = await 客();
    await 记(c, 甲);
    当(老板, "ADMIN");
    const 待 = await 手工退回放行们(老板, { customerIds: [c] });
    expect(待).toEqual({ [c]: [甲] });
    const 话 = await 暂停置灰话们();
    const 后 = 手工退回放灰(话, 待, [c])!;
    expect(后).not.toHaveProperty(甲);
    expect(后).toHaveProperty(外);
  });

  it("项目同理：项目待手工退回给甲 → 放行名单按项目 id", async () => {
    const c = await 客();
    const p = await prisma.project.create({ data: { name: "项目", customerId: c, ownerId: 乙, creatorId: 乙 } });
    await 记(c, 甲, "待手工退回", p.id);
    expect(await 手工退回放行们(老板, { projectIds: [p.id] })).toEqual({ [p.id]: [甲] });
  });

  it("仍灰：操作人不是系统管理员、异议已结（已退回）、异议人回收满", async () => {
    const c = await 客();
    await 记(c, 甲);
    expect(await 手工退回放行们(市场, { customerIds: [c] })).toEqual({});
    expect(await 手工退回放行们(乙, { customerIds: [c] })).toEqual({});
    const c2 = await 客();
    await 记(c2, 甲, "已退回");
    expect(await 手工退回放行们(老板, { customerIds: [c2] })).toEqual({});
    mocks.回收满.add(甲);
    expect(await 手工退回放行们(老板, { customerIds: [c] })).toEqual({});
  });

  it("批量：勾的全部待退回给同一位甲才放开；有一位没有 / 异议人不同 = 照灰", async () => {
    const [c1, c2, c3] = [await 客(), await 客(), await 客()];
    await 记(c1, 甲); await 记(c2, 甲); await 记(c3, 外);
    const 待 = await 手工退回放行们(老板, { customerIds: [c1, c2, c3] });
    const 话 = await 暂停置灰话们();
    expect(手工退回放灰(话, 待, [c1, c2])).not.toHaveProperty(甲);
    expect(手工退回放灰(话, 待, [c1, c3])).toHaveProperty(甲);
    expect(手工退回放灰(话, 待, [c1, c3])).toHaveProperty(外);
    const c4 = await 客();
    expect(手工退回放灰(话, 待, [c1, c4])).toHaveProperty(甲);
  });
});
