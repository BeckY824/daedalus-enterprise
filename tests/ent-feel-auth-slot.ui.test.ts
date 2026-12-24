/** T-1095：登录、忘记密码的报错位置固定留好——空提交出报错时按钮纹丝不动。1366 和 390 各量一遍。 */
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "auth-slot", setup(b) {
  const stub = (filter: RegExp, contents: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: contents }));
  stub(/^\.\/actions$/, "export const login=async()=>({ok:true});export const 发送重置码=async()=>({ok:true});export const 重置密码=async()=>({ok:true});");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){}});");
  stub(/^\.\/after-login$/, "export const 登录之后=async()=>{};");
  stub(/AuthSide$/, "export default()=>null;");
  stub(/^next\/link$/, "import React from 'react';export default({href,children,...p})=>React.createElement('a',{href,...p},children);");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import Login from '@/app/login/LoginForm';import Forgot from '@/app/forgot/ForgotForm';
    window.__画=(w)=>createRoot(document.getElementById('root')).render(w==='login'?<Login 用邮箱={false} 可找回密码={true}/>:<Forgot/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], loader: { ".css": "empty" }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(页: "login" | "forgot", width: number) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  await page.route("http://slot.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><body><div id='root'></div></body>" }));
  await page.goto(`http://slot.test/${页}`);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((w) => (window as unknown as { __画: (w: string) => void }).__画(w), 页);
  return page;
}

for (const width of [1366, 390]) {
  it(`${width}：登录空提交、只填账号再提交，按钮不动`, async () => {
    const page = await 开("login", width);
    const 钮 = page.locator('button[type="submit"]');
    const 位 = async () => Math.round((await 钮.boundingBox())!.y);
    await 钮.waitFor();
    const 起 = await 位();
    await 钮.click();
    await page.getByRole("alert").filter({ hasText: "请输入用户名" }).waitFor();
    expect(await 位()).toBe(起);
    await page.locator("#auth-account").fill("qa");
    await 钮.click();
    await page.getByRole("alert").filter({ hasText: "请输入密码" }).waitFor();
    await page.waitForTimeout(300);
    expect(await 位()).toBe(起);
    await page.close();
  }, 30_000);

  it(`${width}：找回密码空提交，按钮不动`, async () => {
    const page = await 开("forgot", width);
    const 钮 = page.getByRole("button", { name: "发送验证码" });
    await 钮.waitFor();
    const 起 = Math.round((await 钮.boundingBox())!.y);
    await 钮.click();
    await page.getByText("请填写邮箱").waitFor();
    await page.waitForTimeout(500);
    expect(Math.round((await 钮.boundingBox())!.y)).toBe(起);
    await page.close();
  }, 30_000);
}
