/** 停付费界面（T-1813 丙）：整页提示条、页面归哪个停着的包 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import PackPausedBar from "@/components/PackPausedBar";
import { 页面停着 } from "@/lib/pack-keys";
import { 停用话 } from "@/lib/packs-off";

let 地址 = "/invoicing";
vi.mock("next/navigation", () => ({ usePathname: () => 地址 }));

const 停 = (v: string) => vi.stubEnv("CRM_PACKS_PAUSED", v);
const 画 = () => renderToStaticMarkup(h(PackPausedBar));

afterEach(() => {
  vi.unstubAllEnvs();
  地址 = "/invoicing";
});

describe("整页提示条", () => {
  it("没停任何包：一个节点都不画", () => {
    停("");
    expect(画()).toBe("");
  });

  it("停财务，打开发票管理：顶上一行提示；放开折行（390 宽不横滚）", () => {
    停("财务");
    const 出 = 画();
    expect(出).toContain(停用话("财务"));
    expect(出.startsWith('<div class="sc-bar-multi">')).toBe(true);
  });

  it("停了又打开：提示没了", () => {
    停("财务");
    expect(画()).not.toBe("");
    停("");
    expect(画()).toBe("");
  });

  it("各包的页归各包；别的页、看板页不提示", () => {
    停("财务,教练,飞书,渠道,看板");
    expect(["/invoicing", "/shipping/1", "/coach-desk", "/script-library", "/feishu-inbox", "/channels/1"].map(页面停着)).toEqual(["财务", "财务", "教练", "教练", "飞书", "渠道"]);
    expect(["/customers", "/overview", "/channels-x"].map(页面停着)).toEqual([undefined, undefined, undefined]);
  });
});
