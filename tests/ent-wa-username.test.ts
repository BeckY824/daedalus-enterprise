/**
 * 联系方式加一类「WhatsApp 用户名」（T-0918，用户 12-23 定）：客户主动加过来、只看得到「@xxx」的，算有效联系方式。
 * 格式、提示指对路、能退回公海、全公司唯一（和微信同字样也算撞）、并发只成一个、打码不漏、搜索、字典补项不改回人改过的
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
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { saveContact, 联系人号码先查 } from "@/app/(app)/customers/[id]/actions";
import { 放进公海 } from "@/app/(app)/customers/pool-actions";
import { 查号码 } from "@/app/(app)/customers/number-actions";
import { 客户退回前查联系方式, 退回号码种类表 } from "@/lib/enterprise/return-contact-check";
import { 规则 } from "@/lib/enterprise/rules";
import { 企业字典 } from "@/lib/enterprise/dict";
import { 验号码, 验客户电话 } from "@/lib/enterprise/contact-format";
import { 联系人号查重键 } from "@/lib/enterprise/customer-v2";
import { 录入电话, 认回打码号 } from "@/lib/phone";
import { 未归属联系人电话 } from "@/app/(app)/customers/[id]/contact-input";
import { 藏全部号, 联系方式脱敏, 公海文字打码, 公海脱敏 } from "@/lib/enterprise/phone-mask";
import { 公海打码行 } from "@/lib/pool-phone-mask";
import { 客户关键词条件, 联系人号码微信条件 } from "@/lib/search-keyword";
import { 认号码种类名, 线索号码行, 线索号码种类 } from "@/lib/agent/proposals";
import { 认出备注里的号码 } from "@/lib/enterprise/remark-numbers";
import { 脱敏 } from "@/lib/project/review-card";
import { 客户历史页 } from "@/app/(app)/customers/[id]/history-data";

import { 清洗 } from "@/lib/enterprise-import/clean";

const K = "wa_username", T = "WhatsApp用户名";
let 乙 = "", 丙 = "", 序 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id }; };
const 客户 = async (owner = 乙) => (await prisma.customer.create({ data: { name: `演示客户${++序}`, phone: "", salesOwnerId: owner } })).id;
const 存 = (customerId: string, 号码们: { kind: string; value: string }[], id?: string, 补: { position?: string } = {}) =>
  saveContact({ id, customerId, name: `演示人${id ?? ++序}`, position: 补.position ?? "", phone: "", email: "", wechat: "", remark: "", isPrimary: false, 企业: { 号码们 } } as Parameters<typeof saveContact>[0]);
const 号们 = (contactId: string) => raw.contactMethod.findMany({ where: { contactId }, select: { kind: true, value: true, numberKey: true } });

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

describe("格式", () => {
  it.each(["@Demo.Lin_01", "demo.lin_01", " ＠demo.lin_01 "])("%s 收，存成 @小写", (v) => {
    expect(验号码(T, v)).toMatchObject({ ok: true, 值: "@demo.lin_01", 键: "demo.lin_01" });
  });
  it.each(["ab", "a".repeat(36), ".demo", "demo.", "de..mo", "演示", "www.demo", "demo.com", "de mo"])("%s 不收", (v) => {
    expect(验号码(T, v)).toMatchObject({ ok: false, 状态: "格式错误" });
  });
  it.each(["13900000101", "+44 7700 900101", "@13900000101"])("纯数字 %s 不收，指去手机", (v) => {
    expect(验号码(T, v)).toMatchObject({ ok: false, 提示: expect.stringContaining("手机") });
  });
});

describe("手机格填了 @xxx：提示指对路", () => {
  it("有类型可选的说去选 WhatsApp 用户名；别的像微信的不变；没类型可选的说怎么办", () => {
    expect(验号码("手机号", "@demo_lin")).toMatchObject({ ok: false, 提示: "像 WhatsApp 用户名，请到联系方式里选「WhatsApp 用户名」" });
    expect(验号码("手机号", "demo_lin")).toMatchObject({ ok: false, 提示: "格式不对，像微信号？请到联系方式里选「微信」类型" });
    expect(验客户电话("@demo_lin")).toMatchObject({ ok: false, error: expect.stringContaining("建好客户后") });
    expect(录入电话("@demo_lin", { 必填: false })).toMatchObject({ ok: false, error: expect.stringContaining("写进备注") });
    expect(未归属联系人电话("@demo_lin", null, true)).toMatchObject({ ok: false, error: expect.stringContaining("挂到客户后") });
  });
});

describe("退回公海", () => {
  it("手机格的老值「@xxx」：退不了、提示说选哪类；改别的格照旧能存；改类型后能存、能退", async () => {
    const c = await 客户();
    const p = (await prisma.contact.create({ data: { customerId: c, name: "老值", phone: "@demo_lin", createdById: 乙, contactMethods: { create: { customerId: c, kind: "phone", value: "@demo_lin", numberKey: "@demo_lin" } } } })).id;
    const 拦 = await 放进公海([c], "线索质量不达标");
    expect(!拦.ok && 拦.error).toContain("请到联系方式里选「WhatsApp 用户名」，改好再退回公海");
    expect(await 存(c, [{ kind: "phone", value: "@demo_lin" }], p, { position: "采购" })).toMatchObject({ ok: true });
    expect(await 存(c, [{ kind: K, value: "@demo_lin" }], p)).toMatchObject({ ok: true });
    expect(await 号们(p)).toEqual([{ kind: K, value: "@demo_lin", numberKey: "demo_lin" }]);
    expect((await 客户退回前查联系方式(prisma, [c], await 退回号码种类表())).size).toBe(0); // 「号码不全」标签同一把尺
    expect((await 放进公海([c], "线索质量不达标")).ok).toBe(true);
  });
});

describe("全公司唯一", () => {
  it("带不带 @、大小写不同都算同一个；看不到对方客户的人不说是谁家的", async () => {
    await setSetting(规则.按组织看客户.key, true);
    忘掉企业版范围();
    expect(await 存(await 客户(丙), [{ kind: K, value: "x" }])).toMatchObject({ ok: false });
    当(丙);
    const 别家 = await 客户(丙);
    expect(await 存(别家, [{ kind: K, value: "@Demo.Lin" }])).toMatchObject({ ok: true });
    当(乙);
    const c = await 客户();
    for (const v of ["demo.lin", "@DEMO.LIN", " ＠demo.lin"]) {
      const r = await 以谁的身份(乙, async () => 存(c, [{ kind: K, value: v }]));
      expect(r).toMatchObject({ ok: false, 撞了: [{ customerName: null, name: null, customerId: null }] });
      expect(JSON.stringify(r)).not.toContain("演示客户");
    }
    expect(await 查号码(T, "DEMO.lin")).toMatchObject({ 状态: "重复" });
  });

  it("和微信同字样也撞，两头都拦；手机格、微信格里的老写法「@xxx」也认", async () => {
    await 存(await 客户(), [{ kind: "wechat", value: "Demo_Lin" }]);
    expect(await 存(await 客户(), [{ kind: K, value: "@demo_lin" }])).toMatchObject({ ok: false });
    await 存(await 客户(), [{ kind: K, value: "@demo_wang" }]);
    expect(await 存(await 客户(), [{ kind: "wechat", value: "demo_WANG" }])).toMatchObject({ ok: false });
    await prisma.contact.create({ data: { customerId: await 客户(), name: "老手机格", phone: "@demo.zhao" } });
    await prisma.contact.create({ data: { customerId: await 客户(), name: "老微信格", wechat: "@demo_qian" } });
    expect(await 存(await 客户(), [{ kind: K, value: "demo.zhao" }])).toMatchObject({ ok: false });
    expect(await 存(await 客户(), [{ kind: K, value: "demo_qian" }])).toMatchObject({ ok: false });
  });

  it("自己这位联系人：原样再存、改掉再改回，不误拦", async () => {
    const c = await 客户();
    const r = await 存(c, [{ kind: K, value: "@demo_lin" }]);
    const id = (r as { id: string }).id;
    expect(await 存(c, [{ kind: K, value: "Demo_Lin" }], id)).toMatchObject({ ok: true });
    expect(await 存(c, [{ kind: K, value: "@demo_lin2" }], id)).toMatchObject({ ok: true });
    expect(await 联系人号码先查([{ kind: K, value: "@demo_lin" }], id, c)).toMatchObject({ ok: true, 撞了: [] });
    expect(await 存(c, [{ kind: K, value: "@demo_lin" }], id)).toMatchObject({ ok: true });
  });

  it("公海里的说公海待捞；回收站里的拦、给捞回", async () => {
    const c = await 客户();
    const id = ((await 存(c, [{ kind: K, value: "@demo_lin" }])) as { id: string }).id;
    await raw.customerPool.create({ data: { customerId: c } });
    expect(await 查号码(T, "demo_lin")).toMatchObject({ 状态: "公海待捞" });
    await raw.customerPool.deleteMany();
    await raw.contact.update({ where: { id }, data: { deletedAt: new Date("2020-01-01T00:00:00Z") } });
    expect(await 查号码(T, "demo_lin")).toMatchObject({ 状态: "回收站里有" });
    expect(await 存(await 客户(), [{ kind: K, value: "demo_lin" }])).toMatchObject({ ok: false, 回收站: { 类型: T, 值: "@demo_lin" } });
  });

  it.each([[K, "@demo_same"], ["phone", "13900000177"]])("两人同时存同一个 %s：只成一个", async (kind, value) => {
    const [a, b] = [await 客户(), await 客户()];
    const 果 = await Promise.all([存(a, [{ kind, value }]), 存(b, [{ kind, value }])]);
    expect(果.filter((r) => r.ok)).toHaveLength(1);
    expect(果.find((r) => !r.ok)).toMatchObject({ ok: false, error: expect.stringContaining(value) });
    expect(await raw.contactMethod.count({ where: { kind } })).toBe(1);
  });
});

describe("打码：和电话、WhatsApp 同一规则", () => {
  it("藏电话的人、公海都看不到原文，打码样子交回来认得回", () => {
    for (const v of ["@demo_lin", "@demo.lin.long.name", "@abc"]) {
      for (const 码 of [藏全部号(v), 联系方式脱敏(藏全部号 as (p: string | null) => string | null, false)(K, v), 联系方式脱敏((p) => p, true)(K, v), 公海打码行(K, v)]) {
        expect(码).toBe(`${v.slice(0, 2)}****`);
        expect(认回打码号(码, v)).toBe(v);
      }
    }
    expect(联系方式脱敏((p) => p, false)(K, "@demo_lin")).toBe("@demo_lin");
  });
  it("自由文本、复盘材料里写的也打", () => {
    for (const s of ["WhatsApp 用户名：@demo.lin", "whatsapp: @demo.lin 已加"]) {
      expect(公海文字打码(s, true)).not.toContain("demo.lin");
      expect(脱敏(s)).not.toContain("demo.lin");
    }
    expect(公海文字打码("wxid_13812345678", true)).toBe("wx****");
  });
});

describe("历史变更", () => {
  it("资料修改里的用户名：电话藏的人、公海里都打码，看得到的人原样", async () => {
    const c = await 客户();
    const id = ((await 存(c, [{ kind: "phone", value: "13900000101" }])) as { id: string }).id;
    await 存(c, [{ kind: K, value: "@demo_lin" }], id);
    const 行 = await prisma.customer.findUniqueOrThrow({ where: { id: c }, include: { pool: true } });
    const 看 = async (号: Parameters<typeof 客户历史页>[4]) => JSON.stringify(await 以谁的身份(乙, async () => 客户历史页({ ...mocks.user } as never, 行 as never, "全部", [], 号)));
    expect(await 看((p) => p)).toContain("WhatsApp 用户名 @demo_lin");
    for (const 号 of [藏全部号, Object.assign(公海脱敏((p) => p, true), { 在公海: true })]) {
      const t = await 看(号 as Parameters<typeof 客户历史页>[4]);
      expect(t).not.toContain("demo_lin");
      expect(t).toContain("WhatsApp 用户名 @d****");
    }
  });
});

describe("导入", () => {
  const 洗 = (列: Record<string, string>, 字段: Record<string, string>) => 清洗([{ 实体: "customer", 外部ID: "T1", 行号: 2, 出处: "演示.xlsx", 字段: { 负责人: "演示销售", 名称: "演示甲", ...字段 } }], {
    列: { customer: { 外部: "id", 名称: "name", 负责人: "owner", ...列 } }, 负责人: { 演示销售: "u-1" }, 值: { 阶段: {}, 线索状态: {}, 跟进类型: {}, 跟进状态: {} }, 默认负责人Id: "u-1",
  });
  it.each([
    [{ 电话: "phone" }, { 电话: "@demo_lin01" }], [{ 电话: "phone" }, { 电话: "@demo" }], [{ 电话: "phone" }, { 电话: "WhatsApp：@demo_lin" }],
    [{ WA: "whatsapp" }, { WA: "@demo_lin" }], [{ 电话: "phone", 档: "archiveTier" }, { 电话: "13900000101 / @demo_lin", 档: "B" }],
  ] as [Record<string, string>, Record<string, string>][])("%j %j：不当号也不当微信，进备注、报告说怎么补", (列, 字段) => {
    const r = 洗(列, 字段), v = r.待写[0].值;
    expect(v.wechat ?? null).toBeNull();
    expect(v.whatsapp ?? null).toBeNull();
    expect(String(v.remark)).toContain("WhatsApp 用户名：@demo");
    expect(JSON.stringify(r.问题 ?? r)).toContain("选「WhatsApp 用户名」补上");
  });
});

describe("搜索", () => {
  it("带不带 @ 都搜得到；公海里只认整串", async () => {
    const c = await 客户();
    const id = ((await 存(c, [{ kind: K, value: "@demo_lin" }])) as { id: string }).id;
    const 搜 = async (w: string, 弹窗 = false) => (await prisma.customer.findMany({ where: await 客户关键词条件(w, 弹窗, 乙), select: { id: true } })).map((x) => x.id);
    const 搜人 = async (w: string, 比号: boolean) => (await raw.contact.findMany({ where: { OR: await 联系人号码微信条件(w, 比号) }, select: { id: true } })).map((x) => x.id);
    for (const w of ["@demo_lin", "DEMO_l"]) {
      expect(await 搜(w)).toEqual([c]);
      expect(await 搜(w, true)).toEqual([c]);
      expect(await 搜人(w, true)).toEqual([id]);
      expect(await 搜人(w, false)).toEqual([]); // 电话藏着的人按它搜不出来
    }
    await raw.customerPool.create({ data: { customerId: c } });
    expect(await 搜人("demo_l", true)).toEqual([]);
    expect(await 搜人("demo_lin", true)).toEqual([id]);
  });
});

describe("字典：老库补项只补一次", () => {
  const 项 = async () => (await 企业字典("contactKind")).find((x) => x.id === "dict-contactKind-8");
  const 记号 = "entDict.defaultAdded.contactKind";
  it.each(["7", "8"])("老库补到第 %s 号：读一次就有，停用、改名后不改回", async (旧) => {
    await 企业字典("contactKind");
    await prisma.entDictItem.deleteMany({ where: { id: "dict-contactKind-8" } });
    await prisma.entDictItem.updateMany({ where: { id: "dict-contactKind-6" }, data: { active: false, name: "传真机" } });
    await prisma.setting.update({ where: { key: 记号 }, data: { value: 旧 } });
    expect(await 项()).toMatchObject({ name: "WhatsApp 用户名", active: true });
    expect((await 企业字典("contactKind")).find((x) => x.id === "dict-contactKind-6")).toMatchObject({ active: false, name: "传真机" });
    await prisma.entDictItem.update({ where: { id: "dict-contactKind-8" }, data: { active: false, name: "WA 名" } });
    expect(await 项()).toMatchObject({ name: "WA 名", active: false });
    expect(await 企业字典("contactKind")).toHaveLength(7);
  });
});

describe("AI 建档", () => {
  it("类型认得、老卡 whatsapp 格写的是 @ 的按用户名、备注里的认出来", () => {
    expect(线索号码种类.at(-1)).toEqual({ kind: K, 名: "WhatsApp 用户名" });
    expect(认号码种类名("WhatsApp 用户名")).toBe(K);
    expect(认号码种类名("WhatsApp")).toBe("phone");
    expect(线索号码行({ whatsapp: "@demo_lin" })).toEqual([{ kind: K, value: "@demo_lin" }]);
    expect(认出备注里的号码("WhatsApp 用户名：@Demo_Lin")).toEqual({ 号们: [{ 类型: T, 值: "@demo_lin", 键: "demo_lin" }], 剩: "" });
    expect(联系人号查重键(K, "@Demo_Lin")).toBe("demo_lin");
  });
});
