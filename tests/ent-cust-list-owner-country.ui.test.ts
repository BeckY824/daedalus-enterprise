/**
 * 客户列表「负责人」「国家」两列不裁字（UI-1209 U-22 / T-0255，小尾巴 9）：
 *   列宽按真实数据长度定（3703 副本只查长度分布：非公海负责人 2–3 字；国家 2 字占 75%、3 字 5%、4 字 3.6%，更长的是少数）——
 *   负责人放下头像 + 3 字全名，国家放下 3 字（4 字占 3.6%，1280 再放就多出表内横滚，不做）；更长的照「一行 + 省略号 + 悬停」。
 *   1280 / 1366 / 1440（三态没开）默认列：这两列的数据格不被截、表格不内部横滚（差 ≤1）、页面不横滚；
 *   三态开着（1280 本来就内部横滚）只量这两列不被截、记下横滚差，不让它比改前更多。
 *   截断 / 度量类断言以 PR CI 为准（mini 与 CI 字体度量不同）。
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "cust-owner-country", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷过=(window.__刷过||0)+1},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/ImportDrawer$/, "export default function D(){return null}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/pool-claim-actions$|(^\.\/|customers\/)pool-actions$/, `const f=${空跑};export const 放进公海=f,领取=f,分配公海=f,撤销公海=f,退回原因选项=async()=>[];`);
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  stub(/(^\.|\/customers)\/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  stub(/projects\/NewProjectFlow$/, "export default function F(){return null}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/board-fill-action$|\/project-actions$|customer-actions$|customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${空跑};export const 改项目下一步时间=f;
    export const saveCustomer=f,checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,
    assignSalesOwner=f,取全部客户ids=f,bulkFollowStatus=f,撤销改负责人=f,deleteCustomers=f,删除前清点=async()=>({}),客户删除预检=async()=>({ok:true}),转走项目预览of=async()=>({项目数:0,项目:[]}),saveChannel=f,供应商候选=async()=>[];
    export const savePlan=f,deletePlan=f,saveTask=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true}];
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const 行=(i,人,国)=>({id:'c'+i,name:长+i,phone:'+8613800'+String(100000+i),school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',custStatus:'跟进中',salesOwnerId:'me',salesOwnerName:人,createdAt:'2000-01-01T00:00:00.000Z',updatedAt:'2000-01-01T00:00:00.000Z',lastFollowAt:'2000-01-01T00:00:00.000Z',signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null,addrCountry:国,extra:{level:'A'},customerNo:100000+i,pool:null});
    const rows=window.__人国.map((x,i)=>行(i,x[0],x[1]));
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={rows} total={rows.length} page={1} requestedPage="1" pageSize={50} users={users} channels={[]} filters={{phase:'',node:'',...(window.__三态?{triState:''}:{})}} 客户数={rows.length} 企业版 项目概况={{}} 项目看板 三态标={window.__三态?{}:undefined}/>
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", loader: { ".css": "empty" }, alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

// 真实长度分布：负责人 2、3 字；国家 2 字最多、3、4 字；5 字以上少数（不要求放全）
const 人们 = ["小王", "李小明", "张三"];
const 国们 = ["中国", "美国", "新加坡", "阿联酋", "俄罗斯", "日本", "韩国", "德国"];
const 人国 = Array.from({ length: 24 }, (_, i) => [人们[i % 3 === 2 ? 1 : i % 2], 国们[i % 国们.length]]);

for (const 三态 of [false, true]) {
  it(`负责人 3 字全名、国家 3 字在 1280 / 1366 / 1440 不被截${三态 ? "（三态开着）" : "，表格不内部横滚"}`, async () => {
    const 差们: Record<string, number> = {}; const 问题: string[] = [];
    for (const w of [1280, 1366, 1440]) {
      const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
      const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
      try {
        await page.route("http://cust-oc.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}#root{margin-left:220px;padding:22px 26px}</style><div id='root'></div>" }));
        await page.goto("http://cust-oc.test");
        await page.evaluate((x) => Object.assign(window, { __人国: x.人国, __三态: x.三态 }), { 人国, 三态 });
        await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
        await page.addScriptTag({ content: 包 });
        await page.locator("tr.ant-table-row").first().waitFor();
        const 量 = await page.evaluate((列们) => {
          const t = document.querySelector("table") as HTMLElement;
          const ths = [...t.querySelectorAll("th")] as HTMLElement[];
          const 截 = (c: Element) => [c, ...c.querySelectorAll("*")].some((x) => {
            if ((x as HTMLElement).clientWidth <= 0) return false;
            const ov = getComputedStyle(x), hidden = ov.overflowX !== "visible" || ov.textOverflow === "ellipsis";
            if (hidden && (x as HTMLElement).scrollWidth - (x as HTMLElement).clientWidth > 1) return true;
            if (hidden && x.childNodes.length) { const r = document.createRange(); r.selectNodeContents(x); if (r.getBoundingClientRect().width - (x as HTMLElement).clientWidth > 1) return true; }
            return false;
          });
          const 出: Record<string, number[]> = {}, 宽: Record<string, number> = {};
          for (const 列 of 列们) {
            const ci = ths.findIndex((th) => (th.textContent || "").trim() === 列);
            出[列] = []; 宽[列] = ci < 0 ? -1 : ths[ci].offsetWidth;
            [...t.querySelectorAll("tr")].forEach((tr, ri) => {
              const td = tr.children[ci] as HTMLElement | undefined;
              if (ci >= 0 && td && td.tagName === "TD" && td.offsetParent && tr.classList.contains("ant-table-row") && 截(td)) 出[列].push(ri);
            });
          }
          const 诊 = (列: string) => { const ci = ths.findIndex((th) => (th.textContent || "").trim() === 列); const td = t.querySelectorAll("tr.ant-table-row")[1]?.children[ci] as HTMLElement; if (!td) return ""; const g = document.createRange(); g.selectNodeContents(td); return `pad${getComputedStyle(td).paddingLeft}/${getComputedStyle(td).paddingRight} fs${getComputedStyle(td).fontSize} 字${Math.round(g.getBoundingClientRect().width)} 格${td.clientWidth}`; };
          (出 as Record<string, unknown>)["诊"] = [诊("国家"), 诊("负责人")] as unknown;
          const 框 = document.querySelector(".ant-table-content") as HTMLElement;
          return { 出, 宽, 内横滚: framesDiff(框), 页横滚: document.documentElement.scrollWidth - window.innerWidth };
          function framesDiff(f: HTMLElement) { return f.scrollWidth - f.clientWidth; }
        }, ["负责人", "国家"]);
        差们[`${w}`] = 量.内横滚;
        问题.push(`宽${w}: 负责人宽${量.宽["负责人"]}被截${量.出["负责人"].length}行 国家宽${量.宽["国家"]}被截${量.出["国家"].length}行 内横滚${量.内横滚} 页横滚${量.页横滚} 诊${JSON.stringify((量.出 as Record<string, unknown>)["诊"])}`);
        expect.soft(量.页横滚, `宽 ${w} 页面不横滚`).toBeLessThanOrEqual(1);
        // 表内横滚不变多：三态关着三档都不横滚（差 ≤1，和改前一样）；三态开着 1280 改前 84
        expect.soft(量.内横滚, `宽 ${w} 表内横滚`).toBeLessThanOrEqual(三态 && w === 1280 ? 86 : 1); // 三态开着 1280 原本就内横滚 84（本表实量）；12-26 列表白模块加 1px 细边，两侧少 2，记 86，不让它更多
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
    // 被截的行数必须是 0（汇总成一条，失败时一眼看全三档宽）
    expect(问题.filter((x) => !/负责人宽\d+被截0行 国家宽\d+被截0行/.test(x)).join("\n"), "三档宽的实量（宽 / 被截行数 / 内横滚）").toBe("");
  });
}
