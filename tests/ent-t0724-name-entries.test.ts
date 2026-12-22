/**
 * T-0724 客户名称录入规范：所有建客户 / 改名入口（E-1516、E-1540 第 7 题、E-1513 第 3 条）。名字、号码全是编的。
 *   新建：新建弹窗、建档向导、只建客户、首页 AI 建档卡、AI 背调存客户、老式线索转客户；
 *   改名：编辑页、行内改全称 / 简称、首页 AI 改客户卡（动了才判，改名同样不许撞同名）；
 *   不判：合并、转让、领取、离职交接、老线索自动转项目。
 * 两人同时：以先提交的那位为准，后到的在事务里再查一次、被拦。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "ADMIN", title: "", avatar: null as string | null }, 老入口开: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

// 企业版的业务配置固定是项目模式，老式线索转客户平时整个挡着；这里放开那道挡，核它里面的判法
vi.mock("@/lib/enterprise/project-only", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/project-only")>();
  return { ...m, 只用项目挡老入口: async (x: "线索") => (mocks.老入口开 ? null : m.只用项目挡老入口(x)) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { saveCustomer, patchCustomer, assignSalesOwner } from "@/app/(app)/customers/actions";
import { 领取 } from "@/app/(app)/customers/pool-actions";
import { convertLead } from "@/app/(app)/leads/actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 执行合并 } from "@/lib/enterprise/customer-merge";
import { 疑似重复页 } from "@/lib/enterprise/dupe-groups";
import { 老线索转项目, 忘掉转项目 } from "@/lib/enterprise/lead-to-project";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 交接客户 } from "./helpers/offboard-auto-confirm";

let 我 = "", 同事 = "", 老板 = "", 渠道 = "";
let 号 = 0;
const 新号 = () => `1380000${String(++号).padStart(4, "0")}`;
/** 刚用掉的那个号：第一行的号向导会带进联系人电话 */
const 末号 = () => `1380000${String(号).padStart(4, "0")}`;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, name: id, role }; };
const 人 = async (email: string, role: string, bizRole: string) => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
  return id;
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  忘掉转项目();
  await setSetting("business", { projectMode: true } as never);
  老板 = await 人("boss", "ADMIN", "director");
  我 = await 人("wo", "SALES", "sales");
  同事 = await 人("ts", "SALES", "sales");
  渠道 = (await prisma.channel.create({ data: { name: "展会", channelOwnerId: 老板 } })).id;
  当(我);
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

type 果 = { ok: boolean; error?: string; 名称确认?: string; id?: string };
const 底 = (名: string, 补: Record<string, unknown> = {}) => ({
  name: 名, phone: "", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: mocks.user.id, channelId: 渠道, referrerCustomerId: null, 企业号码: { 类型: "手机号", 值: 新号() }, ...补,
  企业资料: { bizLine: "内贸", ...((补.企业资料 as object | undefined) ?? {}) },
});
const 弹窗建 = (名: string, 补: Record<string, unknown> = {}) => saveCustomer(底(名, 补) as never) as Promise<果>;
const 跟进 = { type: "PHONE", content: "电话聊了需求，约好下周看样", occurredAt: "2000-10-20 10:00", 节点: "潜客培育" };
const 向导建 = (名: string, 联系人 = "", 确认单位名?: string) => 建档向导({
  客户: { ...底(名), 确认单位名 }, 联系人: { name: 联系人, phone: 末号() },
  项目: { name: `示例项目${号}`, amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸", channelId: null }, 跟进,
} as never) as Promise<果>;
const 只建 = (名: string, 联系人 = "", 确认单位名?: string) => 建档只建客户({ 客户: { ...底(名), 确认单位名 }, 联系人: { name: 联系人, phone: 末号() }, 跟进 } as never) as Promise<果>;
const 卡建 = (名: string, 联系人 = "", 确认单位名?: string) => applyProposal({
  id: `p${++号}`, kind: "add_lead", customerId: "", customerName: "", reason: "测试", name: 名, contact: 联系人, phone: 新号(), source: "展会", status: "待跟进", remark: "",
  分配方式: 4, 业务线: "内贸", 节点: "潜客培育", 明确回复: false,
} as never, 确认单位名 ? { 确认单位名 } : undefined) as Promise<果>;
const 入口们: [string, (名: string, 联系人?: string, 确认?: string) => Promise<果>][] = [
  ["建档向导", 向导建], ["只建客户", 只建], ["首页 AI 建档卡", 卡建],
];

/** 库里本来就有的客户（老名字可以是任何样子） */
const 老客户 = (名: string, 补: Record<string, unknown> = {}) =>
  prisma.customer.create({ data: { name: 名, phone: "", salesOwnerId: 我, bizLine: "内贸", channelId: 渠道, ...补 } });
const 库 = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id } });
const 快照 = (c: Awaited<ReturnType<typeof 库>>) => ({
  name: c.name, phone: c.phone, school: c.school, grade: c.grade, major: c.major, followStatus: c.followStatus, decisionStatus: c.decisionStatus, expectedSignAt: null,
  remark: c.remark, salesOwnerId: c.salesOwnerId, channelId: c.channelId, referrerCustomerId: null, channelOwnerId: c.channelOwnerId, shortName: c.shortName,
});
/** 编辑页保存：打开时 = c，改 = 动了哪几格 */
const 编辑 = (c: Awaited<ReturnType<typeof 库>>, 改: Record<string, unknown>, 确认单位名?: string) => {
  const { shortName, ...别 } = 改;
  return saveCustomer({ ...快照(c), id: c.id, updatedAt: c.updatedAt.toISOString(), base: 快照(c), ...别, 企业资料: { shortName: "shortName" in 改 ? shortName : c.shortName }, 确认单位名 } as never) as Promise<果>;
};

describe("新建：三档", () => {
  it.each(["巩测总", "巩厂长", "欧阳测女士", "Mr Testman"])("新建弹窗「%s」：拦，带确认也不行，不建", async (名) => {
    const r = await 弹窗建(名, { 确认单位名: 名 });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("是对个人的称呼") });
    expect(r.名称确认).toBeUndefined();
    expect(await prisma.customer.count()).toBe(0);
  });
  it.each(["赵测试个体户", "测试市某某局", "金海湾影城", "Testman Cinemas LLC", "Zorvex", "测", "测试市 星光招牌"])("「%s」：直接能存、不提醒", async (名) => {
    expect(await 弹窗建(名)).toMatchObject({ ok: true });
  });
  it.each(["测试市某某办公室佘测总", "Zorv Testman", "赵测试｜测试国", "巩行", "佘园"])("「%s」：提醒，确认后能存", async (名) => {
    expect(await 弹窗建(名)).toMatchObject({ ok: false, 名称确认: 名 });
    expect(await 弹窗建(名, { 确认单位名: 名 })).toMatchObject({ ok: true });
  });
  it("「金海湾」：确认后能存、日志记一笔；系统建的主要联系人不叫这个名字；改名要重新确认", async () => {
    expect(await 弹窗建("金海岸", { 确认单位名: "金海湾" })).toMatchObject({ ok: false, 名称确认: "金海岸" });
    const r = await 弹窗建("金海湾", { 确认单位名: "金海湾" });
    expect(r).toMatchObject({ ok: true });
    expect((await prisma.contact.findMany({ where: { customerId: r.id } })).map((c) => c.name)).toEqual([""]);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { entity: "Customer", action: "create" } })).summary).toContain("已确认是单位名称：「金海湾」");
  });
  it.each(入口们)("%s：称呼拦、像人名提醒确认能存、单位名直接存", async (_, 建) => {
    expect(await 建("巩测总")).toMatchObject({ ok: false, error: expect.stringContaining("是对个人的称呼") });
    expect(await 建("金海湾")).toMatchObject({ ok: false, 名称确认: "金海湾" });
    expect(await prisma.customer.count()).toBe(0);
    expect(await 建("金海湾", "", "金海湾")).toMatchObject({ ok: true });
    expect(await 建("星光测试厂")).toMatchObject({ ok: true });
    expect((await prisma.customer.findMany({ orderBy: { createdAt: "asc" } })).map((c) => c.name)).toEqual(["金海湾", "星光测试厂"]);
    // 系统没有从客户名拆出一位同名联系人
    expect(await prisma.contact.count({ where: { name: "金海湾" } })).toBe(0);
  });
  it.each(入口们)("%s：客户名和联系人姓名一样 = 拦（确认也不行），联系人留空变提醒", async (_, 建) => {
    expect(await 建("赵测试", "赵测试", "赵测试")).toMatchObject({ ok: false, error: expect.stringMatching(/^客户名称和联系人姓名一样.*把联系人姓名改成真人姓名或留空/) });
    expect(await 建("赵测试", "")).toMatchObject({ ok: false, 名称确认: "赵测试" });
    expect(await prisma.customer.count()).toBe(0);
  });
  it("简称（备注名）同一把尺，提示带「客户简称」", async () => {
    expect(await 弹窗建("星光测试厂", { 企业资料: { shortName: "巩测总" } })).toMatchObject({ ok: false, error: expect.stringMatching(/^客户简称：「巩测总」/) });
    expect(await 弹窗建("星光测试厂", { 企业资料: { shortName: "金海湾" }, 确认单位名: "金海湾" })).toMatchObject({ ok: true });
  });
  it("落在拦的不查重：同号已有客户，不写撞号台账、不写协同", async () => {
    const 撞号 = 新号();
    await 老客户("示例老厂", { salesOwnerId: 同事, contacts: { create: { name: "", phone: 撞号, isPrimary: true } } });
    const 企业号码 = { 类型: "手机号", 值: 撞号 };
    await 弹窗建("巩测总", { 企业号码 });
    await 建档只建客户({ 客户: 底("巩测总", { 企业号码 }), 联系人: { name: "", phone: "" }, 跟进 } as never);
    await 建档向导({ 客户: 底("巩测总", { 企业号码 }), 联系人: { name: "", phone: "" }, 项目: { name: "x", amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" }, 跟进 } as never);
    expect(await prisma.entDupeHit.count()).toBe(0);
    expect(await prisma.followUp.count()).toBe(0);
  });
  it("AI 背调存客户：同样判", async () => {
    // 背调开关、报告状态另有用例；它走的是 saveCustomer，这里只核没有绕开的参数
    const src = (await import("node:fs")).readFileSync("src/lib/research/actions.ts", "utf8");
    expect(src).toMatch(/saveCustomer\(\{[\s\S]*?确认单位名: input\.确认单位名/);
    expect(src).toContain("名称确认: 建.名称确认");
  });
  it("非企业版不判", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 弹窗建("巩测总", { phone: 新号(), 企业号码: undefined, 企业资料: undefined })).toMatchObject({ ok: true });
  });
});

describe("老式线索转客户（平时挡着，放开那道挡核）", () => {
  beforeEach(() => { mocks.老入口开 = true; });
  afterEach(() => { mocks.老入口开 = false; });
  const 线索 = (name: string, contact: string | null = null) => prisma.lead.create({ data: { name, contact, phone: 新号(), ownerId: 我, status: "待跟进" } });
  it("线索名是称呼：拦、线索不动；像人名：确认后能转、联系人不拆同名；客户名用线索名、不用联系人姓名", async () => {
    const a = await 线索("巩测总");
    expect(await convertLead(a.id)).toMatchObject({ ok: false, error: expect.stringContaining("是对个人的称呼") });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("待跟进");
    const b = await 线索("金海湾");
    expect(await convertLead(b.id)).toMatchObject({ ok: false, 名称确认: "金海湾" });
    const r = await convertLead(b.id, 跟进 as never, "金海湾");
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect((await prisma.contact.findMany({ where: { customerId: r.customerId } })).map((c) => c.name)).toEqual([""]);
    const c = await 线索("星光测试厂", "赵测试");
    const r2 = await convertLead(c.id, 跟进 as never);
    expect(r2).toMatchObject({ ok: true });
    if (r2.ok) expect((await 库(r2.customerId)).name).toBe("星光测试厂");
  });
});

describe("「名称待补」", () => {
  it("第二家能建，疑似重复清单不列；真同名照旧拦、照旧列", async () => {
    expect(await 弹窗建("名称待补")).toMatchObject({ ok: true });
    expect(await 弹窗建("名称待补")).toMatchObject({ ok: true });
    expect(await 向导建("名称待补")).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { name: "名称待补" } })).toBe(3);
    expect(JSON.stringify(await 疑似重复页(prisma, { id: 老板, role: "ADMIN" }, await 权限组织()))).not.toContain("名称待补");
    await 老客户("星光测试厂"); await 老客户("星光测试厂");
    expect(await 弹窗建("星光测试厂")).toMatchObject({ ok: false });
    expect(JSON.stringify(await 疑似重复页(prisma, { id: 老板, role: "ADMIN" }, await 权限组织()))).toContain("星光测试厂");
  });
});

describe("改名：动了才判", () => {
  it.each(["巩测总", "巩测总 "])("老名「%s」：编辑页只改备注、行内改别的格、AI 卡改备注都能存", async (名) => {
    const c = await 老客户(名);
    expect(await 编辑(c, { remark: "改了备注" })).toMatchObject({ ok: true });
    expect(await patchCustomer(c.id, "remark", "再改")).toMatchObject({ ok: true });
    expect(await patchCustomer(c.id, "name", "巩测总")).toMatchObject({ ok: true });
    const r = await applyProposal({ id: `u${++号}`, kind: "update_customer", customerId: c.id, customerName: 名, reason: "测试", changes: [{ field: "remark", label: "备注", value: "卡改的", from: "再改" }] } as never);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect((await 库(c.id)).remark).toBe("卡改的");
  });
  it("我打开编辑页后别人改了名，我只改备注：不拦，名字保持别人改的", async () => {
    const c = await 老客户("巩测总");
    await prisma.customer.update({ where: { id: c.id }, data: { name: "星光测试厂" } });
    expect(await 编辑(c, { remark: "只改备注" })).toMatchObject({ ok: true });
    expect(await 库(c.id)).toMatchObject({ name: "星光测试厂", remark: "只改备注" });
  });
  it("伪造 base（写成和提交值一样）绕不过：名字还是库里现值", async () => {
    const c = await 老客户("星光测试厂");
    await saveCustomer({ ...快照(c), id: c.id, updatedAt: c.updatedAt.toISOString(), name: "巩测总", base: { ...快照(c), name: "巩测总", shortName: "佘测总" }, 企业资料: { shortName: "佘测总" } } as never);
    expect(await 库(c.id)).toMatchObject({ name: "星光测试厂", shortName: null });
  });
  it("编辑页、行内、AI 卡改成称呼：拦；改成单位名：能存；像人名：确认后能存、日志记一笔", async () => {
    const c = await 老客户("巩测总");
    expect(await 编辑(c, { name: "佘测总" })).toMatchObject({ ok: false, error: expect.stringContaining("是对个人的称呼") });
    expect(await patchCustomer(c.id, "name", "佘测总", "佘测总")).toMatchObject({ ok: false, error: expect.stringContaining("是对个人的称呼") });
    const 卡 = (value: string) => ({ id: `u${++号}`, kind: "update_customer", customerId: c.id, customerName: "x", reason: "测试", changes: [{ field: "name", label: "名称", value }] }) as never;
    expect(await applyProposal(卡("佘测总"))).toMatchObject({ ok: false, error: expect.stringContaining("是对个人的称呼") });
    expect(await applyProposal(卡("金海湾"))).toMatchObject({ ok: false, 名称确认: "金海湾" });
    expect((await 库(c.id)).name).toBe("巩测总");
    expect(await applyProposal(卡("金海湾"), { 确认单位名: "金海湾" })).toMatchObject({ ok: true });
    expect(await patchCustomer(c.id, "name", "金海岸")).toMatchObject({ ok: false, 名称确认: "金海岸" });
    expect(await patchCustomer(c.id, "name", "金海岸", "金海岸")).toMatchObject({ ok: true });
    expect((await prisma.auditLog.findMany({ where: { entityId: c.id } })).filter((l) => l.summary.includes("已确认是单位名称"))).toHaveLength(2);
    expect(await 编辑(await 库(c.id), { name: "测试市某某公司" })).toMatchObject({ ok: true });
    expect((await 库(c.id)).name).toBe("测试市某某公司");
  });
  it("改成和自己联系人一样的名字：拦；删掉的联系人不算", async () => {
    const c = await 老客户("星光测试厂", { contacts: { create: [{ name: "Zorvex", isPrimary: true }, { name: "Zorvab", deletedAt: new Date(0) }] } });
    expect(await patchCustomer(c.id, "name", "Zorvex", "Zorvex")).toMatchObject({ ok: false, error: expect.stringContaining("客户名称和联系人姓名一样") });
    expect(await patchCustomer(c.id, "name", "Zorvab")).toMatchObject({ ok: true });
  });
  it("简称：填称呼拦；老简称是称呼、只改别的格不拦；简称不查同名", async () => {
    const c = await 老客户("星光测试厂", { shortName: "巩测总" });
    expect(await 编辑(c, { remark: "改" })).toMatchObject({ ok: true });
    expect(await patchCustomer(c.id, "shortName", "佘测总")).toMatchObject({ ok: false, error: expect.stringContaining("客户简称：") });
    expect(await 编辑(await 库(c.id), { shortName: "佘测总" })).toMatchObject({ ok: false, error: expect.stringContaining("客户简称：") });
    await 老客户("示例乙厂", { shortName: "星光" });
    expect(await patchCustomer(c.id, "shortName", "星光")).toMatchObject({ ok: true });
  });
});

describe("改名查同名", () => {
  it("改成别人已有的名字（同事名下、公海都算）：编辑页、行内都拦，用改名那句、不露对方", async () => {
    await 老客户("星光测试厂", { salesOwnerId: 同事 });
    const 公 = await 老客户("月光测试厂", { salesOwnerId: 同事 });
    await prisma.customerPool.create({ data: { customerId: 公.id, reason: "手动" } });
    const c = await 老客户("示例甲厂");
    for (const 名 of ["星光测试厂", "星光 测试厂", "月光测试厂"]) {
      for (const r of [await 编辑(c, { name: 名 }), await patchCustomer(c.id, "name", 名)]) {
        expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/^已有同名客户，不能改成这个名字/) });
      }
    }
    expect((await 库(c.id)).name).toBe("示例甲厂");
    expect(await prisma.entDupeHit.count()).toBe(0);
  });
  it("只动自己名字的大小写 / 空格能存（哪怕老库里本来就有同名）；公司名和别家相同、只改客户名能存；改成「名称待补」能存", async () => {
    const c = await 老客户("Zorvex Factory", { school: "示例集团" });
    await 老客户("Zorvex Factory", { salesOwnerId: 同事, school: "示例集团" });
    expect(await patchCustomer(c.id, "name", "ZORVEX factory")).toMatchObject({ ok: true });
    expect(await 编辑(await 库(c.id), { name: "示例丙厂" })).toMatchObject({ ok: true });
    await 老客户("名称待补");
    expect(await patchCustomer(c.id, "name", "名称待补")).toMatchObject({ ok: true });
  });
  it("两人同时改成 / 建成同一个名字：先提交的那位成，另一位被拦，库里只有一家", async () => {
    const a = await 老客户("示例甲厂"), b = await 老客户("示例乙厂");
    const 改 = await Promise.all([patchCustomer(a.id, "name", "星光测试厂"), 编辑(b, { name: "星光测试厂" })]);
    expect(改.filter((r) => r.ok)).toHaveLength(1);
    const c = await 老客户("示例丙厂");
    const 混 = await Promise.all([patchCustomer(c.id, "name", "月光测试厂"), 弹窗建("月光测试厂")]);
    expect(混.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.customer.count({ where: { name: "星光测试厂" } })).toBe(1);
    expect(await prisma.customer.count({ where: { name: "月光测试厂" } })).toBe(1);
  });
});

describe("不判的入口：老名是称呼的照样走得通", () => {
  it("合并、转让、公海领取、离职交接", async () => {
    const 留 = await 老客户("巩测总"), 并 = await 老客户("佘测总");
    expect(await 执行合并(prisma, 留.id, 并.id, { id: 老板, name: "老板", role: "ADMIN" } as never)).toMatchObject({ ok: true });
    expect((await 库(留.id)).name).toBe("巩测总");
    当(老板, "ADMIN");
    const 转 = await assignSalesOwner([留.id], 同事, null, undefined, { 说明: "示例说明" });
    expect(转, JSON.stringify(转)).toMatchObject({ ok: true });
    const 公 = await 老客户("欧阳测女士", { salesOwnerId: 同事 });
    await prisma.customerPool.create({ data: { customerId: 公.id, reason: "手动" } });
    当(我);
    expect(await 领取([公.id])).toMatchObject({ ok: true });
    expect((await 库(公.id)).name).toBe("欧阳测女士");
    当(老板, "ADMIN");
    const 离 = await 人("li", "SALES", "sales");
    const 离客 = await 老客户("巩厂长", { salesOwnerId: 离 });
    await deactivateUser(离, "");
    const 交 = await 交接客户(离, 离客.id, 我);
    expect(交, JSON.stringify(交)).toMatchObject({ ok: true });
    expect(await 库(离客.id)).toMatchObject({ name: "巩厂长", salesOwnerId: 我 });
  });
  it("老线索自动转项目：线索名是称呼照建、不抛错", async () => {
    await prisma.lead.create({ data: { name: "巩测总", phone: 新号(), ownerId: 我, status: "待跟进" } });
    expect(await 老线索转项目()).toMatchObject({ 项目: 1, 新客户: 1 });
    expect((await prisma.customer.findMany()).map((c) => c.name)).toEqual(["巩测总"]);
  });
});
