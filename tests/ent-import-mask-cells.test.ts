/** 设置里的企业版导入：表里的号码是打了码的样子，再导一遍不盖掉真号，别的格照常更新（T-1509）。数据都是编的 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {} }));
vi.mock("@/lib/auth", () => { const 人 = async () => ({ id: "dir", name: "dir", role: "SALES" }); return { requireUser: 人, getCurrentUser: 人 }; });
vi.mock("@/lib/enterprise-import/apply", async (原) => (await import("./import-preview-time")).预演放宽(await 原()));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写xlsx } from "@/lib/xlsx-write";
import { POST } from "@/app/api/enterprise-import/upload/route";
import { 正式导入一段 } from "@/app/(app)/settings/enterprise-import-actions";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  for (const [id, bizRole] of [["dir", "director"], ["s1", "sales"]]) {
    await prisma.user.create({ data: { id, name: id, email: id, password: "x", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  }
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(() => prisma.$disconnect());

async function 导(实体: string, 表头: string[], 行: string[]) {
  const fd = new FormData();
  fd.append("files", new File([写xlsx([{ 名: "表", 表头, 行: [行] }]) as never], "t.xlsx"));
  fd.append("实体.t.xlsx", 实体);
  const j = await (await POST(new Request("http://x/api/enterprise-import/upload", { method: "POST", body: fd }))).json() as { 批次Id: string; 报告: unknown };
  expect(j.批次Id, JSON.stringify(j).slice(0, 300)).toBeTruthy();
  for (let n = 0; n < 20; n++) if ((await 正式导入一段(j.批次Id, "内贸") as { 完了?: boolean }).完了 !== false) break;
  return JSON.stringify(j.报告);
}
const 客头 = ["客户ID", "客户名称", "电话", "微信", "负责人", "备注"];
const 联头 = ["联系人ID", "客户ID", "客户名称", "联系人姓名", "手机", "微信", "职位"];

it("客户表：打码的微信不盖掉真的，备注照常更新，报告说清哪格没写", async () => {
  await 导("customer", 客头, ["X1", "虚构新公司", "13900001234", "wxabc12345", "s1", "旧备注"]);
  const 话 = await 导("customer", 客头, ["X1", "虚构新公司", "139****1234", "wx****45", "s1", "新备注"]);
  expect(话).toContain("是打了码的，没写进去");
  const c = await prisma.customer.findFirstOrThrow({ include: { contacts: true, extra: true } });
  expect(c.extra?.wechat).toBe("wxabc12345");
  expect(c.contacts.map((x) => x.phone)).toEqual(["13900001234"]);
  expect(c.remark).toContain("新备注");
  expect(c.remark).not.toContain("****");
});

it("联系人表：打码的手机、微信不清掉真号，号码子表不少，职位照常更新；给了新真号照改", async () => {
  await 导("customer", 客头, ["Y1", "虚构联公司", "13900001111", "", "s1", ""]);
  await 导("contact", 联头, ["K1", "Y1", "虚构联公司", "虚构人", "13900002222", "wxghi12345", "采购"]);
  await 导("contact", 联头, ["K1", "Y1", "虚构联公司", "虚构人", "139****2222", "wx****45", "经理"]);
  const 看 = () => prisma.contact.findFirstOrThrow({ where: { name: "虚构人" }, select: { phone: true, wechat: true, position: true } });
  expect(await 看()).toEqual({ phone: "13900002222", wechat: "wxghi12345", position: "经理" });
  expect((await prisma.contactMethod.findMany({ where: { contact: { name: "虚构人" } } })).length).toBe(2);
  await 导("contact", 联头, ["K1", "Y1", "虚构联公司", "虚构人", "13900003333", "wx****45", "经理"]);
  expect(await 看()).toEqual({ phone: "13900003333", wechat: "wxghi12345", position: "经理" });
});

it("第一次导就是打码的：不存成号码；电话原样留在备注，后四位还认得出人", async () => {
  await 导("customer", 客头, ["Z1", "虚构码公司", "139****0000", "wx****45", "s1", ""]);
  const c = await prisma.customer.findFirstOrThrow({ include: { contacts: true, extra: true } });
  expect([c.phone, c.extra?.wechat ?? "", ...c.contacts.flatMap((x) => [x.phone ?? "", x.wechat ?? ""])].join()).not.toContain("*");
  expect(c.remark).toContain("139****0000");
});
