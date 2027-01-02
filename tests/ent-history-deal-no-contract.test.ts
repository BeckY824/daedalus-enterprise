/**
 * 「历史成交・无合同」（E-672 第四节）：Project.source = history-deal-no-contract 且订单阶段、合同金额空的单，
 * 个数照旧、金额不进合计（看板列头、数据页订单阶段金额 / 成功交付金额、渠道统计累计成交）；填了合同金额就回到合计。数据全是编的。
 */
import { describe, it, expect, beforeAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 看板分列 } from "@/lib/project/board";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";
import { 无合同不计金额说明, 列头金额说明 } from "@/lib/project-core/amount-pending-words";
import { 来源字, 历史成交无合同来源, 是历史成交无合同 } from "@/lib/project-core/system-created";
import { 读项目详情 } from "../src/app/(app)/projects/[id]/load";
import { 项目历史页 } from "../src/app/(app)/customers/[id]/history-data";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人;
let 渠道id = "";

const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };


describe("历史成交・无合同：金额不进合计、个数照旧", () => {
  let 填合同id = "";
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    const u = await prisma.user.create({ data: { email: "dir@x", name: "测试管", title: "", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    管 = { id: u.id, name: "测试管", email: "dir@x", role: "ADMIN", title: "", avatar: null };
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    渠道id = (await prisma.channel.create({ data: { name: "渠道丙|官方", attr: "公域引流", platform: "抖音", channelOwnerId: 管.id } })).id;
    const 客户id = (await prisma.customer.create({ data: { name: "编造客户丙", phone: "13900000003", salesOwnerId: 管.id, channelId: 渠道id } })).id;
    const 建 = (名: string, o: Record<string, unknown>) => prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 管.id, creatorId: 管.id, channelId: 渠道id, currency: "CNY", ...o } as never });
    await 建("正常订单", { phase: "订单", node: "生产备货", amount: 1000 });
    // 老单：合同金额空、金额填了（以后有人手填的情形）也不进合计；另一单金额 0
    await 建("历史无合同甲", { phase: "订单", node: "生产备货", amount: 7000, source: 历史成交无合同来源 });
    await 建("历史无合同乙", { phase: "订单", node: "生产备货", amount: 0, source: 历史成交无合同来源 });
    // 销售后来填了合同金额：当有合同，回到合计
    填合同id = (await 建("历史填了合同", { phase: "订单", node: "生产备货", amount: 0, source: 历史成交无合同来源, contractAmount: 3000 })).id;
    // 别的来源的单不受影响
    await 建("别的来源", { phase: "订单", node: "生产备货", amount: 500, source: "repeat-inquiry" });
  });

  for (const 模式 of ["每列取数", "全部分页"] as const) {
    it(`看板列头（${模式}）：数 5、金额只算正常 + 填了合同 + 别的来源、无合同单数 2`, async () => {
      const d = await 以(管, () => 读项目列表(管, {}, 公海超时收回, undefined, 模式 === "每列取数" ? { 每列: true, 要列表页: false } : undefined));
      const 列 = 看板分列(d.行, 字典of(true), undefined, d.看板合计, 模式 === "每列取数" ? d.每列 : undefined);
      const 备货 = 列.find((c) => c.列 === "生产备货")!;
      expect(备货.数).toBe(5);
      expect(备货.合计).toEqual([{ 币种: "CNY", 合计: 4500 }]);
      expect(备货.无合同单数).toBe(2);
      expect(列头金额说明("x", 备货)).toBe(`x（${无合同不计金额说明}）`);
    });
  }

  it("单张卡片自己的金额栏仍是它自己的金额；带标记", async () => {
    const d = await 以(管, () => 读项目列表(管, {}, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
    const 甲 = d.每列!["生产备货"].find((r) => r.name === "历史无合同甲")!;
    expect(甲.amount).toBe(7000);
    expect(甲.历史成交无合同).toBe(true);
    expect(d.每列!["生产备货"].find((r) => r.name === "历史填了合同")!.历史成交无合同).toBeUndefined();
  });

  it("看板（直接传行、不给全部）：同口径", () => {
    const 行 = [
      { id: "a", phase: "订单", node: "生产备货", result: null, amount: 1000, currency: "CNY", updatedAt: "2026-01-01" },
      { id: "b", phase: "订单", node: "生产备货", result: null, amount: 8000, currency: "CNY", updatedAt: "2026-01-02", 历史成交无合同: true },
    ] as never[];
    const 备货 = 看板分列(行, 字典of(true)).find((c) => c.列 === "生产备货")!;
    expect(备货).toMatchObject({ 数: 2, 无合同单数: 1 });
    expect(备货.合计).toEqual([{ 币种: "CNY", 合计: 1000 }]);
  });

  it("数据页订单阶段：个数 5、金额不含无合同的两单", async () => {
    const 现 = await 以(管, () => 项目现在("CNY"));
    expect(现.阶段.find((p) => p.phase === "订单")).toMatchObject({ count: 5, amount: 4500 });
  });

  it("渠道统计累计成交不含无合同的单、关联订单个数不动", async () => {
    const 统 = await 以(管, () => 读渠道统计([{ id: 渠道id, createdAt: new Date("2020-01-01"), endDate: null }], new Date()));
    expect(统[渠道id].累计成交).toEqual([{ 币种: "CNY", 合计: 4500 }]);
  });

  it("判定与来源名：填了合同金额就不再算；来源字翻成人话", () => {
    expect(是历史成交无合同({ source: 历史成交无合同来源, phase: "订单", contractAmount: null })).toBe(true);
    expect(是历史成交无合同({ source: 历史成交无合同来源, phase: "订单" })).toBe(true);
    expect(是历史成交无合同({ source: 历史成交无合同来源, phase: "订单", contractAmount: 0 })).toBe(false);
    expect(是历史成交无合同({ source: 历史成交无合同来源, phase: "商机", contractAmount: null })).toBe(false);
    expect(是历史成交无合同({ source: null, phase: "订单", contractAmount: null })).toBe(false);
    expect(来源字(历史成交无合同来源)).toBe("历史成交・无合同");
  });

  it("销售填了合同金额后回到合计（库里改 → 列头多出这一单）", async () => {
    await prisma.project.update({ where: { id: 填合同id }, data: { contractAmount: null } });
    const d = await 以(管, () => 读项目列表(管, {}, 公海超时收回, undefined, undefined));
    const 备货 = 看板分列(d.行, 字典of(true), undefined, d.看板合计).find((c) => c.列 === "生产备货")!;
    expect(备货.无合同单数).toBe(3);
    expect(备货.合计).toEqual([{ 币种: "CNY", 合计: 1500 }]);
    await prisma.project.update({ where: { id: 填合同id }, data: { contractAmount: 3000 } });
  });

  it("数据来源筛选认这个值", async () => {
    const d = await 以(管, () => 读项目列表(管, { source: 历史成交无合同来源 } as never, 公海超时收回, undefined, undefined));
    expect(d.总数).toBe(3);
  });
  it("详情「数据来源」与建档「怎么来的」：补了合同金额后不再写无合同，说一句照常计入合计", async () => {
    const 无合同 = await prisma.project.findFirstOrThrow({ where: { name: "历史无合同甲" } });
    const 详 = async (id: string) => { const r = await 以(管, () => 读项目详情(管 as never, id)); if (r.种 !== "有") throw new Error("没读到"); return r.props.p.数据来源; };
    expect(await 详(无合同.id)).toBe("历史成交・无合同");
    expect(await 详(填合同id)).toBe("历史成交・无合同（已填合同金额，照常计入合计）");
    const 怎么来 = async (id: string) => (await 项目历史页(id, (x) => x)).建档?.行们.find((r) => r.键 === "怎么来的")?.值;
    expect(await 怎么来(无合同.id)).toBe("历史成交・无合同");
    expect(await 怎么来(填合同id)).toBe("历史成交・无合同（已填合同金额，照常计入合计）");
  });
});

// E-699 第四节 2：「数据来源」（Project.source）只有一处按它筛（项目列表筛选），没有任何按 source 分组 / 统计的查询；
// 钉住这一点：以后有人加 groupBy source / 按 source 统计，要先让「历史成交・无合同」单列或排除（客户 E-699 约束 2），这条红了就是提醒。
describe("按数据来源分组的统计守门（E-699 约束 2）", () => {
  it("src 里没有对 Project 按 source 分组的 groupBy", async () => {
    const { execSync } = await import("node:child_process");
    const 命中 = execSync(`grep -rnE "groupBy\\(\\{ *by: *\\[[^]]*\\"source\\"" src --include=*.ts --include=*.tsx | grep -v "src/generated" || true`, { cwd: process.cwd(), encoding: "utf8" });
    // 唯一的一处是线索（Lead）按来源列选项，不是项目
    const 项目的 = 命中.split("\n").filter((l) => l && !l.includes("lead.groupBy"));
    expect(项目的).toEqual([]);
  });
});
