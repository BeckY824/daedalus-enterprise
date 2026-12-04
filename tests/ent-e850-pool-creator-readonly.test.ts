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
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 读项目详情, 项目页去向 } from "@/app/(app)/projects/[id]/load";
import { 创建人只读看 } from "@/lib/enterprise/permissions";
import { 回避下靠创建人豁免 } from "@/lib/project/pool-owner";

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
    const org = await 以谁的身份(渠运, async () => (await import("@/lib/enterprise/org")).权限组织());
    expect(创建人只读看({ id: 渠运 } as never, { ...p, 已加入: [] } as never, org)).toBe(false);
    expect(创建人只读看({ id: 渠运 } as never, { ...p, 已加入: [] } as never, org, true)).toBe(true);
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
    expect(JSON.stringify(p)).not.toMatch(/888|777|666/);
    expect(p.必填 ?? null).toBeNull();
    expect(p.有效沟通差).toEqual([]);
  });

  it("别人放回的公海项目（创建人是渠运）：按公海可见范围本来就看得到，照现有公海详情，不走只读视图", async () => {
    const id = await 公海项目("别人放回", 渠运, 同事);
    当(渠运);
    const r = await 以谁的身份(渠运, () => 读项目详情(mocks.user, id));
    if (r.种 !== "有") throw new Error(`读不到：${r.种}`);
    expect(r.props.p.钱不给).toBeUndefined();
  });
});

describe("E-857 本人放回公海的项目：项目列表也列出（金额 0），和统一公海页同一批", () => {
  const 列 = async (谁: string) => { 当(谁); return (await 以谁的身份(谁, () => 读项目列表(mocks.user, { pageSize: "100" }))).行; };

  it("市场成员创建人：自己放回的列出、金额 0；别人放回的、公海里同事的项目不列（企业版公海项目只在公海页）", async () => {
    const 自 = await 公海项目("本人放回列", 渠运, 渠运);
    const 别 = await 公海项目("别人放回列", 渠运, 同事);
    const 行 = await 列(渠运);
    const 命中 = 行.find((r) => r.id === 自);
    expect(命中).toBeTruthy();
    expect(JSON.stringify(命中)).not.toMatch(/888/);
    expect(行.map((r) => r.id)).not.toContain(别);
  });

  it("按项目名搜也搜得到；销售（本人放回、自己建）不列；别的人不列", async () => {
    const 自 = await 公海项目("独一无二名", 渠运, 渠运);
    const 销 = await 公海项目("销售自放", 销售甲, 销售甲);
    当(渠运);
    const 搜 = (await 以谁的身份(渠运, () => 读项目列表(mocks.user, { q: "独一无二", pageSize: "100" } as never))).行;
    expect(搜.map((r) => r.id)).toContain(自);
    expect((await 列(销售甲)).map((r) => r.id)).not.toContain(销);
    expect((await 列(同事)).map((r) => r.id)).not.toContain(自);
  });
});
