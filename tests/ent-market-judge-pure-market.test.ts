/**
 * 市场判定只认「纯市场」成员（T-0449，E-1349 / E-1353）：兼销售 / 销售管理的市场角色不用判。
 * 判的口径 = org-core 是市场成员of（市场管理 / 渠道运营，不兼销售、销售管理，没设只看某人）；派线的「算市场」不动。
 * 入口：建档只建客户、建档向导（首页 AI 新线索卡同走）、客户页新增项目、saveCustomer 直接新建、新建分配方式数据（界面那一格）。
 * 导入、批量转让、重复咨询不过判定闸（本来就不判），不在此列。时钟：固定毫秒常量
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 建档只建客户, 建档向导, type 建档向导输入 } from "@/app/(app)/projects/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 新建分配方式数据 } from "@/lib/project/after-create-assign";
import { 写市场判定开关 } from "@/lib/enterprise/market-judge";
import { 市场判定步, 背调要先判话 } from "@/lib/enterprise/market-judge-core";
import { 只看某人键 } from "@/lib/enterprise/org-core";
import { 要判市场 } from "@/lib/enterprise/market-judge-entry";
import { 新建客户并存背调, 认联系方式 } from "@/lib/research/actions";
import { 设客户背调 } from "@/lib/research/ent-switch";
import { 初始状态 } from "@/lib/research/state";

afterAll(() => prisma.$disconnect());

const T0 = 1_000_000_000_000;
const 号们: Record<string, string> = {};
let 号 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
const 现在 = () => new Date(T0 + 86_400_000).toISOString();

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  号 = 0;
  const 人 = async (名: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email: 名, name: 名, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    号们[名] = id;
    return id;
  };
  const 老板 = await 人("boss", "director");
  await 人("纯市场管理", "marketing_mgr");
  await 人("纯渠道运营", "channel_ops");
  await 人("兼销售管理", "marketing_mgr,sales_mgr", "内贸");
  await 人("兼销售", "channel_ops,sales", "内贸");
  await 人("yi", "sales", "内贸");
  await 人("只看市场管理", "marketing_mgr");
  await 人("部门市场", "director"); // 只靠部门算市场、没有市场角色
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板]: "禁止" });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 开 = async (on: boolean) => { await 写市场判定开关(on, new Date(T0)); invalidateSettingsCache(); };
const 判们 = () => prisma.entLeadVerifyLog.findMany({ where: { step: 市场判定步 } });

function 只建(负责人: string) {
  号++;
  return {
    客户: {
      name: `新客户${号}`, phone: `1390000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 负责人, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
    },
    联系人: { name: "王经理", position: "采购", phone: "" },
    跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: 现在() },
  } as never;
}
function 向导(分配方式: number, 负责人: string) {
  const 入 = 只建(负责人) as unknown as 建档向导输入;
  return { ...入, 项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 负责人, 分配方式, 业务线: "内贸" }, 跟进: { ...入.跟进, 节点: "潜客培育", 明确回复: false } } as 建档向导输入;
}

const 要判的: [string][] = [["纯市场管理"], ["纯渠道运营"]];
const 不用判的: [string][] = [["兼销售管理"], ["兼销售"]];

describe("开关开着：纯市场要判", () => {
  it.each(要判的)("%s 建档向导不交结论也建成（自动分配 = 推出合格）、界面照旧有终止那一项的开关旗", async (名) => {
    await 开(true); 当(号们[名]);
    const r = (await 建档向导(向导(1, 号们[名]))) as { ok: boolean; error?: string };
    expect(r.ok, r.error).toBe(true);
    expect(await 判们()).toMatchObject([{ verdict: "合格", userId: 号们[名] }]);
    expect((await 新建分配方式数据({ id: 号们[名] } as never)).市场判定).toBe(true);
  });
  it.each(要判的)("%s 只建客户：交了项目分配照建（不交结论）；一个项目分配都不交被拒", async (名) => {
    await 开(true); 当(号们[名]);
    const 无 = await 建档只建客户(只建(号们[名]));
    expect(无).toMatchObject({ ok: false, error: "请先选项目分配方式（指定分配 / 自动分配 / 暂不分配 / 终止）" });
    expect(await prisma.customer.count()).toBe(0);
    const r = await 建档只建客户({ ...(只建(号们[名]) as object), 客户: { ...(只建(号们[名]) as { 客户: object }).客户, 项目分配: { 分配方式: 1 } } } as never);
    expect((r as { ok: boolean; error?: string }).ok, (r as { error?: string }).error).toBe(true);
    expect(await 判们()).toMatchObject([{ verdict: "合格" }]);
  });
});

describe("开关开着：兼职不用判（服务端和界面一致）", () => {
  it.each(不用判的)("%s 建档向导不带判定照常建、不记判定", async (名) => {
    await 开(true); 当(号们[名]);
    const r = (await 建档向导(向导(3, 号们[名]))) as { ok: boolean; error?: string };
    expect(r.ok, r.error).toBe(true);
    expect(await 判们()).toHaveLength(0);
  });
  it.each(不用判的)("%s 界面不摆「合不合格」那一格", async (名) => {
    await 开(true); 当(号们[名]);
    expect((await 新建分配方式数据({ id: 号们[名] } as never)).市场判定).toBe(false);
  });
  it.each(不用判的)("%s 只建客户不带项目分配：不被判定闸拦", async (名) => {
    await 开(true); 当(号们[名]);
    const r = await 建档只建客户(只建(号们[名]));
    expect((r as { error?: string }).error ?? "").not.toBe("请先选项目分配方式（指定分配 / 自动分配 / 暂不分配 / 终止）");
    expect((r as { error?: string }).error ?? "").not.toBe("请先判一下这条线索合格还是不合格");
  });
  it.each(不用判的)("%s 给已有客户新增项目不带判定：不被拦、不记", async (名) => {
    await 开(true); 当(号们[名]);
    const c = await prisma.customer.create({ data: { name: "老客户", phone: "13911110000", salesOwnerId: 号们[名] } as never });
    const r = await 给客户建项目({ customerId: c.id, 项目: { name: "二期", amount: 0, currency: "CNY", ownerId: 号们[名], 分配方式: 3, 业务线: "内贸" }, 跟进: { type: "PHONE", content: "再聊", occurredAt: 现在(), 节点: "潜客培育" } } as never);
    expect((r as { error?: string }).error ?? "").not.toBe("请先判一下这条线索合格还是不合格");
    expect(await 判们()).toHaveLength(0);
  });
});

describe("开关关着：所有人都和原来一样", () => {
  it.each([...要判的, ...不用判的])("%s 不判、界面没那一格", async (名) => {
    await 开(false); 当(号们[名]);
    expect((await 新建分配方式数据({ id: 号们[名] } as never)).市场判定).toBe(false);
    const r = (await 建档向导(向导(3, 号们[名]))) as { ok: boolean; error?: string };
    expect(r.ok, r.error).toBe(true);
    expect(await 判们()).toHaveLength(0);
  });
});

describe("派线的「算市场」不动", () => {
  it("兼销售管理在新建分配方式数据里仍算 是市场（只是不用判）", async () => {
    await 开(true);
    const d = await 新建分配方式数据({ id: 号们["兼销售管理"] } as never);
    expect(d.是市场).toBe(true);
  });
});

describe("T-0449 审后：只看角色，设了「只看某人」的市场管理照判", () => {
  it("只看某人的市场管理：要判、界面有那一格", async () => {
    await setSetting(只看某人键, { [号们["只看市场管理"]]: 号们["yi"] });
    invalidateSettingsCache();
    await 开(true); 当(号们["只看市场管理"]);
    expect(await 要判市场(号们["只看市场管理"])).toBe(true);
    expect((await 新建分配方式数据({ id: 号们["只看市场管理"] } as never)).市场判定).toBe(true);
  });
  it("兼销售 / 兼销售管理、没有市场角色的不用判；开关关着谁都不用判", async () => {
    await 开(true);
    for (const 名 of ["兼销售", "兼销售管理", "部门市场", "yi"]) expect(await 要判市场(号们[名]), 名).toBe(false);
    await 开(false);
    expect(await 要判市场(号们["纯市场管理"])).toBe(false);
  });
});

describe("T-0449 审后：首页背调「新建客户并存入」", () => {
  const 跑完 = () => ({ ...初始状态({ name: "Acme GmbH" }), done: true });
  it("开关开着、要判的人：服务端拒绝并说同一句，不建客户；界面旗亮", async () => {
    await 设客户背调(true); await 开(true); 当(号们["纯市场管理"]);
    const r = await 新建客户并存背调({ name: "Acme GmbH", phone: "13800005555" }, 跑完());
    expect(r).toEqual({ ok: false, error: 背调要先判话 });
    expect(await prisma.customer.count()).toBe(0);
    expect((await 认联系方式("info@acme.example")).要先判).toBe(true);
  });
  it("不要判的人（销售、兼销售）照旧能建；开关关着要判的人也照旧；界面旗不亮", async () => {
    await 设客户背调(true); await 开(true);
    当(号们["yi"]);
    expect((await 认联系方式("x")).要先判).toBeUndefined();
    const r1 = await 新建客户并存背调({ name: "Acme GmbH", phone: "13800005555" }, 跑完()); expect(r1, JSON.stringify(r1)).toMatchObject({ ok: true });
    await 开(false); 当(号们["纯市场管理"]);
    expect((await 认联系方式("x")).要先判).toBeUndefined();
    const r2 = await 新建客户并存背调({ name: "Beta GmbH", phone: "13800005556" }, 跑完()); expect(r2).not.toEqual({ ok: false, error: 背调要先判话 }); // 客户照建（存报告要不要成另有权限，与判定无关）
    expect(await prisma.customer.count()).toBe(2);
  });
});
