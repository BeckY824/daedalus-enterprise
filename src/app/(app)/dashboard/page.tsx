import { prisma } from "@/lib/prisma";
import { 可选渠道条件, 主渠道入口们 } from "@/lib/enterprise/channel-main";
import { 渠道触点们 } from "@/lib/enterprise/touchpoint";
import { requireUser } from "@/lib/auth";
import { 自动掉公海, 客户总数 } from "@/lib/pool-db";
import { 公海超时收回 } from "@/lib/project/db";
import { llmEnabled, listModelOptions } from "@/lib/llm";
import { 唯一负责人, 负责人候选 } from "@/lib/owners";
import { 新建分配方式数据 } from "@/lib/project/after-create-assign";
import { dayjs, 成员选项, 带暂停 } from "@/lib/utils";
import { 暂停置灰话们除 } from "@/lib/enterprise/leave-manual-assign";
import { getBusiness } from "@/lib/business";
import { statusLabel, 外贸订单 } from "@/lib/business-config";
import { loadWatchlistPage } from "@/lib/sentinel-data";
import HomeChat, { type Suggestion } from "./HomeChat";
import StartCard from "./StartCard";
import { 读对话 } from "./threads";
import { 最近客户 } from "../global-search";
import { 数逾期跟进 } from "@/lib/overdue";
import { 带币种, 签约合计 } from "@/lib/money-db";
import { 数提醒, 数本人到期 } from "@/lib/reminders-db";
import { 今天要跟句 } from "@/lib/follow-sentence";
import { multiTenant } from "@/lib/tenant/context";
import { 企业版 } from "@/lib/enterprise/switch";
import { 标题产品名 } from "@/lib/enterprise/brand";
import { 待回复主题of } from "@/lib/enterprise/coach-topic-db";
import { 待回复客户of } from "@/lib/enterprise/reply-notice";
import { 我的轮到 } from "@/lib/enterprise/assign-eta";
import { 我的回收暂停 } from "@/lib/enterprise/recycle-cap";
import { 我的接收状态 } from "@/lib/enterprise/receive-calendar";
import { 不能当负责人 } from "@/lib/owners";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import NoAiHome from "./NoAiHome";
import VerifyInbox from "../projects/VerifyInbox";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 能导入导出 } from "@/lib/enterprise/import-perm";
import { 数新线索, 数待分配 } from "@/lib/project/list";
import { 数首页卡 } from "@/lib/project/home-cards-db";
import { 我的跟进点阵 } from "./dots-actions";
import { 待我复核的 } from "@/lib/project/lead-verify";
import { 并代判, 我能代判的稳 } from "@/lib/project/lead-verify-proxy-list";
import { 权限组织, 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置, 是管理层, 有业务角色, 被新建限角色拦, 角色不能新建话, 只看的人, 只看某人话 } from "@/lib/enterprise/permissions";
import { 我能放弃的 } from "@/lib/enterprise/lead-giveup";
import GiveUpHomeTodo from "./GiveUpHomeTodo";
import { 提醒话们 } from "./home-todo-text";
import { 待我审的划转行 } from "../projects/legacy-transfer-slot";
import LegacyTransferHomeTodo from "./LegacyTransferHomeTodo";
import ShareConfirmHomeTodo from "./ShareConfirmHomeTodo";
import DeleteRequestHomeTodo from "./DeleteRequestHomeTodo";
import { 读删除待办 } from "../delete-requests/load";
import { 我要处理的待确认 } from "@/lib/enterprise/share-confirm";
import { 名下超上限的人 } from "@/lib/enterprise/cap-over-mark";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";

import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 名字打码页, 名字打过码 } from "@/lib/enterprise/name-mask";
export const dynamic = "force-dynamic";

/** 客户自己部署的服务器（企业版、自部署网页版）：空库那张「开始」卡不说「数据只在你的电脑上」 */
const 自己服务器 = () => !multiTenant();
/** 企业版能导入的人（设了「只看某人」的管理员也算，导入那颗由 只看挡 灰掉，别的管理入口照旧，T-0929；import-perm.ts，和设置里「导入记录」同一个口径）：空库「开始」卡的主按钮是去企业版导入（企业版不给灌演示数据，见 demo-data.ts） */
/** 首页摆不摆新建：角色被限、设了「只看某人」（T-0929）都不摆 */
const 新建拦 = (user: { id: string; role: string }, org: Awaited<ReturnType<typeof 权限组织>>) => 被新建限角色拦(user, org) || !!只看的人(org, user.id);
const 只看挡 = async (user: { id: string }) => (只看的人(await 权限组织(), user.id) ? 只看某人话 : undefined);
const 去导入 = async (user: { id: string; role: string }) => 企业版() && !multiTenant() && (await 能导入导出(user));
/** 企业版首页输入框底下的示例：点了只填进输入框（kind "fill"），不直接发、不扣次数 */
const 业务员示例: Suggestion[] = [
  { label: "今天该跟谁", question: "今天该跟谁", kind: "fill" },
  { label: "帮我记一条：…", question: "帮我记一条：", kind: "fill" },
  { label: "我的客户 3 天内回公海", question: "我有几个客户 3 天内回公海", kind: "fill" },
];
/** 渠道运营：看渠道和自己分出去的线索，不出现「回公海」（那是销售的事）；文案里不放任何真实号码、名字 */
const 渠运示例: Suggestion[] = [
  { label: "这个月各渠道新增多少", question: "这个月各渠道新增多少", kind: "fill" },
  { label: "哪些渠道转化率最高", question: "哪些渠道转化率最高", kind: "fill" },
  { label: "我分出去的线索跟进进度", question: "我分出去的线索跟进进度", kind: "fill" },
];
const 管理员示例: Suggestion[] = [
  { label: "这个月各渠道新增多少", question: "这个月各渠道新增多少", kind: "fill" },
  { label: "今天该跟谁", question: "今天该跟谁", kind: "fill" },
  { label: "团队哪些客户 3 天内回公海", question: "团队哪些客户 3 天内回公海", kind: "fill" },
];
/** 首页「有 N 条新线索」：企业版只用项目数线索阶段的项目（和 /leads 同一张表），其余照旧数 Lead 表 */
const 数线索 = (只用项目: boolean) => (只用项目 ? 数新线索() : prisma.lead.count());

/**
 * 首页。配了 AI 就是一个对话面（指标图表去了 /overview）；没配 AI 是「AI 还没配」那一屏（NoAiHome）。
 */
async function DashboardPage({ searchParams }: { searchParams: Promise<{ q?: string; c?: string }> }) {
  const user = await requireUser();
  // 公海：开了「N 天没跟进自动放进公海」就一天扫一次（lib/pool-db.ts）。首页是每天第一眼，在这儿扫
  await 自动掉公海(user);
  // 企业版超时回收：项目在节点上超过处理时长没跟进，回到项目公海（lib/project/db.ts，没开不扫）
  if ((await getBusiness()).projectMode === true) await 公海超时收回(user).catch((e) => console.error("[超时回收] 扫的时候出错，这次先不收", e));
  /*
    地址上的 ?c= 指哪条对话。在服务端读，不在浏览器里再取一次：
    翻一条老对话时不该先看见一屏空白再看见内容。
    读不到（别人的、删掉的）就当没给——落到一屏新对话，不报错。
  */
  const sp0 = await searchParams;
  const 对话 = sp0.c ? await 读对话(sp0.c) : null;
  // 企业版首页置顶「新分到你的线索，可以放弃（豁免）」（11-21）：只查本人、一批判（lead-giveup.ts 我能放弃的）；先发出去，和下面几样待办一起等（它从不抛）
  const 能放弃P = 企业版() ? 我能放弃的(user) : Promise.resolve([]);
  // 企业版首页待办「待分配新线索 N 条」（11-21，替原来一事一张的黄色大卡）：能分配的人按能分的业务线现数，和 /leads?f=await-assign 同一个条件；读不出来不挡首页
  const 待分配 = 企业版() ? await 数待分配(user).catch((e) => { console.error("[待分配] 首页没数出来", e); return null; }) : null;
  // 企业版首页待办「待回复主题」（11-17，教练主题）：我负责的项目上等我回的
  const 待回复主题原 = 企业版() ? await 待回复主题of(user.id) : null;
  // 企业版首页待办「待回复客户」（11-17，指定回复时间）：客户要求的联系时间快到了、还没记沟通的
  const 待回复客户原 = 企业版() ? await 待回复客户of(user.id) : null;
  // 企业版首页一行「自动分配：前面约 N 条轮到你」（11-18）：参加自动分配的销售才有，首页加载时现算；算不出来不挡首页
  const 轮到 = 企业版() ? await 我的轮到(await 读组织(), user.id).catch((e) => { console.error("[快轮到] 首页没算出来", e); return null; }) : null;
  // 企业版首页待办「待我复核」（审核 11-18 节点 P2-3，P-线索-02 / 03）：和项目列表、客户页同一份数据（能拍板的人）；读不出来不挡首页
  const [待复核原, 代判] = 企业版() ? await Promise.all([待我复核的(user).catch((e) => { console.error("[待我复核] 首页没读出来", e); return []; }), 我能代判的稳(user)]) : [[], { 们: [], 还有: false }];
  const 待复核们 = 并代判(待复核原, 代判);
  const 待复核 = 待复核们.length || 代判.还有 ? <VerifyInbox 们={待复核们} 还有={代判.还有} 首页 /> : undefined;
  // 首页待办里去项目的（待回复主题 / 客户、新分到你的线索）：直接给项目页会跳去的地址，一次算（跳转优化 PR-A：不经过重定向那段空白；待复核的 待我复核的 自己带着）
  const 能放弃原 = await 能放弃P;
  const 直达 = 企业版() ? await 项目链接们(user, [待回复主题原?.最早?.projectId, 待回复客户原?.最早?.projectId, ...能放弃原.map((x) => x.projectId)]).catch((e) => { console.error("[首页待办] 项目直达地址没算出来，照旧去项目页", e); return new Map<string, string>(); }) : new Map<string, string>();
  const 给 = <T extends { projectId: string }>(x: T): T & { 项目去?: string } => (直达.has(x.projectId) ? { ...x, 项目去: 直达.get(x.projectId) } : x);
  const 待回复主题 = 待回复主题原?.最早 ? { ...待回复主题原, 最早: 给(待回复主题原.最早) } : 待回复主题原;
  const 待回复客户 = 待回复客户原?.最早 ? { ...待回复客户原, 最早: 给(待回复客户原.最早) } : 待回复客户原;
  // 开关关 / 本月用过 / 没资格 = 空、不画（组件自己不画），出错不挡首页。
  // 企业版一直挂着、不按条数挂：放弃成了 router.refresh() 后本月次数用完、列表变空，组件不能被卸掉，
  // 不然「已放弃「X」，转给 某某」那句跟着一闪就没（3703 实操 11-21）
  const 能放弃们 = 能放弃原.map(给);
  // 共享确认（1213A-H10）：别人想在我的客户下建项目、等我同意 / 拒绝的；没有 = 空、不画，出错不挡首页
  const 共享待确认们 = await 我要处理的待确认({ id: user.id, name: user.name }).catch((e) => { console.error("[共享确认] 首页没读出来", e); return []; });
  // 历史留存项目的划转申请等我审（T-0219）：没有 = 不画
  const 划转们 = await 待我审的划转行(user, await 权限组织());
  // 删除申请等我处理（T-1025）：开关关着、看不到处理页 = 空、不画
  const 删除们 = await 读删除待办(user, await 权限组织(), new Date()).catch((e) => { console.error("[删除申请] 首页待办没读出来", e); return []; });
  const 放弃条 = 企业版() ? <><DeleteRequestHomeTodo 们={删除们} /><LegacyTransferHomeTodo 们={划转们} /><ShareConfirmHomeTodo 们={共享待确认们} /><GiveUpHomeTodo 们={能放弃们} /></> : undefined;
  // 首页一行「名下 N 人超持有上限」（客户 11-29）：能管公海的管理角色才有，只读查询，读不出来不挡首页
  const 回收暂停 = await 我的回收暂停(user.id).catch((e) => { console.error("[回收次数] 首页提示没读出来", e); return null; });
  // 首页接收状态小框（T-0423）：按人停表总开关开着、且能接收线索的人才有；回收满暂停另有红点那一行，不重复画
  const 接收状态 = !回收暂停 && !(await 不能当负责人(user.id)) ? await 我的接收状态(user.id, new Date()).catch((e) => { console.error("[接收状态] 首页没读出来", e); return null; }) : null;
  const 超上限们 = 企业版() ? await 名下超上限的人(user).catch((e) => { console.error("[超上限标记] 首页没读出来", e); return []; }) : [];
  // 提醒 ≥ 2 段收成一条摘要条（T-1092）
  const 话 = 提醒话们({ 删除: 删除们.length, 划转: 划转们.length, 共享: 共享待确认们.length, 放弃: 能放弃们.length, 待分配, 主题: 待回复主题, 客户: 待回复客户, 复核: 待复核们.length, 超上限: 超上限们.length });
  // 企业版项目：首页是对话 + 右侧四张指标卡（10-29 首页改版），其余数据在「复盘」页
  const 只用项目 = await 企业版只用项目();
  if (!(await llmEnabled())) {
    /*
      **一条业务数据都没有**的时候，第一次打开的人最需要的是一个起点——所以空库时不论配没配 AI，
      首页都是那张「开始」卡。配了 AI 的那条路在 HomeChat 里做同样的判断。
    */
    // 看得到的客户数（= prisma.customer.count()）：限定了的人拆两路数，不带「OR 在公海」整表扫（第三轮 11-14，lib/scope-sql.ts）
    const 学员数 = await 客户总数();
    if (学员数 === 0 && (await 数线索(只用项目)) === 0) {
      // StartCard 自带那句「欢迎使用 <产品名>」，这里不再叠一个页头
      return <StartCard 自己服务器={自己服务器()} 去导入={await 去导入(user)} 只看挡话={await 只看挡(user)} 企业版={企业版()} 能新建={!新建拦(user, await 权限组织())} 产品名={标题产品名() ?? undefined} />;
    }
    // 老的数据看板（Board / DashboardView）10-28 删了：企业版只用项目，没配 AI 的首页一律是这一屏
    // 「去设置里配 AI」那个按钮：能改后台设置的人才摆（企业版 = 总管理，11-01 只认业务角色）
    return <NoAiHome 企业版={企业版()} 管理员={企业版() ? 能改后台设置(user, await 权限组织()) : user.role === "ADMIN"} 能新建={!新建拦(user, await 权限组织())} 找谁={企业版() ? "总管理" : "管理员"} 待分配={待分配} 待回复主题={待回复主题} 待回复客户={待回复客户} 轮到={轮到} 待复核={待复核} 放弃条={放弃条} 超上限们={超上限们} 回收暂停={回收暂停} 接收状态={接收状态} 提醒话们={话} />;
  }

  if (只用项目) {
    /*
      企业版项目模式（10-29 首页改版 #9–#12）：左边对话、右边四张指标卡。欢迎屏只有问候和「欢迎使用 {产品名}」，
      不摆信号、上下文；输入框底下按角色摆 3 个示例，点了只填进输入框不发（10-30 交互审核），所以这条路只取要用的：卡上的四个数（摆哪四张、口径都在 lib/project/home-cards.ts）、
      空库判断要的几个 count、新线索卡要的渠道名和「下一步必填」
    */
    // 企业版：卡上分配方式、项目负责人和「新建项目」同一套（11-04 用户：首页录入要和新建项目 / 新建客户一致）
    const 企 = 企业版();
    const [models, 学员数, 线索数, myPlans, 没做完的待办, 卡, 渠道, 规则, 候选, 分配, 待办到期] = await Promise.all([
      listModelOptions(),
      客户总数(),
      数新线索(),
      prisma.followPlan.count({ where: { ownerId: user.id, done: false } }),
      prisma.task.count({ where: { ownerId: user.id, done: false } }),
      数首页卡(user),
      // 企业版里只有主渠道（没有子渠道）的也列：名字就是主渠道名，确认时落成子渠道名留空的那条渠道（apply.ts）
      Promise.all([prisma.channel.findMany({ where: 可选渠道条件, select: { id: true, name: true } }), 企 ? 主渠道入口们() : []])
        .then(([a, b]) => 名字打过码([...a, ...b.map((m) => ({ id: m.id, name: m.name }))].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0)))), // 历史渠道（P-渠道-06）、主渠道停用了的子渠道（P-渠道-13）新数据不能选，AI 卡也不列
      生效组织规则(),
      企 ? 负责人候选() : null,
      企 ? 新建分配方式数据(user) : null,
      数本人到期(user.id),
    ]);
    const 新建组织 = await 权限组织();
    const 不能新建话 = 只看的人(新建组织, user.id) ? 只看某人话 : 被新建限角色拦(user, 新建组织) ? 角色不能新建话 : null;
    // 卡上负责人下拉把暂停接收的人置灰写原因（T-0384；自己不灰）
    const 暂停话们 = 企 ? await 暂停置灰话们除(user.id) : {};
    const 新线索企业格 = 候选 && 分配
      ? {
          成员: 候选.some((u) => u.id === user.id) ? 成员选项(带暂停(候选, 暂停话们)) : [...成员选项(带暂停(候选, 暂停话们)), { value: user.id, label: user.name }],
          分配方式们: 分配.分配方式们,
          默认分配方式: 分配.默认分配方式,
          是销售: 分配.是销售,
          按区域: 分配.按区域,
          本人线: 分配.本人线,
          // 指定给自己 = 记在自己名下（服务端不查参与状态），也列
          可指定: [...分配.可指定, user.id],
          暂停可指定: 分配.暂停可指定,
          指定候选表: 分配.指定候选表,
          暂停候选表: 分配.暂停候选表,
          我id: user.id,
          // 市场判定（E-951）：开关开着的市场成员才有，卡上分配方式多摆「终止」（不再摆合不合格，Even 12-18）
          ...(分配.市场判定 ? { 市场判定: true } : {}),
          // 新建客户限角色开着、角色不够：新线索卡不让确认（1212A-71）
          ...(不能新建话 ? { 不能新建: 不能新建话 } : {}),
        }
      : undefined;
    return (
      <HomeChat
        会话={对话}
        userName={user.name}
        suggestions={企 && 有业务角色(user, await 权限组织(), "channel_ops") ? 渠运示例 : (企 ? 是管理层(user, await 权限组织()) : user.role === "ADMIN") ? 管理员示例 : 业务员示例}
        context=""
        models={models}
        自己服务器={自己服务器()}
        去导入={await 去导入(user)} 只看挡话={await 只看挡(user)}
        企业版
        能新建={!新建拦(user, await 权限组织())}
        产品名={标题产品名() ?? undefined}
        待分配={待分配}
        待回复主题={待回复主题}
        待回复客户={待回复客户}
        轮到={轮到}
        待复核={待复核}
        放弃条={放弃条}
        超上限们={超上限们}
        回收暂停={回收暂停}
        接收状态={接收状态}
        提醒话们={话}
        待办数={myPlans + 没做完的待办}
        待办到期={待办到期}
        渠道名们={[...渠道.map((c) => c.name), /* 渠道触点（P-渠道-08）也能选：主渠道留空、记触点（apply.ts） */ ...渠道触点们.filter((x) => !渠道.some((c) => c.name === x))]}
        要下一步={规则.超时回收.开}
        新线索企业={新线索企业格}
        空库={学员数 === 0 && 线索数 === 0 && myPlans === 0 && 没做完的待办 === 0}
        指标卡={卡}
        点阵取={我的跟进点阵}
        最近客户={最近客户}
        用户id={user.id}
      />
    );
  }

  const b = await getBusiness();
  const now = dayjs();
  const [要跟, 没做完的待办, myPlans, myLast, mine, models, 逾期, 高意向, 本月签约, 学员数, 线索数, 待办到期] = await Promise.all([
    // 欢迎句「今天要跟 N 条」和左栏角标、Dock 同一个函数（lib/reminders-db 数提醒）：计划 + 待办、逾期 + 今天（排查 C5）
    数提醒(user.id),
    prisma.task.count({ where: { ownerId: user.id, done: false } }),
    prisma.followPlan.count({ where: { ownerId: user.id, done: false } }),
    prisma.followUp.findFirst({ where: { ownerId: user.id }, orderBy: { occurredAt: "desc" }, select: { customer: { select: { ...显名列, pool: { select: { customerId: true } } } } } }),
    // 只看我名下的、先筛再排前 8（排查 C7）。原来先取全团队前 8 再按姓名筛，会数漏、重名会混
    loadWatchlistPage(now, { ownerId: user.id }).then((页) => 名字打过码(页)), // 建议句的 question 页面套壳认不出，这里按客户编号先打
    listModelOptions(),
    /*
      首页那一行信号。三个数都必须是**这一刻真查出来的**，而且每个都能点到
      一个能把它重新数一遍的页面去——首页上写死过一次数字（手工测试清单里记着），
      从那以后规矩是：算不出来就不显示，绝不摆一个看起来像那么回事的数。
    */
    // 计划 + 待办都算，和点进去的计划页「我的 · 逾期」、数据页那张卡同一个函数（lib/overdue.ts）
    数逾期跟进(prisma, { ownerId: user.id }),
    // 公海里的不算：点进去是客户列表的「客户」页签，那里不含公海（2026-10-13），数要对得上
    prisma.customer.count({ where: { followStatus: "意向较高", pool: { is: null } } }),
    // 取行按币种合计（不换汇）：币种在 ContractMoney 上，aggregate 分不了
    prisma.contract.findMany({ select: { amount: true, ...带币种.签约 }, where: { signedAt: { gte: now.startOf("month").toDate(), lt: now.add(1, "month").startOf("month").toDate(), lte: now.toDate() } } }),
    客户总数(),
    数线索(只用项目),
    数本人到期(user.id),
  ]);

  const 就我一个人 = (await 唯一负责人()) !== null;
  const parts: string[] = [];
  const 没做完 = myPlans + 没做完的待办;
  parts.push(
    今天要跟句(要跟) ??
      (没做完 > 0
        ? `有 ${没做完} 条没做完的计划和待办`
        : "今天没有要跟的"),
  );
  if (mine.total > 0) parts.push(`${mine.total} 位${b.customer}正在被遗忘`);
  if (myLast?.customer) parts.push(`上次跟的是${公海名打码(客户显名(myLast.customer), !!myLast.customer.pool)}`);
  if (线索数 > 0) parts.push(`有 ${线索数} 条线索`);

  /*
    输入框底下那排问题。设计稿要求 4-6 条，而且**每一条都要是具体的问题**，
    不是「试试问我点什么」这种。所以分两段：
      先放这个库里真有的东西——名下有计划就「准备下次跟进」，有正在被遗忘的人就点名问他；
      再用一组任何时候都问得出答案的兜底补到至少四条。
    兜底不是凑数：这四条问的都是真表真列（计划、签约、商机阶段、跟进记录），
    空库时首页压根不走这条路（走 StartCard），所以不存在「点了什么也答不出来」。
  */
  const suggestions: Suggestion[] = [];
  if (线索数 > 0) suggestions.push({label:"跟进手上的线索",question:"列出待跟进的线索，帮我确认接下来跟哪一条"});
  if (myPlans > 0) suggestions.push({ label: "准备下次跟进", question: "", kind: "prep" });
  if (myLast) suggestions.push({ label: "回顾上次沟通", question: "", kind: "recap" });
  for (const w of mine.items.slice(0, 2)) suggestions.push({ label: `${w.customerName}：${w.reason.replace(/^「[^」]*」的\S+?/, "")}`, question: `${w.customerName}这边该怎么接上？`, 不记: true });
  /*
    **一个人用的时候，团队类的问句是废话。**

    「这个月谁签得最多」在单人库里答案永远是「就你自己」——点一下，
    烧掉当天三次免费提问里的一次，换回一句他早就知道的话
    （只有开户那 30 次、一台电脑一份，用完不补，见 lib/tenant/credits.ts）。
    这和 0.40 之前注册页写着「送 30 次」是同一类毛病：**界面上说着一句在你这儿不成立的话**。

    判据用现成的 `唯一负责人()`——建档、导入、商机、渠道四处早就在用它决定
    「要不要问负责人」，这里是第五处，口径一致。
    单人那一套问的是「我」：我这周做了什么、谁被我落下了、我手上还剩多少。
  */
  const 兜底: Suggestion[] = 就我一个人
    ? [
        { label: "我这周做了什么？", question: "我这周做了什么" },
        { label: `哪些${b.customer}我很久没碰了？`, question: `哪些${b.customer}我很久没跟进了，该先找谁` },
        { label: "我手上还有哪些单子在谈？", question: "我手上进行中的商机有哪些，加起来多少钱" },
        { label: `各跟进状态各有多少${b.customer}？`, question: `各跟进状态各有多少${b.customer}` },
        { label: "帮我记一次电话", question: "帮我记一次电话沟通" },
      ]
    : [
        { label: `今天谁最需要跟进？`, question: `今天最该跟进的${b.customer}是谁，为什么` },
        外贸订单(b)
          ? { label: "这个月谁的订单最多？", question: "这个月哪个业务员的订单金额最多" }
          : { label: "这个月谁签得最多？", question: "这个月哪个销售的签约金额最多" },
        { label: "哪些商机可能延期？", question: "哪些进行中的商机已经很久没动了，可能延期" },
        { label: `各跟进状态各有多少${b.customer}？`, question: `各跟进状态各有多少${b.customer}` },
        { label: "帮我记一次电话", question: "帮我记一次电话沟通" },
      ];
  suggestions.push(...兜底); // 全交给首页按常问排完再截 6 个（HomeChat）

  return (
    <HomeChat
      会话={对话}
      userName={user.name}
      suggestions={suggestions}
      用户id={user.id}
      context={parts.join("，") + "。"}
      models={models}
      /* 一条业务数据都没有：首页换成一张「开始」卡，不摆信号也不摆指标 */
      自己服务器={自己服务器()}
      去导入={await 去导入(user)} 只看挡话={await 只看挡(user)}
      企业版={企业版()}
      能新建={!新建拦(user, await 权限组织())}
      产品名={标题产品名() ?? undefined}
      空库={学员数 === 0 && 线索数 === 0 && mine.total === 0 && myPlans === 0 && 没做完的待办 === 0}
      待办数={没做完}
      待办到期={待办到期}
      信号={{
        逾期,
        高意向,
        本月签约: 签约合计(本月签约),
        高意向标签: statusLabel(b, "意向较高"),
      }}
    />
  );
}

/** 名字里的手机号按看的人打码（T-1099） */
export default 名字打码页(DashboardPage);
