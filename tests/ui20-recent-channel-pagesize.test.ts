import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { 前几个不同的, 标常用 } from "@/packs/channels/lib/channel-recent";
import { 常用的渠道, type 可选渠道 } from "@/components/ChannelPicker";
import { 可用的每页 } from "@/lib/url-filters";

const 渠 = (id: string, extra: Partial<可选渠道> = {}): 可选渠道 => ({ id, name: `渠道${id}`, attr: null, platform: null, active: true, ...extra });
const 读 = (p: string) => fs.readFileSync(p, "utf8");

describe("T-0252 / T-0280 选渠道先显常用前 3", () => {
  it("按新到旧去重取前 3，空的跳过", () => {
    expect(前几个不同的(["a", null, "b", "a", "c", "d", "b"])).toEqual(["a", "b", "c"]);
    expect(前几个不同的([])).toEqual([]);
    expect(前几个不同的(["x", "x"])).toEqual(["x"]);
  });
  it("标常用：清单里没有的 id 不补进去，别的不动", () => {
    const r = 标常用([渠("a"), 渠("b"), 渠("c")], ["c", "zz", "a"]);
    expect(r.map((x) => x.常用序)).toEqual([3, undefined, 1]);
    expect(r).toHaveLength(3);
  });
  it("弹层只摆在用的、按序、最多 3 个；没有常用 = 原样", () => {
    const 们 = [渠("a", { 常用序: 3 }), 渠("b", { 常用序: 1 }), 渠("c", { 常用序: 2, active: false }), 渠("d", { 常用序: 4 }), 渠("e")];
    expect(常用的渠道(们).map((c) => c.id)).toEqual(["b", "a", "d"]);
    expect(常用的渠道([渠("e")])).toEqual([]);
  });
  it("入口：客户页表单料、直接开表单、建档向导都带常用；表单把常用序传给选择器", () => {
    expect(读("src/app/(app)/customers/form-data-action.ts")).toContain("带常用(cs, me.id)");
    expect(读("src/app/(app)/customers/page.tsx")).toContain("带常用(cs, me.id)");
    expect(读("src/app/(app)/projects/new/wizard-data.ts")).toContain("带常用(cs, me.id)");
    expect(读("src/app/(app)/customers/CustomerForm.tsx")).toContain("常用序: c.常用序");
  });
});

describe("T-0278 每页条数记在本机", () => {
  it("记住的条数只认 10–100 的整数", () => {
    for (const v of [10, 20, 100]) expect(可用的每页(v)).toBe(true);
    for (const v of [9, 101, 20.5, "20", null, undefined, NaN]) expect(可用的每页(v)).toBe(false);
  });
  it("客户列表给了记每页键；useUrlFilters 翻页时记、地址没带时恢复", () => {
    expect(读("src/app/(app)/customers/CustomersView.tsx")).toContain('pageSize, undefined, "customers")');
    const s = 读("src/lib/url-filters.ts");
    expect(s).toContain("记下每页(pageSize)");
    expect(s).toContain("!地址带了每页");
  });
});

describe("T-0257 转让弹窗不抢焦点框", () => {
  it("转给的下拉不再 autoFocus", () => {
    expect(读("src/app/(app)/customers/[id]/TransferBox.tsx")).not.toMatch(/autoFocus/);
  });
});

describe("T-0284 最近跟进一句放宽到 300 字", () => {
  it("一句字数 = 300", () => {
    expect(读("src/lib/enterprise/customer-follow-feed.ts")).toContain("export const 一句字数 = 300;");
  });
});
