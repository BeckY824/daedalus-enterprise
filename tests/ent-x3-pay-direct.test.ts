/**
 * 问回款由程序直接答：认得出的问法不问模型，数和数据页同一算法；宁可少接。样本全编造。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const 模型 = vi.hoisted(() => vi.fn(async () => { throw new Error("不该问模型"); }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", async (orig) => ({ ...(await orig<typeof import("@/lib/llm")>()), chat: 模型, chatRaw: 模型, chatStream: 模型, chatTools: 模型 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { runAgent } from "@/lib/agent/run";
import { 认回款问法, 回款直答 } from "@/packs/finance/lib/agent/payment-direct";

const 人: Record<string, { id: string; name: string }> = {};
const 时 = (d: number) => new Date(北京时刻("2000-01-01 08:00").getTime() + d * 86400000);
const b = { ...DEFAULT_BUSINESS, projectMode: true };

async function 造项目(name: string, 客: string, 款: number[], o: { owner?: string; pooled?: boolean } = {}) {
  const owner = 人[o.owner ?? "sales"].id;
  const c = (await prisma.customer.findFirst({ where: { name: 客 } })) ?? (await prisma.customer.create({ data: { name: 客, phone: "", salesOwnerId: owner } }));
  const p = await prisma.project.create({ data: { name, customerId: c.id, ownerId: owner, creatorId: owner, phase: "订单", node: "生产备货", amount: 90000, currency: "CNY", ...(o.pooled ? { pooledAt: 时(0) } : {}) } as never });
  for (const [i, amount] of 款.entries()) await prisma.entProjectPayment.create({ data: { projectId: p.id, amount, currency: "CNY", paidAt: 时(100 + i), userId: owner } as never });
}

const 问 = async (who: string, q: string) => {
  invalidateSettingsCache(); 忘掉企业版范围();
  const u = 人[who];
  const r = await 以谁的身份(u.id, () => 回款直答({ 问: q, user: u, b }));
  return r && { ...r, text: r.text.replace(/¥\s/g, "¥") }; // 金额符号后带不带空格随系统格式
};
const 答 = async (who: string, q: string) => (await 问(who, q))?.text ?? "（交给模型）";

beforeEach(async () => {
  模型.mockClear();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  for (const [k, bizRole, role] of [["sales", "sales", "SALES"], ["other", "sales", "SALES"], ["fin", "admin", "SALES"], ["mkt", "marketing_mgr", "SALES"], ["ro", "admin", "SALES"]] as const) {
    const u = await prisma.user.create({ data: { email: k, name: `测试${k}`, title: "员", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    人[k] = { id: u.id, name: u.name };
    if (k === "fin") 开票列表财务.add(u.id);
  }
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("问回款由程序直接答", () => {
  it("没有回款：只说没有回款记录，不出现 ¥0；走 runAgent 不问模型", async () => {
    await 造项目("鹿鸣车间", "编造甲公司", []);
    invalidateSettingsCache(); 忘掉企业版范围();
    let 流 = "";
    const u = 人.fin;
    const r = await 以谁的身份(u.id, () => runAgent({ question: "鹿鸣车间回了多少款", 原话: "鹿鸣车间回了多少款", user: u, b }, { onToken: (t) => { 流 += t; } }));
    expect([r.text, r.steps, 流]).toEqual(["项目「鹿鸣车间」（客户「编造甲公司」）目前没有回款记录。", 0, r.text]);
    expect(模型).not.toHaveBeenCalled();
  });

  it("我一共有几笔回款：只数本人负责的，同业务线公海、同事的不进笔数和合计", async () => {
    await 造项目("青禾线", "编造甲公司", [31700, 12400, 8800]);
    await 造项目("远桥线", "编造乙公司", [45600]);
    await 造项目("渔港冷链", "编造丙公司", [27300], { owner: "other", pooled: true });
    for (const q of ["我一共有几笔回款", "帮我查一下，我总共回了多少款？"]) {
      const t = await 答("sales", q);
      expect([q, t]).toEqual([q, "您负责的项目：已回款 ¥98,500，共 4 笔。"]);
    }
  });

  it("客户 + 项目里的词：两个项目分开列、逐个项目给数，不合计、不说还差多少", async () => {
    await 造项目("编造双岚东库改造项目", "编造双岚装备", [23000]);
    await 造项目("编造双岚西库改造项目", "编造双岚装备", [45000]);
    await 造项目("编造双岚新建产线", "编造双岚装备", [111]);
    for (const q of ["编造双岚装备的「改造」项目回了多少款", "编造双岚装备改造回了多少款"]) {
      const t = await 答("sales", q);
      expect(t).toContain("分开列，不合计");
      expect(t).toContain("编造双岚东库改造项目」（客户「编造双岚装备」）：已回款 ¥23,000，共 1 笔");
      expect(t).toContain("已回款 ¥45,000，共 1 笔");
      for (const 不该 of ["68,000", "111", "90,000", "还差", "应收", "¥0"]) expect(t).not.toContain(不该);
    }
  });

  it("按客户名：同一客户几个项目合计并写几个；两三笔或问明细逐笔列；客户名带链接", async () => {
    await 造项目("春单", "编造云峰", [31700, 12400]);
    await 造项目("秋单", "编造云峰", [8800]);
    const r = (await 问("sales", "编造云峰的回款明细"))!;
    expect(r.text).toContain("客户「编造云峰」的 2 个项目「春单」「秋单」合计已回款 ¥52,900，共 3 笔。");
    expect(r.text.match(/^- \d{4}-\d\d-\d\d ¥[\d,]+（项目「.单」）$/gm)).toHaveLength(3);
    expect(r.text).not.toContain("外币");
    expect(r.customers.map((c) => c.name)).toEqual(["编造云峰"]);
    expect(await 答("sales", "编造云峰一共有几笔回款")).toContain("共 3 笔");
  });

  it("四种人：销售本人给数；市场管理看公海项目只说看不到；财务给数；只读账号照样查", async () => {
    await 造项目("渔港冷链", "编造丙公司", [27300], { owner: "other", pooled: true });
    await 造项目("青禾线", "编造甲公司", [1050]);
    expect(await 答("sales", "青禾线回了多少款")).toBe("项目「青禾线」（客户「编造甲公司」）已回款 ¥1,050，共 1 笔。");
    const 市 = await 答("mkt", "渔港冷链这个项目有回款吗");
    expect(市).toContain("看不到");
    expect(市).not.toMatch(/27,300|¥|没有回款/);
    expect(await 答("fin", "帮我查一下项目「青禾线」的回款明细")).toContain("¥1,050");
    expect(await 答("ro", "青禾线回了多少款")).toContain("¥1,050");
    const 公 = await 答("fin", "渔港冷链回了多少款");
    expect(公).toContain("另有 1 笔在公海项目或统计起算日前的项目上，不计入");
    expect(公).not.toMatch(/27,300|¥/);
  });

  it("名字对不上：程序不说没找到，交给模型；带引号也一样", async () => {
    await 造项目("青禾线", "编造甲公司", [1050]);
    await 造项目("春单", "编造双岚装备", [1000, 2000]);
    await prisma.customer.create({ data: { name: "编造寅卯机电", phone: "", salesOwnerId: 人.sales.id } });
    for (const q of ["虚构乙方回了多少款", "「虚构乙方」回了多少款", "「编造双岚装备」这个月回了多少款", "「编造双岚装备」今年回了多少款", "「编造双岚装备」尾款收了多少钱", "「编造双岚装备」和「编造甲公司」回了多少款", "「编造寅卯机电」回了多少款"]) expect([q, await 问("sales", q)]).toEqual([q, null]);
    expect((await 问("sales", "「编造双岚装备」回了多少款"))?.text).toContain("3,000");
    expect((await 问("sales", "项目「青禾线」有几笔回款"))?.text).toContain("1 笔");
  });

  it("项目的到账全是外币、没折算：写原币金额", async () => {
    await 造项目("海桥线", "编造甲公司", [1200]);
    await prisma.entProjectPayment.updateMany({ data: { currency: "USD" } });
    for (const t of [await 答("sales", "海桥线回了多少款"), await 答("sales", "我一共有几笔回款")]) {
      expect(t).toContain("有到账 1 笔");
      expect(t).toMatch(/\$\s?1,200/);
      expect(t).not.toContain("没有计入合计的回款");
    }
  });

  it("「N 个项目」只数计入合计的，公海项目另起一句", async () => {
    await 造项目("春单", "编造云峰", [100]);
    await 造项目("秋单", "编造云峰", [200]);
    await 造项目("冬单", "编造云峰", [400], { pooled: true });
    const t = await 答("sales", "编造云峰回了多少款");
    expect(t).toContain("的 2 个项目「春单」「秋单」合计已回款 ¥300，共 2 笔");
    expect(t).toContain("项目「冬单」在公海或建档在统计起算日前，不计入合计");
  });

  it("项目名和客户名相同时按客户算；问客户简称也认得", async () => {
    await 造项目("编造松原重工", "编造松原重工", [100]);
    await 造项目("二期扩建", "编造松原重工", [200]);
    await prisma.customer.updateMany({ data: { shortName: "松原重工" } });
    for (const q of ["编造松原重工回了多少款", "松原重工回了多少款"]) {
      const t = await 答("sales", q);
      expect([q, t]).toEqual([q, expect.stringContaining("合计已回款 ¥300，共 2 笔")]);
    }
  });

  it("接错的反例：一律交给模型", async () => {
    await 造项目("春单", "编造云峰一部件厂", [100]);
    await 造项目("秋单", "编造云峰二部件厂", [200]);
    const 反 = [
      "青禾线这个月回了多少款", "青禾线上周有回款吗", "青禾线和春单哪个回款多", "青禾线比春单多回了多少款", "青禾线为什么没有回款",
      "那个项目呢", "那个项目回了多少款", "它回了多少款", "青禾线回了多少款，合同金额多少", "青禾线回了多少款？还差多少",
      "青禾线还差多少回款", "帮我记一笔青禾线回款 5000", "我这个月回了多少款", "催一下青禾线回款情况", "回款明细", "一共回了多少款",
      "测试other回了多少款", "我们组回了多少款", "编造云峰回了多少款",
    ];
    for (const q of 反) expect([q, await 问("sales", q)]).toEqual([q, null]);
    expect(await 问("sales", "张三名下回了多少款")).toBeNull();
  });
  it("名字后面还带着别的字、客户在但没项目、问的是人或币种：交给模型，不说没找到", async () => {
    await 造项目("改造一期", "编造双岚装备", [1000, 2000]);
    await prisma.customer.create({ data: { name: "编造寅卯机电", phone: "", salesOwnerId: 人.sales.id } });
    const 反 = ["那边", "实际", "到底", "大概", "都", "这单"].map((x) => `编造双岚装备${x}回了多少款`)
      .concat(["编造双岚装备尾款收了多少钱", "编造双岚装备第二笔回款多少", "说说编造双岚装备的回款情况", "列一下编造双岚装备的回款明细", "编造寅卯机电回了多少款", "现金回了多少款", "本人回了多少款"]);
    for (const q of 反) expect([q, await 问("sales", q)]).toEqual([q, null]);
  });
  it("问一类客户、一类项目：交给模型；写全名字或「客户 + 项目里的词」的照接", async () => {
    await 造项目("重点实验室", "编造南坡云帆", [700]);
    await 造项目("改造一期", "编造双岚装备", [1000, 2000]);
    for (const q of ["重点的客户回了多少款", "重点的项目回了多少款", "重点客户的回款情况", "南坡的客户回了多少款", "南坡客户有几笔回款"]) expect([q, await 问("sales", q)]).toEqual([q, null]);
    for (const q of ["编造双岚装备改造一期项目回了多少款", "编造双岚装备的改造项目回了多少款", "编造双岚装备这个客户回了多少款", "编造双岚装备客户回了多少款", "改造一期项目回了多少款", "编造双岚装备回了多少款"]) expect([q, (await 问("sales", q))?.text.includes("3,000")]).toEqual([q, true]);
  });
  it("名字带「公司」「不」「合同」这些字：原样等于一位客户或一个项目就接，对不上照旧交给模型", async () => {
    await 造项目("合同改造线", "不凡编造设备有限公司", [300, 200]);
    await 造项目("另一条线", "编造乙方公司", []);
    expect((await 问("sales", "不凡编造设备有限公司回了多少款"))!.text).toContain("500");
    expect((await 问("sales", "帮我查一下「合同改造线」有几笔回款"))!.text).toContain("2 笔");
    const 无 = (await 问("sales", "编造乙方公司有回款吗"))!.text;
    expect(无).toContain("没有回款记录"); expect(无).not.toMatch(/[¥￥]\s*0/);
    for (const q of ["不凡公司回了多少款", "不凡编造设备有限公司上个月回了多少款", "不凡编造设备有限公司和编造乙方公司回了多少款"]) expect([q, await 问("sales", q)]).toEqual([q, null]);
  });
});

describe("两位客户比回款由程序直接答", () => {
  const 甲 = "编造澜汀科技", 乙 = "编造砚河贸易";
  const 造两位 = async () => { await 造项目("春单", 甲, [31700, 12400]); await 造项目("秋单", 甲, [8800]); await 造项目("西线", 乙, [48900]); };

  it("三种问法：两位全称、各自合计和笔数、哪位多、差多少；走 runAgent 不问模型；只读账号一样", async () => {
    await 造两位();
    const 应 = `- 客户「${甲}」的 2 个项目「春单」「秋单」合计：已回款 ¥52,900，共 3 笔\n- 项目「西线」（客户「${乙}」）：已回款 ¥48,900，共 1 笔\n\n按您看得到的项目算，客户「${甲}」回款多，比客户「${乙}」多 ¥4,000。`;
    for (const q of [`${甲}和${乙}哪个回款多`, `${甲}跟${乙}谁回款少？`, `帮我比一下${甲}和${乙}的回款`]) {
      // 只读账号全都看得到：不写口径前缀（T-1416）
      for (const [who, 文] of [["sales", 应], ["ro", 应.replace("按您看得到的项目算，", "")]]) expect([q, who, await 答(who, q)]).toEqual([q, who, 文]);
    }
    invalidateSettingsCache(); 忘掉企业版范围();
    const u = 人.sales, q = `${甲}和${乙}哪个回款多`;
    const r = await 以谁的身份(u.id, () => runAgent({ question: q, 原话: q, user: u, b }, { onToken: () => {} }));
    expect([r.steps, r.customers.map((c) => c.name)]).toEqual([0, [甲, 乙]]);
    expect(模型).not.toHaveBeenCalled();
  });

  it("相等写一样多；没回款的一方写没有回款记录，不写 0、不说少多少", async () => {
    await 造项目("春单", 甲, [500]);
    await 造项目("西线", 乙, [200, 300]);
    await 造项目("北线", "编造丙公司", []);
    expect(await 答("sales", `${甲}和${乙}哪家回款多`)).toContain("两位回款一样多");
    const t = await 答("sales", `${甲}和编造丙公司哪个回款多`);
    expect(t).toContain("项目「北线」（客户「编造丙公司」）：没有回款记录");
    expect(t).not.toContain("只有");
    expect(t).toMatch(/按您看得到的项目算。$/);
    expect(t).not.toMatch(/¥0(?![\d,])|少|比客户|差/);
  });

  it("有没折算的外币：逐币种列，不比大小", async () => {
    await 造两位();
    await prisma.entProjectPayment.updateMany({ where: { amount: 48900 }, data: { currency: "USD" } });
    const t = await 答("sales", `${甲}和${乙}哪个回款多`);
    expect(t).toContain("52,900");
    expect(t).toMatch(/\$\s?48,900/);
    expect(t).toContain("不比大小");
    expect(t).not.toContain("回款多，");
  });

  it("只按客户名：别家项目名里带乙的钱不算给乙；只对上项目名、对到两位、对不上、隔级看不到一律交模型", async () => {
    await 造两位();
    await 造项目(`${乙}配套线`, "编造禾川包装", [27300]);
    await 造项目("南仓扩建", "编造鹭洲装备", [100]);
    await 造项目("远单", "编造鸢山机电", [66600], { owner: "other" });
    const t = await 答("sales", `${甲}和${乙}哪个回款多`);
    expect(t).toContain(`项目「西线」（客户「${乙}」）：已回款 ¥48,900，共 1 笔`);
    expect(t).not.toContain("27,300");
    for (const 另 of ["南仓扩建", "编造", "虚构乙方", "编造鸢山机电", 甲]) {
      const q = `${甲}和${另}哪个回款多`;
      expect([q, await 问("sales", q)]).toEqual([q, null]);
    }
  });

  it("三个名字、带时间段或别的条件、问的不是回款：交模型", async () => {
    await 造两位();
    await 造项目("北线", "编造丙公司", [100]);
    for (const q of [`${甲}和${乙}和编造丙公司哪个回款多`, `${甲}、${乙}和编造丙公司谁回款多`, `${甲}和${乙}上个月哪个回款多`,
      `上个月${甲}和${乙}哪个回款多`, `${甲}和${乙}测试sales负责的哪个回款多`, `比一下${甲}和${乙}今年的回款`, `${甲}和${乙}哪个签单多`, `${甲}和${乙}谁欠款多`]) {
      expect([q, await 问("sales", q)]).toEqual([q, null]);
    }
  });

  it("名字里带「和」「与」「跟」：整名认、不切错；切法不唯一交模型", async () => {
    await 造项目("一线", "编造永和装备", [700]);
    await 造项目("二线", "编造泰与机电", [200]);
    const t = await 答("sales", "编造永和装备和编造泰与机电哪个回款多");
    expect(t).toContain("客户「编造永和装备」回款多，比客户「编造泰与机电」多 ¥500");
    for (const [i, 名] of ["甲方", "乙方和丙方", "甲方和乙方", "丙方"].entries()) await 造项目(`切${i}`, 名, [100 + i]);
    expect(await 问("sales", "甲方和乙方和丙方哪个回款多")).toBeNull();
    // 切法里有一种名字分不清时，不能靠「含这几个字」凑出另一种切法
    for (const [i, 名] of ["甲厂", "乙厂和丙厂", "甲厂和乙厂"].entries()) await 造项目(`厂${i}`, 名, [100 + i]);
    expect(await 问("sales", "甲厂和乙厂和丙厂哪个回款多")).toBeNull();
  });

  it("一方有本人看不到的项目：写明算的是哪几个项目、固定带范围句，末尾只说还有同事的项目没算", async () => {
    await 造项目("甲一", "编造青棠机械", []);
    await 造项目("甲二", "编造青棠机械", [90000], { owner: "other" });
    await 造项目("西线", 乙, [500]);
    const q = `编造青棠机械和${乙}哪个回款多`;
    const t = await 答("sales", q);
    expect(t).toBe(`- 项目「甲一」（客户「编造青棠机械」）：没有回款记录\n- 项目「西线」（客户「${乙}」）：已回款 ¥500，共 1 笔\n\n按您看得到的项目算。还有同事的项目没算在内。`);
    expect(t).not.toMatch(/甲二|90,000|测试other/);
    const 全 = await 答("fin", q);
    expect(全).toContain("\n\n客户「编造青棠机械」回款多");
    expect(全).not.toContain("按您看得到的项目算");
    expect(全).not.toContain("同事的项目");
  });

  it("客户归同事、本人下面有项目（T-1416）：照直答，只写按您看得到的项目算，不提同事；总管理不写", async () => {
    await 造项目("同甲", "编造丁甲公司", [3000], { owner: "other" });
    await 造项目("同乙", "编造丁乙公司", [1000], { owner: "other" });
    await prisma.project.updateMany({ where: { name: { in: ["同甲", "同乙"] } }, data: { ownerId: 人.sales.id, creatorId: 人.sales.id } });
    await 造项目("藏甲", "编造丁甲公司", [7777], { owner: "other" });
    await 造项目("我丙", "编造丁丙公司", [500]);
    for (const q of ["编造丁甲公司和编造丁乙公司哪个回款多", "编造丁甲公司和编造丁丙公司哪个回款多"]) {
      const t = await 答("sales", q);
      expect(t).toContain("只按您看得到的项目算。");
      for (const 词 of ["同事", "藏甲", "7,777"]) expect(t).not.toContain(词);
    }
    const gm = await prisma.user.create({ data: { email: "gm", name: "测试gm", title: "员", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: gm.id, bizRole: "director" } });
    人.gm = { id: gm.id, name: gm.name };
    const 总 = await 答("gm", "编造丁甲公司和编造丁乙公司哪个回款多");
    expect(总).toContain("回款多");
    expect(总).not.toContain("按您看得到的项目算");
  });

  it("任一方有没计入合计的回款：两边的数和口径照给，不说谁多、不算差额", async () => {
    await 造项目("春单", 甲, [100]);
    await 造项目("西线", 乙, [50]);
    await 造项目("远线", 乙, [70000], { pooled: true });
    const t = await 答("sales", `${甲}和${乙}哪个回款多`);
    for (const 有 of ["¥100", "¥50", "不计入", "按您看得到的项目算，有回款没计入合计，不比大小。"]) expect(t).toContain(有);
    expect(t).not.toMatch(/回款多|多 ¥|少/);
  });

  it("句尾带语气词、句首带请问也直答；顺带问别的照旧交模型", async () => {
    await 造两位();
    const 应 = await 答("sales", `${甲}和${乙}哪个回款多`);
    expect(应).not.toContain("同事的项目");
    for (const q of [`请问${乙}和${甲}哪个回款多呀`, `${甲}和${乙}哪个回款多吗？`, `${甲}和${乙}哪个回款多吧`, `${甲}和${乙}哪个回款多嘛`,
      `${甲}和${乙}哪个回款多啦`, `${甲}和${乙}哪个回款多呢呀？`, `比一下${甲}和${乙}的回款呗`.replace("呗", "呀")]) expect([q, await 答("sales", q)]).toEqual([q, expect.stringContaining("回款多，比客户")]);
    for (const q of [`${乙}回了多少款呀`, `请问${乙}有几笔回款啊？`, `我一共回了多少款呀`]) expect([q, await 问("sales", q)]).toEqual([q, expect.anything()]);
    for (const q of [`${乙}回了多少款呀`, `我一共回了多少款呀`]) expect([q, await 答("sales", q)]).toEqual([q, expect.stringContaining("¥")]);
    expect(await 问("sales", `${甲}和${乙}哪个回款多，顺便看下最近沟通`)).toBeNull();
  });

  it("只含客户名里几个字的不直答；完整名、简称、去掉公司后缀的名字认", async () => {
    await 造项目("一线", "编造外贸设备有限公司", [300]);
    await 造项目("二线", "编造渠道装备公司", [100]);
    for (const q of ["外贸和渠道哪个回款多", "编造外贸和编造渠道哪个回款多"]) expect([q, await 问("sales", q)]).toEqual([q, null]);
    expect(await 答("sales", "编造外贸设备和编造渠道装备哪个回款多")).toContain("多 ¥200");
  });

  it("「比」字开头的客户单问回款：照直答，不当成比较", async () => {
    await 造项目("一线", "比特编造装备公司", [300]);
    for (const q of ["比特编造装备公司的回款", "比特编造装备公司的回款情况"]) expect([q, await 答("sales", q)]).toEqual([q, expect.stringContaining("¥300")]);
  });
});
