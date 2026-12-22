/**
 * 1213A-70：「谁能新建」（71，新建客户限角色）和「不能新建别线」（70）叠在一起时，谁先拦、提示哪一句。
 * 顺序（各入口一致）：71 先（角色不在 销售 / 渠道运营 / 项目运营 → 「你的角色不能新建客户…」），70 后（角色够了、线不对 → 「你是X，不能新建Y客户…」）。
 * 开关关着时只剩 70。编辑名下客户不过 71（只管新建），只过 70 的「改成别线」。数据全是编的，不依赖真实今天。
 */
import { 北京日期 } from "./helpers/beijing-date";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 设新建限角色 } from "@/app/(app)/settings/create-roles-actions";
import { setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 角色不能新建话 } from "@/lib/enterprise/permissions";
import { 新建别线话, 改成别线话, 留自己名下话 } from "@/lib/enterprise/owner-same-line-core";

afterAll(() => prisma.$disconnect());
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 内销: 人, 内销管: 人, 内市场: 人, 内总: 人, 外渠兼市场: 人, 内销兼销售管: 人, 内项目组员: 人;
let 号序 = 0;

const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); invalidateSettingsCache(); return 以谁的身份(u.id, fn); };
const 新号 = () => `139001${String(++号序).padStart(5, "0")}`;
const 客户入参 = (u: 人, 名: string, 线: string | null, 补: Record<string, unknown> = {}) => ({
  name: 名, phone: 新号(), school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: u.id, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: 线 }, ...补,
});
const 跟进 = { type: "PHONE", content: "电话聊了需求", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false };
const 向导入参 = (u: 人, 名: string, 客户线: string | null, 项目线: string) => ({
  客户: 客户入参(u, 名, 客户线), 联系人: { name: "王经理", position: "采购", phone: 新号() },
  项目: { name: "一期", amount: 0, currency: "CNY", ownerId: u.id, 业务线: 项目线 }, 跟进,
}) as never;
const 只建入参 = (u: 人, 名: string, 线: string | null) => ({ 客户: 客户入参(u, 名, 线), 联系人: { name: "李经理", position: "采购", phone: "" }, 跟进 }) as never;
const 开 = async (on: boolean) => { const r = await 以(系统管理员, () => 设新建限角色(on)); expect(r).toEqual({ ok: true }); };
const 错 = (r: unknown) => (r as { ok?: boolean; error?: string }).ok === false ? (r as { error?: string }).error : undefined;
const 行数 = async () => ({ 客户: await prisma.customer.count(), 项目: await prisma.project.count() });

const 内贸拒外贸客户 = 新建别线话("内贸", "外贸", "客户");
const 外贸拒内贸客户 = 新建别线话("外贸", "内贸", "客户");
const 内贸拒外贸项目 = 新建别线话("内贸", "外贸", "项目");

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  系统管理员 = await 造人("sysadm", "ADMIN", "director", null);
  内销 = await 造人("n-sales", "SALES", "sales", "内贸");
  内销管 = await 造人("n-mgr", "MANAGER", "sales_mgr", "内贸");
  内市场 = await 造人("n-mkt", "SALES", "marketing_mgr", "内贸");
  内总 = await 造人("n-dir", "ADMIN", "director", "内贸");
  外渠兼市场 = await 造人("w-chmkt", "SALES", "channel_ops,marketing_mgr", "外贸");
  内销兼销售管 = await 造人("n-mgrsales", "MANAGER", "sales_mgr,sales", "内贸");
  内项目组员 = await 造人("n-po", "SALES", "project_ops", "内贸");
  expect(内贸拒外贸客户).toBeTruthy();
});

describe("提示话本身：两句不一样，不会互相冒充", () => {
  it("角色话不提业务线；别线话点明两条线并给「邀请加入项目组」", () => {
    expect(角色不能新建话).not.toContain("业务线");
    expect(内贸拒外贸客户).toContain("你是内贸，不能新建外贸客户");
    expect(内贸拒外贸客户).not.toBe(角色不能新建话);
  });
});

describe("开关开着：71 先拦（角色），角色够了才轮到 70（线）", () => {
  it("销售管理 / 市场管理 / 条线总管理（角色不在名单）新建外贸客户：三个入口都说「角色不能新建」，不说别线，库里不多行", async () => {
    await 开(true);
    for (const u of [内销管, 内市场, 内总]) {
      const 前 = await 行数();
      expect(错(await 以(u, () => saveCustomer(客户入参(u, `甲-${u.name}`, "外贸") as never))), `${u.name} saveCustomer`).toBe(角色不能新建话);
      expect(错(await 以(u, () => 建档向导(向导入参(u, `乙-${u.name}`, "外贸", "外贸")))), `${u.name} 建档向导`).toBe(角色不能新建话);
      expect(错(await 以(u, () => 建档只建客户(只建入参(u, `丙-${u.name}`, "外贸")))), `${u.name} 只建客户`).toBe(角色不能新建话);
      expect(await 行数(), u.name).toEqual(前);
    }
  });
  it("销售（角色够）新建外贸客户：三个入口都说「你是内贸，不能新建外贸客户」（70），不说角色", async () => {
    await 开(true);
    const 前 = await 行数();
    expect(错(await 以(内销, () => saveCustomer(客户入参(内销, "销售甲", "外贸") as never)))).toBe(内贸拒外贸客户);
    expect(错(await 以(内销, () => 建档向导(向导入参(内销, "销售乙", "外贸", "外贸"))))).toBe(内贸拒外贸客户);
    expect(错(await 以(内销, () => 建档只建客户(只建入参(内销, "销售丙", "外贸"))))).toBe(内贸拒外贸客户);
    expect(await 行数()).toEqual(前);
  });
  it("71 开着、内贸项目组员（过 71）建外贸客户：三个入口都报 70 那句，库里 0 行", async () => {
    await 开(true);
    const 前 = await 行数();
    expect(错(await 以(内项目组员, () => saveCustomer(客户入参(内项目组员, "组员甲", "外贸") as never)))).toBe(内贸拒外贸客户);
    expect(错(await 以(内项目组员, () => 建档向导(向导入参(内项目组员, "组员乙", "外贸", "外贸"))))).toBe(内贸拒外贸客户);
    expect(错(await 以(内项目组员, () => 建档只建客户(只建入参(内项目组员, "组员丙", "外贸"))))).toBe(内贸拒外贸客户);
    expect(await 行数()).toEqual(前);
  });
  it("销售新建内贸客户、「暂不分配」客户：都过（两道都不拦）", async () => {
    await 开(true);
    const a = await 以(内销, () => saveCustomer(客户入参(内销, "销售内贸", "内贸") as never));
    expect((a as { ok?: boolean }).ok, JSON.stringify(a)).toBe(true);
    const b = await 以(内销, () => saveCustomer(客户入参(内销, "销售暂不分配", "暂不分配") as never));
    expect((b as { ok?: boolean }).ok, JSON.stringify(b)).toBe(true);
  });
  it("外贸线「渠道运营 + 市场管理」（渠道运营过 71）新建内贸客户：记在自己名下 70 拦，句子是「不能留在自己名下」（E-1535）；建外贸过", async () => {
    await 开(true);
    expect(错(await 以(外渠兼市场, () => saveCustomer(客户入参(外渠兼市场, "渠道甲", "内贸") as never)))).toBe(留自己名下话("内贸"));
    const ok = await 以(外渠兼市场, () => saveCustomer(客户入参(外渠兼市场, "渠道乙", "外贸") as never));
    expect((ok as { ok?: boolean }).ok, JSON.stringify(ok)).toBe(true);
  });
  it("销售管理兼销售（销售过 71）新建外贸项目：70 拦「你是内贸，不能新建外贸项目」；整个向导什么都不写", async () => {
    await 开(true);
    const 前 = await 行数();
    expect(错(await 以(内销兼销售管, () => 建档向导(向导入参(内销兼销售管, "兼职甲", "内贸", "外贸"))))).toBe(内贸拒外贸项目);
    expect(await 行数()).toEqual(前);
  });
});

describe("内贸市场成员建「暂不分配」客户、地址在国外、选自动分配（12-13 审后）：向导和「只建客户」一致", () => {
  const 向导自动 = (u: 人, 名: string, 客户线: string | null, 补: Record<string, unknown> = {}) => ({
    客户: { ...客户入参(u, 名, 客户线), 企业资料: { bizLine: 客户线, addrCountry: "美国" } }, 联系人: { name: "王经理", position: "采购", phone: 新号() },
    项目: { name: "一期", amount: 0, currency: "CNY", ownerId: u.id, 分配方式: 1, ...补 }, 跟进,
  }) as never;
  const 开自动分配 = async () => { await setSetting(规则.线索分配.key, true); invalidateSettingsCache(); };
  it("「只建客户」放行；建档向导也放行（线由地址自动定为外贸，不算他新建外贸项目），不报「不能新建外贸项目」", async () => {
    await 开(false);
    await 开自动分配();
    const a = await 以(内市场, () => 建档只建客户({ 客户: { ...客户入参(内市场, "只建暂不分配", "暂不分配"), 企业资料: { bizLine: "暂不分配", addrCountry: "美国" } }, 联系人: { name: "李经理", position: "采购", phone: "" }, 跟进 } as never));
    expect(错(a), JSON.stringify(a)).toBeUndefined();
    const b = await 以(内市场, () => 建档向导(向导自动(内市场, "向导暂不分配", "暂不分配")));
    expect(错(b) ?? "", JSON.stringify(b)).not.toContain("不能新建");
    expect(错(b) ?? "", JSON.stringify(b)).not.toContain("没开");
    expect(await prisma.project.count({ where: { name: "一期" } }), JSON.stringify(b)).toBe(1);
  });
  it("明确选了别线、选自动分配的也放行（E-1535，原 E-1247 B 是拦）：客户标外贸、没选线按地址定到外贸、手选分配方向外贸，项目线都记外贸", async () => {
    await 开(false);
    await 开自动分配();
    expect(错(await 以(内市场, () => 建档向导(向导自动(内市场, "标外贸", "外贸"))))).toBeUndefined();
    expect(错(await 以(内市场, () => 建档向导(向导自动(内市场, "没选线", null))))).toBeUndefined();
    expect(错(await 以(内市场, () => 建档向导(向导自动(内市场, "手选外贸", "暂不分配", { 分配方向: "外贸" }))))).toBeUndefined();
    expect(await prisma.project.count({ where: { name: "一期", bizLine: "外贸", creatorId: 内市场.id } })).toBe(3);
  });
});

describe("开关关着：只剩 70", () => {
  it("销售管理 / 市场管理 / 条线总管理新建外贸客户：都说线的话（不说角色话；市场管理记在自己名下说「不能留在自己名下」，E-1535）；系统管理员不管", async () => {
    await 开(false);
    for (const u of [内销管, 内市场, 内总]) {
      expect(错(await 以(u, () => saveCustomer(客户入参(u, `关-${u.name}`, "外贸") as never))), u.name).toBe(u === 内市场 ? 留自己名下话("外贸") : 内贸拒外贸客户);
    }
    const 管 = await 以(系统管理员, () => saveCustomer(客户入参(系统管理员, "关-系统管理员", "外贸") as never));
    expect([内贸拒外贸客户, 外贸拒内贸客户, 角色不能新建话]).not.toContain(错(管) ?? "");
  });
  it("拨开关后同一个人下一次调用换一句：关着说别线话，开着说角色话，再关又回别线话", async () => {
    await 开(false);
    expect(错(await 以(内销管, () => saveCustomer(客户入参(内销管, "拨-1", "外贸") as never)))).toBe(内贸拒外贸客户);
    await 开(true);
    expect(错(await 以(内销管, () => saveCustomer(客户入参(内销管, "拨-2", "外贸") as never)))).toBe(角色不能新建话);
    await 开(false);
    expect(错(await 以(内销管, () => saveCustomer(客户入参(内销管, "拨-3", "外贸") as never)))).toBe(内贸拒外贸客户);
  });
});

describe("编辑名下客户：71 不管（只管新建），70 管「改成别线」", () => {
  it("开着：销售管理（角色不够新建）改自己名下客户的备注照常保存；销售把名下内贸客户改成外贸 = 70 的「改成别线」话", async () => {
    await 开(true);
    const 管客 = await prisma.customer.create({ data: { name: "管的客户", phone: "", salesOwnerId: 内销管.id, bizLine: "内贸" } });
    const 销客 = await prisma.customer.create({ data: { name: "销的客户", phone: "", salesOwnerId: 内销.id, bizLine: "内贸" } });
    const 交 = async (id: string, 线: string, 备注: string | null) => {
      const c_ = await prisma.customer.findUniqueOrThrow({ where: { id } });
      const 值 = { name: c_.name, phone: c_.phone, school: c_.school, grade: c_.grade, major: c_.major, followStatus: c_.followStatus, decisionStatus: c_.decisionStatus, expectedSignAt: c_.expectedSignAt, remark: c_.remark, salesOwnerId: c_.salesOwnerId, channelId: c_.channelId, referrerCustomerId: c_.referrerCustomerId, channelOwnerId: c_.channelOwnerId, custStatus: c_.custStatus };
      return { id: c_.id, updatedAt: c_.updatedAt.toISOString(), base: 值, ...值, remark: 备注, 企业资料: { bizLine: 线 } } as unknown as Parameters<typeof saveCustomer>[0];
    };
    const 改备注 = await 以(内销管, async () => saveCustomer(await 交(管客.id, "内贸", "改了备注")));
    expect(错(改备注), JSON.stringify(改备注)).toBeUndefined();
    const 改线 = await 以(内销, async () => saveCustomer(await 交(销客.id, "外贸", null)));
    expect(错(改线)).toBe(改成别线话("内贸", "内贸", "外贸", "客户"));
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 销客.id } })).bizLine).toBe("内贸");
  });
});
