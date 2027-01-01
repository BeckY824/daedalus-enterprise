/**
 * E-857「市场成员创建的（包括他本人放回公海的），只读可见、领回照旧不给」：
 *   判法（pool-owner.ts 回避下靠创建人豁免）：项目在公海 ∧ 原负责人回避开着 ∧ 我是创建人且算市场成员 ∧ 我是最近放回人 ∧ 我不是总管理 / 管理员
 *   = 按公海可见范围他本来被回避挡着，只靠创建人豁免才看得到 → 详情走创建人只读视图（钱不给、必填差不算）、项目列表也列出（金额 0）；
 *   别人放回的公海项目 = 按公海可见范围本来就看得到，照现有公海详情不动。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 项目页去向 } from "@/lib/biz-core/project-page-where";
import { 创建人只读看 } from "@/lib/biz-core/permissions";
import { 回避下靠创建人豁免 } from "@/lib/biz-core/pool-owner";

let 渠运: string, 销售甲: string, 同事: string, 总管: string;
let 序 = 0;
async function 人(name: string, bizRole: string) {
  const id = (await prisma.user.create({ data: { email: `${name}@t`, name, title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole } });
  return id;
}
/** 公海里的项目：创建人 = 建的，最近放回人 = 放的 */
async function 公海项目(名: string, 建的: string, 放的: string) {
  序++;
  const c = (await prisma.customer.create({ data: { name: `客户${序}`, phone: `1390001${String(序).padStart(4, "0")}`, salesOwnerId: 同事, creator: { create: { userId: 建的 } } } })).id;
  return (await prisma.project.create({
    data: { name: 名, customerId: c, ownerId: "", creatorId: 建的, phase: "线索", node: "线索验证", amount: 888, pooledAt: new Date(), poolPrevOwnerId: 放的 } as never,
  })).id;
}
const 当 = (谁: string) => { mocks.user = { ...mocks.user, id: 谁, name: 谁 }; };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  序 = 0;
  渠运 = await 人("chan", "channel_ops");
  销售甲 = await 人("salea", "sales");
  同事 = await 人("peer", "sales");
  总管 = await 人("boss", "director");
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(规则.按组织看客户.key, true);
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsC(); });
function invalidateSettingsC() { invalidateSettingsCache(); 忘掉企业版范围(); }

/** 递归找整份结果里「值就是这几个金额」的字段（数字等于，或整串就是金额写法如 ¥888 / 888.00）；不拿整行 JSON 匹配子串，免得时间戳毫秒撞上 888（T-0348） */
function 露出金额(v: unknown, 金额们: number[], 路径 = "$"): string[] {
  if (typeof v === "number") return 金额们.includes(v) ? [路径] : [];
  if (typeof v === "string") {
    const 数 = /^[¥$￥\s]*(\d[\d,]*)(\.0+)?\s*(元)?$/.exec(v);
    return 数 && 金额们.includes(Number(数[1].replaceAll(",", ""))) ? [路径] : [];
  }
  if (v === null || typeof v !== "object" || v instanceof Date) return [];
  return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => 露出金额(x, 金额们, `${路径}.${k}`));
}

describe("E-857 市场成员创建人本人放回公海：判法", () => {
  it("回避下靠创建人豁免：本人创建 + 本人放回 + 市场成员才算；别人放回的、销售创建的、总管理都不算", async () => {
    const 自放 = await prisma.project.findUniqueOrThrow({ where: { id: await 公海项目("自放", 渠运, 渠运) } });
    const 别放 = await prisma.project.findUniqueOrThrow({ where: { id: await 公海项目("别人放", 渠运, 同事) } });
    const 销建 = await prisma.project.findUniqueOrThrow({ where: { id: await 公海项目("销售建", 销售甲, 销售甲) } });
    const 谁 = (id: string) => ({ id, role: "SALES" }) as never;
    expect(await 以谁的身份(渠运, () => 回避下靠创建人豁免(谁(渠运), 自放, 渠运))).toBe(true);
    expect(await 以谁的身份(渠运, () => 回避下靠创建人豁免(谁(渠运), 别放, 同事))).toBe(false);
    expect(await 以谁的身份(销售甲, () => 回避下靠创建人豁免(谁(销售甲), 销建, 销售甲))).toBe(false);
    expect(await 以谁的身份(总管, () => 回避下靠创建人豁免(谁(总管), 自放, 总管))).toBe(false);
  });

  it("创建人只读看：公海里默认不算；传了「回避下靠豁免」才算", async () => {
    const p = await prisma.project.findUniqueOrThrow({ where: { id: await 公海项目("判", 渠运, 渠运) } });
    const org = await 以谁的身份(渠运, async () => (await import("@/lib/biz-core/org")).权限组织());
    expect(创建人只读看({ id: 渠运 } as never, { ...p, 已加入: [] } as never, org)).toBe(false);
    expect(创建人只读看({ id: 渠运 } as never, { ...p, 已加入: [] } as never, org, true)).toBe(true);
  });
});

describe("E-978 90 天冷却：满 90 天后创建人豁免口径一致（判法 / 详情 / 列表 / 客户页项目区同判）", () => {
  const 天 = 86400000;
  const 改到 = (id: string, 天前: number) => prisma.project.update({ where: { id }, data: { pooledAt: new Date(Date.now() - 天前 * 天) } });

  it("进公海第 89 天还算靠豁免（只读、列表列出），满 90 天不再算：判法 false、详情不走只读视图、列表不列", async () => {
    const 第89 = await 公海项目("冷却内", 渠运, 渠运);
    const 满90 = await 公海项目("冷却满", 渠运, 渠运);
    await 改到(第89, 89);
    await 改到(满90, 100);
    const 谁 = (id: string) => ({ id, role: "SALES" }) as never;
    const 行 = async (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
    expect(await 以谁的身份(渠运, () => 回避下靠创建人豁免(谁(渠运), { pooledAt: null, creatorId: 渠运 }, 渠运))).toBe(false);
    expect(await 以谁的身份(渠运, async () => 回避下靠创建人豁免(谁(渠运), await 行(第89), 渠运))).toBe(true);
    expect(await 以谁的身份(渠运, async () => 回避下靠创建人豁免(谁(渠运), await 行(满90), 渠运))).toBe(false);
    当(渠运);
    const 读 = async (id: string) => { const r = await 以谁的身份(渠运, () => 读项目详情(mocks.user, id)); if (r.种 !== "有") throw new Error(`读不到：${r.种}`); return r.props.p; };
    expect((await 读(第89)).钱不给).toBe(true);
    expect((await 读(满90)).钱不给).toBe(true); // 不走只读视图，但公海里的项目渠道运营不给金额（E-1266，amount-mask.ts）
    const 列 = (await 以谁的身份(渠运, () => 读项目列表(mocks.user, { pageSize: "100" }, 公海超时收回))).行.map((r) => r.id);
    expect(列).toContain(第89);
    expect(列).not.toContain(满90);
  });
});

describe("E-857 本人放回公海的项目：详情走创建人只读视图", () => {
  it("创建人本人放回的：钱不给、不露金额 / 合同金额 / 可开票金额、没有必填差；跳转留在项目页", async () => {
    const id = await 公海项目("本人放回", 渠运, 渠运);
    await prisma.project.update({ where: { id }, data: { contractAmount: 777, invoiceAmountOverride: 666 } });
    当(渠运);
    expect(await 以谁的身份(渠运, () => 项目页去向(mocks.user, id))).toEqual({ 种: "留" });
    const r = await 以谁的身份(渠运, () => 读项目详情(mocks.user, id));
    if (r.种 !== "有") throw new Error(`读不到：${r.种}`);
    const p = r.props.p;
    expect(p.钱不给).toBe(true);
    expect(露出金额(p, [888, 777, 666])).toEqual([]);
    expect(p.必填 ?? null).toBeNull();
    expect(p.有效沟通差).toEqual([]);
  });

  it("别人放回的公海项目（创建人是渠运）：按公海可见范围本来就看得到，照现有公海详情，不走只读视图", async () => {
    const id = await 公海项目("别人放回", 渠运, 同事);
    当(渠运);
    const r = await 以谁的身份(渠运, () => 读项目详情(mocks.user, id));
    if (r.种 !== "有") throw new Error(`读不到：${r.种}`);
    expect(r.props.p.钱不给).toBe(true); // 公海里的项目：渠道运营不给金额（E-1266）；创建人只读视图的别的收口仍不开
  });
});

describe("E-857 本人放回公海的项目：项目列表也列出（金额 0），和统一公海页同一批", () => {
  const 列 = async (谁: string) => { 当(谁); return (await 以谁的身份(谁, () => 读项目列表(mocks.user, { pageSize: "100" }, 公海超时收回))).行; };

  it("市场成员创建人：自己放回的列出、金额 0；别人放回的、公海里同事的项目不列（企业版公海项目只在公海页）", async () => {
    const 自 = await 公海项目("本人放回列", 渠运, 渠运);
    const 别 = await 公海项目("别人放回列", 渠运, 同事);
    const 行 = await 列(渠运);
    const 命中 = 行.find((r) => r.id === 自);
    expect(命中).toBeTruthy();
    expect(露出金额(命中, [888])).toEqual([]);
    expect(行.map((r) => r.id)).not.toContain(别);
  });

  it("按项目名搜也搜得到；销售（本人放回、自己建）不列；别的人不列", async () => {
    const 自 = await 公海项目("独一无二名", 渠运, 渠运);
    const 销 = await 公海项目("销售自放", 销售甲, 销售甲);
    当(渠运);
    const 搜 = (await 以谁的身份(渠运, () => 读项目列表(mocks.user, { q: "独一无二", pageSize: "100" } as never, 公海超时收回))).行;
    expect(搜.map((r) => r.id)).toContain(自);
    expect((await 列(销售甲)).map((r) => r.id)).not.toContain(销);
    expect((await 列(同事)).map((r) => r.id)).not.toContain(自);
  });
});

describe("E-850 同单：创建人只读看带豁免（客户页项目区 / 直跳）+ 上一任放回人统一取法", () => {
  it("客户页项目区：市场成员本人放回的公海项目不进页签、不露金额；别人放回的照旧进页签", async () => {
    const { 读项目区, 客户页项目列表 } = await import("@/app/(app)/customers/[id]/project-zone").then((m) => ({ 读项目区: m.读项目区, 客户页项目列表: m.客户页项目列表 }));
    const 自 = await 公海项目("区自放", 渠运, 渠运);
    const 别 = await 公海项目("区别放", 渠运, 同事);
    当(渠运);
    const 区 = async (id: string) => {
      const 客 = (await prisma.project.findUniqueOrThrow({ where: { id }, select: { customerId: true } })).customerId;
      const 列表 = await 以谁的身份(渠运, () => 客户页项目列表(mocks.user as never, 客));
      return 以谁的身份(渠运, () => 读项目区(mocks.user as never, 客, 列表 as never, null));
    };
    const 自区 = await 区(自);
    expect(自区.页签们.map((t) => t.id)).not.toContain(自);
    expect(露出金额(自区, [888])).toEqual([]);
    expect((await 区(别)).页签们.map((t) => t.id)).toContain(别);
  });

  it("创建人只读看带豁免：行里没带 poolPrevOwnerId 也按库补查；非本人放回 = false", async () => {
    const { 创建人只读看带豁免 } = await import("@/lib/biz-core/pool-owner");
    const 自 = await prisma.project.findUniqueOrThrow({ where: { id: await 公海项目("补查自放", 渠运, 渠运) } });
    const 别 = await prisma.project.findUniqueOrThrow({ where: { id: await 公海项目("补查别放", 渠运, 同事) } });
    const org = await 以谁的身份(渠运, async () => (await import("@/lib/biz-core/org")).权限组织());
    const 谁 = { id: 渠运, role: "SALES" } as never;
    const 行 = (p: typeof 自) => ({ ...p, 已加入: [] as string[], poolPrevOwnerId: undefined }) as never;
    expect(await 以谁的身份(渠运, () => 创建人只读看带豁免(prisma, 谁, 行(自), org))).toBe(true);
    expect(await 以谁的身份(渠运, () => 创建人只读看带豁免(prisma, 谁, 行(别), org))).toBe(false);
  });

  it("上一任放回人：poolPrevOwnerId 优先，空列退回 ownerId，都空 = null", async () => {
    const { 上一任放回人 } = await import("@/lib/biz-core/pool-owner");
    expect(上一任放回人({ poolPrevOwnerId: "a", ownerId: "b" })).toBe("a");
    expect(上一任放回人({ poolPrevOwnerId: null, ownerId: "b" })).toBe("b");
    expect(上一任放回人({ poolPrevOwnerId: null, ownerId: "" })).toBeNull();
    expect(上一任放回人({})).toBeNull();
  });

  it("无卡场景说法：名撞说法 有确认卡=false 不指向确认卡", async () => {
    const { 名撞说法 } = await import("@/lib/enterprise/dupe-ledger");
    const 撞 = { 撞: { 撞号id: null, 键类型: "客户名", 客户id: null, 客户名: "编的甲", 负责人: { 名: "小甲", 级别: "销售成员", 状态: "在职", 离职找: null } } } as never;
    expect(名撞说法(撞)).toContain("确认卡");
    expect(名撞说法(撞, "客户", false)).not.toContain("确认卡");
  });
});
