import { 跨线预看 } from "../cross-line-preview";
import { 读项目话和联系人负责人, 页面待办计划 } from "./todo-page-data";
import { 客户移交两样 } from "@/lib/enterprise/handover-waiting"; import { 能报分错线, 客户的分错线 } from "@/lib/enterprise/line-fix";
import "./detail-1210.css"; import "../merge-soft.css"; import "../../projects/[id]/contract-card.css"; import "../../projects/[id]/timeline.css"; import "../../projects/[id]/proof-card.css"; import "../../projects/[id]/fee-card.css"; import "../../projects/[id]/finance/finance.css"; import "../../projects/[id]/finance/shipment.css"; import "../../projects/[id]/finance/PlatformCard.css"; import "../../projects/[id]/finance/RefundCard.css"; import "../../projects/[id]/finance/StageCard.css"; import "../../projects/[id]/finance/contract-ocr.css"; import "../../projects/[id]/finance/ShipSteps.css"; // 项目页会跳到这里显示同一套卡（T-0832）
import { 原因填写开着, 页面原因门槛 } from "@/lib/enterprise/reason-text-db";
import { scheduleValue, scheduleOrder, earliestScheduled } from "@/lib/schedule-date";
import { 后售项目们 } from "@/lib/project/after-sale"; import { 负责人显示名 } from "@/lib/pool";
import { notFound, redirect } from "next/navigation";
import { 并入去向, 并入后去处, 并入提示 } from "@/lib/enterprise/customer-merge";
import { 本客户疑似重复 } from "@/lib/enterprise/dupe-groups";
import { 收藏了吗 } from "@/lib/favorites";
import { prisma, defaultClient } from "@/lib/prisma";
import { 历史负责人of, 我放出去的公海客户 } from "@/lib/owner-log-db"; import { 读公海评级, 读领取评级 } from "@/lib/enterprise/pool-rating-read";
import { 有规矩 } from "@/lib/house-rules";
import { 列无效凭证 } from "@/lib/enterprise/invalid-attach-gate"; import { 看得到的凭证们 } from "@/lib/enterprise/invalid-proof-view"; import { 附件名公海码 } from "@/lib/enterprise/pool-attach-name";
import { 读删除头 } from "../../delete-requests/setting"; import { 页面能改沟通, 页面能删沟通, 改客户挡of, 改客户挡, 页面客户事项挡, 改不了事项的客户 } from "@/lib/enterprise/follow-perm";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 拦原负责人 } from "@/lib/enterprise/pool-rules";
import { requireUser } from "@/lib/auth"; import CustomerDetail from "./CustomerDetail";
import { 改项目下一步时间 } from "../../projects/actions";
import RestrictedCustomerDetail from "./RestrictedCustomerDetail";
import { 读受限客户详情 } from "./restricted";
import { 读项目区, 客户页项目列表, 清看不到项目的金额 } from "./project-zone";
import { 能看钱的页签ids } from "./tab-money";
import { 客户页可看项目 } from "./history-data"; import { 历史入口摘要 } from "./history-pool-line";
import { 是市场创建全看客户 } from "@/lib/enterprise/market-view-db";
import HistoryChanges from "./HistoryChanges";
import DupeTrailCard from "./DupeTrailCard";
import ReasonClass from "@/components/ReasonClass"; import { 读公海类别 } from "@/lib/enterprise/reason-class-edit"; import { 类别条锚 } from "@/lib/enterprise/reason-class";
import { 查重留痕卡开着, 能看留痕卡, 读留痕卡 } from "@/lib/enterprise/dupe-trail";
import { AI卡钮of } from "../../projects/[id]/ai-card-slot";
import { 冷三选一卡口 } from "../../projects/cold-choice-slot";
import { 划转口 } from "../../projects/legacy-transfer-slot";
import MergedIntoLine from "../../projects/[id]/MergedIntoLine";
import { 客户页项目地址 } from "@/lib/project/customer-detail-href";
import MergeHost from "./MergeHost"; import { 客户编号文字 } from "@/lib/customer-no";
import { 项目详情字典们 } from "../../projects/[id]/load";
import SameNumberBanner from "../../projects/[id]/SameNumberBanner";
import { followHistoryInclude, followHistoryOrder, serializeFollowHistory } from "./follow-history-query";
import { 负责人候选 } from "@/lib/owners";
import { 暂停置灰话们, 暂停可指定的人, 只留候选的暂停话, 手工退回放行们 } from "@/lib/enterprise/leave-manual-assign";
import { 可选渠道 } from "@/lib/options"; import { llmEnabled } from "@/lib/llm";
import { 读最近背调 } from "@/lib/research/latest";
import { 号码脱敏器, 公海脱敏, 公海脱敏文字, 公海文字打码, 公海名打码, 联系方式脱敏, 在公海的客户们, 藏全部号, 微信脱敏器 } from "@/lib/enterprise/phone-mask"; import { 仅市管建项目看得到的 } from "@/lib/enterprise/market-built-scope";
import { 带币种, 签约金额, 签约币种, 签约合计 } from "@/lib/money-db"; import { 客户材料金额遮 } from "@/lib/agent/customer-money-mask";
import { 客户来源线索 } from "@/lib/customer-lead-origin";
import { 取档案 } from "@/lib/customer-extra-db"; import { 分段查 } from "@/lib/sql-chunk";
import { 在推项目条件 } from "@/lib/project/active";
import { 只读客户, 看全部, 只读话, 组员的客户, 仅创建人看得到的, 教练可建项目 } from "@/lib/team-scope";
import { 只读原因of, 只读横幅, 只读能转话 } from "@/lib/enterprise/readonly-reason";
import { 本线能转的 } from "@/lib/enterprise/line-transfer";
import { 创建人只读话, 创建人或同事只读话, 虚线只读话 } from "@/lib/enterprise/visibility";
import { getBusiness } from "@/lib/business";
import { 权限组织 } from "@/lib/enterprise/org";
import { 待分配不能转让, 占着待分配的项目在内 } from "@/lib/enterprise/await-assign";
import { 公海事项锁话 } from "@/lib/enterprise/colleague-item";
import { 同事项目标签们 } from "@/lib/enterprise/plan-project-label";
import { 标计划归属, 滤同事项目计划, 数同事在推项目的计划, 待办可操作 } from "@/lib/enterprise/plan-owner-view";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 能发起客户背调 } from "@/lib/research/ent-store";
import { 客户背调开着 } from "@/lib/research/ent-switch";
import { 字段权限of, 客户列字段 } from "@/lib/enterprise/field-perm";
import { 能管公海, 能转出自己的, 能放回客户公海, 只读角色, 能给客户建项目, 转自己客户要申请, 能恢复, 能领公海, 能删除, 是系统管理员, 只看的人, 只看某人要改话 } from "@/lib/enterprise/permissions"; import { 转让置灰话 } from "@/lib/enterprise/transfer-why-off";
import { 公海别线的 } from "@/lib/enterprise/pool-line-guard"; import { 别线计划们 } from "@/lib/enterprise/pool-line-ai"; import { 别线内容不显示 } from "@/lib/enterprise/pool-line-view";
import { 恢复有效客户 } from "../../pool/actions";
import { 客户在市场手里 } from "@/lib/enterprise/market-transfer";
import { 暂不分配项目of, 市场分配限指定 } from "@/lib/enterprise/cust-auto-assign";
import { 客户默认分配方向 } from "@/lib/enterprise/assign-direction-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 详情页撤回入口 } from "@/lib/enterprise/line-withdraw";
import { 最近一条kind } from "@/lib/owner-log";
import { 有待驳回申请 } from "@/lib/enterprise/restore-request";
import { 系统管理员们 } from "@/lib/enterprise/tri-state-people";
import { 驳回恢复申请 } from "@/app/(app)/notice-actions";
import { 可指定的人 } from "@/lib/enterprise/assign-eta";
import { 客户自动分配 } from "../../leads/assign-actions";
import { 联系人分类附件数 } from "@/lib/attachments"; import { 标名片打不开 } from "@/lib/enterprise/card-photo-mask";
import { 关联客户们, 页面号码种类表, 联系人号码们, 客户的联系人们, 联系人另挂 } from "@/lib/enterprise/customer-v2-db";
import { 页面分配方式五值, 页面可选项, 页面字典, 页面客户释义, 预读页面字典 } from "@/lib/enterprise/dict";
import { 客户状态色表 } from "@/lib/enterprise/cust-status-color";
import { 企业版字典, 本套位置 } from "@/lib/project/nodes";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 字典of } from "@/lib/project/stage-dict";
import { 客户参与的项目 } from "@/lib/project/relate";
import { 客户页沟通两样 } from "@/lib/enterprise/customer-follow-feed";
import { 客户显名, 抬头节点们, 只留看得见的项目名 } from "@/lib/enterprise/customer-title";
import { 页面看得到的客户 } from "@/lib/project/visible-customers";
import { 显示用客户状态 } from "@/lib/enterprise/cust-status-auto-db";
import { 读客户三态, 读冷项目, 客户页要标冷 } from "@/lib/enterprise/tri-state-detail";
import { 三态开着 } from "@/lib/enterprise/tri-state-db";
import { 补项目去 } from "@/lib/project/customer-detail-direct";
import CustomerStep from "./CustomerStep";
import { 详情能删客户 } from "@/lib/enterprise/customer-delete-entry";
import { 视图只读话 } from "@/lib/enterprise/view-as-words";
import { AI写不了 } from "@/lib/agent/run";
import { 别线客户页 } from "./pool-line-gate"; import { 领取会按线拦 } from "@/lib/enterprise/pool-follow-reason"; import { 客户分出后只能销售 } from "@/lib/enterprise/owner-sales-only";
import OutOfCoachScope from "../../projects/[id]/OutOfCoachScope";
import { 客户在教练范围外 } from "@/lib/enterprise/coach-scope-notice"; import { 名字打码页, 名字打码器, 备注打码 } from "@/lib/enterprise/name-mask";
import { 转让框料 } from "./transfer-box-data"; import { 页面计步, 页面看钟, 记页面慢步 } from "@/lib/customer-page-timing";

export const dynamic = "force-dynamic";

export default 名字打码页(async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ focus?: string; project?: string; merged?: string; giveup?: string; crec?: string; frec?: string }>;
}) {
  // 企业版只用项目（P14）：时间线走下面的「沟通记录」，老时间线那 51 条不取。和登录态一起读（互不依赖）
  const 开头起 = 页面看钟(); const [me, { id }, sp, 只项目] = await Promise.all([requireUser(), params, searchParams, 企业版只用项目()]); 记页面慢步("登录和开头", me.id, id, 开头起); const 计 = 页面计步(me.id, id);
  /*
    从到点提醒点进来（?focus=plan:…）：记录页只摆一条计划（最早那条），叫你的那条若不是最早的，
    点进来就找不到它、也闪不了（2026-10-02 排查 3-3）。这时摆的是叫你的那一条
  */
  const 要看的计划 = /^plan:(.+)$/.exec(sp.focus ?? "")?.[1] ?? null;
  // 客户三态开着（设置缓存里判，不查库）：客户行顺手带上客户钟，状态条、冷项目不再另查
  const 三态开 = 只项目 && (await 计("三态开关", 三态开着()));

  const 客户起 = 页面看钟(); const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      salesOwner: { select: { id: true, name: true, active: true } },
      channelOwner: { select: { id: true, name: true } },
      channel: { select: { id: true, name: true } },
      referrerCustomer: { select: { id: true, name: true } },
      attributionChannel: { select: { name: true } },
      attributionCustomer: { select: { id: true, name: true } },
      pool: { select: { reason: true } },
      entClock: 三态开,
      extra: true,
      // 我点没点亮这位的星：跟客户这一句带回（收藏了吗 不另查）
      _count: { select: { stars: { where: { userId: me.id, openMark: 1 } } } },
      // 该学员自己推荐来的人，用于展示推荐链下游
      referrals: { select: { id: true, name: true, followStatus: true }, orderBy: { createdAt: "desc" } },
      contracts: {
        orderBy: { signedAt: "desc" },
        include: 带币种.签约,
      },
      // 企业版联系人的号码几行（定稿 P5 第 24 条）；别的版本这张子表里没有挂联系人的行，带上也是空
      contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }], include: { contactMethods: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, kind: true, value: true } } } },
      tasks: { orderBy: [{ done: "asc" }, { dueAt: "asc" }] },
      plans: { where: { done: false, ...(要看的计划 ? { id: 要看的计划 } : {}) }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }] },
      followUps: { orderBy: followHistoryOrder, take: 只项目 ? 0 : 51, include: followHistoryInclude },
    },
  });

  记页面慢步("客户行", me.id, id, 客户起); if (!customer) {
    // 合并客户（customer-merge.ts，E-277）：旧通知、提醒、待办、书签里的 /customers/B 跳到留下的 A，带上 ?merged=B 给 A 页提示「已并入」；
    // 别的参数（focus=plan:…、project=…）照带，计划、项目都已挪到 A
    const 去 = 有规矩("客户") ? await 并入去向(prisma, id) : null;
    if (去) redirect(并入后去处(去.intoId, id, sp));
    // 只负责项目的人（用户 11-12 定）：客户看不到、名下有自己负责的项目 = 受限详情（只读卡 + 只有自己的项目）；别的照旧 404
    const 受限 = 只项目 ? await 计("受限详情", 读受限客户详情(me, id, sp.project ?? null)) : null;
    // 收窄中的教练点进范围外的客户（记录在、不收窄时本来看得到）：提示「不在你负责的范围」，不带名字；别的仍 404
    if (!受限) return (await 客户在教练范围外(me, id)) ? <OutOfCoachScope /> : notFound();
    // 被并走的项目负责人一般不是客户负责人，会落在这条受限分支：同样给「已并入 → 留下的项目 · 合并异议」那一行。
    // 数据同正常分支（读项目区 已带 已并入 / 跨并待确认，只含我自己负责的项目），不多放客户信息
    if (受限.项目区.当前) {
      const 并 = 受限.项目区.当前.p.已并入 ?? null;
      const [冷选, 划转, AI钮] = await Promise.all([计("冷三选一卡", 冷三选一卡口(me, 受限.项目区.当前.p.id, 受限.项目区.当前.p.原因选项, undefined, 受限.项目区.当前.p.phase)), 计("划转口", 划转口(me, 受限.项目区.当前.p.id, true)), 计("AI卡钮", AI卡钮of(受限.项目区.当前.AI卡入口, 受限.项目区.当前.p))]); const 冷卡 = <>{冷选}{划转}</>;
      受限.项目区.已并入口 = <><MergedIntoLine 待确认={受限.项目区.当前.p.跨并待确认 ?? null} 单={并} 项目名={受限.项目区.当前.p.name} 去={并 ? 客户页项目地址(id, 并.到id) : null} 嵌入 />{冷卡}</>;
      受限.项目区.AI卡钮 = AI钮;
    }
    return <RestrictedCustomerDetail key={id} 数据={受限} />;
  }
  // 页面手里已有的客户行（负责人、公海标记）：下面 页面能改沟通 / 页面能删沟通 带上它们，不再各按 id 查一遍客户
  const 已取客户行 = { salesOwnerId: customer.salesOwnerId, 在公海: !!customer.pool };
  // 公海按业务线开着：别线公海客户整页只读，只给客户名和我写的沟通；?project= 该停项目页的转过去（P-公海-21，T-0759）。放在其余取数之前
  const 别线页 = 有规矩("客户") ? await 计("别线客户页", 别线客户页(me, id, !!customer.pool, 公海名打码(客户显名(customer), true), 只项目 ? sp : {})) : null;
  if (别线页) return 别线页;
  // 叫你的那条已经做完 / 删了：照旧摆最早那条没做完的
  if (要看的计划 && customer.plans.length === 0) {
    customer.plans = await prisma.followPlan.findMany({ where: { customerId: id, done: false }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }] });
  }

  customer.plans = earliestScheduled(customer.plans, p => scheduleOrder(p.plannedAt, p.plannedOn), 1);

  const 企 = 有规矩("客户"); if (企 && customer.contracts.length && (await 客户材料金额遮(me, customer.id, []))) customer.contracts = []; // 看不到金额的人不下发已签约（E-1266）
  // 已挂上无效记录的凭证（E-637）：不依赖别的，起成 promise 进下面的大 Promise.all，不多串一轮
  const 凭证们P = 企 ? 列无效凭证({ customerId: customer.id }).then((cs) => 看得到的凭证们(me, cs)).then((cs) => 附件名公海码(cs, !!customer.pool).map((c) => ({ attachmentId: c.attachmentId, name: c.name }))) : Promise.resolve([]);
  // 字段权限里改不了的格（11-03 D5-1）：档案那几格不给点，免得打开编辑框存了才被拒（规则没开 = 全能改，不读库）
  const 只能看的格P = 企 ? 字段权限of(me.id).then((级) => Object.entries(客户列字段).flatMap(([列, 名]) => (级(名) === "改" ? [] : [列]))) : Promise.resolve([]);
  /*
    下面这些互不依赖（或只依赖上面那条客户），一次并起来取（10-29 提速）：原来 JSX 属性里一个个 await，
    客户页一屏是二十来次串着的往返。有先后的用 .then 接在各自的前一步后面，不另起一道墙
  */
  // 企业版联系人挂多位客户（P13 第 1 条）：挂到这位的别人家联系人排在自家的后面；自家的另外挂在哪也带上
  const 挂来的P = 企 ? 客户的联系人们(customer.id) : Promise.resolve([]);
  const 全部联系人idP = 挂来的P.then((挂来的) => [...customer.contacts.map((c) => c.id), ...挂来的.map((x) => x.contact.id)]);
  // 这一屏要读的字典先说一声，合成两句（客户层 7 类 + 项目区那几类，lib/enterprise/dict.ts 预读页面字典）
  // 记沟通表单的沟通方式、发起主体也一起（11-22 页面切换提速 C3：原来表单打开时各调一次 server action，和背调那次串着排队）
  if (企) 预读页面字典(["custStatus", "custType", "custAttr", "assign", "contactTitle", "contactKind", "transfer", "followMethod", "followInitiator", ...(只项目 ? 项目详情字典们 : [])]);
  const 规则P = 只项目 ? 生效组织规则() : null;
  // 企业版只用项目：商机一节换成这位名下的项目（10-26）；库里存着旧节点名 / 旧结局的按企业版的新名显示（10-31 改名）
  // 先摆成 promise：项目区（读项目区）挂在它后面和下面的大 Promise.all 并行（第 2 批审查 #4）
  // 公海里我是历史负责人的项目不列（C-01）：和「历史变更」弹窗的项目块同一个函数（project-zone.ts 客户页项目列表）
  const 项目行P = 只项目 ? 客户页项目列表(me, customer.id) : null;
  const 项目们P = 项目行P
    ? 项目行P.then((ps) => ps.map(({ updatedAt: _u, ownerId: _o, awaitAssignAt: _a, deletedAt: _d, ...p }) => 本套位置(p, 企业版字典)))
    : null;
  // 我是否占着待分配：用上面已读出的项目在内存判，不再查库（和服务端拦截 待分配占位的客户 同口径）
  const 占位P = 项目行P ? 项目行P.then((ps) => 占着待分配的项目在内(me.id, ps)) : Promise.resolve(false);
  // 客户详情合并（11-12 第 2 批）：企业版项目模式下右边是项目区，?project=<id> 选页签；按项目详情页同一个取数读当前项目
  // 节点记录要取：右栏不摆「项目进程变更」卡（11-24 挪进「历史变更」弹窗），时间线的系统动态照样靠它（T-0727）
  // 页面渲染：客户可见走请求内缓存（翻页的服务端动作照旧现读）；沟通汇总和「跟进」菜单共用一遍看得到的项目。售后回访（11-25）：客户负责人、在不在公海手上就有，不再查
  const 沟通两样P = 只项目 ? 客户页沟通两样(me, customer.id, 页面看得到的客户, { 客户负责人: customer.salesOwnerId, 客户在公海: !!customer.pool }) : null; 沟通两样P?.catch(() => undefined);
  const 项目区P = 项目们P ? 项目们P.then((ps) => 读项目区(me, customer.id, ps, sp.project ?? null, { 问新建沟通: true, 没收回问过: 沟通两样P?.then((x) => x[3], () => undefined), 客户负责人: 企 && !customer.pool && customer.salesOwnerId === me.id })) : Promise.resolve(null);
  const aiP = llmEnabled();
  const 分类附件P = 企 ? 全部联系人idP.then((ids) => 联系人分类附件数(defaultClient, ids).then((各) => 标名片打不开(me.id, 各))) : null; // 联系人附件只数一遍：每人总数 = 名片 + 相册（别的标签都归在相册）
  // 待办计划那 20 条：下面「只项目几样」和「归属人们」共用同一次查询（归属人取这 20 条的 ownerId，不另查一遍）
  const 待办计划P = 只项目 ? prisma.followPlan.findMany({ where: { customerId: customer.id, done: false }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], take: 20 }) : null;
  const [
    号藏原, users, channels, 挂来的, 另挂, 只项目几样,
    sourceLead, aiEnabled, 已收藏, 换负责人记录, 旺旺们, 项目们, 占位, 参与项目们, 只读, 客户状态选项,
    联系人分类附件, 关联们, 号码种类, 分配方式选项, 客户类型选项, 规则, 联系人附件数,
    可改沟通, 可删沟通, 客户状态字典, 职务选项, 客户属性选项, 字典释义, 项目区,
    三态, 抬头节点, 沟通方式们, 发起主体们, 上次背调, 历史摘要, 疑似重复,
    归属人们, 组织, 凭证们, 市管仅,
  ] = await Promise.all([
    // 演示区是公开的，同一份数据所有访客共用：号码一律打码。自己部署的实例不受影响——销售要照着这个号打电话。
    计("号码脱敏器", 号码脱敏器()),
    // 推荐人候选不再跟页面一起下来，客户表单打开时才取（CustomerForm 的 useReferrerCandidates，2026-10-20）
    计("负责人候选", 负责人候选()),
    计("可选渠道", 可选渠道()),
    计("挂来联系人", 挂来的P),
    计("联系人另挂", 企 ? 联系人另挂(customer.contacts.map((c) => c.id)) : Promise.resolve({} as Awaited<ReturnType<typeof 联系人另挂>>)),
    /*
      企业版只用项目（P14）：时间线换成「沟通记录」——这位客户在我看得到的各项目里的跟进 + 不属于任何项目的老跟进，只读；
      「跟进」按钮列这些项目、点了跳过去（lib/enterprise/customer-follow-feed.ts，服务端按项目可见范围滤）
    */
    计("沟通和待办计划", 只项目
      ? Promise.all([
          沟通两样P!,
          页面可选项("transfer"),
          待办计划P!,
        ])
      : null),
    计("来源线索", 客户来源线索(customer.id)),
    计("AI开关", aiP),
    计("收藏", 收藏了吗(me.id, id, customer._count.stars > 0)),
    // 历史负责人只企业版摆；记录不管开没开都记着（换负责人那一刻写，开了以后之前的也看得到）
    计("历史负责人", 企 ? 历史负责人of(customer.id, (原行) => 读领取评级(me, customer, 原行)) : []),
    // 企业版：只记在联系方式子表里的旺旺 ID（建档时第一步选了旺旺，客户表和档案里都没有这一格），基本资料里摆出来
    计("旺旺", 企
      ? prisma.contactMethod.findMany({ where: { customerId: customer.id, contactId: null, kind: "wangwang" }, orderBy: { createdAt: "asc" }, select: { value: true } }).then((ms) => ms.map((m) => m.value))
      : []),
    // 企业版只用项目：商机一节换成这位名下的项目（10-26）；库里存着旧节点名 / 旧结局的按企业版的新名显示（10-31 改名）
    计("项目列表", 项目们P),
    计("待分配占位", 占位P),
    // 企业版项目关联（P17）：这位关联在哪些项目上、什么身份；只列看得到的项目（限定层），概览名称按后台改过的出口叫法叫
    // 不是主客户的那几行点了去别家客户页：直接给项目页会跳去的地址（跳转优化 PR-A）；没有这种行不多查
    计("参与项目", 规则P ? 规则P.then((r) => 客户参与的项目(customer.id, 字典of(true, r.阶段.出口叫法))).then((rs) => (rs?.some((x) => !x.主) ? 补项目去(me, rs, (x) => (x.主 ? null : x.projectId)) : rs)) : null),
    // 团队开了互看、这位是同事的：只能看和加跟进（lib/team-scope.ts）
    计("只读判定", 只读客户(defaultClient, customer)),
    // 企业版客户状态（字典 custStatus，10-28 去遗留 A1）：标签行一枚章点了能改
    计("客户状态选项", 企 ? 页面可选项("custStatus") : []),
    计("联系人分类附件", 分类附件P), // 企业版联系人附件（10-28）：每位联系人挂了几张；附件表不分权限，能看到这位客户就能看到他联系人的附件
    // 企业版客户改版（定稿 P5）：关联客户卡片、联系人号码类型、分配方式
    计("关联客户", 企 ? 关联客户们(customer.id) : null),
    计("号码种类", 企 ? 页面号码种类表().then((t) => t.map((x) => ({ 名: x.名, kind: x.kind, active: x.active }))) : undefined),
    计("分配方式", 企 ? 页面分配方式五值() : undefined),
    计("客户类型", 企 ? 页面可选项("custType") : undefined),
    计("组织规则", 规则P),
    计("联系人附件数", 分类附件P?.then((各) => Object.fromEntries(Object.entries(各).map(([人, x]) => [人, x.名片 + x.相册]))) ?? null),
    // 下面这几样原来在 JSX 里一个个 await，各等一轮库（11-01 速度闸门：按组织看那组客户详情超 300ms），并进来一起取
    // 沟通（11-09 M-权限-09 原口径）：改 = 身为负责人的管理，删 = 系统管理员或身为负责人的管理（lib/enterprise/follow-perm.ts，服务端 saveFollowUp / deleteFollowUp 同样拦）
    计("能改沟通", 企 ? 页面能改沟通(me, customer.id, 已取客户行) : true),
    计("能删沟通", 企 ? 页面能删沟通(me, customer.id, 已取客户行) : true),
    计("客户状态字典", 企 ? 页面字典("custStatus") : null),
    计("职务选项", 企 ? 页面可选项("contactTitle") : undefined),
    计("客户属性", 企 ? 页面可选项("custAttr") : undefined),
    计("字典释义", 企 ? 页面客户释义() : undefined),
    计("项目区", 项目区P),
    // 客户三态（P-界面-19，C10 / C11）：关着不查库；开着、活跃的客户只多冷项目一句 SQL（客户钟跟着客户行读）。
    // 状态留痕（C13）首屏不读，11-24 挪进「历史变更」弹窗点开才取。冷项目只在客户活跃时标（M-公海-22「客户还活跃」），所以接在状态后面
    计("客户三态", 三态开
      ? Promise.all([读客户三态(me, customer), 项目区P]).then(async ([t, z]) => ({
          条: t?.条 ?? null,
          冷: 客户页要标冷(t, customer.entClock?.state) && z ? await 读冷项目(z.页签们.map((x) => x.id)) : ({} as Record<string, number>),
        }))
      : null),
    // 页头抬头（11-17 客户抬头 PR-5，出口 2）：简称、全称、类型都空才要当前节点，一句（含公海项目、不按看的人算，U9）；别的不查。
    // 项目名（F-040）只给我看得见的项目：走限定层主键查一句，看不见的回到「编号|节点」（P-看-12）
    计("抬头节点", 企 ? 抬头节点们(prisma, [customer], 后售项目们).then((m) => 只留看得见的项目名(m, (ids) => prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true } }))).then((m) => m[customer.id] ?? null) : null),
    // 11-22 页面切换提速 C3：记沟通表单的两样下拉、上一次背调跟页面一起带下去（原来进页后客户端再调 3 次 server action，
    // server action 一次只走一个，排着队等）。下拉口径同 follow-method-actions.ts（启用项，空的给 null）；背调只在 AI 开着时有人要
    计("沟通方式", 企 ? 页面可选项("followMethod").then((们) => (们.length ? 们 : null)) : undefined),
    计("发起主体", 企 ? 页面可选项("followInitiator").then((们) => (们.length ? 们 : null)) : undefined),
    计("上次背调", aiP.then((开) => (开 ? 读最近背调(me, customer.id) : undefined))),
    // 客户名下那一行的「历史变更」小方框（11-24）：只数条数、取最近时刻（一句 SQL），明细点开才取（history-actions.ts）；项目按页签那几个算（E-745 市场创建人按名下项目算）
    计("历史摘要", 企 ? 项目区P.then(async (z) => {
      // 开票类记录只数钱可见的项目（只读建档人那几个不数）：入口数 = 弹窗各节相加
      if (!(await 是市场创建全看客户(me.id, customer.id))) { const ids = z?.页签们.map((t) => t.id) ?? []; return 历史入口摘要(me, customer.id, ids, [...await 能看钱的页签ids(me, ids)]); }
      const 看 = await 客户页可看项目(me, customer.id);
      return 历史入口摘要(me, customer.id, 看.map((p) => p.id), 看.filter((p) => p.钱可见).map((p) => p.id));
    }) : null),
    // 顶上「还有 N 家同名」提示（12-15 C 审查建议 2）：原来 await 在 JSX 属性里排在大 Promise.all 后面串行；这里和上面各句并行，
    // 名键底数据走进程内短缓存（dupe-groups.ts 名键底数据，指纹一句 SQL），查询条数不多于原来
    计("疑似重复", 企 ? 权限组织().then((org) => 本客户疑似重复(prisma, me, org, customer.id)) : { 数: 0, 只公海: false }),
    // E-560 第 6 项：计划块里别人名下的计划（市场转销售后留在市场手里的）淡显、只读、标出是谁的；自己的行为不变。
    // 负责人名单跟上面各句并行取（直接用待办计划那 20 条的 ownerId，不等 只项目几样），不多一轮串行往返
    计("归属人们", 企
      ? (待办计划P ?? Promise.resolve([] as { ownerId: string }[]))
          .then(async (待办们) => {
            const 负责人们 = [...new Set([...待办们, ...customer.plans, ...customer.tasks].map((p) => p.ownerId))];
            if (!负责人们.some((x) => x !== me.id)) return {} as Record<string, { name: string; bizRole: string | null }>;
            const [us, ms] = await Promise.all([
              prisma.user.findMany({ where: { id: { in: 负责人们 } }, select: { id: true, name: true } }),
              prisma.entMember.findMany({ where: { userId: { in: 负责人们 } }, select: { userId: true, bizRole: true } }),
            ]);
            return Object.fromEntries(us.map((u) => [u.id, { name: u.name, bizRole: ms.find((m) => m.userId === u.id)?.bizRole ?? null }]));
          })
      : Promise.resolve({} as Record<string, { name: string; bizRole: string | null }>)),
    计("权限组织", 企 ? 权限组织() : Promise.resolve(null)),
    计("无效凭证", 凭证们P), 计("市管只看", 企 ? 仅市管建项目看得到的(defaultClient, [customer.id]) : Promise.resolve(new Set<string>())),
  ]);
  const 在公海 = !!customer.pool; // 公海里的客户：联系方式在服务端打码，领回或分到自己名下才看全（E-628 三，lib/pool-phone-mask.ts）。管理角色也一样
  const 号藏 = 市管仅.size ? 藏全部号 : 号藏原; // 只因市场下级建过项目才看得到的客户：号码一律藏，不管角色电话权限（T-0527）
  const 号 = 公海脱敏(号藏, 在公海);
  const 文字 = 公海脱敏文字(在公海);
  // 挂来的联系人（主客户是别家）：主客户在公海里，号码按公海打码，不因挂在这位名下就露出来
  const 挂来主在公海 = 企 && !在公海 && 挂来的.length ? await 计("挂来主在公海", 在公海的客户们(挂来的.map((x) => x.主客户.id))) : new Set<string>();
  const 冷项目 = 三态?.冷 ?? {};
  if (项目区) 项目区.页签们 = 项目区.页签们.map((t) => (冷项目[t.id] != null ? { ...t, 冷天数: 冷项目[t.id] } : t));
  // 当前项目顶上「已并入 → 留下的项目」（第二批 2a）：当前有项目就摆一只（没并入时画空，撤回后结果写在原处）；点留下的项目切到它的页签
  if (项目区?.当前) {
    const 并 = 项目区.当前.p.已并入 ?? null;
    // 冷项目三选一卡（1213A-cold180）：开关关着 = null、不查库；到点才出，负责人能点、上级只读
    const [冷选, 划转, AI钮] = await Promise.all([计("冷三选一卡", 冷三选一卡口(me, 项目区.当前.p.id, 项目区.当前.p.原因选项, undefined, 项目区.当前.p.phase)), 计("划转口", 划转口(me, 项目区.当前.p.id, true)), 计("AI卡钮", AI卡钮of(项目区.当前.AI卡入口, 项目区.当前.p))]); const 冷卡 = <>{冷选}{划转}</>;
    项目区.已并入口 = <><MergedIntoLine 待确认={项目区.当前.p.跨并待确认 ?? null} 单={并} 项目名={项目区.当前.p.name} 去={并 ? 客户页项目地址(customer.id, 并.到id) : null} 嵌入 />{冷卡}</>;
    项目区.AI卡钮 = AI钮;
  }
  const [[汇总, 跟进去处, 可见项目], 转让选项, 全待办计划] = 只项目几样 ?? [[null, null, null], null, null]; const 遮主题 = await 计("别线计划", 别线计划们(me, [...customer.plans, ...(全待办计划 ?? [])])); // 同事挂在别线公海项目上的计划：行留着，主题不给（T-0803）
  // 同事项目上的待办计划不露标题 / 负责人 / 链接，只数条数（P0-3，P-看-12、P-界面-62）：留下没挂项目的（含 P-转-10 市场留下的）、挂在我看得到的项目上的、本人的；
  // 可见项目用沟通汇总已算好的那一份，不另查库。「下次跟进」那一条同口径：被滤掉的话换成留下的里最早的
  // E-1005（Even 12-07）：我是这位客户的负责人 = 名下全部计划、待办的内容都看得到（挂在我看不到的同事项目上的，项目名不露、标「同事在推的项目」，P-看-12），只能动自己的；
  // 系统管理员、不是客户负责人的角色行为不变
  const 我是客户负责人 = 企 && !customer.pool && customer.salesOwnerId === me.id;
  const 滤过 = 全待办计划 && 可见项目 ? 滤同事项目计划(全待办计划, 可见项目, me.id, 我是客户负责人) : null;
  const 待办计划 = 滤过 ? 滤过.留下 : 全待办计划;
  // 只数挂在还在推的同事项目上的（已结束 / 公海里的不数）：有被藏的才多查一句，没有就不查
  const 隐藏项目ids = 滤过 ? [...new Set(滤过.隐藏.flatMap((p) => (p.projectId ? [p.projectId] : [])))] : [];
  const 在推的 = 隐藏项目ids.length ? new Set((await 计("在推项目", 分段查(隐藏项目ids, (段) => 看全部(() => prisma.project.findMany({ where: { id: { in: 段 }, ...在推项目条件 }, select: { id: true } }))))).map((x) => x.id)) : new Set<string>();
  const 同事待办数 = 滤过 ? 数同事在推项目的计划(滤过.隐藏, 在推的) : 0;
  if (滤过 && 可见项目) {
    const 候选 = 要看的计划 ? customer.plans : [...customer.plans, ...滤过.留下.filter((p) => !customer.plans.some((x) => x.id === p.id))];
    customer.plans = earliestScheduled(滤同事项目计划(候选, 可见项目, me.id, 我是客户负责人).留下, (p) => scheduleOrder(p.plannedAt, p.plannedOn), 1);
  }
  const 我是系统管理员 = 企 && 是系统管理员(me, 组织);
  // 条线总管理在最近一次转让上看「撤回」（P-转-59 三）：能不能撤、不能撤的原因复用服务端那一套校验；别的角色不读这一遍
  const 线撤判 = 企 ? await 计("撤回入口", 详情页撤回入口(me, customer.id, 最近一条kind(换负责人记录))) : null;
  // 「查重留痕」只读卡（二阶段 4.4）：开关默认关，关着 / 没权限 0 查询；开着且有权才读台账两句（总数 + 近 20 条）
  const 留痕卡 = 企 && 查重留痕卡开着() && 能看留痕卡(me, 组织, customer) ? await 计("查重留痕", 读留痕卡(customer.id)) : null;
  // 公海标无效那句的类别小条（T-1086）：原因填写开着、这位还标着无效才读；确认通知点进来落在这里
  const 公海类别 = 企 && customer.pool && customer.poolInvalidAt && 原因填写开着() ? await 计("公海类别", 读公海类别(me, 组织, customer.id, !!me.视图由)) : undefined;
  // 我看不到的同事项目（只在客户负责人看全时有用）：这些项目上的计划标签写项目名 + 当前节点名（E-1011）
  // E-1011：标签写实际项目名 + 当前节点名（项目 id → 标签），只露名称不给链接、不露负责人
  const 看不到的ids = 我是客户负责人 && 可见项目 ? [...new Set((全待办计划 ?? []).flatMap((p) => (p.projectId && !可见项目.has(p.projectId) ? [p.projectId] : [])))] : [];
  const 看不到的项目 = await 计("同事项目标签", 同事项目标签们(customer.id, 看不到的ids));
  // E-1011：只是这位客户上某个项目的负责人（不是客户负责人）也只能动自己名下的待办、计划，别人的（含客户负责人的）只能看
  const 我是项目负责人 = 企 && !customer.pool && !我是客户负责人 && !我是系统管理员 && !!(await 计("我是项目负责人", 看全部(() => prisma.project.findFirst({ where: { customerId: customer.id, ownerId: me.id, pooledAt: null }, select: { id: true } }))));
  const { 事项挡话, 事项锁改删 } = 企 ? await 计("改联系人权限", 页面客户事项挡(me, customer, 组织, 项目行P)) : { 事项挡话: null, 事项锁改删: false }; const 主客户改不了 = await 改不了事项的客户(me, 挂来的.filter((x) => x.主客户.能改).map((x) => x.主客户.id)); const 联系人资格 = 企 && !customer.pool ? { 删: 能删除(me, 组织, customer.salesOwnerId), 附件: !改客户挡of(me, { salesOwnerId: customer.salesOwnerId, 在公海: false }, 组织), 主客户附件改不了: (await Promise.all([...new Set(挂来的.map((x) => x.主客户.id))].map(async (id) => ((await 改客户挡(me, id)) ? id : "")))).filter(Boolean) } : null; // T-1263：挂来的联系人编辑笔同 saveContact；T-1271：联系人资格 同 删除挡、改附件挡
  const 只动自己的 = 我是客户负责人 || 我是项目负责人 || (!!事项挡话 && !在公海); // 公海另有下面的锁和那句话
  // 公海客户上的待办、计划，不管谁名下、什么角色都不给勾 / 改 / 删（服务端 客户事项挡 一律「先领取再改」，两边同一句）
  const 公海锁 = <T extends { 可操作?: boolean; 标签?: string | null }>(x: T): T => (企 && 在公海 ? { ...x, 可操作: false, 标签: x.标签 ?? 公海事项锁话 } : x);
  const 标过的计划 = 企 ? 标计划归属(customer.plans, me.id, 我是系统管理员, 归属人们, 看不到的项目).map(公海锁)[0] : null;
  const 标过的待办计划 = 待办计划 ? (企 ? 标计划归属(待办计划, me.id, 我是系统管理员, 归属人们, 看不到的项目).map(公海锁) : 待办计划.map((p) => ({ ...p, 他人: false, 可操作: true, 标签: null }))) : undefined;
  const { 项目话, 负责人 } = await 读项目话和联系人负责人(me, customer, 企, [...customer.tasks, ...customer.plans, ...(全待办计划 ?? [])]); // 客户已过可见判定
  // 号码类的几种（手机、座机、WhatsApp、传真）和电话一样过脱敏器；微信、邮箱、旺旺：藏的角色照旧，公海里只留前 2 位（联系方式脱敏）
  const 打 = await 计("名字打码器", 名字打码器()), 微 = await 微信脱敏器(me.id); // 微：微信栏对教练打码（T-1421）
  const 联系人一行 = (c: (typeof customer.contacts)[number], 主在公海 = false) => {
    const 出 = 联系方式脱敏(号藏, 在公海 || 主在公海, 微(c.customerId));
    const 字 = 公海脱敏文字(在公海 || 主在公海);
    const 电 = 公海脱敏(号藏, 在公海 || 主在公海);
    return {
    id: c.id,
    name: c.name,
    position: c.position,
    phone: 电(c.phone),
    email: 字(c.email),
    wechat: 字(微(c.customerId)(c.wechat)),
    isPrimary: c.isPrimary,
    remark: 备注打码(打, 公海文字打码(c.remark, 在公海 || 主在公海), c.customerId),
    updatedAt: c.updatedAt.toISOString(),
    ...(企
      ? {
          gender: c.gender,
          birthday: c.birthday,
          hobby: c.hobby,
          address: c.address,
          // 带上 id 和 默认（主号，12-15 第三批 B）：「设为主号」按 id 认那一行（号码打了码认不出），主号那一行标「主号」
          号码们: 联系人号码们(c, c.contactMethods).map((x) => ({ ...x, value: 出(x.kind, x.value) })),
        }
      : {}),
    };
  };

  const { 能自动分, 指定定向, 转让同线 } = await 计("转让框", 转让框料(me, customer, 企));
  // 权限组织、仅创建人看得到的各只算一次（只读话、只读横幅、一串按钮判定共用）
  // 兼教练已入组的同事客户（P-教练-26）：只读客户才问，页头「新建项目」和服务端 给客户建项目 同口径
  const 教练建项目 = 企 && !!只读 && (await 计("教练可建项目", 教练可建项目(defaultClient, customer.id)));
  const 仅创建 = 只读 === "全" ? (await 计("仅创建人", 仅创建人看得到的(defaultClient, [customer.id]))).size > 0 : false;
  // 1213A：条线总管理名下本线非下属的客户整页只读但能转让（只算一次：入口、只读话、横幅共用）
  const 只读能转 = 企 && 只读 === "全" && (await 计("本线能转", 本线能转的(me, [customer.id]))).has(customer.id); const 删入口 = 企 && !只读 && 详情能删客户(me, 组织, { salesOwnerId: customer.salesOwnerId, 在公海: !!customer.pool }); const { 不出删除, ...删除头 } = 企 ? await 计("删除头", 读删除头(me, 组织, "customer", customer.id)) : { 删除设定: null, 不出删除: false };
  const [可报分错线, 在途分错线] = 企 ? await Promise.all([能报分错线(me, customer.id), 客户的分错线(me, customer.id)]) : [null, null];   return (
    <CustomerDetail
      key={customer.id}
      存下一步={改项目下一步时间}
      项目数据={项目区}
      抬头节点={抬头节点}
      三态条={三态?.条 ?? null}
      // 同号再次录入的醒目条：项目详情顶上那条，客户详情也摆（11-03 B6-9）；只看这页列出来的项目（已滤掉我回避的公海项目）
      // 「上一条 / 下一条」（E-332）：只有从客户列表点进来时才摆，判定和相邻两位都在 CustomerStep 里（可见范围走列表同一份查询）
      换人箭头={<CustomerStep customerId={customer.id} />}
      醒目条={只项目 && 项目们?.length ? <SameNumberBanner projectId={项目们.map((p) => p.id)} /> : null}
      // 合并客户第一批（11-25）：三只框（合并客户、和另一位合成、项目换客户）画好递进去；谁能做服务端再判一遍
      合并口={企 && !只读 ? <MergeHost customerId={customer.id} 客户名={公海名打码(customer.name.trim() || customer.shortName || 客户编号文字(customer.customerNo) || "", 在公海)} /> : null}
      能合并={企 && !只读 ? await (async () => {
        const org = 组织;
        if (!org || 只读角色(me, org) || 只看的人(org, me.id)) return null;
        const 管 = 是系统管理员(me, org);
        const 本人 = !customer.pool && 能删除(me, org, customer.salesOwnerId);
        // 同服务端（customer-merge.ts 合成联系人）：系统管理员在公海里也能合成；负责人本人要先领出来
        return { 客户: 管 || 本人, 联系人: 管 || 本人 };
      })() : null}
      并入话={企 && typeof sp.merged === "string" ? await 计("并入提示", 并入提示(prisma, customer.id, sp.merged)) : null}
      疑似重复数={疑似重复.数}
      疑似重复只公海={疑似重复.只公海}
      历史变更={历史摘要 ? <HistoryChanges customerId={customer.id} 摘要={历史摘要} 当前项目={项目区?.当前?.p.id ?? null} 客户名={[公海名打码(customer.name.trim() || customer.shortName || "", 在公海), 客户编号文字(customer.customerNo)].filter(Boolean).join(" · ")} /> : null}
      查重留痕={留痕卡 ? <DupeTrailCard 数据={留痕卡} /> : null}
      公海类别={公海类别 ? <ReasonClass 现状={公海类别} 锚={类别条锚} /> : null}
      sourceLead={sourceLead}
      users={users}
      暂停话们={企 ? 只留候选的暂停话(await 计("暂停置灰话", 暂停置灰话们()), users) : undefined} 待退回异议人={企 ? await 计("手工退回放行", 手工退回放行们(me.id, { customerIds: [customer.id] })) : undefined}
      转让同线={转让同线}
      跨线预看={转让同线 ? 跨线预看 : undefined}
      channels={channels}
      aiEnabled={aiEnabled}
      上次背调={上次背调}
      沟通选项={企 ? { 方式: 沟通方式们 ?? null, 主体: 发起主体们 ?? null } : undefined}
      已收藏={已收藏}
      // P-公海-05：和服务端 放进公海 同一个判定（能放回 = 能转让，P-公海-02）
      能放公海={能放回客户公海(me, { salesOwnerId: customer.salesOwnerId, 在公海: !!customer.pool }, 组织)}
      能转让客户={!企 || 能管公海(me, 组织) || (customer.salesOwnerId === me.id && 能转出自己的(me, 组织))}
      // 1213A：条线总管理名下本线非下属的客户整页只读，但能转让（服务端 assignSalesOwner 同一判定，lib/enterprise/line-transfer.ts）：只多「客户转让」入口，其余仍只读
      只读能转让={只读能转}
      // 1213A / T-1102：转不了的人（虚线上级、同事……）钮照摆、灰着写原因，不等点了才报错（服务端 能转让客户 照拦）；切视角看别人时不出
      转让不给话={企 && !customer.pool && !me.视图由 ? 转让置灰话(me, customer.salesOwnerId, 组织) : null}
      // 负责人本人转自己的 = 申请移交（X4）；市场成员手里的转给销售照旧直接转（P-转-17），按钮不改说法，结果按服务端回的
      // 市场成员手里的客户分给销售是分配（P-转-17），不拦：和服务端 转让挡 同口径（接手人是销售时），这里按客户在不在市场手里判
      {...(企 && !me.视图由 ? await 客户移交两样(id, me.id, !customer.pool && customer.salesOwnerId && (只读能转 || 能管公海(me, 组织) || (customer.salesOwnerId === me.id && 能转出自己的(me, 组织))) ? customer.salesOwnerId : null, 是系统管理员(me, 组织)) : {})}
      转让待分配话={企 && !客户在市场手里(组织!, { salesOwnerId: customer.salesOwnerId, pool: null }) && 占位 ? 待分配不能转让 : null}
      转让要申请={
        企 && !customer.pool && !!customer.salesOwnerId && customer.salesOwnerId === me.id && 转自己客户要申请(me, 组织)
        && !客户在市场手里(组织!, { salesOwnerId: customer.salesOwnerId, pool: null })
      }
      自动分配={能自动分 ? 客户自动分配 : undefined}
      指定定向={指定定向}
      // 分配方向的默认值（11-18）：客户区域 → 那条暂不分配项目的所在地 → 客户的号 → 我的事业部；框里可以改
      // 兼条线总管理 / 销售管理的不限（市场分配限指定，接手人按普通转让 P-转-01）
      自动指定候选={能自动分 && 市场分配限指定(await 读组织(), me.id) ? await 可指定的人(await 读组织()) : undefined}
      自动暂停可指定={能自动分 && 市场分配限指定(await 读组织(), me.id) ? await 暂停可指定的人(await 读组织()) : undefined}
      自动分配方向={能自动分 ? await 客户默认分配方向(await 读组织(), customer.id, me.id, await 暂不分配项目of({ id: customer.id, salesOwnerId: customer.salesOwnerId!, bizLine: customer.bizLine })) : undefined}
      原负责人领不回={!!customer.pool && 拦原负责人() && (await 计("放出公海原负责人", 我放出去的公海客户([{ id: customer.id, 在公海: true, salesOwnerId: customer.salesOwnerId }], me.id))).length > 0}
      换负责人记录={换负责人记录}
      认领评级={企 && customer.pool ? (await 计("认领评级", 读公海评级(me, [customer.id]))).get(customer.id) : undefined}
      线撤={线撤判}
      旺旺们={旺旺们}
      项目们={清看不到项目的金额(项目们, await 计("能看钱页签", 能看钱的页签ids(me, 项目区?.页签们.map((t) => t.id) ?? [])))}
      参与项目们={参与项目们}
      只读={只读}
      // 只读话按这位客户分别判（E-602）：只因创建人看得到的用创建人那句；和别的只读并存的混合句对这位不成立，虚线的说虚线那句、其余中性
      只读话={只读 === "全" ? await (async () => {
        const 话 = await 只读话(defaultClient);
        if (只读能转) return 只读能转话;
        if (仅创建) return 创建人只读话;
        if (话 !== 创建人或同事只读话) return 话;
        const org = 组织;
        return org && 只读原因of(org, me.id, customer.salesOwnerId, false) === "虚线" ? 虚线只读话 : "只能看，不能改、不能转";
      })() : undefined}
      // 企业版「全」只读：横幅按这位为什么看得到来说（虚线下属 / 下属 / 本线 / 因参与项目 / 判不出说中性的），见 lib/enterprise/readonly-reason.ts
      只读横幅={企 && 只读 === "全" ? await (async () => {
        const org = 组织;
        if (!org) return undefined;
        const 组员 = (await prisma.customer.count({ where: { id: customer.id, ...组员的客户(me.id) } })) > 0;
        return 只读横幅(只读原因of(org, me.id, customer.salesOwnerId, 组员, 仅创建), 负责人显示名(customer.salesOwner.name), (await getBusiness()).customer, await 只读话(defaultClient), 只读能转);
      })() : undefined}
      只能看的格={await 计("只能看的格", 只能看的格P)}
      管理员只读={企 && 只读角色(me, 组织)}
      AI写不了话={await 计("AI写不了", AI写不了(me.id))}
      // 企业版客户背调卡（11-12）：能编辑这位客户的人才摆发起按钮；只读 / 只读管理员 / 切换视图只看历史。服务端发起时再判一遍（ent-store.ts 客户背调挡）
      企业背调={企 ? { 开: await 计("背调开关", 客户背调开着()), 能发起: !只读 && !(await 正在切换视图()) && 能发起客户背调(me, { salesOwnerId: customer.salesOwnerId, 在公海: !!customer.pool }, 组织) } : undefined}
      // 资料格给不给点、摆不摆笔：和 patchCustomer / patchCustomerRegion 的 改客户挡 同一口径（PR #401 实操：总管理看别人的、公海客户原来有笔存不了）
      // 公海里改的入口不摆，删按删除挡另判（#403 审查）：删联系人 = deleteContact 的 删除挡（负责人本人或系统管理员）；删联系人附件 = access.ts 公海里只按系统管理员
      // 切换视图（看别人视角）：资料格的笔也收起（T-1040），公海里的「删除」不给
      资料改挡={企 && !只读 ? await (async () => {
        if (me.视图由) return { 话: 视图只读话, 公海: !!customer.pool };
        const org = 组织;
        const 话 = 改客户挡of(me, { salesOwnerId: customer.salesOwnerId, 在公海: !!customer.pool }, org);
        if (!话) return null;
        return customer.pool ? { 话, 公海: true, 公海删: { 联系人: 能删除(me, org, customer.salesOwnerId), 附件: 能删除(me, org, null) } } : { 话, 公海: false };
      })() : null}
      待办挡话={企 && 只看的人(组织, me.id) ? 只看某人要改话 : undefined}
      // D-52、T-1263：新增 / 编辑联系人、挂靠那几项跟 saveContact / 挂到客户 的 客户事项挡 同一口径，点之前就收起
      能改联系人={!事项挡话} 联系人资格={联系人资格}
      // 摆不摆可点的「领取」（含无效客户灰着的领取和「要先恢复」那句）：和服务端 领取 同一把尺（能领公海：市管、渠运、项目组员、只看某人的都不摆，审查 29A）
      能领={!企 || 能领公海(me, 组织)}
      // 公海回收站里的无效客户：系统管理员、回收站副手在详情页也能「恢复」（同公海列表 P-界面-44）；设了业务线的副手只恢复本线的（P-公海-07，服务端另拦）
      恢复无效={企 && !!customer.pool && !!customer.poolInvalidAt && 能恢复(me, 组织)
        && !(await 计("公海别线", 公海别线的(prisma, me, 组织, { 客户: [customer.id] }))).客户.length ? 恢复有效客户 : undefined}
      // 无效客户上有还在等的恢复申请、我是收到申请的系统管理员：摆「驳回申请」（E-599 二）
      驳回申请={企 && !!customer.pool && !!customer.poolInvalidAt && 系统管理员们(await 读组织()).includes(me.id) && await 计("待驳回申请", 有待驳回申请(customer.id)) ? 驳回恢复申请 : undefined}
      能新建项目={!企 || 能给客户建项目(me, 组织, !!只读 && !教练建项目)}
      // 兼教练已入组的同事客户：页面只读，但「新建项目」入口要有（1212A）；只读管理员、纯教练、未入组在 能给客户建项目 / 教练可建项目 两头已挡
      仅看可建项目={企 && !!只读 && 教练建项目 && 能给客户建项目(me, 组织, false)}
      能改沟通={可改沟通}
      能删沟通={可删沟通} {...删除头} 可报分错线={可报分错线} 在途分错线={在途分错线}
      能删客户={删入口 && !不出删除}
      客户状态选项={客户状态选项}
      // 客户状态按字典项上色；项目模式开着按项目自动算（10-30，lib/enterprise/cust-status-auto-db.ts），章只读
      客户状态色={客户状态字典 ? 客户状态色表(客户状态字典) : undefined}
      客户状态自动={只项目}
      联系人分类附件数={联系人分类附件}
      关联们={关联们}
      号码种类={号码种类}
      // 联系人「职务」下拉的候选（10-31，字典 contactTitle）；走请求内缓存
      职务选项={职务选项}
      分配方式选项={分配方式选项}
      客户类型选项={客户类型选项}
      客户属性选项={客户属性选项}
      // 下拉里客户状态、客户类型每项的灰字释义（10-30）；字典上面已读过，走请求内缓存
      字典释义={字典释义}
      // 客户页「新建项目」（待定 16）：线索阶段的节点、开了超时回收要不要填下一步时间（同建档向导 projects/new/wizard-data.ts）
      新建项目={企 && 规则 ? { 节点们: [...企业版字典.节点们.线索], 要下一步: 规则.超时回收.开 } : null}
      联系人附件数={联系人附件数}
      customer={{
        id: customer.id,
        name: customer.name,
        phone: 号(customer.phone),
        school: customer.school,
        grade: customer.grade,
        major: customer.major,
        followStatus: customer.followStatus,
        decisionStatus: customer.decisionStatus,
        // 项目模式自动算：库里还没算过的（种子 / 导入的老数据）按名下项目现算一个显示，别和下面「项目（n）」对不上（11-03 C1-4）
        custStatus: 只项目 ? await 计("客户状态显示", 显示用客户状态(customer.id, customer.custStatus)) : customer.custStatus,
        shortName: customer.shortName,
        customerNo: customer.customerNo,
        addrCountry: customer.addrCountry,
        addrProvince: customer.addrProvince,
        addrCity: customer.addrCity,
        addrDistrict: customer.addrDistrict,
        addrDetail: customer.addrDetail,
        assignWay: customer.assignWay,
        customerType: customer.customerType,
        customerAttr: customer.customerAttr,
        bizLine: customer.bizLine,
        archiveTier: customer.archiveTier,
        touchpoint: customer.touchpoint,
        expectedSignAt: scheduleValue(customer.expectedSignAt, customer.expectedSignOn),
        lastFollowAt: customer.lastFollowAt?.toISOString() ?? null,
        remark: 备注打码(打, 公海文字打码(customer.remark, 在公海), customer.id),
        referrerCustomerId: customer.referrerCustomerId,
        channelId: customer.channelId,
    channelName: customer.channel?.name ?? null,
        referrerName: 打.名(customer.referrerCustomer?.name, customer.referrerCustomerId) ?? customer.channel?.name ?? null, // 别家客户按它自己认（T-1099）
        attributionName: customer.attributionChannel?.name ?? 打.名(customer.attributionCustomer?.name, customer.attributionCustomer?.id) ?? null,
        channelOwnerId: customer.channelOwnerId,
        channelOwnerName: customer.channelOwner?.name ?? null,
        salesOwnerId: customer.salesOwnerId,
        salesOwnerName: 负责人显示名(customer.salesOwner.name),
        signedAmount: customer.contracts.reduce((a, c) => a + 签约金额(c), 0),
        signedTotals: 签约合计(customer.contracts),
        // 标了无效（公海回收站，P-公海-09）：详情页和公海列表一样摆「无效」标、领取灰着（M-权限-03 无效客户不能领）
        pool: customer.pool ? { reason: customer.pool.reason, ...(企 && customer.poolInvalidAt ? { 无效: true, 无效凭证: 凭证们 } : {}), ...(企 && await 计("领取按线拦", 领取会按线拦(me, customer.id)) ? { 别线: true } : {}), ...(企 && await 计("分出后只能销售", 客户分出后只能销售(me.id, [customer.id], prisma, 组织, true)) ? { 不能当负责人: true } : {}) } : null,
        ...(企 && 凭证们.length ? { 无效凭证: 凭证们 } : {}),
        // WhatsApp 也是号码：共享试用区和电话一样打码
        extra: (() => { const x = 取档案(customer.extra); return { ...x, whatsapp: x.whatsapp && 号(x.whatsapp), wechat: 文字(微(customer.id)(x.wechat)), email: 文字(x.email), alibabaId: 文字(x.alibabaId) }; })(),
        updatedAt: customer.updatedAt.toISOString(),
      }}
      contacts={[
        ...customer.contacts.map((c) => ({ ...联系人一行(c), ...(负责人 ? { 联系人负责人: 负责人 } : {}), ...(另挂[c.id] ? { 另挂: 另挂[c.id] } : {}) })),
        // 挂来的：主要联系人说的是主客户那边的，在这位客户上不算
        ...挂来的.map((x) => ({
          ...联系人一行(x.contact, 挂来主在公海.has(x.主客户.id)),
          isPrimary: false,
          挂靠: { linkId: x.linkId, note: x.note, 主客户Id: x.主客户.id, 主客户名: 打.名(公海名打码(x.主客户.name, 挂来主在公海.has(x.主客户.id)), x.主客户.id), 主客户看得到: x.主客户.看得到, 能改: x.主客户.能改 && !主客户改不了.has(x.主客户.id) },
        })),
      ]}
      contracts={customer.contracts.map((c) => ({
        id: c.id,
        amount: 签约金额(c),
        currency: 签约币种(c),
        signedAt: c.signedAt.toISOString(),
        remark: 公海文字打码(c.remark, 在公海),
      }))}
      tasks={customer.tasks.map((t) => ({
        id: t.id,
        项目: 项目话.get(t.id),
        title: 公海文字打码(t.title, 在公海),
        dueAt: scheduleValue(t.dueAt, t.dueOn),
        dueHasTime: t.dueHasTime,
        done: t.done,
        ...(t.carriedFrom ? { 接手自: t.carriedFrom } : {}),
        // E-1005：客户负责人看得到同事名下的待办，只能看；不是客户负责人 / 系统管理员 / 本人名下的照旧
        ...(企 ? { ...(t.ownerId !== me.id ? { 他人: true, 标签: (归属人们[t.ownerId]?.name ?? "同事") + "的待办" } : {}), ...(!待办可操作(t.ownerId, me.id, 我是系统管理员, 只动自己的) ? { 可操作: false } : {}) } : {}),
        ...(企 && 在公海 && 待办可操作(t.ownerId, me.id, 我是系统管理员, 只动自己的) ? { 可操作: false, 标签: 公海事项锁话 } : {}),
        ...(事项锁改删 ? { 可改删: false } : {}),
      }))}
      plan={
        customer.plans[0]
          ? {
              id: customer.plans[0].id,
              项目: 项目话.get(customer.plans[0].id),
              subject: 遮主题.has(customer.plans[0].id) ? 别线内容不显示 : 公海文字打码(customer.plans[0].subject, 在公海),
              plannedAt: scheduleValue(customer.plans[0].plannedAt, customer.plans[0].plannedOn)!,
              plannedHasTime: customer.plans[0].plannedHasTime,
              method: customer.plans[0].method,
              updatedAt: customer.plans[0].updatedAt.toISOString(),
              他人: 标过的计划?.他人 ?? false,
              可操作: 标过的计划?.可操作 ?? true,
              ...(事项锁改删 ? { 可改删: false } : {}),
              标签: 标过的计划?.标签 ?? null,
            }
          : null
      }
      followUps={汇总 ? 汇总.rows : customer.followUps.slice(0, 50).map((f) => serializeFollowHistory(f, 在公海))}
      followUpsHasMore={汇总 ? 汇总.hasMore : customer.followUps.length > 50}
      被遮沟通={汇总?.被遮 ?? null}
      跟进去处={跟进去处}
      // 「跟进」菜单里的「转让」（P14 第 3 条）：同客户列表批量转让，选人后问原因（字典 transfer）
      转让原因={转让选项 ? { 选项: 转让选项, 自己: me.id, ...(原因填写开着() ? { 门槛: await 页面原因门槛() } : {}) } : undefined}
      // 待办里的跟进计划（P14 第 2 条）：这位客户所有没完成的（含项目判输时排的「潜客培育」），不止最早那一条
      同事待办数={同事待办数}
      待办计划={页面待办计划(标过的待办计划, 项目话, 遮主题, 在公海)}
    />
  );
});
