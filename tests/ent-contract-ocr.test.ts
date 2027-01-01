/** 合同识别（本机识别 + 接口）。合同文字全是自编的；识别和 PDF 解析用替身，不打开任何真实合同 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  视图: false,
  认: null as null | (() => Promise<unknown>),
  行: [] as string[],
  认次数: 0,
  pdf: null as null | { 页数: number; 块: { text: string; x: number; y: number; h: number }[]; 图: Uint8Array | null; 错?: string; 忙几次?: number },
  要图: [] as number[],
  开参: [] as unknown[],
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => mocks.视图 }));
vi.mock("@/lib/card-scan/server/pool", async (原) => ({
  ...(await 原<object>()),
  取识别池: () => ({ 认: async () => { mocks.认次数++; return mocks.认 ? mocks.认() : mocks.行.map((text, i) => ({ text, poly: [[10, i * 30], [600, i * 30], [600, i * 30 + 14], [10, i * 30 + 14]] })); } }),
}));
vi.mock("@/lib/file-ocr/pdf", async (原) => {
  const 真 = await 原<typeof import("@/lib/file-ocr/pdf")>();
  // mocks.pdf 为空时走真解析线程
  return { ...真, 开PDF: async (...参: Parameters<typeof 真.开PDF>) => {
    mocks.开参.push(参[3]);
    const p = mocks.pdf;
    if (!p) return 真.开PDF(...参);
    if (p.忙几次) { p.忙几次--; throw new 真.发票文件错("忙", "忙"); }
    if (p.错) throw new 真.发票文件错(p.错, p.错 as never);
    return { 页数: p.页数, 关: () => {}, 取字: async () => p.块, 取图: async (页 = 1) => { mocks.要图.push(页); return p.图; } };
  } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 认合同, 确认过的金额 } from "@/lib/contract-ocr/fields";
import { 合同最大字节, 处理合同识别, type 合同依赖 } from "@/lib/contract-ocr/handle";
import { 最大字节 as 发票最大字节 } from "@/packs/finance/lib/invoice-ocr/handle";
import { 备好解析线程, 拼对象们 } from "./helpers/invoice-pdf-worker";
import { POST } from "@/app/api/contract/ocr/route";
import { 设粘贴开关 } from "@/app/(app)/settings/paste-switch-actions";

const 认 = (...页们: string[]) => 认合同(页们.map((t, i) => ({ 页: i + 1, 行们: t.split("\n") })));
const 总 = (...页们: string[]) => { const r = 认(...页们); return [r.总金额.值, r.总金额.把握, r.币种.值] as const; };
const 数们 = (文: string) => 认(文).总金额.候选.map((c) => c.值);
const 段 = (...页们: string[]) => 认(...页们).阶段.map((s) => [s.名称, s.比例, s.金额?.值 ?? null, s.起算, s.天数, s.把握]);

describe("认合同：总金额和币种", () => {
  it.each([
    ["合同总价：人民币100,000.00元", 100000, "要核对", "CNY"],
    ["本合同总金额为 USD 52,300.50。", 52300.5, "要核对", "USD"],
    ["合同总价(含税)：人民币壹拾万元整(¥100,000.00)", 100000, "要核对", "CNY"],
    ["合同金额：人民币贰拾万元整（小写：200,000.00元）", 200000, "要核对", "CNY"],
    ["合同总价：12.5万元人民币", 125000, "要核对", "CNY"],
    ["Total Contract Price: US$ 8,800.00", 8800, "要核对", "USD"],
    ["The total amount is EUR 12,000.", 12000, "要核对", "EUR"],
    ["合同总价：港币 30,000 元", 30000, "要核对", "HKD"],
  ])("%s", (文, 值, 把握, 币) => { expect(总(文)).toEqual([值, 把握, 币]); });

  it("币种没写就是没认出，不默认人民币", () => {
    expect(总("合同总价：50,000元")).toEqual([50000, "要核对", null]);
    expect(总("合同总价：¥50,000")).toEqual([50000, "要核对", null]);
    expect(认("合同总价：50,000元").币种.把握).toBe("没认出");
  });
  it("币种另写在别处：用那一句", () => {
    expect(总("合同总价：50,000元\n本合同以人民币结算。")).toEqual([50000, "要核对", "CNY"]);
  });
  it("大小写对不上：两个都列出来，不预填", () => {
    for (const 文 of ["合同总价：人民币壹拾万元整(¥120,000.00)", "合同总价：¥120,000.00（大写：人民币壹拾万元整）"]) {
      const x = 认(文).总金额;
      expect([x.值, x.把握]).toEqual([null, "要核对"]);
      expect(x.候选.map((c) => c.值).sort()).toEqual([100000, 120000]);
      expect(x.说明).toContain("大写");
    }
  });
  it("几个像总价的数：连币种、原文行、页码都列出来，不预填", () => {
    const x = 认("合同总价：CNY 100,000", "附件：总金额 CNY 90,000").总金额;
    expect([x.值, x.把握, x.原文, x.页]).toEqual([null, "要核对", null, null]);
    expect(x.候选).toEqual([
      { 值: 100000, 币: "CNY", 原文: "合同总价：CNY 100,000".normalize("NFKC"), 页: 1 },
      { 值: 90000, 币: "CNY", 原文: "附件：总金额 CNY 90,000".normalize("NFKC"), 页: 2 },
    ].map((c) => ({ ...c, 原文: expect.stringContaining(String(c.值 / 1000)) })));
  });
  it("跨页：标签在上一页、数在下一页", () => {
    const r = 认("第五条 价款\n合同总价为", "人民币 66,000.00 元。");
    expect([r.总金额.值, r.总金额.页]).toEqual([66000, 1]);
    expect(r.总金额.原文).toContain("66,000.00");
  });
  it.each([
    "违约金为合同总价的5%，最高不超过人民币10,000元。",
    "违约金的总金额为人民币5,000元。",
    "预付款金额：人民币30,000元",
    "单价：人民币1,200元/台，数量10台",
    "合计：10台",
    "逾期付款按合同总价每日0.05%计算。",
    "Unit price: USD 120. Penalty amount: USD 500.",
    "甲方联系电话 13800000001，地址某路 100 号。",
  ])("不许当总金额：%s", (文) => { expect(认(文).总金额).toMatchObject({ 值: null, 把握: "没认出" }); });

  it("合同号", () => {
    expect(认("合同编号：HT-2000-0042").合同号).toMatchObject({ 值: "HT-2000-0042", 把握: "高", 页: 1 });
    expect(认("Contract No.: SC/77-A1.").合同号.值).toBe("SC/77-A1");
    expect(认("合同编号：甲乙双方").合同号.值).toBe(null);
  });
});

describe("认合同：单位和数的写法", () => {
  const 额 = (文: string) => { const x = 认(文).总金额; return [x.值, x.把握] as const; };
  it.each([
    ["合同总价（万元）：120.5", 1_205_000, "要核对"],
    ["合同总金额（人民币万元）：350", 3_500_000, "要核对"],
    ["合同总价(单位:万元)：50", 500_000, "要核对"],
    ["合同总价(万元)：120.5万元", 1_205_000, "要核对"],
    ["合同总价(万元)：120.5（大写：壹佰贰拾万伍仟元整）", 1_205_000, "要核对"],
    ["合同总价(千元)：120", 120_000, "要核对"],
    ["合同总价：120千元", 120_000, "要核对"],
    ["合同总价：120万", 1_200_000, "要核对"],
    ["合同总价：人民币 120, 000 元", 120_000, "要核对"],
    ["合同总价：人民币 1, 200 ,000 元", 1_200_000, "要核对"],
    ["金额单位：万元\n合同总价：120.5", 1_205_000, "要核对"],
    ["单位：千元\n合同总价：人民币120", 120_000, "要核对"],
    ["合同总价(万元)：1,205,000元", 1_205_000, "要核对"],
    ["合同总价(万元/套)：12", 120_000, "要核对"],
  ] as const)("%s", (文, 值, 把握) => { expect(额(文)).toEqual([值, 把握]); });

  it("括号里的币种认得出；单位拿不准时写明", () => {
    expect(认("合同总金额（人民币万元）：350").币种.值).toBe("CNY");
    expect(认("金额单位：万元\n合同总价：120.5").总金额.说明).toContain("单位");
  });
  it("小数点后正好三位又没写单位：分不清是不是千分位，不认", () => {
    expect(额("合同总价：人民币 120.000 元")).toEqual([null, "没认出"]);
    expect(额("合同总价：人民币 120, 00 元")).toEqual([null, "没认出"]);
    expect(额("合同总价(万元)：1.205")).toEqual([12_050, "要核对"]);
  });
  it("表头单位也管付款阶段的金额", () => {
    expect(段("单位：万元\n定金 CNY 30，合同签订后支付").map((x) => [x[2], x[5]])).toEqual([[300_000, "高"]]);
  });
  it("排版特殊的合同不卡住进程：一列空的币种符号、超长数字和空白", () => {
    const 耗时 = (文: string) => { const 起 = performance.now(); 认(文); return performance.now() - 起; };
    const 列 = (n: number, 号: string) => ["合同总价", ...Array<string>(n).fill(号), "备注"].join("\n");
    // 先量 24 行：旧写法到这里就超了，不会接着跑 40 行卡死
    expect(耗时(列(24, "$"))).toBeLessThan(1000);
    for (const 号 of ["$", "¥", "USD", "人民币:"]) expect(耗时(列(40, 号)), 号).toBeLessThan(1000);
    expect(耗时(`合同总价 ${"7".repeat(100_000)}`)).toBeLessThan(1000);
    expect(耗时(`结算币种${" ".repeat(100_000)}x 合同编号${" ".repeat(100_000)}- 3${" ".repeat(100_000)}x`)).toBeLessThan(1000);
  });
});

describe("认合同：金额一律要人核对", () => {
  const 额 = (文: string) => { const x = 认(文).总金额; return [x.值, x.把握] as const; };
  // 审查第三轮里旧版本认错还标高的写法。第二列是人读原文得到的数（null = 这句没有总价）
  it.each([
    ["合同总价：人民币12,000元（大写金额：壹拾贰万元整）", 120000],
    ["合同总价：人民币12,000元（大写人民币：壹拾贰万元整）", 120000],
    ["合同总价：¥12,000.00元（大写：人民币：壹拾贰万元整）", 120000],
    ["合同总价：¥12,000.00元，大写为壹拾贰万元整", 120000],
    ["合同总价：¥12,000.00元（壹拾贰万元整）", 120000],
    ["合同总价：¥12,000.00元，人民币壹拾贰万元整", 120000],
    ["合同总价：¥12,000.00元（含13%增值税），大写：壹拾贰万元整", 120000],
    ["合同总价：¥120、000元", 120000],
    ["合同总价：¥120厂元", 1200000],
    ["合同总价：人民币120厂元", 1200000],
    ["合同总价：¥1?0,000元", 120000],
    ["合同总价：¥1□0,000元", 120000],
    ["合同总价：¥12■,000元", 120000],
    ["合同总价：¥120|000元", 120000],
    ["合同总价：¥120;000元", 120000],
    ["合同总价：¥120:000元", 120000],
    ["合同总价：¥120\"000元", 120000],
    ["合同总价：¥1,205. 50元", 1205.5],
    ["合同总价：人民币1,205,\n500元", 1205500],
    ["合同总价：¥1、200、000.00", 1200000],
    ["合同总价：¥120..000元", 120000],
    ["不含税总价：¥100,000元\n增值税：¥13,000元\n含税金额：¥113,000元", 113000],
    ["合同总价（不含税）：¥100,000.00元，税率13%，含税价：¥113,000.00元", 113000],
    ["不含税总价：¥100,000元，税额：¥13,000元，价税总计：¥113,000元", 113000],
    ["合同总价：人民币100,000元（不含税），含税为113,000元", 113000],
    ["不含税合计：¥100,000元\n税额合计：¥13,000元\n总计：¥113,000元", 113000],
    ["合计：¥100,000元\n增值税：¥13,000元\n总计：¥113,000元", 113000],
    ["合同总价：¥100,000元，优惠后总价：¥95,000元", 95000],
    ["总价：¥100,000元\n优惠后总价：¥95,000元", 95000],
    ["合计：¥100,000元\n优惠：¥5,000元\n优惠后合计：¥95,000元", 95000],
    ["合计：¥100,000元\n折扣后合同总价：¥95,000元", 95000],
    ["合计：¥100,000元\n优惠后金额：¥95,000元", 95000],
    ["合计：¥100,000元\n最终成交价：¥95,000元", 95000],
    ["设备合计：¥100,000元\n安装费：¥20,000元\n总计：¥120,000元", 120000],
    ["合同价：人民币120,000元\n附件一\n合计：¥50,000元", 120000],
    ["合同总造价：人民币120,000元\n其中材料合计：¥50,000元", 120000],
    ["本合同价格为人民币120,000元，其中设备总价¥100,000元", 120000],
    ["Sub-total: USD 5,000.00\nFreight: USD 500.00\nTotal CIF Shanghai: USD 5,500.00", 5500],
    ["Sub Total: USD 5,000.00\nFreight: USD 500.00\nAmount Due: USD 5,500.00", 5500],
    ["单价\n总价\n¥5,000元\n¥10,000元", 10000],
    ["总价：5,000元每台，共10台", 50000],
    ["合同总价：¥5,000元（每台），数量10台", 50000],
    ["每台总价：¥5,000元，数量10台", 50000],
    ["每月合计：¥5,000元，租期12个月", 60000],
    ["合同签订后支付合同总金额¥30,000元（30%）作为定金", null],
    ["首期应付的总额：¥30,000元", null],
    ["本期应付金额合计：¥30,000元", null],
  ] as const)("候选里有真值，或明确没认出：%s", (文, 真值) => {
    const x = 认(文).总金额;
    expect(x.把握).not.toBe("高");
    if (x.候选.length) expect(x.候选.map((c) => c.值)).toContain(真值);
    else expect([x.值, x.把握]).toEqual([null, "没认出"]);
  });
  // 这几句候选里还没有真值（大写里的「万」认错、英文单位写法），只保证不替人认定
  it.each<[string, number]>([
    ["合同总价：¥12,000.00元（大写：壹拾贰厂元整）", 120000],
    ["Unit: thousand USD\nTotal amount: USD 350", 350000],
    ["Amount ($K)\nTotal amount: $350", 350000],
    ["Unit: K USD\nTotal amount: USD 350", 350000],
    ["Amount (USD m)\nTotal amount: USD 350", 350000000],
  ])("认不准的仍是要核对：%s", (文) => { expect(认(文).总金额.把握).toBe("要核对"); });

  it.each([
    ["合同总价：¥120、000元", 120_000],
    ["合同总价：¥1、200、000.00", 1_200_000],
    ["合同总价：¥1,205. 50元", 1205.5],
    ["合同总价：人民币1,205,\n500元", 1_205_500],
  ] as const)("数被标点和换行隔开也读全：%s", (文, 值) => { expect(数们(文)).toEqual([值]); });

  it.each([
    ["单价\n总价\n¥5,000元\n¥10,000元", [5000, 10000]],
    ["数量 单价 总价\n2 ¥5,000元 ¥10,000元", [5000, 10000]],
    ["不含税总价为人民币100,000元，含税总价为人民币113,000元。", [113000, 100000]],
  ] as const)("表格两列、含税不含税都列出来：%s", (文, 值) => {
    expect(数们(文).sort()).toEqual([...值].sort());
    expect(额(文)).toEqual([null, "要核对"]);
  });

  it("阶段金额也一样：要核对，带原文和页码；大小写对不上两个都列", () => {
    const [一] = 认("定金：人民币30,000元，合同签订后支付").阶段;
    expect(一.金额).toMatchObject({ 值: 30000, 把握: "要核对", 页: 1 });
    expect(一.金额?.原文).toContain("30,000");
    const [二] = 认("定金：人民币30,000元（大写：叁拾万元整），合同签订后支付").阶段;
    expect([二.金额?.值, 二.金额?.候选.map((c) => c.值)]).toEqual([null, [30000, 300000]]);
    expect(认("合同签订后支付定金¥120、000元").阶段[0].金额?.值).toBe(120_000);
    expect(认("发货前支付尾款¥70厂元").阶段).toEqual([]);
  });

  it("服务端认得出没确认的金额", () => {
    expect(确认过的金额({ 值: 500, 已确认: true })).toBe(500);
    for (const x of [500, { 值: 500 }, { 值: 500, 已确认: "true" }, { 值: 0, 已确认: true }, 认("合同总价：500元").总金额, null]) expect(确认过的金额(x), JSON.stringify(x)).toBeNull();
  });

  it("一万个连续空币种符号 200 毫秒内", () => {
    for (const 文 of [["合同总价", ...Array<string>(10_000).fill("$"), "备注"].join("\n"), `合同总价 ${"$ ".repeat(10_000)}备注`, `合同总价 ${"人民币:".repeat(10_000)}备注`]) {
      const 起 = performance.now(); 认(文);
      expect(performance.now() - 起).toBeLessThan(200);
    }
  });
});

describe("认合同：付款阶段", () => {
  it("只写金额的段、天数写法两可：日种留空给员工选；写清的照带；按比例的段不变", () => {
    const 种 = (s: string) => { const x = 认(s).阶段[0]; return [x.比例, x.天数, x.日种]; };
    expect(种("合同签订后5日内（按工作日计算）支付定金300元")).toEqual([null, 5, null]);
    expect(种("合同签订后5个工作日内支付定金300元")).toEqual([null, 5, "工作日"]);
    expect(种("合同签订后5日内（按工作日计算）支付定金30%")).toEqual([30, 5, "自然日"]);
  });
  it("写了某种日子除外：自然日要核对", () => {
    for (const 除 of ["法定假日除外", "休息日除外", "双休日除外"]) {
      const x = 认(`合同签订后30日内（${除}）支付定金30%，验收合格后支付尾款70%。`).阶段[0];
      expect([x.天数, x.把握], 除).toEqual([30, "低"]);
    }
  });
  it("「于5个工作日内付清」是前一段的尾巴，不带给后一段", () => {
    const x = 认("合同签订后支付定金30%，于5个工作日内付清，验收合格后支付尾款70%。").阶段;
    expect(x.map((s) => [s.名称, s.天数])).toEqual([["定金", 5], ["尾款", null]]);
  });
  it("CAD 图纸、增加元器件不是别的币种；美元合同写了折合 ¥ / 元算另有币种", () => {
    const 另 = (s: string) => !!认(`合同总价：USD 10,000.00。\n${s}`).另有币;
    for (const s of ["乙方提供CAD图纸一套。", "CAD 设计文件随货交付。", "甲方要求增加元器件时另行报价。"]) expect(另(s), s).toBe(false);
    for (const s of ["折合 ¥72,000。", "折合72,000元。", "折合 7.2 万元。", "另付运费 CAD 500。", "另付 500 加元。"]) expect(另(s), s).toBe(true);
    expect(另("折合 10,000 美元。")).toBe(false);
  });
  it("文字层里的部首字、字间空格（T-1883）：总价、币种照认；折算金额隔在中间，后面的天数也带上", () => {
    const r = 认("⼀ 、合同总价： ⼈ ⺠ 币 300,000.00 元（ ⼤ 写：叁拾万元整） 。\n⼆ 、付款 ⽅ 式，分三期：\n1. 预付款：合同总价的 30% ，即 90,000.00 元，节点：合同签订后 5 个 ⼯ 作 ⽇ 内。\n2. 到货款：合同总价的 60% ，即 180,000.00 元，节点：设备到货验收合格后 10 个 ⼯ 作 ⽇ 内。\n3. 质保 ⾦ ：合同总价的 10% ，即 30,000.00 元。");
    expect([r.总金额.值, r.总金额.把握, r.币种.值]).toEqual([300000, "要核对", "CNY"]);
    expect(r.阶段.map((x) => [x.名称, x.比例, x.起算, x.天数, x.日种])).toEqual([["预付款", 30, "签约", 5, "工作日"], ["到货款", 60, "验收", 10, "工作日"], ["质保金", 10, "其他", null, null]]);
  });
  it("折算金额后面那句是下一笔款的条件：不带给前一笔（T-1883）", () => {
    const r = 认("预付款30%，即90,000元，设备到货验收合格后10日内，支付到货款70%，即210,000元");
    expect(r.阶段.map((x) => [x.名称, x.起算, x.天数])).toEqual([["预付款", "其他", null], ["到货款", "验收", 10]]);
  });
  it("天数带上是工作日还是自然日", () => {
    const 种 = (s: string) => 认(s).阶段.map((x) => [x.天数, x.日种]);
    expect(种("合同签订后10个工作日内支付定金30%")).toEqual([[10, "工作日"]]);
    expect(种("合同签订后5日内支付定金30%")).toEqual([[5, "自然日"]]);
    expect(种("30% deposit within 7 working days after signing the contract")).toEqual([[7, "工作日"]]);
    expect(种("合同签订后支付定金30%")).toEqual([[null, null]]);
  });
  it("一段里写了工作日就带工作日；工作日、自然日都出现留给人选、不标把握高", () => {
    const 种 = (s: string) => 认(s).阶段.map((x) => [x.天数, x.日种]);
    for (const s of ["合同签订后5日（工作日）内支付定金30%", "合同签订后30天内（以工作日计）支付定金30%", "合同签订后工作日5天内支付定金30%", "30% deposit within 30 days (business days) after signing the contract"]) expect(种(s)[0][1]).toBe("工作日");
    const 混 = 认("合同签订后5个工作日内开票并于30个自然日内支付定金30%，验收合格后支付尾款70%。").阶段[0];
    expect([混.天数, 混.日种, 混.把握]).toEqual([5, "工作日", "低"]);
  });
  it("「遇非工作日顺延」「顺延至下一工作日」不是按工作日算", () => {
    const 种 = (s: string) => 认(s).阶段.map((x) => [x.天数, x.日种])[0];
    for (const s of [
      "合同签订后30日内（遇非工作日顺延）支付定金30%，验收合格后支付尾款70%。",
      "合同签订后30日内支付定金30%（如遇非工作日则顺延至下一工作日）",
      "合同签订后30日内（遇节假日顺延）支付定金30%",
      "合同签订后30日内（如遇周末顺延）支付定金30%",
      "合同签订后30日内（遇节假日顺延至节后第一个工作日）支付定金30%",
      "30% deposit within 30 days after signing the contract (if it falls on a non-business day, the next business day)",
    ]) expect(种(s), s).toEqual([30, "自然日"]);
    for (const [s, n] of [["合同签订后5日（工作日）内支付定金30%", 5], ["合同签订后5个工作日内支付定金30%", 5], ["合同签订后5个工作日内（遇非工作日顺延）支付定金30%", 5], ["合同签订后第一个工作日内支付定金30%", 1]] as const) expect(种(s), s).toEqual([n, "工作日"]);
  });
  it("日种只认紧挨天数的写法；同一句还说了工作日 / 节假日 / 周末 / 顺延就要人核对", () => {
    const 种 = (s: string) => { const x = 认(`${s}，验收合格后支付尾款70%。`).阶段[0]; return [x.天数, x.日种, x.把握]; };
    const 句 = (括: string) => `合同签订后30日内（${括}）支付定金30%`;
    for (const s of [句("遇节假日往后顺延一个工作日"), 句("遇节假日则在下一工作日付款"), 句("非银行工作日顺延"), 句("遇非工作日顺延"), 句("遇节假日的，付款日为下一个工作日"),
      "合同签订后30日内支付定金30%，遇非工作日顺延"]) expect(种(s), s).toEqual([30, "自然日", "低"]);
    for (const s of ["付款期限顺延至收货后5个工作日内支付定金30%", "合同签订后5日内（工作日，遇节假日顺延至下一工作日）支付定金30%", "合同签订后5个工作日内（遇非工作日顺延）支付定金30%"]) expect(种(s).slice(0, 2), s).toEqual([5, "工作日"]);
    expect(种("合同签订后5日内（工作日，遇节假日顺延至下一工作日）支付定金30%")[2]).toBe("低");
    expect(种("合同签订后5个工作日内（遇非工作日顺延）支付定金30%")[2]).toBe("低");
    for (const [s, 果] of [["合同签订后5个银行工作日内支付定金30%", [5, "工作日", "高"]], ["合同签订后5日（工作日）内支付定金30%", [5, "工作日", "高"]], ["合同签订后30日内支付定金30%", [30, "自然日", "高"]], ["合同签订后30个自然日内支付定金30%", [30, "自然日", "高"]]] as const) expect(种(s), s).toEqual(果);
  });
  it("定金和尾款", () => {
    expect(段("合同签订后3日内，甲方支付合同总价的30%作为定金；发货前支付70%尾款。")).toEqual([
      ["定金", 30, null, "签约", 3, "高"], ["尾款", 70, null, "发货", null, "高"]]);
  });
  it("质保金：期满算「其他」并标低", () => {
    expect(段("1. 预付款：合同签订后支付30%\n2. 验收款：验收合格后5个工作日内支付60%\n3. 质保金：10%，质保期满后支付")).toEqual([
      ["预付款", 30, null, "签约", null, "高"], ["验收款", 60, null, "验收", 5, "高"], ["质保金", 10, null, "其他", null, "低"]]);
  });
  it("英文", () => {
    expect(段("30% deposit within 7 days after signing the contract, 70% balance before shipment.")).toEqual([
      ["定金", 30, null, "签约", 7, "高"], ["尾款", 70, null, "发货", null, "高"]]);
  });
  it("比例加起来不是 100% 全部标低", () => {
    expect(段("定金：合同签订后支付30%\n尾款：发货前支付60%").map((x) => x[5])).toEqual(["低", "低"]);
  });
  it("只写金额：合计对不上总额标低", () => {
    expect(段("合同总价：CNY 100,000\n定金 CNY 30,000，合同签订后支付\n尾款 CNY 70,000，发货前支付")).toEqual([
      ["定金", null, 30000, "签约", null, "高"], ["尾款", null, 70000, "发货", null, "高"]]);
    expect(段("合同总价：CNY 100,000\n定金 CNY 30,000，合同签订后支付\n尾款 CNY 60,000，发货前支付").map((x) => x[5])).toEqual(["低", "低"]);
  });
  it("条款跨页：页码按金额所在那页", () => {
    const r = 认("付款方式：合同签订后甲方支付合同总价的", "40%作为定金，验收合格后支付60%尾款。");
    expect(r.阶段.map((s) => [s.名称, s.比例, s.页])).toEqual([["定金", 40, 2], ["尾款", 60, 2]]);
  });
  it("违约金、税率、单价不算阶段", () => {
    expect(段("逾期交货的，每日按合同总价的1%支付违约金。\n增值税税率13%。\n单价 CNY 500。\n如乙方延期，扣除合同总价的2%。\n履约保证金5%。")).toEqual([]);
  });
});

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 别人: 人, 甲 = "";
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 开 = async (项: Partial<Record<"board" | "ocr", boolean>> = {}) => {
  const { board = true, ocr = true } = 项;
  await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", board); await 写能力开关("contract-ocr", ocr);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
};
const 图 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF = new TextEncoder().encode("%PDF-1.4 编造内容内容");
const 发 = async (u: 人, 字节: Uint8Array = 图, 单 = 甲) => {
  mocks.user = { ...u };
  const res = await 以谁的身份(u.id, () => POST(new Request(`http://x/api/contract/ocr?projectId=${单}`, { method: "POST", body: 字节 as BodyInit })));
  return { 码: res.status, j: res.status === 404 ? null : await res.json() };
};
const 库 = async () => [await prisma.entProjectContract.count(), await prisma.entPaymentStage.count(), await prisma.attachment.count(), await prisma.auditLog.count()];
const 块 = (页: number, 行: string[]) => 行.map((text, i) => ({ text, x: 10, y: (页 - 1) * 100_000 - (800 - i * 20), h: 12 }));

const 成框 = (行: string[]) => 行.map((text, i) => ({ text, poly: [[10, i * 30], [600, i * 30], [600, i * 30 + 14], [10, i * 30 + 14]] }));
/** 每页一行英文的文字版 PDF */
function 多页PDF(页数: number, 字: (页: number) => string): Uint8Array {
  const 号 = Array.from({ length: 页数 }, (_, i) => i);
  const 物: Record<number, string[]> = {
    1: ["<< /Type /Catalog /Pages 2 0 R >>"],
    2: [`<< /Type /Pages /Kids [${号.map((i) => `${10 + i * 2} 0 R`).join(" ")}] /Count ${页数} >>`],
    3: ["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"],
  };
  for (const i of 号) {
    const 内容 = `BT /F1 12 Tf 1 0 0 1 40 700 Tm (${字(i + 1)}) Tj ET`;
    物[10 + i * 2] = [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${11 + i * 2} 0 R >>`];
    物[11 + i * 2] = [`<< /Length ${内容.length} >>\nstream\n${内容}\nendstream`];
  }
  return 拼对象们(物);
}

describe("/api/contract/ocr", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_900_000_000_000);
    mocks.视图 = false; mocks.认 = null; mocks.pdf = null; mocks.认次数 = 0; mocks.要图 = []; mocks.开参 = []; mocks.行 = ["合同总价：USD 500.00"];
    await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
    await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales"); 别人 = await 造人("s2", "SALES", "sales");
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 客户id = (await prisma.customer.create({ data: { name: "编造客户甲", phone: "13800000001", salesOwnerId: 销售.id } })).id;
    甲 = (await prisma.project.create({ data: { name: "编造订单甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同" } })).id;
    忘掉企业版范围();
    await 开();
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
  afterAll(async () => { await prisma.$disconnect(); });

  it("认出给建议；不写库、不记日志", async () => {
    const 前 = await 库();
    const r = await 发(销售);
    expect(r.码).toBe(200);
    expect(r.j).toMatchObject({ ok: true, 来源: "图片识别", 总金额: { 值: 500, 把握: "要核对", 页: 1, 候选: [{ 值: 500, 币: "USD", 页: 1 }] }, 币种: { 值: "USD" }, 阶段: [] });
    expect(await 库()).toEqual(前);
  });
  it("开关默认关 404；财务板块关着也 404；设置里能开关", async () => {
    for (const 项 of [{ ocr: false }, { board: false }]) {
      await 开(项);
      expect((await 发(销售)).码, JSON.stringify(项)).toBe(404);
    }
    await prisma.setting.deleteMany({ where: { key: { contains: "contract-ocr" } } });
    await 开({ ocr: false });
    await prisma.setting.deleteMany({ where: { key: { contains: "contract-ocr" } } });
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    expect((await 发(销售)).码).toBe(404);
    const 总管 = await prisma.user.findUniqueOrThrow({ where: { email: "dir@x" } });
    mocks.user = { ...销售 };
    expect(await 设粘贴开关("contract_ocr", true)).toMatchObject({ ok: false });
    mocks.user = { id: 总管.id, name: 总管.name, email: 总管.email, role: 总管.role, title: "", avatar: null };
    expect(await 设粘贴开关("contract_ocr", true)).toEqual({ ok: true });
    expect((await 发(销售)).码).toBe(200);
    expect(mocks.认次数).toBe(1);
  });
  it("不能录这单合同的人 403、单子不存在 403、切换视图 403，都不识别", async () => {
    expect((await 发(别人)).码).toBe(403);
    expect((await 发(销售, 图, "没有这单")).码).toBe(403);
    mocks.视图 = true;
    expect((await 发(销售)).码).toBe(403);
    expect(mocks.认次数).toBe(0);
  });
  it("外贸单子：接口直接拒，说外贸以 PI 为准，不识别", async () => {
    await prisma.project.update({ where: { id: 甲 }, data: { bizLine: "外贸" } });
    const r = await 发(销售);
    expect(r.码).toBe(422);
    expect(r.j.error).toContain("外贸以 PI 为准");
    expect(mocks.认次数).toBe(0);
  });
  it("上限 10 MB（发票照旧 5 MB），超了说清怎么办；不认得的文件 415", async () => {
    expect([合同最大字节, 发票最大字节]).toEqual([10 * 1024 * 1024, 5 * 1024 * 1024]);
    const 大 = new Uint8Array(合同最大字节 + 1); 大.set(图);
    const r = await 发(销售, 大);
    expect(r.码).toBe(413);
    expect(r.j.error).toContain("10 MB");
    expect(r.j.error).toMatch(/分.*传.*压缩/);
    expect((await 发(销售, 大.subarray(0, 合同最大字节))).码).toBe(200);
    expect((await 发(销售, new TextEncoder().encode("hello world 编造"))).码).toBe(415);
  });
  it("同一进程一次只认一份：第二份排队，第三份 429", async () => {
    let 放!: () => void;
    const 门 = new Promise<void>((r) => { 放 = r; });
    mocks.认 = async () => { await 门; return []; };
    let 进 = 0;
    const 依: 合同依赖 = {
      开着: () => true, 认人: async () => ({ id: "u" }), 能录: async () => true, 记一次: () => true, 是太忙: () => false,
      认图: async () => { 进++; await 门; return []; },
    };
    const 发一份 = () => 处理合同识别(new Request("http://x", { method: "POST", body: 图 as BodyInit }), 依);
    const 一 = 发一份();
    await vi.waitFor(() => expect(进).toBe(1));
    const 二 = 发一份();
    const 三 = await 发一份();
    expect(三.status).toBe(429);
    expect((await 三.json()).error).toContain("前面还有一份在认");
    expect(进).toBe(1);
    放();
    const [甲果, 乙果] = await Promise.all([(await 一).json(), (await 二).json()]);
    expect([进, 甲果.排过队, 乙果.排过队]).toEqual([2, undefined, true]);
  });
  it("文字版 PDF 逐页认，页码对得上，不走识图", async () => {
    mocks.pdf = { 页数: 2, 块: [...块(1, ["合同编号：HT-1", "合同总价：CNY 1,000"]), ...块(2, ["定金：合同签订后支付30%", "尾款：发货前支付70%"])], 图: null };
    const r = await 发(销售, PDF);
    expect(r.j).toMatchObject({ 来源: "文字层", 页数: 2, 认了页数: 2, 总金额: { 值: 1000, 页: 1 }, 合同号: { 值: "HT-1" } });
    expect(r.j.阶段.map((s: { 页: number }) => s.页)).toEqual([2, 2]);
    expect(r.j.提示).toBeUndefined();
    expect(mocks.认次数).toBe(0);
  });
  it("扫描件：逐页取图逐页认，页码对得上", async () => {
    mocks.pdf = { 页数: 3, 块: [], 图 };
    const 各页 = [["合同编号：HT-2"], ["合同总价：USD 500.00"], ["尾款：发货前支付100%"]];
    mocks.认 = async () => 成框(各页[mocks.认次数 - 1]);
    const r = await 发(销售, PDF);
    expect(r.j).toMatchObject({ 来源: "图片识别", 页数: 3, 认了页数: 3, 合同号: { 值: "HT-2", 页: 1 }, 总金额: { 值: 500, 页: 2 } });
    expect(r.j.阶段.map((s: { 页: number }) => s.页)).toEqual([3]);
    expect(mocks.要图).toEqual([1, 2, 3]);
    expect(r.j.提示).toBeUndefined();
  });
  it("超过 20 页：只认前 20 页并说明", async () => {
    mocks.pdf = { 页数: 25, 块: [], 图 };
    const r = await 发(销售, PDF);
    expect(mocks.开参[0]).toBe(20);
    expect([r.j.页数, r.j.认了页数, mocks.认次数]).toEqual([25, 20, 20]);
    expect(r.j.提示).toContain("只认了前 20 页（共 25 页）");
  });
  it("文字页和图片页混着：图片页也认", async () => {
    mocks.pdf = { 页数: 2, 块: 块(1, ["合同编号：HT-3", "以下条款见附页扫描件"]), 图 };
    const r = await 发(销售, PDF);
    expect(r.j).toMatchObject({ 来源: "图片识别", 认了页数: 2, 合同号: { 值: "HT-3", 页: 1 }, 总金额: { 值: 500, 页: 2 } });
    expect(mocks.要图).toEqual([2]);
  });
  it("总时限到了：已认到的页照给，并说明", async () => {
    mocks.pdf = { 页数: 4, 块: [], 图 };
    let n = 0;
    const 依: 合同依赖 = {
      开着: () => true, 认人: async () => ({ id: "u" }), 能录: async () => true, 记一次: () => true, 是太忙: () => false, 总时限毫秒: 300,
      认图: async () => (++n === 1 ? 成框(["合同总价：USD 500.00"]) : new Promise<never>(() => {})),
    };
    const j = await (await 处理合同识别(new Request("http://x", { method: "POST", body: PDF as BodyInit }), 依)).json();
    expect([j.总金额.值, j.认了页数, j.页数, n]).toEqual([500, 1, 4, 2]);
    expect(j.提示).toContain("时间不够");
    expect(j.提示).toContain("第 2、3、4 页没认出来");
  });
  it("真解析线程：文字版 22 页只认前 20 页；发票不传页数照旧拒", async () => {
    const 前值 = process.env.INVOICE_PDF_WORKER;
    await 备好解析线程();
    try {
      const 文件 = 多页PDF(22, (页) => `Contract page ${页}. ${页 === 22 ? "Total Contract Price: USD 9,999.00" : 页 === 20 ? "Total Contract Price: USD 8,800.00" : "Terms"}`);
      const r = await 发(销售, 文件);
      expect(r.j).toMatchObject({ 来源: "文字层", 页数: 22, 认了页数: 20, 总金额: { 值: 8800, 页: 20 }, 币种: { 值: "USD" } });
      expect(r.j.提示).toContain("只认了前 20 页");
      expect(mocks.认次数).toBe(0);
      const { 开PDF } = await import("@/lib/file-ocr/pdf");
      await expect(开PDF(多页PDF(6, () => "x"))).rejects.toMatchObject({ 码: "页数太多" });
    } finally {
      if (前值 === undefined) delete process.env.INVOICE_PDF_WORKER; else process.env.INVOICE_PDF_WORKER = 前值;
    }
  }, 60_000);
  it("解析线程刚好被别人占着：等一下就认，不直接回忙", async () => {
    mocks.pdf = { 页数: 1, 块: 块(1, ["合同总价：CNY 1,000"]), 图: null, 忙几次: 2 };
    const r = await 发(销售, PDF);
    expect([r.j.来源, r.j.总金额.值, r.j.忙]).toEqual(["文字层", 1000, undefined]);
  });
  it("解析忙 / 识别忙：200 + 没认出，不猜", async () => {
    mocks.pdf = { 页数: 9, 块: [], 图: null, 错: "忙" };
    let r = await 发(销售, PDF);
    expect([r.码, r.j.来源, r.j.总金额.值, r.j.忙]).toEqual([200, "没认出", null, true]);
    const { 太忙 } = await import("@/lib/card-scan/server/pool");
    mocks.认 = async () => { throw new 太忙("排队的太多"); };
    r = await 发(销售);
    expect([r.j.来源, r.j.忙]).toEqual(["没认出", true]);
  });
});
