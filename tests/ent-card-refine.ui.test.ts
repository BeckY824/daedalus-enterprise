import { 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 项目移交桩 } from "./helpers/action-stubs";
/* 卡片改进 · 第一阶段（11-23，原型-卡片改进-20261123「改后」；用户 11-23 定最终外观：现状主题、白页面底 + 白卡）：客户详情三栏在真浏览器里量。
   真 CustomerDetail（RecordView + ProjectZone + 嵌入版 ProjectDetail）+ 真 InlineField + lib/theme + globals.css，只桩掉服务端动作（桩照 ent-cust-detail-merge）。钉的是：
   三栏卡头同一条顶线、都 48；进程卡把项目切换那一行做成卡头（右「完成节点」连体钮、不能收起）；标题 15 · 600、计数 13 灰；
   字段名 13 灰、值 14 主字色、三栏值起点都离卡左 92、超过 5 字的字段名一行省略；收起钮 32 纯图标、触屏点击区 44；
   「本项目 / 这位客户全部」在沟通卡身第一行、高 32、触屏 44；右栏多行字段改的时候标签在上、框占满一行；
   外观只剩一套（11-23 删了换皮主题和底色开关），这些就是默认样子；暗黑跟着 token；项目详情独立页共用的卡一起变、不坏 */
let browser: Browser, bundle: string;
const 空跑 = "async()=>({ok:true})";
const plugin: Plugin = { name: "card-refine", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  // 教练主题（11-17）的动作：服务端那串（prisma、通知）进不了浏览器包
  stub(/coach-topic-actions$/, "const f=async()=>({ok:true});export const 发主题动作=f,回复主题动作=f,关闭主题动作=f,删主题动作=f,认可回复动作=f,撤回认可动作=f,改一句动作=f;");
  for (const [r, 文] of 项目移交桩) stub(r, 补全动作桩(文, ""));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__去=u},replace(u){window.__换=u},prefetch(){}});export const usePathname=()=>\"/customers/a\";export const useSearchParams=()=>new URLSearchParams(window.__sp||'');");
  stub(/^next\/link$/, "export default function L({prefetch,scroll,replace,...p}){return <a {...p}/>}");
  stub(/(^|\/)(TaskForm|PlanForm|ContactForm|ContractForm|CustomerForm|OpportunityForm|AiPanel|StarButton|CustomerPick|NewProjectEntry|ResearchRun|ResearchPerson|EntResearchCard)$/, "export default function Empty(){return null}");
  // 联系人组头和行经 ContactLinks 摆（D3 · 方案 A 的「⋯」在它里面）：桩照样把头和行摆出来，只是不给菜单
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
  // customers/actions（RecordView 的 ../actions）和 projects/actions（ProjectDetail 的 ../actions）都是 ../actions：并成一份桩
  stub(/board-fill-action$|\/project-actions$|project-rule-actions$|project-member-actions$|project-create-actions$|project-verify-actions$|customer-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `const f=${空跑};
    export const 条线撤回转让=async()=>({ok:true});export const patchCustomer=async()=>({ok:true});export const 转走项目预览of=async()=>({项目数:0,项目:[]}),deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=f;
    export const 项目沟通须知=async()=>({ok:true,能记:false}),记项目沟通Action=async()=>({ok:true,followUpId:'f1'});
    export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});
    export const 编辑项目=f,改项目沟通=f,改项目节点=f,记完成节点被拦=f,终止项目进程=f,勾项目交付=f,勾项目已开票=f,判项目提成待判定=f,标项目提成已线下结清=f,删除项目=f,放回项目公海=(...a)=>window.__挂起?new Promise(()=>{}):f(...a),领取项目=f,判MQLAction=f,线索初判Action=f,市场复核Action=f,销售终验Action=f,总管理终判Action=f,销售认领Action=f,撤回验证Action=f,线索代判Action=f,改项目画像Action=f,撤回补画像Action=f,删项目沟通=f,加项目组员=f,换项目组员角色=f,移出项目组员=f,切项目金额待核=f,项目放回额度预告=async()=>({会挂起:0,已用:0,审批人:null});`));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, `
      export const 改项目节点=async()=>({ok:true,变了:true});
    export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});
    export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,deletePlan=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true}),saveFollowUp=toggleTask,deleteFollowUp=toggleTask;
    export const 转走项目预览of=async()=>({项目数:0,项目:[]});
    export const 读同客户上一条=async()=>({ok:true,上一条:null});
    export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
  stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, `const f=${空跑};export const 存项目底价=f,存提成分配=f,更正实际提成=f;`);
  // 定时分配（11-17）改 / 取消 / 现在分：服务端那串（prisma、通知）进不了浏览器包
  stub(/schedule-actions$|(^|\/)schedule-actions$/, 补全动作桩("src/actions/schedule-actions.ts", `const f=${空跑};export const 改定时分配=f,取消定时分配=f,定时分配现在分=f;`));
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=f,删回款=f; export const 手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/readonly-card-actions$/, 补全动作桩("src/actions/project-readonly-card-actions.ts", "export const 打开客户只读卡Action=async()=>({ok:false,error:'桩'});"));
  stub(/contract-actions$/, 补全动作桩("src/actions/contract-actions.ts", ""));
  stub(/proof-actions$/, 补全动作桩("src/packs/finance/ui/projects/id/proof-actions.ts", ""));
  stub(/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts",
    "export const 放弃说明Action=async(id)=>{(window.__问||(window.__问=[])).push(id);return {可:false,话:'你已经在这条线索（这位客户）上记过有效沟通，不能放弃了'}};"));
  stub(/blocker-actions$/, `const f=${空跑};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/^\.\.\/relate-actions$/, `const f=${空跑};export const 加关联客户Action=f,改客户身份Action=f,解除关联客户Action=f,加关联联系人Action=f,改联系人角色立场Action=f,解除关联联系人Action=f,搜项目联系人=async()=>[];`);
  stub(/project-only-contact-actions$/, `const f=${空跑};export const 新增仅项目联系人Action=f,改仅项目联系人Action=f;`);
  stub(/favorite-actions$|^\.\.\/\.\.\/favorites$/, `export const 切换项目收藏=async()=>({ok:true,收藏了:true});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';import {themeConfig} from '@/lib/theme';
    import CustomerDetail from '@/app/(app)/customers/[id]/CustomerDetail';import ProjectDetail from '@/app/(app)/projects/[id]/ProjectDetail';import {项目画像项,字典定义} from '@/lib/biz-core/dict-kinds';import RestrictedCustomerDetail from '@/app/(app)/customers/[id]/RestrictedCustomerDetail';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const root=createRoot(document.getElementById('root'));
    const 人=(id,name,isPrimary)=>({id,name,position:'采购',phone:'1381200000'+id.slice(1),email:null,wechat:null,isPrimary,remark:null,updatedAt:'2026-01-01T00:00:00.000Z'});
    const contacts=[人('c1','王总',true),人('c2','李工',false),人('c3','陈经理',false)];
    // D3：8 位联系人（超长名字、没填名字、超长号码）
    const 八人=[{...人('c1','王总',true),phone:'+86 138-0013-8000 转 1234'},人('c2','李工',false),人('c3','陈经理',false),人('c4','超长联系人名字'.repeat(4),false),{...人('c5','',false),position:null},人('c6','赵六',false),人('c7','钱七',false),{...人('c8','孙八',false),phone:null}];
    const 换负责人=[{at:'2026-09-01T02:00:00.000Z',操作人:'管理员',从:'欧阳某某某某',到:'同事乙',kind:'转让'},{at:'2026-10-01T02:00:00.000Z',操作人:'管理员',从:'同事乙',到:'QA',kind:'转让'}];
    const 客户沟通=Array.from({length:5},(_,i)=>({id:'cf'+i,type:i===0?'OTHER':'PHONE',method:null,title:'',content:'客户全部里的沟通'+i,status:'已完成',duration:null,occurredAt:'2026-10-2'+i+'T02:00:00.000Z',dueAt:null,participants:null,sourceText:null,ownerName:'QA',contactName:null,contactPosition:null,contactId:null,opportunityId:null,updatedAt:'2026-10-20T02:00:00.000Z',项目:{id:i%2?'p2':'p1',名:i%2?'项目二':'项目一'}}));
    const 关联=(主,本)=>({客户们:[],联系人们:本.map(([id,角色,立场])=>({contactId:id,名:id,姓名:id,customerId:'a',角色,立场,主:id===主,看得到:true})),选项:{身份:[],角色:[],立场:[]},上限:30});
    const 项目=(id,name,主,本,x={})=>({id,name,remark:null,amount:860000,currency:'CNY',customer:{id:'a',name:'客户A',school:null},contact:主?{id:主,name:主,position:null}:null,
      来源线索:null,原因选项:{回收:[],无效:[]},ownerId:'qa',ownerName:'QA',creatorName:'QA',createdAt:'2026-10-01T00:00:00.000Z',historyOwners:[],
      phase:'商机',node:'方案报价',result:null,exceptionReason:null,exceptionCategory:null,pooled:false,能放公海:true,能领取:false,领取不给:null,进公海:null,出口叫法:{},有效沟通差:[],
      nextStepAt:null,回收日:null,expectedDealAt:'2026-12-01',要下一步:false,必填:null,不给推:null,能改节点:true,能转让:true,能删:false,
      balanceSettled:false,balanceSettledBy:null,balanceSettledAt:null,acceptancePassed:false,acceptancePassedBy:null,acceptancePassedAt:null,logs:[],
      followUps:[{id:'f-'+id,type:'PHONE',method:null,initiator:null,content:'挂在'+name+'上的沟通',occurredAt:'2026-10-03T02:00:00.000Z',who:'QA',node:'方案报价',版本:'v1',我记的:true,附件:[]}],
      members:[],删前清点:{留痕:0,组员:0,沟通:1},企业版:true,能记沟通:true,可改沟通:false,可删沟通:false,提成:null,level:'A',项目来源:null,channelId:null,已立项天数:3,渠道们:[],aiEnabled:false,
      关联:关联(主,本),...x});
    const 卡点={们:[],能发:false,默认:{类型:'',影响:'',期限天:3},原因们:[]};
    const 当前of=(p,能改=true)=>({p,能改,候选:[{id:'qa',name:'QA',email:'qa@x'},{id:'u2',name:'同事乙',email:'b@x'}],在职:[],联系人们:[],角色们:[],类别们:[],卡点});
    const 长='超长项目名字'.repeat(6);
    const 项目们={
      p1:项目('p1','项目一'+长,'c1',[['c1',['决策人'],null],['c2',['使用方'],'支持']]),
      p2:项目('p2','项目二'+长,'c3',[['c3',['决策人'],null]]),
    };
    const 页签们=[{id:'p1',name:项目们.p1.name,节点:'方案报价',阶段:'商机',结局:null},{id:'p2',name:项目们.p2.name,节点:'需求确认',阶段:'商机',结局:null}];
    // 项目多（审查 #1）：再补 6 个只有页签的项目，一共 8 个
    const 多页签=[...页签们,...Array.from({length:6},(_,i)=>({id:'q'+i,name:'第'+(i+3)+'个项目'+长,节点:i===0?'丢单':'需求确认',阶段:i%2?'订单':'线索',结局:i===0?'丢单':null}))];
    // 导航收成 56 宽的图标栏；名单在 1214 以上摆着（lib/roster.ts 名单门槛，再窄收成抽屉），手机没有导航
    const 名单=<aside className='pane pane-roster'><div className='pane-h'><span className='pane-t'>客户</span></div><div className='pane-rows'>{Array.from({length:20},(_,i)=><div key={i}>客户{i}</div>)}</div></aside>;
    // 项目详情独立页（共用 ProjectFold / ProjectDetail）：同一个项目，摆在 AppShell 那层壳里
    window.__renderP=()=>flushSync(()=>root.render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div className='shell rail-mini'>{innerWidth>=768&&<nav className='rail' aria-label='主导航'/>}<main className='main app-content' style={{padding:'22px 26px'}}><div>
      <ProjectDetail {...当前of({...项目们.p1,画像:{项们:项目画像项.map(x=>({键:x.键,名:字典定义[x.种类].名,多选:x.多选,选项:[...字典定义[x.种类].默认]})),值:{}}})}/>
    </div></main></div></BusinessProvider></App></ConfigProvider>));
    window.__render=(o={})=>{
      window.__sp=o.地址||'';window.__换=undefined;
      const 签=o.空?[]:o.多?(o.末?[...多页签.slice(1),多页签[0]]:多页签):o.单?[页签们[0]]:页签们;
      const 当前=o.空?null:当前of(项目们[o.选||'p1'],!o.只读);
      if(当前&&o.只读) 当前.p={...当前.p,能记沟通:false,能放公海:false,能转让:false,能改节点:false,能删:false,关联:当前.p.关联};
      if(当前&&o.删) 当前.p={...当前.p,能删:true};
      // D4 审查：缺项小块各条落点——项目上的覆盖（必填、线索验证等）+ 画像卡
      if(当前&&o.项目改) 当前.p={...当前.p,...o.项目改,...(o.项目改.带画像?{画像:{项们:项目画像项.map(x=>({键:x.键,名:字典定义[x.种类].名,多选:x.多选,选项:[...字典定义[x.种类].默认]})),值:{}}}:{})};
      // 卡片改进第三阶段：右栏其余卡（回款、交付、项目组、提成、关联客户 / 联系人）都有内容（进程变更 11-24 挪进客户名下的「历史变更」弹窗）
      if(当前&&o.全) 当前.p={...当前.p,phase:'订单',node:'尾款结算',
        备货物流:{备货状态:'已备货',物流状态:{值:'运输中',选项:['运输中','已签收']},物流单号:'SF1234567890'},
        回款们:[{id:'pay1',paidAt:'2026-11-15',currency:'CNY',amount:300000,userId:'qa',createdAt:'2026-11-15T02:00:00.000Z'},{id:'pay2',paidAt:'2026-10-28',currency:'CNY',amount:124500,userId:'qa',createdAt:'2026-10-28T02:00:00.000Z'}],
        members:[{id:'m1',userId:'u2',name:'同事乙',roleId:null,inviteStatus:'JOINED'}],
        提成:{币种:'CNY',成交金额:860000,项目底价:600000,比例:{底价比例:2,溢价比例:30},范围:'不限',单设:null,预估:{成交金额:860000,项目底价:600000,项目溢价:260000,底价提成:12000,溢价提成:78000,合计:90000},实际:null,
          每人:[{userId:'qa',比例:80,金额:72000,组长:true,name:'QA'},{userId:'u2',比例:20,金额:18000,组长:false,name:'同事乙'}],能改:true,能填底价:true,能更正:false,组员:[{userId:'u2',name:'同事乙'}],分配:{u2:20}},
        logs:[{id:'l1',at:'2026-11-01T02:00:00.000Z',who:'QA',from:{phase:'商机',node:'方案报价',result:null},to:{phase:'订单',node:'尾款结算',result:null},reason:null,category:null,kind:'node',transfer:null}],
        关联:{...当前.p.关联,客户们:[{customerId:'a',名:'客户A',全称:'客户A',身份:['最终用户'],主:true,看得到:true,能进详情:true},{customerId:'b',名:'客户B'+长,全称:'',身份:['渠道商','代理商'],主:false,看得到:true,能进详情:true}]}};
      if(当前&&o.领不了) 当前.p={...当前.p,能领取:false,领取不给:'你是原负责人，不能领回'};
      // 教练点评改版 PR1：当前项目的教练主题（能发 = 服务端按 P-教练-11/12/13 算好的），按角色给；只读管理员看得到主题但不能发
      if(当前&&o.点评!==undefined) 当前.教练主题={们:[],能发:o.点评,填写人:{id:'qa',name:'QA',身份:'销售教练'},负责人:{id:'u2',name:'同事乙'},项目名:当前.p.name,当前节点:'方案报价',待回复数:0,冻结:false};
      flushSync(()=>root.render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div className='shell rail-mini'>{innerWidth>=768&&<nav className='rail' aria-label='主导航'/>}{innerWidth>=1214&&名单}<main className='main app-content' style={{padding:'22px 26px'}}><div>
        <CustomerDetail customer={{id:'a',extra:null,name:o.公司名||'客户A',phone:'13800138000',school:null,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'qa',salesOwnerName:'QA',signedAmount:0,updatedAt:'2026-01-01T02:00:00.000Z',pool:null}}
          contacts={o.八人?八人:contacts} {...(o.历史?{换负责人记录:换负责人}:{})} contracts={[]} tasks={[{id:'t1',title:'周五带合同上门',dueAt:'2026-11-13T02:00:00.000Z',done:false}]} plan={null}
          users={[{id:'qa',name:'QA',email:'qa@x'},{id:'u2',name:'同事乙',email:'b@x'}]} channels={[]} aiEnabled={false} followUps={客户沟通} followUpsHasMore={false}
          项目们={签.map(t=>({id:t.id,name:t.name,phase:'商机',node:t.节点,result:null,pooledAt:null,amount:0,currency:'CNY'}))} 参与项目们={[]} 关联们={[]} 旺旺们={[]}
          跟进去处={[{id:'p1',名:'项目一',主:true,结束:false,说明:null,下一步:null,下一步文字:null}]} 待办计划={[]} 能放公海 新建项目={{节点们:['线索验证'],要下一步:false}}
          只读={o.只读?'全':false} {...(o.不能转?{能转让客户:false}:{})} {...(o.不能放?{能放公海:false}:{})}
          三态条={o.提醒?{状态:'沉睡',文字:'满 90 天没有有效沟通，也可以用右上角「客户操作」转让或退回公海',悬停:'满 90 天没有有效沟通',旁注:null,按钮们:[{动作:'继续持有',字:'我还在跟',说明:'顺延 30 天',要理由:false,主:true}]}:null}
          项目数据={o.无区?null:{customerId:'a',页签们:签,锁数:o.锁数??0,当前}}
          {...(o.号码?{号码种类:[{名:'手机',kind:'phone',active:true},{名:'座机',kind:'landline',active:true},{名:'WhatsApp',kind:'whatsapp',active:true}]}:{})}/>
      </div></main></div></BusinessProvider></App></ConfigProvider>));
    };
    // 受限客户详情（只负责项目的人）：同一套项目区 + 嵌入版 ProjectDetail，左栏客户只读卡
    window.__renderR=(o={})=>{
      window.__sp='';
      const 当前=当前of({...项目们.p1,name:'项目一'+长,能删:!!o.删},true);
      flushSync(()=>root.render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div className='shell rail-mini'>{innerWidth>=768&&<nav className='rail' aria-label='主导航'/>}<main className='main app-content' style={{padding:'22px 26px'}}><div>
        <RestrictedCustomerDetail 数据={{客户:{id:'a',name:o.公司名||'客户A'},
          卡:{客户:{name:o.公司名||'客户A',shortName:'A',school:null,customerType:null,customerAttr:null,地区:'',addrDetail:null,website:null},联系人:[{name:'王总',position:'采购',给联系方式:true,phone:'138****0001',email:null,wechat:null,号码们:[]},{name:'李工',position:null,给联系方式:false,phone:null,email:null,wechat:null,号码们:[]}]},
          可改联系人:[],项目区:{customerId:'a',页签们:o.空?[]:o.两个?页签们:[页签们[0]],锁数:0,当前:o.空?null:当前},
          沟通:[{id:'rf1',type:'PHONE',method:null,content:'我项目上的沟通',occurredAt:'2026-10-03T02:00:00.000Z',who:'QA',项目:{id:'p1',名:'项目一'}},{id:'rf2',type:'OTHER',method:null,content:'没填方式的沟通',occurredAt:'2026-10-02T02:00:00.000Z',who:'QA',项目:{id:'p1',名:'项目一'}}],
          待办:{任务:[],计划:[]},号码种类:[],职务选项:[]}}/>
      </div></main></div></BusinessProvider></App></ConfigProvider>));
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 无区?: boolean; 全?: boolean; 项目页?: boolean; 单?: boolean; 多?: boolean; 空?: boolean; 只读?: boolean; 公司名?: string; 暗?: boolean; 字宽加?: number; 项目改?: Record<string, unknown> };
async function 开(width: number, o: 参 = {}, height = 900) {
  const 手机 = width < 768;
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: 手机 });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  const 属 = ` data-mode="${o.暗 ? "dark" : "light"}"`;
  await page.route("http://card-refine.test/**", r => r.fulfill({ contentType: "text/html", body: `<!doctype html><html${属}><meta charset='utf-8'><style>body{margin:0;background:var(--page-bg)}</style><div id='root'></div></html>` }));
  await page.goto("http://card-refine.test/customers/a");
  // 和 layout.tsx 同序：globals → antd-dark → dark（dark.css 只在 data-mode="dark" 下生效，浅色也挂上无妨）
  for (const f of ["globals.css", "antd-dark.css", "dark.css"]) await page.addStyleTag({ content: 读样式文件(f) });
  /* 客户页、项目页自己引的两页样式（时间线是 T-0727 拆出来的；不载时中栏进程卡被时间线工具条顶下去） */
  for (const f of ["../../components/customer/detail-1210", "customers/merge-soft", "projects/[id]/contract-card", "projects/[id]/timeline", "projects/[id]/proof-card", "projects/[id]/fee-card"]) await page.addStyleTag({ content: 读样式文件(`(app)/${f}.css`) });
  // 模拟宽字体（Windows 微软雅黑、macOS 新版苹方比旧版宽几像素）：每个字多 N px，在挂载前注入，量尺也吃得到
  if (o.字宽加) await page.addStyleTag({ content: `*{letter-spacing:${o.字宽加}px !important}` });
  await page.addScriptTag({ content: bundle });
  if (o.项目页) { await page.evaluate(() => (window as unknown as { __renderP: () => void }).__renderP()); await page.locator(".proj-wrap").first().waitFor(); }
  else { await page.evaluate(a => (window as unknown as { __render: (o: object) => void }).__render(a), o as object); await page.locator(o.无区 ? ".rec-col-blocks" : ".rec-zone").first().waitFor(); }
  await page.waitForTimeout(300);
  return { page, errors, close: () => ctx.close() };
}


/** 一个 CSS 变量在页面上的计算值（拿一个临时元素量） */
const 量变量 = (page: Page, v: string, 属 = "color") => page.evaluate(([v, 属]) => { const s = document.createElement("span"); s.style.setProperty(属, `var(${v})`); document.body.append(s); const c = getComputedStyle(s).getPropertyValue(属); s.remove(); return c; }, [v, 属]);
const 框 = async (l: import("playwright").Locator) => { const b = (await l.boundingBox())!; return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
/** 三栏各自第一张卡的卡头：左栏客户资料、中栏进程卡（项目切换那一行）、右栏项目资料 */
const 三卡头 = (page: Page) => Promise.all([
  框(page.locator(".rec-rail-blocks > .proj-fold > .ant-card > .ant-card-head").first()),
  框(page.locator(".cd-proc .proj-stage-bar.has-head")),
  框(page.locator(".cd-side > .proj-fold > .ant-card > .ant-card-head").first()),
]);
/** 字段值离所在卡左边多少（左栏客户资料、右栏项目资料） */
const 值起点 = (page: Page, sel: string) => page.locator(sel).evaluateAll(es => es.filter(e => e.getBoundingClientRect().width > 0).map(e => Math.round(e.getBoundingClientRect().x - e.closest(".ant-card")!.getBoundingClientRect().x)));
const 字 = (page: Page, sel: string) => page.locator(sel).first().evaluate(e => { const s = getComputedStyle(e); return { 号: s.fontSize, 重: s.fontWeight, 色: s.color }; });

it("三栏（1024 / 1280 / 1366）：卡头同一条顶线、都 48；白玻璃卡四边 1px、圆角 12、带 --glass-shadow；卡距 10（--shell-card-gap）；没有横向滚动", async () => {
  for (const [w, o] of [[1024, {}], [1280, {}], [1366, { 单: true }]] as const) {
    const { page, errors, close } = await 开(w, o);
    try {
      const [左, 中, 右] = await 三卡头(page);
      expect([中.y, 右.y], `宽 ${w}：三张卡头顶边同一条线`).toEqual([左.y, 左.y]);
      expect([左.h, 中.h, 右.h], `宽 ${w}`).toEqual([48, 48, 48]);
      const 头高 = await page.locator(".rec-page .proj-fold > .ant-card > .ant-card-head").evaluateAll(es => [...new Set(es.map(e => Math.round(e.getBoundingClientRect().height)))]);
      expect(头高, `宽 ${w}：所有卡头（开着、收着、连体）都 48`).toEqual([48]);
      const 卡们 = await page.locator(".rec-page :is(.proj-fold > .ant-card, .ant-card.cd-proc)").evaluateAll(es => es.map(e => { const s = getComputedStyle(e); return `${s.borderTopWidth} ${s.borderTopLeftRadius} ${s.boxShadow}`; }));
      expect(new Set(卡们), `宽 ${w}`).toEqual(new Set([`1px 12px ${await 量变量(page, "--glass-shadow", "box-shadow")}`])); // 12-26：模块是白玻璃卡
      // 卡距 12：左栏上下两张、中栏进程卡和搜索框、栏与栏
      const 左卡 = page.locator(".rec-rail-blocks > .proj-fold");
      const [a, b] = await Promise.all([框(左卡.nth(0)), 框(左卡.nth(1))]);
      expect(b.y - (a.y + a.h), `宽 ${w}：左栏卡距`).toBe(10);
      const [rail, zone] = await Promise.all([框(page.locator(".rec-rail-blocks > .proj-fold").first()), 框(page.locator(".cd-proc"))]);
      expect(zone.x - (rail.x + rail.w), `宽 ${w}：左栏和项目区`).toBe(10);
      // 中栏、右栏各自滚，栏壳左右多留了画焦点圈的边：量两栏里的卡
      const [mid, side] = await Promise.all([框(page.locator(".cd-proc")), 框(page.locator(".cd-side > .proj-fold").first())]);
      expect(side.x - (mid.x + mid.w), `宽 ${w}：中栏和右栏`).toBe(10);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("进程卡卡头：每个字多 0.5–0.8px（宽字体，1024 一整行约多 15px）时 1024 / 1280 三栏卡头仍一行 48、「完成节点」不折行（项目切换条一行横滑）", async () => {
  for (const [w, 加, 几] of [[1024, 0.5, "单"], [1024, 0.8, "单"], [1024, 0.5, "两"], [1024, 0.5, "多"], [1280, 0.8, "单"], [1280, 0.8, "两"], [1280, 0.8, "多"]] as const) {
    const { page, errors, close } = await 开(w, { 字宽加: 加, 单: 几 === "单", 多: 几 === "多" });
    try {
      const [左, 中, 右] = await 三卡头(page);
      const 说 = `宽 ${w} 字宽 +${加}px ${几}个项目`;
      expect([左.h, 中.h, 右.h], 说).toEqual([48, 48, 48]);
      expect([中.y, 右.y], `${说}：顶线齐`).toEqual([左.y, 左.y]);
      const 头 = page.locator(".cd-proc .proj-stage-bar.has-head");
      const 钮 = await 框(头.locator(".proj-stage-acts"));
      const 头框 = await 框(头);
      expect(Math.abs(钮.y + 钮.h / 2 - (头框.y + 头框.h / 2)), `${说}：完成节点在卡头里竖向居中`).toBeLessThanOrEqual(1);
      expect(await 头.locator(".proj-stage-acts").evaluate(e => e.scrollWidth <= e.clientWidth + 1 && getComputedStyle(e).flexShrink), `${说}：按钮区不收缩`).toBe("0");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 说).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("进程卡卡头：「项目」同模块标题（15 · 600 · --ink）+ 项目切换条（胶囊里项目名 + 阶段小一档、选中墨色未选次文字色，名字一行省略），右边「完成节点」连体钮离卡右 16 + 1px 边；进程卡没有收起钮", async () => {
  for (const 单 of [true, false]) {
    const { page, errors, close } = await 开(1280, { 单 });
    try {
      const 头 = page.locator(".cd-proc .proj-stage-bar.has-head");
      const 卡 = await 框(page.locator(".cd-proc"));
      expect(await 字(page, ".cd-proc .cd-cap")).toEqual({ 号: "15px", 重: "600", 色: await 量变量(page, "--ink") });
      // 和左右两张卡头标题同一档
      expect(await 字(page, ".rec-rail .ant-card-head-title")).toMatchObject({ 号: "15px", 重: "600" });
      expect(await 头.getByRole("tablist", { name: "这位客户的项目" }).getByRole("tab").count()).toBeGreaterThan(0);
      const 名 = 头.locator(".cd-pj-pill .cd-pj-nm").first();
      expect(await 名.evaluate(e => getComputedStyle(e).whiteSpace)).toBe("nowrap");
      // 12-26 字色收回墨色：阶段选中的墨字（--ink，不再是蓝）、未选中的次文字色（--text-muted）
      expect(await 头.locator(".cd-pj-pill.on .cd-pj-st").evaluate(e => getComputedStyle(e).color)).toBe(await 量变量(page, "--ink"));
      if (!单) expect(await 头.locator(".cd-pj-pill:not(.on) .cd-pj-st").first().evaluate(e => getComputedStyle(e).color)).toBe(await 量变量(page, "--text-muted"));
      const 钮 = await 框(头.locator(".proj-stage-acts .split-btn"));
      expect(卡.x + 卡.w - (钮.x + 钮.w), "完成节点离卡右 16 + 1px 边").toBe(17);
      const 头框 = await 框(头);
      expect(Math.abs(钮.y + 钮.h / 2 - (头框.y + 头框.h / 2)), "完成节点在卡头里竖向居中").toBeLessThanOrEqual(1);
      expect(await 头.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).count()).toBe(1);
      expect(await page.locator(".cd-proc").evaluate(e => !!e.closest(".proj-fold")), "进程卡不能收起").toBe(false);
      expect(await page.locator(".cd-proc .proj-fold-btn, .cd-proc .split-caret[aria-expanded]").count()).toBe(0);
      // 卡头下面不画线（12-07 横线定稿：box-shadow none），节点条在卡头下面
      expect(await 头.evaluate(e => getComputedStyle(e).boxShadow)).toBe("none");
      expect((await 框(page.locator(".cd-proc .proj-stage-panel"))).y).toBeGreaterThanOrEqual(头框.y + 头框.h + 8);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("字号与对齐：卡头标题 15 · 600、计数 13 · 400 灰；字段名 12 灰、值 14 主字色；一行一个字段，值离卡左：左栏 93、右栏 99（含 1px 边）；超长字段名在自己那列里折行", async () => {
  const { page, errors, close } = await 开(1280);
  try {
    const 灰 = await 量变量(page, "--count-fg"), 墨 = await 量变量(page, "--ink"), 淡 = await 量变量(page, "--text-muted");
    for (const 卡 of ["客户联系人", "沟通记录", "待办", "项目组"]) {
      const 题 = page.locator(".ant-card-head-title").filter({ hasText: 卡 }).first();
      expect(await 题.textContent(), `${卡}：标题文字照旧连成一串`).toMatch(new RegExp(`^${卡}（\\d+）$`));
      expect(await 题.locator(".mod-t-n").evaluate(e => { const s = getComputedStyle(e); return `${s.fontSize}/${s.fontWeight}`; }), 卡).toBe("15px/600");
      expect(await 题.locator(".mod-cnt").evaluate(e => { const s = getComputedStyle(e); return { 号: s.fontSize, 重: s.fontWeight, 色: s.color }; }), 卡).toEqual({ 号: "13px", 重: "400", 色: 灰 });
    }
    expect(await 字(page, ".rec-rail .rec-field-k")).toEqual({ 号: "12px", 重: "400", 色: 淡 });
    expect(await 字(page, ".rec-rail .rec-field-v")).toEqual({ 号: "14px", 重: "400", 色: 墨 });
    expect(await 字(page, ".cd-side .proj-info-k")).toEqual({ 号: "12px", 重: "400", 色: 淡 });
    // 值起点：卡外框左边 + 1px 边 + 16 + 字段名列（左 68、右 74）+ 隔 8（带复制键的电话整行展开，不算）
    const 左 = await 值起点(page, ".rec-rail .rec-field:not(:has(.copy-val)) > .rec-field-v");
    const 右 = await 值起点(page, ".cd-side .proj-info .proj-info-row > .proj-info-k + *");
    expect(左.length).toBeGreaterThan(2);
    expect(右.length).toBeGreaterThan(5);
    expect(new Set(左), "左栏值对在一条线上").toEqual(new Set([93]));
    expect(new Set(右), "右栏值对在一条线上").toEqual(new Set([99]));
    // 一行 21（14 号字 × 1.5），行与行之间隔 10（12-26 一行一个字段，不再垫到 32）
    expect(new Set(await page.locator(".cd-side .proj-info-row:is([data-testid=project-owner-row], [data-testid=project-creator-row], [data-testid=project-created-row])").evaluateAll(es => es.map(e => Math.round(e.getBoundingClientRect().height))))).toEqual(new Set([21]));
    expect(await page.locator(".rec-rail .rec-field").first().evaluate(e => Math.round(e.getBoundingClientRect().height))).toBe(21);
    // 字典改名后出现很长的字段名：在自己那列里折行、不截断，不压到值上
    for (const sel of [".rec-rail .rec-field-k", ".cd-side .proj-info-k"]) {
      const k = page.locator(sel).first();
      const 前 = await 框(k);
      const r = await k.evaluate(e => { e.textContent = "现场部署条件说明"; const b = e.getBoundingClientRect(); return { 截: e.scrollWidth > e.clientWidth, 高: Math.round(b.height), 宽: Math.round(b.width), 压值: b.right > e.nextElementSibling!.getBoundingClientRect().left }; });
      expect({ 截: r.截, 压值: r.压值 }, sel).toEqual({ 截: false, 压值: false });
      expect(r.高, `${sel} 折行`).toBeGreaterThan(前.h);
      expect(r.宽, `${sel} 列宽不变`).toBe(前.w);
    }
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("收起钮：卡头最右 32 纯图标（无框、无底），悬停才出 --brand-bg 蓝浅底、蓝图标（12-25 全站不用灰底钮）；连体的（新建 ＋ 收起）照旧；手机点击区 44", async () => {
  for (const w of [1280, 390]) {
    const { page, errors, close } = await 开(w);
    try {
      if (w === 390) await page.getByTestId("cust-profile-row").click(); // 手机默认收起客户资料（T-1107），先点开
      const 钮 = page.locator(".rec-rail-blocks > .proj-fold > .proj-fold-btn").first();
      const 头 = await 框(page.locator(".rec-rail-blocks > .proj-fold > .ant-card > .ant-card-head").first());
      const b = await 框(钮);
      expect([b.w, b.h], `宽 ${w}`).toEqual([32, 32]);
      expect(b.y + b.h / 2, "卡头里竖向居中").toBe(头.y + 头.h / 2);
      expect(头.x + 头.w - (b.x + b.w), "离卡头右边 8").toBe(8);
      expect(await 钮.evaluate(e => { const s = getComputedStyle(e); return `${s.borderTopWidth} ${s.backgroundColor}`; })).toBe("0px rgba(0, 0, 0, 0)");
      if (w === 390) {
        // 触屏：按钮四边往外各 6 也点得到（44）
        await 钮.scrollIntoViewIfNeeded();
        const 中 = await 钮.evaluate(e => { const r = e.getBoundingClientRect(); const 到 = (x: number, y: number) => document.elementFromPoint(x, y)?.closest(".proj-fold-btn") === e; return [到(r.left - 5, r.top + r.height / 2), 到(r.left + r.width / 2, r.top - 5), 到(r.left + r.width / 2, r.bottom + 5)]; });
        expect(中).toEqual([true, true, true]);
        // 点击区只往左、上、下伸，右边不出钮：往右伸会撑大钮的 scrollWidth（E2E「受限客户详情 375 文字溢出」那把尺，PR #437 红过）
        expect(await page.locator(".proj-fold > .proj-fold-btn").evaluateAll(es => es.filter(e => e.scrollWidth > e.clientWidth + 1).length), "收起钮自身横向溢出").toBe(0);
      } else {
        await 钮.hover(); await page.waitForTimeout(250);
        expect(await 钮.evaluate(e => getComputedStyle(e).backgroundColor)).toBe(await 量变量(page, "--brand-bg", "background-color"));
        expect(await 钮.evaluate(e => getComputedStyle(e).color)).toBe(await 量变量(page, "--brand"));
      }
      // 中栏沟通 / 待办 / 卡点照旧是连体钮（右半收起）
      expect(await page.locator(".cd-mid .proj-fold.has-split .split-btn .split-caret[aria-expanded]").count()).toBe(3);
      expect(await page.locator(".cd-mid .proj-fold-btn").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("「本项目 / 这位客户全部」在沟通卡身第一行、高 32，手机点击区 44；沟通卡头一行 48；切过去照样换内容", async () => {
  for (const w of [1280, 390]) {
    const { page, errors, close } = await 开(w);
    try {
      const 卡 = page.locator(".cd-comm");
      expect(await 卡.locator(".ant-card-head .cd-seg").count(), "卡头里不再有").toBe(0);
      const 段 = 卡.locator(".ant-card-body > .cd-comm-bar:first-child > .cd-seg");
      expect((await 框(段)).h, `宽 ${w}`).toBe(32);
      expect((await 框(卡.locator(".ant-card-head"))).h).toBe(48);
      if (w === 390) {
        await 段.scrollIntoViewIfNeeded();
        const 中 = await 段.locator("button").first().evaluate(e => { const r = e.getBoundingClientRect(); const 到 = (y: number) => document.elementFromPoint(r.left + r.width / 2, y) === e; return [到(r.top - 7), 到(r.bottom + 7)]; });
        expect(中, "上下各外扩 8：44").toEqual([true, true]);
      }
      await 段.getByRole("button", { name: "这位客户全部" }).click();
      await expect.poll(() => 段.getByRole("button", { name: "这位客户全部" }).getAttribute("aria-pressed")).toBe("true");
      expect(await 卡.locator(".ant-card-head-title").textContent()).toBe("沟通记录（5）");
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("右栏多行字段改的时候：标签在上一行，输入框占满卡宽；右栏卡头只写「项目资料」", async () => {
  const { page, errors, close } = await 开(1280);
  try {
    expect(await page.locator(".cd-side .proj-info > .ant-card-head .ant-card-head-title").innerText()).toBe("项目资料");
    if (await page.getByTestId("proj-info-more").count()) await page.getByTestId("proj-info-more").click(); // 12-07 没填的备注行默认收着，先展开
    await page.locator(".cd-side").getByRole("button", { name: "改备注" }).click();
    const 行 = page.locator(".cd-side .proj-info-row:has(> .proj-inline-edit)");
    const [k, 框框, 整行] = await Promise.all([框(行.locator("> .proj-info-k")), 框(行.locator("textarea")), 框(行)]);
    expect(框框.y, "标签在上").toBeGreaterThanOrEqual(k.y + k.h);
    expect(Math.abs(框框.x - k.x)).toBeLessThanOrEqual(1);
    expect(整行.x + 整行.w - 8 - (框框.x + 框框.w), "框占满一行").toBeLessThanOrEqual(1);
    expect(框框.w).toBeGreaterThan(190);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("手机 390：进程卡卡头照 M6 ⑦ 两行（项目切换占满一行、完成节点下一行靠右），没有横向滚动", async () => {
  for (const 单 of [true, false]) {
    const { page, errors, close } = await 开(390, { 单 });
    try {
      const 头 = page.locator(".cd-proc .proj-stage-bar.has-head");
      const [切, 钮] = await Promise.all([框(头.locator(".proj-stage-head")), 框(头.locator(".proj-stage-acts"))]);
      expect(钮.y).toBeGreaterThanOrEqual(切.y + 切.h);
      if (!单) expect(await 头.locator(".cd-pj-pills > .cd-pj-pill.on").evaluate(e => e.getBoundingClientRect().width), "选中的胶囊不被挤成一两个字").toBeGreaterThan(100);
      // 卡头条 -16 伸到卡边，伸进 .proj-stages 自己的内边距，不伸出它（E2E 受限客户详情 375「自身溢出」，PR #437 红过）
      expect(await page.locator(".cd-proc .proj-stages").evaluate(e => e.scrollWidth - e.clientWidth), ".proj-stages 自身横向溢出").toBeLessThanOrEqual(1);
      const [卡框, 条框] = await Promise.all([框(page.locator(".cd-proc")), 框(头)]);
      expect([条框.x, 条框.x + 条框.w], "卡头条照旧通到卡边（卡框 1px 以内）").toEqual([卡框.x + 1, 卡框.x + 卡框.w - 1]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

/* 11-26 小修：3704 实操 390 宽客户详情页 scrollWidth 442–452，阶段条 .proj-stage-node 右伸到 523–659。
   阶段条自己横滚：排里放不下的在排里滚，排的右边不出卡；它的内容宽（136 × 节点数）也不往外报——外层哪一层按内容定宽都不会被它撑开 */
it("各宽（768 / 1024 / 1199 / 1200 / 1240 / 1280 / 1440 / 1536 / 390 / 375）客户详情不横滚；阶段条放不下就在排里横滚，排不出卡、不往外撑最小内容宽", async () => {
  // 11-26 二修：不认 contain: inline-size 的内核也不能被撑开（width:0 兜底）——「去掉 contain」那一轮照样要过
  for (const w of [768, 1024, 1199, 1200, 1240, 1280, 1440, 1536, 390, 375]) for (const [单, 去contain] of [[true, false], [false, false], [false, true]] as const) {
    if (去contain && w > 768 && w !== 1024) continue;
    const { page, errors, close } = await 开(w, { 单 });
    if (去contain) { await page.addStyleTag({ content: ".proj-stage-nodes { contain: none !important; }" }); await page.waitForTimeout(100); }
    try {
      const r = await page.evaluate(() => {
        const 排 = document.querySelector<HTMLElement>(".cd-proc .proj-stage-nodes")!, 卡 = document.querySelector<HTMLElement>(".cd-proc")!;
        const 面 = 排.closest<HTMLElement>(".proj-stage-panel")!;
        面.style.width = "min-content";
        const 最小 = 面.getBoundingClientRect().width;
        面.style.width = "";
        return {
          页: document.documentElement.scrollWidth - innerWidth,
          排溢: 排.scrollWidth - 排.clientWidth,
          排右: Math.round(排.getBoundingClientRect().right), 卡右: Math.round(卡.getBoundingClientRect().right),
          滚: getComputedStyle(排).overflowX, 最小, 格宽: 136 * 排.querySelectorAll(".proj-stage-node").length,
        };
      });
      expect(r.页, `宽 ${w}${去contain ? "（去掉 contain）" : ""} 页面横滚`).toBeLessThanOrEqual(0);
      expect(r.排右, `宽 ${w} 阶段条出卡`).toBeLessThanOrEqual(r.卡右);
      expect(r.滚, `宽 ${w}`).toBe("auto");
      // 阶段条整排的最小内容宽：只剩槽外那颗出口胶囊，节点那排不算进去
      expect(r.最小, `宽 ${w}${去contain ? "（去掉 contain）" : ""} 阶段条往外报的最小内容宽`).toBeLessThan(r.格宽 / 2);
      if (w === 390) expect(r.排溢, "390 宽节点排放不下，在排里横滚").toBeGreaterThan(0);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
}, 120_000);

/* 11-26：阶段条名字长了也只占一行——节点格（136 宽）里名字省略号，出口胶囊（最宽 160，后台能改叫法）里省略号，悬停看全名（title，TruncTip 浮层读它）；
   390 / 768 / 1024 / 1280 客户详情都不横滚，阶段条、出口胶囊右缘不出卡 */
it("阶段条长名：节点名、出口叫法超长也一行省略、悬停看全名；390 / 768 / 1024 / 1280 客户详情不横滚", async () => {
  const 长出口 = "商机赢单并完成合同签署归档".repeat(2);
  for (const w of [390, 768, 1024, 1280]) {
    // 默认叫法（D4：结局钮写全「商机赢单」，不省略）：照旧一个字不截
    const 默认 = await 开(w, { 单: true });
    try {
      const 出名 = 默认.page.locator(".cd-proc .proj-stage-nodes > .proj-stage-exit .proj-stage-name");
      expect(await 出名.evaluate(e => [e.textContent, e.scrollWidth > e.clientWidth]), `宽 ${w} 默认出口叫法`).toEqual(["商机赢单", false]);
    } finally { await 默认.close(); }
    const { page, errors, close } = await 开(w, { 单: true, 项目改: { 出口叫法: { 商机: [长出口, null] } } });
    try {
      // 每格名字都挂着全名（title）：放不下省略号时悬停看全
      expect(await page.locator(".cd-proc .proj-stage-node .proj-stage-name").evaluateAll(es => es.filter(e => !e.getAttribute("title") || e.getAttribute("title") !== e.textContent).length), `宽 ${w} 节点名缺悬停全名`).toBe(0);
      const r = await page.evaluate(() => {
        const 卡 = document.querySelector<HTMLElement>(".cd-proc")!, 排 = 卡.querySelector<HTMLElement>(".proj-stage-nodes")!;
        // 节点名是字典写死的、今天都短：换成超长的量 CSS 兜不兜得住（一行、省略号、格不变宽）
        const 名 = 排.querySelector<HTMLElement>(".proj-stage-node .proj-stage-name")!, 格 = 名.closest<HTMLElement>(".proj-stage-node")!;
        const 原宽 = 格.getBoundingClientRect().width;
        名.textContent = "超长节点名字".repeat(8);
        const 出 = 卡.querySelector<HTMLElement>(".proj-stage-exit")!, 出名 = 出.querySelector<HTMLElement>(".proj-stage-name")!;
        const 量 = (e: HTMLElement) => { const s = getComputedStyle(e); return { 一行: e.getBoundingClientRect().height <= 32, 省: s.textOverflow, 折: s.whiteSpace, 截: e.scrollWidth > e.clientWidth }; };
        return {
          页: document.documentElement.scrollWidth - innerWidth,
          节点: 量(名), 格宽变: Math.round(格.getBoundingClientRect().width - 原宽), 格高: Math.round(格.getBoundingClientRect().height),
          出口: 量(出名), 出口题: 出.getAttribute("title"), 出口宽: Math.round(出.getBoundingClientRect().width),
          排右: Math.round(排.getBoundingClientRect().right), 出右: Math.round(出.getBoundingClientRect().right), 卡右: Math.round(卡.getBoundingClientRect().right),
        };
      });
      const 一行省略 = { 一行: true, 省: "ellipsis", 折: "nowrap", 截: true };
      expect(r.节点, `宽 ${w} 超长节点名`).toEqual(一行省略);
      expect(r.格宽变, `宽 ${w} 节点名长了格不变宽`).toBe(0);
      expect(r.格高, `宽 ${w}`).toBe(32);
      expect(r.出口, `宽 ${w} 超长出口叫法`).toEqual(一行省略);
      expect(r.出口题, `宽 ${w} 出口悬停看全名`).toBe(长出口);
      expect(r.出口宽, `宽 ${w}`).toBeLessThanOrEqual(160);
      expect(r.页, `宽 ${w} 页面横滚`).toBeLessThanOrEqual(0);
      expect(r.排右, `宽 ${w} 阶段条出卡`).toBeLessThanOrEqual(r.卡右);
      expect(r.出右, `宽 ${w} 出口胶囊出卡`).toBeLessThanOrEqual(r.卡右);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
}, 60_000);

it("暗黑（现状）：小卡是深色玻璃底 --glass、无影；计数灰跟着 token", async () => {
  const { page, errors, close } = await 开(1280, { 暗: true });
  try {
    const 线 = await 量变量(page, "--field-line", "border-top-color");
    expect(线).toBe("rgb(58, 63, 72)");
    const s = await page.locator(".rec-rail-blocks > .proj-fold > .ant-card").first().evaluate(e => { const c = getComputedStyle(e); return { 线: c.borderTopColor, 影: c.boxShadow, 底: c.backgroundImage }; });
    expect(s.影).toBe("none");
    expect(s.底).toBe(await 量变量(page, "--glass", "background-image"));
    expect(s.线).toBe(await 量变量(page, "--glass-line", "border-top-color"));
    expect(await 字(page, ".mod-cnt")).toMatchObject({ 色: await 量变量(page, "--count-fg") });
    expect(errors).toEqual([]);
  } finally { await close(); }
});


it("项目详情独立页（共用 ProjectFold / ProjectDetail）：卡头 48、收起钮 32、计数灰、资料值离卡左 99（含 1px 边），1280 / 390 不横滚", async () => {
  for (const w of [1280, 390]) {
    const { page, errors, close } = await 开(w, { 项目页: true });
    try {
      expect(new Set(await page.locator(".proj-wrap .proj-fold > .ant-card > .ant-card-head").evaluateAll(es => es.map(e => Math.round(e.getBoundingClientRect().height)))), `宽 ${w}`).toEqual(new Set([48]));
      expect((await 框(page.locator(".proj-wrap .proj-fold > .proj-fold-btn").first())).w).toBe(32);
      expect(await 字(page, ".proj-wrap .mod-cnt")).toMatchObject({ 号: "13px", 重: "400" });
      expect(new Set(await 值起点(page, ".proj-side .proj-info-row > .proj-info-k + *"))).toEqual(new Set([99]));
      expect(new Set(await 值起点(page, ".proj-side .proj-profile-row > .proj-profile-key + *"))).toEqual(new Set([99]));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});


/* ---------- 第三阶段（11-23）：右栏其余卡、没有项目区的客户页、多行字段的字数 ---------- */
/** 右栏收着的卡全打开（钮在 AI 球底下也点得到：直接 click()） */
const 全展开 = (page: Page) => page.locator(".cd-side .proj-fold-btn[aria-expanded=false]").evaluateAll(es => es.forEach(e => (e as HTMLElement).click()));
/** 每个标签后面那一段（元素或文字）离所在卡左边多少 */
const 标签后起点 = (page: Page, sel: string) => page.locator(sel).evaluateAll(es => es.map(k => {
  const 下 = k.nextSibling!; const r = document.createRange(); r.selectNode(下);
  return Math.round(r.getBoundingClientRect().x - k.closest(".ant-card")!.getBoundingClientRect().x);
}));

it("右栏其余卡（1280 / 390）对齐到 68 / 93：回款「当前回款」、交付三行、项目组组长和组员（名字左边缘 = 字段名左边缘）、提成各行、关联客户 / 联系人；字段名 13 灰；底价框不被挤截；不横滚", async () => {
  for (const w of [1280, 390]) {
    const { page, errors, close } = await 开(w, { 全: true, 单: true }, 2400);
    try {
      await 全展开(page); await page.waitForTimeout(300);
      const 灰 = await 量变量(page, "--text-muted");
      const 起点: Record<string, number[]> = {
        当前回款: await 标签后起点(page, ".cd-side .pd-pay-sum > .proj-info-k"),
        交付: await 标签后起点(page, ".cd-side .proj-stock-rows .proj-info-row > .proj-info-k"),
        // 项目底价那一行在 1280 右栏放不下，整组落到下一行，不算
        提成: await 标签后起点(page, ".cd-side .pd-cm-row:not(:has(> .ant-space-compact)) > .pd-cm-k"),
        关联: await 标签后起点(page, ".cd-side .proj-rel-field > .proj-rel-key"),
      };
      for (const [k, v] of Object.entries(起点)) {
        expect(v.length, `${k}：有行`).toBeGreaterThan(0);
        expect(new Set(v), `宽 ${w}：${k} 值离卡左 93（含 1px 卡边）`).toEqual(new Set([93]));
      }
      expect(起点.交付.length).toBe(3);
      expect(起点.关联.length).toBeGreaterThanOrEqual(5);
      for (const sel of [".cd-side .pd-cm-k", ".cd-side .proj-rel-key", ".cd-side .pd-pay-sum > .proj-info-k"])
        expect(await 字(page, sel), sel).toEqual({ 号: "13px", 重: "400", 色: 灰 });
      // 项目组（11-23 改排版）：组长、组员同一种行，名字从字段名那一列的左边起（和「当前回款」等字段名同一个左边缘），名字不截
      const 离卡左 = (sel: string) => page.locator(sel).evaluateAll(es => es.map(e => Math.round(e.getBoundingClientRect().x - e.closest(".ant-card")!.getBoundingClientRect().x)));
      const 字段名左 = await 离卡左(".cd-side .pd-pay-sum > .proj-info-k");
      const 组名左 = await 离卡左(".cd-side .pd-team-row .pd-team-name");
      expect(组名左.length, `宽 ${w}`).toBeGreaterThan(0);
      expect(new Set(组名左), `宽 ${w}`).toEqual(new Set(字段名左));
      expect(await page.locator(".cd-side .pd-team-name").evaluateAll(es => es.filter(e => e.scrollWidth > e.clientWidth + 1).length), `宽 ${w}`).toBe(0);
      // 项目底价：数字不被挤截，框不出卡
      const 底价 = page.locator(".cd-side .pd-cm-row input[aria-label=项目底价]");
      expect(await 底价.evaluate(e => (e as HTMLInputElement).scrollWidth <= (e as HTMLInputElement).clientWidth), `宽 ${w}`).toBe(true);
      const 提成卡 = await 框(page.locator(".cd-side .proj-fold > .ant-card:has(input[aria-label=项目底价])"));
      const 存 = await 框(page.locator(".cd-side .pd-cm-row:has(input[aria-label=项目底价])").getByRole("button", { name: /保\s*存/ }));
      expect(存.x + 存.w, `宽 ${w}：保存钮在卡里`).toBeLessThanOrEqual(提成卡.x + 提成卡.w - 16);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("编辑多行字段：「0 / 500」字数单独一行靠右，不压「⌘↵ 或点别处保存」那行提示", async () => {
  for (const w of [1280, 390]) {
    const { page, errors, close } = await 开(w);
    try {
      if (await page.getByTestId("proj-info-more").count()) await page.getByTestId("proj-info-more").click(); // 12-07 没填的备注行默认收着，先展开
    await page.locator(".cd-side").getByRole("button", { name: "改备注" }).click();
      const 行 = page.locator(".cd-side .proj-inline-edit");
      const [框框, 数, 提示] = await Promise.all([框(行.locator("textarea")), 框(行.locator(".ant-input-data-count")), 框(行.locator(".proj-inline-hint"))]);
      expect(await 行.locator(".ant-input-data-count").innerText()).toBe("0 / 500");
      expect(数.y, `宽 ${w}：字数在框下面`).toBeGreaterThanOrEqual(框框.y + 框框.h);
      expect(提示.y, `宽 ${w}：提示在字数下面一行`).toBeGreaterThanOrEqual(数.y + 数.h);
      expect(Math.abs(数.x + 数.w - (框框.x + 框框.w)), "靠右").toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("没有项目区的客户页（.rec-col-blocks）：卡四边 1px 细线、卡头 48、卡距和栏距 10；390 不横滚", async () => {
  for (const w of [1280, 390]) {
    const { page, errors, close } = await 开(w, { 无区: true });
    try {
      const 卡 = page.locator(".rec-col-blocks > .proj-fold");
      expect(await 卡.count()).toBeGreaterThanOrEqual(2);
      expect(new Set(await 卡.locator("> .ant-card").evaluateAll(es => es.map(e => getComputedStyle(e).borderTopWidth)))).toEqual(new Set(["1px"]));
      expect(new Set(await 卡.locator("> .ant-card > .ant-card-head").evaluateAll(es => es.map(e => Math.round(e.getBoundingClientRect().height))))).toEqual(new Set([48]));
      const a = await 框(卡.nth(0));
      expect(await 卡.nth(1).evaluate(e => getComputedStyle(e).marginTop + "|" + (e.getBoundingClientRect().top - e.previousElementSibling!.getBoundingClientRect().bottom)), `宽 ${w}：卡距`).toBe("10px|10");
      if (w === 1280) {
        const 左 = await 框(page.locator(".rec-rail-blocks > .proj-fold").first());
        expect(a.x - (左.x + 左.w), "左栏和中栏").toBe(10);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("关联客户卡收着时点「＋ 关联」：卡先展开，挑客户那一格看得见（390）", async () => {
  const { page, errors, close } = await 开(390, { 全: true, 单: true }, 2400);
  try {
    const 卡 = page.locator(".proj-fold").filter({ has: page.getByRole("button", { name: "关联一家客户" }) }).first();
    const 收展 = 卡.locator(".proj-fold-btn");
    if (await 收展.getAttribute("aria-expanded") === "true") await 收展.click();
    await expect.poll(() => 收展.getAttribute("aria-expanded"), { timeout: 10_000 }).toBe("false");
    await 卡.getByRole("button", { name: "关联一家客户" }).click();
    await page.locator(".proj-rel-add").first().waitFor({ timeout: 10_000 });
    expect(await page.locator(".proj-fold.is-closed .proj-rel-add").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("卡片收着时点标题就展开；点卡头里的按钮照旧各办各的；开着点标题不收（T-1619）", async () => {
  const { page, errors, close } = await 开(1280, { 单: true });
  try {
    const 卡 = page.locator(".cd-mid .proj-fold.has-split").first();
    const 收展 = 卡.locator(".split-caret[aria-expanded]").first();
    const 标题 = 卡.locator(".ant-card-head-title").first();
    if (await 收展.getAttribute("aria-expanded") === "false") await 收展.click();
    await expect.poll(() => 收展.getAttribute("aria-expanded")).toBe("true");
    await 标题.click();
    expect(await 收展.getAttribute("aria-expanded"), "开着点标题不收").toBe("true");
    await 收展.click();
    await expect.poll(() => 收展.getAttribute("aria-expanded"), { message: "小箭头收起只切一次" }).toBe("false");
    const 盒 = (await 标题.boundingBox())!;
    await page.mouse.move(盒.x + 2, 盒.y + 盒.height / 2); await page.mouse.down();
    await page.mouse.move(盒.x + 40, 盒.y + 盒.height / 2, { steps: 5 }); await page.mouse.up();
    expect(await page.evaluate(() => window.getSelection()?.toString().length ?? 0), "真的选上了字").toBeGreaterThan(0);
    expect(await 收展.getAttribute("aria-expanded"), "拖选标题的字不展开").toBe("false");
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await 标题.click();
    await expect.poll(() => 收展.getAttribute("aria-expanded"), { message: "收着点标题展开" }).toBe("true");
    expect(await 卡.locator(".ant-card-body").first().isVisible()).toBe(true);
    await 收展.click();
    await 收展.click();
    await expect.poll(() => 收展.getAttribute("aria-expanded"), { message: "小箭头展开不会被卡头再切一次" }).toBe("true");
    expect(errors).toEqual([]);
  } finally { await close(); }
});
