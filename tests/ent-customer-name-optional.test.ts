/**
 * 企业版客户名称选填（11-19 用户：「新增客户里面：客户名称设为不必填。这个包括 AI 录入什么都是一样的，找到所有入口进行统一」）。
 *
 *   建档：saveCustomer（新建弹窗 / 建档向导 / 只建客户都落到这里）空名照存空串、照样取客户编号；只有空格的当没填；非企业版照旧必填
 *   就地改：资料卡全称能清空（patchCustomer）
 *   E-1033（12-08）起页面上新建客户名称必填：saveCustomer / 建档向导 / 只建客户 / AI 建档卡落库 / 线索转客户空名被拒；编辑老空名客户、导入不受影响。下面显示兜底各组用「老空名客户」（库里原有的）
 *   粘贴切人导入（首页粘一段 → 导入抽屉）：企业版没名称的行照导；跟进导出、背调「像你的老客户」叫显名
 *   全称灰字（PR-7 摘来）：没填 → 怎么显示；像人名 → 提醒（灰字本身不拦，存的时候按三档判：tests/ent-t0724-*.test.ts）；名称框提示统一「单位名称，必填」
 *   粘贴切人导入的对列（企业版）：「联系人 / 姓名」列落主要联系人、只认明确的单位名称进全称（P-抬头-13）；桌面端映射不动
 *   显示兜底：客户显名 = 简称 → 全称 → 客户编号（回填前短号），永远不空；日志不出空引号；潜客培育项目名不空；分给你通知不因名字空被吞
 *   查重：空名不参与按名字的查重——两位都没名字、号码不同的客户互不相撞；导入查重索引里空名不建键
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "tester-id", name: "测试员", email: "t", role: "ADMIN", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveCustomer, patchCustomer } from "@/app/(app)/customers/actions";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { buildProposal, missingFields } from "@/lib/agent/proposals";
import { SCHEMAS } from "@/lib/agent/schemas";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 客户名查重, 名撞说法 } from "@/lib/enterprise/dupe-ledger";
import { 读导入查重索引 } from "@/lib/enterprise-import/dedup";
import { 撞已有客户 } from "@/lib/enterprise-import/clean";
import { 客户显名, 客户引, 全称或显名, 客户抬头 } from "@/lib/enterprise/customer-title";
import { 分给你通知 } from "@/lib/enterprise/notice-sources";
import { 全称像人名, 全称提示, 没填全称提示, 像人名提示, 新建客户名必填话 } from "@/lib/enterprise/fullname-hint";
import { 摊开 } from "@/lib/import/plan";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { 执行导入, 撤销批次 } from "@/app/(app)/customers/import-actions";
import { 清空暂存 } from "@/lib/import/staging";
import { 导出客户 } from "@/app/(app)/customers/export-action";
import { 老客户清单 } from "@/lib/research/similar";

let 销售: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  mocks.user = { id: "tester-id", name: "测试员", email: "t", role: "ADMIN", title: "" };
  await prisma.user.create({ data: { id: "tester-id", email: "t@t", name: "测试员", role: "ADMIN", password: "x" } });
  销售 = (await prisma.user.create({ data: { email: "s@t", name: "销售乙", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: "tester-id", bizRole: "sales" }, { userId: 销售, bizRole: "sales" }] });
  await prisma.channel.create({ data: { name: "展会", channelOwnerId: "tester-id" } });
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(() => prisma.$disconnect());

/** 库里本来就有的空名客户（11-19 选填期建的 / 导入进来的）：页面新建口 12-08 起不让建了，直接落库造一位，再走各处「没名客户」的显示兜底 */
const 建老空名客户 = async (改: Record<string, unknown> = {}) => {
  const r = await 新建({ name: "占位", ...改 });
  if (!r.ok) return r;
  await prisma.customer.update({ where: { id: r.id! }, data: { name: "" } });
  return r;
};

const 新建 = (改: Record<string, unknown> = {}) =>
  saveCustomer({
    name: "", phone: "13800000001", school: null, grade: null, major: null,
    followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
    salesOwnerId: "tester-id", channelId: null, referrerCustomerId: null,
    ...改,
    企业资料: { bizLine: "内贸", ...((改.企业资料 as object | undefined) ?? {}) },
  } as Parameters<typeof saveCustomer>[0]);

describe("显示兜底：客户显名 / 全称或显名 / 客户引", () => {
  const 空 = { id: "cmabcdefghij123456", name: "", shortName: null, customerNo: 12 };
  it("简称 → 全称 → 客户编号，永远不空；不拿别的东西兜", () => {
    expect(客户显名({ ...空, shortName: "华东", name: "华东展具有限公司" })).toBe("华东");
    expect(客户显名({ ...空, name: "华东展具有限公司" })).toBe("华东展具有限公司");
    expect(客户显名(空)).toBe("NO.00012");
    expect(客户显名({ ...空, name: "   ", customerNo: null })).toBe("#123456");
  });
  it("项目默认名：有全称照旧用全称（不改老规矩），空着才兜简称 / 编号", () => {
    expect(全称或显名({ ...空, shortName: "华东", name: "华东展具有限公司" })).toBe("华东展具有限公司");
    expect(全称或显名({ ...空, shortName: "华东" })).toBe("华东");
    expect(全称或显名(空)).toBe("NO.00012");
  });
  it("日志引号里不空；抬头全空时是客户编号（P-抬头-09）", () => {
    expect(客户引(空)).toBe("「NO.00012」");
    expect(客户抬头(空)).toBe("NO.00012");
  });
});

describe("新建：企业版名称必填（E-1033，12-08 取代 11-19 选填；导入不在此列）", () => {
  it("空名、只有空格、零宽字符都被拒，报「请填写客户名称」，不建客户、不建项目", async () => {
    for (const name of ["", "   ", "\u200b\u200b"]) {
      expect(await 新建({ name })).toEqual({ ok: false, error: 新建客户名必填话 });
    }
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);
  });

  it("有名字能建，存原名，日志里有名字", async () => {
    const r = await 新建({ name: "华东展具", phone: "13800000002" });
    expect(r).toMatchObject({ ok: true });
    const 们 = await prisma.customer.findMany();
    expect(们.map((c) => c.name)).toEqual(["华东展具"]);
    expect(们[0].customerNo).not.toBeNull();
    const 日志 = await prisma.auditLog.findMany({ where: { entity: "Customer", action: "create" } });
    expect(日志.length).toBe(1);
    expect(日志[0].summary).toContain("华东展具");
  });

  it("编辑已有空名客户不强制补名（只管新建）：改别的格照存，名字仍是空", async () => {
    const r0 = await 建老空名客户({ phone: "13800000011" });
    if (!r0.ok) throw new Error(r0.error);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: r0.id! } });
    const r = await 新建({ id: c.id, name: "", phone: c.phone, remark: "改了备注", updatedAt: c.updatedAt.toISOString(), base: null });
    expect(r).toMatchObject({ ok: true });
    const 后 = await prisma.customer.findUniqueOrThrow({ where: { id: c.id } });
    expect(后.name).toBe("");
    expect(后.remark).toBe("改了备注");
  });

  it("编辑时原来有名字的不许清空；原来就空名的留空照过；新建空名照拒（T-0307）", async () => {
    const r0 = await 新建({ name: "华东展具", phone: "13800000012" });
    if (!r0.ok) throw new Error(r0.error);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: r0.id! } });
    for (const name of ["", "   "]) {
      expect(await 新建({ id: c.id, name, phone: c.phone, updatedAt: c.updatedAt.toISOString(), base: null })).toEqual({ ok: false, error: 新建客户名必填话 });
    }
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).name).toBe("华东展具");
    const r1 = await 建老空名客户({ phone: "13800000013" });
    if (!r1.ok) throw new Error(r1.error);
    const e = await prisma.customer.findUniqueOrThrow({ where: { id: r1.id! } });
    expect(await 新建({ id: e.id, name: "", phone: e.phone, remark: "留空照过", updatedAt: e.updatedAt.toISOString(), base: null })).toMatchObject({ ok: true });
    expect(await 新建({ name: "", phone: "13800000014" })).toEqual({ ok: false, error: 新建客户名必填话 });
  });

  it("有名字的照旧按名字查重（同名挡下）", async () => {
    expect(await 新建({ name: "华东展具", phone: "13800000021", salesOwnerId: 销售 })).toMatchObject({ ok: true });
    mocks.user = { ...mocks.user, id: "tester-id" };
    const r = await 新建({ name: "华东展具", phone: "13800000022" });
    expect(r.ok).toBe(false);
  });

  it("非企业版照旧必填", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 新建({ phone: "13800000031" })).toEqual({ ok: false, error: "请填写姓名" });
  });

  it("建档向导 / 只建客户：空名同样被拒，整笔不留", async () => {
    const { 建档向导, 建档只建客户: 只建客户 } = await import("@/app/(app)/projects/actions");
    const 客户 = { name: "  ", phone: "13800000041", bizLine: "内贸" };
    const a = await 建档向导({ 客户, 联系人: { name: "", phone: "13800000041" }, 项目: { name: "x", amount: 0, currency: "CNY", ownerId: "tester-id" }, 跟进: { type: "PHONE", content: "聊了", 节点: "潜客培育" } } as never);
    expect(a).toMatchObject({ ok: false, error: 新建客户名必填话 });
    const b = await 只建客户({ 客户, 联系人: { name: "", phone: "13800000041" } } as never);
    expect(b).toMatchObject({ ok: false, error: 新建客户名必填话 });
    expect(await prisma.customer.count()).toBe(0);
  });

  it("线索转客户（企业版）：线索没名字拒，线索状态不变", async () => {
    // 只用项目时老线索入口整个挡着；转化走的是项目模式关着的老路
    await setSetting("business", { projectMode: false });
    invalidateSettingsCache();
    const { convertLead } = await import("@/app/(app)/leads/actions");
    const lead = await prisma.lead.create({ data: { name: "  ", phone: "13800000051", ownerId: "tester-id", status: "待跟进" } });
    const r = await convertLead(lead.id);
    expect(r).toMatchObject({ ok: false });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("待跟进");
    expect(await prisma.customer.count()).toBe(0);
  });
});

describe("就地改全称：有名字的不许清空（T-0353），老空名的照旧", () => {
  it("清空被拒并给「客户名称必填」，库里名字不动；原来就空名的补名、再留空都行", async () => {
    const r = await 新建({ name: "华东展具", phone: "13800000041" });
    if (!r.ok) throw new Error(r.error);
    const id = r.id!;
    expect(await patchCustomer(id, "name", "")).toEqual({ ok: false, error: 新建客户名必填话 });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).name).toBe("华东展具");
    // 老空名客户：补名、日志按编号叫，不出「」
    await prisma.customer.update({ where: { id }, data: { name: "" } });
    expect(await patchCustomer(id, "name", "")).toMatchObject({ ok: true });
    expect(await patchCustomer(id, "name", "华东展具二号")).toMatchObject({ ok: true });
    const c = await prisma.customer.findUniqueOrThrow({ where: { id } });
    const l2 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Customer", action: "update", entityId: id }, orderBy: { at: "desc" } });
    expect(l2.summary).not.toContain("「」");
    expect(c.name).toBe("华东展具二号");
    expect(l2.summary).toContain("修改客户");
  });
  it("简称清空生效（单格入口；整表入口见 ent-full-fields）", async () => {
    const r = await 新建({ name: "华东展具", phone: "13800000042", 企业资料: { shortName: "东展" } } as never);
    if (!r.ok) throw new Error(r.error);
    const id = r.id!;
    expect(await patchCustomer(id, "shortName", "")).toMatchObject({ ok: true });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).shortName).toBeNull();
  });
});

describe("查重：空名不互撞", () => {
  it("客户名查重：空名直接不查；库里有空名客户，有名字的新客户也撞不上它们", async () => {
    await 建老空名客户({ phone: "13800000051" });
    await 建老空名客户({ phone: "13800000052", salesOwnerId: 销售 });
    expect(await 客户名查重("tester-id", null, "", null)).toBeNull();
    expect(await 客户名查重("tester-id", null, "   ", null)).toBeNull();
    expect(await 客户名查重(销售, null, "华东展具", null)).toBeNull();
  });

  it("导入查重：空名不建名字键；空名行只按号比，号不同不算撞", async () => {
    await 建老空名客户({ phone: "13800000061" });
    const 索引 = await 读导入查重索引();
    expect([...索引.客户名.keys()]).not.toContain("");
    expect(撞已有客户(索引, "", ["13800000062"])).toBeNull();
    expect(撞已有客户(索引, "", ["13800000061"])).not.toBeNull();
  });
});

describe("通知：名字空着照发，叫显名", () => {
  it("分给你通知：空名客户不再被吞掉，标题里是客户编号", async () => {
    const r = await 建老空名客户({ phone: "13800000071" });
    if (!r.ok) throw new Error(r.error);
    await 分给你通知({ id: "tester-id", name: "测试员" }, 销售, [r.id!]);
    const n = await prisma.entNotice.findMany({ where: { userId: 销售, kind: "分配" } });
    expect(n.length).toBe(1);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: r.id! } });
    expect(n[0].title).toContain(客户显名(c));
  });
});

describe("AI 建档卡：名称必填（E-1033）", () => {
  const 企建档 = { 只用项目: true, 要下一步: false, 企业: { 有分配方式: true, 节点们: ["潜客培育", "线索验证"] } } as const;
  const 卡 = (补: Record<string, unknown> = {}) => ({
    id: "t1", kind: "add_lead" as const, customerId: "", customerName: "", reason: "测试",
    name: "", contact: "", phone: "", source: "展会", status: "待跟进", remark: "",
    分配方式: 4, 业务线: "内贸", 节点: "潜客培育", 联系方式: [{ kind: "phone", value: "13800000081" }], ...补,
  });

  it("工具参数不再把 name 列为必填；只给号码也能出卡", () => {
    expect(SCHEMAS.propose_lead.required).not.toContain("name");
    const r = buildProposal("x", "add_lead", { id: "", name: "" }, { reason: "测试", numbers: [{ type: "手机", value: "13800000081" }] }, DEFAULT_BUSINESS);
    expect(r.ok).toBe(true);
  });

  it("名称空着算缺项（卡上「确认」灰、旁边说客户名称）；填了就不缺", () => {
    expect(missingFields(卡() as never, undefined, 企建档)).toContain("客户名称");
    expect(missingFields(卡({ name: "编的展具厂" }) as never, undefined, 企建档)).not.toContain("客户名称");
  });

  it("名称空着直接确认（绕过卡上的灰键）：落库被拒，不建客户、不建项目", async () => {
    const r = await applyProposal(卡({ contact: "张伟" }) as never);
    expect(r.ok).toBe(false);
    expect((r as { error?: string }).error).toContain("客户名称");
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);
  });

  it("填了名称：项目名照旧用卡上的名称", async () => {
    expect(await applyProposal(卡({ name: "编的展具厂" }) as never)).toMatchObject({ ok: true });
    expect((await prisma.project.findMany()).map((p) => p.name)).toContain("编的展具厂");
  });
});

describe("全称灰字（PR-7 fullname-hint 摘来，纯函数）", () => {
  it("像人名：常见姓两三个字、称呼、英文人名、老补名「姓名｜国家」", () => {
    for (const x of ["张伟", "欧阳娜娜", "王总", "李先生", "John Smith", "Mr. Brown", "张三｜美国"]) expect(全称像人名(x), x).toBe(true);
  });
  it("单位名不算：带公司 / 厂 / 贸易 / Ltd 这类字样，或不像人名的", () => {
    for (const x of ["华东展具", "杭州云帆科技有限公司", "张记五金店", "王氏贸易", "Acme Trading Co", "ACME", "云帆", "美国｜加州"]) expect(全称像人名(x), x).toBe(false);
  });
  it("提示：空 → 怎么显示；像人名 → 提醒；其余没有", () => {
    expect(全称提示("")).toBe(没填全称提示);
    expect(全称提示("   ")).toBe(没填全称提示);
    expect(全称提示("张伟")).toBe(像人名提示);
    expect(全称提示("杭州云帆科技有限公司")).toBeNull();
  });
});

describe("粘贴切人导入：企业版没名称照导", () => {
  const 排 = (名称选填?: boolean) =>
    摊开({ 表头: ["姓名", "手机号"], 数据: [["", "13800000091"]], 映射: ["name", "phone"], 字段表: 字段表(DEFAULT_BUSINESS), 名称选填 } as never);
  it("企业版：没名称的行不拦", () => expect(排(true)[0].进不了).toBeUndefined());
  it("不给（桌面端）：照旧「这一行没有姓名」", () => expect(排()[0].进不了).toBe("这一行没有姓名"));
});

describe("导出 / 背调：没名的叫显名，不出空白", () => {
  it("跟进导出的客户名：没名的叫客户编号；客户表全称列照原样留空", async () => {
    const r = await 建老空名客户({ phone: "13800000095" });
    if (!r.ok) throw new Error(r.error);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: r.id! } });
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: "tester-id", type: "NOTE", title: "", content: "聊了一次", status: "已完成", occurredAt: new Date() } });
    // 企业版导出只给总管理（lib/enterprise/import-perm.ts）
    await prisma.entMember.update({ where: { userId: "tester-id" }, data: { bizRole: "director" } });
    忘掉企业版范围();
    const 出 = await 导出客户({});
    if (!出.ok) throw new Error(出.error);
    expect(出.rows.find((x) => x.id === c.id)?.name).toBe("");
    expect(出.跟进.map((f) => f.customerName)).toContain(客户显名(c));
    for (const f of 出.跟进) expect(f.customerName.trim()).not.toBe("");
  });

  it("背调「像你的老客户」清单：没名的叫客户编号", async () => {
    const r = await 建老空名客户({ phone: "13800000096", followStatus: "已签约" });
    if (!r.ok) throw new Error(r.error);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: r.id! } });
    await prisma.customer.update({ where: { id: c.id }, data: { followStatus: "已签约" } });
    const 清单 = await 老客户清单(DEFAULT_BUSINESS);
    expect(清单.find((x) => x.id === c.id)?.name).toBe(客户显名(c));
    for (const x of 清单) expect(x.name.trim()).not.toBe("");
  });
});

describe("粘贴切人导入的对列（企业版，P-抬头-13）", () => {
  const 企 = () => 字段表(DEFAULT_BUSINESS, true);
  it("「联系人 / 联系人姓名 / 姓名」对到联系人姓名；「客户名称 / 公司 / 全称」才对到客户全称", () => {
    expect(猜列(["联系人", "公司", "手机号"], 企())).toEqual(["contactName", "name", "phone"]);
    expect(猜列(["联系人姓名", "客户名称"], 企())).toEqual(["contactName", "name"]);
    expect(猜列(["姓名", "全称"], 企())).toEqual(["contactName", "name"]);
    expect(猜列(["公司名称"], 企())).toEqual(["name"]);
  });
  it("企业版客户全称不标必填；公司 / 单位不再落到档案那一格", () => {
    const 名 = 企().find((f) => f.名 === "name")!;
    expect(名.必填).toBeUndefined();
    expect(名.label).toBe("客户全称");
    const 档 = 企().find((f) => f.名 === "school")!;
    expect(档.别名).not.toContain("公司");
    expect(档.别名).not.toContain("单位");
  });
  it("桌面端映射不动：「联系人」「姓名」照旧是客户姓名，「公司」照旧是档案那一格，姓名照旧必填", () => {
    const 桌 = 字段表(DEFAULT_BUSINESS);
    expect(猜列(["联系人", "公司"], 桌)).toEqual(["name", "school"]);
    expect(桌.find((f) => f.名 === "name")!.必填).toBe(true);
    expect(桌.some((f) => (f.名 as string) === "contactName")).toBe(false);
  });

  it("落库：联系人列建成主要联系人、客户全称空着；撤销连联系人一起删", async () => {
    清空暂存();
    await prisma.entMember.update({ where: { userId: "tester-id" }, data: { bizRole: "director" } });
    忘掉企业版范围();
    const 表头 = ["联系人", "手机号"];
    const r = await 执行导入({ 表头, 数据: [["张伟", "13800000097"]], 映射: 猜列(表头, 企()), 重复行: "跳过" }, "a.xlsx");
    if (!r.ok) throw new Error(r.error);
    expect(r.新建).toBe(1);
    const c = await prisma.customer.findFirstOrThrow({ include: { contacts: true } });
    expect(c.name).toBe("");
    expect(c.contacts).toHaveLength(1);
    expect(c.contacts[0]).toMatchObject({ name: "张伟", phone: "13800000097", isPrimary: true });
    const 撤 = await 撤销批次(r.batchId);
    expect(撤).toMatchObject({ ok: true, 删掉: 1 });
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.contact.count()).toBe(0);
  });

  it("E-698：联系人名夹带渠道词（「张三/微信」）去掉、原文进联系人备注；「王微信」原样", async () => {
    清空暂存();
    await prisma.entMember.update({ where: { userId: "tester-id" }, data: { bizRole: "director" } });
    忘掉企业版范围();
    const 表头 = ["联系人", "手机号"];
    const r = await 执行导入({ 表头, 数据: [["张三/微信", "13800000191"], ["王微信", "13800000192"]], 映射: 猜列(表头, 企()), 重复行: "跳过" }, "a.xlsx");
    if (!r.ok) throw new Error(r.error);
    expect(r.新建).toBe(2);
    const 张 = await prisma.contact.findFirstOrThrow({ where: { phone: "13800000191" } });
    expect(张.name).toBe("张三");
    expect(张.remark).toContain("张三/微信");
    const 王 = await prisma.contact.findFirstOrThrow({ where: { phone: "13800000192" } });
    expect(王.name).toBe("王微信");
    expect(王.remark ?? "").not.toContain("原文");
  });
});

describe("名称框提示、像人名灰字三处同一句（11-19）", () => {
  it("提示是「单位名称，必填」；新建口空着不摆「没填全称」灰字（由报红说话），编辑老空名仍摆；像人名说联系人另外填在联系人里（三处都说得通，不说「下面」）", async () => {
    const { 名称框提示 } = await import("@/lib/enterprise/fullname-hint");
    expect(名称框提示).toBe("单位名称，必填");
    expect(全称提示("", true)).toBeNull();
    expect(全称提示("")).toBe(没填全称提示);
    expect(像人名提示).toBe("看着像联系人姓名，联系人请另外填在联系人里");
  });
});

/*
  审查 11-19 第二轮：没名客户在这些入口不出空白或「」。
  日志 / 查重提示里叫「全称或显名」（有全称的老客户照旧写全称），界面上叫客户显名（简称 → 全称 → 客户编号）
*/
describe("没名客户：名单、挂联系人、公海、建项目、AI 找人、撤销、导入（审查 11-19）", () => {
  const 光客户 = (no: number, 补: Record<string, unknown> = {}) =>
    prisma.customer.create({ data: { name: "", customerNo: no, phone: `1380000${String(no).padStart(4, "0")}`, salesOwnerId: "tester-id", ...补 } });
  const 日志 = async () => (await prisma.auditLog.findMany({ select: { summary: true } })).map((x) => x.summary).join("\n");

  it("学员名单（客户详情中栏）：没全称叫客户编号、有简称叫简称，名单内筛也按它", async () => {
    await 光客户(31);
    await 光客户(32, { shortName: "编的简称" });
    const { 学员名单 } = await import("@/app/(app)/@pane/roster-panes");
    const 树 = (await 学员名单()) as unknown as { props: Record<string, unknown> };
    const 找行 = (x: unknown): { name: string }[] | null => {
      if (!x || typeof x !== "object") return null;
      const o = x as Record<string, unknown>;
      if (Array.isArray(o.rows) && o.rows.every((r) => r && typeof r === "object" && "name" in r)) return o.rows as { name: string }[];
      for (const v of Object.values(o)) {
        const r = 找行(v);
        if (r) return r;
      }
      return null;
    };
    const 名们 = (找行(树.props) ?? []).map((r) => r.name);
    expect(名们).toEqual(expect.arrayContaining(["NO.00031", "编的简称"]));
    expect(名们).not.toContain("");
  });

  it("未归属联系人挂到没名客户：提示叫客户编号，日志不出空白", async () => {
    const c = await 光客户(33);
    await prisma.unassignedContact.create({ data: { id: "u1", name: "张伟", phone: "13800000071" } });
    const { saveUnassignedContact } = await import("@/app/(app)/customers/[id]/actions");
    const r = await saveUnassignedContact({ id: "u1", customerId: c.id, name: "张伟", position: null, phone: "13800000071", email: null, wechat: null, remark: null } as never);
    expect(r).toMatchObject({ ok: true, 挂到: "NO.00033" });
    const 记 = await 日志();
    expect(记).toContain("挂到NO.00033");
    expect(记).not.toContain("「」");
  });

  it("批量放回公海、号码不全被拦：报错里叫客户编号，不出「」", async () => {
    // 号码不对（M-公海-15：号码要有、而且全对才能放）
    const a = await 光客户(34, { phone: "123" });
    const b = await 光客户(35, { phone: "456" });
    const { 放进公海 } = await import("@/app/(app)/customers/pool-actions");
    const r = await 放进公海([a.id, b.id]);
    expect(r.ok).toBe(false);
    const 话 = "error" in r ? String(r.error) : "";
    expect(话).toMatch(/「NO\.0003[45]」/);
    expect(话).not.toContain("「」");
  });

  it("客户页给没名客户建项目：日志写 客户「NO.…」，不出「」", async () => {
    const r0 = await 建老空名客户();
    if (!r0.ok) throw new Error(r0.error);
    const c = await prisma.customer.findFirstOrThrow();
    const { 给客户建项目 } = await import("@/app/(app)/customers/[id]/project-actions");
    const r = await 给客户建项目({
      customerId: c.id,
      项目: { name: "新一单", amount: 0, currency: "CNY", ownerId: "tester-id", 业务线: "内贸" },
      跟进: { type: "PHONE", content: "又来询盘", occurredAt: "2026-11-18 10:00", 节点: "潜客培育", 明确回复: false },
    } as never);
    if (!r.ok) throw new Error(String((r as { error?: unknown }).error));
    const 记 = await 日志();
    expect(记).toContain(`客户「${客户显名(c)}」`);
    expect(记).not.toContain("「」");
  });

  it("AI 按名找客户：简称、客户编号也找得到没全称的那位", async () => {
    await 光客户(36, { shortName: "编的简称" });
    const { TOOL_MAP } = await import("@/lib/agent/tools");
    const ctx = { userId: "tester-id", userName: "测试员", b: { customer: "客户", brief: "", statusLabels: {}, 术语: {} }, recordOffset: 0, proposals: [] } as never;
    const 按简称 = await TOOL_MAP.get("get_customer")!.run({ name: "编的简称" }, ctx);
    expect(按简称.summary).not.toMatch(/未找到/);
    expect(JSON.stringify(按简称)).toContain("编的简称");
    const 按编号 = await TOOL_MAP.get("get_customer")!.run({ name: "NO.00036" }, ctx);
    expect(按编号.summary).not.toMatch(/未找到/);
  });

  it("撤销 AI 改状态：日志里叫客户编号，不出空白", async () => {
    const r0 = await 建老空名客户();
    if (!r0.ok) throw new Error(r0.error);
    const c = await prisma.customer.findFirstOrThrow();
    const 改成 = "跟进中";
    await prisma.customer.update({ where: { id: c.id }, data: { followStatus: 改成 } });
    const { undoProposal } = await import("@/app/(app)/dashboard/apply");
    const r = await undoProposal({ kind: "set_status", customerId: c.id, field: "followStatus", to: "待跟进", 改成 });
    expect(r).toMatchObject({ ok: true });
    expect(await 日志()).toContain(`撤销 AI 建议：${全称或显名(c)}的状态改动`);
  });

  it("导入查重索引：没名客户的联系人号码记的客户名是客户编号", async () => {
    const c = await 光客户(37);
    await prisma.contact.create({ data: { customerId: c.id, name: "张伟", phone: "13800000072" } });
    const { 读本地索引 } = await import("@/lib/enterprise-import/report");
    const 索引 = await 读本地索引("excel");
    const 人们 = [...(索引.联系人号?.values() ?? [])].flat();
    expect(人们.find((x) => x.customerId === c.id)?.customerName).toBe("NO.00037");
  });

  it("粘贴导入：名称只有零宽字符当没填，存空串", async () => {
    清空暂存();
    await prisma.entMember.update({ where: { userId: "tester-id" }, data: { bizRole: "director" } });
    忘掉企业版范围();
    const 表头 = ["客户名称", "手机号"];
    const r = await 执行导入({ 表头, 数据: [["​​", "13800000098"]], 映射: 猜列(表头, 字段表(DEFAULT_BUSINESS, true)), 重复行: "跳过" }, "a.xlsx");
    if (!r.ok) throw new Error(r.error);
    expect((await prisma.customer.findFirstOrThrow()).name).toBe("");
  });

  it("撤销导入：导入建的联系人之后被改过，不连客户一起删", async () => {
    清空暂存();
    await prisma.entMember.update({ where: { userId: "tester-id" }, data: { bizRole: "director" } });
    忘掉企业版范围();
    const 表头 = ["联系人", "手机号"];
    const r = await 执行导入({ 表头, 数据: [["张伟", "13800000099"]], 映射: 猜列(表头, 字段表(DEFAULT_BUSINESS, true)), 重复行: "跳过" }, "a.xlsx");
    if (!r.ok) throw new Error(r.error);
    const 人 = await prisma.contact.findFirstOrThrow();
    await new Promise((ok) => setTimeout(ok, 5));
    await prisma.contact.update({ where: { id: 人.id }, data: { position: "采购" } });
    const 撤 = await 撤销批次(r.batchId);
    expect(撤).toMatchObject({ ok: true, 删掉: 0 });
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.contact.count()).toBe(1);
  });
});

describe("日志口径：全称或显名（有全称照旧写全称；没全称兜简称 → 客户编号），界面提示叫客户显名（审查 11-19）", () => {
  const 日志 = async () => (await prisma.auditLog.findMany({ select: { summary: true } })).map((x) => x.summary).join("\n");

  it("关联客户：有全称、有简称的那位日志写全称，没全称的写客户编号，不出「」", async () => {
    const 甲 = await prisma.customer.create({ data: { name: "编的单位全称", shortName: "编的简称", customerNo: 41, phone: "13800000141", salesOwnerId: "tester-id" } });
    const 乙 = await prisma.customer.create({ data: { name: "", customerNo: 42, phone: "13800000142", salesOwnerId: "tester-id" } });
    const { 关联客户 } = await import("@/app/(app)/customers/[id]/link-actions");
    expect(await 关联客户(甲.id, 乙.id, null)).toMatchObject({ ok: true });
    const 记 = await 日志();
    expect(记).toContain("关联客户：「编的单位全称」↔「NO.00042」");
    expect(记).not.toContain("「」");
    // 再关联一次：界面提示叫显名（简称优先）
    const 又 = await 关联客户(甲.id, 乙.id, null);
    expect(又).toMatchObject({ ok: false });
    expect("error" in 又 ? 又.error : "").toContain("「编的简称」和「NO.00042」");
  });

  it("回收站恢复没名客户：日志叫客户编号，不出「」", async () => {
    // 回收站只给系统管理员（ADMIN + 总经理）
    await prisma.entMember.update({ where: { userId: "tester-id" }, data: { bizRole: "director" } });
    忘掉企业版范围();
    const c = await prisma.customer.create({ data: { name: "", customerNo: 43, phone: "13800000143", salesOwnerId: "tester-id", deletedAt: new Date() } });
    const { 恢复回收站 } = await import("@/app/(app)/settings/trash-actions");
    const r = await 恢复回收站("Customer", c.id);
    expect(r).toMatchObject({ ok: true });
    const 记 = await 日志();
    expect(记).toContain("从回收站恢复客户「NO.00043」");
    expect(记).not.toContain("「」");
  });
});

describe("复审 11-19：放公海同事在推、AI 删客户卡、导出、移出联系人、查重提示、搜索、导入撤销报名、灰字判空", () => {
  const 光客户 = (no: number, 补: Record<string, unknown> = {}) =>
    prisma.customer.create({ data: { name: "", customerNo: no, phone: `1380000${String(no).padStart(4, "0")}`, salesOwnerId: "tester-id", ...补 } });

  it("一次放回多位、都有同事在推的项目：说法里叫客户编号，不出「」", async () => {
    const a = await 光客户(51);
    const b = await 光客户(52);
    for (const c of [a, b]) await prisma.project.create({ data: { name: "同事的项目", customerId: c.id, ownerId: 销售, creatorId: 销售 } });
    const { 放进公海 } = await import("@/app/(app)/customers/pool-actions");
    const r = await 放进公海([a.id, b.id]);
    expect(r.ok).toBe(false);
    const 话 = "error" in r ? String(r.error) : "";
    expect(话).toContain("「NO.00051」");
    expect(话).toContain("「NO.00052」");
    expect(话).not.toContain("「」");
  });

  it("AI 删客户卡：按简称、客户编号找得到没全称的那位，卡上叫客户显名", async () => {
    const c = await 光客户(53, { shortName: "编的简称" });
    const { 项目写工具 } = await import("@/lib/agent/project-tools");
    const 删 = 项目写工具.find((t) => t.name === "propose_customer_delete")!;
    const ctx = { userId: "tester-id", userName: "测试员", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as unknown[] } as never as Parameters<typeof 删.run>[1];
    const r = await 删.run({ customer: "编的简称", reason: "重复建档" }, ctx);
    expect(r.summary).not.toMatch(/没找到/);
    const 卡 = (ctx as unknown as { proposals: { targetId?: string; targetName?: string }[] }).proposals.at(-1)!;
    expect(卡).toMatchObject({ targetId: c.id, targetName: "编的简称" });
    const ctx2 = { userId: "tester-id", userName: "测试员", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as unknown[] } as never as Parameters<typeof 删.run>[1];
    expect((await 删.run({ customer: "NO.00053", reason: "重复建档" }, ctx2)).summary).not.toMatch(/没找到/);
  });

  it("跟进导出：客户名有全称写全称（哪怕有简称）、没全称写客户编号（全称或显名）", async () => {
    const 老 = await 光客户(54, { name: "编的单位全称", shortName: "编的简称" });
    const 新 = await 光客户(55);
    for (const c of [老, 新]) await prisma.followUp.create({ data: { type: "NOTE", title: "", content: "回访", status: "已完成", customerId: c.id, ownerId: "tester-id", occurredAt: new Date() } });
    await prisma.entMember.update({ where: { userId: "tester-id" }, data: { bizRole: "director" } });
    忘掉企业版范围();
    const 出 = await 导出客户({});
    if (!出.ok) throw new Error(出.error);
    expect(出.跟进.map((f) => f.customerName).sort()).toEqual(["NO.00055", "编的单位全称"]);
  });

  it("把联系人移出没全称的客户：未归属那一行记的原客户名是客户编号；有全称的记全称", async () => {
    const c = await 光客户(56, { shortName: "编的简称", name: "编的单位全称" });
    const 人 = await prisma.contact.create({ data: { customerId: c.id, name: "张伟", phone: "13800000156" } });
    const { detachContact } = await import("@/app/(app)/customers/[id]/actions");
    expect(await detachContact(人.id)).toMatchObject({ ok: true });
    expect((await prisma.unassignedContact.findFirstOrThrow()).fromCustomerName).toBe("编的单位全称");
    // 没全称的一半：记客户编号（有简称也不用简称，存进库的文字口径是全称或显名 = 全称空着才兜显名）
    const 空 = await 光客户(59);
    const 人2 = await prisma.contact.create({ data: { customerId: 空.id, name: "李娜", phone: "13800000159" } });
    expect(await detachContact(人2.id)).toMatchObject({ ok: true });
    expect((await prisma.unassignedContact.findUniqueOrThrow({ where: { id: 人2.id } })).fromCustomerName).toBe("NO.00059");
  });

  it("按公司名撞上没全称的客户：查重提示叫客户编号，不出空白", async () => {
    await 光客户(57, { school: "编的公司有限公司" });
    const r = await 客户名查重("tester-id", null, "", "编的公司有限公司");
    expect(r).toMatchObject({ 我名下: { 客户名: "NO.00057", 按: "公司名" } });
    // 名字其实没撞：说「同公司」，不说「同名」（复审 11-19）
    const 话 = 名撞说法(r!);
    expect(话).toContain("同公司");
    expect(话).not.toContain("同名");
    expect(话).toContain("「NO.00057」");
  });

  it("有全称的客户按公司撞上：也说「同公司」，客户名写全称；按全称撞上说「同名」", async () => {
    await 光客户(60, { name: "编的单位全称", school: "编的另一家有限公司" });
    const 按公司 = await 客户名查重("tester-id", null, "", "编的另一家有限公司");
    expect(按公司).toMatchObject({ 我名下: { 客户名: "编的单位全称", 按: "公司名" } });
    expect(名撞说法(按公司!)).toBe("你名下已有同公司的客户「编的单位全称」，请勿重复录入");
    const 按名 = await 客户名查重("tester-id", null, "编的单位全称", null);
    expect(按名).toMatchObject({ 我名下: { 按: "客户名" } });
    expect(名撞说法(按名!)).toBe("你名下已有同名客户「编的单位全称」，请勿重复录入");
  });

  it("全局搜索：按简称也搜得到没全称客户的项目", async () => {
    const c = await 光客户(58, { shortName: "编的简称" });
    await prisma.project.create({ data: { name: "一单", customerId: c.id, ownerId: "tester-id", creatorId: "tester-id" } });
    const { 全局搜索 } = await import("@/app/(app)/global-search");
    const r = await 全局搜索("编的简称");
    expect(JSON.stringify(r)).toContain("一单");
  });

  it("灰字判空和保存同一条：只有零宽字符的也提示没填全称", () => {
    expect(全称提示("\u200b\u200b")).toBe(没填全称提示);
    expect(全称提示("  ")).toBe(没填全称提示);
  });
});
