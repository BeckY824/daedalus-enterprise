"use client";

import BackToList from "@/components/BackToList";
import { useViewAs, 看别人时收 } from "@/components/ViewAsContext";
import { 去掉汇总标 } from "@/lib/enterprise/stats-start-pure";
import { 有值, 空显, 空值符 } from "@/lib/empty-value";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { useNavGo } from "@/lib/nav-pending";
import Link from "next/link";
import { useHoverPrefetch } from "@/lib/prefetch-full";
import { Button, Pagination, Space, Segmented, Tag, Tooltip, Typography, type SelectProps } from "antd";
import { WhyOff } from "@/components/SchemeC";
import { RightOutlined, PlusOutlined, ThunderboltOutlined } from "@/components/icons";
import { PageHead, CustomerLink, UserCell } from "@/components/ui";
import DataList, { type 列 } from "@/components/DataList"; import EmptyState from "@/components/EmptyState";
import ListSearch from "@/components/ListSearch";
import ResetFilters from "@/components/ResetFilters";
import { 搜索时显示的列 } from "@/lib/project/board-search";
import { BoardSlider } from "@/components/BoardScroll";
import { useKanbanMoreCols, 列底再看, 看板搜索无结果, 看板搜到几个 } from "./BoardParts";
import { 分配果标 } from "./AssignResultTag";
import CreatedRangeFilter from "@/components/CreatedRangeFilter";
import PhoneFilter from "@/components/PhoneFilter";
import { useCustomFilters } from "@/components/CustomFilters"; import ProjectQuickChips from "./ProjectQuickChips";
import { useBusiness } from "@/lib/business-client";
import { useLocalPref } from "@/lib/local-pref";
import { useUrlFilters } from "@/lib/url-filters";
import { 列表不问归属ID } from "@/lib/solo";
import { fmtDate, fmtDateTime, 成员选项, type 可选成员, fmtMonthDay } from "@/lib/utils";
import { 截止说法 } from "@/lib/deadline";
import { 下一步时刻, type 存下一步时间 } from "@/components/NextStepTimeButton";
import { 金额, 合计文字 } from "@/lib/currency";
import { 订单展示金额 } from "@/lib/project/order-amount"; import OtherCurrency, { 别币话 } from "@/components/OtherCurrency";
import { 待核旁注, 列头金额说明, 待核角标字, 待核角标说明 } from "@/lib/project/amount-pending-words";
import { 认首页卡, 项目页卡口径 } from "@/lib/project/home-cards";
import { 企业级别, 企业级别说明, 级别选项 } from "@/lib/enterprise/customer-v2";
import { 未分级 } from "@/app/(app)/customers/query-shared";
import { 级别星 } from "@/lib/enterprise/level-stars";
import { 重复咨询来源, 仅记录用来源, 历史成交无合同来源, 来源字 } from "@/lib/project/system-created";
import { 主渠道显示名, 渠道显示名 } from "@/lib/enterprise/channel-main-core";
import { 回公海文案 } from "@/lib/enterprise/recycle-text";
import { 卡片小字, 拆出的流失of, 未填标签, type 项目行, type 看板一列, type 看板卡片 } from "@/lib/project/board";
import { 项目行地址 } from "@/lib/project/customer-detail-href";
import { 换市场视图, 市场视图名, 市场视图参数 } from "@/lib/customers-view-pref";
import { 待分配筛, 待分配筛名, 待分配筛说明, type 待分配数 } from "@/lib/enterprise/await-assign-core";
import { 字典of, 结局叫法, 阶段与进程, 阶段们, 后售培育名, type 阶段, type 阶段字典, type 出口叫法改动 } from "@/lib/project/stage-dict";
import InviteInbox, { type 邀请行, type 申请行 } from "./InviteInbox";
import VerifyInbox, { type 待复核行 } from "./VerifyInbox";
import { 自动分配线索, 撤销自动分配, 分配带走的项目, type 自动分配结果 } from "../leads/assign-actions";
import { useCarryConfirm } from "../customers/useCarryConfirm";
import { AssignLeadModal, AssignedOutButton, useBatchAutoAssign } from "../leads/AssignLead";
import AwaitAssignTodo from "../leads/AwaitAssignTodo";
import { 滚法, 少动 } from "@/lib/reduced-motion";
import { useMotionTheme } from "@/components/MotionTheme";
import CountUp from "@/components/CountUp";
import { 量变形起点, 放变形 } from "./view-morph";
import { 看板要点, 三态标说明, type 三态标 } from "@/lib/enterprise/tri-state-label";
import { 再看一列 } from "../customers/board-actions";
import { 看板查询串, 读看板位置, 写看板位置, 刷新则清, 设看板用户 } from "@/lib/board-more-keep";
import { 再看项目页一列, 项目标签筛选项 } from "./board-actions";
import { 停用选项 } from "@/lib/enterprise/old-options";
import { useNarrow } from "@/lib/roster";
import { useBulkRelease } from "./useBulkRelease";
import { useBulkTransfer } from "./useBulkTransfer";
import { useNewProjectFlow } from "./NewProjectFlow";
import { 项目视图参数 } from "@/lib/enterprise/project-view";
import { 离开项目视图 } from "@/lib/customers-view-pref";
import { showUndo } from "@/components/UndoBar";
import NewMenuButton from "@/components/NewMenuButton";
import { 看板工具位 } from "../customers/board-slot";
import { 动作出错话 } from "@/lib/stale-deploy";
import BatchFilterTag from "@/components/BatchFilterTag";
import FilterSelect from "@/components/FilterSelect";
import { 待认领筛名, 待认领筛选项of } from "@/lib/enterprise/pending-claim-remind-core";
import { 历史待补叫法, 历史待补短叫法, 历史待补提示 } from "@/lib/project/import-history"; import { 记一次使用 } from "@/lib/use-count-client";
import { 等到就闪 } from "@/lib/flash";
import FilterChip from "@/components/kit/FilterChip";
import CopyValue from "@/components/CopyValue";
import { 电话列宽, 电话判断宽 } from "../customers/phone-col-width";


/** 老客户重复咨询（重复咨询第一步）的小标签：列表项目名前、看板卡片第二行，紫色（globals.css .proj-repeat-tag） */
const 只看进度说明 = "已分给销售，只能看进度";
/** 待认领（pending-claim.ts，E-564）的小标：11-17 补建、导入他建、负责人不带销售角色的导入线索、卡着的，客户名下之后没新沟通、没人推进过节点的项目；不算持有。灰色，样式同 重复咨询标 */
const 历史待补标 = <Tag bordered={false} className="proj-repeat-tag" title={`${历史待补叫法}：${历史待补提示}`}><span className="tag-long">{历史待补短叫法}</span><span className="tag-short">补</span></Tag>;
const 待认领标 = <Tag bordered={false} className="proj-repeat-tag" title="待认领：还没人真接手的线索——11-17 补建的、别人导入给你的（原创建人是销售的除外）、负责人没有销售角色的导入线索，以及负责人没有销售角色、建档后一直没再跟进的线索。不算在持有数里；记一条沟通或推进节点就自动不再是待认领。"><span className="tag-long">待认领</span><span className="tag-short">待</span></Tag>;
const 待核角标 = <Tag bordered={false} className="proj-repeat-tag" title={待核角标说明} data-testid="amount-pending-badge">{待核角标字}</Tag>;
const 重复咨询标 = <Tag bordered={false} className="proj-repeat-tag" title="老客户重复咨询：市场成员查号码撞上已有客户另建的线索"><span className="tag-long">重复咨询</span><span className="tag-short">重</span></Tag>;

/** 异常的悬停说明：类别 + 备注 */
function 异常说明(r: 项目行) {
  return [r.exceptionCategory, r.exceptionReason].filter(Boolean).join("：") || undefined;
}

/** 进程那一格：有结局写结局（按字典的叫法，后台改了出口叫法就用改的），异常标红；阶段单独一列（P11），这里只写进程。
 *  11-01：结局和普通进程一样是纯文字，不带框 */
function 节点文字(r: 项目行, 字典: 阶段字典) {
  if (r.result === "异常状态") {
    const 字 = `异常 · ${r.exceptionCategory ?? r.node}`;
    return <Typography.Text type="danger" className="clamp" title={异常说明(r) ?? 字}>{字}</Typography.Text>;
  }
  // 后售培育（P-界面-63）：服务端一页判完带 后售，这里只换叫法
  const 进程 = r.result ? 结局叫法(r.result, 字典) : 阶段与进程(r, 字典, !!r.后售).进程;
  return <span className="clamp" title={进程}>{进程}</span>;
}

/**
 * 项目页（团队版项目模式 1a）：列表和看板两种看法，同一批行、同一组筛选。
 * 看板列头写项目数和按币种分开的金额合计；异常状态的项目留在订单列、卡上红字「异常 · …」。
 *
 * 阶段 = "线索"：企业版「新线索」页（/leads）。只列线索阶段的项目、只有列表，
 * 新建照样走项目向导（落在潜客培育）；转商机之后它就只在「项目」页里了（10-26 用户定的三大阶段）。
 */
/** 定时那枚签能折行（写在组件外，行内样式只减不增：tests/inline-style-cap.test.ts） */
const 定时签样: CSSProperties = { whiteSpace: "normal", marginInlineEnd: 0 };
/** 负责人格的「待分配」（PR3：定时的写「定时 11-20 15:00」，悬停看到点分给谁） */
function 待分配格({ r }: { r: 项目行 }) {
  if (r.定时分配) return <Tag color="orange" style={定时签样} title={`${r.ownerName} 建的，${r.定时分配.时} 到点${r.定时分配.给谁 ? `分给 ${r.定时分配.给谁}` : "自动分配"}（北京时间）`}>定时 {r.定时分配.时}</Tag>;
  return <Tag color="orange" title={`${r.ownerName} 建的，等总管理员、市场管理或销售管理分`}>待分配</Tag>;
}

export default 看别人时收(function ProjectsView({
  新建挡话, 行, 列: 看板, 总数, 页, 每页, 要的页, 排序 = "", 金额可排 = true, users, filters, 汇总名单中, 企业版 = false, 出口叫法, 要下一步 = false, 存下一步, 邀请们 = [], 申请们 = [], 待复核们 = [], 代判还有, 阶段, 线索分配开着 = false, 能自动分配 = false, 没开通自动 = false, 能分公海客户项目 = false, 待分配 = null, 能按号码筛 = false, 待认领提醒开 = false, 能新建 = true, 待交接 = null, 市场 = null, 高亮, 渠道筛选项 = [], 客户页 = false, 基址 = "/projects", 标题, 换回客户列表 = false, 能新建客户 = false, 项目视图 = false, 顶条, 三态点, 每列, 我id, 暂停话们, 待退回异议人,
}: {
  /** 当前登录用户 id（F-075 看板位置记忆的键带它） */
  我id?: string;
  行: 项目行[];
  列: 看板一列[];
  /**
   * 服务端分页（11-11，同客户列表）：总数 = 全部符合条件的条数；页 = 这一页（越界时服务端落到最后一页）；
   * 要的页 = 地址栏上原来的 page，和 页 不一样时把地址栏改成实际的页；排序 = 地址栏 sort（lib/project/list.ts 认项目排序）
   */
  总数: number;
  页: number;
  每页: number;
  要的页?: string;
  排序?: string; 金额可排?: boolean; // 金额可排：金额藏 / 按行遮的人 = false，金额列不给箭头；不给 = 能
  users: 可选成员[];
  暂停话们?: Record<string, string>; 待退回异议人?: Record<string, string[]>;
  /** f：企业版首页指标卡点进来的筛选（lib/project/home-cards.ts），或首页待办「待分配新线索」点进来的 await-assign，页头标出来、能清掉 */
  filters: { keyword: string; ownerId: string; pool: string; recycled: string; f: string; phase: string; node: string; creator?: string; channelId?: string; channelIds?: string; level?: string; projTag?: string; source?: string; createdFrom?: string; createdTo?: string; phone?: string;
    /** 导入批次（11-19，lib/project/import-batch.ts）：数据页卡片点进来带的，页头挂一枚能关掉的标签，不进筛选栏 */
    batch?: string; histTodo?: string;
    /** 渠道页点进来带的口径（stat=1 统计口径 / open=1 只看没结局 / onlyNew=1 排掉补建）：不进筛选栏，随翻页、排序、改筛选回传，页头各挂一枚能去掉的标签 */
    stat?: string; open?: string; onlyNew?: string; dz?: string;
    /** ss=1：数据页点数字进来、启用了数据核算起始时间时带：只列建档在起始时间之后的，条数 = 数据页那个数 */
    ss?: string;
    /** 「待认领」筛选（E-885）：""全部 / "1"待认领 / "14"待认领超 14 天 */
    pc?: string };
  /** 摆不摆「手机号」筛选（电话藏着的人不摆）；不给 = 不摆 */
  能按号码筛?: boolean;
  /** 待认领提醒开关（E-885）：开着才摆筛选里的「待认领超 14 天」；「待认领」不随开关 */
  待认领提醒开?: boolean;
  /** 收窄中的教练从汇总数字点开的名单（list.ts 读项目列表）：只有他挂「从汇总点开的名单」标签 */
  汇总名单中?: true;
  渠道筛选项?: { value: string; label: string }[];
  /** 服务端的 企业版()：结局叫法跟着字典 */
  企业版?: boolean;
  /** 企业版组织规则里改过的出口叫法 */
  出口叫法?: 出口叫法改动;
  /** 企业版开了超时回收：「给老客户开项目」的首条沟通要填下一步时间 */
  要下一步?: boolean;
  /** F-062：能改时把「下一步时间」这一格存回去。不传 = 纯文字 */
  存下一步?: 存下一步时间;
  /** 企业版：等我回的项目组邀请（别的版本是空的） */
  邀请们?: 邀请行[];
  /** 企业版：教练申请入组、等我批的（别的版本是空的） */
  申请们?: 申请行[];
  /** 企业版线索验证：等我复核 / 终验 / 认领的线索（别的版本是空的） */
  待复核们?: 待复核行[]; 代判还有?: boolean;
  /** 企业版「新线索」页：只看线索阶段 */
  阶段?: "线索";
  /** 企业版「线索分配和配额」开着：页头摆「我分出去的」（新线索页；项目页筛到线索阶段时也摆） */
  线索分配开着?: boolean;
  /**
   * 我能分配（总管理员、市场管理）：每行「分配」「自动分配」、勾选后批量自动分配；服务端还会再查一遍。
   * 新线索页一直有；企业版项目页阶段筛到「线索」时也有（11-01 会议 §5：分配入口搬进项目列表），那里不显示配额
   */
  能自动分配?: boolean;
  /** 没开通「自动分配」（付费，T-0577）：只留「分配」，行末和批量都不摆自动分配 */
  没开通自动?: boolean;
  /** 销售管理 / 总管理：客户在客户公海里的项目也摆「分配」（客户连名下公海项目整包给这位销售，P-公海-10）；自动分配照不摆 */
  能分公海客户项目?: boolean;
  /** 新线索页：「待分配新线索 N 条」那一行（11-21，替原来一事一张的黄色大卡；同首页，lib/project/list.ts 数待分配）；没有 / 正筛着它 = null */
  待分配?: 待分配数 | null;
  /** 新线索页摆不摆「新线索」（11-03 D3-7 ④：没设业务角色、只读管理员不摆；服务端向导另拦）。默认摆 */
  能新建?: boolean;
  /** 设了「只看某人」（T-0929）：新建钮灰着写这句 */
  新建挡话?: string;
  /** 企业版：我能处理、名下还有东西没交走的离职成员几位（11-03 B7-2）；null 不摆；0 = 我是谁的直属上级，摆入口不带数 */
  待交接?: number | null;
  /**
   * 企业版市场角色（11-04 P-界面-05 / 08）：默认 9 列、5 列锁定、多一列「验证结果」；市场管理多一个「创建人」筛选。
   * 已分给圈外的（只看进度）列表、看板里看得到，点不进详情。null = 别的角色，照旧
   */
  市场?: { 视角: "市场成员" | "市场管理"; 创建人们: { id: string; name: string }[] } | null;
  /**
   * 地址栏 hl：从进不了的详情页转过来时要指出的那一行（projects/[id]/page.tsx 市场挡，客户 11-05）。
   * 这一屏临时按列表看、那一行闪一下（lib/flash）并滚到它；减弱动态时不滚动画、只留底色
   */
  高亮?: string;
  /**
   * 画在企业版客户页的「看板」视图里（11-12 客户详情合并第 3 批，构想页 C17 / C18 / C4）：只画看板这一块——
   * 页头、「列表 / 看板」、筛选行都是客户页自己的（CustomersView），这里不摆；项目专用的「分配」「我分出去的」「新增项目」放看板工具行；
   * 项目组邀请、线索复核照原样（「我的卡点」11-19 拿掉，只在复盘页「卡点」页签看）；离职交接在客户页页头（C15）。翻页保留地址栏上客户页的筛选
   */
  客户页?: boolean;
  /** 整页画在哪个地址上：筛选、翻页留在这里（X-107：市场角色的客户页 = /customers）；默认 /projects */
  基址?: string;
  /** 页头标题，默认「项目」（市场角色的客户页叫客户） */
  标题?: string;
  /** 市场角色客户页的看板视图（X-107）：筛选行最左摆客户页那颗「客户列表 / 我分出去的」，点「客户列表」回客户列表 */
  换回客户列表?: boolean;
  /** 画在客户页的「项目」视图（/customers?view=projects，T-1214）：只有列表，筛选行最左是客户页那颗「列表 / 看板 / 项目」 */
  项目视图?: boolean;
  /** 市场角色客户页的看板视图：页头「新建 ▾」里摆不摆「新建客户」（同客户页 能新建和领取，没设业务角色、只读管理员不摆） */
  能新建客户?: boolean;
  /** 挂在整页最上面的一条（F-078b：市场角色客户页的「等你确认 / 移交申请中」条，由客户页传进来，不在外面再包一层） */
  顶条?: ReactNode;
  /** 客户页看板、客户三态开着（C5，P-界面-19 ②）：客户 id → 回收状态；沉睡 / 待回收 / 暂缓回收中在卡片客户名后点一个色点。不给 = 不点 */
  三态点?: Record<string, 三态标>;
  /**
   * 看板每列各自取数（11-12，lib/project/list.ts 读项目列表 的 每列）：给了 = 列里的卡片就是这一列最近改过的前 20，
   * 列底「再看 20 个」接着往后取（客户页 customers/board-actions.ts，别处 projects/board-actions.ts），看板底下不摆整页共用的翻页器。
   * 不给 = 照原来整页共用翻页（老调用方 / 测试）
   */
  每列?: Record<string, 看板卡片[]>;
}) {
  const 视图中 = useViewAs();
  /** 客户详情合并（11-12 第 2 批）：企业版看得到客户的，项目在客户详情的项目区里，直接去那儿停在这个项目的页签；客户看不到的照旧进项目详情 */
  const 项目地址 = (r: 看板卡片) => 项目行地址(r, 企业版);
  const router = useRouter();
  /** 去别的页 / 详情：等新页时顶上的条亮（lib/nav-pending.ts） */
  const 去页 = useNavGo();
  /** 看板里点的那张卡：新页没到之前先高亮（.is-going，跳转优化 PR-A 审查补） */
  const [去的卡, set去的卡] = useState<string | null>(null);
  const 预取 = useHoverPrefetch();
  const 问一起转 = useCarryConfirm();
  const 字典 = 字典of(企业版, 出口叫法);
  const b = useBusiness();
  const 新线索 = 阶段 === "线索";
  /*
    D31（设计语言 E2）：项目页「列表 | 看板」挪到筛选行最左、顺序同客户页（原来在页头右上、「看板 | 列表」）；
    阶段、进程同客户页带「挤」：筛选行放不下时收进「更多筛选」（多了一颗切换，1024 宽不折成两排）
  */
  const 切换进筛选 = !新线索 && !客户页 && !换回客户列表;
  // 企业版项目页阶段筛到「线索」：分配入口也摆在这儿（11-01 会议 §5「分配入口搬进项目列表但不看配额」）。
  // 只是多一处入口、不显示配额字样；分不分得出去、配额拦不拦照旧由服务端定
  const 项目页分 = 企业版 && !新线索 && filters.phase === "线索";
  // 线索阶段的项目分给销售（老的 Lead 分配搬过来，见 leads/assign-actions.ts 的 项目 选项）
  const 可分 = (新线索 || 项目页分) && 能自动分配;
  const [分配中, set分配中] = useState<项目行 | null>(null);
  // 企业版项目首页「新增项目」（11-01 用户：「也是弹窗进行。右侧下拉去掉，打开新增的时候给一个选项新客户还是老客户」）：和客户页「新建 ▾」同一份（NewProjectFlow.tsx）
  const 新项目 = useNewProjectFlow();
  const [存的看法, set看法] = useLocalPref<"列表" | "看板">("projects-view", "看板");
  // 带着要指出的那一行来：先按列表看（不改存下的看法），自己切回看板就听他的
  // 全局搜索「看全部」（T-0491）：用户没记过看法时带 vw=list 来，这一次先按列表看，同样不改存下的看法
  const sp = useSearchParams();
  const 线索进来 = 换回客户列表 && filters.phase === "线索"; // 市场角色从线索入口进来：同带高亮，先按列表看，点得回看板
  const 搜索来列表 = sp?.get("vw") === "list";
  const [临时列表, set临时列表] = useState(!!高亮 || 搜索来列表 || 线索进来);
  // 人已在项目页点「看全部」是同路由换查询参数、不重挂：地址变成 vw=list 时也要临时转列表（不改存的看法）
  const 搜索来串 = 搜索来列表 ? sp?.toString() ?? "" : "";
  useEffect(() => { if (搜索来串 || 线索进来) set临时列表(true); }, [搜索来串, 线索进来]);
  const 看法 = 新线索 || 项目视图 || 临时列表 ? "列表" : 客户页 ? "看板" : 存的看法;
  // 看板 ⇄ 列表（原型 pr.view「改后」）：同一批项目从卡片的位置移到行的位置（反过来一样），对不上的淡入（./view-morph.ts，同 ov.view）。
  // 点切换时量下每张卡 / 每一行的位置，新样子画出来那一帧（useLayoutEffect）从旧位置滑过去；
  // 一个都对不上（列表那页没有看板上露着的）或减弱动态：退回原来那样，换上来的整块淡入、轻轻上移落位。第一次进页不动
  const [换过, set换过] = useState(false);
  /** 开始等筛选回包那一下看板上已有的卡（见下面「改筛选 / 翻页等回包」）；回包后不在里面的才依次落位 */
  const [筛前, set筛前] = useState<ReadonlySet<string> | null>(null);
  const 视图包 = useRef<HTMLDivElement>(null);
  const 变形起点 = useRef<Map<string, DOMRect> | null>(null);
  const { 时长: 动效时长 } = useMotionTheme();
  const 换看法 = (v: "列表" | "看板") => {
    const 起 = 少动() ? null : 量变形起点(视图包.current);
    变形起点.current = 起;
    // 换看法重挂回来的卡片走变形 / 整块淡入，不按上一次筛选再一张张落位（筛前 清掉）
    set临时列表(false); set看法(v); set换过(!起?.size); set筛前(null); 记一次使用("proj-view-toggle");
  };
  useLayoutEffect(() => {
    const 起 = 变形起点.current;
    变形起点.current = null;
    if (!起?.size) return;
    // 一个都没对上：整块淡入上移（同没量到时）
    if (!放变形(视图包.current, 起, 动效时长.morph)) set换过(true);
  }, [看法, 动效时长]);
  // 要指出的那一行滚到视口中间（减弱动态时直接跳过去）；只在进来时滚一次，之后翻页、筛选不追着滚
  useEffect(() => {
    if (!高亮) return;
    const 帧 = requestAnimationFrame(() => { document.querySelector(`tr[data-row-key="${CSS.escape(高亮)}"]`)?.scrollIntoView({ block: "center", behavior: 滚法() }); 等到就闪([高亮]); });
    return () => cancelAnimationFrame(帧);
  }, [高亮]);
  // 排序跟筛选一起记在地址栏（sort），翻页、改筛选都带着；每页条数（pageSize）由 翻页 记
  const { f, setF, apply, 翻页: 按筛选翻页, reset, pending: 筛选中 } = useUrlFilters(新线索 ? "/leads" : 基址, { ...filters, sort: 排序 }, 每页, 换回客户列表 ? { [市场视图参数.键]: 市场视图参数.我分出去的 } : 项目视图 ? { [项目视图参数.键]: 项目视图参数.值 } : undefined, 新线索 ? "leads" : 基址 === "/projects" || 项目视图 ? "projects" : undefined);
  // 「项目标签」筛选的候选：第一次点开下拉才取，取过不再取；没取到（出错）下次点开再试
  const [标签项, set标签项] = useState<{ 启用: string[]; 停用: string[] } | null>(null);
  const [标签取中, set标签取中] = useState(false);
  const 取标签项 = () => {
    if (标签项 || 标签取中) return;
    set标签取中(true);
    项目标签筛选项().then((r) => set标签项(r), () => undefined).finally(() => set标签取中(false));
  };
  // 客户页看板视图：筛选是客户页那一行的（地址栏上），翻页只改 page / pageSize，别的照原样带着
  const [翻页中, 开始翻页] = useTransition();
  const 翻页 = 客户页
    ? (p: number, size: number) => {
        const q = new URLSearchParams(window.location.search);
        q.set("page", String(p));
        q.set("pageSize", String(size));
        开始翻页(() => router.push(`/customers?${q}`, { scroll: false }));
      }
    : 按筛选翻页;
  // 客户页看板视图里改条件（临时列表的表头排序）：留在客户页、客户那一行筛选原样带着，回第一页
  const 改条件 = 客户页
    ? (next: Record<string, string>) => {
        const q = new URLSearchParams(window.location.search);
        for (const [k, v] of Object.entries(next)) if (v) q.set(k, v); else q.delete(k);
        q.delete("page");
        开始翻页(() => router.push(q.size ? `/customers?${q}` : "/customers", { scroll: false }));
      }
    : apply;
  const pending = 筛选中 || 翻页中;
  // 要的页越界（删空了最后一页、手改地址栏）：服务端已给了实际那一页，这里只把地址栏改对，不再取一次（同客户列表）
  useEffect(() => {
    // 客户页看板：地址栏的 page 是客户列表的，不归这里改（看板不取列表页时服务端也不给 要的页）
    if (客户页 || 要的页 === undefined || 要的页 === String(页)) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("page") !== 要的页) return;
    url.searchParams.set("page", String(页));
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [页, 要的页, 客户页]);
  // 表头排序：在全部筛选结果里排（服务端），再点一次回到默认（最近改过在前）
  const 排序键: Record<string, string> = { createdAt: "created", expectedDealAt: "deal", node: "node", amount: "amount", level: "level" };
  const 点排序 = (key: string, order: "ascend" | "descend" | null) => {
    const 前 = 排序键[key];
    if (前) 改条件({ sort: order === "ascend" ? `${前}-asc` : order === "descend" ? `${前}-desc` : "" });
  };
  const 序of = (key: string) => (排序 === `${排序键[key]}-asc` ? ("ascend" as const) : 排序 === `${排序键[key]}-desc` ? ("descend" as const) : null);
  const 看板框 = useRef<HTMLDivElement>(null);
  // 每列「再看」追加的卡片（列键 → 追加的行、服务端回的这一列总数）和这几批卡片的三态色点。
  // 记着是给哪一屏看板追加的（源）：筛选、刷新以后服务端给了新的一屏，追加的、加载中的都作废，回到每列前 20
  const 每列取数 = !!每列;
  // 代：第几屏（服务端每给一屏 +1）；回包晚到时比它，旧一屏的不盖新一屏
  type 追加态 = { 源: 看板一列[]; 代: number; 们: Record<string, { 行: 看板卡片[]; 总: number }>; 点: Record<string, 三态标> };
  const [追加原, set追加] = useState<追加态>({ 源: 看板, 代: 0, 们: {}, 点: {} });
  const 追加 = 追加原.源 === 看板 ? 追加原 : { 源: 看板, 代: 0, 们: {}, 点: {} };
  const [取中原, set取中] = useState<{ 源: 看板一列[]; 列: Record<string, boolean> }>({ 源: 看板, 列: {} });
  const 取中列 = 取中原.源 === 看板 ? 取中原.列 : {};
  // 最新的一屏：「再看」的回包晚到（这期间改了筛选、刷新过）时拿它比，不是这一屏的就丢掉，不盖掉新一屏已经展开的
  const 最新 = useRef({ 看板, 代: 0 });
  useEffect(() => { 最新.current = { 看板, 代: 最新.current.代 + 1 }; }, [看板]);
  const 点表 = 三态点 ? { ...三态点, ...追加.点 } : undefined;
  // 原型 pr.more：「再看」接上来的卡片依次滑入、淡亮一下，看得出是刚加的（只亮这一回，id 记着）
  const [刚到, set刚到] = useState<ReadonlySet<string>>(() => new Set());
  // 「再看」没取到：原因写在这一列列底（原型 g.notice：不弹顶部提示），再点一次就清
  const [再看错, set再看错] = useState<Record<string, string>>({});
  async function 再看(c: 看板一列) {
    const 源 = 看板;
    const 代 = 最新.current.代;
    const 已有 = [...c.行, ...(追加.们[c.列]?.行 ?? [])];
    set取中((m) => ({ 源, 列: { ...(m.源 === 源 ? m.列 : {}), [c.列]: true } }));
    set再看错((m) => { const n = { ...m }; delete n[c.列]; return n; });
    try {
      // 客户页看板带客户页那一行筛选（customers/board-actions.ts）；/projects、市场「我分出去的」照项目页的条件（projects/board-actions.ts）
      const r = await (客户页 ? 再看一列 : 再看项目页一列)(看板查询串(window.location.search, 能按号码筛), c.列, 已有.length);
      if (最新.current.看板 !== 源) return;
      if (!r.ok) return void set再看错((m) => ({ ...m, [c.列]: r.error }));
      const 有过 = new Set(已有.map((x) => x.id));
      set刚到((m) => new Set([...m, ...r.行.filter((x) => !有过.has(x.id)).map((x) => x.id)]));
      set追加((前) => {
        // 前 是更新的一屏的（这期间又换过一屏）：不动它；是更早一屏留下的：这一屏从空的起
        if (前.代 > 代) return 前;
        const 基 = 前.源 === 源 ? 前 : { 源, 代, 们: {}, 点: {} };
        const 这列 = [...c.行, ...(基.们[c.列]?.行 ?? [])];
        const 有 = new Set(这列.map((x) => x.id));
        const 新 = r.行.filter((x) => !有.has(x.id));
        // 一张都没取到（别人刚改过、这一列变短了）：按已摆的算到头，按钮收起
        const 总 = 新.length ? r.总 : 这列.length;
        return { 源, 代, 们: { ...基.们, [c.列]: { 行: [...(基.们[c.列]?.行 ?? []), ...新], 总 } }, 点: { ...基.点, ...("三态点" in r ? r.三态点 ?? {} : {}) } };
      });
    } catch (出错) {
      if (最新.current.看板 === 源) set再看错((m) => ({ ...m, [c.列]: 动作出错话(出错, "没取到，请重试") }));
    } finally {
      set取中((m) => (m.源 === 源 ? { 源, 列: { ...m.列, [c.列]: false } } : m));
    }
  }
  /*
    点进详情再返回，看板回到原样（F-075）：每列「再看」展开了多少、页面竖向和看板横向滚到哪，按「路径 + 筛选」记在 sessionStorage（lib/board-more-keep.ts）；
    返回时（这一屏重新挂上）一次取回各列展开的那几张，再把滚动位置放回去。刷新、换筛选不还原。
    还原期间不记滚动（那时页面还没撑到原来的高，记下的是被夹小的值）
  */
  const 位 = useRef({ 多: {} as Record<string, number>, y: 0, x: 0 });
  const 还原中 = useRef(false);
  const 追加最新 = useRef(追加);
  追加最新.current = 追加;
  const 看板最新 = useRef(看板);
  看板最新.current = 看板;
  设看板用户(我id);
  const 记位 = () => {
    if (!每列取数 || 还原中.current) return;
    const 多: Record<string, number> = {};
    for (const [列, v] of Object.entries(追加最新.current.们)) if (v.行.length) 多[列] = v.行.length;
    位.current = { ...位.current, 多 };
    写看板位置(location.pathname, location.search, 位.current);
  };
  /* 看板框在不在：0 个结果时框卸掉，再有结果框是新的，横滚监听要重挂（12-16）。
     客户页的搜索词在客户页那一行（地址栏 keyword），不在项目的 filters 里：词对得上客户但名下没有项目时也走这个空状态 */
  const 地址 = useSearchParams();
  const 搜到几个 = 看板.reduce((n, c) => n + c.数, 0);
  const 看板词 = (客户页 ? 地址?.get("keyword") ?? "" : filters.keyword).trim();
  const 其他筛选在 = 客户页
    ? [...(地址?.entries() ?? [])].some(([k, v]) => !!v && !["keyword", "page", "pageSize", "sort", "sortCurrency", "view", "triState", "new", "hl", "q"].includes(k))
    : Object.entries(filters).some(([k, v]) => k !== "keyword" && !!v);
  const 看板框在 = !(看板词 && 搜到几个 === 0);
  const 上次框在 = useRef(看板框在);
  useEffect(() => {
    // 搜到 0 个又搜到：只是看板框回来了，重挂监听就行，不还原旧位置
    const 只是框回来 = 上次框在.current !== 看板框在;
    上次框在.current = 看板框在;
    if (!每列取数 || 看法 !== "看板") return;
    let 停 = false;
    let 定时: ReturnType<typeof setTimeout> | undefined;
    const 记滚 = () => {
      clearTimeout(定时);
      定时 = setTimeout(() => {
        if (停 || 还原中.current) return;
        位.current = { ...位.current, y: Math.round(window.scrollY), x: Math.round(看板框.current?.scrollLeft ?? 0) };
        记位();
      }, 120);
    };
    window.addEventListener("scroll", 记滚, { passive: true });
    const 框 = 看板框.current;
    框?.addEventListener("scroll", 记滚, { passive: true });
    刷新则清();
    const 存 = 只是框回来 ? null : 读看板位置(location.pathname, location.search);
    const 源 = 看板最新.current;
    if (存) {
      还原中.current = true;
      void (async () => {
        const 取回: Record<string, { 行: 看板卡片[]; 总: number }> = {};
        let 点: Record<string, 三态标> = {};
        try {
          for (const c of 源) {
            const 要 = 存.多[c.列] ?? 0;
            if (!要) continue;
            let 行: 看板卡片[] = [];
            let 总 = c.数;
            while (行.length < 要 && !停) {
              const r = await (客户页 ? 再看一列 : 再看项目页一列)(看板查询串(location.search, 能按号码筛), c.列, c.行.length + 行.length, Math.min(100, 要 - 行.length));
              if (!r.ok || !r.行.length) break;
              行 = [...行, ...r.行];
              总 = r.总;
              if ("三态点" in r && r.三态点) 点 = { ...点, ...r.三态点 };
            }
            if (行.length) 取回[c.列] = { 行, 总 };
          }
          if (停 || 看板最新.current !== 源) return;
          if (Object.keys(取回).length) set追加({ 源, 代: 最新.current.代, 们: 取回, 点 });
        } catch { /* 取不回就留在默认每列前 20，不报错打扰 */ }
        // 等卡片画出来再放滚动位置（两帧：撑高、布局稳）
        await new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())));
        if (!停) {
          if (存.x && 看板框.current) 看板框.current.scrollLeft = 存.x;
          if (存.y) window.scrollTo(0, 存.y);
          位.current = { ...位.current, y: 存.y, x: 存.x };
        }
        还原中.current = false;
        if (!停) 记位();
      })();
    }
    return () => {
      停 = true;
      clearTimeout(定时);
      window.removeEventListener("scroll", 记滚);
      框?.removeEventListener("scroll", 记滚);
      还原中.current = false;
    };
  }, [每列取数, 看法, 客户页, 看板框在]); // eslint-disable-line react-hooks/exhaustive-deps
  // 必须排在上面那个挂载效果之后：同一次挂载里先让它读到存下的位置、置上「还原中」，这里才不会拿空的盖掉
  useEffect(() => { 记位(); }, [追加]); // eslint-disable-line react-hooks/exhaustive-deps
  /*
    搜索时看板只画有结果的列（12-16 Even：搜到的项目在第 5 列，一屏只露 4 列，看着像没搜到）：
    带着已生效的搜索词（项目页 filters.keyword、客户页地址栏 keyword，不是还没提交的输入）时，这一列的总数（c.数，不是已取出的卡数）为 0 的不画，顺序不变；
    没搜词一列不少；只选负责人、阶段等筛选不算
  */
  const 显示列 = useMemo(() => 搜索时显示的列(看板, 看板词), [看板, 看板词]);
  const 只留搜索词 = () => apply(Object.fromEntries(Object.keys(filters).filter((k) => k !== "keyword").map((k) => [k, ""])));
  const 还有列钮 = useRef<HTMLButtonElement>(null);
  const [右边还有, 滑一列, 横向溢出] = useKanbanMoreCols(看板框, 看法 === "看板" ? 显示列 : null, 还有列钮);
  const 全部卡 = new Set<string>();
  for (const c of 看板) for (const r of [...c.行, ...(每列取数 ? (追加.们[c.列]?.行 ?? []) : [])]) 全部卡.add(r.id);
  /*
    改筛选 / 翻页等回包（11-20 看板闪回骨架）：原来一挂起（useUrlFilters 的 startTransition(router.push)）每一列就整列换成两张骨架卡（原型 pr.filter），
    回包后卡片整批重挂、从透明淡入——筛完还是那几张也是「卡片没了 → 骨架 → 又冒出来」，换看法重挂回来的也跟着重放淡入。
    现在卡片原地留着，看板 aria-busy、晚 180ms 才整体变淡（快的回包看不见，globals.css .pipe[aria-busy]）；回来以后还在的不动，
    只有这次新冒出来的依次落位（pipe-card-in）。筛前 = 开始等回包那一下看板上已有的卡；第一次进页、没筛过不排队
  */
  const [上回在等, set上回在等] = useState(pending);
  if (pending !== 上回在等) {
    set上回在等(pending);
    if (pending) set筛前(全部卡);
  }
  // 看板每列的卡片（含「再看」追加的）也算：客户页看板不取列表页（行 是空的），不带上的话有「已不在的成员 / 没人」的卡片也会把负责人藏掉
  const 不问归属 = !f.ownerId && 列表不问归属ID(users, [...行, ...看板.flatMap((c) => c.行), ...Object.values(追加.们).flatMap((x) => x.行)].map((r) => r.ownerId));
  const 线索页 = 新线索 || 线索进来 || (项目视图 && filters.phase === "线索");
  const 在筛 = Object.values(filters).some(Boolean);
  const 只筛阶段 = 线索页 && !Object.entries(filters).some(([k, v]) => v && k !== "phase"); // 页面自带的阶段：一条都没有时写引导，筛选行照留（才改得回来）
  /*
    企业版项目首页：先问新客户还是老客户，都在弹窗里建（新客户走建档向导、先查重）。
    新线索页、团队版项目页：直接弹建档向导，项目开关开着锁住（原 /leads/new、/projects/new 整页，11-15 删了，老链接转到 ?new=1）
  */
  // 企业版全站一个「新建」、同一张表单，不先问新客户还是老客户（T-1214）
  const 新建 = () => void (企业版 ? 新项目.开建档("新建") : 新项目.开建档(新线索 ? "新线索" : "新增项目", "锁开"));
  const 线索空态 = { title: "还没有新线索", hint: `新线索就是还在线索阶段的项目。新建时会一起建好${b.customer}、联系人和第一次沟通，从潜客培育开始。`, primary: 能新建 ? { label: 企业版 ? "新建" : "新线索", onClick: 新建 } : undefined };
  /*
    ?new=1 进来就开（老链接 /leads/new、/projects/new 转过来的，next.config）：等挂上再开，开了把 new 从地址上抹掉，
    刷新、桌面端记住的最后一页不会再弹（同客户页 ?new=1）。客户页看板、不能新建的人不理
  */
  const 地址新建 = useSearchParams()?.get("new") === "1";
  const 带新建 = !客户页 && 能新建 && 地址新建;
  const 开过 = useRef(false);
  useEffect(() => {
    if (!带新建 || 开过.current) return;
    开过.current = true;
    新建();
    const q = new URLSearchParams(window.location.search);
    q.delete("new");
    router.replace(q.size ? `${window.location.pathname}?${q}` : window.location.pathname, { scroll: false });
    // 只认进来那一下：新建、router 每次渲染都是新的，不该再触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [带新建]);
  // 从首页指标卡点进来：页头标题右边挂一枚能关掉的标签，说清现在只看哪一批
  const 卡 = 认首页卡(filters.f);
  const 卡标 = 卡 ? (
    <FilterChip className="proj-card-filter" title={项目页卡口径(卡).说明} 清掉={() => apply({ f: "" })} 清掉话={`清掉「${项目页卡口径(卡).名}」筛选`}>
      <span className="proj-card-filter-t">只看：{项目页卡口径(卡).名}</span>
    </FilterChip>
  ) : filters.f === 待分配筛 ? (
    // 首页待办「待分配新线索」点进来（11-21）：同一枚能关掉的标签，行数 = 首页那一行的条数
    <FilterChip className="proj-card-filter" title={待分配筛说明} 清掉={() => apply({ f: "" })} 清掉话={`清掉「${待分配筛名}」筛选`}>
      <span className="proj-card-filter-t">只看：{待分配筛名}</span>
    </FilterChip>
  ) : undefined;
  // 从数据页按导入批次点进来：同样挂一枚能关掉的标签，说清只看 / 排掉了哪一批
  // 渠道页漏斗点进来带的一批渠道（F-073）：页头一枚能关的标签，不进筛选栏
  const 渠道们数 = filters.channelIds ? filters.channelIds.split(",").filter(Boolean).length : 0;
  const 渠道们标 = 渠道们数 > 1 ? (
    <FilterChip className="batch-filter-tag" 清掉={() => apply({ channelIds: "" })} 清掉话="清掉渠道筛选">
      <span className="batch-filter-t" aria-label={`来自渠道页当前筛选的 ${渠道们数} 个渠道`}>只看：渠道 {渠道们数} 个（渠道页筛选）</span>
    </FilterChip>
  ) : undefined;
  const 批标 = filters.batch ? <BatchFilterTag batch={filters.batch} 清掉={() => apply({ batch: "" })} /> : undefined;
  // 历史沟通待补筛（histTodo=1）：和批次标签各自成枚，两个筛同时在时都显示
  const 待补筛标 = filters.histTodo ? (
    <FilterChip className="batch-filter-tag" 清掉={() => apply({ histTodo: "" })} 清掉话={`去掉「${历史待补叫法}」`}><span className="batch-filter-t" title={历史待补提示}>只看：{历史待补叫法}</span></FilterChip>
  ) : undefined;
  const 口径标 = (键: "stat" | "open" | "onlyNew" | "ss", 字: string, 说明: string, 值 = "1", 前缀 = "只看：", 读屏名 = 字) => filters[键] === 值 ? (
    <FilterChip key={键} className="batch-filter-tag" 清掉={() => apply({ [键]: "" })} 清掉话={`去掉「${读屏名}」`}>
      <Tooltip title={说明}><span className="batch-filter-t" tabIndex={0}>{前缀}{字}</span></Tooltip>
    </FilterChip>
  ) : undefined;
  const 口径们标 = [
    口径标("stat", "仅统计口径", "和渠道页统计同一口径：排掉不进统计的和还在走的待认领，条数 = 渠道页漏斗上的「列表 N」"),
    口径标("stat", "在跟（不含待认领）", "和复盘「在跟项目」那一格同一口径：还在推的，待认领的不算，条数 = 那一格上的数", "2"),
    口径标("open", "没结局的", "只列还没有结局的项目，条数和渠道页一致", "1", "只看：", "只看没结局的"),
    口径标("onlyNew", "补建项目", "按创建时间筛时排掉补建的项目", "1", "不含：", "不含补建项目"),
    汇总名单中 ? (
      <FilterChip key="dz" className="batch-filter-tag" 清掉={() => apply(去掉汇总标(filters))} 清掉话="去掉「从汇总点开的名单」">
        <Tooltip title="从数据页 / 首页的汇总数字点开的名单，行数和汇总数一致；关掉回到普通项目列表"><span className="batch-filter-t" tabIndex={0}>只看：从汇总点开的名单</span></Tooltip>
      </FilterChip>
    ) : undefined,
    口径标("ss", "数据核算起始时间之后", "和数据页、渠道页、首页「本月新增」同一口径：建档在「数据核算起始时间」之前的项目不列，条数 = 那边的数"),
  ].filter(Boolean);
  // 看不到的客户不给客户名（page.tsx 露客户）：在公海的领了再看；不在公海的（比如组员）领不了，不写「领取」（11-03 B6-1）
  const 领了再看 = (r: { pooled: boolean }) => (r.pooled ? "领取后可见" : "无权查看");

  const 分给了 = (r: Extract<自动分配结果, { ok: true }>) => (项目页分 ? `已分给 ${r.接手人}` : `已分给 ${r.接手人}（本月已分 ${r.已分}${r.不显配额 ? "" : ` / 配额 ${r.配额 ?? "不限"}`}）`);
  // 页头 / 客户页看板筛选行那颗只带路的「分配」去掉（原型 pr.guide，11-15）：分配入口在列表每行末尾和勾选后的「自动分配」

  // 分配结果原地写在这一行（原型 pr.autoone / pr.autobatch / pr.assign，11-15）：分给谁，或没分的原因；不再弹清单、不靠转瞬即逝的提示
  type 分配果 = { ok: true; 接手人: string; 为什么?: string } | { ok: false; error: string };
  const [分配果们, set分配果们] = useState<Record<string, 分配果>>({});
  const 记果 = (们: Record<string, 分配果>) => set分配果们((m) => ({ ...m, ...们 }));
  const 去果 = (id: string) => set分配果们((m) => { const n = { ...m }; delete n[id]; return n; });

  async function 自动分(r: 项目行) {
    try {
      // P-转-07：同批量，客户名下有同事的项目先列出来
      if (!(await 问一起转(() => 分配带走的项目([r.id])))) return;
      // 原负责人 = 这一行看到的负责人（乐观锁）：别人先分走了回「已被分配」，不覆盖
      const res = await 自动分配线索(r.id, { 项目: true, 原负责人: r.ownerId, ...(r.待分配 ? { 原待分配: true } : {}) });
      // 挑不到人 / 暂不分配：不是出错，留在新线索等手动指派——原因写在这一行
      if (!res.ok) return void 记果({ [r.id]: { ok: false, error: res.error } });
      记果({ [r.id]: { ok: true, 接手人: res.接手人, 为什么: res.为什么 } });
      // 8 秒内可撤销（原型 pr.autoone，P-界面-40）：撤销 = 整批还原（P-撤销-01）——负责人、待分配标记、提醒和卡点认领、
      // 市场转销售连带过去的客户和活、分配记录都还回去（服务端按 还原单 核对留痕，leads/assign-actions.ts 撤销自动分配）。
      // 撤成了这一行的结果收起、列表刷新；被挡（又改过、过了时限、原负责人停用）撤销条原地写原因
      const 还原 = res.还原;
      if (还原) {
        showUndo({
          话: `「${r.name}」${分给了(res)}`,
          撤销: async () => {
            const x = await 撤销自动分配(r.id, 还原);
            if (x.ok) {
              去果(r.id);
              router.refresh();
            }
            return x;
          },
        });
      }
      router.refresh();
    } catch (出错) {
      记果({ [r.id]: { ok: false, error: 动作出错话(出错, "没分成，请稍后再试") } });
    }
  }

  const 批量自动分 = useBatchAutoAssign(分给了, {
    项目: true,
    写进行里: (们) => 记果(Object.fromEntries(们.map((x) => [x.leadId, x.ok ? { ok: true as const, 接手人: x.随客户 ? `${x.接手人}（随客户）` : x.接手人, 为什么: x.为什么 } : { ok: false as const, error: x.error }]))),
  });

  // 单格没填（含导入占位的 "-"）一律写「—」（11-01 用户定，lib/empty-value.ts）
  const 无 = <span style={{ color: "var(--empty-fg)" }}>{空值符}</span>;
  // 行末「分配」「自动分配」的按钮款：L-B 定的行内款 .row-act（D09）
  const 行钮 = { className: "row-act", size: "small" } as const;
  // 企业版默认只摆 7 列（项目、客户、进程、下一步时间、金额、负责人、回公海日），其余收在「列」里（默认: false）；1366 宽不横向滚
  const 收起 = 企业版 ? { 默认: false } : {};
  // 联系电话（T-1760）：只在「项目」视图和新线索页；号码服务端已打码，带 * 的 CopyValue 不给复制键
  const 摆电话 = 项目视图 || 新线索;
  const 电话宽 = 电话列宽(行.map((r) => r.phone));
  const 普通列表: 列<项目行>[] = [
    // 常驻：第一列是「这一行是谁」，钉左边、表格按列宽排；不钉的话长客户名、长负责人名把它和「进程」挤成两个字一行
    // 项目名整段显示、放不下折行（10-30 用户：「要显示完整」，原来两行截断）；企业版每格一行、放不下省略号悬停看全（11-01 会议 §11，DataList 单行）
    // 老客户重复咨询（重复咨询第一步）：项目名前一枚小标签「重复咨询」，悬停说清来历；名字照旧放不下省略号
    // 只看进度（已分给销售、点不进详情）：名字悬停说明 + 行尾小字「只看进度」（手机没有悬停，小字就是提示），不靠颜色；小标照常带
    // T-1627：名字打头、小标跟在后面，各行名字左边对齐；这一页有带小标的就放宽，两枚小标时名字也剩得下几个字
    { title: "项目", dataIndex: "name", ...(行.some((r) => r.只看进度 || r.重复咨询 || r.待认领 || r.历史待补) ? { width: 240, 最小宽: 206 } : { width: 170, 最小宽: 160 }), 常驻: true, render: (v: string, r: 项目行) => (r.只看进度 || r.重复咨询 || r.待认领 || r.历史待补
      ? <span className="proj-name-tagged"><span className="fulltext" title={r.只看进度 ? `${v}：${只看进度说明}` : v}>{v}</span>{r.重复咨询 && 重复咨询标}{r.待认领 && 待认领标}{r.历史待补 && 历史待补标}{r.只看进度 && <span className="proj-ro-note" title={只看进度说明}>只看进度</span>}</span>
      : <span className="fulltext" title={v}>{v}</span>) },
    ...(摆电话 ? [{ title: "联系电话", key: "phone", width: 电话宽, 最小宽: 电话宽, 判断宽: 电话判断宽, render: (_: unknown, r: 项目行) => (r.phone ? <CopyValue 叫法="电话" value={r.phone} /> : 无) }] : []),
    { title: b.customer, key: "customer", width: 160, 最小宽: 148, render: (_, r) => (r.customerName == null ? <span style={{ color: "var(--text-muted)" }}>{领了再看(r)}</span> : <CustomerLink id={r.进不了客户详情 ? null : r.customerId} name={r.customerName} />) },
    // P11：阶段、进程分两列；新线索页全是线索阶段，不摆阶段列
    ...(新线索 ? [] : [{ title: "阶段", key: "phase", width: 72, ...收起, render: (_: unknown, r: 项目行) => 阶段与进程(r, 字典).阶段 }]),
    { title: "进程", key: "node", width: 130, 最小宽: 104, sorter: true, sortOrder: 序of("node"), render: (_, r) => <>{节点文字(r, 字典)}{!企业版 && r.即将回收 && <> <将收标 日={r.即将回收} /></>}</> },
    ...(企业版 ? [{ title: "下一步时间", key: "nextStepAt", width: 168, 最小宽: 158, render: (_: unknown, r: 项目行) => {
      if (r.能改下一步 && 存下一步) return <下一步时刻 projectId={r.id} 墙钟={r.下一步墙钟 ?? null} 能改 存={存下一步} />;
      // 没墙钟的老夹具仍只出月日；有墙钟才换成「逾期 / 今天 / 明天」那种说法，悬停看完整时刻
      if (r.下一步墙钟) return <span className="fulltext" title={fmtDateTime(r.下一步墙钟)}>{截止说法(r.下一步墙钟)}</span>;
      return r.下一步时间 ? fmtMonthDay(r.下一步时间) : 无;
    } }] : []),
    // 金额独占一行、右边对齐；「待核」和「另有 X 币种」写在下面一行小字，不和数字抢地方（T-1627）
    { title: "金额", key: "amount", width: 124, 最小宽: 118, align: "right", ...(金额可排 ? { sorter: true, sortOrder: 序of("amount") } : {}), render: (_, r) => { if (r.创建人只读 || r.金额遮) return "—"; const 钱 = 订单展示金额(r); return <><span className="proj-amt">{金额(钱.数, 钱.币种)}</span>{r.amountPending && <span className="proj-amt-note">{待核角标}</span>}<OtherCurrency 别币={r.别币} /></>; } },
    // 企业版项目公海：被收回过几次（放回、超时回收都算）
    // 企业版（10-29 P6）：预计成交日期（能排，没填的总在最后）、已立项几天、渠道（项目没选跟客户的渠道走；P-渠道-01 列里只显示主渠道，悬停看全称）
    // P11 定稿 -2 版：项目级别显示成实心星（S 4 颗 … C 1 颗），悬停看档名；没分级的是 —
    ...(企业版 ? [
      { title: "级别", key: "level", width: 72, 默认: false, sorter: true, sortOrder: 序of("level"), render: (_: unknown, r: 项目行) => { const 档 = 企业级别(r.level); return 档 ? <span title={企业级别说明[档]} aria-label={企业级别说明[档]} className={`cust-level cust-level-${档}`}>{级别星(档, false)}</span> : 无; } },
      // 项目标签（F-项目-14）：和级别各一列、各自填；默认收在「列」里，放不下「…」悬停看全文
      { title: "项目标签", key: "projTag", width: 110, 默认: false, render: (_: unknown, r: 项目行) => (有值(r.项目标签) ? <span className="fulltext" title={r.项目标签!}>{r.项目标签}</span> : 无) },
      // 备货状态、物流状态、物流单号（迁移 154，客户 11-19）：默认收在「列」里，放不下「…」悬停看全文
      { title: "备货状态", key: "stockStatus", width: 90, 默认: false, render: (_: unknown, r: 项目行) => (有值(r.备货状态) ? <span className="fulltext" title={r.备货状态!}>{r.备货状态}</span> : 无) },
      { title: "物流状态", key: "logisticsStatus", width: 90, 默认: false, render: (_: unknown, r: 项目行) => (有值(r.物流状态) ? <span className="fulltext" title={r.物流状态!}>{r.物流状态}</span> : 无) },
      { title: "物流单号", key: "trackingNo", width: 140, 默认: false, render: (_: unknown, r: 项目行) => (有值(r.物流单号) ? <span className="fulltext" title={r.物流单号!}>{r.物流单号}</span> : 无) },
      // 指定回复时间（11-17）：默认收在「列」里（1366 宽不横滚），新线索页、项目页都能勾出来；服务端排好的北京时间
      { title: "指定回复", key: "replyAt", width: 150, 默认: false, render: (_: unknown, r: 项目行) => (有值(r.指定回复) ? <span className="nowrap" title={r.指定回复!}>{r.指定回复}</span> : 无) },
      { title: "预计成交日期", key: "expectedDealAt", width: 130, 默认: false, sorter: true, sortOrder: 序of("expectedDealAt"), render: (_: unknown, r: 项目行) => (有值(r.expectedDealAt) ? r.expectedDealAt : 无) },
      { title: "已立项", key: "age", width: 80, 默认: false, align: "right" as const, render: (_: unknown, r: 项目行) => (r.已立项天数 === undefined ? null : `${r.已立项天数} 天`) },
      { title: "渠道", key: "source", width: 130, 默认: false, render: (_: unknown, r: 项目行) => (有值(r.项目来源) ? <span className="fulltext" title={渠道显示名(r.项目来源)}>{主渠道显示名(r.项目来源)}</span> : 无) },
      // 创建时间（11-11 渠道负责人要按入库时间分线索）：默认收在「列」里，点表头在全部筛选结果里排（服务端 sort=created-asc / created-desc）
      { title: "创建时间", key: "createdAt", width: 116, 默认: false, sorter: true, sortOrder: 序of("createdAt"), render: (_: unknown, r: 项目行) => (r.createdAt ? <span className="nowrap">{fmtDate(r.createdAt)}</span> : 无) },
    ] : []),
    ...(企业版 && filters.pool === "1" ? [{ title: "收回次数", key: "recycled", width: 90, 默认: false, align: "right" as const, render: (_: unknown, r: 项目行) => r.收回次数 ?? 0 }] : []),
    ...(不问归属 ? [] : [{ title: "负责人", key: "owner", width: 110, render: (_: unknown, r: 项目行) => (r.pooled ? <Tag title={`原负责人 ${r.ownerName}`}>在公海</Tag> : r.待分配 ? <待分配格 r={r} /> : <UserCell name={r.ownerName} />) }]),
    // 回公海日：明天（或今天）就回的直接写「明天回公海（11-06）」，再往后只写日期；不会收的（已结束、在订单阶段、在公海）是 —
    ...(企业版 ? [{ title: "回公海日", key: "recycleAt", width: 行.some((r) => r.即将回收) ? 170 : 112, /* 有「明天回公海（日期）」那种长的才放宽 */ render: (_: unknown, r: 项目行) => (r.即将回收 ? <将收标 日={r.即将回收} /> : r.回收日 ? fmtMonthDay(r.回收日) : 无) }] : []),
    { title: "最近更新", key: "updatedAt", width: 116, ...收起, render: (_, r) => fmtDate(r.updatedAt) },
    // 已线索流失的不再分（服务端也拦）；两颗带字的键（规则 D）
    ...(可分 ? [{
      title: "", key: "act", 常驻: true, fixed: "right" as const, align: "right" as const,
      // 这一页没有一行摆两颗键、也还没分出结果时收窄，省下的地方归项目名（T-1109）
      width: Object.keys(分配果们).length || (!没开通自动 && 行.some((r) => !r.result && !r.客户在公海 && !r.虚线只读 && !(r.已分给销售) && !(r.pooled && !能分公海客户项目))) ? 150 : 84,
      // 客户公海里的项目跟客户走，不单独分（线索公海的 pooled 也是真，所以不看 pooled；服务端也拦）；
      // 例外：销售管理 / 总管理能「分配」，客户整包出公海（P-公海-10），不摆自动分配。
      // 线索公海的行（客户不在公海）：服务端按「能管公海」拦（P-转-02），市场管理这类管不了公海的不摆两颗键（审核 11-18 分配 P0-3 界面余项）
      // 两颗用 L-B 定的行内款 .row-act（D09，设计语言 E3 · 新线索）——蓝字、不带框、悬停浅蓝底，和公海「领取」、渠道「录投入」一个样；
      // 谁看得见、点了做什么都不变
      render: (_: unknown, r: 项目行) => (分配果们[r.id] ? <分配果标 果={分配果们[r.id]} /> : r.result ? null : r.客户在公海 ? (能分公海客户项目 ? (
        <Button aria-label={`分配 ${r.name}`} {...行钮} onClick={() => set分配中(r)}>分配</Button>
      ) : null) : r.pooled && !能分公海客户项目 ? null : r.虚线只读 ? (
        // 虚线上级只读（E-1226 二）：转让、改派、自动分配一律不给，按钮置灰写原因（服务端同样拦；新线索页和项目页筛线索都一样）
        <WhyOff why={r.虚线只读}><Button aria-label={`${r.已分给销售 ? "改派" : "分配"} ${r.name}（虚线上级只读）`} {...行钮} disabled>{r.已分给销售 ? "改派" : "分配"}</Button></WhyOff>
      ) : r.已分给销售 ? (r.能转让 ? null : (
        // 已分给销售的行：能转让项目的人去详情转让，收掉按钮；转不了的（市场管理、不是直属上级的销售管理）保留单条指定，叫「改派」，不摆自动分配（服务端一直允许单条改派）
        <Button aria-label={`改派 ${r.name}`} {...行钮} onClick={() => set分配中(r)}>改派</Button>
      )) : (
        <Space size={2}>
          <Button aria-label={`分配 ${r.name}`} {...行钮} onClick={() => set分配中(r)}>分配</Button>
          {!没开通自动 && <Button aria-label={`自动分配 ${r.name}`} {...行钮} onClick={() => void 自动分(r)}>自动分配</Button>}
        </Space>
      )),
    }] : []),
  ];
  // 市场角色的项目页（P-界面-05 / 08）：默认 项目、客户、阶段、进程、验证结果、负责人、金额、渠道、最近更新；
  // 项目、阶段、进程、验证结果、负责人锁定（列设置里灰着勾上），其余照旧收在「列」里。新线索页照原来的列
  const 市场列 = 企业版 && !!市场 && !新线索;
  const 键of = (c: 列<项目行>) => String(c.key ?? c.dataIndex);
  const 找列 = (k: string) => 普通列表.find((c) => 键of(c) === k);
  // 从线索入口进来的（线索进来），照原新线索页把「下一步时间」「回公海日」也摆出来；这两列在这个入口另记一份键（存键），
  // 在这儿收过的以自己的为准，在别的入口动列设置也不把它们带出去
  const 线索摆 = new Set(线索进来 ? ["nextStepAt", "recycleAt"] : []);
  // 原新线索页本来就不摆阶段（全是线索）、渠道、最近更新：这个入口默认收着，要看在「列」里勾；同样另记一份键
  const 线索收 = new Set(线索进来 ? ["phase", "source", "updatedAt"] : []);
  const 市场默认 = ["name", "phone", "customer", "phase", "node", "nextStepAt", "verify", "owner", "recycleAt", "amount", "source", "updatedAt"].filter((k) => !线索收.has(k) && (线索摆.has(k) || (k !== "nextStepAt" && k !== "recycleAt")));
  const 市场锁定 = new Set(["name", "phase", "node", "verify", "owner"]);
  // 判无效的写「叫法 · 原因」一行放不下就省略，悬停看每一步谁、哪天、判了什么（客户 11-05（X-09），lib/project/list.ts 读验证痕们）
  const 验证列: 列<项目行> = { title: "验证结果", key: "verify", width: 120, render: (_, r) => (有值(r.验证结果) ? <span className="fulltext" title={r.验证全文 || r.验证结果}>{r.验证结果}</span> : 无) };
  const 负责人列: 列<项目行> = { title: "负责人", key: "owner", width: 110, render: (_, r) => (r.待分配 ? <待分配格 r={r} /> : <UserCell name={r.ownerName} />) };
  const 列表: 列<项目行>[] = 市场列
    ? [
        ...市场默认.map((k) => (k === "verify" ? 验证列 : k === "owner" ? 负责人列 : 找列(k))).filter((c): c is 列<项目行> => !!c),
        ...普通列表.filter((c) => !市场默认.includes(键of(c))).map((c) => ({ ...c, 默认: false })),
      ].map((c) => {
        const k = 键of(c);
        return 市场默认.includes(k) ? { ...c, 默认: true, ...(市场锁定.has(k) ? { 锁定: true } : {}), ...(线索摆.has(k) ? { 存键: `${k}Lead` } : {}) } : 线索收.has(k) ? { ...c, 存键: `${k}Lead` } : c;
      })
    : 普通列表;

  // 进程下拉：选了阶段只列这一阶段的节点 + 没走成的出口（线索流失 / 丢单 / 异常状态；成功交付也算结局列上）；没选阶段按阶段分组。
  // 新线索页只有线索阶段。值：节点名 / 结局值（服务端 阶段进程条件 认），显示用字典的叫法
  const 进程组 = (s: 阶段) => ({
    label: s,
    options: [
      // 后售培育（P-界面-63）：紧跟潜客培育多一项，值就是「后售培育」（服务端 阶段进程条件 翻成条件；选潜客培育排掉后售的）
      ...字典.节点们[s].flatMap((n) => [{ value: n, label: n }, ...(企业版 && n === "潜客培育" ? [{ value: 后售培育名, label: 后售培育名 }] : [])]),
      ...字典.出口们[s].flatMap((o) => (o.结局 ? [{ value: o.结局, label: o.叫法 }] : [])),
    ],
  });
  const 进程选项: SelectProps["options"] = 新线索 ? 进程组("线索").options : f.phase ? 进程组(f.phase as 阶段).options : 阶段们.map(进程组);
  // 自定义筛选（11-06）：默认摆的和原来一样，「渠道」「级别」收在更多筛选；新线索页只摆默认的，不给自定义
  const { 外露: 筛选外露, 更多按钮: 更多筛选按钮 } = useCustomFilters(
    "projects",
    [
      ...(!不问归属
        ? [{
            键: "ownerId", 名: "负责人", 宽: 126, 默认外露: true, 有值: !!f.ownerId,
            渲染: (style: CSSProperties) => (
              <FilterSelect style={style} aria-label="负责人" placeholder="全部成员" allowClear value={f.ownerId || undefined} onChange={(v) => apply({ ownerId: v ?? "" })} options={成员选项(users)} />
            ),
          }]
        : []),
      ...(市场?.视角 === "市场管理"
        ? [{
            键: "creator", 名: "创建人", 宽: 126, 默认外露: true, 有值: !!f.creator,
            渲染: (style: CSSProperties) => (
              <FilterSelect style={style} aria-label="创建人" placeholder="全部创建人" allowClear value={f.creator || undefined} onChange={(v?: string) => apply({ creator: v ?? "" })} options={市场.创建人们.map((u) => ({ value: u.id, label: u.name }))} popupMatchSelectWidth={false} />
            ),
          }]
        : []),
      ...(!新线索
        ? [{
            // 市场管理的客户页（我分出去的）：阶段 / 进程同客户页带「挤」——一行放不下先收进「更多筛选」，手机上一律收（设计语言 L-A · L-新5 / D06）
            键: "phase", 名: "阶段", 宽: 110, 默认外露: true, 挤: 换回客户列表 || 切换进筛选, 有值: !!f.phase,
            渲染: (style: CSSProperties) => (
              <FilterSelect style={style} aria-label="阶段" value={f.phase || ""} onChange={(v: string) => apply({ phase: v, node: "" })} options={[{ value: "", label: "全部阶段" }, ...阶段们.map((s) => ({ value: s, label: s }))]} />
            ),
          }]
        : []),
      {
        键: "node", 名: "进程", 宽: 130, 默认外露: true, 挤: 换回客户列表 || 切换进筛选, 有值: !!f.node,
        渲染: (style: CSSProperties) => (
          <FilterSelect style={style} aria-label="进程" placeholder="全部进程" allowClear value={f.node || undefined} onChange={(v?: string | null) => apply({ node: v ?? "" })} options={进程选项} popupMatchSelectWidth={false} />
        ),
      },
      // 待认领（E-885）：企业版项目页（/projects）默认外露，新线索页、客户页看板、市场客户页筛选行已满不摆（地址栏 pc 照样认）；一行放不下先收进「更多筛选」；选项 全部 / 待认领 / 待认领超 14 天，地址栏 pc=1 / pc=14；可见范围沿用项目页（销售看自己的，销售管理看自己和下属的）
      ...(企业版 && 切换进筛选
        ? [{
            键: "pc", 名: 待认领筛名, 宽: 150, 默认外露: true, 挤: true, 有值: !!f.pc,
            渲染: (style: CSSProperties) => (
              <FilterSelect style={style} aria-label={待认领筛名} value={f.pc || ""} onChange={(v: string) => apply({ pc: v })} options={待认领筛选项of(待认领提醒开).map((o) => ({ ...o }))} popupMatchSelectWidth={false} />
            ),
          }]
        : []),
      /* 企业版公海只有一处（左栏「公海」，/pool）：这里不再摆「项目公海」筛选，只给一条去那儿的路 */
      ...(!企业版
        ? [{
            键: "pool", 名: "线索公海", 宽: 120, 默认外露: true, 有值: !!f.pool,
            渲染: (style: CSSProperties) => (
              <FilterSelect style={style} aria-label="线索公海" value={f.pool || ""} onChange={(v: string) => apply({ pool: v, recycled: "" })} options={[{ value: "", label: "全部项目" }, { value: "1", label: "线索公海" }]} />
            ),
          }]
        : []),
      ...(企业版 && !新线索
        ? [
            {
              键: "channelId", 名: "渠道", 宽: 150, 默认外露: false, 有值: !!f.channelId,
              渲染: (style: CSSProperties) => (
                <FilterSelect style={style} aria-label="渠道" placeholder="全部渠道" allowClear showSearch value={f.channelId || undefined} onChange={(v?: string) => apply({ channelId: v ?? "" })} options={渠道筛选项} popupMatchSelectWidth={false} />
              ),
            },
            ...(能按号码筛 ? [{
              // 手机号（11-11）：项目的客户号码（客户电话、WhatsApp、联系人手机）对得上的，和客户列表「手机号」同一套比法
              键: "phone", 名: "手机号", 宽: 160, 默认外露: false, 有值: !!f.phone,
              渲染: (style: CSSProperties) => <PhoneFilter style={style} value={f.phone ?? ""} 改={(v) => apply({ phone: v })} />,
            }] : []),
            {
              // 创建时间（11-11）：默认收着，渠道页点数字进来要按入库时间分时在「更多筛选」里挑
              键: "created", 名: "创建时间", 宽: 240, 默认外露: false, 有值: !!(f.createdFrom || f.createdTo),
              渲染: (style: CSSProperties) => (
                <CreatedRangeFilter style={style} from={f.createdFrom ?? ""} to={f.createdTo ?? ""} 改={(v) => apply(v)} />
              ),
            },
            {
              键: "level", 名: "级别", 宽: 120, 默认外露: false, 有值: !!f.level,
              渲染: (style: CSSProperties) => (
                <FilterSelect style={style} aria-label="级别" placeholder="全部级别" allowClear value={f.level || undefined} onChange={(v?: string) => apply({ level: v ?? "" })} options={[...级别选项(), { value: 未分级, label: 未分级 }]} popupMatchSelectWidth={false} />
              ),
            },
            {
              // 项目标签（F-项目-14）：和级别各筛各的；「未填」= 标签空着的。候选点开下拉才取（首屏不多一句查询），取到之前只摆已选的那项
              // 能打字搜（F-050）一律开着：点开那一刻候选还没取到，按个数定会在打开中途才冒出输入框
              键: "projTag", 名: "项目标签", 宽: 140, 默认外露: false, 有值: !!f.projTag,
              渲染: (style: CSSProperties) => (
                <FilterSelect style={style} aria-label="项目标签" placeholder="全部标签" allowClear showSearch value={f.projTag || undefined} onChange={(v?: string) => apply({ projTag: v ?? "" })}
                  loading={标签取中} onOpenChange={(开) => { if (开) 取标签项(); }}
                  options={[...(标签项?.启用 ?? (f.projTag && f.projTag !== 未填标签 ? [f.projTag] : [])).map((x) => ({ value: x, label: x })), ...(标签项?.停用 ?? []).map(停用选项), { value: 未填标签, label: "未填" }]} popupMatchSelectWidth={false} />
              ),
            },
            {
              // 数据来源（客户 E-218「检索、统计、复盘都读字段」）：只看「老客户重复咨询」的线索，读 Project.source，不认项目名
              键: "source", 名: "数据来源", 宽: 150, 默认外露: false, 有值: !!f.source,
              渲染: (style: CSSProperties) => (
                <FilterSelect style={style} aria-label="数据来源" placeholder="全部来源" allowClear value={f.source || undefined} onChange={(v?: string) => apply({ source: v ?? "" })}
                  options={[重复咨询来源, 仅记录用来源, 历史成交无合同来源].map((v) => ({ value: v, label: 来源字(v) }))} popupMatchSelectWidth={false} />
              ),
            },
          ]
        : []),
    ],
    { 停用: 新线索 },
  );
  /*
    市场管理的客户页（我分出去的）：页头和客户页同序（设计语言 L-A · L-新3 / D31）——「列表 | 看板」照客户页的先后，
    离职交接排在主按钮左边，「新建 ▾」固定最右（原来离职交接在最左、切换是「看板 | 列表」）。谁看得见不变；项目页照原样
  */
  const 市场同序 = 换回客户列表;
  const 看法钮 = <Segmented<"列表" | "看板"> key="view" aria-label="列表 / 看板" options={市场同序 || 切换进筛选 ? ["列表", "看板"] : ["看板", "列表"]} value={看法} onChange={换看法} />;
  /* 市场角色客户页的「我分出去的」视图（X-107）：和客户页同一颗切换、同一个位置——筛选行最左（11-12 用户：「列表｜看板 放到和筛选栏一行，最左边」），
     点「客户列表」记下并回客户列表。页头那颗「看板 / 列表」是原项目页自己的（这一视图内部两种形态），照原样留着；两颗字不一样，免得看成一回事 */
  const 换回切换 = 换回客户列表 ? (
    <div className="list-view-seg">
      <Segmented<string> className="mkt-seg-c" aria-label="客户列表 / 我分出去的" options={[...市场视图名]} value={市场视图名[1]} onChange={(v) => v === 市场视图名[0] && 换市场视图("list", router, ["ownerId"])} />
    </div>
  ) : null;
  /* 客户页「项目」视图的三段切换：同客户页筛选行那一颗；回列表 / 看板只带搜索词、阶段、进程（两边同一个意思的那几项） */
  const 客户页切换 = 项目视图 ? (
    <Segmented<string> aria-label="列表 / 看板 / 项目" options={["列表", "看板", "项目"]} value="项目" onChange={(v) => v !== "项目" && 离开项目视图(v === "看板" ? "board" : "list", router)} />
  ) : null;
  const 常用块 = 企业版 && !新线索 && !客户页 && ((存: boolean) => <ProjectQuickChips 存={存} f={f} 套={(x) => apply(x)} 进程们={阶段们.flatMap((s) => 进程组(s).options.map((o) => o.value))} 负责人={users} 创建人={市场?.视角 === "市场管理" ? 市场.创建人们 : undefined} 摆待认领={切换进筛选} 待认领提醒开={待认领提醒开} 渠道={渠道筛选项} 标签项={标签项} 取到标签={set标签项} />); const 常用行 = 常用块 && 常用块(false);
  const 筛选 = (<>
    {换回切换}
    {切换进筛选 && <div className="list-view-seg">{项目视图 ? 客户页切换 : 看法钮}</div>}
    <Space wrap className="bar-space">
      <ListSearch
        placeholder={`项目名称 / ${b.customer}`}
        value={f.keyword}
        onChange={(v) => setF({ ...f, keyword: v })}
        onSearch={(v) => apply({ keyword: v })}
      />
      {筛选外露}
      {卡标}{批标}{待补筛标}{渠道们标}{口径们标}
      {更多筛选按钮}
      <ResetFilters 显示={Object.values(f).some(Boolean)} onClick={reset} />{常用块 && 常用块(true)}
      {/* 企业版项目首页只留看板、列表（U-项目-08）：「新线索列表」「沟通记录」入口去掉：/leads 路由还在、⌘K 搜得到；沟通记录主页 11-15 删了 */}
    </Space>
  </>);
  const 有分出去钮 = (新线索 || 项目页分) && 线索分配开着;
  const 离职交接钮 = !新线索 && !客户页 && 待交接 != null && <Link key="handover" href="/projects/handover"><Button>{待交接 ? `离职交接 ${待交接}` : "离职交接"}</Button></Link>;
  /** 项目专用的几颗按钮：项目页在页头；客户页看板视图在筛选行右端（C17 / C4；11-12 起新增项目挪进客户页页头「新建 ▾」） */
  const 项目按钮 = (
    <>
      {有分出去钮 && <AssignedOutButton />}
      {/* 客户页看板视图的离职交接在客户页页头（C15），这里不再摆一个 */}
      {!市场同序 && 离职交接钮}
      {!新线索 && !客户页 && !切换进筛选 && 看法钮}
      {市场同序 && 离职交接钮}
      {/* 一个主按钮：新线索页叫「新线索」；企业版项目首页叫「新增项目」，点开先选新客户还是老客户（11-01 去掉旁边的下拉）。
          市场角色客户页的「我分出去的」：和客户页页头同一颗「新建 ▾」（新建客户 / 新建项目，11-12）。客户页看板视图不摆（在客户页页头） */}
      {!客户页 && (换回客户列表
        ? <NewMenuButton 挡话={新建挡话} 载入中={新项目.取档中} 项={能新建客户 || 能新建 ? [{ key: "new", label: "新建", onClick: 新建 }] : []} />
        // D29（设计语言 E2）：项目页同新线索页、客户页看「能新建」——只读管理员、没设业务角色的不摆「新增项目」（服务端本来就拒）
        : (能新建 || 新建挡话) && <WhyOff why={新建挡话}><Button type="primary" icon={<PlusOutlined />} disabled={!!新建挡话} onClick={新建}>{企业版 ? "新建" : 新线索 ? "新线索" : "新建项目"}</Button></WhyOff>)}
    </>
  );

  /* 客户页看板视图（11-12 用户：「看板的新建也同步，把新增项目去掉」）：新增项目进了客户页页头，看板上面原来那一行只剩
     「分配」「我分出去的」（阶段筛到线索、能分配时）、「回到看板」（分配临时切成列表时），挪进客户页筛选行右端那一格
     （customers/board-slot.ts），不再单独占一行。外面没给那一格时照原来摆在看板上面。
     「→ 还有 N 列」不进那一格（11-12 审查）：三样都挤进筛选行时 1024 宽会把筛选项收进「更多筛选」、滑到最右后放不回来；
     它摆回看板上方，只在右边还有列时出现，右对齐一行小字，不出现时不占位 */
  const 工具位 = useContext(看板工具位);
  const 进筛选行 = 客户页 && 工具位 !== undefined;
  const 回到看板 = 临时列表 && <Button onClick={() => set临时列表(false)}>回到看板</Button>;
  /*
    「→ 还有 N 列」这一行占不占位看看板有没有横向溢出（11-12 复审：原来随滑动出现 / 消失，看板上下跳约 24px）：
    有溢出就一直留着这一行，滑到头时按钮藏起来（visibility:hidden 保留高度、不可聚焦、读屏不念）；完全没溢出才不画
  */
  const 到头 = 右边还有 === 0;
  const 还有列 = 看法 === "看板" && 横向溢出 && (
    <Button ref={还有列钮} type="link" className={到头 ? "pipe-more-right pipe-more-end" : "pipe-more-right"} title={到头 ? undefined : "往右滑一列"} onClick={滑一列}
      tabIndex={到头 ? -1 : undefined} aria-hidden={到头 || undefined}>
      <RightOutlined aria-hidden /> 还有 {到头 ? 0 : 右边还有} 列
    </Button>
  );

  const 手机 = useNarrow("(max-width: 767px)");
  const 批量退回钮 = useBulkRelease();
  const 批量转让 = useBulkTransfer(users, 暂停话们, 待退回异议人);
  /** 列表的批量动作，电脑批量条和手机卡片批量条共用。手机不摆退回（P-界面-79） */
  const 摆自动分 = 可分 && !没开通自动;
  const 批量钮 = 摆自动分 || 行.some((r) => r.能批量转) ? (选中: string[], 清空: () => void, 选中行: 项目行[]) => (
    <>
      {摆自动分 && <Button size="small" icon={<ThunderboltOutlined />} onClick={() => void 批量自动分(选中, 清空, 选中行)}>自动分配</Button>}
      {批量转让.钮(选中, 清空, 选中行)}
    </>
  ) : undefined;

  const 电脑批量钮 = 批量钮 || 行.some((r) => r.能退回) ? (选中: string[], 清空: () => void, 选中行: 项目行[]) => (
    <>{批量钮?.(选中, 清空, 选中行)}{!手机 && 批量退回钮(选中, 清空, 选中行)}</>
  ) : undefined;

  return (
    // cust-market：市场管理的客户页（我分出去的），手机宽页头标题不挤（K9，globals.css）
    // leads-page：新线索页（D37 占位字墨色、D06 手机宽筛选摆法，globals.css 设计语言 E3 · 新线索）
    // proj-page：项目页（K3 手机宽页头标题不挤、筛选行同客户页摆法，globals.css 设计语言 E2 · 项目页）
    <div className={换回客户列表 ? "cust-market" : 新线索 ? "leads-page" : !客户页 ? "proj-page" : undefined}>
      {顶条}
      {进筛选行 ? (
        工具位 && createPortal(<>{回到看板}{项目按钮}</>, 工具位)
      ) : 客户页 ? (
        (临时列表 || 有分出去钮) && (
          <div className="cust-board-tool">
            <Space wrap>
              {回到看板}
              {项目按钮}
            </Space>
          </div>
        )
      ) : (
      <PageHead 条线范围
        // 左栏没有「项目」「新线索」（UI-1226-庚）：回来处，直接打开回客户列表。市场「我分出去的」挂在 /customers 上，本身在左栏
        返回={企业版 && !换回客户列表 && !项目视图 ? <BackToList 不看最近 /> : undefined}
        title={新线索 ? "新线索" : 标题 ?? "项目"}
        subtitle={
          新线索
              ? "项目的线索阶段：潜客培育 → 线索验证 → 线索推进，以转商机或线索流失结束；转了商机到「项目」里接着走"
              : "从线索到交付，一个项目一条线"
        }
        extra={
          // 窄屏（手机、Windows 1024）按钮多了换行，不撑出页宽
          <Space wrap>{项目按钮}</Space>
        }
      />
      )}
      {/* 列表一条都没有、也没在筛时筛选行不画（DataList 空库）：那颗「客户列表 / 我分出去的」照原来单独一行，不然回不去客户列表 */}
      {换回客户列表 && 看法 === "列表" && 总数 === 0 && !在筛 && <div className="cust-view-seg">{换回切换}</div>}
      {/* 筛选行挪进「列表 | 看板」后（D31），列表空库时筛选行不画：那颗切换单独一行，不然回不到看板 */}
      {切换进筛选 && 看法 === "列表" && 总数 === 0 && !在筛 && <div className="cust-view-seg">{项目视图 ? 客户页切换 : 看法钮}</div>}
      <InviteInbox 邀请们={邀请们} 申请们={申请们} />
      <VerifyInbox 们={待复核们} 还有={代判还有} />
      {(新线索 || 项目视图 || 换回客户列表) && filters.f !== 待分配筛 && <AwaitAssignTodo 数据={待分配} />}

      <div key={看法} ref={视图包} className={换过 ? "proj-view-in" : undefined}>
      {看法 === "列表" ? (
        <DataList<项目行> 白底
          // 企业版默认只摆 7 列（1366 宽不横滚），换个键让已存的旧列设置回到新默认
          页={企业版 ? (新线索 ? "ent-leads-v2" : 市场列 ? "ent-projects-market" : "ent-projects") : "projects"}
          // 进详情再回来、刷新：勾选和横滚位置还原（29R）
          回来还原
          单行={企业版}
          缩列查询={企业版 ? "(min-width: 768px)" : undefined}
          列={列表}
          行={行}
          // T-0465：手机上企业版新线索页一行一张卡（格子直接用上面这些列的画法），勾选、批量同客户列表那一套
          手机卡={企业版 && (新线索 || 项目视图 || 线索进来) ? { 名: "name", 节点: "node", 负责人: 不问归属 ? undefined : "owner", 附: [{ 标: b.customer, 格: "customer" }, ...(摆电话 ? [{ 标: "电话", 格: "phone" }] : []), { 标: "下一步", 格: "nextStepAt" }, { 标: "回公海日", 格: "recycleAt" }, { 标: "", 格: "act" }], 单位: "条", 批量: 批量钮 } : undefined}
          空库={总数 === 0 && !在筛}
          加载中={pending}
          // 只看进度（已分给圈外的人）：行在、点不进详情（服务端详情页另挡，P-看-06）
          行链接={(r) => (r.只看进度 ? "" : 项目地址(r))}
          行类={(r) => (r.只看进度 ? "row-readonly" : "")}
          分页={{ 当前页: 页, 每页, 总数, 翻页 }}
          排序={点排序}
          没对上={只筛阶段 ? <EmptyState {...线索空态} /> : undefined}
          空态={
            线索页
              ? 线索空态
              : {
                  title: "还没有项目",
                  hint: `项目是跟一位${b.customer}做的一件事：从线索培育一路走到交付。新建时会一起建好${b.customer}、联系人和第一次沟通。`,
                  primary: 能新建 ? { label: 企业版 ? "新建" : "新建第一个项目", onClick: 新建 } : undefined,
                }
          }
          筛选={客户页 ? undefined : 筛选} 汇总={总数 > 0 || 在筛 ? 常用行 : undefined}
          批量={电脑批量钮}
        />
      ) : (
        <div className={客户页 ? "pipe-bare" : "list wmod list-wmod"}>
          {/* 客户页看板：筛选行是客户页的，看板上方只有「→ 还有 N 列」这一句（看板横向溢出时这一行一直在、滑到头按钮藏起来不跳；没溢出不占位） */}
          {(!客户页 || 还有列) && (
            <div className={客户页 ? "pipe-top pipe-top-hint" : "pipe-top list-bar"}>
              {!客户页 && 筛选}
              {还有列}
            </div>
          )}{常用行}
          {看板词 && 搜到几个 === 0 ? (
            <看板搜索无结果 词={看板词} 客户页={客户页} 其他筛选在={其他筛选在} 只留搜索词={只留搜索词} />
          ) : (<>
          {看板词 && <看板搜到几个 n={搜到几个} />}
          {/* 每列都摆（团队版五列；企业版按进程一个一列 + 三个出口，11-03 客户反馈 6），0 个项目的列照常显示、写空态（11-01 用户定，原来企业版空列默认藏起）；列宽固定，放不下在看板框里左右滑（globals.css .pipe）。
              右边还有没露全的列：右沿渐隐 + 上面「→ 还有 N 列」（11-01 会议 C12），横向滑动条在列头上面（components/BoardScroll.tsx） */}
          <div className={右边还有 > 0 ? "pipe-wrap pipe-fade-right" : "pipe-wrap"}>
            <BoardSlider 框={看板框} 列们={显示列} />
            <div className="pipe" ref={看板框} aria-busy={pending || undefined}>
              {显示列.map((c) => {
                const sum = 合计文字(c.合计, b.currency);
                const 这列卡 = [...c.行, ...(每列取数 ? (追加.们[c.列]?.行 ?? []) : [])];
                let 新第 = 0;
                return (
                  <div key={c.列} className="pipe-col" aria-label={`${c.阶段 ? `${c.阶段} · ` : ""}${c.名}，${c.数} 个项目`}>
                    <div className="pipe-h">
                      <b title={c.阶段 ? `${c.阶段}阶段` : undefined}>{c.名}</b>
                      <span className="pipe-n"><CountUp 值={c.数} 记号={`pipe-n:${c.列}`} 只滚变化 /></span>
                      <span className="pipe-sum" title={列头金额说明(sum, c)}>{sum}</span>
                    </div>
                    {c.待核数 > 0 && <div className="pipe-pending" title={`${列头金额说明(sum, c)}，${待核旁注(c.待核数)}`} data-testid="pipe-pending">{待核旁注(c.待核数)}</div>}
                    <div className="pipe-bar" style={{ background: c.色 === "没成" ? "var(--field-line)" : "var(--brand)" }} />
                    {/* 等筛选回包：卡片原地留着、整块变淡（见上面 筛前），不再整列换成骨架卡 */}
                    {这列卡.length === 0 && <div className="pipe-empty">{在筛 ? "这一列没有对得上的项目" : c.空态}</div>}
                    {这列卡.map((r, 序) => {
                      const 异常 = r.result === "异常状态";
                      const 小字 = 卡片小字(r, 字典, 拆出的流失of(c.列));
                      // 读屏金额：遮着读「金额不可见」；没有金额可读（0 且没待核）整段不写，不读「¥ 0」（和卡片上不画金额同一把尺）
                      const 读屏金额 = r.创建人只读 || r.金额遮 ? "，金额不可见" : 订单展示金额(r).数 > 0 || r.amountPending ? `，${金额(订单展示金额(r).数, 订单展示金额(r).币种)}${r.别币 ? `，${别币话(r.别币)}` : ""}` : "";
                      const 刚来 = 刚到.has(r.id);
                      const 档 = 刚来 ? 新第++ : 序;
                      // 只看进度（市场角色、已分给圈外的人）：卡片照摆、点不进详情（P-看-06）
                      const 能进 = !r.只看进度;
                      const 去 = () => {
                        if (!能进) return;
                        set去的卡(r.id);
                        去页.push(项目地址(r));
                      };
                      return (
                        <div
                          key={r.id}
                          data-morph-key={客户页 ? r.customerId : r.id}
                          data-card-id={r.id}
                          className={`${能进 ? "pipe-card" : "pipe-card pipe-card-ro"}${去页.pending && 去的卡 === r.id ? " is-going" : ""}${刚来 ? " pipe-card-new" : 筛前 && !筛前.has(r.id) ? " pipe-card-in" : ""}`}
                          style={{ ["--i" as string]: Math.min(档, 8) }}
                          tabIndex={能进 ? 0 : undefined}
                          role={能进 ? "link" : undefined}
                          title={异常 && 异常说明(r) ? `异常：${异常说明(r)}` : `${r.customerName ?? 领了再看(r)} · ${小字}${能进 ? "" : " · 已分给他人，只看进度"}`}
                          aria-label={`${企业版 ? `${r.customerName ?? 领了再看(r)}，${r.name}` : `${r.name}，${r.customerName ?? 领了再看(r)}`}，${小字}${读屏金额}${r.pooled ? "，在公海" : ""}${r.即将回收 ? `，${回公海文案(r.即将回收).短文字}` : ""}${能进 ? "" : "，已分给他人，只看进度"}`}
                          onClick={去}
                          onMouseEnter={能进 ? () => 预取.进(项目地址(r)) : undefined}
                          onMouseLeave={能进 ? 预取.出 : undefined}
                          onFocus={能进 ? () => 预取.进(项目地址(r)) : undefined}
                          onBlur={能进 ? 预取.出 : undefined}
                          onTouchStart={能进 ? (e) => 预取.触(项目地址(r), e) : undefined}
                          onKeyDown={(e) => {
                            if (能进 && (e.key === "Enter" || e.key === " ")) {
                              e.preventDefault();
                              去();
                            }
                          }}
                        >
                          {/* 企业版（11-12 客户详情合并第 3 批，定稿 UI 看板）：第一行客户名、第二行项目名——点进去是这位客户的详情、停在这个项目页签上。
                              看不到的客户（领取后可见 / 无权查看）第一行照旧写那句灰字。别的版本照原来项目名在上 */}
                          {企业版 ? (<>
                            {(() => {
                              // C5：客户名后一个小色点（沉睡灰、待回收橙、暂缓回收中深灰），悬停说明；三态关着 三态点 不给
                              const 点 = r.customerName != null ? 点表?.[r.customerId] : undefined;
                              return 看板要点(点) ? (
                                <div className="pipe-card-t tri-has-dot pipe-card-full">
                                  <span className="tri-name">{r.customerName}</span>
                                  <i role="img" className={`tri-dot tri-${点.态}`} title={三态标说明(点)} aria-label={三态标说明(点)} />
                                </div>
                              ) : (
                                <div className="pipe-card-t pipe-card-full" style={r.customerName == null ? { color: "var(--text-muted)" } : undefined}>{r.customerName ?? 领了再看(r)}</div>
                              );
                            })()}
                            {/* L-新12：项目名和客户名一字不差时第二行不再写一遍（两行的摆法 P-界面-43 不变，只是不重复） */}
                            {/* 「重复咨询」标签（重复咨询第一步）：同列表，项目名前一枚；名字和客户名一样不重写时也留这一行放标签 */}
                            {(r.重复咨询 || r.待认领 || r.历史待补 || !(r.customerName != null && r.customerName.trim() === r.name.trim())) && (
                              <div className="pipe-card-m">
                                {r.重复咨询 && 重复咨询标}
                                {r.待认领 && 待认领标}
                                {r.历史待补 && 历史待补标}
                                {!(r.customerName != null && r.customerName.trim() === r.name.trim()) && <span className="pipe-card-o pipe-card-full">{r.name}</span>}
                              </div>
                            )}
                          </>) : (<>
                            <div className="pipe-card-t pipe-card-full">{r.name}</div>
                            <div className="pipe-card-m">
                              <span className="pipe-card-o pipe-card-full" style={r.customerName == null ? { color: "var(--text-muted)" } : undefined}>{r.customerName ?? 领了再看(r)}</span>
                            </div>
                          </>)}
                          <div className="pipe-card-m">
                            <span className="pipe-card-o" style={异常 ? { color: "var(--danger-text)" } : undefined}>
                              {小字}
                            </span>
                            {(r.创建人只读 || r.金额遮 ? false : (订单展示金额(r).数 > 0 || r.amountPending)) && <span className="pipe-card-a">{r.amountPending && 待核角标}{金额(订单展示金额(r).数, 订单展示金额(r).币种)}</span>}
                            {(r.创建人只读 || r.金额遮) && <span className="pipe-card-a">—</span>}
                          </div><OtherCurrency 别币={r.别币} />
                          {r.pooled ? (
                            <div className="pipe-card-m"><span className="pipe-card-o"><Tag style={{ marginInlineEnd: 0 }}>在公海</Tag></span></div>
                          ) : (
                            (!不问归属 || r.即将回收) && (
                              <div className="pipe-card-m">
                                <span className="pipe-card-o">{不问归属 ? null : 空显(r.ownerName)}</span>
                                {r.即将回收 && <将收标 日={r.即将回收} />}
                              </div>
                            )
                          )}
                        </div>
                      );
                    })}
                    {/* 列底「再看 20 个」：这一列还有没摆出来的才出现；点了接在这一列后面，别的列不动、不整页刷新 */}
                    {每列取数 && <列底再看 名={c.名} 已={c.行.length + (追加.们[c.列]?.行.length ?? 0)} 总={追加.们[c.列]?.总 ?? c.数} 取中={!!取中列[c.列]} 错={再看错[c.列]} 点={() => void 再看(c)} />}
                  </div>
                );
              })}
            </div>
          </div>
          {/* 看板和列表同一页（服务端分页）：列头的数和金额是全部符合条件的，卡片只摆这一页的，明说，不悄悄截断 */}
          {!每列取数 && 总数 > 行.length && (
            <div className="cust-board-page">
              <Pagination size="small" current={页} pageSize={每页} total={总数} showSizeChanger onChange={翻页}
                showTotal={(t) => `共 ${t} 个 · 列头按全部算，卡片只摆这一页`} />
            </div>
          )}
          </>)}
        </div>
      )}
      </div>
      {/* 新增项目：先选新老客户、建档向导、给老客户开项目（NewProjectFlow.tsx）；新线索页、团队版只用到建档向导那一块 */}
      {新项目.弹框}
      {/* 批量自动分配的事前后果框（hook 里画的，摆在这里才看得见） */}
      {批量自动分.框}
      {批量转让.框}
      {可分 && <AssignLeadModal lead={分配中 && { id: 分配中.id, name: 分配中.name, ownerId: 分配中.ownerId, 项目: true, 待分配: 分配中.待分配 }} 关={() => set分配中(null)} 不看配额={项目页分}
        分好了={(名) => { if (分配中) 记果({ [分配中.id]: { ok: true, 接手人: 名 } }); }} />}
    </div>
  );
}, { 能自动分配: false, 能分公海客户项目: false, 能新建: false, 能新建客户: false, 存下一步: undefined });

/** 企业版超时回收：快到回收日的项目标一下（10-27）。标签直接写哪天，不用悬停；文字和项目详情同一套（recycle-text.ts） */
function 将收标({ 日 }: { 日: string }) {
  const { 短文字, 级别 } = 回公海文案(日);
  return <Tag color={级别 === "当天" || 级别 === "已过" ? "error" : "warning"} style={{ marginInlineEnd: 0, flexShrink: 0 }}>{短文字}</Tag>;
}
