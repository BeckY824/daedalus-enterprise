/**
 * 导入历史订单豁免节点必填 · 项目页灰字说明（Even E-735 / E-737）：
 *   - 显示灰字「导入的历史订单，不用补节点必填」
 *   - 一行放不下就省略 + title 悬停看全文
 *   - 独立项目页与客户详情嵌入项目区在 1280 / 390 下都不横滚
 *   - 停在「尾款结算」时点「完成节点」只列出交付结清硬门（尾款结清 / 验收），不列节点必填
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 项目移交桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const 空跑 = "async()=>({ok:true})";

const plugin: Plugin = {
  name: "import-order-exempt-ui",
  setup(b) {
    const stub = (filter: RegExp, code: string) =>
      b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
    stub(/coach-topic-actions$/, "const f=async()=>({ok:true});export const 发主题动作=f,回复主题动作=f,关闭主题动作=f,删主题动作=f,认可回复动作=f,撤回认可动作=f,改一句动作=f;");
    for (const [r, 文] of 项目移交桩) stub(r, 补全动作桩(文, ""));
    stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>\"/projects/p1\";export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,scroll,replace,...p}){return <a {...p}/>}");
    stub(/(^|\/)(TaskForm|PlanForm|ContactForm|ContractForm|CustomerForm|OpportunityForm|AiPanel|StarButton|CustomerPick|NewProjectEntry|ResearchRun|ResearchPerson|EntResearchCard)$/, "export default function Empty(){return null}");
    stub(/(^|\/)ContactLinks$/, "export default function L(p){return <>{p.头?.(null)}{p.children}</>}");
    stub(/research\/ResearchEntry$/, "export const useResearchEntry=()=>false;");
    stub(/research-actions$/, "export const 最近背调=async()=>null,背调价目=async()=>({可用:false,原因:'桩'});");
    stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
    stub(/^\.\/link-actions$/, "export const 关联客户=async()=>({ok:true}),改关联说明=关联客户,取消关联=关联客户;");
    stub(/^\.\/useContactRemoval$/, "export const useContactRemoval=()=>({});export const ContactRemoveInline=()=>null;");
    stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no AI'});");
    stub(/pool-claim-actions$|(^|\/)pool-actions$/, "export const 放进公海=async()=>({ok:false}),领取=放进公海,撤销公海=放进公海,退回原因选项=async()=>[];");
    stub(/(^|\/)tri-state-actions$/, "export const 三态继续持有=async()=>({ok:false,error:\"\"}),三态暂缓回收=三态继续持有,三态让同事结束项目=三态继续持有;");
    stub(/follow-history-actions$/, "export const loadFollowHistory=async()=>({ok:true,rows:[],hasMore:false}),readFollowHistoryRow=async()=>({ok:true,row:null}),loadCustomerFeed=async()=>({ok:true,rows:[],hasMore:false}),readCustomerFeedRow=async()=>({ok:true,row:null});");
    stub(/board-fill-action$|\/project-actions$|customer-check-actions$|project-rule-actions$|project-member-actions$|project-create-actions$|project-verify-actions$|customer-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", 补全动作桩("src/actions/customer-actions.ts", 补全动作桩("src/actions/customer-detail-actions.ts", `const f=${空跑};
      export const patchCustomer=f,转走项目预览of=async()=>({项目数:0,项目:[]}),deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=f;
      export const 项目沟通须知=async()=>({ok:true,能记:false}),记项目沟通Action=async()=>({ok:true,followUpId:'f1'});
      export const 编辑项目=f,改项目沟通=f,改项目节点=f,记完成节点被拦=f,终止项目进程=f,勾项目交付=f,勾项目已开票=f,判项目提成待判定=f,标项目提成已线下结清=f,删除项目=f,放回项目公海=f,领取项目=f,判MQLAction=f,线索初判Action=f,市场复核Action=f,销售终验Action=f,总管理终判Action=f,销售认领Action=f,撤回验证Action=f,改项目画像Action=f,撤回补画像Action=f,删项目沟通=f,加项目组员=f,换项目组员角色=f,移出项目组员=f,切项目金额待核=f,项目放回额度预告=async()=>({会挂起:0,已用:0,审批人:null}),改项目下一步时间=f,读项目客户上一条=async()=>({ok:true,上一条:null});`))));
    stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, `
      export const 改项目节点=async()=>({ok:true,变了:true});
      export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});
      export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,deletePlan=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true}),saveFollowUp=toggleTask,deleteFollowUp=toggleTask;
      export const 转走项目预览of=async()=>({项目数:0,项目:[]}),读同客户上一条=async()=>({ok:true,上一条:null});
      export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
    stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, `const f=${空跑};export const 存项目底价=f,存提成分配=f,更正实际提成=f;`);
    stub(/schedule-actions$|(^|\/)schedule-actions$/, 补全动作桩("src/actions/schedule-actions.ts", `const f=${空跑};export const 改定时分配=f,取消定时分配=f,定时分配现在分=f;`));
    stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=f,删回款=f; export const 手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
    stub(/readonly-card-actions$/, 补全动作桩("src/actions/project-readonly-card-actions.ts", "export const 打开客户只读卡Action=async()=>({ok:false,error:'桩'});"));
    stub(/contract-actions$/, 补全动作桩("src/actions/contract-actions.ts", ""));
    stub(/proof-actions$/, 补全动作桩("src/packs/finance/ui/projects/id/proof-actions.ts", ""));
    stub(/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts", ""));
    stub(/blocker-actions$/, `const f=${空跑};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
    stub(/^\.\.\/relate-actions$/, `const f=${空跑};export const 加关联客户Action=f,改客户身份Action=f,解除关联客户Action=f,加关联联系人Action=f,改联系人角色立场Action=f,解除关联联系人Action=f,搜项目联系人=async()=>[];`);
    stub(/project-only-contact-actions$/, `const f=${空跑};export const 新增仅项目联系人Action=f,改仅项目联系人Action=f;`);
    stub(/favorite-actions$|^\.\.\/\.\.\/favorites$/, `export const 切换项目收藏=async()=>({ok:true,收藏了:true});`);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  },
};

beforeAll(async () => {
  bundle = (await build({
    stdin: {
      contents: `
        import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';import {themeConfig} from '@/lib/theme';
        import CustomerDetail from '@/app/(app)/customers/[id]/CustomerDetail';import ProjectDetail from '@/app/(app)/projects/[id]/ProjectDetail';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
        const root=createRoot(document.getElementById('root'));
        const base=(o={})=>({id:'p1',name:'导入订单项目一',remark:null,amount:50000,currency:'CNY',customer:{id:'a',name:'测试客户甲',school:null},contact:null,
          来源线索:null,原因选项:{回收:[],无效:[]},ownerId:'qa',ownerName:'QA',creatorName:'QA',createdAt:new Date(1799136000000).toISOString(),historyOwners:[],
          phase:'订单',node:'尾款结算',result:null,exceptionReason:null,exceptionCategory:null,pooled:false,能放公海:false,能领取:false,领取不给:null,进公海:null,出口叫法:{},有效沟通差:[],
          nextStepAt:null,回收日:null,expectedDealAt:null,要下一步:false,必填:null,不给推:null,能改节点:true,能转让:true,能删:false,交付只在尾款:true,
          balanceSettled:false,balanceSettledBy:null,balanceSettledAt:null,acceptancePassed:false,acceptancePassedBy:null,acceptancePassedAt:null,
          项目附件:{合同:0,方案:0,验收报告:0,其它:0,只读:false},logs:[],followUps:[],members:[],删前清点:{留痕:0,组员:0,沟通:0},
          企业版:true,能记沟通:true,可改沟通:false,可删沟通:false,提成:null,level:null,项目来源:null,channelId:null,已立项天数:10,渠道们:[],aiEnabled:false,...o});
        const propsOf=(p)=>({p,能改:true,候选:[],在职:[],联系人们:[],角色们:[],类别们:[],卡点:{们:[],能发:false,默认:{类型:'',影响:'',期限天:3},原因们:[]}});
        window.__renderP=(o={})=>flushSync(()=>root.render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div className='shell rail-mini'>{innerWidth>=768&&<nav className='rail' aria-label='主导航'/>}<main className='main app-content' style={{padding:'22px 26px'}}><ProjectDetail {...propsOf(base(o))}/></main></div></BusinessProvider></App></ConfigProvider>));
        window.__renderC=(o={})=>flushSync(()=>root.render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div className='shell rail-mini'>{innerWidth>=768&&<nav className='rail' aria-label='主导航'/>}<main className='main app-content' style={{padding:'22px 26px'}}>
          <CustomerDetail customer={{id:'a',extra:null,name:'测试客户甲',phone:'13800138000',school:null,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'qa',salesOwnerName:'QA',signedAmount:0,updatedAt:new Date(1799568000000).toISOString(),pool:null}}
            contacts={[]} contracts={[]} tasks={[]} plan={null} users={[{id:'qa',name:'QA',email:'qa@x'}]} channels={[]} aiEnabled={false} followUps={[]} followUpsHasMore={false}
            项目们={[{id:'p1',name:'导入订单项目一',phase:'订单',node:'尾款结算',result:null,pooledAt:null,amount:50000,currency:'CNY'}]} 参与项目们={[]} 关联们={[]} 旺旺们={[]}
            跟进去处={[]} 待办计划={[]} 能放公海 新建项目={null} 只读={false} 三态条={null}
            项目数据={{customerId:'a',页签们:[{id:'p1',name:'导入订单项目一',节点:'尾款结算',阶段:'订单',结局:null}],锁数:0,当前:propsOf(base(o))}}/>
        </main></div></BusinessProvider></App></ConfigProvider>));
      `,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "iife",
    jsx: "automatic",
    alias: { "@": path.resolve("src") },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [plugin],
    logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => { await browser?.close(); });

async function open(width: number, fn: "__renderP" | "__renderC", o: Record<string, unknown>) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://exempt.test/**", (r) =>
    r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }),
  );
  await page.goto("http://exempt.test/projects/p1");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([name, opts]) => (window as unknown as Record<string, (x: unknown) => void>)[name](opts), [fn, o] as const);
  return { page, errors, close: () => page.close() };
}

async function checkNote(page: Page) {
  const el = page.getByTestId("proj-import-order-exempt");
  await el.waitFor();
  expect(await el.textContent()).toBe("导入的历史订单，不用补节点必填");
  // 不挂原生 title（方案 C 守卫：原生 title 只许减）；一行省略号被截时由全站 TruncTip 悬停显示全文
  expect(await el.getAttribute("title")).toBeNull();
  const m = await el.evaluate((node) => {
    const cs = getComputedStyle(node);
    const rootCs = getComputedStyle(document.documentElement);
    return {
      overflow: cs.overflow,
      textOverflow: cs.textOverflow,
      whiteSpace: cs.whiteSpace,
      color: cs.color,
      muted: rootCs.getPropertyValue("--text-muted").trim(),
      rectH: node.getBoundingClientRect().height,
      docW: document.documentElement.scrollWidth,
      winW: window.innerWidth,
    };
  });
  expect(m.overflow).toBe("hidden");
  expect(m.textOverflow).toBe("ellipsis");
  expect(m.whiteSpace).toBe("nowrap");
  expect(m.rectH).toBeLessThanOrEqual(24);
  expect(m.docW).toBeLessThanOrEqual(m.winW);
}

it.each([1280, 390])("独立项目页 %ipx：导入订单显示一行灰字说明 + title 悬停、不横滚；尾款结算点完成只看硬门", async (w) => {
  const { page, errors, close } = await open(w, "__renderP", { 导入订单豁免: true });
  try {
    await checkNote(page);
    await page.getByRole("button", { name: "完成节点" }).click();
    const dlg = page.getByRole("dialog", { name: /完成节点/ });
    await dlg.waitFor();
    expect(await dlg.getByText("尾款结清").count()).toBeGreaterThan(0);
    expect(await dlg.getByText("验收通过").count()).toBeGreaterThan(0);
    expect(await dlg.getByText("备货状态").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

it.each([1280, 390])("客户详情嵌入项目区 %ipx：显示一行灰字说明 + title 悬停、不横滚", async (w) => {
  const { page, errors, close } = await open(w, "__renderC", { 导入订单豁免: true });
  try {
    await checkNote(page);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

it("极窄容器（200px）时单行省略号不折行、不撑宽", async () => {
  const { page, errors, close } = await open(390, "__renderP", { 导入订单豁免: true });
  try {
    const el = page.getByTestId("proj-import-order-exempt");
    await el.waitFor();
    const 溢出省略 = await el.evaluate((node) => {
      (node.parentElement as HTMLElement).style.width = "100px";
      return {
        scrollW: node.scrollWidth,
        clientW: node.clientWidth,
        h: node.getBoundingClientRect().height,
      };
    });
    expect(溢出省略.scrollW).toBeGreaterThan(溢出省略.clientW);
    expect(溢出省略.h).toBeLessThanOrEqual(24);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});

it("非豁免项目不显示导入历史订单灰字说明", async () => {
  const { page, errors, close } = await open(1280, "__renderP", {});
  try {
    await page.getByRole("button", { name: "完成节点" }).waitFor();
    expect(await page.getByTestId("proj-import-order-exempt").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await close();
  }
});
