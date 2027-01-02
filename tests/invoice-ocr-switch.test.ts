/**
 * 发票自动识别的独立开关（enterprise.cap.invoice-ocr，默认关，随「财务管理」）：
 * 判定表、接口 404、发票卡旗、设置里的名字说明、不入场景包。内容全是编造，不写日期。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 发票识别开着 } from "@/lib/project-core/invoice-ocr-switch";
import { 能力表, 新功能默认关, 现状放行新增 } from "@/lib/capability-data";
import { 开关表 } from "@/lib/enterprise/switch-table";
import { 设置项们 } from "@/lib/enterprise/settings-registry";
import { 处理发票识别 } from "@/packs/finance/lib/invoice-ocr/handle";

const ROOT = path.resolve(__dirname, "..");
const 开 = async (财务管理: boolean, 识别: boolean | undefined) => { await 写能力开关("finance-mgmt", 财务管理); await 写能力开关("invoice-ocr", 识别); invalidateSettingsCache(); };

beforeEach(async () => { await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("发票自动识别开关", () => {
  it("停付费停了财务：开关开着，接口也当没有（T-1813）", async () => {
    await 开(true, true);
    vi.doMock("@/lib/auth", () => ({ getCurrentUser: async () => null }));
    const { POST } = await import("@/app/api/invoice/ocr/route");
    const 码 = async () => (await POST(new Request("http://x/api/invoice/ocr", { method: "POST", body: "x" }))).status;
    expect(await 码()).toBe(401);
    vi.stubEnv("CRM_PACKS_PAUSED", "财务");
    expect(await 码()).toBe(404);
  });
  it("没设 = 关；只开识别（财务管理关着）= 关；两个都开 = 开；拨回 = 关", async () => {
    expect(发票识别开着()).toBe(false);
    await 开(false, true); expect(发票识别开着()).toBe(false);
    await 开(true, undefined); expect(发票识别开着()).toBe(false);
    await 开(true, false); expect(发票识别开着()).toBe(false);
    await 开(true, true); expect(发票识别开着()).toBe(true);
    await 开(true, false); expect(发票识别开着()).toBe(false);
  });

  it("接口：财务管理开着但识别没开 = 404；两个都开才往下走（路由接的就是这个开关）", async () => {
    const 路由 = fs.readFileSync(path.join(ROOT, "src/app/api/invoice/ocr/route.ts"), "utf8");
    expect(路由).toContain('开着: () => !包停了("财务") && 发票识别开着()');
    expect(路由).not.toContain("结算开着");
    const 依 = (开着: () => boolean) => ({ 开着, 认人: async () => ({ id: "u" }), 能录: async () => true, 记一次: () => true, 识别依赖: { 认图: async () => [] }, 是太忙: () => false });
    await 开(true, undefined);
    expect((await 处理发票识别(new Request("http://x/api", { method: "POST", body: new Uint8Array([1]) }), 依(发票识别开着))).status).toBe(404);
    await 开(true, true);
    expect((await 处理发票识别(new Request("http://x/api", { method: "POST", body: new Uint8Array([1]) }), 依(发票识别开着))).status).not.toBe(404);
  });

  it("发票卡的旗来自这个开关（proof-card-db 里取，不看别的）", () => {
    expect(fs.readFileSync(path.join(ROOT, "src/packs/finance/lib/proof-card-db.ts"), "utf8")).toContain("识别开: 发票识别开着()");
    expect(fs.readFileSync(path.join(ROOT, "src/packs/finance/ui/projects/id/ProjectInvoiceCard.tsx"), "utf8")).toContain("识别用={数据.识别开}");
  });

  it("登记齐：能力表、默认关、现状放行、开关总览（财务那组，挂在财务管理下）、设置搜索项", () => {
    expect(能力表.发票识别).toBe("invoice-ocr");
    expect(新功能默认关).toContain("invoice-ocr");
    expect(现状放行新增).toContain("invoice-ocr");
    const 项 = 开关表.find((x) => x.k === "invoice_ocr");
    expect(项).toMatchObject({ g: "flow", parent: "finance_mgmt", 名: "发票自动识别", 默认: false });
    expect(项?.what).toBeTruthy(); expect(项?.开后果).toBeTruthy();
    expect(设置项们.some((x) => x.id === "org.switch.invoice_ocr")).toBe(true);
  });
});
