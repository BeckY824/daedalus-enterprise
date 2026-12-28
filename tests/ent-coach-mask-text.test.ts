/**
 * 教练（纯教练、兼教练）看别人客户时，下一步文字、X³ 改联系人备注卡的「现在是」里手写的号码、微信号也打码。
 * 自己名下、下属、进了组的照旧给全；普通销售、市场账号一格不变。数据全是编的。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); }, useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入授权读取 } from "@/lib/capability";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { TOOL_MAP } from "@/lib/agent/tools";
import { 客户页沟通两样, 跟进去处们 } from "@/lib/enterprise/customer-follow-feed";
import { 正文号打码 } from "@/lib/enterprise/talk-mask";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import 客户页 from "@/app/(app)/customers/[id]/page";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 文 = (x: unknown) => {
  const 见过 = new WeakSet<object>();
  return JSON.stringify(x, (_k, v) => {
    if (v && typeof v === "object") { if (见过.has(v)) return undefined; 见过.add(v); }
    return typeof v === "bigint" ? String(v) : v;
  }) ?? "";
};

const 下一步 = "周五回电 13900000104，微信 sample_wx04", 备注 = "备用 13900000103，微信 sample_wx03";
const 下一步号 = /13900000104|sample_wx04/, 备注号 = /13900000103|sample_wx03/;
const 人们: Record<string, 人> = {}, 件: Record<string, { c: string; p: string }> = {};
const 还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 功能: [] } }) as never);

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true); // 关着时兼教练全放行，测不出来
  invalidateSettingsCache();
  人们.纯教练 = await 造人("coach", "coach");
  人们.兼教练 = await 造人("both", "sales,coach");
  人们.兼教练主管 = await 造人("both_mgr", "sales_mgr,coach");
  人们.销售 = await 造人("sale", "sales");
  人们.下属 = await 造人("sub", "sales", 人们.兼教练主管.id);
  人们.市管 = await 造人("mkt_mgr", "marketing_mgr");
  人们.市场 = await 造人("mkt", "market", 人们.市管.id);
  for (const [名, 主, 组员] of [["别人", "销售", null], ["自己", "兼教练", null], ["进组", "销售", "兼教练"], ["下属", "下属", null]] as const) {
    const c = (await prisma.customer.create({ data: { name: `样本客户${名}`, phone: "", salesOwnerId: 人们[主].id, channelOwnerId: 人们.市场.id } })).id;
    const 联 = await prisma.contact.create({ data: { customerId: c, name: `联系人${名}`, isPrimary: true, remark: 备注 } });
    const p = (await prisma.project.create({ data: { customerId: c, contactId: 联.id, name: `样本项目${名}`, phase: "订单", node: "生产备货", currency: "CNY", ownerId: 人们[主].id, creatorId: 人们.市场.id, nextStepText: 下一步, nextStepAt: 北京时刻(北京日期(5)), ...(组员 ? { members: { create: [{ userId: 人们[组员].id, inviteStatus: "JOINED" }] } } : {}) } })).id;
    件[名] = { c, p };
  }
}, 120_000);
afterAll(() => { 还原授权(); vi.unstubAllEnvs(); });

const 项目页 = (谁: string, 哪: string) => 以(人们[谁], () => 读项目详情(人们[谁] as never, 件[哪].p));
const 去处 = (谁: string, 哪: string) => 以(人们[谁], async () => [await 跟进去处们(人们[谁], 件[哪].c), (await 客户页沟通两样(人们[谁], 件[哪].c))[1]].map((们) => 们.find((x) => x.id === 件[哪].p)?.下一步文字));
const 整页 = (谁: string, 哪: string) => 以(人们[谁], () => (客户页 as unknown as (a: object) => Promise<unknown>)({ params: Promise.resolve({ id: 件[哪].c }), searchParams: Promise.resolve({}) }));
const 备注卡 = (谁: string, 联系人: string) => 以(人们[谁], async () => {
  const ctx = { userId: 人们[谁].id, b: { ...DEFAULT_BUSINESS, projectMode: true }, records: [], proposals: [] as { 现值?: Record<string, string> }[] };
  const r = await TOOL_MAP.get("propose_contact_update")!.run({ contact: 联系人, 改: [{ field: "备注", value: "新备注" }], reason: "x" }, ctx as never);
  return { r, 卡: ctx.proposals };
});

describe("看别人的客户：打码", () => {
  for (const 谁 of ["纯教练", "兼教练", "兼教练主管"]) {
    it(`${谁}：项目页下一步`, async () => {
      const 出 = 文(await 项目页(谁, "别人"));
      expect(出).toContain(JSON.stringify(正文号打码(下一步)));
      expect(出).not.toMatch(下一步号);
    });
    it(`${谁}：客户页下一步，去处和整页数据都不带全号`, async () => {
      expect(await 去处(谁, "别人")).toEqual([正文号打码(下一步), 正文号打码(下一步)]);
      expect(文(await 整页(谁, "别人"))).not.toMatch(下一步号);
    });
    it(`${谁}：X³ 改联系人备注卡的现值`, async () => {
      const { r, 卡 } = await 备注卡(谁, "联系人别人");
      expect(卡).toHaveLength(1);
      expect(卡[0].现值?.remark).toBe(正文号打码(备注));
      expect(文([r, 卡])).not.toMatch(备注号);
    });
  }
  it("兼教练：同名几位出候选时，每位的现值各按自己的客户判", async () => {
    const { 卡 } = await 备注卡("兼教练", "联系人");
    const 候 = (卡[0] as unknown as { 候选: { 名: string; 补: { 现值: Record<string, string> } }[] }).候选;
    const 值 = Object.fromEntries(候.map((c) => [c.名, c.补.现值.remark]));
    expect(值["联系人别人"]).toBe(正文号打码(备注));
    expect(值["联系人自己"]).toBe(备注);
  });
});

describe("本来就看得全号的：不变", () => {
  for (const [谁, 哪] of [["兼教练", "自己"], ["兼教练", "进组"], ["兼教练主管", "下属"], ["销售", "别人"], ["市管", "别人"], ["市场", "别人"]] as const) {
    it(`${谁}看${哪}`, async () => {
      // 市场账号本来就进不了别人负责的项目详情（市场同事：无；市场主管：转回客户页），连正文都不给
      if (谁 === "市场" || 谁 === "市管") expect((await 项目页(谁, 哪) as { 种?: string }).种).toBe(谁 === "市场" ? "无" : "转向");
      else expect(文(await 项目页(谁, 哪))).toContain(JSON.stringify(下一步));
      // 市场同事的客户页也不列别人负责的项目
      expect(await 去处(谁, 哪)).toEqual(谁 === "市场" ? [undefined, undefined] : [下一步, 下一步]);
      const { 卡 } = await 备注卡(谁, `联系人${哪}`);
      if (卡.length) expect(卡[0].现值?.remark).toBe(备注);
      else expect(["市管", "市场"]).toContain(谁); // 市场账号出不出卡不归这里管，出了就得是原文
    });
  }
});

it("能改下一步的只有负责人本人，看到的是原文：打过码的字没有机会存回去", async () => {
  for (const [谁, 哪, 能] of [["纯教练", "别人", false], ["兼教练", "别人", false], ["兼教练主管", "下属", false], ["兼教练", "自己", true]] as const) {
    expect(文(await 项目页(谁, 哪)).includes('"能改下一步时间":true'), `${谁}看${哪}`).toBe(能);
  }
});
