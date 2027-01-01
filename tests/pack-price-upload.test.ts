/** 小卡口和飞书零散口（解耦，T-1707）：没装时不出钮、不调包里代码；装着原样转 */
import { afterEach, describe, expect, it, vi } from "vitest";

const 装 = vi.hoisted(() => ({ 开: true }));
const 假 = vi.hoisted(() => ({ 列: vi.fn(), 排: vi.fn(), 记: vi.fn(), 键: vi.fn(), 推: vi.fn(), 凭: vi.fn() }));
vi.mock("@/packs/installed", () => ({ 装着: () => 装.开, 在用: () => 装.开 }));
vi.mock("@/packs/finance/ui/projects/id/finance/PriceJump", () => ({ 去价卡: () => null }));
vi.mock("@/packs/finance/ui/projects/id/finance/PriceLink", () => ({ 去价链: () => null }));
vi.mock("@/packs/finance/ui/projects/id/finance/AskFinance", () => ({ default: () => null }));
vi.mock("@/packs/finance/ui/projects/id/proof-actions", () => ({ 列凭证Action: 假.列 }));
vi.mock("@/packs/finance/ui/projects/id/invoice-handoff", () => ({ 排进发票录入: 假.排 }));
vi.mock("@/packs/feishu/lib/feishu-login", () => ({ 飞书登录凭据: vi.fn() }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 飞书推送开着: 假.推, 推送凭据: 假.凭 }));
vi.mock("@/packs/feishu/lib/feishu-write-mark", () => ({ 写入记号: { getStore: () => ({ 入站id: "x" }) }, 记入站编号: 假.记 }));
vi.mock("@/packs/feishu/lib/feishu-card-key", () => ({ 卡键of: 假.键 }));

import { 去价卡, 去价链 } from "@/packs/price-cards";
import AskFinance from "@/packs/ask-finance-card";
import { 列凭证, 排进发票录入 } from "@/packs/attach-upload";
import { 服务端零散口of } from "@/packs/misc-server-steps";

afterEach(() => { 装.开 = true; vi.clearAllMocks(); });

describe("小卡口", () => {
  it("没装财务：三颗钮不出，传附件不列凭证、不排发票", async () => {
    装.开 = false;
    expect([去价卡({ 话: "x" }), 去价链({ 话: "x" }), AskFinance({ projectId: "p" })]).toEqual([null, null, null]);
    expect(await 列凭证({ paymentId: "p" })).toMatchObject({ ok: false });
    排进发票录入("p", []);
    expect(假.列).not.toHaveBeenCalled(); expect(假.排).not.toHaveBeenCalled();
  });
  it("装着：钮照出，参数原样转", async () => {
    expect(去价卡({ 话: "x", projectId: "p" })?.props).toEqual({ 话: "x", projectId: "p" });
    假.列.mockResolvedValueOnce("回"); expect(await 列凭证({ paymentId: "p" })).toBe("回");
    排进发票录入("p", []); expect(假.排).toHaveBeenCalledWith("p", []);
  });
});

describe("飞书零散口", () => {
  const 卡 = { kind: "add_followup", 现值: 1, 内容: "a" } as never;
  it("没装飞书：推送当关着、不记编号、占位键和平时一个字不差", async () => {
    const 口 = 服务端零散口of(() => false);
    expect([await 口.飞书推送开着(), await 口.推送凭据(), 口.从飞书写入中()]).toEqual([false, null, false]);
    await 口.记入站编号({} as never, "u", "f");
    expect(口.卡键of("u", 卡)).toBe('u:{"kind":"add_followup","内容":"a"}');
    for (const f of [假.记, 假.键, 假.推, 假.凭]) expect(f).not.toHaveBeenCalled();
  });
  it("装着：原样转，记编号出错照抛（写跟进那笔整个退回）", async () => {
    const 口 = 服务端零散口of(() => true);
    expect(口.从飞书写入中()).toBe(true);
    假.记.mockRejectedValueOnce(new Error("这条消息已被另一次点击处理"));
    await expect(口.记入站编号({} as never, "u", "f")).rejects.toThrow("另一次点击");
  });
});
