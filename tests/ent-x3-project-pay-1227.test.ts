/**
 * T-1227：X³ 按项目名问回款。模型在「条件」里直接写项目名称 / 客户名称要认；同名项目分开给；没按项目筛又被截断要写明。样本全编造。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const 挡 = vi.hoisted(() => ({ 开: false, 别线客: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/enterprise/pool-line-view", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/pool-line-view")>();
  return { ...m, 别线公海只给名: async (...a: Parameters<typeof m.别线公海只给名>) => (挡.别线客 ? new Set(a[1]) : m.别线公海只给名(...a)), 非别线公海项目条件: async (...a: Parameters<typeof m.非别线公海项目条件>) => (挡.开 ? { name: { not: "别线柏叶" } } : m.非别线公海项目条件(...a)), 非别线公海客户条件: async (...a: Parameters<typeof m.非别线公海客户条件>) => (挡.别线客 ? { id: "别线的都不给" } : m.非别线公海客户条件(...a)) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { 回款直答 } from "@/packs/finance/lib/agent/payment-direct";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { beijingDay } from "@/lib/business-clock";

const 人: Record<string, { id: string; name: string }> = {};
const 时 = (d: number) => new Date(北京时刻("2000-01-01 08:00").getTime() + d * 86400000);

async function 造项目(name: string, 客: string, 款: number[], o: { owner?: string; creator?: string; pooled?: boolean; 起?: number } = {}) {
  const owner = 人[o.owner ?? "sales"].id;
  const c = (await prisma.customer.findFirst({ where: { name: 客 } })) ?? (await prisma.customer.create({ data: { name: 客, phone: "", salesOwnerId: owner } }));
  const p = await prisma.project.create({ data: { name, customerId: c.id, ownerId: owner, creatorId: 人[o.creator ?? o.owner ?? "sales"].id, phase: "订单", node: "生产备货", amount: 9000, currency: "CNY", ...(o.pooled ? { pooledAt: 时(0) } : {}) } as never });
  for (const [i, amount] of 款.entries()) await prisma.entProjectPayment.create({ data: { projectId: p.id, amount, currency: "CNY", paidAt: 时((o.起 ?? 100) + i), userId: owner } as never });
  return p;
}

const 查 = async (who: string, args: Record<string, unknown>) => {
  invalidateSettingsCache(); 忘掉企业版范围();
  const u = 人[who];
  const r = await 以谁的身份(u.id, () => TOOLS.find((t) => t.name === "query_records")!.run(args, { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0 } as never));
  return { d: r.data as Record<string, unknown>, 文: JSON.stringify(r.data) };
};
const 按名 = (字段: string, 值: string, 运算 = "包含") => ({ 表: "项目回款", 条件: [{ 字段, 运算, 值 }] });

beforeEach(async () => {
  挡.开 = false;
  挡.别线客 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  for (const [k, bizRole, role] of [["sales", "sales", "SALES"], ["other", "sales", "SALES"], ["gm", "director", "ADMIN"], ["fin", "admin", "SALES"], ["mkt", "marketing_mgr", "SALES"], ["chan", "channel_ops", "SALES"], ["ops", "project_ops", "SALES"], ["smgr", "sales_mgr", "SALES"]] as const) {
    const u = await prisma.user.create({ data: { email: k, name: `测试${k}`, title: "员", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    人[k] = { id: u.id, name: u.name };
    if (k === "fin") 开票列表财务.add(u.id);
  }
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("按项目名 / 客户名问回款", () => {
  it("销售、总管理、财务：条件里直接写项目名称，写全、写一半、带「项目」二字、等于一半，都答出合计；排在 50 笔以外也一样", async () => {
    await 造项目("青禾线", "编造甲公司", [1000, 50]);
    await 造项目("大宗单", "编造乙公司", Array.from({ length: 55 }, () => 1), { 起: 500 });
    for (const who of ["sales", "gm", "fin"]) {
      for (const [值, 运算] of [["青禾线", "包含"], ["青禾", "包含"], ["青禾线项目", "包含"], ["青禾", "等于"]]) {
        const { d } = await 查(who, 按名("项目名称", 值, 运算));
        expect([who, 值, d.总数, (d.回款合计 as { 已回款: string })?.已回款]).toEqual([who, 值, 2, expect.stringContaining("1,050")]);
      }
      expect((await 查(who, 按名("客户名称", "编造甲"))).文).toContain("1,050");
      expect((await 查(who, { 表: "项目回款", 关联: { 路径: "项目回款.项目", 条件: [{ 字段: "客户名称", 运算: "包含", 值: "编造甲" }] } })).文).toContain("1,050");
      const 全 = await 查(who, { 表: "项目回款", 取: 5 });
      expect(全.d.没按项目筛).toContain("这是全部项目的，没有按项目筛");
      // 没截断也要写明是全部的；按名字筛过的不写
      expect((全.d.回款合计 as { 范围?: string }).范围).toContain("不是某一位客户");
      expect(((await 查(who, { 表: "项目回款", 取: 100 })).d.回款合计 as { 范围?: string }).范围).toContain("不是某一位客户");
      expect(((await 查(who, 按名("客户名称", "编造甲"))).d.回款合计 as { 范围?: string }).范围).toBeUndefined();
      expect((await 查(who, { ...按名("项目名称", "大宗"), 取: 5 })).d.没按项目筛).toBeUndefined();
    }
  });

  it("挂在项目下的别的表同样认；同时写项目名称和客户名称", async () => {
    await 造项目("青禾线", "编造甲公司", [1000]);
    for (const 表 of ["跟进记录", "卡点", "项目成员", "节点记录", "项目回款", "线索验证", "提成", "提成分配"]) {
      const { d } = await 查("gm", { 表, 条件: [{ 字段: "项目名称", 运算: "包含", 值: "青禾" }, { 字段: "客户名称", 运算: "包含", 值: "编造甲" }] });
      expect([表, d.error]).toEqual([表, undefined]);
    }
  });

  it("名字相近的几个项目分开给，不加在一起；看得到、没回款的直说没有", async () => {
    await 造项目("松石", "编造甲公司", [300]);
    await 造项目("松石二期", "编造乙公司", [700]);
    await 造项目("白桦", "编造丙公司", []);
    const { d, 文 } = await 查("gm", 按名("项目名称", "松石"));
    expect(d.回款合计).toBeUndefined();
    expect((d.各项目回款 as { 所属项目: string; 已回款: string }[]).map((x) => [x.所属项目, x.已回款.replace(/[^\d]/g, "")])).toEqual([["松石", "300"], ["松石二期", "700"]]);
    expect(文).not.toContain("1,000");
    for (const who of ["sales", "gm", "fin"]) expect((await 查(who, 按名("项目名称", "白桦"))).d.没有到账).toBe("项目「白桦」（客户「编造丙公司」）目前没有回款记录。");
  });

  it("历史分析来源、领走后在推的项目：有回款就照给，不说没对上；和普通项目同名时分开给", async () => {
    const p = await 造项目("雪松", "编造甲公司", [600]);
    await prisma.project.update({ where: { id: p.id }, data: { source: "history-analysis" } });
    const 一 = await 查("gm", 按名("项目名称", "雪松"));
    expect([一.d.总数, 一.d.没对上项目, (一.d.回款合计 as { 已回款: string })?.已回款]).toEqual([1, undefined, expect.stringContaining("600")]);
    await 造项目("雪松二期", "编造乙公司", [70]);
    const 二 = await 查("gm", 按名("项目名称", "雪松"));
    expect([二.d.回款合计, (二.d.各项目回款 as unknown[])?.length]).toEqual([undefined, 2]);
  });

  it("没截断的明细也写明没按项目筛；按负责人、登记人这类筛过的写「符合这次条件的」", async () => {
    await 造项目("青禾线", "编造甲公司", [1000]);
    const { d } = await 查("gm", { 表: "项目回款", 取: 100 });
    expect([String(d.没按项目筛).includes("没有按项目筛"), (d.回款合计 as { 范围?: string }).范围]).toEqual([true, expect.stringContaining("符合这次条件的全部项目")]);
  });

  it("看不到的人照旧当没查到；别线公海项目不带出金额", async () => {
    await 造项目("青禾线", "编造甲公司", [1050], { owner: "other" });
    await 造项目("别线柏叶", "编造戊公司", [4321], { owner: "other", pooled: true });
    挡.开 = true;
    const 别线 = await 查("gm", 按名("项目名称", "柏叶"));
    expect([别线.d.总数, 别线.d.没有到账]).toEqual([0, undefined]);
    expect(别线.文).not.toContain("4,321");
    // 没对上看得到的项目：不出合计，不能让人当成回款 0
    for (const 名 of ["柏叶", "压根没有这个"]) {
      const { d, 文 } = await 查("gm", 按名("项目名称", 名));
      expect([名, d.回款合计, 文.includes("¥"), String(d.没对上项目)]).toEqual([名, undefined, false, expect.stringContaining("不要报回款金额")]);
      expect(String(d.没对上项目)).toContain("先换个条件再查一次");
    }
  });

  it("市场管理、渠道运营看公海项目：金额说看不到，不说没有、不给数", async () => {
    await 造项目("代建单", "编造丁公司", [800], { owner: "other", pooled: true });
    for (const who of ["mkt", "chan"]) {
      const { d, 文 } = await 查(who, 按名("项目名称", "代建单"));
      expect([who, 文.includes("800"), String(d.没有到账)]).toEqual([who, false, expect.stringContaining("回款金额您看不到")]);
    }
  });

  it("公海项目的客户本来不给看的，按项目名查回款也不带客户名；总管理、财务照给", async () => {
    const 角色 = ["sales", "mkt", "chan", "ops", "smgr"];
    await 造项目("柏树", "编造藏名公司", [], { owner: "other", pooled: true });
    for (const who of 角色) expect([who, (await 查(who, 按名("项目名称", "柏树"))).文.includes("编造藏名")]).toEqual([who, false]);
    await 造项目("柏树二期", "编造藏名二公司", [], { owner: "other", pooled: true });
    for (const who of 角色) {
      const { d, 文 } = await 查(who, 按名("项目名称", "柏树"));
      expect([who, (d.各项目回款 as unknown[] | undefined)?.length ?? 2, 文.includes("编造藏名")]).toEqual([who, 2, false]);
    }
    for (const who of ["gm", "fin"]) expect((await 查(who, 按名("项目名称", "柏树"))).文).toContain("编造藏名公司");
  });

  it("只写客户名称：名字相近的两位客户分开给、不出总数；同一位客户的两个项目合计并写明几个", async () => {
    await 造项目("春单", "编造甲", [100]);
    await 造项目("秋单", "编造甲二店", [900]);
    const { d, 文 } = await 查("gm", 按名("客户名称", "编造甲", "等于"));
    expect(d.回款合计).toBeUndefined();
    expect((d.各项目回款 as { 客户: string; 已回款: string }[]).map((x) => [x.客户, x.已回款.replace(/[^\d]/g, "")]).sort()).toEqual([["编造甲", "100"], ["编造甲二店", "900"]]);
    expect(文).not.toContain("1,000");
    await 造项目("冬单", "编造乙公司", [200]);
    await 造项目("夏单", "编造乙公司", [30]);
    const 同 = (await 查("gm", { ...按名("客户名称", "编造乙"), 只计数: true })).d.回款合计 as { 已回款: string; 对上的项目: string };
    expect([同.已回款, 同.对上的项目]).toEqual([expect.stringContaining("230"), expect.stringMatching(/2 个项目.*冬单.*夏单|2 个项目.*夏单.*冬单/)]);
  });

  it("只看得到一个项目：合计旁写明是哪个项目", async () => {
    await 造项目("松石", "编造甲公司", [300], { owner: "other" });
    await 造项目("松石二期", "编造乙公司", [700]);
    const 合 = (await 查("sales", { ...按名("项目名称", "松石"), 只计数: true })).d.回款合计 as { 对上的项目: string };
    expect(合.对上的项目).toBe("「松石二期」");
  });

  it("对上超过 30 个项目：写明还有几个没列；前 30 个同一客户、后面另一位客户的不合计", async () => {
    for (let i = 10; i < 40; i++) await 造项目(`云单${i}`, "编造甲", [1]);
    await 造项目("云单99", "编造甲二店", [500]);
    const { d } = await 查("gm", 按名("客户名称", "编造甲"));
    expect(d.回款合计).toBeUndefined();
    expect(d.分项说明).toContain("另有 1 个项目没列出");
  });

  it("关联里客户名称和别的项目条件一起写：金额筛照样拒，客户名称写前写后一样", async () => {
    const p = await 造项目("代建", "编造甲", [], { owner: "other", pooled: true });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 人.other.id } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 人.other.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", at: 时(1) } as never });
    const 客 = { 字段: "客户名称", 运算: "包含", 值: "编造甲" };
    const 钱 = { 字段: "合同金额", 运算: "大于", 值: 5000 };
    for (const who of ["mkt", "chan"]) for (const 表 of ["项目成员", "节点记录"]) for (const 条件 of [[客, 钱], [钱, 客]]) {
      const { d } = await 查(who, { 表, 关联: { 路径: `${表}.项目`, 条件 } });
      expect([who, 表, d.总数, d.error]).toEqual([who, 表, undefined, expect.stringContaining("不能按它们筛选")]);
    }
  });

  it("关联里客户名称和负责人一起写：人名照样认", async () => {
    await 造项目("青禾线", "编造甲公司", [100]);
    const 客 = { 字段: "客户名称", 运算: "包含", 值: "编造甲" };
    const 负 = { 字段: "负责人", 运算: "等于", 值: "测试sales" };
    for (const 条件 of [[客, 负], [负, 客]]) {
      const { d } = await 查("gm", { 表: "项目回款", 关联: { 路径: "项目回款.项目", 条件 } });
      expect([d.总数, (d.回款合计 as { 已回款: string }).已回款]).toEqual([1, expect.stringContaining("100")]);
    }
  });

  it("分项时外币到账各带自己的说明，不只写 0", async () => {
    await 造项目("云杉", "编造甲公司", [300]);
    const p = await 造项目("云杉二期", "编造乙公司", []);
    await prisma.entProjectPayment.create({ data: { projectId: p.id, amount: 700, currency: "USD", paidAt: 时(100), userId: 人.sales.id } as never });
    const { d } = await 查("gm", { ...按名("项目名称", "云杉"), 只计数: true });
    const 二 = (d.各项目回款 as Record<string, string>[]).find((x) => x.所属项目 === "云杉二期")!;
    expect(二.已回款).toBeUndefined();
    expect(二.口径).toMatch(/1 笔别的币种回款.*US\$ ?700/);
  });

  it("客户名写成「属于」名单、或关联里按「姓名 等于」：相近的两位照样分开给", async () => {
    await 造项目("春单", "编造甲", [100]);
    await 造项目("秋单", "编造甲二店", [900]);
    for (const args of [
      { 表: "项目回款", 条件: [{ 字段: "客户", 运算: "属于", 值: ["编造甲", "编造甲二店"] }] },
      { 表: "项目回款", 关联: { 路径: "项目回款.客户", 条件: [{ 字段: "姓名", 运算: "等于", 值: "编造甲" }] } },
    ]) {
      const { d, 文 } = await 查("gm", args);
      expect([d.回款合计, (d.各项目回款 as unknown[] | undefined)?.length]).toEqual([undefined, 2]);
      expect(文).not.toContain("1,000");
    }
  });

  const 藏名 = "编造藏名公司", 无名 = "编造没有公司";
  const 问法 = (名: string): Record<string, unknown>[] => {
    const 客 = { 字段: "客户名称", 运算: "包含", 值: 名 }, 项 = { 字段: "项目名称", 运算: "包含", 值: "柏" };
    return [
      { 表: "项目回款", 条件: [客] },
      { 表: "项目回款", 条件: [客], 只计数: true },
      { 表: "项目回款", 条件: [客, 项] },
      { 表: "项目回款", 条件: [项, 客] },
      { 表: "项目回款", 关联: { 路径: "项目回款.项目", 条件: [客, 项] } },
      { 表: "项目回款", 关联: { 路径: "项目回款.项目", 条件: [项, 客] } },
      { 表: "项目回款", 条件: [{ 字段: "客户", 运算: "属于", 值: [名] }] },
      { 表: "项目回款", 关联: { 路径: "项目回款.客户", 条件: [{ 字段: "姓名", 运算: "等于", 值: 名 }] } },
      ...["卡点", "项目成员", "节点记录", "线索验证", "提成", "提成分配"].map((表) => ({ 表, 条件: [客] })),
    ];
  };

  it("同事公海项目藏着的客户名：问它和问不存在的名字，结果逐字一样", async () => {
    const p = await 造项目("柏树", 藏名, [5], { owner: "other", pooled: true });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 人.other.id } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 人.other.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", at: 时(1) } as never });
    for (const who of ["sales", "mkt", "chan", "smgr"]) for (const [i, 藏] of 问法(藏名).entries()) {
      const 有 = (await 查(who, 藏)).文.replaceAll(藏名, "某");
      const 无 = (await 查(who, 问法(无名)[i])).文.replaceAll(无名, "某");
      expect([who, i, 有]).toEqual([who, i, 无]);
    }
    for (const i of [0, 7]) expect((await 查("gm", 问法(藏名)[i])).d.总数).toBe(1);
    expect((await 查("gm", 问法(藏名)[9])).d.总数).toBe(1);
  });

  it("看得到客户名的照旧查得到：负责人、进组的人", async () => {
    const p = await 造项目("柏树", 藏名, [5]);
    await prisma.customer.update({ where: { id: p.customerId }, data: { salesOwnerId: 人.other.id } });
    expect((await 查("sales", 问法(藏名)[0])).d.总数).toBe(1);
    await prisma.project.update({ where: { id: p.id }, data: { ownerId: 人.other.id, creatorId: 人.other.id } });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 人.sales.id } });
    expect((await 查("sales", 问法(藏名)[0])).d.总数).toBe(1);
  });
});

describe("回款合计写明还没经财务确认的（T-1242）", () => {
  const 开 = async (板块: boolean) => {
    for (const k of ["finance-mgmt", "finance-proof", "invoice-by-amount", "payment-fx"] as const) await 写能力开关(k, true);
    await 写能力开关("finance-board", 板块);
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    await 记启用时间(时(150));
  };
  afterAll(() => 清能力缓存());
  /** 录入时刻 = 启用（第 150 天）之后第 200 天、之前第 100 天 */
  const 款 = (projectId: string, amount: number, o: { 确认?: boolean; 老?: boolean; 币?: string } = {}) =>
    prisma.entProjectPayment.create({ data: { projectId, amount, currency: o.币 ?? "CNY", fxRate: o.币 ? 7 : null, paidAt: 时(100), createdAt: 时(o.老 ? 100 : 200), confirmedAt: o.确认 ? 时(201) : null, userId: 人.sales.id } as never });
  const 三种 = async () => {
    const 总 = await 查("gm", 按名("客户名称", "编造甲"));
    const 按日 = await 查("gm", { 表: "项目回款", 条件: [{ 字段: "回款日期", 运算: "大于等于", 值: "2000-01-01" }] });
    const 分 = await 查("gm", 按名("项目名称", "云杉"));
    return { 总, 按日, 分, 话: [(总.d.回款合计 as { 口径: string }).口径, (按日.d.回款合计 as { 口径: string }).口径, (分.d.各项目回款 as { 口径?: string }[])[0].口径 ?? ""] };
  };
  const 造两个 = async () => {
    const p = await 造项目("云杉", "编造甲公司", []);
    await 造项目("云杉二期", "编造乙公司", []);
    return p.id;
  };

  it("开着有待确认：合计、按项目分开、按日期都写明；合计仍含待确认；老回款不算", async () => {
    const id = await 造两个();
    await 款(id, 300); await 款(id, 200); await 款(id, 40, { 确认: true }); await 款(id, 5000, { 老: true });
    await 开(true);
    const { 总, 话 } = await 三种();
    for (const t of 话) expect(t).toMatch(/其中 2 笔共 ¥ ?500 还没经财务确认/);
    // 程序直答那条路也要写明，不能只剩一个合计
    for (const q of ["编造甲公司回了多少款", "云杉回了多少款"]) {
      const r = await 以谁的身份(人.gm.id, () => 回款直答({ 问: q, user: 人.gm, b: { ...DEFAULT_BUSINESS, projectMode: true } }));
      expect(r!.text).toMatch(/其中 2 笔共 ¥ ?500 还没经财务确认/);
    }
    expect((总.d.回款合计 as { 已回款: string }).已回款).toContain("5,540");
  });

  it.each([["全都确认了", { 确认: true }], ["只有启用前的老回款", { 老: true }]] as const)("开着%s：不写", async (_, o) => {
    await 款(await 造两个(), 300, o);
    await 开(true);
    for (const t of (await 三种()).话) expect(t).not.toContain("财务确认");
  });

  it("关着：一个字都不多", async () => {
    await 款(await 造两个(), 300);
    await 开(false);
    const r = await 三种();
    for (const x of [r.总, r.按日, r.分]) expect(x.文).not.toContain("财务确认");
  });

  it("两种币种分开写", async () => {
    const id = await 造两个();
    await 款(id, 300); await 款(id, 100, { 币: "USD" });
    await 开(true);
    for (const t of (await 三种()).话) {
      const 句 = t.split("；").find((x) => x.includes("财务确认"))!;
      expect(句).toContain("其中 2 笔共");
      expect(句).toMatch(/¥ ?300/);
      expect(句).toMatch(/US\$ ?100/);
    }
  });

  it("看不到金额的人：不写数", async () => {
    await 款((await 造项目("云杉", "编造甲公司", [], { owner: "other", pooled: true })).id, 876);
    await 开(true);
    for (const who of ["mkt", "chan"]) {
      const { 文 } = await 查(who, 按名("项目名称", "云杉"));
      expect([who, 文.includes("876"), 文.includes("财务确认")]).toEqual([who, false, false]);
    }
  });
});

describe("项目名、客户名写反了换着认", () => {
  const 认的 = (d: Record<string, unknown>) => String(d.按什么认的 ?? "");
  const 合计 = (d: Record<string, unknown>) => (d.回款合计 as { 已回款?: string } | undefined)?.已回款;

  it("客户名写进项目名称 → 按客户名查；项目名写进客户名称 → 按项目名查；带「项目」二字也认", async () => {
    await 造项目("青禾线", "编造甲公司", [1000, 50]);
    await 造项目("白桦线", "编造乙公司", [7]);
    for (const who of ["sales", "gm", "fin"]) {
      for (const [字段, 值, 按] of [["项目名称", "编造甲", "按客户名「编造甲」认的"], ["项目名称", "编造甲项目", "按客户名「编造甲」认的"], ["客户名称", "青禾", "按项目名「青禾」认的"]]) {
        const { d } = await 查(who, 按名(字段, 值));
        expect([who, 值, d.总数, 合计(d)]).toEqual([who, 值, 2, expect.stringContaining("1,050")]);
        expect(认的(d)).toContain(按);
      }
    }
  });

  it("写的那样对得上就不换；两样都对不上照旧是没对上话", async () => {
    await 造项目("柏叶", "编造甲公司", [300]);
    await 造项目("编造甲专线", "编造乙公司", [700]);
    for (const [字段, 值, 数] of [["项目名称", "编造甲", "700"], ["客户名称", "编造甲", "300"]]) {
      const { d } = await 查("gm", 按名(字段, 值));
      expect([字段, 合计(d), 认的(d)]).toEqual([字段, expect.stringContaining(数), ""]);
    }
    for (const 字段 of ["项目名称", "客户名称"]) {
      const { d } = await 查("gm", 按名(字段, "查无此名"));
      expect([String(d.没对上项目), 认的(d)]).toEqual([expect.stringContaining("没有对上您看得到的项目"), ""]);
    }
  });

  it("看不到的客户、项目和不存在是同一句话", async () => {
    await 造项目("柏树", "编造丁公司", [5], { owner: "other" });
    for (const [字段, 藏, 无] of [["项目名称", "编造丁", "编造戊"], ["客户名称", "柏树", "杉树"]]) {
      const 有 = await 查("sales", 按名(字段, 藏)), 没 = await 查("sales", 按名(字段, 无));
      expect(有.文.replaceAll(藏, "某")).toBe(没.文.replaceAll(无, "某"));
      expect(认的(有.d)).toBe("");
      expect((await 查("gm", 按名(字段, 藏))).d.总数).toBe(1);
    }
  });

  it("换的只是名字那一条：回款日期、别的关联条件还在；两个客户照原规矩分开给", async () => {
    await 造项目("青禾线", "编造甲公司", [1000], { 起: 100 });
    await 造项目("白桦线", "编造甲公司", [70], { 起: 300 });
    const 日 = beijingDay(时(200));
    const { d } = await 查("gm", { 表: "项目回款", 条件: [{ 字段: "项目名称", 运算: "包含", 值: "编造甲" }, { 字段: "回款日期", 运算: "晚于", 值: 日 }] });
    expect([d.总数, 合计(d), 认的(d)]).toEqual([1, expect.stringContaining("70"), expect.stringContaining("按客户名")]);
    const 带 = await 查("gm", { 表: "项目回款", 关联: { 路径: "项目回款.项目", 条件: [{ 字段: "项目名称", 运算: "包含", 值: "编造甲" }, { 字段: "阶段", 运算: "等于", 值: "商机" }] } });
    expect(带.d.总数).toBe(0);
    await 造项目("松石线", "编造乙公司", [3]);
    const 两 = await 查("gm", 按名("项目名称", "编造乙"));
    expect([合计(两.d), 认的(两.d)]).toEqual([expect.stringContaining("3"), expect.stringContaining("编造乙")]);
  });

  it("写的那样本身查得到（客户看得到但没项目、项目归同事看不到、别线公海项目）：不换成别家的数", async () => {
    await prisma.customer.create({ data: { name: "编造甲", phone: "", salesOwnerId: 人.sales.id } });
    await 造项目("编造甲专线", "编造乙公司", [700]);
    const 不换 = (d: Record<string, unknown>) => expect([String(d.没对上项目), d.回款合计, d.按什么认的]).toEqual([expect.stringContaining("没有对上您看得到的项目"), undefined, undefined]);
    for (const who of ["sales", "gm", "fin"]) 不换((await 查(who, 按名("客户名称", "编造甲"))).d);

    await prisma.customer.create({ data: { name: "编造丙", phone: "", salesOwnerId: 人.sales.id } });
    await 造项目("杉树线", "编造丙", [55], { owner: "other" });
    await 造项目("编造丙专线", "编造丁公司", [700]);
    不换((await 查("sales", 按名("客户名称", "编造丙"))).d);
    expect(合计((await 查("gm", 按名("客户名称", "编造丙"))).d)).toContain("55");

    await 造项目("别线柏叶", "编造戊公司", [], { owner: "other", pooled: true });
    await 造项目("白桦线", "别线柏叶商行", [9]);
    挡.开 = true;
    不换((await 查("sales", 按名("项目名称", "别线柏叶"))).d);
  });
});

describe("项目名正好是另一位客户的名字", () => {
  const 话 = (d: Record<string, unknown>) => d.不是这位客户的 as string | undefined;
  const 建客户 = (name: string, owner = "sales") => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 人[owner].id } });

  it("对上的项目都是别家的：说清是谁的；名下没项目的直说没有回款，有项目的让另查", async () => {
    await 建客户("编造苇泽公司");
    await 造项目("编造苇泽配套线", "编造禾屿公司", [27300]);
    for (const who of ["sales", "gm", "fin"]) {
      expect(话((await 查(who, 按名("项目名称", "编造苇泽"))).d)).toBe("这几笔是按项目名「编造苇泽」对上的，项目属于客户「编造禾屿公司」，不是客户「编造苇泽」的，不能算成客户「编造苇泽」的回款。客户「编造苇泽」名下没有您看得到的项目，查不到他的回款。");
    }
    await 造项目("别的线", "编造苇泽公司", [5]);
    expect(话((await 查("sales", 按名("项目名称", "编造苇泽"))).d)).toContain("客户「编造苇泽」自己的回款要按客户名称另查一次。");
  });

  it("对上的里面有那位客户自己的项目、没有同名客户、别的表：都不写", async () => {
    await 造项目("编造苇泽配套线", "编造禾屿公司", [27300]);
    expect(话((await 查("gm", 按名("项目名称", "编造苇泽"))).d)).toBeUndefined();
    await 建客户("编造苇泽公司");
    expect(话((await 查("gm", { ...按名("项目名称", "编造苇泽"), 表: "节点记录" })).d)).toBeUndefined();
    await 造项目("编造苇泽主线", "编造苇泽公司", [1]);
    expect(话((await 查("gm", 按名("项目名称", "编造苇泽"))).d)).toBeUndefined();
  });

  it("同名客户看不到：结果和没有这位客户一字不差", async () => {
    await 造项目("编造苇泽配套线", "编造禾屿公司", [27300]);
    const 没有 = await 查("sales", 按名("项目名称", "编造苇泽"));
    await 建客户("编造苇泽公司", "other");
    expect((await 查("sales", 按名("项目名称", "编造苇泽"))).文).toBe(没有.文);
    expect(话((await 查("gm", 按名("项目名称", "编造苇泽"))).d)).toBeDefined();
  });

  it("项目的客户名看不到：只说属于别的客户", async () => {
    await 建客户("编造苇泽公司");
    await 造项目("编造苇泽配套线", "编造禾屿公司", [], { owner: "other", pooled: true });
    const { d, 文 } = await 查("sales", 按名("项目名称", "编造苇泽"));
    expect(话(d)).toContain("项目属于别的客户，不是客户「编造苇泽」的");
    expect(文).not.toContain("编造禾屿");
  });

  it("同名客户按简称认：对上的就是他的不写；只有简称对得上、项目是别家的要写", async () => {
    await 造项目("编造苇泽配套线", "编造禾屿公司", [27300]);
    await prisma.customer.updateMany({ where: { name: "编造禾屿公司" }, data: { shortName: "编造苇泽" } });
    await 建客户("编造苇泽新材");
    for (const who of ["sales", "gm"]) expect(话((await 查(who, 按名("项目名称", "编造苇泽"))).d)).toBeUndefined();

    await 造项目("编造大泽配套线", "编造禾屿公司", [100]);
    const c = await 建客户("编造集团有限公司");
    await prisma.customer.update({ where: { id: c.id }, data: { shortName: "编造大泽" } });
    for (const who of ["sales", "gm"]) expect(话((await 查(who, 按名("项目名称", "编造大泽"))).d)).toContain("不是客户「编造大泽」的，不能算成客户「编造大泽」的回款。客户「编造大泽」名下没有您看得到的项目，查不到他的回款。");
  });

  const 直答 = async (问: string) => {
    invalidateSettingsCache(); 忘掉企业版范围();
    const u = 人.sales;
    return (await 以谁的身份(u.id, () => 回款直答({ 问, user: u, b: { ...DEFAULT_BUSINESS, projectMode: true } })))?.text;
  };

  it("程序直答单问走到同一情形：开头说清不是那位客户的；没有同名客户时照旧", async () => {
    await 造项目("编造苇泽配套线", "编造禾屿公司", [27300]);
    const 问们 = ["编造苇泽回了多少款", "客户「编造苇泽」回了多少款", "编造苇泽这个客户回了多少款", "编造苇泽有回款吗"];
    const 原样: (string | undefined)[] = [];
    for (const 问 of 问们) 原样.push(await 直答(问));
    for (const t of 原样) expect(t).toMatch(/^项目「编造苇泽配套线」（客户「编造禾屿公司」）/);
    await 建客户("编造苇泽");
    for (const [i, 问] of 问们.entries()) expect(await 直答(问)).toBe(`按项目名「编造苇泽」对上的，不是客户「编造苇泽」的：${原样[i]}`);
  });

  it("问的时候已写明客户：项目里那个词碰巧在别家客户名里，不冒出「不是客户」那句", async () => {
    await 造项目("设备某线", "编造禾屿公司", [500]);
    await 建客户("编造苇泽设备有限公司");
    for (const 问 of ["编造禾屿的设备项目回了多少款", "编造禾屿设备回了多少款", "编造禾屿的设备回了多少款"]) expect(await 直答(问), 问).toMatch(/^项目「设备某线」/);
  });

  it("程序直答：项目的客户名看不到时照旧不露名", async () => {
    await 建客户("编造苇泽");
    await 造项目("编造苇泽配套线", "编造禾屿公司", [], { owner: "other", pooled: true });
    const t = await 直答("编造苇泽回了多少款");
    expect(t).toMatch(/^按项目名「编造苇泽」对上的，不是客户「编造苇泽」的：/);
    expect(t).not.toContain("编造禾屿");
  });
});

describe("回款合计的项目个数和外币（T-1235）", () => {
  type 合 = { 对上的项目?: string; 已回款?: string; 口径: string };
  it("同一位客户：没计入的公海项目不数进「N 个项目」；只剩公海项目时说明没计入", async () => {
    await 造项目("青禾线", "编造甲公司", [300]);
    await 造项目("松石线", "编造甲公司", [200]);
    await 造项目("公海单", "编造甲公司", [700], { pooled: true });
    await 造项目("公海二单", "编造乙公司", [80], { pooled: true });
    const 甲 = (await 查("gm", 按名("客户名称", "编造甲"))).d.回款合计 as 合;
    expect(甲.对上的项目).toContain("这是 2 个项目的合计");
    expect(甲.对上的项目).not.toContain("公海单");
    expect(甲.已回款).toContain("500");
    const 乙 = (await 查("gm", 按名("客户名称", "编造乙"))).d.回款合计 as 合;
    expect(乙.对上的项目).toContain("「公海二单」是公海项目或起算日前建档的，没计入合计");
  });

  it("单个项目全是外币：写原币金额，不写 ¥0", async () => {
    const p = await 造项目("青禾线", "编造甲公司", [1200, 34]);
    await prisma.entProjectPayment.updateMany({ where: { projectId: p.id }, data: { currency: "USD" } });
    const { d, 文 } = await 查("gm", 按名("项目名称", "青禾"));
    expect((d.回款合计 as 合).已回款).toContain("1,234");
    expect((d.回款合计 as 合).已回款).toContain("原币");
    expect((d.回款合计 as 合).口径).not.toContain("没计入");
    expect(文).not.toContain("¥0");
  });
});

describe("查回款漏带客户名 / 项目名（T-1245）", () => {
  /** 同一轮（同一个 ctx）连查两次 */
  const 问查 = async (who: string, 问题: string, args: Record<string, unknown> = { 表: "项目回款" }) => {
    invalidateSettingsCache(); 忘掉企业版范围();
    const u = 人[who];
    const ctx = { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, 问题 } as never;
    const 一次 = () => 以谁的身份(u.id, async () => (await TOOLS.find((t) => t.name === "query_records")!.run(args, ctx)).data as Record<string, unknown>);
    return { 首: await 一次(), 再: await 一次() };
  };

  it("点了客户或项目名、没带条件：不给数，让它带条件再查；带上就给", async () => {
    await 造项目("青禾线", "编造甲公司", [1000]);
    for (const [问题, 字段, 名] of [["编造甲公司回了多少款", "客户名称", "编造甲公司"], ["青禾线回款几笔", "项目名称", "青禾线"]]) {
      const { 首 } = await 问查("gm", 问题);
      expect(首.没给数).toContain(`「${字段}」包含「${名}」`);
      expect(JSON.stringify(首)).not.toContain("1,000");
      expect(首.总数).toBeUndefined();
      const 带 = (await 问查("gm", 问题, 按名(字段, 名))).首;
      expect([带.没给数, JSON.stringify(带).includes("1,000")]).toEqual([undefined, true]);
    }
  });

  it("第二次还没带：放行", async () => {
    await 造项目("青禾线", "编造甲公司", [1000]);
    const { 首, 再 } = await 问查("gm", "编造甲公司回了多少款");
    expect(首.没给数).toBeDefined();
    expect([再.没给数, JSON.stringify(再).includes("1,000")]).toEqual([undefined, true]);
  });

  it("没提名字的总数：不退", async () => {
    await 造项目("青禾线", "编造甲公司", [1000]);
    expect((await 问查("gm", "这个月总共回款多少")).首.没给数).toBeUndefined();
  });

  it("撞上普通词、看不到的客户、公海打码的客户：不退，也不提这个名字", async () => {
    await 造项目("总共", "本月回款", [5]);
    await 造项目("青禾线", "编造甲公司", [1000]);
    await 造项目("公海单", "编造乙公司", [700], { pooled: true });
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "编造乙公司" } });
    await prisma.customerPool.create({ data: { customerId: c.id } as never });
    for (const [who, 问题] of [["gm", "本月回款总共多少"], ["other", "编造甲公司回了多少款"], ["other", "青禾线回款多少"], ["gm", "编造乙公司回了多少款"]]) {
      const { 首 } = await 问查(who, 问题);
      expect([问题, 首.没给数]).toEqual([问题, undefined]);
    }
  });

  it("说了两个客户只带了一个：照带了的查，不退", async () => {
    await 造项目("青禾线", "编造甲公司", [1000]);
    await 造项目("松石", "编造丙公司", [300]);
    const { 首 } = await 问查("gm", "编造甲公司和编造丙公司回了多少款", 按名("客户名称", "编造甲公司"));
    expect([首.没给数, JSON.stringify(首).includes("1,000")]).toEqual([undefined, true]);
  });

  it("教练看别人的客户，名字里的号码打码：退回的话不露全名", async () => {
    const u = await prisma.user.create({ data: { email: "coach", name: "测试coach", title: "员", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "coach" } });
    人.coach = { id: u.id, name: u.name };
    const 号 = "1".repeat(11);
    await 造项目("青禾线", `编造丁${号}`, [1000]);
    const { 首 } = await 问查("coach", `编造丁${号}回了多少款`);
    expect(首.没给数).toBeDefined();
    expect(JSON.stringify(首)).not.toContain(号);
  });
});

describe("别线公海客户的退款行不给（T-1184）", () => {
  it("客户在别线公海、项目不在：退款明细整段不带；本线照给", async () => {
    await 写能力开关("finance-mgmt", true);
    await 写能力开关("finance-board", true);
    清能力缓存(); await 载入能力开关();
    const p = await 造项目("青柏线", "编造戊公司", [1000]);
    const 款 = await prisma.entProjectPayment.findFirstOrThrow({ where: { projectId: p.id } });
    await prisma.entRefund.create({ data: { projectId: p.id, kind: "退多付", paymentId: 款.id, amount: 100, currency: "CNY", byUserId: 人.sales.id, status: "已确认", confirmedAt: 时(120) } });
    await prisma.customerPool.create({ data: { customerId: p.customerId } });
    expect((await 查("sales", 按名("项目名称", "青柏线"))).d.退款明细).toHaveLength(1);
    挡.别线客 = true;
    expect((await 查("gm", 按名("项目名称", "青柏线"))).d.退款明细).toBeUndefined(); // 本人负责的项目照算（T-1388），所以用别人看
  });
});
