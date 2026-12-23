/**
 * 11-12 客户详情合并第 2 批：客户详情页交给项目区的数据（customers/[id]/project-zone.ts 读项目区）。
 * 钉的是：页签只列我能看的项目；看不到的同事在推项目只给个数；?project= 选页签，带的是看不了的就退回默认那个；
 * 项目区的数据和项目详情页同一个取数；/projects/<id> 进得了客户详情的跳过去
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/[id]/SameNumberBanner", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/[id]/CustomerDetail", () => ({ default: () => null }));

import type { ReactElement } from "react";
import { 沟通都不能记话 } from "@/lib/project/follow-needs-project-text";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 只看某人键 } from "@/lib/enterprise/org-core";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import CustomerPage from "@/app/(app)/customers/[id]/page";
import ProjectPage from "@/app/(app)/projects/[id]/page";
import type { 项目区数据 } from "@/app/(app)/customers/[id]/ProjectZone";
import { 转走回执条 } from "@/app/(app)/customers/[id]/ProjectZone";
import { renderToStaticMarkup } from "react-dom/server";
import { 项目页去向 } from "@/app/(app)/projects/[id]/load";
import { 读项目区, 客户页项目列表 } from "@/app/(app)/customers/[id]/project-zone";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 区 = async (u: 人, c: string, project?: string): Promise<项目区数据 | null> => {
  const el = (await 以(u, () => CustomerPage({ params: Promise.resolve({ id: c }), searchParams: Promise.resolve(project ? { project } : {}) } as never))) as ReactElement<{ 项目数据: 项目区数据 | null }>;
  return el.props.项目数据;
};
const 打开项目 = async (u: 人, id: string) => {
  try { await 以(u, () => ProjectPage({ params: Promise.resolve({ id }) } as never)); return "OK"; } catch (e) { return (e as Error).message; }
};

let 甲: 人, 乙: 人, 丁: 人;
let 客户: string, 我的: string, 我结束的: string, 同事的: string;
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  甲 = await 造人("jia", "sales");
  乙 = await 造人("yi", "sales");
  // E-857 / E-861：创建人只读视图只给市场成员（业务角色认），销售创建人转出后看不到；同事的 的创建人用渠道运营丁
  丁 = await 造人("ding", "channel_ops");
  客户 = (await prisma.customer.create({ data: { name: "合并客户", phone: "13900000011", salesOwnerId: 甲.id } })).id;
  const 建 = (name: string, ownerId: string, x: object = {}) => prisma.project.create({ data: { name, customerId: 客户, ownerId, creatorId: ownerId, phase: "商机", node: "需求确认", ...x } }).then((p) => p.id);
  我结束的 = await 建("早结束的项目", 甲.id, { result: "丢单" });
  同事的 = await 建("同事在推的项目", 乙.id, { creatorId: 丁.id });
  我的 = await 建("我在推的项目", 甲.id);
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("客户详情的项目区", () => {
  it("页签只列我能看的；同事在推的不进页签（客户负责人另得一行行名单，见下一条）；默认停在没结束、最近动过的那个", async () => {
    const r = (await 区(甲, 客户))!;
    expect(r.页签们.map((t) => t.id).sort()).toEqual([我的, 我结束的].sort());
    expect(JSON.stringify(r.页签们)).not.toContain("同事在推的项目");
    expect(r.锁数).toBe(1);
    expect(r.当前?.p.id).toBe(我的);
    expect(r.页签们.find((t) => t.id === 我结束的)?.节点).toBe("丢单");
  });

  it("[T-0838] 有在推项目：不带 新建沟通；都结束了：客户页带上「能」；同事还有在推的：不能", async () => {
    expect((await 区(甲, 客户))!.新建沟通).toBeUndefined();
    await prisma.project.update({ where: { id: 我的 }, data: { result: "丢单" } });
    // 说清为什么没有按钮；不带同事的项目名、负责人
    expect((await 区(甲, 客户))!.新建沟通).toEqual({ 能: false, 原因: 沟通都不能记话 });
    await prisma.project.update({ where: { id: 同事的 }, data: { result: "丢单" } });
    expect((await 区(甲, 客户))!.新建沟通).toEqual({ 能: true });
    const 空客户 = (await prisma.customer.create({ data: { name: "没项目的", phone: "13900000013", salesOwnerId: 甲.id } })).id;
    expect((await 区(甲, 空客户))!.新建沟通).toEqual({ 能: true });
    await prisma.customerPool.create({ data: { customerId: 空客户, reason: "手动" } });
    expect((await 区(甲, 空客户).catch(() => null))?.新建沟通?.能 ?? false).toBe(false);
  });

  it("[T-0838] 设了「只看某人」的人：客户页不给「新建沟通」", async () => {
    const 空客户 = (await prisma.customer.create({ data: { name: "没项目的", phone: "13900000014", salesOwnerId: 甲.id } })).id;
    const 看的人 = await 造人("kan", "sales_mgr");
    await setSetting(只看某人键, { [看的人.id]: 甲.id });
    invalidateSettingsCache();
    忘掉企业版范围();
    expect((await 区(看的人, 空客户))!.新建沟通).toEqual({ 能: false });
  });

  it("?project= 选页签；带的是看不了的（同事的、别家客户的、不存在的）退回默认那个，不报找不到", async () => {
    expect((await 区(甲, 客户, 我结束的))!.当前?.p.id).toBe(我结束的);
    expect((await 区(甲, 客户, 同事的))!.当前?.p.id).toBe(我的);
    expect((await 区(甲, 客户, "没有这个"))!.当前?.p.id).toBe(我的);
    const 别家 = (await prisma.customer.create({ data: { name: "别家", phone: "13900000012", salesOwnerId: 甲.id } })).id;
    const 别家项目 = (await prisma.project.create({ data: { name: "别家项目", customerId: 别家, ownerId: 甲.id, creatorId: 甲.id, phase: "商机", node: "需求确认" } })).id;
    expect((await 区(甲, 客户, 别家项目))!.当前?.p.id).toBe(我的);
  });

  it("我写入的补画像、项目转走后：写入人在项目区拿到只读回执（项目名 + 现负责人 + 下一步），别人和没写过的没有", async () => {
    // 乙写入补画像；项目当前在乙名下 = 乙管得了，不出回执；转给甲后乙管不了，出回执（乙连这个项目都看不到，只给项目名、现负责人名、下一步）
    await prisma.auditLog.create({ data: { action: "ai_apply", entity: "Ai", entityId: "project_profile", userId: 乙.id, userName: "yi", summary: "x", detail: JSON.stringify({ 画像: { 号: "11111111-1111-1111-1111-111111111111", 项目: 同事的, 可撤: true, 写入: [{ 键: "budgetLevel", 旧: [], 新: ["预算充足"] }] } }) } });
    const 取 = async (u: 人) => (await 以(u, async () => 读项目区(u as never, 客户, await 客户页项目列表(u as never, 客户), null))).转走回执;
    expect(await 取(乙)).toBeUndefined();
    await prisma.project.update({ where: { id: 同事的 }, data: { ownerId: 甲.id, budgetLevel: "预算充足" } });
    忘掉企业版范围();
    const 们 = await 取(乙);
    expect(们).toHaveLength(1);
    expect(们![0]).toMatchObject({ 项目名: "同事在推的项目", 状态: "项目已转给 jia，这里不能再退回" });
    expect(们![0].下一步).toContain("请找现在的负责人 jia");
    expect(JSON.stringify(们)).not.toContain("budgetLevel");
    expect(await 取(甲)).toBeUndefined();
  });

  it("受限客户详情传 不取回执：同样转走了也不出回执（不带出别的项目名和现负责人）", async () => {
    await prisma.auditLog.create({ data: { action: "ai_apply", entity: "Ai", entityId: "project_profile", userId: 乙.id, userName: "yi", summary: "x", detail: JSON.stringify({ 画像: { 号: "22222222-2222-2222-2222-222222222222", 项目: 同事的, 可撤: true, 写入: [{ 键: "budgetLevel", 旧: [], 新: ["预算充足"] }] } }) } });
    await prisma.project.update({ where: { id: 同事的 }, data: { ownerId: 甲.id, budgetLevel: "预算充足" } });
    忘掉企业版范围();
    const 取 = async (不取回执: boolean) => (await 以(乙, async () => 读项目区(乙 as never, 客户, await 客户页项目列表(乙 as never, 客户), null, { 不取回执 }))).转走回执;
    expect(await 取(false)).toHaveLength(1);
    expect(await 取(true)).toBeUndefined();
  });

  it("只读回执条：写项目名 + 状态 + 下一步，不出按钮；没有回执不渲染", () => {
    expect(renderToStaticMarkup(转走回执条({ 们: undefined }) ?? null)).toBe("");
    const h = renderToStaticMarkup(转走回执条({ 们: [{ 项目名: "项目甲", 状态: "项目已转给 某人，这里不能再退回", 下一步: "请找现在的负责人 某人" }] })!);
    expect(h).toContain("项目甲");
    expect(h).toContain("项目已转给 某人，这里不能再退回。请找现在的负责人 某人");
    expect(h).not.toContain("<button");
    const 待下一步 = "请找现在的负责人 某人，请他在项目画像里直接改；你已提异议，等裁定：到「转让与合并异议」页看进度";
    const 待 = renderToStaticMarkup(转走回执条({ 们: [{ 项目名: "项目甲", 状态: "项目已转给 某人，这里不能再退回", 下一步: 待下一步, 待裁定: true }] })!);
    expect(待).toContain("你已提异议，等裁定");
    expect(待).toContain('href="/objections"');
    expect(待).not.toContain("?o=");
    const 可 = renderToStaticMarkup(转走回执条({ 们: [{ 项目名: "项目甲", 状态: "项目已转给 某人，这里不能再退回", 下一步: "有争议走异议：到「转让与合并异议」页点「提异议」", 异议id: "ob1" }] })!);
    expect(可).toContain('href="/objections?o=ob1"');
  });

  it("没有项目：页签空、当前 null（空状态）", async () => {
    const 空 = (await prisma.customer.create({ data: { name: "空客户", phone: "13900000013", salesOwnerId: 甲.id } })).id;
    expect(await 区(甲, 空)).toEqual({ 新建沟通: { 能: true }, customerId: 空, 页签们: [], 锁数: 0, 当前: null });
  });

  it("/projects/<id>：进得了客户详情的跳到 /customers/<客户>?project=<id>；看不到的照旧 404", async () => {
    expect(await 打开项目(甲, 我的)).toBe(`REDIRECT:/customers/${客户}?project=${我的}`);
    // 同事的 是丁（渠道运营）建的（E-846 创建人只读，E-857 起只给市场成员）：丁能打开，留在项目页读只读视图，不跳客户页；销售甲不是创建人，看不到
    expect(await 打开项目(丁, 同事的)).toBe("OK");
    expect(await 打开项目(甲, 同事的)).toBe("NOT_FOUND");
    const 别人建的 = (await prisma.project.create({ data: { name: "乙自己建的", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "需求确认" } })).id;
    expect(await 打开项目(甲, 别人建的)).toBe("NOT_FOUND");
  });

  it("/projects/<id> 的轻判断（审查 #3）：跳不跳和读整份详情一个口径；站内列表能确定的直接给客户页地址，看不了的照旧 /projects/<id>", async () => {
    expect(await 以(甲, () => 项目页去向(甲 as never, 我的))).toEqual({ 种: "客户页", 到: `/customers/${客户}?project=${我的}` });
    expect(await 以(甲, () => 项目页去向(甲 as never, 我结束的))).toEqual({ 种: "客户页", 到: `/customers/${客户}?project=${我结束的}` });
    expect(await 以(丁, () => 项目页去向(丁 as never, 同事的))).toEqual({ 种: "留" }); // 丁建的（E-846，渠道运营）：留在项目页只读
    expect(await 以(甲, () => 项目页去向(甲 as never, "没有这个"))).toEqual({ 种: "无" });
    const 公海的 = (await prisma.project.create({ data: { name: "公海里的项目", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "需求确认", pooledAt: new Date() } })).id;
    const 链 = await 以(甲, () => 项目链接们(甲 as never, [我的, 同事的, 公海的]));
    expect(链.get(我的)).toBe(`/customers/${客户}?project=${我的}`);
    expect(链.get(同事的)).toBe(`/projects/${同事的}`);
    // 公海里的（跳转优化 PR-A 起也算）：和项目页一个口径——这条乙放的、甲不是上一任，项目页跳客户页，链接也直接给客户页
    expect(await 以(甲, () => 项目页去向(甲 as never, 公海的))).toEqual({ 种: "客户页", 到: `/customers/${客户}?project=${公海的}` });
    expect(链.get(公海的)).toBe(`/customers/${客户}?project=${公海的}`);
  });

  it("看得到项目、看不到客户的人（只负责项目、不负责客户）：11-12 起跳客户页（受限客户详情），列表链接也直接给客户页", async () => {
    // 组员看得到客户（限定层按项目组放行），会跳客户页；只负责项目的人客户不归他、看不到，进受限客户详情（tests/ent-project-only-customer.test.ts）
    const 丙 = await 造人("bing", "sales");
    const 丙的 = (await prisma.project.create({ data: { name: "丙负责的项目", customerId: 客户, ownerId: 丙.id, creatorId: 甲.id, phase: "商机", node: "需求确认" } })).id;
    忘掉企业版范围();
    const 到 = `/customers/${客户}?project=${丙的}`;
    expect(await 以(丙, () => 项目页去向(丙 as never, 丙的))).toEqual({ 种: "客户页", 到 });
    expect((await 以(丙, () => 项目链接们(丙 as never, [丙的]))).get(丙的)).toBe(到);
    expect(await 打开项目(丙, 丙的)).toBe(`REDIRECT:${到}`);
  });
});
