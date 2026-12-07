import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "datalist-col-menu", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Tooltip} from 'antd';
    import DataList from '@/components/DataList';
    const 行=[{id:'a',name:'甲'}];
    const T=(说明,字)=><Tooltip title={说明}><span className="nowrap">{字}</span></Tooltip>;
    const 列=[
      {title:'渠道',key:'name',常驻:true},
      {title:'渠道属性',key:'attr'},
      {title:T('累计成交 ÷ 当前投入','投入产出比'),key:'产出比'},
      {title:<Tooltip title="说明">累计运营天数</Tooltip>,key:'累计运营天数',默认:false},
      {title:<span className="nowrap">有效线索<span tabIndex={0} role="button">?</span></span>,列名:'有效线索',key:'有效线索'},
      {title:<span title="说明">可开票金额</span>,key:'可开票'},
      {title:<></>,key:'空标题列'},
      {title:'',key:'act',常驻:true},
    ];
    createRoot(document.getElementById('root')).render(<App>
      <DataList 页="col-menu-test" 列={列} 行={行} 空库={false} 空态={{title:'空'}} 批量={()=>null}/>
    </App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("「列」菜单每项都是可读文字，不含 [object Object]，JSX 表头的列也有名字", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://list.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://list.test/"); await page.addScriptTag({ content: bundle });
  await page.locator(".ant-table-row").first().waitFor();
  await page.getByRole("button", { name: "选择要显示的列" }).click();
  const 项 = page.locator(".ant-dropdown-menu-item");
  await 项.first().waitFor();
  const 名们 = (await 项.allInnerTexts()).map(s => s.trim());
  expect(名们.join("|")).not.toContain("[object Object]");
  expect(名们.every(s => s.length > 0)).toBe(true);
  expect(名们).toEqual(expect.arrayContaining(["渠道属性", "投入产出比", "累计运营天数", "有效线索", "可开票金额", "空标题列"]));
  expect(await page.locator("body").innerText()).not.toContain("[object Object]");
  expect(errors).toEqual([]);
  await page.close();
});
