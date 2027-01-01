import { 量列 } from "./helpers/col-gaps";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 展开缺项 } from "./helpers/miss-open";
import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 项目移交桩 } from "./helpers/action-stubs";
import { 沟通都不能记话 } from "@/lib/project-core/follow-needs-project-text";
/* 11-12 客户详情合并第 2 批（定稿 UI 客户详情-定稿UI-20261112.html）：客户和项目合成一页。
   真 CustomerDetail（RecordView + ProjectZone + 嵌入版 ProjectDetail）+ globals.css，只桩掉服务端动作。钉的是：
   页签切换后左栏「关键」跟着换；项目各动作、客户的动作都收进右上角「更多操作 ▾」（11-12 用户两颗「项目操作 / 客户操作」，11-21 教练点评改版 PR1 合成一颗、分组）；
   能发点评的人右上角多一颗「发起点评 ▾」（写点评 / 录音点评灰着），按角色摆；页签行一行不换行（1024 / 1280 / 1366，超长项目名、超长公司名）；提醒条在中栏进程卡正上方；
   同事项目只给带锁个数；空状态；没项目时关键退回客户级；沟通「本项目 / 这位客户全部」；只读没有写入口；手机单栏顺序 */
let browser: Browser, bundle: string;
const 空跑 = "async()=>({ok:true})";
/** 固定注入的时钟：待办到期日从这个基准往后算，不随真实日期变（页面里的待办直接按这个基准算，不读真实时钟） */
const 基准时钟 = 1_800_000_000_000;
const plugin: Plugin = { name: "cust-detail-merge", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  // 教练主题（11-17）的动作：服务端那串（prisma、通知）进不了浏览器包
  stub(/coach-topic-actions$/, "const f=async()=>({ok:true});export const 发主题动作=f,回复主题动作=f,关闭主题动作=f,删主题动作=f,认可回复动作=f,撤回认可动作=f,改一句动作=f;");
  // 兼教练「新建项目」入口（1212A）：表单换成探针，只看开没开、锁的是哪位客户
  stub(/(^|\/)NewProjectEntry$/, "export default function N({open,customer}){return open?<div data-testid='new-project-probe' data-customer={customer.id}/>:null}");
  for (const [r, 文] of 项目移交桩) stub(r, 补全动作桩(文, ""));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)InlineField$/, "export default function Inline(p){return <div className='rec-field' data-field={p.field}>{p.label}: {p.value}</div>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__去=u},replace(u){window.__换=u},prefetch(){}});export const usePathname=()=>\"/customers/a\";export const useSearchParams=()=>new URLSearchParams(window.__sp||'');");
  stub(/^next\/link$/, "export default function L({prefetch,scroll,replace,href,...p}){return <a href={href} {...p} onClick={String(p.className||'').includes('cd-pj-pill')?(e=>{e.preventDefault();window.__换=href}):undefined}/>}");
  stub(/(^|\/)TaskForm$/, "export default function T({open}){return open?<div data-testid='task-form-open'/>:null}");
  stub(/(^|\/)(PlanForm|ContactForm|ContractForm|CustomerForm|OpportunityForm|AiPanel|StarButton|CustomerPick|ResearchRun|ResearchPerson|EntResearchCard)$/, "export default function Empty(){return null}");
  // 联系人组头和行经 ContactLinks 摆（D3 · 方案 A 的「⋯」在它里面）：桩照样把头和行摆出来，只是不给菜单
  // 12-02：「和另一位合成」递了什么（合成 = 能点、合成灰 = 置灰的原因）写在一只探针上；菜单本身的样子在 ent-contact-v2.ui 里钉
  stub(/(^|\/)ContactLinks$/, "export default function L(p){return <>{p.头?.(null)}{p.children}{(p.合成||p.合成灰)&&<button type='button' hidden data-testid={'synth-'+p.c.id} data-gray={p.合成灰||''} onClick={()=>p.合成&&p.合成()}/>}</>}");
  stub(/research\/ResearchEntry$/, "export const useResearchEntry=()=>false;");
  stub(/research-actions$/, "export const 最近背调=async()=>null,背调价目=async()=>({可用:false,原因:'桩'});");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  stub(/^\.\/link-actions$/, "export const 关联客户=async()=>({ok:true}),改关联说明=关联客户,取消关联=关联客户;");
  stub(/^\.\/useContactRemoval$/, "export const useContactRemoval=()=>({});export const ContactRemoveInline=()=>null;");
  stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no AI'});");
  stub(/pool-claim-actions$|(^|\/)pool-actions$/, "export const 放进公海=async()=>({ok:false}),领取=放进公海,撤销公海=放进公海,退回原因选项=async()=>[];");
  stub(/(^|\/)tri-state-actions$/, "export const 三态继续持有=async()=>({ok:false,error:\"\"}),三态暂缓回收=三态继续持有,三态让同事结束项目=三态继续持有;");
  stub(/follow-history-actions$/, "export const loadFollowHistory=async()=>({ok:true,rows:[],hasMore:false}),readFollowHistoryRow=async()=>({ok:true,row:null}),loadCustomerFeed=async()=>({ok:true,rows:window.__更早??[],hasMore:false}),readCustomerFeedRow=async()=>({ok:true,row:window.__那条??null});");
  // customers/actions（RecordView 的 ../actions）和 projects/actions（ProjectDetail 的 ../actions）都是 ../actions：并成一份桩
  stub(/board-fill-action$|\/project-actions$|project-rule-actions$|project-member-actions$|project-create-actions$|project-verify-actions$|customer-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `const f=${空跑};
    export const 转走项目预览of=async()=>({项目数:0,项目:[]}),deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=f;
    export const 条线撤回转让=async(...a)=>{(window.__撤回调用||=[]).push(a);return window.__撤回结果??{ok:true}};
    export const 项目沟通须知=async()=>window.__须知??({ok:true,能记:false}),记项目沟通Action=async(...a)=>{(window.__记沟通||=[]).push(a);return {ok:true,followUpId:'f1'}};
    export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>window.__清点??({}),deleteCustomers=async(ids)=>{(window.__删客户||=[]).push(ids);return window.__删回??{ok:false}};
    export const 编辑项目=f,改项目沟通=f,改项目节点=f,记完成节点被拦=f,终止项目进程=f,勾项目交付=f,勾项目已开票=f,判项目提成待判定=f,标项目提成已线下结清=f,删除项目=f,放回项目公海=(...a)=>window.__挂起?new Promise(()=>{}):f(...a),领取项目=f,判MQLAction=f,线索初判Action=f,市场复核Action=f,销售终验Action=f,总管理终判Action=f,销售认领Action=f,撤回验证Action=f,线索代判Action=f,改项目画像Action=f,撤回补画像Action=f,删项目沟通=f,加项目组员=f,换项目组员角色=f,移出项目组员=f,切项目金额待核=f,项目放回额度预告=async()=>({会挂起:0,已用:0,审批人:null});`));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, `
      export const 改项目节点=async()=>({ok:true,变了:true});
    export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>window.__清点??({}),deleteCustomers=async(ids)=>{(window.__删客户||=[]).push(ids);return window.__删回??{ok:false}};
    export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,deletePlan=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true}),saveFollowUp=async(...a)=>{(window.__存跟进||=[]).push(a);return{ok:true,id:'nf'}},deleteFollowUp=toggleTask;
    export const 转走项目预览of=async()=>({项目数:0,项目:[]});
    export const 读同客户上一条=async()=>({ok:true,上一条:null});
    export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
  stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, `const f=${空跑};export const 存项目底价=f,存提成分配=f,更正实际提成=f;`);
  // 定时分配（11-17）改 / 取消 / 现在分：服务端那串（prisma、通知）进不了浏览器包
  stub(/follow-contact-actions$/, "export const 读联系人闸=async()=>null;");
  stub(/(^|\/)project-process-actions$/, "export const 记项目进程Action=async(...a)=>{(window.__进程调用??=[]).push(a);return {ok:true,id:'n1'}};export const 改项目进程Action=async()=>({ok:true,id:'n1'});");
  stub(/schedule-actions$|(^|\/)schedule-actions$/, 补全动作桩("src/actions/schedule-actions.ts", `const f=${空跑};export const 改定时分配=f,取消定时分配=f,定时分配现在分=f;`));
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, `const f=${空跑};export const 记回款=f,删回款=f; export const 手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/readonly-card-actions$/, 补全动作桩("src/actions/project-readonly-card-actions.ts", "export const 打开客户只读卡Action=async()=>({ok:false,error:'桩'});"));
  stub(/contract-actions$/, 补全动作桩("src/actions/contract-actions.ts", ""));
  stub(/proof-actions$/, 补全动作桩("src/packs/finance/ui/projects/id/proof-actions.ts", ""));
  stub(/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts",
    "export const 放弃说明Action=async(id)=>{(window.__问||(window.__问=[])).push(id);return {可:false,话:'你已经在这条线索（这位客户）上记过有效沟通，不能放弃了'}};"));
  stub(/blocker-actions$/, `const f=${空跑};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/^\.\.\/relate-actions$/, `const f=${空跑};export const 加关联客户Action=f,改客户身份Action=f,解除关联客户Action=f,加关联联系人Action=f,改联系人角色立场Action=f,解除关联联系人Action=f,搜项目联系人=async()=>[];`);
  stub(/(^|\/)merge-actions$/, 补全动作桩("src/actions/merge-actions.ts", "export const 撤回项目合并单=async()=>({ok:true,没还原:[]});"));
  stub(/project-only-contact-actions$/, `const f=${空跑};export const 新增仅项目联系人Action=f,改仅项目联系人Action=f;`);
  stub(/favorite-actions$|^\.\.\/\.\.\/favorites$/, `export const 切换项目收藏=async()=>({ok:true,收藏了:true});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {Button} from 'antd';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {切换视图Provider} from '@/components/ViewAsContext';
    import {设列表主人} from '@/lib/list-return';import {清会话偏好} from '@/lib/local-pref';import CustomerDetail from '@/app/(app)/customers/[id]/CustomerDetail';import {项目画像项,字典定义} from '@/lib/biz-core/dict-kinds';import RestrictedCustomerDetail from '@/app/(app)/customers/[id]/RestrictedCustomerDetail';import MergedIntoLine from '@/app/(app)/projects/[id]/MergedIntoLine';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {合并桥} from '@/components/customer/merge-bridge';import {QuickNurtureProvider} from '@/components/QuickNurture';
    // 合并客户第一批（11-25）：合并口 由客户页画好递进来，这里放个探针，把 RecordView 经 merge-bridge 递来的请求写出来
    function 合并探针(){const {请求,收}=React.useContext(合并桥);return 请求?<div data-testid='merge-probe'>{JSON.stringify({...请求,次:undefined})}<button type='button' onClick={收}>收</button></div>:null}
    const root=createRoot(document.getElementById('root'));window.__离开=()=>flushSync(()=>root.render(null));window.__换人=设列表主人;window.__清=清会话偏好;
    // T-0838：一键建培育两个动作（布局里那层 Provider）
    const 一键={能建:async()=>window.__能一键,建:async()=>({ok:false,error:'桩'})};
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
      // E-283 审查：交付结清、我能记售后回访的页签（主按钮是「记售后回访」）
      p8:项目('p8','交付项目乙','c1',[['c1',['决策人'],null]],{phase:'订单',node:'交付',result:'交付结清',能记沟通:false,能记售后回访:true}),
      p2:项目('p2','项目二'+长,'c3',[['c3',['决策人'],null]]),
    };
    const 页签们=[{id:'p1',name:项目们.p1.name,节点:'方案报价',阶段:'商机',结局:null},{id:'p2',name:项目们.p2.name,节点:'需求确认',阶段:'商机',结局:null}];
    // 项目多（审查 #1）：再补 6 个只有页签的项目，一共 8 个
    const 多页签=[...页签们,...Array.from({length:6},(_,i)=>({id:'q'+i,name:'第'+(i+3)+'个项目'+长,节点:i===0?'丢单':'需求确认',阶段:i%2?'订单':'线索',结局:i===0?'丢单':null}))];
    // T-0846：在公海里的客户（换掉整份 customer）
    const 公海客户=(pool)=>({id:'a',extra:null,name:'客户A',phone:'13800138000',school:null,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:null,salesOwnerName:null,signedAmount:0,updatedAt:new Date(${基准时钟}).toISOString(),pool});
    // 导航收成 56 宽的图标栏；名单在 1214 以上摆着（lib/roster.ts 名单门槛，再窄收成抽屉），手机没有导航
    const 名单=<aside className='pane pane-roster'><div className='pane-h'><span className='pane-t'>客户</span></div><div className='pane-rows'>{Array.from({length:20},(_,i)=><div key={i}>客户{i}</div>)}</div></aside>;
    window.__render=(o={})=>{
      window.__sp=o.地址||'';window.__换=undefined;window.__能一键=o.新建沟通;
      const 签0=o.空?[]:o.售后签?[{id:'p8',name:项目们.p8.name,节点:'交付结清',阶段:'订单',结局:'交付结清'}]:o.多?(o.末?[...多页签.slice(1),多页签[0]]:多页签):o.单?[页签们[0]]:页签们;
      // 11-23 合同号式项目名：按位置换掉页签的名字
      const 签=o.名们?签0.map((t,i)=>({...t,name:o.名们[i]??t.name})):签0;
      const 当前=o.空?null:当前of(项目们[o.售后签?'p8':o.选||'p1'],!o.只读);
      if(当前&&o.只读) 当前.p={...当前.p,能记沟通:false,能放公海:false,能转让:false,能改节点:false,能删:false,关联:当前.p.关联};
      if(当前&&o.删) 当前.p={...当前.p,能删:true};
      if(当前&&o.在途项目) 当前.p={...当前.p,在途删除:{id:'r2'}};
      // 11-23 项目组卡：一位已邀请没选角色的、一位进了组有角色的；在职里还有两位能邀请
      if(当前&&o.组员){当前.p={...当前.p,members:[{id:'m1',userId:'u3',name:'云舟',roleId:null,inviteStatus:'INVITED'},{id:'m2',userId:'u4',name:'欧阳超长名字某某某',roleId:'r1',inviteStatus:'JOINED'}],ownerName:'白采薇'};当前.在职=[{id:'u5',name:'赵六',email:'z@x'},{id:'u6',name:'钱七',email:'q@x'}];当前.角色们=[{id:'r1',name:'技术支持工程师',active:true},{id:'r2',name:'商务',active:true}];if(o.组员==='只看')当前.能改=false;}
      // D4 审查：缺项小块各条落点——项目上的覆盖（必填、线索验证等）+ 画像卡
      if(当前&&o.项目改) 当前.p={...当前.p,...o.项目改,...(o.项目改.带画像?{画像:{项们:项目画像项.map(x=>({键:x.键,名:字典定义[x.种类].名,多选:x.多选,选项:[...字典定义[x.种类].默认]})),值:{}}}:{})};
      if(当前&&o.领不了) 当前.p={...当前.p,能领取:false,领取不给:'你是原负责人，不能领回'};
      // 教练点评改版 PR1：当前项目的教练主题（能发 = 服务端按 P-教练-11/12/13 算好的），按角色给；只读管理员看得到主题但不能发
      if(当前&&o.点评!==undefined) 当前.教练主题={们:o.点评条?[{id:'t1',node:'方案报价',title:'编造点评',body:'编造内容',status:'待回复',createdAt:new Date(1700000000000).toISOString(),closedAt:null,作者:{id:'c1',name:'教练甲',身份:'销售教练'},关的人:null,回复们:[],能回:true,能关:false,能删:false}]:[],能发:o.点评,填写人:{id:'qa',name:'QA',身份:'销售教练'},负责人:{id:'u2',name:'同事乙'},项目名:当前.p.name,当前节点:'方案报价',待回复数:0,冻结:false};
      flushSync(()=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div className='shell rail-mini'>{innerWidth>=768&&<nav className='rail' aria-label='主导航'/>}{innerWidth>=1214&&名单}<main className='main app-content' style={{padding:'22px 26px'}}><div>
        <切换视图Provider value={!!o.视图}><QuickNurtureProvider value={o.新建沟通?一键:null}>
        <CustomerDetail customer={{id:'a',extra:null,name:o.公司名||'客户A',phone:'13800138000',school:null,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'qa',salesOwnerName:'QA',signedAmount:0,updatedAt:'2026-01-01T02:00:00.000Z',pool:null}}
          contacts={o.空人?[{...人('c1','王总',true),position:null,phone:null}]:o.八人?八人:o.挂一位?[人('c1','王总',true),{...人('c2','李工',false),挂靠:{linkId:'L1',note:null,主客户Id:'k9',主客户名:'主客户甲',主客户看得到:true,能改:false}}]:contacts} {...(o.名片?{联系人分类附件数:{c1:{名片:1,相册:0},c2:{名片:0,相册:0},c3:{名片:0,相册:2}}}:{})} {...(o.历史?{换负责人记录:o.线撤!==undefined?换负责人.map(r=>({...r,kind:'assign'})):换负责人}:{})} {...(o.线撤!==undefined?{线撤:o.线撤}:{})} contracts={[]} tasks={[{id:'t1',title:'周五带合同上门',dueAt:new Date(${基准时钟}+3*86400000).toISOString(),done:false}]} plan={null}
          users={[{id:'qa',name:'QA',email:'qa@x'},{id:'u2',name:'同事乙',email:'b@x'}]} channels={[]} aiEnabled={false} followUps={o.没沟通?[]:o.对照??客户沟通} followUpsHasMore={!!o.还有}
          项目们={签.map(t=>({id:t.id,name:t.name,phase:'商机',node:t.节点,result:null,pooledAt:null,amount:0,currency:'CNY'}))} 参与项目们={[]} 关联们={[]} 旺旺们={[]}
          跟进去处={[...(o.没在推?[]:[{id:'p1',名:'项目一',主:true,结束:false,说明:null,下一步:null,下一步文字:null,...(o.都不能记?{能记:false}:{})}]),...(o.售后签?[{id:'p8',名:'交付项目乙',主:true,结束:true,说明:'已结束',下一步:null,下一步文字:null,能记:false,能记售后:true}]:[]),...(o.售后?[{id:'p9',名:'交付项目甲',主:true,结束:true,说明:'已结束',下一步:null,下一步文字:null,能记:false,能记售后:true}]:[]),...(o.关联在推?[{id:'px',名:'别家在推项目',主:false,结束:false,说明:null,下一步:null,下一步文字:null,能记:true}]:[])]} 待办计划={[]} 能放公海 新建项目={{节点们:['线索验证'],要下一步:false}}
          只读={o.只读?'全':false} 管理员只读={!!o.管理员只读} 仅看可建项目={!!o.仅看可建} {...(o.合并?{合并口:<合并探针/>,能合并:o.合并,并入话:o.并入话??null}:{})} {...(o.不能转?{能转让客户:false}:{})} {...(o.不能放?{能放公海:false}:{})}
          三态条={o.提醒?{状态:'沉睡',文字:'满 90 天没有有效沟通，也可以用右上角「客户操作」转让或退回公海',悬停:'满 90 天没有有效沟通',旁注:null,按钮们:[{动作:'继续持有',字:'我还在跟',说明:'顺延 30 天',要理由:false,主:true}]}:null}
          项目数据={{...(o.速览?{AI卡钮:<Button type='text' size='small'>战前速览</Button>}:{}),customerId:'a',页签们:签,锁数:o.锁数??0,当前,...(o.新建沟通?{新建沟通:o.新建沟通}:{}),...(o.只看在推?{只看进度在推:true}:{}),...(o.只看?{只看进度数:o.只看,只看进度去:'/customers?q=%E7%94%B2&hl=p9',...(o.按部门?{只看进度按部门:true}:{})}:{})}}
          {...(o.只看某人?{待办挡话:o.只看某人,能新建项目:false}:{})}
          {...(o.疑似?{疑似重复数:o.疑似.数,疑似重复只公海:o.疑似.只公海}:{})}
          {...(o.领取||{})} {...(o.能恢复?{恢复无效:async()=>({ok:true,updated:1,unchanged:0})}:{})} {...(o.公海?{customer:公海客户(o.公海)}:{})}
          {...(o.号码?{号码种类:[{名:'手机',kind:'phone',active:true},{名:'座机',kind:'landline',active:true},{名:'WhatsApp',kind:'whatsapp',active:true}]}:{})} 能删客户={!!o.能删客户} {...(o.删除设定?{删除设定:o.删除设定}:{})} {...(o.在途?{在途删除:{id:'r1'}}:{})}/></QuickNurtureProvider></切换视图Provider>
      </div></main></div></BusinessProvider></App></ConfigProvider>));
    };
    // 受限客户详情（只负责项目的人）：同一套项目区 + 嵌入版 ProjectDetail，左栏客户只读卡
    window.__renderR=(o={})=>{
      window.__sp='';
      const 当前=当前of({...项目们.p1,name:'项目一'+长,能删:!!o.删},true);
      flushSync(()=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div className='shell rail-mini'>{innerWidth>=768&&<nav className='rail' aria-label='主导航'/>}<main className='main app-content' style={{padding:'22px 26px'}}><div>
        <切换视图Provider value={!!o.视图}><RestrictedCustomerDetail 数据={{客户:{id:'a',name:o.公司名||'客户A'},
          卡:{客户:{name:o.公司名||'客户A',shortName:'A',school:null,customerType:null,customerAttr:null,地区:'',addrDetail:null,website:null},联系人:[{name:'王总',position:'采购',给联系方式:true,phone:'138****0001',email:null,wechat:null,号码们:[]},{name:'李工',position:null,给联系方式:false,phone:null,email:null,wechat:null,号码们:[]}]},
          可改联系人:[],项目区:{customerId:'a',页签们:o.空?[]:o.两个?页签们:[页签们[0]],锁数:0,当前:o.空?null:当前,...(o.已并入?{已并入口:<MergedIntoLine 单={{mergeId:'pm1',到id:'pa',到:'留下的项目',at:'2026-11-20T06:05:00.000Z',谁:'测试销售甲',能撤:false,异议:{id:'o1',状态:'可提',过期:false,剩几天:22}}} 项目名='项目一' 去='/customers/a?project=pa' 嵌入/>}:{})},
          沟通:[{id:'rf1',type:'PHONE',method:null,content:'我项目上的沟通',occurredAt:'2026-10-03T02:00:00.000Z',who:'QA',项目:{id:'p1',名:'项目一'}},{id:'rf2',type:'OTHER',method:null,content:'没填方式的沟通',occurredAt:'2026-10-02T02:00:00.000Z',who:'QA',项目:{id:'p1',名:'项目一'}}],
          待办:o.带标?{任务:[{id:'t1',title:'打电话',dueAt:null,dueHasTime:null,接手自:'乙'},{id:'t2',title:'自己建的任务',dueAt:null,dueHasTime:null},{id:'t3',title:'长名任务',dueAt:null,dueHasTime:null,接手自:'AbdulRahmanIbnMohammedAlSaudiArabianTradingCompanyRepresentative'}],计划:[{id:'p1',subject:'回访',plannedAt:null,plannedHasTime:null,接手自:'乙'}]}:{任务:[],计划:[]},号码种类:[],职务选项:[]}}/>
      </切换视图Provider></div></main></div></BusinessProvider></App></ConfigProvider>));
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 点评条?: boolean; 对照?: object[]; 还有?: boolean; 删除设定?: object; 在途?: boolean; 在途项目?: boolean; 视图?: boolean; 能删客户?: boolean; 速览?: boolean; 能恢复?: boolean; 只看在推?: boolean; 公海?: { reason: string; 无效?: boolean; 别线?: boolean }; 领取?: { 能领?: boolean; 原负责人领不回?: boolean }; 都不能记?: boolean; 进来?: string; 只看某人?: string; 新建沟通?: { 能: true } | { 能: false; 原因?: string }; 没在推?: boolean; 关联在推?: boolean; 没沟通?: boolean; 空人?: boolean; 线撤?: { 可撤: boolean; 原因?: string } | null; 疑似?: { 数: number; 只公海: boolean }; 合并?: { 客户: boolean; 联系人: boolean }; 挂一位?: boolean; 并入话?: string; 组员?: boolean | "只看"; 名片?: boolean; 名们?: string[]; hash?: string; 项目改?: Record<string, unknown>; 八人?: boolean; 历史?: boolean; 号码?: boolean; 单?: boolean; 末?: boolean; 选?: string; 空?: boolean; 只读?: boolean; 带标?: boolean; 锁数?: number; 公司名?: string; 多?: boolean; 地址?: string; 删?: boolean; 领不了?: boolean; 提醒?: boolean; 点评?: boolean; 不能转?: boolean; 不能放?: boolean; 售后?: boolean; 售后签?: boolean; 只看?: number; 按部门?: boolean; 仅看可建?: boolean; 管理员只读?: boolean };
/** 右上角下拉（11-21 教练点评改版 PR1：「发起点评 ▾」「更多操作 ▾」；原 11-12「AI / 项目操作 / 客户操作」）：点开，返回菜单 */
const 开菜单 = async (page: Page, 名: "更多操作" | "发起点评") => {
  await page.locator(".rec-head-acts").getByRole("button", { name: new RegExp(名) }).click();
  const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) ul.rec-head-menu").filter({ has: page.locator("li") }).last();
  await 菜单.waitFor();
  return 菜单;
};
/** 菜单里的项：文字（灰着的带 ⊘ 前缀、危险色带 !），分隔线写成「—」，分组小标题写成「#标题」、组里的项接着往下排 */
const 菜单项们 = (菜单: import("playwright").Locator) => 菜单.evaluate((ul) => {
  const 项 = (l: HTMLElement) => l.classList.contains("ant-dropdown-menu-item-divider") ? "—" : `${l.getAttribute("aria-disabled") === "true" ? "⊘" : ""}${l.classList.contains("ant-dropdown-menu-item-danger") ? "!" : ""}${l.innerText.replace(/\s+/g, " ").trim()}`;
  return ([...ul.children] as HTMLElement[]).flatMap(l =>
    l.classList.contains("ant-dropdown-menu-item-divider") ? ["—"]
      : l.classList.contains("ant-dropdown-menu-item-group")
        ? [`#${(l.querySelector(".ant-dropdown-menu-item-group-title") as HTMLElement).innerText.trim()}`, ...([...l.querySelectorAll(":scope > ul > li")] as HTMLElement[]).map(项)]
        : [项(l)]);
});
/** 页头右端那几颗按钮的字 */
const 头按钮 = (page: Page) => page.locator(".rec-head-acts > button").evaluateAll((bs: HTMLElement[]) => bs.map(b => b.innerText.replace(/\s+/g, "")));
it("T-1119：?do=followup 带 focus= 进来，记沟通框照开、那一条也闪一下，参数用完去掉", async () => {
  const { page, errors } = await 开(1366, { 带标: true, 进来: "?do=followup&focus=task:t1" });
  try {
    await page.locator('[data-focus="task:t1"][data-flash]').waitFor({ state: "attached", timeout: 1000 });
    await page.locator(".ant-modal:visible").first().waitFor();
    expect(await page.evaluate(() => location.search)).toBe("");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

async function 开(width: number, o: 参 = {}, height = 800) {
  const page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("http://cust-merge.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://cust-merge.test/customers/a" + (o.进来 ?? "") + (o.hash ?? "")); await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ path: path.resolve("src/app/(app)/projects/[id]/timeline.css") }); // 客户页真页面也引它：手机那两行、「记一条」在电脑上靠它收起
  await page.addScriptTag({ content: bundle });
  await 画(page, o);
  return { page, errors };
}
const 画 = async (page: Page, o: 参) => {
  await page.evaluate(a => (window as unknown as { __render: (o: object) => void }).__render(a), o as object);
  await page.locator(".rec-zone").first().waitFor();
  await page.locator(".rec-contact").first().waitFor();
};
/** 左栏联系人：名字 + 有没有「关键」，按页面上的顺序 */
/** 手机单栏（T-1107）：「客户资料」默认收在抬头下面那一行后面，量或点卡里的东西之前先点开 */
const 点开资料行 = async (page: Page) => {
  const 行 = page.getByTestId("cust-profile-row");
  expect(await 行.getAttribute("aria-expanded")).toBe("false");
  await 行.click();
  await page.locator(".cd-profile-row + .proj-fold").waitFor();
};
const 联系人们 = (page: Page) => page.locator(".rec-rail .rec-contact").evaluateAll((cs: HTMLElement[]) => cs.map(c => c.querySelector(".rec-contact-n")!.textContent + (c.querySelector(".tag-key") ? "*" : "")));

it("页签切换后左栏「关键」跟着换：本项目主联系人排最前，接着本项目联系人（带角色 / 立场），再是这位客户的其他联系人", async () => {
  const { page, errors } = await 开(1366);
  try {
    expect(await 联系人们(page)).toEqual(["王总*", "李工", "陈经理"]);
    expect(await page.locator(".rec-contact-sub").innerText()).toBe("这位客户的其他联系人");
    // D3 起左栏先摊开前 3 位、其余收在「展开其余 N 位」后面：先全摊开再量
    if (await page.locator('.rec-contact-rest-btn[aria-expanded="false"]').count()) await page.locator('.rec-contact-rest-btn[aria-expanded="false"]').click();
    // 李工在本项目里是使用方、支持
    expect(await page.locator(".rec-contact", { hasText: "李工" }).getByTestId("contact-project-role").innerText()).toMatch(/本项目\s*使用方 · 支持/);
    // 页签是到客户详情 ?project= 的链接，当前那个标着（11-23 起每颗至少放得下完整合同号，1366 三栏超长名放一颗，另一个收进「更多」）
    const 页签 = page.locator(".cd-pj-pills").getByRole("tab");
    expect((await 页签.evaluateAll((ts: HTMLElement[]) => ts.map(t => [t.getAttribute("href"), t.getAttribute("aria-selected")])))[0]).toEqual(["/customers/a?project=p1", "true"]);
    // 切到项目二（服务端按 ?project=p2 重画）：关键换成陈经理、排最前；王总变成其他联系人，不再是关键
    await 画(page, { 选: "p2" });
    expect(await 联系人们(page)).toEqual(["陈经理*", "王总", "李工"]);
    if (await page.locator('.rec-contact-rest-btn[aria-expanded="false"]').count()) await page.locator('.rec-contact-rest-btn[aria-expanded="false"]').click();
    expect(await page.locator(".rec-contact", { hasText: "李工" }).getByTestId("contact-project-role").count()).toBe(0);
    expect(await page.locator(".cd-pj-pills").getByRole("tab", { selected: true }).getAttribute("href")).toBe("/customers/a?project=p2");
    expect(await page.locator(".rec-zone").getAttribute("data-project")).toBe("p2");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("受限客户详情：搬来的待办、计划带「从 乙 接手带来」小标，自己建的没有；长名一行省略；1280 / 375 不横滚", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-merge.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
    await page.goto("http://cust-merge.test/customers/a"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    for (const w of [1280, 375]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.evaluate(() => (window as unknown as { __renderR: (o: object) => void }).__renderR({ 带标: true }));
      await page.getByTestId("restricted-customer-detail").waitFor();
      const 行 = (t: string) => page.locator(".rec-task", { hasText: t });
      expect(await page.locator(".rec-task-carry").count(), `宽 ${w}`).toBe(3);
      expect(await 行("回访").locator(".rec-task-carry").innerText()).toBe("从 乙 接手带来");
      expect(await 行("打电话").locator(".rec-task-carry").innerText()).toBe("从 乙 接手带来");
      expect(await 行("自己建的任务").locator(".rec-task-carry").count()).toBe(0);
      const m = await 行("长名任务").locator(".rec-task-carry").evaluate((e) => ({ 高: e.getBoundingClientRect().height, 省略: e.scrollWidth > e.clientWidth }));
      expect(m.高).toBeLessThan(30);
      expect(m.省略).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `宽 ${w}`).toBe(true);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 用例时序（11-12 推送前偶发）：createRoot.render 是排进调度的，__render 返回时 DOM 可能还是上一页签，而 画 等的元素上一页早就有，
// 有负载时就读到旧的「王总*」。__render / __renderR 用 flushSync 画完才返回；这条在同一次 evaluate 里同步读，没 flushSync 必红
it("测试桩：__render 切页签后同步就画好（防读到上一页签的左栏）", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 读 = await page.evaluate(() => { (window as unknown as { __render: (o: object) => void }).__render({ 选: "p2" }); return [...document.querySelectorAll(".rec-rail .rec-contact")].map(c => c.querySelector(".rec-contact-n")!.textContent + (c.querySelector(".tag-key") ? "*" : "")); });
    expect(读).toEqual(["陈经理*", "王总", "李工"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没有项目可选：项目区空状态 +「＋ 新建项目」；关键联系人退回客户级「主要联系人」，不分「其他联系人」", async () => {
  const { page, errors } = await 开(1280, { 空: true });
  try {
    const 空 = page.getByTestId("project-zone-empty");
    expect(await 空.innerText()).toMatch(/这位客户还没有项目/);
    expect(await 空.getByRole("button", { name: /新建项目/ }).count()).toBe(1);
    // 页签行不再摆「＋ 新建项目」；没有项目时「更多操作」里项目那组只剩新建项目（小标题只写「项目」），客户那组照旧
    expect(await page.locator(".cd-zh button, .cd-pj button, .cd-add:not(.cd-add-big)").count()).toBe(0);
    expect(await 菜单项们(await 开菜单(page, "更多操作"))).toEqual(["#项目", "新建项目", "—", "#客户", "客户转让 客户换负责人，名下项目一起走", "—", "!客户退回公海"]);
    await page.keyboard.press("Escape");
    expect(await page.locator(".cd-pj-pills").getByRole("tab").count()).toBe(0);
    expect(await 联系人们(page)).toEqual(["王总*", "李工", "陈经理"]);
    expect(await page.locator(".rec-contact-sub").count()).toBe(0);
    // 没有项目也照样看得到这位客户的沟通记录（只看，不能新建）和待办
    const 沟通 = page.locator(".rec-zone .cd-comm");
    expect(await 沟通.getByText(/客户全部里的沟通/).count()).toBe(5);
    expect(await 沟通.getByRole("button", { name: /新建沟通/ }).count()).toBe(0);
    // 条目和项目页同一个组件（T-1127）：没填沟通方式的显示「—」（11-17），不显示「其他记录」
    expect(await 沟通.locator(".proj-fu-way").allInnerTexts()).toEqual(["电话沟通", "电话沟通", "电话沟通", "电话沟通", "—"]);
    expect(await 沟通.getByText("其他记录").count()).toBe(0);
    expect(await page.locator(".rec-zone").getByText("周五带合同上门").count()).toBe(1);
    // 页头不再有「新开项目」
    expect(await page.getByRole("button", { name: /新开项目/ }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("同事项目只给带锁的个数：不是链接、不是按钮，不露项目名；没有能看的项目时空状态说「没有你能看的项目」", async () => {
  const { page, errors } = await 开(1366, { 锁数: 2 });
  try {
    const 锁 = page.locator(".cd-pj .cd-lock");
    // 正文窄（1366 开着名单）只露锁 + 个数，宽了写「同事项目 2」；读屏都念全
    expect(await 锁.innerText()).toMatch(/^(同事项目\s*)?2$/);
    expect(await 锁.getAttribute("aria-label")).toBe("同事项目 2 个");
    expect(await 锁.locator("svg").count()).toBe(1);
    expect(await 锁.evaluate(el => !!el.closest("a, button") || !!el.querySelector("a, button"))).toBe(false);
    // 两个项目：两颗胶囊都摆着（12-07 起切换条横向滚动，没有「更多」收纳）
    expect(await page.locator(".cd-pj-pills").getByRole("tab").count()).toBe(2);
    expect(await page.locator(".cd-pj-more").count()).toBe(0);
    await 画(page, { 空: true, 锁数: 1 });
    expect(await page.getByTestId("project-zone-empty").innerText()).toMatch(/没有你能看的项目/);
    expect(await page.locator(".cd-pj .cd-lock").count()).toBe(1);
    // 有我能记售后回访的交付结清项目、同事还有锁着的在推项目：标题说「没有你能看的在推项目」，不说「没有在推的项目」（同事明明有在推的）
    await 画(page, { 空: true, 锁数: 1, 售后: true });
    expect(await page.getByTestId("project-zone-empty").locator(".cd-empty-t").innerText()).toBe("没有你能看的在推项目");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("项目区空状态三种组合：没项目 / 只有已分给销售的（只看进度）/ 只看进度 + 锁着的：文案各自准确、不互相矛盾，「我分出去的」链接带搜索和高亮", async () => {
  const { page, errors } = await 开(1366, { 空: true });
  try {
    const 标题 = () => page.getByTestId("project-zone-empty").locator(".cd-empty-t").innerText();
    expect(await 标题()).toBe("这位客户还没有项目");
    expect(await page.getByTestId("project-zone-readonly-hint").count()).toBe(0);
    // 只有只看进度的：不说「还没有项目」
    await 画(page, { 空: true, 只看: 2 });
    expect(await 标题()).toBe("有 2 个项目已分给销售");
    const 提示 = page.getByTestId("project-zone-readonly-hint");
    expect(await 提示.innerText()).toMatch(/进度在这里看/);
    expect(await 提示.getByRole("link").getAttribute("href")).toBe("/customers?q=%E7%94%B2&hl=p9");
    expect(await page.locator(".cd-pj .cd-lock").count()).toBe(0);
    // 只看进度 + 锁着：一句说完，不再说「没有你能看的项目」
    await 画(page, { 空: true, 只看: 2, 锁数: 1 });
    expect(await 标题()).toBe("有 2 个项目已分给销售，另有 1 个你看不到");
    expect(await page.locator(".cd-pj .cd-lock").count()).toBe(1);
    // 只有锁着的：照旧
    await 画(page, { 空: true, 锁数: 1 });
    expect(await 标题()).toBe("没有你能看的项目");
    expect(await page.getByTestId("project-zone-readonly-hint").count()).toBe(0);
    // 有交付结清可记售后回访：标题照旧，只多一行指到「我分出去的」
    await 画(page, { 空: true, 只看: 1, 售后: true });
    expect(await 标题()).toBe("没有在推的项目");
    expect(await page.getByTestId("project-zone-readonly-hint").innerText()).toMatch(/有 1 个项目已分给销售，进度在这里看/);
    // 按部门认的市场成员（没有市场角色、客户页没有「我分出去的」）：原话与市场角色同一套，链接同一个
    await 画(page, { 空: true, 只看: 2, 按部门: true });
    const 部门提示 = page.getByTestId("project-zone-readonly-hint");
    expect(await 部门提示.innerText()).toMatch(/进度在这里看/);
    expect(await 部门提示.innerText()).not.toMatch(/我分出去的/);
    expect(await 部门提示.getByRole("link").getAttribute("href")).toBe("/customers?q=%E7%94%B2&hl=p9");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1024 / 1280 / 1366：页签行一行不换行（三栏窄放不下一颗完整合同号时折成两行，11-23）、右端不再有按钮；页头只有「更多操作 ▾」（项目、客户两组），项目各动作在菜单里、只作用于当前项目；超长项目名、超长公司名省略不撑出、不横滚", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 开(w, { 锁数: 1, 公司名: "超长公司名有限责任公司".repeat(8) });
    try {
      // 11-12 方案一：项目切换在进程卡卡头左边、「完成节点」在同一行右边，一行放下；客户详情不摆三个阶段页签
      const 行 = page.locator(".cd-mid > .ant-card .proj-stage-bar.has-head");
      expect(await page.locator(".rec-zone .proj-stage-tabs").count(), `宽 ${w}`).toBe(0);
      const 量 = await 行.evaluate((el) => {
        const 框 = el.getBoundingClientRect();
        const 块 = [...el.querySelectorAll(".cd-pj-pills > *, .cd-lock, .proj-stage-acts button")].map(b => { const r = b.getBoundingClientRect(); return { 字: (b as HTMLElement).innerText.replace(/\s+/g, ""), 上: r.top, 下: r.bottom, 左: r.left, 右: r.right, 钮: !!b.closest(".proj-stage-acts") }; });
        const 页签 = [...el.querySelectorAll<HTMLElement>(".cd-pj-pills .cd-pj-pill[role=tab]")].map(t => { const n = t.querySelector<HTMLElement>(".cd-pj-nm")!; return { 截: n.scrollWidth > n.clientWidth, title: t.title, 名: n.textContent, 标: t.querySelector(".cd-pj-st")!.textContent }; });
        return { 框: { 左: 框.left, 右: 框.right, 高: 框.height }, 块, 页签, 溢出: el.scrollWidth > el.clientWidth + 1 };
      });
      // 11-23：胶囊至少放得下完整合同号，三栏窄（1024；1280 还带「同事项目」锁）放不下就折两行：项目切换一行、「完成节点」下一行；1366 照旧一行
      const 折了 = await page.locator(".cd-proc .cd-pj[data-wrap]").count() > 0;
      if (w === 1366) expect(折了, `宽 ${w}`).toBe(false);
      const 中 = 量.块.filter(b => !折了 || !b.钮).map(b => (b.上 + b.下) / 2);
      expect(Math.max(...中) - Math.min(...中), `宽 ${w}`).toBeLessThanOrEqual(4);
      // 卡片改进（11-23）：这一行就是进程卡的 48 高卡头
      if (!折了) expect(量.框.高, `宽 ${w}`).toBeLessThanOrEqual(48);
      expect(量.溢出, `宽 ${w}`).toBe(false);
      expect(量.块.some(b => b.字 === "完成节点"), `宽 ${w}`).toBe(true);
      for (const b of 量.块) { expect(b.左, `宽 ${w} ${b.字}`).toBeGreaterThanOrEqual(量.框.左 - 1); expect(b.右, `宽 ${w} ${b.字}`).toBeLessThanOrEqual(量.框.右 + 1); }
      // 胶囊 = 项目名 + 所在阶段（不写具体节点）；超长名省略号 + 悬停全名（title）
      expect(量.页签.every(t => t.标 === "商机"), `宽 ${w}`).toBe(true);
      expect(量.页签.some(t => t.截), `宽 ${w}`).toBe(true);
      for (const t of 量.页签) expect(t.title.startsWith(t.名!)).toBe(true);
      // 卡片改进（11-23）：项目名已经在进程卡卡头的胶囊里，右栏卡头只写「项目资料」
      expect(await page.locator(".cd-side .ant-card-head-title").first().innerText()).toBe("项目资料");
      // 页头：下拉和客户名同一行、不折行；没有「AI」按钮（11-21 PR1 去掉，AI 从浮标 / ⌘J 进）
      expect(await 头按钮(page)).toEqual(["更多操作"]);
      const [名, 排] = await Promise.all([page.locator(".rec-head-id").boundingBox(), page.locator(".rec-head-acts").boundingBox()]);
      expect(排!.y, `宽 ${w}`).toBeLessThan(名!.y + 名!.height);
      expect(await page.locator(".rec-head-acts button").evaluateAll((bs: HTMLElement[]) => bs.every(b => b.getBoundingClientRect().height <= 40))).toBe(true);
      // 更多操作：项目组小标题灰字「项目 · 名字（节点）」（设计语言 D2 · M1-b）（超长一行省略、title 全名），新建、转让，细线后红字的退回公海（12-25 改版乙第 4 条：危险项放所属组最后）；再是客户组
      const 菜单 = await 开菜单(page, "更多操作");
      const 项们 = await 菜单项们(菜单);
      expect(项们.slice(1), `宽 ${w}`).toEqual(["新建项目", "项目转让", "—", "!项目退回公海", "—", "#客户", "客户转让 客户换负责人，名下项目一起走", "—", "!客户退回公海"]);
      expect(项们[0]).toMatch(/^#项目 · 项目一/);
      expect(项们[0]).not.toContain("当前：");
      const 名格 = 菜单.locator(".rec-menu-cur-t").first();
      expect(await 名格.getAttribute("title")).toMatch(/^项目 · 项目一超长项目名字.*（.+）$/);
      expect(await 名格.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).whiteSpace === "nowrap")).toBe(true);
      // 点「项目转让」开的是项目那只框
      await 菜单.getByRole("menuitem", { name: /^项目转让$/ }).click();
      expect(await page.getByRole("dialog").locator(".ant-modal-title").innerText()).toBe("项目转让");
      // 整页不横滚，右栏在 1280 也还是右栏（和中栏并排、顶边对齐）
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `宽 ${w}`).toBe(true);
      const [中栏, 右栏] = await Promise.all([page.locator(".cd-mid").boundingBox(), page.locator(".cd-side").boundingBox()]);
      expect(右栏!.x, `宽 ${w}`).toBeGreaterThan(中栏!.x + 中栏!.width - 1);
      expect(Math.abs(右栏!.y - 中栏!.y), `宽 ${w}`).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("更多操作：项目组、客户组，删除项目放项目组最后、危险色、危险项上面一条线，点了走原来的确认；领取灰着时菜单项灰着并写原因", async () => {
  const { page, errors } = await 开(1280, { 删: true, 领不了: true });
  try {
    const 菜单 = await 开菜单(page, "更多操作");
    const 项们 = await 菜单项们(菜单);
    expect(项们.slice(1)).toEqual(["新建项目", "⊘领取 你是原负责人，不能领回", "项目转让", "—", "!项目退回公海", "!删除项目", "—", "#客户", "客户转让 客户换负责人，名下项目一起走", "—", "!客户退回公海"]);
    await 菜单.getByRole("menuitem", { name: /删除项目/ }).click();
    // 后果框（PR5a，替代 modal.confirm）：标题、删前清点写在框里，取消关掉
    const 删框 = page.getByRole("dialog").filter({ hasText: "删除这个项目？" });
    await 删框.waitFor();
    await 删框.getByRole("button", { name: /取\s*消/ }).click();
    await 删框.waitFor({ state: "hidden" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("项目区正在提交（退回公海还没回来）：页头「更多操作 ▾」里对当前项目的几项灰着写「正在处理」，新建项目、客户那组照常能点", async () => {
  const { page, errors } = await 开(1280, { 删: true });
  try {
    await page.evaluate(() => { (window as unknown as { __挂起: boolean }).__挂起 = true; });
    await (await 开菜单(page, "更多操作")).getByRole("menuitem", { name: /项目退回公海/ }).click();
    const 框 = page.getByRole("dialog", { name: "把项目退回公海？" });
    await 框.getByRole("button", { name: "项目退回公海" }).click();
    await expect.poll(() => 框.getByRole("button", { name: "项目退回公海" }).evaluate(b => b.classList.contains("ant-btn-loading"))).toBe(true);
    await 框.getByRole("button", { name: /取\s*消/ }).click();
    const 菜单 = await 开菜单(page, "更多操作");
    const 项们 = await 菜单项们(菜单);
    expect(项们.slice(1)).toEqual(["新建项目", "⊘项目转让 正在处理上一步，稍等", "—", "⊘!项目退回公海 正在处理上一步，稍等", "⊘!删除项目 正在处理上一步，稍等", "—", "#客户", "客户转让 客户换负责人，名下项目一起走", "—", "!客户退回公海"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1280, 1366, 1440])("提醒条 %ipx：在项目区中栏、进程卡正上方，宽度等于中栏；进程卡和右栏项目资料顶边对齐；没有提醒不占位", async (w) => {
  const { page, errors } = await 开(w, { 提醒: true });
  try {
    const 条 = page.getByTestId("tri-state-bar");
    expect(await 条.count()).toBe(1);
    // 不在客户名下面通栏，在项目区那张网格里
    expect(await 条.evaluate(el => !!el.closest(".rec-zone .cd-zb > .cd-alert"))).toBe(true);
    const [框, 中栏, 右栏, 进程卡] = await Promise.all([条.boundingBox(), page.locator(".cd-mid").boundingBox(), page.locator(".cd-side").boundingBox(), page.locator(".cd-mid > .ant-card").first().boundingBox()]);
    // 和中栏那一列同宽（量进程卡：D2 起中栏是一扇自己滚的窗，左右各让 4px 给卡片阴影，栏框比列宽 8px）
    expect(Math.abs(框!.x - 进程卡!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(框!.width - 进程卡!.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(框!.x - 中栏!.x)).toBeLessThanOrEqual(5);
    expect(框!.y + 框!.height).toBeLessThanOrEqual(进程卡!.y + 1);
    expect(Math.abs(右栏!.y - 中栏!.y)).toBeLessThanOrEqual(1);
    expect(await page.locator(".rec-head + [data-testid=tri-state-bar]").count()).toBe(0);
    expect(await 条.innerText()).toContain("右上角「客户操作」"); // 桩里的话（服务端那句 11-21 起说「更多操作」，见 ent-tri-state-detail.test.ts）
    // 没有提醒：不占位，中栏、右栏照样对齐
    await 画(page, {});
    expect(await page.locator(".cd-alert").count()).toBe(0);
    const [中2, 右2] = await Promise.all([page.locator(".cd-mid").boundingBox(), page.locator(".cd-side").boundingBox()]);
    expect(Math.abs(右2!.y - 中2!.y)).toBeLessThanOrEqual(1);
    // 没有项目：提醒条仍在项目区顶上
    await 画(page, { 空: true, 提醒: true });
    expect(await page.locator(".rec-zone > .cd-alert [data-testid=tri-state-bar]").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("项目区里：中栏 阶段 → 沟通 → 待办 → 卡点，右栏项目资料在最上；沟通默认「本项目」，切「这位客户全部」列客户时间线、切回只列本项目", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 中 = await page.locator(".cd-mid > *").evaluateAll((es: HTMLElement[]) => es.filter(e => e.getClientRects().length).map(e => e.querySelector(":scope > .proj-fold-btn, :scope > .ant-card > .ant-card-head .split-caret")?.getAttribute("aria-label") ?? e.className));
    // 卡点默认收着（同项目详情）
    expect(中.filter(x => /^(收起|展开)/.test(x)).map(x => x.replace(/^(收起|展开)/, ""))).toEqual(["沟通记录", "待办", "当前卡点"]);
    expect(中[0]).toMatch(/ant-card/);
    // 卡片改进（11-23）：项目名已经在进程卡卡头的胶囊里，右栏卡头只写「项目资料」
    expect(await page.locator(".cd-side .ant-card-head-title").first().innerText()).toBe("项目资料");
    const 卡 = page.locator(".cd-comm");
    expect(await 卡.getByRole("button", { name: "本项目" }).getAttribute("aria-pressed")).toBe("true");
    expect(await 卡.getByText(/挂在项目一.*上的沟通/).count()).toBe(1);
    expect(await 卡.getByText(/客户全部里的沟通/).count()).toBe(0);
    // 新建沟通是卡头的主按钮，记到当前页签的项目上
    expect(await 卡.locator(".ant-card-extra").getByRole("button", { name: /新建沟通/ }).evaluate(el => el.classList.contains("ant-btn-primary"))).toBe(true);
    await 卡.getByRole("button", { name: "这位客户全部" }).click();
    expect(await 卡.getByText(/客户全部里的沟通/).count()).toBe(5);
    // 卡片改进（11-23）：计数拆成 .mod-cnt，innerText 会在两段之间插换行，取 textContent
    expect(await 卡.locator(".ant-card-head-title").textContent()).toMatch(/沟通记录（5）/);
    await 卡.getByRole("button", { name: "本项目" }).click();
    expect(await 卡.getByText(/客户全部里的沟通/).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1366, 390])("同一条沟通在「本项目」和「这位客户全部」长一个样，全部只多「项目：名」%ipx（T-1127）", async (w) => {
  const 条 = { id: "same1", type: "OTHER", method: null, initiator: null, content: "两边都有的这一条", occurredAt: "2000-10-03T02:00:00.000Z", node: "方案报价" };
  const { page, errors } = await 开(w, {
    项目改: { followUps: [{ ...条, who: "QA", 版本: "v1", 我记的: false }] },
    对照: [{ ...条, ownerName: "QA", title: "", status: "已完成", duration: null, dueAt: null, participants: null, sourceText: null, contactName: null, contactPosition: null, contactId: null, opportunityId: null, updatedAt: "2000-10-03T02:00:00.000Z", 项目: { id: "p1", 名: "项目一" } }],
  });
  try {
    const 卡 = page.locator(".cd-comm");
    const 量 = () => 卡.locator(".proj-follow-row").filter({ hasText: "两边都有的这一条" }).evaluate((el) => {
      const c = el.cloneNode(true) as HTMLElement;
      c.querySelector(".rec-sum-proj")?.parentElement?.remove();
      c.removeAttribute("id");
      return { 结构: c.outerHTML, 钮: [...el.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent), 字号: getComputedStyle(el.querySelector(".proj-fu-m")!).fontSize, 撑出: el.scrollWidth > el.clientWidth + 1, 方式: [el.querySelector(".proj-fu-way")!.textContent, getComputedStyle(el.querySelector(".proj-fu-way")!).color] };
    });
    const 本项目 = await 量();
    // 没填方式：两边都是灰色「—」，不写「其他方式」（11-17）
    const 灰 = await page.evaluate(() => { const s = document.createElement("span"); s.style.color = "var(--text-muted)"; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
    expect(本项目.方式).toEqual(["—", 灰]);
    await 卡.getByRole("button", { name: "这位客户全部" }).click();
    await 卡.locator(".rec-sum-proj").waitFor();
    expect(await 卡.locator(".rec-sum-proj").innerText()).toBe("项目：项目一");
    expect(await 量()).toEqual(本项目);
    expect(本项目.撑出).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1366, 390])("记项目进程时沟通卡切在「这位客户全部」且收着 %ipx：记完切回本项目、展开，提示看得见；手机顶上两行点了也切回来（T-0727）", async (w) => {
  const 进程们 = [{ id: "n0", kind: "内部会议", content: "早先记的进程", node: "方案报价", who: "QA", occurredAt: "2000-10-04T02:00:00.000Z", 接手前: false }];
  const { page, errors } = await 开(w, { 项目改: { 进程们, nextStepShow: "2000-11-01", contact: { id: "c1", name: "王总", position: null } } });
  try {
    const 卡 = page.locator(".cd-comm");
    const 本项目 = 卡.getByRole("button", { name: "本项目" });
    await 卡.getByRole("button", { name: "这位客户全部" }).click();
    if (w < 768) {
      await page.locator(".tl-glance button").last().click();
      expect(await 本项目.getAttribute("aria-pressed")).toBe("true");
      await page.locator("#note-n0").waitFor();
      await 卡.getByRole("button", { name: "这位客户全部" }).click();
    }
    await 卡.locator(".ant-card-head .split-caret").click();
    await 卡.getByRole("button", { name: /新建沟通/ }).click();
    const 框 = page.locator(".follow-modal");
    await 框.locator('[data-fk="对接联系人"] .ant-select').hover();
    await 框.locator('[data-fk="对接联系人"] .ant-select-clear').click();
    await 框.locator("textarea").first().fill("内部过了一遍方案");
    await 框.getByRole("button", { name: "记为项目进程" }).click();
    await page.locator(".tl-done").waitFor();
    expect(await 本项目.getAttribute("aria-pressed")).toBe("true");
    expect(await 卡.locator(".ant-card-head .split-caret").getAttribute("aria-expanded")).toBe("true");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("只读的客户（全只读）：页头、项目区都没有写入口", async () => {
  const { page, errors } = await 开(1366, { 只读: true });
  try {
    for (const 名 of [/客户转让/, /客户退回公海/, /项目转让/, /项目退回公海/, /新建沟通/, /新增沟通/, /新建待办/, /新建项目/, /完成节点/, /编辑联系人/]) {
      expect(await page.getByRole("button", { name: 名 }).count(), String(名)).toBe(0);
    }
    expect(await page.locator(".cd-add, .rec-head-acts").count()).toBe(0);
    expect(await page.getByRole("button", { name: /更多操作|发起点评|项目操作|客户操作/ }).count()).toBe(0);
    // 页签照样能切（只是看）
    expect(await page.locator(".cd-pj-pills").getByRole("tab").count()).toBe(2);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 11-12 用户「模块内的按钮格式保持一致，都以完成节点为参照」：中栏沟通 / 待办 / 卡点卡头是连体按钮（左半主动作、右半收起展开） */
const 连体们 = (page: Page) => page.locator(".cd-mid > .proj-fold").evaluateAll((fs: HTMLElement[]) => fs.map(f => {
  const 组 = f.querySelector(":scope > .ant-card > .ant-card-head .ant-card-extra .split-btn");
  const 钮 = 组 ? [...组.querySelectorAll("button")] : [];
  const 尾 = 钮.at(-1);
  return {
    名: 尾?.getAttribute("aria-label") ?? "", 色: 组 ? [...组.classList].find(c => /^split-(brand|plain|success)$/.test(c)) ?? "" : "",
    独: 组?.classList.contains("split-solo") ?? false, 字: 钮.slice(0, -1).map(b => b.textContent!.trim()),
    右半: !!尾?.classList.contains("split-caret"), 散钮: f.querySelectorAll(":scope > .proj-fold-btn").length,
    贴: 钮.length === 2 ? Math.abs(钮[0].getBoundingClientRect().right - 钮[1].getBoundingClientRect().left) <= 1 : null,
  };
}));

/* ---------- 11-21 教练点评改版 PR1：页头「发起点评 ▾」「更多操作 ▾」 ---------- */
it.each([
  // [角色, 参, 页头右端]：发起点评只给能发的人（P-教练-11/12/13：教练、实线 / 虚线上级、条线总管理、系统管理员），项目负责人本人、只读管理员不摆（不是灰着）
  ["销售（项目负责人本人）", { 点评: false }, ["更多操作"]],
  ["销售管理（实线上级，能转让、能退回、能发点评）", { 点评: true }, ["发起点评", "更多操作"]],
  ["销售教练（全只读，能发点评）", { 点评: true, 只读: true }, ["发起点评"]],
  ["只读管理员（全只读，看得到主题不能发）", { 点评: false, 只读: true }, []],
] as const)("页头按角色：%s", async (_角色, o, 期望) => {
  const { page, errors } = await 开(1366, o);
  try {
    expect(await 头按钮(page)).toEqual([...期望]);
    expect(await page.getByRole("button", { name: /^AI$/ }).count()).toBe(0);
    if (!期望.length) expect(await page.locator(".rec-head-acts").count()).toBe(0);
    // 「发起点评」在左、「更多操作」永远在最右
    if (期望.length === 2) {
      const [左, 右] = await Promise.all([page.getByTestId("coach-topic-new").boundingBox(), page.getByTestId("rec-more-ops").boundingBox()]);
      expect(左!.x + 左!.width).toBeLessThanOrEqual(右!.x);
    }
    // 沟通卡头不再有「发起主题 / 发起点评」：只剩「隐藏接手前」（有接手前的沟通才有）和「新建沟通」
    const 卡头 = page.locator(".cd-comm .ant-card-extra");
    expect(await 卡头.getByTestId("coach-topic-new").count()).toBe(0);
    expect(await 卡头.getByRole("button", { name: /发起主题|发起点评/ }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「更多操作 ▾」= 原「项目操作」+「客户操作」的并集，一项不丢；客户那组只剩一项、项目那组没有时各自照样分组", async () => {
  const 原项目操作 = ["新建项目", "项目转让", "项目退回公海", "删除项目"];
  const 原客户操作 = ["客户转让", "客户退回公海"];
  const 名 = (xs: string[]) => xs.filter(x => x !== "—" && !x.startsWith("#")).map(x => x.replace(/^[⊘!]+/, "").split(" ")[0]);
  const { page, errors } = await 开(1280, { 删: true });
  try {
    const 项们 = await 菜单项们(await 开菜单(page, "更多操作"));
    expect(名(项们).sort()).toEqual([...原项目操作, ...原客户操作].sort());
    expect(项们.filter(x => x.startsWith("#")).map(x => x.replace(/ · .*/, ""))).toEqual(["#项目", "#客户"]);
    await page.keyboard.press("Escape");
    // 不能转客户：客户组只剩「客户退回公海」
    await 画(page, { 删: true, 不能转: true });
    expect(名(await 菜单项们(await 开菜单(page, "更多操作")))).toEqual(["新建项目", "项目转让", "项目退回公海", "删除项目", "客户退回公海"]);
    await page.keyboard.press("Escape");
    // 客户组一项都没有：连小标题「客户」一起不出，也没有多余的分隔线
    await 画(page, { 不能转: true, 不能放: true });
    const 只项目 = await 菜单项们(await 开菜单(page, "更多操作"));
    expect(只项目.some(x => x === "#客户")).toBe(false);
    // 剩下唯一一条线是项目组里危险项（退回公海）前面那条（审看 20）
    expect(只项目.filter(x => x === "—")).toEqual(["—"]);
    expect(名(只项目.slice(只项目.indexOf("—") + 1))).toEqual(["项目退回公海"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「发起点评 ▾」：小标题当前项目（节点）；写点评开原「发起主题」那只框（标题改叫写点评）；录音点评灰着、写「录音点评没有开放给你」、点了什么都不开", async () => {
  const { page, errors } = await 开(1366, { 点评: true });
  try {
    const 菜单 = await 开菜单(page, "发起点评");
    expect(await 菜单项们(菜单)).toEqual([expect.stringMatching(/^#项目 · 项目一.*（方案报价）$/), "写点评 打字写，和原来的「发起主题」一样", "⊘录音点评 录音点评没有开放给你"]);
    expect(await page.getByTestId("coach-review-voice").getAttribute("title")).toBe("录音点评没有开放给你");
    // 灰着的项 Playwright 点不进（CI 上 force 也报「不在视口里」）：直接派一个 click 事件，看它什么都不做
    await 菜单.getByRole("menuitem", { name: /^录音点评/ }).dispatchEvent("click");
    await page.waitForTimeout(150);
    expect(await page.locator(".ant-modal").count()).toBe(0);
    // 写点评：原来那只框，项目 / 节点 / 填写人锁定、会通知负责人
    if (!(await 菜单.isVisible())) await 开菜单(page, "发起点评");
    // 同上，这只下拉在 CI 上量出来不在视口里（只在这个用例的页面里），点击用派事件，不靠坐标
    await page.getByRole("menuitem", { name: /^写点评/ }).dispatchEvent("click");
    const 框 = page.locator(".ant-modal");
    await 框.waitFor();
    expect(await 框.locator(".ant-modal-title").innerText()).toBe("写点评");
    expect(await 框.innerText()).toMatch(/会通知\s*项目负责人 · 同事乙/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1280, 1366])("%ipx 超长公司名：「发起点评 ▾」「更多操作 ▾」和客户名同一行、不折行、不越出页面，整页不横滚", async (w) => {
  const { page, errors } = await 开(w, { 点评: true, 公司名: "超长公司名有限责任公司".repeat(8) });
  try {
    expect(await 头按钮(page)).toEqual(["发起点评", "更多操作"]);
    const 量 = await page.evaluate(() => {
      const 名 = document.querySelector(".rec-head-id")!.getBoundingClientRect();
      const 钮 = [...document.querySelectorAll(".rec-head-acts > button")].map(b => b.getBoundingClientRect());
      const 头 = document.querySelector(".rec-head")!.getBoundingClientRect();
      return {
        同一行: 钮.every(b => b.top < 名.bottom && b.bottom > 名.top),
        折行: 钮.filter(b => b.height > 40).length,
        越框: 钮.filter(b => b.right > 头.right + 1 || b.right > document.documentElement.clientWidth).length,
        横滚: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    expect(量).toEqual({ 同一行: true, 折行: 0, 越框: 0, 横滚: false });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([390, 375])("手机 %ipx：名字一行，下面「发起点评 ▾」「更多操作 ▾」两颗各占一半、同一行，不横滚", async (w) => {
  const { page, errors } = await 开(w, { 点评: true, 公司名: "超长公司名有限责任公司".repeat(4) }, 900);
  try {
    expect(await 头按钮(page)).toEqual(["发起点评", "更多操作"]);
    const 量 = await page.evaluate(() => {
      const 名 = document.querySelector(".rec-head-id")!.getBoundingClientRect();
      const 排 = document.querySelector(".rec-head-acts")!.getBoundingClientRect();
      const 头 = document.querySelector(".rec-head")!.getBoundingClientRect();
      const [a, b] = [...document.querySelectorAll(".rec-head-acts > button")].map(x => x.getBoundingClientRect());
      return {
        在名字下面: a.top >= 名.bottom - 1, 同一行: Math.abs(a.top - b.top) <= 1, 各半: Math.abs(a.width - b.width) <= 2,
        占满: 排.width >= 头.width - 2, 左右: a.right <= b.left, 折行: [a, b].filter(x => x.height > 40).length,
        横滚: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    expect(量).toEqual({ 在名字下面: true, 同一行: true, 各半: true, 占满: true, 左右: true, 折行: 0, 横滚: false });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("中栏连体按钮：沟通（品牌蓝）、待办 / 卡点（描边）左半主动作、右半收起；不再有单独的收起钮；完成节点照旧", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 们 = await 连体们(page);
    expect(们.map(x => [x.名, x.色, x.字, x.右半, x.散钮, x.贴])).toEqual([
      ["收起沟通记录", "split-brand", ["新建沟通"], true, 0, true],
      ["收起待办", "split-plain", ["新建待办"], true, 0, true],
      // 这份桩里卡点不能发（卡点.能发 = false）：左半不给，只剩右半
      ["展开当前卡点", "split-plain", [], true, 0, null],
    ]);
    // 完成节点那颗还是原样：绿色连体、右半是「更多进程操作」下拉
    const 完 = page.locator(".proj-stage-acts .split-btn.split-success");
    expect(await 完.getByRole("button", { name: "完成节点" }).count()).toBe(1);
    expect(await 完.getByRole("button", { name: "更多进程操作" }).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("连体右半管收起 / 展开：只藏卡身、留卡头和左半主动作，箭头跟着翻，aria-expanded 跟着变", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 壳 = page.locator(".cd-mid > .proj-fold").nth(1);
    const 身 = 壳.locator(":scope > .ant-card > .ant-card-body");
    await expect.poll(() => 身.isVisible()).toBe(true);
    await 壳.getByRole("button", { name: "收起待办" }).click();
    await expect.poll(() => 身.isVisible()).toBe(false);
    const 右 = 壳.getByRole("button", { name: "展开待办" });
    expect(await 右.getAttribute("aria-expanded")).toBe("false");
    expect(await 壳.getByRole("button", { name: /新建待办/ }).isVisible()).toBe(true);
    await 右.click();
    await expect.poll(() => 身.isVisible()).toBe(true);
    expect(await 壳.getByRole("button", { name: "收起待办" }).getAttribute("aria-expanded")).toBe("true");
    // 卡点默认收着，点右半摊开
    const 卡点 = page.locator("#project-blockers");
    await 卡点.getByRole("button", { name: "展开当前卡点" }).click();
    await expect.poll(() => 卡点.locator(":scope > .ant-card > .ant-card-body").isVisible()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("只读（没权限）：连体只剩右半那颗收起钮，照样能收起展开", async () => {
  const { page, errors } = await 开(1366, { 只读: true });
  try {
    const 们 = await 连体们(page);
    expect(们.map(x => [x.名, x.独, x.字, x.右半])).toEqual([
      ["收起沟通记录", true, [], true],
      ["收起待办", true, [], true],
      ["展开当前卡点", true, [], true],
    ]);
    await page.getByRole("button", { name: "收起沟通记录" }).click();
    await expect.poll(() => page.locator("#project-follow > .ant-card > .ant-card-body").isVisible()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 11-12 用户：客户详情三栏的叫法——左栏客户的、中栏待办是客户全部 / 卡点是当前项目、右栏都带「项目」（src/components/project/card-names.tsx） */
it("客户详情三栏叫法：左栏客户资料 / 客户联系人 / 关联组织；中栏待办、当前卡点、沟通记录不改；右栏卡名都带「项目」", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 题们 = (sel: string) => page.locator(sel).evaluateAll((es: HTMLElement[]) => es.map(e => e.innerText.replace(/（[\s\S]*$/, "").trim()));
    expect(await 题们(".rec-rail .rec-sec-t > span:first-child, .rec-rail .ant-card-head-title")).toEqual(expect.arrayContaining(["客户资料", "客户联系人"]));
    expect(await 题们(".cd-mid > .proj-fold > .ant-card .ant-card-head-title")).toEqual(["沟通记录", "待办", "当前卡点"]);
    const 右 = await 题们(".cd-side > .proj-fold > .ant-card > .ant-card-head .ant-card-head-title");
    expect(右.length).toBeGreaterThan(0);
    for (const t of 右) expect(t, t).toMatch(/^项目/);
    // 收起钮的读屏名跟着标题走
    expect(await page.getByRole("button", { name: "收起待办" }).count()).toBe(1);
    expect(await page.locator('.cd-mid .proj-mod-body[aria-label="待办"]').count()).toBe(1);
    expect(await page.getByRole("button", { name: "展开当前卡点" }).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("手机单栏：客户名和客户按钮 → 客户资料一行（T-1107，点开就在它下面）→ 客户联系人（D3 · M0-2 挪到页头下）→ 卡头项目切换 → 阶段 → 沟通 → 待办 → 卡点 → 项目资料；不横滚", async () => {
  const { page, errors } = await 开(375, {}, 900);
  try {
    await expect.poll(() => page.locator(".rec.rec-cd").evaluate(el => el.classList.contains("rec-1col"))).toBe(true);
    const 上 = (s: string) => page.locator(s).first().evaluate(el => el.getBoundingClientRect().top);
    await 点开资料行(page);
    const 顺序 = [
      ".rec-head",
      ".cd-profile-row",
      ".cd-profile-row + .proj-fold",
      "#cust-contacts",
      ".cd-mid > .ant-card",
      "#project-follow",
      '.cd-mid > .proj-fold:has(.split-caret[aria-label="收起待办"])',
      "#project-blockers",
      ".cd-side",
    ];
    const 高们 = [];
    for (const s of 顺序) 高们.push(await 上(s));
    for (let i = 1; i < 高们.length; i++) expect(高们[i], `${顺序[i - 1]} → ${顺序[i]}`).toBeGreaterThan(高们[i - 1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("项目多（8 个）、1024 / 1280 宽：切换条一行横向滚动（不折行、页面不横滚、没有「更多」）；选中的滚进可见区；锁一直看得见；点一颗胶囊就切项目", async () => {
  for (const w of [1024, 1280]) {
    const { page, errors } = await 开(w, { 多: true, 末: true, 锁数: 3 });
    try {
      const 行 = page.locator(".cd-pj");
      const 排 = page.locator(".cd-pj-pills");
      const 胶囊 = 排.getByRole("tab");
      expect(await page.locator(".cd-pj-more").count(), `宽 ${w}`).toBe(0);
      expect(await 胶囊.count(), `宽 ${w}`).toBe(8);
      // 放不下：条自己横滚，行和页面不溢出
      expect(await 排.evaluate((el) => el.scrollWidth > el.clientWidth + 1), `宽 ${w}`).toBe(true);
      expect(await 行.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      // 选中的（排在最后的项目一）在可见区里
      const 选中 = 排.getByRole("tab", { selected: true });
      expect(await 选中.getAttribute("href")).toBe("/customers/a?project=p1");
      expect(await 选中.evaluate((el) => { const r = el.getBoundingClientRect(), b = el.parentElement!.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1; }), `宽 ${w}`).toBe(true);
      // 滚得动的一头出箭头
      expect(await page.getByRole("button", { name: /往(左|右)看项目/ }).count(), `宽 ${w}`).toBeGreaterThan(0);
      const 点得着 = (sel: string) => page.locator(sel).first().evaluate((el) => {
        const r = el.getBoundingClientRect();
        const 中 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.width > 0 && !!中 && (中 === el || el.contains(中));
      });
      expect(await 点得着(".cd-pj .cd-lock")).toBe(true);
      // 点一颗别的 = 换地址切过去
      // 带 末 时第一颗是 p2（选中的项目一排在最后），挑第二颗（q0）点：是「别的」项目，地址是 q 开头
      const 另 = 胶囊.nth(1);
      await 另.scrollIntoViewIfNeeded();
      await 另.click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __换?: string }).__换)).toMatch(/^\/customers\/a\?project=q\d$/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

/* 11-12 用户看 3702「按钮位置没对齐」：中栏四颗连体按钮（完成节点 / 新建沟通 / 新建待办 / 新建卡点）右边缘一条竖线、同高、同字号，右半箭头同宽同图标 */
it.each([[1024, false], [1280, false], [1366, false], [1280, true], [1366, true]] as const)("%ipx 名单 %s：中栏四颗连体按钮右边缘对齐、同高同字号，右半箭头同宽同图标", async (w, 名单) => {
  const { page, errors } = await 开(w, {});
  try {
    if (名单) await page.evaluate(() => { const r = document.querySelector(".rec-page") as HTMLElement; r.style.marginLeft = "280px"; });
    const 量 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".cd-mid .split-btn")].map(g => {
      const bs = [...g.querySelectorAll<HTMLElement>(":scope > .ant-btn, :scope > * > .ant-btn")];
      const 尾 = bs.at(-1)!;
      const r = g.getBoundingClientRect(), t = 尾.getBoundingClientRect();
      const 字 = bs.length > 1 ? getComputedStyle(bs[0]).fontSize : "";
      const svg = 尾.querySelector("svg");
      return { 名: bs[0].textContent!.trim() || 尾.getAttribute("aria-label"), 右: Math.round(r.right), 高: Math.round(r.height), 字, 尾宽: Math.round(t.width), 图: svg ? `${svg.getAttribute("viewBox")}|${Math.round(svg.getBoundingClientRect().width)}` : "" };
    }));
    expect(量.length).toBe(4);
    expect(new Set(量.map(x => x.右)).size, JSON.stringify(量)).toBe(1);
    expect(new Set(量.map(x => x.高)).size, JSON.stringify(量)).toBe(1);
    expect(new Set(量.filter(x => x.字).map(x => x.字)).size, JSON.stringify(量)).toBe(1);
    expect(new Set(量.map(x => x.尾宽)).size, JSON.stringify(量)).toBe(1);
    expect(new Set(量.map(x => x.图)).size, JSON.stringify(量)).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("卡头行首「项目」两个字：12-07 起和「客户资料」「项目资料」同一档模块标题（字号、字重、颜色一致），项目名放进切换条（单项目、多项目都是）", async () => {
  for (const o of [{ 单: true }, {}]) {
    const { page, errors } = await 开(1280, o);
    try {
      const 量 = (sel: string) => page.locator(sel).first().evaluate(el => { const s = getComputedStyle(el); return [s.fontSize, s.fontWeight, s.color]; });
      expect(await 量(".cd-pj .cd-cap")).toEqual(await 量(".cd-side .ant-card-head-title"));
      expect(await page.locator(".cd-pj-pills .cd-pj-pill").count()).toBeGreaterThan(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("页签变少（router.refresh 后项目删了 / 转走了）：上一轮量出来的下标越界也不崩，照新的页签重排", async () => {
  const { page, errors } = await 开(1024, { 多: true, 末: true, 锁数: 3 });
  try {
    await expect.poll(() => page.locator(".cd-pj-pills").getByRole("tab").count()).toBe(8);
    // 同一个根重画（状态留着）：8 个项目变回 2 个（短名字，两颗都放得下）
    await 画(page, { 名们: ["项目一", "项目二"] });
    await expect.poll(() => page.locator(".cd-pj-pills").getByRole("tab").count()).toBe(2);
    expect(await page.locator(".cd-pj-pills").getByRole("tab", { selected: true }).getAttribute("href")).toBe("/customers/a?project=p1");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("有结局的项目胶囊写结局（同原页签），没有的写所在阶段带阶段色点", async () => {
  const { page, errors } = await 开(1920, { 多: true, 名们: Array.from({ length: 8 }, (_, i) => `项目${i + 1}`) });
  try {
    const 标们 = await page.locator(".cd-pj-pills [role=tab]").evaluateAll((ts: HTMLElement[]) => ts.map(t => t.querySelector(".cd-pj-st")!.textContent));
    // 12-07：胶囊里阶段是小一档的次文字色字，不再带阶段色点
    expect(标们[2]).toBe("丢单");
    expect(标们[3]).toBe("订单");
    expect(标们[0]).toBe("商机");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("只有 1 个项目：切换条里就一颗胶囊（项目名加粗一行省略、悬停全文、后面小一档写所在阶段）；右栏卡头只写「项目资料」", async () => {
  const { page, errors } = await 开(1280, { 单: true });
  try {
    const 签 = page.getByRole("tab");
    expect(await 签.count()).toBe(1);
    expect(await 签.locator(".cd-pj-nm").innerText()).toMatch(/^项目一超长项目名字/);
    expect(await 签.getAttribute("title")).toMatch(/^项目一.* · 商机$/);
    expect(await 签.locator(".cd-pj-nm").evaluate(el => getComputedStyle(el).fontWeight)).toBe("600");
    expect(await 签.locator(".cd-pj-st").innerText()).toBe("商机");
    expect(await page.locator(".cd-side .ant-card-head-title").first().innerText()).toBe("项目资料");
    expect(await page.locator(".proj-stage-tabs").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[T-0285] 整页接上了键：T 开新建待办、C 开记沟通，按钮悬停带键名", async () => {
  const { page, errors } = await 开(1366);
  try {
    expect(await page.getByTestId("follow-card-new").getAttribute("title")).toBe("新建沟通（C）");
    expect(await page.locator('button[data-detail-key="T"]').getAttribute("title")).toBe("新建待办（T）");
    await page.keyboard.press("t");
    await page.getByTestId("task-form-open").waitFor({ state: "attached" });
    await page.keyboard.press("c");
    await page.getByRole("dialog").first().waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[T-0285] 只读的客户：C / T 按了什么都不开", async () => {
  const { page, errors } = await 开(1366, { 只读: true });
  try {
    await page.keyboard.press("c"); await page.keyboard.press("t");
    await page.waitForTimeout(200);
    expect(await page.getByTestId("task-form-open").count()).toBe(0);
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("嵌入版的项目资料卡：企业版没有项目收藏星（E-1613），别的版本星在卡头（只管当前项目），负责人、创建人、创建时间摆在卡里；阶段卡上没有「新增沟通」，⌘N 落到沟通卡头的「新建沟通」", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 卡 = page.locator(".cd-side .ant-card").first();
    expect(await 卡.locator(".ant-card-head-title").innerText()).toBe("项目资料");
    expect(await 卡.locator(".ant-card-extra").getByRole("button", { name: /收藏/ }).count()).toBe(0);
    await 画(page, { 项目改: { 收藏了: false } });
    expect(await 卡.locator(".ant-card-extra").getByRole("button", { name: /收藏/ }).count()).toBe(1);
    await 画(page, {});
    expect(await 卡.getByTestId("project-owner-row").innerText()).toMatch(/负责人\s*QA/);
    expect(await 卡.getByTestId("project-creator-row").innerText()).toMatch(/创建人\s*QA/);
    expect(await 卡.getByTestId("project-created-row").innerText()).toMatch(/创建于\s*2026-10-01/);
    // 新建沟通只剩沟通卡头那一颗
    expect(await page.locator(".rec-zone").getByRole("button", { name: /新增沟通/ }).count()).toBe(0);
    expect(await page.locator(".rec-zone").getByRole("button", { name: /新建沟通/ }).count()).toBe(1);
    expect(await page.locator("button[data-cmd-new]").evaluateAll((bs: HTMLElement[]) => bs.map((b) => b.innerText.replace(/\s+/g, "")))).toEqual(["新建沟通"]);
    expect(await page.locator("button[data-cmd-new]").getAttribute("data-testid")).toBe("follow-card-new");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("沟通切「这位客户全部」：词清掉（那条时间线不归它管）、搜索框原地变淡点不了、沟通卡不挪位（dt.scope）；切回本项目搜索框回来", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 搜 = page.locator(".rec-zone .proj-search input");
    await 搜.fill("项目一");
    const 卡 = page.locator(".cd-comm");
    const 卡顶 = (await 卡.boundingBox())!.y;
    await 卡.getByRole("button", { name: "这位客户全部" }).click();
    expect(await page.locator(".rec-zone .cd-search-wrap.is-off").count()).toBe(1);
    expect(await page.locator(".rec-zone .cd-search-wrap").evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    await expect.poll(() => page.locator(".rec-zone .cd-search-wrap").evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.6);
    expect(Math.abs((await 卡.boundingBox())!.y - 卡顶)).toBeLessThan(2);
    expect(await 卡.getByText(/客户全部里的沟通/).count()).toBe(5);
    await 卡.getByRole("button", { name: "本项目" }).click();
    expect(await 搜.inputValue()).toBe("");
    expect(await 卡.getByText(/挂在项目一.*上的沟通/).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("地址上的 ?project= 读不出来、服务端换成了别的：地址改成实际显示的那个，页签高亮和内容是同一个", async () => {
  const { page, errors } = await 开(1366, { 地址: "project=看不了的" });
  try {
    await expect.poll(() => page.evaluate(() => (window as unknown as { __换?: string }).__换)).toBe("/customers/a?project=p1");
    expect(await page.locator(".cd-pj-pills").getByRole("tab", { selected: true }).getAttribute("href")).toBe("/customers/a?project=p1");
    expect(await page.locator(".rec-zone").getAttribute("data-project")).toBe("p1");
    // 地址本来就对：不动
    await 画(page, { 地址: "project=p2", 选: "p2" });
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as unknown as { __换?: string }).__换)).toBeUndefined();
    // 没有项目可选、地址还带着：去掉 project
    await 画(page, { 地址: "project=p2", 空: true });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __换?: string }).__换)).toBe("/customers/a");
    // 别的查询参数（?focus= 等）不丢，只改 project 这一项
    await 画(page, { 地址: "focus=plan:x&project=看不了的&tab=2" });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __换?: string }).__换)).toBe("/customers/a?focus=plan%3Ax&project=p1&tab=2");
    await 画(page, { 地址: "focus=plan:x&project=p2", 空: true });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __换?: string }).__换)).toBe("/customers/a?focus=plan%3Ax");
    // 审查 2：从通知带 giveup=1 来、那条看不了：改地址时一并去掉 giveup（拿的是旧参数串，不去掉会把它写回地址栏）
    await 画(page, { 地址: "project=看不了的&giveup=1&focus=plan:x" });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __换?: string }).__换)).toBe("/customers/a?project=p1&focus=plan%3Ax");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1366, 390])("正看着「这位客户全部」，再点点评的消息：切回本项目、停在点评（T-1568）%ipx", async (w) => {
  const { page, errors } = await 开(w, { 点评: false, 点评条: true });
  try {
    const 卡 = page.locator(".cd-comm");
    await 卡.getByRole("button", { name: "这位客户全部" }).click();
    expect(await page.locator("#coach-topics").count()).toBe(0);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("dl:link-focus", { detail: "/customers/a?project=p1&card=coach-topics#coach-topics" })));
    await page.waitForFunction(() => { const y = document.getElementById("coach-topics")?.getBoundingClientRect().top; return y !== undefined && y > -5 && y < innerHeight - 40; });
    expect(await 卡.getByRole("button", { name: "本项目" }).getAttribute("aria-pressed")).toBe("true");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1366, 390])("首页「去联系」点进来：沟通卡收着先展开、停在沟通卡（T-1564）%ipx", async (w) => {
  const { page, errors } = await 开(w);
  try {
    await page.locator(".cd-comm").getByRole("button", { name: "收起沟通记录" }).click();
    await page.locator("#project-follow.is-closed").waitFor();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("dl:link-focus", { detail: "/customers/a?project=p1&card=project-follow#project-follow" })));
    await page.waitForFunction(() => { const e = document.getElementById("project-follow")!, y = e.getBoundingClientRect().top; return !e.classList.contains("is-closed") && y > -5 && y < innerHeight / 2; });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("地址上的项目看不了、换成默认项目：指着原项目卡片的 card、bj、askId、锚点一起去掉", async () => {
  const { page, errors } = await 开(1366, { 地址: "project=看不了的&card=project-shipment&bj=USD&askId=x&tab=2", hash: "#project-price" });
  try {
    await expect.poll(() => page.evaluate(() => (window as unknown as { __换?: string }).__换)).toBe("/customers/a?project=p1&tab=2");
    // 卡挂上时读的是地址栏：当场就得换掉，不能等路由换完
    expect(await page.evaluate(() => location.search + location.hash)).toBe("?project=p1&tab=2");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("受限客户详情（只负责项目的人）：页头「仅项目」+ 只有「更多操作 ▾」（11-21 PR1 前叫「项目操作 ▾」；只有项目一组，没有新建项目、没有客户组、没有发起点评）；沟通只看本项目，没有「这位客户全部」；1024 / 1280 / 1366 不横滚", async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-merge.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
    await page.goto("http://cust-merge.test/customers/a"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    const 画R = async (o: { 删?: boolean; 公司名?: string; 空?: boolean } = {}) => {
      await page.evaluate(a => (window as unknown as { __renderR: (o: object) => void }).__renderR(a), o as object);
      await page.getByTestId("restricted-customer-detail").waitFor();
      await page.locator(".cd-comm").waitFor();
    };
    await 画R({ 删: true });
    expect(await page.locator(".rec-head").getByText("仅项目", { exact: true }).count()).toBe(1);
    expect(await 头按钮(page)).toEqual(["更多操作"]);
    expect(await 菜单项们(await 开菜单(page, "更多操作"))).toEqual([expect.stringMatching(/^#项目 · 项目一/), "项目转让", "—", "!项目退回公海", "!删除项目"]);
    // 不摆「发起点评」：这页只列我负责的项目，负责人本人不能发（方案 §7）
    expect(await page.getByTestId("coach-topic-new").count()).toBe(0);
    await page.keyboard.press("Escape");
    const 卡 = page.locator(".cd-comm");
    expect(await 卡.getByRole("button", { name: "这位客户全部" }).count()).toBe(0);
    expect(await 卡.getByRole("button", { name: "本项目" }).count()).toBe(0);
    expect(await 卡.getByText(/挂在项目一.*上的沟通/).count()).toBe(1);
    // 左栏只读卡：叫「客户资料（只读）」，没给号码的那位写原因
    expect(await page.locator(".rec-rail .rec-sec-t").first().innerText()).toMatch(/^客户资料（只读）/);
    // 没有项目时摆这位的全部沟通：没填沟通方式的显示「—」，不显示「其他记录」（11-17）
    await 画R({ 空: true });
    const 全部 = page.getByTestId("restricted-follow-all");
    expect(await 全部.locator(".rcd-follow-meta > span:nth-child(2)").allInnerTexts()).toEqual(["电话沟通", "—"]);
    expect(await 全部.getByText("其他记录").count()).toBe(0);
    for (const w of [1024, 1280, 1366]) {
      await page.setViewportSize({ width: w, height: 800 });
      await 画R({ 公司名: "超长公司名字".repeat(10) });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `宽 ${w}`).toBe(true);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("受限客户详情：page.tsx 的受限分支给当前项目接上 MergedIntoLine（已并入口）", async () => {
  const { readFileSync } = await import("node:fs");
  const 源 = readFileSync("src/app/(app)/customers/[id]/page.tsx", "utf8");
  const 段 = 源.slice(源.indexOf("if (!受限) return"), 源.indexOf("<RestrictedCustomerDetail"));
  // 冷项目三选一卡口并在同一格里（<>…</>），所以不要求 = 后面直接是 MergedIntoLine
  expect(段).toMatch(/受限\.项目区\.已并入口 = <>?<MergedIntoLine/);
  expect(段).toContain("受限.项目区.当前.p.已并入");
});

it("受限客户详情：被并走的项目（B 不是客户负责人）也摆「已并入 → 留下的项目」那一行（含合并异议入口、剩余天数）；没并入的人看不到；390 不横滚", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-merge.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
    await page.goto("http://cust-merge.test/customers/a"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/components/customer/merge.css") }); await page.addScriptTag({ content: bundle });
    for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.evaluate(() => (window as unknown as { __renderR: (o: object) => void }).__renderR({}));
      await page.getByTestId("restricted-customer-detail").waitFor();
      expect(await page.getByTestId("project-merged-into").count(), `没并入 ${w}`).toBe(0);
      await page.evaluate(() => (window as unknown as { __renderR: (o: object) => void }).__renderR({ 已并入: true }));
      const 行 = page.getByTestId("restricted-customer-detail").getByTestId("project-merged-into");
      await 行.waitFor();
      const 文 = await 行.innerText();
      expect(文, `宽 ${w}`).toContain("留下的项目");
      expect(文).toContain("22");
      expect(文).toContain("异议");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `宽 ${w}`).toBe(true);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("受限客户详情：最后一个项目退回公海后回客户列表、带一句过去（不落 404、不弹顶部提示）；还有别的项目就回这位客户的详情", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-merge.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
    await page.goto("http://cust-merge.test/customers/a"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    for (const [两个, 去处] of [[false, "/customers"], [true, "/customers/a"]] as const) {
      await page.evaluate(a => { const w = window as unknown as { __renderR: (o: object) => void; __去?: string }; w.__去 = undefined; w.__renderR(a); }, { 两个 });
      await page.getByTestId("restricted-customer-detail").waitFor();
      await (await 开菜单(page, "更多操作")).getByRole("menuitem", { name: /项目退回公海/ }).click();
      const 框 = page.getByRole("dialog", { name: "把项目退回公海？" });
      await 框.getByRole("button", { name: "项目退回公海" }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __去?: string }).__去), { message: `两个 ${两个}` }).toBe(去处);
      // 不弹顶部提示；回客户列表的那一下带一句过去（lib/landing-note.ts），客户列表落地后在原处说（LandingNote，见 tests/ent-landing-note.ui.test.ts）
      expect(await page.locator(".ant-message-notice").count()).toBe(0);
      const 带的 = await page.evaluate(() => JSON.parse(sessionStorage.getItem("crm:landing-note") ?? "null") as { 到: string; 话: string } | null);
      if (两个) expect(带的).toBeNull();
      else expect(带的).toMatchObject({ 到: "/customers", 话: "这位客户下已经没有你负责的项目了，已回到客户列表" });
      await page.evaluate(() => sessionStorage.removeItem("crm:landing-note"));
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[3703 实操 11-21] 从通知带 ?giveup=1 跳到客户详情、这条没有放弃入口（告示块不画）：照样弹为什么不能放弃，弹后去掉 giveup、留着 project；不带参数的什么都不多", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 812 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://cust-merge.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://cust-merge.test/customers/a?project=p1&giveup=1"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  try {
    await 画(page, { 地址: "project=p1&giveup=1" });
    // p1：不在公海、没异常、客户在自己名下、没有放弃入口 → 告示块不画
    expect(await page.locator(".cd-notice").count()).toBe(0);
    await page.getByTestId("proj-giveup-cant").waitFor();
    expect(await page.getByTestId("proj-giveup-cant").innerText()).toContain("记过有效沟通");
    expect(await page.evaluate(() => (window as unknown as { __问?: string[] }).__问)).toEqual(["p1"]);
    await expect.poll(() => page.evaluate(() => location.pathname + location.search)).toBe("/customers/a?project=p1");
    expect(await page.getByTestId("proj-giveup").count()).toBe(0);
    await page.getByTestId("proj-giveup-cant-ok").click();
    await page.getByTestId("proj-giveup-cant").waitFor({ state: "hidden" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const { page: 平, errors: 平错 } = await 开(390, { 地址: "project=p1" });
  try {
    await 平.waitForTimeout(150);
    expect(await 平.getByTestId("proj-giveup-cant").count()).toBe(0);
    expect(await 平.locator(".ant-modal").count()).toBe(0);
    expect(await 平.locator(".cd-notice").count()).toBe(0);
    expect(await 平.evaluate(() => (window as unknown as { __问?: string[] }).__问 ?? [])).toEqual([]);
    expect(平错).toEqual([]);
  } finally { await 平.close(); }
});

/* D2 · 设计语言 11-21（客户详情规范 M0 / M1-c）：真 CustomerDetail 上量骨架和页头 */
const 超长公司名 = "某某超长贸易进出口有限公司".repeat(6);

it("[D2 · M0-a K10] 1024 / 1280 / 1366：中栏、右栏各自滚——右栏滚到底中栏不动（原来项目区整块滚，中栏滚出去只剩空白）；进程卡和项目资料顶边对齐；各栏底部至少留 72（AI 球）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 开(w, { 公司名: 超长公司名 }, 768);
    try {
      // 右栏撑高（关联卡都展开时那样）
      await page.locator(".cd-side").evaluate(el => { const d = document.createElement("div"); d.style.height = "2400px"; d.className = "撑高"; el.append(d); });
      const 量 = () => page.evaluate(() => {
        const g = (s: string) => { const e = document.querySelector(s) as HTMLElement; const r = e.getBoundingClientRect(); return { 顶: Math.round(r.top), 高: Math.round(r.height), 滚: Math.round(e.scrollTop), 溢: e.scrollHeight - e.clientHeight, 底留: parseFloat(getComputedStyle(e).paddingBottom) }; };
        return { 区: g(".rec-zone"), 中: g(".cd-mid"), 右: g(".cd-side"), 左: g(".rec > .rec-rail"), 进程卡顶: Math.round(document.querySelector(".cd-mid > .ant-card")!.getBoundingClientRect().top), 资料卡顶: Math.round(document.querySelector(".cd-side > *")!.getBoundingClientRect().top) };
      });
      const 前 = await 量();
      expect(前.区.溢, `宽 ${w} 项目区自己不滚`).toBe(0);
      expect(前.右.溢, `宽 ${w}`).toBeGreaterThan(1000);
      expect(前.中.高, `宽 ${w} 中栏一扇窗 = 右栏一扇窗`).toBe(前.右.高);
      expect(Math.abs(前.进程卡顶 - 前.资料卡顶), `宽 ${w} 进程卡和项目资料顶边对齐（P-界面-22 ②）`).toBeLessThanOrEqual(1);
      for (const k of ["中", "右"] as const) expect(前[k].底留, `宽 ${w} ${k}栏底部留白`).toBeGreaterThanOrEqual(72);
      expect(前.左.底留, `宽 ${w} 左栏碰不到右下的球，不留 72 的空滚（T-1624）`).toBeLessThan(72);
      await page.locator(".cd-side").evaluate(e => { e.scrollTop = e.scrollHeight; });
      await page.waitForTimeout(100);
      const 后 = await 量();
      expect(后.右.滚, `宽 ${w}`).toBeGreaterThan(1000);
      expect(后.中.滚, `宽 ${w} 中栏不跟着滚`).toBe(0);
      expect(后.中.顶, `宽 ${w} 中栏没被滚出去`).toBe(前.中.顶);
      expect(后.进程卡顶, `宽 ${w}`).toBe(前.进程卡顶);
      expect(后.区.滚).toBe(0);
      // 中栏自己也能滚（沟通多时），右栏不跟
      await page.locator(".cd-mid").evaluate(el => { const d = document.createElement("div"); d.style.height = "1600px"; el.append(d); el.scrollTop = 300; });
      await page.locator(".cd-side").evaluate(e => { e.scrollTop = 0; });
      await page.waitForTimeout(100);
      const 再 = await 量();
      expect(再.中.滚, `宽 ${w}`).toBe(300);
      expect(再.右.滚, `宽 ${w}`).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `宽 ${w} 不横滚`).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[D2 · M1-c] 四个宽度 × 超长公司名：页头不撑破、头像和名字同一行；电脑上名字一行省略、按钮在同一行右端；手机（390）名字最多两行再省略、名单钮 44、下面一行两颗钮各半高 40", async () => {
  for (const w of [1024, 1280, 1366, 390]) {
    const { page, errors } = await 开(w, { 公司名: 超长公司名, 点评: true }, 844);
    try {
      const 头 = await page.evaluate(() => {
        const r = (s: string) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), 右: Math.round(b.right), 底: Math.round(b.bottom), 宽: Math.round(b.width), 高: Math.round(b.height) }; };
        const 名 = document.querySelector(".rec-head-name") as HTMLElement;
        return { 头: r(".rec-head"), 钮: r(".back-to-list-row > .pane-toggle"), 像: r(".rec-head-av"), 名格: r(".rec-head-id"), 名: r(".rec-head-name"), 行数: Math.round(名.getBoundingClientRect().height / parseFloat(getComputedStyle(名).lineHeight)), 截了: 名.scrollHeight > 名.clientHeight + 1 || 名.scrollWidth > 名.clientWidth + 1,
          按钮们: [...document.querySelectorAll(".rec-head-acts > .ant-btn")].map(b => { const x = b.getBoundingClientRect(); return { y: Math.round(x.top), 高: Math.round(x.height), 宽: Math.round(x.width) }; }) };
      });
      expect(头.名格!.右, `宽 ${w} 名字那格不出页头`).toBeLessThanOrEqual(头.头!.右 + 1);
      expect(头.截了, `宽 ${w} 超长名字被截住（省略）`).toBe(true);
      // 头像和名字那格同一行：名字那格的上下范围盖住头像中线
      const 像中 = 头.像!.y + 头.像!.高 / 2;
      expect(像中, `宽 ${w} 头像和名字同一行`).toBeGreaterThanOrEqual(头.名格!.y);
      expect(像中, `宽 ${w}`).toBeLessThanOrEqual(头.名格!.底);
      expect(头.名格!.x, `宽 ${w} 名字在头像右边`).toBeGreaterThanOrEqual(头.像!.右);
      expect(头.按钮们.length, `宽 ${w}`).toBe(2);
      if (w >= 768) {
        expect(头.行数, `宽 ${w} 电脑上一行`).toBe(1);
        for (const b of 头.按钮们) expect(b.y, `宽 ${w} 按钮和名字同一行`).toBeLessThan(头.名格!.底);
      } else {
        expect(头.行数, "手机两行").toBe(2);
        expect(头.钮).toMatchObject({ 宽: 44, 高: 44 });
        expect(头.钮!.底, "名单钮收进返回行，在头像上面一行（X7）").toBeLessThanOrEqual(头.像!.y);
        for (const b of 头.按钮们) { expect(b.高).toBe(40); expect(b.y).toBeGreaterThanOrEqual(头.名格!.底); }
        expect(Math.abs(头.按钮们[0].宽 - 头.按钮们[1].宽), "两颗各半").toBeLessThanOrEqual(1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `宽 ${w} 不横滚`).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[D2 · M1-c] 页头按钮悬停不铺底、框 --field-line-hover、字换品牌色，按下字再深一档（--brand-deep）", async () => {
  const { page, errors } = await 开(1366, { 点评: true });
  try {
    const 钮 = page.locator(".rec-head-acts > .ant-btn").last();
    const 底 = (v: string) => page.evaluate(v => { const s = document.createElement("span"); s.style.background = `var(${v})`; document.body.append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c; }, v);
    const 框 = (v: string) => page.evaluate(v => { const s = document.createElement("span"); s.style.borderTop = `1px solid var(${v})`; document.body.append(s); const c = getComputedStyle(s).borderTopColor; s.remove(); return c; }, v);
    const 字前 = await 钮.evaluate(b => getComputedStyle(b).color);
    await 钮.hover(); await page.waitForTimeout(150);
    const 悬 = await 钮.evaluate(b => ({ 底: getComputedStyle(b).backgroundColor, 框: getComputedStyle(b).borderTopColor, 字: getComputedStyle(b).color }));
    // 12-26 去灰：悬停不铺底，只把细边加深、字换品牌色
    expect(悬.底).toBe("rgba(0, 0, 0, 0)");
    expect(悬.框).toBe(await 框("--field-line-hover"));
    const 色 = (v: string) => page.evaluate(v => { const s = document.createElement("span"); s.style.color = `var(${v})`; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }, v);
    expect(悬.字).toBe(await 色("--brand"));
    expect(字前).not.toBe(悬.字);
    await page.mouse.down(); await page.waitForTimeout(200);
    expect(await 钮.evaluate(b => ({ 底: getComputedStyle(b).backgroundColor, 字: getComputedStyle(b).color }))).toEqual({ 底: "rgba(0, 0, 0, 0)", 字: await 色("--brand-deep") });
    await page.mouse.up();
    await page.keyboard.press("Escape");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* D3 · 设计语言 11-21（客户详情规范 M3–M5）：真 CustomerDetail 上量联系人（方案 A）、变更记录、空态、卡头动作 */
const 取色 = (page: Page, v: string, 属 = "color") => page.evaluate(([v, 属]) => { const s = document.createElement("span"); s.style.setProperty(属, `var(${v})`); document.body.append(s); const c = getComputedStyle(s).getPropertyValue(属); s.remove(); return c; }, [v, 属]);
const 展开其余 = async (page: Page) => { if (await page.locator('.rec-contact-rest-btn[aria-expanded="false"]').count()) await page.locator('.rec-contact-rest-btn[aria-expanded="false"]').click(); };

it("[D3 · M4-a 方案 A] 四个宽度 × 8 位联系人：先摆前 3 位（关键第一、浅蓝「关键」），其余「展开其余 5 位」；号码一个字不截、不横滚；编辑 /「⋯」常显；组间一条细线", async () => {
  for (const w of [390, 1024, 1280, 1366]) {
    const { page, errors } = await 开(w, { 八人: true }, 900);
    try {
      expect(await 联系人们(page), `${w}`).toEqual(["王总*", "李工", "陈经理"]);
      const 关键 = page.locator(".rec-cg").first().locator(".tag-key");
      // 12-26：标签不铺底，只剩圆点加字
      expect(await 关键.evaluate(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]), `${w}`).toEqual(["rgba(0, 0, 0, 0)", await 取色(page, "--act", "color")]);
      const 钮 = page.getByRole("button", { name: "展开其余 5 位" });
      expect(await 钮.getAttribute("aria-expanded")).toBe("false");
      await 钮.click();
      expect(await page.locator(".rec-cg").count(), `${w}`).toBe(8);
      const 量 = await page.evaluate(() => {
        const 卡 = document.querySelector("#cust-contacts")!.getBoundingClientRect();
        return {
          号码截了: [...document.querySelectorAll("#cust-contacts .copy-val-t")].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent),
          出卡: [...document.querySelectorAll("#cust-contacts .rec-cg *")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > 卡.right + 0.5; }).map(e => e.className),
          横滚: document.documentElement.scrollWidth > innerWidth + 1,
          操作看不见: [...document.querySelectorAll("#cust-contacts .rec-contact-acts")].filter(e => getComputedStyle(e).opacity !== "1" || getComputedStyle(e).visibility === "hidden").length,
          线: [...document.querySelectorAll("#cust-contacts .rec-cg")].map(e => getComputedStyle(e, "::before").height),
          长号在: document.querySelector("#cust-contacts .rec-cg")!.textContent!.includes("+86 138-0013-8000 转 1234"),
          // 号码保护一枚一行（11-24 起单独一行，标签只写状态）
          保护最高: Math.max(...[...document.querySelectorAll("#cust-contacts .rec-contact-guard")].map(t => Math.round(t.getBoundingClientRect().height))),
        };
      });
      expect(量, `${w}`).toMatchObject({ 号码截了: [], 出卡: [], 横滚: false, 操作看不见: 0, 长号在: true });
      expect(量.保护最高, `${w} 号码保护一行`).toBeLessThanOrEqual(22);
      // 卡头「客户联系人（8）」不被「＋ 新增」挤出省略号（232 宽的左栏也放得下）
      expect(await page.locator("#cust-contacts .ant-card-head-title").evaluate(e => e.scrollWidth <= e.clientWidth + 1), `${w} 卡头标题`).toBe(true);
      // 第一位没线；第二、三位有；「这位客户的其他联系人」小标题后面那位由小标题自己的线隔开
      expect(量.线.slice(0, 2), `${w}`).toEqual(["auto", "1px"]);
      // 编辑、「⋯」点击区 28，手机 44（--hit-touch，PR #401 审查）
      const 编辑 = await page.locator(".rec-cg").first().locator(".rec-contact-edit").boundingBox();
      expect(Math.round(编辑!.height), `${w}`).toBe(w < 768 ? 44 : 28);
      await page.getByRole("button", { name: "收起其余 5 位" }).click();
      expect(await page.locator(".rec-cg").count()).toBe(3);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 90_000);

it("[D3 · M4-b] 没填名字的联系人：「—」淡色（--empty-fg）常规字重，头像里的「—」同色；超长名字一行省略、title 给全名；号码保护灰底 + 锁、单独一行紧跟号码", async () => {
  const { page, errors } = await 开(1366, { 八人: true });
  try {
    await 展开其余(page);
    const 空名 = page.locator(".rec-contact-n.is-empty");
    expect(await 空名.innerText()).toBe("—");
    const 淡 = await 取色(page, "--empty-fg");
    expect(await 空名.evaluate(e => [getComputedStyle(e).color, getComputedStyle(e).fontWeight])).toEqual([淡, "400"]);
    expect(await page.locator(".rec-contact-av.is-empty").evaluate(e => getComputedStyle(e).color)).toBe(淡);
    const 长 = page.locator(".rec-contact-n", { hasText: "超长联系人名字超长" });
    expect(await 长.evaluate(e => [getComputedStyle(e).textOverflow, e.scrollWidth > e.clientWidth, e.getAttribute("title")])).toEqual(["ellipsis", true, "超长联系人名字".repeat(4)]);
    // 号码保护：单独一行（字段名「号码保护」、值那一列放标签，只写状态），紧跟号码那几行；不铺底（12-26 去灰）、带锁
    const 保护 = page.locator(".rec-cg").first().locator(".rec-contact-guard");
    expect(await 保护.evaluate(e => {
      const 行 = e.closest(".rec-contact-line")!;
      return [!e.closest(".rec-contact-num"), 行.querySelector(":scope > .rec-contact-k")?.textContent, e.parentElement === 行.querySelector(":scope > .rec-contact-v"),
        !!行.previousElementSibling?.classList.contains("rec-contact-num"), e.textContent, !!e.querySelector(".anticon-lock")];
    })).toEqual([true, "号码保护", true, true, "已开启", true]);
    expect(await 保护.evaluate(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color])).toEqual(["rgba(0, 0, 0, 0)", await 取色(page, "--text-muted", "color")]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[D3 · 手机] 390：联系人整张卡挪到页头下面、项目区前面；卡里的东西不出屏、不横滚", async () => {
  const { page, errors } = await 开(390, { 八人: true }, 900);
  try {
    const [头, 联, 项] = await Promise.all([page.locator(".rec-head").boundingBox(), page.locator("#cust-contacts").boundingBox(), page.locator(".cd-mid > .ant-card").first().boundingBox()]);
    expect(联!.y).toBeGreaterThan(头!.y + 头!.height - 1);
    expect(联!.y + 联!.height).toBeLessThanOrEqual(项!.y + 1);
    expect(联!.x + 联!.width).toBeLessThanOrEqual(390);
    // 客户资料卡（T-1107）：默认收起，点开在那一行下面、联系人和项目区前面
    await 点开资料行(page);
    const [行, 资料, 联后] = await Promise.all([page.getByTestId("cust-profile-row").boundingBox(), page.locator(".rec-rail > .proj-fold:not(#cust-contacts)").first().boundingBox(), page.locator("#cust-contacts").boundingBox()]);
    expect(资料!.y).toBeGreaterThan(行!.y + 行!.height - 1);
    expect(资料!.y + 资料!.height).toBeLessThanOrEqual(联后!.y + 1);
    expect(资料!.x + 资料!.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[D3 · M3-a / M3-c] 历史负责人：人名只在「、」处折、单个名字不拆；手机点「变更记录」开底部面板看每次谁换的，× 关；电脑上不摆这颗键（悬停看）", async () => {
  const { page, errors } = await 开(390, { 历史: true }, 900);
  try {
    await 点开资料行(page);
    const 格 = page.locator(".rec-names");
    expect(await 格.locator(".rec-nm").allInnerTexts()).toEqual(["同事乙", "欧阳某某某某"]);
    expect(await 格.locator(".rec-nm").evaluateAll((ns: HTMLElement[]) => ns.map(n => getComputedStyle(n).whiteSpace))).toEqual(["nowrap", "nowrap"]);
    await 格.getByRole("button", { name: "变更记录" }).click();
    const 面板 = page.locator(".hist-sheet .ant-drawer-content-wrapper");
    await 面板.waitFor();
    expect(await 面板.locator(".rec-hist-row").count()).toBe(2);
    expect(await 面板.innerText()).toContain("把负责人从 欧阳某某某某 换成 同事乙");
    expect(await 面板.locator(".sheet-grab").count()).toBe(1);
    const 关 = 面板.getByRole("button", { name: "关闭负责人变更记录" });
    expect(Math.round((await 关.boundingBox())!.width)).toBe(44);
    await 关.click();
    await expect.poll(() => page.locator(".hist-sheet .ant-drawer-content-wrapper").evaluate(e => getComputedStyle(e).display !== "none" && e.getBoundingClientRect().top < innerHeight - 1).catch(() => false)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 电脑 = await 开(1366, { 历史: true });
  try {
    expect(await 电脑.page.locator(".rec-names .rec-hist-btn").evaluate(e => getComputedStyle(e).display)).toBe("none");
  } finally { await 电脑.page.close(); }
});

it("[D3 · M5-a] 空态字 --text-muted、句式「还没有 X」；左栏卡头动作同一款（图标 + 字，28 高，手机 44）", async () => {
  for (const w of [1366, 390]) {
    const { page, errors } = await 开(w, {}, 900);
    try {
      const 空 = page.locator(".rec-rail .rec-empty").first();
      expect(await 空.innerText()).toMatch(/^还没有/);
      expect(await 空.evaluate(e => getComputedStyle(e).color)).toBe(await 取色(page, "--text-muted"));
      const 钮们 = await page.locator(".rec-rail .rec-mod .ant-card-extra .ant-btn").evaluateAll((bs: HTMLElement[]) => bs.map(b => [b.innerText.trim(), Math.round(b.getBoundingClientRect().height), !!b.querySelector(".anticon")]));
      expect(钮们.length, `${w}`).toBeGreaterThan(0);
      for (const [字, 高, 有图标] of 钮们) expect([字 !== "", 高, 有图标], `${w} ${字}`).toEqual([true, w < 768 ? 44 : 28, true]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[D4 审查] 客户页项目区：缺项小块点了都有落点——右栏那一格、画像卡、线索验证框、新建沟通框；「国家」滚到左栏客户资料那一格（联系人多到有「展开其余」也不点错）；企业版「来源」就地说", async () => {
  const 还差 = ["项目级别", "需求", "线索验证结果", "国家", "来源", "本节点沟通"];
  const { page, errors } = await 开(1366, { 八人: true, 项目改: { 带画像: true, phase: "线索", node: "潜客培育", 能改节点: false, 必填: { 配了: 还差, 还差 },
    线索验证: { 判定: null, 待: null, 无效原因: null, 复核结果: null, 最终结果: null, 终验: null, 初判即终判: false, 叫法: null, 我能: null, 痕: [] } } }, 900);
  try {
    const 块 = page.getByTestId("node-required-miss");
    await 展开缺项(page);
    await 块.waitFor();
    const 点 = (名: string) => 块.getByRole("button", { name: 名, exact: true }).click();
    await 点("项目级别");
    await page.locator('.rec-zone [data-inline-field="级别"] .ant-select').waitFor();
    await page.keyboard.press("Escape");
    await 点("需求（需求状态）");
    await expect.poll(() => page.getByRole("combobox", { name: "需求状态" }).first().isVisible()).toBe(true);
    await 点("线索验证结果");
    const 验证框 = page.locator(".ant-modal").filter({ hasText: "线索验证" }).last();
    await 验证框.waitFor();
    await 验证框.locator(".ant-modal-close").click();
    await 验证框.waitFor({ state: "hidden" });
    await 点("当前进程沟通");
    const 沟通框 = page.locator(".follow-modal .ant-modal");
    await 沟通框.waitFor();
    await 沟通框.locator(".ant-modal-close").click();
    await 沟通框.waitFor({ state: "hidden" });
    // 国家：客户资料在同一页左栏，收在「展开没填的」里的先展开，焦点落到那一格
    await 点("国家");
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.field ?? null)).toBe("addrCountry");
    // 联系人「展开其余」没被当成资料的「展开没填的」点开（#402 复审）
    expect(await page.locator(".rec-contact-rest-btn").getAttribute("aria-expanded")).toBe("false");
    // 企业版客户页没有「来源」那一格：就地说在哪里填，不跳页
    await 块.getByRole("button", { name: /^来源/ }).click();
    await page.getByText("客户来源在建客户时选定（渠道或渠道触点），建好后不能改；空着的请联系系统管理员", { exact: false }).waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__去") ?? null)).toBe(null);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 30_000);

it("#402 复审：带 #field-xxx 进客户页，这一页上没有那一格时页头下面说一句；有那一格照旧焦点落过去、不说", async () => {
  const { page, errors } = await 开(1366, { hash: "#field-nosuchfield" });
  try {
    await page.getByText("这一页上没有要补的那一格，回项目页看缺项上写的在哪里填").waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 有 = await 开(1366, { hash: "#field-addrCountry" });
  try {
    await expect.poll(() => 有.page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.field ?? null)).toBe("addrCountry");
    expect(await 有.page.getByText("这一页上没有要补的那一格").count()).toBe(0);
    expect(有.errors).toEqual([]);
  } finally { await 有.page.close(); }
}, 30_000);

/* 11-23 小修批（D55 整合注意第 11 条）：联系人组头右端「编辑 / ⋯」那组（.rec-contact-acts）原来 -4px 右外边距，375 宽伸出所在格 4px；
   多项目胶囊（.cd-pj-pills）的 -2px 只是焦点框透明层，量内容区。全宽（768–1536、390 / 375）浅深两色都量：两组的框左右都在外层内容区里（扣掉内边距），整页不横滚 */
const 伸出们 = (page: Page) => page.evaluate(() => {
  const 出 = (el: Element, 外: Element) => {
    const r = el.getBoundingClientRect(), o = 外.getBoundingClientRect(), s = getComputedStyle(外);
    return Math.max(0, Math.round(Math.max(r.right - (o.right - parseFloat(s.paddingRight)), (o.left + parseFloat(s.paddingLeft)) - r.left)));
  };
  return {
    动作组: [...document.querySelectorAll(".rec-contact-acts")].filter(el => (el as HTMLElement).offsetWidth > 0).map(el => 出(el, el.closest(".rec-contact")!)),
    // 胶囊框四边 padding 2 / margin -2 是给焦点框留的透明层（量() 按这个占位算），量它的内容区：框减去自己的内边距
    胶囊: [...document.querySelectorAll(".cd-pj-pills")].map(el => { const s = getComputedStyle(el), r = el.getBoundingClientRect(), o = el.parentElement!.getBoundingClientRect(), so = getComputedStyle(el.parentElement!);
      return Math.max(0, Math.round(Math.max((r.right - parseFloat(s.paddingRight)) - (o.right - parseFloat(so.paddingRight)), (o.left + parseFloat(so.paddingLeft)) - (r.left + parseFloat(s.paddingLeft))))); }),
    横滚: document.documentElement.scrollWidth > window.innerWidth + 1,
  };
});
for (const 色 of ["light", "dark"] as const) {
  it(`${色}：联系人组头动作组、多项目胶囊左右不伸出所在格，各宽度整页不横滚`, async () => {
    for (const w of [375, 390, 768, 1024, 1199, 1200, 1240, 1280, 1440, 1536]) {
      const { page, errors } = await 开(w, { 多: true, 八人: true }, 900);
      try {
        if (色 === "dark") {
          for (const f of ["antd-dark.css", "dark.css"]) await page.addStyleTag({ content: 读样式文件(f) });
          await page.evaluate(() => { document.documentElement.dataset.mode = "dark"; });
        }
        await page.locator(".cd-pj-pills").first().waitFor();
        const m = await 伸出们(page);
        expect(m.动作组.length, `${w}`).toBeGreaterThan(0);
        expect(m, `${色} ${w} 宽`).toEqual({ 动作组: m.动作组.map(() => 0), 胶囊: [0], 横滚: false });
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 60_000);
}

/** 11-23 合同号式项目名（XJKJ-20240716-006）：胶囊放得下完整合同号，更长的才省略；「更多」不出框；焦点框不被裁 */
const 合同号们 = ["XJKJ-20240716-006", "XJKJ-20240716-007"];
const 胶囊量 = (page: Page) => page.evaluate(() => {
  const 框 = document.querySelector<HTMLElement>(".cd-pj-pills");
  const 盒 = 框?.getBoundingClientRect();
  const 名 = [...document.querySelectorAll<HTMLElement>(".cd-pj-pills .cd-pj-pill[role=tab] .cd-pj-nm")];
  const 条 = document.querySelector<HTMLElement>(".cd-proc .proj-stage-bar.has-head")!.getBoundingClientRect();
  const 钮 = document.querySelector<HTMLElement>(".cd-proc .proj-stage-acts")!.getBoundingClientRect();
  const 卡 = document.querySelector<HTMLElement>(".cd-proc")!.getBoundingClientRect();
  return {
    名: 名.map(n => ({ 字: n.textContent, 截: n.scrollWidth > n.clientWidth + 1 })),
    更多出框: !!盒 && 盒.right > 卡.right + 0.5,
    钮出卡: 钮.right > 卡.right + 0.5,
    头高: Math.round(条.height),
    横滚: document.documentElement.scrollWidth > innerWidth + 1,
  };
});
for (const 色 of ["light", "dark"] as const) {
  it(`${色}：合同号式项目名——1280 / 1366 / 390 和 912–1024 三栏窄段，选中的胶囊（单项目的名字）完整写出合同号，「更多」不出框，卡头不溢出`, async () => {
    for (const w of [390, 912, 950, 990, 1024, 1199, 1200, 1280, 1366, 1920]) {
      for (const 单 of [false, true]) {
        const { page, errors } = await 开(w, { 名们: 合同号们, 单 });
        try {
          if (色 === "dark") {
            for (const f of ["antd-dark.css", "dark.css"]) await page.addStyleTag({ content: 读样式文件(f) });
            await page.evaluate(() => { document.documentElement.dataset.mode = "dark"; });
          }
          await page.waitForTimeout(100);
          const m = await 胶囊量(page);
          const 标 = `${色} ${w}${单 ? " 单项目" : ""}`;
          expect(m.名.length, 标).toBeGreaterThan(0);
          expect(m.名[0], 标).toEqual({ 字: 合同号们[0], 截: false });
          expect([m.更多出框, m.钮出卡, m.横滚], 标).toEqual([false, false, false]);
          // 1280 / 1366 三栏：一行放得下（卡头照旧 48 高，和别的卡头齐）
          if (w === 1280 || w === 1366) expect(m.头高, 标).toBe(48);
          if (!单 && w >= 1920) expect(m.名.map(x => x.截), 标).toEqual([false, false]);
          expect(errors).toEqual([]);
        } finally { await page.close(); }
      }
    }
  }, 120_000);
}

it("合同号胶囊：1280 两颗都摆着（没有「更多」「+1」），点第二颗换地址切过去；更长的名字才省略、悬停看全", async () => {
  const { page, errors } = await 开(1280, { 名们: 合同号们 });
  try {
    expect(await page.locator(".cd-pj-more").count()).toBe(0);
    const 胶 = page.locator(".cd-pj-pills .cd-pj-pill[role=tab]");
    expect(await 胶.count()).toBe(2);
    await 胶.nth(1).scrollIntoViewIfNeeded();
    await 胶.nth(1).click();
    expect(await page.evaluate(() => Reflect.get(window, "__换"))).toBe("/customers/a?project=p2");
  } finally { await page.close(); }
  // 名字比合同号长：照旧省略，title 带全名
  const 长名 = "XJKJ-20240716-006-华东区域年度框架采购补充协议";
  const x = await 开(1280, { 名们: [长名, 合同号们[1]] });
  try {
    await x.page.waitForTimeout(100);
    const 胶 = x.page.locator(".cd-pj-pills .cd-pj-pill[role=tab]").first();
    expect(await 胶.getAttribute("title")).toContain(长名);
    expect(await 胶.locator(".cd-pj-nm").evaluate(n => n.scrollWidth > n.clientWidth)).toBe(true);
    expect(await 胶.locator(".cd-pj-nm").evaluate(n => n.clientWidth)).toBeGreaterThan(120);
    expect(x.errors).toEqual([]);
  } finally { await x.page.close(); }
  expect(errors).toEqual([]);
});

it("胶囊没有焦点框（1214A）：键盘 Tab 到胶囊、鼠标点，都不画 outline，也不换灰框", async () => {
  for (const w of [1280, 1366, 390]) {
    const { page } = await 开(w, { 名们: 合同号们 });
    try {
      await page.locator(".cd-pj-pills .cd-pj-pill[role=tab]").first().focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      const r = await page.evaluate(() => {
        const 胶 = document.activeElement as HTMLElement;
        const s = getComputedStyle(胶);
        return { 是胶囊: 胶.matches(".cd-pj-pill"), 可见: 胶.matches(":focus-visible"), 轮廓: s.outlineStyle, 轮廓宽: s.outlineWidth, 边: s.borderTopWidth };
      });
      expect(r, `${w}`).toMatchObject({ 是胶囊: true, 可见: true, 轮廓: "none", 边: "0px" });
    } finally { await page.close(); }
  }
});

/* ---------- 11-23 右栏项目组卡、左栏联系人卡排版：左边缘和「客户资料」字段名齐；项目组不出空下拉、占位不截 ---------- */
/** 把标题带这个名字的收着的卡打开（钮可能在 AI 球底下：直接 click()） */
const 展开卡 = (page: Page, 名: string) => page.locator(".proj-fold-btn[aria-expanded=false]").evaluateAll((bs: HTMLElement[], 名) => bs.filter(b => (b.closest(".proj-fold")?.textContent ?? "").includes(名) && (b.getAttribute("aria-label") ?? b.textContent ?? "").includes(名)).forEach(b => b.click()), 名);
const 排版量 = (page: Page) => page.evaluate(() => {
  const 卡of = (e: Element) => e.closest(".ant-card, .rec-sec")!;
  const 离卡左 = (e: Element) => Math.round((e.getBoundingClientRect().left - 卡of(e).getBoundingClientRect().left) * 2) / 2;
  const 看得见 = (e: Element) => e.getBoundingClientRect().width > 0;
  const 资料名 = [...document.querySelectorAll(".rec-rail .rec-field-k")].filter(看得见);
  const 资料值 = [...document.querySelectorAll(".rec-rail .rec-field:not(:has(.copy-val)) > .rec-field-k + *")].filter(看得见);
  const 组卡 = document.querySelector("[data-testid=project-team]") ?? document.querySelector(".pd-team-row")?.closest(".ant-card");
  const 截 = (e: Element) => (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 1;
  const 组 = 组卡 ? {
    名左: [...组卡.querySelectorAll(".pd-team-row .pd-team-name")].map(离卡左),
    名截: [...组卡.querySelectorAll(".pd-team-row .pd-team-name")].filter(截).map(e => e.textContent),
    行高: [...组卡.querySelectorAll(".pd-team-row")].map(e => Math.round(e.getBoundingClientRect().height)),
    // 每个下拉：要么有选中的字，要么有占位字；占位整句露出
    空框: [...组卡.querySelectorAll(".ant-select")].filter(x => !((x.querySelector(".ant-select-content")?.textContent ?? "") + (x.querySelector(".ant-select-placeholder")?.textContent ?? "")).trim()).map(x => x.outerHTML.slice(0, 300)),
    占位: [...组卡.querySelectorAll(".ant-select-placeholder")].map(x => ({ 字: x.textContent, 截: 截(x) })),
    // 操作不压名字、不出卡
    压: [...组卡.querySelectorAll(".pd-team-row")].filter(r => {
      const 谁 = r.querySelector(".pd-team-who")!.getBoundingClientRect(), 操 = r.querySelector(".pd-team-ops")?.getBoundingClientRect();
      const 体 = 组卡.querySelector(".ant-card-body")!.getBoundingClientRect();
      return !!操 && ((操.top < 谁.bottom - 1 && 操.left < 谁.right - 0.5) || 操.right > 体.right + 0.5);
    }).length,
    折行: [...组卡.querySelectorAll(".pd-team-row")].filter(r => { const 操 = r.querySelector(".pd-team-ops"); return !!操 && 操.getBoundingClientRect().top >= r.querySelector(".pd-team-who")!.getBoundingClientRect().bottom - 1; }).map(r => r.querySelector(".pd-team-name")!.textContent),
    选人: (() => { const 选 = 组卡.querySelector(".pd-team-add-who"), 区 = 组卡.querySelector(".pd-team-add"); return 选 && 区 ? { 满宽: Math.abs(选.getBoundingClientRect().width - 区.getBoundingClientRect().width) < 1, 下一行: 组卡.querySelector(".pd-team-add-row")!.getBoundingClientRect().top >= 选.getBoundingClientRect().bottom } : null; })(),
  } : null;
  const 人行 = [...document.querySelectorAll(".rec-rail .rec-cg .rec-contact-line > .rec-contact-k")].filter(看得见);
  return {
    资料名左: [...new Set(资料名.map(离卡左))],
    资料值左: [...new Set(资料值.map(离卡左))],
    组,
    人名左: [...new Set(人行.map(离卡左))],
    人名宽: [...new Set(人行.map(e => Math.round(e.getBoundingClientRect().width)))],
    人值左: [...new Set(人行.map(e => 离卡左(e.nextElementSibling!)))],
    人行字: 人行.map(e => e.textContent),
    // 号码保护（11-24 起单独一行）：标签左边缘 = 值那一列左边缘；字段名「号码保护」在 人行 里，和其他字段名同一个左边缘
    保护左: [...new Set([...document.querySelectorAll(".rec-rail .rec-cg .rec-contact-guard")].map(离卡左))],
    // 标签右沿不出组的内容区，也不被省略（1280 卡宽 232）
    保护出界: [...document.querySelectorAll<HTMLElement>(".rec-rail .rec-cg .rec-contact-guard")].filter(t => {
      const 组 = t.closest<HTMLElement>(".rec-cg")!, 右 = 组.getBoundingClientRect().right - parseFloat(getComputedStyle(组).paddingRight);
      return t.getBoundingClientRect().right > 右 + 0.5 || t.scrollWidth > t.clientWidth || t.parentElement!.scrollWidth > t.parentElement!.clientWidth;
    }).map(t => t.textContent),
    横滚: document.documentElement.scrollWidth > innerWidth + 1,
  };
});
const 上色 = async (page: Page, 色: "light" | "dark") => {
  if (色 !== "dark") return;
  for (const f of ["antd-dark.css", "dark.css"]) await page.addStyleTag({ content: 读样式文件(f) });
  await page.evaluate(() => { document.documentElement.dataset.mode = "dark"; });
};
for (const 色 of ["light", "dark"] as const) {
  it(`${色}：项目组卡（1280 / 1366 / 1920 / 390）——组长、组员名字左边缘和「客户资料」字段名齐；没有空下拉、占位整句露出；放不下操作落到名字下一行；邀请区两行`, async () => {
    for (const w of [1280, 1366, 1920, 390]) {
      const { page, errors } = await 开(w, { 组员: true }, 2400);
      try {
        await 上色(page, 色);
        if (w === 390) await 点开资料行(page);
        await 展开卡(page, "项目组");
        await page.locator(".pd-team-add-who").waitFor();
        await page.waitForTimeout(150);
        const m = await 排版量(page);
        const 标 = `${色} ${w}`;
        expect(m.资料名左.length, `${标} ${JSON.stringify(m)}`).toBe(1);
        const 齐 = m.资料名左[0];
        // 组长 + 两位组员，三行名字同一个左边缘 = 客户资料字段名左边缘；名字不截；行高同项目资料字段行
        expect(m.组!.名左, 标).toEqual([齐, 齐, 齐]);
        expect(m.组!.名截, 标).toEqual([]);
        for (const h of m.组!.行高) expect(h, 标).toBeGreaterThanOrEqual(32);
        expect(m.组!.空框, 标).toEqual([]);
        expect(m.组!.占位.map(x => x.字).sort(), 标).toEqual(["角色", "选择同事", "选角色"]);
        expect(m.组!.占位.filter(x => x.截), 标).toEqual([]);
        expect(m.组!.压, 标).toBe(0);
        expect(m.组!.选人, 标).toEqual({ 满宽: true, 下一行: true });
        // 这套桩 1280 带名单，右栏约 245 宽：超长名字那一行操作落到下一行；1920 短名字那行一行放得下
        if (w === 1280) expect(m.组!.折行, 标).toContain("欧阳超长名字某某某");
        if (w === 1920) expect(m.组!.折行, 标).not.toContain("云舟");
        expect(m.横滚, 标).toBe(false);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 120_000);
}

for (const 色 of ["light", "dark"] as const) {
  it(`${色}：联系人卡（1280 / 1366 / 1920 / 390）——名字下面各行字段名 68 列、左边缘和「客户资料」字段名齐，值那一列和客户资料的值齐，号码保护单独一行、标签在值那一列不出界不省略；号码不截`, async () => {
    for (const w of [1280, 1366, 1920, 390]) {
      const { page, errors } = await 开(w, { 名片: true, 号码: true }, 2400);
      try {
        await 上色(page, 色);
        if (w === 390) await 点开资料行(page);
        await page.waitForTimeout(100);
        const m = await 排版量(page);
        const 标 = `${色} ${w}`;
        expect(m.资料名左.length, `${标} ${JSON.stringify(m)}`).toBe(1);
        expect(m.资料值左.length, 标).toBe(1);
        expect(m.人行字, 标).toEqual(expect.arrayContaining(["职务", "本项目", "电话", "号码保护", "名片", "相册"]));
        expect(m.人名左, 标).toEqual(m.资料名左);
        expect(m.人名宽, 标).toEqual([68]);
        expect(m.人值左, 标).toEqual(m.资料值左);
        expect(m.保护左, 标).toEqual(m.资料值左);
        expect(m.保护出界, 标).toEqual([]);
        // 号码一整串不截
        const 号 = await page.locator(".rec-rail .rec-cg .rec-contact-num").evaluateAll(ls => ls.map(l => {
          const t = l.querySelector(".copy-val-t")!, b = l.querySelector(".copy-val-b")!;
          return { 字: t.textContent!, 截: t.scrollWidth > t.clientWidth + 1, 同行: Math.abs(t.getBoundingClientRect().top + t.getBoundingClientRect().height / 2 - (b.getBoundingClientRect().top + b.getBoundingClientRect().height / 2)) < 2 };
        }));
        expect(号.length, 标).toBe(3);
        for (const x of 号) expect(x.截, 标).toBe(false);
        // 值那一列放得下就和号码同一行；这套桩 1280 / 1366 带名单、左栏只有约 230 宽，复制键照全站规矩挪到号码下一行（ent-record-left 量）
        if (w === 1920 || w === 390) for (const x of 号) expect(x.同行, 标).toBe(true);
        // 11 位手机号各宽都和复制键同一行（T-1313：格子差 1 像素掉过行）
        for (const x of 号) if (/^1\d{10}$/.test(x.字)) expect(x.同行, `${标} ${x.字}`).toBe(true);
        expect(m.横滚, 标).toBe(false);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 120_000);
}

it("项目组卡改不了的人：不摆角色下拉（没有空框）、没有「移出」，有角色的写角色名", async () => {
  const { page, errors } = await 开(1280, { 组员: "只看" }, 2400);
  try {
    await 展开卡(page, "项目组");
    await page.locator(".pd-team-row").first().waitFor();
    expect(await page.locator(".pd-team-row .ant-select").count()).toBe(0);
    expect(await page.locator(".pd-team-row .pd-team-role-t").allInnerTexts()).toEqual(["技术支持工程师"]);
    expect(await page.locator(".pd-team-row").getByRole("button", { name: "移出" }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[合并客户第一批 11-25] 「更多操作 ▾」客户组有「合并客户」、项目组有「换客户」（服务端说能才摆），点了经 merge-bridge 交给客户页的框；没给 合并口 的不摆", async () => {
  const { page, errors } = await 开(1280, { 合并: { 客户: true, 联系人: true }, 项目改: { 能换客户: true } });
  try {
    const 项们 = await 菜单项们(await 开菜单(page, "更多操作"));
    expect(项们.map((x) => x.split(" ")[0])).toEqual(expect.arrayContaining(["换客户", "合并客户"]));
    // 换客户在项目组、删除项目前；合并客户在客户组最后
    expect(项们.indexOf("#客户")).toBeLessThan(项们.findIndex((x) => x.startsWith("合并客户")));
    expect(项们.findIndex((x) => x.startsWith("换客户"))).toBeLessThan(项们.indexOf("#客户"));
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) li.ant-dropdown-menu-item").filter({ hasText: "合并客户" }).click();
    expect(JSON.parse(await page.getByTestId("merge-probe").innerText().then((t) => t.replace(/收$/, "")))).toEqual({ 种: "客户" });
    await page.getByTestId("merge-probe").getByRole("button").click();
    await 开菜单(page, "更多操作");
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) li.ant-dropdown-menu-item").filter({ hasText: "换客户" }).click();
    const 项目请求 = JSON.parse(await page.getByTestId("merge-probe").innerText().then((t) => t.replace(/收$/, "")));
    expect(项目请求.种).toBe("项目");
    expect(项目请求.projectId).toBe("p1");
    expect(项目请求.名).toMatch(/^项目一/);
    // 服务端说不能（不是负责人本人）：两项都不摆
    await 画(page, { 合并: { 客户: false, 联系人: false }, 项目改: { 能换客户: false } });
    const 不能 = await 菜单项们(await 开菜单(page, "更多操作"));
    expect(不能.some((x) => /^(合并客户|换客户)/.test(x))).toBe(false);
    await page.keyboard.press("Escape");
    // 没给 合并口（只读、不是企业版）：服务端说能也不摆
    await 画(page, { 项目改: { 能换客户: true } });
    expect((await 菜单项们(await 开菜单(page, "更多操作"))).some((x) => /^(合并客户|换客户)/.test(x))).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[合并客户第二批 2a] 项目组有「并进另一个项目」（服务端给了 并进 才摆）：能并的点了经 merge-bridge 交给客户页的框（种 并项目）；不能并的灰着、下面一行写原因；没给 合并口 的不摆", async () => {
  for (const 宽 of [1280, 390]) {
    const { page, errors } = await 开(宽, { 合并: { 客户: false, 联系人: false }, 项目改: { 能换客户: true, 并进: {} } });
    try {
      const 项们 = await 菜单项们(await 开菜单(page, "更多操作"));
      // 在换客户后、客户组前
      const i = 项们.findIndex((x) => x.startsWith("并进另一个项目"));
      expect(i, String(项们)).toBeGreaterThan(项们.findIndex((x) => x.startsWith("换客户")));
      expect(i).toBeLessThan(项们.indexOf("#客户"));
      await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) li.ant-dropdown-menu-item").filter({ hasText: "并进另一个项目" }).click();
      const 请求 = JSON.parse(await page.getByTestId("merge-probe").innerText().then((t) => t.replace(/收$/, "")));
      expect([请求.种, 请求.projectId]).toEqual(["并项目", "p1"]);
      expect(请求.名).toMatch(/^项目一/);
      await page.getByTestId("merge-probe").getByRole("button").click();
      // 不能并：灰着，下面一行写原因
      await 画(page, { 合并: { 客户: false, 联系人: false }, 项目改: { 并进: { 灰: "这位客户名下没有同一位负责人在推的别的项目" } } });
      await 开菜单(page, "更多操作");
      const 灰 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) li.ant-dropdown-menu-item").filter({ hasText: "并进另一个项目" });
      expect(await 灰.getAttribute("aria-disabled")).toBe("true");
      expect(await 灰.innerText()).toContain("没有同一位负责人在推的别的项目");
      await page.keyboard.press("Escape");
      // 服务端没给（不是负责人本人）/ 没给 合并口：都不摆
      await 画(page, { 合并: { 客户: false, 联系人: false }, 项目改: { 并进: null } });
      expect((await 菜单项们(await 开菜单(page, "更多操作"))).some((x) => x.startsWith("并进另一个项目"))).toBe(false);
      await page.keyboard.press("Escape");
      await 画(page, { 项目改: { 并进: {} } });
      expect((await 菜单项们(await 开菜单(page, "更多操作"))).some((x) => x.startsWith("并进另一个项目"))).toBe(false);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 90_000);

it("[12-02] 联系人「和另一位合成」：有权时每位都递——自家的、不止一位的能点（交给客户页的框）；挂靠过来的、只有一位自家联系人的递置灰原因；没权的不递", async () => {
  const { page, errors } = await 开(1280, { 合并: { 客户: false, 联系人: true } });
  try {
    const 探 = (id: string) => page.getByTestId(`synth-${id}`);
    expect(await Promise.all(["c1", "c2", "c3"].map((id) => 探(id).getAttribute("data-gray")))).toEqual(["", "", ""]);
    await 探("c2").evaluate((e) => (e as HTMLElement).click());
    const 请求 = JSON.parse(await page.getByTestId("merge-probe").innerText().then((t) => t.replace(/收$/, "")));
    expect([请求.种, 请求.留.id, 请求.们.map((x: { id: string }) => x.id)]).toEqual(["联系人", "c2", ["c1", "c2", "c3"]]);
    await page.getByTestId("merge-probe").getByRole("button").click();
    // 一位自家的 + 一位挂靠过来的：都递置灰原因，点了不开框
    await 画(page, { 合并: { 客户: false, 联系人: true }, 挂一位: true });
    expect(await 探("c1").getAttribute("data-gray")).toBe("这位客户只有一位自己的联系人，没有可合成的");
    expect(await 探("c2").getAttribute("data-gray")).toBe("关联过来的联系人请到他所属的客户里合成");
    await 探("c1").evaluate((e) => (e as HTMLElement).click());
    expect(await page.getByTestId("merge-probe").count()).toBe(0);
    // 没权（服务端没给 联系人）、没给 合并口：都不递
    await 画(page, { 合并: { 客户: false, 联系人: false }, 挂一位: true });
    expect(await page.locator("[data-testid^='synth-']").count()).toBe(0);
    await 画(page, { 挂一位: true });
    expect(await page.locator("[data-testid^='synth-']").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[合并客户第一批 11-25] ?merged= 旧链接进来：「已并入」那句摆在「← 返回客户列表」一行右端，一行省略、不推版面（那一行还是 24 高、页头不下移），能关、关了地址去掉 merged", async () => {
  const 话 = "NO.00012「" + "超长的被并客户名称".repeat(5) + "」已并入这位客户，原来的链接都会跳到这里";
  for (const 宽 of [390, 1024, 1280]) {
    const { page, errors } = await 开(宽, { 合并: { 客户: true, 联系人: true }, 地址: "merged=b" });
    try {
      const 头前 = (await page.locator(".rec-head").boundingBox())!.y;
      const 行高前 = (await page.locator(".back-to-list-row").boundingBox())!.height;
      await page.evaluate(() => history.replaceState(null, "", "/customers/a?project=p1&merged=b"));
      await 画(page, { 合并: { 客户: true, 联系人: true }, 并入话: 话 });
      const 条 = page.getByTestId("merged-note");
      await 条.waitFor();
      expect((await page.locator(".rec-head").boundingBox())!.y).toBe(头前);
      expect((await page.locator(".back-to-list-row").boundingBox())!.height).toBe(行高前);
      const 字 = 条.locator(".mrg-landed-t");
      expect(await 字.evaluate((e) => [getComputedStyle(e).textOverflow, e.scrollWidth > e.clientWidth, e.getAttribute("title")])).toEqual(["ellipsis", true, 话]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      // 「返回客户列表」还看得见
      expect((await page.getByTestId("back-to-list").boundingBox())!.width).toBeGreaterThan(20);
      await 条.getByRole("button", { name: "关掉这条提示" }).click();
      expect(await 条.count()).toBe(0);
      expect(await page.evaluate(() => location.search)).toBe("?project=p1");
      expect((await page.locator(".rec-head").boundingBox())!.y).toBe(头前);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[合并客户第一批 11-25] 项目资料卡：从另一位客户挪过来的项目写「并入」一行（从 NO.xxxxx「B」并入（合并客户）），放不下折行、悬停看全；没有的不摆", async () => {
  const 话 = "从 NO.00012「" + "超长的被并客户名称".repeat(5) + "」并入";
  const { page, errors } = await 开(1280, { 项目改: { 并入自: { 话, 怎么来: "合并客户", at: "2026-11-25T02:00:00.000Z" } } });
  try {
    const 行 = page.getByTestId("project-merged-from-row");
    await 行.waitFor();
    expect(await 行.innerText()).toContain("并入");
    const 值 = 行.locator(".proj-one");
    expect(await 值.innerText()).toContain("（合并客户）");
    expect(await 值.getAttribute("title")).toMatch(/^从 NO\.00012「.+」并入（合并客户，/);
    // 客户详情一行一个字段：长值折行读全，不省略
    expect(await 值.evaluate((e) => [getComputedStyle(e).textOverflow, getComputedStyle(e).whiteSpace, e.scrollWidth > e.clientWidth + 1])).toEqual(["clip", "normal", false]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await 画(page, {});
    expect(await page.getByTestId("project-merged-from-row").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/*
  E-283 第 2 条：客户页「记售后回访」——名下有我能记售后回访的交付结清项目（跟进去处 能记售后），只是客户负责人看不到那个项目（没有页签）。
  空状态不说「这位客户还没有项目」（3703 实操 r84），沟通记录卡头给「记售后回访」，打开客户页记沟通框的售后模式（只列交付结清那组、选好、自带下次回访）
*/
const 售后须知 = { ok: true, 能记: true, phase: "订单", 要下一步: false, 回收预演: null, contactId: null, 卡点默认: null, 卡点原因们: [], 组员记: false, 售后回访: true };
it.each([390, 1280])("[E-283] %ipx 空状态：说「没有在推的项目」，沟通记录卡头「记售后回访」打开售后模式，选了下次回访存上", async (w) => {
  const { page, errors } = await 开(w, { 空: true, 售后: true }, 860);
  try {
    await page.evaluate(x => { (window as unknown as { __须知: object }).__须知 = x; }, 售后须知);
    const 空 = page.getByTestId("project-zone-empty");
    expect(await 空.innerText()).toMatch(/没有在推的项目/);
    expect(await 空.innerText()).not.toMatch(/还没有项目/);
    const 钮 = page.locator(".rec-zone .cd-comm").getByTestId("cust-after-sale-visit");
    expect(await 钮.innerText()).toMatch(/记售后回访/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 钮.click();
    const 框 = page.locator(".ant-modal").filter({ hasText: "记售后回访" });
    await 框.waitFor();
    // 关联项目只列交付结清那一个、已选好；售后模式锁着标、摆下次回访
    const 日格 = 框.getByLabel("下次回访");
    await 日格.waitFor();
    expect(await 框.innerText()).toContain("交付项目甲");
    const d = new Date(Date.now() + 10 * 86_400_000);
    const 日 = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    await 日格.click();
    await 日格.fill(日);
    await page.keyboard.press("Enter");
    await 框.locator("textarea").first().fill("回访了使用情况，客户说设备运行稳定");
    await 框.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __存跟进?: unknown[] }).__存跟进?.length ?? 0) > 0);
    const 交 = await page.evaluate(() => (window as unknown as { __存跟进: unknown[][] }).__存跟进[0][0]) as { projectId: string; 售后回访: boolean; 附带: { plan: { subject: string; plannedAt: string } | null } };
    expect(交).toMatchObject({ projectId: "p9", 售后回访: true });
    expect(交.附带.plan).toMatchObject({ subject: "售后回访 · 交付项目甲", plannedAt: 日 });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[E-283] 有在推页签时：沟通卡头「新建沟通」旁另摆一颗「记售后回访」；没有能记售后回访的项目不摆", async () => {
  const { page, errors } = await 开(1280, { 售后: true });
  try {
    const 卡头 = page.locator(".rec-zone .cd-comm .ant-card-head").first();
    expect(await 卡头.getByTestId("follow-card-new").count()).toBe(1);
    expect(await 卡头.getByTestId("cust-after-sale-visit").innerText()).toMatch(/记售后回访/);
    await 画(page, {});
    expect(await page.getByTestId("cust-after-sale-visit").count()).toBe(0);
    await 画(page, { 空: true });
    expect(await page.getByTestId("project-zone-empty").innerText()).toMatch(/这位客户还没有项目/);
    expect(await page.getByTestId("cust-after-sale-visit").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/*
  E-283 审查第 3 条：页签全是有「记售后回访」主按钮的交付结清项目（我负责的 X），名下还有我能记、却没有页签的交付结清项目（同事负责的 Y，
  我只是客户负责人）——卡头另摆一颗「其他项目售后回访」，框里只列 Y；没有页签外的就不摆
*/
it("[E-283] 页签是售后回访主按钮时：还有没页签的交付结清项目就另摆「其他项目售后回访」，框里只列它", async () => {
  const { page, errors } = await 开(1280, { 售后签: true, 售后: true });
  try {
    await page.evaluate(x => { (window as unknown as { __须知: object }).__须知 = x; }, 售后须知);
    const 卡头 = page.locator(".rec-zone .cd-comm .ant-card-head").first();
    expect(await 卡头.getByTestId("follow-card-after-sale").innerText()).toMatch(/记售后回访/);
    expect(await 卡头.getByTestId("cust-after-sale-visit").count()).toBe(0);
    const 另 = 卡头.getByTestId("cust-after-sale-visit-other");
    expect(await 另.innerText()).toMatch(/其他项目售后回访/);
    await 另.click();
    const 框 = page.locator(".ant-modal").filter({ hasText: "记售后回访" });
    await 框.waitFor();
    // 只列页签外的那个（只有一个就选好），页签里的交付项目乙不列
    await 框.getByLabel("下次回访").waitFor();
    expect(await 框.innerText()).toContain("交付项目甲");
    expect(await 框.innerText()).not.toContain("交付项目乙");
    await page.keyboard.press("Escape");
    // 能记售后回访的只有页签里这一个：不摆
    await 画(page, { 售后签: true });
    expect(await page.getByTestId("follow-card-after-sale").count()).toBe(1);
    expect(await page.getByTestId("cust-after-sale-visit-other").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("疑似重复提示（12-15 D3a 审查建议 1）：普通命中链到清单；只在公海组里的链到 ?tab=pool；数为 0 不画", async () => {
  for (const [疑似, 链, 画了] of [[{ 数: 2, 只公海: false }, "/customers/dupes", true], [{ 数: 1, 只公海: true }, "/customers/dupes?tab=pool", true], [{ 数: 0, 只公海: false }, "", false]] as const) {
    const { page, errors } = await 开(1280, { 疑似 });
    try {
      expect(await page.getByTestId("dupe-hint").count()).toBe(画了 ? 1 : 0);
      if (画了) expect(await page.locator(".dupe-hint-a").getAttribute("href")).toBe(链);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

/* ---------- 12-07 客户详情二轮：模块标题下无线、项目资料 / 联系人只显已填、390 步骤条折叠 ---------- */
it("模块标题下没有边框线（卡头无下边框、无 inset 影线）；项目资料默认不显空项，有「展开没填的 N 项」，点开再收", async () => {
  const { page, errors } = await 开(1280, {});
  try {
    const 线 = await page.locator(".cd-side .ant-card-head, .cd-mid .ant-card-head").evaluateAll(hs => hs.map(h => { const s = getComputedStyle(h); return [s.borderBottomWidth, s.boxShadow]; }));
    expect(线.length).toBeGreaterThan(0);
    for (const x of 线) expect(x).toEqual(["0px", "none"]);
    const 钮 = page.getByTestId("proj-info-more");
    await 钮.waitFor();
    expect(await 钮.innerText()).toMatch(/^展开没填的 \d+ 项$/);
    const 藏 = () => page.locator(".proj-info-fill .proj-info-row[data-blank]").evaluateAll(rs => rs.filter(r => getComputedStyle(r).display !== "none").length);
    expect(await 藏()).toBe(0);
    await 钮.click();
    expect(await 钮.innerText()).toBe("收起没填的");
    expect(await 藏()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("联系人卡也只显已填：没填的职务 / 性别 / 生日 / 爱好 / 地址 / 联系方式收在卡内「展开没填的 N 项」，号码保护常显；展开后空值写「—」", async () => {
  const { page, errors } = await 开(1280, { 空人: true });
  try {
    const 钮 = page.getByTestId("contact-info-more").first();
    await 钮.waitFor();
    expect(await 钮.innerText()).toBe("展开没填的 1 项"); // 缺号码那一行常显（T-1207），收起来的只剩职务
    const 组 = page.locator(".rec-cg").filter({ has: 钮 }).first();
    const 见 = () => 组.locator(".rec-contact-line").evaluateAll(ls => ls.filter(l => getComputedStyle(l).display !== "none").map(l => l.textContent));
    const 前 = (await 见()).length;
    expect((await 见()).some(t => /号码保护/.test(t ?? ""))).toBe(true);
    await 钮.click();
    const 后 = await 见();
    expect(后.length).toBeGreaterThan(前);
    expect(后.some(t => /—/.test(t ?? ""))).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390 窄宽：步骤条只留当前一步和前后各一步，其余折成「…」；出口仍在最右；1280 不折", async () => {
  // 夹具默认节点「方案报价」不在企业版字典里（找不到当前），这里换成字典里真有的「成交推进」（商机第 3 步，前后各一步，两头都折）
  const 窄 = await 开(390, { 项目改: { node: "成交推进" } });
  try {
    const 步 = await 窄.page.locator(".cd-proc .proj-stage-nodes > .proj-stage-node:not(.proj-stage-exit)").count();
    expect(步).toBeLessThanOrEqual(3);
    expect(await 窄.page.locator(".cd-proc .proj-stage-nodes > .proj-stage-more").count()).toBeGreaterThan(0);
    expect(await 窄.page.locator(".cd-proc .proj-stage-nodes > [aria-current=step]").count()).toBe(1);
    expect(await 窄.page.locator(".cd-proc .proj-stage-nodes > .proj-stage-exit:last-child").count()).toBe(1);
    expect(窄.errors).toEqual([]);
  } finally { await 窄.page.close(); }
  const 宽 = await 开(1280, {});
  try {
    expect(await 宽.page.locator(".cd-proc .proj-stage-nodes > .proj-stage-more").count()).toBe(0);
    expect(await 宽.page.locator(".cd-proc .proj-stage-nodes > .proj-stage-node:not(.proj-stage-exit)").count()).toBeGreaterThan(3);
  } finally { await 宽.page.close(); }
});

it("J 切换器选中态：外槽内距 3px 不带圆角、选中项字下一道短线、无边框无影无双圈；阶段是小字（未选灰、选中蓝）", async () => {
  const { page, errors } = await 开(1280, {});
  try {
    const 槽 = page.locator(".cd-pj-pills");
    const 槽样 = await 槽.evaluate(e => { const c = getComputedStyle(e); return { 内: c.paddingLeft, 圆: c.borderTopLeftRadius, 边: c.borderTopWidth, 底: c.backgroundColor }; });
    expect(槽样).toMatchObject({ 内: "3px", 圆: "0px", 边: "0px" });
    const 签 = 槽.getByRole("tab");
    expect(await 签.count()).toBeGreaterThan(1);
    const 选 = 槽.locator(".cd-pj-pill.on");
    expect(await 选.count()).toBe(1);
    const 样 = await 选.evaluate(e => { const c = getComputedStyle(e); return { 圆: c.borderTopLeftRadius, 边: c.borderTopWidth, 影: c.boxShadow, 轮廓: c.outlineStyle, 重: c.fontWeight, 图: c.backgroundImage }; });
    expect(样.圆).toBe("0px");
    expect(样.图).toContain("linear-gradient");
    expect(样.边).toBe("0px");
    expect(样.轮廓).toBe("none");
    expect(样.重).toBe("600");
    expect(样.影).toBe("none");
    expect(await 选.evaluate(e => getComputedStyle(e, "::after").content), "选中项没有常驻的光圈").toBe("none");
    const 徽 = async (el: ReturnType<typeof page.locator>) => el.locator(".cd-pj-st").evaluate(e => { const c = getComputedStyle(e); return { 底: c.backgroundColor, 字: c.color, 圆: c.borderTopLeftRadius }; });
    const 选徽 = await 徽(选);
    const 未选徽 = await 徽(槽.locator(".cd-pj-pill:not(.on)").first());
    expect([选徽.底, 未选徽.底]).toEqual(["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"]);
    expect(选徽.字).not.toBe(未选徽.字);
    // 徽章和项目名之间留 ≥ 8px，徽章在名字右边
    const 名框 = (await 选.locator(".cd-pj-nm").boundingBox())!, 徽框 = (await 选.locator(".cd-pj-st").boundingBox())!;
    expect(徽框.x - (名框.x + 名框.width)).toBeGreaterThanOrEqual(8);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("J 空态卡：卡顶栏「项目 0」+ 淡分割线，44×44 / 13px 图标容器，新文案，品牌蓝主按钮（无虚线框）；没有新建权限的人无按钮、副文案是「这位客户还没有项目。」", async () => {
  const { page, errors } = await 开(1280, { 空: true });
  try {
    const 卡 = page.getByTestId("project-zone-empty-card");
    expect(await 卡.evaluate(e => getComputedStyle(e).borderTopLeftRadius)).toBe("16px");
    const 头 = 卡.locator(".cd-empty-hd");
    expect((await 头.innerText()).replace(/\s+/g, " ")).toMatch(/^项目 0/);
    expect(await 头.evaluate(e => getComputedStyle(e).borderBottomWidth)).toBe("1px");
    const 空 = page.getByTestId("project-zone-empty");
    const 图 = (await 空.locator(".cd-empty-ic").boundingBox())!;
    expect([图.width, 图.height]).toEqual([44, 44]);
    expect(await 空.locator(".cd-empty-ic").evaluate(e => getComputedStyle(e).borderTopLeftRadius)).toBe("13px");
    expect(await 空.locator(".cd-empty-ic svg").count()).toBe(1);
    expect(await 空.locator(".cd-empty-t").innerText()).toBe("这位客户还没有项目");
    const 全文 = await 空.innerText();
    expect(全文).toContain("阶段推进、沟通记录和跟进待办都会沉淀在项目里，现在就为这位客户开启第一个项目。");
    expect(全文).not.toContain("更多操作");
    const 钮 = 空.getByRole("button", { name: /新建项目/ });
    expect(await 钮.count()).toBe(1);
    const 样 = await 钮.evaluate(e => { const c = getComputedStyle(e); return { 高: c.height, 圆: c.borderTopLeftRadius, 边型: c.borderTopStyle, 边宽: c.borderTopWidth, 底: c.backgroundColor, 影: c.boxShadow }; });
    expect(样).toMatchObject({ 高: "34px", 圆: "10px", 边宽: "0px" });
    expect(样.边型).not.toBe("dashed");
    expect(样.影).not.toBe("none");
    expect(样.底).toBe(await page.evaluate(() => { const d = document.createElement("i"); d.style.color = "var(--brand)"; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }));
    // 上下内边距 36–40
    expect(await 空.evaluate(e => parseFloat(getComputedStyle(e).paddingTop))).toBeGreaterThanOrEqual(36);
    expect(await 空.evaluate(e => parseFloat(getComputedStyle(e).paddingTop))).toBeLessThanOrEqual(40);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 只 = await 开(1280, { 空: true, 只读: true });
  try {
    const 空 = 只.page.getByTestId("project-zone-empty");
    expect(await 空.getByRole("button").count()).toBe(0);
    expect(await 空.locator(".cd-add-big").count()).toBe(0);
    expect(await 空.locator(".cd-empty-d").first().innerText()).toBe("这位客户还没有项目。");
    expect(await 空.innerText()).not.toContain("阶段推进");
    expect(只.errors).toEqual([]);
  } finally { await 只.page.close(); }
});
/* P-转-59 三：客户详情页「变更记录」里条线总管理的「撤回」。判定在服务端（详情页撤回入口，见 tests/ent-line-withdraw.test.ts），
   这里只量界面：可撤才有按钮、不可撤说原因、其他角色（线撤 = null：销售、销售管理、发起人）什么都不摆；理由空按钮灰；提交带理由 */
const 调用们 = (page: Page) => page.evaluate(() => (window as unknown as { __撤回调用?: unknown[][] }).__撤回调用 ?? []);
it("[P-转-59 三] 条线总管理：可撤的转让上有「撤回」，点开填理由（空时按钮灰），提交调动作带理由", async () => {
  const { page, errors } = await 开(390, { 历史: true, 线撤: { 可撤: true } }, 900);
  try {
    await 点开资料行(page);
    await page.locator(".rec-names").getByRole("button", { name: "变更记录" }).click();
    const 面板 = page.locator(".hist-sheet .ant-drawer-content-wrapper");
    await 面板.waitFor();
    expect(await 面板.getByRole("button", { name: "撤回", exact: true }).count()).toBe(1);
    await 面板.getByRole("button", { name: "撤回", exact: true }).click();
    const 框 = page.locator(".ant-modal-wrap").filter({ hasText: "撤回本线同事发起的转让" });
    await 框.waitFor();
    const 确定 = 框.locator(".ant-modal-footer .ant-btn-primary");
    expect(await 框.getByText("随客户带出的公海项目和提醒不还原").count()).toBe(1);
    expect(await 确定.isDisabled()).toBe(true);
    await 框.getByLabel("撤回理由").fill("   ");
    expect(await 确定.isDisabled()).toBe(true);
    await 框.getByLabel("撤回理由").fill("转错人了");
    expect(await 确定.isDisabled()).toBe(false);
    await 确定.click();
    await expect.poll(() => 调用们(page)).toEqual([["a", "转错人了"]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
it("[P-转-59 三] 不可撤：显示原因、没有「撤回」；其他角色（线撤 = null）面板里什么都不多摆", async () => {
  const 原因 = "接手方已在跟进，不能撤回，可反向再转";
  const 不可 = await 开(390, { 历史: true, 线撤: { 可撤: false, 原因 } }, 900);
  try {
    await 点开资料行(不可.page);
    await 不可.page.locator(".rec-names").getByRole("button", { name: "变更记录" }).click();
    const 面板 = 不可.page.locator(".hist-sheet .ant-drawer-content-wrapper");
    await 面板.waitFor();
    expect(await 面板.locator(".rec-hist-why").allInnerTexts()).toEqual([原因]);
    expect(await 面板.getByRole("button", { name: "撤回", exact: true }).count()).toBe(0);
    expect(await 面板.locator(".rec-hist-why").evaluate(e => getComputedStyle(e).whiteSpace)).toBe("nowrap");
    expect(不可.errors).toEqual([]);
  } finally { await 不可.page.close(); }
  for (const 线撤 of [null, undefined]) {
    const 他 = await 开(390, { 历史: true, 线撤 }, 900);
    try {
      await 点开资料行(他.page);
      await 他.page.locator(".rec-names").getByRole("button", { name: "变更记录" }).click();
      const 面板 = 他.page.locator(".hist-sheet .ant-drawer-content-wrapper");
      await 面板.waitFor();
      expect(await 面板.locator(".rec-hist-row").count()).toBe(2);
      expect(await 面板.getByRole("button", { name: "撤回", exact: true }).count()).toBe(0);
      expect(await 面板.locator(".rec-hist-why").count()).toBe(0);
    } finally { await 他.page.close(); }
  }
});
it("[P-转-59 三] 1024 / 1280 / 1366 宽：悬停「历史负责人」看到「撤回」；超长原因一行省略号，整页不横滚，浮层在屏内", async () => {
  const 长因 = "接手方已在跟进，不能撤回，可反向再转；".repeat(8);
  for (const w of [1024, 1280, 1366]) {
    for (const 线撤 of [{ 可撤: true }, { 可撤: false, 原因: 长因 }, { 可撤: false }]) {
      const { page, errors } = await 开(w, { 历史: true, 线撤 }, 900);
      try {
        await page.locator(".rec-names").hover();
        const 浮 = page.locator(".ant-tooltip:not(.ant-tooltip-hidden)");
        await 浮.waitFor();
        if (线撤.可撤) expect(await 浮.getByRole("button", { name: "撤回", exact: true }).count(), `${w}`).toBe(1);
        else {
          expect(await 浮.getByRole("button", { name: "撤回", exact: true }).count()).toBe(0);
          expect(await 浮.locator(".rec-hist-why").allInnerTexts(), `${w}`).toEqual([线撤.原因 ?? "—"]);
          const 行 = await 浮.locator(".rec-hist-why").evaluate(e => ({ 高: e.getBoundingClientRect().height, 单行: e.scrollHeight <= e.clientHeight + 1, 宽内: e.getBoundingClientRect().right <= innerWidth + 1 }));
          expect(行.单行, `${w}`).toBe(true);
          expect(行.宽内, `${w}`).toBe(true);
          expect(行.高, `${w}`).toBeLessThan(30);
        }
        const 量 = await page.evaluate(() => ({ 页: document.documentElement.scrollWidth <= innerWidth, 浮: (() => { const b = document.querySelector<HTMLElement>(".ant-tooltip:not(.ant-tooltip-hidden)")!.getBoundingClientRect(); return b.left >= -1 && b.right <= innerWidth + 1; })() }));
        expect(量, `${w}`).toEqual({ 页: true, 浮: true });
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }
});

/* 1212A 实操带出：销售兼教练在「自己已入组项目的同事客户」上是仅查看，但「新建项目」入口要有（page.tsx 用 仅看可建项目 只在教练可建那一支传真）。
   只放这一件：改客户资料 / 待办 / 转让照旧没有；未入组、纯教练、普通只读、只读管理员页面不传真 → 没有入口 */
it("兼教练 + 仅查看 + 已入组：项目区空态大键、页头「更多操作」里都有「新建项目」，点开表单锁在这位客户；客户资料、待办、转让照旧没有", async () => {
  const { page, errors } = await 开(1280, { 空: true, 只读: true, 仅看可建: true });
  try {
    const 空 = page.getByTestId("project-zone-empty");
    expect(await 空.getByRole("button", { name: /新建项目/ }).count()).toBe(1);
    // 只剩项目那一组：没有客户转让 / 退回公海
    expect(await 菜单项们(await 开菜单(page, "更多操作"))).toEqual(["#项目", "新建项目"]);
    await page.keyboard.press("Escape");
    await 空.getByRole("button", { name: /新建项目/ }).click();
    await page.getByTestId("new-project-probe").waitFor({ state: "attached" });
    expect(await page.getByTestId("new-project-probe").getAttribute("data-customer")).toBe("a");
    expect(await page.getByRole("button", { name: /新建待办|客户转让|客户退回公海|编辑联系人/ }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  // 手机宽度：页头「更多操作」里仍有
  const 手机 = await 开(390, { 空: true, 只读: true, 仅看可建: true });
  try {
    expect(await 菜单项们(await 开菜单(手机.page, "更多操作"))).toEqual(["#项目", "新建项目"]);
    expect(手机.errors).toEqual([]);
  } finally { await 手机.page.close(); }
});

it("兼教练 + 仅查看 + 已入组：名下有同事的项目时，页头「更多操作」里也有「新建项目」；首页 AI 带 ?建项目=1 进来直接开表、参数用完去掉", async () => {
  const { page, errors } = await 开(1280, { 只读: true, 仅看可建: true, hash: "?建项目=1" });
  try {
    expect(await 菜单项们(await 开菜单(page, "更多操作"))).toContain("新建项目");
    await page.keyboard.press("Escape");
    await page.getByTestId("new-project-probe").waitFor({ state: "attached" });
    expect(new URL(page.url()).search).toBe("");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没有入口：普通只读 / 纯教练 / 兼教练未入组 / 建档人只读 / 虚线上级（页面不传「仅看可建项目」）、只读管理员（就算传了也挡）；?建项目=1 也不开", async () => {
  for (const o of [{ 空: true, 只读: true }, { 只读: true }, { 空: true, 只读: true, 管理员只读: true, 仅看可建: true }] as 参[]) {
    const { page, errors } = await 开(1280, { ...o, hash: "?建项目=1" });
    try {
      await page.waitForTimeout(300);
      expect(await page.getByRole("button", { name: /新建项目/ }).count()).toBe(0);
      if (await page.getByTestId("rec-more-ops").count()) expect(await 菜单项们(await 开菜单(page, "更多操作"))).not.toContain("新建项目");
      expect(await page.getByTestId("new-project-probe").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

// T-0847：右栏窄卡（1440 / 1280 摆右栏，390 整宽）里合同号、下一步时间都要看得全、点得到；手机没有悬停，不能靠省略号
it("窄卡（T-0847）：24 位和 60 位合同号整串看得见；下一步文字再长，改时间那颗按钮也在卡里、点得到", async () => {
  const 号 = ["HT-0000-ABCDEFGH-0001-XY", "NO-SPACE-".repeat(7).slice(0, 60), "短-1"];
  const 合同卡 = { projectId: "p1", 合同们: 号.map((contractNo, i) => ({ id: `k${i}`, contractNo, kind: i ? "补充协议" : "主合同", amount: 1234567.89, currency: "CNY", status: "生效" })), 合计: [{ 币种: "CNY", 数: 3703703.67 }], 能写: true, 结算已确认: false, 项目格: { 数: null, 币: null } };
  for (const w of [1440, 1280, 390]) for (const 文 of ["约客户看样", "带样品上门给客户看，顺便确认交期和付款方式".repeat(4), "https://example.test/" + "a".repeat(80)]) {
    const { page, errors } = await 开(w, { 单: true, 项目改: { 合同卡, nextStepText: 文, nextStepAt: "2000-01-02T02:00:00.000Z", nextStepShow: "2000-01-02 10:00", 能改下一步时间: true } });
    try {
      await page.addStyleTag({ path: path.resolve("src/app/(app)/projects/[id]/contract-card.css") });
      const 出 = await page.evaluate(() => {
        const 卡内 = (e: Element, 卡: Element) => { const r = e.getBoundingClientRect(), c = 卡.getBoundingClientRect(); return r.width > 0 && r.left >= c.left && r.right <= c.right; };
        const 合 = document.querySelector('[data-testid="project-contracts-card"]')!, 资 = document.querySelector(".proj-info")!;
        const 钮 = 资.querySelector('[aria-label="改下一步时间"]')!, 格 = 钮.closest(".proj-info-row")!.children[1] as HTMLElement;
        const 件 = [...合.querySelectorAll(".pc-row > *, .pc-ops > button")];
        return {
          号: [...合.querySelectorAll<HTMLElement>(".pc-no")].map((e) => [e.innerText, e.scrollWidth <= e.clientWidth && 卡内(e, 合)]),
          合同件都在卡里: 件.every((e) => 卡内(e, 合)),
          钮在卡里: 卡内(钮, 资), 钮不截: (() => { const g = document.createRange(); g.selectNodeContents(钮); const 字 = g.getBoundingClientRect(), 框 = 钮.getBoundingClientRect(); return 字.width > 0 && 字.left >= 框.left - 0.5 && 字.right <= 框.right + 0.5; })(), // 量字本身：手机上看不见的可点范围会撑大 scrollWidth
          文字不截: 格.scrollWidth <= 格.clientWidth && 格.scrollHeight <= 格.clientHeight + 1,
          横滚: document.documentElement.scrollWidth - innerWidth,
        };
      });
      expect(出, `${w} ${文.slice(0, 8)}`).toEqual({ 号: 号.map((n) => [n, true]), 合同件都在卡里: true, 钮在卡里: true, 钮不截: true, 文字不截: true, 横滚: 0 });
      await page.locator(".proj-info").getByRole("button", { name: "改下一步时间" }).click();
      await page.locator(".ant-picker-dropdown:visible").waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 120_000);

/* T-0838：客户没有在推项目时，沟通记录卡头也有「新建沟通」（服务端 能一键建培育 说能才给），点开就是现成那个框，里面有「建一个培育项目」 */
const 沟通卡of = (page: Page) => page.locator(".rec-zone .cd-comm");
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
for (const 宽 of [1280, 390]) {
  it(`[T-0838] ${宽}：一个项目都没有——卡头「新建沟通」、空态那句对得上；点开框里有「建一个培育项目」；不横滚`, async () => {
    const { page, errors } = await 开(宽, { 空: true, 没在推: true, 没沟通: true, 新建沟通: { 能: true } });
    try {
      const 卡 = 沟通卡of(page);
      expect(await 卡.innerText()).toContain("点右上「新建沟通」记一条");
      expect(await 卡.getByRole("button", { name: "更多沟通操作" }).count()).toBe(0);
      expect(await 不横滚(page)).toBe(true);
      await 卡.getByRole("button", { name: "新建沟通" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "建一个培育项目" }).waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it(`[T-0838] ${宽}：只有交付结清的项目（有页签 / 没页签）——主按钮「新建沟通」，「记售后回访」收进旁边的下拉，各开各的框；不横滚`, async () => {
    for (const o of [{ 售后签: true }, { 空: true, 售后: true }] as 参[]) {
      const { page, errors } = await 开(宽, { ...o, 没在推: true, 新建沟通: { 能: true } });
      try {
        const 卡 = 沟通卡of(page), 头 = 卡.locator(".ant-card-head").first();
        expect(await 头.getByRole("button", { name: "新建沟通" }).count()).toBe(1);
        expect(await 头.getByRole("button", { name: "记售后回访" }).count()).toBe(0);
        const 框 = (await 头.boundingBox())!, 钮 = (await 头.locator(".split-btn").boundingBox())!;
        expect(钮.x).toBeGreaterThanOrEqual(框.x);
        expect(钮.x + 钮.width).toBeLessThanOrEqual(框.x + 框.width + 0.5);
        expect(await 不横滚(page)).toBe(true);
        await 头.getByRole("button", { name: "更多沟通操作" }).click();
        await page.getByRole("menuitem", { name: "记售后回访" }).click();
        const 售后框 = page.getByRole("dialog");
        await 售后框.waitFor();
        expect(await 售后框.innerText()).toContain("记售后回访");
        expect(await 售后框.getByRole("button", { name: "建一个培育项目" }).count()).toBe(0);
        await 售后框.getByRole("button", { name: /取\s*消/ }).click();
        await 售后框.waitFor({ state: "hidden" });
        await 头.getByRole("button", { name: "新建沟通" }).click();
        await page.getByRole("dialog").getByRole("button", { name: "建一个培育项目" }).waitFor();
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  });
}

it("[T-0838] 只有丢单的项目：停在它的页签上，卡头也是「新建沟通」", async () => {
  const { page } = await 开(1280, { 单: true, 没在推: true, 新建沟通: { 能: true }, 项目改: { 能记沟通: false, result: "丢单" } });
  try {
    await 沟通卡of(page).getByRole("button", { name: "新建沟通" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "建一个培育项目" }).waitFor();
  } finally { await page.close(); }
});

it("[T-0838] 不能一键建的：不摆按钮，说得清的写原因；空态不再叫人点一颗没有的按钮；整页只读的什么都不给", async () => {
  const 原因 = "市场管理不能在项目上记沟通";
  for (const o of [{ 空: true }, { 单: true, 项目改: { 能记沟通: false, result: "丢单" } }] as 参[]) {
    const { page } = await 开(1280, { ...o, 没在推: true, 没沟通: true, 新建沟通: { 能: false, 原因 } });
    try {
      const 卡 = 沟通卡of(page);
      expect(await 卡.getByRole("button", { name: "新建沟通" }).count()).toBe(0);
      expect(await 卡.getByText(原因).count()).toBe(1);
      expect(await 卡.innerText()).not.toContain("点右上");
      await 画(page, { ...o, 没在推: true, 没沟通: true, 新建沟通: { 能: false } });
      expect(await 卡.getByRole("button", { name: "新建沟通" }).count()).toBe(0);
      expect(await 卡.innerText()).not.toContain("点右上");
      await 画(page, { ...o, 没在推: true, 没沟通: true, 只读: true, 新建沟通: { 能: true } });
      expect(await 卡.getByRole("button", { name: "新建沟通" }).count()).toBe(0);
      expect(await 卡.innerText()).not.toContain("点右上");
    } finally { await page.close(); }
  }
});

it("[T-0838] 自己没有在推项目、只关联在别家在推项目上：点「新建沟通」不选、不列那个关联项目，框里给一键建；自己有在推的照旧两个都能选", async () => {
  const { page } = await 开(1280, { 空: true, 没在推: true, 关联在推: true, 新建沟通: { 能: true } });
  try {
    await 沟通卡of(page).getByRole("button", { name: "新建沟通" }).click();
    const 框 = page.getByRole("dialog");
    await 框.getByRole("button", { name: "建一个培育项目" }).waitFor();
    expect(await 框.innerText()).not.toContain("别家在推项目");
  } finally { await page.close(); }
  // 没有页签能记、也不是一键（卡头没有这颗）：从 ?do=followup 进来照旧列自己的和关联的
  const 二 = await 开(1280, { 关联在推: true, hash: "?do=followup" });
  try {
    const 框 = 二.page.getByRole("dialog");
    await 框.getByLabel("关联项目").click();
    const 项 = 二.page.locator(".ant-select-item-option");
    await 项.first().waitFor();
    expect(await 项.allInnerTexts()).toEqual(["项目一", "别家在推项目（关联）"]);
  } finally { await 二.page.close(); }
});

it("[T-0838] 手机宽：「⋯」和旁边的收起箭头点击区都到 44，两颗不叠、卡头不变高", async () => {
  const 量 = async (page: Page) => (await 沟通卡of(page).locator(".ant-card-head").first().boundingBox())!.height;
  const { page } = await 开(390, { 空: true, 售后: true, 没在推: true, 新建沟通: { 能: true } });
  try {
    const 头 = 沟通卡of(page).locator(".ant-card-head").first();
    const 多 = (await 头.getByRole("button", { name: "更多沟通操作" }).boundingBox())!, 收 = (await 头.getByRole("button", { name: "收起沟通记录" }).boundingBox())!;
    for (const b of [多, 收]) { expect(b.width).toBeGreaterThanOrEqual(44); expect(b.height).toBeGreaterThanOrEqual(44); }
    expect(收.x).toBeGreaterThanOrEqual(多.x + 多.width - 1.5);
    const 高 = await 量(page);
    await 画(page, { 空: true, 没在推: true, 新建沟通: { 能: true } });
    expect(Math.abs(高 - await 量(page))).toBeLessThanOrEqual(1);
    expect(await 不横滚(page)).toBe(true);
  } finally { await page.close(); }
});

/* T-0846：客户在公海、同事另有在推项目——沟通卡和记沟通框里那句原因，说的是这个人当下真能做的：能领的先领取；领不了的不叫他领 */
it("[T-0846] 客户在公海、同事有在推项目：能领 / 角色不能领 / 原负责人 / 标了无效各说各的；不在公海照旧", async () => {
  const 底: 参 = { 空: true, 没沟通: true, 锁数: 1, 新建沟通: { 能: false, 原因: 沟通都不能记话 } };
  const 公海 = { reason: "手动" };
  const 该: [参, string, number][] = [
    [{ 公海 }, "这位客户在公海：先点「领取」，领取后再记沟通；名下没有你的项目时，先用「新建项目」建一个", 1],
    [{ 公海, 领取: { 能领: false } }, "这位客户在公海：你的角色不能领取，要先由销售领取或分配给销售，才能记沟通", 0],
    [{ 公海, 领取: { 原负责人领不回: true } }, "这位客户在公海：还在冷却期，原负责人暂时不能领回，等同事领取后由 TA 记沟通", 0],
    [{ 公海: { ...公海, 无效: true } }, "这位客户标了无效，领不了也不能记沟通，要系统管理员先恢复", 0],
    [{ 公海: { ...公海, 无效: true }, 能恢复: true }, "这位客户标了无效，领不了也不能记沟通：先点「恢复」", 0],
    [{}, 沟通都不能记话, 0],
  ];
  const { page, errors } = await 开(1280, { ...底, 没在推: true });
  try {
    for (const [o, 话, 领] of 该) {
      await 画(page, { ...底, 没在推: true, ...o });
      expect(await page.getByTestId("cust-comm-why").innerText()).toBe(话);
      // 叫人点「领取」的，页面上真有能点的那颗；没叫的没有
      expect(await page.locator(".rec-pool").getByRole("button", { name: "领取", disabled: false }).count(), 话).toBe(领);
      expect(await page.locator(".rec-pool").getByRole("button", { name: "恢复", disabled: false }).count(), 话).toBe(o.能恢复 ? 1 : 0);
    }
    await 画(page, { ...底, 没在推: true, 公海: { ...公海, 别线: true } });
    expect(await page.getByTestId("cust-comm-why").innerText()).toBe("这位客户在公海：不是你业务线的，由本线销售领取后记沟通");
    // 页头「领取」跟着置灰，停上去说同一句
    const 头领取 = page.locator(".rec-pool").getByRole("button", { name: "领取" });
    expect(await 头领取.count()).toBe(1);
    expect(await 头领取.isDisabled()).toBe(true);
    await 头领取.hover({ force: true });
    await page.getByRole("tooltip").filter({ hasText: "不是你业务线的，由本线销售领取后记沟通" }).waitFor();
    await page.close();
    // 框里那句（?do=followup 进来的）和卡上同一句
    for (const [o, 话] of [该[0], 该[4], 该[5]]) {
      const 框 = await 开(390, { ...底, 都不能记: true, ...o, 进来: "?do=followup" });
      await expect.poll(() => 框.page.locator(".fu-np-note").innerText()).toBe(话);
      await 框.page.close();
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* T-0893 ②：分出去的项目还在推、自己只能看进度——沟通卡没有「新建沟通」，要写原因；不带项目名和负责人 */
it("[T-0893] 只看进度、分出去的还在推：沟通卡写「由项目负责人记」；都结束了不写；客户在公海照公海那句", async () => {
  const 底: 参 = { 空: true, 没沟通: true, 没在推: true, 只读: true, 只看: 1 };
  const { page, errors } = await 开(1280, { ...底, 只看在推: true });
  try {
    const 原因 = page.getByTestId("cust-comm-why");
    expect(await 原因.innerText()).toBe("你只能看这位客户的进度，沟通由项目负责人记");
    expect(await 沟通卡of(page).getByRole("button", { name: "新建沟通" }).count()).toBe(0);
    // 同一张卡上还给「记售后回访」（自己另有交付结清的）：话里把两样分清，页签上的和没页签的都是
    for (const o of [{ 售后签: true, 没在推: true, 只看在推: true }, { 空: true, 没沟通: true, 没在推: true, 只看: 1, 只看在推: true, 售后: true }] as 参[]) {
      await 画(page, o);
      expect(await 原因.innerText()).toBe("在推的项目你只能看进度，沟通由项目负责人记；交付结清的项目可以记售后回访");
      expect(await 沟通卡of(page).getByRole("button", { name: "记售后回访" }).count()).toBeGreaterThan(0);
    }
    await 画(page, 底);
    expect(await 原因.count()).toBe(0);
    await 画(page, { ...底, 只看在推: true, 公海: { reason: "手动" }, 领取: { 能领: false } });
    expect(await 原因.innerText()).toBe("这位客户在公海：你的角色不能领取，要先由销售领取或分配给销售，才能记沟通");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("离开再回来（T-0903）：「这位客户全部」、沟通类型、其余联系人展开刷新后都还在，沟通搜索词刷新就没了；新点进来的回默认；别的项目各记各的", async () => {
  const { page, errors } = await 开(1366, { 八人: true });
  const 回来 = async (o: 参 = { 八人: true }) => { await page.reload(); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle }); await 画(page, o); };
  try {
    const 搜 = page.locator(".rec-zone .proj-search input"), 卡 = page.locator(".cd-comm"), 其余 = page.locator(".rec-contact-rest-btn"), 类型 = 卡.locator(".rec-chip").nth(1);
    await 搜.fill("项目一");
    await 其余.click();
    await 回来();
    expect(await 搜.inputValue()).toBe("");
    expect(await 其余.getAttribute("aria-expanded")).toBe("true");
    await 卡.getByRole("button", { name: "这位客户全部" }).click();
    await 类型.click();
    await 回来();
    expect(await 卡.getByRole("button", { name: "这位客户全部" }).getAttribute("aria-pressed")).toBe("true");
    expect(await 类型.getAttribute("aria-pressed")).toBe("true");
    await 画(page, { 八人: true, 选: "p2" });
    expect(await 卡.getByRole("button", { name: "本项目" }).getAttribute("aria-pressed")).toBe("true");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 新 = await 开(1366, { 八人: true });
  expect(await 新.page.locator(".rec-contact-rest-btn").getAttribute("aria-expanded")).toBe("false");
  await 新.page.close();
});

it("沟通搜索词只在页面内存（T-0903 第二轮）：切走回来还在；换项目、换账号是空的；清会话偏好后没了；sessionStorage 里没有原词", async () => {
  const { page, errors } = await 开(1366);
  type 窗 = { __离开: () => void; __换人: (id: string) => void; __清: () => void };
  const 搜 = page.locator(".rec-zone .proj-search input");
  const 切走 = () => page.evaluate(() => (window as unknown as 窗).__离开());
  const 换人 = (id: string) => page.evaluate((id) => (window as unknown as 窗).__换人(id), id);
  const 存着 = () => page.evaluate(() => JSON.stringify([Object.entries(sessionStorage), Object.entries(localStorage)]));
  try {
    // 刷新进来的算「回来」，后面切走再画就会还原（真外壳点左栏那条路在 nav-memory.ui.test.ts）
    await page.reload(); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await 换人("甲"); await 画(page, {});
    await 搜.fill("编造搜索词");
    expect(await 存着()).not.toContain("编造搜索词");
    await 切走(); await 画(page, {});
    expect(await 搜.inputValue()).toBe("编造搜索词");
    await 画(page, { 选: "p2" });
    expect(await 搜.inputValue()).toBe("");
    await 切走(); await 换人("乙"); await 画(page, {});
    expect(await 搜.inputValue()).toBe("");
    await 切走(); await 换人("甲"); await 画(page, {});
    expect(await 搜.inputValue()).toBe("编造搜索词");
    await 切走(); await page.evaluate(() => (window as unknown as 窗).__清()); await 画(page, {});
    expect(await 搜.inputValue()).toBe("");
    expect(await 存着()).not.toContain("编造搜索词");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

for (const 宽 of [1280, 390]) it(`设了「只看某人」、自己名下的客户（T-0929）${宽} 宽：空状态「＋ 新建项目」和「更多操作」里那项都灰着写原因`, async () => {
  const 话 = "你设了「只看某人」，只能看，不能改，要改请找管理员";
  const { page, errors } = await 开(宽, { 空: true, 只看某人: 话 });
  try {
    const 空 = page.getByTestId("project-zone-empty");
    expect(await 空.getByRole("button", { name: /新建项目/ }).isDisabled()).toBe(true);
    expect(await 空.locator(".why-off[data-off]").getAttribute("aria-description")).toBe(话);
    expect(await 菜单项们(await 开菜单(page, "更多操作"))).toContain(`⊘新建项目 ${话}`);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("右栏「项目资料」卡头带「战前速览」（T-0912）：标题和收起钮同一条线；钮放不下落到下一行时和标题左边对齐，放得下就一行靠右", async () => {
  // 带项目星的版本钮最多（企业版没有这颗星）。内容坐在带内边距的纸上（UI-1226 我们的样子 §1），右栏卡头可用宽 182，带星的 1440 也放不下、按本条口径落到下一行；不带星的 1440 仍一行靠右
  for (const [宽, 折, 星] of [[1440, true, true], [1440, false, false], [1280, true, true], [1024, true, true]] as const) {
    const { page } = await 开(宽, { 速览: true, ...(星 ? { 项目改: { 收藏了: false } } : {}) });
    try {
      const r = await page.evaluate(() => {
        const 卡 = document.querySelector(".cd-side .proj-info")!, 字 = document.createRange();
        const 钮 = [...卡.querySelectorAll(".ant-card-head .cd-card-acts button")], 速 = 钮.find((x) => x.textContent === "战前速览")!;
        字.selectNodeContents(速);
        const 盒 = (e: Element | Range) => { const b = e.getBoundingClientRect(); return { 左: b.left, 右: b.right, 中: (b.top + b.bottom) / 2 }; };
        return { 题: 盒(卡.querySelector(".ant-card-head-title")!), 速: 盒(字), 末: 盒(钮.at(-1)!), 收: 盒(卡.closest(".proj-fold")!.querySelector(".proj-fold-btn")!) };
      });
      expect(Math.abs(r.题.中 - r.收.中), `${宽} 标题和收起钮`).toBeLessThanOrEqual(2);
      expect(r.速.中 - r.题.中 > 20, `${宽} 折没折`).toBe(折);
      if (折) expect(Math.abs(r.速.左 - r.题.左), `${宽} 左边对齐`).toBeLessThanOrEqual(1);
      else expect(r.收.左 - r.末.右, `${宽} 靠右`).toBeLessThanOrEqual(12);
    } finally { await page.close(); }
  }
}, 30_000);

it("[T-1040] 切换视图：沟通的修改 / 删除、待办删除、解除关联都不摆，「补手机号」进来不开空表单；不切换照旧", async () => {
  const 项目改 = { 可改沟通: true, 可删沟通: true };
  const { page, errors } = await 开(1280, { 项目改, 视图: true, 进来: "?补手机号=1" });
  const 沟通钮 = page.getByRole("button", { name: "这条沟通的更多操作" }), 删待办 = page.getByRole("button", { name: "删除待办" });
  const 解除 = page.locator('button[aria-label^="解除和 "]'); // 关联卡默认收着，按属性数
  try {
    await expect.poll(() => new URL(page.url()).searchParams.has("补手机号"), { message: "参数用掉了" }).toBe(false);
    expect(await page.getByRole("dialog").count(), "不开联系人表单").toBe(0);
    expect([await 沟通钮.count(), await 删待办.count(), await 解除.count()]).toEqual([0, 0, 0]);
    await 画(page, { 项目改 });
    await expect.poll(async () => [await 沟通钮.count(), await 删待办.count()]).toEqual([1, 1]);
    expect(await 解除.count()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[T-1025] 删除申请开着、要走申请的人：菜单里分开写「申请删除客户」「申请删除项目」", async () => {
  const { page, errors } = await 开(1280);
  try {
    const 设定 = { 门槛: { 字: 10, 词: 5 }, 申请: 1 };
    await 画(page, { 能删客户: true, 删除设定: 设定, 项目改: { 能删: true, 删除设定: 设定 } });
    const 项们 = await 菜单项们(await 开菜单(page, "更多操作"));
    expect(项们.filter((x) => x.includes("删除"))).toEqual(["!申请删除项目", `!申请删除${DEFAULT_BUSINESS.customer}`]); // 删除项目放项目组最后（审看 20）
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
it("[T-1059] 切换视角：客户页不摆「更多操作」「发起点评」（转让、退回公海、换客户、并进、合并都在里面）；受限客户页同样；不切换照旧", async () => {
  const 参 = { 合并: { 客户: true, 联系人: true }, 点评: true, 项目改: { 能换客户: true, 并进: {}, 跨并: {} } };
  const { page, errors } = await 开(1280, 参);
  const 头 = page.locator(".rec-head-acts");
  try {
    expect((await 头按钮(page)).join()).toMatch(/发起点评/);
    expect((await 菜单项们(await 开菜单(page, "更多操作"))).join()).toMatch(/换客户[\s\S]*并进另一个项目[\s\S]*把同事的项目并进来[\s\S]*合并客户/);
    await page.keyboard.press("Escape");
    await 画(page, { ...参, 视图: true });
    expect(await 头.getByRole("button").count()).toBe(0);
    await 画(page, 参);
    expect(await 头.getByRole("button").count()).toBe(2);
    for (const 视图 of [false, true]) {
      await page.evaluate((v) => (window as unknown as { __renderR: (o: object) => void }).__renderR({ 视图: v }), 视图);
      await page.getByTestId("restricted-customer-detail").waitFor();
      expect(await page.getByRole("button", { name: /更多操作/ }).count(), `受限页 视图 ${视图}`).toBe(视图 ? 0 : 1);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[T-1059] 切换视图：客户三态条照摆、只收按钮；不切换照旧带按钮", async () => {
  for (const 视图 of [false, true]) {
    const { page, errors } = await 开(1280, { 提醒: true, 视图 });
    const 条 = page.getByTestId("tri-state-bar");
    await 条.waitFor();
    expect(await 条.innerText(), `视图 ${视图}`).toContain("满 90 天没有有效沟通");
    expect(await 条.getByRole("button", { name: /我还在跟/ }).count(), `视图 ${视图}`).toBe(视图 ? 0 : 1);
    expect(errors).toEqual([]); await page.close();
  }
});

it("[T-1040] 「更多操作 ▾」客户组最后「删除客户」：服务端说能才摆；走列表同一个确认框和删除动作，删完说一句；切换视图时编辑、删除都收起", async () => {
  const { page, errors } = await 开(1280);
  const 叫 = DEFAULT_BUSINESS.customer;
  try {
    expect((await 菜单项们(await 开菜单(page, "更多操作"))).some((x) => x.includes(`删除${叫}`)), "没说能删的不摆").toBe(false);
    await page.keyboard.press("Escape");
    expect(await page.locator(".rec-rail").getByRole("button", { name: /^编辑联系人/ }).count()).toBeGreaterThan(0);
    await 画(page, { 能删客户: true, 视图: true });
    await expect.poll(() => page.locator(".rec-head-acts").getByRole("button", { name: /更多操作/ }).count(), { message: "切换视图时整颗不摆" }).toBe(0);
    expect(await page.locator(".rec-rail").getByRole("button", { name: /^编辑联系人/ }).count()).toBe(0);
    expect(await page.getByRole("button", { name: "编辑项目" }).count()).toBe(0);
    await 画(page, { 能删客户: true });
    const 菜单 = await 开菜单(page, "更多操作");
    const 项们 = await 菜单项们(菜单);
    const 位 = 项们.findIndex((x) => x.includes(`删除${叫}`));
    expect(位).toBeGreaterThan(项们.indexOf("#客户"));
    expect(项们[位]).toMatch(/^!/);
    expect(项们[位 + 1] ?? "—", "客户组最后一项").toBe("—");
    await page.evaluate(() => Object.assign(window, { __清点: { 跟进: 1, 计划和待办: 0, 签约: 0, 签约金额: [], 联系人: 1, 线索: 0, 进回收站: true, 保留天数: 12, 项目: 0 }, __删回: { ok: true, deleted: 1 } }));
    await 菜单.getByRole("menuitem", { name: `删除${叫}` }).click();
    const 框 = page.getByRole("dialog");
    await expect.poll(() => 框.innerText()).toMatch(new RegExp(`删除${叫}「客户A」[\\s\\S]*12 天内系统管理员可以在 设置 → 回收站 恢复`));
    await 框.getByRole("button", { name: /^删\s?除$/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __删客户?: unknown }).__删客户)).toEqual([["a"]]);
    expect(await page.evaluate(() => (window as unknown as { __换?: string }).__换), "回客户列表，后退不回到已删的页").toBe("/customers");
    await expect.poll(() => page.locator("body").innerText()).toContain(`已删除${叫}「客户A」，12 天内可恢复`);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("在途删除申请：客户页头、项目页签各写一行，390 不横滚；没有申请就没有这行", async () => {
  for (const width of [1280, 390]) {
    const { page, errors } = await 开(width, { 在途: true, 在途项目: true });
    try {
      const 行 = page.getByRole("link", { name: "已申请删除，等系统管理员处理" });
      expect(await page.locator(".rec-head").getByRole("link", { name: "已申请删除，等系统管理员处理" }).count(), `宽 ${width}`).toBe(1);
      expect(await page.locator(".rec-zone").getByRole("link", { name: "已申请删除，等系统管理员处理" }).count(), `宽 ${width}`).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `宽 ${width}`).toBe(true);
      await 画(page, {});
      expect(await 行.count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("[T-0727] 客户页项目区「新建沟通」清掉联系人记成项目进程：不记沟通；接力里不算跟完，人不换、这一趟原样", async () => {
  const { page, errors } = await 开(1280, { 进来: "?next=1" });
  try {
    // 从「我待跟的」进来的一趟：记成进程以后次序和「记了」一个不动
    const 趟 = JSON.stringify({ 从: "/customers?scope=due", 队: ["a", "b"], 记了: [] });
    await page.evaluate((v) => { for (const k of ["crm:list-return-next:v1"]) sessionStorage.setItem(k, v); }, 趟);
    await page.getByTestId("follow-card-new").click();
    const 框 = page.locator(".follow-modal");
    await 框.locator('[data-fk="对接联系人"] .ant-select').hover();
    await 框.locator('[data-fk="对接联系人"] .ant-select-clear').click();
    await 框.locator("textarea").first().fill("内部过了一遍方案");
    await 框.getByRole("button", { name: "记为项目进程" }).click();
    await page.locator(".tl-done").waitFor();
    const w = await page.evaluate(() => { const x = window as unknown as Record<string, unknown[][] | undefined>; return { 进程: x.__进程调用?.map((a) => a[0]), 沟通: x.__记沟通, 地址: location.pathname, 趟: Object.values({ ...sessionStorage }) }; });
    expect(w.进程).toEqual(["p1"]);
    expect(w.沟通).toBeUndefined();
    expect(w.地址).toBe("/customers/a");
    expect(w.趟).toContain(趟);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 「这位客户全部」里翻页加载出一条挂在项目一上的旧沟通（不在首屏里），回到「本项目」 */
async function 开到加载过(page: Page) {
  await 画(page, { 还有: true, 项目改: { 可删沟通: true, 可改沟通: true } });
  const 沟通时 = (天: number) => new Date(基准时钟 + 天 * 86_400_000).toISOString();
  const 行 = { id: "f-p1", type: "PHONE", method: null, title: "", content: "加载出来的旧沟通", status: "已完成", duration: null, occurredAt: 沟通时(-104), updatedAt: 沟通时(-104), dueAt: null, participants: null, ownerId: "qa", ownerName: "QA" };
  await page.evaluate((r) => Object.assign(window, { __更早: [r], __那条: { ...r, content: "改过以后的沟通", updatedAt: r.改于 } }), { ...行, 改于: 沟通时(-103) });
  const 卡 = page.locator(".cd-comm");
  const 切 = (名: string) => 卡.getByRole("button", { name: 名, exact: true }).click();
  await 切("这位客户全部");
  await 卡.getByRole("button", { name: /加载更早的跟进|加载更多/ }).click();
  await 卡.getByText("加载出来的旧沟通").waitFor();
  await 切("本项目");
  const 菜单 = async (字: string) => {
    await 卡.locator("#follow-f-p1").getByRole("button", { name: /更多|操作/ }).click();
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText(字).click();
  };
  return { 卡, 切, 菜单 };
}

it("[T-1154] 项目页删沟通后，「这位客户全部」里加载出来的那条跟着没", async () => {
  const { page, errors } = await 开(1366);
  try {
    const { 卡, 切, 菜单 } = await 开到加载过(page);
    await 菜单("删除");
    await 卡.getByRole("button", { name: "确认删除" }).click();
    await 卡.getByRole("button", { name: "确认删除" }).waitFor({ state: "hidden" });
    await 切("这位客户全部");
    await expect.poll(() => 卡.getByText("加载出来的旧沟通").count(), { timeout: 3000 }).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[T-1154] 项目页改沟通后，「这位客户全部」里加载出来的那条跟着变", async () => {
  const { page, errors } = await 开(1366);
  try {
    const { 卡, 切, 菜单 } = await 开到加载过(page);
    await 菜单("修改");
    await page.locator(".ant-modal").getByRole("button", { name: /保\s*存/ }).click();
    await page.locator(".ant-modal").waitFor({ state: "hidden" });
    await 切("这位客户全部");
    await 卡.getByText("改过以后的沟通").waitFor({ timeout: 3000 });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// T-1107 返修：390 宽「客户资料」默认收着，跳到里面某一格要先展开，那一格看得见、拿到焦点；缺的项在收起那行上看得出
const 缺分配方式 = { 必填: { 配了: ["分配方式"], 还差: ["分配方式"] } };
const 落到分配方式 = async (page: Page) => {
  const 格 = page.locator(".rec-rail [data-field='assignWay']");
  await expect.poll(() => 格.evaluate((e) => {
    const r = e.getBoundingClientRect(); const 上 = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { 看得见: r.height > 0 && e.contains(上), 焦点: e.contains(document.activeElement) };
  })).toEqual({ 看得见: true, 焦点: true });
  expect(await page.getByTestId("cust-profile-row").getAttribute("aria-expanded")).toBe("true");
};

it("T-1107：390 带 #field-assignWay 进来，客户资料展开、落到分配方式那一格", async () => {
  const { page, errors } = await 开(390, { hash: "#field-assignWay" });
  try {
    await 落到分配方式(page);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1107：390 页内点「分配方式」缺项胶囊，客户资料展开、落到那一格；收起那行写还差 1 项", async () => {
  const { page, errors } = await 开(390, { 项目改: { ...缺分配方式, 能改节点: false } });
  try {
    const 行 = page.getByTestId("cust-profile-row");
    await expect.poll(() => 行.innerText()).toContain("还差 1 项");
    expect(await 行.getAttribute("aria-expanded")).toBe("false");
    await 展开缺项(page);
    await page.locator(".proj-miss-chip", { hasText: "分配方式" }).click();
    await 落到分配方式(page);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1107：390 完成节点小框里点「去客户页」（人已经在客户页），同样展开、落到那一格", async () => {
  const { page, errors } = await 开(390, { 项目改: 缺分配方式 });
  try {
    await 展开缺项(page);
    await page.locator(".proj-miss-chip", { hasText: "分配方式" }).click();
    await page.locator(".pd-fill-pop a[href$='#field-assignWay']").click();
    await 落到分配方式(page);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1542：完成节点小框里去客户资料补，补上后小框自己再打开；补之前不弹；国家那项也带着格子去", async () => {
  const 缺两 = { 配了: ["分配方式", "国家"], 还差: ["分配方式", "国家"] };
  const { page, errors } = await 开(390, { 项目改: { 必填: 缺两 } });
  try {
    const 框 = page.locator(".pd-fill-pop:visible");
    await 展开缺项(page);
    await page.locator(".proj-miss-chip", { hasText: "分配方式" }).click();
    await 框.locator('[data-required="国家"] a[href$="#field-addrCountry"]').waitFor();
    await 框.locator("a[href$='#field-assignWay']").click();
    await 落到分配方式(page);
    await 框.waitFor({ state: "hidden" });
    await 画(page, { 项目改: { 必填: 缺两 } });
    await page.waitForTimeout(700);
    expect(await 框.count()).toBe(0);
    await 画(page, { 项目改: { 必填: { ...缺两, 还差: ["国家"] } } });
    await 框.waitFor();
    expect(await 框.locator('[data-required="分配方式"]').count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1542：缺联系方式，点「去客户页」落到同一页的联系人那块，不说「这一页上没有」；补上后小框自己再打开", async () => {
  const 缺两 = { 配了: ["联系方式", "国家"], 还差: ["联系方式", "国家"] };
  const { page, errors } = await 开(390, { 项目改: { 必填: 缺两 } });
  try {
    const 框 = page.locator(".pd-fill-pop:visible");
    await 展开缺项(page);
    await page.locator(".proj-miss-chip", { hasText: "联系方式" }).click();
    await 框.locator("a[href$='#field-numbers']").click();
    await 框.waitFor({ state: "hidden" });
    await expect.poll(() => page.evaluate(() => { const r = document.getElementById("cust-contacts")!.getBoundingClientRect(); return r.height > 0 && r.top < innerHeight && r.bottom > 0; })).toBe(true);
    expect(await page.locator("body").innerText()).not.toContain("这一页上没有要补的那一格");
    await 画(page, { 项目改: { 必填: { ...缺两, 还差: ["国家"] } } });
    await 框.waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1430：390 点「还差 1 项」，没填的一起展开、缺的那格看得到；点卡名也一样（整行的点按层盖着小签，分不出点哪）", async () => {
  for (const 点缺 of [true, false]) {
    const { page, errors } = await 开(390, { 项目改: 缺分配方式 });
    try {
      const 行 = page.getByTestId("cust-profile-row");
      await expect.poll(() => 行.innerText()).toContain("还差 1 项");
      // 按坐标点，和手指一样：小签上面盖着整行的点按层，直接点元素会绕开它
      const 框 = (await (点缺 ? page.locator(".cd-profile-miss") : page.locator(".cd-profile-row > span").first()).boundingBox())!;
      await page.mouse.click(框.x + 框.width / 2, 框.y + 框.height / 2);
      expect(await 行.getAttribute("aria-expanded")).toBe("true");
      expect(await page.locator('.rec-rail [data-field="assignWay"]').isVisible()).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("T-1107：客户资料里不缺东西，那一行不写还差", async () => {
  const { page } = await 开(390);
  try {
    expect(await page.getByTestId("cust-profile-row").innerText()).not.toContain("还差");
  } finally { await page.close(); }
});

it("详情页各列：白模块左右露出的底一样宽、列缝 10；出条时条不裁、离模块和白壳边各 ≥4", async () => {
  const 原 = browser; browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    for (const w of [1440, 1280, 900]) for (const h of [560, 2400]) {
      const { page } = await 开(w, {}, h);
      await page.waitForTimeout(400);
      const r = await 量列(page, [".rec > .rec-rail-blocks", ".cd-mid", ".cd-side"]);
      if (process.env.SCROLL_DUMP) { (await import("node:fs")).appendFileSync(`${process.env.SCROLL_DUMP}/col.txt`, `cust ${w}x${h} ${JSON.stringify(r)}\n`); await page.screenshot({ path: `${process.env.SCROLL_DUMP}/cust-${w}-${h}.png` }); }
      
      const [首, 末] = [r.列[0]!, r.列.filter(Boolean).at(-1)!];
      expect([r.横滚 <= 0, Math.round(首.左 - 末.右)], `${w}x${h}`).toEqual([true, 0]);
      expect(r.条.length, `${w}x${h}`).toBeGreaterThan(0);
      // 槽 14、条 6 居中：离左边模块 4；离正文白壳右沿 = 槽右离壳 + 4
      for (const s of r.条) expect([s.裁掉, s.槽, s.槽左 >= 末.x + 末.宽, s.槽右离壳 + 4 >= 4], `${w}x${h} ${s.框}`).toEqual([0, 14, true, true]);
      if (w >= 1280) expect(Math.round(r.列[2]!.x - r.列[1]!.x - r.列[1]!.宽), `${w}x${h} 列缝`).toBe(10);
      await page.close();
    }
  } finally { await browser.close(); browser = 原; }
}, 120_000);

it("左栏、中栏滚开一点：顶边渐隐，不齐齐切掉第一张卡；滚回顶上复原（T-1624）", async () => {
  const { page, errors } = await 开(1440, {}, 700);
  try {
    for (const 栏 of [".rec > .rec-rail", ".cd-mid"]) {
      const 罩 = () => page.locator(栏).first().evaluate((e) => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage);
      await page.locator(栏).first().evaluate((e) => { const d = document.createElement("div"); d.style.height = "1600px"; d.style.flex = "none"; e.append(d); });
      expect(await 罩(), `${栏} 在顶上不罩`).toBe("none");
      await page.locator(栏).first().evaluate((e) => { e.scrollTop = 18; });
      await expect.poll(罩, { message: `${栏} 滚开就罩` }).toContain("linear-gradient");
      await page.locator(栏).first().evaluate((e) => { e.scrollTop = 0; });
      await expect.poll(罩, { message: `${栏} 回到顶上` }).toBe("none");
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
