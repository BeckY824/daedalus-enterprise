/**
 * 教练打码三处取数（教练工作台下一步、计划改期卡、项目备注）和打码字交回的写回。
 * 销售管理兼教练看自己下属的给全。数据全是编的。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); }, useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入授权读取 } from "@/lib/capability";
import { 能力键前缀, 清能力缓存 } from "@/lib/capability-store";
import { 开关键 } from "@/packs/coach/lib/coach-desk-rules";
import { 读教练台 } from "@/packs/coach/lib/coach-desk-db";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 正文号打码 } from "@/lib/enterprise/talk-mask";
import { 公海码换回 } from "@/lib/enterprise/pool-mask-restore";
import { 读计划可选项目, 写项目下一步 } from "@/lib/agent/plan-to-project";
import { 下一步给看 } from "@/lib/agent/plan-reschedule";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 说撞车 } from "@/lib/project/edit-seen-db";
import { 文字格看到的 } from "@/lib/project/edit-seen";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

const 字样: Record<string, { 原: string; 号: RegExp | null }> = {
  手机: { 原: "回电 13900000104 确认", 号: /13900000104/ },
  座机: { 原: "打张工座机 55550104 确认", 号: /55550104/ },
  微信: { 原: "加微信 sample_wx04 确认", 号: /sample_wx04/ },
  无号: { 原: "寄样品给对方确认", 号: null },
};
const 种类 = Object.keys(字样);
const 教练们 = ["纯教练", "名单教练", "兼教练主管"];
const 人们: Record<string, 人> = {}, 件: Record<string, { c: string; p: string }> = {};
const 还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 功能: [] } }) as never);

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  人们.纯教练 = await 造人("coach", "coach");
  人们.名单教练 = await 造人("coach_list", "coach");
  人们.兼教练主管 = await 造人("both_mgr", "sales_mgr,coach");
  人们.销售 = await 造人("sale", "sales");
  人们.下属 = await 造人("sub", "sales", 人们.兼教练主管.id);
  const 存 = async (key: string, v: unknown) => { await prisma.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } }); };
  await 存(能力键前缀 + 开关键, true);
  await 存(教练范围开关key, true);
  await 存(教练范围名单key, { [人们.名单教练.id]: [人们.销售.id] });
  invalidateSettingsCache();
  清能力缓存();
  for (const [主, 前] of [["销售", ""], ["下属", "下属"]] as const) {
    for (const 种 of 种类) {
      const 原 = 字样[种].原;
      const c = (await prisma.customer.create({ data: { name: `样本客户${前}${种}`, phone: "", salesOwnerId: 人们[主].id } })).id;
      const p = (await prisma.project.create({ data: { customerId: c, name: `样本项目${前}${种}`, phase: "订单", node: "生产备货", currency: "CNY", ownerId: 人们[主].id, creatorId: 人们[主].id, remark: 原, nextStepText: 原, nextStepAt: 北京时刻(北京日期(5)) } })).id;
      件[前 + 种] = { c, p };
    }
  }
}, 120_000);
afterAll(() => { 还原授权(); vi.unstubAllEnvs(); });

const 库里 = async (哪: string) => (await raw.project.findUniqueOrThrow({ where: { id: 件[哪].p } }));
// 名单开关只在看名单教练时开
const 范围 = async (开: boolean) => { await raw.setting.update({ where: { key: 教练范围开关key }, data: { value: JSON.stringify(开) } }); invalidateSettingsCache(); };
const 台 = async (谁: string) => JSON.stringify(await 以(人们[谁], () => 读教练台(人们[谁] as never, 北京时刻(北京日期(30)))));
const 写 = (谁: string, 哪: string, 字: string) => 以(人们[谁], () => 写项目下一步(人们[谁], 件[哪].p, 字, 北京日期(9), 北京时刻(北京日期())));

describe("三处取数打码", () => {
  for (const 谁 of 教练们) {
    it(`${谁}：工作台下一步、改期卡、计划可选项目、项目备注`, async () => {
      await 范围(谁 === "名单教练"); // 开着时没设名单的教练一个别人都不带
      const 台面 = await 台(谁);
      for (const 种 of 种类) {
        const { 原, 号 } = 字样[种], { c, p } = 件[种];
        if (号) expect(正文号打码(原), 种).not.toMatch(号);
        else expect(正文号打码(原)).toBe(原);
        expect(台面, 种).toContain(正文号打码(原));
        expect(await 以(人们[谁], () => 下一步给看(人们[谁], c, p, 原)), 种).toBe(正文号打码(原));
        const 可选 = JSON.stringify(await 以(人们[谁], () => 读计划可选项目(人们[谁], c)));
        const 页 = await 以(人们[谁], () => 读项目详情(人们[谁] as never, p));
        expect(JSON.stringify(页), 种).toContain(`"remark":${JSON.stringify(正文号打码(原))}`);
        if (号) expect(可选, 种).not.toMatch(号);
      }
    });
  }

  it("销售管理兼教练看自己下属的给全", async () => {
    const 谁 = "兼教练主管", 台面 = await 台(谁);
    for (const 种 of 种类) {
      const { 原 } = 字样[种], { c, p } = 件["下属" + 种];
      expect(台面, 种).toContain(原);
      expect(await 以(人们[谁], () => 下一步给看(人们[谁], c, p, 原)), 种).toBe(原);
      const 页 = await 以(人们[谁], () => 读项目详情(人们[谁] as never, p));
      expect(JSON.stringify(页), 种).toContain(`"remark":${JSON.stringify(原)}`);
    }
  });
});

describe("打码字交回", () => {
  for (const 种 of ["手机", "座机", "微信"]) {
    it(`${种}：原样交回换回原文；改了别的字、号还是码的不收`, async () => {
      const { 原 } = 字样[种], 码 = 正文号打码(原);
      expect(await 公海码换回(码, 原, 件[种].c)).toBe(原);
      expect(await 公海码换回(`${码}一下`, 原, 件[种].c)).toBeNull();
    });

    it(`${种}：经写项目下一步，库里还是原文，星号不落库`, async () => {
      const 哪 = "下属" + 种, { 原 } = 字样[种], 码 = 正文号打码(原);
      expect(await 写("下属", 哪, 码)).toMatchObject({ ok: true });
      expect((await 库里(哪)).nextStepText).toBe(原);
      expect(await 写("下属", 哪, `${码}一下`)).toMatchObject({ ok: false });
      expect((await 库里(哪)).nextStepText).toBe(原);
    });

    it(`${种}：别人刚改过，教练旧页面交回星号字，不进库`, async () => {
      const 旧码 = 正文号打码(字样[种].原), 新 = "别人刚改过的内容";
      await raw.project.update({ where: { id: 件[种].p }, data: { nextStepText: 新 } });
      try {
        for (const 谁 of 教练们) {
          expect(await 写(谁, 种, 旧码), 谁).toMatchObject({ ok: false });
          expect((await 库里(种)).nextStepText, 谁).toBe(新);
        }
      } finally {
        await raw.project.update({ where: { id: 件[种].p }, data: { nextStepText: 字样[种].原 } });
      }
    });
  }
});

describe("项目页就地改备注、需求、痛点", () => {
  const 三格 = ["remark", "dealDemand", "painPoints"] as const;
  // 和 读项目详情 给页面的摆法一样：备注在最外层，需求在 成交钱、痛点在 项目新字段 里
  const 页面 = (v: Record<string, unknown>) => ("dealDemand" in v ? { 成交钱: v } : "painPoints" in v ? { 项目新字段: v } : v) as never;
  it("教练看别人的：需求、痛点里的号也打码；下属的给全", async () => {
    await 范围(false);
    for (const 哪 of ["手机", "下属手机"]) await raw.project.update({ where: { id: 件[哪].p }, data: { dealDemand: "需求 13900000104", painPoints: "痛点 13900000104" } });
    const 看 = async (谁: string, 哪: string) => JSON.stringify(await 以(人们[谁], () => 读项目详情(人们[谁] as never, 件[哪].p)));
    for (const 谁 of ["纯教练", "兼教练主管"]) expect(await 看(谁, "手机"), 谁).not.toContain("13900000104");
    expect(await 看("兼教练主管", "下属手机")).toContain("需求 13900000104");
  });
  it("旧页面的打码字加几个字再存：别人刚改过就不写，库里没有星号、别人的字还在", async () => {
    const { p } = 件.手机, 旧 = 字样.手机.原, 码 = 正文号打码(旧);
    for (const 格 of 三格) {
      await raw.project.update({ where: { id: p }, data: { [格]: "别人刚写的新内容" } });
      const r = await 以(人们.销售, () => 编辑项目(p, { [格]: `${码} 再补一句`, ...文字格看到的({ [格]: "" }, 页面({ [格]: 码 }), null) } as never));
      expect(r, 格).toMatchObject({ ok: false });
      expect((await 库里("手机"))[格], 格).toBe("别人刚写的新内容");
      // 没人动过：照存
      const 页 = 页面({ [格]: "别人刚写的新内容" });
      expect(await 以(人们.销售, () => 编辑项目(p, { [格]: `自己改的${格}`, ...文字格看到的({ [格]: "" }, 页, null) } as never)), 格).toMatchObject({ ok: true });
      // 页面还没刷新回来又改一次：认刚存的，不当成别人改过
      expect(await 以(人们.销售, () => 编辑项目(p, { [格]: 旧, ...文字格看到的({ [格]: "" }, 页, { 页上: 页, 值: { [格]: `自己改的${格}` } }) } as never)), 格).toMatchObject({ ok: true });
      expect((await 库里("手机"))[格], 格).toBe(旧);
    }
  });
  it("撞车提示给教练看也打码，本人看给全", async () => {
    const 说 = (谁: string) => 以(人们[谁], async () => JSON.stringify(await 说撞车(人们[谁], 件.手机.p, { 键: [...三格], 现: Object.fromEntries(三格.map((k) => [k, 字样.手机.原])), 在公海: false }, { remark: "备注", dealDemand: "需求", painPoints: "痛点" })));
    for (const 谁 of ["纯教练", "兼教练主管"]) expect(await 说(谁), 谁).not.toContain("13900000104");
    expect(await 说("销售")).toContain("13900000104");
  });
});
