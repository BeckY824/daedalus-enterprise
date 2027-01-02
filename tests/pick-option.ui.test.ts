/** 下拉选一项的公用函数（tests/helpers/pick-option.ts，T-1725）：90 多份界面用例靠它，假报「选上了」会让它们假绿 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 选到 } from "./helpers/pick-option";

let browser: Browser, bundle: string;
beforeAll(async () => {
  const r = await build({
    stdin: {
      contents: `
        import {createRoot} from "react-dom/client"; import {Select} from "antd";
        const 项 = (停) => ["甲", "乙"].map((v) => ({ value: v, label: v, disabled: 停 }));
        createRoot(document.getElementById("root")).render(<>
          <Select aria-label="停用的" placeholder="甲 / 乙" style={{width:200}} options={项(true)} />
          <Select aria-label="左" placeholder="甲 / 乙" style={{width:200}} options={项(false)} />
          <Select aria-label="右" placeholder="甲 / 乙" style={{width:200}} options={项(false)} />
        </>);`,
      loader: "tsx", resolveDir: process.cwd(),
    },
    bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") },
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  });
  bundle = r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async () => {
  const page = await browser.newPage();
  await page.setContent("<div id='root'></div>");
  await page.addScriptTag({ content: bundle });
  return page;
};

it("占位字里带着要选的字、那一项点不动：要报没选上，不能算选上", async () => {
  const page = await 开();
  await expect(选到(page, page.getByLabel("停用的"), "甲")).rejects.toThrow("没选上");
  await page.close();
}, 60_000);

it("占位字里带着要选的字：真选上；两格同名选项不串；接着改选同一格也对", async () => {
  const page = await 开();
  const 值 = () => page.locator(".ant-select").evaluateAll((们) => 们.map((e) => e.querySelector(".ant-select-placeholder") ? "" : e.textContent));
  await 选到(page, page.getByLabel("左"), "甲");
  expect(await 值()).toEqual(["", "甲", ""]);
  await 选到(page, page.getByLabel("右"), "乙");
  await 选到(page, page.getByLabel("左"), "乙");
  await 选到(page, page.getByLabel("左"), "甲");
  expect(await 值()).toEqual(["", "甲", "乙"]);
  await page.close();
});
