"use server";

import { 带卡记号, 记卡记号, 状态记录, 卡写记号 } from "@/lib/enterprise/ai-card-once"; import { 通知里的客户名 } from "@/lib/enterprise/notice-mask";
import { 原因填写开着, 收可不填原因, 转让原因缺 } from "@/lib/enterprise/reason-text-db"; import { 按客户打过码 } from "@/lib/enterprise/name-mask";
import { 不能彻底删话 } from "@/lib/enterprise/confirmed-payment-guard";
import { 随日志登原因 } from "@/lib/enterprise/reason-class-run";
import { 企业清微信 } from "@/lib/enterprise/contact-format";
import { 客户冷却问题 } from "@/lib/enterprise/return-cooldown-db";
import { 批量冷却拦 } from "@/lib/enterprise/cooldown-blocked";
import { 客户筛选条件, 认得的条件, type 客户条件 } from "./query";
import { 新建只给自己 } from "@/lib/enterprise/import-perm";
import { 负责人显示名, 无负责人占位邮箱 } from "@/lib/pool";
import { 软删开着, 回收站保留天数, 删除挡 } from "@/lib/enterprise/soft-delete"; import { 删客户录音数 } from "@/lib/enterprise/recording/rec-count";
import { businessDayjs } from "@/lib/business-clock";
import { hasVisibleText } from "@/lib/form-validation";
import { 新建客户名必填话 } from "@/lib/enterprise/fullname-hint";
import { 已确认单位名话, 改名同名话, 判客户名, 简称格, type 确认单位名, type 名称挡 } from "@/lib/enterprise/customer-name-rule";
import { 改名撞同名, 核存的客户名, 核改的名 } from "@/lib/enterprise/customer-name-db";

import { scheduleValue, parseSignDate } from "@/lib/schedule-date";

import { 不在了 } from "@/lib/not-there";
import { 查完再写 } from "@/lib/check-then-write";
import { 钉住老签约 } from "@/lib/contract-owner";
import { revalidatePath } from "next/cache";
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部, 看得到, 读的我, 同事的客户, 只读话, 虚线只读挡, 虚线只读的 } from "@/lib/team-scope";
import { 同事撞号说法, type 查重种类 } from "@/lib/sync/dedupe";
import { 离职负责人找谁 } from "@/lib/enterprise/departed-owner";
import { 问同事 } from "@/lib/sync/dedupe-client";
import { requireUser } from "@/lib/auth";
import { 可选客户 } from "@/lib/options";
import { resolveAttribution, wouldCreateCycle } from "@/lib/attribution";
import { 认渠道触点, 渠道触点们 } from "@/lib/enterprise/touchpoint";
import {
  conflictingFields,
  diffKeys,
  labelsOf,
  customerFieldLabels,
  REFERRER_KEYS,
  ATTRIBUTION_KEYS,
} from "@/lib/concurrency";
import { FOLLOW_STATUSES, DECISION_STATUSES, OPP_STAGES } from "@/lib/constants";
import { 客户存了推项目 } from "@/lib/project/auto-advance";
import { recordAudit, describeCustomerChanges } from "@/lib/audit";
import { 接手方已有效沟通, 接手方在跟进话, 原负责人停用话, 能撤回的转让, 理由上限 } from "@/lib/enterprise/line-withdraw";
import { notify } from "@/lib/enterprise/notify";
import { 唯一负责人, 不能当负责人, 不能接收 } from "@/lib/owners";
import { 自建不接收问题 } from "@/lib/enterprise/receive-create";
import { 接收方式of } from "@/lib/enterprise/receive-self";
import { 客户分出后只能销售 } from "@/lib/enterprise/owner-sales-only";
import { 客户跨线问题, 改成别线问题 } from "@/lib/enterprise/owner-same-line";
import { 预览认下的项目, 转客户跨线, 换人要确认, 撤回要拒, 请走转让话 } from "@/lib/enterprise/cross-line-transfer";
import { 写确认线, 线已变, type 线确认 } from "@/lib/enterprise/cross-line-confirm";
import { 会分出去, 换成本人话, 标签相反话 } from "@/lib/enterprise/owner-same-line-core";
import { 新建跨线问题, 新建别线问题 } from "@/lib/enterprise/owner-same-line-new";
import { getBusiness } from "@/lib/business";
import { 写签约金额, 带币种, 商机币种, 签约币种, 签约金额, 签约合计 } from "@/lib/money-db";
import { 金额 as 显示金额, 是币种, 规整币种 } from "@/lib/currency";
import { statusLabel, 签约叫 } from "@/lib/business-config";
import { 查电话, 规整手机号, 认回打码号 } from "@/lib/phone";
import { 同号条件, 分机留存起 } from "@/lib/phone-dedupe";
import { 同邮箱条件, 同微信条件, 同阿里条件, 邮箱键 } from "@/lib/email-dedupe";
import { 转让说明上限, type 带走数, type 转走项目预览, type 同事在推条 } from "@/lib/carry-over";
import { 分片, 分段查 } from "@/lib/sql-chunk";
import { 查并改跟进状态 } from "@/lib/enterprise/bulk-follow-status-db";
import { 带走并记下在事务里, 还带过来的活, 还项目, 重建带走的, 带过来对不上, 数转走的项目, 数进手的持有项目, 同事在推的项目, type 带走的, type 逐项选项 } from "@/lib/carry-over-db";
import { 等确认的申请移交, 作废申请移交, type 等确认的申请 } from "@/lib/enterprise/handover-void";
import { 公海挡, 挂移交, 直转前复核移交, 撤转让前查移交, 刚进公海没转话 } from "@/lib/enterprise/transfer-recheck";
import { 收回撤销转让的通知 } from "@/lib/enterprise/notice-recall";
import { 记转让异议入口 } from "@/lib/enterprise/objection";
import { 自动记已退回后补, 通知撤销作废异议 } from "@/lib/enterprise/objection-judge";
import { 客户有未裁定异议, 改回异议人记已退回, 手工退回放行手拨, 随转不放行补话 } from "@/lib/enterprise/objection-guard";
import { 作废转让异议 } from "@/lib/enterprise/objection-void";
import { 还待分配状态, 算市场转客户 } from "@/lib/enterprise/market-transfer";
import { 记换负责人, 是我刚换的, 删被撤的换负责人记录, 公海前负责人, 取转让留痕 } from "@/lib/owner-log-db";
import { 已经转走话 } from "@/lib/enterprise/already-moved";
import { 撤回项目公海 } from "@/lib/enterprise/pool-undo";
import { 有规矩 } from "@/lib/house-rules";
import { 能力 } from "@/lib/capability";
import { 客户显名, 客户引, 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 落到渠道 } from "@/lib/enterprise/channel-main";
import { 是主渠道入口, 渠道启用 } from "@/lib/enterprise/channel-main-core";
import { 能转让客户, 是系统管理员, 转自己客户要申请, 被新建限角色拦, 角色不能新建话, 只看的人, 只看某人话 } from "@/lib/enterprise/permissions";
import { 改客户挡, 同事名下事项挡 } from "@/lib/enterprise/follow-perm";
import { 客户删除阻塞, 删客户内, 删除依赖错误 } from "@/lib/enterprise/customer-delete"; import { 客户被删通知 } from "@/lib/enterprise/customer-deleted-notice";
import { 申请预检 } from "@/lib/enterprise/delete-request";
import { 直接删核原因, 直接删登记, 通知申请作废, type 作废行 } from "@/lib/enterprise/delete-request-core";
import { 请归原因 } from "@/lib/enterprise/reason-class-run";
import { 权限组织, 读组织 } from "@/lib/enterprise/org";
import { 条线的线 } from "@/lib/enterprise/line-viewer";
import { 本线能转的 } from "@/lib/enterprise/line-transfer";
import { 补潜客培育, 要补潜客培育 } from "@/lib/project/nurture";
import { 只用项目挡老入口 } from "@/lib/enterprise/project-only";
import { 算市场建给销售, 新客户项目进线索验证 } from "@/lib/enterprise/market-assign-node";
import { 交接中的客户 } from "@/lib/enterprise/handover-db";
import { 待分配不能转让, 待分配占位的客户 } from "@/lib/enterprise/await-assign";
import { 选的原因, 可选项, 客户分配序号, 分配方式五值名 } from "@/lib/enterprise/dict";
import { 核分配方式落值 } from "@/lib/enterprise/assign-five";
import { 旧分配方式转五值 } from "@/lib/enterprise/dict-kinds";
import { 建档记自持, 补客户分配 } from "@/lib/enterprise/customer-assign-way";
import { 人工改分配方式的锁, 带锁 } from "@/lib/enterprise/assign-lock";
import { 验号码, 验客户电话 } from "@/lib/enterprise/contact-format";
import { 客户电话撞号, 档案号撞着, 撞着话, 档案号动了 } from "@/lib/enterprise/customer-phone-db";
import { 备写档案, 查占写档案, 改外贸档案, 撞号话, type 档改 } from "@/lib/customer-extra-save";
import { 撞的都点过否, 点过不是的客户, 二次新建挡号码 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 公海话按角色 } from "@/lib/enterprise/pool-say";
import { 企业号码查重, 全公司查号, 撞号结论 } from "@/lib/enterprise/contact-dedupe";
import { 号码记到主联系人 } from "@/lib/enterprise/primary-contact-number";
import { 撞号说法, 撞号说法详, 撞到的字段 } from "@/lib/enterprise/dupe-say";
import { 入口建档向导, 号码撞上, 客户名查重, 同名客户们, 名撞说法, type 名撞结论 } from "@/lib/enterprise/dupe-ledger";
import { setOppStatus } from "../opportunities/actions";
import { 认得, 已判负责人, 记过会分出去, 联系人带号, 接着号们, 接着联系人名们 } from "@/lib/project/hook";
import { 市场判定闸, 落市场判定, 市场判定终止 } from "@/lib/enterprise/market-judge-entry";
import { 合成建档提示, 判不合格 } from "@/lib/enterprise/market-judge-core";
import { 看得到的客户, 持有上限起点, 写前核上限, 整批或不做, 整批超上限 } from "@/lib/project/db";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import type { 组织规则 } from "@/lib/project/org-rules";
import { 客户有验证中线索 } from "@/lib/project/lead-verify-guard";
import { 外贸键, 外贸字段名, 外贸至少一种, 规整外贸格, 规整外贸档案, 规整阿里ID, 认国家, type 外贸档案 } from "@/lib/customer-extra";
import { 挡字段, 客户列字段, type 字段名 } from "@/lib/enterprise/field-perm";
import { 认企业级别, 规整地址, 规整详细地址, 简称上限, type 客户地址 } from "@/lib/enterprise/customer-v2";
import { 认业务线, 业务线不认得, 客户业务线必填 } from "@/lib/enterprise/assign-line";
import type { EntTransferObjection, Prisma } from "@/generated/prisma";
import { 客户状态自动 } from "@/lib/enterprise/cust-status-auto-db";
import { 原状态记到出公海痕, 项目痕原状态, 写回出公海前状态 } from "@/lib/enterprise/cust-status-undo";
import { 同事项目保留知会, 交接通知, 分给你通知, 收回分给你通知, 改负责人通知, 同事待分配随客户通知, 市场改分通知 } from "@/lib/enterprise/notice-sources";
import { 记新建指定分配 } from "@/lib/enterprise/direct-assign"; import { 指定满额问题 } from "@/lib/enterprise/assign-eta";
import { 认新客户分配, 落新客户分配, 新客户建好再分, type 新客户分配交 } from "@/lib/project/new-cust-assign";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 是占位号, 占位号提示 } from "@/lib/placeholder-phone";
import { 带客户编号 } from "@/lib/customer-no";
import { 市场指定方向挡, 新建指定方向挡 } from "@/lib/enterprise/assign-direction-pick";
import { 认分配方向 } from "@/lib/enterprise/customer-region";
import { 市场分配指定挡 } from "@/lib/enterprise/cust-auto-assign";
import { 批量转让写时能用, 没开通批量转让话 } from "@/lib/enterprise/paid-assign";
import { 新建后定线 } from "@/lib/enterprise/flow-line";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 入口名字把关 } from "@/lib/enterprise/name-restore-gate";
import { 计划办结 } from "@/lib/enterprise/notice-settle";


/** 状态不在取值表里就给那句报错，合法给 null。建客户、批量改、撤销、行内改四处共用，报错文案一字不改 */
const 不合法 = (名: string, 表: readonly string[], v: unknown) => (表.includes(v as string) ? null : `${名}「${v}」不是合法取值`);
const 跟进不对 = (v: unknown) => 不合法("跟进状态", FOLLOW_STATUSES, v);
const 决策不对 = (v: unknown) => 不合法("决策状态", DECISION_STATUSES, v);

/**
 * 企业版客户状态（字典 custStatus）。交来的得是启用中的一项；库里原值哪怕后来停用了，原样交回也认。
 * 没交（undefined）：新建给字典第一项，编辑保留原值。空串 / null = 清空。只在 企业版() 下调
 */
async function 定客户状态(交: string | null | undefined, 原: string | null, 新建: boolean): Promise<{ 值: string | null } | { error: string }> {
  const 项 = await 可选项("custStatus");
  if (交 === undefined) return { 值: 新建 ? 项[0] ?? null : 原 };
  const v = (交 ?? "").trim();
  if (!v) return { 值: null };
  if (v === 原 || 项.includes(v)) return { 值: v };
  return { error: `客户状态「${v}」不在可选范围内，请刷新后重选` };
}

/** 是不是一位在职成员。各处下拉只列在职的；把客户交给停用的人等于丢进黑洞 */
async function 在职(id: string): Promise<boolean> {
  return Boolean((await prisma.user.findUnique({ where: { id }, select: { active: true } }))?.active);
}
export type CustomerInput = {
  id?: string;
  /**
   * 打开编辑框那一刻记录的版本号（即当时的 updatedAt）。
   * 保存时作为并发闸门：期间被别人改过就对不上，拒绝覆盖。新建时不需要。
   */
  updatedAt?: string | null;
  /**
   * 打开编辑框那一刻看到的一整份值。
   * 版本号对不上时靠它区分「对方改了什么」和「我改了什么」——
   * 两边没交集就直接合并，不该打扰用户。缺省时退回「一律拦下」的保守行为。
   */
  base?: CustomerSnapshot | null;
  name: string;
  phone: string;
  school: string | null;
  grade: string | null;
  major: string | null;
  followStatus: string;
  decisionStatus: string;
  /**
   * 客户状态（企业版，2026-10-28，取自字典 custStatus）。undefined = 不碰（新建时企业版给字典第一项）；
   * 开关关着一律不看、不写；项目模式开着按项目自动算，交来的不认（10-30）
   */
  custStatus?: string | null;
  expectedSignAt: Date | string | null;
  remark: string | null;
  /** 一个人的工作区里界面上不问这一项，留空由服务端填成那唯一的人 */
  salesOwnerId?: string | null;
  /** 推荐人二选一：外部渠道 或 已有学员 */
  channelId: string | null;
  referrerCustomerId: string | null;
  /**
   * 显式指定渠道负责人。undefined = 不碰（跟着推荐链走）；null = 清空后按推荐链重算；
   * 字符串 = 手工钉死为这个人。用于登记错误的单个订正，不影响任何其他学员。
   */
  channelOwnerId?: string | null;
  /**
   * 企业版渠道触点（P-渠道-08，迁移 116，lib/enterprise/touchpoint.ts）：公司资源 / 客户介绍，这两类主渠道留空、由触点承载。
   * 主渠道和触点至少填一个；触点 = 客户介绍时 referrerCustomerId 是介绍人客户（P-渠道-09）。不给 = 不碰；开关关着一律不看
   */
  touchpoint?: string | null;
  /** 外贸档案（2026-10-05，外贸模版的表单才交）：国家、WhatsApp、微信、邮箱、来源。不给 = 不碰 */
  extra?: Partial<Record<keyof 外贸档案, string | null>>;
  /**
   * 企业版建档向导选了号码类型的那个号码（2026-10-26，lib/enterprise/contact-format.ts）。
   * 只在 企业版() 下、新建时认：按类型验格式、全公司查重；记进联系方式子表 ContactMethod，老列照写（手机号当电话存，邮箱 / 微信存进 CustomerExtra）。
   * 开关关着、编辑时一律不看
   */
  企业号码?: { 类型: string; 值: string } | null;
  /** 名称 / 简称看着像人名、人点了「这是单位名称，保存」的那个名字（T-0724）：和这次交的名字一样才放行，过不了「拦」那一档 */
  确认单位名?: 确认单位名;
  /**
   * 企业版客户改版（2026-10-29，定稿 P5 第 22、23 条，迁移 072）：简称、地址、分配方式。不给 = 不碰；开关关着一律不看。
   * 级别（S / A / B / C）和官网照旧走 extra.level / extra.website（存在 CustomerExtra），企业版下级别按 认企业级别 验
   */
  企业资料?: Partial<企业客户资料> | null;
  /**
   * 企业版新建客户（项目模式，客户自带潜客培育项目）时市场成员选的「项目分配方式」（11-18，lib/project/new-cust-assign.ts）：
   * 指定分配 / 自动分配 / 暂不分配。不给 = 照原来（负责人按 salesOwnerId，潜客培育按建给谁记）；给了只认市场成员、只在新建时认，
   * 别人交了、编辑时交了都拒。和 企业资料.assignWay（客户分配）不是一回事
   */
  项目分配?: 新客户分配交 | null;
};

/** 企业版客户主表上新加的几格（迁移 072；客户类型 customerType 是 2026-10-29 P13 迁移 092，取自字典 custType） */
export type 企业客户资料 = 客户地址 & { shortName: string | null; assignWay: string | null; customerType: string | null;
  /** 客户属性（迁移 104，2026-10-31 F-客户-04）：字典 custAttr，客户看板按它分列 */
  customerAttr: string | null;
  /** 业务线（迁移 106，2026-11-01 清单 A1）：内贸 / 外贸 / 暂不分配，手动选；新开项目默认跟它 */
  bizLine: string | null;
  /** 地址第五格「客户地址」（迁移 091，P14 第 7 条）：公司详细地址，国内国外都收 */
  addrDetail: string | null };

/** 编辑框里可改的那部分字段，用作并发比对的基准快照 */
export type CustomerSnapshot = Pick<
  CustomerInput,
  | "name" | "phone" | "school" | "grade" | "major"
  | "followStatus" | "decisionStatus" | "custStatus" | "expectedSignAt" | "remark"
  | "salesOwnerId" | "channelId" | "referrerCustomerId"
> & { channelOwnerId?: string | null; touchpoint?: string | null } & Partial<企业客户资料>;

/**
 * 撞号时给界面的那位。业务员撞到同事名下、自己看不到的（团队版两档权限）：**只给负责人 + 客户名**，
 * id / 学校 / 录入时间都是 null——10-04 拍板只给负责人，10-19 跨成员查重时用户改成「只露同事名 + 客户名」，
 * 够他知道「这号是谁在跟、跟的是哪位」，打不开、也看不到客户的其它资料
 */
export type DuplicateHit = {
  id: string | null;
  name: string | null;
  customerNo?: number | null;
  school: string | null;
  salesOwnerName: string;
  createdAt: string | null;
  /** 企业版：负责人已离职（11-03 C4-5），该找谁（他在职的直属上级，没有就「系统管理员」） */
  负责人已离职找?: string;
  /** 别业务线的公海客户：只有客户名和业务线 */
  别线公海?: "内贸" | "外贸";
} | null;

/** 按手机号查重。手机号唯一性最可靠，姓名可能重名。和保存那一步一样先规整：「138 0000 1111」就是 13800001111 */
export async function checkDuplicate(phone: string, excludeId?: string): Promise<DuplicateHit> {
  const me = await requireUser();
  /*
    企业版客户没有电话（E-260）：客户电话格不再存号，新建弹窗电话失焦按联系人号码查（全公司查号：联系人电话格、号码几行、跨类型），
    撞到的说法同保存时（撞号结论：看得到的说是谁，看不到的只说负责人）。格式不对的不查（保存时会拦）。审查 6
  */
  if (有规矩("客户")) {
    const 验 = 验客户电话(phone);
    if (!验.ok || !验.值) return null;
    const ids = await 全公司查号(prisma, "手机号", 验.值, 验.键, excludeId);
    return (await 撞号结论(prisma, ids, me.id, await 读的我(defaultClient))).撞;
  }
  const 号 = 规整手机号(phone);
  if (!号) return null;
  const 起 = await 分机留存起();
  // 看全部：团队版业务员录到同事已有的号码，也要提醒「这号有人在跟」——但只给负责人，不露是哪位（见 DuplicateHit）
  const hit = await 看全部(async () => prisma.customer.findFirst({
    where: { AND: [await 同号条件(prisma, 号, 起), ...(excludeId ? [{ id: { not: excludeId } }] : [])] },
    select: { school: true, createdAt: true, ...撞到的字段 },
  }));
  if (!hit) {
    // 范围同步下同事名下的客户本机没有：问一下服务端（2026-10-19 跨成员查重，lib/sync/dedupe-client.ts）。断网 / 没开团队版当没撞
    const 撞 = await 问同事("phone", 号, excludeId);
    return 撞 ? { id: null, name: 撞.客户名 || null, school: null, salesOwnerName: 撞.同事, createdAt: null } : null;
  }
  const 看得见 = 看得到(hit, await 读的我(defaultClient));
  const 找谁 = await 离职负责人找谁(hit.salesOwnerId);
  return {
    id: 看得见 ? hit.id : null,
    name: 全称或显名(hit),
    ...(看得见 && hit.customerNo != null ? { customerNo: hit.customerNo } : {}),
    school: 看得见 ? hit.school : null,
    salesOwnerName: 负责人显示名(hit.salesOwner?.name ?? "同事"),
    createdAt: 看得见 ? hit.createdAt.toISOString() : null,
    ...(找谁 ? { 负责人已离职找: 找谁 } : {}),
  };
}

/** 冲突时回传给界面，由界面负责按本地时区渲染时间 */
export type SaveConflict = {
  /** 库中这条记录当前的版本时间 */
  currentUpdatedAt: string;
  /** 真正撞车的字段：双方都改了同一项（中文名） */
  fields: string[];
  /** 对方这期间改过的全部字段，供用户判断要不要放弃自己的改动（中文名） */
  theirFields: string[];
};

export type SaveCustomerResult =
  /** 交接中 / 交接已在路上：编辑里负责人本人换负责人 = 申请移交（X-20、P-转-16，不看「交接要确认」开关），负责人先不换，等接手人确认 */
  | { ok: true; id: string; 带走?: 带走数; 交接中?: number; 交接已在路上?: number; 申请移交?: boolean;
    /** 新建时选了项目分配方式（项目分配）：建好之后那句（已按自动分配分给谁 / 已指派给谁 / 暂不分配记在你名下）；转走 = 客户已不在我名下 */
    提示?: string; 转走?: boolean }
  /** 同号协同 = 没新建，这次录的已写进现有项目（error 是给添加人的反馈，不是出错）。
   *  撞号 = 企业版新建时客户名 / 号码撞上已有客户（P-挂靠-01）：露出负责人、台账 id，向导摆「申请挂靠」 */
  | { ok: false; error: string; conflict?: SaveConflict; 同号协同?: true; 撞号?: 名撞结论; /** 看着像人名，要人确认（T-0724） */ 名称确认?: string };

/**
 * 第二个参数只给项目模式的建档向导用：新建时在建客户的同一个事务里接着建联系人、项目、首条跟进，
 * 它抛错整笔回滚、一行不留。只认 lib/project/hook.ts 登记过的；编辑不调
 */
/**
 * 企业版客户名称、备注长度上限（11-02）：名称 200、备注 2000。只看新建和这次改动了的——导进来的老数据里有超长的（3702 最长名称 130 字），
 * 没动它就照存，不因为改了别的格被挡
 */
const 客户名称上限 = 200;
const 客户备注上限 = 2000;
function 企业版客户太长(叫法: string, 交: { name?: string | null; remark?: string | null }, 原: { name: string; remark: string | null } | null): string | null {
  if (!有规矩("客户")) return null;
  const 名 = 交.name?.trim() ?? "";
  if (交.name != null && 名 !== (原?.name ?? "") && 名.length > 客户名称上限) return `${叫法}名称最多 ${客户名称上限} 个字`;
  const 备 = 交.remark?.trim() ?? "";
  if (交.remark != null && 备 !== (原?.remark ?? "") && 备.length > 客户备注上限) return `备注最多 ${客户备注上限} 个字`;
  return null;
}

/**
 * 企业版主表新几格（迁移 072）：简称、地址、分配方式、客户类型、客户属性、业务线。没交的格不进结果（不写、不比对）。
 * 字典格（客户档案分配方式 assign、客户类型 custType 迁移 092、客户属性 custAttr 迁移 104）：得是字典里启用中的一项，
 * 原值停用了（10-31 换过一套）原样交回也认
 */
async function 规整企业资料(
  交: Partial<企业客户资料>,
  改前: { assignWay: string | null; customerType: string | null; customerAttr: string | null } | null,
): Promise<{ ok: true; 值: Partial<企业客户资料> } | { ok: false; error: string }> {
  let 企资料: Partial<企业客户资料> = {};
  if (交.shortName !== undefined) {
    const 简 = (交.shortName ?? "").trim().replace(/\s+/g, " ") || null;
    if (简 && 简.length > 简称上限) return { ok: false, error: `客户简称最多 ${简称上限} 个字` };
    企资料.shortName = 简;
  }
  if ((["addrCountry", "addrProvince", "addrCity", "addrDistrict"] as const).some((k) => 交[k] !== undefined)) {
    const 址 = 规整地址(交);
    if (!址.ok) return { ok: false, error: 址.error };
    企资料 = { ...企资料, ...址.值 };
  }
  if (交.addrDetail !== undefined) {
    const 详 = 规整详细地址(交.addrDetail);
    if (!详.ok) return { ok: false, error: 详.error };
    企资料.addrDetail = 详.值;
  }
  // T-0710：分配方式只认五种（assign-five.ts 核分配方式落值）；库里是旧值、原样带回 = 不写，不挡其他格
  if (交.assignWay !== undefined) {
    const 落 = 核分配方式落值(交.assignWay, 改前?.assignWay, { ...(await 分配方式五值名()), 旧映射: 旧分配方式转五值 });
    if (落.动作 === "拒") return { ok: false, error: 落.错 };
    if (落.动作 === "写") 企资料.assignWay = 落.值;
  }
  for (const [格, 字典, 叫法] of [["customerType", "custType", "客户类型"], ["customerAttr", "custAttr", "客户属性"]] as const) {
    const 交的 = 交[格];
    if (交的 === undefined) continue;
    const v = (交的 ?? "").trim() || null;
    if (v && v !== 改前?.[格] && !(await 可选项(字典)).includes(v)) return { ok: false, error: `${叫法}「${v}」不在可选范围内，请刷新后重选` };
    企资料[格] = v;
  }
  // 业务线（迁移 106）：只认内贸 / 外贸 / 暂不分配；空的在 saveCustomer 里拦（M-必填-13）
  if (交.bizLine !== undefined) {
    const 线 = 认业务线(交.bizLine);
    if (线 === undefined) return { ok: false, error: 业务线不认得 };
    企资料.bizLine = 线;
  }
  return { ok: true, 值: 企资料 };
}

const 换负责人请用转让话 = "换负责人请用「转让」，要填原因";

export async function saveCustomer(input: CustomerInput, 接着?: unknown, 入口输入?: string): Promise<SaveCustomerResult> {
  // 联系人上的号码（建档向导 / 首页 AI 建档）挂在登记过的「接着」上（hook.ts 记接着号们），只在 认得(接着) 时取；不设函数参数，浏览器直调塞不进来
  const me = await requireUser();
  // 入口白名单（E-850 审查）：前端能直接调到这个动作，入口只认「建档向导」一种，别的值一律当没带，不信任意字符串
  const 入口 = 入口输入 === 入口建档向导 ? 入口输入 : undefined;
  // 名字只有空格不收（第二轮 r2-data：原来存出一条没有名字的）。
  // 企业版客户全称：11-19 曾选填，12-08 起页面上新建必填（E-1033，见下）；编辑时老空名客户照旧存空串，显示走抬头 / 客户显名（lib/enterprise/customer-title.ts）
  // E-1033（12-08 Even「客户名改成新建时必填，页面上新建不填不让保存；导入可以留空」）：页面上新建（没带 id）空名拒，服务端为准；
  // 编辑（带 id）仍可空着（已有空名客户不强制补）。导入不走这里（import-actions / enterprise-import 各自的落库）
  if (有规矩("客户")) {
    input = { ...input, name: hasVisibleText(input.name) ? input.name : "" };
  }
  else if (!hasVisibleText(input.name)) return { ok: false, error: "请填写姓名" };
  const b = await getBusiness();
  const labels = customerFieldLabels(b);
  // 项目分配方式（市场成员新建客户，11-18）：只在新建、项目模式（客户自带潜客培育）时认；谁能用、选项对不对在下面 认新客户分配
  const 交了项目分配 = input.项目分配 !== undefined && input.项目分配 !== null;
  if (交了项目分配 && (input.id || !要补潜客培育(有规矩("客户"), b.projectMode))) return { ok: false, error: "项目分配方式只在新建客户时选" };

  const 改前 = input.id ? await prisma.customer.findUnique({ where: { id: input.id } }) : null;
  const 交简称 = input.企业资料?.shortName;
  const 名关 = await 入口名字把关("Customer", input.id, { name: input.name, ...(typeof 交简称 === "string" ? { shortName: 交简称 } : {}) }); // 打过码的名字换回原号，认不出拒（T-1099）
  if (!名关.ok) return 名关;
  input = { ...input, name: 名关.data.name, ...(名关.data.shortName !== undefined ? { 企业资料: { ...input.企业资料, shortName: 名关.data.shortName } } : {}) };
  if (input.id && !改前) return { ok: false, error: `这条${b.customer}已经不在了（可能已删除），无法保存` };
  // T-0929：设了「只看某人」的不能新建，也不能指定给别人；写之前就拒，排在查重前，免得先看到撞号提示、还记一笔撞号台账（原来市场管理兼销售指定给别人写到一半才抛错回滚）
  if (!改前 && 只看的人(await 权限组织(), me.id)) return { ok: false, error: 只看某人话 };
  const 太长 = 企业版客户太长(b.customer, { name: input.name, remark: input.remark }, 改前);
  if (太长) return { ok: false, error: 太长 };
  // 团队互看：同事的客户读得到、改不了（lib/team-scope.ts），先说人话
  if (input.id && await 同事的客户(defaultClient, input.id)) return { ok: false, error: await 只读话(defaultClient) };
  const 改挡 = await 改客户挡(me, input.id);
  if (改挡) return { ok: false, error: 改挡 };
  // E-1033：权限挡一律先于参数校验，新建空名在所有权限挡之后、任何写库之前拦（服务端为准）
  // 审查建议（T-0307）：编辑时只有「原来就是空名」的老客户可以留空，原来有名字的不许清空（读原值比对）
  if (有规矩("客户") && !hasVisibleText(input.name) && (!input.id || hasVisibleText(改前?.name))) return { ok: false, error: 新建客户名必填话 };
  // T-0724（E-1540 第 7 题）：名称、简称分三档判，动了才判；改名同样不许撞同名。在任何查重之前（查重会写撞号台账）
  const 核名 = 有规矩("客户") ? await 核存的客户名(input, 改前, 接着联系人名们(接着)) : null;
  if (核名 && !核名.ok) return 核名;
  if (核名) input = 核名.input;
  const 确认了 = 核名?.确认了 ?? [];
  // 编辑里换了负责人：同转让（只转自己的；管理、总管理随便转）
  // 旧表单：打开表单时的负责人（base）和这次提交的一样 = 用户没动负责人，只是别人刚把客户转走了；负责人字段换成库里现值、照常保存，
  // 不拿「请用转让」去拦一个只改了备注的人。只有用户真改了负责人（提交值和 base 不同）才往下拦。base 是客户端交的，伪造成和提交值一样
  // 也只是把负责人落成库里现值，转不了任何人
  if (改前 && input.salesOwnerId && input.salesOwnerId !== 改前.salesOwnerId && input.base && input.base.salesOwnerId === input.salesOwnerId) {
    input = { ...input, salesOwnerId: 改前.salesOwnerId, base: { ...input.base, salesOwnerId: 改前.salesOwnerId } };
  }
  if (改前 && input.salesOwnerId && input.salesOwnerId !== 改前.salesOwnerId) {
    const 转挡 = await 转让挡(me, [改前.id], input.salesOwnerId);
    if (转挡) return { ok: false, error: 转挡 };
    // 12-22：换负责人只走「转让」（要填原因、逐项选同事项目）。按库里现值判：提交值和库里现值不同就是换人，不看 base 里写的是什么
    // （base 是客户端交上来的，伪造成和提交值一样就能绕过必填原因）
    if (有规矩("客户")) return { ok: false, error: 换负责人请用转让话 };
  }
  // 来源选的是「只有主渠道」的占位（没有子渠道的主渠道）：先落成子渠道名留空的那条渠道，后面一律按真的渠道 id 走（channel-main.ts 落到渠道）
  if (有规矩("客户") && 是主渠道入口(input.channelId)) {
    const 落 = await 落到渠道(input.channelId, me);
    if (!落.ok) return { ok: false, error: 落.error };
    input = { ...input, channelId: 落.id };
  }
  /*
    编辑之前先把老签约的「签约那一刻是谁的」钉住（排查 X1）。不只换负责人：改来源渠道 / 推荐人也会重算渠道负责人（复查 R）。
    没有缺的时候它只是一次很轻的查询，所以编辑一律先调，不去猜这次会不会动到归属
  */
  if (改前) await 钉住老签约();

  /*
    企业版建档选了号码类型的（2026-10-26，测试清单 B2–B8）：先按类型验格式，再全公司查重（客户、联系人、旺旺号都比），
    撞了照对方系统的提示原文挡下。选的是手机号就当电话用（下面电话那套照走）；选别的类型的，这位可以没有电话。
    开关关着这段整个不走：交了 企业号码 也不看，电话照旧必填
  */
  const 企号 = 有规矩("客户") && !改前 && input.企业号码 ? 验号码(input.企业号码.类型, input.企业号码.值) : null;
  if (企号 && !企号.ok) return { ok: false, error: 企号.提示 };
  if (企号) {
    const 结论 = await 企业号码查重(prisma, 企号, me.id, await 读的我(defaultClient));
    if (结论.状态 !== "首次录入" && !(await 撞的都点过否(prisma, me.id, await 全公司查号(prisma, 企号.类型, 企号.值, 企号.键), 企号.值))) {
      const 协同 = await 同号再次录入(me, 企号, { 入口: "手工建档", 渠道id: input.channelId, 内容: input.remark });
      // 撞了有人在跟的：记撞号台账（P-挂靠-01），向导查重时记过的 10 分钟内并成一行
      const 撞 = 结论.状态 === "重复" || 结论.状态 === "我的通讯录已有" ? await 号码撞上(me.id, await 读的我(defaultClient), 企号, 协同.走 && !协同.手动指定 ? "写进现有项目" : "拦截", 入口) : null;
      if (协同.走) return { ok: false, error: 协同.反馈, 同号协同: true };
      return { ok: false, error: 结论.提示, ...(撞 ? { 撞号: { 撞 } } : {}) };
    }
  }
  const 企号别的 = 企号?.ok === true && 企号.类型 !== "手机号";
  /*
    企业版客户没有电话这一说法（E-260，11-24）：号码一律在联系人上。编辑时客户电话这一格不认交来的（照库里原样，不写），
    新建时交来的号（企业号码、电话格）只拿来验格式、查重，建好记到主联系人身上（primary-contact-number.ts），客户主表电话存空串
  */
  const 交的电话 = 有规矩("客户") && 改前 ? 改前.phone : 企号?.ok && 企号.类型 === "手机号" ? 企号.值 : input.phone;

  /*
    电话：和导入、表单同一条规矩（lib/phone.ts）。新建必填；编辑时原来有号码的不许清空，
    原来就没有的可以继续空着。**原样没动的号码不重新规整**——库里老数据的写法
    不该因为人改了一下备注就被悄悄换掉，留痕里平白多一条「手机号」。
  */
  // 共享区表单交回的是打码的样子：认回原号，当没改（排查 A2）
  /*
    外贸：电话空着、填了 WhatsApp 的，WhatsApp 号就当电话认人（二审：海外客户常常只有 WhatsApp，和导入同一条规矩）
  */
  const 填的电话 = !String(交的电话 ?? "").trim() && b.template === "trade" && typeof input.extra?.whatsapp === "string" && !input.extra.whatsapp.includes("*")
    ? input.extra.whatsapp
    : 交的电话;
  const 原号 = String(认回打码号(填的电话, 改前?.phone) ?? "").trim();
  /*
    外贸：电话、WhatsApp 都没有的，按邮箱认人（2026-10-07 拍板，lib/email-dedupe.ts）。没交 extra 的（别的入口）当邮箱没动，用库里那格
  */
  /*
    邮箱也没有、只有微信号的，按微信号认（2026-10-19 客户反馈「只知道微信号怎么办」，同 lib/email-dedupe.ts）
  */
  const 外贸 = b.template === "trade";
  const 改前档 = 改前 && 外贸 ? await prisma.customerExtra.findUnique({ where: { customerId: 改前.id }, select: { email: true, wechat: true, alibabaId: true } }) : null;
  const 改前邮箱 = 改前档?.email ?? "";
  const 改前微信 = 改前档?.wechat ?? "";
  const 改前阿里 = 改前档?.alibabaId ?? "";
  const 交的 = (k: "email" | "wechat" | "alibabaId", 原: string) =>
    !外贸 ? "" : input.extra && k in input.extra && input.extra[k] !== undefined ? String(input.extra[k] ?? "").trim() : 原;
  const 交的邮箱 = 交的("email", 改前邮箱);
  const 交的微信 = 交的("wechat", 改前微信);
  // 阿里国际站 ID（2026-10-21）：电话、WhatsApp、邮箱、微信都没有的，按它认。交来的按存的样子规整（去「Buyer ID:」前缀），比的才对得上
  const 交的阿里 = (() => { const r = 规整阿里ID(交的("alibabaId", 改前阿里)); return r.ok ? r.v ?? "" : ""; })();
  const 按邮箱认 = 外贸 && !原号 && Boolean(交的邮箱);
  const 按微信认 = 外贸 && !原号 && !交的邮箱 && Boolean(交的微信);
  const 按阿里认 = 外贸 && !原号 && !交的邮箱 && !交的微信 && Boolean(交的阿里);
  const 电话必填 = 改前 ? Boolean(改前.phone) : !按邮箱认 && !按微信认 && !按阿里认 && !企号别的 && !联系人带号(接着);
  /*
    企业版（11-17 员工反馈）：新建时交来的号和建档向导、联系人表单同一套手机号规矩（验客户电话：带字母汉字整格拒、国内 1[3-9] 开头 11 位、国外 + 8–15 位）。
    编辑时客户电话一律照库里原样、不验不写（E-260 客户没有电话，就地改、清空电话、号码几行升电话那几条路都删了）
  */
  const 企电话 = 有规矩("客户") && !改前 ? 验客户电话(原号) : null;
  const 电话 = 改前 && (有规矩("客户") || 原号 === 改前.phone)
    ? { ok: true as const, phone: 改前.phone }
    : 企电话
      ? 企电话.ok
        ? 企电话.值 || !电话必填 || 改前 ? { ok: true as const, phone: 企电话.值 } : { ok: false as const, error: "请输入联系电话" }
        : { ok: false as const, error: 企电话.error }
      : 查电话(原号, { 必填: 电话必填 });
  if (!电话.ok) return { ok: false, error: 外贸 && !改前 && !原号 ? 外贸至少一种 : 电话.error };
  const phone = 电话.phone;
  // 按邮箱 / 微信认的那位（没有电话）把两样都清空，就再也认不出是谁了：不许，和「原来有号码的不许清空」同一条
  if (外贸 && 改前 && !phone && (改前邮箱 || 改前微信 || 改前阿里) && !交的邮箱 && !交的微信 && !交的阿里) {
    return { ok: false, error: 改前邮箱
      ? "这位没有电话，是按邮箱认的：邮箱不能清空（或者先补上电话 / WhatsApp / 微信）"
      : 改前微信
        ? "这位没有电话，是按微信认的：微信不能清空（或者先补上电话 / WhatsApp / 邮箱）"
        : "这位没有电话，是按阿里 ID 认的：阿里 ID 不能清空（或者先补上电话 / WhatsApp / 邮箱 / 微信）" };
  }

  // 企业版老表单没选号码类型（不带 企业号码）：填的号挨个问一遍，撞到有人在跟的同样进项目组协同，别的落回下面的查重
  if (有规矩("客户") && !改前 && !input.企业号码) {
    const 这些号 = [验号码("手机号", phone ?? ""), 验号码("邮箱", 交的邮箱), 验号码("微信", 交的微信), 验号码("旺旺ID", 交的阿里)];
    for (const 号 of 这些号) {
      if (!号.ok) continue;
      const 协同 = await 同号再次录入(me, 号, { 入口: "手工建档", 渠道id: input.channelId, 内容: input.remark });
      if (协同.走) return { ok: false, error: 协同.反馈, 同号协同: true };
    }
  }

  // 本次提交的号码（二次新建挡、名字放行 / 名字查重共用一组；P-挂靠-06）
  const 提交号们: (string | null)[] = [企号?.ok ? 企号.值 : null, 企电话?.ok ? 企电话.值 : null, phone, ...接着号们(接着)];
  // E-850：手工建档也接二次新建挡（同一号码 30 天内第二次新建 → 转直属上级审批）；只拦新建，编辑不走
  if (有规矩("客户") && !改前) {
    const 话 = await 二次新建挡号码(me, 提交号们, input);
    if (话) return { ok: false, error: 话 };
  }

  // 服务端再查一次重：表单上的提示只是给人看的，不能作为约束。
  // 空电话不查：两个都没留电话的人不是同一个人（原来这里会拿 "" 去比，没电话的人一个都存不了）
  /*
    编辑时号码原样没动的不查（R-067，2026-10-04）：查重改成按号键比之后，老库里本来就重了的两份
    （「138 0000 1111」和「13800001111」）会互相挡着，谁都改不了备注。号码没动就没有新添重复
  */
  // 看全部：业务员把自己客户的号改成同事客户的号，原来这里只看得到自己的、查不出来，悄悄存成两份同号档案
  // 已点：本人点过「不是」的客户 id；出卡先挑没点过的（同号几位时，点过的再出一遍只得「已确认过了」，后面的卡永远出不来），都点过才退回原样
  const 撞别人 = async (条件: () => Promise<Prisma.CustomerWhereInput>, 说法: string, 键: { 类型: "手机号" | "邮箱" | "微信" | "旺旺ID"; 值: string }, 已点: ReadonlySet<string> = new Set()) => {
    // 同号的客户不多：全取出来在内存里先挑没点过的（不用 notIn：静态守门不许 notIn 接变量），都点过才退回第一位
    const 们 = await 看全部(async () => prisma.customer.findMany({
      where: { AND: [await 条件(), ...(input.id ? [{ id: { not: input.id } }] : [])] },
      select: 撞到的字段,
      take: 50,
    }));
    const dup = 们.find((c) => !已点.has(c.id)) ?? 们[0] ?? null;
    return dup ? 撞号说法详(说法, dup, await 读的我(defaultClient), b.customer, me.id, 键, 入口) : null;
  };
  if (phone && !(改前 && phone === 改前.phone)) {
    // E-850：确认卡点过「不是同一客户」（24 小时内）的，撞的客户全在其中就放行，不再按号码重复拦
    const 企验 = 企电话?.ok ? 企电话 : null;
    // 撞的人 = 全公司查号（联系人、号码子表等）∪ 客户电话格带同号的（全公司查号不比电话格）；只在电话格带号的那位没点过就不放行，卡在这里出、不等事务里拦回
    const 同号条件算 = async () => 同号条件(prisma, phone, await 分机留存起());
    const 查点过 = !改前 && 企验;
    const 撞ids = 查点过
      ? [...new Set([...(await 全公司查号(prisma, "手机号", 企验.值, 企验.键)), ...(await 看全部(async () => prisma.customer.findMany({ where: await 同号条件算(), select: { id: true } }))).map((c) => c.id)])]
      : [];
    const 否放行 = 查点过 ? await 撞的都点过否(prisma, me.id, 撞ids, 企验.值) : false;
    const 已点 = 查点过 ? await 点过不是的客户(prisma, me.id, 撞ids, 企验.值) : new Set<string>();
    const 撞 = 否放行 ? null : await 撞别人(同号条件算, `手机号 ${phone}`, { 类型: "手机号", 值: phone }, 已点);
    if (撞) return { ok: false, error: 撞.话, ...(撞.撞 ? { 撞号: { 撞: 撞.撞 } } : {}) };
    // 企业版：再全公司比一遍联系人、号码子表、回收站（同建档向导；排除这位自己）
    const 企撞 = 企验 && !否放行 ? await 客户电话撞号(prisma, input.id, 企验, me.id, await 读的我(defaultClient)) : null;
    if (企撞) return { ok: false, error: 企撞 };
  }
  // 按邮箱认的：邮箱没动的不查（同上面号码没动不查）。有电话的不拿邮箱挡——同一公司几位联系人共用 info@ 常见
  const 查邮箱 = 按邮箱认 && !phone && !(改前 && 邮箱键(交的邮箱) === 邮箱键(改前邮箱));
  if (查邮箱) {
    const 撞 = await 撞别人(() => 同邮箱条件(prisma, 交的邮箱), `邮箱 ${交的邮箱}`, { 类型: "邮箱", 值: 交的邮箱 });
    if (撞) return { ok: false, error: 撞.话, ...(撞.撞 ? { 撞号: { 撞: 撞.撞 } } : {}) };
  }
  // 按微信认的：同上，微信号没动的不查；有电话或邮箱的不拿微信挡
  const 查微信 = 按微信认 && !phone && !(改前 && 邮箱键(交的微信) === 邮箱键(改前微信));
  if (查微信) {
    const 撞 = await 撞别人(() => 同微信条件(prisma, 交的微信), `微信 ${交的微信}`, { 类型: "微信", 值: 交的微信 });
    if (撞) return { ok: false, error: 撞.话, ...(撞.撞 ? { 撞号: { 撞: 撞.撞 } } : {}) };
  }
  // 按阿里 ID 认的：同上，没动的不查；有电话、邮箱或微信的不拿阿里 ID 挡
  const 查阿里 = 按阿里认 && !phone && !(改前 && 邮箱键(交的阿里) === 邮箱键(改前阿里));
  if (查阿里) {
    const 撞 = await 撞别人(() => 同阿里条件(prisma, 交的阿里), `阿里 ID ${交的阿里}`, { 类型: "旺旺ID", 值: 交的阿里 });
    if (撞) return { ok: false, error: 撞.话, ...(撞.撞 ? { 撞号: { 撞: 撞.撞 } } : {}) };
  }

  /*
    跨成员查重（2026-10-19 用户拍板）：范围同步下业务员电脑上只有本人 + 公海，同事名下的号码上面查不到。
    本机没撞的再问一下服务端（号码 / 邮箱 / 微信号的哈希，规则同上面：有电话只按电话）；断网、没开团队版当没撞
  */
  const 问的: [查重种类, string, string] | null = phone && !(改前 && phone === 改前.phone) ? ["phone", phone, `手机号 ${phone}`]
    : 查邮箱 ? ["email", 交的邮箱, `邮箱 ${交的邮箱}`]
    : 查微信 ? ["wechat", 交的微信, `微信 ${交的微信}`]
    : 查阿里 ? ["alibaba", 交的阿里, `阿里 ID ${交的阿里}`]
    : null;
  if (问的) {
    const 撞 = await 问同事(问的[0], 问的[1], input.id);
    if (撞) return { ok: false, error: 同事撞号说法(问的[2], 撞.同事, b.customer, false) };
  }

  /*
    企业版新建按客户名（和公司）查重（2026-11-10，P-挂靠-01 / X-48）：和号码同一套，撞上有人在跟的客户拦下、露出负责人、记撞号台账；
    撞的是自己名下的只说「你名下已有」；公海、没负责人的同名 T-0704 起也拦（见下面 客户名查重）。第一期不做强录。编辑不查（改名不算新建）
  */
  // T-0704（E-1513）：同名一律不能新建（在谁名下、公海、别线都拦；「不是同一个客户」放行路已关）。所有新建入口都经这一处；建档事务里再复查一次（并发）
  const 名撞 = 有规矩("客户") && !改前 ? await 客户名查重(me.id, await 读的我(defaultClient), input.name, input.school, 入口) : null;
  if (名撞) return { ok: false, error: 名撞说法(名撞, b.customer), 撞号: 名撞 };

  // 推荐链不能成环。只挡「推荐人是自己」不够：A→B→A 两步就能绕过去
  if (input.id && input.referrerCustomerId) {
    if (input.referrerCustomerId === input.id) {
      return { ok: false, error: "推荐人不能是本人" };
    }
    if (await wouldCreateCycle(input.id, input.referrerCustomerId)) {
      return {
        ok: false,
        error: `该${b.customer}已经在这位推荐人的上游，这样设置会让推荐链成环，归属无法计算`,
      };
    }
  }

  const 状态错 = 跟进不对(input.followStatus) ?? 决策不对(input.decisionStatus);
  if (状态错) return { ok: false, error: 状态错 };
  /*
    客户状态跟着项目自动算（10-30，lib/enterprise/cust-status-auto-db.ts，企业版 + 项目模式）：表单交来的不认。
    新建先空着（建档向导建好项目后同一笔事务里算），编辑不进 data（不写、不比对、不留痕）
  */
  const 状态自动 = 有规矩("客户") && (await 客户状态自动());
  const 企客状态 = 状态自动 ? (改前 ? null : { 值: null }) : 有规矩("客户") ? await 定客户状态(input.custStatus, 改前?.custStatus ?? null, !改前) : null;
  if (企客状态 && "error" in 企客状态) return { ok: false, error: 企客状态.error };
  /*
    企业版来源只认渠道（2026-10-28）：原来有渠道的不许清空；换了渠道，新渠道得是启用中的。
    新建走建档向导，那边已经必选渠道；别的入口（AI 建档、找客）没渠道的照旧放行
  */
  if (有规矩("客户") && 改前 && 改前.channelId && !input.channelId && !input.referrerCustomerId) {
    return { ok: false, error: "请选择渠道" };
  }
  /*
    渠道触点（P-渠道-08）：只认公司资源 / 客户介绍；不交 = 照原样。原来有渠道或触点的，编辑后两样都空拦下（主渠道和触点至少填一个）。
    新建的「至少一个」由表单和建档向导管，别的入口（AI 建档、找客）照旧放行
  */
  const 交的触点 = 有规矩("客户") && input.touchpoint !== undefined ? 认渠道触点(input.touchpoint) : undefined;
  if (有规矩("客户") && input.touchpoint !== undefined && 交的触点 === undefined) {
    return { ok: false, error: `渠道触点只能是 ${渠道触点们.join(" / ")}` };
  }
  /*
    触点也是来源（P-删-03，11-10）：公司资源 / 客户介绍这两类的来源记在触点上，和主渠道一样建好就锁——
    原来空着的可以补一次，有值的不许换、不许清（系统管理员也一样）；不交 = 照原样
  */
  if (有规矩("客户") && 改前?.touchpoint && 交的触点 !== undefined && 交的触点 !== 改前.touchpoint) {
    return { ok: false, error: "客户来源（渠道触点）记的是第一次的来源，建好之后不能改" };
  }
  const 存后触点 = 交的触点 !== undefined ? 交的触点 : (改前?.touchpoint ?? null);
  /*
    交了推荐人的，主渠道由推荐链顶算（同上面「请选择渠道」那条）；算完换掉 / 清空来源的由后面来源锁的最后一道拦
  */
  if (有规矩("客户") && 改前 && (改前.channelId || 改前.touchpoint) && !input.channelId && !存后触点 && !input.referrerCustomerId) {
    return { ok: false, error: "请选择渠道或渠道触点" };
  }
  /*
    客户来源 = 第一次的渠道（定稿 P5 第 22 条：「客户来源只记第一个渠道，之后不变」）：原来有渠道的，换成别的渠道不收。
    后来又从别的渠道来的，记在项目的来源上（P6），客户这一格不跟着变
  */
  if (有规矩("客户") && 改前?.channelId && input.channelId && input.channelId !== 改前.channelId) {
    return { ok: false, error: "客户来源记的是第一次带来的渠道，建好之后不能改" };
  }
  if (有规矩("客户") && input.channelId && input.channelId !== 改前?.channelId) {
    // 停用按 渠道启用（P-渠道-13）：主渠道停了的子渠道同样不收，和来源下拉不列它一个口径
    const 渠道 = await prisma.channel.findUnique({ where: { id: input.channelId }, select: { active: true, main: { select: { active: true } } } });
    if (!渠道 || !渠道启用(渠道)) return { ok: false, error: "这个渠道不存在或已停用，请换一个" };
  }
  /*
    共享试用区里 WhatsApp 和电话一样是打了码给人看的：交回来还带着 * 就是没动它，不碰这一格（同电话的 认回打码号）
  */
  const 交的档案原 = input.extra && typeof input.extra.whatsapp === "string" && input.extra.whatsapp.includes("*") ? { ...input.extra, whatsapp: undefined } : input.extra;
  // WhatsApp 填占位假号（P-全局-06）：拦下、叫人填真实号码；库里原样没动的老号照存
  const 交的瓦 = typeof 交的档案原?.whatsapp === "string" ? 交的档案原.whatsapp.trim() : "";
  if (交的瓦 && 是占位号(交的瓦)) {
    const 原瓦 = 改前 ? (await prisma.customerExtra.findUnique({ where: { customerId: 改前.id }, select: { whatsapp: true } }))?.whatsapp : null;
    if (交的瓦 !== String(原瓦 ?? "").trim()) return { ok: false, error: 占位号提示("WhatsApp") };
  }
  /*
    企业版客户级别只剩 S / A / B / C（定稿 P5 第 23 条）：还是存 CustomerExtra.level，但不走外贸那套 A–D 的校验，
    先在这里按企业版的四档认好，再并回档案
  */
  const 企 = 有规矩("客户"), 企级别 = 企 && 交的档案原 && 交的档案原.level !== undefined ? 认企业级别(交的档案原.level) : undefined;
  if (企 && 交的档案原 && 交的档案原.level !== undefined && 企级别 === undefined) return { ok: false, error: "客户级别只能是 S / A / B / C" };
  const 交的档案 = 企 && 交的档案原 && 交的档案原.level !== undefined ? { ...交的档案原, level: undefined } : 交的档案原;
  const 档案原 = 规整外贸档案(交的档案 ? { ...交的档案, ...(交的档案.country !== undefined ? { country: 认国家(交的档案.country) } : {}) } : null);
  if (!档案原.ok) return { ok: false, error: 档案原.error };
  const 档案 = 企级别 !== undefined ? { ...档案原, data: { ...档案原.data, level: 企级别 } } : 档案原;
  // T-1064：编辑时改了微信 / WhatsApp / 邮箱的查占用，有没有电话都查。这一遍先挡住不写半截；写的事务里拿了写锁再查一次
  const 档原 = 改前 && 企 ? await prisma.customerExtra.findUnique({ where: { customerId: 改前.id } }) : null;
  const 占 = 改前 && 企 ? await 档案号撞着(prisma, 改前.id, 档原, 档案.data, me.id, await 读的我(defaultClient)) : null;
  if (占) return { ok: false, error: await 撞着话(占, me.id) };

  const 企资料结果 = 有规矩("客户") && input.企业资料 ? await 规整企业资料(input.企业资料, 改前) : null;
  if (企资料结果 && !企资料结果.ok) return { ok: false, error: 企资料结果.error };
  const 企资料 = 企资料结果?.值 ?? {};
  /*
    客户业务线必填（M-必填-13，11-11）：新建一律要有（向导按首个项目的业务线带过来，见 projects/actions.ts）；
    编辑只在交了这一格时看——交上来是空的就拦（清空、或老客户本来空着在编辑框里保存，都要补上）。
    没交这一格的（就地改别的格、列表行打开的编辑框、别的入口）不看：存量空着的不因此存不了别的格
  */
  if (有规矩("客户") && !企资料.bizLine && (!改前 || input.企业资料?.bizLine !== undefined)) return { ok: false, error: 客户业务线必填 };

  /**
   * 归属字段什么时候重算。
   *
   * 新建：按推荐链算。
   * 更新：**只在推荐链的输入（来源渠道 / 推荐人）变了才重算**，否则原样保留。
   * 原来每次保存都重算——去掉渠道级联之后，只要有人改一下备注，这里就会从
   * （已经换了人的）渠道重新算一遍，学员照样静默换主，等于级联从后门溜回来。
   * 规则和渠道那边一致：没动他的推荐链，他的归属就不动。
   */
  /*
    有推荐人时，channelId 是从推荐链顶端继承的派生值（attribution.ts），只比推荐人；
    表单在「已有客户」那一档不回传渠道，拿 null 去比库里的链顶渠道，会把没动的人判成「变了」。
  */
  const 推荐链变了 =
    !改前 ||
    (input.referrerCustomerId
      ? 改前.referrerCustomerId !== input.referrerCustomerId
      : 改前.referrerCustomerId !== null || 改前.channelId !== input.channelId);
  const attribution = 推荐链变了
    ? await resolveAttribution({ channelId: input.channelId, referrerCustomerId: input.referrerCustomerId })
    : {
        channelId: 改前!.channelId,
        attributionChannelId: 改前!.attributionChannelId,
        attributionCustomerId: 改前!.attributionCustomerId,
        channelOwnerId: 改前!.channelOwnerId,
      };
  /*
    有触点、没交渠道的（公司资源 / 客户介绍，P-渠道-08）：主渠道留空，不从介绍人那边继承渠道；介绍人、渠道负责人照推荐链算
  */
  if (有规矩("客户") && 存后触点 && !input.channelId && 推荐链变了) attribution.channelId = null;
  /*
    来源锁的最后一道（P-删-03，11-10）：上面只比了交来的 channelId；换推荐人时 channelId 是推荐链顶端算出来的，
    原来有来源的客户换个推荐人（或推荐链顶没渠道）就会把来源换掉 / 清空。算完再比一次，有值就不许变（系统管理员也一样）
  */
  if (有规矩("客户") && 改前?.channelId && attribution.channelId !== 改前.channelId) {
    return { ok: false, error: "客户来源记的是第一次带来的渠道，建好之后不能改" };
  }
  // 显式指定压过推荐链：登记错误的单个订正走这里。null 表示清掉手工值、按推荐链重算
  if (input.channelOwnerId !== undefined) {
    if (input.channelOwnerId) {
      if (!(await 在职(input.channelOwnerId))) return { ok: false, error: "渠道负责人不存在或已停用" };
      attribution.channelOwnerId = input.channelOwnerId;
    } else {
      const 重算 = await resolveAttribution({ channelId: input.channelId, referrerCustomerId: input.referrerCustomerId });
      attribution.channelOwnerId = 重算.channelOwnerId;
    }
  }

  // 1212A-71（E-1251；1213A-70 提前到项目分配 / 方向判定之前，保证 71 先于 70 的一切判断）：「新建客户限角色」开着，角色不在 销售 / 渠道运营 / 项目运营 里的不能新建（建档向导、只建客户、首页 AI、背调存客户都经这里；关着一行不动）
  if (!改前 && 被新建限角色拦(me, await 权限组织())) return { ok: false, error: 角色不能新建话 };
  /*
    市场成员新建客户选的项目分配方式（11-18，new-cust-assign.ts）：只在新建、项目模式（客户自带潜客培育）时认，别人交了拒。
    指定分配 = 客户负责人是选的那位（市场首次分给销售先建在自己名下、事务里走市场转一位）；自动 / 暂不分配 = 建在自己名下
  */
  const 新分配 = 交了项目分配 ? await 认新客户分配(me, input.项目分配, input.salesOwnerId) : null;
  if (新分配 && "error" in 新分配) return { ok: false, error: 新分配.error };
  // 1212A-70i：自动分配手选的方向和客户标的线相反（旧草稿带进来的）= 拒并说明，什么都不写（不再返回 ok 却没分出去、还把方向存反）
  if (新分配 && !("error" in 新分配) && 新分配.手选方向 && (企资料.bizLine === "内贸" || 企资料.bizLine === "外贸") && 企资料.bizLine !== 新分配.手选方向) {
    return { ok: false, error: 标签相反话(企资料.bizLine) };
  }
  // 市场判定（E-951）：开关开着、操作人是市场成员（新分配只有市场成员能走到这）时必须选好去向（合格 / 不合格按去向推出）；下一步只认服务端登记过的 接着（只建客户那条）带的 下一步已填
  const 项分配交 = input.项目分配;
  const 市场判 = 新分配 && !("error" in 新分配)
    ? await 市场判定闸(me, 项分配交?.市场判定, { 分配方式: 新分配.分配.i, 下一步已填: 项分配交?.下一步已填 === true && 认得(接着), 指定给自己: 项分配交?.分配方式 === 0 && 新分配.分配.i === 3 })
    : null;
  if (市场判 && !市场判.ok) return { ok: false, error: 市场判.error };
  // 绕过口（审查）：新建、没带接着（不是建档向导 / 只建客户那两条，它们自己的闸在 projects/actions）、会补潜客培育、没交项目分配：
  // 开关开着的市场成员不判就建出一条线索，直接拒；开关关 / 不是市场成员 / 非企业版（开关只在企业版设置里拨，闸里不判企业版）= 照旧
  if (!input.id && !交了项目分配 && !认得(接着) && 要补潜客培育(true, b.projectMode)) {
    const 要判 = await 市场判定闸(me, undefined, { 分配方式: -1, 下一步已填: false });
    if (!要判.ok) return { ok: false, error: "请先选项目分配方式（指定分配 / 自动分配 / 暂不分配 / 终止）" };
  }
  // 指定分配也先定方向（F-063 补，12-03）：市场成员选了业务线内贸 / 外贸，负责人要在这个方向能挑的人里（同建档向导、客户页新增项目）
  if (新分配 && !("error" in 新分配) && 新分配.分配.i === 0) {
    const 方向不符 = await 新建指定方向挡(me, await 读组织(), 新分配.负责人, 企资料.bizLine);
    if (方向不符) return { ok: false, error: 方向不符 };
  }
  // 企业版普通销售新建的客户只能记在自己名下（10-27 会议，lib/enterprise/import-perm.ts），不看表单传来的
  const salesOwnerId = 新分配 ? (新分配.转客户 ? me.id : 新分配.负责人)
    : !input.id && (await 新建只给自己(me)) ? me.id : input.salesOwnerId || (await 唯一负责人());
  if (!salesOwnerId) return { ok: false, error: "请选择销售负责人" };
  // 1212A-70（E-1246-回）：销售、销售管理、条线总管理不能新建别线的客户（自己负责自己建的也一样；「暂不分配」不拦）
  // 编辑里把名下客户的业务线改成别线（含从暂不分配改过去）：同样不行，找系统管理员（没交这一格的入口不进来）
  if (改前 && 企资料.bizLine !== undefined) {
    const 改线 = await 改成别线问题(me.id, { bizLine: 改前.bizLine, ownerId: 改前.salesOwnerId }, 企资料.bizLine, "客户");
    if (改线) return { ok: false, error: 改线 };
  }
  if (!改前) { const 别线 = await 新建别线问题(me.id, 企资料.bizLine, "客户", { 分出去: 记过会分出去(接着) || 会分出去({ 分配方式: 新分配?.分配.i, 负责人: 新分配?.负责人 ?? salesOwnerId, 我: me.id }) }); if (别线) return { ok: false, error: 别线 }; } // 市场成员分得出去的放行（E-1535）
  // 换了负责人才查（老客户挂在没角色的人名下，改别的字段不拦）。11-03 完成度 D3-9
  if (salesOwnerId !== 改前?.salesOwnerId) {
    // 编辑换负责人、新建给别人 = 接收，回收暂停的人也挡（Even：暂停接收新的分配和转让）；新建给自己不挡「暂停接收」，但关了接收的人自建自己名下的另判 自建不接收问题（建档向导、市场选了分配方式的已在前面判过，跳过）
    const 不行 = 改前 || salesOwnerId !== me.id ? await 不能接收(salesOwnerId, 接收方式of(me.id, salesOwnerId), 改前 ? await 手工退回放行手拨(prisma, me.id, salesOwnerId, { customerIds: [改前.id] }) : false) : (await 不能当负责人(salesOwnerId)) ?? (已判负责人(接着) || 新分配 ? null : await 自建不接收问题(me.id, salesOwnerId));
    if (不行) return { ok: false, error: 不行 }; if (!改前 && salesOwnerId !== me.id) { const 满 = await 指定满额问题(salesOwnerId); if (满) return { ok: false, error: 满 }; } // T-0835：新建直接给别人
    // T-0226：已分出的客户负责人只能是销售（编辑客户换负责人）
    if (改前) { const 非销售 = await 客户分出后只能销售(salesOwnerId, [改前.id]); if (非销售) return { ok: false, error: 非销售 }; }
    // 1212A-70：不跨业务线当负责人（改负责人按库里这位客户的线；新建给别人按表单选的业务线；新建自己名下的由 新建别线问题 管，E-1246 已接）
    { const 跨线 = 改前 ? await 客户跨线问题(salesOwnerId, [改前.id], undefined, undefined, 企资料.bizLine) : await 新建跨线问题(me.id, salesOwnerId, 企资料.bizLine); if (跨线) return { ok: false, error: 换成本人话(跨线, salesOwnerId === me.id) }; }
    // E-926 二：公海转回冷却（先回收暂停、再冷却）
    if (改前) { const 冷却满 = await 客户冷却问题([改前.id], salesOwnerId, me.id); if (冷却满) return { ok: false, error: 冷却满 }; }
  }

  const sign = parseSignDate(input.expectedSignAt, 改前 ?? undefined);
  if (!sign) return { ok: false, error: "日期格式不对或日期不存在" };
  const data = {
    name: input.name.trim(),
    // 企业版新建不写客户电话（E-260）：号码在下面建客户的事务里记到主联系人；编辑时 phone 就是库里原样
    phone: 有规矩("客户") && !改前 ? "" : phone,
    school: input.school?.trim() || null,
    grade: input.grade || null,
    major: input.major?.trim() || null,
    followStatus: input.followStatus,
    decisionStatus: input.decisionStatus,
    // 开关关着这一格不进 data：不写、也不参与比对和留痕
    ...(企客状态 ? { custStatus: 企客状态.值 } : {}),
    ...企资料,
    expectedSignAt: sign.at,
    expectedSignOn: sign.on,
    remark: input.remark?.trim() || null,
    salesOwnerId,
    referrerCustomerId: input.referrerCustomerId,
    ...attribution,
    // 开关关着、没交这一格不进 data：不写、也不参与比对和留痕
    ...(交的触点 !== undefined ? { touchpoint: 交的触点 } : {}),
  };

  // 企业版字段权限（规则没开不读库）：编辑时动了「只能看」的字段就拒；新建不拦，电话是必填的
  if (改前) {
    const 同 = (a: unknown, b: unknown) => (a instanceof Date ? a.getTime() : a ?? "") === (b instanceof Date ? b.getTime() : b ?? "");
    const 动了 = Object.entries(客户列字段).flatMap(([列, 名]): 字段名[] =>
      列 in data && !同((data as Record<string, unknown>)[列], (改前 as Record<string, unknown>)[列]) ? [名] : []);
    if (档案.data.whatsapp !== undefined) {
      const 原 = await prisma.customerExtra.findUnique({ where: { customerId: 改前.id }, select: { whatsapp: true } });
      if (!同(档案.data.whatsapp, 原?.whatsapp)) 动了.push("电话");
    }
    const 挡 = await 挡字段(me.id, 动了);
    if (挡) return { ok: false, error: 挡 };
  }
  /*
    编辑里负责人本人转自己的（申请移交，X-20、P-转-16）：不看「交接要确认」开关；上级、系统管理员直接转（P-转-01 ②③④）。
    负责人这一格先按原样存，别的格照存；存完再发起交接，接手人确认后才换（带走 / 通知都在确认那一步）。
    市场成员的客户转给销售不走确认（P-转-17），当场换、只发分给你通知
  */
  const 换人 = !!(改前 && input.id && salesOwnerId !== 改前.salesOwnerId);
  if (换人 && input.id) {
    const 验 = await 验证中挡([input.id], salesOwnerId);
    if (验) return { ok: false, error: 验 };
  }
  const 走法 = 换人 && input.id ? await 转让走交接(me, salesOwnerId, [input.id]) : null;
  const 交接给 = 走法 ? salesOwnerId : null;
  if (交接给 && 改前?.salesOwnerId) data.salesOwnerId = 改前.salesOwnerId;
  const 发起交接 = async () => (交接给 && input.id ? 交接结果(await 发起转让交接(me, [input.id], [{ id: input.id, salesOwnerId: me.id }], 交接给, 0, null, 走法 === "申请")) : {});
  if (!交接给 && 换人 && input.id) {
    const 中 = await 移交中挡([input.id], salesOwnerId);
    if (中) return { ok: false, error: 中 };
    const 超 = await 接待分配超上限([input.id], salesOwnerId);
    if (超) return { ok: false, error: 超 };
  }

  if (!input.id) {
    /*
      上面那次查重和建档之间有缝：两个窗口同时点「保存」，两边都查不到对方、都建进去，同号两份档案。
      建档这一步在事务里再查一次（2026-10-04 J-104，lib/check-then-write.ts）。
      看全部：团队版业务员录到同事已有的号码也要挡，和线索转客户同一条（上面那次查重只看得到自己的）
    */
    const 起 = await 分机留存起();
    // 销售自己建档、记在自己名下：客户分配空着就记「个人自持」（11-17，customer-assign-way.ts）；表单里选了的不改
    const 记自持 = await 建档记自持(me, salesOwnerId);
    // 市场成员建档直接给销售（新建客户页、只建客户）：带的潜客培育项目进线索验证（审核 11-18）；建档向导先落在我名下、转客户时再推
    // 选了项目分配方式、指定给销售算市场转客户的：先建在自己名下（这里是 false），由 落新客户分配 → 转客户给销售 推节点
    const 建给销售 = 有规矩("客户") && salesOwnerId !== me.id && 算市场建给销售((await 权限组织())!, me.id, salesOwnerId);
    // 指定给销售算市场转客户：事务里核接手人的持有上限（同建档向导）
    const 分配规则 = 新分配?.转客户 ? await 生效组织规则() : null;
    const 企验号 = 企电话?.ok && 企电话.值 ? 企电话 : null;
    const 写新档 = await 备写档案(档案.data, me.id);
    const 建了 = await 查完再写(async (tx) => {
      // 事务里的同号比对也认「确认卡点过不是」（E-850）：上面按号放行了，这里不能又拦回（拦回会再出一张已选过的卡，点「不是」只得「已确认过了」，永远建不成）
      // 撞的人 = 全公司查号 ∪ 客户电话格带同号的（全公司查号不比电话格）：并集里每位都点过（或已批准二次新建）才放行同号条件，否则照旧拦第一个
      const 同号们 = phone ? await 看全部(async () => tx.customer.findMany({ where: await 同号条件(tx, phone, 起), select: 撞到的字段 })) : [];
      const 撞ids = [...new Set([...(企验号 ? await 全公司查号(tx, "手机号", 企验号.值, 企验号.键) : []), ...同号们.map((c) => c.id)])];
      const 企号点过 = 企验号 && 撞ids.length ? await 撞的都点过否(tx, me.id, 撞ids, 企验号.值) : false;
      if (phone) {
        // 出卡先挑没点过「不是」的那位（点过的再出一遍只得「已确认过了」，其余的卡永远出不来）；都点过才退回第一位
        const 已点 = 企验号 && 撞ids.length ? await 点过不是的客户(tx, me.id, 撞ids, 企验号.值) : new Set<string>();
        const dup = 企号点过 ? null : 同号们.find((c) => !已点.has(c.id)) ?? 同号们[0] ?? null;
        if (dup) return { 撞号: dup } as const;
      } else if (查邮箱) {
        const dup = await 看全部(async () => tx.customer.findFirst({ where: await 同邮箱条件(tx, 交的邮箱), select: 撞到的字段 }));
        if (dup) return { 撞号: dup } as const;
      }
      /*
        企业版交来的号：事务里再全公司比一次（同上，两个窗口同时建）。选了号码类型的（企号）和没选类型、填在电话格的（企电话）都比——
        E-260 起客户电话格不再存号，上面 同号条件 那次只比客户电话格、比不到联系人号码，电话格这一支只能靠这里（审查 5）
      */
      const 事务里查的号 = 企号 ?? (企电话?.ok && 企电话.值 ? { 类型: "手机号" as const, 值: 企电话.值, 键: 企电话.键 } : null);
      if (事务里查的号) {
        const ids = await 全公司查号(tx, 事务里查的号.类型, 事务里查的号.值, 事务里查的号.键);
        if (ids.length && !(await 撞的都点过否(tx, me.id, ids, 事务里查的号.值))) return { 企撞: ids, 企撞号: 事务里查的号.值, 企撞类型: 事务里查的号.类型 } as const;
      }
      // T-0704 同名并发：事务里（SQLite 写事务一个接一个）再比一次，后进来的看得到先建好的就不建；不加唯一索引（老库同名组还在，加了迁移会失败）
      if ((await 同名客户们(tx, input.name, input.school)).length) return { 同名撞: true } as const;
      const created = await tx.customer.create({ data: await 带客户编号(tx, data) }); // 客户编号（11-17 PR-1）：同一个事务里取号，建不成号跟着回滚
      if (记自持) await 补客户分配(tx, created.id, 客户分配序号.个人自持);
      // 企业版选了邮箱 / 微信类型的号不再写进客户档案（E-260：客户本身没有号码，记到主联系人）
      await 写新档(tx, created.id, false); // T-1064：带的微信 / WhatsApp / 邮箱被别家占着整笔回滚
      if (认得(接着)) await 接着(tx, created.id);
      /*
        企业版交来的号（选了类型的企业号码，或没选类型填的电话格）记到主联系人（E-260）：建档向导 / 只建客户的 接着 已经建好主联系人，
        记在他身上（联系人那格带进过同一个号的不重复记）；新建弹窗没有联系人的，按客户名称拆姓名新建一位主联系人
      */
      const 落号 = 事务里查的号;
      // 只写刚建的这位客户名下的联系人：放开范围（建档向导指定给了别人时，客户在 接着 里已转走、我这儿只读）
      if (有规矩("客户") && 落号) await 看全部(() => 号码记到主联系人(tx, { 刚建的: created.id }, 落号, 确认了.includes(created.name) ? null : created.name, me.id)); // 确认过是单位的不拆人名（T-0724）
      // M-公海-14：企业版项目模式下新客户至少带 1 个潜客培育项目（向导已建了项目的不补；老数据不补）
      const 补的 = 要补潜客培育(有规矩("客户"), b.projectMode) ? await 看全部(() => 补潜客培育(tx, { customerId: created.id, 客户名: 全称或显名(created), ownerId: created.salesOwnerId, creatorId: me.id })) : null; // 看全部：客户指给别人后我看不到了，按我的范围数是 0 会多建一个（T-1675）
      // 选了项目分配方式：落在客户自带的潜客培育上（只建客户那条路是 接着 建的，这里补的是 null，按客户找回那一个）
      const 潜客培育 = 补的 ?? (新分配 ? (await 看全部(() => tx.project.findFirst({ where: { customerId: created.id }, orderBy: { createdAt: "asc" }, select: { id: true } })))?.id ?? null : null);
      if (新分配) {
        if (!潜客培育) throw new Error("新客户没有潜客培育项目，项目分配方式没处落");
        await 落新客户分配(tx, 新分配, { me, customerId: created.id, projectId: 潜客培育, 客户线: created.bizLine ?? null, 规则: 分配规则 });
        await 落市场判定(tx, 市场判?.ok ? 市场判.判 : null, { projectId: 潜客培育, userId: me.id, at: new Date() });
      }
      if (建给销售) await 新客户项目进线索验证(tx, created.id, created.salesOwnerId, me.id);
      return { created, 潜客培育 } as const;
    }).catch((e: unknown) => {
      // 指定给销售超了持有上限：整笔回滚，回那句话（只有选了项目分配方式才会在这里核）
      if (新分配 && e instanceof 整批超上限) return { 超: e.话 } as const;
      throw e;
    }).catch(async (e) => ({ 档撞: await 撞号话(e, me.id) }));
    if ("档撞" in 建了) return { ok: false, error: 建了.档撞 };
    if ("超" in 建了) return { ok: false, error: 建了.超 };
    if ("同名撞" in 建了 && 建了.同名撞) {
      const 后撞 = await 客户名查重(me.id, await 读的我(defaultClient), input.name, input.school, 入口);
      return 后撞 ? { ok: false, error: 名撞说法(后撞, b.customer), 撞号: 后撞 } : { ok: false, error: `同名${b.customer}刚被别人建好，请刷新后再看` };
    }
    if ("企撞" in 建了 && 建了.企撞) return { ok: false, error: await 公海话按角色((await 撞号结论(prisma, 建了.企撞, me.id, await 读的我(defaultClient), 建了.企撞号)).提示, me, { 类型: 建了.企撞类型, 值: 建了.企撞号 ?? "" }) };
    if ("撞号" in 建了 && 建了.撞号) {
      const 说 = await 撞号说法详(phone ? `手机号 ${phone}` : `邮箱 ${交的邮箱}`, 建了.撞号, await 读的我(defaultClient), b.customer, me.id, phone ? { 类型: "手机号", 值: phone } : { 类型: "邮箱", 值: 交的邮箱 }, 入口);
      return { ok: false, error: 说.话, ...(说.撞 ? { 撞号: { 撞: 说.撞 } } : {}) };
    }
    const { created, 潜客培育 } = 建了;
    await recordAudit({
      user: me, action: "create", entity: "Customer", entityId: created.id,
      summary: `新建${b.customer}${客户引(created)}${新分配 ? `（潜客培育项目分配方式「${新分配.分配.名}」${新分配.分配.i === 3 && 项分配交?.分配方式 === 0 ? "；原选：指定分配（负责人是自己，按 P-转-32 记暂不分配）" : ""}）` : ""}${已确认单位名话(确认了)}`,
    });
    // 建好就归了别人：告诉接手人。建档向导那条路（带 接着）它自己发，带上项目名，这里不重复。
    // 选了项目分配方式的：只建客户那条路也带 接着、不发，这里按指定的那位发（自动分配走 建好再分 里自己的通知）
    if (新分配) { if (新分配.分配.i === 0) await 分给你通知(me, 新分配.负责人, [created.id]); }
    else if (!认得(接着)) await 分给你通知(me, created.salesOwnerId, [created.id]);
    // 市场成员新建客户时直接选了销售当负责人 = 指定分配，记进分配数（11-18，direct-assign.ts）：记在客户自带的潜客培育项目上。
    // 向导、只建客户自己建了项目（这里补的是 null），各自在调用方记；选了项目分配方式的这里找回了那一个
    // 流转线（32G）：新建客户带的潜客培育项目，新增按建的人所在事业部（要在 新客户建好再分 之前）
    await 新建后定线(潜客培育, me.id);
    await 记新建指定分配(me, 潜客培育);
    // 自动分配 / 暂不分配：建好再分（自动分配分出去写分配记录；没分出去留待分配、提醒能分配的人）
    const 再分 = 新分配 && 潜客培育 ? await 新客户建好再分(me, 新分配, { customerId: created.id, projectId: 潜客培育, 项目名: 全称或显名(created), 客户线: created.bizLine ?? null }) : null;
    const 指定给 = 新分配 && !再分 && 新分配.负责人 !== me.id
      ? (await prisma.user.findUnique({ where: { id: 新分配.负责人 }, select: { name: true } }))?.name ?? "选的那位"
      : null;
    // 市场判定判不合格选终止：建好后走现有终止进程（线索流失、原因必填）；没成功把话带回去，项目和判定已记
    const 终止话 = await 市场判定终止(me, 市场判?.ok ? 市场判.判 : null, 潜客培育);
    revalidateCustomer();
    const 判终止了 = 市场判?.ok && 市场判.判?.结论 === 判不合格 && 市场判.判.去向 === "终止" && !终止话;
    return { ok: true, id: created.id, ...(判终止了 ? { 终止了: true } : {}), ...(再分 ?? {}), ...(指定给 ? { 提示: `已指派给 ${指定给}`, 转走: true } : {}), ...(终止话 || 判终止了 ? { 提示: 合成建档提示(市场判?.ok ? 市场判.判 : null, 终止话, 再分?.提示) } : {}) };
  }

  /** 日志里叫这位（编辑）：全称空着时兜简称 / 编号，不出空引号 */
  const 这位 = { id: input.id ?? "", name: data.name, shortName: "shortName" in data ? (data.shortName as string | null | undefined) : 改前?.shortName, customerNo: 改前?.customerNo };
  /** 记录这次改了哪几项、前后各是什么 */
  const 记一笔 = async (keys: string[], before: Record<string, unknown>, 合并 = false) => {
    if (!keys.length) return;
    await recordAudit({
      user: me, action: "update", entity: "Customer", entityId: input.id!,
      summary: `修改${b.customer}${客户引(这位)}：${keys.map((k) => labels[k] ?? k).join("、")}` +
        (合并 ? "（已自动合并较新的改动）" : "") + 已确认单位名话(确认了),
      detail: describeCustomerChanges(keys, before, data as Record<string, unknown>, labels),
    });
  };

  /**
   * 乐观锁：把打开表单那一刻的 updatedAt 也放进 where。
   * 期间有人改过这条记录，updatedAt 已经变了，匹配不到、影响 0 行，
   * 于是这次提交被拒绝而不是把对方的改动整体盖掉。
   * 用 updateMany 而不是「先查再比再写」，是为了让判断和写入落在同一条语句里，
   * 中间没有可以被插进来的窗口。
   */
  const expected = input.updatedAt ? new Date(input.updatedAt) : null;
  if (!expected || Number.isNaN(expected.getTime())) {
    return { ok: false, error: "缺少记录版本信息，请刷新页面后重新编辑" };
  }

  /**
   * 版本号必须严格递增。
   * updatedAt 只精确到毫秒，两次保存恰好落在同一毫秒时它不会变，
   * 旧版本号会再次匹配成功，闸门就形同虚设了。
   * 用 max(now, 旧版本+1) 显式往前推一格，杜绝这种情况——
   * 闸门匹配成功即说明当前值就是 expected，所以这个新值一定更大。
   */
  const bump = (from: Date) => new Date(Math.max(Date.now(), from.getTime() + 1));

  // 留痕要对比前后值；改前 在上面算归属时已经取过一份
  // 换负责人的记录、名下的活跟着走，和改负责人写在同一个事务里（11-18 复盘第 5 类：原来改完另开事务带活，中间断了就有负责人换了、记录没写的）。
  // 市场转客户要的组织在事务外读（事务里读组织会等到超时）
  const 换人org = 换人 && !交接给 && 有规矩("客户") ? await 权限组织() : null;
  const 写档 = 企 && 档案号动了(档原, 档案.data) ? await 备写档案(档案.data, me.id) : null; // 动了号的：档案和主表同一笔事务，撞了整笔回滚
  type 写结果 = { count: number; 带?: Awaited<ReturnType<typeof 带走并记下在事务里>>; 档?: 档改; 错?: string };
  const 写主表 = async (where: Prisma.CustomerWhereInput & { id: string }, 改原: Record<string, unknown>, 旧负责人: string | null): Promise<写结果> => {
    const 改 = 带锁(改前?.assignWay, 改原); // 1213A-B3：页面上改了分配方式 = 人工锁定，同一条语句写
    const 换负责人 = 旧负责人 !== null && "salesOwnerId" in 改 && 改.salesOwnerId !== 旧负责人;
    const 查同名 = !!核名?.名动了 && "name" in 改;
    if (!换负责人 && !查同名 && !写档 && !卡写记号.getStore()) return { count: (await prisma.customer.updateMany({ where, data: 改 })).count, 带: undefined };
    return 查完再写(async (tx) => {
      // 改名和别人同时建 / 改成同名（T-0724）：事务里再查一次，先提交的那位算数
      if (查同名 && (await 改名撞同名(tx, where.id, 改前?.name, String(改.name)))) return { count: 0, 带: undefined, 错: 改名同名话 };
      const r = await tx.customer.updateMany({ where, data: 改 });
      if (r.count !== 1) return { count: r.count, 带: undefined };
      await 记卡记号(tx, me.id, { 记录: 状态记录(where.id, "档案"), 客户: where.id, 种类: "改档" }); // AI 改客户卡只落一次
      const 档 = await 写档?.(tx, where.id);
      const 带 = 换负责人 && 旧负责人 !== null ? await 带走并记下在事务里(tx, [{ customerId: where.id, 旧: 旧负责人 }], String(改.salesOwnerId), me.id, "assign", 换人org) : undefined;
      return { count: r.count, 带, 档 };
    }, { timeout: 30_000 }).catch(async (e) => ({ count: 0, 带: undefined, 错: await 撞号话(e, me.id) }));
  };
  /** 事务提交了才发：随客户带走了同事的项目，告诉那位同事（P-转-19，同批量转让） */
  const 带走后通知 = async (带: { 同事待分配: Parameters<typeof 同事待分配随客户通知>[2] } | undefined) => {
    if (带?.同事待分配.length) await 同事待分配随客户通知(me.id, data.salesOwnerId, 带.同事待分配);
  };
  const first = await 写主表({ id: input.id, updatedAt: expected }, { ...data, updatedAt: bump(expected) }, 改前?.salesOwnerId ?? null);
  if (first.错) return { ok: false, error: first.错 };
  if (first.count === 1) {
    const 改前行 = 改前 as unknown as Record<string, unknown>;
    await 记一笔(diffKeys(改前行, data as Record<string, unknown>), 改前行);
    const 档错 = await 改外贸档案(me, input.id, 全称或显名(这位), 档案.data, b.customer, first.档);
    const 带 = first.带;
    await 带走后通知(带);
    if (改前 && 改前.salesOwnerId !== data.salesOwnerId && !first.带?.数?.没转成) {
      const 退了 = await 改回异议人记已退回(prisma, me, data.salesOwnerId, { customerId: input.id }).catch((e) => { console.warn("[异议] 改回记已退回没写上：", e); return [] as EntTransferObjection[]; });
      if (退了.length) await 自动记已退回后补(me, 退了);
    }
    const 带走 = 带?.数;
    if (改前 && 改前.salesOwnerId !== data.salesOwnerId && !带走?.没转成) {
      await 分给你通知(me, data.salesOwnerId, [input.id], undefined, 带?.留下);
      // 市场管理改了销售名下客户的负责人：另告诉原负责人和他的直属上级（11-19）
      await 市场改分通知(me, [{ 原: 改前.salesOwnerId, 新: data.salesOwnerId, customerId: input.id }]);
    }
    revalidateCustomer(input.id);
    await 客户存了推项目(me, input.id);
    const 交接 = await 发起交接();
    return 档错 ? { ok: false, error: `${b.customer}其他改动已保存；${档错}` } : { ok: true, id: input.id, 带走, ...交接 };
  }

  /**
   * 闸门没过，说明这期间有人动过这条记录。但「动过」不等于「撞车」——
   * 对方可能改的是别的字段，甚至只是给这个学员录了条跟进。
   * 拿 base 快照算清楚双方各改了什么，没交集就直接合并，别打扰用户。
   *
   * 循环是因为合并本身也要过闸门：极端情况下刚读完又被人改了，
   * 重来一次即可，几轮拿不下就老实报冲突。
   */
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await prisma.customer.findUnique({ where: { id: input.id } });
    if (!current) {
      return { ok: false, error: `这条${b.customer}已经不在了（可能已删除），无法保存` };
    }
    const currentRow = current as unknown as Record<string, unknown>;

    // 没有 base 就退回保守行为：只要库里现值和提交值对不上就拦
    if (!input.base) {
      const fields = conflictingFields(currentRow, data, b);
      return {
        ok: false,
        error: `这条${b.customer}在你打开编辑框之后又变过了，本次保存已取消`,
        conflict: { currentUpdatedAt: current.updatedAt.toISOString(), fields, theirFields: fields },
      };
    }

    // 共享区打开表单时看到的号码是打了码的：快照里的也认回原号，不然一碰上并发就误报「你们都改了手机号」（排查 A2）
    const baseRow = { ...input.base, phone: 认回打码号(input.base.phone, 改前?.phone) } as unknown as Record<string, unknown>;
    /*
      企业版客户没有电话（E-260）：编辑时客户电话格不认交来的、照库里原样写（见上 交的电话），谁也改不动它；
      可快照里那格是列表行给的（主联系人的号，见 query.ts 客户电话），和库里客户电话那格（空串 / 老数据的号）对不上，
      两边一比都算「动了联系电话」，两人先后存不同的格也被拦成「两边都动了：联系电话」。企业版这格不进并发比对
    */
    const 比 = (from: Record<string, unknown>, to: Record<string, unknown>) => diffKeys(from, to).filter((k) => !(有规矩("客户") && k === "phone"));
    const theirs = 比(baseRow, currentRow);
    const 改了推荐链 = 比(baseRow, data).some((k) => (REFERRER_KEYS as readonly string[]).includes(k));
    /*
      渠道负责人是派生值：没动推荐链、也没单独订正时，data 里那一格是从库里现值抄来的（上面「原样保留」那支），
      拿它和 base 比会把同事刚改的值算成「我改的」，于是我只改备注也被判「两边都动了：渠道负责人」。
      只有我真动了它（显式订正 / 改推荐链连带重算）才算我的（2026-10-04 L-048）
    */
    const mine = 比(baseRow, data).filter(
      (k) => k !== "channelOwnerId" || input.channelOwnerId !== undefined || 改了推荐链,
    );
    const overlap = mine.filter((k) => theirs.includes(k));

    if (overlap.length) {
      return {
        ok: false,
        error: `这条${b.customer}在你打开编辑框之后又变过了，本次保存已取消`,
        conflict: {
          currentUpdatedAt: current.updatedAt.toISOString(),
          fields: labelsOf(overlap, b),
          theirFields: labelsOf(theirs, b),
        },
      };
    }

    // 我什么都没改，写下去也是原样，直接当成功（外贸档案在旁表，不过这道闸，照改）
    if (!mine.length) {
      const 档错 = await 改外贸档案(me, input.id, 全称或显名(这位), 档案.data, b.customer);
      if (档错) return { ok: false, error: 档错 };
      await 客户存了推项目(me, input.id);
      return { ok: true, id: input.id, ...(await 发起交接()) };
    }

    // 只写我改动的那几个字段，对方改的原样保留
    const patch: Record<string, unknown> = {};
    for (const k of mine) patch[k] = (data as Record<string, unknown>)[k];
    if (mine.includes("expectedSignAt")) patch.expectedSignOn = data.expectedSignOn;
    // 推荐人一变，归属三件套要跟着走，不能只写推荐人本身
    if (mine.some((k) => (REFERRER_KEYS as readonly string[]).includes(k))) {
      for (const k of ATTRIBUTION_KEYS) patch[k] = (data as Record<string, unknown>)[k];
    }
    // 单独订正的渠道负责人不在 base 快照里，diffKeys 看不见它，要显式带上
    if (input.channelOwnerId !== undefined) patch.channelOwnerId = data.channelOwnerId;

    const merged = await 写主表({ id: input.id, updatedAt: current.updatedAt }, { ...patch, updatedAt: bump(current.updatedAt) }, mine.includes("salesOwnerId") ? current.salesOwnerId : null);
    if (merged.错) return { ok: false, error: merged.错 };
    if (merged.count === 1) {
      await 记一笔(mine, currentRow, true);
      const 档错 = await 改外贸档案(me, input.id, 全称或显名(这位), 档案.data, b.customer, merged.档);
      const 带 = merged.带;
      await 带走后通知(带);
      if (mine.includes("salesOwnerId") && current.salesOwnerId !== data.salesOwnerId && !merged.带?.数?.没转成) {
        const 退了 = await 改回异议人记已退回(prisma, me, data.salesOwnerId, { customerId: input.id }).catch((e) => { console.warn("[异议] 改回记已退回没写上：", e); return [] as EntTransferObjection[]; });
        if (退了.length) await 自动记已退回后补(me, 退了);
      }
      const 带走 = 带?.数;
      if (mine.includes("salesOwnerId") && current.salesOwnerId !== data.salesOwnerId && !带走?.没转成) {
        await 分给你通知(me, data.salesOwnerId, [input.id], undefined, 带?.留下);
        await 市场改分通知(me, [{ 原: current.salesOwnerId, 新: data.salesOwnerId, customerId: input.id }]);
      }
      revalidateCustomer(input.id);
      await 客户存了推项目(me, input.id);
      const 交接 = await 发起交接();
      return 档错 ? { ok: false, error: `${b.customer}其他改动已保存；${档错}` } : { ok: true, id: input.id, 带走, ...交接 };
    }
  }

  return {
    ok: false,
    error: `这条${b.customer}正在被频繁修改，本次保存已取消，请刷新后重试`,
  };
}

function revalidateCustomer(id?: string) {
  revalidatePath("/customers");
  if (id) revalidatePath(`/customers/${id}`);
  revalidatePath("/dashboard");
}

/** 企业版系统管理员删客户不看同事的项目（P-删-05 例外，P-判定-03） */
async function 删同事项目也行(me: { id: string; role?: string | null }): Promise<boolean> {
  return 有规矩("客户") && 是系统管理员(me, await 权限组织());
}

/** 要删的客户各自的负责人（看不到的不在里面，后面照旧按范围挡） */
async function 客户负责人们(ids: string[]): Promise<(string | null)[]> {
  return (await prisma.customer.findMany({ where: { id: { in: ids } }, select: { salesOwnerId: true } })).map((c) => c.salesOwnerId);
}

/** 先提示阻塞对象，避免让人走完不可恢复确认后才被拦。执行时仍在事务内再查。 */
export async function 客户删除预检(ids: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  // 企业版：系统管理员；销售、销管、渠运删自己负责的（V3.5.1）
  const 挡 = await 删除挡(me, await 客户负责人们(ids));
  if (挡) return { ok: false, error: 挡 };
  const b = await getBusiness();
  // 虚线下属的客户：在「确认删除…不能恢复」之前就说清楚，不等删完报「已经在别处删掉了」
  const 虚线 = await 虚线只读挡(defaultClient, ids);
  if (虚线) return { ok: false, error: 虚线 };
  const error = (await 删除依赖错误(prisma, ids, b.customer, await 删同事项目也行(me))) ?? (await 申请预检(me, await 权限组织(), ids));
  return error ? 按客户打过码({ ok: false as const, error }, ids.length === 1 ? ids[0] : "", true) : { ok: true };
}

export async function deleteCustomers(
  ids: string[],
  /** 开关 delete-request 开着时，系统管理员直接删必填；关着不看 */
  原因?: string,
): Promise<{ ok: true; deleted: number; 留下联系人: number } | { ok: false; error: string }> {
  const me = await requireUser();
  // 企业版：系统管理员；销售、销管、渠运删自己负责的（V3.5.1）
  const 主们 = await 客户负责人们(ids);
  const 挡 = await 删除挡(me, 主们);
  if (挡) return { ok: false, error: 挡 };
  // T-1025：开关开着时，要走申请的人不能直接删；系统管理员要写原因。开关关着 = 照旧
  const 核 = await 直接删核原因(me, 主们, 原因);
  if (!核.ok) return 核;
  const b = await getBusiness();
  if (!ids.length) return { ok: true, deleted: 0, 留下联系人: 0 };
  const 虚线 = await 虚线只读挡(defaultClient, ids);
  if (虚线) return { ok: false, error: 虚线 };

  /**
   * 被别人当作推荐人或渠道归属对象的学员不能删。
   * Prisma 在自引用关系上默认 SetNull，直接删会把下游的推荐链和业绩归属
   * 静默置空——数据看着还在，归属已经没了，且不会有任何报错。
   */
  const 管 = await 删同事项目也行(me);
  const dependencyError = await 删除依赖错误(prisma, ids, b.customer, 管);
  if (dependencyError) return { ok: false, error: dependencyError };

  // 删之前留个名字，删完就查不到了
  const 待删 = await prisma.customer.findMany({
    where: { id: { in: ids } },
    select: { ...显名列, phone: true },
  });
  const 删名单 = 待删.map((c) => 全称或显名(c)).join("、");
  /*
    两个窗口几乎同时删同一位（或两批选中的有重叠）：两边都先读到了同一批联系人，后提交的那边在
    「搬进未归属」时撞上同一个 id（P2002），或删的时候那位已经没了——原来直接抛，界面上点了没反应（2026-10-04 第 2 期 2a）。
    整个事务回滚，什么都没写；按还在的那几位重来一次。一位都不在了就说一句
  */
  if (!待删.length) return { ok: false, error: `${ids.length > 1 ? "这几" : "这"}位${b.customer}已经在别处删掉了，刷新看看` };
  const 清点 = await 删除前清点(待删.map((c) => c.id));
  // 企业版（P9）：进回收站。联系人、项目、沟通记录记同一个时刻一起进，线索不动；30 天内能恢复
  if (软删开着()) {
    const 现在 = new Date();
    let 作废的: 作废行[] = [], 待归: string[] = [];
    const 删了 = await 查完再写(async (tx) => {
      const n = await 删客户内(tx, 待删.map((c) => c.id), { 客户叫法: b.customer, 操作人: me, 管, 时刻: 现在 });
      ({ 作废的, 待归 } = n ? await 直接删登记(tx, me, "customer", 待删.map((c) => ({ id: c.id, customerId: c.id, 名: 客户显名(c) })), 核.原因, 现在) : { 作废的: [], 待归: [] });
      return n;
    }).catch((e) => {
      if (e instanceof 客户删除阻塞) return e;
      throw e;
    });
    if (删了 instanceof 客户删除阻塞) return { ok: false, error: 删了.message };
    if (!删了) return { ok: false, error: `${ids.length > 1 ? "这几" : "这"}位${b.customer}已经在别处删掉了，刷新看看` };
    await recordAudit({
      user: me, action: "delete", entity: "Customer",
      entityId: 待删.length === 1 ? 待删[0].id : null,
      targets: { ids: 待删.map((c) => c.id) },
      summary: `删除 ${删了} 名${b.customer}（进回收站，${回收站保留天数} 天内可恢复）：${删名单}`,
      detail: { 客户: 待删, 一起进回收站的: 清点, ...(核.原因 ? { 原因: 核.原因 } : {}) },
    });
    请归原因(待归); await 通知申请作废(作废的); await 客户被删通知(me, 待删.map((c) => c.id), 现在);
    revalidateCustomer();
    revalidatePath("/contacts");
    revalidatePath("/projects");
    return { ok: true, deleted: 删了, 留下联系人: 0 };
  }
  let 联系人: Awaited<ReturnType<typeof 搬走并删>>["联系人"] = [];
  let res: { count: number } = { count: 0 };
  for (let 第几次 = 0; ; 第几次++) {
    const 还在 = 第几次 === 0 ? 待删.map((c) => c.id) : (await prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((c) => c.id);
    if (!还在.length) return { ok: false, error: `${ids.length > 1 ? "这几" : "这"}位${b.customer}已经在别处删掉了，刷新看看` };
    try {
      ({ 联系人, res } = await 搬走并删(还在, me.id, b.customer));
      break;
    } catch (e) {
      if (e instanceof 客户删除阻塞) return { ok: false, error: e.message };
      const code = (e as { code?: string } | null)?.code;
      if (第几次 >= 2 || (code !== "P2002" && code !== "P2025")) throw e;
    }
  }
  // 另一边的事务先提交了：这边进事务时那几位已经没了，什么都没删——照实说，不报「删了 0 位」
  if (!res.count) return { ok: false, error: `${ids.length > 1 ? "这几" : "这"}位${b.customer}已经在别处删掉了，刷新看看` };
  await recordAudit({
    user: me, action: "delete", entity: "Customer",
    entityId: 待删.length === 1 ? 待删[0].id : null,
    targets: { ids: 待删.map((c) => c.id) },
    summary: `删除 ${res.count} 名${b.customer}：${删名单}` +
      (联系人.length ? `（${联系人.length} 位联系人留在联系人页，未归属）` : ""),
    detail: { 客户: 待删, 一起删掉的: 清点 },
  });
  revalidateCustomer();
  revalidatePath("/contacts");
  return { ok: true, deleted: res.count, 留下联系人: 联系人.length };
}

/**
 * 联系人搬进未归属、线索退回、删客户——一个事务。
 * 联系人不跟着删，搬进「未归属」（2026-10-02 排查 B1，和 0.46.14「只移出」同一个道理：
 * 人还是那个人，客户这条档案没了不等于这个人没了）。外键是级联删的，所以先搬再删、在同一个事务里。
 * 跟进记录随客户一起删，所以不记 followUpIds。
 */
async function 搬走并删(ids: string[], ownerId: string, 客户叫法: string) {
  return prisma.$transaction(async (tx) => {
    const dependencyError = await 删除依赖错误(tx, ids, 客户叫法);
    if (dependencyError) throw new 客户删除阻塞(dependencyError);
    const 挡 = await 不能彻底删话(tx, "客户", ids);
    if (挡) throw new 客户删除阻塞(挡);
    const 联系人 = await tx.contact.findMany({
      where: { customerId: { in: ids } },
      include: { customer: { select: { ...显名列, pool: { select: { customerId: true } } } } },
    });
    for (const c of 联系人) {
      await tx.unassignedContact.create({
        data: {
          id: c.id, name: c.name, position: c.position, phone: c.phone, email: c.email, wechat: c.wechat, remark: c.remark,
          fromCustomerId: c.customerId, fromCustomerName: 公海名打码(客户显名(c.customer), !!c.customer.pool), createdAt: c.createdAt,
          wasPrimary: c.isPrimary,
          createdById: c.createdById,
          ownerId,
        },
      });
    }
    /*
      从线索转来的客户删了，线索退回「跟进中」、转化时间清掉（2026-10-04 L-014）。
      外键会把 customerId 置空，但状态原来还挂「已转化」：列表上又出现「转客户」按钮，两样说法打架，
      编辑框的状态下拉也对不上；再转一次还会覆盖转化时间。退到「跟进中」：转过一次说明是跟过的，不是待跟进。
    */
    await tx.lead.updateMany({
      where: { customerId: { in: ids } },
      data: { customerId: null, status: "跟进中", convertedAt: null },
    });
    const res = await tx.customer.deleteMany({ where: { id: { in: ids } } });
    return { 联系人, res };
  });
}

/** 删客户之前数一数：会一起删掉什么、什么会留下来。确认框照着它说，不再只写「跟进、待办与签约」 */
export type 删除清点 = {
  跟进: number;
  计划和待办: number;
  签约: number;
  /** 按币种分开（2026-10-03，不换汇） */
  签约金额: { 币种: string; 合计: number }[];
  /** 联系人不删，搬进未归属 */
  联系人: number;
  /** 从线索转来的：线索还在，退回「跟进中」（L-014） */
  线索: number;
  /** 企业版（P9）：删了进回收站、30 天内能恢复，联系人和项目跟着一起进，线索不动 */
  进回收站: boolean;
  /** 回收站留几天（界面上「N 天内可恢复」用这个数，不另写） */
  保留天数: number;
  /** 一起进回收站的项目（只在 进回收站 时数） */
  项目: number; /** 其中没发出的录音（T-0889，有才带） */ 录音?: number;
};

export async function 删除前清点(ids: string[]): Promise<删除清点> {
  await requireUser();
  const 在 = { customerId: { in: ids } };
  const 软 = 软删开着(), 录音 = 软 ? await 删客户录音数((await 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true } }))).map((c) => c.id)) : 0; // 只数看得到的客户
  const [跟进, 计划, 待办, 签约, 联系人, 线索, 项目] = await Promise.all([
    prisma.followUp.count({ where: 在 }),
    prisma.followPlan.count({ where: 在 }),
    prisma.task.count({ where: 在 }),
    prisma.contract.findMany({ where: 在, select: { amount: true, ...带币种.签约 } }),
    prisma.contact.count({ where: 在 }),
    prisma.lead.count({ where: 在 }),
    软 ? prisma.project.count({ where: 在 }) : 0,
  ]);
  return {
    跟进, 计划和待办: 计划 + 待办,
    签约: 签约.length, 签约金额: 签约合计(签约),
    联系人, 线索, 进回收站: 软, 保留天数: 回收站保留天数, 项目, ...(录音 ? { 录音 } : {}),
  };
}

/**
 * 批量操作只改一个字段，且是操作人明确勾了这些行、明确选了值，
 * 所以「最后写的赢」在语义上是对的，不套单条编辑那个版本号闸门——
 * 套了会让批量操作动不动就整批失败，反而没人敢用。
 *
 * 但不能静默：要如实回报实际改了几条。原本无论选中几条、
 * 实际命中几条，一律提示「已变更」，选错页、行已被别人删掉都看不出来。
 */
export type BulkResult =
  | {
      ok: true;
      /** 真正被改动的条数 */
      updated: number;
      /** 改负责人时跟着走的没做完的活（排查 B3） */
      带走?: 带走数;
      /** 跟着走的是哪几条：撤销只还这几条（T-018，见 撤销改负责人） */
      带过来?: 带走的;
      /**
       * 真被改动的那几条原来是什么值，给「撤销」用（排查 D1）。原来批量改完不能撤，
       * 留痕里也只记了新值，事后连手工恢复都做不到
       */
      原值?: { id: string; 值: string }[];
      /** 本来就是这个值、无需改动的条数 */
      unchanged: number;
      /** 选中但库里已经没有的条数（被别人删了，含进回收站的） */
      missing: number;
      /** 选中、库里还在，但这次没转的条数（慢的一页：已被别人转走，限定层看不到了）；没有就不带 */
      没转?: number;
      /**
       * 企业版「交接中」（申请移交，D10 / P-转-16）：这么多位发起了交接、等接手人确认，负责人还没换（updated 不算它们）；
       * 交接已在路上 = 本来就在另一笔交接里、这次没再发起的。没走申请移交永远不带
       */
      交接中?: number;
      交接已在路上?: number;
      /** 负责人本人转自己的客户 = 申请移交（X-20）：界面按「申请移交」说，不说「交接」 */
      申请移交?: boolean;
    }
  | { ok: false; error: string; /** 被公海转回冷却整批挡住时，挡住的是哪几位（T-1217）；只选一位不带 */ 挡住?: string[] };

/**
 * 转之前先列出会一起转走的项目（企业版 D-36）：批量分配、改负责人、公海领取 / 分配之前界面先问这一下，
 * 有项目才弹确认框。只读，不改任何东西。不是企业版一律回 0 个 = 不弹，和原来一样直接转
 */
export async function 转走项目预览of(ids: string[], 新负责人?: string, 转让框 = false, 换线?: { 确认?: boolean; 随转?: string[] }): Promise<转走项目预览> {
  const me = await requireUser();
  if (!有规矩("客户")) return { 项目数: 0, 项目: [] };
  // 不传 = 转给自己（公海领取）；空串 = 还没挑人（客户转让框的自动分配）
  const 新 = 新负责人 ?? me.id;
  if (!Array.isArray(ids) || typeof 新 !== "string") return { 项目数: 0, 项目: [] };
  const 们 = ids.filter((x) => typeof x === "string");
  // 顺带说转给这位要不要接手人确认：和真转时（assignSalesOwner）同一个判定，转让框照它写「生效」那一条（P-转-16）。
  // 空串 = 客户转让框选了自动分配、还没挑人：只数会一起走的项目（同批量自动分配）；自动分配是市场转销售，不走确认（P-转-17）
  // 转让框（12-22 起）：同事在推的项目不再随客户默认转，数的时候不算，改由框里逐项选（上级）或一律不带（负责人本人）
  // 混批边角（不改逻辑）：上级一次转多位、里面一部分是市场成员的客户时，这里按「不全带」数（只要有一位不是市场转销售就不算同事在推的），
  // 批量提示写「同事在推的项目都保留原负责人」；可那几位市场的客户转过去会全带（市场转一位，market-transfer），所以提示和实际有出入，只在这种混批出现
  // T-1752：已确认换线的按真转的规则数。入参只认布尔和名单，业务线服务端自己算；客户只取自己看得到、这次真换人的
  const 线org = 换线?.确认 === true && 新 ? await 权限组织() : null;
  const 认了 = 线org
    ? await 预览认下的项目(prisma, 线org, me.id, 新, await 分段查(们, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, pool: null, salesOwnerId: { not: 新 } }, select: { id: true, salesOwnerId: true } })), Array.isArray(换线?.随转) ? 换线.随转.filter((x): x is string => typeof x === "string") : [])
    : [];
  const [预览, 走法] = await Promise.all([数转走的项目(们, 新, [], !转让框 || (!!新 && (await 都是市场转销售(们, 新))), undefined, 认了), 新 ? 转让走交接(me, 新, 们) : null]);
  // T-1102：重复咨询次数给转让框作参考，不用直接转也带；只给这次转得了的人（同一个 转让挡）
  const 参考 = 转让框 && 们.length === 1 && !(await 转让挡(me, 们, 新 || undefined)) ? (await 取转让留痕(们, "")).get(们[0]) : undefined;
  const 基 = { ...预览, 要确认: 走法 === "申请", ...(参考 ? { 重复咨询: 参考.重复咨询 ?? undefined } : {}) }, 打 = <T,>(x: T) => 按客户打过码(x, 们.length === 1 ? 们[0] : ""); // 打：多位一起转时行里认不出是哪位，从严（T-1099）
  if (!转让框 || !新 || 走法 || !(await 直转要说明(me, 新, 们)) || (await 转让挡(me, 们, 新))) return 打(基);
  // 直接转（上级 / 条线总管理 / 系统管理员）：原因必填；只选了一位客户时列同事在推的项目、自动带最近跟进和重复咨询
  const 说明 = { 要说明: true as const };
  if (们.length !== 1) return 打({ ...基, ...说明 });
  const [留痕, 清单] = await Promise.all([取转让留痕(们, ""), 同事在推清单(们[0], 新)]);
  const 痕 = 留痕.get(们[0]);
  return 打({ ...基, ...说明, 同事在推: 清单, 最近跟进: 痕?.最近跟进?.toISOString() ?? null, ...(痕 ? { 重复咨询: 痕.重复咨询 ?? undefined } : {}) });
}

/**
 * 上级直接转时转让框要逐项选的：这位客户上同事在推的项目（负责人不是客户负责人也不是接手人、没结束、不在公海、不在待分配）。
 * 只有提示和写入两处调，调用方先核过 转让挡。看全部：同事负责的项目限定层会滤掉，上级本来就要看见
 */
async function 同事在推清单(customerId: string, 新: string): Promise<同事在推条[]> {
  const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
  if (!c || c.pool || c.salesOwnerId === 新) return [];
  const 主 = await 公海前负责人(prisma, customerId, c.salesOwnerId);
  const 们 = await 看全部(() => prisma.project.findMany({ where: 同事在推的项目(customerId, 主, 新), orderBy: { createdAt: "asc" }, select: { id: true, name: true, ownerId: true, phase: true } }));
  const 人 = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(们.map((p) => p.ownerId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return 们.map((p) => ({ id: p.id, 项目: p.name, 负责人: 人.get(p.ownerId) ?? "（已删除的成员）", 阶段: p.phase }));
}

/**
 * 企业版直接生效的转让（上级 / 条线总管理 / 系统管理员转别人的客户，不用接手人确认、不是市场转销售）要不要必填原因（12-22）。
 * 调用方已判过 转让走交接 = null；全是自己的 / 本来就归接手人的不算
 */
async function 直转要说明(me: { id: string }, 新: string, ids: string[]): Promise<boolean> {
  if (!有规矩("客户") || !ids.length) return false;
  if (await 都是市场转销售(ids, 新)) return false;
  // 分段（带 notIn 否定，Prisma 拆不了批；一位销售名下上千个客户整串 in 会 P2029）：任一段有别人的就够了
  return 看全部(async () => {
    for (const 段 of 分片(ids)) {
      if ((await prisma.customer.count({ where: { id: { in: 段 }, salesOwnerId: { notIn: [me.id, 新] } } })) > 0) return true;
    }
    return false;
  });
}


/** 企业版转了不归自己管的客户（界面不摆，直接调接口才到这） */
const 只有管理能转让话 = "只能转出自己的或直属下属的客户；别的找系统管理员转";

/**
 * 企业版谁能转这批客户（V3.5.1）：逐个按 能转让客户——负责人本人、实线直属一级上级、条线总管理（条线内）、系统管理员；
 * 公海里的给能管公海的。看全部查：限定层会把看不到的滤掉，查漏了就放过去了
 */
async function 转让挡(me: Awaited<ReturnType<typeof requireUser>>, ids: string[], 接手人?: string): Promise<string | null> {
  if (!有规矩("客户")) return null;
  const org = await 权限组织();
  const 们 = await 看全部(() => prisma.customer.findMany({ where: { id: { in: ids } }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } }));
  if (!们.every((c) => 能转让客户(me, { salesOwnerId: c.salesOwnerId, 在公海: !!c.pool }, org))) return (await 已经转走话(me, ids)) ?? 只有管理能转让话;
  // 待分配期间占着负责人一格的建的人不能转让（P-转-21、29M，客户 E-584 第 3 项）：发起转让、直接转都拦；上级 / 系统管理员不是占位人，不受影响
  // 市场成员的客户分给销售（P-转-17、P-转-10）是分配不是转让、会清待分配标记，不拦；给了接手人才能判，没给（预览等）不拦只看谁能转
  if (接手人 && (await 都是市场转销售(ids, 接手人))) return null;
  return (await 待分配占位的客户(prisma, me.id, ids)).size ? 待分配不能转让 : null;
}


/** 市场成员指定分配要按方向（见 lib/enterprise/assign-direction-pick.ts）；方向交来的不认识直接拒 */
async function 指定方向挡(me: Awaited<ReturnType<typeof requireUser>>, ids: string[], 接手人: string, 方向: unknown): Promise<string | null> {
  if (!有规矩("客户")) return null;
  const 认 = 认分配方向(方向);
  if (!认.ok) return 认.error;
  const org = await 权限组织();
  if (!org) return null;
  const 们 = await 看全部(() => prisma.customer.findMany({ where: { id: { in: ids } }, select: { ...显名列, salesOwnerId: true, bizLine: true, pool: { select: { customerId: true } } } }));
  return 市场指定方向挡(me, org, 们, 接手人, 认.线);
}

// 改客户挡（企业版改客户资料：负责人本人或系统管理员，公海里的先领）11-18 挪到 lib/enterprise/follow-perm.ts，关联客户也用

/** 批量改销售负责人 */
export async function assignSalesOwner(ids: string[], salesOwnerId: string, 原因?: string | null, 方向?: unknown, 逐项?: { 说明?: string; 随转?: string[]; 去掉过?: boolean; 确认?: 线确认[] }): Promise<BulkResult> {
  // E-503：一次人手批量操作 = 一轮，同一人收到的不同类型飞书合成 1 条、每类一行（站内照旧逐条）
  return 在一轮里(() => assignSalesOwner内(ids, salesOwnerId, 原因, 方向, 逐项));
}
async function assignSalesOwner内(ids: string[], salesOwnerId: string, 原因?: string | null, 方向?: unknown, 逐项?: { 说明?: string; 随转?: string[]; 去掉过?: boolean; 确认?: 线确认[] }): Promise<BulkResult> {
  const me = await requireUser();
  // 重复 id 去重：跨页全选 / 手选混着点会带重复，重复的会让「已是他的 / 转成了」几个数对不上
  ids = [...new Set(ids)];
  const b = await getBusiness();
  if (!ids.length) return { ok: true, updated: 0, unchanged: 0, missing: 0 };
  if (ids.length > 1 && !(await 批量转让写时能用(prisma))) return { ok: false, error: 没开通批量转让话 }; // 付费（T-0813）；一位的是标准版，不看
  // 企业版转让原因（10-27，字典「转让原因」，可不选）：停用了的不收；非企业版忽略
  // 原因填写开着时是手填的整句（T-1041），转给别人必填（E-1603），在下面分路处拦
  const 选 = (await 收可不填原因(原因, "转让")) ?? (await 选的原因("transfer", 原因));
  if (!选.ok) return 选;
  const reason = salesOwnerId === me.id ? null : 选.值;

  if (!(await 在职(salesOwnerId))) return { ok: false, error: "该成员不存在或已停用，请选择一位在职成员" };
  // 没设角色的人、只读管理员不能接（交接也一样，原来能交接给管理员，11-03 完成度 C3-1）
  const 不行 = await 不能接收(salesOwnerId, 接收方式of(me.id, salesOwnerId), await 手工退回放行手拨(prisma, me.id, salesOwnerId, { customerIds: ids, 随转: 逐项?.随转 })); // 转给自己 = 主动：休息日不拦；手工退回给异议人放行手拨暂停（1215A-06c；带随转项目的不放行，06d）
  if (不行) return { ok: false, error: await 随转不放行补话(prisma, 不行, me.id, salesOwnerId, ids, 逐项?.随转) };
  // T-0226：已分出的客户负责人只能是销售（批量转让 / 单个转让 / 客户页转让都走这里）
  const 非销售 = await 客户分出后只能销售(salesOwnerId, ids);
  if (非销售) return { ok: false, error: 非销售 };
  // 虚线下属的客户限定层会静静滤掉，结果报成「已不存在」：先说真原因
  const 本线放行 = await 本线能转的(me, ids);
  const 虚线 = await 虚线只读挡(defaultClient, 本线放行.size ? ids.filter((id) => !本线放行.has(id)) : ids);
  if (虚线) return { ok: false, error: 虚线 };
  // 企业版转让 / 重新分配：管理、总管理（11-02：「这些都是管理来做。就是销售的上级」）；负责人只转自己的（同 能转让项目）。虚线 / 市场那句更具体，排它后面
  // T-0902：判权限之前先记下要换人的各归谁，挂移交那笔事务里按它复核（判完才读，途中转给第三人的会被当成第三人的挂上）
  const 判时 = await 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: salesOwnerId } }, select: { id: true, salesOwnerId: true } }));
  const 不让 = await 转让挡(me, ids, salesOwnerId);
  if (不让) return { ok: false, error: 不让 };
  const 在公海 = await 公海挡(ids);
  if (在公海) return { ok: false, error: 在公海 };
  // E-926 二：公海转回冷却（先回收暂停、再冷却）；本人转给原负责人的也算（他被收回过）。点客户名，同下面放在转让挡、公海挡之后
  const 冷却满 = await 批量冷却拦(ids, salesOwnerId, me.id, "没转", undefined, 逐项?.去掉过);
  if (冷却满) return { ok: false, ...冷却满 };
  // 1212A-70：不跨业务线当负责人（批量 / 单个 / 客户页转让、申请移交发起都走这里；确认那一刻在 handover-actions 再判）。
  // 放在转让挡、公海挡之后（1212A-70i）：没有权限转、看不到的客户，不能从这句提示里知道客户名
  // T-1752：企业版跨线的要带确认、只有上级能发起；事务里再核一次。老写法只剩非企业版走
  const 线org = 有规矩("客户") ? await 权限组织() : null;
  const 随转的 = Array.isArray(逐项?.随转) ? 逐项.随转.filter((x): x is string => typeof x === "string") : [];
  if (线org) {
    const 核 = await 转客户跨线(prisma, 线org, me.id, salesOwnerId, 判时, 随转的, 逐项?.确认);
    if (核.拒 !== undefined) return { ok: false, error: 核.拒 };
  } else {
    const 跨线 = await 客户跨线问题(salesOwnerId, ids);
    if (跨线) return { ok: false, error: 换成本人话(跨线, salesOwnerId === me.id) };
  }
  const 验 = await 验证中挡(ids, salesOwnerId);
  if (验) return { ok: false, error: 验 };
  // 12-22 异议：未裁定的异议挂着，客户不能再转（申请移交那一路也一样，所以放在分路之前）
  const 异议拦 = await 客户有未裁定异议(prisma, (await 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: salesOwnerId } }, select: { id: true } }))).map((c) => c.id), "再转");
  if (异议拦) return { ok: false, error: 异议拦 };
  const 挡 = await 挡字段(me.id, ["销售负责人"]);
  if (挡) return { ok: false, error: 挡 };
  // 市场分配（转让框里有「指定分配 / 自动分配」那组）的指定：只能给参与状态正常的（审核 11-18 追加，cust-auto-assign.ts 市场分配指定挡）
  const 市场指定 = await 市场分配指定挡(me, ids, salesOwnerId);
  if (市场指定) return { ok: false, error: 市场指定 };
  // 市场成员指定分配暂不分配的客户也先定方向（P-转-26，11-18）：接手人要在这个方向能接的人里，不信前端；参与状态那句更具体，排它后面
  const 向挡 = await 指定方向挡(me, ids, salesOwnerId, 方向);
  if (向挡) return { ok: false, error: 向挡 };

  // 本来就归他的不算「改动」，分开统计才对得上操作人看到的选中条数
  const already = await prisma.customer.count({ where: { id: { in: ids }, salesOwnerId } });
  // 负责人本人转自己的 = 申请移交（X-20、P-转-16），先不换负责人，等接手人确认（转给自己 = 自己就是接手人，不用确认）；不看「交接要确认」开关，同单条。
  // 上级、条线总管理、系统管理员直接转（P-转-01）；市场成员的客户分给销售不走确认（P-转-17），当场转、只通知
  const 走法 = await 转让走交接(me, salesOwnerId, ids);
  const 勾的 = Array.isArray(逐项?.随转) ? 逐项.随转.filter((x): x is string => typeof x === "string") : [];
  if (走法) {
    // 负责人本人发起：同事项目一律不带（E-339:6），不收「随客户转」
    if (勾的.length) return { ok: false, error: "负责人本人转客户，同事在推的项目不随客户转；要带请上级在转让时逐项勾选" };
    const 缺 = salesOwnerId === me.id ? null : await 转让原因缺(reason ?? "");
    if (缺) return { ok: false, error: 缺 };
    return 发起转让交接(me, ids, 判时, salesOwnerId, already, reason, 走法 === "申请");
  }
  // 12-22：上级 / 条线总管理 / 系统管理员直接转别人的客户，原因必填（客户原话摘要），留在换负责人记录上
  const 要说明 = await 直转要说明(me, salesOwnerId, ids);
  const 说明 = typeof 逐项?.说明 === "string" ? 逐项.说明.trim() : "";
  if (要说明 && !hasVisibleText(说明)) return { ok: false, error: "请写一句转让原因（客户原话摘要），会记进变更历史" };
  if (说明.length > 转让说明上限) return { ok: false, error: `转让原因最多 ${转让说明上限} 字` };
  // E-1603：原因填写开着，两种原因框都要写够字数；转给自己不用（上级直接转的说明照要）
  const 缺 = 要说明 || salesOwnerId !== me.id ? await 转让原因缺(要说明 ? 说明 : (reason ?? "")) : null;
  if (缺) return { ok: false, error: 缺 };
  if (勾的.length && (!要说明 || ids.length !== 1)) return { ok: false, error: "同事在推的项目要逐项选，只能一位客户一位客户地转" };
  if (勾的.length) {
    const 合法 = new Set((await 同事在推清单(ids[0], salesOwnerId)).map((p) => p.id));
    if (勾的.some((x) => !合法.has(x))) return { ok: false, error: "有项目已经不是同事在推的（换了人、结束了或进了公海），请重新打开转让框再选" };
  }
  // 当场换：正在移交 / 交接中的不能再转（X-38 → P-转-05）。上级直接转时负责人本人还在等确认的申请移交不挡，写成功后作废并通知两边（终审 5）
  const 本人等确认 = 要说明 ? await 等确认的申请移交(ids) : { 行: [], 其他: false };
  const 中 = 本人等确认.行.length && !本人等确认.其他 ? null : await 移交中挡(ids, salesOwnerId);
  if (中) return { ok: false, error: 中 };
  await 钉住老签约();
  // 改负责人、名下的活跟着走、核持有上限（接待分配），一个事务做完（M-公海-18，11-11）：超了整批回滚，一个都没转
  const 留痕 = 要说明 ? await 取转让留痕(ids, 说明) : undefined;
  // 本线非下属的客户写范围不含（只读名单里），转让权限已在上面逐位判过：只有这几位在写库时放开限定（接待分配写 里按 本线放行 分开处理，事务里再核一次没被别人转走），别的客户照旧限定
  const 写 = await 接待分配写(ids, salesOwnerId, me.id, 要说明 ? { 随转: 勾的, 留痕 } : undefined, 本线放行, 本人等确认.行, 逐项?.确认);
  if (!写.ok) return { ok: false, error: 写.超 };
  const { res, 换成了, 带: { 数: 带走, 记下: 带过来, 没转成, 留下, 同事待分配 }, 改线 } = 写.值;
  // 改完又被别人改走的不算转成：不通知、不计数、不进撤销（撤销会把别人的改动盖掉）
  const 转成了 = 换成了.filter((c) => !没转成.includes(c.id));
  // 12-22 审查 M1：系统管理员把客户改回给异议人（待手工退回里的），顺带记成「已退回」
  // 整批查一次（转上百位时不逐位各查一次）；org 读一遍传进去
  // 整批查失败（库抖了、个别客户的行有问题）不能连累整批：退回逐位客户各试一次，每位自己 catch，同改回前逐位的容错
  const 自动退回们: EntTransferObjection[] = [];
  if (转成了.length) {
    // 整批写到一半出错：已写成「已退回」的行在 已记 里，先并进 自动退回们（补留痕和通知，也不再给这几位客户新记异议入口），再逐位降级
    const 已记: EntTransferObjection[] = [];
    let org: Awaited<ReturnType<typeof 权限组织>> | undefined;
    try {
      org = await 权限组织(); // 读组织出错也降级，不让整个转让报错
      await 改回异议人记已退回(prisma, me, salesOwnerId, { customerIds: 转成了.map((c) => c.id) }, org, 已记);
      自动退回们.push(...已记);
    } catch (e) {
      自动退回们.push(...已记);
      console.warn("[异议] 改回记已退回整批没写上，改逐位再试：", e);
      for (const c of 转成了) {
        try { 自动退回们.push(...(await 改回异议人记已退回(prisma, me, salesOwnerId, { customerId: c.id }, org))); } catch (e2) { console.warn("[异议] 改回记已退回没写上：", c.id, e2); }
      }
    }
  }
  // 手工退回走转让：这位客户被换掉的人（原是接手人）不再记新的异议入口，等于对裁定结果再开一轮
  const 手工退回了 = new Set<string>(自动退回们.map((r) => r.customerId));
  if (自动退回们.length) await 自动记已退回后补(me, 自动退回们);
  // 12-22 第 2 阶段：直接转（写了原因那一路）时，被换掉的客户负责人、随客户转走在推项目的同事各记一行异议入口（30 天），通知里带「提异议」
  const 异议 = 要说明 && 转成了.some((c) => !手工退回了.has(c.id)) ? await 记转让异议入口(me, salesOwnerId, 转成了.filter((c) => !手工退回了.has(c.id)).map((c) => ({ customerId: c.id, 旧: c.salesOwnerId })), 同事待分配) : undefined;
  // 转客户带走了同事的项目（待分配的、在推的）：事务提交了才告诉这位同事（P-转-19）
  if (同事待分配.length) await 同事待分配随客户通知(me.id, salesOwnerId, 同事待分配, 异议?.项目);
  await 改负责人通知(me, 转成了.map((c) => ({ customerId: c.id, 旧: c.salesOwnerId })), salesOwnerId, 异议?.客户);
  await 分给你通知(me, salesOwnerId, 转成了.map((c) => c.id), undefined, 留下, 说明 || (reason ?? ""));
  // 市场管理改分销售名下的（11-19）：原负责人上面 改负责人通知 已经说了，这里只补他的直属上级
  await 市场改分通知(me, 转成了.map((c) => ({ 原: c.salesOwnerId, 新: salesOwnerId, customerId: c.id })), { 原负责人另有通知: true });
  // 12-22 逐项选：没勾的同事项目原负责人收一条「客户负责人换了，你的项目不变」；负责人本人还在等确认的申请作废并通知两边
  if (要说明 && 转成了.length) {
    await 同事项目保留知会(me.id, salesOwnerId, 转成了.map((c) => ({ customerId: c.id, 原: c.salesOwnerId })));
    if (本人等确认.行.length) await 作废申请移交(me, 本人等确认.行, 转成了.map((c) => c.id), salesOwnerId);
  }

  if (res.count) {
    const 归 = reason && 原因填写开着() ? 随日志登原因("转让", 转成了.map((c) => c.id), reason, me.id) : null;
    // 确认里没改线的项不提；客户和项目改法相同的只说一次
    const 改了线 = [...new Set(改线.filter((x) => x.原线 !== x.新线).map((x) => `由${x.原线 || "—"}改为${x.新线}`))];
    await recordAudit({
      同笔: 归?.同笔,
      user: me, action: "assign", entity: "Customer", targets: { ids: 转成了.map((c) => c.id) },
      summary: `把 ${转成了.length} 名${b.customer}的销售负责人改为「${(await prisma.user.findUnique({ where: { id: salesOwnerId }, select: { name: true } }))?.name ?? salesOwnerId}」${改了线.length ? `，业务线${改了线.join("、")}` : ""}${reason ? `（${reason}）` : ""}${没转成.length ? `（${没转成.length} 名刚被别人改了负责人，没转）` : ""}`,
      // 原值也记下：撤销提示条过了时限（6 秒，≥100 位 10 秒），还能照着这里手工改回去（排查 D1）
      detail: { ids, salesOwnerId, 原负责人: 转成了.map((c) => ({ id: c.id, salesOwnerId: c.salesOwnerId })), ...(没转成.length ? { 没转成 } : {}), ...(reason ? { 转让原因: reason } : {}), ...(说明 ? { 转让说明: 说明, 随客户转的项目: 勾的 } : {}), ...(改线.length ? { 改线: 改线.map((x) => ({ 种: x.种, id: x.id, 原线: x.原线, 新线: x.新线 })), 确认人: me.id } : {}) },
    });
    归?.交();
  }
  revalidateCustomer();
  return {
    ok: true, updated: 转成了.length, unchanged: already, ...(await 没转和不存在(ids, res.count + already)), 带走, 带过来,
    原值: 转成了.map((c) => ({ id: c.id, 值: c.salesOwnerId })),
  };
}

/**
 * 选中的里面，算过的（改了的 + 本来就是的）以外还剩几条，分两种报：库里真没有了 = 不存在；
 * 还在，只是限定层看不到了 = 慢的一页，刚被别人转走，这次没转。要放开范围数，不然两种就混成一类
 */
async function 没转和不存在(ids: string[], 算过: number): Promise<{ missing: number; 没转?: number }> {
  const 还在 = await 看全部(() => prisma.customer.count({ where: { id: { in: ids } } }));
  const 没转 = Math.max(0, 还在 - 算过);
  return { missing: ids.length - 还在, ...(没转 ? { 没转 } : {}) };
}

/**
 * 直接转客户（不走交接）会随客户带给新负责人的同事待分配项目（= 接待分配，转过去清待分配就算持有；P-转-07）：
 * 加上手上已有的超了持有上限就不转，回一句说清谁、上限、现有几个、这次要分配几个（M-公海-18，11-09）。
 * 拦的只是同事待分配的（写之前数，写前核上限）；原负责人自己的项目跟着客户走算进接手人的持有数、但不拦，超了转完记超上限标记（记随转超上限，客户 11-29）；走交接的到确认那一步再核。
 * 11-11 起数和写在同一个事务里：两次分配同时进来，后到的那次数的时候先到的已经写完，不会两次都过
 */
async function 接待分配核上限(tx: Pick<Prisma.TransactionClient, "customer" | "project" | "customerOwnerLog" | "user" | "entCustomerMerge">, 规则: 组织规则, ids: string[], 新: string): Promise<void> {
  const 起 = await 持有上限起点(tx, 规则, 新);
  if (!起) return;
  await 写前核上限(tx, 起, await 数进手的持有项目(ids, 新, { 同事待分配: true }, tx), "分配");
}

/**
 * 批量直接转客户的写入（assignSalesOwner）：一个事务里核接待分配的持有上限、改负责人、名下的活和项目跟着走；超了抛 整批超上限 整批回滚。
 * 限定着改（企业版虚线上级只能看、团队版同事互看）：看得到的客户里有改不动的，那几位没换人，下面的项目和活也不能跟着走
 */
async function 接待分配写(ids: string[], salesOwnerId: string, 操作人: string, 逐项?: 逐项选项, 本线放行: ReadonlyMap<string, string> = new Map(), 已知移交: readonly 等确认的申请[] = [], 确认?: 线确认[]) {
  const 规则 = await 生效组织规则();
  const org = 有规矩("客户") ? await 权限组织() : null;
  return 整批或不做(() => 查完再写(async (tx) => {
    // 先记下每位原来归谁：他们没做完的活要跟着走（排查 B3）。
    // 客户状态也记下：一起带出线索公海的项目会让它重算（带走公海项目），记到那几行 pool-claim 上，撤销时原样还回（cust-status-undo.ts）
    const 动手时 = new Date();
    // 本线非下属的几位（放行）：判权限到写库之间被别人转走的整批拒（没被别人转走才往下写）；他们的读、写放开限定，别的客户照旧限定
    const 放 = [...本线放行.keys()], 放集 = new Set(放);
    if (放.length) {
      const 现 = await 看全部(() => 分段查(放, (段) => tx.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } })));
      if (现.length !== 放.length || 现.some((c) => c.salesOwnerId !== 本线放行.get(c.id))) throw new 整批超上限("有客户在你判完权限之后刚被别人转走了，这一批都没转，请刷新后重来");
    }
    const 其余 = ids.filter((id) => !放集.has(id));
    const 查换人 = (们: string[]) => 分段查(们, (段) => tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: salesOwnerId } }, select: { id: true, salesOwnerId: true, custStatus: true } }));
    const 换人的 = [...(await 查换人(其余)), ...(放.length ? await 看全部(() => 查换人(放)) : [])];
    if (await 公海挡(换人的.map((c) => c.id), tx)) throw new 整批超上限(刚进公海没转话); // T-0902：事务外那道 公海挡 查完到写之间刚进公海的
    if (org) await 直转前复核移交(tx, 换人的.map((c) => c.id), 已知移交);
    // 持有上限、跨线只是读，放行那几位在限定下读不到，整段放开读
    const 读放开 = <R,>(f: () => Promise<R>) => (放.length ? 看全部(f) : f());
    await 读放开(() => 接待分配核上限(tx, 规则, 换人的.map((c) => c.id), salesOwnerId));
    // 1212A-70f：判线和写入在同一个事务里（组织事务外已读好）；事务外那道 客户跨线问题 只是提前报错
    // T-1752：核确认 → 写确认线 → 换负责人 → 带走，出错整批回滚
    let 改线: 线确认[] = [];
    if (org) {
      const 核 = await 读放开(() => 转客户跨线(tx, org, 操作人, salesOwnerId, 换人的, 逐项?.随转 ?? [], 确认));
      if (核.拒 !== undefined) throw new 整批超上限(核.拒);
      改线 = 核.线;
      try { await 写确认线(tx, 改线); } catch (e) { throw e instanceof 线已变 ? new 整批超上限(e.message) : e; }
    }
    const res = { count: 0 };
    for (const 段 of 分片(换人的.map((c) => c.id).filter((id) => !放集.has(id)))) res.count += (await tx.customer.updateMany({ where: { id: { in: 段 }, salesOwnerId: { not: salesOwnerId } }, data: { salesOwnerId } })).count;
    for (const 段 of 分片(换人的.map((c) => c.id).filter((id) => 放集.has(id)))) res.count += (await 看全部(() => tx.customer.updateMany({ where: { id: { in: 段 }, salesOwnerId: { not: salesOwnerId } }, data: { salesOwnerId } }))).count;
    const 换成了 = res.count === 换人的.length ? 换人的 : await 看全部(async () => {
      const 已换 = new Set((await 分段查(换人的.map((c) => c.id), (段) => tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId }, select: { id: true } }))).map((c) => c.id));
      return 换人的.filter((c) => 已换.has(c.id));
    });
    const 带 = await 带走并记下在事务里(tx, 换成了.map((c) => ({ customerId: c.id, 旧: c.salesOwnerId })), salesOwnerId, 操作人, "assign", org, { ...逐项, 已确认的项目: 改线.filter((x) => x.种 === "项目").map((x) => x.id) });
    await 原状态记到出公海痕(tx, new Map(换成了.map((c) => [c.id, c.custStatus])), 动手时);
    return { res, 换成了, 带, 改线 };
  }, { timeout: 30_000 }));
}

/**
 * 单条改负责人（编辑页保存、就地改）：仍在写之前、事务外按此刻的数据核一遍接待分配，超了回那句话。
 * 这两条路改负责人走乐观锁 + 合并重试、带活另开事务，没并进同一个事务（并发合计超限的窗口还在，留后续）
 */
async function 接待分配超上限(ids: string[], 新: string): Promise<string | null> {
  const 规则 = await 生效组织规则();
  const r = await 整批或不做(() => 接待分配核上限(prisma, 规则, ids, 新));
  return r.ok ? null : r.超;
}

/**
 * 换负责人怎么走（批量转让、编辑页、就地改同一句，11-09）：
 *   null —— 当场换：转给自己（自己就是接手人）、不是企业版、市场成员的客户全给销售（P-转-17，X-46 ⑤ 也不走申请）
 *   "申请" —— 负责人本人转自己的客户（P-转-01 ①、X-20，客户 11-09 回执 X4）：申请移交，接手人确认后生效，「交接要确认」关着也走。
 *             一批里混着自己的和下属的，整批走申请（同 P-转-17「混了就整批确认」）；只有系统管理员转自己的按 ③ 直接转（条线总管理转自己的也走申请）
 * 单条（客户编辑页、就地改）和批量转让同一套（P-转-16，11-10）：不看「交接要确认」开关，负责人本人的走申请，别的（上级、条线总管理、系统管理员）直接转。
 * 开关「交接要确认」11-13 已从规则表拿掉（离职那头也早不读了）
 */
async function 转让走交接(me: { id: string; role: string }, to: string, ids: string[]): Promise<"申请" | null> {
  if (to === me.id || !有规矩("客户")) return null;
  if (await 都是市场转销售(ids, to)) return null;
  if (转自己客户要申请(me, await 权限组织())) {
    const 自己的 = await prisma.customer.count({ where: { id: { in: ids }, salesOwnerId: me.id, pool: { is: null } } });
    if (自己的) return "申请";
  }
  return null;
}

/**
 * 当场换负责人前：这几位有正在移交 / 交接中的（别人发起的也算）就整批拒（X-38 → P-转-05：交接中的不能再转让）。
 * 走交接那条路不用这个：发起转让交接 自己跳过已在路上的
 */
async function 移交中挡(ids: string[], to: string): Promise<string | null> {
  if (!有规矩("客户")) return null;
  // 本来就归接手人的不算换人，不拦
  const 要换 = (await 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: to } }, select: { id: true } }))).map((c) => c.id);
  // 12-22 异议：要换人的客户（或名下项目）有没裁定的转让异议，裁定前不能再转（判定页 #20）
  const 异议拦 = await 客户有未裁定异议(prisma, 要换, "再转");
  if (异议拦) return 异议拦;
  const 中 = await 交接中的客户(要换);
  if (!中.size) return null;
  const b = await getBusiness();
  return `${中.size} 名${b.customer}正在移交（等接手人确认），不能再转；要换人先撤回，或等对方拒收${中.size < 要换.length ? "，整批已阻止" : ""}`;
}

/** 换负责人前（当场换、发起交接都问）：要换人的客户名下有验证中的线索就整批拦（X-77，同 移交中挡 只看真要换的） */
async function 验证中挡(ids: string[], to: string): Promise<string | null> {
  if (!有规矩("客户")) return null;
  // 带「不等于」的 IN 过 999 位 Prisma 拆不了批（跨页全选一次最多 2000 位）：每段 500 位查
  const 要换 = (await 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: to } }, select: { id: true } }))).map((c) => c.id);
  return 客户有验证中线索(prisma, 要换);
}

/**
 * 这批要换人的客户全在市场成员手里、接手人是销售（P-转-17）：不走确认，当场转、只通知。看客户负责人，不看谁点的。
 * 批量转让（assignSalesOwner）和单条换负责人（编辑页 saveCustomer、就地改 patchCustomer）共用这一份
 */
async function 都是市场转销售(ids: string[], 接手人: string): Promise<boolean> {
  const org = await 权限组织();
  if (!org) return false;
  const 们 = await 分段查(ids, (段) => prisma.customer.findMany({
    where: { id: { in: 段 }, salesOwnerId: { not: 接手人 } },
    select: { salesOwnerId: true, pool: { select: { customerId: true } } },
  }));
  return 们.length > 0 && 们.every((c) => 算市场转客户(org, c, 接手人));
}
function 交接结果(r: BulkResult): { 交接中?: number; 交接已在路上?: number; 申请移交?: boolean } {
  return r.ok ? { 交接中: r.交接中 ?? 0, 交接已在路上: r.交接已在路上 ?? 0, ...(r.申请移交 ? { 申请移交: true } : {}) } : {};
}

/**
 * 企业版「交接中」的转让（负责人本人申请移交，P-转-16；测试清单 D10「交接完成前接手人看不到」）：
 * 负责人先不换，按原负责人一人一行记待确认（EntHandover），接手人在客户页确认了才换，
 * 联系人、沟通记录、名下自己的项目（同事在推的不随客户转，12-22）、没做完的活照老规矩一起走（customers/handover-actions.ts 确认交接）。
 * 判时 = 判权限之前读到的各归谁。已经在另一笔交接里的客户这次不再发起：同一位客户不能同时交给两个人（查和写在同一笔事务里，两人同时发起只成一笔）。
 * 只读的客户（虚线下属的）上面 虚线只读挡 已经整批拦了（条线总管理的本线非下属客户除外：本线能转的 放行，进得来、能发起）；企业版没有互看，这里看得到的就是改得动的或能转的
 */
async function 发起转让交接(me: { id: string; name: string }, ids: string[], 判时: readonly { id: string; salesOwnerId: string }[], to: string, already: number, reason: string | null, 申请 = false): Promise<BulkResult> {
  const b = await getBusiness();
  const 候选 = 判时.filter((c) => c.salesOwnerId !== to);
  const 写 = await 挂移交(me.id, 候选, to, reason);
  if (!写.ok) return { ok: false, error: 写.超 };
  const { 发起, 已在 } = 写.值;
  const n = 发起.reduce((a, h) => a + h.customerIds.length, 0);
  // 市场转销售（P-转-10）：接手人确认前就要知道客户上还有多少活留在原负责人手里
  const org = n ? await 权限组织() : null;
  for (const h of 发起) {
    const 算市场 = !!org && 算市场转客户(org, { salesOwnerId: h.from, pool: null }, to);
    await 交接通知(me, h.id, "发起", 算市场 ? h.customerIds.map((customerId) => ({ customerId, 原: h.from })) : undefined);
  }
  if (n) {
    const 接手 = (await prisma.user.findUnique({ where: { id: to }, select: { name: true } }))?.name ?? to;
    const 归 = reason && 原因填写开着() ? 随日志登原因("转让", 发起.flatMap((h) => h.customerIds), reason, me.id) : null;
    await recordAudit({
      同笔: 归?.同笔,
      user: me, action: "assign", entity: "Customer", targets: { ids: 发起.flatMap((h) => h.customerIds) }, // 真发起了交接的客户（已在交接中 / 本来就是接手人的不记）
      summary: `把 ${n} 名${b.customer}${申请 ? "申请移交" : "交接"}给「${接手}」，等对方确认后才换销售负责人${reason ? `（${reason}）` : ""}`,
      detail: { ids, salesOwnerId: to, 交接中: true, ...(申请 ? { 申请移交: true } : {}), 交接: 发起.map((h) => ({ id: h.id, 原负责人: h.from, 客户: h.customerIds })), ...(reason ? { 转让原因: reason } : {}) },
    });
    归?.交();
  }
  revalidateCustomer();
  return { ok: true, updated: 0, unchanged: already, ...(await 没转和不存在(ids, 候选.length + already)), 交接中: n, 交接已在路上: 已在, ...(申请 ? { 申请移交: true } : {}) };
}

/**
 * 撤销批量改负责人（2026-10-04 T-018）：负责人还给原来的人，**只还这次带过来的那几条活**（带过来）。
 * 原来撤销 = 反向再转一次，带走没做完的() 分不出「这次带过来的」和「新负责人本来就有的」，
 * 乙原本挂在这位客户上的待办、在谈商机也一起转给了甲——活悄悄换了人。和公海撤销领取（pool-actions 撤销公海）一个做法：
 *   - 只撤「现在还归新负责人」的：撤销之前又被人改给了别人的不动
 *   - 原负责人已经停用的不还（还给停用的人等于丢进黑洞），留在新负责人那儿
 *   - 带过来的活也只还「还挂在新负责人名下、还没做完」的
 * 看全部（团队版，lib/team-scope.ts）：业务员把自己的客户转给同事，客户一换人他就看不到了，限定着查撤不回来。
 * 所以要撤哪几位不靠限定定：要么是还给我自己（我刚转出去的），要么是我现在看得到的（公海里的）；
 * 并且这位最近一条换负责人记录得是我把他从原负责人换给新负责人的（是我刚换的）——原值是前端传的，不能光信它。
 * 企业版按原样回滚、不半撤（P-撤销-01，4B）：这一批里有一位撤不了、或带过来的活有一条已经不是转过去时的样子
 * （被删、被人改走、做完了），整批不动、回原因让人手工改；团队版照旧能撤的撤、撤不了的跳过。
 * 写都在一个事务里，按原负责人分组成批改（原来一位客户一个事务、项目逐个查逐个改）
 */
export async function 撤销改负责人(原值: { id: string; 值: string }[], 新负责人: string, 带过来?: 带走的): Promise<BulkResult> {
  const me = await requireUser();
  const b = await getBusiness();
  const 去重 = [...new Map(原值.map((x) => [x.id, x])).values()];
  const ids = 去重.map((x) => x.id);
  if (!ids.length) return { ok: true, updated: 0, unchanged: 0, missing: 0 };
  const 严 = 有规矩("客户");
  // 上千位一起撤：下面几处 IN 都按段查，不然过 999 个参数报错
  const 看得到 = new Set((await 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true } }))).map((c) => c.id));
  const 还归他 = new Set((await 分段查(ids, (段) => 看全部(() => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: 新负责人 }, select: { id: true } })))).map((c) => c.id));
  // 原负责人是无负责人占位账号的放过（同 撤销公海）：还给占位账号 = 回到没人负责，不是黑洞；停用的真人照旧不还
  const 在职的 = new Set((await prisma.user.findMany({ where: { id: { in: [...new Set(去重.map((x) => x.值))] }, OR: [{ active: true }, { email: 无负责人占位邮箱 }] }, select: { id: true } })).map((u) => u.id));
  // 只撤我自己刚才那一下（2026-10-28 越权排查）：原值、新负责人都是前端传的，不对上换负责人记录，业务员能把同事的客户「撤」给自己
  const 我换的 = await 是我刚换的(去重.map((x) => ({ customerId: x.id, 原: x.值, 现: 新负责人 })), me.id);
  const 能撤 = (x: { id: string; 值: string }) => 我换的.has(x.id) && 还归他.has(x.id) && (x.值 === me.id || 看得到.has(x.id));
  const 退 = 去重.filter((x) => 能撤(x) && 在职的.has(x.值));
  const 拒 = (原因: string) => ({ ok: false as const, error: `${原因}${ids.length > 1 ? "；为了不撤一半，这次一条都没改" : ""}，要改回请手工改` });
  if (严 && 退.length < ids.length) {
    const 改过 = 去重.filter((x) => !能撤(x)).length;
    const 停用 = 去重.filter((x) => 能撤(x) && !在职的.has(x.值)).length;
    return 拒([改过 ? `${改过} 位${b.customer}现在撤不了（负责人又改过，或过了撤销时限）` : "", 停用 ? `${停用} 位${b.customer}的原负责人已停用` : ""].filter(Boolean).join("；"));
  }
  if (!退.length) {
    revalidateCustomer();
    return { ok: true, updated: 0, unchanged: ids.length, missing: 0 };
  }
  await 钉住老签约();
  const 撤销org = 严 ? await 权限组织() : null;
  let 结果: { 退了: { id: string; salesOwnerId: string }[] } | { 错: string } | { 移交拦: string };
  const 作废的待裁定: EntTransferObjection[] = [];
  const 转让时刻 = new Map<string, Date>(); // 被撤那次转让的时刻（删记录前读出，收回通知只认不早于它的）
  try {
    结果 = await 看全部(() => 查完再写(async (tx) => {
      作废的待裁定.length = 0;
      转让时刻.clear();
      // 条件里再带一次新负责人：查完到这里之间被人改走了就不动（企业版：整批不动）
      const 还在 = new Set<string>();
      for (const 段 of 分片(退.map((x) => x.id))) for (const c of await tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: 新负责人 }, select: { id: true } })) 还在.add(c.id);
      const 这批 = 退.filter((x) => 还在.has(x.id));
      if (严 && 这批.length < 退.length) return { 错: `${退.length - 这批.length} 位${b.customer}的负责人刚又被改过` };
      const 移交拦 = 严 ? await 撤转让前查移交(tx, 这批.map((x) => x.id), 新负责人, "再直接转回原负责人") : null;
      if (移交拦) return { 移交拦 };
      if (严 && 带过来) {
        const 差 = await 带过来对不上(tx, 带过来, 这批.map((x) => x.id), 新负责人);
        if (差) return { 错: `一起转过去的计划、待办、商机、项目里有 ${差} 条已经被改过（换了人、做完了或删了）` };
      }
      const 组 = new Map<string, string[]>();
      for (const x of 这批) 组.set(x.值, [...(组.get(x.值) ?? []), x.id]);
      // T-1752：这次转让改过线、或按现在的线撤回去要确认的，整批不撤（动手写之前判完）
      for (const [原, cs] of 组) {
        if (!撤销org) break;
        const 时刻 = new Map<string, Date>(); // 每位被撤那次转让的时刻
        for (const 段 of 分片(cs)) for (const l of await tx.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, fromOwnerId: 原, toOwnerId: 新负责人 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { customerId: true, at: true } })) if (!时刻.has(l.customerId)) 时刻.set(l.customerId, l.at);
        const 拒话 = await 撤回要拒(tx, 撤销org, 原, 新负责人, 时刻, 带过来?.项目 ?? [], ids.length > 1 ? "，一条都没改" : "");
        if (拒话) return { 移交拦: 拒话 };
      }
      for (const [原, cs] of 组) {
        for (const 段 of 分片(cs)) await tx.customer.updateMany({ where: { id: { in: 段 }, salesOwnerId: 新负责人 }, data: { salesOwnerId: 原 } });
        // 企业版被撤的那条记录删掉、不另记（P-撤销-01），操作日志照记（下面 recordAudit）；
        // 12-22 审查 M2（口径 A8）：这次转让撤了，它记下的异议入口一起作废（可提 / 待裁定都标「已撤销」）；
        // 状态已是「待裁定」时撤销照常放行，先读出这几行，提交后通知异议人和裁定人
        if (严) {
          const 撤的记录: string[] = []; // 只作废这次转让的异议，别次的、项目已换去别家的不动（T-0767 / T-0775）
          for (const [k, v] of await 删被撤的换负责人记录(tx, cs, 原, 新负责人, me.id, 撤的记录)) 转让时刻.set(k, v);
          作废的待裁定.push(...(await 作废转让异议(tx, { 记录们: 撤的记录, 客户们: cs, 发起人: me.id, 接手方: 新负责人 }, "转让已被撤销，异议作废")));
        } else {
          await 记换负责人(tx, cs.map((customerId) => ({ customerId, from: 新负责人, to: 原 })), me.id, "undo");
        }
        if (!带过来) continue;
        const 这几位 = { in: cs };
        await 还带过来的活(tx, 带过来, 这几位, 新负责人, 原);
        if (严) await 还待分配状态(tx, 带过来, cs, 新负责人);
        await 还项目(tx, 带过来.项目, cs, 新负责人, 原, me.id);
        // 转客户时一起从线索公海带过来的（P-转-07）：放回线索公海；放不回去整批回滚
        if (严) {
          const 公海项目ids = (带过来.公海项目 ?? []).filter((p) => typeof p === "string");
          const 在这几位 = new Set(cs);
          const 们 = (await 分段查(公海项目ids, (段) => tx.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }))).filter((p) => 在这几位.has(p.customerId));
          // 带出公海时重算过的客户状态：各位这几个项目 pool-claim 上记的原值（cust-status-undo.ts），撤回项目公海 会删那一行，先读
          const 按客户 = new Map<string, string[]>();
          for (const p of 们) 按客户.set(p.customerId, [...(按客户.get(p.customerId) ?? []), p.id]);
          const 原状态 = new Map<string, string | null | undefined>();
          for (const [c, ps] of 按客户) 原状态.set(c, await 项目痕原状态(tx, ps));
          for (const p of 们) if (!(await 撤回项目公海(tx, p.id, 新负责人, me.id))) throw new 撤销对不上("一起从线索公海带过来的项目放不回去了");
          // 都放回去了（放不回去上面整批回滚）：原样还回；这位还有别的出公海没撤（前端少带了项目、刚才另一下）、老留痕没记的照旧用 撤回项目公海 里的重算
          for (const [c, v] of 原状态) await 写回出公海前状态(tx, c, v);
        }
      }
      return { 退了: 这批.map((x) => ({ id: x.id, salesOwnerId: x.值 })) };
    }, { timeout: 撤销事务超时(退.length) }));
  } catch (e) {
    if (e instanceof 撤销对不上) 结果 = { 错: e.message };
    else throw e;
  }
  if ("移交拦" in 结果) return { ok: false, error: 结果.移交拦 };
  if ("错" in 结果) return 拒(结果.错);
  const { 退了 } = 结果;
  if (作废的待裁定.length) await 通知撤销作废异议(作废的待裁定).catch((e) => console.warn("[异议] 撤销作废通知没发出：", e));
  // 这次转让发给接手人、还没读的「分给你」通知一起收回（已读的不动；只认这一批 id 的那一条）
  if (退了.length) await 收回分给你通知(新负责人, 退了.map((x) => x.id));
  // 原负责人那条「名下客户改给了别人」、市场管理改分发给原负责人 / 上级的一并收回（T-0443）：按原负责人分组，各自认自己那一批
  if (退了.length) await 收回撤销转让的通知(退了, 新负责人, 转让时刻);
  if (退了.length) {
    await recordAudit({
      user: me, action: "assign", entity: "Customer", targets: { ids: 退了.map((x) => x.id) },
      summary: `撤销了刚才的批量分配：${退了.length} 名${b.customer}的销售负责人改回原来的人`,
      detail: { ids: 退了.map((x) => x.id), 从: 新负责人, 改回: 退了 },
    });
  }
  revalidateCustomer();
  return { ok: true, updated: 退了.length, unchanged: ids.length - 退了.length, missing: 0 };
}

/**
 * 条线总管理撤回本线同事发起的转让（P-转-59，E-881 二）：规则和判定见 lib/enterprise/line-withdraw.ts。
 * 成立后和发起人自己撤销一样：负责人还给原负责人、被撤那条换负责人记录删掉，次数和钟照 M-公海-48（含 7 天护栏）还原；
 * 作废这次转让的异议；写操作日志（理由、操作人身份）；通知发起人和接手方（带理由）。发起人自己撤销（撤销改负责人）不动
 */
export async function 条线撤回转让(customerId: string, 理由: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  if (!能力("customer-pool")) return { ok: false, error: "没有这个功能" };
  // 权限挡先于参数校验：不是条线总管理，不看理由直接回
  const 组织 = await 权限组织();
  if (!组织 || !条线的线(组织, me.id)) return { ok: false, error: "只有条线总管理能撤回本线同事发起的转让" };
  const 说明 = (理由 ?? "").trim().slice(0, 理由上限);
  if (!说明) return { ok: false, error: "撤回要写理由" };
  const 判 = await 能撤回的转让(me, customerId, 说明, new Date());
  if (!判.ok) return { ok: false, error: 判.error };
  // 同 撤销改负责人：动到负责人之前先钉住老签约（要在事务外）
  await 钉住老签约();
  const 作废的待裁定: EntTransferObjection[] = [];
  let 在跟进 = false;
  let 原人停用 = false;
  let 移交拦: string | null = null;
  let 转让时刻: ReadonlyMap<string, Date> = new Map();
  const 成了 = await 看全部(() => 查完再写(async (tx) => {
    作废的待裁定.length = 0;
    在跟进 = false;
    原人停用 = false;
    移交拦 = null;
    // 判定后、进事务前发起人自撤又重转的：最近那条换负责人记录已不是判定时那条，撤回会删掉新的转让、按旧时刻算带走窗口，所以这里核同一条
    const 现最近 = await tx.customerOwnerLog.findFirst({ where: { customerId }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true } });
    if (现最近?.id !== 判.记录id) return false;
    // 有效沟通在事务里再复查一次（判定后接手方刚记的）
    if (await 接手方已有效沟通(customerId, 判.接手方, 判.转让时刻, new Date(), tx)) { 在跟进 = true; return false; }
    // 原负责人在职也在事务里复查（判定后刚停用的，不能把客户还给停用的人）
    if (!(await tx.user.findFirst({ where: { id: 判.原负责人, active: true }, select: { id: true } }))) { 原人停用 = true; return false; }
    // 接手方自己又发起了移交、还在等确认的不撤（T-0926）
    移交拦 = await 撤转让前查移交(tx, [customerId], 判.接手方);
    if (移交拦) return false;
    // T-1752：和撤销改负责人同一个判断（动手写之前判完）
    const 预带 = await 重建带走的(tx, customerId, 判.原负责人, 判.接手方, 判.转让时刻, 判.发起人);
    移交拦 = await 撤回要拒(tx, 组织, 判.原负责人, 判.接手方, new Map([[customerId, 判.转让时刻]]), 预带.项目 ?? []);
    if (移交拦) return false;
    const 还在 = await tx.customer.updateMany({ where: { id: customerId, salesOwnerId: 判.接手方 }, data: { salesOwnerId: 判.原负责人 } });
    if (还在.count !== 1) return false;
    转让时刻 = await 删被撤的换负责人记录(tx, customerId, 判.原负责人, 判.接手方, me.id);
    // 带过来的活和项目也还给原负责人（M-公海-48：撤销 = 没发生过）；第三方拿不到浏览器清单，服务端按 carriedFrom / 转让痕重建
    const 带 = await 重建带走的(tx, customerId, 判.原负责人, 判.接手方, 判.转让时刻, 判.发起人);
    await 还带过来的活(tx, 带, customerId, 判.接手方, 判.原负责人);
    await 还项目(tx, 带.项目, customerId, 判.接手方, 判.原负责人, me.id);
    作废的待裁定.push(...(await 作废转让异议(tx, { 记录们: [判.记录id], 客户们: [customerId], 发起人: 判.发起人, 接手方: 判.接手方 }, "转让已被条线总管理撤回，异议作废")));
    return true;
  }));
  if (!成了 && 在跟进) return { ok: false, error: 接手方在跟进话 };
  if (!成了 && 原人停用) return { ok: false, error: 原负责人停用话 };
  if (!成了 && 移交拦) return { ok: false, error: 移交拦 };
  if (!成了) return { ok: false, error: "这位客户的负责人刚又被改过，没有撤回；请刷新再看" };
  if (作废的待裁定.length) await 通知撤销作废异议(作废的待裁定).catch((e) => console.warn("[异议] 撤回作废通知没发出：", e));
  const 名 = new Map((await prisma.user.findMany({ where: { id: { in: [me.id, 判.发起人, 判.接手方, 判.原负责人] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const 客 = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, shortName: true, customerNo: true } }));
  await recordAudit({
    user: me, action: "assign", entity: "Customer", entityId: customerId,
    summary: `条线总管理「${名.get(me.id) ?? me.id}」撤回了「${名.get(判.发起人) ?? 判.发起人}」发起的转让：负责人由「${名.get(判.接手方) ?? 判.接手方}」改回「${名.get(判.原负责人) ?? 判.原负责人}」，理由：${说明}`,
    detail: { ids: [customerId], 条线总管理撤回: true, 操作人身份: "条线总管理", 理由: 说明, 发起人: 判.发起人, 接手方: 判.接手方, 改回: 判.原负责人 },
  });
  // 原负责人也告诉：发起的常是上级，不说他不知道客户回来了；他那条没读的「改给了别人」一并收掉（T-1548）
  await 收回撤销转让的通知([{ id: customerId, salesOwnerId: 判.原负责人 }], 判.接手方, 转让时刻);
  await notify([...new Set([判.发起人, 判.接手方, 判.原负责人])].filter((u) => u !== me.id), {
    kind: "交接", title: `转让被条线总管理撤回：${客?.name.trim() || (客 ? 通知里的客户名(客) : "客户")}`,
    body: `${名.get(me.id) ?? "条线总管理"} 撤回了这次转让（由 ${名.get(判.发起人) ?? "发起人"} 发起，接手方 ${名.get(判.接手方) ?? "接手方"}），客户已改回 ${名.get(判.原负责人) ?? "原负责人"}。理由：${说明}`,
    link: `/customers/${customerId}`, key: `line-withdraw:${customerId}:${判.记录id}`,
  }).catch((e) => console.warn("[通知] 撤回转让没发出：", e));
  revalidateCustomer();
  return { ok: true };
}

/** 撤销改负责人的事务超时：500 位以下用默认 15 秒（同单条），500 位及以上给 60 秒（不低于转让那一侧：接待分配写 30 秒、确认交接 30 秒） */
function 撤销事务超时(位数: number): number {
  return 位数 >= 500 ? 60_000 : 15_000;
}

/** 撤销做到一半发现对不上：抛它让事务整个回滚（查完再写 只对 SQLite 忙重试，这个原样抛出来） */
class 撤销对不上 extends Error {}

export async function bulkFollowStatus(ids: string[], followStatus: string): Promise<BulkResult> {
  const me = await requireUser();
  const b = await getBusiness();
  if (!ids.length) return { ok: true, updated: 0, unchanged: 0, missing: 0 };
  const 状态错 = 跟进不对(followStatus);
  if (状态错) return { ok: false, error: 状态错 };
  const 虚线 = await 虚线只读挡(defaultClient, ids);
  if (虚线) return { ok: false, error: 虚线 };
  const 挡 = await 挡字段(me.id, ["跟进状态"]);
  if (挡) return { ok: false, error: 挡 };
  // 企业版跟进状态是客户详情，只给负责人改（11-02）；勾了一位不归自己的就整批不改，免得改一半
  for (const id of 有规矩("客户") ? ids : []) {
    const 改挡 = await 改客户挡(me, id);
    if (改挡) return { ok: false, error: 改挡 };
  }

  // 读 / 写都按 500 一段（ids 可达跨页全选的上千位，带 not 的 where Prisma 不拆批）：见 bulk-follow-status-db.ts；先记下每位原来的状态给撤销用（排查 D1）
  const { already, 要改的, count } = await 查并改跟进状态(ids, followStatus);
  const res = { count };

  if (res.count) {
    await recordAudit({
      user: me, action: "assign", entity: "Customer", targets: { ids: 要改的.map((c) => c.id) },
      summary: `把 ${res.count} 名${b.customer}的跟进状态改为「${statusLabel(b, followStatus)}」`,
      detail: { ids, followStatus, 原状态: 要改的.map((c) => ({ id: c.id, followStatus: c.followStatus })) },
    });
  }
  revalidateCustomer();
  return {
    ok: true, updated: res.count, unchanged: already, missing: ids.length - res.count - already,
    原值: 要改的.map((c) => ({ id: c.id, 值: c.followStatus })),
  };
}

/* ---------- 签约 ---------- */

/** 命中查重时回传，供界面弹窗让人确认是不是真要再录一笔 */
export type ContractDuplicate = {
  amount: number;
  /** 币种（2026-10-03）：弹窗里按它显示金额 */
  currency: string;
  signedAt: string;
  remark: string | null;
};

export type SaveContractResult =
  | { ok: true; 联动?: 签约联动结果 }
  | { ok: false; error: string }
  | { ok: false; duplicate: ContractDuplicate };

/**
 * 登记签约时顺手收的尾：哪几个商机一起标赢单、哪几条计划 / 待办一起完成。
 *
 * 2026-09-28 审查 S3：签约和赢单原来是两条互不相通的线——签了 ¥86,000，
 * 商机还挂在「方案报价」、照样算进在谈金额；逾期计划也还在首页催你「先处理」
 * 一个已经签下来的人。弹窗里把这几样列出来、默认勾上，人可以取消勾选。
 * 服务端**只照勾选的做**，一项不勾就一项不动。
 */
export type 签约联动 = { 赢单: string[]; 完成计划: string[]; 完成待办: string[] };
export type 签约联动结果 = { 赢单: number; 完成计划: number; 完成待办: number };

/** 登记签约弹窗要列的东西：这位客户进行中的商机、没完成的计划和待办 */
export async function listContractLinks(customerId: string): Promise<{
  商机: { id: string; name: string; amount: number; stage: string; currency: string }[];
  计划: { id: string; subject: string; plannedAt: string }[];
  待办: { id: string; title: string; dueAt: string | null }[];
}> {
  await requireUser();
  // 只用项目模式整条拒（老的签约联动界面已被 只用项目挡老入口 挡住，防直接调用）；其余模式只核「看得到的客户」，不按项目过滤——与客户详情页口径一致（详情页只在只用项目模式滤）
  const 老入口 = await 只用项目挡老入口("合同");
  if (老入口) throw new Error(老入口);
  // 调用者得看得到这位客户（走限定层，同客户页）
  if (!(await 看得到的客户([customerId])).has(customerId)) throw new Error("没有找到这位客户");
  const [商机, 计划, 待办] = await Promise.all([
    prisma.opportunity.findMany({ where: { customerId, status: "OPEN" }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, amount: true, stage: true, ...带币种.商机 } }),
    prisma.followPlan.findMany({ where: { customerId, done: false }, orderBy: { plannedAt: "asc" }, select: { id: true, subject: true, plannedAt: true, plannedOn: true } }),
    prisma.task.findMany({ where: { customerId, done: false }, orderBy: { dueAt: { sort: "asc", nulls: "last" } }, select: { id: true, title: true, dueAt: true, dueOn: true } }),
  ]);
  return {
    商机: 商机.map(({ money: _m, ...o }) => ({ ...o, currency: 商机币种({ money: _m }) })),
    计划: 计划.map((x) => ({ ...x, plannedAt: scheduleValue(x.plannedAt, x.plannedOn)! })),
    待办: 待办.map((x) => ({ ...x, dueAt: scheduleValue(x.dueAt, x.dueOn) })),
  };
}

/**
 * 登记签约。
 *
 * 查重规则（业务上定的）：同一学员 + 同一金额 + 同一天，视为可能是同一笔。
 * 两个人各录一次同一笔，业绩合计会翻倍且系统不会察觉——这是最难事后发现的一类。
 * 但续费和分期本来就可能同额同日，所以只弹窗确认，不硬拦：force 传 true 就照录。
 */
export async function saveContract(input: {
  id?: string;
  customerId: string;
  amount: number;
  signedAt: Date;
  remark: string | null;
  /** 币种（2026-10-03）。不给：新登记用本位币，编辑保持原来的 */
  currency?: string | null;
  /** 用户已在弹窗里确认「确实是另一笔」 */
  force?: boolean;
  /** 一起收尾的商机 / 计划 / 待办（弹窗里勾上的）。只在新登记时生效，编辑一笔旧签约不牵动别的 */
  联动?: 签约联动;
}): Promise<SaveContractResult> {
  try {
    const me = await requireUser();
    const 老入口 = await 只用项目挡老入口("合同");
    if (老入口) return { ok: false, error: 老入口 };
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      return { ok: false, error: "签约金额必须为正数" };
    }
    if (!(input.signedAt instanceof Date) || !Number.isFinite(input.signedAt.getTime())) {
      return { ok: false, error: "日期格式不对或日期不存在" };
    }
    if (input.currency != null && !是币种(String(input.currency).toUpperCase())) return { ok: false, error: "不认识这个币种" };
    // 精确到分（外币常带小数）；Contract.amount 那一列是整数，照旧写四舍五入的值给老统计和导出用，精确值进 ContractMoney
    const 精确 = Math.round(input.amount * 100) / 100;
    if (精确 <= 0) return { ok: false as const, error: "签约金额必须大于 0" };
    const amount = Math.max(1, Math.round(精确));
    // 超过库里整数的上限（约 21 亿）：说一句，不让数据库抛（第二轮 r2-data）
    if (amount > 2_147_483_647) return { ok: false as const, error: "签约金额太大了，单笔最多 21 亿" };
  
    // 「同一天」按自然日算，不是 24 小时
    const dayStart = businessDayjs(input.signedAt).startOf("day").toDate();
    const dayEnd = businessDayjs(input.signedAt).add(1, "day").startOf("day").toDate();
    // 事务里只用 tx（lib/check-then-write.ts），本位币先在外面读好
    const 业务 = await getBusiness();
    const 本位币 = 业务.currency;
    // 外贸模版下签约界面上叫订单；原来同一个事务里另写一张 TradeOrder（订单号 / 付款方式 / 供应商），2026-10-29 连表删了，只记签约

    const data = {
      customerId: input.customerId,
      amount,
      signedAt: input.signedAt,
      remark: input.remark?.trim() || null,
    };
    const 学员 = await prisma.customer.findUnique({
      where: { id: input.customerId },
      select: { ...显名列, salesOwnerId: true, channelOwnerId: true },
    });

    // E-1011：签约顺手勾的计划 / 待办也只能是自己名下的（与 同事名下事项挡 同口径：系统管理员、非企业版不拦）；事务外先滤掉，避免事务里再开连接
    const 要收尾的 = input.联动 ? await 滤同事名下的联动(me, input.customerId, input.联动) : undefined;

    /*
      查重和落库在同一个事务里（2026-10-04 J-104）：原来两步分开，两个窗口同时点「登记」，
      两边都查不到对方、都写进去，业绩翻倍。现在后进来的那次查的时候前一笔已经在库里了，照样弹「可能重复」
    */
    const 落库 = await 查完再写(async (tx): Promise<{ duplicate: ContractDuplicate } | { 签约id: string; 币: string; 收尾?: Awaited<ReturnType<typeof 签约收尾>> }> => {
      if (!input.force) {
        // 同额要连币种一起比：同一天 US$ 100 和 ¥ 100 不是同一笔
        const 原币 = input.id && input.currency == null ? await tx.contractMoney.findUnique({ where: { contractId: input.id }, select: { currency: true } }) : null;
        const 这笔币 = input.currency != null ? 规整币种(input.currency) : input.id ? 签约币种({ money: 原币 }) : 本位币;
        const 同日同额 = await tx.contract.findMany({
          where: {
            customerId: input.customerId,
            amount,
            signedAt: { gte: dayStart, lt: dayEnd },
            ...(input.id ? { id: { not: input.id } } : {}),
          },
          select: { amount: true, signedAt: true, remark: true, ...带币种.签约 },
        });
        const hit = 同日同额.find((c) => 签约币种(c) === 这笔币);
        if (hit) {
          return {
            duplicate: {
              amount: 签约金额(hit),
              currency: 签约币种(hit),
              signedAt: hit.signedAt.toISOString(),
              remark: hit.remark,
            },
          };
        }
      }

      let 签约id: string;
      let 币: string;
      if (input.id) {
        await tx.contract.update({ where: { id: input.id }, data });
        签约id = input.id;
        币 = input.currency ?? (await tx.contractMoney.findUnique({ where: { contractId: input.id } }))?.currency ?? "CNY";
      } else {
        // 记下签约这一刻是谁的单（排查 B2）。编辑旧签约不改它：那笔业绩当时是谁的就一直是谁的
        const c = await tx.contract.create({
          data: { ...data, owner: { create: { salesOwnerId: 学员?.salesOwnerId ?? null, channelOwnerId: 学员?.channelOwnerId ?? null } } },
        });
        签约id = c.id;
        币 = input.currency ?? 本位币;
      }
      // 编辑一笔老签约（没有 ContractMoney）也补上这一行：金额刚被重写过，精确值以这次为准
      await 写签约金额(tx, 签约id, 币, 精确);
      // 客户状态与勾选的收尾也属于这一笔签约，中途失败必须一起回滚。
      if (!input.id) await tx.customer.update({
        where: { id: input.customerId }, data: { followStatus: "已签约", decisionStatus: "已决定报名" },
      });
      const 收尾 = !input.id && 要收尾的
        ? await 签约收尾(tx, input.customerId, 签约id, 要收尾的, me, (学员 ? 全称或显名(学员) : input.customerId))
        : undefined;
      return { 签约id, 币, 收尾 };
    });
    if ("duplicate" in 落库) return { ok: false, duplicate: 落库.duplicate };
    const { 签约id, 币, 收尾 } = 落库;
  
    await recordAudit({
      user: me, action: input.id ? "update" : "create", entity: "Contract", entityId: 签约id,
      // 外贸模版下日志照旧说「订单」（界面上就这么叫），只是不再带订单号
      summary: `${input.id ? "修改" : "登记"}「${(学员 ? 全称或显名(学员) : input.customerId)}」的${签约叫(业务)} ${显示金额(精确, 币)}` +
        (input.force ? "（已确认不是重复录入）" : ""),
      detail: { customerId: input.customerId, amount: 精确, currency: 币, signedAt: input.signedAt, force: !!input.force },
    });
  
    // 留痕仍为旁路：只在事务提交后写，失败的签约不会留下成功日志。
    for (const 日志 of 收尾?.日志 ?? []) await recordAudit(日志);
    if (收尾) await 计划办结(要收尾的?.完成计划 ?? []);
    const 联动 = 收尾?.结果;
    if (联动) for (const path of ["/follow-ups/plans", "/dashboard"]) revalidatePath(path);

    revalidateCustomer(input.customerId);
    return { ok: true, ...(联动 ? { 联动 } : {}) };
  } catch (e) {
    return 不在了(e);
  }
}

/** 签约联动里勾的计划 / 待办：同事名下的去掉（同事名下事项挡 同口径，按事项负责人判一次）。不是企业版原样返回 */
async function 滤同事名下的联动(me: Parameters<typeof 同事名下事项挡>[0], customerId: string, 勾: 签约联动): Promise<签约联动> {
  const [计划, 待办] = [
    await 分段查(勾.完成计划 ?? [], (段) => prisma.followPlan.findMany({ where: { id: { in: 段 }, customerId }, select: { id: true, ownerId: true } })),
    await 分段查(勾.完成待办 ?? [], (段) => prisma.task.findMany({ where: { id: { in: 段 }, customerId }, select: { id: true, ownerId: true } })),
  ];
  const 挡过 = new Map<string, boolean>();
  const 能动 = async (ownerId: string) => {
    if (!挡过.has(ownerId)) 挡过.set(ownerId, !(await 同事名下事项挡(me, customerId, ownerId)));
    return 挡过.get(ownerId)!;
  };
  const 留 = async (xs: { id: string; ownerId: string }[]) => { const 出: string[] = []; for (const x of xs) if (await 能动(x.ownerId)) 出.push(x.id); return 出; };
  return { ...勾, 完成计划: await 留(计划), 完成待办: await 留(待办) };
}

/** 同一事务中收尾；保留每类操作原来的留痕，提交后再写日志和刷新页面。 */
async function 签约收尾(
  tx: Prisma.TransactionClient, customerId: string, 签约id: string, 勾: 签约联动,
  user: { id: string; name: string }, 客户名: string,
): Promise<{ 结果: 签约联动结果; 日志: Parameters<typeof recordAudit>[0][] }> {
  const [商机, 计划, 待办] = await Promise.all([
    tx.opportunity.findMany({ where: { id: { in: 勾.赢单 ?? [] }, customerId, status: "OPEN" }, select: { id: true, name: true, amount: true, stage: true, probability: true } }),
    tx.followPlan.findMany({ where: { id: { in: 勾.完成计划 ?? [] }, customerId, done: false }, select: { id: true, subject: true } }),
    tx.task.findMany({ where: { id: { in: 勾.完成待办 ?? [] }, customerId, done: false }, select: { id: true, title: true } }),
  ]);
  const 日志: Parameters<typeof recordAudit>[0][] = [];
  const now = new Date();
  for (const o of 商机) {
    await tx.opportunity.update({ where: { id: o.id }, data: { status: "WON", stage: "赢单成交", probability: 100, activityAt: now } });
    await tx.opportunityClose.upsert({ where: { opportunityId: o.id }, create: { opportunityId: o.id, closedAt: now }, update: { closedAt: now } });
    const 记 = { contractId: 签约id, prevStage: o.stage, prevProbability: o.probability };
    await tx.contractWin.upsert({ where: { opportunityId: o.id }, create: { opportunityId: o.id, ...记 }, update: 记 });
    日志.push({ user, action: "update", entity: "Opportunity", entityId: o.id,
      summary: `商机「${o.name}」标记为赢单`, detail: { 状态: "赢单", 金额: o.amount } });
  }
  for (const p of 计划) {
    await tx.followPlan.update({ where: { id: p.id }, data: { done: true, doneAt: now } });
    日志.push({ user, action: "update", entity: "FollowPlan", entityId: p.id, summary: `完成跟进计划「${p.subject}」（${客户名}）` });
  }
  for (const t of 待办) {
    await tx.task.update({ where: { id: t.id }, data: { done: true, doneAt: now } });
    日志.push({ user, action: "update", entity: "Task", entityId: t.id, summary: `待办「${t.title}」标记为已完成` });
  }
  return { 结果: { 赢单: 商机.length, 完成计划: 计划.length, 完成待办: 待办.length }, 日志 };
}

/**
 * 删签约之前数一数：当初登记这笔时顺手标成赢单、现在还是赢单的商机有几个——删了会退回进行中（L-007）。
 * 确认框照着它说（第 2 期 2a：确认框说清会一起动什么）
 */
export async function 删签约前清点(id: string): Promise<{ 退回商机: string[] }> {
  await requireUser();
  const 赢下的 = await prisma.contractWin.findMany({
    where: { contractId: id, opportunity: { is: { status: "WON" } } },
    select: { opportunity: { select: { name: true } } },
  });
  return { 退回商机: 赢下的.map((w) => w.opportunity.name) };
}

/**
 * 删除签约记录。
 *
 * 删掉最后一笔后，学员的跟进状态会停在「已签约」但金额已归零，
 * 看板上就会长期挂着一条「已签约、金额 0」而没人提醒。
 * 退回到哪一档由界面弹窗让操作人自己选（也可以选择不动），系统不替人决定。
 */
export async function deleteContract(
  id: string,
  customerId: string,
  revertTo?: { followStatus: string; decisionStatus: string } | null,
): Promise<{ ok: true; remaining: number; 退回商机: number } | { ok: false; error: string }> {
  try {
    const me = await requireUser();
    const 老入口 = await 只用项目挡老入口("合同");
    if (老入口) return { ok: false, error: 老入口 };
    const b = await getBusiness();
  
    if (revertTo) {
      const 状态错 = 跟进不对(revertTo.followStatus) ?? 决策不对(revertTo.decisionStatus);
      if (状态错) return { ok: false, error: 状态错 };
    }
  
    // 删完就查不到金额了，先留一份
    const 待删 = await prisma.contract.findUnique({ where: { id }, select: { amount: true, signedAt: true, ...带币种.签约 } });
    // 这笔签约顺手赢下的商机（2026-10-04 L-007）。签约一删这几行跟着级联没了，先取出来
    const 赢下的 = await prisma.contractWin.findMany({ where: { contractId: id }, include: { opportunity: { select: { status: true } } } });
    // 原来外贸签约先在同一事务里明着删它那张 TradeOrder，2026-10-29 订单表删了，只删签约
    const gone = await prisma.contract.deleteMany({ where: { id, customerId } });
    if (gone.count === 0) {
      return { ok: false, error: "这条签约记录已经不在了（可能已删除）" };
    }
    /*
      退回签约前的阶段和概率（2026-10-04 L-007）。原来删签约不碰商机：签约没了、商机还挂赢单，本月赢单 / 漏斗 / 业绩一起虚高。
      只退「还是赢单」的：赢了之后离开过赢单的，ContractWin 那一行已经删了（opportunities/actions.ts 记结单）；
      这里再看一眼状态兜底——人改过的不许被盖掉。走 setOppStatus 的「还原」，留痕、结单时刻、刷新都在那里面。
      赢单前的阶段若是赢单成交（对齐之前的老数据），退到前一档，不能退出一张「进行中 + 赢单成交」的卡。
    */
    let 退回商机 = 0;
    for (const w of 赢下的) {
      if (w.opportunity.status !== "WON") continue;
      const 阶段 = w.prevStage === "赢单成交" || !OPP_STAGES.includes(w.prevStage as (typeof OPP_STAGES)[number]) ? "谈判审核" : w.prevStage;
      const r = await setOppStatus(w.opportunityId, "OPEN", { stage: 阶段, probability: w.prevProbability });
      if (r.ok) 退回商机++;
    }
  
    const remaining = await prisma.contract.count({ where: { customerId } });
    // 只在确实一笔不剩时才谈回退；还有别的签约就不该动状态
    if (revertTo && remaining === 0) {
      await prisma.customer.update({
        where: { id: customerId },
        data: { followStatus: revertTo.followStatus, decisionStatus: revertTo.decisionStatus },
      });
    }
  
    await recordAudit({
      user: me, action: "delete", entity: "Contract", entityId: id,
      summary: `删除签约 ${待删 ? 显示金额(签约金额(待删), 签约币种(待删)) : 显示金额(0)}` +
        (revertTo && remaining === 0 ? `，跟进状态退回「${statusLabel(b, revertTo.followStatus)}」` : "") +
        (remaining ? `，该${b.customer}还剩 ${remaining} 笔` : "") +
        (退回商机 ? `，${退回商机} 个当初顺手标成赢单的商机退回进行中` : ""),
      detail: { customerId, amount: 待删?.amount, signedAt: 待删?.signedAt, revertTo, remaining, 退回商机 },
    });
  
    revalidateCustomer(customerId);
    return { ok: true, remaining, 退回商机 };
  } catch (e) {
    return 不在了(e);
  }
}

/* ---------- 记录页的行内编辑 ---------- */

/** 单格改负责人：检查的这会儿负责人被别人改走了（代码体检 C2） */
const 负责人刚被改过 = "负责人刚被别人改过，这次没有改，刷新后再看";

/**
 * 记录页里能直接点着改的字段。推荐关系（要重算归属）仍走完整表单；姓名只有企业版的全称（资料卡第一行）能点着改，桌面端照旧走完整表单。
 * 电话、客户地址 11-04 起也能直接改（用户：改成直接可编辑，不用再点按钮）：电话照完整表单那套查重（见下面 phone 那段），
 * 所在地区四格一起交，走 patchCustomerRegion
 */
const PATCHABLE = ["name", "school", "major", "grade", "remark", "expectedSignAt", "followStatus", "decisionStatus", "custStatus", "salesOwnerId", "channelOwnerId", "shortName", "assignWay", "customerType", "customerAttr", "phone", "addrDetail", ...外贸键] as const;
/** 只有企业版能点着改的几格（迁移 072）：开关关着不收 */
const 企业版才有的格: readonly string[] = ["name", "shortName", "assignWay", "customerType", "customerAttr", "addrDetail"];
export type PatchableKey = (typeof PATCHABLE)[number];

/**
 * 只改一个字段。和 saveCustomer 的整表提交不同，单字段写入天然不会覆盖别人改的其它字段，
 * 所以不需要快照比对；留痕照记。
 */
/**
 * 就地改一格。ok 时带回 值 = 服务端最后存下的样子（规整过的；没动 = 库里现值）：格子按它显示，不按人敲的那串（11-17 员工反馈：
 * 电话格敲了带字母的串，原来显示到刷新才变回去）。不是一串字的格（日期、负责人）不带
 */
export async function patchCustomer(id: string, key: PatchableKey, value: string | null, 确认?: 确认单位名): Promise<{ ok: true; 值?: string | null; 带走?: 带走数; 交接中?: number; 交接已在路上?: number; 申请移交?: boolean } | 名称挡> {
  const me = await requireUser();
  const b = await getBusiness();
  if (!PATCHABLE.includes(key) || (企业版才有的格.includes(key) && !有规矩("客户"))) return { ok: false, error: "这个字段不能在这里改" };
  // 团队互看：同事的客户读得到、改不了（lib/team-scope.ts），外贸档案那几格也一样
  // 改负责人这一格：条线总管理对本线非下属的客户不说「只能看」（企业版换人一律走转让框，后面照拦、提示「请用转让」）；转不了的照旧说只读
  const 本线转 = key === "salesOwnerId" && (await 本线能转的(me, [id])).has(id);
  if (!本线转 && (await 同事的客户(defaultClient, id))) return { ok: false, error: await 只读话(defaultClient) };
  // 改负责人：进来先记下这一刻的负责人，下面各道检查都按它判，最后按「还是这位」条件写（代码体检 C2，仿 X-89）。
  // 读不到（删了、看不到）不在这里回，留给下面各道检查说各自的原因
  const 进来时负责人 = key === "salesOwnerId" ? (await prisma.customer.findUnique({ where: { id }, select: { salesOwnerId: true } }))?.salesOwnerId : undefined;
  // 企业版：换负责人走转让那条规矩（只转自己的；管理、总管理随便转），公海里的走领取 / 分配；别的格只有负责人能改
  const 归属挡 = key === "salesOwnerId" ? await 转让挡(me, [id], value ?? undefined) ?? await 公海挡([id]) : await 改客户挡(me, id);
  if (归属挡) return { ok: false, error: 归属挡 };
  // 12-22：行内改负责人旁路关掉，换人一律走「转让」（原因必填、同事项目逐项选）；没换的不拦
  if (有规矩("客户") && key === "salesOwnerId" && 进来时负责人 !== undefined && value !== 进来时负责人) return { ok: false, error: 换负责人请用转让话 };
  const 挡 = 客户列字段[key] ? await 挡字段(me.id, [客户列字段[key]]) : null;
  if (挡) return { ok: false, error: 挡 };
  // 动到归属的几格（负责人、渠道负责人、来源、推荐人）之前先钉住老签约（排查 X1 / 复查 R）
  if (["salesOwnerId", "channelOwnerId", "channelId", "referrerCustomerId"].includes(key)) await 钉住老签约();

  let v = typeof value === "string" ? value.trim() : value;
  // 格子里回填的是打过码的名字（T-1099）：没动的那几段换回原号，认不出拒
  if (typeof v === "string" && (key === "name" || key === "shortName")) { const 关 = await 入口名字把关("Customer", id, { [key]: v }); if (!关.ok) return 关; v = 关.data[key]; }
  if (key === "remark") {
    const 太长 = 企业版客户太长(b.customer, { remark: v }, await prisma.customer.findUnique({ where: { id }, select: { name: true, remark: true } }));
    if (太长) return { ok: false, error: 太长 };
  }
  /*
    外贸档案那五格（2026-10-05）在旁表 CustomerExtra 里，单独写、单独留痕
  */
  if ((外贸键 as readonly string[]).includes(key)) {
    const k = key as keyof 外贸档案;
    // 企业版客户级别只有 S / A / B / C（定稿 P5 第 23 条），不走外贸那套 A–D
    const 企业级 = 有规矩("客户") && k === "level";
    const 企级 = 企业级 ? 认企业级别(v) : null;
    if (企业级 && 企级 === undefined) return { ok: false, error: "客户级别只能是 S / A / B / C" };
    const r: { ok: true; v: string | null } | { ok: false; error: string } = 企业级 ? { ok: true, v: 企级 ?? null } : 规整外贸格(k, k === "country" ? 认国家(v) : v);
    if (!r.ok) return r;
    const 空格错 = k === "wechat" ? 企业清微信(v).空格错 : undefined;
    if (空格错) return { ok: false, error: 空格错 };
    const 人 = await prisma.customer.findUnique({ where: { id }, select: { ...显名列, extra: true } });
    if (!人) return { ok: false, error: `这条${b.customer}已被删除` };
    const 原 = 人.extra?.[k] ?? null;
    if (原 === r.v) return { ok: true, 值: 原 };
    const 写 = await 查占写档案(id, { [k]: r.v }, me.id);
    if (写.错) return { ok: false, error: 写.错 };
    await recordAudit({
      user: me, action: "update", entity: "Customer", entityId: id,
      summary: `修改${b.customer}${客户引(人)}：${外贸字段名[k]}`,
      detail: [{ 字段: 外贸字段名[k], 原值: 原 ?? "（空）", 新值: r.v ?? "（空）" }],
    });
    revalidatePath(`/customers/${id}`);
    revalidatePath("/customers");
    await 客户存了推项目(me, id);
    return { ok: true, 值: r.v };
  }
  const data: Record<string, unknown> = {};
  /** 改了名的原名（企业版）：写的那一步在事务里查同名 */
  let 改名自: string | null = null;
  let 确认了 = "";
  if (key === "followStatus") {
    const 错 = 跟进不对(v);
    if (错) return { ok: false, error: 错 };
    data.followStatus = v;
  } else if (key === "decisionStatus") {
    const 错 = 决策不对(v);
    if (错) return { ok: false, error: 错 };
    data.decisionStatus = v;
  } else if (key === "custStatus") {
    // 客户状态只有企业版有（字典 custStatus）；开关关着不收
    if (!有规矩("客户")) return { ok: false, error: "这个字段不能在这里改" };
    if (await 客户状态自动()) return { ok: false, error: "客户状态按项目自动算，不能手改" };
    const 原 = await prisma.customer.findUnique({ where: { id }, select: { custStatus: true } });
    if (!原) return { ok: false, error: `这条${b.customer}已被删除` };
    const r = await 定客户状态(v ?? null, 原.custStatus, false);
    if ("error" in r) return { ok: false, error: r.error };
    data.custStatus = r.值;
  } else if (key === "salesOwnerId") {
    if (typeof v !== "string" || !v || !(await 在职(v))) return { ok: false, error: "负责人不存在或已停用" };
    const 不行 = await 不能接收(v, 接收方式of(me.id, v), await 手工退回放行手拨(prisma, me.id, v, { customerIds: [id] }));
    if (不行) return { ok: false, error: 不行 };
    const 非销售 = await 客户分出后只能销售(v, [id]); // T-0226：就地改负责人
    if (非销售) return { ok: false, error: 非销售 };
    const 跨线 = await 客户跨线问题(v, [id]); // 1212A-70：就地改负责人不跨业务线
    if (跨线) return { ok: false, error: 换成本人话(跨线, v === me.id) };
    const 冷却满 = await 客户冷却问题([id], v, me.id); // E-926 二：先回收暂停、再冷却
    if (冷却满) return { ok: false, error: 冷却满 };
    const 验 = await 验证中挡([id], v);
    if (验) return { ok: false, error: 验 };
    // 负责人本人转自己的（申请移交，X-20、P-转-16，不看开关）：先发起申请，负责人不换；上级、系统管理员直接转；市场成员的客户转给销售不走确认（P-转-17）
    const 走法 = await 转让走交接(me, v, [id]);
    if (走法) {
      const 现 = await prisma.customer.findUnique({ where: { id }, select: { salesOwnerId: true } });
      if (!现) return { ok: false, error: `这条${b.customer}已被删除` };
      if (现.salesOwnerId !== v) {
        const r = await 发起转让交接(me, [id], [{ id, salesOwnerId: me.id }], v, 0, null, 走法 === "申请");
        return r.ok ? { ok: true, ...交接结果(r) } : r;
      }
    }
    const 中 = await 移交中挡([id], v);
    if (中) return { ok: false, error: 中 };
    const 超 = await 接待分配超上限([id], v);
    if (超) return { ok: false, error: 超 };
    data.salesOwnerId = v;
  } else if (key === "channelOwnerId") {
    // 清空 = 恢复跟着推荐链走；给了人 = 手工钉死。只动这一条学员，不影响任何其他人
    if (v) {
      if (typeof v !== "string" || !(await 在职(v))) return { ok: false, error: "渠道负责人不存在或已停用" };
      data.channelOwnerId = v;
    } else {
      const cur = await prisma.customer.findUnique({ where: { id }, select: { channelId: true, referrerCustomerId: true } });
      if (!cur) return { ok: false, error: `这条${b.customer}已被删除` };
      data.channelOwnerId = (await resolveAttribution(cur)).channelOwnerId;
    }
  } else if (key === "name") {
    /*
      企业版全称就地改（员工反馈：负责人改不了全称；P-判定-02 负责人能编辑、P-抬头-03 全称排资料卡第一行）。
      规矩同 saveCustomer 编辑：长度按 企业版客户太长；T-0724 起动了名字先按三档判、再查同名（改名不能绕开「同名不能新建」）。
      11-19 起全称选填（同 saveCustomer）：清空照存空串，资料卡、列表按抬头 / 客户显名兜底；非企业版照旧不许清空
    */
    if (!有规矩("客户") && !hasVisibleText(v)) return { ok: false, error: `请填写${b.customer}全称` };
    const 原 = await prisma.customer.findUnique({ where: { id }, select: { name: true, remark: true } });
    if (!原) return { ok: false, error: `这条${b.customer}已被删除` };
    const 名 = hasVisibleText(v) ? (v as string).trim() : "";
    if (名 === 原.name || (有规矩("客户") && 名 && 名 === 原.name.trim())) return { ok: true, 值: 原.name };
    // T-0353（E-1033 同口径）：原来有名字的不许清空，明确提示；原本就空名的老客户不受影响（名 === 原.name 已先放行）
    if (有规矩("客户") && !名 && hasVisibleText(原.name)) return { ok: false, error: 新建客户名必填话 };
    const 太长 = 企业版客户太长(b.customer, { name: 名 }, 原);
    if (太长) return { ok: false, error: 太长 };
    if (有规矩("客户") && 名) {
      const 名挡 = await 核改的名(id, 名, 确认);
      if (名挡) return 名挡;
      改名自 = 原.name;
      if (判客户名({ 名 }).档 === "提醒") 确认了 = 已确认单位名话([名]);
    }
    data.name = 名;
  } else if (key === "shortName") {
    const 简 = (v ?? "").replace(/\s+/g, " ") || null;
    if (简 && 简.length > 简称上限) return { ok: false, error: `客户简称最多 ${简称上限} 个字` };
    if (简) {
      const 原 = await prisma.customer.findUnique({ where: { id }, select: { shortName: true } });
      if (简 !== 原?.shortName?.trim()) {
        const 名挡 = await 核改的名(id, 简, 确认, 简称格);
        if (名挡) return 名挡;
        if (判客户名({ 名: 简 }).档 === "提醒") 确认了 = 已确认单位名话([简]);
      }
    }
    data.shortName = 简;
  } else if (key === "assignWay") {
    const 原 = await prisma.customer.findUnique({ where: { id }, select: { assignWay: true } });
    if (!原) return { ok: false, error: `这条${b.customer}已被删除` };
    const 落 = 核分配方式落值(v, 原.assignWay, { ...(await 分配方式五值名()), 旧映射: 旧分配方式转五值 }); // T-0710：只认五种；库里是旧值、原样带回 = 不写
    if (落.动作 === "拒") return { ok: false, error: 落.错 };
    if (落.动作 === "不动") return { ok: true, 值: 原.assignWay }; // 同上面「名 === 原.name」：不动就直接返回，不走 update、不留空痕、不推项目
    data.assignWay = 落.值;
    Object.assign(data, 人工改分配方式的锁(原.assignWay, 落.值)); // 1213A-B3：人工改 = 锁定，同一条 update 写
  } else if (key === "customerType") {
    const 原 = await prisma.customer.findUnique({ where: { id }, select: { customerType: true } });
    if (!原) return { ok: false, error: `这条${b.customer}已被删除` };
    if (v && v !== 原.customerType && !(await 可选项("custType")).includes(v)) return { ok: false, error: `客户类型「${v}」不在可选范围内，请刷新后重选` };
    data.customerType = v || null;
  } else if (key === "customerAttr") {
    const 原 = await prisma.customer.findUnique({ where: { id }, select: { customerAttr: true } });
    if (!原) return { ok: false, error: `这条${b.customer}已被删除` };
    if (v && v !== 原.customerAttr && !(await 可选项("custAttr")).includes(v)) return { ok: false, error: `客户属性「${v}」不在可选范围内，请刷新后重选` };
    data.customerAttr = v || null;
  } else if (key === "phone") {
    // 企业版客户没有电话（E-260，客户「客户没有电话这一说法」）：号码一律记在联系人上，客户详情不再摆电话格，这里也不认
    if (有规矩("客户")) return { ok: false, error: `${b.customer}没有电话，号码请记在联系人上` };
    /*
      电话：和 saveCustomer 编辑时同一条规矩——打码的样子认回原号；原样没动的不规整、不查重；
      原来有号码的不许清空；换了号先查本机（看全部，同事名下的也比），再问服务端同事那边有没有
    */
    const 原 = await prisma.customer.findUnique({ where: { id }, select: { phone: true } });
    if (!原) return { ok: false, error: `这条${b.customer}已被删除` };
    const 号 = String(认回打码号(v, 原.phone) ?? "").trim();
    if (号 === (原.phone ?? "")) return { ok: true, 值: 原.phone };
    const 电话 = 查电话(号, { 必填: Boolean(原.phone) });
    if (!电话.ok) return { ok: false, error: 电话.error };
    if (电话.phone === 原.phone) return { ok: true, 值: 原.phone };
    if (电话.phone) {
      const dup = await 看全部(async () => prisma.customer.findFirst({
        where: { AND: [await 同号条件(prisma, 电话.phone, await 分机留存起()), { id: { not: id } }] },
        select: 撞到的字段,
      }));
      if (dup) return { ok: false, error: await 撞号说法(`手机号 ${电话.phone}`, dup, await 读的我(defaultClient), b.customer, me.id) };
      const 撞 = await 问同事("phone", 电话.phone, id);
      if (撞) return { ok: false, error: 同事撞号说法(`手机号 ${电话.phone}`, 撞.同事, b.customer, false) };
    }
    data.phone = 电话.phone;
  } else if (key === "addrDetail") {
    const 详 = 规整详细地址(v);
    if (!详.ok) return { ok: false, error: 详.error };
    data.addrDetail = 详.值;
  } else if (key === "expectedSignAt") {
    const previous = await prisma.customer.findUnique({ where: { id }, select: { expectedSignAt: true, expectedSignOn: true } });
    const parsed = parseSignDate(v, previous ?? undefined);
    if (!parsed) return { ok: false, error: "日期格式不对或日期不存在" };
    data.expectedSignAt = parsed.at;
    data.expectedSignOn = parsed.on;
  } else {
    data[key] = v || null;
  }

  const before = await prisma.customer.findUnique({ where: { id }, select: { ...显名列, expectedSignOn: true, [key]: true } as never });
  if (!before) return { ok: false, error: `这条${b.customer}已被删除` };
  let 带了: Awaited<ReturnType<typeof 带走并记下在事务里>> | undefined;
  if (key === "salesOwnerId" && 进来时负责人 !== undefined) {
    /*
      两个人同时把同一位改给不同的人：原来无条件写，后到的盖先到的，两位接手人都收到「分给你」。
      按「负责人还是进来时那位」条件写；0 行 = 检查的这会儿被别人改走了：不写、不留痕、不带走活、不通知
    */
    if ((before as { salesOwnerId?: string }).salesOwnerId !== 进来时负责人) return { ok: false, error: 负责人刚被改过 };
    // 换负责人的记录、名下的活跟着走，和改负责人同一个事务（11-18 复盘第 5 类：原来改完另开事务带活）；组织事务外读
    const 换人org = 有规矩("客户") ? await 权限组织() : null;
    const 改 = await 查完再写(async (tx) => {
      // 1212A-70f：判线和写入在同一个事务里（事务外那道只是提前报错）；组织事务外读好
      const 跨线 = 换人org && 进来时负责人 !== data.salesOwnerId ? await 客户跨线问题(data.salesOwnerId as string, [id], tx, 换人org) : null;
      if (跨线) throw new 整批超上限(换成本人话(跨线, data.salesOwnerId === me.id));
      const r = await tx.customer.updateMany({ where: { id, salesOwnerId: 进来时负责人 }, data });
      if (!r.count || 进来时负责人 === data.salesOwnerId) return { count: r.count, 带: undefined };
      return { count: r.count, 带: await 带走并记下在事务里(tx, [{ customerId: id, 旧: 进来时负责人 }], data.salesOwnerId as string, me.id, "assign", 换人org) };
    }, { timeout: 30_000 }).catch((e: unknown) => { if (e instanceof 整批超上限) return e; throw e; });
    if (改 instanceof 整批超上限) return { ok: false, error: 改.话 };
    带了 = 改.带;
    if (!改.count) {
      const 现 = await 看全部(() => prisma.customer.findUnique({ where: { id }, select: { salesOwnerId: true } }));
      if (!现) return { ok: false, error: `这条${b.customer}已被删除` };
      if (现.salesOwnerId !== 进来时负责人) return { ok: false, error: 负责人刚被改过 };
      // 负责人没变却改不到：限定层挡的（只读的客户），原来单条 update 在这里抛，照旧说只读
      return { ok: false, error: await 只读话(defaultClient) };
    }
  } else if (改名自 !== null) {
    // 查同名和写在同一个事务里：两人同时改成 / 建成同一个名字，先提交的算数（T-0724）
    const 撞 = await 查完再写(async (tx) => {
      if (await 改名撞同名(tx, id, 改名自, String(data.name))) return true;
      await tx.customer.update({ where: { id }, data });
      return false;
    });
    if (撞) return { ok: false, error: 改名同名话 };
  } else await 带卡记号(me.id, (db) => db.customer.update({ where: { id }, data }), () => ({ 记录: 状态记录(id, key), 客户: id, 种类: "改档" }));
  const labels = customerFieldLabels(b);
  await recordAudit({
    user: me, action: "update", entity: "Customer", entityId: id,
    summary: `修改${b.customer}${客户引(before as { id: string; name: string; shortName: string | null; customerNo: number | null })}：${labels[key] ?? key}${确认了}`,
    detail: describeCustomerChanges([key], before as Record<string, unknown>, data, labels),
  });
  // 换了销售负责人：原负责人在他身上没做完的活跟着走（排查 B3），已在上面改负责人的同一个事务里做完；提交了才通知被带走项目的同事（P-转-19）
  const 原负责人 = (before as { salesOwnerId?: string }).salesOwnerId;
  const 带 = 带了;
  if (带?.同事待分配.length) await 同事待分配随客户通知(me.id, data.salesOwnerId as string, 带.同事待分配);
  const 带走 = 带?.数;
  if (key === "salesOwnerId" && 原负责人 && 原负责人 !== data.salesOwnerId && !带走?.没转成) {
    await 分给你通知(me, data.salesOwnerId as string, [id], undefined, 带?.留下);
    await 市场改分通知(me, [{ 原: 原负责人, 新: data.salesOwnerId as string, customerId: id }]);
  }
  revalidatePath(`/customers/${id}`);
  revalidatePath("/customers");
  await 客户存了推项目(me, id);
  const 存的 = data[key];
  return { ok: true, 带走, ...(key !== "salesOwnerId" && (typeof 存的 === "string" || 存的 === null) ? { 值: 存的 } : {}) };
}

/**
 * 所在地区（国家地区 / 省 / 市 / 区）一起改（企业版，11-04 就地编辑）：四格是一个选择器选出来的，拆开存会存出「中国 + 别国的市」。
 * 规矩同 patchCustomer：同事的客户只读、只有负责人能改、规整同完整表单（规整地址），没变就不写，留痕只记变了的格
 */
export async function patchCustomerRegion(id: string, 址: Partial<客户地址>): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  const b = await getBusiness();
  if (!有规矩("客户")) return { ok: false, error: "这个字段不能在这里改" };
  if (await 同事的客户(defaultClient, id)) return { ok: false, error: await 只读话(defaultClient) };
  const 挡 = await 改客户挡(me, id);
  if (挡) return { ok: false, error: 挡 };
  const r = 规整地址(址);
  if (!r.ok) return r;
  const before = await prisma.customer.findUnique({ where: { id }, select: { ...显名列, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true } });
  if (!before) return { ok: false, error: `这条${b.customer}已被删除` };
  const 变了 = (Object.keys(r.值) as (keyof 客户地址)[]).filter((k) => (before[k] ?? null) !== r.值[k]);
  if (!变了.length) return { ok: true };
  await prisma.customer.update({ where: { id }, data: r.值 });
  const labels = customerFieldLabels(b);
  await recordAudit({
    user: me, action: "update", entity: "Customer", entityId: id,
    summary: `修改${b.customer}${客户引(before)}：所在地区`,
    detail: describeCustomerChanges(变了, before as Record<string, unknown>, r.值, labels),
  });
  revalidatePath(`/customers/${id}`);
  revalidatePath("/customers");
  await 客户存了推项目(me, id);
  return { ok: true };
}

/**
 * 客户表单里「推荐人 → 已有客户」的候选，表单打开时才来取（2026-10-20）。
 *
 * 原来客户列表页和详情页出页时就把全部客户的 id + 名字塞进页面数据：1 万客户时
 * 光这一项就几百 KB，每次进列表都要传、要解析，可大多数时候根本没人点开这个下拉。
 * 口径照旧（lib/options.ts 的 可选客户：按名字排，团队里看不到的照旧看不到），
 * 排除自己由表单那边做（原来详情页传了 除了=自己，表单里也滤了一遍，两层是一回事）。
 */
export async function 推荐人候选(): Promise<{ id: string; name: string }[]> {
  await requireUser();
  return 可选客户();
}


/**
 * 客户页「选择全部 M 位（按当前筛选）」（跨页全选）：按页上同一份筛选条件取全部客户 id，供批量转让用。
 * 只是取候选名单，不放宽任何权限：名单走客户读范围（看不到的本来就不出），虚线下属 / 别线的只读客户在这里剔掉（同复选框不可勾）；条线总管理名下本线非下属的只读客户能转让、复选框能勾，不剔（本线能转的），
 * 之后 assignSalesOwner 对每一位照旧逐条判（转让挡、公海挡……），有一位不行整批拒。
 * 上限 2000 位，超了不取、提示缩小筛选；按 id 键集每段 500 位取，不一次拉全表，也不拼上千个参数的 IN
 */
const 全选上限 = 2000;
const 全选每段 = 500;
export async function 取全部客户ids(条件: 客户条件): Promise<{ ok: true; ids: string[]; 只读: number; 无权: number } | { ok: false; error: string }> {
  const me = await requireUser();
  // 有认不出的条件整个拒绝，不丢掉它照选（见 认得的条件）
  const 干净 = await 认得的条件(条件, me.id);
  if (!干净) return { ok: false, error: "有筛选条件没认出来，没有选。请刷新页面，核对筛选后再选" };
  const where = await 客户筛选条件(干净);
  const 全 = { AND: [where, { deletedAt: null }] };
  const 总 = await prisma.customer.count({ where: 全 });
  if (总 > 全选上限) return { ok: false, error: `按当前筛选有 ${总} 位，超过一次最多选 ${全选上限} 位，请先缩小筛选范围` };
  const ids: string[] = [];
  let 只读 = 0;
  let 无权 = 0;
  // 企业版再按转让权限剔：无权转的、已在移交中的（转的时候会整批拒），和只读一样先剔掉，条上说清剔了几位；转的时候照旧逐条判兜底
  const org = 有规矩("客户") ? await 权限组织() : null;
  let 尾: string | undefined;
  for (;;) {
    const 段 = await prisma.customer.findMany({
      where: { AND: [全, ...(尾 ? [{ id: { gt: 尾 } }] : [])] },
      orderBy: { id: "asc" },
      take: 全选每段,
      select: { id: true },
    });
    if (!段.length) break;
    尾 = 段[段.length - 1].id;
    const 段ids = 段.map((r) => r.id);
    // 条线总管理的本线非下属客户虽在只读名单里、但能转（同列表勾选框、assignSalesOwner 的 本线能转的）：不算只读剔掉
    const 只读段 = await 虚线只读的(defaultClient, 段ids);
    const 本线 = 只读段.length ? await 本线能转的(me, 只读段) : new Map<string, string>();
    const 虚 = new Set(只读段.filter((id) => !本线.has(id)));
    只读 += 虚.size;
    let 可转 = 段ids.filter((id) => !虚.has(id));
    if (有规矩("客户") && 可转.length) {
      const 们 = await 看全部(() => prisma.customer.findMany({ where: { id: { in: 可转 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } }));
      const 中 = await 交接中的客户(可转);
      const 能 = new Set(们.filter((c) => 能转让客户(me, { salesOwnerId: c.salesOwnerId, 在公海: !!c.pool }, org) && !中.has(c.id)).map((c) => c.id));
      无权 += 可转.length - 能.size;
      可转 = 可转.filter((id) => 能.has(id));
    }
    ids.push(...可转);
    if (段.length < 全选每段) break;
  }
  return { ok: true, ids, 只读, 无权 };
}
