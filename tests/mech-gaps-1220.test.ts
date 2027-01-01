/**
 * T-0646：机制总表里原来没有用例的规则补测。断言按 mech_get 取到的规则原文写，不按代码现状反推。
 * 代码与规则不符的不改代码：用 it.todo 记下来，说明写在 todo 名字里。
 * 全是纯函数 / 源码守门，不碰库、不读真实今天（需要时间的地方用注入）。
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { 订单展示金额含来源 } from "@/lib/project/order-amount";
import { 算提成, 默认提成比例 } from "@/packs/finance/lib/commission";
import { 粘贴开关们, 粘贴开关值of } from "@/lib/enterprise/paste-switches";
import { 能力, 能力表, 授权模式判定, 注入授权读取, 注入开关读取 } from "@/lib/capability";
import type { 授权, 授权状态 } from "@/lib/capability";

const 读源 = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8");

// M-金额-01：订单阶段基准金额 = 结算总额优先，缺则合同金额（看板、数据页、提成共用这一处）
describe("M-金额-01 订单阶段基准：结算优先，缺则合同", () => {
  const 订单 = { phase: "订单", amount: 100, currency: "CNY", contractAmount: 800, contractCurrency: "CNY" };
  it("有结算总额（已确认）→ 用结算，来源「结算」", () => {
    expect(订单展示金额含来源({ ...订单, settleAmount: 900, settleCurrency: "CNY", settleStatus: "已确认" }, true)).toEqual({ 数: 900, 币种: "CNY", 来源: "结算" });
  });
  it("没有结算总额 → 退回合同金额", () => {
    expect(订单展示金额含来源({ ...订单, settleAmount: null, settleCurrency: null, settleStatus: null }, true)).toEqual({ 数: 800, 币种: "CNY", 来源: "合同" });
    expect(订单展示金额含来源(订单, true).来源).toBe("合同");
  });
  it("结算总额是 0 也算填了（不退回合同）", () => {
    expect(订单展示金额含来源({ ...订单, settleAmount: 0, settleCurrency: "CNY", settleStatus: "已确认" }, true).数).toBe(0);
  });
  it.todo("M-金额-01 规则原文只写「结算总额优先」，代码还要求结算状态=已确认且「财务管理」开着；结算「待确认」时代码取合同，规则没写这一档（规则与代码口径待 Even 确认，未改代码）");
});

// M-金额-06：提成总额按底价比例、溢价比例分两段算；销售底价开关
describe("M-金额-06 提成两段", () => {
  it("成交 1500、底价 1000、默认 2% / 30%：底价提成 = 1000×2% = 20，溢价提成 = 500×30% = 150，合计 170", () => {
    expect(算提成(1500, 1000, 默认提成比例)).toMatchObject({ 项目溢价: 500, 底价提成: 20, 溢价提成: 150, 合计: 170 });
  });
  it("每人自己的底价比例 / 溢价比例分别生效", () => {
    expect(算提成(1500, 1000, { 底价比例: 5, 溢价比例: 10 })).toMatchObject({ 底价提成: 50, 溢价提成: 50, 合计: 100 });
  });
  it("成交不高于底价：溢价段为 0，不出负数", () => {
    expect(算提成(1000, 1000, 默认提成比例)).toMatchObject({ 项目溢价: 0, 溢价提成: 0, 底价提成: 20 });
  });
  it.todo("M-金额-06 销售底价开关（关闭只显示结算金额、不显示结算底价）：代码里没有这个开关，关闭时「整单比例」口径见 X-201 未答，未改代码");
});

// M-版本-16：拓普版（全量测试沙箱）标准 + 付费全开，含「财务管理」
describe("M-版本-16 拓普版全开（以试验田授权为机制）", () => {
  const 还原: Array<() => void> = [];
  afterEach(() => { while (还原.length) 还原.pop()!(); delete process.env.CRM_ENTERPRISE; });
  const 试验田: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 试验田: true } as unknown as 授权 };
  it("试验田授权：能力表里每一项含「财务管理」「发票识别」「多合同」都开（开关没设）", () => {
    process.env.CRM_ENTERPRISE = "1";
    还原.push(注入授权读取(() => 试验田));
    还原.push(注入开关读取(() => undefined));
    expect(授权模式判定()).toBe("试验田");
    for (const k of Object.values(能力表)) expect(能力(k), k).toBe(true);
    expect(能力(能力表.财务管理)).toBe(true);
  });
  it.todo("M-版本-16 「拓普版」本身没有代码标识（没有版本名 / 客户名常量），只能靠签发试验田授权实现；12-22 随 T-0485 开、是否已签发为推断、未验证");
});

// P-沟通-20：自动填入字段 / 自动推进两开关默认开；四个开关进设置页开关表
describe("P-沟通-20 四个开关与默认值", () => {
  it("库里没设：自动填入字段、自动推进 = 开；自动写跟进、写入前确认 = 关", () => {
    const 空 = new Map<string, boolean>();
    expect(粘贴开关值of("paste_autofill", 空)).toBe(true);
    expect(粘贴开关值of("paste_autoadvance", 空)).toBe(true);
    expect(粘贴开关值of("paste_direct_write", 空)).toBe(false);
    expect(粘贴开关值of("paste_confirm_first", 空)).toBe(false);
  });
  it("显式关了才关；四个开关都在开关表里", () => {
    expect(粘贴开关值of("paste_autofill", new Map([["home-paste-autofill", false]]))).toBe(false);
    expect(粘贴开关值of("paste_autoadvance", new Map([["home-paste-autoadvance", false]]))).toBe(false);
    const ks = 粘贴开关们.map((x) => x.k);
    for (const k of ["paste_direct_write", "paste_confirm_first", "paste_autofill", "paste_autoadvance"]) expect(ks).toContain(k);
  });
});

// M-公海-80：超时回收开关；三态开着时项目层超时扫描不跑
describe("M-公海-80 超时回收", () => {
  it("客户三态开着时项目超时回收不再跑（项目扫描入口先判三态）", () => {
    // 判法收进 超时回收在跑（T-1174）：入口认它，它里面照旧是「开着，且不是企业版三态开着」
    expect(读源("src/lib/flows/timeout-reclaim.ts")).toMatch(/if \(!超时回收在跑\(规则\)\) \{ 记夜扫没跑\("超时回收"\); return 没扫\(\); \}/);
    expect(读源("src/lib/project-core/timeout.ts")).toMatch(/return 规则\.超时回收\.开 && !\(有规矩\("[^"]+"\) && 规则\.三态\?\.开\);/);
  });
  it.todo("M-公海-80 打开前给影响数（按 60 天口径当天会收回几个、按人、第一天 / 周 / 月累计）：仓库里没有这个数数脚本 / 函数，是总控在正式库副本上手工数，无代码可测");
});

// M-公海-81：本人线索分配 / 接收关着，公海领取各入口都拦
describe("M-公海-81 公海自领入口都过同一道闸", () => {
  it("客户公海领取、项目公海领取都先调 公海自领问题", () => {
    expect(读源("src/app/(app)/customers/pool-actions.ts")).toMatch(/export async function 领取\([\s\S]{0,900}公海自领问题\(me\.id\)/);
    expect(读源("src/app/(app)/projects/actions.ts")).toMatch(/export async function 领取项目[\s\S]{0,400}公海自领问题\(me\.id\)/);
  });
  it.todo("M-公海-81 规则要求覆盖公海领取「所有入口」：查重领取（pool-actions.ts 查重领取）里没有调 公海自领问题（只判了分配方式 / 无效 / 移交中），本人接收关着时能否领到未核实、推断可能漏拦；未改代码");
});

// M-公海-82：冷项目起点 0–9 天摊开
describe("M-公海-82 冷项目起点摊开", () => {
  it.todo("M-公海-82 不在起算挪天名单里的老项目按项目摊开到 0–9 天：规则状态「已定未做、新单待派」，仓库里没有摊开函数，无代码可测");
});

// P-全局-20：正式库写入核数口径
describe("P-全局-20 写入核数口径", () => {
  it("现有写入脚本的 --expect 都是「不等就整批不写」（保守档，见下面 todo）", () => {
    expect(读源("scripts/ent-62k-hide-write.ts")).toContain("不等，整批不写");
  });
  it.todo("P-全局-20 规则①「比约定少 → 照写并列少掉的编号」「②比约定多 → 停下报数」：现有脚本（ent-62k-hide-write 等）用 --expect 严格相等，少于约定也整批不写，没有「少了照写 + 列清单」这一档；是脚本流程、没有共用核数函数，未改代码");
});

// P-界面-81：每人筛选组合与列显示存服务端
describe("P-界面-81 界面偏好存服务端", () => {
  it.todo("P-界面-81 规则状态「已定未做」：现状列显示 / 筛选组合在浏览器 localStorage、列表筛选在 sessionStorage，没有服务端偏好表，无代码可测");
});
