/**
 * T-1029：个人资料里的钥匙块、AI 接入页的管理块（真组件打包进 Chromium，动作换成假的）。钥匙明文是编的。
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

const 令牌 = "dcrm_uitest_fake_token_0123456789abcdefghij";

type 库 = { 钥匙: unknown; 开: boolean; 可接: boolean; 有钥匙: boolean; 失败: "" | "回错" | "抛错" };

let browser: Browser;
let 包 = "";

beforeAll(async () => {
  包 = await 打包(`
    import React from "react";
    import { createRoot } from "react-dom/client";
    import { App } from "antd";
    import { 切换视图Provider } from "@/components/ViewAsContext";
    import Key from "@/app/(app)/settings/McpKeyBlock";
    import Admin from "@/app/(app)/settings/McpAdminBlock";
    const root = createRoot(document.getElementById("root"));
    let n = 0;
    window.__render = ({ 块, 视图 }) => root.render(
      <App key={n++}><切换视图Provider value={!!视图}><div style={{ padding: 16 }}>{块 === "admin" ? <Admin /> : <Key />}</div></切换视图Provider></App>
    );
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 假后端：状态放 window.__db，写动作改它、读动作照它回 */
async function 开(块: "key" | "admin", 库: Partial<库> | null, { 视图 = false, width = 1366 } = {}) {
  const 初 = 库 && { 钥匙: null, 开: false, 可接: false, 有钥匙: false, 失败: "", ...库 };
  return 开页(browser, 包, { 块, 视图 }, width, "", (page) => page.addInitScript(({ 初, 令牌 }) => {
    const w = window as unknown as Record<string, unknown> & { __db: 库 | null; __复制: string[] };
    w.__db = 初 as 库 | null;
    w.__复制 = [];
    Object.defineProperty(navigator, "clipboard", { value: { writeText: (t: string) => { w.__复制.push(t); return Promise.resolve(); } } });
    w.__act = async (名: string, a: unknown, b: unknown) => {
      const db = w.__db;
      if (名 === "查我的外部接入") return db && { 钥匙: db.钥匙 };
      if (名 === "查接入管理") return db && { on: db.开, 人: [{ id: "u1", name: "销售甲", 可接: db.可接, 钥匙: db.有钥匙 ? { createdAt: "x", lastUsedAt: null } : null }] };
      if (!db) return { ok: false, error: "没开通" };
      if (db.失败 === "抛错") throw new Error("网断了");
      if (db.失败 === "回错") return { ok: false, error: "假后端说不行" };
      if (名 === "生成我的钥匙") { db.钥匙 = { createdAt: new Date(0).toISOString(), lastUsedAt: null }; return { ok: true, 令牌 }; }
      if (名 === "撤销我的钥匙") db.钥匙 = null;
      if (名 === "设接入总开关") db.开 = a as boolean;
      if (名 === "设可接人") db.可接 = b as boolean;
      return { ok: true };
    };
  }, { 初, 令牌 }));
}

const 按 = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${[...name].join("\\s*")}$`) });
const 全文 = (page: Page) => page.locator("#root").innerText();
const 重开 = (page: Page, 块: "key" | "admin") => page.evaluate((b) => (window as unknown as { __render: (x: unknown) => void }).__render({ 块: b }), 块);
const 调过 = async (page: Page, 名: string) => (await 调用们(page)).filter((c) => c[0] === 名).length;

describe("钥匙块和管理块", () => {
  it("① 没开通：两块整个不出", async () => {
    for (const 块 of ["key", "admin"] as const) {
      const { page, errors } = await 开(块, null);
      await expect.poll(() => 调过(page, 块 === "key" ? "查我的外部接入" : "查接入管理")).toBe(1);
      expect(await page.locator(".mcp-block").count()).toBe(0);
      expect((await 全文(page)).trim()).toBe("");
      expect(errors).toEqual([]);
      await page.close();
    }
  });

  it("② 生成后显示明文一次；收起、重开都没有了，并说清要重新生成", async () => {
    const { page, errors } = await 开("key", {});
    await page.getByText("改密码不影响钥匙，泄露了请撤销").waitFor();
    await 按(page, "生成钥匙").click();
    await page.getByText("只显示这一次").waitFor();
    expect(await 全文(page)).toContain(令牌);
    expect(await 全文(page)).not.toContain("钥匙内容看不到了");
    await 按(page, "记好了，收起").click();
    expect(await 全文(page)).not.toContain(令牌);
    await page.getByText("钥匙内容看不到了，忘了就重新生成").waitFor();
    await 重开(page, "key");
    // 等新页面真的读过一次，不然断言看到的还是旧页面
    await expect.poll(() => 调过(page, "查我的外部接入")).toBe(2);
    await page.getByText("已有钥匙").waitFor();
    expect(await 全文(page)).not.toContain(令牌);
    expect(await 全文(page)).toContain("钥匙内容看不到了，忘了就重新生成");
    expect(errors).toEqual([]);
    await page.close();
  });

  it("③ 重新生成先问；取消就不动旧的，确认才换", async () => {
    const { page, errors } = await 开("key", { 钥匙: { createdAt: "2000-01-01T00:00:00.000Z", lastUsedAt: null } });
    await 按(page, "重新生成").click();
    await page.getByText("旧的马上不能用").waitFor();
    await 按(page, "取消").click();
    await page.getByText("旧的马上不能用").waitFor({ state: "detached" });
    expect(await 调过(page, "生成我的钥匙")).toBe(0);
    expect(await 全文(page)).not.toContain(令牌);
    await 按(page, "重新生成").click();
    await page.locator(".inlc-yes").click();
    await page.getByText("只显示这一次").waitFor();
    expect(await 调过(page, "生成我的钥匙")).toBe(1);
    expect(errors).toEqual([]);
    await page.close();
  });

  it("④ 被撤后说可以重新生成，点了就能生成", async () => {
    const { page, errors } = await 开("key", { 钥匙: "被撤" });
    await page.getByText("你的钥匙已被撤销，可以重新生成").waitFor();
    await 按(page, "生成钥匙").click();
    await page.getByText("只显示这一次").waitFor();
    expect(await 全文(page)).not.toContain("已被撤销");
    expect(errors).toEqual([]);
    await page.close();
  });

  it("⑤ 切换视图：按钮、开关、勾选全灰", async () => {
    const 钥匙 = { createdAt: "2000-01-01T00:00:00.000Z", lastUsedAt: null };
    for (const [库, 名们] of [[{}, ["生成钥匙"]], [{ 钥匙 }, ["重新生成", "撤销钥匙"]]] as const) {
      const { page } = await 开("key", 库, { 视图: true });
      for (const 名 of 名们) expect(await 按(page, 名).isDisabled()).toBe(true);
      await page.close();
    }
    const { page } = await 开("admin", { 开: true, 有钥匙: true }, { 视图: true });
    await page.locator(".mcp-block").waitFor();
    expect(await page.getByRole("switch").isDisabled()).toBe(true);
    expect(await page.getByRole("checkbox").isDisabled()).toBe(true);
    expect(await 按(page, "撤销钥匙").isDisabled()).toBe(true);
    await page.close();
  });

  it("⑥ 开关、勾人没改成：提示原因，界面回到库里的值", async () => {
    for (const [失败, 话] of [["回错", "假后端说不行"], ["抛错", "没改成功"]] as const) {
      const { page, errors } = await 开("admin", { 开: true, 可接: false, 失败 });
      await page.getByRole("switch").click();
      await page.getByText(话).waitFor();
      await expect.poll(() => page.getByRole("switch").isEnabled()).toBe(true);
      expect(await page.getByRole("switch").getAttribute("aria-checked")).toBe("true");
      await page.getByRole("checkbox").click();
      await expect.poll(() => 调过(page, "设可接人")).toBe(1);
      await expect.poll(() => page.getByRole("checkbox").isEnabled()).toBe(true);
      expect(await page.getByRole("checkbox").isChecked()).toBe(false);
      expect(errors).toEqual([]);
      await page.close();
    }
  });

  it("⑦ 390 宽：两块不横滚，命令框能滚、复制点得到", async () => {
    const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);
    const { page, errors } = await 开("key", {}, { width: 390 });
    await 按(page, "生成钥匙").click();
    await page.getByText("只显示这一次").waitFor();
    expect(await 不横滚(page)).toBeLessThanOrEqual(390);
    const 框们 = page.locator(".mcp-cmd code");
    const 各框 = await 框们.evaluateAll((els) => els.map((e) => ({ 超出: e.scrollWidth - e.clientWidth, x: getComputedStyle(e).overflowX, 右: e.getBoundingClientRect().right })));
    expect(各框.length).toBe(4);
    for (const 框 of 各框) {
      expect(框.右).toBeLessThanOrEqual(390);
      if (框.超出 > 0) expect(["auto", "scroll"]).toContain(框.x);
    }
    const 复制键 = page.locator(".mcp-cmd").getByRole("button", { name: /复\s*制/ });
    for (let i = 0; i < 4; i++) {
      const 盒 = (await 复制键.nth(i).boundingBox())!;
      expect(盒.x + 盒.width).toBeLessThanOrEqual(390);
      await 复制键.nth(i).click();
    }
    expect(await page.evaluate(() => (window as unknown as { __复制: string[] }).__复制.length)).toBe(4);
    expect(errors).toEqual([]);
    await page.close();

    const 管 = await 开("admin", { 开: true, 可接: true, 有钥匙: true }, { width: 390 });
    await 按(管.page, "撤销钥匙").click();
    await 管.page.getByText("撤销后 TA 马上不能用").waitFor();
    expect(await 不横滚(管.page)).toBeLessThanOrEqual(390);
    const 盒 = (await 管.page.locator(".inlc-yes").boundingBox())!;
    expect(盒.x + 盒.width).toBeLessThanOrEqual(390);
    expect(管.errors).toEqual([]);
    await 管.page.close();
  });
});
