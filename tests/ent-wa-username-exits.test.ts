/**
 * WhatsApp 用户名（T-0918）审查返修：站内通知、公海备注、复盘材料里不写原样；导入格里带叫法的认得出；X³ 按人名找带上；
 * 手机格填人名不指错路；字典里有人先加过同名项也能用。名字和用户名都是编的
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveContact } from "@/app/(app)/customers/[id]/actions";
import { 查号码 } from "@/app/(app)/customers/number-actions";
import { 撞号预警 } from "@/lib/enterprise/dupe-ledger";
import { 进公海挂靠通知, 关闭未审完挂靠 } from "@/lib/enterprise/attach-approval";
import { 挂靠进公海状态 } from "@/lib/owner-log-db";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 撞的写法 } from "@/lib/enterprise/notice-mask";
import { 公海文字打码, 藏全部号 } from "@/lib/enterprise/phone-mask";
import { 脱敏 } from "@/lib/project/review-card";
import { 抹联系方式 } from "@/lib/agent/prebrief";
import { 清洗 } from "@/lib/enterprise-import/clean";
import { 摊开 } from "@/lib/import/plan";
import { 字段表 } from "@/lib/import/fields";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 名字在别处 } from "@/lib/agent/find-name";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 企业字典 } from "@/lib/enterprise/dict";
import { 号码种类表 } from "@/lib/enterprise/customer-v2-db";

const K = "wa_username", T = "WhatsApp用户名";
let 乙 = "", 丙 = "", 序 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id }; };
const 客户 = async (owner = 乙) => (await prisma.customer.create({ data: { name: `演示客户${++序}`, phone: "", salesOwnerId: owner } })).id;
const 存 = (customerId: string, 号码们: { kind: string; value: string }[], name = `演示人${++序}`) =>
  saveContact({ customerId, name, position: "", phone: "", email: "", wechat: "", remark: "", isPrimary: false, 企业: { 号码们 } } as Parameters<typeof saveContact>[0]);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  丙 = (await prisma.user.create({ data: { email: "bing", name: "丙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 乙, bizRole: "sales" }, { userId: 丙, bizRole: "sales" }] });
  await setSetting("business", { projectMode: true });
  当(乙);
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("站内通知：和手机号同一规则，不写原样", () => {
  // 注入固定时钟：只冻结 Date，不碰计时器（连库的异步照常走）
  const 此刻 = new Date(1_700_000_000_000);
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: 此刻 }); });
  afterEach(() => { vi.useRealTimers(); });
  const 通知文 = async (userId: string, kind: string) => {
    await 等通知推完();
    return (await prisma.entNotice.findMany({ where: { userId, kind } })).map((n) => `${n.title}\n${n.body}`);
  };
  it("撞的写法", () => {
    expect(撞的写法(T, "@demo_lin")).toBe("WhatsApp 用户名 @d****");
    expect(撞的写法(T, "demo_lin")).toBe("WhatsApp 用户名 @d****");
  });
  it("撞号预警第一档", async () => {
    当(丙);
    expect(await 存(await 客户(丙), [{ kind: K, value: "@demo_lin" }])).toMatchObject({ ok: true });
    当(乙);
    for (let i = 0; i < 撞号预警.第一档次数; i++) {
      expect(await 查号码(T, "demo_lin")).toMatchObject({ 状态: "重复" });
      await prisma.entDupeHit.updateMany({ data: { createdAt: new Date(此刻.getTime() - (撞号预警.合并分钟 + 1) * 60_000) } });
    }
    const 们 = await 通知文(丙, "撞号预警");
    expect(们).toHaveLength(1);
    expect(们[0]).toContain("按WhatsApp 用户名 @d**** 撞上");
    expect(们[0]).not.toContain("demo_lin");
  });
  it.each(["进公海", "关闭没审完的"])("查看申请：%s", async (哪) => {
    const c = await 客户(丙);
    const 进 = 哪 === "进公海";
    await prisma.entDupeHit.create({ data: { userId: 乙, keyType: T, keyValue: "@demo_lin", customerId: c, ownerId: 丙, action: "申请挂靠", actionAt: 此刻, status: 进 ? 挂靠进公海状态 : "待处理", decidedAt: 进 ? 此刻 : null } });
    if (进) await 进公海挂靠通知([c]); else expect(await 关闭未审完挂靠()).toBe(1);
    const 们 = await 通知文(乙, "挂靠");
    expect(们).toHaveLength(1);
    expect(们[0]).toContain("撞到的客户（按WhatsApp 用户名 @d****）");
    expect(们[0]).not.toContain("demo_lin");
  });
});

describe("公海备注、复盘材料", () => {
  it.each(["WhatsApp账号：@demo.lin", "WhatsApp 号 @demo.lin", "WA：@demo.lin", "WA @demo.lin", "wa账号 ＠demo.lin", "WhatsApp：@demo.lin", "已加WhatsApp用户名：@demo.lin，等回复"])("%s 打码", (s) => {
    expect(公海文字打码(s, true)).not.toContain("demo.lin");
    expect(脱敏(s)).not.toContain("demo.lin");
  });
  it("没写 WhatsApp / WA 的 @ 不动，免得误伤 @同事", () => {
    for (const s of ["加我 @demo.lin", "请 @demo_wang 跟一下", "WhatsApp 群里 @演示同事"]) {
      expect(公海文字打码(s, true)).toBe(s);
      expect(脱敏(s)).toBe(s);
    }
  });
});

describe("公海备注、复盘材料、X³ 速览：三处认同一套写法", () => {
  const 三处 = (s: string) => [公海文字打码(s, true), 脱敏(s), 抹联系方式(s)];
  it.each([
    "WhatsApp账号是：@demo.lin", "WhatsApp 用户名是：@demo.lin", "WhatsApp（@demo.lin）", "WhatsApp 用户名（@demo.lin）", "WhatsApp ID：@demo.lin", "WhatsApp昵称 @demo.lin",
    "WhatsApp 账号：demo.lin", "WA：@demo.lin、@demo.wang", "WA 用户名：demo.lin", "WhatsApp 用户名：@demo.lin", "WhatsApp：@demo.lin", "WA：@demo.lin", "ＷＡ：＠demo.lin 已加", "WhatsApp 用户名：lin",
  ])("%s", (s) => {
    for (const 出 of 三处(s)) {
      expect(出).not.toMatch(/lin|wang/);
      expect(出).toMatch(/^(?:WhatsApp|WA|ＷＡ)/);
    }
  });
  it.each([
    "加我 @demo.lin", "请 @demo_wang 跟一下", "在 WA 上 @demo_wang", "Iowa @demo_wang", "WhatsApp 群里 @demo_wang", "WhatsApp（请 @demo_wang 跟一下）", "已发 WhatsApp（@demo_wang 跟一下）",
    "WhatsApp昵称：Demo Wang", "WhatsApp ID 待补", "WhatsApp 账号 confirmed later",
  ])("不误盖：%s", (s) => {
    const [公海, 复盘, 速览] = 三处(s);
    expect([公海, 速览]).toEqual([s, s]);
    expect(复盘.normalize("NFKC")).toBe(s.normalize("NFKC")); // 复盘材料先做全半角规整
  });
  it("第二个 @ 只认顿号、斜杠连着的，逗号后面的多半是同事", () => {
    for (const 出 of 三处("WA：@demo.lin，@demo_wang 跟一下")) {
      expect(出).not.toContain("demo.lin");
      expect(出).toMatch(/[，,]@demo_wang 跟一下/);
    }
  });
  it("邮箱照旧", () => {
    for (const s of ["wa@demo.example", "WA：wang@demo.example", "WhatsApp 账号：wang@demo.example"]) {
      expect(公海文字打码(s, true)).toBe(s);
      expect(脱敏(s)).toContain("【邮箱】");
      expect(抹联系方式(s)).toContain("[邮箱]");
    }
  });
});

describe("导入电话格：用户名和手机号同格，手机号不丢", () => {
  const 同格 = [
    "WA：@demo_lin01 / 13900000101", "WhatsApp 用户名：@demo_lin01 / 13900000101", "WhatsApp 用户名：demo_lin01，13900000101", "@demo_lin01 / 13900000101", "@demo_lin01 13900000101",
    "13900000101 / WA：@demo_lin01", "13900000101 / @demo_lin01", "13900000101（WA：@demo_lin01）", "13900000101 WhatsApp 用户名：@demo_lin01",
  ];
  const 摊 = (v: string) => 摊开({ 表头: ["姓名", "电话"], 数据: [["演示甲", v]], 映射: ["name", "phone"], 字段表: 字段表(DEFAULT_BUSINESS) } as never)[0];
  it.each(同格)("表格导入 %s", (v) => {
    const 行 = 摊(v);
    expect(行.值.phone).toBe("13900000101");
    expect(行.值.wechat).toBeUndefined();
    expect(行.值.remark ?? "").not.toContain("demo_lin01");
    expect(JSON.stringify(行.问题)).toContain("WhatsApp 用户名不能当联系方式");
    expect(行.问题.some((x) => x.严重 === "拦行")).toBe(false);
  });
  it("表格导入：另有一段真像微信号的照旧进微信；「微信：@…」、邮箱不当用户名；只有用户名和几个字的不当号码", () => {
    expect(摊("@demo_lin01 / 13900000101 / sqin175").值).toMatchObject({ phone: "13900000101", wechat: "sqin175" });
    expect(摊("微信：@demo_lin01").值.wechat).toBe("@demo_lin01");
    expect(JSON.stringify(摊("13900000101 wa@demo.example"))).not.toContain("选「WhatsApp 用户名」");
    expect(摊("WA @demo_lin01 周末才回")).toMatchObject({ 进不了: "WhatsApp 用户名不能当联系方式，请先向客户要到手机号再填", 值: { remark: "电话：周末才回" } });
  });
  it.each(同格.flatMap((v) => [[v, ""], [v, "B"]]))("企业导入 %s %s", (v, 档) => {
    const r = 清洗([{ 实体: "customer", 外部ID: "T1", 行号: 2, 出处: "演示.xlsx", 字段: { 负责人: "演示销售", 名称: "演示甲", 电话: v, ...(档 ? { 档 } : {}) } }], {
      列: { customer: { 外部: "id", 名称: "name", 负责人: "owner", 电话: "phone", ...(档 ? { 档: "archiveTier" } : {}) } }, 负责人: { 演示销售: "u-1" }, 值: { 阶段: {}, 线索状态: {}, 跟进类型: {}, 跟进状态: {} }, 默认负责人Id: "u-1",
    });
    const 值 = r.待写[0].值;
    expect(值.phone).toBe("13900000101");
    expect(值.wechat ?? null).toBeNull();
    expect(值.whatsapp ?? null).toBeNull();
    expect(String(值.remark)).toContain("WhatsApp 用户名：@demo_lin01");
    expect(JSON.stringify(r.问题)).toContain("选「WhatsApp 用户名」补上");
  });
});

describe("导入电话格连叫法一起写", () => {
  const 洗 = (电话: string, 档?: string) => 清洗([{ 实体: "customer", 外部ID: "T1", 行号: 2, 出处: "演示.xlsx", 字段: { 负责人: "演示销售", 名称: "演示甲", 电话, ...(档 ? { 档 } : {}) } }], {
    列: { customer: { 外部: "id", 名称: "name", 负责人: "owner", 电话: "phone", ...(档 ? { 档: "archiveTier" } : {}) } }, 负责人: { 演示销售: "u-1" }, 值: { 阶段: {}, 线索状态: {}, 跟进类型: {}, 跟进状态: {} }, 默认负责人Id: "u-1",
  });
  it.each(["WhatsApp 用户名：@demo_lin", "WhatsApp用户名：@demo_lin", "WhatsApp 账号：@demo_lin", "WA号 @demo_lin", "WhatsApp 用户名：demo_lin"])("企业导入 %s", (v) => {
    for (const [格, 档] of [[v], [`13900000101 / ${v}`, "B"]] as const) {
      const r = 洗(格, 档), 值 = r.待写[0].值;
      expect(值.wechat ?? null).toBeNull();
      expect(值.whatsapp ?? null).toBeNull();
      expect(String(值.remark)).toContain("WhatsApp 用户名：@demo_lin");
      expect(JSON.stringify(r.问题)).toContain("选「WhatsApp 用户名」补上");
    }
  });
  it("后面是号码、是邮箱的不当用户名", () => {
    expect(洗("WhatsApp：+447700900101").待写[0].值.whatsapp).toBe("+447700900101");
    expect(洗("wa@demo.example").待写[0].值).toMatchObject({ email: "wa@demo.example" });
  });
  it.each(["WhatsApp 用户名：@demo_lin01", "WA：@demo_lin01"])("表格导入 %s：不挪去微信", (v) => {
    const [行] = 摊开({ 表头: ["姓名", "电话", "邮箱"], 数据: [["演示甲", v, "demo@demo.example"]], 映射: ["name", "phone", "email"], 字段表: 字段表(DEFAULT_BUSINESS) } as never);
    expect(JSON.stringify(行)).toContain("WhatsApp 用户名不能当联系方式");
    expect(行.值.wechat).toBeUndefined();
    expect(行.值.phone).toBeUndefined();
  });
});

describe("X³ 按人名找", () => {
  it("只留了用户名的带出来，电话藏着、客户在公海的打码；没有的不带这一格", async () => {
    const c = await 客户();
    await 存(c, [{ kind: K, value: "@demo_lin" }], "演示林");
    await 存(c, [{ kind: "phone", value: "13900000101" }], "演示王");
    const 找 = async (名: string, 号: (p: string | null) => string | null = (p) => p) => (await 名字在别处(名, 号)).find((x) => x.表 === "联系人")!.记录[0];
    expect(await 找("演示林")).toMatchObject({ "WhatsApp 用户名": "@demo_lin" });
    expect(await 找("演示王")).not.toHaveProperty("WhatsApp 用户名");
    expect(await 找("演示林", 藏全部号)).toMatchObject({ "WhatsApp 用户名": "@d****" });
    await raw.customerPool.create({ data: { customerId: c } });
    expect(await 找("演示林")).toMatchObject({ "WhatsApp 用户名": "@d****" });
  });
});

it("手机格填「@张三」：不指去选 WhatsApp 用户名；全角字母的照样认", () => {
  const 话 = (v: string) => { const r = 验号码("手机号", v); return r.ok ? "" : r.提示; };
  expect(话("@张三")).not.toContain("WhatsApp");
  expect(话("＠ｄｅｍｏ")).toContain("选「WhatsApp 用户名」");
});

describe("字典里有人先加过同名的「WhatsApp 用户名」", () => {
  const 换成自己加的 = async (active = true) => {
    await 企业字典("contactKind");
    await prisma.entDictItem.deleteMany({ where: { id: "dict-contactKind-8" } });
    await prisma.entDictItem.create({ data: { kind: "contactKind", name: "WhatsApp 用户名", sort: 9, active } });
    await prisma.setting.update({ where: { key: "entDict.defaultAdded.contactKind" }, data: { value: "8" } });
  };
  it("当内置的用：下拉里就一项、能存、验格式、停用照旧", async () => {
    await 换成自己加的();
    expect((await 号码种类表()).filter((x) => x.名 === "WhatsApp 用户名")).toEqual([{ 名: "WhatsApp 用户名", kind: K, 验: T, active: true }]);
    const c = await 客户();
    expect(await 存(c, [{ kind: K, value: "Demo_Lin" }])).toMatchObject({ ok: true });
    expect(await raw.contactMethod.findFirst({ where: { kind: K } })).toMatchObject({ value: "@demo_lin", numberKey: "demo_lin" });
    expect(await 存(c, [{ kind: K, value: "@de..mo" }])).toMatchObject({ ok: false, error: expect.stringContaining("格式不对") });
  });
  it("自己加的那项停用着：下拉里不能新选", async () => {
    await 换成自己加的(false);
    expect((await 号码种类表()).find((x) => x.kind === K)).toMatchObject({ active: false });
  });
  it("内置那项在（改过名），另有一项叫这个名字的：不抢", async () => {
    await 企业字典("contactKind");
    await prisma.entDictItem.update({ where: { id: "dict-contactKind-8" }, data: { name: "WA 名" } });
    await prisma.entDictItem.create({ data: { kind: "contactKind", name: "WhatsApp 用户名", sort: 9 } });
    expect((await 号码种类表()).filter((x) => x.kind === K).map((x) => x.名)).toEqual(["WA 名"]);
  });
});
