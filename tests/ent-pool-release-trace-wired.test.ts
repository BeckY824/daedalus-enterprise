/**
 * 放回留痕接上真入口（E-628 四、E-615 一），真走 saveContact / 放进公海 / 放回项目公海，断言库里的日志：
 *   - 原负责人改了联系人后，管理员放回 → 客户上留一行：代放回 + 标记；客户和项目分开数进摘要
 *   - 窗口正好 120 秒算在内、121 秒不算（直接给 记放回留痕 传「现在」）
 *   - 删联系人、移出联系人后放回 → 打标；没改点保存 → 不打标、也不写「改前」
 *   - 设为主号、改仅项目联系人都带「改前」，放回时认得
 *   - 放回项目公海：留痕写在项目上，项目历史页看得到；原因过字典
 *   - 表单没带号码几行、库里有子表号码：保存不记假的号码改动
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 每日上限设置键 } from "@/lib/enterprise/release-cap";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 放进公海, 退回原因选项, 批准放回 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海 } from "@/app/(app)/projects/actions";
import { saveContact, deleteContact, detachContact } from "@/app/(app)/customers/[id]/actions";
import { 设为主号, 解除挂靠, 换主客户 } from "@/app/(app)/customers/[id]/contact-link-actions";
import { 记放回留痕, 标记改联系人, 放回留痕字段 } from "@/lib/enterprise/pool-release-trace";
import { 项目历史页 } from "@/app/(app)/customers/[id]/history-data";
import { beijingDay } from "@/lib/business-clock";
import { saveBusiness, getBusiness } from "@/lib/business";

type 人 = { id: string; name: string; role: string };
let 总管: 人;
let 上级: 人;
let 乙: 人;

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 号 = () => `139${String(++序号).padStart(8, "0")}`;
const 客户 = async (ownerId: string, name: string) => {
  const c = await raw.customer.create({ data: { name, phone: "", salesOwnerId: ownerId } });
  const p = await raw.contact.create({ data: { name: `${name}联系人`, phone: 号(), position: "采购", isPrimary: true, customerId: c.id } });
  await raw.contactCustomer.create({ data: { contactId: p.id, customerId: c.id } });
  return { c: c.id, 人: p.id };
};
const 项目 = async (ownerId: string, customerId: string, name: string) => (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId } })).id;
const 原因 = async () => (await 退回原因选项())[0];
const 日志们 = (entity: string, entityId: string) => raw.auditLog.findMany({ where: { entity, entityId }, orderBy: { at: "asc" } });
const 标们 = async (entity: string, id: string) => (await 日志们(entity, id)).filter((l) => l.detail?.includes(标记改联系人));
/** 乙把联系人改个职位（带版本、不动号码） */
const 乙改 = async (客: { c: string; 人: string }, 位: string) => {
  const 旧 = await raw.contact.findUniqueOrThrow({ where: { id: 客.人 } });
  return 以(乙, () => saveContact({ id: 客.人, customerId: 客.c, name: 旧.name, position: 位, phone: 旧.phone ?? "", email: "", wechat: "", isPrimary: true, remark: null }));
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(每日上限设置键, 20); // E-984：默认不限、不挂审批；本文件的审批用例靠垫满 20 条走限额路径，把每日上限设回 20（同 ent-release-cap20 的做法）
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr");
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: JSON.stringify(true) }, create: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("放进公海接上留痕", () => {
  it("原负责人改了联系人，管理员放回：客户上留代放回 + 标记；操作日志摘要客户、项目分开数", async () => {
    const k = await 客户(乙.id, "放回甲");
    const p = await 项目(乙.id, k.c, "放回甲的项目");
    expect((await 乙改(k, "总监")).ok).toBe(true);
    const 选 = await 原因();
    const r = await 以(总管, () => 放进公海([k.c], 选));
    expect(r).toMatchObject({ ok: true, updated: 1 });
    const 客户行 = (await 日志们("Customer", k.c)).find((l) => l.detail?.includes(放回留痕字段));
    expect(客户行).toBeTruthy();
    expect(客户行!.userId).toBe(总管.id);
    const 明细 = JSON.parse(客户行!.detail!) as { 字段: string; 新值: string }[];
    expect(明细.map((x) => x.字段)).toEqual(expect.arrayContaining(["代退回", "退回原因", "标记"]));
    expect(明细.find((x) => x.字段 === "退回原因")?.新值).toBe(选);
    expect(明细.find((x) => x.字段 === "标记")?.新值).toBe(标记改联系人);
    // 跟着进公海的项目也留一行（同一个客户的联系人改动）
    expect((await 标们("Project", p)).length).toBe(1);
    const 主 = (await raw.auditLog.findMany({ where: { action: "pool" } })).at(-1)!;
    expect(主.summary).toContain("其中");
    expect(主.summary).toMatch(/客户 1 条/);
    expect(主.summary).toMatch(/项目 1 条/);
  });

  it("没改联系人、自己放自己的：不留痕", async () => {
    const k = await 客户(乙.id, "放回乙");
    expect(await 以(乙, async () => 放进公海([k.c], await 原因()))).toMatchObject({ ok: true, updated: 1 });
    expect((await 日志们("Customer", k.c)).filter((l) => l.detail?.includes(放回留痕字段))).toHaveLength(0);
  });
});

describe("放回项目公海接上留痕", () => {
  it("原负责人改了联系人后自己放回项目：项目上打标记，项目历史页看得到；原因走字典", async () => {
    const k = await 客户(乙.id, "项目放回");
    const p = await 项目(乙.id, k.c, "项目放回的项目");
    await 乙改(k, "经理");
    const 选 = await 原因();
    const r = await 以(乙, () => 放回项目公海(p, 选));
    expect(r.ok).toBe(true);
    const 行 = (await 日志们("Project", p)).filter((l) => l.detail?.includes(放回留痕字段));
    expect(行).toHaveLength(1);
    const 明细 = JSON.parse(行[0].detail!) as { 字段: string; 新值: string }[];
    expect(明细.find((x) => x.字段 === "退回原因")?.新值).toBe(选);
    expect(明细.find((x) => x.字段 === "标记")?.新值).toBe(标记改联系人);
    // 项目历史页：放回留痕这一种读进来，别的 Project update（「放回线索公海」那条）不当留痕
    const 页 = await 以(总管, () => 项目历史页(p, ((x: string | null) => x) as never));
    const 文们 = 页.行们.flatMap((x) => (x.种 === "事件" ? [x.事件] : x.事件们));
    const 留痕 = 文们.filter((e) => e.文.includes(标记改联系人));
    expect(留痕).toHaveLength(1);
    expect(留痕[0].标).toBe("公海");
  });

  it("改字前的旧留痕（放回公海 / 代放回 / 放回原因 / 旧标记）：历史页仍认得出，字照原样（T-0947）", async () => {
    const k = await 客户(乙.id, "旧留痕");
    const p = await 项目(乙.id, k.c, "旧留痕的项目");
    const 旧摘要 = "改联系人后 2 分钟内放回：甲 代 乙 放回公海「旧留痕的项目」";
    await prisma.auditLog.create({ data: { userId: 总管.id, userName: "总管", action: "update", entity: "Project", entityId: p, summary: 旧摘要, detail: JSON.stringify([
      { 字段: "放回公海", 原值: "负责人 乙", 新值: "公海" }, { 字段: "代放回", 原值: "原负责人 乙", 新值: "操作人 甲" },
      { 字段: "放回原因", 原值: "（空）", 新值: "客户要求" }, { 字段: "标记", 原值: "（空）", 新值: "改联系人后 2 分钟内放回" },
    ]) } });
    const 页 = await 以(总管, () => 项目历史页(p, ((x: string | null) => x) as never));
    const 事 = 页.行们.flatMap((x) => (x.种 === "事件" ? [x.事件] : x.事件们)).filter((e) => e.文 === 旧摘要);
    expect(事).toHaveLength(1);
    expect(事[0].标).toBe("公海");
    expect(JSON.stringify(事[0].因)).toContain("放回原因");
    expect(JSON.stringify(事[0].因)).not.toContain("放回公海：");
  });

  it("字典外的原因：放回被拦，不留痕", async () => {
    const k = await 客户(乙.id, "错原因");
    const p = await 项目(乙.id, k.c, "错原因的项目");
    const r = await 以(乙, () => 放回项目公海(p, "字典里没有的原因"));
    expect(r.ok).toBe(false);
    expect((await 日志们("Project", p)).filter((l) => l.detail?.includes(放回留痕字段))).toHaveLength(0);
  });
});

describe("E-612 放回审批通过后也留痕", () => {
  const 垫满 = () => raw.entReleaseCap.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ userId: 乙.id, day: beijingDay(new Date()), kind: "customer", targetId: `垫-${i}`, status: "已放回" })) });

  it("项目：乙改联系人后放回挂审批，上级批准执行放回 → 项目上写放回留痕（标记 + 原因）", async () => {
    await 垫满();
    const k = await 客户(乙.id, "审批项目");
    const p = await 项目(乙.id, k.c, "审批项目的项目");
    await 乙改(k, "经理");
    const 选 = await 原因();
    expect(await 以(乙, () => 放回项目公海(p, 选))).toMatchObject({ ok: false, 待审批: true });
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: p, status: "待审批" } }))!;
    expect(await 以(上级, () => 批准放回([行.id]))).toMatchObject({ ok: true, 批了: 1 });
    const 留 = (await 日志们("Project", p)).filter((l) => l.detail?.includes(放回留痕字段));
    expect(留).toHaveLength(1);
    const 明细 = JSON.parse(留[0].detail!) as { 字段: string; 新值: string }[];
    expect(明细.find((x) => x.字段 === "标记")?.新值).toBe(标记改联系人);
    expect(明细.find((x) => x.字段 === "退回原因")?.新值).toBe(选);
  });

  it("项目：没改过联系人、原负责人自己放 → 批准后不留痕（和直接放回一致）", async () => {
    await 垫满();
    const k = await 客户(乙.id, "审批项目无改");
    const p = await 项目(乙.id, k.c, "审批项目无改的项目");
    await 以(乙, () => 放回项目公海(p));
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: p, status: "待审批" } }))!;
    await 以(上级, () => 批准放回([行.id]));
    expect((await 日志们("Project", p)).filter((l) => l.detail?.includes(放回留痕字段))).toHaveLength(0);
  });

  it("客户：乙改联系人后放回挂审批，批准后客户上写放回留痕", async () => {
    await 垫满();
    const k = await 客户(乙.id, "审批客户");
    await 乙改(k, "经理");
    await 以(乙, async () => 放进公海([k.c], await 原因()));
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: k.c, status: "待审批" } }))!;
    expect(await 以(上级, () => 批准放回([行.id]))).toMatchObject({ ok: true, 批了: 1 });
    expect((await 日志们("Customer", k.c)).filter((l) => l.detail?.includes(放回留痕字段))).toHaveLength(1);
  });
});

describe("2 分钟窗口与各种改法", () => {
  const 放 = (k: { c: string }, 现在: Date) => 以(总管, () => 记放回留痕(总管, [{ 类: "Customer", id: k.c, 客户id: k.c, 原负责人: 乙.id }], null, 现在));

  it("正好 120 秒算在内，121 秒不算", async () => {
    const k = await 客户(乙.id, "窗口");
    const 现在 = new Date();
    await raw.auditLog.create({ data: { userId: 乙.id, userName: "销售乙", action: "update", entity: "Contact", entityId: k.人, at: new Date(+现在 - 120_000), summary: "改", detail: JSON.stringify({ 改前: { 联系方式: "a" }, 改后: { 联系方式: "b" } }) } });
    await 放(k, 现在);
    expect(await 标们("Customer", k.c)).toHaveLength(1);
    await raw.auditLog.deleteMany({ where: { entity: "Customer", entityId: k.c } });
    await 放(k, new Date(+现在 + 1000)); // 这次那条日志已是 121 秒前
    expect(await 标们("Customer", k.c)).toHaveLength(0);
  });

  it("解除挂靠后放回：打标", async () => {
    const k = await 客户(乙.id, "解挂");
    const 他 = await 客户(乙.id, "挂靠方");
    const 链 = await raw.contactCustomer.create({ data: { contactId: 他.人, customerId: k.c } });
    expect((await 以(乙, () => 解除挂靠(链.id))).ok).toBe(true);
    await 放(k, new Date());
    expect(await 标们("Customer", k.c)).toHaveLength(1);
  });

  it("换主客户后放回原客户：打标（日志在新客户上，靠 原主客户id 认）", async () => {
    const k = await 客户(乙.id, "原主");
    const 新 = await 客户(乙.id, "新主");
    const r = await 以(乙, () => 换主客户(k.人, 新.c));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    await 放(k, new Date());
    expect(await 标们("Customer", k.c)).toHaveLength(1);
  });

  it("删联系人后放回：打标", async () => {
    const k = await 客户(乙.id, "删人");
    const 另 = await raw.contact.create({ data: { name: "另一位", phone: 号(), customerId: k.c } });
    await raw.contactCustomer.create({ data: { contactId: 另.id, customerId: k.c } });
    expect((await 以(乙, () => deleteContact(另.id))).ok).toBe(true);
    await 放(k, new Date());
    expect(await 标们("Customer", k.c)).toHaveLength(1);
  });

  it("移出联系人后放回：打标", async () => {
    const k = await 客户(乙.id, "移出人");
    const 另 = await raw.contact.create({ data: { name: "另一位", phone: 号(), customerId: k.c } });
    await raw.contactCustomer.create({ data: { contactId: 另.id, customerId: k.c } });
    expect((await 以(乙, () => detachContact(另.id))).ok).toBe(true);
    await 放(k, new Date());
    expect(await 标们("Customer", k.c)).toHaveLength(1);
  });

  it("原负责人改了联系人，管理员放回：打标；没改点保存：不打标、不写「改前」", async () => {
    const k = await 客户(乙.id, "改与没改");
    const 旧 = await raw.contact.findUniqueOrThrow({ where: { id: k.人 } });
    // 原样保存
    expect((await 乙改(k, "采购")).ok).toBe(true);
    const 联系人日志 = (await 日志们("Contact", k.人)).filter((l) => l.action === "update");
    expect(联系人日志).toHaveLength(1);
    expect(联系人日志[0].detail).not.toContain("改前");
    await 放(k, new Date());
    expect(await 标们("Customer", k.c)).toHaveLength(0);
    // 真改
    await 乙改(k, "总监");
    await 放(k, new Date());
    expect(await 标们("Customer", k.c)).toHaveLength(1);
    expect(旧.position).toBe("采购");
  });

  it("设为主号：带改前，放回时认得", async () => {
    const k = await 客户(乙.id, "主号");
    await raw.contactMethod.create({ data: { customerId: k.c, contactId: k.人, kind: "phone", value: "13912340000", numberKey: "13912340000", formatStatus: "ok" } });
    const m = await raw.contactMethod.findFirstOrThrow({ where: { contactId: k.人, value: "13912340000" } });
    const r = await 以(乙, () => 设为主号(k.人, m.id));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    const 日 = (await 日志们("Contact", k.人)).filter((l) => l.action === "update");
    expect(日.length).toBe(1);
    expect(JSON.parse(日[0].detail!).改前.联系方式).toContain("主号");
    await 放(k, new Date());
    expect(await 标们("Customer", k.c)).toHaveLength(1);
  });
});

describe("改联系人不记假的号码改动", () => {
  it("库里有号码子表、表单没带号码几行：号码没动就不在客户上记联系号码改动", async () => {
    const k = await 客户(乙.id, "假改动");
    const 旧 = await raw.contact.findUniqueOrThrow({ where: { id: k.人 } });
    await raw.contactMethod.create({ data: { customerId: k.c, contactId: k.人, kind: "phone", value: 旧.phone!, numberKey: 旧.phone!, formatStatus: "ok" } });
    await raw.contactMethod.create({ data: { customerId: k.c, contactId: k.人, kind: "phone", value: "13955550000", numberKey: "13955550000", formatStatus: "ok" } });
    await 乙改(k, "总监");
    expect((await 日志们("Customer", k.c)).filter((l) => l.summary.includes("联系号码"))).toHaveLength(0);
    const 日 = (await 日志们("Contact", k.人)).filter((l) => l.action === "update").map((l) => JSON.parse(l.detail!));
    expect(日).toHaveLength(1);
    expect(日[0].改前.联系方式).toBe(日[0].改后.联系方式);
    expect(日[0].改前.职位).toBe("采购");
    expect(日[0].改后.职位).toBe("总监");
  });
});
