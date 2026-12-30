/**
 * 核对表导入 · 读表和比对（T-0576，packs/finance/lib/recon-read.ts + recon-import.ts；只预演、不写库；写和撤在 ent-recon-write.test.ts），以及导出版本 2 的两列状态和下拉。
 * tests/fixtures/recon/v1.xlsx 是用改前的代码（46d09e4185）按 helpers/recon-seed.ts 导出的旧版表，plain.xlsx 是改前写出来的两张普通表：不能用现在的代码重做。
 * 数据都是编的。
 */
import { 北京日 } from "./helpers/beijing-date";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";

const mocks = vi.hoisted(() => ({ 视图: false }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图外部拒: async () => (mocks.视图 ? { ok: false, error: "切换视图里不能导" } : null) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写xlsx, type 工作表 } from "@/lib/xlsx-write";
import { 导出核对表 } from "@/packs/finance/lib/recon-export";
import { 编号头, 备注头, 页名 } from "@/packs/finance/lib/recon-sheet";
import {
  比对核对表, 计划摘要, 读核对表, 白底改过话, 整单不写话, 首批不确认话, 首批不补底价话, 撤销再改话, 去合同明细话, 作废要原因话, 不能导入话,
  type 核对计划,
} from "@/packs/finance/lib/recon-import";
import { 造核对数据, 造人, 拨, 填表, 开关们, 北京, type 人, type 填 } from "./helpers/recon-seed";

const 样 = (名: string) => new Uint8Array(readFileSync(path.join(__dirname, "fixtures/recon", 名)));
const 原开票财务 = [...开票列表财务];
let 管: 人, 财务: 人, 销售: 人;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(北京(30, 9));
  await resetDb();
  invalidateSettingsCache();
  mocks.视图 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  ({ 管, 财务, 销售 } = await 造核对数据());
  开票列表财务.add(财务.id);
  忘掉企业版范围();
});
afterEach(async () => { await 拨(); 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); vi.useRealTimers(); });

const 导出 = async (u = 管) => { const r = await 以谁的身份(u.id, () => 导出核对表(u, 北京(30, 9))); if (!r.ok) throw new Error(r.error); return r; };
const 新版 = async (u = 管) => 写xlsx((await 导出(u)).表们);
const 比 = async (字节: Uint8Array, u: 人 = 财务) => { const 表 = 读核对表(字节); return 表.ok ? 以谁的身份(u.id, () => 比对核对表(u, 表, 北京(30, 9))) : 表; };
const 好 = async (字节: Uint8Array, u?: 人): Promise<核对计划> => { const r = await 比(字节, u); if (!r.ok) throw new Error(r.error); return r; };
const 拒话 = async (字节: Uint8Array) => { const r = await 比(字节); if (r.ok) throw new Error("应该整张拒"); return r.error; };
const 看 = (r: 核对计划) => r.格们.map((g) => [g.行编号, g.字段, g.结果, g.因].filter((x) => x !== undefined));
const 全库 = async () => JSON.stringify(await Promise.all([prisma.project.findMany(), prisma.entCommission.findMany(), prisma.entProjectPayment.findMany(), prisma.entProjectInvoice.findMany(), prisma.entProjectContract.findMany(), prisma.auditLog.count({ where: { action: { not: "export" } } }), prisma.entImportBatch.count()]));

describe("导出版本 2", () => {
  const 页xml = async (i: number) => strFromU8(unzipSync(await 新版())[`xl/worksheets/sheet${i}.xml`]);
  it("该有下拉的列都有，范围到最后一行；币种只提醒，别的拦；没有数据行的页不写", async () => {
    const 主 = await 页xml(1), 回 = await 页xml(2), 票 = await 页xml(3), 合 = await 页xml(4);
    const 数 = (x: string) => [x.match(/<dataValidation /g)?.length ?? 0, x.match(/errorStyle="warning"/g)?.length ?? 0];
    expect([数(主), 数(回), 数(票), 数(合)]).toEqual([[3, 2], [2, 1], [2, 1], [3, 1]]);
    expect(主.indexOf("<dataValidations")).toBe(主.indexOf("</sheetData>") + "</sheetData>".length);
    expect(主).toContain(':D5"><formula1>"'.replace("D5", "F5"));
    expect(回).toContain('"已确认,已确认（现金，没有凭证）,已确认（凭证后补）"');
    expect(票).toContain('allowBlank="1"');
    await prisma.entProjectInvoice.deleteMany();
    expect(await 页xml(3)).not.toContain("dataValidation");
  });

  it("没给选项的表和改前写出来的逐字节一样", () => {
    const 旧 = unzipSync(样("plain.xlsx"));
    const 新 = unzipSync(写xlsx([{ 名: "甲", 表头: ["a", "数"], 行: [["=x", 12], [null, "&<"]] }, { 名: "乙", 表头: ["b"], 行: [[1.5]], 列宽: [9], 列式: [{ 型: "金额", 填写: true }] }]));
    expect(Object.fromEntries(Object.entries(新).map(([k, v]) => [k, strFromU8(v)]))).toEqual(Object.fromEntries(Object.entries(旧).map(([k, v]) => [k, strFromU8(v)])));
  });

  it("发票、合同两页多一列「状态（改成）」；说明页写版本 2、空着不改、三种确认写法、作废要写原因", async () => {
    const { 表们 } = await 导出();
    for (const i of [2, 3]) expect(表们[i].表头).toContain("状态（改成）");
    const 说 = JSON.stringify(表们[4].行);
    for (const w of ['["表格版本","2"]', "空着 = 不改", "已确认（现金，没有凭证）", "不写原因不作废", "写代码"]) expect(说).toContain(w);
  });
});

describe("读表：整张收不收", () => {
  it("原样交回：旧版样本、新版各一次，0 处改动、每一行都认得、库不变", async () => {
    const 前 = await 全库();
    for (const [字节, 版] of [[样("v1.xlsx"), 1], [await 新版(), 2]] as const) {
      const 表 = 读核对表(字节);
      if (!表.ok) throw new Error(表.error);
      expect([表.版本, 表.页们.主表.length, 表.页们.回款.length, 表.页们.发票.length, 表.页们.合同.length]).toEqual([版, 4, 3, 2, 3]);
      const r = await 好(字节);
      expect([r.格们, r.整行不写, r.备注们, r.提示]).toEqual([[], [], [], []]);
    }
    expect(await 全库()).toBe(前);
  });

  it("旧版表删掉说明页：按表头认成版本 1；新版删掉：版本 2", async () => {
    const 删 = (t: 工作表[]) => t.filter((x) => x.名 !== 页名.说明);
    expect(读核对表(填表(样("v1.xlsx"), {}, 删))).toMatchObject({ ok: true, 版本: 1 });
    expect(读核对表(填表(await 新版(), {}, 删))).toMatchObject({ ok: true, 版本: 2 });
  });

  it("旧版表手加「状态（改成）」、只有一页有、改表头、版本更高、缺页、编号重复、满 1 万行：整张拒", async () => {
    const 加列 = (只: string[]) => (t: 工作表[]) => t.map((x) => (只.includes(x.名) ? { ...x, 表头: x.表头.flatMap((h) => (h === "状态" ? [h, "状态（改成）"] : [h])), 行: x.行.map((r) => r.flatMap((v, i) => (x.表头[i] === "状态" ? [v, ""] : [v]))) } : x));
    const 无说明 = (t: 工作表[]) => t.filter((x) => x.名 !== 页名.说明);
    const v1 = 样("v1.xlsx"), v2 = await 新版();
    expect(await 拒话(填表(v1, {}, 加列(["发票明细", "合同明细"])))).toMatch(/对不上/);
    expect(await 拒话(填表(v1, {}, (t) => 无说明(加列(["发票明细"])(t))))).toMatch(/对不上/);
    expect(await 拒话(填表(v2, {}, (t) => t.map((x) => (x.名 === "主表" ? { ...x, 表头: x.表头.map((h) => (h === "居间费" ? "中介费" : h)) } : x))))).toMatch(/主表/);
    expect(await 拒话(填表(v2, {}, (t) => t.map((x) => (x.名 === "说明" ? { ...x, 行: x.行.map((r) => (r[0] === "表格版本" ? ["表格版本", "3"] : r)) } : x))))).toMatch(/比系统新/);
    expect(await 拒话(填表(v2, {}, (t) => t.filter((x) => x.名 !== "回款明细")))).toMatch(/没有「回款明细」/);
    expect(await 拒话(填表(v2, {}, (t) => t.map((x) => (x.名 === "主表" ? { ...x, 行: [...x.行, x.行[0]] } : x))))).toMatch(/第 6 行.*重复/);
    expect(await 拒话(填表(v2, {}, (t) => t.map((x) => (x.名 === "回款明细" ? { ...x, 行: Array.from({ length: 10_000 }, (_, i) => x.表头.map((h) => (h === 编号头 ? `p${i}` : "x"))) } : x))))).toMatch(/10,000 行/);
  });
});

describe("比对：逐格", () => {
  it("合同、居间费、回款、汇率、发票、结算各改一格：都要写，库不变；同一份再比一次指纹一样，改一格就不一样", async () => {
    const 前 = await 全库();
    const 改: 填 = {
      主表: { "o-jia": { 结算金额: 905 }, "o-bing": { 居间费: 25 } }, 合同: { "k-1": { 合同金额: "1,100.00" } },
      回款: { "p-1": { 回款金额: 110.1 }, "p-3": { 汇率: 7.2 } }, 发票: { "i-1": { 发票金额: 410 } },
    };
    for (const 表 of [await 新版(), 样("v1.xlsx")]) {
      const r = await 好(填表(表, 改));
      expect(r.格们.map((g) => [g.行编号, g.字段, g.原, g.现, g.新, g.结果])).toEqual([
        ["o-jia", "结算金额", "900.5", "900.5", 905, "要写"], ["o-bing", "居间费", "20", "20", 25, "要写"],
        ["p-1", "回款金额", "100.1", "100.1", 110.1, "要写"], ["p-3", "汇率", "7.1234", "7.1234", 7.2, "要写"],
        ["i-1", "发票金额", "400", "400", 410, "要写"], ["k-1", "合同金额", "1000", "1000", 1100, "要写"],
      ].sort((a, b) => r.格们.findIndex((g) => g.行编号 === a[0]) - r.格们.findIndex((g) => g.行编号 === b[0])));
      expect(r.计数).toMatchObject({ 要写: 6, 单: 2 });
      expect((await 好(填表(表, 改))).指纹).toBe(r.指纹);
      expect((await 好(填表(表, { ...改, 发票: { "i-1": { 发票金额: 411 } } }))).指纹).not.toBe(r.指纹);
    }
    expect(await 全库()).toBe(前);
  });

  it("导出后系统改过：以系统为准，同一行别的格照写；系统里已经是要改的数：算已是；只有币种过期，金额也不写", async () => {
    const 表 = 填表(await 新版(), { 主表: { "o-bing": { 居间费: 30, 合同金额: 550 } }, 回款: { "p-1": { 回款金额: 130 }, "p-3": { 回款金额: 5100 } }, 合同: { "k-1": { 合同号: "HT-9", 合同金额: 1300 } } });
    await prisma.project.update({ where: { id: "o-bing" }, data: { brokerFee: 28 } });
    await prisma.entProjectPayment.update({ where: { id: "p-1" }, data: { amount: 130 } });
    await prisma.entProjectPayment.update({ where: { id: "p-3" }, data: { currency: "EUR" } });
    await prisma.entProjectContract.update({ where: { id: "k-1" }, data: { amount: 1200 } });
    const r = await 好(表);
    const 得 = Object.fromEntries(r.格们.map((g) => [`${g.行编号}.${g.字段}`, [g.结果, g.现]]));
    expect(得).toEqual({
      "o-bing.居间费": ["以系统为准", "28"], "o-bing.合同金额": ["要写", "500"], "p-1.回款金额": ["已是", "130"],
      "p-3.回款金额": ["以系统为准", "5000"], "k-1.合同号": ["要写", "HT-1"], "k-1.合同金额": ["以系统为准", "1200"],
    });
  });

  it("头一次填已开票金额、还没结算就填底价：按合同币种记，导出后合同币种改过就不写", async () => {
    const 表 = 填表(await 新版(), { 主表: { "o-ding": { 已开票金额: 50 }, "o-bing": { 结算底价: 50 } } });
    expect((await 好(表)).计数.要写).toBe(2);
    await prisma.project.updateMany({ where: { id: { in: ["o-ding", "o-bing"] } }, data: { contractCurrency: "USD" } });
    const r = await 好(表), 因 = "导出后系统里的「合同币种」改过";
    expect(Object.fromEntries(r.格们.map((g) => [`${g.行编号}.${g.字段}`, [g.结果, g.因]]))).toEqual({ "o-ding.已开票金额": ["以系统为准", 因], "o-bing.结算底价": ["以系统为准", 因] });
  });

  it("合同那几格全空的单：新版表写着合同币种，导出后改过就不写；旧版表这格是空的，照样能写", async () => {
    const 填 = { 主表: { "o-yi": { 合同金额: 300, 结算底价: 50, 可开票金额: 200 } } };
    const 新 = 填表(await 新版(), 填), 旧 = 填表(样("v1.xlsx"), 填);
    for (const x of [新, 旧]) expect((await 好(x)).计数.要写).toBe(3);
    expect((await 好(填表(样("v1.xlsx"), { 主表: { "o-yi": { 合同金额: 300, 合同币种: "USD" } } }))).计数.要写).toBe(2);
    await prisma.project.update({ where: { id: "o-yi" }, data: { currency: "USD" } });
    expect((await 好(新)).格们.map((g) => [g.结果, g.因])).toEqual(Array(3).fill(["以系统为准", "导出后系统里的「合同币种」改过"]));
  });

  it("导出后金额被改过：财务确认、作废也不照旧表写", async () => {
    const 表 = 填表(await 新版(), { 回款: { "p-1": { 财务确认: "已确认（凭证后补）" } }, 发票: { "i-1": { 状态: "作废", [`!${备注头}`]: "开错了" } } });
    expect((await 好(表)).计数.要写).toBe(2);
    await prisma.entProjectPayment.update({ where: { id: "p-1" }, data: { amount: 999 } });
    await prisma.entProjectInvoice.update({ where: { id: "i-1" }, data: { amount: 401 } });
    const r = await 好(表);
    expect(r.格们.map((g) => g.结果)).toEqual(["以系统为准", "以系统为准"]);
    expect(r.作废原因).toEqual({});
  });

  it("白底被改过、没有编号的新行、编号找不到、又填作废又改别的：那一行不写，别的照写", async () => {
    const r = await 好(填表(await 新版(), {
      主表: { "o-bing": { "!居间费": 21, 居间费: 25 }, "o-jia": { 结算金额: 905 } }, 发票: { "i-1": { 状态: "作废", 发票金额: 1, [`!${备注头}`]: "开错了" } },
    }, (t) => t.map((x) => (x.名 === "回款明细" ? { ...x, 行: [...x.行, x.表头.map((h) => (h.startsWith("回款金额") ? 5 : ""))] } : x))));
    expect(r.整行不写.map((x) => [x.页, x.行编号, x.因])).toEqual([["主表", "o-bing", 白底改过话], ["回款", "", expect.stringMatching(/没有系统编号/)], ["发票", "i-1", expect.stringMatching(/只能选一样/)]]);
    expect(看(r)).toEqual([["o-jia", "结算金额", "要写"]]);
    const 表 = 填表(await 新版(), { 回款: { "p-1": { 回款金额: 5 } }, 主表: { "o-bing": { 居间费: 25 } } });
    await prisma.entProjectPayment.delete({ where: { id: "p-1" } });
    await prisma.project.update({ where: { id: "o-bing" }, data: { pooledAt: 北京(29) } });
    const s = await 好(表);
    expect(s.格们).toEqual([]);
    expect(s.整行不写.map((x) => x.因)).toEqual([expect.stringMatching(/范围/), expect.stringMatching(/找不到/)]);
  });

  it("格式：千分位、全角、Excel 日期、美元认得；三位小数、「3万」、日月分不清、「无」、底价 0 不认，这一单整单不写，别的单照写", async () => {
    const 序列 = String(北京(6, 8).getTime() / 86_400_000 + 25_569);
    const 行 = await 好(填表(await 新版(), { 回款: { "p-1": { 回款金额: "１，２３４．５０", 回款日期: 序列, 回款币种: "美元" } } }));
    expect(行.格们.map((g) => [g.字段, g.新])).toEqual([["回款日期", 北京日(北京(6, 8))], ["回款金额", 1234.5], ["回款币种", "USD"]]);
    for (const [列, 坏] of [["回款金额", "12.345"], ["回款金额", "3万"], ["回款金额", "¥300"], ["回款日期", "03/04/2026"], ["回款金额", "无"], ["回款币种", "金币"]] as const) {
      const r = await 好(填表(await 新版(), { 回款: { "p-1": { [列]: 坏 } }, 主表: { "o-jia": { 结算金额: 905 }, "o-bing": { 居间费: 25 } } }));
      expect(看(r).find((x) => x[0] === "o-jia"), 坏).toEqual(["o-jia", "结算金额", "不写", 整单不写话]);
      expect(看(r).find((x) => x[0] === "o-bing"), 坏).toEqual(["o-bing", "居间费", "要写"]);
      expect(r.格们.find((g) => g.行编号 === "p-1"), 坏).toMatchObject({ 结果: "不写", 新: null });
      expect(JSON.stringify(r.格们), 坏).not.toContain(`"${坏}"`);
    }
    expect(看(await 好(填表(await 新版(), { 主表: { "o-jia": { 结算底价: 0 } } })))[0][3]).toMatch(/大于 0/);
  });
});

describe("比对：不许改的先列出来", () => {
  it("首批：确认结算、已确认单补底价都暂缓；已确认单改结算金额不写；金额照写", async () => {
    const r = await 好(填表(await 新版(), { 主表: { "o-jia": { 结算确认状态: "已确认", 结算金额: 905 }, "o-ding": { 结算底价: 400, 结算金额: 590 } } }));
    expect(看(r)).toEqual(expect.arrayContaining([
      ["o-jia", "结算确认状态", "暂缓", 首批不确认话], ["o-jia", "结算金额", "要写"], ["o-ding", "结算底价", "暂缓", 首批不补底价话], ["o-ding", "结算金额", "不写", 撤销再改话],
    ]));
    expect(r.计数).toMatchObject({ 要写: 1, 暂缓: 2 });
  });

  it("底价：财务自己补的能改；负责人本人填过的不写；库里的旧 0 当没填，能补；提成已固定的不写，改居间费标「提成已固定」", async () => {
    const 填 = { 主表: { "o-jia": { 结算底价: 710 } } };
    const 要 = async () => 看(await 好(填表(await 新版(), 填)))[0];
    expect(await 要()).toEqual(["o-jia", "结算底价", "要写"]);
    await prisma.entCommission.update({ where: { projectId: "o-jia" }, data: { updatedById: 销售.id } });
    expect((await 要())[3]).toMatch(/本人填/);
    await prisma.entCommission.update({ where: { projectId: "o-jia" }, data: { basePrice: 0 } });
    expect(await 要()).toEqual(["o-jia", "结算底价", "要写"]);
    await prisma.entCommission.update({ where: { projectId: "o-jia" }, data: { basePrice: 700, updatedById: 财务.id, fixedAt: 北京(11), fixedTotal: 5 } });
    expect((await 要())[3]).toBe(撤销再改话);
    await prisma.entCommission.create({ data: { projectId: "o-bing", basePrice: 300, updatedById: 财务.id, fixedAt: 北京(11), fixedTotal: 5 } });
    expect((await 好(填表(await 新版(), { 主表: { "o-bing": { 居间费: 25 } } }))).提成已固定).toEqual(["o-bing"]);
  });

  it("有合同的单在主表填合同金额、有发票的单填已开票、没填结算的单填已开票：不写；居间费超过合同金额：不写", async () => {
    const r = await 好(填表(await 新版(), { 主表: { "o-jia": { 合同金额: 5, 已开票金额: 6 }, "o-yi": { 已开票金额: 7 }, "o-bing": { 居间费: 501 } } }));
    const 因 = Object.fromEntries(看(r).map((x) => [`${x[0]}.${x[1]}`, x.slice(2).join()]));
    expect(因["o-jia.合同金额"]).toBe(`不写,${去合同明细话}`);
    expect(因["o-jia.已开票金额"]).toMatch(/^不写.*发票明细/);
    expect(因["o-yi.已开票金额"]).toMatch(/^不写.*先填结算金额/);
    expect(因["o-bing.居间费"]).toMatch(/^不写.*不能超过合同金额/);
  });

  it("回款确认：没凭证只写「已确认」不写，选了哪种就写；有凭证能写；已确认的回款改金额不写；人民币填汇率不写", async () => {
    const 填 = (v: string) => ({ 回款: { "p-1": { 财务确认: v } } });
    expect(看(await 好(填表(await 新版(), 填("已确认"))))[0][3]).toMatch(/没有凭证/);
    expect(看(await 好(填表(await 新版(), 填("已确认(现金,没有凭证)"))))[0]).toEqual(["p-1", "财务确认", "要写"]);
    await prisma.attachment.create({ data: { id: "a-1", name: "编造.png", size: 1, mime: "image/png", sha256: "x", paymentId: "p-1", userId: 财务.id } as never });
    expect(看(await 好(填表(await 新版(), 填("已确认"))))[0]).toEqual(["p-1", "财务确认", "要写"]);
    const r = await 好(填表(await 新版(), { 回款: { "p-2": { 回款金额: 1, 财务确认: "已确认（凭证后补）" }, "p-1": { 汇率: 7 } } }));
    expect(看(r).map((x) => x.slice(0, 3))).toEqual(expect.arrayContaining([["p-2", "回款金额", "不写"], ["p-2", "财务确认", "已是"], ["p-1", "汇率", "不写"]]));
  });

  it("作废：备注有原因才写、原因规整好；没原因列出；旧版表备注写「这张作废」不作废，列在备注里", async () => {
    const 作 = (备: string): 填 => ({ 发票: { "i-1": { 状态: "作废", [`!${备注头}`]: 备 } }, 合同: { "k-2": { 状态: "作废", [`!${备注头}`]: 备 } } });
    const r = await 好(填表(await 新版(), 作("票面写错公司")));
    expect([r.计数.要写, r.作废原因, r.备注们]).toEqual([2, { "发票:i-1": "其他原因：票面写错公司", "合同:k-2": "票面写错公司" }, []]);
    expect((await 好(填表(await 新版(), 作("开错了")))).作废原因["发票:i-1"]).toBe("开错了");
    expect(看(await 好(填表(await 新版(), 作("")))).map((x) => x.slice(2))).toEqual([["不写", 作废要原因话], ["不写", 作废要原因话]]);
    const 旧 = await 好(填表(样("v1.xlsx"), { 发票: { "i-1": { [`!${备注头}`]: "这张作废" } } }));
    expect([旧.格们, 旧.备注们.map((b) => [b.订单编号, b.文字])]).toEqual([[], [["o-jia", "这张作废"]]]);
  });

  it("可开票金额：填的正好等于现在算出来的数，但同一次又改居间费，仍要写成手改的数", async () => {
    const 现 = (await 导出()).表们[0], 列 = 现.表头.indexOf("可开票金额");
    const 数 = 现.行.find((x) => x.includes("o-bing"))![列] as number;
    const 单 = async (加: Record<string, number>) => 看(await 好(填表(await 新版(), { 主表: { "o-bing": { 可开票金额: 数, ...加 } } }))).find((x) => x[1] === "可开票金额")![2];
    expect(await 单({})).toBe("已是");
    expect(await 单({ 居间费: 25 })).toBe("要写");
  });

  it("改成列全空、系统里改过几格的旧版表：0 处写入；开关关着的页整页不写", async () => {
    await prisma.project.update({ where: { id: "o-bing" }, data: { brokerFee: 99 } });
    expect((await 好(样("v1.xlsx"))).格们).toEqual([]);
    const 表 = 填表(await 新版(), { 发票: { "i-1": { 发票金额: 410 } }, 合同: { "k-1": { 合同金额: 1100 } } });
    await 拨("finance-mgmt");
    expect((await 好(表)).整行不写.map((x) => x.因)).toEqual([expect.stringMatching(/发票明细.*不写/), expect.stringMatching(/合同明细.*不写/)]);
  });
});

describe("谁能用、摘要不带名字和金额、脚本", () => {
  it("系统管理员和名单里的财务能用；别的角色、切换视图、财务管理关着都拒", async () => {
    const 表 = await 新版();
    for (const u of [管, 财务]) expect((await 比(表, u)).ok).toBe(true);
    for (const [角色, 线] of [["sales_mgr", null], ["marketing_mgr", null], ["director", "内贸"], ["coach", null], ["admin", null]] as const) {
      const u = await 造人(`x-${角色}`, "SALES", 角色, 线);
      忘掉企业版范围();
      expect(await 比(表, u), 角色).toEqual({ ok: false, error: 不能导入话 });
    }
    expect((await 比(表, 销售)).ok).toBe(false);
    mocks.视图 = true;
    expect((await 比(表)).ok).toBe(false);
    mocks.视图 = false;
    await 拨();
    expect((await 比(表)).ok).toBe(false);
  });

  it("摘要只有编号、列名、数目：没有客户名、订单名、备注的字、金额；编号被改成别的字也不打出来", async () => {
    const r = await 好(填表(await 新版(), { 主表: { "o-bing": { 居间费: 25.75, [`!${备注头}`]: "编造备注张三" }, "o-yi": { [`!${编号头}`]: "编造客户李四" } }, 回款: { "p-1": { 回款金额: "8765.4321" } } }));
    const 字 = 计划摘要(r).join("\n");
    expect(字).toContain("o-bing");
    expect(字).toContain("编号不对");
    for (const w of ["编造", "张三", "李四", "25.75", "8765", "测试"]) expect(字, w).not.toContain(w);
  });

  it("脚本：预演退出码 0、不写库；--write / --undo 缺参数不跑；明细不能放进代码目录", async () => {
    const 夹 = mkdtempSync(path.join(tmpdir(), "recon-t0576-"));
    const 文 = path.join(夹, "a.xlsx"), 明细 = path.join(夹, "d.json"), 根 = path.resolve(__dirname, "..");
    writeFileSync(文, 填表(await 新版(), { 主表: { "o-bing": { 居间费: 25.75 } } }));
    const 前 = await 全库();
    const 跑 = (...a: string[]) => spawnSync(path.join(根, "node_modules/.bin/tsx"), ["scripts/ent-recon-import.ts", 文, "--as", 管.id, ...a], { cwd: 根, encoding: "utf8", env: { ...process.env, CRM_ENTERPRISE: "1" } });
    const r = 跑("--dry-run", "--detail", 明细);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/要写 1 单 1 格/);
    expect(r.stdout).not.toMatch(/25\.75|编造/);
    expect(JSON.parse(readFileSync(明细, "utf8")).格们[0]).toMatchObject({ 行编号: "o-bing", 新: 25.75 });
    for (const a of [["--write"], ["--undo", "x"], ["--detail", path.join(根, "d.json")]]) expect(跑(...a).status, a[0]).toBe(2);
    expect(await 全库()).toBe(前);
  }, 60_000);
});
