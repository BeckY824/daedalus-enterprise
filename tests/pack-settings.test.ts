// @vitest-environment node
/** 设置页的两个口（T-1707）：没装回「能力关着」的值、不碰包里代码；装着原样转调、错误原样抛 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { isValidElement, type ReactElement } from "react";

const 桩 = vi.hoisted(() => Object.fromEntries(["设置页两道拦", "记启用时间", "读费用设置", "读提成比例", "能改提成比例", "能配每人提成比例", "读按人提成数据", "导入后没固定", "测试飞书连接", "读飞书表配置", "存飞书表", "解绑飞书"].map((n) => [n, vi.fn()])));
vi.mock("@/packs/finance/lib/board/settings", () => ({ 设置页两道拦: 桩.设置页两道拦, 记启用时间: 桩.记启用时间 }));
vi.mock("@/packs/finance/lib/fee-settings", () => ({ 读费用设置: 桩.读费用设置 }));
vi.mock("@/packs/finance/lib/commission-db", () => ({ 读提成比例: 桩.读提成比例, 能改提成比例: 桩.能改提成比例, 能配每人提成比例: 桩.能配每人提成比例 }));
vi.mock("@/packs/finance/lib/commission-formula-settings", () => ({ 读按人提成数据: 桩.读按人提成数据 }));
vi.mock("@/packs/finance/lib/import-unfixed", () => ({ 导入后没固定: 桩.导入后没固定 }));
vi.mock("@/packs/feishu/lib/feishu-connect", () => ({ 测试飞书连接: 桩.测试飞书连接, 读飞书表配置: 桩.读飞书表配置, 存飞书表: 桩.存飞书表, 主表们: [{ 槽: "customer" }] }));
vi.mock("@/packs/feishu/lib/feishu-login", () => ({ 解绑飞书: 桩.解绑飞书 }));
vi.mock("@/packs/finance/ui/settings/FinanceRatesTab", () => ({ default: function FinanceRatesTab() { return null; } }));
vi.mock("@/packs/finance/ui/settings/seg/InvoiceMarkers", () => ({ default: function InvoiceMarkersCard() { return null; } }));
vi.mock("@/packs/finance/ui/settings/seg/FinancePeople", () => ({ default: function FinancePeopleCard() { return null; } }));
vi.mock("@/packs/finance/ui/settings/seg/FinanceGateMode", () => ({ default: function FinanceGateMode() { return null; } }));
vi.mock("@/packs/finance/ui/settings/ImportUnfixed", () => ({ default: function ImportUnfixed() { return null; } }));
vi.mock("@/packs/finance/ui/settings/seg/Rates", () => ({ default: function RatesCard() { return null; } }));
vi.mock("@/packs/finance/ui/settings/seg/PerUserRates", () => ({ default: function PerUserRatesCard() { return null; } }));
vi.mock("@/packs/coach/ui/settings/RecordingStarCard", () => ({ default: function RecordingStarCard() { return null; } }));
vi.mock("@/packs/coach/ui/settings/PlaybookReviewersCard", () => ({ default: function PlaybookReviewersCard() { return null; } }));
vi.mock("@/packs/coach/ui/settings/CoachDeskCard", () => ({ default: function CoachDeskCard() { return null; } }));
vi.mock("@/packs/coach/ui/settings/SkillScoreCard", () => ({ default: function SkillScoreCard() { return null; } }));
vi.mock("@/packs/feishu/ui/settings/FeishuConnectCard", () => ({ default: function FeishuConnectCard() { return null; } }));
vi.mock("@/packs/feishu/ui/settings/FeishuPushSwitch", () => ({ default: function FeishuPushSwitch() { return null; } }));

import { 设置口of } from "@/packs/settings-server";
import { 设置卡口of } from "@/packs/settings-cards";

const 关 = () => false;
const 开 = () => true;
beforeEach(() => vi.resetAllMocks());

const 关着的值: [string, unknown][] = [
  ["设置页两道拦", {}], ["读费用设置", undefined], ["读提成比例", null], ["能改提成比例", false], ["能配每人提成比例", false], ["读按人提成数据", null],
  ["记启用时间", undefined], ["导入后没固定", null], ["测试飞书连接", { 步们: [] }], ["读飞书表配置", { appToken: null, 选: { customer: null, contact: null, opportunity: null } }],
  ["存飞书表", { ok: false, error: "这个版本没有接飞书" }], ["解绑飞书", undefined],
];
type 口 = Record<string, (...参: unknown[]) => unknown>;

describe("服务端口", () => {
  it("没装：回关着的值，包里代码一次不调", async () => {
    const 口 = 设置口of(关) as unknown as 口;
    for (const [名, 值] of 关着的值) expect(await 口[名]("甲", "乙"), 名).toEqual(值);
    expect(口.主表们()).toEqual([]);
    for (const [名, f] of Object.entries(桩)) expect(f, 名).not.toHaveBeenCalled();
  });

  it("装着：参数原样转、结果原样回、错误原样抛", async () => {
    const 口 = 设置口of(开) as unknown as 口;
    expect(Object.keys(桩).sort()).toEqual(关着的值.map(([n]) => n).sort());
    for (const [名] of 关着的值) {
      const 值 = { 名 };
      桩[名].mockReturnValueOnce(值);
      const 回 = await 口[名]("甲", "乙");
      if (名 !== "记启用时间" && 名 !== "解绑飞书") expect(回, 名).toBe(值);
      if (!["设置页两道拦", "读费用设置", "读提成比例", "读飞书表配置"].includes(名)) expect(桩[名], 名).toHaveBeenLastCalledWith("甲", "乙");
      const 错 = new Error(名);
      桩[名].mockImplementationOnce(() => { throw 错; });
      await expect((async () => 口[名]("甲", "乙"))(), 名).rejects.toBe(错);
    }
    expect(口.主表们()).toEqual([{ 槽: "customer" }]);
  });
});

describe("卡口", () => {
  const 名们 = ["FinanceRatesTab", "FeeAlgoCard", "InvoiceMarkersCard", "FinancePeopleCard", "FinanceGateMode", "ImportUnfixed", "RatesCard", "PerUserRatesCard", "RecordingStarCard", "PlaybookReviewersCard", "CoachDeskCard", "SkillScoreCard", "FeishuConnectCard", "FeishuPushSwitch"];
  type 卡 = Record<string, (props: object) => ReactElement<{ 记: number }> | null>;
  it("没装渲染为空", () => {
    const 口 = 设置卡口of(关) as unknown as 卡;
    expect(Object.keys(口).sort()).toEqual([...名们].sort());
    for (const 名 of 名们) expect(口[名]({}), 名).toBeNull();
  });
  it("装着原样渲染那张卡", () => {
    const 口 = 设置卡口of(开) as unknown as 卡;
    for (const 名 of 名们) {
      const el = 口[名]({ 记: 1 });
      expect(isValidElement(el) && (el.type as { name: string }).name, 名).toBe(名);
      if (!["RecordingStarCard", "PlaybookReviewersCard", "CoachDeskCard", "SkillScoreCard"].includes(名)) expect(el!.props, 名).toEqual({ 记: 1 });
    }
  });
});
