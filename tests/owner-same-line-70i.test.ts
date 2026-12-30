/**
 * 1212A-70i 第三轮审后修（服务端）：每条都从页面调的那个服务端动作进，不直接调里层函数。
 *  1 给已有客户新建项目 / 建档向导 / 首页 AI「记到这位客户上」：指定给别人、客户会一起转的，客户的线也要和接手人同线（同事务，不过整笔不建）
 *  2 自动分配：项目「暂不分配」也先用客户标签；客户没标线又在市场手里的按这次分配的方向判；筛空走「挑不到」
 *  3 「全部交给」不被已结束的别线项目永久拦住
 *  4 「另有 N 个别线项目留在原负责人名下」只数原负责人的、没结局的
 *  5 转让 / 公海分配：看不到、没权限的客户不能从跨线提示里知道客户名
 *  6 撤回导入不判线（还原）
 *  7 「全部交给」遇到在推的别线项目：留下并说明 N 个，不整批拒
 *  8 交接确认只判此刻还归交出人的
 *  9 接手人是本人写「你还没设业务线」；标签冲突去掉「可以手动指派」
 * 10 恢复回收站进待分配：提醒能分配的人
 * 11 企业版关着时判线函数放行（和 main 一致）；12 手选方向和客户标签相反 = 拒；13 自动建的培育项目线跟客户标签走
 * 数据全是编的，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner, 转走项目预览of } from "@/app/(app)/customers/actions";
import { 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 自动分配线索 } from "@/app/(app)/leads/assign-actions";
import { 交接全部, 交接客户 } from "@/app/(app)/projects/handover/actions";
import { 恢复回收站 } from "@/app/(app)/settings/trash-actions";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import { 自动分配不参与key, 不设配额key } from "@/lib/enterprise/lead-assign";
import { 留别线话 } from "@/lib/enterprise/owner-same-line-core";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统: 人, 市场: 人, 内甲: 人, 内乙: 人, 外丙: 人, 无线: 人, 销管: 人, 离职: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null, extra: { managerId?: string; active?: boolean } = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x", ...(extra.active === false ? { active: false } : {}) } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line, ...(extra.managerId ? { managerId: extra.managerId } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
let 号 = 0;
const 客户 = async (owner: string, bizLine: string | null, 省 = "浙江省", 国 = "中国", name?: string) =>
  (await prisma.customer.create({ data: { name: name ?? `客户${++号}`, phone: `139${String(++号).padStart(8, "0")}`, salesOwnerId: owner, bizLine, addrCountry: 国, addrProvince: 省 } })).id;
const 项目 = async (customerId: string, ownerId: string, bizLine: string | null, extra: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘", ...extra } })).id;
const 线索项目 = (c: string, owner: string, bizLine: string | null, extra: Record<string, unknown> = {}) => 项目(c, owner, bizLine, { phase: "线索", node: "潜客培育", ...extra });
const 跟进 = { type: "PHONE", content: "聊了需求", occurredAt: "2000-01-03 10:00", 节点: "潜客培育", 明确回复: false } as const;
const 建输入 = (customerId: string, ownerId: string, 业务线: string) => ({
  customerId, 项目: { name: `新项目${++号}`, amount: 0, currency: "CNY", ownerId, 分配方式: 0, 业务线 }, 跟进,
});

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  号 = 0;
  系统 = await 造人("sys", "ADMIN", "director", null);
  市场 = await 造人("mkt", "SALES", "marketing_mgr", null);
  内甲 = await 造人("n1", "SALES", "sales", "内贸", { managerId: 系统.id });
  内乙 = await 造人("n2", "SALES", "sales", "内贸", { managerId: 系统.id });
  外丙 = await 造人("w1", "SALES", "sales", "外贸", { managerId: 系统.id });
  无线 = await 造人("x1", "SALES", "sales", null, { managerId: 系统.id });
  销管 = await 造人("sm", "SALES", "sales_mgr", "内贸");
  离职 = await 造人("leaver", "SALES", "sales", "内贸", { active: false, managerId: 系统.id });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  await setSetting(自动分配不参与key, { [系统.id]: "禁止" });
  await setSetting("enterprise.assign_use", { "dict-assign-0": ["marketing_mgr", "sales_mgr", "sales", "channel_ops", "project_ops"] });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("1 给已有客户新建项目 / 建档向导 / 首页 AI：指定给别人、客户会一起转的，客户的线也要同线", () => {
  it("给客户建项目：市场名下的外贸客户，项目选内贸指给内贸销售 = 整笔不建，客户仍在市场名下，说清客户是外贸线", async () => {
    const c = await 客户(市场.id, "外贸");
    const r = await 以(市场, () => 给客户建项目(建输入(c, 内甲.id, "内贸")));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("外贸线");
    expect(await prisma.project.count({ where: { customerId: c } })).toBe(0);
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(市场.id);
  });
  it("给客户建项目：客户同线（内贸）照旧建成、客户跟着转给销售（对照）", async () => {
    const c = await 客户(市场.id, "内贸");
    const r = await 以(市场, () => 给客户建项目(建输入(c, 内甲.id, "内贸")));
    expect(r.ok).toBe(true);
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(内甲.id);
  });
  it("给客户建项目：客户没标线、在市场手里，按这次项目的线（外贸）判，不按市场负责人的线推 = 能指给外贸销售", async () => {
    const c = await 客户(市场.id, null, "", "德国");
    const r = await 以(市场, () => 给客户建项目(建输入(c, 外丙.id, "外贸")));
    expect(r.ok).toBe(true);
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(外丙.id);
  });
  it("建档向导：新客户自己选了外贸，项目选内贸指给内贸销售（市场建）= 整笔回滚，客户和项目都没建", async () => {
    const 渠 = await prisma.channel.create({ data: { name: "展会", channelOwnerId: 系统.id } });
    const r = await 以(市场, () => 建档向导({
      客户: { name: "向导外贸客", phone: "13900001111", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: 内甲.id, channelId: 渠.id, referrerCustomerId: null, 企业资料: { bizLine: "外贸" } },
      联系人: { name: "王经理", position: "采购", phone: "" },
      项目: { name: "向导内贸项目", amount: 0, currency: "CNY", ownerId: 内甲.id, 分配方式: 0, 业务线: "内贸" },
      跟进,
    } as never));
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toContain("外贸线");
    expect(await prisma.customer.count({ where: { name: "向导外贸客" } })).toBe(0);
    expect(await prisma.project.count({ where: { name: "向导内贸项目" } })).toBe(0);
  });
  it("首页 AI「记到这位客户上」：同一个动作，客户是外贸线、卡上项目选内贸指给内贸销售 = 不记，项目一条没建", async () => {
    await prisma.channel.create({ data: { name: "展会", channelOwnerId: 系统.id } });
    const c = await 客户(市场.id, "外贸", "", "德国", "老外客户");
    const 卡 = { id: "p1", kind: "add_lead" as const, customerId: "", customerName: "", reason: "测试", name: "老外客户", contact: "周经理", phone: "13911112222", source: "展会", status: "待跟进", remark: "", 分配方式: 0, ownerId: 内甲.id, 业务线: "内贸", 节点: "潜客培育", 明确回复: false };
    const r = await 以(市场, () => applyProposal(卡 as never, { 记到客户: c }));
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toContain("外贸线");
    expect(await prisma.project.count({ where: { customerId: c } })).toBe(0);
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(市场.id);
  });
});

describe("2 自动分配：项目暂不分配也先用客户标签；客户没标线在市场手里按这次的方向；筛空走挑不到", () => {
  it("客户标外贸、项目「暂不分配」、地址在大陆：市场点自动分配，候选按客户线筛，分给外贸的人、客户跟着过去", async () => {
    const c = await 客户(市场.id, "外贸");
    const p = await 线索项目(c, 市场.id, "暂不分配", { awaitAssignAt: new Date(0), assignMode: "暂不分配" });
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r).toMatchObject({ ok: true, toUserId: 外丙.id });
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(外丙.id);
  });
  it("客户没标线、在市场手里，项目没标、地址在德国：按这次的方向（地区 = 外贸）判，分给外贸的人，不按市场负责人的线推", async () => {
    const c = await 客户(市场.id, null, "", "德国");
    const p = await 线索项目(c, 市场.id, null, { awaitAssignAt: new Date(0), assignMode: "暂不分配" });
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r).toMatchObject({ ok: true, toUserId: 外丙.id });
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(外丙.id);
  });
  it("客户没标线、在市场手里，地址在大陆：分给内贸的人（对照）", async () => {
    const c = await 客户(市场.id, null);
    const p = await 线索项目(c, 市场.id, null, { awaitAssignAt: new Date(0), assignMode: "暂不分配" });
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r).toMatchObject({ ok: true, toUserId: 内甲.id });
  });
  it("客户标外贸、项目暂不分配，外贸那条线没人可接：走「挑不到」——标待分配、写原因、提醒能分配的人，客户不动", async () => {
    await setSetting(自动分配不参与key, { [系统.id]: "禁止", [内乙.id]: "禁止", [外丙.id]: "禁止" });
    invalidateSettingsCache();
    const c = await 客户(市场.id, "外贸");
    const p = await 线索项目(c, 市场.id, "暂不分配");
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("待分配");
    const 后 = await prisma.project.findUnique({ where: { id: p } });
    expect(后?.ownerId).toBe(市场.id);
    expect(后?.awaitAssignAt).not.toBeNull();
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(市场.id);
    expect(await prisma.entNotice.count({ where: { kind: "待分配" } })).toBeGreaterThan(0);
  });
});

describe("3 「全部交给」不被已结束的别线项目永久拦住", () => {
  it("离职者名下有一个已结束的外贸项目（客户都是内贸）：全部交给内贸接手人成功（原来被拦）", async () => {
    const c = await 客户(离职.id, "内贸");
    await 项目(c, 离职.id, "内贸");
    await 项目(c, 离职.id, "外贸", { result: "线索流失", closedAt: new Date(0) });
    const r = await 以(系统, () => 交接全部(离职.id, 内乙.id));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.entHandover.count({ where: { fromUserId: 离职.id } })).toBe(1);
  });
});

describe("4 「另有 N 个别线项目留在原负责人名下」只数原负责人的、没结局的", () => {
  it("离职交接：没选业务线不发起，选好后别线项目一起走（已结束的、同事的不动）", async () => {
    const c = await 客户(离职.id, "内贸");
    const 内 = await 项目(c, 离职.id, "内贸");
    const 外 = await 项目(c, 离职.id, "外贸"); // 原负责人的、在推 → 一起转，要选业务线
    const 结束 = await 项目(c, 离职.id, "外贸", { result: "线索流失", closedAt: new Date(0) }); // 已结束 → 不动
    const 同事的 = await 项目(c, 内甲.id, "外贸"); // 同事的 → 不动
    // E-1747：跨线没选业务线 = 不发起
    const 拒 = await 以(系统, () => 交接客户(离职.id, c, 内乙.id));
    expect(拒.ok ? "" : 拒.error).toMatch(/还有 \d+ 处要选业务线/);
    expect(await prisma.entHandover.count()).toBe(0);
    const 认 = (种: "客户" | "项目", id: string, 原线: "内贸" | "外贸") => ({ 种, id, 原负责人: 离职.id, 原线, 新线: "内贸" as const });
    const 发 = await 以(系统, () => 交接客户(离职.id, c, 内乙.id, [认("客户", c, "内贸"), 认("项目", 内, "内贸"), 认("项目", 外, "外贸")]));
    expect(发).toMatchObject({ ok: true });
    expect((发 as { 留别线?: number }).留别线 ?? 0).toBe(0);
    const h = await prisma.entHandover.findFirstOrThrow({ where: { fromUserId: 离职.id } });
    const 确 = await 以(内乙, () => 确认交接(h.id));
    expect(确.ok).toBe(true);
    expect((确 as { 说?: string }).说 ?? "").not.toContain(留别线话(1));
    expect(await prisma.project.findUnique({ where: { id: 外 } })).toMatchObject({ ownerId: 内乙.id, bizLine: "内贸" });
    expect((await prisma.project.findUnique({ where: { id: 结束 } }))?.ownerId).toBe(离职.id);
    expect((await prisma.project.findUnique({ where: { id: 同事的 } }))?.ownerId).toBe(内甲.id);
  });
  it("转让预览（转走项目预览of）：留别线只数原负责人的、没结局的 = 1", async () => {
    const c = await 客户(内甲.id, "内贸");
    await 项目(c, 内甲.id, "外贸");
    await 项目(c, 内甲.id, "外贸", { result: "线索流失", closedAt: new Date(0) });
    await 项目(c, 外丙.id, "外贸");
    const 预览 = await 以(系统, () => 转走项目预览of([c], 内乙.id));
    expect(预览.留别线).toBe(1);
  });
});

describe("5 看不到 / 没权限的客户，不能从跨线提示里知道客户名", () => {
  it("销售转别人的客户（转让挡先拦）：提示不带客户名、也不是跨线那句", async () => {
    const c = await 客户(内乙.id, "外贸", "", "德国", "机密甲方");
    const r = await 以(内甲, () => assignSalesOwner([c], 内甲.id));
    expect(r.ok).toBe(false);
    const 话 = (r as { error: string }).error;
    expect(话).not.toContain("机密甲方");
    expect(话).not.toContain("负责人只能是同一条业务线的人");
  });
  it("销售管理（内贸）分配外贸的公海客户：先被「只能分本线」拦下，不是跨线那句", async () => {
    const c = await 客户(内乙.id, "外贸", "", "德国", "机密公海客");
    await prisma.customerPool.create({ data: { customerId: c } });
    const r = await 以(销管, () => 分配公海([c], 内甲.id));
    expect(r.ok).toBe(false);
    const 话 = (r as { error: string }).error;
    expect(话).toContain("只能分配本业务线的客户和项目"); // 先是「只能分本线」那一道（能管公海的人本来就看得到公海名单）
    expect(话).not.toContain("负责人只能是同一条业务线的人");
  });
});

describe("6 撤回导入不判线（还原）", () => {
  it("导入把内贸客户 / 项目的负责人从外贸那位（存量跨线）改给内贸销售；撤回时改回外贸那位：照常撤回，不被「跨业务线」拦", async () => {
    const c = await 客户(内甲.id, "内贸");
    const p = await 项目(c, 内甲.id, "内贸");
    const 批 = await prisma.entImportBatch.create({ data: { source: "excel", kind: "sync", status: "done", userId: 系统.id } });
    await prisma.entImportRow.create({ data: { batchId: 批.id, entity: "customer", externalId: "C1", targetId: c, kind: "update", before: JSON.stringify({ salesOwnerId: 外丙.id }), written: JSON.stringify({ salesOwnerId: 内甲.id }) } });
    await prisma.entImportRow.create({ data: { batchId: 批.id, entity: "opportunity", externalId: "O1", targetId: p, kind: "update", before: JSON.stringify({ ownerId: 外丙.id }), written: JSON.stringify({ ownerId: 内甲.id }) } });
    await 撤回一批(批.id, { id: 系统.id, name: 系统.name } as never);
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(外丙.id);
    expect((await prisma.project.findUnique({ where: { id: p } }))?.ownerId).toBe(外丙.id);
    expect(await prisma.entImportRow.count({ where: { batchId: 批.id, undo: "撤了" } })).toBe(2);
  });
});

describe("7 「全部交给」遇到在推的别线项目：先选业务线，选好一起走", () => {
  it("名下有在推的外贸项目：没选业务线不发起；选好后发起；确认后客户、两个项目和待办一起走", async () => {
    const c = await 客户(离职.id, "内贸");
    const 内 = await 项目(c, 离职.id, "内贸");
    const 外 = await 项目(c, 离职.id, "外贸");
    const 外名 = (await prisma.project.findUniqueOrThrow({ where: { id: 外 } })).name;
    const 留任务 = await prisma.task.create({ data: { title: `跟进「${外名}」报价`, customerId: c, ownerId: 离职.id } });
    const 走任务 = await prisma.task.create({ data: { title: "没挂项目的待办", customerId: c, ownerId: 离职.id } });
    const 拒 = await 以(系统, () => 交接全部(离职.id, 内乙.id));
    expect(拒.ok ? "" : 拒.error).toMatch(/还有 \d+ 处要选业务线/);
    expect(await prisma.entHandover.count()).toBe(0);
    const 认 = (种: "客户" | "项目", id: string, 原线: "内贸" | "外贸") => ({ 种, id, 原负责人: 离职.id, 原线, 新线: "内贸" as const });
    const 发 = await 以(系统, () => 交接全部(离职.id, 内乙.id, undefined, [认("客户", c, "内贸"), 认("项目", 内, "内贸"), 认("项目", 外, "外贸")]));
    expect(发).toMatchObject({ ok: true });
    expect((发 as { message: string }).message).toContain("1 位客户、2 个项目");
    const h = await prisma.entHandover.findFirstOrThrow({ where: { fromUserId: 离职.id } });
    const 确 = await 以(内乙, () => 确认交接(h.id));
    expect(确.ok).toBe(true);
    expect((确 as { 说?: string }).说 ?? "").not.toContain(留别线话(1));
    expect((await prisma.customer.findUnique({ where: { id: c } }))?.salesOwnerId).toBe(内乙.id);
    expect((await prisma.project.findUnique({ where: { id: 内 } }))?.ownerId).toBe(内乙.id);
    expect(await prisma.project.findUnique({ where: { id: 外 } })).toMatchObject({ ownerId: 内乙.id, bizLine: "内贸" });
    expect((await prisma.task.findUnique({ where: { id: 留任务.id } }))?.ownerId).toBe(内乙.id);
    expect((await prisma.task.findUnique({ where: { id: 走任务.id } }))?.ownerId).toBe(内乙.id);
  });
  it("客户本身两条线都有仍整批拒（客户那一半不变）", async () => {
    await 客户(离职.id, "内贸");
    await 客户(离职.id, "外贸");
    const r = await 以(系统, () => 交接全部(离职.id, 内乙.id));
    expect(r.ok).toBe(false);
    expect(await prisma.entHandover.count()).toBe(0);
  });
});

describe("8 交接确认只判此刻还归交出人的", () => {
  it("离职交接（客户）：发起后其中一位已换到别线同事名下，确认时只判还归离职者的那位，换人的照旧跳过", async () => {
    const a = await 客户(离职.id, "内贸");
    const b = await 客户(离职.id, "外贸");
    const h = await prisma.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: 离职.id, toUserId: 内乙.id, byUserId: 系统.id, customerIds: JSON.stringify([a, b]), counts: JSON.stringify({ 客户: 2 }) } });
    await prisma.customer.update({ where: { id: b }, data: { salesOwnerId: 外丙.id } });
    const r = await 以(内乙, () => 确认交接(h.id));
    expect(r.ok).toBe(true);
    expect((await prisma.customer.findUnique({ where: { id: a } }))?.salesOwnerId).toBe(内乙.id);
    expect((await prisma.customer.findUnique({ where: { id: b } }))?.salesOwnerId).toBe(外丙.id);
  });
  it("转让交接：同样，已换人的不判线、照旧跳过", async () => {
    const a = await 客户(内甲.id, "内贸");
    const b = await 客户(内甲.id, "外贸");
    const h = await prisma.entHandover.create({ data: { kind: "转让", fromUserId: 内甲.id, toUserId: 内乙.id, byUserId: 内甲.id, customerIds: JSON.stringify([a, b]), counts: JSON.stringify({ 客户: 2 }) } });
    await prisma.customer.update({ where: { id: b }, data: { salesOwnerId: 外丙.id } });
    const r = await 以(内乙, () => 确认交接(h.id));
    expect(r.ok).toBe(true);
    expect((await prisma.customer.findUnique({ where: { id: a } }))?.salesOwnerId).toBe(内乙.id);
    expect((await prisma.customer.findUnique({ where: { id: b } }))?.salesOwnerId).toBe(外丙.id);
  });
});

describe("9 提示文案", () => {
  it("接手人是本人、没设业务角色：确认交接拒，说还没设业务角色（有角色没设线 = 两边都做，能接）", async () => {
    await prisma.entMember.delete({ where: { userId: 无线.id } });
    const c = await 客户(离职.id, "内贸");
    const h = await prisma.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: 离职.id, toUserId: 无线.id, byUserId: 系统.id, customerIds: JSON.stringify([c]), counts: JSON.stringify({ 客户: 1 }) } });
    const r = await 以(无线, () => 确认交接(h.id));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("你现在接不了这笔离职交接（该成员还没设业务角色，不能当负责人，请找总管理设置");
  });
  it("项目和客户的业务线标签相反：自动分配回的提示不写「可以手动指派」", async () => {
    const c = await 客户(市场.id, "外贸");
    const p = await 线索项目(c, 市场.id, "内贸", { awaitAssignAt: new Date(0), assignMode: "暂不分配" });
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    expect(r.ok).toBe(false);
    const 话 = (r as { error: string }).error;
    expect(话).toContain("两边对不上");
    expect(话).not.toContain("可以手动指派");
  });
});

describe("10 恢复回收站进待分配：提醒能分配的人", () => {
  it("原负责人已停用 + 别线 + 线索阶段：恢复后进待分配，并提醒（走现有「待分配」提醒）", async () => {
    const c = await 客户(内乙.id, "内贸");
    const p = await 线索项目(c, 离职.id, "外贸");
    await prisma.project.update({ where: { id: p }, data: { deletedAt: new Date(0) } });
    expect(await prisma.entNotice.count({ where: { kind: "待分配" } })).toBe(0);
    const r = await 以(系统, () => 恢复回收站("Project", p));
    expect(r).toMatchObject({ ok: true, 说明: expect.stringContaining("待分配") });
    expect((await prisma.project.findUnique({ where: { id: p } }))?.awaitAssignAt).not.toBeNull();
    expect(await prisma.entNotice.count({ where: { kind: "待分配" } })).toBeGreaterThan(0);
  });
  it("原负责人在职的别线项目：照旧恢复、不进待分配、不发提醒（对照）", async () => {
    const c = await 客户(内乙.id, "内贸");
    const p = await 线索项目(c, 外丙.id, "外贸");
    await prisma.project.update({ where: { id: p }, data: { deletedAt: new Date(0) } });
    const r = await 以(系统, () => 恢复回收站("Project", p));
    expect(r.ok).toBe(true);
    expect((await prisma.project.findUnique({ where: { id: p } }))?.awaitAssignAt).toBeNull();
    expect(await prisma.entNotice.count({ where: { kind: "待分配" } })).toBe(0);
  });
});

describe("11 企业版关着：转让时项目照旧跟着客户走（和 main 一致，不留别线）", () => {
  it("非企业版：客户带走一位，外贸项目跟着客户转给内贸接手人（企业版开着时留在原负责人名下）", async () => {
    const c = await 客户(内甲.id, "内贸");
    const p = await 项目(c, 内甲.id, "外贸");
    vi.stubEnv("CRM_ENTERPRISE", "0");
    try {
      const { 带走一位 } = await import("@/lib/carry-over-db");
      await prisma.$transaction((tx) => 带走一位(tx, c, 内甲.id, 内乙.id, 系统.id, "assign"));
    } finally { vi.stubEnv("CRM_ENTERPRISE", "1"); }
    expect((await prisma.project.findUnique({ where: { id: p } }))?.ownerId).toBe(内乙.id);
  });
});

const 只建 = (负责人: string, 项目分配: unknown, 补: Record<string, unknown> = {}) => ({
  客户: {
    name: `新客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
    followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
    salesOwnerId: 负责人, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
    ...(项目分配 === undefined ? {} : { 项目分配 }), ...补,
  },
  联系人: { name: "王经理", position: "采购", phone: "" },
  跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: "2000-01-03 10:00" },
}) as never;

describe("12 自动分配手选方向和客户标签相反：拒并说明，什么都不写", () => {
  it("市场建内贸客户、手选方向外贸、选自动分配：返回「这位客户标的是内贸」，客户和项目都没建", async () => {
    const r = await 以(市场, () => 建档只建客户(只建(市场.id, { 分配方式: 1, 分配方向: "外贸" }, { 企业资料: { bizLine: "内贸" } })));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("这位客户标的是内贸");
    expect(await prisma.customer.count({ where: { name: { startsWith: "新客户" } } })).toBe(0);
    expect(await prisma.project.count()).toBe(0);
  });
});

describe("13 自动建的培育项目线跟客户标签走", () => {
  it("渠道运营建外贸客户、指定给外贸销售：培育项目也是外贸、负责人一起转给他（不被当别线项目留在渠运名下）", async () => {
    const 渠运 = await 造人("ops", "SALES", "channel_ops", null);
    const r = await 以(渠运, () => 建档只建客户(只建(外丙.id, { 分配方式: 0 }, { 企业资料: { bizLine: "外贸" } })));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: r.customerId } });
    expect([p.bizLine, p.ownerId]).toEqual(["外贸", 外丙.id]);
    expect((await prisma.customer.findUnique({ where: { id: r.customerId } }))?.salesOwnerId).toBe(外丙.id);
  });
});
