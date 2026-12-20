/**
 * T-0498 项目附件「上传附件」选类型：用真浏览器（playwright）在 390 宽实量。
 *   - 选完文件出清单，没选类型不能传；「全部设为」一键；清单不横滚、按钮高 >= 40
 *   - 混类型落对格（合同 → tag=合同、验收 → tag=验收报告）；回款凭证走 proof-attachments 带 paymentId；发票不发网络请求（交发票卡）
 *   - 一败多成：失败行留着写原因、能重试，成功的不再传；连点提交每个文件只传一次
 *   - 凭证关着 / 没权限：类型里没有「回款凭证」「发票」
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
const 回款们 = [{ id: "pay1", 字: "示例日期 · 1,000" }];
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import { ProjectAttachUpload } from '@/app/(app)/projects/[id]/ProjectAttachUpload';
    window.__render=(p)=>{
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}}>
        <ProjectAttachUpload projectId="p1" 类型们={p.类型们} 回款们={p.回款们} 完成={(x)=>{(window.__done??=[]).push(x)}}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 请求 = { url: string; ct: string };
async function 起(类型们: string[], 失败名 = "", 已存 = false) {
  const 请求们: 请求[] = [];
  const { page, errors } = await 开页(browser, bundle, { 类型们, 回款们 }, 390);
  {
    // 后注册的先匹配：盖过开页自带的「什么都回 HTML」
    await page.route("http://settings.test/api/**", async (r) => {
      const u = r.request().url();
      请求们.push({ url: u, ct: r.request().headers()["content-type"] ?? "" });
      // 已存 = 上次其实存上了、只是回包丢了：读列表能看到这份
      if (已存 && r.request().method() === "GET") return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: [{ id: "a1", name: 失败名, size: Buffer.byteLength("内容-" + 失败名) }] }) });
      if (失败名 && u.includes(encodeURIComponent(失败名))) return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "服务器没接住，请稍后再试" }) });
      await r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "abc12345", name: "x", mime: "text/plain", size: 1 } }) });
    });
  }
  return { page, errors, 请求们 };
}
const 选文件 = (page: Page, 名们: string[]) => page.locator('[data-testid="attach-kind-input"]').setInputFiles(名们.map((name) => ({ name, mimeType: name.endsWith(".pdf") ? "application/pdf" : "text/plain", buffer: Buffer.from("内容-" + name) })));
async function 选类型(page: Page, 行: number, 名: string) {
  await page.locator('[data-testid="attach-kind-row"]').nth(行).locator('[data-testid="attach-kind-type"]').click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: new RegExp(`^${名}$`) }).last().click();
}
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

describe("T-0498 上传附件选类型 · 390 宽", () => {
  it("没选类型不能传；全部设为后能传；清单不横滚、按钮高 >= 40；类型里没有凭证 / 发票（关着）", async () => {
    const { page, errors } = await 起(["合同", "方案", "验收", "其它"]);
    try {
      await 选文件(page, ["一份很长很长很长很长很长很长很长很长很长很长的合同补充协议文件名.pdf", "b.pdf"]);
      await page.locator('[data-testid="attach-kind-row"]').first().waitFor();
      expect(await page.locator('[data-testid="attach-kind-submit"]').isDisabled()).toBe(true);
      expect(await page.locator('[data-testid="attach-kind-need"]').innerText()).toContain("每个文件都要选好类型");
      await page.locator('[data-testid="attach-kind-all"]').click();
      const 选项们 = await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").allInnerTexts();
      expect(选项们).toEqual(["合同", "方案", "验收", "其它"]);
      await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: /^方案$/ }).last().click();
      expect(await page.locator('[data-testid="attach-kind-submit"]').isDisabled()).toBe(false);
      expect(await 不横滚(page), "清单横滚了").toBeLessThanOrEqual(0);
      for (const sel of ['[data-testid="attach-kind-pick"]', '[data-testid="attach-kind-submit"]']) {
        expect((await page.locator(sel).boundingBox())!.height, sel).toBeGreaterThanOrEqual(40);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("混类型落对格；回款凭证带 paymentId；发票不发请求（交发票卡）", async () => {
    const { page, 请求们 } = await 起(["合同", "方案", "验收", "其它", "回款凭证", "发票"]);
    try {
      await 选文件(page, ["a.pdf", "b.pdf", "c.pdf", "d.pdf"]);
      await 选类型(page, 0, "合同"); await 选类型(page, 1, "验收"); await 选类型(page, 2, "回款凭证"); await 选类型(page, 3, "发票");
      // 只有一笔可传回款：自动选上
      expect(await page.locator('[data-testid="attach-kind-pay"]').first().innerText()).toContain("示例日期");
      await page.locator('[data-testid="attach-kind-submit"]').click();
      await page.locator('[data-testid="attach-kind-said"]').waitFor();
      const 项目的 = 请求们.filter((r) => r.url.includes("/api/attachments?")).map((r) => decodeURIComponent(r.url));
      expect(项目的.some((u) => u.includes("name=a.pdf") && u.includes("tag=合同"))).toBe(true);
      expect(项目的.some((u) => u.includes("name=b.pdf") && u.includes("tag=验收报告"))).toBe(true);
      const 凭证的 = 请求们.filter((r) => r.url.includes("/api/proof-attachments"));
      expect(凭证的).toHaveLength(1);
      expect(凭证的[0].url).toContain("paymentId=pay1");
      expect(请求们.some((r) => r.url.includes("d.pdf"))).toBe(false);
      expect(await page.locator('[data-testid="attach-kind-said"]').innerText()).toContain("1 张发票已带到");
      expect(await page.locator('[data-testid="attach-kind-row"]').count()).toBe(0);
    } finally { await page.close(); }
  });

  it("一败多成：失败行写原因能重试，成功的不再传；连点提交每个文件只传一次", async () => {
    const { page, 请求们 } = await 起(["合同", "其它"], "bad.pdf");
    try {
      await 选文件(page, ["ok1.pdf", "bad.pdf", "ok2.pdf"]);
      await page.locator('[data-testid="attach-kind-all"]').click();
      await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: /^其它$/ }).last().click();
      await page.locator('[data-testid="attach-kind-submit"]').dblclick();
      await page.locator('[data-testid="attach-kind-err"]').waitFor().catch(async (e) => { throw new Error(`${e.message}\n${请求们.map((r) => r.url).join("\n")}\n${await page.locator('[data-testid="attach-kind"]').innerText()}`); });
      const 数 = (名: string) => 请求们.filter((r) => r.url.includes(`name=${名}`)).length;
      expect(数("ok1.pdf")).toBe(1); expect(数("ok2.pdf")).toBe(1); expect(数("bad.pdf")).toBe(1);
      // 失败那行一出来别的文件可能还没收完（机器慢时会数到 3 行）：等行数变成 1 再断言
      await expect.poll(() => page.locator('[data-testid="attach-kind-row"]').count()).toBe(1);
      expect(await page.locator('[data-testid="attach-kind-err"]').innerText()).toContain("服务器没接住");
      await page.locator('[data-testid="attach-kind-retry"]').click();
      await page.locator('[data-testid="attach-kind-err"]').waitFor();
      expect(数("bad.pdf")).toBe(2); expect(数("ok1.pdf")).toBe(1);
      expect(await 不横滚(page)).toBeLessThanOrEqual(0);
    } finally { await page.close(); }
  });

  it("重试前先查：上次其实已经存上了就算成功，不再存第二份", async () => {
    const { page, 请求们 } = await 起(["合同", "其它"], "bad.pdf", true);
    try {
      await 选文件(page, ["bad.pdf"]);
      await 选类型(page, 0, "其它");
      await page.locator('[data-testid="attach-kind-submit"]').click();
      await page.locator('[data-testid="attach-kind-err"]').waitFor();
      await page.locator('[data-testid="attach-kind-retry"]').click();
      await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
      expect(请求们.filter((r) => r.url.includes("name=bad.pdf"))).toHaveLength(1);
    } finally { await page.close(); }
  });

  // 真图：重画后大小 / 扩展名都会变；服务端按「实际收到的名和大小」存，第一次存上了但回包丢了
  async function 真图们(page: Page, 件们: { name: string; type: string; 色: string }[]) {
    const 里 = await page.evaluate(async (fs) => {
      const out: { name: string; mimeType: string; b64: string }[] = [];
      for (const f of fs) {
        const c = document.createElement("canvas"); c.width = 300; c.height = 200;
        const g = c.getContext("2d")!; g.fillStyle = f.色; g.fillRect(0, 0, 300, 200); g.fillStyle = "#123"; g.fillRect(20, 20, 90, 60);
        const b = await new Promise<Blob>((ok) => c.toBlob((x) => ok(x!), f.type, 1));
        const buf = new Uint8Array(await b.arrayBuffer()); let s = ""; buf.forEach((v) => (s += String.fromCharCode(v)));
        out.push({ name: f.name, mimeType: f.type, b64: btoa(s) });
      }
      return out;
    }, 件们);
    await page.locator('[data-testid="attach-kind-input"]').setInputFiles(里.map((x) => ({ name: x.name, mimeType: x.mimeType, buffer: Buffer.from(x.b64, "base64") })));
  }
  async function 起真图(丢回包: boolean) {
    const 存了: { name: string; size: number }[] = [];
    const { page } = await 开页(browser, bundle, { 类型们: ["合同", "其它"], 回款们 }, 390);
    let 丢过 = false;
    await page.route("http://settings.test/api/**", async (r) => {
      const req = r.request();
      if (req.method() === "GET") return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: 存了.map((a, i) => ({ id: `a${i}`, ...a })) }) });
      const name = new URL(req.url()).searchParams.get("name")!;
      存了.push({ name, size: req.postDataBuffer()?.length ?? 0 });
      if (丢回包 && !丢过) { 丢过 = true; return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "服务器没接住，请稍后再试" }) }); }
      await r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: { id: "z", name, mime: "image/jpeg", size: 1 } }) });
    });
    return { page, 存了 };
  }
  for (const 件 of [{ name: "p.jpg", type: "image/jpeg" }, { name: "w.webp", type: "image/webp" }]) {
    it(`真图 ${件.type}：第一次已存、回话丢了，重试后仍只有 1 份（重画后名 / 大小都变了也认得）`, async () => {
      const { page, 存了 } = await 起真图(true);
      try {
        await 真图们(page, [{ ...件, 色: "#ccd" }]);
        await 选类型(page, 0, "其它");
        await page.locator('[data-testid="attach-kind-submit"]').click();
        await page.locator('[data-testid="attach-kind-err"]').waitFor();
        await page.locator('[data-testid="attach-kind-retry"]').click();
        await page.locator('[data-testid="attach-kind-row"]').waitFor({ state: "detached" });
        expect(存了).toHaveLength(1);
      } finally { await page.close(); }
    });
  }

  it("真图：两张同名不同内容的图各存一份", async () => {
    const { page, 存了 } = await 起真图(false);
    try {
      await 真图们(page, [{ name: "same.jpg", type: "image/jpeg", 色: "#ccd" }, { name: "same.jpg", type: "image/jpeg", 色: "#d33" }]);
      await 选类型(page, 0, "其它"); await 选类型(page, 1, "其它");
      await page.locator('[data-testid="attach-kind-submit"]').click();
      await page.locator('[data-testid="attach-kind-said"]').waitFor();
      expect(存了).toHaveLength(2);
    } finally { await page.close(); }
  });
});
