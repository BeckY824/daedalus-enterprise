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
  expect(话).toContain("打码的没当号码写；这一格原来有的不动");
  const c = await prisma.customer.findFirstOrThrow({ include: { contacts: true, extra: true } });
  expect(c.extra?.wechat).toBe("wxabc12345");
  expect(c.contacts.map((x) => x.phone)).toEqual(["13900001234"]);
  expect(c.remark).toContain("新备注");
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
  await 导("customer", 客头, ["Z1", "虚构码公司", "139****0000", "wx****45", "s1", "改了备注"]);
  expect((await prisma.customer.findFirstOrThrow()).remark, "再导一遍，唯一的线索还在").toContain("139****0000");
});

it("电话格里真号和打码号写在一起：再导时新的真号不跟着丢", async () => {
  await 导("customer", 客头, ["W1", "虚构多号公司", "13900004444", "", "s1", ""]);
  await 导("customer", 客头, ["W1", "虚构多号公司", "13900005555 / 139****4444", "", "s1", ""]);
  const c = await prisma.customer.findFirstOrThrow({ include: { contacts: true, contactMethods: true } });
  const 全 = JSON.stringify(c);
  expect(全).toContain("13900004444");
  expect(全).toContain("13900005555");
});

it("微信格写了几个：都打码的不动原来的，一真一码只写真的", async () => {
  const 看 = async () => (await prisma.customer.findFirstOrThrow({ include: { extra: true } })).extra?.wechat;
  await 导("customer", 客头, ["V1", "虚构微信公司", "13900004444", "wxabc12345", "s1", ""]);
  await 导("customer", 客头, ["V1", "虚构微信公司", "13900004444", "wx****78 / wx****45", "s1", "一"]);
  expect(await 看()).toBe("wxabc12345");
  await 导("customer", 客头, ["V1", "虚构微信公司", "13900004444", "微信 wx****45", "s1", "二"]);
  expect(await 看()).toBe("wxabc12345");
  await 导("customer", 客头, ["V1", "虚构微信公司", "13900004444", "wxnew67890 / wx****45", "s1", "三"]);
  expect(await 看()).toBe("wxnew67890");
});

it("座机打码：备注里原来的真座机留着，别的备注照常更新；再给真座机照改", async () => {
  const 头 = ["客户ID", "客户名称", "电话", "座机", "负责人", "备注"];
  const 备注 = async () => (await prisma.customer.findFirstOrThrow()).remark ?? "";
  await 导("customer", 头, ["U1", "虚构座机公司", "13900004444", "0755-81234567", "s1", "旧"]);
  expect(await 备注()).toContain("座机：0755-81234567");
  await 导("customer", 头, ["U1", "虚构座机公司", "13900004444", "0755-****4567", "s1", "新"]);
  expect(await 备注()).toContain("座机：0755-81234567");
  expect(await 备注()).toContain("新");
  expect(await 备注()).not.toContain("****");
  await 导("customer", 头, ["U1", "虚构座机公司", "13900004444", "0755-87654321", "s1", "新"]);
  expect(await 备注()).toContain("座机：0755-87654321");
  expect(await 备注()).not.toContain("81234567");
});

it("联系人表只有 WhatsApp 列：打码的不清掉真手机，号码子表也在", async () => {
  const 头 = ["联系人ID", "客户ID", "客户名称", "联系人姓名", "WhatsApp", "职位"];
  await 导("customer", 客头, ["T1", "虚构外公司", "13900001111", "", "s1", ""]);
  await 导("contact", 头, ["K9", "T1", "虚构外公司", "虚构人", "13900006666", "采购"]);
  const 看 = () => prisma.contact.findFirstOrThrow({ where: { name: "虚构人" }, select: { phone: true, position: true } });
  expect((await 看()).phone).toBe("13900006666");
  const 话 = await 导("contact", 头, ["K9", "T1", "虚构外公司", "虚构人", "139****6666", "经理"]);
  expect(话).toContain("打码的没当号码写");
  expect(await 看()).toEqual({ phone: "13900006666", position: "经理" });
  expect(await prisma.contactMethod.count({ where: { contact: { name: "虚构人" } } })).toBe(1);
});

// ── 一条统一规则：这一行有打码的号，再导时原备注里的真号一个不丢（T-1509 换方案）──
const 主号 = "13900007001", 乙号 = "13900007002", 真座机 = "0755-81234567", 码座机 = "0755-****4567";
const 联系人全 = async () => JSON.stringify(await prisma.contact.findFirstOrThrow({ where: { name: "虚构人" }, include: { contactMethods: true } }));
const 联系人备注 = async () => (await prisma.contact.findFirstOrThrow({ where: { name: "虚构人" } })).remark ?? "";
const 客户备注 = async () => (await prisma.customer.findFirstOrThrow()).remark ?? "";
const 冲突数 = () => prisma.entConflict.count();
const 次数 = (s: string, x: string) => s.split(x).length - 1;

for (const [名, 列名, 真, 码] of [
  ["WhatsApp", ["手机", "WhatsApp"], [主号, 乙号], ["139****7001", "139****7002"]],
  ["座机", ["手机", "座机"], [主号, 真座机], ["139****7001", 码座机]],
  ["固定电话", ["手机", "固定电话"], [主号, 真座机], ["139****7001", 码座机]],
  ["手机一格两个号", ["手机"], [`${主号} / ${乙号}`], ["139****7001 / 139****7002"]],
] as const) {
  it(`联系人 ${名}：都打码再导，两个真号都在、打码行不留；再给真号不重复`, async () => {
    const 头 = ["联系人ID", "客户ID", "客户名称", "联系人姓名", "职位", ...列名];
    const 行 = (职: string, v: readonly string[]) => ["K1", "S1", "虚构联公司", "虚构人", 职, ...v];
    await 导("customer", 客头, ["S1", "虚构联公司", "13900001111", "", "s1", ""]);
    await 导("contact", 头, 行("采购", 真));
    const 第二 = 真.join().includes(乙号) ? 乙号 : 真座机;
    const 原 = await 联系人备注();
    expect(原).toContain(第二);
    const 话 = await 导("contact", 头, 行("经理", 码));
    expect(await 联系人全()).toContain(主号);
    expect(await 联系人备注()).toBe(原);
    expect(话).toContain("原来有的不动");
    await 导("contact", 头, 行("总监", 真));
    expect(await 联系人备注()).toBe(原);
    expect(await 联系人全()).toContain("总监");
    expect(await 冲突数()).toBe(0);
  });
}

const 座头 = ["客户ID", "客户名称", "电话", "座机", "负责人", "备注"];
const 座行 = (座: string, 备 = "") => ["R1", "虚构座机公司", 主号, 座, "s1", 备];
it("客户座机格一个新真号加一个打码号：新旧真座机都在", async () => {
  await 导("customer", 座头, 座行(真座机));
  await 导("customer", 座头, 座行(`0755-87654321 / ${码座机}`));
  expect(await 客户备注()).toContain(真座机);
  expect(await 客户备注()).toContain("0755-87654321");
});

it("客户换成另一个真座机、没有打码：照旧换成新的", async () => {
  await 导("customer", 座头, 座行(真座机));
  await 导("customer", 座头, 座行("0755-87654321"));
  expect(await 客户备注()).toBe("座机：0755-87654321");
});

it("客户自己的备注里先写了「座机：找前台转」：真座机照样留着", async () => {
  await 导("customer", 座头, 座行(真座机, "座机：找前台转"));
  await 导("customer", 座头, 座行(码座机, "座机：找前台转"));
  expect(await 客户备注()).toBe(`座机：找前台转\n座机：${真座机}`);
});

const 线头 = ["线索ID", "线索名称", "联系人", "手机", "负责人", "备注"];
it("线索手机加另一个号：都打码再导，两个真号都在", async () => {
  await 导("lead", 线头, ["L1", "虚构线索公司", "虚构人", `${主号} / ${乙号}`, "s1", "旧"]);
  const 看 = () => prisma.lead.findFirstOrThrow({ select: { phone: true, remark: true } });
  expect((await 看()).remark).toContain(乙号);
  await 导("lead", 线头, ["L1", "虚构线索公司", "虚构人", "139****7001 / 139****7002", "s1", "新"]);
  const l = await 看();
  expect(l.phone).toBe(主号);
  expect(l.remark).toContain(乙号);
  expect(l.remark).toContain("新");
  expect(l.remark).not.toContain("*");
});

for (const 实体 of ["customer", "contact", "lead"] as const) {
  it(`${实体} 第一次就打码：再导两遍线索留一份、没有冲突；给回真号后打码行消失、真号不重复`, async () => {
    if (实体 === "contact") await 导("customer", 客头, ["Q1", "虚构码公司", "13900001111", "", "s1", ""]);
    const 头 = { customer: 客头, contact: ["联系人ID", "客户ID", "客户名称", "联系人姓名", "手机", "备注"], lead: 线头 }[实体];
    const 行 = (号: string, 备: string) => ({ customer: ["Q1", "虚构码公司", 号, "", "s1", 备], contact: ["K1", "Q1", "虚构码公司", "虚构人", 号, 备], lead: ["L1", "虚构码公司", "虚构人", 号, "s1", 备] })[实体];
    const 备注 = async () => 实体 === "customer" ? 客户备注() : 实体 === "contact" ? 联系人备注() : (await prisma.lead.findFirstOrThrow()).remark ?? "";
    const 话 = await 导(实体, 头, 行("139****7001", "一"));
    expect(话).toContain("打码的没当号码写，原文在备注里");
    expect(话).not.toContain("原来有的不动");
    expect(次数(话, "打码的没当号码写"), "一格只说一句").toBe(1);
    expect(话).not.toContain("看不出是个号码");
    await 导(实体, 头, 行("139****7001", "一"));
    await 导(实体, 头, 行("139****7001", "二"));
    expect(次数(await 备注(), "139****7001")).toBe(1);
    await 导(实体, 头, 行(`${主号} / ${乙号}`, "三"));
    expect(await 备注()).not.toContain("*");
    expect(次数(await 备注(), 乙号)).toBe(1);
    await 导(实体, 头, 行("139****7001 / 139****7002", "四"));
    await 导(实体, 头, 行(`${主号} / ${乙号}`, "五"));
    expect(await 备注()).not.toContain("*");
    expect(次数(await 备注(), 乙号)).toBe(1);
    expect(await 冲突数()).toBe(0);
  });
}

it("联系人手机打码、WhatsApp 给了新真号：主号换成新的，原来的主号记在备注，连导不累加", async () => {
  const 头 = ["联系人ID", "客户ID", "客户名称", "联系人姓名", "职位", "手机", "WhatsApp"];
  const 行 = (职: string, 机: string, wa: string) => ["K1", "S1", "虚构联公司", "虚构人", 职, 机, wa];
  await 导("customer", 客头, ["S1", "虚构联公司", "13900001111", "", "s1", ""]);
  await 导("contact", 头, 行("采购", 主号, ""));
  const 话 = await 导("contact", 头, 行("经理", "139****7001", 乙号));
  expect(话).not.toContain("看不出是个号码");
  await 导("contact", 头, 行("总监", "139****7001", 乙号));
  expect((await prisma.contact.findFirstOrThrow({ where: { name: "虚构人" } })).phone).toBe(乙号);
  expect(await 联系人备注()).toBe(`另一个电话：${主号}`);
});

it("座机打码、尾号和原来的对不上：是另一个号，两行都留着；连导不累加，给回真号后只剩真的", async () => {
  const 头 = ["客户ID", "客户名称", "电话", "座机", "负责人", "备注"];
  const 行 = (座: string, 注: string) => ["R1", "虚构座机公司", "13900004444", 座, "s1", 注];
  const 备注 = async () => (await prisma.customer.findFirstOrThrow()).remark ?? "";
  await 导("customer", 头, 行("0755-81234567", "一"));
  for (const 注 of ["二", "三", "四"]) await 导("customer", 头, 行("0755-****9999", 注));
  expect(次数(await 备注(), "0755-81234567")).toBe(1);
  expect(次数(await 备注(), "0755-****9999")).toBe(1);
  await 导("customer", 头, 行("0755-81234567", "五"));
  expect(await 备注()).not.toContain("*");
  expect(次数(await 备注(), "0755-81234567")).toBe(1);
  expect(await 冲突数()).toBe(0);
});

it("座机只遮尾巴（0755-8123****）：真座机不被换掉", async () => {
  const 头 = ["客户ID", "客户名称", "电话", "座机", "负责人", "备注"];
  await 导("customer", 头, ["Q1", "虚构座机公司", "13900004444", "0755-81234567", "s1", "一"]);
  await 导("customer", 头, ["Q1", "虚构座机公司", "13900004444", "0755-8123****", "s1", "二"]);
  const 注 = (await prisma.customer.findFirstOrThrow()).remark ?? "";
  expect(注).toContain("0755-81234567");
  expect(注).not.toContain("*");
});

it("备注里加粗的字、金额不是打码号：座机照旧换成新的，旧的不留", async () => {
  const 头 = ["客户ID", "客户名称", "电话", "座机", "负责人", "备注"];
  await 导("customer", 头, ["P1", "虚构座机公司", "13900004444", "0755-81234567", "s1", "一"]);
  for (const [座, 注] of [["0755-87654321", "单号 2024 0301 **重要**"], ["0755-81112222", "合同额120000**"]]) {
    await 导("customer", 头, ["P1", "虚构座机公司", "13900004444", 座, "s1", 注]);
    const 备 = (await prisma.customer.findFirstOrThrow()).remark ?? "";
    expect(备).toContain(座);
    expect(备).toContain(注);
    expect(次数(备, "座机："), "只剩新的那一行").toBe(1);
  }
});
