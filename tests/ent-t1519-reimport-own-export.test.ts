/** T-1519：总管理导出的客户表原样导回，已有的客户一位都不多建、一格都不改。数据编造。 */
import { beforeEach, afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ u: { id: "", name: "编造总管", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => m.u, getCurrentUser: async () => m.u }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { 开始完整导出, 读取完整导出批次 } from "@/app/(app)/customers/export-action";
import { 客户导出表, 系统ID列 } from "@/app/(app)/customers/export-table";
import { 规则猜列 } from "@/lib/enterprise-import/mapping";
import { 写xlsx } from "@/lib/xlsx-write";
import { POST } from "@/app/api/enterprise-import/upload/route";
import { 补内贸线 } from "./helpers/seed-line";

let 销 = "";
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache();
  const 人 = async (k: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  m.u.id = await 人("编造总管", "director"); 销 = await 人("编造销售", "sales");
  await 补内贸线();
  const 建 = async (name: string, phone: string, 公海 = false) => {
    const c = await prisma.customer.create({ data: { name, phone, remark: "原备注", salesOwnerId: 销, bizLine: "内贸" } });
    if (phone) await prisma.contact.create({ data: { customerId: c.id, name: "编造联系人", phone, isPrimary: true } });
    if (公海) await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", userId: 销 } });
  };
  await 建("编造公海公司13900000001", "13900000001", true);
  await 建("编造有号公司", "13900000002");
  await 建("编造无号公司", "");
});
afterEach(() => vi.unstubAllEnvs());

type 报告 = { 合计: { 待写: number; 跳过: number }; 问题: { 说明: string }[]; 映射: { 列: { customer: { 表头: string; 字段: string }[] } } };
const 导回 = async (条件: { pool?: string }, 改ID = (id: string) => id, 导出后 = async () => {}): Promise<报告> => {
  const 起 = await 开始完整导出(条件 as never);
  const 批 = (await 读取完整导出批次(条件 as never, 起.截止, "客户")) as { rows: { id: string }[] };
  const t = 客户导出表(批.rows as never, await getBusiness(), 起.隐藏负责人, 起.渠道两层);
  const bytes = 写xlsx([{ 名: "客户", 表头: [...t.head, 系统ID列], 行: t.body.map((r, i) => [...r, 改ID(批.rows[i].id)]) }]);
  await 导出后();
  const f = new FormData();
  f.append("files", new File([bytes as never], "客户.xlsx"));
  return ((await (await POST(new Request("http://x/", { method: "POST", body: f }))).json()) as { 报告: 报告 }).报告;
};

it("在手的：有号、没号都认出是同一位，一条不写", async () => {
  const r = await 导回({});
  expect(r.合计).toMatchObject({ 待写: 0, 跳过: 2 });
  // 说明后面写明是哪位、谁在负责
  expect(r.问题.map((x) => x.说明).sort()).toEqual(["编造无号公司", "编造有号公司"].map((名) => `「系统 ID」对得上，就是系统里已有的这位客户，表里改过的内容不会更新进来，这一条不导（客户「${名}」，负责人编造销售）`).sort());
});
it("公海的：名字和号码打了码也认得出，不另建带星号的客户", async () => {
  const r = await 导回({ pool: "1" });
  expect(r.合计).toMatchObject({ 待写: 0, 跳过: 1 });
  expect(await prisma.customer.count()).toBe(3);
});
it("系统 ID 对不上（别的系统导出的）：照旧按号码、名字认，名字列认成客户名", async () => {
  const r = await 导回({}, (id) => `别处-${id}`);
  expect(r.映射.列.customer.find((x) => x.表头 === "客户姓名")?.字段).toBe("name");
  expect(r.合计).toMatchObject({ 待写: 0, 跳过: 2 });
});
it("导出后被删掉的（没号码也一样）：不另建一位，说可以去回收站捞回", async () => {
  const r = await 导回({}, undefined, async () => { await prisma.customer.updateMany({ where: { name: "编造无号公司" }, data: { deletedAt: new Date(0) } }); });
  expect(r.合计).toMatchObject({ 待写: 0, 跳过: 2 });
  expect(r.问题.some((x) => x.说明 === "「系统 ID」对得上，这位客户已删除（要用回去回收站捞回），这一条不导")).toBe(true);
});
it("导出后并进别的客户的：不提回收站捞回", async () => {
  const r = await 导回({}, undefined, async () => {
    const [并掉, 留下] = await Promise.all(["编造无号公司", "编造有号公司"].map((name) => prisma.customer.findFirstOrThrow({ where: { name } })));
    await prisma.customer.update({ where: { id: 并掉.id }, data: { deletedAt: new Date(0) } });
    await prisma.entCustomerMerge.create({ data: { fromId: 并掉.id, intoId: 留下.id, byUserId: m.u.id, fromName: 并掉.name, detail: "{}" } });
  });
  expect(r.合计).toMatchObject({ 待写: 0, 跳过: 2 });
  const 话 = r.问题.map((x) => x.说明);
  expect(话).toContain("「系统 ID」对得上，这位客户已并进了别的客户，这一条不导");
  expect(话.some((x) => x.includes("回收站"))).toBe(false);
});
it("公海行整行跳过：不出「原文在备注里」；真写入的（系统 ID 对不上、号和名都没撞）提醒照旧", async () => {
  const 跳 = await 导回({ pool: "1" });
  expect(跳.问题.some((x) => x.说明.includes("原文在备注里"))).toBe(false);
  const 写 = await 导回({ pool: "1" }, (id) => `别处-${id}`, async () => {
    await prisma.contact.deleteMany({ where: { customer: { name: "编造公海公司13900000001" } } });
    await prisma.customer.deleteMany({ where: { name: "编造公海公司13900000001" } });
  });
  expect(写.合计).toMatchObject({ 待写: 1, 跳过: 0 });
  expect(写.问题.some((x) => x.说明.endsWith("，原文在备注里"))).toBe(true);
});
it("别家系统的表也叫「系统ID」：客户姓名排在公司名称前面，客户名仍取公司名称", () => {
  const 列 = 规则猜列("customer", ["系统ID", "客户姓名", "公司名称", "联系电话"]);
  expect(列["公司名称"]).toBe("name");
  expect(列["客户姓名"]).not.toBe("name");
});
