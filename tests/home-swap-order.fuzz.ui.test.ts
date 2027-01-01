/**
 * 首页 AI 一次出几张卡：客户一起换，随机顺序操作（T-0411 审查，写法照 feishu-card-order.fuzz.test.ts）。
 *
 * 真 ProposalBatch + ProposalCard + ProposalCandidates 在浏览器里跑，服务端动作换成页面里的假服务：每次取候选 / 取现值 / 取项目 / 写入都排进一个队，
 * 由随机动作决定哪一个先回（慢的、乱序的都在里面）。一串随机动作：点某张卡换成某位、点「只换这一张」、勾 / 去勾、点确认、⌘↵、撤销、放行队里某一个。
 * 点的是真按钮：按钮灰着就点不动（所以改成「在途时置灰」和「在途时作废」两种修法都能过）。每一步、每次写入查：
 *   ① 写进去的客户 = 按人点的顺序推出来的那位（换一张：换之前同一位、还没确认、最初同一位的跟着换；「只换这一张」：跟着换的回到换之前）；
 *   ② 写进去那一刻清单行上写着的就是这位；③ 记沟通卡换了人：新那位的项目没取回来不许写；
 *   ④ 说明句「N 张卡一起换了」的 N = 真换到的张数；⑤ 都取回来之后没确认的卡还点得动（不许一直灰）；⑥ 已确认的卡撤销回来，客户不许自己变。
 *
 * 平常跑 12 个种子 × 24 步；长测：FUZZ_SEEDS=300 FUZZ_ALL=1 npx vitest run tests/home-swap-order.fuzz.ui.test.ts（≤60 秒）。
 * FUZZ_SEED=种子 只跑那一个；FUZZ_ONLY=①③ 只查这几样。挂了：报错里有种子和删到最短的动作序列。
 * 数据全是编造的，时间用固定值，不连库。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

const 种子数 = Number(process.env.FUZZ_SEEDS ?? 12);
const 步数 = Number(process.env.FUZZ_STEPS ?? 24);
const 全跑 = process.env.FUZZ_ALL === "1";
const 只查 = process.env.FUZZ_ONLY ?? "①②③④⑤⑥⑧";
/** 挂过的种子：修好后把当时红的种子加进来当回归用例 */
const 固定种子: number[] = [459303]; // T-0411：点的那张还在取现值，别的卡先写给了原来那位

type 动作 = { 做: "换"; 卡: number; 位: number } | { 做: "只换" } | { 做: "勾"; 卡: number } | { 做: "确认" } | { 做: "键" } | { 做: "撤" } | { 做: "放"; 几: number } | { 做: "全放" };
type 局 = { 卡们: { kind: string; 客: string; 候选败?: boolean }[]; 动作: 动作[]; 只查: string; /** 改状态的卡换过去都取不到现值（新那位在公海） */ 现值败?: boolean };

function 随机(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function 出局(seed: number): 局 {
  const r = 随机(seed), 整 = (n: number) => Math.floor(r() * n);
  const 种 = ["add_followup", "add_plan", "set_status"];
  const 卡们 = Array.from({ length: 2 + 整(3) }, () => ({ kind: 种[整(3)], 客: r() < 0.8 ? "c1" : ["d1", "z9"][整(2)], ...(r() < 0.06 ? { 候选败: true } : {}) }));
  const 动作们: 动作[] = r() < 0.75 ? [{ 做: "全放" }] : [];
  for (let i = 0; i < 步数; i++) {
    const x = r();
    动作们.push(x < 0.3 ? { 做: "换", 卡: 整(卡们.length), 位: 整(3) } : x < 0.4 ? { 做: "只换" } : x < 0.48 ? { 做: "勾", 卡: 整(卡们.length) } : x < 0.56 ? { 做: "确认" } : x < 0.6 ? { 做: "键" } : x < 0.66 ? { 做: "撤" } : x < 0.9 ? { 做: "放", 几: 整(8) } : { 做: "全放" });
  }
  return { 卡们, 动作: 动作们, 只查, ...(r() < 0.12 ? { 现值败: true } : {}) };
}

const plugin: Plugin = { name: "swap-fuzz", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=(id)=>window.__排('项目',{id});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=(id)=>window.__排('候选',{id});export const 取换人现值=(原,新)=>window.__排('现值',{原,id:新});");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=(p)=>window.__排('写',{p});export const undoProposal=async()=>({ok:true,全退:true});export const 记AI有用=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 图的分类=()=>null,有名片原图=()=>false,取走名片原图=()=>[],记下刚建的=()=>{},忘掉刚建的=()=>{};");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  for (const f of [/(^|\/)RescueKey$/, /project\/AttachEntry$/, /(^|\/)RestoreInvalidKey$/, /customer\/RepeatInquiryKey$/, /(^|\/)DedupeClaimKey$/, /(^|\/)SalesClaimKey$/]) stub(f, "export default function X(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

/** 页面里的那一半：挂组件、假服务、照人点的顺序推应该是谁 */
const 页内 = `
  import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
  import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
  import ProposalBatch from '@/components/ProposalBatch';
  const T=946861200000, iso=new Date(T).toISOString();
  const 组={c1:['c1','c2','c3'],d1:['d1','d2','d3'],z9:['z9']};
  const 号=(id)=>'NO.'+id.toUpperCase();
  /** 假服务回的现值带上目标客户：每位客户各有自己的跟进状态，卡上显示的现值串了别人的会被认出来（⑧） */
  const 假值=(id)=>['初次接触','意向较高','持续跟进'][Number(id.slice(1))-1]??'初次接触';
  const 一下=()=>new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=()=>{c.port1.close();setTimeout(r,0);};c.port2.postMessage(0);});
  /** 人再快也比这慢：让一次点击引出的几层重画都落定 */
  const 歇=async()=>{for(let k=0;k<4;k++)await 一下();};
  let 局号=0;
  window.__跑=async(局)=>{
    const 盒=document.createElement('div');document.body.appendChild(盒);const root=createRoot(盒);
    const 前缀='fz'+(++局号);let 队=[];let 错=null;const 记=(码,话)=>{if(!错&&局.只查.includes(码))错=码+' '+话;};
    const 卡=局.卡们.map((c,i)=>({...c,标:c.客,id:'p'+i,态:'idle',要:c.客,勾:true,项目有:new Set(),候选到:false,亲:null}));
    const 行=(i)=>盒.querySelectorAll('.pbat-row')[i];
    const 行客=(i)=>{const e=行(i).querySelector('[data-testid=pbat-who]');return e?e.textContent:null;};
    const 在途=(i)=>队.some(q=>q.主===i&&q.种!=='写');
    let 最近目标=null;let 末=null; // 最近一次换：{来,前,到,跟:[下标]}
    const 项目次={};
    window.__排=(种,a)=>new Promise((res,rej)=>{
      const q={种,a,res,rej};
      if(种==='写'){
        const i=+a.p.id.slice(1),c=卡[i];q.主=i;看变();
        if(c.标&&a.p.customerId!==c.标)记('①','第'+i+'张写给 '+a.p.customerId+'，行上那位是 '+c.标+' 标签 '+行客(i));
        const t=行客(i);if(t!==null&&!t.includes(号(a.p.customerId))&&!(t.includes('没核对重名')&&!t.includes('NO.')))记('②','第'+i+'张写给 '+a.p.customerId+'，行上写的是 '+t);
        if(c.kind==='add_followup'&&a.p.customerId!==c.客&&!项目到.has(a.p.customerId))记('③','第'+i+'张写给 '+a.p.customerId+' 时这位的项目还没取回来');
        c.态='saving';
      }
      队.push(q);
    });
    const 项目到=new Set();
    const 放=(q)=>{
      队=队.filter(x=>x!==q);const id=q.a.id;
      if(q.种==='候选'){const g=组[id];const 败=q.败;if(败)q.rej(new Error('x'));else q.res(g&&g.length>1?{本人:'星河 · '+号(id),候选:g.slice(1).map(x=>({id:x,文:'星河 · '+号(x)}))}:null);}
      else if(q.种==='现值')q.res(局.现值败?{话:'这位在公海，先领取'}:{值:{followStatus:假值(id)}});
      else if(q.种==='项目'){项目到.add(id);q.res({ok:true,项目们:[{id:'j'+id,name:'项目'+id}],能建项目:true});}
      else if(q.种==='写'){卡[q.主].态='done';q.res({ok:true,message:'ok',...(q.a.p.kind==='add_plan'?{}:{撤销:{kind:q.a.p.kind,customerId:q.a.p.customerId,id:'x'}})});}
    };
    const 表=卡.map(c=>({id:c.id,kind:c.kind,customerId:c.客,customerName:'星河',reason:'x',...(c.kind==='add_followup'?{type:'PHONE',title:'',content:'电话聊了报价和交期',occurredAt:iso}:c.kind==='add_plan'?{subject:'回访',plannedAt:iso,method:'电话'}:{field:'followStatus',to:'意向较高',现值:{followStatus:'初次接触'}})}));
    root.render(<ConfigProvider><App><BusinessProvider value={DEFAULT_BUSINESS}><ProposalBatch proposals={表} 记号前缀={前缀}/></BusinessProvider></App></ConfigProvider>);
    for(let k=0;k<20&&!盒.querySelector('.pbat-row');k++)await 歇();
    await 歇();
    // 首次取候选按卡的顺序排队：认出哪一个是哪张卡的
    {let k=0;const 次=队.filter(q=>q.种==='候选');for(const c of 卡){const q=次[k++];if(q){q.败=!!c.候选败;}}}
    const 全放=async()=>{for(let k=0;k<40;k++){if(!队.length){await 歇();await 歇();if(!队.length)return;}放(队[0]);await 歇();看变();}};
    const 看变=()=>{
      const 变=[];卡.forEach((c,i)=>{if(c.态!=='idle'&&c.态!=='saving'&&c.态!=='done')return;const t=行客(i);if(t===null)return;const m=/NO\\.([A-Z]\\d)/.exec(t);const 谁=m?m[1].toLowerCase():null;if(!谁)return;if(c.标&&c.标!==谁)变.push({i,谁});});
      if(!变.length)return;
      const 说=盒.querySelector('[data-testid=pbat-swap-note]')?.textContent??'';
      for(const {i,谁} of 变){const c=卡[i];
        if(c.态!=='idle')记('①','第'+i+'张已写入 / 在写，却被换成了 '+谁);
        if(最近目标&&谁!==最近目标)记('①','第'+i+'张换成了 '+谁+'，最近点的是 '+最近目标);
        if(c.kind==='set_status'&&队.some(q=>q.种==='现值'))记('⑦','第'+i+'张现值还没回就换了');
        if(c.kind==='add_followup'&&!项目到.has(谁))记('③','第'+i+'张项目没到就换了');}
      if(说.includes('没换')&&变.length)记('⑦','说没换，却换了 '+变.length+' 张');
      const mm=/(\\d+) 张都换成了/.exec(说);if(mm&&+mm[1]!==变.length)记('④','说 '+mm[1]+' 张都换成了，真换到的 '+变.length+' 张');
      if(变.length>1&&new Set(变.map(x=>x.谁)).size>1)记('①','同一刻换到了不同的人');
      for(const {i,谁} of 变)卡[i].标=谁;
    };
    const 看话=()=>{看变();};
    /** ⑧ 改状态的卡行上写着哪位，卡上「现值」就得是那位此刻的（晚回来的、上一次的现值不许留着） */
    const 看现值=()=>{卡.forEach((c,i)=>{if(c.kind!=='set_status'||c.态!=='idle')return;const m=/NO\\.([A-Z]\\d)/.exec(行客(i)||'');if(!m)return;const 谁=m[1].toLowerCase();const 字=(行(i).querySelector('.prop-f-was')?.textContent??'').trim();if(!字.includes(假值(谁)))记('⑧','第'+i+'张行上是 '+谁+'，卡上现值写的是「'+字+'」，该是「'+假值(谁)+'」');});};
    const 做=async(x)=>{
      if(x.做==='放'){if(队.length)放(队[x.几%队.length]);}
      else if(x.做==='全放'){await 全放();看行();看话();}
      else if(x.做==='勾'){const e=行(x.卡)?.querySelector('.ant-checkbox-input');if(e&&!e.disabled){e.click();}}
      else if(x.做==='确认'){盒.querySelector('.pbat>.prop-foot .prop-ok')?.click();} // 清单底下那个确认（范围条里的「N 张一起换」也带 prop-ok 样式，别点到它）
      else if(x.做==='键'){盒.querySelector('.pbat')?.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',metaKey:true,bubbles:true}));}
      else if(x.做==='撤'){const e=[...盒.querySelectorAll('.pbat-done-h .cli-link')].find(b=>b.textContent.startsWith('撤销'));if(e&&!e.disabled){const 前=卡.map(c=>c.态);e.click();await 歇();await 歇();卡.forEach((c,i)=>{if(前[i]==='done'&&c.kind!=='add_plan'){c.态='idle';c.撤过=true;c.候选败=false;}});}}
      else if(x.做==='换'){
        const c=卡[x.卡],到=(组[c.客]??[])[x.位];
        const e=到&&[...(行(x.卡)?.querySelectorAll('[data-testid=prop-cand-pick]')??[])].find(b=>b.textContent.includes(号(到)));
        if(e&&!e.disabled&&c.态==='idle'&&!卡.some(o=>o.态==='saving')){
          if(局.现值败&&c.kind==='set_status'){e.click();await 歇();return;} // 自己都换不过去：谁也不动
          最近目标=到;e.click();await 歇();
          const 钮=盒.querySelector(((x.卡+x.位)%2===0)?'[data-testid=swap-all]':'[data-testid=swap-one]');if(钮&&!钮.disabled)钮.click();
        }
      }
      else if(x.做==='只换'){/* 范围在点候选后选 */}
      await 歇();看变();
    };
    /** 都取回来之后，没确认的卡行上写的要是该是的那位（一张没跟上、停在人亲手点过的那位：不算写错，照它的算） */
    const 看行=()=>{};
    const 迹=[];
    for(const x of 局.动作){迹.push(x);await 做(x);if(错)break;}
    if(!错){
      await 全放();看行();看话();
      看现值();
      // 收尾：停在「选范围」的先点「N 张一起换」收掉；没勾的勾上，再点清单底下的确认，剩下的都要写得成
      {const 选=盒.querySelector('[data-testid=swap-all]');if(选&&!选.disabled){选.click();await 全放();看行();看话();}}
      for(let i=0;i<卡.length;i++){const e=行(i)?.querySelector('.ant-checkbox-input');if(卡[i].态==='idle'&&e&&!e.checked)e.click();}
      await 歇();
      if(卡.some(c=>c.态==='idle')){
        const 钮=盒.querySelector('.pbat>.prop-foot .prop-ok');
        if(!钮||钮.disabled)记('⑤','都取回来了，确认还是灰的：'+(盒.querySelector('.prop-note')?.textContent??''));
        else{钮.click();for(let k=0;k<卡.length+1;k++)await 全放();if(!错&&卡.some(c=>c.态==='idle'))记('⑤','确认了还有没写进去的 '+卡.map(c=>c.态).join(',')+' '+(盒.querySelector('.prop-note')?.textContent??'')+' | '+(盒.querySelector('[data-testid=pbat-swap-note]')?.textContent??'')+' | '+[...盒.querySelectorAll('.pbat-row')].map(r=>r.textContent.slice(0,60)).join(' ; '));}
      }
    }
    root.unmount();盒.remove();
    return 错?{错,到第几步:迹.length}:null;
  };
`;

let browser: Browser, page: Page;
const 页错: string[] = [];
beforeAll(async () => {
  const 码 = (await build({ stdin: { contents: 页内, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
  page = await browser.newPage();
  page.on("pageerror", (e) => 页错.push(String(e)));
  await page.route("http://swap.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'>" }));
  await page.goto("http://swap.test");
  await page.addScriptTag({ content: 码 });
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 跑 = (局: 局) => page.evaluate((j) => (window as never as { __跑: (j: unknown) => Promise<{ 错: string; 到第几步: number } | null> }).__跑(j), 局 as never);
async function 删短(局: 局, 码: string): Promise<局> {
  let 动作们 = 局.动作;
  for (let 段 = Math.ceil(动作们.length / 2); 段 >= 1; 段 = 段 === 1 ? 0 : Math.ceil(段 / 2)) {
    for (let i = 0; i < 动作们.length;) {
      const 试 = [...动作们.slice(0, i), ...动作们.slice(i + 段)];
      if ((await 跑({ ...局, 动作: 试 }))?.错.startsWith(码)) 动作们 = 试; else i += 段;
    }
  }
  return { ...局, 动作: 动作们 };
}
const 说 = (x: 动作) => (x.做 === "换" ? `第${x.卡}张换成第${x.位}位` : x.做 === "勾" ? `勾第${x.卡}张` : x.做 === "放" ? `放行第${x.几}个` : x.做 === "只换" ? "只换这一张" : x.做);

/** 点名的几条顺序（T-0411 审查时由随机顺序找出来、删到最短的） */
const 点名: { 名: string; 卡们: 局["卡们"]; 动作: 动作[]; 现值败?: boolean }[] = [
  { 名: "跟着换的那张（改状态）现值还没取回来就点「只换这一张」：它要留在原来那位，晚回来的现值不许把它换过去",
    卡们: [{ kind: "add_plan", 客: "c1" }, { kind: "set_status", 客: "c1" }], 动作: [{ 做: "全放" }, { 做: "换", 卡: 0, 位: 1 }, { 做: "只换" }, { 做: "全放" }, { 做: "确认" }, { 做: "全放" }] },
  { 名: "连着换快一点：换乙、马上改换丙，跟着换的改状态卡不许停在已经放弃的乙",
    卡们: [{ kind: "add_plan", 客: "c1" }, { kind: "set_status", 客: "c1" }], 动作: [{ 做: "全放" }, { 做: "换", 卡: 0, 位: 1 }, { 做: "换", 卡: 0, 位: 2 }, { 做: "全放" }, { 做: "确认" }, { 做: "全放" }] },
  { 名: "跟着换的那张先确认了，再点「只换这一张」：剩下的还要点得动确认",
    卡们: [{ kind: "add_plan", 客: "c1" }, { kind: "add_followup", 客: "c1" }], 动作: [{ 做: "全放" }, { 做: "换", 卡: 0, 位: 1 }, { 做: "全放" }, { 做: "勾", 卡: 0 }, { 做: "确认" }, { 做: "全放" }, { 做: "只换" }, { 做: "全放" }] },
  { 名: "确认过的沟通卡，别的卡换了人之后再撤销它：它还是原来写的那位",
    卡们: [{ kind: "add_followup", 客: "c1" }, { kind: "add_plan", 客: "c1" }], 动作: [{ 做: "全放" }, { 做: "勾", 卡: 1 }, { 做: "确认" }, { 做: "全放" }, { 做: "换", 卡: 1, 位: 1 }, { 做: "全放" }, { 做: "撤" }, { 做: "全放" }] },
  { 名: "改状态那张：换乙还没回现值、马上改换丙，乙的现值晚回来也不许落到丙上（显示的现值属于现在选的那位）",
    卡们: [{ kind: "add_plan", 客: "c1" }, { kind: "set_status", 客: "c1" }], 动作: [{ 做: "全放" }, { 做: "换", 卡: 1, 位: 1 }, { 做: "换", 卡: 1, 位: 2 }, { 做: "放", 几: 0 }, { 做: "全放" }] },
  { 名: "跟着换的那张没换成（新那位在公海）：说明句不许说 2 张一起换了",
    卡们: [{ kind: "add_plan", 客: "c1" }, { kind: "set_status", 客: "c1" }], 现值败: true, 动作: [{ 做: "全放" }, { 做: "换", 卡: 0, 位: 1 }, { 做: "全放" }] },
  { 名: "跟着换的那张没查到有没有重名、没跟上：说明句不许说 2 张一起换了",
    卡们: [{ kind: "add_plan", 客: "c1" }, { kind: "add_followup", 客: "c1", 候选败: true }], 动作: [{ 做: "全放" }, { 做: "换", 卡: 0, 位: 1 }, { 做: "全放" }] },
  { 名: "点的是改状态那张、它的现值还没回来就把它去勾、确认别的：同一位客户的别的卡不许先写给原来那位",
    卡们: [{ kind: "set_status", 客: "c1" }, { kind: "add_followup", 客: "c1" }], 动作: [{ 做: "全放" }, { 做: "换", 卡: 0, 位: 1 }, { 做: "勾", 卡: 0 }, { 做: "确认" }, { 做: "全放" }] },
  { 名: "记沟通卡的项目第一次还没取回来就换人：新那位的项目取回来之前不许确认",
    卡们: [{ kind: "add_followup", 客: "c1" }, { kind: "add_plan", 客: "c1" }], 动作: [{ 做: "放", 几: 0 }, { 做: "放", 几: 1 }, { 做: "换", 卡: 1, 位: 1 }, { 做: "确认" }] },
];
describe("首页几张卡一起换：点名的顺序", () => {
  for (const { 名, ...局 } of 点名) it(名, async () => { expect((await 跑({ ...局, 只查: "①②③④⑤⑥⑧" }))?.错 ?? null).toBeNull(); });
});

describe("首页几张卡一起换：随机顺序", () => {
  it(`${process.env.FUZZ_SEED ? `种子 ${process.env.FUZZ_SEED}` : `${种子数} 个种子 × ${步数} 步`}`, async () => {
    const 种子们 = process.env.FUZZ_SEED ? [Number(process.env.FUZZ_SEED)] : [...固定种子, ...Array.from({ length: 种子数 }, (_, i) => 1 + i * 7919)];
    const 挂: string[] = [], 计: Record<string, number> = {}; let 删过: Record<string, boolean> = {};
    for (const s of 种子们) {
      const j = 出局(s), r = await 跑(j);
      if (!r) continue;
      const 码 = r.错[0]; 计[码] = (计[码] ?? 0) + 1;
      if (!删过[码]) { 删过 = { ...删过, [码]: true }; const 短 = await 删短(j, 码); const r2 = await 跑(短); 挂.push(`种子 ${s}：${r2?.错}\n  卡：${短.卡们.map((c, i) => `${i}=${c.kind}/${c.客}${c.候选败 ? "/候选取不到" : ""}`).join("，")}\n  动作：${短.动作.map(说).join(" → ")}`); }
      else 挂.push(`种子 ${s}：${r.错}`);
      if (!全跑) break;
    }
    if (页错.length) 挂.push(`页面报错：${页错[0]}`);
    expect(挂, `${JSON.stringify(计)}\n${挂.join("\n")}`).toEqual([]);
  }, 600_000);
});
