/**
 * 客户列表 状态 / 来源 / 级别 / 国家 / 进程 五个筛选可多选（T-0795，E-1095）：同一项内是「或」、不同项之间是「且」。
 * 地址栏写法 `~值,值`（lib/multi-value.ts）；老的单值链接原样能用。
 * 列表、总数、关键词快路、看板、跨页全选、导出、上一条下一条、X³ 读页面筛选都是同一份名单；认不出的整个拒绝。
 * 名字、号码全是编造的。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "我", email: "me@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 客户筛选条件, 关键词分页 } from "@/lib/enterprise/customer-list-query";
import { 导出客户, 开始完整导出 } from "@/app/(app)/customers/export-action";
import { 取全部客户ids } from "@/app/(app)/customers/actions";
import { 客户页看板条件 } from "@/lib/enterprise/customer-board-query";
import { 客户列表取页, 查询串of } from "@/app/(app)/customers/[id]/adjacent";
import { 切我分出去的去掉 } from "@/lib/biz-core/customer-source-filter";
import { 收客户页面筛选 } from "@/lib/ai-page-filters";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 种 = { 名: string; 状态: string; 国家: string | null; 级别?: string; 触点?: string; 渠道?: boolean; 来源?: string; 节点?: string; 结局?: string };
const 种们: 种[] = [
  { 名: "示例甲", 状态: "潜在客户", 国家: "中国", 级别: "A", 触点: "公司资源", 来源: "展会", 节点: "线索推进" },
  { 名: "示例乙", 状态: "跟进中", 国家: "美国", 级别: "B", 触点: "客户介绍", 来源: "官网", 节点: "线索验证" },
  { 名: "示例丙", 状态: "已成交", 国家: "德国", 级别: "D", 渠道: true, 来源: "展会,夏季" },
  { 名: "示例丁", 状态: "跟进中", 国家: "中国", 渠道: true, 节点: "线索推进", 结局: "线索流失" },
  { 名: "示例戊", 状态: "潜在客户", 国家: "Korea, South", 级别: "S" },
  { 名: "示例己", 状态: "50%意向", 国家: null },
];
let 总: string, 销售: string, 渠道id: string;
const 作为 = async <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...mocks.user, id, role: id === 销售 ? "SALES" : "ADMIN" };
  return 以谁的身份(id, fn);
};
type 筛 = Record<string, string>;
const 名们 = async (where: object) => (await prisma.customer.findMany({ where, select: { name: true } })).map((r) => r.name).sort();
const 列表名 = (sp: 筛, id = 总) => 作为(id, async () => 名们(await 客户筛选条件(sp, id)));
const 要的 = (谓: (x: 种) => boolean) => 种们.filter(谓).map((x) => x.名).sort();

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  const 建人 = async (email: string, role: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  总 = await 建人("g1", "ADMIN", "director");
  销售 = await 建人("s1", "SALES", "sales");
  渠道id = (await prisma.channel.create({ data: { name: "示例渠道", channelOwnerId: 总 } })).id;
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  for (const x of 种们) {
    const c = await prisma.customer.create({
      data: {
        name: x.名, phone: "", salesOwnerId: x.名 === "示例乙" ? 销售 : 总, custStatus: x.状态, addrCountry: x.国家, touchpoint: x.触点 ?? null, channelId: x.渠道 ? 渠道id : null,
        ...(x.级别 || x.来源 ? { extra: { create: { level: x.级别 ?? null, source: x.来源 ?? null } } } : {}),
      },
    });
    if (x.节点) await prisma.project.create({ data: { name: `${x.名}项目`, customerId: c.id, ownerId: 总, creatorId: 总, phase: "线索", node: x.节点, result: x.结局 ?? null } });
  }
});
afterEach(() => vi.unstubAllEnvs());

describe("同一项内是「或」，不同项之间是「且」", () => {
  it.each<[string, 筛, (x: 种) => boolean]>([
    ["状态", { custStatus: "~潜在客户,已成交" }, (x) => ["潜在客户", "已成交"].includes(x.状态)],
    ["国家", { country: "~中国,德国" }, (x) => ["中国", "德国"].includes(x.国家 ?? "")],
    ["级别（C 连带没改过来的 D）", { level: "~S,C" }, (x) => ["S", "C", "D"].includes(x.级别 ?? "")],
    ["级别含未分级", { level: "~A,未分级" }, (x) => !x.级别 || x.级别 === "A"],
    ["客户来源：触点 + 未填", { channelId: "~触点:公司资源,未填" }, (x) => x.触点 === "公司资源" || (!x.触点 && !x.渠道)],
    ["来源（档案）", { source: "~官网,展会" }, (x) => ["官网", "展会"].includes(x.来源 ?? "")],
    ["进程：节点 + 结局", { node: "~线索验证,线索流失" }, (x) => (x.节点 === "线索验证" && !x.结局) || x.结局 === "线索流失"],
    ["值里带逗号、百分号", { country: "~Korea%2C South,美国", custStatus: "~50%25意向,潜在客户,跟进中" }, (x) => ["Korea, South", "美国"].includes(x.国家 ?? "")],
    ["几项叠加", { custStatus: "~潜在客户,跟进中", country: "~中国,德国", level: "~A,未分级" }, (x) => x.国家 === "中国"],
  ])("%s", async (_名, sp, 谓) => {
    const 要 = 要的(谓);
    expect(要.length).toBeGreaterThan(0);
    expect(要.length).toBeLessThan(种们.length);
    expect(await 列表名(sp)).toEqual(要);
  });
  it("客户来源里渠道和触点混选", async () => {
    expect(await 列表名({ channelId: `~${渠道id},触点:客户介绍` })).toEqual(要的((x) => !!x.渠道 || x.触点 === "客户介绍"));
  });
  it("老的单值链接照旧：每一项选一个，值里本来就带逗号的也不拆", async () => {
    expect(await 列表名({ custStatus: "跟进中" })).toEqual(要的((x) => x.状态 === "跟进中"));
    expect(await 列表名({ country: "Korea, South" })).toEqual(["示例戊"]);
    expect(await 列表名({ source: "展会,夏季" })).toEqual(["示例丙"]);
    expect(await 列表名({ level: "B" })).toEqual(["示例乙"]);
    expect(await 列表名({ channelId: "未填" })).toEqual(要的((x) => !x.触点 && !x.渠道));
    expect(await 列表名({ node: "线索推进" })).toEqual(["示例甲"]);
  });
});

describe("各个出口都是同一份名单", () => {
  const sp = { custStatus: "~潜在客户,跟进中", channelId: "~触点:公司资源,触点:客户介绍" };
  const 要 = ["示例乙", "示例甲"].sort();
  it("关键词快路：总数和名单与老路一致，翻页不丢", async () => {
    const 页 = (p: number) => 作为(总, () => 关键词分页({ ...sp, keyword: "示例" }, p, 1));
    const [一, 二] = [await 页(1), await 页(2)];
    expect(一).not.toBeNull();
    expect(一!.total).toBe(2);
    expect(await 名们({ id: { in: [...一!.ids, ...二!.ids] } })).toEqual(要);
    expect(await 列表名({ ...sp, keyword: "示例" })).toEqual(要);
  });
  it("跨页全选（批量转让取名单）、导出、完整导出的条数", async () => {
    const r = await 作为(总, () => 取全部客户ids(sp));
    if (!r.ok) throw new Error(r.error);
    expect(await 名们({ id: { in: r.ids } })).toEqual(要);
    const e = await 作为(总, () => 导出客户(sp));
    if (!e.ok) throw new Error(e.error);
    expect(e.rows.map((x) => x.name).sort()).toEqual(要);
    expect((await 作为(总, () => 开始完整导出(sp))).客户数).toBe(2);
  });
  it("上一条 / 下一条、看板", async () => {
    const 取页 = await 作为(总, () => 客户列表取页(查询串of(`/customers?${new URLSearchParams({ ...sp, scope: "visible" })}`)));
    expect(await 名们({ id: { in: (await 作为(总, () => 取页!(1))).ids } })).toEqual(要);
    const b = await 作为(总, () => 客户页看板条件({ ...sp, node: "~线索推进,线索验证" }));
    expect(await 名们(b.客户!)).toEqual(要);
    expect(b.项目.node).toBe("~线索推进,线索验证");
  });
  it("X³ 读页面筛选：选满很多个国家也收得下，查出来 = 列表", async () => {
    const 长 = "~" + ["中国", "美国", ...Array.from({ length: 90 }, (_, i) => `示例国家${i}`)].join(",");
    const 收 = 收客户页面筛选({ ...sp, country: 长 });
    expect(收).toEqual({ ...sp, country: 长 });
    const { TOOL_MAP } = await import("@/lib/agent/tools");
    const r = await 作为(总, () => TOOL_MAP.get("search_customers")!.run({}, { userId: 总, userName: "g1", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [], 页面筛选: 收! } as never));
    const 文 = JSON.stringify(r.data);
    expect(种们.filter((x) => 文.includes(x.名)).map((x) => x.名).sort()).toEqual(要);
  });
  it("销售多选也只筛自己看得到的", async () => {
    expect(await 列表名({ country: "~中国,美国,德国" }, 销售)).toEqual(["示例乙"]);
  });
  it("选到上限（100 个国家）叠别的多选，受限身份的列表、总数、关键词都不报参数超限", async () => {
    const country = "~" + ["美国", ...Array.from({ length: 99 }, (_, i) => `示例国家${i}`)].join(",");
    const 叠 = { country, custStatus: "~" + ["跟进中", ...Array.from({ length: 99 }, (_, i) => `状态${i}`)].join(","), keyword: "示例" };
    await 作为(销售, async () => {
      const where = await 客户筛选条件(叠, 销售);
      expect(await prisma.customer.count({ where })).toBe(1);
      expect(await 名们(where)).toEqual(["示例乙"]);
    });
  });
});

describe("认不出的整个拒绝，不丢掉它照选、照导", () => {
  it.each<[string, 筛]>([
    ["级别里有一个不认得", { level: "~A,Z" }], ["级别单值不认得", { level: "Z" }], ["进程里有一个不认得", { node: "~线索推进,没有的节点" }],
    ["来源触点没字", { channelId: "~未填,触点:" }], ["空的多选", { country: "~" }], ["有空项", { country: "~中国,,美国" }],
    ["超过 100 个", { country: "~" + Array.from({ length: 101 }, (_, i) => `国${i}`).join(",") }],
  ])("%s", async (_名, sp) => {
    const r = await 作为(总, () => 取全部客户ids(sp));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("刷新页面");
    expect((await 作为(总, () => 导出客户(sp))).ok).toBe(false);
  });
  it("列表按认得的那几个筛，和页面回显一致", async () => {
    const { 规整多选条件 } = await import("@/lib/enterprise/customer-multi-filters");
    const 原 = { level: "~A,Z", node: "~线索推进,没有的节点", country: "中国" };
    const 整 = 规整多选条件(原);
    expect(整).toEqual({ level: "A", node: "线索推进", country: "中国" });
    expect(await 列表名(原)).toEqual(await 列表名(整));
    expect((await 作为(总, () => 取全部客户ids(整))).ok).toBe(true);
  });
});

it("市场角色切到「我分出去的」：那边的筛选是单选的，选了多个的那几项不带过去；单个的照旧", () => {
  expect(切我分出去的去掉("~a,b", { level: "~A,B", node: "线索推进" })).toEqual(["scope", "channelId", "level"]);
  expect(切我分出去的去掉("未填", {})).toEqual(["scope", "channelId"]);
  expect(切我分出去的去掉("a", { node: "~线索推进,线索验证" })).toEqual(["scope", "node"]);
});
