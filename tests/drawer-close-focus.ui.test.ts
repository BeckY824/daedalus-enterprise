import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";
/* 面板、弹框关掉要等动画走完才还焦点：这半秒里人已经点了别处，就不许再抢回去（T-1248，真浏览器） */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "close-focus", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const usePathname=()=>'/x';export const useRouter=()=>({refresh(){},push(){}});");
  stub(/changelog-actions$|changelog\/actions$/, "export const 全部更新记录=async()=>({现在:'1',段:[]});");
  stub(/guide-core$/, "export const 引导文案={n:{标题:'引导',说明:'说明'}},跳过文案='跳过',选节点=()=>'n';");
  stub(/guide-video$/, "export const 取引导视频=()=>({标题:'视频',地址:'about:blank'});");
  stub(/use-count-client$/, "export const 记一次使用=()=>{};");
  stub(/guide-actions$/, "export const 跳过引导=async()=>{};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "js", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {Button,Input,Select} from 'antd';
    import SideDrawer from '@/components/kit/SideDrawer';import GuideCard from '@/components/guide/GuideCard';
    function 页(){const [开,set开]=useState(false);const [币,set币]=useState();
      return <div style={{padding:16,display:'grid',gap:12,width:240}}>
        <Button onClick={()=>set开(true)}>开面板</Button>
        <Input aria-label="甲"/><Select aria-label="币种" value={币} onChange={set币} options={[{value:'CNY',label:'人民币'}]}/><Input aria-label="乙"/>
        <SideDrawer title="核对" open={开} onClose={()=>set开(false)}><Button onClick={()=>set开(false)}>先不填</Button></SideDrawer>
        <GuideCard 身份={{}} 事实={{}} 已跳过={[]}/>
      </div>}
    createRoot(document.getElementById('root')).render(<页/>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开页(宽: number) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://cf.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://cf.test/"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  return page;
}
/** 开面板（开它的那颗钮拿着焦点），等开好，再点面板里的钮关掉；关完立刻返回 */
async function 开了又关(page: Page, 开钮 = "开面板", 关钮 = "先不填") {
  await page.getByRole("button", { name: 开钮 }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: 关钮 }).click();
}
const 焦点字 = (page: Page) => page.evaluate(() => document.activeElement?.textContent?.replace(/\s/g, "") ?? "");

for (const 宽 of [1440, 390]) {
  it(`${宽}：关面板后马上点下拉，打得开、选得中`, async () => {
    const page = await 开页(宽);
    await 开了又关(page);
    const 格 = page.getByLabel("币种");
    await 格.click();
    await page.waitForTimeout(900);
    expect(await 格.getAttribute("aria-expanded")).toBe("true");
    await page.locator(".ant-select-item-option", { hasText: "人民币" }).click();
    await page.getByTitle("人民币").first().waitFor();
    await page.close();
  });
  it(`${宽}：关后马上点另一格打字，字全在那一格`, async () => {
    const page = await 开页(宽);
    await 开了又关(page);
    await page.getByLabel("乙").click();
    await page.keyboard.type("1234567890", { delay: 100 });
    expect(await page.getByLabel("乙").inputValue()).toBe("1234567890");
    await page.close();
  });
  it(`${宽}：关后什么都不动，焦点回开面板那颗钮；上一回点过别处不影响下一回`, async () => {
    const page = await 开页(宽);
    await 开了又关(page);
    await page.waitForTimeout(900);
    expect(await 焦点字(page)).toBe("开面板");
    await 开了又关(page);
    await page.getByLabel("甲").click();
    await page.waitForTimeout(900);
    await 开了又关(page);
    await page.waitForTimeout(900);
    expect(await 焦点字(page)).toBe("开面板");
    await page.close();
  });
  it(`${宽}：引导卡的视频面板（自己还焦点的那处）同样`, async () => {
    const page = await 开页(宽);
    const 关 = async () => { await page.getByRole("button", { name: "看 30 秒视频" }).click(); await page.waitForTimeout(500); await page.locator(".ant-drawer-close").click(); };
    await 关();
    await page.waitForTimeout(900);
    expect(await 焦点字(page)).toBe("看30秒视频");
    await 关();
    await page.getByLabel("乙").click();
    await page.keyboard.type("1234567890", { delay: 100 });
    expect(await page.getByLabel("乙").inputValue()).toBe("1234567890");
    await page.close();
  });
}
