/**
 * T-1086：手写原因开着时，各框 / 卡的确认、取消钮手机（390）上高 ≥ 44、框不出屏、页面不横滚、写到 3 行确认钮仍点得到；
 * 1366 宽、以及开关关着（点选原因）时，钮高和没有这条样式时一样。虚构数据。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";

const plugin: Plugin = { name: "reason-hit", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const L=React.lazy(f);return (p)=><React.Suspense fallback={null}><L {...p}/></React.Suspense>};"); // 卡里的项目格是懒加载的，照样画出来
  stub(/components\/NavProgress$/, "export const LinkPending=()=>null;export const useNavProgress=()=>({start(){},done(){}});");
  // 服务端动作一律空跑
  b.onResolve({ filter: /(actions|dashboard\/apply|dashboard\/candidates)$/ }, (a) => {
    const 底 = a.path.startsWith("@/") ? path.resolve("src", a.path.slice(2)) : path.resolve(a.resolveDir, a.path);
    const 文 = [`${底}.ts`, `${底}.tsx`].find((f) => fs.existsSync(f));
    return 文 ? { path: 文, namespace: "fixture", pluginData: 补全动作桩(path.relative(process.cwd(), 文), "") } : undefined;
  });
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

let browser: Browser, 包 = "";
beforeAll(async () => {
  包 = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {原因手写Provider} from '@/components/ReasonWriteGate';
    import TransferBox from '@/app/(app)/customers/[id]/TransferBox';import TransferDialog from '@/app/(app)/customers/TransferDialog';
    import GiveUpDialog from '@/app/(app)/projects/[id]/GiveUpDialog';import {EndReasonModal} from '@/app/(app)/projects/[id]/ReasonBoxes';
    import LeadVerifyPanel from '@/app/(app)/projects/[id]/LeadVerifyPanel';import ColdChoiceCard from '@/app/(app)/projects/ColdChoiceCard';
    import ProposalCard from '@/components/ProposalCard';import ProposalBatch from '@/components/ProposalBatch';
    const 门 = {字:10,词:5}, 人们=[{value:'u2',label:'小张'}], 空=()=>{}, 成=async()=>({ok:true});
    const 草稿=(id)=>({id,kind:'lead_verify',customerId:'c1',customerName:'示例客户',reason:'x',targetName:'示例项目'+id,projectId:'p'+id,targetId:'p'+id,步:'初判',判:'无效',说明:'',无效原因:'',下一步时间:'',计划内容:'',手写门槛:门});
    function 结束框({结局}){const [原因,set]=React.useState('');return <EndReasonModal 开 题='结束这个项目' projectId='p1' 结局={结局} 原因选项={{无效:['甲'],丢单:['乙']}} 选的={null} on选={空} 原因={原因} set原因={set} 记在='备注' 框错={null} 忙={false} onCancel={空} 交={async()=>true}/>}
    const 线索=(我能)=><LeadVerifyPanel projectId='p1' 项目名='样例项目' v={{判定:'暂未判定',待:null,无效原因:null,复核结果:null,最终结果:null,终验:null,初判即终判:false,叫法:'暂未验证',我能,能撤回:false,痕:[]}} 无效原因选项={['甲']} 跑={async()=>true} 忙={false} 缺有效沟通话={null} 不给推={null} 线索验证必填={[]}/>;
    const 画法={
      转让:(开)=><TransferBox open 客户名='示例客户' 候选={人们} 标签线={null} 要申请={false} 作废天数={7} 原因选项={开?[]:['甲','乙']} 门槛={开?门:undefined} 取预览={async()=>({项目数:0,项目:[]})} 做={成} onClose={空}/>,
      批量:()=><TransferDialog open onClose={空} 题='把 2 位客户转给' 人们={人们} 原因选项={[]} 门槛={门} 自己='u1' 做={成}/>,
      豁免:()=><GiveUpDialog projectId='p1' 开 次={{原因门槛:门}} 关={空} 成={空}/>,
      终止:()=><结束框 结局='线索流失'/>,
      丢单:()=><结束框 结局='丢单'/>,
      草稿:()=><div className='cli-col'><ProposalCard proposal={草稿('1')}/></div>,
      合并:()=><div className='cli-col'><ProposalBatch proposals={[草稿('1'),草稿('2')]} 记号前缀='t'/></div>,
      退回:()=>线索('销售认领'),
      面板:()=>线索('初判'),
      冷卡:()=><ColdChoiceCard projectId='p1' 阶段='线索' 卡={{天:43,已顺延:0,轮日:'',能继续跟:true,还剩:3,抄总管理:false,能选:true,不能点原因:null,结束后成交天:null}} 原因选项={{回收:['甲'],无效:['乙']}}/>,
    };
    window.__画=(名,开)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><原因手写Provider 门槛={开?门:null}>{画法[名](开)}</原因手写Provider></BusinessProvider></App></ConfigProvider>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

const 样式 = () => 读全局样式() + fs.readFileSync(path.resolve("src/app/(app)/customers/[id]/detail-1210.css"), "utf8");
const 去掉规则 = (s: string) => s.replace(/@media[^\n]*\.ant-modal:has\(\.csq-why[^\n]*\n?/, "");
const 图夹 = path.join(os.homedir(), "CRM/wt/scratch/T-1086-收尾5");

async function 开页(名: string, 开 = true, width = 390, css = 样式()) {
  const page = await browser.newPage({ viewport: { width, height: 844 } }); page.setDefaultTimeout(5000);
  const 错: string[] = []; page.on("pageerror", (e) => 错.push(e.message));
  await page.route("http://hit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://hit.test"); await page.addStyleTag({ content: css }); await page.addScriptTag({ content: 包 });
  await page.evaluate(([n, k]) => (Reflect.get(window, "__画") as (n: string, k: boolean) => void)(n as string, k as boolean), [名, 开] as const);
  return { page, 错 };
}
const 选人 = async (page: Page) => {
  await page.getByRole("dialog").getByLabel("转给谁").click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "小张" }).click();
};
const 弹窗钮 = (page: Page) => page.getByRole("dialog").locator(".ant-modal-footer .ant-btn, .csq-foot .ant-btn");
/** 走到原因格出来为止，回：框、钮们（最后一个是确认） */
async function 走到(page: Page, 名: string) {
  if (名 === "转让" || 名 === "批量") await 选人(page);
  if (名 === "退回") await page.getByTestId("lead-verify-return").click();
  if (名 === "面板") await page.getByTestId("lead-verify-invalid").click();
  if (名 === "冷卡") await page.getByRole("button", { name: "结束项目", exact: true }).click();
  if (名 === "草稿") return { 框: page.locator(".prop"), 钮: page.locator(".prop > .prop-foot > :is(.prop-ok, .prop-no)") };
  if (名 === "合并") {
    await page.locator(".pbat-edit").first().waitFor();
    for (const b of await page.locator(".pbat-edit").all()) if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
    return { 框: page.locator(".cli-col > *").first(), 钮: page.locator(".cli-col > .pbat > .prop-foot > :is(.prop-ok, .prop-no)") };
  }
  if (名 === "冷卡") return { 框: page.locator(".cd-cold-choice"), 钮: page.locator(".cd-cold-choice-write > .ant-btn") };
  return { 框: page.getByRole("dialog"), 钮: 弹窗钮(page) };
}
const 高们 = async (钮: ReturnType<Page["locator"]>) => Promise.all((await 钮.all()).map(async (b) => Math.round((await b.boundingBox())!.height * 10) / 10));
const 三行 = "对方今年没有这块预算了，明年开春再联系看看。\n第二行：本周已经打过两次电话，对方说不考虑。\n第三行：先记下来，以后有新型号再说。";

it.each(["转让", "批量", "豁免", "终止", "丢单", "草稿", "合并", "退回", "面板", "冷卡"])("390 %s：确认 / 取消钮高 ≥44、框不出屏、不横滚、写到 3 行仍点得到", async (名) => {
  const { page, 错 } = await 开页(名);
  try {
    const { 框, 钮 } = await 走到(page, 名);
    const 格 = page.locator(".csq-why-tip").first().locator("..").locator("textarea").first();
    await 格.waitFor();
    for (const t of await page.locator(".csq-why-tip").locator("..").locator("textarea:not([aria-hidden])").all()) await t.fill(三行);
    await page.waitForTimeout(400); // 弹窗进场缩放走完再量
    const 高 = await 高们(钮);
    const r = (await 框.boundingBox())!;
    const 横 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    console.log(`量 ${名}：钮高 ${高.join(" / ")}，框左 ${Math.round(r.x)} 右 ${Math.round(r.x + r.width)}，横滚 ${横}`);
    await page.screenshot({ path: path.join(图夹, `T-1086-${名}-390.png`) });
    expect(高.length).toBe(名 === "冷卡" ? 1 : 2);
    for (const h of 高) expect(h).toBeGreaterThanOrEqual(44);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(390);
    expect(横).toBeLessThanOrEqual(0);
    const 确认 = 名 === "草稿" || 名 === "合并" ? 钮.first() : 钮.last();
    expect(await 确认.isEnabled()).toBe(true);
    await 确认.click({ trial: true });
    expect(错).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it.each([["1366 开着", "转让", true, 1366], ["1366 开着", "草稿", true, 1366], ["390 关着点选", "转让", false, 390]] as const)("%s %s：钮高和没有这条样式时一样", async (_, 名, 开, 宽) => {
  const 量: number[][] = [];
  for (const css of [样式(), 去掉规则(样式())]) {
    const { page } = await 开页(名, 开, 宽, css);
    try {
      const { 钮 } = await 走到(page, 名);
      if (!开) await page.locator(".csq-chip").first().waitFor();
      await 钮.first().waitFor();
      await page.waitForTimeout(400);
      量.push(await 高们(钮));
    } finally { await page.close(); }
  }
  console.log(`量 ${_} ${名}：有规则 ${量[0].join(" / ")}，无规则 ${量[1].join(" / ")}`);
  expect(量[0]).toEqual(量[1]);
}, 60_000);
