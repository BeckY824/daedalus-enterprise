/**
 * 隐藏潜客培育第三段（M-节点-12 ⑤ + 设置页挪动清单 + 沟通挂验证起点 + 开关文案）：
 *   统计开 / 关对比（潜客培育、后售培育并进线索验证、带「已含原潜客培育」、阶段与总数不变）；
 *   挪动清单和确认只有总管理（销售、销售管理都不行）；确认后清单变 0；
 *   沟通挂潜客培育认开着时落在线索验证的暂不分配项目；开关文案与实际做到的对上。
 * 时间：不写日历日期，范围按当前时间往前后算。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 项目现在, 项目一段, 节点格并入线索验证, 线索节点并入线索验证, type 线索节点格 } from "@/packs/board/ui/overview/project-stats";
import { 读挪动清单, 确认挪动潜客培育 } from "@/app/(app)/settings/nurture-hide-actions";
import { 沟通挂潜客培育 } from "@/lib/project/nurture";
import { 分配方式叫法 } from "@/lib/enterprise/dict";
import { 开关of } from "@/lib/enterprise/switch-table";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人, 销管: 人, 甲: 人;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 序 = 0;
const 客户 = () => prisma.customer.create({ data: { name: `客户${++序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: 甲.id } });
const 项目 = async (补: Record<string, unknown> = {}, customerId?: string) => {
  const cid = customerId ?? (await 客户()).id;
  return (await prisma.project.create({ data: { name: `项${++序}`, customerId: cid, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育", ...补 } })).id;
};
const 设隐藏 = async (on: boolean) => {
  await setSetting("orgRules", { ...默认组织规则, 阶段: { ...默认组织规则.阶段, 隐藏潜客培育: on } });
  invalidateSettingsCache();
  忘掉企业版范围();
};
const 节 = (r: Awaited<ReturnType<typeof 项目现在>>, node: string) => r.节点.find((n) => n.phase === "线索" && n.node === node);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "ADMIN", "director");
  销管 = await 造人("mgr", "MANAGER", "sales_mgr");
  甲 = await 造人("jia", "SALES", "sales");
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });
afterAll(async () => void (await prisma.$disconnect()));

describe("统计：开着时潜客培育并进线索验证", () => {
  const 造数 = async () => {
    await 项目(); await 项目(); // 潜客培育 2 个
    await 项目({ node: "线索验证" });
    // 后售：这位客户名下有交付结清的订单
    const 后客 = await 客户();
    await 项目({}, 后客.id);
    await 项目({ phase: "订单", node: "尾款结算", result: "交付结清", amount: 500, closedAt: new Date() }, 后客.id);
  };
  it("关着：潜客培育、后售培育各单列，没有「已含」标记", async () => {
    await 造数(); await 设隐藏(false);
    const r = await 以(总管, () => 项目现在("CNY"));
    expect(节(r, "潜客培育")?.count).toBe(2);
    expect(节(r, "后售培育")?.count).toBe(1);
    expect(节(r, "线索验证")?.count).toBe(1);
    expect(r.已含原潜客培育).toBeUndefined();
    expect(r.线索节点.map((n) => n.node)).toContain("潜客培育");
  });
  it("开着：两行不单列、数并进线索验证；阶段线索总数不变；带「已含」标记", async () => {
    await 造数();
    await 设隐藏(false);
    const 前 = await 以(总管, () => 项目现在("CNY"));
    await 设隐藏(true);
    const 后 = await 以(总管, () => 项目现在("CNY"));
    expect(节(后, "潜客培育")).toBeUndefined();
    expect(节(后, "后售培育")).toBeUndefined();
    expect(节(后, "线索验证")?.count).toBe(4);
    expect(后.阶段.find((a) => a.phase === "线索")?.count).toBe(前.阶段.find((a) => a.phase === "线索")?.count);
    expect(后.已含原潜客培育).toBe(true);
    expect(后.线索节点.map((n) => n.node)).not.toContain("潜客培育");
    expect(后.线索节点.map((n) => n.node)).not.toContain("后售培育");
    expect(后.线索节点.find((n) => n.node === "线索验证")?.count).toBe(4);
  });
  it("项目一段：开着同样并入并带标记，关着不带", async () => {
    await 造数();
    const 段 = { from: new Date(Date.now() - 86_400_000), to: new Date(Date.now() + 86_400_000) };
    await 设隐藏(false);
    const 关 = await 以(总管, () => 项目一段(段.from, 段.to, "day", "CNY"));
    expect(关.已含原潜客培育).toBeUndefined();
    expect(关.线索节点.map((n) => n.node)).toContain("潜客培育");
    await 设隐藏(true);
    const 开 = await 以(总管, () => 项目一段(段.from, 段.to, "day", "CNY"));
    expect(开.已含原潜客培育).toBe(true);
    expect(开.线索节点.map((n) => n.node)).not.toContain("潜客培育");
    expect(开.线索节点.find((n) => n.node === "线索验证")!.count).toBe(关.线索节点.reduce((s, n) => s + (["潜客培育", "后售培育", "线索验证"].includes(n.node) ? n.count : 0), 0));
  });
  it("纯函数：各段数加进线索验证、其余节点不动", () => {
    const 格 = (node: string, n: number): 线索节点格 => ({ node, count: n, 流失: n, 判无效: n, 项目合并: n, 重复线索: n, 退回公海: n });
    const r = 线索节点并入线索验证([格("潜客培育", 1), 格("后售培育", 2), 格("线索验证", 4), 格("线索推进", 8)]);
    expect(r.map((x) => x.node)).toEqual(["线索验证", "线索推进"]);
    expect(r[0]).toMatchObject({ count: 7, 流失: 7, 判无效: 7, 项目合并: 7, 重复线索: 7, 退回公海: 7 });
    expect(r[1].count).toBe(8);
    const 节点 = 节点格并入线索验证([
      { phase: "线索", node: "潜客培育", count: 1, amount: 10 }, { phase: "线索", node: "线索验证", count: 2, amount: 20 }, { phase: "商机", node: "潜客培育", count: 5, amount: 0 },
    ]);
    expect(节点).toEqual([{ phase: "线索", node: "线索验证", count: 3, amount: 30 }, { phase: "商机", node: "潜客培育", count: 5, amount: 0 }]);
  });
});

describe("设置页挪动清单：只总管理", () => {
  it("销售、销售管理读不到清单也确认不了；总管理能读、确认后清单变 0", async () => {
    await 设隐藏(true);
    const a = await 项目(); await 项目();
    for (const 谁 of [甲, 销管]) {
      expect((await 以(谁, () => 读挪动清单())).ok).toBe(false);
      expect((await 以(谁, () => 确认挪动潜客培育(2, "x"))).ok).toBe(false);
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a } })).node).toBe("潜客培育");
    const 清 = await 以(总管, () => 读挪动清单());
    expect(清.ok && 清.清单.个数).toBe(2);
    expect(清.ok && 清.开着).toBe(true);
    expect(清.ok && Object.values(清.姓名们)).toContain("jia");
    expect(await 以(总管, () => 确认挪动潜客培育(清.ok ? 清.清单.个数 : -1, 清.ok ? 清.清单.指纹 : ""))).toMatchObject({ ok: true, 挪了: 2 });
    const 后 = await 以(总管, () => 读挪动清单());
    expect(后.ok && 后.清单.个数).toBe(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: a } })).node).toBe("线索验证");
  });
  it("开关关着：清单标明没开，确认被拒（界面不出这一块）", async () => {
    await 设隐藏(false);
    await 项目();
    const 清 = await 以(总管, () => 读挪动清单());
    expect(清.ok && 清.开着).toBe(false);
    expect((await 以(总管, () => 确认挪动潜客培育(1, 清.ok ? 清.清单.指纹 : ""))).ok).toBe(false);
  });
});

describe("沟通挂潜客培育认验证起点", () => {
  const 挂 = (customerId: string) => 以(总管, () => 沟通挂潜客培育(prisma as never, customerId, 总管.id));
  it("开着：客户名下只有落在线索验证的暂不分配项目，挂它，不另建", async () => {
    await 设隐藏(true);
    const c = await 客户();
    const p = await 项目({ node: "线索验证", assignMode: await 分配方式叫法(3) }, c.id);
    expect(await 挂(c.id)).toEqual({ projectId: p, node: "线索验证" });
    expect(await prisma.project.count({ where: { customerId: c.id } })).toBe(1);
  });
  it("开着：验证里不是暂不分配的项目不替人猜挂（照旧补一个新的）", async () => {
    await 设隐藏(true);
    const c = await 客户();
    const p = await 项目({ node: "线索验证", assignMode: "个人自持" }, c.id);
    const r = await 挂(c.id);
    expect(r === null || r.projectId !== p).toBe(true);
  });
  it("关着：验证里的暂不分配项目不认（行为不变）", async () => {
    await 设隐藏(false);
    const c = await 客户();
    const p = await 项目({ node: "线索验证", assignMode: await 分配方式叫法(3) }, c.id);
    const r = await 挂(c.id);
    expect(r === null || r.projectId !== p).toBe(true);
  });
});

describe("开关文案守卫", () => {
  const 项 = 开关of.hide_nurture;
  it("what 写到统计并入与页脚、历史快照不重算；开后果写到清单与确认挪动、只总管理", () => {
    expect(项.what).toContain("含后售培育");
    expect(项.what).toContain("已含原潜客培育");
    expect(项.what).toContain("历史快照不重算");
    expect(项.what).toContain("还需培育");
    expect(项.开后果).toContain("确认挪动");
    expect(项.开后果).toContain("转为普通跟进计划");
    expect(项.开后果).toContain("总管理");
    expect(项.开后果).toContain("打开开关本身不挪任何项目");
    expect(项.off).toContain("不挪回");
  });
});
