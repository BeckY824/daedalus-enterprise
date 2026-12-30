/** 财务界面 × 看别人视角（跟合后修）：写入钮看别人时不摆、看自己时在，看的内容两边都在。只静态渲染，不起浏览器、不碰库 */
import { describe, expect, it, vi } from "vitest";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { 切换视图Provider } from "@/components/ViewAsContext";
import Todo from "@/packs/finance/ui/invoicing/board/Todo";
import InvoiceAskList from "@/packs/finance/ui/invoicing/InvoiceAskList";
import ShipList from "@/packs/finance/ui/shipping/ShipList";
import PreShippedList from "@/packs/finance/ui/projects/pre-shipped/PreShippedList";
import StageCard from "@/packs/finance/ui/projects/id/finance/StageCard";
import RefundCard from "@/packs/finance/ui/projects/id/finance/RefundCard";
import InvoiceAskCard from "@/packs/finance/ui/projects/id/finance/InvoiceAskCard";

const 画 = (组件: unknown, props: object, 看别人: boolean) =>
  renderToStaticMarkup(createElement(切换视图Provider, { value: 看别人 }, createElement(组件 as ComponentType<object>, props)));
const 钮们 = (html: string) => [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]*>/g, "").replace(/\s/g, ""));

const 行 = { id: "r1", projectId: "p1", 客户: "编造客户", 项目: "编造项目", 金额: 100, 币种: "CNY", 提人: "测试甲", 天: 1, 链: "/projects/p1", 能办: true };
const 案例: { 名: string; 组件: unknown; props: object; 写钮: string[]; 内容: string[] }[] = [
  {
    名: "财务待办", 组件: Todo, 写钮: ["确认", "退回", "同意", "办理"], 内容: ["编造项目", "打开"],
    props: { 数据: { 放行: [], 底价: [], 到账: [{ ...行, 凭证: [{ id: "a", name: "回单.png" }], 付款方: "", 到账日: "—" }], 退款: [{ ...行, id: "r2" }], 合同: [{ ...行, id: "r3", 看到的: "待审" }], 开票: [], 取消: [{ ...行, id: "r4" }], 退货: [], 结算: [], 追款人们: [] } },
  },
  {
    名: "开票申请列表", 组件: InvoiceAskList, 写钮: ["退回"], 内容: ["编造抬头", "编造项目"],
    props: { 行: [{ id: "a1", projectId: "p1", 客户: "编造客户", 项目: "编造项目", title: "编造抬头", amount: 100, currency: "CNY", invoiceKind: "普票", taxRate: null, createdAt: "" }] },
  },
  {
    名: "发货待办", 组件: ShipList, 写钮: ["货已备好", "安排", "已发货"], 内容: ["编造货物", "SF-TEST"],
    props: { 备: true, 运: true, 行们: [
      { id: "s1", status: "待备货", content: "编造货物", method: "叫车", version: "1" },
      { id: "s2", status: "已放行", content: "编造货物二", method: "叫车", trackingNo: "SF-TEST", version: "1" },
    ] },
  },
  {
    名: "开通前已发货", 组件: PreShippedList, 写钮: ["开通前已发货"], 内容: ["编造项目"],
    props: { 单们: [{ id: "p1", 项目: "编造项目", 客户: "编造客户", 节点: "生产备货" }] },
  },
  {
    名: "付款阶段卡", 组件: StageCard, 写钮: ["编辑", "改冲抵"], 内容: ["编造首款", "回款"],
    props: { projectId: "p1", 数据: { 能改: true, 能冲: true, 能选多收: false, 追加款欠: [], 币们: [], 段们: [{ id: "d1", name: "编造首款", amount: 100, currency: "CNY", 已冲: 0 }], 回款: [{ id: "k1", 日: "—", amount: 50, currency: "CNY", 冲: [], 已退: 0, 没冲到: 0 }] } },
  },
  {
    名: "退款卡", 组件: RefundCard, 写钮: ["确认退款", "作废", "登记退款"], 内容: ["编造退款原因"],
    props: { projectId: "p1", 数据: { 能登记: true, 可退: [{ currency: "CNY" }], 变更们: [], 退款们: [{ id: "f1", amount: 10, currency: "CNY", kind: "多收", status: "待确认", reason: "编造退款原因", 能确认: true, 能作废: true }] } },
  },
  {
    名: "开票申请卡", 组件: InvoiceAskCard, 写钮: ["撤回", "申请开票"], 内容: ["编造抬头"],
    props: { projectId: "p1", 数据: { 能改意向: true, 能撤: true, 能提: true, 意向: "要票", 默认币: "CNY", 抬头们: [], 付款方们: [], 申请们: [{ id: "a1", status: "待开", title: "编造抬头", invoiceKind: "普票", amount: 100, currency: "CNY", 提醒: [] }] } },
  },
];

describe("财务界面：看别人时收起写入钮", () => {
  for (const { 名, 组件, props, 写钮, 内容 } of 案例) {
    it(名, () => {
      const 本人 = 画(组件, props, false), 别人 = 画(组件, props, true);
      // antd 两个汉字的钮之间会插空格，钮文字已去空白
      for (const 字 of 写钮) {
        expect(钮们(本人).some((x) => x.startsWith(字)), `本人应有「${字}」`).toBe(true);
        expect(钮们(别人).some((x) => x.startsWith(字)), `看别人不应有「${字}」`).toBe(false);
      }
      for (const 字 of 内容) { expect(本人).toContain(字); expect(别人).toContain(字); }
    });
  }
});
