/**
 * 分配方式「谁能用」（10-27 批注，lib/biz-core/assign-use.ts + dict.ts 挡分配方式 / 改分配谁能用）。
 * 钉的是：默认表（指定 / 自动 = 市场 + 销售管理 + 其他（11-09 销售成员默认关），暂不分配 = 市场 + 销售 + 其他（11-01 会议 §1 / §3 按角色给默认值），公海捞取 = 市场 + 其他，个人自持 = 销售）；
 * 老板、总管理、管理员每样都能用；后加的项默认所有人；存坏了当没存；
 * 改了以后 分配线索 / 自动分配线索 照着拦；「公海捞取」= 谁能把线索放去公海分，不管领：从公海领照旧非原负责人都能领（10-26）；
 * 谁能改同字典一行、只认字典里有的项；不是企业版一条都不管。
 * 新建线索向导（10-27 A7）：五种都生效——只能选自己能用、还启用着的；自动分配建好分给销售、公海捞取建好进项目公海、暂不分配 / 个人自持记在自己名下；
 * 没传分配方式（老草稿）照负责人推。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
  企业版: true,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/switch", () => ({ 企业版: () => mocks.企业版 }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 读组织 } from "@/lib/biz-core/org";
import {
  分配默认谁能用, 分配方式id, 分配谁能用key, 规整分配谁能用, 谁能用, 能用分配方式, 谁能用的话,
  挡分配方式, 改分配谁能用, 读分配谁能用, 我能用的分配方式,
} from "@/lib/biz-core/dict";
import { 分配线索, 自动分配线索, 向导自动分配 } from "@/actions/lead-assign-actions";
import { 领取项目 } from "@/actions/project-actions";
import { 建档向导, type 建档向导输入 } from "@/actions/project-create-actions";
import { 存分配谁能用 } from "@/app/(app)/settings/ent-dict-actions";
import { 公海规则, 公海客户先领取话 } from "@/lib/project-core/pool-rules";
import { 自动分配不参与key } from "@/lib/biz-core/lead-assign";
import { 新建分配方式数据, 暂不分配提示 } from "@/lib/flows/after-create-assign";
import { 区域未填提示 } from "@/lib/biz-core/customer-region";
import { 改项目 } from "@/lib/flows/edit-project";
import { 没业务角色不能新建话, 只读角色话 } from "@/lib/biz-core/permissions";
import { saveCustomer, patchCustomer } from "@/actions/customer-actions";
import { 客户业务线必填 } from "@/lib/biz-core/assign-line";
import { 给客户建项目 } from "@/actions/customer-project-actions";
import { convertLead } from "@/actions/lead-actions";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 市场成员key } from "@/lib/biz-core/market";

let 老板: string, 总管: string, 市场: string, 销售经理: string, 销售: string, 另一销售: string, 渠道: string, 项运: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };
const 建线索 = async (name: string, ownerId: string | null = 市场) => (await prisma.lead.create({ data: { name, ownerId } })).id;
let 序 = 0;
/** 11-09 起销售成员默认不能「指定」：这几条钉的是销售指定给同事以后怎么走，先按管理员把「指定」开给销售成员存一份 */
const 指定开给销售成员 = () => setSetting("enterprise.assign_use", { "dict-assign-0": ["marketing_mgr", "sales_mgr", "sales", "channel_ops", "project_ops"] });
async function 公海项目(phase: string, 原负责人: string) {
  序++;
  const c = (await prisma.customer.create({ data: { name: `客户${序}`, phone: `1380000${String(序).padStart(4, "0")}`, salesOwnerId: 原负责人 } })).id;
  return (await prisma.project.create({ data: { name: `项目${序}`, customerId: c, ownerId: 原负责人, creatorId: 原负责人, phase, pooledAt: new Date() } })).id;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.企业版 = true;
  const 人 = async (email: string, name: string, role = "SALES") => (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
  老板 = await 人("boss", "老板", "ADMIN");
  总管 = await 人("dir", "总管");
  市场 = await 人("mkt", "市场小李");
  销售经理 = await 人("smgr", "销售经理");
  销售 = await 人("s1", "小王");
  另一销售 = await 人("s2", "小张");
  渠道 = await 人("cs", "渠道");
  项运 = await 人("po", "项运");
  await prisma.entMember.createMany({
    data: [
      // 11-01：权限只认业务角色，老板也要设成总管理
      { userId: 老板, bizRole: "director" },
      { userId: 总管, bizRole: "director" },
      { userId: 市场, bizRole: "marketing_mgr" },
      { userId: 销售经理, bizRole: "sales_mgr", line: "内贸" },
      { userId: 销售, bizRole: "sales", managerId: 销售经理, line: "内贸" },
      { userId: 另一销售, bizRole: "sales", managerId: 销售经理, line: "内贸" },
      { userId: 渠道, bizRole: "channel_ops" },
      { userId: 项运, bizRole: "project_ops" },
    ],
  });
  await setSetting(规则.线索分配.key, true);
  当(老板, "ADMIN");
  // 1212A-70h：不统一补内贸线（把市场、渠道、总管理这些故意没线的人补错）；销售线在上面显式给
});

describe("纯函数", () => {
  it("默认表：市场除自持外都有；销售成员 = 暂不分配、自持（11-09 指定 / 自动默认关）；销售管理 = 指定、自动、暂不分配、自持；其他角色 = 指定、自动、公海捞取、暂不分配", () => {
    expect(分配默认谁能用[分配方式id.指定]).toEqual(["marketing_mgr", "sales_mgr", "channel_ops", "project_ops"]);
    expect(分配默认谁能用[分配方式id.自动]).toEqual(["marketing_mgr", "sales_mgr", "channel_ops", "project_ops"]);
    expect(分配默认谁能用[分配方式id.公海捞取]).toEqual(["marketing_mgr", "channel_ops", "project_ops"]);
    expect(分配默认谁能用[分配方式id.暂不分配]).toEqual(["marketing_mgr", "sales_mgr", "sales", "channel_ops", "project_ops"]);
    expect(分配默认谁能用[分配方式id.个人自持]).toEqual(["sales_mgr", "sales"]);
    // 按角色看：其他角色（渠道运营、项目组员）默认 = 指定、自动、公海捞取、暂不分配（默认值是暂不分配，所以得能用）；销售没有公海捞取
    const 有的 = (r: string) => Object.entries(分配默认谁能用).filter(([, v]) => v.includes(r as never)).map(([id]) => id);
    for (const r of ["channel_ops", "project_ops"]) expect(有的(r)).toEqual([分配方式id.指定, 分配方式id.自动, 分配方式id.公海捞取, 分配方式id.暂不分配]);
    expect(有的("sales_mgr")).toEqual([分配方式id.指定, 分配方式id.自动, 分配方式id.暂不分配, 分配方式id.个人自持]);
    expect(有的("sales")).toEqual([分配方式id.暂不分配, 分配方式id.个人自持]);
    expect(谁能用("dict-assign-9", {})).toBe("所有人");
    expect(谁能用(分配方式id.自动, { [分配方式id.自动]: [] })).toEqual([]);
  });

  it("存坏了当没存，不认识的角色丢掉；director、admin 不在可选里", () => {
    expect(规整分配谁能用(null)).toEqual({});
    expect(规整分配谁能用([1])).toEqual({});
    expect(规整分配谁能用({ a: ["sales", "director", "x", "sales"], b: "sales" })).toEqual({ a: ["sales"] });
  });

  it("老板、总管理、管理员全能用；别人按表；不在组织里（停用）不能用", async () => {
    await prisma.entMember.create({ data: { userId: (await prisma.user.create({ data: { email: "ad", name: "管理员", title: "", role: "SALES", password: "x" } })).id, bizRole: "admin" } });
    const org = await 读组织();
    const 管理员 = [...org.成员.entries()].find(([, m]) => m.bizRole === "admin")![0];
    const 能 = (id: string, who: string, role = "SALES", 配置 = {}) => 能用分配方式(org, { id: who, role }, id, 配置);
    expect(能(分配方式id.暂不分配, 老板, "ADMIN")).toBe(true);
    expect(能(分配方式id.暂不分配, 总管)).toBe(true);
    expect(能(分配方式id.暂不分配, 管理员)).toBe(true);
    expect(能(分配方式id.暂不分配, 市场)).toBe(true);
    expect(能(分配方式id.暂不分配, 销售)).toBe(true);
    expect(能(分配方式id.自动, 销售)).toBe(false);
    expect(能(分配方式id.指定, 销售)).toBe(false);
    expect(能(分配方式id.自动, 销售经理)).toBe(true);
    // 存过的照存的算（11-09 只改默认、不动已存）
    expect(能(分配方式id.指定, 销售, "SALES", { [分配方式id.指定]: ["sales"] })).toBe(true);
    expect(能(分配方式id.公海捞取, 销售)).toBe(false);
    expect(能(分配方式id.公海捞取, 渠道)).toBe(true);
    expect(能(分配方式id.公海捞取, 市场)).toBe(true);
    expect(能(分配方式id.个人自持, 市场)).toBe(false);
    expect(能(分配方式id.个人自持, 销售)).toBe(true);
    expect(能(分配方式id.个人自持, 项运)).toBe(false);
    expect(能(分配方式id.指定, 渠道)).toBe(true);
    expect(能(分配方式id.自动, 渠道)).toBe(true);
    expect(能(分配方式id.暂不分配, 项运)).toBe(true);
    expect(能(分配方式id.个人自持, 渠道)).toBe(false);
    expect(能("dict-assign-9", 销售)).toBe(true);
    expect(能(分配方式id.公海捞取, 销售, "SALES", { [分配方式id.公海捞取]: ["sales"] })).toBe(true);
    expect(能(分配方式id.指定, "没这个人")).toBe(false);
    expect(谁能用的话(分配方式id.公海捞取, "公海捞取", {})).toBe("「公海捞取」只有总管理、管理员和市场管理、渠道运营、项目组员能用");
    expect(谁能用的话(分配方式id.自动, "自动分配", { [分配方式id.自动]: [] })).toBe("「自动分配」只有总管理、管理员能用");
  });
});

describe("动作照着拦", () => {
  it("把市场管理从「指定分配」去掉：市场分不了线索，报现在的叫法；总管理照旧能分", async () => {
    当(市场);
    expect(await 分配线索({ leadId: await 建线索("A"), toUserId: 销售 })).toEqual({ ok: true });
    当(老板, "ADMIN");
    expect(await 存分配谁能用({ [分配方式id.指定]: ["sales_mgr"] })).toEqual({ ok: true });
    当(市场);
    const L = await 建线索("B");
    expect(await 分配线索({ leadId: L, toUserId: 销售 })).toEqual({ ok: false, error: "「指定分配」只有总管理、管理员和销售管理能用" });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: L } })).ownerId).toBe(市场);
    当(总管);
    expect(await 分配线索({ leadId: L, toUserId: 销售 })).toEqual({ ok: true });
  });

  it("把市场管理从「自动分配」去掉：自动分配拦下、不改负责人", async () => {
    await prisma.entLeadQuota.create({ data: { userId: 销售, quota: 5, setById: 老板 } });
    // 没设配额 = 不限额也能分（11-01）：另两位设成不参与，只剩小柯宁分
    await setSetting(自动分配不参与key, { [销售经理]: "禁止", [另一销售]: "禁止" });
    当(老板, "ADMIN");
    expect(await 存分配谁能用({ [分配方式id.自动]: [] })).toEqual({ ok: true });
    当(市场);
    const L = await 建线索("C");
    expect(await 自动分配线索(L)).toMatchObject({ ok: false, error: "「自动分配」只有总管理、管理员能用" });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: L } })).ownerId).toBe(市场);
    当(老板, "ADMIN");
    expect(await 自动分配线索(L)).toMatchObject({ ok: true, toUserId: 销售 });
  });

  it("公海捞取不管领：默认表里没有销售，销售照旧能从公海领线索阶段的项目（项目能单独领开着时；10-31 起默认只随客户领）", async () => {
    const p = await 公海项目("线索", 另一销售);
    当(销售);
    公海规则.项目能单独领 = true;
    try {
      expect(await 领取项目(p)).toMatchObject({ ok: true });
    } finally {
      公海规则.项目能单独领 = false;
    }
  });
});

describe("谁能改、存什么", () => {
  it("同字典一行：销售改不了；只存字典里有的项、和存过的合并", async () => {
    当(销售);
    expect(await 改分配谁能用({ id: 销售, role: "SALES" }, { [分配方式id.公海捞取]: ["sales"] })).toMatchObject({ ok: false });
    expect(await getSetting(分配谁能用key)).toBeFalsy();
    当(老板, "ADMIN");
    expect(await 存分配谁能用({ [分配方式id.公海捞取]: ["sales"], "dict-assign-99": ["sales"] })).toEqual({ ok: true });
    expect(await 存分配谁能用({ [分配方式id.暂不分配]: ["sales_mgr", "director"] })).toEqual({ ok: true });
    expect(await 读分配谁能用()).toEqual({ [分配方式id.公海捞取]: ["sales"], [分配方式id.暂不分配]: ["sales_mgr"] });
  });
});

describe("不是企业版", () => {
  it("一条都不管：挡分配方式 null、读出来空、存被拦、手动分照旧", async () => {
    mocks.企业版 = false;
    expect(await 挡分配方式({ id: 销售, role: "SALES" }, 0)).toBeNull();
    expect(await 读分配谁能用()).toEqual({});
    expect(await 改分配谁能用({ id: 老板, role: "ADMIN" }, {})).toEqual({ ok: false, error: "企业版才有这项设置" });
    await setSetting(分配谁能用key, { [分配方式id.指定]: [] });
    当(市场);
    const r = await 分配线索({ leadId: await 建线索("D"), toUserId: 销售 });
    expect(r.ok ? "" : r.error).not.toMatch("只有老板");
  });
});

describe("新建线索向导：五种分配方式都生效（10-27 A7）", () => {
  let 号 = 0;
  // 没手机：客户只留一个邮箱（分配方向不按电话判，11-18）
  const 向导 = async ({ 地址, 没手机, ...项目 }: Partial<建档向导输入["项目"]> & { 地址?: { addrCountry: string; addrProvince: string; addrCity: string; addrDistrict: string }; 没手机?: boolean }) => {
    号++;
    const 渠 = (await prisma.channel.findFirst()) ?? (await prisma.channel.create({ data: { name: "小红", channelOwnerId: 老板 } }));
    return 建档向导({
      客户: {
        name: `向导客户${号}`, phone: 没手机 ? "" : `1391111${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
        ...(没手机 ? { 企业号码: { 类型: "邮箱", 值: `w${号}@x.test` } } : {}),
        followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
        salesOwnerId: 项目.ownerId ?? mocks.user.id, channelId: 渠.id, referrerCustomerId: null,
        ...(地址 ? { 企业资料: 地址 } : {}),
      },
      联系人: { name: "王经理", position: "采购", phone: "" },
      // 业务线企业版新建必填（11-01 A1）：没给按内贸
      项目: { name: `向导项目${号}`, amount: 0, currency: "CNY", ownerId: mocks.user.id, 业务线: "内贸", ...项目 },
      跟进: { type: "PHONE", content: "聊了需求", occurredAt: "2026-10-20 10:00", 节点: "潜客培育", 明确回复: false },
    });
  };
  const 项目of = (id: string) => prisma.project.findUniqueOrThrow({ where: { id }, include: { customer: { select: { salesOwnerId: true } } } });

  it("下拉只给能用、还启用着的：市场 = 指定 / 自动 / 公海捞取 / 暂不分配，销售成员 = 暂不分配 / 个人自持，销售管理 = 指定 / 自动 / 暂不分配 / 个人自持；停用的不出", async () => {
    expect((await 我能用的分配方式({ id: 市场, role: "SALES" })).map((x) => x.i)).toEqual([0, 1, 2, 3]);
    expect((await 我能用的分配方式({ id: 销售, role: "SALES" })).map((x) => x.i)).toEqual([3, 4]);
    expect((await 我能用的分配方式({ id: 销售经理, role: "SALES" })).map((x) => x.i)).toEqual([0, 1, 3, 4]);
    expect((await 我能用的分配方式({ id: 老板, role: "ADMIN" })).map((x) => x.i)).toEqual([0, 1, 2, 3, 4]);
    await prisma.entDictItem.update({ where: { id: 分配方式id.暂不分配 }, data: { active: false } });
    expect((await 我能用的分配方式({ id: 市场, role: "SALES" })).map((x) => x.i)).toEqual([0, 1, 2]);
    当(市场);
    expect(await 向导({ 分配方式: 3 })).toMatchObject({ ok: false, error: "这种分配方式已停用，换一种" });
  });

  it("没设业务角色（11-03 D3-6）：挡住的话直说没设角色；向导数据标出没角色，好在入口就提示", async () => {
    const 没角色 = (await prisma.user.create({ data: { email: "none", name: "没角色", title: "", role: "SALES", password: "x" } })).id;
    expect(await 挡分配方式({ id: 没角色, role: "SALES" }, 0)).toBe(没业务角色不能新建话);
    const 人 = (id: string) => ({ id, role: "SALES", name: "", email: "", title: "" });
    expect(await 新建分配方式数据(人(没角色))).toMatchObject({ 分配方式们: [], 没角色: true });
    expect(await 新建分配方式数据(人(销售))).toMatchObject({ 没角色: false });
    当(没角色);
    expect(await 向导({ 分配方式: 0, ownerId: 销售 })).toMatchObject({ ok: false, error: 没业务角色不能新建话 });
    expect(await prisma.project.count()).toBe(0);
  });

  it("X-79「线索分配」开关关着：新建页不给自动分配（默认也不落在它上），硬传也拦；已在待分配的由系统管理员改负责人处理", async () => {
    const 人 = (id: string) => ({ id, role: "SALES", name: "", email: "", title: "" });
    当(市场);
    const 待 = await 向导({ 分配方式: 0, ownerId: 市场 });
    expect(待).toMatchObject({ ok: true });
    const 待分配 = (await prisma.project.findFirstOrThrow({ where: { ownerId: 市场 } })).id;
    await prisma.project.update({ where: { id: 待分配 }, data: { awaitAssignAt: new Date() } });

    await setSetting(规则.线索分配.key, false);
    invalidateSettingsCache();
    expect((await 我能用的分配方式({ id: 市场, role: "SALES" })).map((x) => x.i)).toEqual([0, 2, 3]);
    expect((await 我能用的分配方式({ id: 老板, role: "ADMIN" })).map((x) => x.i)).toEqual([0, 2, 3, 4]);
    expect(await 新建分配方式数据(人(市场))).toMatchObject({ 默认分配方式: 0 });
    expect(await 挡分配方式({ id: 市场, role: "SALES" }, 1)).toContain(规则.线索分配.名);
    const 拦 = await 向导({ 分配方式: 1 });
    expect(拦).toMatchObject({ ok: false });
    expect(拦.ok ? "" : 拦.error).toContain(规则.线索分配.名);

    // 已经在待分配里的：开关关着分配动作都不让用，系统管理员（总管理、不带条线）照样能在项目上改负责人，改了就不再待分配
    expect(await 改项目({ id: 老板, role: "ADMIN" }, 待分配, { ownerId: 销售 })).toMatchObject({ ok: true });
    const 后 = await prisma.project.findUniqueOrThrow({ where: { id: 待分配 } });
    expect(后.ownerId).toBe(销售);
    expect(后.awaitAssignAt).toBeNull();
  });

  it("X-93 新线索默认分配方式的「市场」= 市场管理 + 渠运（业务角色认，E-858 起放在市场部门里的不算）", async () => {
    const 人 = (id: string) => ({ id, role: "SALES", name: "", email: "", title: "" });
    const 市场部 = (await prisma.entDept.create({ data: { name: "市场运营部" } })).id;
    const 下级 = (await prisma.entDept.create({ data: { name: "一组", parentId: 市场部 } })).id;
    const 企划 = (await prisma.entDept.create({ data: { name: "营销企划部" } })).id;
    await prisma.entMember.update({ where: { userId: 项运 }, data: { deptId: 下级 } });
    await prisma.entMember.update({ where: { userId: 另一销售 }, data: { deptId: 市场部 } });
    const 企划人 = (await prisma.user.create({ data: { email: "plan", name: "企划", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 企划人, bizRole: "project_ops", deptId: 企划 } });
    expect(await 新建分配方式数据(人(渠道))).toMatchObject({ 默认分配方式: 1, 是销售: false });
    // E-858：放在市场部门里也不算，只认业务角色（项运不是市场角色）；另一销售是销售，按销售算
    expect(await 新建分配方式数据(人(项运))).not.toMatchObject({ 默认分配方式: 1 });
    expect(await 新建分配方式数据(人(另一销售))).toMatchObject({ 是销售: true });
    expect(await 新建分配方式数据(人(企划人))).toMatchObject({ 默认分配方式: 3 });
    expect(await 新建分配方式数据(人(销售))).toMatchObject({ 默认分配方式: 4, 是销售: true });
  });

  it("只读管理员（11-03 D3-7 ④）：新线索向导、新建客户都拦，一行不写", async () => {
    const 管 = (await prisma.user.create({ data: { email: "ad", name: "管理员", title: "", role: "ADMIN", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 管, bizRole: "admin" } });
    当(管, "ADMIN");
    expect(await 向导({ 分配方式: 0, ownerId: 销售 })).toMatchObject({ ok: false, error: 只读角色话 });
    expect(await saveCustomer({ name: "新客户甲", phone: "13900000001", salesOwnerId: 销售 } as never)).toMatchObject({ ok: false, error: 只读角色话 });
    expect([await prisma.project.count(), await prisma.customer.count()]).toEqual([0, 0]);
  });

  it("用不了的拦下、一行不写：销售选公海捞取、市场选个人自持", async () => {
    当(销售);
    expect(await 向导({ 分配方式: 2 })).toMatchObject({ ok: false });
    当(市场);
    expect(await 向导({ 分配方式: 4 })).toMatchObject({ ok: false });
    expect(await 向导({ 分配方式: 9 })).toMatchObject({ ok: false, error: "没有这种分配方式，刷新后再选" });
    expect(await prisma.project.count()).toBe(0);
  });

  it("指定分配：记在选的负责人名下", async () => {
    当(市场);
    const r = await 向导({ 分配方式: 0, ownerId: 销售 });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    const p = await 项目of(r.projectId);
    expect([p.ownerId, p.customer.salesOwnerId, p.pooledAt]).toEqual([销售, 销售, null]);
    // 不在我名下了：回线索列表，不跳看不到的详情页（11-03 A2-1）
    expect(r).toMatchObject({ 转走: true, 提示: expect.stringContaining("已指派给") });
  });

  it("指定分配给别人：按真身份（带限定）建档也成、最后跟进时间记上（11-05 bug：改最后跟进时间被当成改别人的只读客户，整单回滚）", async () => {
    await 指定开给销售成员();
    // 生产上「按组织看客户」开着、建档的人是市场成员：限定层按真身份算
    await setSetting("enterprise.rule.org_scope", true);
    await setSetting(市场成员key, [市场]);
    忘掉企业版范围();
    for (const [我, 给] of [[市场, 销售], [销售, 另一销售], [销售经理, 销售]] as const) {
      当(我);
      const r = await 以谁的身份(我, () => 向导({ 分配方式: 0, ownerId: 给 }));
      expect(r).toMatchObject({ ok: true, 转走: true });
      if (!r.ok) return;
      const p = await 项目of(r.projectId);
      // 客户只有市场首次分给销售才跟着走（X-18）；别的角色指定给别人，客户留在建的人名下（P-转-03）
      expect([我, p.ownerId, p.customer.salesOwnerId]).toEqual([我, 给, 我 === 市场 ? 给 : 我]);
      const c = await prisma.customer.findUniqueOrThrow({ where: { id: p.customerId } });
      expect(c.lastFollowAt).not.toBeNull();
      expect(await prisma.followUp.count({ where: { customerId: p.customerId } })).toBe(1);
    }
  });

  it("客户页给自己的客户新建项目、指定给别人：按真身份（带限定）也成，首条沟通和最近跟进记上（11-05 同类排查）", async () => {
    await 指定开给销售成员();
    await setSetting("enterprise.rule.org_scope", true);
    await setSetting(市场成员key, [市场]);
    忘掉企业版范围();
    for (const [我, 给] of [[市场, 销售], [销售, 另一销售], [销售经理, 销售]] as const) {
      当(我);
      号++;
      const cid = (await prisma.customer.create({ data: { name: `页客户${号}`, phone: `1392222${String(号).padStart(4, "0")}`, salesOwnerId: 我 } })).id;
      // 没有联系人的客户首条记成项目进程、不拨最近跟进（T-0727）；这里要的是首条沟通
      await prisma.contact.create({ data: { customerId: cid, name: "页联系人", isPrimary: true } });
      const r = await 以谁的身份(我, () => 给客户建项目({
        customerId: cid,
        项目: { name: `页项目${号}`, amount: 0, currency: "CNY", ownerId: 给, 分配方式: 0, 业务线: "内贸" },
        跟进: { type: "PHONE", content: "聊了需求", occurredAt: "2026-10-20 10:00", 节点: "潜客培育", 明确回复: false },
      }));
      expect([我, r]).toMatchObject([我, { ok: true }]);
      if (!r.ok) return;
      const p = await 项目of(r.projectId);
      expect(p.ownerId).toBe(给);
      const 客 = await prisma.customer.findUniqueOrThrow({ where: { id: cid } });
      expect(客.salesOwnerId).toBe(我 === 市场 ? 给 : 我); // 同建档向导：只有 X-18 客户才转
      expect(客.lastFollowAt).not.toBeNull();
      expect(await prisma.followUpProject.count({ where: { projectId: r.projectId } })).toBe(1);
    }
  });

  it("客户页给公海里的客户新建项目：谁都不给建，说先领取，项目和沟通一条不落（11-05）", async () => {
    for (const 我 of [老板, 销售, 销售经理]) {
      当(我, 我 === 老板 ? "ADMIN" : "SALES");
      号++;
      const cid = (await prisma.customer.create({ data: { name: `公海页客户${号}`, phone: `1394444${String(号).padStart(4, "0")}`, salesOwnerId: 另一销售 } })).id;
      await prisma.customerPool.create({ data: { customerId: cid, reason: "手动" } });
      const r = await 以谁的身份(我, () => 给客户建项目({
        customerId: cid,
        项目: { name: `公海页项目${号}`, amount: 0, currency: "CNY", ownerId: 我, 分配方式: 0, 业务线: "内贸" },
        跟进: { type: "PHONE", content: "聊了需求", occurredAt: "2026-10-20 10:00", 节点: "潜客培育", 明确回复: false },
      }));
      expect([我, r]).toEqual([我, { ok: false, error: 公海客户先领取话 }]);
      expect(await prisma.project.count({ where: { customerId: cid } })).toBe(0);
      expect(await prisma.followUp.count({ where: { customerId: cid } })).toBe(0);
    }
  });

  // 审核 11-18 权限 P1-9：企业版老线索表转客户（convertLead）一进门就拦，谁转都不建客户、不写沟通；新线索走项目
  it("老线索转客户（convertLead）企业版一进门就拦：哪种身份转都不建客户、不写沟通", async () => {
    await setSetting("enterprise.rule.org_scope", true);
    await setSetting(市场成员key, [市场]);
    忘掉企业版范围();
    for (const [我, 线索主] of [[销售经理, 销售], [老板, 市场], [老板, 销售]] as const) {
      当(我, 我 === 老板 ? "ADMIN" : "SALES"); 号++;
      const lid = (await prisma.lead.create({ data: { name: `转线索${号}`, phone: `1393333${String(号).padStart(4, "0")}`, ownerId: 线索主 } })).id;
      const r = await 以谁的身份(我, () => convertLead(lid, { type: "PHONE", content: "聊了需求", occurredAt: "2026-10-20 10:00", 节点: "潜客培育", 明确回复: false }));
      expect(r).toMatchObject({ ok: false, error: expect.stringContaining("新建线索") });
    }
    expect(await prisma.customer.count({ where: { name: { startsWith: "转线索" } } })).toBe(0);
    expect(await prisma.followUp.count({ where: { content: "聊了需求" } })).toBe(0);
  });

  it("指定分配只能给销售 / 销售管理（11-03 A2-1）：指给渠道运营、市场管理拦下、一行不写", async () => {
    await 指定开给销售成员();
    当(市场);
    for (const 谁 of [渠道, 项运, 总管]) expect(await 向导({ 分配方式: 0, ownerId: 谁 })).toMatchObject({ ok: false, error: "线索只能分给销售或销售管理" });
    当(销售);
    expect(await 向导({ 分配方式: 0, ownerId: 市场 })).toMatchObject({ ok: false, error: "线索只能分给销售或销售管理" });
    expect(await prisma.project.count()).toBe(0);
    expect(await 向导({ 分配方式: 0, ownerId: 销售经理 })).toMatchObject({ ok: true, 转走: true });
  });

  it("暂不分配 / 个人自持：选了别人也记在自己名下；暂不分配记在自己名下、不标待分配（P-转-03）、不发提醒，个人自持不待分配；分配方式记在项目上", async () => {
    当(市场);
    const a = await 向导({ 分配方式: 3, ownerId: 销售 });
    当(销售);
    const b = await 向导({ 分配方式: 4, ownerId: 另一销售 });
    for (const [r, 谁] of [[a, 市场], [b, 销售]] as const) {
      expect(r).toMatchObject({ ok: true });
      if (r.ok) expect((await 项目of(r.projectId)).ownerId).toBe(谁);
    }
    if (!a.ok || !b.ok) return;
    expect(a).toMatchObject({ 转走: false, 提示: 暂不分配提示 });
    expect("提示" in b).toBe(false);
    const [pa, pb] = [await 项目of(a.projectId), await 项目of(b.projectId)];
    expect([pa.assignMode, pa.awaitAssignAt]).toEqual(["暂不分配", null]);
    expect([pb.assignMode, pb.awaitAssignAt]).toEqual(["个人自持", null]);
    expect(await prisma.setting.count({ where: { key: { startsWith: "entLeadFullNotice:" } } })).toBe(0);
  });

  it("公海捞取：建好放进线索公海", async () => {
    当(市场);
    const r = await 向导({ 分配方式: 2 });
    expect(r).toMatchObject({ ok: true, 转走: true, 提示: "已放进线索公海，等人捞取" });
    if (r.ok) expect((await 项目of(r.projectId)).pooledAt).not.toBeNull();
  });

  it("业务线必填（A1）：没选不让建、乱填不让建，一行不写；选了记在项目上", async () => {
    当(市场);
    expect(await 向导({ 分配方式: 3, 业务线: null })).toMatchObject({ ok: false, error: expect.stringContaining("业务线必填") });
    expect(await 向导({ 分配方式: 3, 业务线: "国内" })).toMatchObject({ ok: false, error: expect.stringContaining("业务线只能选") });
    expect(await prisma.project.count()).toBe(0);
    const r = await 向导({ 分配方式: 3, 业务线: "外贸" });
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect((await 项目of(r.projectId)).bizLine).toBe("外贸");
  });

  describe("客户业务线必填（M-必填-13，11-11）", () => {
    const 客户入参 = (改: Record<string, unknown> = {}) => ({
      name: "必填客户", phone: "13922220001", school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 销售, channelId: null, referrerCustomerId: null, ...改,
    }) as Parameters<typeof saveCustomer>[0];
    /** 像详情页的编辑框那样保存：整份交回，改 里的盖上去 */
    const 编辑 = async (id: string, 改: Record<string, unknown>) => {
      const c = await prisma.customer.findUniqueOrThrow({ where: { id } });
      const 值 = 客户入参({ name: c.name, phone: c.phone, remark: c.remark, salesOwnerId: c.salesOwnerId });
      return saveCustomer({ ...值, id, updatedAt: c.updatedAt.toISOString(), base: 值, ...改 } as Parameters<typeof saveCustomer>[0]);
    };
    const 客户线 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id }, select: { bizLine: true } })).bizLine;

    it("新建客户按首个项目的业务线带出；客户那一格交了个空的也跟项目", async () => {
      当(市场);
      const 外 = await 向导({ 分配方式: 3, 业务线: "外贸" });
      expect(外).toMatchObject({ ok: true });
      if (外.ok) expect(await 客户线(外.customerId)).toBe("外贸");
      const 暂 = await 向导({ 分配方式: 3, 业务线: "暂不分配", 地址: { addrCountry: "", addrProvince: "", addrCity: "", addrDistrict: "", bizLine: null } as never });
      expect(暂).toMatchObject({ ok: true });
      if (暂.ok) expect(await 客户线(暂.customerId)).toBe("暂不分配");
    });

    it("不填被拦：新建没交、交空的都不让建，一行不写；「暂不分配」算填了", async () => {
      当(销售);
      expect(await saveCustomer(客户入参())).toMatchObject({ ok: false, error: 客户业务线必填 });
      expect(await saveCustomer(客户入参({ 企业资料: { bizLine: null } }))).toMatchObject({ ok: false, error: 客户业务线必填 });
      expect(await saveCustomer(客户入参({ 企业资料: { bizLine: "  " } }))).toMatchObject({ ok: false, error: 客户业务线必填 });
      expect(await saveCustomer(客户入参({ 企业资料: { bizLine: "国内" } }))).toMatchObject({ ok: false, error: expect.stringContaining("业务线只能选") });
      expect(await prisma.customer.count()).toBe(0);
      const r = await saveCustomer(客户入参({ 企业资料: { bizLine: "暂不分配" } }));
      expect(r).toMatchObject({ ok: true });
      if (r.ok) expect(await 客户线(r.id)).toBe("暂不分配");
    });

    it("编辑：填了的不许清空；能换成另一种", async () => {
      当(销售);
      const r = await saveCustomer(客户入参({ 企业资料: { bizLine: "内贸" } }));
      if (!r.ok) throw new Error(r.error);
      expect(await 编辑(r.id, { 企业资料: { bizLine: null } })).toMatchObject({ ok: false, error: 客户业务线必填 });
      expect(await 客户线(r.id)).toBe("内贸");
      // 1212A-70h：旧断言「内贸客户（负责人是内贸线）能直接改成外贸」；负责人有线（内贸）时改成别线 = 拒（线上已有的「你是内贸，不能把客户改成外贸」，原来负责人没设线所以没拦）
      expect(await 编辑(r.id, { 企业资料: { bizLine: "外贸" } })).toMatchObject({ ok: false, error: "你是内贸，不能把客户改成外贸。请找系统管理员改" });
      expect(await 客户线(r.id)).toBe("内贸");
      // 换成「暂不分配」不算跨线，照存
      expect(await 编辑(r.id, { 企业资料: { bizLine: "暂不分配" } })).toMatchObject({ ok: true });
      expect(await 客户线(r.id)).toBe("暂不分配");
    });

    it("存量空着的老客户：没交业务线这一格的照存（就地改、别的入口）；编辑框交了空的要补上，补了才存", async () => {
      当(销售);
      const id = (await prisma.customer.create({ data: { name: "老客户", phone: "13922220009", salesOwnerId: 销售 } })).id;
      // 没交这一格：只改备注，存得了，业务线还是空的（不补数）
      expect(await 编辑(id, { remark: "只改备注" })).toMatchObject({ ok: true });
      expect(await patchCustomer(id, "remark", "就地改备注")).toMatchObject({ ok: true });
      expect(await prisma.customer.findUniqueOrThrow({ where: { id }, select: { remark: true, bizLine: true } })).toEqual({ remark: "就地改备注", bizLine: null });
      // 编辑框（带着这一格）保存：空着被拦，别的格也不写
      expect(await 编辑(id, { remark: "编辑框改备注", 企业资料: { bizLine: null } })).toMatchObject({ ok: false, error: 客户业务线必填 });
      expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).remark).toBe("就地改备注");
      expect(await 编辑(id, { remark: "编辑框改备注", 企业资料: { bizLine: "暂不分配" } })).toMatchObject({ ok: true });
      expect(await prisma.customer.findUniqueOrThrow({ where: { id }, select: { remark: true, bizLine: true } })).toEqual({ remark: "编辑框改备注", bizLine: "暂不分配" });
    });
  });

  it("自动分配（非市场成员）：按选的业务线（内贸）分给一位内贸销售，项目不待分配；地址不参与", async () => {
    await prisma.entMember.updateMany({ where: { userId: { in: [销售, 另一销售] } }, data: { line: "内贸" } });
    await setSetting(自动分配不参与key, { [销售经理]: "禁止" });
    当(项运);
    // 地址填的是外国，也照选的业务线（内贸）分（项目组员不是市场成员，不按区域）
    const r = await 向导({ 分配方式: 1, 业务线: "内贸", 地址: { addrCountry: "美国", addrProvince: "", addrCity: "", addrDistrict: "" } });
    expect(r).toMatchObject({ ok: true, 转走: true });
    if (!r.ok) return;
    const p = await 项目of(r.projectId);
    expect([销售, 另一销售]).toContain(p.ownerId);
    // 建的人不是市场：客户不跟着走（P-转-03，只有市场首次分给销售才转客户，X-18）
    expect(p.customer.salesOwnerId).toBe(项运);
    expect([p.assignMode, p.awaitAssignAt, p.bizLine, p.creatorId]).toEqual(["自动分配", null, "内贸", 项运]);
    // A8：建的人留着，「我分出去的线索」查得到
    expect(await prisma.entLeadAssign.count({ where: { projectId: r.projectId, toUserId: p.ownerId, byUserId: 项运 } })).toBe(1);
  });

  it("市场成员自动分配（P-转-26）：业务线交了也不认，按客户区域定——客户在中国大陆 → 内贸，项目、客户都记内贸", async () => {
    await prisma.entMember.updateMany({ where: { userId: { in: [销售, 另一销售] } }, data: { line: "内贸" } });
    await setSetting(自动分配不参与key, { [销售经理]: "禁止" });
    当(市场);
    const r = await 向导({ 分配方式: 1, 业务线: "外贸", 地址: { addrCountry: "中国", addrProvince: "浙江省", addrCity: "", addrDistrict: "" } });
    expect(r).toMatchObject({ ok: true, 转走: true });
    if (!r.ok) return;
    const p = await 项目of(r.projectId);
    expect([销售, 另一销售]).toContain(p.ownerId);
    expect(p.bizLine).toBe("内贸");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: r.customerId } })).bizLine).toBe("内贸");
  });

  it("市场成员自动分配、客户和项目都没填区域：业务线不用选（交 null 也能建），按全部销售分、提示补区域；项目不记线、客户记暂不分配", async () => {
    await setSetting(自动分配不参与key, { [销售经理]: "禁止" });
    当(市场);
    const r = await 向导({ 分配方式: 1, 业务线: null, 没手机: true });
    expect(r).toMatchObject({ ok: true, 转走: true });
    if (!r.ok) return;
    expect(r.提示).toContain(区域未填提示);
    const p = await 项目of(r.projectId);
    expect([销售, 另一销售]).toContain(p.ownerId);
    expect(p.bizLine).toBeNull();
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: r.customerId } })).bizLine).toBe("暂不分配");
  });

  it("分配方向（11-18）：没交按 区域 → 电话 → 本人事业部；交了按交的；乱交的拦下", async () => {
    await setSetting(自动分配不参与key, { [销售经理]: "禁止" });
    await prisma.entMember.updateMany({ where: { userId: 销售 }, data: { line: "内贸" } });
    await prisma.entMember.updateMany({ where: { userId: 另一销售 }, data: { line: "外贸" } });
    当(市场);
    // 区域、地址都没有：大陆手机号 → 内贸
    const a = await 向导({ 分配方式: 1, 业务线: null });
    expect(a).toMatchObject({ ok: true, 转走: true });
    if (a.ok) expect([(await 项目of(a.projectId)).ownerId, (await 项目of(a.projectId)).bizLine]).toEqual([销售, "内贸"]);
    // 手动改成外贸：大陆手机号也按外贸
    const b = await 向导({ 分配方式: 1, 业务线: null, 分配方向: "外贸" });
    expect(b).toMatchObject({ ok: true, 转走: true });
    if (b.ok) expect([(await 项目of(b.projectId)).ownerId, (await 项目of(b.projectId)).bizLine]).toEqual([另一销售, "外贸"]);
    // 没手机、没区域：本人事业部（外贸）
    await prisma.entMember.update({ where: { userId: 市场 }, data: { line: "外贸" } });
    const c = await 向导({ 分配方式: 1, 业务线: null, 没手机: true });
    if (c.ok) expect((await 项目of(c.projectId)).bizLine).toBe("外贸");
    expect(c).toMatchObject({ ok: true });
    // 乱交：拦下、不建
    const 前 = await prisma.project.count();
    expect(await 向导({ 分配方式: 1, 业务线: null, 分配方向: "东南亚" })).toMatchObject({ ok: false, error: "分配方向只能选内贸或外贸" });
    expect(await prisma.project.count()).toBe(前);
  });

  it("分配方向（审核 11-18 P2-4）：建档时算的方向、记进业务线的线、实际分的线是同一个（不按库里的号顺序重算）；默认算的不存手选方向", async () => {
    await setSetting(自动分配不参与key, { [销售经理]: "禁止" });
    await prisma.entMember.updateMany({ where: { userId: 销售 }, data: { line: "内贸" } });
    await prisma.entMember.updateMany({ where: { userId: 另一销售 }, data: { line: "外贸" } });
    当(市场);
    const 渠 = (await prisma.channel.findFirst()) ?? (await prisma.channel.create({ data: { name: "小红", channelOwnerId: 老板 } }));
    // 客户电话空；联系人电话是国外号，另一个号是大陆手机：按界面上的顺序先看到国外号 → 外贸，记进业务线，建好再分 原样用这一个
    const r = await 建档向导({
      客户: {
        name: "号序客户", phone: "", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
        salesOwnerId: 市场, channelId: 渠.id, referrerCustomerId: null,
      },
      联系人: { name: "王经理", position: "采购", phone: "+14155550123", 号码们: [{ kind: "phone", value: "13912345678" }] },
      项目: { name: "号序项目", amount: 0, currency: "CNY", ownerId: 市场, 业务线: null, 分配方式: 1 },
      跟进: { type: "PHONE", content: "聊了需求", occurredAt: "2026-10-20 10:00", 节点: "潜客培育", 明确回复: false },
    });
    expect(r).toMatchObject({ ok: true, 转走: true });
    if (!r.ok) return;
    const p = await 项目of(r.projectId);
    expect([p.bizLine, p.assignDir, p.ownerId]).toEqual(["外贸", null, 另一销售]);
    expect((await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: r.projectId } })).line).toBe("外贸");
  });

  it("分配方向（审核 11-18 P2-4）：建好再分 交来的建档方向原样用，不按库里的号重算；理由照来源写，不当成手动", async () => {
    await setSetting(自动分配不参与key, { [销售经理]: "禁止" });
    await prisma.entMember.updateMany({ where: { userId: 销售 }, data: { line: "内贸" } });
    await prisma.entMember.updateMany({ where: { userId: 另一销售 }, data: { line: "外贸" } });
    当(市场);
    // 暂不分配先留在我名下；客户电话是大陆手机（库里重算会是内贸）
    const a = await 向导({ 分配方式: 3, 业务线: "暂不分配" });
    expect(a).toMatchObject({ ok: true });
    if (!a.ok) return;
    const r = await 向导自动分配(a.projectId, { 线: "外贸", 来源: "电话" });
    expect(r).toMatchObject({ ok: true, toUserId: 另一销售 });
    if (r.ok) {
      expect(r.为什么).toContain("按电话（国外号码）：外贸");
      expect(r.为什么).not.toContain("按选的");
    }
    expect(await 向导自动分配(a.projectId, { 线: "东南亚", 来源: "电话" })).toMatchObject({ ok: false, error: "分配方向只能选内贸或外贸" });
  });

  it("自动分配抛错（动作没登记）：客户和项目照样建成，留在新线索待分配，提示说没分出去", async () => {
    当(市场);
    const g = globalThis as unknown as { __agentPageActs?: unknown };
    const 原 = g.__agentPageActs;
    g.__agentPageActs = undefined;
    const 静 = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const r = await 向导({ 分配方式: 1 });
      expect(r).toMatchObject({ ok: true, 转走: false });
      if (!r.ok) return;
      expect(JSON.stringify(r)).toContain("没分出去");
      const p = await 项目of(r.projectId);
      expect(p.ownerId).toBe(市场);
      expect(p.awaitAssignAt).not.toBeNull();
    } finally {
      g.__agentPageActs = 原;
      静.mockRestore();
    }
  });

  /** 把「向导自动分配」换成：先把项目负责人改掉、再抛错 */
  async function 改负责人再抛错(新负责人: () => string) {
    const g = globalThis as unknown as { __agentPageActs?: Record<string, unknown> };
    const 原 = g.__agentPageActs;
    g.__agentPageActs = { ...原, 向导自动分配: async (id: string) => { await prisma.project.update({ where: { id }, data: { ownerId: 新负责人() } }); throw new Error("分完才抛"); } };
    const 静 = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      return await 向导({ 分配方式: 1 });
    } finally {
      g.__agentPageActs = 原;
      静.mockRestore();
    }
  }

  it("自动分配分完才抛错：说已分出去，不标待分配", async () => {
    当(市场);
    const r = await 改负责人再抛错(() => 另一销售);
    expect(r).toMatchObject({ ok: true, 转走: true });
    if (!r.ok) return;
    expect(JSON.stringify(r)).not.toContain("没分出去");
    const p = await 项目of(r.projectId);
    expect([p.ownerId, p.awaitAssignAt]).toEqual([另一销售, null]);
  });

  it("自动分配抛错后负责人为空：按没分出去走待分配，不说已分出去", async () => {
    当(市场);
    const r = await 改负责人再抛错(() => "");
    expect(r).toMatchObject({ ok: true, 转走: false });
    if (!r.ok) return;
    expect(JSON.stringify(r)).toContain("没分出去");
    expect(JSON.stringify(r)).not.toContain("分出去了");
    expect((await 项目of(r.projectId)).awaitAssignAt).not.toBeNull();
  });

  it("自动分配 + 业务线「暂不分配」（非市场成员）：不自动分，留在新线索待分配，不发提醒（A7）", async () => {
    await prisma.entMember.updateMany({ where: { userId: { in: [销售, 另一销售] } }, data: { line: "内贸" } });
    当(销售经理);
    const r = await 向导({ 分配方式: 1, 业务线: "暂不分配" });
    expect(r).toMatchObject({ ok: true, 转走: false });
    if (!r.ok) return;
    expect(r.提示).toMatch("业务线是「暂不分配」，不自动分");
    const p = await 项目of(r.projectId);
    expect([p.ownerId, p.assignMode, p.bizLine, p.awaitAssignAt === null]).toEqual([销售经理, "自动分配", "暂不分配", false]);
    expect(await prisma.entLeadAssign.count()).toBe(0);
    expect(await prisma.setting.count({ where: { key: { startsWith: "entLeadFullNotice:" } } })).toBe(0);
  });

  it("自动分配没人可分（这条线没人）：留在新线索待分配，提醒市场管理、销售管理、总管理员；之后手动分出去清掉待分配", async () => {
    // 两个销售都只做内贸、销售经理禁止自动分配：外贸这条线没人（市场成员按客户区域定：客户在美国 → 外贸）
    await prisma.entMember.updateMany({ where: { userId: { in: [销售, 另一销售] } }, data: { line: "内贸" } });
    await setSetting(自动分配不参与key, { [销售经理]: "禁止" });
    当(市场);
    const r = await 向导({ 分配方式: 1, 业务线: null, 地址: { addrCountry: "美国", addrProvince: "", addrCity: "", addrDistrict: "" } });
    expect(r).toMatchObject({ ok: true, 转走: false });
    if (!r.ok) return;
    expect(r.提示).toMatch("已提醒能分配的人（本线销售管理、总管理员等）");
    expect((await 项目of(r.projectId)).awaitAssignAt).not.toBeNull();
    // 铃铛 + 飞书一事一条（11-21 起不再写 Setting 快照，首页那一行现数）；提示只说一种落点，不带「留在原处，可以手动指派」
    expect(await prisma.entNotice.count({ where: { userId: 总管, kind: "待分配" } })).toBe(1);
    expect(await prisma.setting.count({ where: { key: `entLeadFullNotice:${总管}` } })).toBe(0);
    expect(r.提示).not.toMatch(/留在原处|可以手动指派/);
    // 外贸项目只能指派给外贸线的人：先把销售改成外贸线（1212A-70h：旧写法改成没设线 = 两边都做，新规则下没设线的人接不了，改成外贸）
    await prisma.entMember.update({ where: { userId: 销售 }, data: { line: "外贸" } });
    expect(await 分配线索({ projectId: r.projectId, toUserId: 销售 })).toMatchObject({ ok: true });
    const p = await 项目of(r.projectId);
    expect([p.ownerId, p.awaitAssignAt]).toEqual([销售, null]);
  });

  it("其他角色（渠道运营、项目组员）能新建线索：下拉 = 指定 / 自动 / 公海捞取 / 暂不分配；建给自己、指定别人、放公海都成，选个人自持被拦（11-01）", async () => {
    for (const 谁 of [渠道, 项运]) expect((await 我能用的分配方式({ id: 谁, role: "SALES" })).map((x) => x.i)).toEqual([0, 1, 2, 3]);
    当(渠道);
    const a = await 向导({});
    const b = await 向导({ 分配方式: 0, ownerId: 销售 });
    当(项运);
    const c = await 向导({ 分配方式: 2 });
    // 放公海的进了公海就没负责人（11-01 C-01），建的人记在留痕里
    for (const [r, 谁] of [[a, 渠道], [b, 销售], [c, ""]] as const) {
      expect(r).toMatchObject({ ok: true });
      if (r.ok) expect((await 项目of(r.projectId)).ownerId).toBe(谁);
    }
    if (c.ok) expect((await 项目of(c.projectId)).pooledAt).not.toBeNull();
    if (c.ok) expect(await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: c.projectId, kind: "pool-release" } })).toMatchObject({ fromOwnerId: 项运 });
    expect(await 向导({ 分配方式: 4 })).toMatchObject({ ok: false });
  });

  it("没传分配方式（老草稿）：选了别人 = 指定，建给自己 = 个人自持，用不了个人自持的 = 暂不分配", async () => {
    当(销售);
    // 11-09 起销售成员默认不能指定：老草稿选了别人照样当指定，被拦下、一行不写
    expect(await 向导({ ownerId: 另一销售 })).toMatchObject({ ok: false });
    expect(await prisma.project.count()).toBe(0);
    当(销售经理);
    const a = await 向导({ ownerId: 另一销售 });
    当(销售);
    const b = await 向导({});
    当(市场);
    const c = await 向导({});
    for (const [r, 谁] of [[a, 另一销售], [b, 销售], [c, 市场]] as const) {
      expect(r).toMatchObject({ ok: true });
      if (r.ok) expect((await 项目of(r.projectId)).ownerId).toBe(谁);
    }
    const 审计 = await prisma.auditLog.findMany({ where: { entity: "Project", action: "create" }, select: { summary: true }, orderBy: { at: "asc" } });
    expect(审计.map((x) => x.summary.match(/分配方式「(.+?)」/)?.[1])).toEqual(["指定分配", "个人自持", "暂不分配"]);
  });

  it("不是企业版：不看分配方式，照负责人建", async () => {
    mocks.企业版 = false;
    当(销售);
    expect(await 我能用的分配方式({ id: 销售, role: "SALES" })).toEqual([]);
  });
});
