/* 1215A-26 静态钉：渠道页三个数的口径字、时间段读地址栏、分段名只在被截时出提示、合并台账最右列靠右。不度量、不依赖今天。 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 档自地址 } from "@/lib/enterprise/channel-dash";

const 读 = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
const 面 = 读("src/app/(app)/channels/ChannelDash.tsx");
const 视图 = 读("src/app/(app)/channels/ChannelsView.tsx");

describe("1215A-26", () => {
  it("档自地址：本月 / 本季 / 全部 / 自定义原样，没写、认不出 = 全部", () => {
    for (const v of ["本月", "本季", "全部", "自定义"]) expect(档自地址(v)).toBe(v);
    for (const v of [null, undefined, "", "乱写", "toString"]) expect(档自地址(v)).toBe("全部");
  });
  it("渠道页读地址栏定初始档；看板切预设写 view（不走服务端），全部去掉 view", () => {
    expect(视图).toContain('档自地址(地址参数.get("view"))');
    // 依据（用户 12-25 一轮审看）：时段钮挪到页头，切档写地址栏的代码在 ChannelsView
    expect(视图).toContain("window.history.replaceState(");
    expect(视图).toContain('q.set("view", v)');
    expect(面).not.toContain("else if (参数.get(\"view\")) 写地址({});");
  });
  it("顶上三个数（总线索 / 有效线索 / 商机）都写了数的是什么", () => {
    expect(面).toContain("按项目创建时间，");
    expect(面).toContain("这段时间新建的线索里，线索验证判了「有效」的条数；「初验无效」「暂未判定」不算");
    expect(面).toContain('标签("商机", `按头一回到商机');
  });
  it("分段名：被截断才出提示", () => {
    expect(面).toContain("function SegName(");
    expect(面).toContain("scrollWidth > e.currentTarget.clientWidth + 1");
  });
  it("合并台账最右列靠右", () => {
    const 台账 = 读("src/app/(app)/settings/MergeLedgerTab.tsx");
    expect(台账).toMatch(/title: "30 天截止"[^}]*align: "right"[^}]*className: "ml-right"/);
    expect(读("src/app/(app)/settings/settings.css")).toContain(".ml-right .ml-cell { text-align: right; }");
  });
});
