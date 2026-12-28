/** 合并客户：两家资料里不同的 WhatsApp / 微信 / 邮箱 / 国际站买家 ID 两个都留（T-1469；lib/enterprise/merge-keep-numbers.ts） */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 登录.user }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 合并预览, 执行合并, 撤回合并, 合成联系人, type 同一个人 } from "@/lib/enterprise/customer-merge";
import { 一行号全公司查 } from "@/lib/enterprise/contact-dedupe";
import { 设默认号, 补的那行 } from "@/lib/enterprise/default-number";
import { 联系人号码们 } from "@/lib/enterprise/customer-v2-db";
import { 算行 } from "@/lib/enterprise/merge-keep-numbers";
import { saveContact } from "@/app/(app)/customers/[id]/actions";

/** 合并、撤回都用这一个固定时刻 */
/** 每用一次走 1 分钟：先后有别 */
let 钟 = 2_000_000_000_000;
const 走钟 = () => new Date((钟 += 60_000));
type 人 = { id: string; name: string; role: string };
let 乙: 人;
let 序 = 0;

type 格值 = { whatsapp?: string; wechat?: string; email?: string; alibabaId?: string };
const 甲号: 格值 = { whatsapp: "+8613900000001", wechat: "wx_test_a", email: "a@example.com", alibabaId: "ali_test_a" };
const 乙号: 格值 = { whatsapp: "+8613900000002", wechat: "wx_test_b", email: "b@example.com", alibabaId: "ali_test_b" };

async function 客户(extra: 格值, 有联系人 = true) {
  序++;
  const c = await raw.customer.create({
    data: {
      name: `编造公司${序}`, phone: "", salesOwnerId: 乙.id, extra: { create: extra },
      ...(有联系人 ? { contacts: { create: { name: `联系人${序}`, phone: `1390000${String(1000 + 序)}`, isPrimary: true } } } : {}),
    },
    include: { contacts: true },
  });
  return { id: c.id, 人: c.contacts[0]?.id ?? "", 名: c.contacts[0]?.name ?? "" };
}
async function 并(a: string, b: string, 同一个人?: 同一个人[]) {
  const r = await 执行合并(prisma, a, b, 乙, { 现在: 走钟(), 同一个人 });
  if (!r.ok) throw new Error(r.error);
  return r.mergeId;
}
const 撤 = async (id: string) => {
  const r = await 撤回合并(prisma, id, 乙, 走钟());
  if (!r.ok) throw new Error(r.error);
  return r.没还原;
};
const 档 = async (id: string) => {
  const x = await raw.customerExtra.findUnique({ where: { customerId: id } });
  return { whatsapp: x?.whatsapp ?? null, wechat: x?.wechat ?? null, email: x?.email ?? null, alibabaId: x?.alibabaId ?? null };
};
const 行们 = () => raw.contactMethod.findMany({ orderBy: { kind: "asc" } });
const 改过话 = (名: string, 种: string) => `「${名}」的${种}之后改过或删掉了，保留现在的样子，请看一眼`;
const 空 = { whatsapp: null, wechat: null, email: null, alibabaId: null };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await raw.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
  乙 = { id: u.id, name: u.name, role: "SALES" };
  登录.user.id = u.id;
  await raw.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("两个都留", () => {
  it("四格各一种不同：记到被并那家主联系人名下，按号查重认得出留下那家，撤回删掉并写回", async () => {
    const a = await 客户(甲号);
    const b = await 客户(乙号);
    const p = await 合并预览(prisma, a.id, b.id, 乙);
    expect(p.号格留下有值).toEqual([]);
    expect(p.号两个都留).toEqual(["WhatsApp", "微信", "邮箱", "阿里国际站买家 ID"].map((格) => ({ 格, 记到: b.名, 记到id: b.人, 方: "并掉" })));
    const m = await 并(a.id, b.id);
    const 行 = await 行们();
    expect(行.map((x) => [x.kind, x.contactId, x.customerId, x.formatStatus])).toEqual(["email", "phone", "phone", "wangwang", "wechat"].map((k) => [k, b.人, a.id, "ok"]));
    for (const x of 行) expect(await 一行号全公司查(prisma, x)).toEqual([a.id]);
    expect(await 档(a.id)).toEqual(甲号);
    expect(await 档(b.id)).toEqual(空);
    expect(await 撤(m)).toEqual([]);
    expect(await 行们()).toEqual([]);
    expect(await 档(b.id)).toEqual(乙号);
    expect(await 档(a.id)).toEqual(甲号);
  });

  it("写法不同、实际同一个号：不多建，撤回原样写回", async () => {
    const 原 = { whatsapp: "139 0000 0001", email: "A@Example.com", wechat: "WX_test_a" };
    const a = await 客户(甲号);
    const b = await 客户(原);
    expect((await 合并预览(prisma, a.id, b.id, 乙)).号两个都留).toEqual([]);
    const m = await 并(a.id, b.id);
    expect(await 行们()).toEqual([]);
    expect(await 档(b.id)).toEqual(空);
    expect(await 撤(m)).toEqual([]);
    expect(await 档(b.id)).toEqual({ ...空, ...原 });
  });

  it("那个值已经是留下那家某联系人的号（号码行 / 老格子）：不重复建", async () => {
    const a = await 客户(甲号);
    const b = await 客户({ email: 乙号.email, whatsapp: 乙号.whatsapp });
    await raw.contactMethod.create({ data: { customerId: a.id, contactId: a.人, kind: "phone", value: "13900000002", numberKey: "13900000002" } });
    await raw.contact.update({ where: { id: a.人 }, data: { email: 乙号.email } });
    await 并(a.id, b.id);
    expect(await 行们()).toHaveLength(1);
    expect(await 档(b.id)).toEqual(空);
  });

  it("被并那家没有联系人：记到留下那家主联系人名下", async () => {
    const a = await 客户(甲号);
    const b = await 客户({ wechat: 乙号.wechat }, false);
    expect((await 合并预览(prisma, a.id, b.id, 乙)).号两个都留).toEqual([{ 格: "微信", 记到: a.名, 记到id: a.人, 方: "留下" }]);
    const m = await 并(a.id, b.id);
    // 只有老三格的先把老电话补成行
    expect(await 行们()).toMatchObject([{ kind: "phone", contactId: a.人 }, { kind: "wechat", value: "wx_test_b", contactId: a.人 }]);
    expect(await 撤(m)).toEqual([]);
    expect(await 行们()).toEqual([]);
  });

  it("两家都没有联系人：维持原样，预览照旧列出", async () => {
    const a = await 客户(甲号, false);
    const b = await 客户({ wechat: 乙号.wechat }, false);
    expect(await 合并预览(prisma, a.id, b.id, 乙)).toMatchObject({ 号格留下有值: ["微信"], 号两个都留: [] });
    await 并(a.id, b.id);
    expect(await 行们()).toEqual([]);
    expect(await 档(b.id)).toEqual({ ...空, wechat: "wx_test_b" });
  });

  it("主联系人和对方合成一位：记到合成后的那位", async () => {
    const a = await 客户(甲号);
    const b = await 客户({ wechat: 乙号.wechat });
    const m = await 并(a.id, b.id, [{ 留: a.人, 并: b.人 }]);
    expect((await 行们()).find((x) => x.value === "wx_test_b")?.contactId).toBe(a.人);
    expect(await 撤(m)).toEqual([]);
    expect((await 行们()).some((x) => x.value === "wx_test_b")).toBe(false);
    expect(await 档(b.id)).toEqual({ ...空, wechat: "wx_test_b" });
  });

  it("那个值只在已删联系人名下：不算已经有，照样记一行，撤回写回", async () => {
    const a = await 客户(甲号);
    const b = await 客户({ wechat: 乙号.wechat });
    const 删 = await raw.contact.create({ data: { customerId: a.id, name: "已删联系人", deletedAt: 走钟() } });
    await raw.contactMethod.create({ data: { customerId: a.id, contactId: 删.id, kind: "wechat", value: "wx_test_b", numberKey: "wx_test_b" } });
    const m = await 并(a.id, b.id);
    expect((await 行们()).filter((x) => x.contactId === b.人)).toMatchObject([{ kind: "phone" }, { value: "wx_test_b" }]);
    expect(await 一行号全公司查(prisma, { kind: "wechat", value: "wx_test_b", numberKey: "wx_test_b" })).toEqual([a.id]);
    await 撤(m);
    expect(await 档(b.id)).toEqual({ ...空, wechat: "wx_test_b" });
  });

  it.each([["不合成", false, 19], ["合成一位", true, 20]])("联系人号码记满了（%s）：照样记，两个号都查到留下那家", async (_名, 合, 个数) => {
    const a = await 客户(甲号);
    const b = await 客户({ wechat: 乙号.wechat, email: 乙号.email });
    const 人 = 合 ? { customerId: a.id, contactId: a.人 } : { customerId: b.id, contactId: b.人 };
    for (let i = 0; i < 个数; i++) await raw.contactMethod.create({ data: { ...人, kind: "phone", value: `1390000${2000 + i}`, numberKey: `1390000${2000 + i}` } });
    await 并(a.id, b.id, 合 ? [{ 留: a.人, 并: b.人 }] : undefined);
    for (const [kind, numberKey] of [["wechat", "wx_test_b"], ["email", "b@example.com"]]) {
      expect(await 一行号全公司查(prisma, { kind, value: numberKey, numberKey })).toEqual([a.id]);
    }
  });

  it("留下那家这格空：照原来的补空，不建行", async () => {
    const a = await 客户({});
    const b = await 客户(乙号);
    await 并(a.id, b.id);
    expect(await 档(a.id)).toEqual(乙号);
    expect(await 行们()).toEqual([]);
  });
});

describe("撤回", () => {
  it("新建的号被改过：留着并说明，原值照样写回", async () => {
    const a = await 客户(甲号);
    const b = await 客户({ wechat: 乙号.wechat });
    const m = await 并(a.id, b.id);
    const 行 = (await 行们()).find((x) => x.kind === "wechat")!;
    await raw.contactMethod.update({ where: { id: 行.id }, data: { value: "wx_test_c", numberKey: "wx_test_c" } });
    expect(await 撤(m)).toEqual([{ 类: "号码", id: b.人, 原因: 改过话(b.名, "微信") }]);
    expect(await 行们()).toMatchObject([{ kind: "phone", contactId: b.人 }, { value: "wx_test_c", contactId: b.人 }]);
    expect(await 档(b.id)).toEqual({ ...空, wechat: "wx_test_b" });
  });

  it("另记的手机号设成了主号：撤回后电话换回他原来的号", async () => {
    const a = await 客户(甲号);
    const b = await 客户({ whatsapp: 乙号.whatsapp }, false);
    const 原 = (await raw.contact.findUniqueOrThrow({ where: { id: a.人 } })).phone;
    const m = await 并(a.id, b.id);
    const 行 = (await 行们()).find((x) => x.value.endsWith("13900000002"))!;
    expect(await raw.$transaction((tx) => 设默认号(tx, a.人, 行.id))).toMatchObject({ ok: true, 没变: false });
    expect(await 撤(m)).toEqual([]);
    expect((await raw.contact.findUniqueOrThrow({ where: { id: a.人 } })).phone).toBe(原);
    expect(await 一行号全公司查(prisma, 行)).toEqual([b.id]);
  });

  it("联系人后来被删 / 号已经删掉：不报错，原值写回", async () => {
    const a = await 客户(甲号);
    const b = await 客户({ wechat: 乙号.wechat, email: 乙号.email });
    const m = await 并(a.id, b.id);
    await raw.contact.update({ where: { id: b.人 }, data: { deletedAt: 走钟() } });
    await raw.contactMethod.deleteMany({ where: { kind: "email" } });
    await 撤(m);
    expect(await 行们()).toEqual([]);
    expect(await 档(b.id)).toEqual({ ...空, wechat: "wx_test_b", email: "b@example.com" });
  });

  it("连环合并 C→B→A，再逐个撤：每一步都对得上", async () => {
    const a = await 客户({ wechat: "wx_test_a" });
    const b = await 客户({ wechat: "wx_test_b" });
    const c = await 客户({ wechat: "wx_test_c" });
    const 现状 = async () => (await 行们()).map((x) => `${x.value}@${x.customerId}/${x.contactId}`).sort();
    const m1 = await 并(b.id, c.id);
    const 第一步 = await 现状();
    const 丙电话 = (await raw.contact.findUniqueOrThrow({ where: { id: c.人 } })).phone;
    expect(第一步).toEqual([`${丙电话}@${b.id}/${c.人}`, `wx_test_c@${b.id}/${c.人}`]);
    const m2 = await 并(a.id, b.id);
    const 乙电话 = (await raw.contact.findUniqueOrThrow({ where: { id: b.人 } })).phone;
    expect((await 现状()).map((x) => x.split("/")[0])).toEqual([乙电话, 丙电话, "wx_test_b", "wx_test_c"].map((v) => `${v}@${a.id}`));
    expect(await 撤(m2)).toEqual([]);
    expect(await 现状()).toEqual(第一步);
    expect(await 档(b.id)).toEqual({ ...空, wechat: "wx_test_b" });
    expect(await 撤(m1)).toEqual([]);
    expect(await 现状()).toEqual([]);
    expect(await 档(c.id)).toEqual({ ...空, wechat: "wx_test_c" });
  });

  it("老合并单（明细没有这一项）：照旧能撤", async () => {
    const a = await 客户(甲号, false);
    const b = await 客户({ wechat: 乙号.wechat }, false);
    const m = await 并(a.id, b.id);
    expect(JSON.parse((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: m } })).detail)).not.toHaveProperty("号留");
    expect(await 撤(m)).toEqual([]);
    expect(await 档(b.id)).toEqual({ ...空, wechat: "wx_test_b" });
  });
});

describe("撤回前联系人表单存过（号码行删了重建，id 变了）", () => {
  /** 合并完照表单原样走一遍真的 saveContact；改 = 把某个号改掉 */
  async function 并后存一次(改: Record<string, string> = {}) {
    const a = await 客户(甲号);
    const b = await 客户({ whatsapp: 乙号.whatsapp, wechat: 乙号.wechat, email: 乙号.email }, false);
    const 原 = await raw.contact.findUniqueOrThrow({ where: { id: a.人 } });
    await raw.contactMethod.create({ data: { customerId: a.id, contactId: a.人, kind: "phone", value: 原.phone!, numberKey: 原.phone! } });
    const m = await 并(a.id, b.id);
    const 现 = await raw.contact.findUniqueOrThrow({ where: { id: a.人 }, include: { contactMethods: true } });
    const 号码们 = 联系人号码们(现, 现.contactMethods).map((x) => ({ kind: x.kind, value: 改[x.value] ?? x.value }));
    const r = await saveContact({ id: a.人, customerId: a.id, name: 现.name ?? "", position: "总监", phone: "", email: "", wechat: "", isPrimary: true, remark: null, 企业: { 号码们 } });
    if (!r.ok) throw new Error(r.error);
    return { a, b, m, 原电话: 原.phone };
  }
  const 查 = (kind: string, v: string) => 一行号全公司查(prisma, { kind, value: v, numberKey: v });
  const 人 = (id: string) => raw.contact.findUniqueOrThrow({ where: { id }, select: { phone: true, email: true, wechat: true } });

  it("原样存一次再撤：三个号都只查到被并那家，老三格换回", async () => {
    const { a, b, m, 原电话 } = await 并后存一次();
    expect(await 人(a.人)).toMatchObject({ wechat: "wx_test_b", email: "b@example.com" });
    expect(await 撤(m)).toEqual([]);
    for (const [kind, v] of [["wechat", "wx_test_b"], ["email", "b@example.com"], ["phone", "13900000002"]]) expect(await 查(kind, v)).toEqual([b.id]);
    expect(await 人(a.人)).toEqual({ phone: 原电话, email: null, wechat: null });
    expect(await 行们()).toMatchObject([{ value: 原电话 }]);
  });

  it("改了值再撤：没还原里有一条，改过的值没被冲掉", async () => {
    const { a, b, m } = await 并后存一次({ wx_test_b: "wx_test_c" });
    expect(await 撤(m)).toEqual([{ 类: "号码", id: a.人, 原因: 改过话(a.名, "微信") }]);
    expect((await 人(a.人)).wechat).toBe("wx_test_c");
    expect((await 行们()).map((x) => x.value)).toContain("wx_test_c");
    expect(await 查("wechat", "wx_test_b")).toEqual([b.id]);
  });

  it("那位已转到第三家：不动那家，没还原里每个号一条", async () => {
    const { a, m } = await 并后存一次();
    const c = await 客户({}, false);
    await raw.contact.update({ where: { id: a.人 }, data: { customerId: c.id } });
    await raw.contactMethod.updateMany({ where: { contactId: a.人 }, data: { customerId: c.id } });
    const 前 = await 人(a.人);
    const 没 = await 撤(m);
    expect(没.filter((x) => x.类 === "号码").map((x) => x.原因)).toEqual(Array(3).fill("联系人已经转到别的客户，号码留在他那里"));
    expect(await 人(a.人)).toEqual(前);
    expect((await 行们()).filter((x) => x.customerId === c.id)).toHaveLength(4);
  });
});

describe("只有老三格的联系人：补新号之前先把老格补成号码行", () => {
  type 三 = { phone: string | null; email: string | null; wechat: string | null };
  const 读 = (id: string): Promise<三> => raw.contact.findUniqueOrThrow({ where: { id }, select: { phone: true, email: true, wechat: true } });
  const 写 = (id: string, data: Partial<三>) => raw.contact.update({ where: { id }, data });
  const 新号 = { whatsapp: 乙号.whatsapp, wechat: 乙号.wechat, email: 乙号.email };
  const 新查 = [["phone", "13900000002"], ["wechat", "wx_test_b"], ["email", "b@example.com"]];
  async function 存一次(客: string, id: string) {
    const 现 = await raw.contact.findUniqueOrThrow({ where: { id }, include: { contactMethods: { orderBy: { createdAt: "asc" } } } });
    const 号码们 = 联系人号码们(现, 现.contactMethods).map((x) => ({ kind: x.kind, value: x.value }));
    const r = await saveContact({ id, customerId: 客, name: 现.name ?? "", position: "总监", phone: "", email: "", wechat: "", isPrimary: true, remark: null, 企业: { 号码们 } });
    if (!r.ok) throw new Error(r.error);
  }
  async function 号都在(客: string, 查们: string[][]) {
    for (const [kind, v] of 查们) expect(await 一行号全公司查(prisma, { kind, value: v, numberKey: v })).toEqual([客]);
  }

  it.each(["留下那家", "被并那家"])("%s的联系人：原样存一次老号新号都在；撤回三格原值、不多行", async (哪家) => {
    const 在留 = 哪家 === "留下那家";
    const a = await 客户(甲号, 在留);
    const b = await 客户(新号, !在留);
    const 人 = 在留 ? a.人 : b.人;
    await 写(人, { email: "old@example.com", wechat: "wx_test_old" });
    const 原 = await 读(人);
    const m = await 并(a.id, b.id);
    await 存一次(a.id, 人);
    expect(await 读(人)).toEqual(原);
    await 号都在(a.id, [["phone", 原.phone!], ["email", "old@example.com"], ["wechat", "wx_test_old"], ...新查]);
    expect(await 撤(m)).toEqual([]);
    expect(await 读(人)).toEqual(原);
    expect(await 行们()).toEqual([]);
  });

  it("合成一位：两边的老格都补成行；撤回各回各的三格", async () => {
    const a = await 客户(甲号);
    const b = await 客户(新号);
    await 写(b.人, { email: "old@example.com", wechat: "wx_test_old" });
    const [原a, 原b] = [await 读(a.人), await 读(b.人)];
    const m = await 并(a.id, b.id, [{ 留: a.人, 并: b.人 }]);
    await 存一次(a.id, a.人);
    await 号都在(a.id, [["phone", 原a.phone!], ["email", "old@example.com"], ["wechat", "wx_test_old"], ...新查]);
    expect(await 撤(m)).toEqual([]);
    expect(await 读(a.人)).toEqual(原a);
    expect(await 读(b.人)).toEqual(原b);
    expect(await 行们()).toEqual([]);
  });

  it("电话格是座机：存过再撤，电话格回原值", async () => {
    const a = await 客户(甲号);
    const b = await 客户(新号, false);
    await 写(a.人, { phone: "010-00000000" });
    const m = await 并(a.id, b.id);
    await 存一次(a.id, a.人);
    expect((await 行们()).map((x) => x.value)).toContain("010-00000000");
    expect(await 撤(m)).toEqual([]);
    expect((await 读(a.人)).phone).toBe("010-00000000");
    expect(await 行们()).toEqual([]);
  });

  it("补出来的行合并后被改过：不删、写进没还原", async () => {
    const a = await 客户(甲号);
    const b = await 客户({ wechat: 乙号.wechat }, false);
    await 写(a.人, { email: "old@example.com" });
    const m = await 并(a.id, b.id);
    const 行 = (await 行们()).find((x) => x.value === "old@example.com")!;
    await raw.contactMethod.update({ where: { id: 行.id }, data: { value: "new@example.com", numberKey: "new@example.com" } });
    await 写(a.人, { email: "new@example.com" });
    expect(await 撤(m)).toEqual([{ 类: "号码", id: a.人, 原因: 改过话(a.名, "邮箱") }]);
    expect((await 读(a.人)).email).toBe("new@example.com");
    expect(await 行们()).toMatchObject([{ value: "new@example.com" }, { kind: "phone" }]);
  });

  /** 同一家两位（单独合联系人），或两家各一位、合并时勾「是同一个人」 */
  async function 两位(入口: string) {
    const 单独 = 入口 === "单独合联系人";
    const a = await 客户(甲号);
    const b = 单独 ? null : await 客户({}, true);
    const 并人 = b ? b.人 : (await raw.contact.create({ data: { customerId: a.id, name: "另一位", phone: "13900000008" } })).id;
    const 合 = async () => {
      if (b) return 并(a.id, b.id, [{ 留: a.人, 并: 并人 }]);
      const r = await 合成联系人(prisma, a.人, 并人, 乙, 走钟());
      if (!r.ok) throw new Error(r.error);
      return r.mergeId;
    };
    return { 客: a.id, 留: a.人, 并人, 合 };
  }
  const 行 = (客: string, contactId: string, kind: string, value: string) => raw.contactMethod.create({ data: { customerId: 客, contactId, kind, value, numberKey: value, formatStatus: "ok" } });
  const 建行 = async (id: string) => {
    const { customerId, ...三 } = await raw.contact.findUniqueOrThrow({ where: { id }, select: { customerId: true, phone: true, email: true, wechat: true } });
    for (const [kind, v] of [["phone", 三.phone], ["email", 三.email], ["wechat", 三.wechat]]) if (v) await 行(customerId!, id, kind!, v);
  };
  const 全部号 = async () => (await raw.contactMethod.findMany()).map((x) => x.value).sort();

  describe.each(["单独合联系人", "合并客户合成一位"])("%s", (入口) => {
    it.each(["并掉那位有号码行、留下那位只有老格", "留下那位有号码行、并掉那位只有老格", "两位都只有老格"])("%s：存一次两边的号都在，撤回三格原值", async (情形) => {
      const x = await 两位(入口);
      await 写(x.留, { email: "old@example.com", wechat: "wx_test_old" });
      await 写(x.并人, { email: "other@example.com", wechat: "wx_test_other" });
      if (情形.startsWith("并掉那位有")) await 建行(x.并人);
      if (情形.startsWith("留下那位有")) await 建行(x.留);
      const [原留, 原并] = [await 读(x.留), await 读(x.并人)];
      const 原行 = await 全部号();
      const m = await x.合();
      await 存一次(x.客, x.留);
      expect(await 读(x.留)).toEqual(原留);
      await 号都在(x.客, [原留, 原并].flatMap((v) => [["phone", v.phone!], ["email", v.email!], ["wechat", v.wechat!]]));
      await 撤(m);
      expect(await 读(x.留)).toEqual(原留);
      expect(await 读(x.并人)).toEqual(原并);
      // 原来就有号码行的那位，表单存过 id 变了、挪不回（现有行为）；补出来的行一条不剩
      if (情形 === "两位都只有老格") expect(await 全部号()).toEqual(原行);
      else expect((await 全部号()).length).toBe(原行.length);
    });

    it("两位同一个号：只记一行，撤回两边都回原值", async () => {
      const x = await 两位(入口);
      await 写(x.并人, { phone: (await 读(x.留)).phone });
      const [原留, 原并] = [await 读(x.留), await 读(x.并人)];
      const m = await x.合();
      expect((await 行们()).filter((r) => r.value === 原留.phone)).toHaveLength(1);
      await 存一次(x.客, x.留);
      await 撤(m);
      expect(await 读(x.留)).toEqual(原留);
      expect(await 读(x.并人)).toEqual(原并);
      expect(await 行们()).toEqual([]);
    });
  });
});

type 行 = [string, string];
const 读 = (id: string) => raw.contact.findUniqueOrThrow({ where: { id }, select: { phone: true, email: true, wechat: true } });
const 建 = async (客: string, id: string, 们: 行[]) => { for (const [kind, value] of 们) await raw.contactMethod.create({ data: { customerId: 客, contactId: id, kind, value, numberKey: value, formatStatus: "ok" } }); };
async function 存(id: string, 加: 行[] = []) {
  const 现 = await raw.contact.findUniqueOrThrow({ where: { id }, include: { contactMethods: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
  const 号码们 = [...联系人号码们(现, 现.contactMethods).map((x) => ({ kind: x.kind, value: x.value })), ...加.map(([kind, value]) => ({ kind, value }))];
  const r = await saveContact({ id, customerId: 现.customerId!, name: 现.name ?? "", position: `总监${++序}`, phone: "", email: "", wechat: "", isPrimary: 现.isPrimary, remark: null, 企业: { 号码们 } });
  if (!r.ok) throw new Error(r.error);
}
const 名下 = async (id: string) => (await raw.contactMethod.findMany({ where: { contactId: id } })).map((x) => x.value).sort();
const 都在 = async (们: [string, string, ...string[]][]) => {
  for (const [kind, v, ...家] of 们) expect((await 一行号全公司查(prisma, { kind, value: v, numberKey: v })).sort(), `${kind} ${v}`).toEqual([...家].sort());
};
const 合人 = async (a: string, b: string) => { const r = await 合成联系人(prisma, a, b, 乙, 走钟()); if (!r.ok) throw new Error(r.error); return r.mergeId; };

describe("撤回后再原样存一次", () => {
  it("P1 合并后表单加了一个新号，撤回，再原样存一次：老电话还在", async () => {
    const a = await 客户(甲号); const b = await 客户({ wechat: 乙号.wechat }, false);
    const 原 = await 读(a.人);
    const m = await 并(a.id, b.id);
    await 存(a.人, [["email", "new@example.com"]]);
    expect(await 撤(m)).toEqual([]);
    await 存(a.人);
    expect((await 读(a.人)).phone).toBe(原.phone);
    await 都在([["phone", 原.phone!, a.id], ["email", "new@example.com", a.id], ["wechat", "wx_test_b", b.id]]);
  });
  it("P2 两家先后并进来，先撤第一单，再原样存一次：老电话还在", async () => {
    const a = await 客户(甲号); const b = await 客户({ wechat: 乙号.wechat }, false); const c = await 客户({ wechat: "wx_test_c" }, false);
    const 原 = await 读(a.人);
    const m1 = await 并(a.id, b.id); await 并(a.id, c.id);
    expect(await 撤(m1)).toEqual([]);
    await 存(a.人);
    expect((await 读(a.人)).phone).toBe(原.phone);
  });
  it("P3 单独合：并有行、留只有老格，存过再撤，留再存一次：留的电话还是自己的", async () => {
    const a = await 客户(甲号);
    const p = await raw.contact.create({ data: { customerId: a.id, name: "另一位", phone: "13900000008", email: "other@example.com" } });
    await 建(a.id, p.id, [["phone", "13900000008"], ["email", "other@example.com"]]);
    const 原 = await 读(a.人);
    const m = await 合人(a.人, p.id); await 存(a.人);
    expect(await 撤(m)).toEqual([]);
    await 存(a.人);
    expect((await 读(a.人)).phone).toBe(原.phone);
  });
  it("P4 两位同一个手机：并有行（手机+邮箱）、留只有老格，存过再撤，并再存一次：并的手机还在", async () => {
    const a = await 客户(甲号);
    const 手机 = (await 读(a.人)).phone!;
    const p = await raw.contact.create({ data: { customerId: a.id, name: "另一位", phone: 手机, email: "other@example.com" } });
    await 建(a.id, p.id, [["phone", 手机], ["email", "other@example.com"]]);
    const m = await 合人(a.人, p.id); await 存(a.人);
    expect(await 撤(m)).toEqual([]);
    await 存(p.id);
    expect((await 读(p.id)).phone).toBe(手机);
    expect(await 名下(p.id)).toContain(手机);
  });
  it("P5 合并客户合成一位、两位都有行，存过再撤：并的号只查到被并那家", async () => {
    const a = await 客户(甲号); const b = await 客户({});
    const [pa, pb] = [(await 读(a.人)).phone!, (await 读(b.人)).phone!];
    await 建(a.id, a.人, [["phone", pa]]); await 建(b.id, b.人, [["phone", pb], ["phone", "13900000077"]]);
    const m = await 并(a.id, b.id, [{ 留: a.人, 并: b.人 }]); await 存(a.人);
    expect(await 撤(m)).toEqual([]);
    expect(await 名下(b.人)).toEqual([pb, "13900000077"].sort());
  });
  it("P6 不合成：被并那家联系人有行，存过再撤：行都回去、没还原不误报", async () => {
    const a = await 客户(甲号); const b = await 客户({}); const pb = (await 读(b.人)).phone!;
    await 建(b.id, b.人, [["phone", pb]]);
    const m = await 并(a.id, b.id); await 存(b.人);
    const 没 = await 撤(m);
    expect((await 行们()).map((x) => x.customerId)).toEqual([b.id]);
    expect(没).toEqual([]);
  });
});

describe("情况表：撤回后再原样存一次，每个号按号查得到该在的那家", () => {
  const 乙三号 = { whatsapp: 乙号.whatsapp, wechat: 乙号.wechat, email: 乙号.email };
  const 乙三查 = (客: string): [string, string, string][] => [["phone", "13900000002", 客], ["wechat", "wx_test_b", 客], ["email", "b@example.com", 客]];
  const 电话 = async (id: string) => (await 读(id)).phone!;
  /** 单子和它带的合成单去掉原样记录 = 上线前的老单 */
  const 变老单 = async () => {
    for (const m of await raw.entCustomerMerge.findMany()) {
      const { 号原样: _, ...明 } = JSON.parse(m.detail);
      await raw.entCustomerMerge.update({ where: { id: m.id }, data: { detail: JSON.stringify(明) } });
    }
  };

  describe.each([["不合成", false], ["合成一位", true]])("两家三格都不同（%s）", (_名, 合) => {
    it.each([["没存过", false], ["改过职位、存过一次", true]])("%s：两边各回各的", async (_名2, 存过) => {
      const a = await 客户(甲号); const b = await 客户(乙三号);
      await raw.contact.update({ where: { id: a.人 }, data: { email: "pa@example.com", wechat: "wx_pa" } });
      await raw.contact.update({ where: { id: b.人 }, data: { email: "pb@example.com", wechat: "wx_pb" } });
      const 原 = [await 读(a.人), await 读(b.人)];
      const m = await 并(a.id, b.id, 合 ? [{ 留: a.人, 并: b.人 }] : undefined);
      if (存过) await 存(合 ? a.人 : b.人);
      expect(await 撤(m)).toEqual([]);
      await 存(a.人); await 存(b.人);
      expect([await 读(a.人), await 读(b.人)]).toEqual(原);
      expect([await 档(a.id), await 档(b.id)]).toEqual([甲号, { ...空, ...乙三号 }]);
      await 都在([["phone", 原[0].phone!, a.id], ["email", "pa@example.com", a.id], ["wechat", "wx_pa", a.id], ["phone", 原[1].phone!, b.id], ["email", "pb@example.com", b.id], ["wechat", "wx_pb", b.id], ...乙三查(b.id)]);
    });
  });

  it.each([["改了值", "wx_test_new"], ["删了", null]])("合并后把号%s：不硬还原，写明是哪位", async (_名, 新) => {
    const a = await 客户(甲号); const b = await 客户(乙三号);
    const 人电话 = await 电话(b.人);
    await 建(b.id, b.人, [["phone", 人电话], ["wechat", "wx_own"]]);
    await raw.contact.update({ where: { id: b.人 }, data: { wechat: "wx_own" } });
    const m = await 并(a.id, b.id);
    const 哪 = { contactId: b.人, value: "wx_own" };
    if (新) await raw.contactMethod.updateMany({ where: 哪, data: { value: 新, numberKey: 新 } });
    else await raw.contactMethod.deleteMany({ where: 哪 });
    await raw.contact.update({ where: { id: b.人 }, data: { wechat: 新 } });
    expect(await 撤(m)).toEqual([{ 类: "号码", id: b.人, 原因: 改过话(b.名, "微信") }]);
    await 存(b.人);
    expect(await 读(b.人)).toMatchObject({ phone: 人电话, wechat: 新 });
    await 都在([["phone", 人电话, b.id], ["wechat", "wx_own"], ...(新 ? [["wechat", 新, b.id] as [string, string, string]] : []), ...乙三查(b.id)]);
  });

  describe.each([["先并的先撤", false], ["倒着撤", true]])("两家先后并进来，%s", (_名, 倒) => {
    it.each([["都有联系人", true, true, true], ["后一家没有联系人", true, true, false], ["留下那家和后一家都没有联系人", false, true, false], ["只有留下那家有联系人", true, false, false]])("%s", async (_名2, 甲有, 乙有, 丙有) => {
      const a = await 客户(甲号, 甲有); const b = await 客户({ wechat: "wx_test_b" }, 乙有); const c = await 客户({ wechat: "wx_test_c", email: "c@example.com" }, 丙有);
      const 人们 = [a, b, c].filter((x) => x.人);
      const 原 = await Promise.all(人们.map((x) => 读(x.人)));
      const 单 = [await 并(a.id, b.id), await 并(a.id, c.id)];
      const 先撤乙 = !倒;
      const 没1 = await 撤(单[先撤乙 ? 0 : 1]);
      // 留下那家一位联系人都没有：号先挂在客户上，写一条说明
      expect(没1).toEqual(先撤乙 && !甲有 ? [{ 类: "号码", id: a.id, 原因: "留下那家现在没有联系人，别家并进来的 2 个号码先挂在客户上，请补一位联系人" }] : []);
      for (const x of 人们) await 存(x.人);
      await 都在(先撤乙 ? [["wechat", "wx_test_b", b.id], ["wechat", "wx_test_c", a.id], ["email", "c@example.com", a.id]] : [["wechat", "wx_test_b", a.id], ["wechat", "wx_test_c", c.id], ["email", "c@example.com", c.id]]);
      expect(await 撤(单[先撤乙 ? 1 : 0])).toEqual([]);
      for (const x of 人们) await 存(x.人);
      expect(await Promise.all(人们.map((x) => 读(x.人)))).toEqual(原);
      await 都在([["wechat", "wx_test_a", a.id], ["wechat", "wx_test_b", b.id], ["wechat", "wx_test_c", c.id], ["email", "c@example.com", c.id], ...人们.map((x, i): [string, string, string] => ["phone", 原[i].phone!, x.id])]);
      expect([await 档(a.id), await 档(b.id), await 档(c.id)]).toEqual([甲号, { ...空, wechat: "wx_test_b" }, { ...空, wechat: "wx_test_c", email: "c@example.com" }]);
      expect(await raw.contactMethod.count({ where: { contactId: null } })).toBe(0);
    });

    it.each([["在档案上", false], ["在先并那家的联系人名下", true]])("两家带同一个号（%s）：没撤的那单还在时留下那家照样查得到", async (_名2, 在人) => {
      const a = await 客户(甲号); const c = await 客户({ wechat: "wx_same" });
      const b = await 客户(在人 ? {} : { wechat: "wx_same" });
      if (在人) await raw.contact.update({ where: { id: b.人 }, data: { wechat: "wx_same" } });
      const 单 = [await 并(a.id, b.id), await 并(a.id, c.id)];
      await 存(b.人);
      const [先, 后] = 倒 ? [1, 0] : [0, 1];
      expect(await 撤(单[先])).toEqual([]);
      for (const x of [a, b, c]) await 存(x.人);
      await 都在([["wechat", "wx_same", a.id, (倒 ? c : b).id]]);
      expect(await 撤(单[后])).toEqual([]);
      for (const x of [a, b, c]) await 存(x.人);
      await 都在([["wechat", "wx_same", b.id, c.id]]);
      expect([(await 读(a.人)).wechat, (await 读(c.人)).wechat]).toEqual([null, null]);
    });

    it.each([["一字不差", "+8613900000002", true], ["写法不同", "13900000002", true], ["一字不差、留下那家没有联系人", "+8613900000002", false]])("留下那家的空格由先并那家补上，后一家这格%s", async (_名2, 丙值, 甲有) => {
      const a = await 客户({}, 甲有); const b = await 客户({ whatsapp: "+8613900000002" }); const c = await 客户({ whatsapp: 丙值 }, 甲有);
      const 人们 = [a, b, c].filter((x) => x.人);
      const 原 = await Promise.all(人们.map((x) => 读(x.人)));
      const 单 = [await 并(a.id, b.id), await 并(a.id, c.id)];
      const [先, 后] = 倒 ? [1, 0] : [0, 1];
      const 没人 = !倒 && !甲有;
      expect(await 撤(单[先])).toEqual(没人 ? [{ 类: "号码", id: a.id, 原因: "留下那家现在没有联系人，别家并进来的 1 个号码先挂在客户上，请补一位联系人" }] : []);
      for (const x of 人们) await 存(x.人);
      await 都在([["phone", "13900000002", a.id, (倒 ? c : b).id]]);
      expect(await 撤(单[后])).toEqual([]);
      for (const x of 人们) await 存(x.人);
      await 都在([["phone", "13900000002", b.id, c.id]]);
      expect(await Promise.all(人们.map((x) => 读(x.人)))).toEqual(原);
      expect([await 档(a.id), await 档(b.id), await 档(c.id)]).toEqual([空, { ...空, whatsapp: "+8613900000002" }, { ...空, whatsapp: 丙值 }]);
      expect(await raw.contactMethod.count({ where: { contactId: null } })).toBe(0);
    });
  });

  it("两位同一个手机：存过再撤，两边都还在", async () => {
    const a = await 客户(甲号); const b = await 客户({});
    const 手机 = await 电话(a.人);
    await raw.contact.update({ where: { id: b.人 }, data: { phone: 手机 } });
    const m = await 并(a.id, b.id, [{ 留: a.人, 并: b.人 }]);
    await 存(a.人);
    expect(await 撤(m)).toEqual([]);
    await 存(a.人); await 存(b.人);
    expect([await 电话(a.人), await 电话(b.人)]).toEqual([手机, 手机]);
    await 都在([["phone", 手机, a.id, b.id]]);
  });

  it("主号是座机：合并后加了手机，撤回后电话格照旧空着，两个号都在", async () => {
    const a = await 客户(甲号); const b = await 客户({ wechat: "wx_test_b" }, false);
    await raw.contact.update({ where: { id: a.人 }, data: { phone: null } });
    await raw.contactMethod.create({ data: { customerId: a.id, contactId: a.人, kind: "landline", value: "010-00000000", numberKey: "01000000000", formatStatus: "ok" } });
    const m = await 并(a.id, b.id);
    await 存(a.人, [["phone", "13900000066"]]);
    expect(await 撤(m)).toEqual([]);
    expect((await 读(a.人)).phone).toBeNull();
    await 存(a.人);
    expect(await 名下(a.人)).toEqual(["010-00000000", "13900000066"]);
    await 都在([["phone", "13900000066", a.id], ["landline", "01000000000", a.id], ["wechat", "wx_test_b", b.id]]);
  });

  it.each(["转到第三家", "又合成到别人"])("合成后留下那位%s：不动他，被并那位照原样给回，写一条说明", async (去向) => {
    const a = await 客户(甲号); const c = await 客户({}, false);
    const [p, q] = await Promise.all([["另一位", "13900000008"], ["第三位", "13900000009"]].map(([name, phone]) => raw.contact.create({ data: { customerId: a.id, name, phone } })));
    const m = await 合人(a.人, p.id);
    if (去向 === "转到第三家") {
      await raw.contact.update({ where: { id: a.人 }, data: { customerId: c.id } });
      await raw.contactMethod.updateMany({ where: { contactId: a.人 }, data: { customerId: c.id } });
    } else await 合人(q.id, a.人);
    const 前 = [await 读(a.人), await 名下(a.人), await 名下(q.id)];
    const 没 = await 撤(m);
    expect(没.filter((x) => x.类 === "号码")).toEqual([{ 类: "号码", id: a.人, 原因: `「${a.名}」${去向 === "转到第三家" ? "已经转到别的客户" : "又合成到了别的联系人"}，他名下的号码没动` }]);
    expect([await 读(a.人), await 名下(a.人), await 名下(q.id)]).toEqual(前);
    await 存(p.id);
    expect(await 电话(p.id)).toBe("13900000008");
    expect(await 一行号全公司查(prisma, { kind: "phone", value: "13900000008", numberKey: "13900000008" })).toContain(a.id);
  });

  it.each([["不合成", false], ["合成一位", true]])("老合并单（没有原样记录，%s）：照原来的撤法，号码行各回各的", async (_名, 合) => {
    const a = await 客户(甲号); const b = await 客户({});
    const [pa, pb] = [await 电话(a.人), await 电话(b.人)];
    await 建(a.id, a.人, [["phone", pa]]); await 建(b.id, b.人, [["phone", pb], ["wechat", "wx_pb"]]);
    const 前 = (await 行们()).map((x) => [x.id, x.contactId, x.customerId, x.value]).sort();
    const m = await 并(a.id, b.id, 合 ? [{ 留: a.人, 并: b.人 }] : undefined);
    await 变老单();
    expect(await 撤(m)).toEqual([]);
    expect((await 行们()).map((x) => [x.id, x.contactId, x.customerId, x.value]).sort()).toEqual(前);
    await 存(a.人); await 存(b.人);
    await 都在([["phone", pa, a.id], ["phone", pb, b.id], ["wechat", "wx_pb", b.id]]);
  });
});

describe("随机先后并、任意顺序撤", () => {
  const 随机 = (种子: number) => () => { 种子 = (种子 + 0x6d2b79f5) | 0; let t = Math.imul(种子 ^ (种子 >>> 15), 1 | 种子); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  it.each(Array.from({ length: 24 }, (_, i) => i + 1))("种子 %i：全撤完各家的号和合并前一样，加的新号留在加的那位名下", async (种子) => {
    const r = 随机(种子);
    const 掷 = (p: number) => r() < p;
    const 选 = <T,>(们: T[]) => 们[Math.floor(r() * 们.length)];
    const 步: string[] = [];
    try {
      const 家: { id: string; 人: string; 名: string }[] = [];
      for (let i = 0, n = 掷(0.5) ? 3 : 4; i < n; i++) {
        // 微信、邮箱常有两家一样
        const 档案: 格值 = { ...(掷(0.8) ? { wechat: 掷(0.6) ? "wx_same" : `wx_h${i}` } : {}), ...(掷(0.7) ? { email: 掷(0.5) ? "same@example.com" : `h${i}@example.com` } : {}), ...(掷(0.5) ? { whatsapp: `+861390000300${i}` } : {}) };
        const x = await 客户(档案, 掷(0.65));
        if (x.人) {
          const 三 = { ...(掷(0.5) ? { wechat: 掷(0.3) ? "wx_same" : `wx_p${i}` } : {}), ...(掷(0.5) ? { email: `p${i}@example.com` } : {}) };
          await raw.contact.update({ where: { id: x.人 }, data: 三 });
          if (掷(0.5)) await 建(x.id, x.人, [["phone", (await 读(x.人)).phone!], ...(Object.entries(三) as 行[])]);
        }
        家.push(x);
        步.push(`家${i} 人=${!!x.人} ${JSON.stringify(档案)}`);
      }
      const 有人 = 家.filter((x) => x.人);
      const 号集 = async (id: string) => { const x = await raw.contact.findUniqueOrThrow({ where: { id }, include: { contactMethods: true } }); return 联系人号码们(x, x.contactMethods).map((y) => `${y.kind}:${y.value}`).sort(); };
      const 原 = await Promise.all(家.map(async (x) => ({ 档: await 档(x.id), 三格: x.人 ? await 读(x.人) : null, 号: x.人 ? await 号集(x.人) : [] })));
      const 加的 = new Map<string, string[]>();
      let 新 = 0;
      const 插一脚 = async () => {
        if (!有人.length || 掷(0.4)) return;
        const x = 选(有人);
        const 加: 行[] = 掷(0.4) ? [["email", `new${++新}@example.com`]] : [];
        步.push(`存 家${家.indexOf(x)} 加${JSON.stringify(加)}`);
        await 存(x.人, 加);
        if (加.length) 加的.set(x.人, [...(加的.get(x.人) ?? []), ...加.map(([k, v]) => `${k}:${v}`)]);
      };
      const 单: { id: string; i: number }[] = [];
      // 两家都没有联系人的，号维持原样留在被并那家档案上，本来就查不到留下那家
      const 查得到: string[] = [];
      const 家号 = (i: number) => Promise.all(Object.entries(原[i].档).flatMap(([格, v]) => (v ? [{ 格, v }] : [])).map(async ({ 格, v }) => ({ v, 家们: await 一行号全公司查(prisma, { kind: 格 === "whatsapp" ? "phone" : 格, value: v, numberKey: v.replace("+86", "") }) })));
      for (let i = 1; i < 家.length; i++) { 步.push(`并 家${i}`); 单.push({ id: await 并(家[0].id, 家[i].id), i }); 查得到.push(...(await 家号(i)).filter((x) => x.家们.includes(家[0].id)).map((x) => `${i}:${x.v}`)); await 插一脚(); }
      while (单.length) {
        const [x] = 单.splice(Math.floor(r() * 单.length), 1);
        步.push(`撤 家${x.i}`);
        const 没 = await 撤(x.id);
        expect(没.filter((y) => !y.原因.startsWith("留下那家现在没有联系人"))).toEqual([]);
        // 没撤的那几家，并完时按号查得到留下那家的，现在照样查得到
        for (const y of 单) for (const { v, 家们 } of await 家号(y.i)) if (查得到.includes(`${y.i}:${v}`)) expect(家们, `家${y.i} ${v}`).toContain(家[0].id);
        await 插一脚();
      }
      for (const 轮 of ["撤完", "再存一次"]) {
        if (轮 === "再存一次") for (const x of 有人) await 存(x.人);
        for (const [i, x] of 家.entries()) {
          expect(await 档(x.id), `${轮} 家${i} 档案`).toEqual(原[i].档);
          if (!x.人) continue;
          expect(await 号集(x.人), `${轮} 家${i} 号码`).toEqual([...原[i].号, ...(加的.get(x.人) ?? [])].sort());
          const 三 = await 读(x.人);
          for (const k of ["phone", "email", "wechat"] as const) if (原[i].三格![k]) expect(三[k], `${轮} 家${i} ${k}`).toBe(原[i].三格![k]);
        }
        expect(await raw.contactMethod.count({ where: { contactId: null } })).toBe(0);
      }
    } catch (e) {
      console.error(`种子 ${种子}\n${步.join("\n")}`);
      throw e;
    }
  });
});

const 随机 = (种子: number) => () => { 种子 = (种子 + 0x6d2b79f5) | 0; let t = Math.imul(种子 ^ (种子 >>> 15), 1 | 种子); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** 规整成「类:键」 */
const 键 = (kind: string, v: string) => (["phone", "landline", "whatsapp"].includes(kind) ? `电:${补的那行(v).numberKey.replace(/^\+?86/, "")}` : `${kind}:${v.trim().toLowerCase()}`);
const 行自键 = (k: string) => { const i = k.indexOf(":"); const 类 = k.slice(0, i), v = k.slice(i + 1); return 类 === "电" ? 补的那行(v) : 类 === "wangwang" ? 算行("alibabaId", v) : 算行(类 as "wechat", v); };
const 全人 = (id: string) => raw.contact.findUniqueOrThrow({ where: { id }, include: { contactMethods: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
const 人号 = async (id: string) => { const x = await 全人(id); return 联系人号码们(x, x.contactMethods).map((y) => 键(y.kind, y.value)); };
async function 存改(id: string, 加: 行[], 删?: string) {
  const x = await 全人(id);
  const 号码们 = [...联系人号码们(x, x.contactMethods).filter((y) => 键(y.kind, y.value) !== 删).map(({ kind, value }) => ({ kind, value })), ...加.map(([kind, value]) => ({ kind, value }))];
  return saveContact({ id, customerId: x.customerId!, name: x.name ?? "", position: `总监${++序}`, phone: "", email: "", wechat: "", isPrimary: x.isPrimary, remark: null, 企业: { 号码们 } });
}
type 主 = { 家: number; 人?: string; 号: Set<string>; 不查: Set<string> };

async function 跑(种子: number, 连环: boolean) {
  const r = 随机(种子);
  const 掷 = (p: number) => r() < p;
  const 选 = <T,>(们: T[]) => 们[Math.floor(r() * 们.length)];
  const 步: string[] = [];
  try {
    const n = 2 + Math.floor(r() * 3);
    const 家: string[] = [], 主们: 主[] = [], 原档: 格值[] = [];
    const 名: Record<string, string> = {};
    const 电 = (i: number, 段: string) => (掷(0.45) ? `1391111000${Math.floor(r() * 2)}` : `139${段}${String(1000 + i * 10 + Math.floor(r() * 10))}`);
    for (let i = 0; i < n; i++) {
      const 空率 = i === 0 ? 0.6 : 0.3;
      const 档案: 格值 = {};
      if (!掷(空率)) 档案.whatsapp = `${掷(0.5) ? "+86" : ""}${电(i, "2222")}`;
      if (!掷(空率)) 档案.wechat = 掷(0.5) ? "wx_same" : `wx_h${i}`;
      if (!掷(空率)) 档案.email = 掷(0.5) ? "same@example.com" : `h${i}@example.com`;
      if (!掷(空率)) 档案.alibabaId = 掷(0.5) ? "ali_same" : `ali_h${i}`;
      const c = await 客户(档案, false);
      家.push(c.id); 名[c.id] = `家${i}`; 原档.push({ ...空, ...档案 } as 格值);
      主们.push({ 家: i, 号: new Set(Object.entries(档案).map(([k, v]) => 键(k === "alibabaId" ? "wangwang" : k, v))), 不查: new Set() });
      步.push(`家${i} 档案 ${JSON.stringify(档案)}`);
      for (let j = 0, k = Math.floor(r() * 4); j < k; j++) {
        const 三 = { phone: 掷(0.8) ? 电(i, "3333") : "", wechat: 掷(0.5) ? (掷(0.4) ? "wx_same" : `wx_p${i}${j}`) : null, email: 掷(0.5) ? (掷(0.4) ? "same@example.com" : `p${i}${j}@example.com`) : null };
        const p = await raw.contact.create({ data: { customerId: c.id, name: `人${i}${j}`, isPrimary: j === 0, ...三 } });
        const 有行 = 掷(0.5);
        if (有行) {
          const 们: 行[] = [...(三.phone ? [["phone", 三.phone] as 行] : []), ...(三.wechat ? [["wechat", 三.wechat] as 行] : []), ...(三.email ? [["email", 三.email] as 行] : []), ...(掷(0.3) ? [["phone", `1394444${String(1000 + i * 10 + j)}`] as 行] : [])];
          let t = 0;
          for (const [kind, value] of 们) await raw.contactMethod.create({ data: { customerId: c.id, contactId: p.id, kind, value, numberKey: value, formatStatus: "ok", createdAt: new Date(1_900_000_000_000 + t++ * 1000) } });
        }
        名[p.id] = `人${i}${j}`;
        主们.push({ 家: i, 人: p.id, 号: new Set(await 人号(p.id)), 不查: new Set() });
        步.push(`  人${i}${j} ${JSON.stringify(三)} ${有行 ? "行=" + (await 人号(p.id)).join(",") : "只有老格"}`);
      }
    }
    let 态: { 并了: Map<string, string>; 合了: Map<string, string> };
    const 读态 = async () => {
      const 单 = await raw.entCustomerMerge.findMany({ where: { status: "merged" } }).then(async (x) => (x.length ? x : raw.entCustomerMerge.findMany({ where: { undoneAt: null } })));
      态 = { 并了: new Map(), 合了: new Map() };
      for (const m of 单) (家.includes(m.fromId) ? 态.并了 : 态.合了).set(m.fromId, m.id);
      return 单;
    };
    const 头 = (id: string, 单: { fromId: string; intoId: string }[]): string => { const m = 单.find((x) => x.fromId === id); return m ? 头(m.intoId, 单) : id; };
    const 核 = async (轮: string) => {
      const 单 = await 读态();
      const 在哪 = (i: number) => (态.并了.has(家[i]) ? 家[0] : 家[i]);
      const 该 = new Map<string, Set<string>>(), 不查 = new Set<string>();
      for (const z of 主们) { for (const k of z.号) { (该.get(k) ?? 该.set(k, new Set()).get(k)!).add(在哪(z.家)); } for (const k of z.不查) 不查.add(k); }
      const 错: string[] = [];
      for (const [k, 们] of 该) {
        if (不查.has(k)) continue;
        const 得 = new Set(await 一行号全公司查(prisma, 行自键(k)));
        for (const h of 们) if (!得.has(h)) 错.push(`丢 ${k} 该在${名[h]} 查到[${[...得].map((x) => 名[x])}]`);
        for (const h of 得) if (!们.has(h)) 错.push(`多 ${k} 多在${名[h]} 该在[${[...们].map((x) => 名[x])}]`);
      }
      for (const z of 主们) {
        if (!z.人) continue;
        const x = await 全人(z.人);
        const 键们 = x.contactMethods.map((m) => 键(m.kind, m.value));
        if (new Set(键们).size !== 键们.length) 错.push(`重复行 ${名[z.人]} ${键们}`);
        for (const m of x.contactMethods) if (m.customerId !== x.customerId) 错.push(`行的客户不对 ${名[z.人]}`);
        if (x.contactMethods.length && x.phone?.trim() && x.contactMethods.some((m) => m.kind === "phone") && !键们.includes(键("phone", x.phone))) 错.push(`主号指空 ${名[z.人]} ${x.phone}`);
        if (头(z.人, 单) === z.人 && x.deletedAt) 错.push(`该在的人删着 ${名[z.人]}`);
      }
      if (错.length) throw new Error(`${轮}\n${错.join("\n")}`);
    };
    await 核("起始");
    let 新 = 0;
    const 删过: { 人: string; k: string }[] = [];
    const 活人 = async () => { const 单 = await 读态(); return 主们.filter((z) => z.人 && !单.some((m) => m.fromId === z.人)); };
    const 总步 = 4 + n * 3;
    for (let s = 0; ; s++) {
      const 收尾 = s >= 总步;
      const 单 = await 读态();
      if (收尾 && !单.length) break;
      const 动 = 收尾 ? "撤" : 选(["并", "并", "合", "改", "加", "删", "撤"]);
      let 话 = "";
      if (动 === "并") {
        const 可 = 家.map((_, i) => i).filter((i) => i && !态!.并了.has(家[i]));
        if (!可.length) continue;
        const i = 选(可);
        const 人们 = (await 活人());
        const 甲人 = 人们.filter((z) => z.家 === 0), 乙人 = 人们.filter((z) => z.家 === i);
        const 目标有人 = 人们.some((z) => z.家 === i || z.家 === 0 || 态!.并了.has(家[z.家]));
        const 对 = 甲人.length && 乙人.length && 掷(0.35) ? [{ 留: 选(甲人).人!, 并: 选(乙人).人! }] : undefined;
        话 = `并 家${i}→家0${对 ? ` 同一人 ${名[对[0].并]}→${名[对[0].留]}` : ""}`; 步.push(话);
        if (!目标有人) for (const z of 主们) if (!z.人 && z.家 === i) for (const k of z.号) z.不查.add(k);
        await 并(家[0], 家[i], 对);
      } else if (动 === "合") {
        const 人们 = await 活人();
        const 在0 = 人们.filter((z) => z.家 === 0 || 态!.并了.has(家[z.家])).filter((z) => 连环 || !单.some((m) => m.intoId === z.人));
        const 留们 = 连环 ? 在0 : 在0.concat(人们.filter((z) => 单.some((m) => m.intoId === z.人) && !在0.includes(z) && (z.家 === 0 || 态!.并了.has(家[z.家]))));
        if (!在0.length || 留们.length < 2) continue;
        const b = 选(在0), a = 选(留们.filter((z) => z !== b));
        话 = `合成 ${名[b.人!]}→${名[a.人!]}`; 步.push(话);
        await 合人(a.人!, b.人!);
      } else if (动 === "撤") {
        if (!单.length) continue;
        const m = 选(单);
        话 = `撤 ${名[m.fromId]}→${名[m.intoId]}`; 步.push(话);
        const x = await 撤回合并(prisma, m.id, 乙, 走钟());
        if (!x.ok) { 步.push(`  没撤成 ${x.error}`); if (收尾 && s > 总步 + 30) throw new Error("撤不完"); continue; }
        if (x.没还原.length) 步.push(`  没还原 ${x.没还原.map((y) => y.原因).join(" | ")}`);
        // 已知：留下那位后来又合成到别人，被并那位照样给回，号两处都有
        if (x.没还原.some((y) => y.原因.includes("合成到了别的联系人"))) {
          const 已知 = new Set<string>();
          for (const z of 主们) if (z.人 === m.fromId || 家[z.家] === m.fromId) for (const k of [...z.号, ...(z.人 ? await 人号(z.人) : [])]) 已知.add(k);
          for (const z of 主们) for (const k of 已知) z.不查.add(k);
        }
        if (x.没还原.some((y) => /1\d{10}|wx_|@/.test(y.原因))) throw new Error("说明里露号");
      } else {
        const 人们 = await 活人();
        if (!人们.length) continue;
        const z = 选(人们), 现 = await 人号(z.人!);
        let 加: 行[] = [], 删: string | undefined;
        if (动 === "加") 加 = [选<行>([["email", `new${++新}@example.com`], ["phone", `139555500${String(10 + ++新)}`]])];
        if (动 === "删") { if (现.length < 2) continue; 删 = 选(现); }
        话 = `${动} ${名[z.人!]} ${删 ?? JSON.stringify(加)}`; 步.push(话);
        const x = await 存改(z.人!, 加, 删);
        if (!x.ok) { 步.push(`  没存上 ${"error" in x ? x.error : ""}`); continue; }
        for (const [k, v] of 加) z.号.add(键(k, v));
        if (删) { for (const y of 主们) y.不查.add(删); 删过.push({ 人: z.人!, k: 删 }); }
      }
      await 核(`第${s}步 ${话}`);
    }
    for (const 轮 of ["撤完", "再存"]) {
      if (轮 === "再存") for (const z of 主们) if (z.人) { const x = await 存改(z.人, []); if (!x.ok) 步.push(`再存没成 ${名[z.人]} ${"error" in x ? x.error : ""}`); }
      const 错: string[] = [];
      for (const z of 主们) {
        if (!z.人) { const d = await 档(家[z.家]); if (JSON.stringify(d) !== JSON.stringify({ whatsapp: 原档[z.家].whatsapp ?? null, wechat: 原档[z.家].wechat ?? null, email: 原档[z.家].email ?? null, alibabaId: 原档[z.家].alibabaId ?? null })) 错.push(`档案 家${z.家} ${JSON.stringify(d)}`); continue; }
        const 去 = (们: Iterable<string>) => [...们].filter((k) => !z.不查.has(k)).sort().join(",");
        const 有 = 去(await 人号(z.人)), 该 = 去(z.号);
        if (有 !== 该) 错.push(`${名[z.人]} 有 ${有} 该 ${该}`);
      }
      for (const d of 删过) if ((await 人号(d.人)).includes(d.k)) 错.push(`删过又回来 ${名[d.人]} ${d.k}`);
      const 孤 = await raw.contactMethod.count({ where: { contactId: null } }); if (孤) 错.push(`孤行 ${孤}`);
      if (错.length) throw new Error(`${轮}\n${错.join("\n")}`);
      await 核(轮);
    }
  } catch (e) {
    throw new Error(`种子${种子} ${连环 ? "连环" : ""} ${(e as Error).message}\n--- 动作\n${步.join("\n")}`);
  }
}
const 快照 = async () => JSON.stringify([await raw.contact.findMany({ orderBy: { id: "asc" }, select: { id: true, customerId: true, phone: true, email: true, wechat: true, isPrimary: true, deletedAt: true } }), await raw.contactMethod.findMany({ orderBy: { id: "asc" } }), await raw.customerExtra.findMany({ orderBy: { customerId: "asc" } }), await raw.customer.findMany({ orderBy: { id: "asc" }, select: { id: true, deletedAt: true } }), await raw.entCustomerMerge.findMany({ orderBy: { id: "asc" } })]);
const X = "13911110009";
const 人 = (客: string, name: string, x: { phone?: string; wechat?: string }) => raw.contact.create({ data: { customerId: 客, name, phone: "", ...x } });
describe("定点：同号、座机、中途失败", () => {
  it.each([["老格", false, false], ["有行", true, false], ["老格后占", false, true], ["有行后占", true, true]])("别家有同一个号，合成再撤：还给原来那位（%s）", async (_, 有行, 后占) => {
    const a = await 客户({}, false), c = await 客户({}, false);
    const p = await 人(a.id, "留", { phone: "13911110001" }), q = await 人(a.id, "并", { phone: X });
    if (有行) await 建(a.id, q.id, [["phone", X]]);
    if (!后占) await 人(c.id, "三", { phone: X });
    const m = await 合人(p.id, q.id);
    if (后占) await 人(c.id, "三", { phone: X });
    expect(await 撤(m)).toEqual([]);
    await 都在([["phone", X, a.id, c.id]]);
    expect([await 人号(q.id), (await 读(q.id)).phone, await 人号(p.id)]).toEqual([[键("phone", X)], X, [键("phone", "13911110001")]]);
    await 存(q.id);
    await 都在([["phone", X, a.id, c.id]]);
  });
  it.each([[false], [true]])("别家有同一个号，只撤合并：照样写回（有号码行 = %s）", async (有行) => {
    const a = await 客户({}), b = await 客户({ wechat: "wx_b" }, false), c = await 客户({}, false);
    const q = await 人(b.id, "并", { phone: X }); if (有行) await 建(b.id, q.id, [["phone", X]]);
    const m = await 并(a.id, b.id); await 人(c.id, "三", { phone: X, wechat: "wx_b" });
    await 撤(m);
    await 都在([["phone", X, b.id, c.id], ["wechat", "wx_b", b.id, c.id]]);
  });
  it("座机和原样", async () => {
    const a = await 客户({}, false), b = await 客户({ whatsapp: "+8613911110008", email: "b@example.com" }, false);
    const p = await 人(a.id, "留", {}), q = await 人(b.id, "并", { phone: X });
    const 时 = new Date(1_800_000_000_000);
    await raw.contactMethod.create({ data: { customerId: a.id, contactId: p.id, kind: "landline", value: "02011112222", numberKey: "02011112222", formatStatus: "ok", region: "广东", createdAt: 时 } });
    await raw.contactMethod.create({ data: { customerId: b.id, contactId: q.id, kind: "phone", value: X, numberKey: X, formatStatus: "bad", region: "编造地", createdAt: 时 } });
    const 前 = JSON.parse(await 快照()).slice(0, 4);
    const m = await 并(a.id, b.id);
    expect((await 读(p.id)).phone || "", "合并后电话格").toBe("");
    expect(await 撤(m)).toEqual([]);
    expect(JSON.parse(await 快照()).slice(0, 4)).toEqual(前);
  });
  it.each([["合并", "INSERT"], ["撤回", "UPDATE"]])("中途失败 %s", async (哪, 动) => {
    const a = await 客户(甲号), b = await 客户(乙号);
    const m = 哪 === "撤回" ? await 并(a.id, b.id) : "";
    const 前 = await 快照();
    await raw.$executeRawUnsafe(`CREATE TRIGGER boom_t1469 BEFORE ${动} ON EntCustomerMerge BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    let 败 = false;
    try { await (哪 === "撤回" ? 撤(m) : 并(a.id, b.id)); } catch { 败 = true; } finally { await raw.$executeRawUnsafe("DROP TRIGGER boom_t1469"); }
    expect(败).toBe(true);
    expect(await 快照()).toBe(前);
  });
});

describe("定点：那位不在原处、留下那家没有联系人", () => {
  it.each([["老格", false], ["有行", true]])("合成后号从留下那位名下删掉、别家录了：不硬还原，写明（%s）", async (_, 有行) => {
    const a = await 客户({}, false), c = await 客户({}, false);
    const p = await 人(a.id, "留", { phone: "13911110001" }), q = await 人(a.id, "并", { phone: X });
    if (有行) await 建(a.id, q.id, [["phone", X]]);
    const m = await 合人(p.id, q.id);
    expect((await 存改(p.id, [], 键("phone", X))).ok).toBe(true);
    await 人(c.id, "三", { phone: X });
    expect((await 撤(m)).map((x) => x.原因)).toEqual(["这个号现在是别的客户的号码，没放回去，留空了"]);
    await 都在([["phone", X, c.id]]);
    expect(await 人号(q.id)).toEqual([]);
  });
  it.each([["老格", false], ["有行", true]])("合成后留下那位彻底删除、号还挂在客户上：别家有同号也还给原来那位（%s）", async (_, 有行) => {
    const a = await 客户({}, false), c = await 客户({}, false);
    const p = await 人(a.id, "留", { phone: "13911110001" }), q = await 人(a.id, "并", { phone: X });
    if (有行) await 建(a.id, q.id, [["phone", X]]);
    const m = await 合人(p.id, q.id);
    await raw.contact.delete({ where: { id: p.id } });
    await 人(c.id, "三", { phone: X });
    await 撤(m);
    await 都在([["phone", X, a.id, c.id]]);
    expect(await 人号(q.id)).toEqual([键("phone", X)]);
  });
  it.each(["已转走", "已删"])("合并后被并那家的人%s再撤：不报错，号跟着他，留下那家不留", async (哪) => {
    const a = await 客户({}), b = await 客户({}, false), c = await 客户({}, false);
    const q = await 人(b.id, "并", { phone: X }); await 建(b.id, q.id, [["phone", X]]);
    const m = await 并(a.id, b.id);
    if (哪 === "已转走") {
      await raw.contact.update({ where: { id: q.id }, data: { customerId: c.id } });
      await raw.contactMethod.updateMany({ where: { contactId: q.id }, data: { customerId: c.id } });
    } else await raw.contact.update({ where: { id: q.id }, data: { deletedAt: 走钟() } });
    await 撤(m);
    if (哪 === "已删") {
      expect((await raw.contact.findUniqueOrThrow({ where: { id: q.id } })).deletedAt).not.toBeNull();
      await raw.contact.update({ where: { id: q.id }, data: { deletedAt: null } });
    }
    await 都在([["phone", X, 哪 === "已转走" ? c.id : b.id]]);
    expect(await 人号(q.id)).toEqual([键("phone", X)]);
  });
  it("留下那家没有联系人：先撤第一单再撤第二单，每步号都在该在的那家", async () => {
    const a = await 客户({}, false), b = await 客户(甲号), c = await 客户(乙号);
    const 一 = await 并(a.id, b.id), 二 = await 并(a.id, c.id);
    const 查 = (甲家: string, 乙家: string) => 都在([["wechat", 甲号.wechat!, 甲家], ["email", 甲号.email!, 甲家], ["wechat", 乙号.wechat!, 乙家], ["email", 乙号.email!, 乙家]]);
    await 查(a.id, a.id);
    await 撤(一); await 查(b.id, a.id);
    await 撤(二); await 查(b.id, c.id);
    expect([await 档(a.id), await 档(b.id), await 档(c.id)]).toEqual([空, 甲号, 乙号]);
  });
});
/** 种子挑过：含从前红过的 113、134、147、165、168、170、175、504、509、517、525、529 */
describe("随机：并、合成、改、加、删、撤任意先后，每步号都在该在的那家", () => {
  it.each([...Array.from({ length: 20 }, (_, i) => i + 101), 134, 147, 165, 168, 170, 175])("不连环 %i", (s) => 跑(s, false), 60_000);
  it.each([...Array.from({ length: 10 }, (_, i) => i + 501), 517, 525, 529, 530])("连环 %i", (s) => 跑(s, true), 60_000);
});
