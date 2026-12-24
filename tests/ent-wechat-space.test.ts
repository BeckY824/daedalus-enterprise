/**
 * 微信号中间有空格（T-1042，Even 12-24 反馈）：保存、建档、退回公海先去掉空格和不可见字符再验；
 * 去掉后仍不合格的说清是空格的事；空格两边各像一个完整号的不拼；写回干净值撞了别人的号就拦下，提示不带号码
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "乙", email: "yi@local", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 验号码, 清微信 } from "@/lib/enterprise/contact-format";
import { 验联系人号码们 } from "@/lib/enterprise/customer-v2-db";
import { 规整外贸格 } from "@/lib/customer-extra";
import { 认微信截图 } from "@/lib/card-scan/wechat";
import { 放回公海 } from "@/lib/project/db";
import { 放进公海 } from "@/app/(app)/customers/pool-actions";
import { saveContact, 联系人号码先查 } from "@/app/(app)/customers/[id]/actions";

const 验 = (v: string) => 验号码("微信", v);
const 提示 = (v: string) => { const r = 验(v); return r.ok ? "" : r.提示; };
let 序 = 0;

async function 造(wechat: string, 带子表 = true, ownerId = mocks.user.id) {
  const 客 = await raw.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: ownerId } });
  const 人 = await raw.contact.create({ data: { name: `联系人${序}`, customerId: 客.id, wechat, isPrimary: true } });
  if (带子表) await raw.contactMethod.create({ data: { customerId: 客.id, contactId: 人.id, kind: "wechat", value: wechat, numberKey: wechat.toLowerCase().replace(/\s+/g, ""), formatStatus: "ok" } });
  return { 客: 客.id, 人: 人.id };
}
const 现 = async (id: string) => {
  const c = await raw.contact.findUniqueOrThrow({ where: { id }, include: { contactMethods: true } });
  return { wechat: c.wechat, 行: c.contactMethods.map((x) => [x.value, x.numberKey]) };
};
const 改动痕 = () => raw.auditLog.findMany({ where: { summary: { contains: "的联系号码" } } });
const 存 = (x: { 客: string; 人: string }, value: string) =>
  saveContact({ id: x.人, customerId: x.客, name: "改了名", isPrimary: true, 企业: { 号码们: [{ kind: "wechat", value }] } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await raw.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  await setSetting("business", { projectMode: true });
  mocks.user = { ...mocks.user, id: u.id };
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("验微信", () => {
  it("中间的空格、全角空格、不可见字符去掉", () => {
    for (const v of ["Test_ ab12", "Test_\u3000ab12", "Test_\u200bab12", "\u2060Test_\u00a0ab12\u200e", "Test_\tab12"])
      expect(验(v)).toMatchObject({ ok: true, 值: "Test_ab12", 键: "test_ab12" });
    expect(验("138 0000 1234")).toMatchObject({ ok: true, 值: "13800001234" });
  });
  it("去掉后仍不合格：说中间有空格，不带号码；没空格的照旧", () => {
    expect(提示("ab 微 c12")).toContain("中间有空格");
    expect(提示("ab 微 c12")).not.toContain("c12");
    expect(提示("ab微c12")).not.toContain("空格");
  });
  it("手机号中间写了空格，合起来是一个手机号的当一个号认，存 11 位", () => {
    for (const v of ["13800 001234", "138 0000 1234", "+86 13800 001234"]) expect(验(v)).toMatchObject({ ok: true, 值: "13800001234" });
  });

  it("空格两边各像一个完整号：不拼，提示分两行填", () => {
    for (const v of ["testaa11 testbb22", "testaa11 13800001234", "testaa11 138 0000 1234", "testaa 34567"]) expect(提示(v)).toContain("分两行填");
  });
});

describe("号前面的标签字", () => {
  it("跟着空格、冒号的先去掉，只存号；没有分隔符的不动", () => {
    for (const 签 of ["wx ", "VX：", "weixin: ", "微信 ", "微信：", "WeChat ", "WeChat ID: ", "wechat id ", "QQ ", "微信 wx: "]) expect(验(`${签}test_ ab12`), 签).toMatchObject({ ok: true, 值: "test_ab12", 键: "test_ab12" });
    expect(验("wx 138 0000 1234")).toMatchObject({ ok: true, 值: "13800001234" });
    expect(验("QQ 123456789")).toMatchObject({ ok: false }); // 顺子占位号
    expect(验("QQ 260000123")).toMatchObject({ ok: true, 值: "260000123" });
    for (const v of ["wxabc123", "vx_abc12", "qqabc123"]) expect(验(v)).toMatchObject({ ok: true, 值: v });
  });
  it("去掉标签后不合格：不拼成号，照空格 / 格式提示；清微信照留原文", () => {
    expect(提示("wx ab12")).toContain("中间有空格");
    expect(提示("微信:ab12")).not.toBe("");
    expect(清微信("wx ab12")).toMatchObject({ 值: "wx ab12", 空格错: expect.any(String) });
    expect(清微信("微信:test_ab12")).toEqual({ 值: "test_ab12" });
    expect(提示("wx testaa11 testbb22")).toContain("分两行填");
  });
});

describe("各入口", () => {
  it("外贸格、两处导入：标签字去掉", async () => {
    expect(规整外贸格("wechat", "wx test_ ab12")).toEqual({ ok: true, v: "test_ab12" });
    expect(await 验联系人号码们([{ kind: "wechat", value: "wx 138 0000 1234" }], [])).toMatchObject({ ok: true, 行们: [{ value: "13800001234" }] });
  });
  it("微信截图：号后面的 Copy、复制不算号，企业版开关都一样", () => {
    const 认 = (行: string) => 认微信截图([{ text: "小测", x: 0, y: 0, w: 200, h: 40, score: 1 }, { text: 行, x: 0, y: 60, w: 200, h: 20, score: 1 }] as never)?.微信号;
    for (const 开 of ["1", ""]) {
      vi.stubEnv("CRM_ENTERPRISE", 开);
      for (const 行 of ["WeChat ID: test_ab12 Copy", "WeChat ID: test_ ab12 Copy", "微信号：test_ab12 复制", "WeChat ID: test_ab12"]) expect(认(行), 行).toBe("test_ab12");
    }
  });
  it("外贸档案格、名片截图", () => {
    expect(规整外贸格("wechat", "test_ ab12")).toEqual({ ok: true, v: "test_ab12" });
    const 框 = (text: string, y: number, h = 20) => ({ text, x: 0, y, w: 200, h, score: 1 });
    expect(认微信截图([框("小测", 0, 40), 框("微信号：test_ ab12", 60)] as never)?.微信号).toBe("test_ab12");
  });
  it("老号原样交回：合格的给干净值，收拾不好的照旧留着", async () => {
    const 交 = async (v: string) => { const r = await 验联系人号码们([{ kind: "wechat", value: v }], ["wechat"], [{ kind: "wechat", value: v }]); return r.ok ? r.行们[0].value : r.error; };
    expect(await 交("test_ ab12")).toBe("test_ab12");
    expect(await 交("testaa11 testbb22")).toBe("testaa11 testbb22");
  });
});

describe("保存联系人", () => {
  it("改别的格，老号写回干净值", async () => {
    for (const 子表 of [true, false]) {
      const x = await 造(`test_ ab1${子表 ? 2 : 3}`, 子表);
      expect(await 存(x, `test_ ab1${子表 ? 2 : 3}`)).toMatchObject({ ok: true });
      const 净 = `test_ab1${子表 ? 2 : 3}`;
      expect(await 现(x.人)).toEqual({ wechat: 净, 行: [[净, 净]] });
    }
  });
  it("没改过的老号去空格后撞了在用的、回收站里的：原样留着，别的格照存；失焦先查把它报成格旁提示", async () => {
    for (const 删 of [false, true]) for (const 子表 of [true, false]) {
      const 号 = `test_x${删 ? 1 : 2}${子表 ? 1 : 2}`, 老 = 号.replace("_", "_ ");
      const d = await 造(号);
      if (删) await raw.contact.update({ where: { id: d.人 }, data: { deletedAt: new Date(1_700_000_000_000) } });
      const x = await 造(老, 子表);
      expect(await 联系人号码先查([{ kind: "wechat", value: 老 }], x.人, x.客)).toEqual({ ok: true, 撞了: [], 老号撞: [老] });
      expect(await 存(x, 老)).toMatchObject({ ok: true });
      const 后 = await raw.contact.findUniqueOrThrow({ where: { id: x.人 } });
      expect([后.name, 后.wechat]).toEqual(["改了名", 老]);
    }
  });
  it("人这次改过的撞了照拦：在用的、回收站里的，回的数据里都没有号码", async () => {
    for (const 删 of [false, true]) for (const 子表 of [true, false]) {
      const 号 = `test_y${删 ? 1 : 2}${子表 ? 1 : 2}`, 老 = 号.replace("_", "_ ");
      const d = await 造(号);
      if (删) await raw.contact.update({ where: { id: d.人 }, data: { deletedAt: new Date(1_700_000_000_000) } });
      const x = await 造(老, 子表);
      for (const r of [await 存(x, 号), await saveContact({ id: x.人, customerId: x.客, name: "改了名", isPrimary: true, wechat: 号 } as never)]) {
        expect(r).toMatchObject(删 ? { ok: false, 回收站: { 值: "（去掉空格后）" } } : { ok: false, 撞了: [{ value: "（去掉空格后）" }] });
        expect(JSON.stringify(r)).not.toContain(号);
      }
      expect((await 现(x.人)).wechat).toBe(老);
    }
  });
});

describe("退回公海", () => {
  const 项目 = async (customerId: string) => (await raw.project.create({ data: { name: "项目甲", customerId, ownerId: mocks.user.id, creatorId: mocks.user.id } })).id;
  const 原因 = "线索质量不达标";

  it("客户、项目：退得了，写回干净值，留一行号码改动", async () => {
    const a = await 造("test_ ab12");
    const r = await 放进公海([a.客], 原因);
    expect(r).toMatchObject({ ok: true, updated: 1 });
    expect(await 现(a.人)).toEqual({ wechat: "test_ab12", 行: [["test_ab12", "test_ab12"]] });
    expect(await 改动痕()).toHaveLength(1);
    const b = await 造("test_ cd34", false);
    expect(await 放回公海(mocks.user, await 项目(b.客), 原因)).toMatchObject({ ok: true });
    expect((await 现(b.人)).wechat).toBe("test_cd34");
    const 痕 = await 改动痕();
    expect(痕).toHaveLength(2);
    for (const x of 痕) expect(x.summary).toContain("系统去掉了空格");
  });
  it("同一批里两位去空格后是同一个号：先的放、后的拦，和分两次退一样；只有老三格的、同一客户两位联系人的也算", async () => {
    for (const [i, 子表] of [[1, false], [2, true]] as const) {
      const 甲 = `test_ cc1${i}`, 乙 = `wx test_  cc1${i}`;
      const a = await 造(甲, 子表), b = await 造(乙, 子表);
      expect(await 放进公海([a.客, b.客], 原因)).toMatchObject({ ok: true, updated: 1 });
      expect([(await 现(a.人)).wechat, (await 现(b.人)).wechat]).toEqual([`test_cc1${i}`, 乙]);
      const 丙 = `test_ dd1${i}`, 丁 = `wx test_  dd1${i}`;
      const c = await 造(丙, 子表), d = await 造(丁, 子表);
      expect(await 放进公海([c.客], 原因)).toMatchObject({ ok: true, updated: 1 });
      expect(await 放进公海([d.客], 原因)).toMatchObject({ ok: false, error: expect.stringContaining("重复") });
      expect([(await 现(c.人)).wechat, (await 现(d.人)).wechat]).toEqual([`test_dd1${i}`, 丁]);
    }
    const e = await 造("test_ ee11", false);
    await raw.contact.create({ data: { name: "另一位", customerId: e.客, wechat: "test_  ee11" } });
    for (const r of [await 放进公海([e.客], 原因), await 放回公海(mocks.user, await 项目(e.客), 原因)]) expect(r).toMatchObject({ ok: false, error: expect.stringContaining("重复") });
  });
  it("撞了别人的号、两个号、不合格：都退不了，不写，提示不带号码", async () => {
    await 造("test_ab12");
    for (const [v, 话] of [["test_ ab12", "重复"], ["testaa11 testbb22", "分两行填"], ["ab 微 c12", "中间有空格"]]) {
      const x = await 造(v);
      const p = await 项目(x.客);
      for (const r of [await 放进公海([x.客], 原因), await 放回公海(mocks.user, p, 原因)]) {
        expect(r).toMatchObject({ ok: false, error: expect.stringContaining(话) });
        expect(JSON.stringify(r)).not.toContain(v.split(" ").at(-1));
      }
      expect((await 现(x.人)).wechat).toBe(v);
    }
    expect(await 改动痕()).toHaveLength(0);
  });
});
