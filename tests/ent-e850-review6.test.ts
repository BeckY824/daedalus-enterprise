/**
 * E-850 审查必改 6：号码线 / 名字线不能被「点过同事 B 的不是」绕过——撞到的里有公海 / 本人名下 / 同组的客户 A，撞的都点过否 / 名撞放行 一律 false。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 建档向导, type 建档向导输入 } from "@/app/(app)/projects/actions";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import { 客户名查重, 号码撞上, 名撞放行 } from "@/lib/enterprise/dupe-ledger";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 查重提示 } from "@/lib/enterprise/contact-format";
import { 客户电话撞号 } from "@/lib/enterprise/customer-phone-db";

const 号码 = "13800138000";
let 负责人 = "";
let 录入人 = "";
let 客户id = "";
let 渠道 = "";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  负责人 = (await prisma.user.create({ data: { id: "own1", email: "own1@x.test", name: "小甲", title: "", role: "SALES", password: "x" } })).id;
  录入人 = (await prisma.user.create({ data: { id: "rec1", email: "rec1@x.test", name: "小乙", title: "", role: "SALES", password: "x" } })).id;
  // 录入人有直属上级（审批人）；没审批人时二次新建自动放行，另见 ent-repeat-inquiry-v1.test.ts
  const 上级 = (await prisma.user.create({ data: { id: "mgr1", email: "mgr1@x.test", name: "小管", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 上级, bizRole: "sales_mgr", line: "内贸" }, { userId: 负责人, bizRole: "sales", line: "内贸" }, { userId: 录入人, bizRole: "sales", line: "内贸", managerId: 上级 }] });
  渠道 = (await prisma.channel.create({ data: { name: "展会", channelOwnerId: 负责人 } })).id;
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人, createdAt: new Date(Date.now() - 400 * 864e5), contacts: { create: { name: "", phone: 号码, isPrimary: true } } } });
  客户id = 客户.id;
  await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户id, ownerId: 负责人, creatorId: 负责人, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: new Date(Date.now() - 400 * 864e5), updatedAt: new Date(Date.now() - 400 * 864e5) } });
  mocks.user = { id: 录入人, name: "小乙", role: "SALES", email: "rec1@x.test" };
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });


// 跟进时间按当前时钟算（不写死日历日期）
const 昨天 = () => { const d = new Date(Date.now() - 864e5); const 补 = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${补(d.getMonth() + 1)}-${补(d.getDate())} 10:00`; };
const 输入 = (name: string): 建档向导输入 => ({
  客户: { name, phone: 号码, school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: 录入人, channelId: 渠道, referrerCustomerId: null },
  联系人: { name: "王经理", position: "采购", phone: 号码 },
  项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 录入人, 业务线: "内贸", channelId: 渠道 },
  跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: 昨天(), 节点: "潜客培育", 明确回复: false },
} as 建档向导输入);
const 点不是 = async (撞号id: string) => expect(await 确认重复咨询(撞号id, false, "不是同一家，只是同名")).toMatchObject({ ok: true });
const 另一位同事 = async (id: string, 名: string, extra: { name?: string; phone?: string; placeholder?: boolean } = {}) => {
  const u = await prisma.user.create({ data: { id, email: extra.placeholder ? 无负责人占位邮箱 : `${id}@x.test`, name: 名, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  const c = await prisma.customer.create({ data: { name: extra.name ?? "编的客户甲", phone: "", salesOwnerId: u.id, createdAt: new Date(Date.now() - 300 * 864e5), contacts: { create: { name: "", phone: extra.phone ?? "", isPrimary: true } } } });
  await prisma.project.create({ data: { name: `项目${id}`, customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: new Date(Date.now() - 300 * 864e5), updatedAt: new Date(Date.now() - 300 * 864e5) } });
  return c;
};


const 号 = () => { const v = 验号码("手机号", 号码); if (!v.ok) throw new Error("号码不合格"); return { 类型: "手机号" as const, 值: v.值, 键: v.键 }; };
const 点掉B = async () => { const 一 = await 号码撞上(录入人, null, 号()); await 点不是(一!.撞号id!); };
const 号放行 = async (我 = 录入人) => {
  const { 撞的都点过否 } = await import("@/lib/enterprise/repeat-inquiry-v1");
  const { 全公司查号 } = await import("@/lib/enterprise/contact-dedupe");
  const n = 号();
  return 撞的都点过否(prisma, 我, await 全公司查号(prisma, n.类型, n.值, n.键), n.值);
};
const 加客户A = async (种: "本人" | "公海" | "同组", 名 = "编的客户甲") => {
  if (种 === "本人") {
    return prisma.customer.create({ data: { name: 名, phone: "", salesOwnerId: 录入人, createdAt: new Date(Date.now() - 100 * 864e5), contacts: { create: { name: "", phone: 号码, isPrimary: true } } } });
  }
  const c = await 另一位同事("own9", "小戊", { name: 名, phone: 号码 });
  if (种 === "公海") await prisma.customerPool.create({ data: { customerId: c.id } });
  else {
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: c.id } });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 录入人, inviteStatus: "JOINED" } });
  }
  return c;
};

/** 提示文字要指到 A（公海 / 本人 / 同组），不落在已点过「不是」的 B（小甲）上 */
const 指到A = (提示: string, 种: "本人" | "公海" | "同组") => {
  if (种 === "本人") expect(提示).toContain(查重提示.我的通讯录已有);
  else if (种 === "公海") expect(提示).toContain(查重提示.公海待捞);
  else { expect(提示).toContain("小戊"); expect(提示).not.toContain("小甲"); }
};

describe("必改 6：点过同事 B 的不是，绕不过本人 / 公海 / 同组的 A", () => {
  it("基线：只撞 B、点过 B = 放行", async () => {
    await 点掉B();
    expect(await 号放行()).toBe(true);
  });
  it("基线：只点过 B 时建档向导能建成", async () => {
    await 点掉B();
    const 前 = await prisma.customer.count();
    const r = await 建档向导(输入("编的客户己"));
    expect(r.ok).toBe(true);
    expect(await prisma.customer.count()).toBe(前 + 1);
  });
  it("反例：点过 B 又撞到占位负责人 / 无负责人的 C（免点）→ 放行 true", async () => {
    await 点掉B();
    await 另一位同事("ph3", "占位", { placeholder: true, name: "编的客户丁", phone: 号码 });
    expect(await 号放行()).toBe(true);
  });
  for (const 种 of ["本人", "公海", "同组"] as const) {
    it(`号码线：点过 B + A ${种} → 撞的都点过否 = false，建档向导仍拦、不建重复客户`, async () => {
      await 加客户A(种);
      await 点掉B();
      expect(await 号放行()).toBe(false);
      const 前 = await prisma.customer.count();
      const r = await 建档向导(输入("编的客户己"));
      expect(r.ok).toBe(false);
      指到A((r as { error: string }).error, 种);
      expect(await prisma.customer.count()).toBe(前);
      // 保存页的号码查重（客户电话撞号）同口径：提示指到 A、不是 B
      const 提示 = await 客户电话撞号(prisma, undefined, 号(), 录入人, null);
      指到A(提示 ?? "", 种);
    });
    if (种 !== "公海") it(`名字线：点过 B + A ${种} → 名撞放行 = false`, async () => {
      // 名字线按名候选不含公海客户（本来就不撞、不出卡），所以只测本人 / 同组
      const 撞 = await 客户名查重(录入人, null, "编的客户甲");
      await 点不是((撞 as { 撞: { 撞号id: string } }).撞.撞号id);
      expect(await 名撞放行(录入人, "编的客户甲")).toBe(true);
      // 注：「本人」这条在 E-850 必改 6 之前也是 false（名撞放行 里「命中有本人名下 → false」本来就有），只守住不退化；同组才是新代码守的场景
      await 加客户A(种);
      expect(await 名撞放行(录入人, "编的客户甲")).toBe(false);
    });
  }
  it("撞到的只有不出卡客户（公海 / 本人 / 占位负责人）→ false", async () => {
    const { 撞的都点过否 } = await import("@/lib/enterprise/repeat-inquiry-v1");
    const A公海 = await 加客户A("公海");
    const A本人 = await 加客户A("本人", "编的客户乙");
    const 占 = await 另一位同事("ph2", "占位", { placeholder: true, name: "编的客户丙" });
    expect(await 撞的都点过否(prisma, 录入人, [A公海.id], 号码)).toBe(false);
    expect(await 撞的都点过否(prisma, 录入人, [A本人.id], 号码)).toBe(false);
    expect(await 撞的都点过否(prisma, 录入人, [占.id], 号码)).toBe(false);
  });
  it("别人点过「不是」不替我跳过", async () => {
    mocks.user = { id: "own1", name: "小甲", role: "SALES", email: "own1@x.test" };
    await 另一位同事("own5", "小己", { name: "编的客户庚", phone: 号码 });
    const 一 = await 号码撞上("own5", null, 号());
    // 小己点自己撞到的小甲客户的「不是」
    mocks.user = { id: "own5", name: "小己", role: "SALES", email: "own5@x.test" };
    await 点不是(一!.撞号id!);
    expect(await 号放行("own5")).toBe(false); // 还有小甲、小己自己的 → 含本人名下
    expect(await 号放行(录入人)).toBe(false);
  });
});
