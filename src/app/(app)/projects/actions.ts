"use server";

/**
 * 团队版项目模式 1a 的写（2026-10-23，D-31）。开关关着时每个动作都直接拦，一行不写。
 * 规矩在 lib/project-core/nodes.ts、读写在 lib/project/db.ts、建档向导在 lib/project/wizard.ts，这里只管登录、开关、操作日志和刷新。
 */
import { 自己负责的项目 } from "@/lib/enterprise/own-project-follow";
import { 二次新建挡号码, 撞的都点过否 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 额度话 } from "@/lib/enterprise/release-cap"; import { 单条退回预告 } from "@/lib/enterprise/return-judge"; import { 公海码换回, 打码不能存话 } from "@/lib/enterprise/pool-mask-restore";
import { 忽略动作 } from "@/lib/project/profile-suggest";
import { 所在地继承客户 } from "@/lib/project/profile-rules";
import { 取恢复回执, 取撤销态, type 恢复回执, type 补画像撤销态 } from "@/lib/project/profile-receipts";
import { 核换公司, 去掉带走的号, 沿用换公司, 换公司变了 } from "@/lib/enterprise/change-company";
import { 能往项目记沟通, 核售后回访 } from "@/lib/project/follow-needs-project"; import { 带沟通录音, 并待存录音 } from "@/lib/enterprise/follow-rec"; import { 记到别家挡 } from "../customers/[id]/follow-other-customer";
import { 本人限时可改of, 本人过时了, 本人改沟通过时话, 下一步跟着改of, 改沟通时顺带, 下一步没同步话, 看不到客户改不了, 看不到客户改不了话 } from "@/lib/enterprise/follow-perm"; import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 带出下一步, 下一步版of } from "@/lib/enterprise/follow-next-step";
import { 留记of, 改前留下同事的, type 被顶的下一步 } from "@/lib/project/next-step-clash";
import { 撞上话 } from "@/lib/project/next-step-clash-note";
import { 写过下一步, 写了下一步标记 } from "@/lib/enterprise/follow-edited";
import { revalidatePath } from "next/cache";
import { 读项目详情 } from "./[id]/load";
import type { 项目详情Props } from "./[id]/ProjectDetail";
import { prisma, defaultClient } from "@/lib/prisma";
import { 不能当负责人, 不能接收 } from "@/lib/owners"; import { 自建不接收问题, 过渡建 } from "@/lib/enterprise/receive-create";
import { 公海自领问题 } from "@/lib/enterprise/recycle-cap";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 查完再写 } from "@/lib/check-then-write";
import { 空值符 } from "@/lib/empty-value";
import { 不算沟通的类型, type 沟通附件 } from "@/lib/enterprise/tri-state-quota";
import { 北京墙钟转时刻, 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { beijingDay } from "@/lib/business-clock";
import { 记放回留痕 } from "@/lib/enterprise/pool-release-trace";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 只读客户, 只读话, 看全部, 读的我 } from "@/lib/team-scope";
import { 验号码, 号码类型叫法 } from "@/lib/enterprise/contact-format";
import { 公海话按角色 } from "@/lib/enterprise/pool-say";
import { 验联系人号码, 企业号码查重, 全公司查号, 撞号结论, 记号码, 联系人号码撞了, 库类型到号码类型, 一行号全公司查, type 联系人的号, type 验好的号 } from "@/lib/enterprise/contact-dedupe";
import { 入口建档向导 } from "@/lib/enterprise/dupe-ledger";
import { 验联系人号码们, 号码种类表, 种类叫法, type 验好的行 } from "@/lib/enterprise/customer-v2-db";
import { 每人最多号码 } from "@/lib/enterprise/customer-v2";
import type { Prisma } from "@/generated/prisma";
import { 登记接着建, 记已判负责人, 记会分出去, 记联系人带号, 记接着号们, 记接着联系人名们 } from "@/lib/project-core/hook";
import { 市场判定闸, 落市场判定, 市场判定终止, 终止免下一步 } from "@/lib/enterprise/market-judge-entry";
import { 合成建档提示, 判不合格 } from "@/lib/enterprise/market-judge-core";
import { 记卡记号, 记分配完, 带分配 } from "@/lib/enterprise/ai-card-once";
import { 签首条附件票 } from "@/lib/enterprise/first-follow-ticket";
import { 清历史隐藏标记 } from "@/lib/enterprise/history-hide";
import { hasVisibleText } from "@/lib/form-validation";
import { 新建客户名必填话 } from "@/lib/enterprise/fullname-hint"; import { 核客户名 } from "@/lib/enterprise/customer-name-rule";
import { 规整向导, 规整沟通, 向导接着建, 规整只建客户, 只建客户接着建, 项目来源默认, 占位名提示, 下一步不能早于今天, type 建好的, type 建好的客户, type 向导联系人, type 向导项目, type 向导跟进 } from "@/lib/project/wizard";
import { 补潜客培育 } from "@/lib/project/nurture";
import { 新项目起点 } from "@/lib/project/first-node-db";
import { 记重复标记 } from "@/lib/enterprise/meaningless-dup";
import { 读客户复制上一条 } from "@/lib/enterprise/copy-hint";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { 项目变了 } from "@/lib/enterprise/assign-write";
import { 客户状态自动, 跟着项目重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 带待办勾 } from "@/lib/project/carry-tasks";
import { 改沟通的下一步, 设出下一步的沟通, type 下一步痕 } from "@/lib/project-core/follow-next-step-write";
import { 项目动作口, type 结算填入, type 判定选择 } from "@/packs/project-actions";
import { 项目口 } from "@/packs/project-steps";
import { 切金额待核 } from "@/lib/project/amount-pending";
import { 核无效原因附件, 要附件佐证, 凭证附件编号 } from "@/lib/enterprise/invalid-attach-gate";
import { 说撞车 } from "@/lib/project/edit-seen-db";
import { 读必填数据, 有效沟通差of, 往前推不给, 能改节点, 上级只推, 直属才推, 只有负责人改进程, 改节点, 终止进程, 勾交付, 加角色, 改角色, 加异常类别, 改异常类别, 删项目, 交付项们, 改项目, type 编辑项目改动, 加组员, 回邀请, 申请入组, 批入组申请, 撤回入组申请, 换组员角色, 移出组员, 放回公海, 领取公海项目, 持有上限起点, 写前核上限, 整批超上限, 记项目沟通, 超时预览, 公海超时收回, 超时成员线, 超时线, 补回收起点留痕, 回收认的最近跟进, 能管项目, 能改项目下一步时间, type 交付项 } from "@/lib/project/db";
import { 三态改动摘要, 负责人可推, type 规则改动 } from "@/lib/project-core/org-rules";
import { 冷项目新口径开着 } from "@/lib/enterprise/cold-days";
import { 组织规则改动摘要 } from "@/lib/project/org-rules-diff"; import { 回复留痕 } from "@/lib/project-core/reply-audit";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 规则表of, type 看到的规则 } from "@/lib/project/org-rules-merge"; import { 合着存组织规则, 试算组织规则 } from "@/lib/project/org-rules-save";
import { 有规矩 } from "@/lib/house-rules"; import { 退放 } from "@/lib/enterprise/pool-word";
import { 能力, 能力表 } from "@/lib/capability";
import { 不能新建项目话, 只看换话 } from "@/lib/enterprise/permissions";
import { 是历史成交无合同 } from "@/lib/project-core/system-created";
import { 补填留痕类 } from "@/lib/project/history-deal-fill";
import { 挡改设置, 读改权限, 能改时限的节点, type 设置项名 } from "@/lib/enterprise/edit-perm";
import { 读组织, 权限组织 } from "@/lib/enterprise/org";
import { 新数据渠道不行, 落到渠道 } from "@/lib/enterprise/channel-main";
import { 是主渠道入口 } from "@/lib/enterprise/channel-main-core";
import { 认渠道触点, 渠道触点们, 新建来源还差 } from "@/lib/enterprise/touchpoint";
import { 指定问题, 指定满额问题 } from "@/lib/enterprise/assign-eta";
import { 新建指定方向挡 } from "@/lib/enterprise/assign-direction-pick";
import { 新建跨线问题, 新建别线问题, 定时建前问题 } from "@/lib/enterprise/owner-same-line-new";
import { 客户跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 会分出去, 标签相反话 } from "@/lib/enterprise/owner-same-line-core";
import { 记这个项目的自动推进, 客户存了推项目 } from "@/lib/project/auto-advance";
import { 记新建指定分配 } from "@/lib/enterprise/direct-assign";
import { 分给你通知, 项目分给你通知, 验证待办通知, 邀请通知, 入组申请通知, 转项目通知, 卡点发布通知, 项目被删通知, 项目放回公海通知, 市场改分通知 } from "@/lib/enterprise/notice-sources";
import { 算市场转客户, 转客户给销售 } from "@/lib/enterprise/market-transfer";
import { 市场分配进线索验证 } from "@/lib/enterprise/market-assign-node";
import { 超时回收日, 超时起点, 节点超时天数, 计时起点, 记沟通要下一步时间 } from "@/lib/project-core/timeout";
import { 项目按必填走, 节点推进管, 按必填走, 是占位值, 还差 as 必填还差, 必填叫法 } from "@/lib/project/required";
import { 是导入项目 } from "@/lib/project-core/imported-db";
import { 字典of, 是交付 } from "@/lib/project-core/stage-dict";
import type { 回收预演底子 } from "@/lib/enterprise/recycle-text";
import { 要写原因, 改节点问题, 本套位置, 节点序号, 是往前推, 下一步, type 位置 } from "@/lib/project-core/nodes"; import { 下一步墙钟 } from "@/lib/project-core/next-step-time";
import { 记必填拦截, 认入口 } from "@/lib/project/required-block"; import { 计整次 } from "@/lib/project/step-timing";
import { 企业版推进关, 缺本节点沟通 } from "@/lib/project/stage-gates";
import { 待分配占位 } from "@/lib/enterprise/await-assign";
import { 判MQL, MQL合格去, MQL不合格去 } from "@/lib/project/mql";
import { 创建人代判, type 验证钟步, type 代判选 } from "@/lib/project/lead-verify-creator";
import { 销售初判, 市场复核, 销售终验, 总管理终判, 销售认领, 撤回验证, type 初判, type 谁 as 验证谁 } from "@/lib/project/lead-verify";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 入组申请结果通知, 邀请被拒通知, 原因和附, 组员说法 } from "@/lib/enterprise/notice-invite-answer";
import { 改送市场复核 } from "@/lib/project/lead-verify-terminate";
import { saveCustomer, type CustomerInput } from "../customers/actions";
import { saveFollowUp, deleteFollowUp } from "../customers/[id]/actions";
import { scheduleValue, calendarDay } from "@/lib/schedule-date";
import { 定分配方式, 建好再分, 认新建定时 } from "@/lib/project/after-create-assign";
import { 认业务线, 业务线必填 } from "@/lib/enterprise/assign-line";
import { 按区域分配of, 默认分配方向, 认分配方向, type 分配方向, type 定线号 } from "@/lib/enterprise/customer-region";
import { 本人线of } from "@/lib/enterprise/assign-direction-db";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 字典定义, 项目画像项, 认跟进方式 } from "@/lib/enterprise/dict";
import { 收原因, 收手写, 项目退回缺原因 } from "@/lib/enterprise/reason-write";
import { 合无效原因 } from "@/lib/project/end-reason";
import { 挂项目单 } from "@/lib/project/handover";
import { 改项目画像, type 画像改动, type 画像字段 } from "@/lib/project/profile";
import { 发布卡点, 读卡点默认, 能发卡点, 可选原因们, 发卡点预检 } from "@/lib/project/blocker";
import { 沟通卡点, 规整原因们, type 沟通卡点输入, type 卡点默认 } from "@/lib/project-core/blocker-rules";
import { AI复核中带, 短沟通提示, 首条未计入 } from "@/lib/enterprise/tri-state-detail";
import { 超时短沟通提示, 起链话 } from "@/lib/enterprise/reply-overdue"; import { 备没联系上, 读没联系上, type 没联系上入参 } from "@/lib/enterprise/no-reach-save"; import { 记表单结果 } from "@/lib/enterprise/ai-draft-keep"; import type { 没联系上须知 } from "@/lib/enterprise/no-reach-core"; import { 挡缺手机号 } from "@/lib/enterprise/wa-need-phone";
import { 沟通无意义挡, 规整附件摘要 } from "@/lib/enterprise/meaningless-follow"; import { 只有原文话 } from "@/lib/follow-attach-kind"; import { 带号记沟通 } from "@/lib/enterprise/submit-follow";
import { 存沟通后重算三态, 三态改天数预览 } from "@/lib/enterprise/tri-state-db";
import { 新建后定线 } from "@/lib/enterprise/flow-line";
import { 项目链接们 } from "@/lib/project/customer-detail-direct"; import { 名字打码还原 } from "@/lib/name-phone"; import { 名字打过码 } from "@/lib/enterprise/name-mask";
import { 邀请办结, 入组办结, 认领办结, 下一步办结 } from "@/lib/enterprise/notice-settle"; import { 项目模式没开提示 } from "@/lib/business-tab-name";

const 没开 = { ok: false as const, error: 项目模式没开提示 };

async function 开着(): Promise<boolean> {
  return (await getBusiness()).projectMode === true;
}

function 刷新项目(projectId?: string, customerId?: string) {
  revalidatePath("/projects");
  if (projectId) revalidatePath(`/projects/${projectId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

/** 要传附件：弹窗里给首条沟通挑了截图 / 附件（11-18）。交了 true 才回一张附件票（lib/enterprise/first-follow-ticket.ts），建好由浏览器凭票接着传 */
export type 建档向导输入 = { 客户: CustomerInput; 联系人: 向导联系人; 项目: 向导项目; 跟进: 向导跟进; 要传附件?: boolean; /** 首条沟通挑的附件类型（附件建好后才传，不算有效沟通的判断要带上） */ 附件摘要?: 沟通附件; /** 首页 AI 线索卡交 true：卡上已让人勾过区域去处，项目所在地没勾就不跟客户国家走（T-0251） */ 卡上已选区域?: true; /** 建档向导页自己交 true：保存被拦（号码 / 客户名撞上）记的台账行 entry = 建档向导，确认卡「是」要核材料；首页 AI 卡不交 */ 向导页?: true };

/**
 * 同一号码 30 天内第二次新建（E-850 v1）：拦下，转新建人直属上级审批（24 小时没处理转总管理）；批准后同一人同一号码 30 天内可重新提交。
 * 只看手机号 / 电话一类带数字的号（邮箱微信不算）；导入、飞书同步、批量不走这里
 */
async function 二次新建挡(me: { id: string; name: string }, 输入: 建档向导输入) {
  const 话 = await 二次新建挡号码(me, 向导号们(输入), 输入);
  return 话 ? { ok: false as const, error: 话 } : null;
}
/** 分配方向按电话判时看的号（11-18）：第一行电话格、企业号码（手机号）、联系人电话、联系人号码里的手机，按这个顺序（E-260 起都记在主要联系人身上） */
function 向导号们(input: Pick<建档向导输入, "客户" | "联系人">): 定线号[] {
  const 企号 = input.客户.企业号码?.类型 === "手机号" ? input.客户.企业号码.值 : null;
  const 行们 = Array.isArray(input.联系人?.号码们) ? input.联系人.号码们 : [];
  const 手机行 = 行们.filter((r) => r?.kind === "phone").map((r) => r.value);
  // WhatsApp（号码几行里 kind=whatsapp 的、客户 WhatsApp）排在电话后面，电话都判不出才看，按国际号读（审核 11-18 P1-6）
  const WA = [input.客户.extra?.whatsapp, ...行们.filter((r) => r?.kind === "whatsapp").map((r) => r.value)]
    .filter((x): x is string => typeof x === "string" && !!x.trim()).map((whatsapp) => ({ whatsapp }));
  return [...[input.客户.phone, 企号, input.联系人?.phone, ...手机行].filter((x): x is string => typeof x === "string" && !!x.trim()), ...WA];
} /* 建档一起录的手机、座机，还没落库 */ const 向导新号们 = (input: Pick<建档向导输入, "客户" | "联系人">) => [...向导号字们(input).map((值) => ({ 类型: "手机号", 值 })), ...(Array.isArray(input.联系人?.号码们) ? input.联系人.号码们 : []).filter((r) => r?.kind === "landline").map((r) => ({ 类型: "座机", 值: r.value }))];
/** 向导号们 里的字符串号码（名字放行核本次提交的全部号码用，WhatsApp 不算；服务端自己算，不信前端直交） */
function 向导号字们(input: Pick<建档向导输入, "客户" | "联系人">): string[] {
  return 向导号们(input).filter((x): x is string => typeof x === "string");
}
/**
 * 新建弹窗没开「项目」开关（P-界面-36，11-15）：只建客户、主要联系人和首条沟通（团队版算客户沟通；企业版挂在新客户自带的潜客培育项目上，11-17）。
 * 首条沟通的截图 / 附件：企业版首条沟通挂在潜客培育项目上，交了 要传附件 同样签一张附件票、挂到这条首条沟通上（11-18 起）；
 * 团队版没建项目、首条沟通不挂项目，不签票
 */
export type 只建客户输入 = Omit<建档向导输入, "项目"> & { /** 换公司带联系人（T-1335）：原联系人从这家老客户挪过来，不新建 */ 换公司?: { 原客户id: string } };

/** 建档时指派给别人超了持有上限：「超了上限，」后面那半句 */
const 建档超上限尾 = "客户和项目都没有建；先推进或退回一些，或者换一位负责人";

/**
 * 建档向导的最后一步：客户、主要联系人、项目、首条跟进一笔建好。
 * 客户查重撞了、哪一步写失败了，整笔都不留；中途关掉向导时根本没走到这里
 */
export async function 建档向导(输入: 建档向导输入) {
  try {
    const me = await requireUser();
    const 挡 = await 建档前挡(me, 输入);
    if (挡) return 挡;
    const 二次 = await 二次新建挡(me, 输入);
    if (二次) return 二次;
    // 企业版分配方式（A7，10-27）：只能用分配方式字典里这个人能用、还启用着的那几种（assign-use.ts）。
    // 指定分配 = 负责人是选的那位；另外四种都先建在我名下，自动分配建好后按自动分配转出去、公海捞取建好后放进项目公海
    const 分配 = 有规矩("项目") ? await 定分配方式(me, 输入.项目) : null;
    if (分配 && "error" in 分配) return { ok: false as const, error: 分配.error };
    // 指定分配时间（11-17 PR3）：选了「指定时间」= 先建在我名下待分配（定时），到点再分；指定分配的接手人就是选的负责人
    const 定时 = 分配 && 输入.项目 ? 认新建定时(分配, 输入.项目.定时分配, 输入.项目.ownerId) : null;
    if (定时 && "error" in 定时) return { ok: false as const, error: 定时.error };
    if (定时?.接手人) {
      const 接 = await prisma.user.findUnique({ where: { id: 定时.接手人 }, select: { active: true } });
      if (!接?.active) return { ok: false as const, error: "项目负责人不存在或已停用，请选一位在职成员" };
      const 问题 = (await 不能接收(定时.接手人)) ?? (await 指定问题(await 读组织(), 定时.接手人));
      if (问题) return { ok: false as const, error: 问题 };
    }
    let input = 分配 && (分配.i !== 0 || 定时)
      ? { ...输入, 客户: { ...输入.客户, salesOwnerId: me.id }, 项目: { ...输入.项目, ownerId: me.id } }
      : 输入;
    // 来源选的是「只有主渠道」的占位（没有子渠道的主渠道）：先落成子渠道名留空的那条渠道，后面一律按真的渠道 id 走（channel-main.ts 落到渠道）
    if (有规矩("项目")) {
      const 客源 = await 落到渠道(input.客户.channelId ? String(input.客户.channelId) : null, me);
      if (!客源.ok) return { ok: false as const, error: 客源.error };
      const 项源 = await 落到渠道(input.项目?.channelId ? String(input.项目.channelId) : null, me);
      if (!项源.ok) return { ok: false as const, error: 项源.error };
      if (是主渠道入口(input.客户.channelId) || 是主渠道入口(input.项目?.channelId)) {
        input = { ...input, 客户: { ...input.客户, channelId: 客源.id }, 项目: input.项目 ? { ...input.项目, channelId: 项源.id } : input.项目 };
      }
    }
    // 开了超时回收：项目建在线索阶段，首条跟进也得填下一步时间
    const 规则 = await 生效组织规则();
    // 下一步时间：开了超时回收必填；企业版没开也能选填（验收 #4）；不是企业版没有这格，老草稿里留着的也不认、不写，和原来一样
    const 要下一步 = 规则.超时回收.开 && !(await 终止免下一步(me, 输入.项目?.市场判定)); // T-0551 终止免下一步
    const 认 = input.跟进 ? await 认跟进方式(input.跟进) : input.跟进;
    if (认 && "error" in 认) return { ok: false as const, error: 认.error };
    const 带方式 = 认 ? { ...input, 跟进: 认 } : input;
    const 好 = 规整向导(me, 要下一步 || 有规矩("项目") || !带方式.跟进 ? 带方式 : { ...带方式, 跟进: { ...带方式.跟进, 下一步时间: null } }, new Date(), 要下一步, 有规矩("项目"));
    if ("error" in 好) return { ok: false as const, error: 好.error };
    // 市场判定（E-951）：开关开着、操作人是市场成员才要；合格配指定 / 自动，不合格配暂不分配 + 下一步（培育）或暂不分配 + 原因（终止）
    const 市场判 = await 市场判定闸(me, 输入.项目?.市场判定, { 分配方式: 分配?.i ?? -1, 下一步已填: !!好.跟进.nextStepText, 指定给自己: 输入.项目?.分配方式 === 0 && 分配?.i === 3 });
    if (!市场判.ok) return { ok: false as const, error: 市场判.error };
    /** 市场成员选自动分配：业务线按客户区域定（下面企业版那段算） */
    let 区域定线 = false;
    /** 市场成员自动分配的分配方向（11-18）：建档时算一次，记业务线、建好再分 都用这一个（审核 11-18 P2-4） */
    let 建档方向: 分配方向 | undefined;
    /** 自动分配、人没手选分配方向：项目线是按地址 / 电话自动定的（不是创建人选的） */
    let 自动定线 = false;
    // 企业版新建线索要选渠道或渠道触点（10-26：直接选渠道，不是来源类型；P-渠道-08 起触点也算）
    if (有规矩("项目")) {
      if (是占位值(String(input.客户.name ?? ""))) return { ok: false as const, error: 占位名提示("客户名称") };
      // 渠道和渠道触点至少一个（P-渠道-08）：公司资源 / 客户介绍来的主渠道留空、选触点
      const 触点 = 认渠道触点(input.客户.touchpoint);
      if (触点 === undefined) return { ok: false as const, error: `渠道触点只能是 ${渠道触点们.join(" / ")}` };
      const 来源还差 = 新建来源还差(input.客户.channelId, 触点);
      if (来源还差) return { ok: false as const, error: 来源还差 };
      // 历史渠道（P-渠道-06）只承载历史客户：新建线索不收，和停用的一样挡
      const 渠道不行 = input.客户.channelId ? await 新数据渠道不行(String(input.客户.channelId)) : null;
      if (渠道不行) return { ok: false as const, error: 渠道不行 === "停用" ? "这个渠道不存在或已停用，换一个" : 渠道不行 };
      // 项目来源（迁移 077）：没另选 = 跟客户来源；另选了也得是还启用着、不是历史渠道的。只选了触点、项目也没选渠道的 = 空着
      const 客户渠道 = input.客户.channelId ? String(input.客户.channelId) : null;
      const 来源 = 项目来源默认(input.项目?.channelId, 客户渠道);
      if (来源 && 来源 !== 客户渠道) {
        const 项目渠道不行 = await 新数据渠道不行(来源!);
        if (项目渠道不行) return { ok: false as const, error: 项目渠道不行 === "停用" ? "项目来源这个渠道不存在或已停用，换一个" : 项目渠道不行 };
      }
      if (好.企业) {
        // 新客户这一屏填了国家 / 省 / 市而项目所在地四格都空：项目所在地跟客户走（12-11 T-0251）
        if (!input.卡上已选区域) 好.企业.所在地 = 所在地继承客户(好.企业.所在地, input.客户.企业资料) ?? undefined;
        好.企业.项目来源 = 来源;
        // 分配方式记在项目上（11-01 迁移 106）
        if (分配) 好.企业.分配方式名 = 分配.名;
        // 市场成员（按岗位）选自动分配（P-转-26 自动分配这一半，用户 11-17）：业务线不用选、交了也不认，按客户区域定——
        // 大陆 内贸、非大陆（含港澳台）外贸；客户地址空看项目所在地；都空 = 项目不记线（null，分完按负责人的线），自动分配两条线都算
        const 组织 = await 读组织();
        区域定线 = 分配?.i === 1 && 按区域分配of(组织, me.id);
        if (区域定线) {
          // 分配方向（11-18）：人在界面上改过就按改的（只认内贸 / 外贸）；没改按 客户区域 → 项目所在地 → 电话 → 本人事业部；都判不出 = 不记线、两条线都算
          const 向 = 认分配方向(input.项目?.分配方向);
          if (!向.ok) return { ok: false as const, error: 向.error };
          { const 客标 = 认业务线(input.客户.企业资料?.bizLine); if (向.线 && (客标 === "内贸" || 客标 === "外贸") && 客标 !== 向.线) return { ok: false as const, error: 标签相反话(客标) }; } // 1212A-70i：手选方向和客户标的线相反 = 拒，什么都不写
          建档方向 = 向.线 ? { 线: 向.线, 来源: "手动" } : 默认分配方向({
            客户: input.客户.企业资料 ?? null, 项目: 好.企业.所在地 ?? null, 号们: 向导号们(input), 本人线: await 本人线of(组织, me.id), 标签线: input.客户.企业资料?.bizLine,
          });
          好.企业.业务线 = 建档方向.线;
          自动定线 = !向.线; // 没手选方向：线是按地址 / 电话自动定的，不是创建人选的（下面 70 的项目线判定不拿它拦，和「只建客户」一致）
          // 手动改的存在项目上（Project.assignDir），之后定时到点、超时自动转、列表 / 批量自动分配都认它（审核 11-18 P0-1）
          if (向.线) 好.企业.手选方向 = 向.线;
        } else {
          // 业务线（11-01 清单 A1，16:1x 拍板三选一）：手动选；没选 = 跟客户上选的。企业版新建必填，不填不让建
          if (!好.企业.业务线) {
            const 客线 = 认业务线(input.客户.企业资料?.bizLine);
            if (客线) 好.企业.业务线 = 客线;
          }
          if (!好.企业.业务线) return { ok: false as const, error: 业务线必填 };
        }
      }
    }
    // 12-13 审后：自动分配、客户标签是「暂不分配」或没标、人没手选分配方向 = 项目线由地址自动定的，只判客户线（客户线是暂不分配 = 不拦），不拿自动定的线拦；明确选了线（客户标签、手选方向）照旧拦
    // 1212A-70（E-1246-回）：销售、销售管理、条线总管理不能新建别线的客户 / 项目（客户线、项目线都判；没选线时自动带的线也是判的这一个值）
    // 市场成员这次会分出去的（自动分配、指定给别人、指定时间）放行，会留在自己名下的拒（E-1535）
    const 分出去 = 会分出去({ 分配方式: 分配?.i, 负责人: 定时?.接手人 ?? 好.项目.ownerId, 我: me.id });
    {
      const 别线 = (await 新建别线问题(me.id, input.客户.企业资料?.bizLine, "客户", { 分出去 })) ?? (好.企业 && !(自动定线 && !["内贸", "外贸"].includes(String(认业务线(input.客户.企业资料?.bizLine) ?? ""))) ? await 新建别线问题(me.id, 好.企业.业务线, "项目", { 分出去 }) : null);
      if (别线) return { ok: false as const, error: 别线 };
      const 到点不行 = await 定时建前问题(定时, { salesOwnerId: me.id, bizLine: 认业务线(input.客户.企业资料?.bizLine), pool: null }, 好.企业?.业务线); // T-0784：到点一定分不出去的，建前就拒
      if (到点不行) return { ok: false as const, error: 到点不行 };
    }
    // 「指定分配 + 指定时间」先建在我名下、到点给 定时.接手人：业务线定好了，同样先核方向（P-转-26，11-20 审查）
    if (有规矩("项目") && 定时?.接手人) {
      const 方向不符 = await 新建指定方向挡(me, await 读组织(), 定时.接手人, 好.企业?.业务线);
      if (方向不符) return { ok: false as const, error: 方向不符 };
      const 跨线 = await 新建跨线问题(me.id, 定时.接手人, 好.企业?.业务线); // 1212A-70：不跨业务线当负责人（指定时间的接手人）
      if (跨线) return { ok: false as const, error: 跨线 };
    }
    const 负责人 = await prisma.user.findUnique({ where: { id: 好.项目.ownerId }, select: { name: true, active: true } });
    if (!负责人?.active) return { ok: false as const, error: "项目负责人不存在或已停用，请选一位在职成员" };
    const 不行 = 好.项目.ownerId !== me.id ? await 不能接收(好.项目.ownerId) : await 不能当负责人(好.项目.ownerId);
    if (不行) return { ok: false as const, error: 不行 };
    // 负责人选了别人 = 指派，开了持有上限的要算；自己建给自己不拦（lib/project/db.ts 超上限）
    let 转客户 = false;
    if (好.项目.ownerId !== me.id) {
      // 企业版指定分配给别人：和分配线索同一条（11-03 A2-1）——只能给销售 / 销售管理；业务线这里不比；
      // 参与状态要「正常」（11-18 第 8 题 B，和新线索列表「分配」一致：暂停、禁止的不能被指定）
      if (有规矩("项目")) {
        const org = await 读组织();
        const 问题 = (await 指定问题(org, 好.项目.ownerId)) ?? (await 指定满额问题(好.项目.ownerId));
        if (问题) return { ok: false as const, error: 问题 };
        // 市场成员指定分配也先定方向（P-转-26，11-20 3703 实操）：负责人要在所选方向（业务线内贸 / 外贸）能挑的人里，不然线会记错
        const 方向不符 = await 新建指定方向挡(me, org, 好.项目.ownerId, 好.企业?.业务线);
        if (方向不符) return { ok: false as const, error: 方向不符 };
        const 跨线 = await 新建跨线问题(me.id, 好.项目.ownerId, 好.企业?.业务线); // 1212A-70：新建时指定给别人，按所选业务线判；自己负责的由 新建别线问题 管（E-1246 已接）
        if (跨线) return { ok: false as const, error: 跨线 };
        // 市场指定给销售 = 市场首次分配，算转客户（X-18，和自动分配同一条）；其余角色指定给别人，客户留在建的人名下（P-转-03）
        转客户 = 算市场转客户(org, { salesOwnerId: me.id, pool: null }, 好.项目.ownerId);
      }
      // 持有上限不在这里核：企业版建档的事务里核（接着 里 写前核上限，11-11），两次同时建不会都过；不是企业版不拦
    }

    /*
      企业版：联系人那一步的电话 / 邮箱 / 微信也按类型验格式、全公司查重（QA #3「邮箱不去重」），
      和第一步选了号码类型的那个号同一套；事务里再比一次（查完再写），建好后记进联系方式子表、挂在这位联系人上。
      开关关着不走：联系人的号和原来一样不查
    */
    const 企 = 有规矩("项目");
    const 第一步 = 企 && input.客户.企业号码 ? 验号码(input.客户.企业号码.类型, input.客户.企业号码.值) : null;
    const 联号 = 企 ? 验联系人号码(好.联系人, 第一步?.ok ? 第一步 : null) : [];
    if ("error" in 联号) return { ok: false as const, error: 联号.error };
    // 联系方式几行（AI 新线索卡交的、向导第一行下面多加的 联系人.号码们）：四类并进 联号 一起查重，别的类型事务里记
    const 号码行 = 企 ? await 并号码行(input.联系人?.号码们, 联号, 第一步?.ok ? 第一步 : null) : null;
    if (号码行 && "error" in 号码行) return { ok: false as const, error: 号码行.error };
    const 别的号行 = 号码行?.别的 ?? [];
    const 别撞 = await 别的号撞了(别的号行, me.id);
    if (别撞) return { ok: false as const, error: 别撞 };
    // 撞到有人在跟的客户：这次录的写进现有项目（同号再次录入），不建；公海、占位、停用的照原来的提示拦
    const 同号录入 = { 入口: "手工建档", 渠道id: input.客户.channelId, 内容: 好.跟进.content };
    if (第一步?.ok) {
      const 结论 = await 企业号码查重(prisma, 第一步, me.id, await 读的我(defaultClient));
      const 协同 = 结论.状态 !== "首次录入" ? await 同号再次录入(me, 第一步, 同号录入) : null;
      if (协同?.走) return { ok: false as const, error: 协同.反馈, 同号协同: true as const };
    }
    const 要查 = 联号.filter((号) => !号.同第一步);
    for (const 号 of 要查) {
      const 结论 = await 企业号码查重(prisma, 号, me.id, await 读的我(defaultClient));
      if (结论.状态 !== "首次录入" && !(await 撞的都点过否(prisma, me.id, await 全公司查号(prisma, 号.类型, 号.值, 号.键), 号.值))) {
        const 协同 = await 同号再次录入(me, 号, 同号录入);
        if (协同.走) return { ok: false as const, error: 协同.反馈, 同号协同: true as const };
        return { ok: false as const, error: `${号.格}：${结论.提示}` };
      }
    }

    const 缺号 = await 挡缺手机号({ 沟通: 好.跟进, 记录人: me.id, 新项目: { bizLine: 好.企业?.业务线, ownerId: 好.项目.ownerId }, 新号们: 向导新号们(input) }); if (缺号) return 缺号; const 自建 = 分配 && 过渡建(分配.i, 定时) ? null : await 自建不接收问题(me.id, 好.项目.ownerId); if (自建) return { ok: false as const, error: 自建 };
    const 建了: Partial<建好的> = {};
    const 向导 = 向导接着建(me, 好, 建了, 清历史隐藏标记, 记重复标记, async (名, 原) => (await 新项目起点(名, { 原节点: 原 })).node);
    // 企业版客户状态跟着项目算（cust-status-auto-db.ts）：开关事务外读，建好项目后在同一笔事务里算
    const 状态开 = 企 && (await 客户状态自动());
    const 线组织 = 转客户 ? await 读组织() : null; // 1212A-70i：组织在事务外读好传入
    // 这笔事务只写刚建的这个客户和它名下的东西，放开范围（11-05 bug）：
    // 指定给别人时，客户一建好在我这儿就可能是只读的（市场成员建的、负责人不是我），
    // 后面写「最后跟进时间」、联系号码、客户状态会被范围拦下，整笔回滚
    const 接着 = !企 ? 登记接着建((tx, customerId) => 看全部(() => 向导(tx, customerId))) : 登记接着建((tx, customerId) => 看全部(async () => {
      // 持有上限（M-公海-18）：指派给别人，新建的线索项目算 1 个，和建在同一个事务里核（11-11），超了整笔回滚、客户项目都没建
      if (好.项目.ownerId !== me.id) await 写前核上限(tx, await 持有上限起点(tx, 规则, 好.项目.ownerId), 1, "分配", 建档超上限尾);
      for (const 号 of 要查) {
        const ids = await 全公司查号(tx, 号.类型, 号.值, 号.键, customerId);
        if (ids.length && !(await 撞的都点过否(tx, me.id, ids, 号.值))) throw new 联系人号码撞了(ids, 号.格, 号.值);
      }
      await 向导(tx, customerId);
      await 记卡记号(tx, me.id, { 记录: 建了.projectId!, 客户: customerId, 项目: 建了.projectId!, 种类: "项目", 联系人: 建了.contactId ?? undefined, ...带分配(分配, 好.项目.name, 好.企业?.业务线, 定时, 区域定线 ? 建档方向 : undefined) }); // T-1361：AI 建客户卡和建档同一事务记号
      await 项目变了(tx, [customerId]); // 1213A-B4：建档向导建的项目，客户分配方式跟项目走
      await 落市场判定(tx, 市场判.判, { projectId: 建了.projectId!, userId: me.id, at: new Date() });
      // 客户先落在我名下（下面 saveCustomer 那一格）；市场指定给销售才转过去
      if (转客户) {
        // 1212A-70i：客户一起转过去，客户的线也要和接手人同线（客户自己选的线可能和项目线不一样；判线和写入同一事务，不过整笔回滚）。
        // 客户没标线又在市场手里的，按这次项目的线判
        const 向线 = 好.企业?.业务线 === "内贸" || 好.企业?.业务线 === "外贸" ? 好.企业.业务线 : null;
        const 客跨线 = await 客户跨线问题(好.项目.ownerId, [customerId], tx, 线组织, undefined, 向线);
        if (客跨线) throw new 整批超上限(客跨线);
        await 转客户给销售(tx, customerId, me.id, 好.项目.ownerId, me.id, 分配?.名 ?? "指定分配");
      }
      // 市场指定给销售：刚建的项目停在潜客培育的进线索验证（审核 11-18，market-assign-node.ts）
      if (转客户) await 市场分配进线索验证(tx, [建了.projectId], 好.项目.ownerId, me.id);
      for (const 号 of 联号) await 记号码(tx, { 刚建的: customerId }, 建了.contactId ?? null, 号);
      await 记别的号行(tx, customerId, 建了.contactId ?? null, 别的号行);
      await 跟着项目重算(tx, 状态开, [customerId]);
    }));
    if (分出去) 记会分出去(接着);
    记已判负责人(接着); // 上面已按最终负责人判过接收（指定看那位、留自己看自己、过渡建不判）；客户那一步不再按自建重判
    // 联系人带着号：第一行可以空着（M-必填-01 任一联系方式；只有座机这类占不了企业号码的号也能建）。第一行的号建好也记到主要联系人（saveCustomer，E-260）
    if (号码行?.有) 记联系人带号(接着);
    记接着号们(接着, 向导号字们(input)); 记接着联系人名们(接着, [好.联系人.name]);
    let r: Awaited<ReturnType<typeof saveCustomer>>;
    try {
      // 新客户的业务线跟项目走（客户那一步没另选时；交了个空的也算没选，M-必填-13）。
      // 按客户区域定、区域又没填的（项目不记线）：客户记「暂不分配」（客户业务线必填，同导入没选线时）
      const 跟的线 = 好.企业?.业务线 ?? (区域定线 ? "暂不分配" : null);
      const 客户线 = 企 && 跟的线 && 认业务线(input.客户.企业资料?.bizLine) === null
        ? { 企业资料: { ...(input.客户.企业资料 ?? {}), bizLine: 跟的线 } }
        : {};
      // 企业版指定给别人：项目归接手人，客户不跟着改（P-转-03，三处同一条）。总管理不走 新建只给自己，这里统一落到建的人
      const 客户负责人 = 企 && 好.项目.ownerId !== me.id ? { salesOwnerId: me.id } : {};
      // 项目分配（新建客户给市场成员的那一格，11-18）只给只建客户用：带项目的分配方式在 项目.分配方式，这里不认客户上交的
      r = await saveCustomer({ ...input.客户, ...客户线, ...客户负责人, 项目分配: undefined, id: undefined, updatedAt: null, base: null }, 接着, input.向导页 ? 入口建档向导 : undefined);
    } catch (e) {
      if (e instanceof 整批超上限) return { ok: false as const, error: e.话 };
      if (!(e instanceof 联系人号码撞了)) throw e;
      return { ok: false as const, error: `${e.格}：${await 公海话按角色((await 撞号结论(prisma, e.ids, me.id, await 读的我(defaultClient), e.号值)).提示, me, { 类型: "手机号", 值: e.号值 ?? "" })}` };
    }
    if (!r.ok) return r;
    await recordAudit({
      user: me, action: "create", entity: "Project", entityId: 建了.projectId,
      summary: `建档：新建项目「${好.项目.name}」（负责人 ${负责人.name}${分配 ? `，分配方式「${分配.名}」` : ""}），连同主要联系人「${好.联系人.name || "—"}」和首条跟进`,
      detail: { 项目: 好.项目.name, 负责人: 负责人.name, 金额: 好.项目.amount, 币种: 好.项目.currency, 联系人: 好.联系人.name, ...(分配 ? { 分配方式: 分配.名 } : {}), ...(分配?.i === 3 && 输入.项目?.分配方式 === 0 ? { 原选: "指定分配（负责人是自己，按 P-转-32 记暂不分配）" } : {}), ...带出下一步(建了.projectId, 好.跟进) },
    });
    // 首条跟进记在潜客培育上：配的必填建档时就齐了的，接着往前推。
    // 客户是刚建的、名下只有这一个项目；指定给了别人时在我这儿已只读，放开范围，不然推进被拦、静默跳过
    await 看全部(() => 客户存了推项目(me, r.id, { 新建的: 建了.projectId }));
    // 客户三态：向导带了首条跟进，马上重算这位的钟（关着不查库，出错不影响建档）
    await 存沟通后重算三态(r.id);
    刷新项目(建了.projectId, r.id);
    // 指定给了别人：项目不在我名下，跳详情页会是「不存在或无权查看」（11-03 A2-1），和自动分配一样回线索列表
    // 流转线（32G）：新增按建的人所在事业部写下（自动分配那一刻再按方向写），要在 建好再分 之前
    if (企) await 新建后定线(建了.projectId, me.id);
    const 再分 = 分配 ? await 建好再分(me, 分配, 建了.projectId!, 好.项目.name, 好.企业?.业务线 ?? null, 定时, 区域定线 ? 建档方向 : undefined) : null;
    if (分配) await 记分配完(me.id);
    // 指定给了别人：告诉接手人。客户转过去了链客户详情（看得到联系方式）；客户没转就是项目分给他，链项目详情。自动分配、进公海走 建好再分 里自己的通知，这里不重复
    if (!再分 && 好.项目.ownerId !== me.id) {
      if (转客户 || !企) await 分给你通知(me, 好.项目.ownerId, [r.id], 好.项目.name);
      else await 项目分给你通知(me, 好.项目.ownerId, 建了.projectId!, 好.项目.name, r.id);
      // 市场成员当场指定给销售 = 指定分配，记进分配数（11-18，direct-assign.ts）。自动分配、定时、进公海走 建好再分（分配线索写记录），这里不重复
      if (企) await 记新建指定分配(me, 建了.projectId);
    }
    const 分了0 = 分配 ? 再分 ?? (好.项目.ownerId !== me.id ? { 提示: `已指派给 ${负责人.name}`, 转走: true } : null) : null;
    // 市场判定判不合格选终止：建好后走现有终止进程（线索流失、原因必填）；没成功把话带回去，项目和判定已记
    const 终止话 = await 市场判定终止(me, 市场判.判, 建了.projectId);
    const 分了 = 终止话 || (市场判.判?.结论 === 判不合格 && 市场判.判.去向 === "终止") ? { ...分了0, 提示: 合成建档提示(市场判.判, 终止话, 分了0?.提示) } : 分了0;
    // contactId：名片原图存到这位联系人的附件上（企业版才有联系人附件；开关关着返回和原来逐字段一样）
    // 首条沟通的截图 / 附件（11-18）：建好这一刻签票给录入人，浏览器凭票接着传（建好就分走了也传得上）
    const 附件票 = 有规矩("项目") && 输入.要传附件 === true && 建了.followUpId ? { followUpId: 建了.followUpId, 票: await 签首条附件票(me.id, 建了.followUpId) } : null;
    // 去：整页建档建好了去哪——项目页会跳去客户页的直接给那个地址（跳转优化 PR-A：不经过 /projects/<id> 的重定向那段空白）；不跳的不带
    const 去 = 有规矩("项目") && !分了?.转走 ? (await 项目链接们(me, [建了.projectId!])).get(建了.projectId!) : undefined;
    // 建档成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：自建的链按首条有效 30 / 60 / 90，钟点服务端算好（跨 22:00 / 周末 / 节假日写顺延后的）；指定给别人 / 自动分配走了的不写
    const 起话 = 企 && !分了?.转走 ? await 起链话([建了.projectId!]) : null;
    return { ok: true as const, customerId: r.id, projectId: 建了.projectId!, ...(有规矩("项目") ? { contactId: 建了.contactId ?? null } : {}), ...(分了 ?? {}), ...(起话 ? { 提示: [分了?.提示, 起话].filter(Boolean).join("；") } : {}), ...(附件票 ? { 附件票 } : {}), ...(去 && !去.startsWith("/projects/") ? { 去 } : {}), ...(await 首条未计入(建了.followUpId, 规整附件摘要(输入.附件摘要))) };
  } catch (e) { return 不在了(e); }
}


/**
 * 新建弹窗没开「项目」开关（P-界面-36，11-15）：客户、主要联系人、首条沟通一笔建好，哪一样写失败整笔不留。
 * 权限和建档同一套：项目模式开关、新建挡由 建档向导 先拦；客户负责人（企业版普通销售只能建给自己）、客户查重、
 * 客户业务线必填都由 saveCustomer 管；号码按类型验格式、全公司查重同建档。不走分配方式、不建项目
 */
export async function 建档只建客户(输入: 只建客户输入) {
  try {
    const me = await requireUser();
    const 挡 = await 建档前挡(me, 输入);
    if (挡) return 挡;
    // E-850：只建客户也算「新建」，同号码 30 天内第二次新建同样拦下转审批
    const 二次 = await 二次新建挡(me, 输入 as 建档向导输入);
    if (二次) return 二次;
    return await 只建客户写(me, 输入);
  } catch (e) { return 不在了(e); }
}

/** 建档、只建客户共用的门：项目模式开关（关着一行不写）、交上来的形状、没设业务角色 / 只读管理员不能新建（11-03 D3-7 ④） */
async function 建档前挡(me: Awaited<ReturnType<typeof requireUser>>, 输入: unknown) {
  if (!(await 开着())) return 没开;
  const 客户 = 输入 && typeof 输入 === "object" ? (输入 as { 客户?: unknown }).客户 : null;
  if (!客户 || typeof 客户 !== "object") return { ok: false as const, error: "建档信息不完整，请从头再走一遍" };
  // 页面上「新建」「新线索」不摆，这里再拦
  const 企 = 有规矩("项目");
  const 新建挡 = 企 ? 不能新建项目话(me, await 权限组织()) : null;
  if (新建挡) return { ok: false as const, error: 新建挡 };
  // E-1033：页面上新建客户名称必填，建档向导 / 只建客户一律在最前面挡（后面各步不留半截；saveCustomer 落库也拦）
  if (企 && !hasVisibleText(String((客户 as { name?: unknown }).name ?? ""))) return { ok: false as const, error: 新建客户名必填话 };
  // T-0724：名称三档也在最前面判（下面号码查重会写撞号台账、写协同），saveCustomer 落库再判一次
  const 名 = 客户 as { name?: unknown; 确认单位名?: unknown };
  return 企 ? 核客户名(String(名.name ?? ""), [(输入 as { 联系人?: { name?: string | null } | null }).联系人?.name], 名.确认单位名) : null;
}

/*
  联系方式几行（联系人.号码们，企业版 11-17）：首页 AI 新线索卡交的、建档向导第一行号码下面多加的，都按联系人表单同一套验
  （号码类型字典 V-号码类型 八种、格式、占位号，最多 每人最多号码 个）。手机 / 邮箱 / 微信 / 阿里国际站ID 并进 联号，和第一行、
  联系人那几格一样全公司查重、记子表（同类同号只记一次）；座机、WhatsApp 这些别的类型只验格式，返回给调用方事务里记到主要联系人名下。
  有 = 交了至少一个号（联系人带号，客户本身可以没有电话）
*/
async function 并号码行(行们: 向导联系人["号码们"], 联号: 联系人的号[], 第一步: 验好的号 | null): Promise<{ 别的: 验好的行[]; 有: boolean } | { error: string }> {
  if (!行们?.length) return { 别的: [], 有: false };
  const 验 = await 验联系人号码们(行们);
  if (!验.ok) return { error: 验.error };
  for (const 行 of 验.行们) {
    const 类型 = 库类型到号码类型[行.kind];
    if (!类型 || 联号.some((h) => h.类型 === 类型 && h.键 === 行.numberKey)) continue;
    const 同第一步 = !!第一步 && 第一步.类型 === 类型 && 第一步.键 === 行.numberKey;
    联号.push({ 类型, 值: 行.value, 键: 行.numberKey, 格: `联系人${号码类型叫法(类型)}`, 同第一步 });
  }
  const 别的 = 验.行们.filter((行) => !库类型到号码类型[行.kind]);
  // 连联系人那几格（向导第一行带进联系人电话）一共最多 每人最多号码 个，同联系人表单。
  // 第一行的号也记在主要联系人身上（E-260），没带进联系人那几格的（改过联系人电话、选的旺旺）多算一个
  const 第一行另算 = 第一步 && !联号.some((h) => h.同第一步) ? 1 : 0;
  if (联号.length + 别的.length + 第一行另算 > 每人最多号码) return { error: `一位联系人最多记 ${每人最多号码} 个号码` };
  return { 别的, 有: 验.行们.length > 0 };
}
/**
 * 别的类型的号（座机、WhatsApp、传真、Telegram、自定的）也全公司查重（11-17）：座机、WhatsApp 和手机共用号键，
 * 撞了客户电话、联系人、子表里的同号都算；在用的撞了说首条那位（同第一行号码的提示）。没撞回 null
 */
async function 别的号撞了(行们: readonly 验好的行[], 我: string): Promise<string | null> {
  if (!行们.length) return null;
  const 表 = await 号码种类表();
  for (const 行 of 行们) {
    const ids = await 一行号全公司查(prisma, 行);
    const 论 = ids.length && !(await 撞的都点过否(prisma, 我, ids, 行.value)) ? await 撞号结论(prisma, ids, 我, await 读的我(defaultClient), 行.value) : null;
    if (论 && 论.状态 !== "首次录入") return `联系人${种类叫法(表, 行.kind)}：${await 公海话按角色(论.提示, { id: 我 }, { 类型: 行.kind, 值: 行.value, 键: 行.numberKey })}`;
  }
  return null;
}
async function 记别的号行(tx: Prisma.TransactionClient, customerId: string, contactId: string | null, 行们: readonly 验好的行[]) {
  for (const 行 of 行们) {
    await tx.contactMethod.create({ data: { customerId, contactId, kind: 行.kind, value: 行.value, numberKey: 行.numberKey, formatStatus: "ok", region: 行.region } });
  }
}

async function 只建客户写(me: Awaited<ReturnType<typeof requireUser>>, 输入: 只建客户输入) {
  const 企 = 有规矩("项目");
  let 客户 = 输入.客户;
  if (企) {
    const 客源 = await 落到渠道(客户.channelId ? String(客户.channelId) : null, me);
    if (!客源.ok) return { ok: false as const, error: 客源.error };
    if (是主渠道入口(客户.channelId)) 客户 = { ...客户, channelId: 客源.id };
    if (是占位值(String(客户.name ?? ""))) return { ok: false as const, error: 占位名提示("客户名称") };
    const 触点 = 认渠道触点(客户.touchpoint);
    if (触点 === undefined) return { ok: false as const, error: `渠道触点只能是 ${渠道触点们.join(" / ")}` };
    const 来源还差 = 新建来源还差(客户.channelId, 触点);
    if (来源还差) return { ok: false as const, error: 来源还差 };
    const 渠道不行 = 客户.channelId ? await 新数据渠道不行(String(客户.channelId)) : null;
    if (渠道不行) return { ok: false as const, error: 渠道不行 === "停用" ? "这个渠道不存在或已停用，换一个" : 渠道不行 };
  }
  // 1212A-70（E-1246-回）：只建客户也不能建别线的客户（客户业务线 = 这一页选的）
  { const 别线 = await 新建别线问题(me.id, 客户.企业资料?.bizLine, "客户", { 分出去: 会分出去({ 分配方式: 客户.项目分配?.分配方式, 负责人: 客户.salesOwnerId, 我: me.id }) }); if (别线) return { ok: false as const, error: 别线 }; }
  // 绕过口：开关开着的市场成员（项目模式下）没选项目分配方式就交上来 = 没判，直接拒（同 saveCustomer 新建口）
  if (企 && (await 开着()) && !(客户.项目分配 && typeof 客户.项目分配 === "object")) {
    const 要判 = await 市场判定闸(me, undefined, { 分配方式: -1, 下一步已填: false });
    if (!要判.ok) return { ok: false as const, error: "请先选项目分配方式（指定分配 / 自动分配 / 暂不分配 / 终止）" };
  }
  const 认 = 输入.跟进 ? await 认跟进方式(输入.跟进) : 输入.跟进;
  if (认 && "error" in 认) return { ok: false as const, error: 认.error };
  const 好 = 规整只建客户({ 联系人: 输入.联系人, 跟进: 认 ?? undefined }, new Date(), 企);
  if ("error" in 好) return { ok: false as const, error: 好.error };

  const 换 = 输入.换公司 ? await 核换公司(me, 输入.换公司.原客户id, { 企业号码: 客户.企业号码, phone: 输入.联系人?.phone }) : null;
  if (换 && !换.ok) return { ok: false as const, error: 换.error };
  // 带过去的号本来就在老客户名下：下面的查重都跳过它（别人家撞这个号的，核换公司 已拦）
  const 带走 = (键: string) => 换?.号.键 === 键;
  // 号码：第一步那个号、联系人的号按类型验格式、全公司查重（同建档）；撞到有人在跟的走同号再次录入，不建
  const 第一步 = 企 && 客户.企业号码 ? 验号码(客户.企业号码.类型, 客户.企业号码.值) : null;
  const 联号 = 企 ? 验联系人号码(好.联系人, 第一步?.ok ? 第一步 : null) : [];
  if ("error" in 联号) return { ok: false as const, error: 联号.error };
  const 号码行 = 企 ? await 并号码行(输入.联系人?.号码们, 联号, 第一步?.ok ? 第一步 : null) : null;
  if (号码行 && "error" in 号码行) return { ok: false as const, error: 号码行.error };
  const 别的号行 = 号码行?.别的 ?? [];
  const 别撞 = await 别的号撞了(别的号行.filter((行) => !带走(行.numberKey)), me.id);
  if (别撞) return { ok: false as const, error: 别撞 };
  const 同号录入 = { 入口: "手工建档", 渠道id: 客户.channelId, 内容: 好.跟进.content };
  if (第一步?.ok && !带走(第一步.键)) {
    const 结论 = await 企业号码查重(prisma, 第一步, me.id, await 读的我(defaultClient));
    const 协同 = 结论.状态 !== "首次录入" ? await 同号再次录入(me, 第一步, 同号录入) : null;
    if (协同?.走) return { ok: false as const, error: 协同.反馈, 同号协同: true as const };
  }
  const 要查 = 联号.filter((号) => !号.同第一步 && !带走(号.键));
  for (const 号 of 要查) {
    const 结论 = await 企业号码查重(prisma, 号, me.id, await 读的我(defaultClient));
    if (结论.状态 !== "首次录入" && !(await 撞的都点过否(prisma, me.id, await 全公司查号(prisma, 号.类型, 号.值, 号.键), 号.值))) {
      const 协同 = await 同号再次录入(me, 号, 同号录入);
      if (协同.走) return { ok: false as const, error: 协同.反馈, 同号协同: true as const };
      return { ok: false as const, error: `${号.格}：${结论.提示}` };
    }
  }

  const 缺号 = await 挡缺手机号({ 沟通: 好.跟进, 记录人: me.id, 新项目: { bizLine: 认业务线(客户.企业资料?.bizLine), ownerId: String(客户.salesOwnerId || me.id) }, 新号们: 向导新号们({ 客户, 联系人: 输入.联系人! }) }); if (缺号) return 缺号; const 自建 = 客户.项目分配 ? null : await 自建不接收问题(me.id, String(客户.salesOwnerId || me.id)); if (自建) return { ok: false as const, error: 自建 };
  const 建了: Partial<建好的客户> = {};
  const 建 = 只建客户接着建(me, 好, 建了, 清历史隐藏标记, 补潜客培育, 记重复标记, 换 ? 沿用换公司(me, 换, 好.联系人) : undefined);
  // 只写刚建的这个客户和它名下的东西，放开范围（同建档：负责人不是我时客户一建好在我这儿可能是只读的）
  const 接着 = 登记接着建((tx, customerId) => 看全部(async () => {
    for (const 号 of 要查) {
      const ids = await 全公司查号(tx, 号.类型, 号.值, 号.键, customerId);
      if (ids.length && !(await 撞的都点过否(tx, me.id, ids, 号.值))) throw new 联系人号码撞了(ids, 号.格, 号.值);
    }
    await 建(tx, customerId);
    for (const 号 of 联号) await 记号码(tx, { 刚建的: customerId }, 建了.contactId ?? null, 号);
    // 换公司：联系人身上已有的同类同号跟着过来了，不再记一行
    const 已有 = 换 ? await tx.contactMethod.findMany({ where: { contactId: 换.联系人.id }, select: { kind: true, numberKey: true } }) : [];
    await 记别的号行(tx, customerId, 建了.contactId ?? null, 别的号行.filter((行) => !已有.some((h) => h.kind === 行.kind && h.numberKey === 行.numberKey)));
  }));
  if (号码行?.有 || 换) 记联系人带号(接着);
  记接着号们(接着, 向导号字们({ 客户, 联系人: 输入.联系人 })); 记接着联系人名们(接着, [好.联系人.name]);
  let r: Awaited<ReturnType<typeof saveCustomer>>;
  try {
    // 项目分配里的 下一步已填 只认服务端按首条沟通的下一步算的（E-951 市场判定要看），浏览器交的盖掉
    const 项分配 = 客户.项目分配 && typeof 客户.项目分配 === "object" ? { ...客户.项目分配, 下一步已填: !!好.跟进.nextStepText } : 客户.项目分配;
    r = await saveCustomer({ ...(换 ? 去掉带走的号(客户, 换.号) : 客户), ...(项分配 !== undefined ? { 项目分配: 项分配 } : {}), id: undefined, updatedAt: null, base: null }, 接着, 入口建档向导);
  } catch (e) {
    if (e instanceof 换公司变了) return { ok: false as const, error: e.message };
    if (!(e instanceof 联系人号码撞了)) throw e;
    return { ok: false as const, error: `${e.格}：${await 公海话按角色((await 撞号结论(prisma, e.ids, me.id, await 读的我(defaultClient), e.号值)).提示, me, { 类型: "手机号", 值: e.号值 ?? "" })}` };
  }
  if (!r.ok) return r;
  await recordAudit({
    user: me, action: "create", entity: "Customer", entityId: r.id,
    summary: `新建客户${String(客户.name ?? "").trim() ? `「${String(客户.name ?? "").trim()}」` : "（没填名称）"}，连同主要联系人「${换?.联系人.name || 好.联系人.name || "—"}」和首条沟通（${建了.projectId ? "挂在潜客培育项目上" : "没建项目"}）`,
    detail: { 联系人: 换?.联系人.name ?? 好.联系人.name, ...(换 ? { 换公司原客户: 换.原.日志名 } : {}), 下一步时间: 好.跟进.nextStepAt ? calendarDay(好.跟进.nextStepAt) : null, ...带出下一步(建了.projectId, 好.跟进) },
  });
  await 存沟通后重算三态(r.id);
  // 流转线（32G）：只建客户带的潜客培育项目，新增按建的人所在事业部
  if (企) await 新建后定线(建了.projectId, me.id);
  // 市场成员新建客户时直接选了销售当负责人 = 指定分配（11-18，direct-assign.ts）：记在刚建的潜客培育项目上；负责人是自己的不记
  if (企) await 记新建指定分配(me, 建了.projectId);
  刷新项目(建了.projectId ?? undefined, r.id);
  revalidatePath("/customers");
  // 首条沟通的截图 / 附件：挂在潜客培育项目上的这条首条沟通，同建档签票给录入人（凭票认首条沟通 要它挂着项目）
  const 附件票 = 企 && 输入.要传附件 === true && 建了.followUpId && 建了.projectId ? { followUpId: 建了.followUpId, 票: await 签首条附件票(me.id, 建了.followUpId) } : null;
  // 市场成员选了项目分配方式（11-18）：自动分配分给谁 / 已指派给谁 / 暂不分配那句；转走 = 客户已不在我名下，弹窗不跳客户页
  // 建档成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：只建客户补的潜客培育项目也起首条 30 / 60 / 90 链；转走（客户已不在我名下）不写
  // 判不合格选终止成功的线索已流失，不再催「有效沟通」（saveCustomer 回 终止了）
  const 起话 = 企 && !r.转走 && !("终止了" in r && r.终止了) && 建了.projectId ? await 起链话([建了.projectId]) : null;
  const 提示 = [r.提示, 起话].filter(Boolean).join("；");
  const 去向 = { ...(提示 ? { 提示 } : {}), ...(r.转走 ? { 转走: true } : {}) };
  return { ok: true as const, customerId: r.id, projectId: null, ...(企 ? { contactId: 建了.contactId ?? null } : {}), ...去向, ...(附件票 ? { 附件票 } : {}), ...(await 首条未计入(建了.followUpId, 规整附件摘要(输入.附件摘要))) };
}

/** 改节点。进异常状态时带上异常类别（必选）和备注（可空）；企业版点线索流失、丢单时 备注 = 原因（必填） */
/**
 * 线索在潜客培育 / 线索验证里结局改线索流失（= 判无效：销售建的当场结束，其余送复核）（终止进程、进程下拉、看板、首页 AI、冷项目三选一的结束都走这两个入口）：改送市场复核（F-079 / E-1290，lead-verify-terminate.ts）。
 * 不适用 null；适用回判无效的结果（送复核 = 送给谁），并记一行审计
 */
async function 先送市场复核(me: 验证谁 & Parameters<typeof recordAudit>[0]["user"], projectId: string, 附: { 备注?: string | null; 无效原因?: string | null; 凭证?: string | null } | null | undefined, 到结局: string | null | undefined) {
  const r = await 改送市场复核(me, projectId, 附 && typeof 附 === "object" ? 附 : null, 到结局);
  if (!r) return null;
  if (!r.ok) return r;
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, node: true } });
  await recordAudit({ user: me, action: "update", entity: "Project", entityId: projectId, summary: r.已结束 ? `终止进程按判无效走：项目「${p?.name ?? ""}」在 线索·${p?.node ?? ""} 判无效，线索结束（销售建的，不用别人审核）` : `终止进程改送复核：项目「${p?.name ?? ""}」在 线索·${p?.node ?? ""} 判无效，送${r.送复核 ?? "市场复核"}`, detail: { 送复核: r.送复核 ?? null, 终止进程: true, ...(await 凭证detail(要附件佐证(附?.无效原因) ? 附?.无效原因 : null, 附?.凭证, me.id, projectId)) } });
  // 和「无效」按钮（验证一步）同一条：送复核 / 终判的通知复核人，销售建的当场结束的发结果通知（同一函数按验证行判，同一步只推一遍）
  await 验证待办通知(me, projectId);
  刷新项目(projectId, p?.customerId);
  revalidatePath("/leads");
  return { ...r, 变了: true as const, 成了话: r.已结束 ? "已判无效，这条线索结束" : r.送复核 === "总管理终判" ? "已送管理员最终确认" : "已送管理员复核（复核也判无效才结束）" };
}

/** 审计 detail 里写挂上的凭证附件编号（没用凭证的不写这一项） */
async function 凭证detail(原因: string | null | undefined, 凭证: unknown, 用户: string, 项目: string): Promise<{ 凭证附件?: string[] }> {
  if (!原因) return {};
  const 们 = await 凭证附件编号([凭证], { 用户, 项目 });
  return 们.length ? { 凭证附件: 们 } : {};
}

/** 附件门槛的钩子：交给 改节点 的 同事务，在权限、待分配、被并拦都过了之后、同一个事务里核（E-637 审查：没权限的人不该先被说缺附件） */
function 附件钩子(projectId: string, 原因: string | null | undefined, 用户: string, 凭证: unknown) {
  if (!原因) return undefined;
  return async (tx: Prisma.TransactionClient) => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
    const 客户 = p?.customerId ?? null;
    // 凭证在同一个事务里挂上（E-637 新口径：最近沟通带附件，或本次上传的客户终止凭证）
    const 错 = await 核无效原因附件(原因, 客户 ? [客户] : [], tx, { 凭证: 客户 && typeof 凭证 === "string" && 凭证 ? { [客户]: 凭证 } : null, 用户, 项目: projectId });
    return 错 ? { ok: false as const, error: 错 } : null;
  };
}

/**
 * 撤（11-20 审查，撤销条用）：期望在 = 项目现在应该在的那一格（刚推到的），对不上就不撤、说「已经被改过」；
 * 是撤销 = 撤销条点的；「退回上一步」也带 期望在、但不带它，合同锁和隐藏潜客培育照拦（T-1270）；
 * 下一步 = 推之前的下一步，撤销时一起带回（推进 / 完成节点会清掉它）
 */
export async function 改项目节点(projectId: string, 到: 位置, 异常?: { categoryId?: string | null; 备注?: string | null; 无效原因?: string | null; 凭证?: string | null } | null, 撤?: { 期望在?: 位置 | null; 是撤销?: boolean; 下一步?: { 文字?: string | null; 时间?: string | null } | null } | null, 入口?: string | null, 签约日期?: string | null) {
  return 计整次({ 步名: "改项目节点", projectId, 入口: 认入口(入口), 到 }, async (记从) => { try { // 每次记一行服务日志（T-0854），不改结果
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!到 || typeof 到 !== "object") return { ok: false as const, error: "要改到哪个进程？" };
    const 送 = await 先送市场复核(me, projectId, 异常, 到.result);
    if (送) return 送;
    const 因 = await 合无效原因(异常, () => 到.result);
    if (!因.ok) return { ok: false as const, error: 因.error };
    const 异 = 异常 && typeof 异常 === "object" ? { categoryId: 异常.categoryId ?? null, 备注: 因.备注 } : undefined;
    const 期望在 = 撤 && typeof 撤 === "object" && 撤.期望在 && typeof 撤.期望在 === "object" ? 撤.期望在 : null;
    const r = await 改节点(me, projectId, 到, 异, { 回原: true, 看到在: 记从, 入口: 认入口(入口), ...(签约日期 ? { 签约日期: String(签约日期) } : {}), ...(因.核附件原因 ? { 同事务: 附件钩子(projectId, 因.核附件原因, me.id, 异常?.凭证) } : {}), ...(因.手写原因 ? { 手写原因: 因.手写原因 } : {}), ...(期望在 ? { 期望在, 是撤销: 撤?.是撤销 === true, 恢复下一步: 撤?.下一步 ?? null } : {}) });
    if (r.ok && r.变了) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, signDate: true, exceptionCategory: { select: { name: true } } } }); const 签 = 到.phase === "订单" && p?.signDate ? beijingDay(p.signDate) : null; // 232：进订单这一步的签约日期也进日志
      const 类别 = 到.result === "异常状态" ? p?.exceptionCategory?.name ?? null : null, 企 = 有规矩("项目");
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `项目「${p?.name ?? ""}」改到 ${到.phase}·${到.node}${到.result ? `（${到.result}${类别 ? `：${类别}` : ""}）` : ""}${签 ? `，签约日期 ${签}` : ""}${期望在 && !到.result && !期望在.result && 节点序号(期望在, 字典of(企)) > 节点序号(到, 字典of(企)) ? "（退回）" : ""}`,
        detail: { 阶段: 到.phase, 节点: 到.node, ...(签 ? { 签约日期: 签 } : {}), 结局: 到.result ?? null, 异常类别: 类别, 备注: 类别 || (企 && 要写原因(到.result)) ? 异?.备注?.trim() || null : null, ...(await 凭证detail(因.核附件原因, 异常?.凭证, me.id, projectId)) },
      });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); } });
}

/**
 * 看板拖到别的进程之前先问一句（P-界面-45，原型 pr.drag / cu.board）：这一步往前推、当前进程配了必填、还没填齐的，
 * 回还差哪几项（显示名）。缺着必填谁都不能推（客户 11-19 定稿，全员统一；原来总管理、销售管理能留空先推，去掉了）。
 * 只是预演：真推照旧走 改项目节点，权限、推进关、必填都在那里再判一遍；改不了进程的人这里就回那句原因，卡片弹回
 */
/**
 * 看板拖动缺必填时就地补填（原型 pr.drag / cu.board「小框里直接填」）：给小框读和项目页同一份项目料（同一个 读项目详情，看得见才回）。
 * 能不能就地改的口径照项目页：能改 && 不在公海 && 企业版
 */
export async function 看板补必填料(projectId: string): Promise<
  | { ok: true; p: 项目详情Props["p"]; 联系人们: 项目详情Props["联系人们"]; 能就地改: boolean; 改不了话: string }
  | { ok: false; error: string }
> {
  // 认人放在 try 外：没登录照常抛（按未登录处理），不被下面「没读到这个项目」那句盖住
  const me = await requireUser();
  try {
    if (!(await 开着())) return 没开;
    const r = await 读项目详情(me, String(projectId ?? ""));
    if (r.种 !== "有") return { ok: false, error: "这个项目现在看不到，进项目里补" };
    const { p, 能改, 联系人们 } = r.props;
    return 名字打过码({
      ok: true as const, p, 联系人们,
      能就地改: 能改 && !p.pooled && !!p.企业版,
      改不了话: p.改不了话 ? p.改不了话 : p.企业版 ? "只有项目负责人能改，其他人只能看" : "只有项目负责人、老板或主管能改",
    });
  } catch {
    return { ok: false, error: "没读到这个项目，进项目里补" };
  }
}

/** 补填框（完成节点、看板拖动共用）里填底价：就是提成卡那个 存项目底价，权限、留痕、自动推都在里面（T-0610）。按币种 = 框里写的「按 X 填」，和库里要记的币种不一样就拒；没带的（旧页面）也拒。看到的 = 订单阶段由负责人本人填时（隐藏结算底价开着）页面上的结算币种和底价，不带 = 按对不上拒 */
export async function 补填项目底价(projectId: string, 底价: number | null, 按币种: string, 看到的?: Parameters<typeof 项目动作口.存项目底价>[2]) {
  if (typeof 按币种 !== "string" || !按币种) {
    await requireUser();
    return { ok: false as const, error: "页面旧了，不知道底价按哪种币填的，没存；刷新页面再填" };
  }
  return 项目动作口.存项目底价(projectId, 底价, 看到的 ?? null, null, 按币种);
}

export async function 看板推进预检(projectId: string, 到: 位置, 入口: unknown = "看板拖动"): Promise<{ ok: true; 还差: string[]; /** 项目页来问时：和 改节点 被拦同一句（看板就地补填，不用） */ 话?: string; /** 点交付结清、财务没齐但只提醒：确认框里加的那句 */ 提醒?: string; /** 离开异常状态会把取消时约定的金额清掉 */ 清取消金额?: true; /** 这一步会弹签约日期框：项目页不另弹确认框（退不回那句写在日期框里） */ 要签约日期?: true } | { ok: false; error: string }> {
  return 计整次({ 步名: "看板推进预检", projectId, 入口: 认入口(入口), 到 }, async (记从) => { try { // 每次记一行服务日志（T-0854），不改结果
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!到 || typeof 到 !== "object" || typeof 到.phase !== "string" || typeof 到.node !== "string") return { ok: false, error: "要改到哪个进程？" };
    const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") } });
    if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" }; 记从(p);
    const [规则, org] = await Promise.all([生效组织规则(), 权限组织()]);
    const 推的组织 = await 直属才推(org);
    const 自己能 = 能改节点(me, p, org);
    if (!自己能 && !上级只推(me, p, 推的组织, 规则)) {
      return { ok: false, error: p.pooledAt ? "这个项目在公海里，先领取再改" : 有规矩("项目") ? 只有负责人改进程 : "只有项目负责人、老板或主管能改进程" };
    }
    const 是企业版 = 有规矩("项目"), 字典 = 字典of(是企业版, 是企业版 ? 规则.阶段.出口叫法 : null);
    // 旧名（企业版 10-31 改名）先对到新名：记的节点和 改节点、记完成节点被拦 一样是新名，同一节点不记两行、统计不拆两名
    const 现 = 本套位置(p, 字典);
    const 去 = 本套位置({ ...到, result: null }, 字典);
    const 往前 = !p.result && !到.result && 是往前推(去, 现, 字典);
    // 节点推进管不管这个项目（默认全部项目都管，客户 11-19；设置成只管新建的时存量不拦）：和 改节点 同一个判断
    // 导入的订单项目豁免节点必填（E-735 / E-737），和 改节点 同一个判断
    const 导入的 = 往前 && p.phase === "订单" && 节点推进管(规则, p) && 按必填走(规则, p.node) ? await 是导入项目(prisma, p) : false;
    const 点交付结清 = !!到.result && 是交付(到.result) && !是交付(p.result); // 项目页点交付结清也先来问（T-0755）
    if (!往前 && !点交付结清) return { ok: true, 还差: [], ...((p.result === "异常状态" || p.result === "丢单") && 到.result !== p.result && await 项目动作口.结清会清取消金额(prisma, p.id) ? { 清取消金额: true as const } : {}) }; // 取消过的单改回进行中、丢单、流失也清（T-1215）
    // 点交付结清：和 改节点 同样先看进程对不对（没到尾款结算、勾没齐），有问题直接回，不提醒财务、不记拦截（T-0755）
    if (点交付结清 && !待分配占位(me, p)) {
      const 有验收报告 = 是企业版 && !p.acceptancePassed && (await prisma.attachment.count({ where: { projectId: p.id, tag: "验收报告", priceLogId: null } })) > 0;
      const 问题 = 改节点问题(本套位置(到, 字典), { ...p, 有验收报告 }, undefined, 是企业版, 字典, 是企业版 && 节点推进管(规则, p));
      if (问题) return { ok: false, error: 问题 };
      const 取消拦 = p.result === "异常状态" ? await 项目口.取消改回拦(prisma, p.id, 到.result) : null; if (取消拦) return { ok: false, error: 取消拦 }; // 同 改节点（T-1290）
    }
    const 数据 = 往前 && 项目按必填走(规则, { ...p, 导入的 }) ? await 读必填数据(prisma, p, 规则) : null;
    const 差 = 数据 ? 必填还差(规则, 数据) : [];
    // 缺着必填拖不过去 = 被拦一次（必填拦截记录，客户 11-23）；卡片弹回、就地补填。补齐后真推再被拦，10 分钟内不重复记。和 记完成节点被拦 同一套排除：待分配占位、往前推不给（「仅上级推」时负责人本人往前推）是没权限，真推也推不动，不记
    const 没权限 = 待分配占位(me, p) || (往前 ? 往前推不给(me, p.ownerId, 推的组织, 负责人可推(规则)) : !自己能);
    const 价低 = 往前 && !没权限 ? await 项目口.推进低价话(prisma, p, 去) : null; if (价低) return { ok: false, error: 价低 }; // 参考底价（T-1056）：和 改节点 同一句；推不了的人不比，免得拿预检探价
    if (差.length && !没权限) {
      await 记必填拦截(prisma, {
        userId: me.id, p: { id: p.id, customerId: p.customerId, phase: 现.phase, node: 现.node }, 到: { phase: 去.phase, node: 去.node },
        种: "节点必填", 缺: 差.map(必填叫法), 入口: 认入口(入口), 代推: !自己能,
      });
    }
    // 财务项（T-0573）：必填齐了再看；和 改节点 同一个判断函数（财务拦下），拖之前就回原因、卡片不放行；关着不读库
    let 提醒 = ""; if (!差.length && !没权限) {
      const 财 = await 项目口.财务拦下(prisma, 规则, org, p, { 往前, 点交付结清 }); if (财?.只提醒 && 点交付结清) 提醒 = await 项目动作口.只提醒话(org, p.id, 财);
      if (财 && !财.只提醒) {
        await 记必填拦截(prisma, {
          userId: me.id, p: { id: p.id, customerId: p.customerId, phase: 现.phase, node: 现.node }, 到: { phase: 去.phase, node: 去.node },
          种: "节点必填", 缺: 财.缺, 入口: 认入口(入口), 代推: !自己能,
        });
        return { ok: false, error: (await 财.发提醒().catch(() => null)) ?? 财.话 };
      }
    }
    const 话 = 数据 && 差.length && 认入口(入口) !== "看板拖动" ? await 项目口.缺必填话(prisma, me, p, org, 现.node, 差, 数据) : null;
    const 签 = 是企业版 && 认入口(入口) === "完成节点" && !差.length && 到.phase === "订单" && 现.phase !== "订单" && !p.signDate; // 同 改节点 的 进订单签约
    // 取消过的单直接结清（T-1215）：结束确认框说取消金额会清掉
    const 取消结清 = 点交付结清 && (p.result === "异常状态" || p.result === "丢单");
    const 清额 = 取消结清 && await 项目动作口.结清会清取消金额(prisma, p.id);
    return { ok: true, 还差: 差.map(必填叫法), ...(话 ? { 话 } : {}), ...(提醒 ? { 提醒 } : {}), ...(清额 ? { 清取消金额: true as const } : {}), ...(签 ? { 要签约日期: true as const } : {}) };
  } catch (e) { return 不在了(e); } });
}

/**
 * 项目页「完成节点」被缺必填拦下、没经服务端推进时记一次被拦（必填拦截记录，客户 11-23）：
 *   - 这个节点还差必填、点了弹出补填框（节点必填）
 *   - 推过线索验证还缺几样、按钮灰着、点了灰按钮（线索验证 / 本节点沟通，节点推进开关关着也有）
 * 只认服务端自己算的，和 改节点 同一套判断、同样的先后：能推这个项目（负责人或「仅上级推」下的直属上级）、不是推进权限挡下的、
 * 往前一格；先看推进关、再看节点必填。界面交的只有项目 id。只留痕、不回话
 */
export async function 记完成节点被拦(projectId: string): Promise<void> {
  // 认人放在 try 外：没登录照常抛（按未登录处理）
  const me = await requireUser();
  try {
    if (!有规矩("项目") || !(await 开着())) return;
    const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") } });
    if (!p || p.pooledAt || p.result || p.deletedAt) return;
    const [规则, org] = await Promise.all([生效组织规则(), 权限组织()]);
    const 推的组织 = await 直属才推(org);
    const 自己能 = 能改节点(me, p, org);
    if (!自己能 && !上级只推(me, p, 推的组织, 规则)) return;
    if (待分配占位(me, p) || 往前推不给(me, p.ownerId, 推的组织, 负责人可推(规则))) return;
    const 字典 = 字典of(true, 规则.阶段.出口叫法);
    const 现 = 本套位置(p, 字典);
    const 下 = 下一步(现, 字典);
    if (!下) return;
    const 记 = (种: "节点必填" | "线索验证" | "本节点沟通", 缺: string[]) =>
      记必填拦截(prisma, { userId: me.id, p: { id: p.id, customerId: p.customerId, phase: 现.phase, node: 现.node }, 到: 下, 种, 缺, 入口: "完成节点", 代推: !自己能 });
    let 差记: string[] | null = null;
    const 差fn = 有效沟通差of(prisma, p, 规则);
    const 关 = await 企业版推进关(prisma, p, { ...下, result: null }, 规则, async () => (差记 = await 差fn()));
    if (关) return void (await (关 === 缺本节点沟通(现.node) ? 记("本节点沟通", [`${现.node}的沟通`]) : 记("线索验证", 差记 ?? ["需求状态"])));
    const 导入的 = p.phase === "订单" && 节点推进管(规则, p) && 按必填走(规则, p.node) ? await 是导入项目(prisma, p) : false;
    if (!项目按必填走(规则, { ...p, 导入的 })) return;
    const 差 = 必填还差(规则, await 读必填数据(prisma, p, 规则));
    if (差.length) await 记("节点必填", 差.map(必填叫法));
  } catch (e) {
    console.error("记完成节点被拦", e);
  }
}

/** 企业版「终止进程」（M-节点-04）：按所在阶段落到线索流失 / 丢单 / 异常状态；线索流失、丢单 备注 = 原因（必填），异常状态带类别。审计和 改项目节点 一样记 */
export async function 终止项目进程(projectId: string, 附?: { categoryId?: string | null; 备注?: string | null; 无效原因?: string | null; 凭证?: string | null } | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 送 = await 先送市场复核(me, projectId, 附, "线索流失");
    if (送) return 送;
    const 因 = await 合无效原因(附, async () => {
      const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { phase: true } });
      return p?.phase === "线索" ? "线索流失" : p?.phase === "商机" ? "丢单" : null;
    });
    if (!因.ok) return { ok: false as const, error: 因.error };
    const 带 = 附 && typeof 附 === "object" ? { categoryId: 附.categoryId ?? null, 备注: 因.备注 } : undefined;
    const r = await 终止进程(me, projectId, 带, { ...(因.核附件原因 ? { 同事务: 附件钩子(projectId, 因.核附件原因, me.id, 附?.凭证) } : {}), ...(因.手写原因 ? { 手写原因: 因.手写原因 } : {}) });
    if (r.ok && r.变了 && r.到) {
      const 到 = r.到;
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, exceptionCategory: { select: { name: true } } } });
      const 类别 = 到.result === "异常状态" ? p?.exceptionCategory?.name ?? null : null;
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `终止进程：项目「${p?.name ?? ""}」在 ${到.phase}·${到.node} 终止（${到.result}${类别 ? `：${类别}` : ""}）`,
        detail: { 阶段: 到.phase, 节点: 到.node, 结局: 到.result ?? null, 异常类别: 类别, 备注: 带?.备注?.trim() || null, 终止进程: true, ...(await 凭证detail(因.核附件原因, 附?.凭证, me.id, projectId)) },
      });
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** E-612：放回前预告今天会不会挂待上级审批（项目详情的放回框用）；取数在 return-judge.ts。带项目 id 再看要不要先选线索判断、能选哪几项（T-0895） */
export async function 项目放回额度预告(projectId?: string) {
  return 单条退回预告(await requireUser(), projectId);
}

/** 负责人把项目放回项目公海（线索 / 商机阶段）。线索判断：开关「退回前判断」开着、停在线索阶段的必带（T-0895），「无效」不收、走判无效 */
export async function 放回项目公海(projectId: string, 原因?: string | null, 线索判断?: unknown) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 缺 = await 项目退回缺原因(原因);
    if (缺) return { ok: false as const, error: 缺 };
    // E-628 四 / E-615 一：放回前读下原负责人（放回后负责人清空），放回后留代放回 / 2 分钟内放回的痕；只标不拦
    const 原负责人 = await 看全部(() => prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { ownerId: true, customerId: true, name: true } })).catch(() => null);
    const r = await 放回公海(me, projectId, 原因, { 判断: { 值: 线索判断 } });
    // E-612：今天已超 20 条，挂了待直属上级审批，项目还在他名下、什么都没动
    if (r.ok && "待审批" in r) return { ok: false as const, error: 额度话.项目已提交(r.归), 待审批: true as const };
    if (r.ok && 原负责人) {
      // 原因像客户那条一样过字典（选的原因 / 选「其他」的前缀），不拿用户传来的原文
      const 选 = await 收原因("recycle", "项目退公海", 原因).catch(() => null);
      await 记放回留痕(me, [{ 类: "Project", id: projectId, 客户id: 原负责人.customerId, 原负责人: 原负责人.ownerId || null, 名: 原负责人.name }], 选?.ok ? 选.值 : null).catch(() => null);
    }
    if (r.ok) {
      // 放回之后他自己看不到这个项目了（原负责人回避，11-03），留痕要的名字绕开限定读
      const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, pooledAt: true, customer: { select: { pool: { select: { at: true } } } } } }));
      const 选了 = 有规矩("项目") && typeof 原因 === "string" && 原因.trim() ? 原因.trim() : null;
      await recordAudit({ user: me, action: "update", entity: "Project", entityId: projectId, summary: `把项目「${p?.name ?? ""}」${退放()}线索公海${选了 ? `（${选了}）` : ""}`, ...(选了 || "线索判断" in r ? { detail: { ...(选了 ? { 回收原因: 选了 } : {}), ...("线索判断" in r ? { 线索判断: r.线索判断 } : {}) } } : {}) });
      刷新项目(projectId, p?.customerId);
      // P-公海-03：别人放的，告诉原负责人一声（自己放自己的不发）
      await 项目放回公海通知(me, projectId, 选了);
      // 客户同一笔跟着进了客户公海（pool-link.ts 单项目客户跟进公海，两边同一个时刻）：告诉页面，提示条说清（11-03 B4-2）
      const 进的 = p?.customer.pool?.at;
      if (进的 && p?.pooledAt && 进的.getTime() === p.pooledAt.getTime()) return { ...r, 客户跟着: true as const };
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 从项目公海领取：领了就是负责人。带待办（C-06）：进公海时关掉的那批待办重新打开给我，没传按默认勾 */
export async function 领取项目(projectId: string, 带待办?: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 自领停 = await 公海自领问题(me.id);
    if (自领停) return { ok: false as const, error: 自领停 };
    const r = await 领取公海项目(me, projectId, 带待办勾(带待办));
    if (r.ok) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({ user: me, action: "update", entity: "Project", entityId: projectId, summary: `从线索公海领取项目「${p?.name ?? ""}」` });
      刷新项目(projectId, p?.customerId);
      // 领取成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：自己从公海领的也按首条 30 / 60 / 90
      const 话 = 有规矩("项目") ? await 起链话([projectId]) : null;
      if (话) return { ...r, 提示: 话 };
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 勾项目交付(projectId: string, 项: 交付项, 勾: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 勾交付(me, projectId, 项, 勾 === true);
    if (r.ok && r.变了) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `项目「${p?.name ?? ""}」${勾 ? "勾上" : "取消"}「${交付项们[项]}」`,
      });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 勾 / 取消项目「已开票」（12-15 第三批，packs/finance/lib/invoiced.ts）：能勾 = 系统管理员 + 可标已开票名单；取消 = 30 天内只有系统管理员。
 * 权限、期限、操作日志都在 勾已开票 里（日志和改项目同一个事务），这里只管登录、开关、刷新
 */
export async function 勾项目已开票(projectId: string, 勾: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 项目动作口.勾已开票(me, projectId, 勾 === true);
    if (r.ok && r.变了) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 标 / 撤销项目「提成已线下结清」（E-564，packs/finance/lib/commission-offline.ts）：只有系统管理员；
 * 权限、已固定拦截、操作日志都在 标提成已线下结清 里，这里只管登录、开关、刷新
 */
export async function 标项目提成已线下结清(projectId: string, 标: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 项目动作口.标提成已线下结清(me, projectId, 标 === true);
    if (r.ok && r.变了) 刷新项目(projectId, r.customerId);
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 「提成待判定」的项目结清后，财务 / 系统管理员在提成卡上选「线下已结清」或「系统算」（E-566，packs/finance/lib/commission-offline.ts 判待判定提成）：
 * 权限、结局、操作日志、系统算时当场固定都在那里，这里只管登录、开关、刷新
 */
export async function 判项目提成待判定(projectId: string, 选: 判定选择) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 项目动作口.判待判定提成(me, projectId, 选 === "系统算" ? "系统算" : "线下");
    if (r.ok && r.变了) 刷新项目(projectId, r.customerId);
    return r;
  } catch (e) { return 不在了(e); }
}

/** 标 / 取消项目「金额待核」（E-658 二，lib/project/amount-pending.ts）：只有系统管理员；权限、操作日志都在 切金额待核 里，这里只管登录、开关、刷新 */
export async function 切项目金额待核(projectId: string, 待核: boolean) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 切金额待核(me, projectId, 待核 === true);
    if (r.ok && r.变了) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 删除项目(projectId: string, 原因?: string) { // 原因：开关 delete-request 开着时系统管理员必填，关着不看
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 删项目(me, projectId, 原因);
    if (r.ok) {
      await recordAudit({ user: me, action: "delete", entity: "Project", entityId: projectId, summary: `删除项目「${r.name}」`, ...(r.原因 ? { detail: { 原因: r.原因 } } : {}) });
      if (r.ownerId && r.ownerId !== me.id) await 项目被删通知(me, r.ownerId, r.name ?? "", r.customerId ?? "");
      刷新项目(undefined, r.customerId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

export async function 加组员角色(name: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 加角色(me, name);
    if (r.ok) {
      await recordAudit({ user: me, action: "create", entity: "ProjectRole", entityId: r.id, summary: `加了项目组员角色「${String(name).trim()}」` });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 改组员角色(id: string, patch: { name?: string; active?: boolean }) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 原 = await prisma.projectRole.findUnique({ where: { id: String(id ?? "") }, select: { name: true } });
    const r = await 改角色(me, id, patch ?? {});
    if (r.ok) {
      const 做了 = patch.active === false ? "停用" : patch.active === true ? "启用" : "改名";
      await recordAudit({
        user: me, action: "update", entity: "ProjectRole", entityId: id,
        summary: `${做了}项目组员角色「${原?.name ?? ""}」${patch.name ? ` → 「${String(patch.name).trim()}」` : ""}`,
      });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 加项目异常类别(name: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 加异常类别(me, name);
    if (r.ok) {
      await recordAudit({ user: me, action: "create", entity: "ProjectExceptionCategory", entityId: r.id, summary: `加了项目异常类别「${String(name).trim()}」` });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 改项目异常类别(id: string, patch: { name?: string; active?: boolean }) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 原 = await prisma.projectExceptionCategory.findUnique({ where: { id: String(id ?? "") }, select: { name: true } });
    const r = await 改异常类别(me, id, patch ?? {});
    if (r.ok) {
      const 做了 = patch.active === false ? "停用" : patch.active === true ? "启用" : "改名";
      await recordAudit({
        user: me, action: "update", entity: "ProjectExceptionCategory", entityId: id,
        summary: `${做了}项目异常类别「${原?.name ?? ""}」${patch.name ? ` → 「${String(patch.name).trim()}」` : ""}`,
      });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

// 地址四格留痕都叫「所在地」、金额和币种都叫「合同金额」/「定金金额」，拼摘要时去重
const 项目字段名: Record<string, string> = {
  name: "名称", ownerId: "负责人", amount: "金额", currency: "币种", remark: "备注", contactId: "主联系人", expectedDealAt: "预计成交日期", channelId: "项目来源",
  level: "项目级别", projTag: "项目标签", addrCountry: "所在地", addrProvince: "所在地", addrCity: "所在地", addrDistrict: "所在地", location: "详细地址",
  dealDemand: "需求描述", contractAmount: "合同金额", contractCurrency: "合同金额", depositAmount: "定金金额", depositCurrency: "定金金额", brokerFee: "居间费", otherFee: "其他费用",
  painPoints: "痛点标注", contractStatus: "合同状态", bizLine: "业务线",
  stockStatus: "备货状态", logisticsStatus: "物流状态", trackingNo: "物流单号",
  replyStartAt: "指定回复时间", replyEndAt: "指定回复时间",
};

/** 编辑项目：名称、负责人、金额、币种、备注、主联系人；企业版还有预计成交日期、项目来源、项目级别、项目标签、所在地、需求描述、合同金额、定金金额、痛点标注、合同状态、备货状态、物流状态、物流单号、业务线（改了不重新自动分配） */
export async function 编辑项目(projectId: string, patch: 编辑项目改动) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    // 换了负责人时原负责人的待办和跟进计划一律搬给新负责人（E-566，不收勾）
    // 换负责人之前在谁名下（不在公海、不是待分配才算）：市场管理改分要告诉原负责人和上级（11-19）
    const 改前 = patch && typeof patch === "object" && "ownerId" in patch
      ? await 看全部(() => prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { ownerId: true, pooledAt: true, awaitAssignAt: true } }))
      : null;
    // 历史成交・无合同（E-699 第四节 3）：这一单改之前还是「无合同」，这次补填了合同金额 → 额外留一条「谁填的、什么时候填的」，周报单列（lib/project/history-deal-fill.ts）
    const 补填前 = patch && typeof patch === "object" && "contractAmount" in patch && patch.contractAmount != null
      ? await 看全部(() => prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { source: true, phase: true, contractAmount: true } }))
      : null;    if (typeof patch?.name === "string" && patch.name.includes("*")) patch = { ...patch, name: 名字打码还原(patch.name, (await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { name: true } }))?.name) }; // 名字格回填的是打过码的（T-1099）：没动的号换回原号
    if (typeof patch?.看到的?.name === "string" && patch.看到的.name.includes("*")) patch = { ...patch, 看到的: { ...patch.看到的, name: 名字打码还原(patch.看到的.name, (await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { name: true } }))?.name) } };
    const 回复账 = await 回复留痕(projectId, patch), r = await 改项目(me, projectId, patch);
    // 本人转自己负责的（T-1777）：没换负责人，挂一张移交单等审核
    if (!r.ok && r.要审核) return 挂项目单(me, [String(projectId)], String(patch.ownerId), r.要审核.线, null).then((挂) => { if (挂.ok) 刷新项目(projectId); return 挂; });
    if (!r.ok && r.撞) return { ok: false as const, ...(await 说撞车(me, String(projectId), r.撞, 项目字段名)) };
    if (r.ok && r.变了?.length) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `编辑项目「${p?.name ?? ""}」：改了${[...new Set(r.变了.map((k) => 项目字段名[k] ?? k))].join("、")}${await 回复账(r.变了)}`,
      });
      if (补填前 && 是历史成交无合同(补填前) && r.变了.includes("contractAmount")) {
        await recordAudit({
          user: me, action: "update", entity: "Project", entityId: projectId,
          summary: `「${p?.name ?? ""}」是历史成交・无合同的老单，补填了合同金额，从此计入合计`,
          detail: { 类: 补填留痕类, 金额: patch.contractAmount, 币种: patch.contractCurrency ?? null },
        });
      }
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      if (r.变了.includes("ownerId")) {
        await 转项目通知(me, projectId);
        if (改前 && !改前.pooledAt && !改前.awaitAssignAt && typeof patch.ownerId === "string") await 市场改分通知(me, [{ 原: 改前.ownerId, 新: patch.ownerId, projectId }]);
      }
      刷新项目(projectId, p?.customerId);
    }
    return r.ok ? { ok: true as const, ...(r.自动推到 ? { 自动推到: r.自动推到 } : {}), ...(r.原约 ? { 原约: r.原约 } : {}) } : r;
  } catch (e) { return 不在了(e); }
}

/** 留痕里画像字段的叫法：跟字典的名字 */
const 画像字段名 = (k: 画像字段): string => 字典定义[项目画像项.find((x) => x.键 === k)!.种类].名;

/** 企业版项目画像（P11）：详情页「项目画像」卡改一项存一项；规矩见 lib/project/profile.ts */
export async function 改项目画像Action(projectId: string, patch: 画像改动) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 改项目画像(me, projectId, patch);
    if (r.ok && r.变了.length) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `编辑项目「${p?.name ?? ""}」：改了${r.变了.map(画像字段名).join("、")}`,
      });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
    }
    return r.ok ? { ok: true as const, ...(r.自动推到 ? { 自动推到: r.自动推到 } : {}), ...(r.原约 ? { 原约: r.原约 } : {}), ...(r.推前 ? { 推前: r.推前, 推记: r.推记 } : {}) } : r;
  } catch (e) { return 不在了(e); }
}

/** 人点了「忽略」：记在这条沟通上，同一条之后不再提醒（记操作日志，不加表） */
export async function 忽略画像建议Action(projectId: string, followUpId: string): Promise<{ ok: boolean }> {
  const me = await requireUser();
  try {
    // 只有出得了卡的人（项目负责人）才有「忽略」可记：别人给任意一条沟通记忽略，会让负责人那边不再出卡
    const 项目 = await prisma.project.findFirst({ where: { id: String(projectId ?? "") }, select: { ownerId: true, pooledAt: true } });
    if (!项目 || 项目.ownerId !== me.id || !能管项目(me, 项目, await 权限组织())) return { ok: false };
    const f = await prisma.followUp.findFirst({ where: { id: String(followUpId ?? ""), projectNode: { projectId: String(projectId ?? "") } }, select: { id: true } });
    if (!f) return { ok: false };
    await recordAudit({ user: me, action: 忽略动作, entity: "FollowUp", entityId: f.id, summary: "忽略了 AI 的补画像建议" });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** 项目页加载时取回「我、这个项目」确认写入（不限时间）且没撤完的补画像回执（刷新后恢复，只读；别人写入的不给） */
export async function 取恢复回执Action(projectId: string): Promise<恢复回执[]> {
  const me = await requireUser();
  try {
    if (!有规矩("项目")) return [];
    const id = String(projectId ?? "");
    const 项目 = await prisma.project.findFirst({ where: { id }, select: { ownerId: true, pooledAt: true } });
    if (!项目 || !能管项目(me, 项目, await 权限组织())) return [];
    return await 取恢复回执(me, id);
  } catch {
    return [];
  }
}

/** 操作记录里一条 AI 补画像：只有确认写入的本人拿得到每一项的去向（拿到才给撤销 / 逐项退回入口），别人只看记录。撤销本身走 undoProposal，同一个函数 */
export async function 取补画像撤销态Action(审计号: string): Promise<补画像撤销态 | null> {
  const me = await requireUser();
  try {
    if (!有规矩("项目")) return null;
    return await 取撤销态(me, String(审计号 ?? ""));
  } catch {
    return null;
  }
}

/**
 * 补画像撤销 / 逐项退回的入口（操作记录、项目画像那块用）：转给 dashboard/apply 的 undoProposal，
 * 和回执是同一个撤回函数、同一套权限校验（只限确认写入的本人）。动态引入：apply 那边已经引了本文件，不能静态互引
 */
export async function 撤回补画像Action(projectId: string, 号: string, 项们?: string[]) {
  const { undoProposal } = await import("@/app/(app)/dashboard/apply");
  return undoProposal({ kind: "project_profile", customerId: "", projectId: String(projectId ?? ""), 号: String(号 ?? "") }, 项们);
}

/** 企业版 MQL 人工判定：线索验证上判合格（推到线索推进）/ 不合格（退回潜客培育 + 培育跟进计划） */
export async function 判MQLAction(projectId: string, 合格: boolean, 下一步时间?: string | null, 计划内容?: string | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "MQL 判定只在企业版有" };
    const r = await 判MQL(me, projectId, 合格 === true, 下一步时间 ?? null, new Date(), 计划内容 ?? null);
    if (r.ok) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: 合格 ? `项目「${p?.name ?? ""}」MQL 判合格，推到 ${MQL合格去}` : `项目「${p?.name ?? ""}」MQL 判不合格，退回 ${MQL不合格去}，${下一步时间 ?? ""} 再跟进：${String(计划内容 ?? "").trim()}`,
      });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 线索验证（P12）五个入口共用：登录、项目模式、企业版，成了记审计（谁判了什么）、刷新列表和详情 */
async function 验证一步(projectId: string, 说法: (项目: string) => string, 做: (me: Awaited<ReturnType<typeof requireUser>>) => Promise<{ ok: true; 自动推到?: string[] } | { ok: false; error: string }>, 凭证?: unknown, 无效理由?: unknown) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "线索验证只在企业版有" };
    const r = await 做(me);
    if (r.ok) {
      const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } }));
      const 附 = await 凭证附件编号([凭证], { 用户: me.id, 项目: projectId });
      await recordAudit({ user: me, action: "update", entity: "EntLeadVerify", entityId: projectId, summary: 说法(p?.name ?? ""), ...(附.length || 无效理由 ? { detail: { ...(附.length ? { 凭证附件: 附 } : {}), ...(无效理由 ? { 原因: 通知文字打码(String(无效理由).trim()) } : {}) } } : {}) });
      await 验证待办通知(me, projectId);
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
      revalidatePath("/leads");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

const 短 = (v: unknown) => String(v ?? "").trim().slice(0, 100);

/** 1. 销售初判：有效 / 无效（要无效原因，交复核）/ 还需培育（同 MQL 不合格，要下一次培育日期和计划） */
export async function 线索初判Action(
  projectId: string, 判: 初判,
  附: { invalidReason?: string | null; 凭证?: string | null; verifyNote?: string | null; 下一步时间?: string | null; 计划内容?: string | null } = {},
) {
  return 验证一步(projectId, (名) => `项目「${名}」线索验证：负责人判${判}${判 === "无效" ? `，无效原因：${短(附.invalidReason)}` : ""}${附.verifyNote ? `；${短(附.verifyNote)}` : ""}`,
    (me) => 销售初判(me, projectId, 判, 附 ?? {}), 判 === "无效" && 要附件佐证(附?.invalidReason) ? 附?.凭证 : undefined);
}

/** 2. 市场复核：判有效（回销售终验）/ 判无效（线索流失） */
export async function 市场复核Action(projectId: string, 有效: boolean, reviewNote?: string | null) {
  return 验证一步(projectId, (名) => `项目「${名}」市场复核：判${有效 ? "有效" : "无效"}${reviewNote ? `；${短(通知文字打码(String(reviewNote)))}` : ""}`,
    (me) => 市场复核(me, projectId, 有效 === true, reviewNote), undefined, 有效 === true ? undefined : reviewNote);
}

/** 3. 销售终验：接受复核（推到线索推进）/ 提交异议（要说明，交总管理终判） */
export async function 销售终验Action(projectId: string, 接受: boolean, disputeNote?: string | null) {
  return 验证一步(projectId, (名) => `项目「${名}」销售终验：${接受 ? "接受复核" : `提交异议；${短(disputeNote)}`}`,
    (me) => 销售终验(me, projectId, 接受 === true, disputeNote));
}

/** 4. 总管理终判：判有效（回销售认领）/ 判无效（线索流失） */
export async function 总管理终判Action(projectId: string, 有效: boolean, finalNote?: string | null) {
  return 验证一步(projectId, (名) => `项目「${名}」总管理终判：判${有效 ? "有效" : "无效"}${finalNote ? `；${短(通知文字打码(String(finalNote)))}` : ""}`,
    (me) => 总管理终判(me, projectId, 有效 === true, finalNote), undefined, 有效 === true ? undefined : finalNote);
}

/** E-1006 创建人（或兜底人）90 分钟后代判：初判 / 市场复核只给有效 / 无效，销售终验只给接受复核，总管理终判不能代判；资格全在服务端核 */
export async function 线索代判Action(projectId: string, 步: 验证钟步, 选: 代判选) {
  return 验证一步(projectId, (名) => `项目「${名}」线索验证（${步}）创建人代判：${步 === "销售终验" ? "接受复核" : 选?.有效 === true ? "有效" : "无效"}`,
    (me) => 创建人代判(me, projectId, 步, 选 ?? {}), 选?.凭证);
}

/** 总管理判有效后，销售认领继续推，或自己退回公海（算主动退回） */
export async function 销售认领Action(projectId: string, 继续: boolean, 原因?: string) {
  return 验证一步(projectId, (名) => `项目「${名}」终判有效后${继续 ? "认领继续推进" : "退回公海"}`,
    async (me) => {
      const r = await 销售认领(me, projectId, 继续 === true, typeof 原因 === "string" ? 原因 : undefined);
      if (r.ok) await 认领办结(projectId);
      return r;
    });
}

/** 撤回验证（X-77）：提交验证的人、系统管理员；线索回到提交验证前，之后能改派 */
export async function 撤回验证Action(projectId: string) {
  return 验证一步(projectId, (名) => `项目「${名}」撤回线索验证`, (me) => 撤回验证(me, projectId));
}

export async function 加项目组员(projectId: string, userId: string, roleId?: string | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 加组员(me, projectId, userId, roleId);
    if (r.ok) {
      const 邀请 = 有规矩("项目") && userId !== me.id && !r.批申请于;
      if (r.批申请于) {
        // 负责人拉申请人 = 批准入组申请：留痕、通知同批申请一样发「通过了」，不发「邀请」
        await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: projectId, summary: `批准${await 组员说法(projectId, userId)}加入` });
        const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true } }));
        await 入组申请结果通知(projectId, userId, p?.name ?? "", true, r.批申请于);
      } else {
        await recordAudit({ user: me, action: "create", entity: "ProjectMember", entityId: projectId, summary: `${邀请 ? "邀请进" : "加进"}${await 组员说法(projectId, userId)}` });
      }
      if (邀请) await 邀请通知(me, projectId, userId);
      刷新项目(projectId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：被邀请的人点同意 / 拒绝 */
export async function 回项目邀请(memberId: string, 同意: boolean, 理由?: string, 附言?: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "项目组邀请是企业版的功能" };
    const r = await 回邀请(me, memberId, 同意 === true, 理由, 附言);
    if (r.ok && r.projectId) {
      await 邀请办结(r.projectId, me.id);
      const { 原因, 附 } = 原因和附(同意 === true, 理由, 附言);
      await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: r.projectId, summary: `${同意 === true ? "同意加入" : "拒绝加入"}${await 组员说法(r.projectId, me.id)}${原因 ? `；理由：${原因}` : ""}`, ...(原因 ? { detail: { 原因 } } : 附 ? { detail: { 附言: 附 } } : {}) });
      if (原因 || 附) await 邀请被拒通知(me, memberId, 原因 || 附, !!附);
      刷新项目(r.projectId);
    }
    // 同意了：给项目页会跳去的地址（加入以后现算，跳转优化 PR-A：打开项目不经过 /projects/<id> 的重定向那段空白）
    const 去 = r.ok && r.projectId && 同意 === true ? (await 项目链接们(me, [r.projectId])).get(r.projectId) : undefined;
    if (去 && !去.startsWith("/projects/")) return { ok: true as const, 去 };
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：销售教练（含叠在别的角色上的）在看得到、不在组的项目上申请入组，项目负责人收到通知后批 */
export async function 申请入项目组(projectId: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 申请入组(me, projectId);
    if (r.ok && r.负责人 && r.申请于) {
      await recordAudit({ user: me, action: "create", entity: "ProjectMember", entityId: projectId, summary: `申请加入${await 组员说法(projectId, me.id)}` });
      await 入组申请通知(me, projectId, r.负责人, r.项目名 ?? "", r.申请于);
      刷新项目(projectId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：项目负责人批准 / 拒绝入组申请（批准 = 进组，同被邀请同意） */
export async function 批项目入组申请(memberId: string, 同意: boolean, 理由?: string, 附言?: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!能力(能力表.项目)) return { ok: false as const, error: "入组申请是企业版的功能" };
    const r = await 批入组申请(me, memberId, 同意 === true, 理由, 附言);
    if (r.ok && r.projectId && r.申请人 && r.申请于) {
      await 入组办结(r.projectId, r.申请人);
      const { 原因, 附 } = 原因和附(同意 === true, 理由, 附言);
      await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: r.projectId, summary: `${同意 === true ? "批准" : "拒绝"}${await 组员说法(r.projectId, r.申请人)}加入${原因 ? `；理由：${原因}` : ""}`, ...(原因 ? { detail: { 原因 } } : 附 ? { detail: { 附言: 附 } } : {}) });
      await 入组申请结果通知(r.projectId, r.申请人, r.项目名 ?? "", 同意 === true, r.申请于, 原因 || 附);
      刷新项目(r.projectId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：申请人撤回自己还没处理的入组申请（P-教练-28 申请人撤回；与负责人批同时来，谁先落库谁算，见 撤回入组申请） */
export async function 撤回项目入组申请(projectId: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 撤回入组申请(me, projectId);
    if (r.ok) {
      await 入组办结(projectId, me.id);
      await recordAudit({ user: me, action: "delete", entity: "ProjectMember", entityId: projectId, summary: `撤回加入${await 组员说法(projectId, me.id)}的申请` });
      刷新项目(projectId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

export async function 换项目组员角色(memberId: string, roleId: string | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const m = await prisma.projectMember.findUnique({ where: { id: String(memberId ?? "") }, select: { projectId: true, userId: true, roleId: true } });
    const r = await 换组员角色(me, memberId, roleId);
    if (r.ok && m && (roleId || null) !== m.roleId) {
      const 角色 = roleId ? (await prisma.projectRole.findUnique({ where: { id: roleId }, select: { name: true } }))?.name : null;
      await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: m.projectId, summary: `${await 组员说法(m.projectId, m.userId)} 角色改成「${角色 ?? "不填"}」` });
      刷新项目(m.projectId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 移出项目组员(memberId: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const m = await prisma.projectMember.findUnique({ where: { id: String(memberId ?? "") }, select: { projectId: true, userId: true } });
    const r = await 移出组员(me, memberId);
    if (r.ok && m) {
      await recordAudit({ user: me, action: "delete", entity: "ProjectMember", entityId: m.projectId, summary: `移出${await 组员说法(m.projectId, m.userId)}` });
      刷新项目(m.projectId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 这次改动碰到的每一块都得能改：公海 = 持有上限，超时回收 = 节点时限（再按节点拆），节点推进 = 必填字段
 * （「后台设置谁能改」，lib/enterprise/edit-perm-table.ts；老板总能改）
 */
async function 挡组织规则(me: { id: string; role: string }, 改: 规则改动): Promise<string | null> {
  const 块: [keyof 规则改动, 设置项名, string][] = [["公海", "持有上限", "项目持有上限"], ["超时回收", "节点时限", "各进程时限"], ["节点推进", "必填字段", "进程必填字段"], ["阶段", "阶段规则", "阶段结束状态叫法和往前推权限"],
    // 客户三态接的是超时回收的班，过同一道门：这一项「可选」是空，只有系统管理员能改（M-公海-20）
    ["三态", "节点时限", "客户三态规则"]];
  // 一块都没传就不过任何门，不能当「允许」放过去（10-29 权限枚举表扫出：空改动谁都能存一次规则、留审计）
  if (!块.some(([k]) => 改?.[k] !== undefined)) return "没有要改的规则";
  for (const [k, 项, 叫法] of 块) {
    if (改?.[k] === undefined) continue;
    const 挡 = await 挡改设置(me, 项);
    if (挡) return `${叫法}${挡}`;
  }
  return null;
}

/** 节点时限再按节点拆：销售管理 / 市场管理只能动自己那几个节点，开关只有老板、总管理员（edit-perm-table.ts 时限可改节点）；挡在 算组织规则 里，按合出来的实际改动判 */
async function 算规则参(me: { id: string; role: string }, 改: 规则改动, 看到的?: 看到的规则) {
  const [org, 配置] = await Promise.all([读组织(), 读改权限()]);
  return { 改, 看到的, 范围: 能改时限的节点(org, me, 配置), 选项: { 冷新口径开: 冷项目新口径开着() } };
}

/** 企业版组织规则（持有上限等）：不是企业版改不了；谁能改见 挡组织规则，每条默认关（lib/project-core/org-rules.ts）。
 *  看到的 = 页面打开时的那几张表：交了就按格合进最新的，同一格被别人改过就整笔不存（org-rules-merge.ts）；存成多回合出来的 表 */
export async function 改组织规则(改: 规则改动, 看到的?: 看到的规则) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "组织规则是企业版的功能" };
    const 挡 = await 挡组织规则(me, 改);
    if (挡) return { ok: false as const, error: 挡 };
    const 存了 = await 合着存组织规则(await 算规则参(me, 改, 看到的));
    if ("error" in 存了) return { ok: false as const, error: 存了.error };
    const { 旧, 新 } = 存了;
    // 摘要写「哪项从什么变成什么」（设置开关 N9，11-23）：原来按交了哪一块拼，改阶段开关时写成「往前推权限 X，改了 N 个阶段的结束状态叫法」；
    // 三态照旧用自己那套（每个天数都带改前 → 改后，M-公海-31）。detail 照旧存改后整份，开关总览拿相邻两行比
    const 说 = 改.三态 !== undefined ? 三态改动摘要(旧.三态, 新.三态) : 组织规则改动摘要(旧, 新);
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: "orgRules", summary: 说, detail: 新 });
    // 改了时长当场按新的扫一遍（老板保存前已经看过会回收几个）
    const 收回 = 改.超时回收 !== undefined ? await 公海超时收回(me) : 0;
    revalidatePath("/settings");
    if (收回) revalidatePath("/projects");
    return { ok: true as const, 收回, ...(看到的 && { 表: 规则表of(新) }) };
  } catch (e) { return 不在了(e); }
}

/** 老板保存超时回收设置前先看：按改完的规则，现在会有几个项目回到公海 */
export async function 预览超时回收(改: 规则改动, 看到的?: 看到的规则) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "组织规则是企业版的功能" };
    const 挡 = await 挡组织规则(me, 改);
    if (挡) return { ok: false as const, error: 挡 };
    const 算 = await 试算组织规则(await 算规则参(me, 改, 看到的));
    if ("error" in 算) return { ok: false as const, error: 算.error };
    const { 新 } = 算;
    return { ok: true as const, 个数: 新.超时回收.开 ? await 超时预览(新) : 0, 团队: false };
  } catch (e) { return 不在了(e); }
}

/**
 * 设置 →「客户回收」改天数前先看（PR10a）：按改完的天数，现在约有几位客户的状态会变、其中几位会到期进客户公海。
 * 三态关着 = 预览 null（关着改天数不重算任何人）。谁能看同 改组织规则 的三态那一块
 */
export async function 预览客户回收(改: 规则改动) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "组织规则是企业版的功能" };
    if (改?.三态 === undefined) return { ok: false as const, error: "没有要改的客户回收设置" };
    const 挡 = await 挡组织规则(me, 改);
    if (挡) return { ok: false as const, error: 挡 };
    const 算 = await 试算组织规则(await 算规则参(me, 改));
    if ("error" in 算) return { ok: false as const, error: 算.error };
    const { 新 } = 算;
    return { ok: true as const, 预览: await 三态改天数预览(新.三态) };
  } catch (e) { return 不在了(e); }
}

/**
 * 在项目上记一条沟通（项目详情「记一条」）。下一步做什么必填一句话；开了超时回收的线索 / 商机阶段还要带下一步时间。
 * 10-31 F-跟进-08：可顺带一个卡点（类型「暂无」就不生成；11-19 起选了类型阻碍原因必填，lib/project-core/blocker-rules.ts 沟通卡点）。
 * 卡点先验好再记沟通；沟通记上了、卡点没发成（比如没有发卡点的权限）不回滚沟通，回一句 卡点没发 给界面提示
 */
/**
 * 判无意义之前先看这个项目我能不能记沟通（同 项目沟通须知 / lib/project/db.ts 记项目沟通）：不在、在公海、已结束、记不了的回 false；
 * 交付结清的项目按售后回访那道核（11-25，标了售后回访才算能记）
 */
async function 项目能记沟通(me: Awaited<ReturnType<typeof requireUser>>, projectId: string, 售后回访: boolean): Promise<boolean> {
  if (typeof projectId !== "string" || !projectId) return false;
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, customerId: true, ownerId: true, pooledAt: true, awaitAssignAt: true, result: true } }));
  if (!p || p.pooledAt) return false;
  const 组员 = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } });
  if (是交付(p.result)) return !(await 核售后回访(me, p, 售后回访, 组员?.inviteStatus));
  if (p.result) return false;
  return 能往项目记沟通(me, p, await 权限组织(), 组员?.inviteStatus);
}

/** 附件摘要（E-843）：这条沟通保存后要传的附件按 附件of 折出的类型（录音 / 通话记录 / 聊天记录文件算有效），服务端拦「无意义」时和前端同一个结论 */
export async function 记项目沟通Action(projectId: string, input: 向导跟进 & 没联系上入参, 卡点?: 沟通卡点输入, 附件摘要?: 沟通附件, /** 从哪位客户的页面记的（T-0838） */ 客户页?: string) { const 存 = await 带号记沟通(input, projectId, [卡点, 附件摘要], () => 记项目沟通本体(projectId, input, 卡点, 附件摘要, 客户页)); await 记表单结果(存, input); return 存; } async function 记项目沟通本体(projectId: string, input: 向导跟进 & 没联系上入参, 卡点?: 沟通卡点输入, 附件摘要?: 沟通附件, 客户页?: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "在项目上记沟通是企业版的功能，请去客户页记" };
    const 别家 = await 记到别家挡(projectId, 客户页); if (别家) return { ok: false as const, error: 别家 };
    /*
      无意义沟通不能保存（F-052，开关默认开）：判为无意义整条不存、卡点也不发（lib/enterprise/meaningless-follow.ts）。
      放在项目不在 / 在公海 / 已结束 / 我记不了之后（那几句更准，先让 记项目沟通 / 卡点预检 说）、卡点之前；记项目沟通 里核完权限再挡一次（以它为准，这里只是提前在卡点之前说）
    */
    const 附 = await 并待存录音(规整附件摘要(附件摘要), me, projectId, input?.录音id); if (!附 && 附件摘要?.纪要原文 && !input?.content?.trim?.()) return { ok: false as const, error: 只有原文话 };
    const 顺延 = input && !不算沟通的类型.includes(input.type) ? await 备没联系上({ ...input, userId: me.id, projectId, 附件: 附 }) : null; if (顺延?.ok === false) return 顺延;
    const 无意义 = input && typeof input === "object" && typeof input.content === "string"
      ? await 沟通无意义挡(input.content.trim(), input.type, { 标题: input.额外?.title ?? null, 附件: 附, 没联系上: 顺延?.算 }) : null; if (无意义 && await 项目能记沟通(me, projectId, input.售后回访 === true)) return { ok: false as const, error: 无意义, 无意义: true as const };
    const 要发 = 卡点 == null ? null : 沟通卡点(卡点, await 读卡点默认());
    if (要发 && "error" in 要发) return { ok: false as const, error: `卡点：${要发.error}` };
    // 11-19 先查后写：卡点会被拒（没权限、项目在公海、原因停用了）就整条拦下，沟通也不写，免得「沟通记上了、卡点没发」
    if (要发) {
      const 原因们 = 规整原因们(要发.reasons);
      const 拦 = await 发卡点预检(me, projectId, Array.isArray(原因们) ? 原因们 : []);
      if (拦) return { ok: false as const, error: `卡点：${拦}` };
    }
    const r = await 带沟通录音(me, projectId, input?.录音id, () => 记项目沟通(me, projectId, input, new Date(), { 同事务: 顺延?.落, 要下一步文字: true, 无意义, 带附件: 附 !== undefined && !不算沟通的类型.includes(input?.type) }));
    let 撞上: string | undefined, 新版: string | undefined;
    let 卡点结果: { 卡点?: string; 卡点没发?: string } = {};
    if (r.ok && 要发 && r.followUpId) {
      const b = await 发布卡点(me, r.followUpId, 要发);
      if (b.ok && b.code) {
        卡点结果 = { 卡点: b.code };
        await recordAudit({ user: me, action: "create", entity: "EntBlocker", entityId: projectId, summary: `记沟通时发布卡点 ${b.code}` });
        await 卡点发布通知(me, b.code);
      } else if (!b.ok) 卡点结果 = { 卡点没发: b.error };
    }
    if (r.ok) {
      // 售后回访的客户负责人不一定看得到这个项目（企业版项目不跟客户走）：按 id 取全，三态重算要客户 id
      const 取 = () => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, nextStepText: true, nextStepAt: true } });
      const p = r.售后回访 ? await 看全部(取) : await 取();
      await recordAudit({
        user: me, action: "create", entity: "FollowUp", entityId: r.followUpId,
        summary: r.售后回访 ? `在交付结清的项目「${p?.name ?? ""}」上记了一条售后回访` : `在项目「${p?.name ?? ""}」上记了一条沟通（${input.阶段 ?? ""}阶段）${顺延?.尾 ?? ""}`,
        // 这条写了项目上的下一步：打标记（30 分钟内改这条时下一步才跟着改，follow-edited.ts 写过下一步）
        ...(r.写了下一步 ? { detail: { ...写了下一步标记, ...带出下一步(projectId, r.带出, r.followUpId, 留记of(r.顶下)) } } : {}),
      });
      if (r.顶下?.计划) await recordAudit({ user: me, action: "create", entity: "FollowPlan", entityId: r.顶下.计划.id, summary: `在项目「${p?.name ?? ""}」上记沟通时，原来的下一步另记成跟进计划` });
      撞上 = p ? await 撞上话(me, p.customerId, projectId, r.顶下).catch(() => "项目下一步刚被同事改过，原来那件请到跟进计划里看") : undefined;
      if (p && typeof input.下一步版 === "string") 新版 = 下一步版of(projectId, p); // 页面没刷新就再记一条时用（next-step-ver.ts）
      // 下次回访（E-283）：和回访同一个事务排上的计划，另记一条（同客户页 saveFollowUp 顺手排计划）
      if (r.下次计划id) await recordAudit({ user: me, action: "create", entity: "FollowPlan", entityId: r.下次计划id, summary: `在交付结清的项目「${p?.name ?? ""}」上排了下次回访（${r.下次回访 ?? ""} ${r.下次计划主题 ?? ""}）` });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      // 客户三态：记了一条沟通（可能还推了节点），马上重算这位的钟（关着不查库，出错不影响保存）
      await 存沟通后重算三态(p?.customerId); if (r.写了下一步) await 下一步办结([projectId]);
      刷新项目(projectId, p?.customerId);
    }
    // 这条不算有效沟通，回原因给前端一句轻提示（不拦）：线索正在超时未跟进计时的，不看三态开关、说计时不会停（E-259）；
    // 不然按客户三态（C12，三态关着不查库）。两句只出一句，超时那句为准
    const 超时短沟通 = r.ok ? await 超时短沟通提示(r.followUpId, new Date(), 规整附件摘要(附件摘要)) : null;
    const 短沟通 = r.ok && !超时短沟通 ? await 短沟通提示(r.followUpId, 规整附件摘要(附件摘要)).catch(() => null) : null;
    return r.ok ? { ok: true as const, followUpId: r.followUpId, ...顺延?.回(), ...(r.自动推到 ? { 自动推到: r.自动推到 } : {}), ...(r.推前 ? { 推前: r.推前 } : {}), ...(撞上 ? { 撞上话: 撞上 } : {}), ...(新版 ? { 下一步版: 新版 } : {}), ...卡点结果, ...(超时短沟通 ? { 超时短沟通 } : {}), ...(短沟通 ? { 短沟通 } : {}), ...(r.ok ? await AI复核中带(r.followUpId) : {}),
      ...(r.下次计划id ? { 下次计划id: r.下次计划id, 下次回访: r.下次回访 } : {}), ...(r.下次没排 ? { 下次没排: r.下次没排 } : {}) } : r;
  } catch (e) { return 不在了(e); }
}

export type 项目沟通须知结果 =
  /** 卡点默认：能发卡点才给（F-跟进-08，表单摆卡点那一块）；null = 不摆 */
  | { ok: true; 能记: true; phase: string; 要下一步: boolean; 回收预演: 回收预演底子 | null; contactId: string | null; 卡点默认: 卡点默认 | null; 卡点原因们: string[];
    /** 记的人是组员（不是能改项目的人，11-19 客户答复）：下一步是负责人的格，表单不摆下一步、服务端也不写 */
    组员记: boolean; /** 摆「没联系上」（T-1372），不给 = 不摆 */ 没联系上?: 没联系上须知; /** 项目上现在约的下一步（北京墙钟）；组员记、售后回访不给 */ 原约?: string | null; /** 现在的下一步（T-1472，只有指纹），记的时候原样带回；组员记、售后回访不给 */ 下一步版?: string;
    /**
     * 交付结清的项目（11-25 售后回访）：这条只能记售后回访——表单锁着「售后回访」标、保存带 售后回访: true，
     * 不摆下一步和卡点（要下一步 false、回收预演 null、卡点默认 null），下一步换成「下次回访（选填）」走客户跟进计划
     */
    售后回访?: true }
  | { ok: true; 能记: false }
  | { ok: false; error: string };

/**
 * 客户页记沟通时选了关联项目（10-30 P0-3）：只读，告诉表单这条能不能走「记项目沟通Action」那条路、
 * 要不要填下一步时间、回收日怎么预演。谁能记和 lib/project/db.ts 记项目沟通 同一个判断；
 * 回收预演和项目详情 page.tsx 同一套（配了必填的进程记完可能自动推走，算不准就给 null）
 */
export async function 项目沟通须知(projectId: string): Promise<项目沟通须知结果> {
  try {
    const me = await requireUser();
    if (!(await 开着()) || !有规矩("项目") || typeof projectId !== "string" || !projectId) return { ok: true, 能记: false };
    const 取 = () => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, ownerId: true, pooledAt: true, awaitAssignAt: true, phase: true, node: true, result: true, nextStepAt: true, nextStepText: true, createdAt: true, customerId: true, contactId: true, bizLine: true, source: true } });
    // 客户负责人不一定看得到别人负责的项目（企业版项目不跟客户走）：限定层没给的只认交付结清的（售后回访，下面再核人），同 记项目沟通
    const p = (await 取()) ?? await 看全部(取).then((x) => (x && 是交付(x.result) ? x : null));
    if (!p || p.pooledAt) return { ok: true, 能记: false };
    // 交付结清的项目（11-25 售后回访）：客户不在公海、我是项目负责人 / 组员 / 客户负责人才能记，只能记售后回访
    if (是交付(p.result)) {
      const 组员 = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } });
      if (await 核售后回访(me, p, true, 组员?.inviteStatus)) return { ok: true, 能记: false };
      return { ok: true, 能记: true, phase: p.phase, 要下一步: false, 回收预演: null, contactId: p.contactId ?? null, 卡点默认: null, 卡点原因们: [], 组员记: !能管项目(me, p, await 权限组织()), 售后回访: true };
    }
    // 已结束 / 在公海的不走项目那条（11-17 沟通必须挂在推项目：落到 saveFollowUp 也会拦下、说清楚）
    if (p.result) return { ok: true, 能记: false };
    // 11-17：负责人或已进组的组员能记（和 lib/project/db.ts 记项目沟通 同一个判断）
    const 组员 = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } });
    const org = await 权限组织();
    if (!能往项目记沟通(me, p, org, 组员?.inviteStatus)) return { ok: true, 能记: false };
    const 组员记 = !能管项目(me, p, org);
    const 规则 = await 生效组织规则();
    // 仅记录用的不回收时不强制（X-147 待定 6）
    const 要下一步 = !组员记 && 记沟通要下一步时间(规则, p);
    let 回收预演: 回收预演底子 | null = null;
    // 验证中的线索不参与超时回收（X-78）：不预演回收日
    const 验证中 = !!(await prisma.entLeadVerify.findUnique({ where: { projectId: p.id }, select: { pending: true } }))?.pending;
    if (要下一步 && !项目按必填走(规则, p) && !验证中) {
      const 字典 = 字典of(true, 规则.阶段.出口叫法);
      const c = await 看全部(() => prisma.customer.findUnique({ where: { id: p.customerId }, select: { lastFollowAt: true } }));
      // 最近一条留痕：超时自动转那行不算（客户 11-19 第 14 题 B，同 lib/project/db.ts 项目回收日）
      const [留] = await 补回收起点留痕([p]);
      // 客户最近跟进不算售后回访（E-318，同 lib/project/db.ts 项目回收日）
      const 起点 = 超时起点(p.createdAt, 留.logs[0]?.at, await 回收认的最近跟进(p.customerId, c?.lastFollowAt));
      const 线 = 超时线(p, await 超时成员线(规则));  // 按项目业务线分内外贸天数（C7）
      const 天数 = 超时回收日(规则, p, 起点, 字典, 线) ? 节点超时天数(规则, p.node, 字典, 线) : null;
      if (天数) 回收预演 = { 起点日: 计时起点(规则, 起点).format("YYYY-MM-DD"), 天数 };  // 起算日之前不算（10-31）
    }
    const 能发 = await 能发卡点(me, p.id);
    const 卡点默认 = 能发 ? await 读卡点默认() : null;
    const 卡点原因们 = 能发 ? await 可选原因们() : [];
    return { ok: true, 能记: true, phase: p.phase, 要下一步, 回收预演, contactId: p.contactId ?? null, 卡点默认, 卡点原因们, 组员记, 原约: 组员记 ? null : 下一步墙钟(p.nextStepAt), ...(组员记 ? {} : { 下一步版: 下一步版of(p.id, p) }), 没联系上: (await 读没联系上(me.id, p.id)) ?? undefined };
  } catch (e) { return 不在了(e); }
}

/**
 * 项目详情里一条沟通的「…」菜单（10-29）。改、删都走客户页那一套（saveFollowUp / deleteFollowUp），规矩不另写：
 * 只认挂在这个项目上的沟通；同事的客户 / 虚线下属的客户（只读客户）改不了、删不了，和客户页不摆编辑删除一致。
 * 删 = 企业版软删，进「设置 → 回收站」，30 天内系统管理员、回收站副手能恢复
 */
async function 项目上的沟通(projectId: string, followUpId: string, 本人?: { id: string; role: string }) {
  if (typeof projectId !== "string" || typeof followUpId !== "string" || !projectId || !followUpId) return { ok: false as const, error: "这条沟通的信息不完整，刷新看看" };
  const 挂 = await prisma.followUpProject.findUnique({ where: { followUpId }, select: { projectId: true } });
  if (!挂 || 挂.projectId !== projectId) return { ok: false as const, error: "这条沟通不在这个项目上了，刷新看看" };
  const f = await prisma.followUp.findUnique({ where: { id: followUpId } });
  // 只负责项目、看不到客户的人改自己记的那条（T-0808）：限定层读不到，按「本人记、挂在自己负责的项目上」再认；30 分钟过没过由 saveFollowUp 里 本人限时改挡 核，过了说过了、不说不在了（T-0821）
  if (!f && 本人) {
    const 我的 = await 看全部(() => prisma.followUp.findFirst({ where: { id: followUpId, ownerId: 本人.id, deletedAt: null } }));
    if (我的 && (await 自己负责的项目(本人, 我的.customerId, projectId))) return { ok: true as const, f: 我的 };
  }
  if (!f && 本人 && (await 看不到客户改不了(本人, followUpId))) return { ok: false as const, error: 看不到客户改不了话 };
  if (!f) return { ok: false as const, error: "这条沟通已经不在了（可能在别处删了），刷新看看" };
  const c = await prisma.customer.findUnique({ where: { id: f.customerId }, select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } });
  if (!c) return { ok: false as const, error: "这位客户已经不在了，刷新看看" };
  const 只读档 = await 只读客户(defaultClient, c);
  // 改（给了 本人）：自己 30 分钟内记的这条，客户对我只读（项目组员）也先放过去，saveFollowUp 里 本人限时改挡 再核（11-19）
  const 我记 = 本人 && 有规矩("项目") ? 本人 : null; if (只读档 === "全" && !(我记 && 本人限时可改of(我记, f))) return { ok: false as const, error: 我记 && (await 本人过时了(我记, f)) ? 本人改沟通过时话 : await 只读话(defaultClient) };
  if (只读档 === "加跟进") return { ok: false as const, error: "这是同事的客户：只能新加沟通，改、删已有的请找负责人" };
  return { ok: true as const, f };
}

export type 改沟通输入 = {
  type: string; method?: string | null; /** 发起主体（企业版，11-01）：没带不动 */ initiator?: string | null; content: string; occurredAt: string; 版本?: string;
  /**
   * 下一步做什么 / 下一步时间（11-19 记录人 30 分钟内改）：都没带 = 不动、不校验（人没动下一步前端就不带）。只有 下一步跟着改of 成立
   * （这个项目最近一条、负责人自己记的、记的时候写过下一步、还在 30 分钟内）才认，改了同步回项目上的下一步和这条的下一步时间；
   * 不成立（比如页面开着时组员新记了一条）只丢掉下一步、沟通照存，回一句 提示
   */
  下一步?: string | null; 下一步时间?: string | null;
};

/** 这个项目最近记的一条沟通（按写入时刻；软删的不算）。下一步跟着改of 认它；改项目沟通 在事务里读（db 传 tx） */
async function 项目最近一条沟通(projectId: string, db: Pick<Prisma.TransactionClient, "followUpProject"> = prisma): Promise<string | null> {
  const r = await 看全部(() => db.followUpProject.findFirst({ where: { projectId, followUp: { deletedAt: null } }, orderBy: { followUp: { createdAt: "desc" } }, select: { followUpId: true } }));
  return r?.followUpId ?? null;
}

/** 改项目上的一条沟通：只改沟通方式、发起主体、时间、内容，别的格子（状态、时长、提醒、联系人、与会人）原样带回去 */
export async function 改项目沟通(projectId: string, followUpId: string, input: 改沟通输入) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "在项目上改沟通是企业版的功能，请去客户页改" };
    if (!input || typeof input !== "object") return { ok: false as const, error: "沟通信息格式不正确" };
    await 视图写拦("FollowUp.update"); const 查 = await 项目上的沟通(projectId, followUpId, me); // 切换视图先说只读，不去认这条在不在（T-0821）
    if (!查.ok) return 查;
    const f = 查.f;
    // 下一步跟着改（11-19）：带了才核填得对不对（核不过整次拒，同记的时候）；能不能跟着改放进存沟通的事务里再判（低-6）
    const 带下一步 = input.下一步 !== undefined || input.下一步时间 !== undefined;
    let 新下一步: { 文字: string | null; 时间: Date | null } | null = null;
    let 资格: { 写过: boolean; 能管: boolean } | null = null;
    if (带下一步) {
      const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, ownerId: true, pooledAt: true, result: true, phase: true, node: true, source: true, customerId: true, nextStepText: true } }));
      if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" }; const 换 = typeof input.下一步 === "string" ? await 公海码换回(input.下一步, p.nextStepText, p.customerId) : input.下一步 ?? ""; if (换 === null) return { ok: false as const, error: 打码不能存话 };
      const 规则 = await 生效组织规则();
      // 改沟通时只看阶段（结局不看，照原样）；仅记录用的不回收时不强制（X-147 待定 6）
      const 要下一步 = 记沟通要下一步时间(规则, { ...p, result: null });
      // 和记的时候同一套校验（项目详情「记一条」：下一步做什么必填，线索 / 商机阶段开了超时回收时间也必填）
      const 好 = 规整沟通({ type: input.type, method: input.method, initiator: input.initiator, content: input.content, occurredAt: input.occurredAt, 下一步: 换 || null, 下一步时间: input.下一步时间 ?? null } as 向导跟进, { 要下一步, 要下一步文字: true });
      if ("error" in 好) return { ok: false as const, error: 好.error };
      新下一步 = { 文字: 好.nextStepText, 时间: 好.nextStepAt };
      // 组织表、操作日志在事务外读好（事务里用全局连接读，单连接时会等到事务超时）
      资格 = { 写过: await 写过下一步(f.id), 能管: 能管项目(me, p, await 权限组织()) };
    }
    /** 事务里判下来：下一步没跟着改（资格丢了）就回一句提示；改了就记下留痕的料，存上后再写日志 */
    const 下一步结果: { 丢了: boolean; 痕: 下一步痕 | null; 顶下?: 被顶的下一步 | null } = { 丢了: false, 痕: null };
    const 顺带 = async (tx: Prisma.TransactionClient) => {
      if (!新下一步 || !资格) return;
      const p = await 看全部(() => tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true, pooledAt: true, result: true } }));
      const 成 = !!p && 下一步跟着改of(me, f, { ownerId: p.ownerId, 最近一条id: await 项目最近一条沟通(projectId, tx), 能管: 资格.能管 && !p.pooledAt && !p.result, 写过下一步: 资格.写过 });
      if (!成) { 下一步结果.丢了 = true; return; }
      下一步结果.顶下 = await 改前留下同事的(tx, me, projectId, f.id, 新下一步, new Date());
      下一步结果.痕 = await 改沟通的下一步(tx, projectId, f.id, 新下一步);
    };
    const r = await 改沟通时顺带(f.id, 顺带, () => saveFollowUp({
      id: f.id, customerId: f.customerId, type: input.type, method: input.method, initiator: input.initiator, content: input.content, occurredAt: input.occurredAt,
      title: f.title, status: f.status, durationMinutes: f.duration != null ? f.duration / 60 : null,
      dueAt: scheduleValue(f.dueAt, f.dueOn), dueHasTime: f.dueHasTime ?? undefined,
      contactId: f.contactId, opportunityId: f.opportunityId, participants: f.participants,
      版本: input.版本 ?? f.updatedAt.toISOString(),
    }));
    if (!r.ok) return r;
    const 痕 = 下一步结果.痕; if (痕) await 下一步办结([projectId]);
    if (痕) await recordAudit({
      user: me, action: "update", entity: "FollowUp", entityId: f.id,
      summary: `改了沟通：项目「${痕.项目}」上的一条沟通，改了${痕.改了.join("、")}（记录人本人提交后 30 分钟内修改，项目上的下一步跟着改）`,
      detail: { 项目: 痕.项目, 改了: 痕.改了, 本人限时改: true, 原下一步: 痕.原下一步, 原下一步时间: 痕.原下一步时间, ...带出下一步(projectId, 新下一步 && { nextStepText: 新下一步.文字, nextStepAt: 新下一步.时间 }, f.id, 留记of(下一步结果.顶下)) },
    });
    const 另记 = 下一步结果.顶下?.计划; if (另记) await recordAudit({ user: me, action: "create", entity: "FollowPlan", entityId: 另记.id, summary: `改项目「${痕?.项目 ?? ""}」上的沟通时，同事写的下一步另记成跟进计划` });
    刷新项目(projectId, f.customerId);
    return { ok: true as const, ...(下一步结果.丢了 ? { 提示: 下一步没同步话 } : 另记 ? { 提示: "同事写的那件下一步已另记成跟进计划" } : {}) };
  } catch (e) { return 不在了(e); }
}

/** 改项目下一步时间 的返回。新墙钟是北京墙钟「YYYY-MM-DD HH:mm」（中间也认 T），不是带时区的时刻串 */
export type 改项目下一步时间结果 = { ok: true } | { ok: false; error: string };

type 下一步时间写出 =
  | { ok: false; error: string }
  | { ok: true; 变了: false }
  | { ok: true; 变了: true; name: string; customerId: string; 原: Date | null; 沟通: string | null };

/**
 * 待办上的时间直接改（F-062 s3a）：写项目 nextStepAt，并同步「设出这条下一步的那条沟通」的 EntFollowUpMeta.nextAt。
 * 新墙钟按北京墙钟解析（time-fields.ts 北京墙钟转时刻），不看宿主时区。没变不写、不留痕。下一步文字不动，回收日不动。
 */
export async function 改项目下一步时间(projectId: string, 新墙钟: string): Promise<改项目下一步时间结果> {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false, error: "改项目下一步时间是企业版的功能" };
    if (typeof projectId !== "string" || !projectId) return { ok: false, error: "这个项目已经不在了，刷新看看" };
    const 新 = 北京墙钟转时刻(新墙钟);
    if (!新) return { ok: false, error: "下一步时间格式不对，请选日期和时刻" };
    // 组织表在事务外读（事务里再用全局连接读，单连接会等到事务超时），同 改项目沟通
    const org = await 权限组织();
    const 写出: 下一步时间写出 = await 查完再写(async (tx) => {
      const p = await 看全部(() => tx.project.findUnique({
        where: { id: projectId },
        select: { id: true, name: true, ownerId: true, pooledAt: true, result: true, nextStepAt: true, customerId: true },
      }));
      if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
      if (p.pooledAt) return { ok: false, error: "这个项目在公海里，先领取再改" };
      if (p.result) return { ok: false, error: `这个项目已经结束（${p.result}），不能改下一步时间` };
      if (!能改项目下一步时间(me, p, org)) return { ok: false, error: 只看换话(org, me.id, "只有项目负责人能改") };
      // 没变不写。早于今天的拦截放在这之后：待办原样存回去（逾期的点开没改钟点）不算改
      if ((p.nextStepAt?.getTime() ?? null) === 新.getTime()) return { ok: true, 变了: false };
      const 新日 = 时刻转北京墙钟(新)?.slice(0, 10);
      const 今日 = beijingDay(new Date());
      if (!新日 || 新日 < 今日) return { ok: false, error: 下一步不能早于今天 };
      const 沟通 = await 设出下一步的沟通(tx, projectId, p.nextStepAt);
      if (沟通) await tx.entFollowUpMeta.update({ where: { followUpId: 沟通 }, data: { nextAt: 新 } });
      await tx.project.update({ where: { id: projectId }, data: { nextStepAt: 新 } });
      return { ok: true, 变了: true, name: p.name, customerId: p.customerId, 原: p.nextStepAt, 沟通 };
    });
    if (!写出.ok || !写出.变了) return 写出.ok ? { ok: true } : 写出;
    const 原字 = 写出.原 ? (时刻转北京墙钟(写出.原) ?? 写出.原.toISOString()) : 空值符;
    const 新字 = 时刻转北京墙钟(新) ?? 新.toISOString();
    await recordAudit({
      user: me, action: "update", entity: "Project", entityId: projectId,
      summary: `编辑项目「${写出.name}」：下一步时间 ${原字} → ${新字}`,
      detail: { 下一步时间: { 原: 写出.原?.toISOString() ?? null, 新: 新.toISOString() }, 沟通: 写出.沟通 },
    });
    await 下一步办结([projectId]);
    刷新项目(projectId, 写出.customerId);
    return { ok: true };
  } catch (e) { return 不在了(e); }
}

/** 删项目上的一条沟通：企业版软删进回收站（11-09 起不给本人撤回，找回走回收站） */
export async function 删项目沟通(projectId: string, followUpId: string) {
  try {
    await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "在项目上删沟通是企业版的功能，请去客户页删" };
    await 视图写拦("FollowUp.update"); const 查 = await 项目上的沟通(projectId, followUpId);
    if (!查.ok) return 查;
    const r = await deleteFollowUp(followUpId, 查.f.customerId);
    if (!r.ok) return r;
    刷新项目(projectId, 查.f.customerId);
    return { ok: true as const };
  } catch (e) { return 不在了(e); }
}

/**
 * 首页待办回收预警 / AI 项目沟通卡只有项目 id（E-843 状态条说「复制」）：项目我看得到才给（查项目走限定层，看不到 = 说不在了），
 * 再按项目的客户走同一份读法（读客户复制上一条），口径和 读客户上一条 / 保存时 记重复标记 完全一致
 */
export async function 读项目客户上一条(projectId: string, 内容: string): Promise<{ ok: true; 复制: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (typeof projectId !== "string" || !projectId) return { ok: false, error: "要记哪个项目？" };
    const 取 = () => prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true, result: true } });
    // 客户负责人看不到自己客户名下别人负责的交付结清项目（限定层）：没给的再按 id 取全、只认交付结清的，同 记项目沟通（售后回访）
    const p = (await 取()) ?? (有规矩("项目") ? await 看全部(取).then((x) => (x && 是交付(x.result) ? x : null)) : null);
    if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
    return await 读客户复制上一条(me, p.customerId, 内容, projectId);
  } catch (e) { return 不在了(e); }
}

/** 项目页记沟通框问一次同客户上一条（E-843 状态条说「复制」，和客户页 读同客户上一条 同一份读法，见 lib/enterprise/copy-hint.ts） */
export async function 读客户上一条(customerId: string, 内容: string): Promise<{ ok: true; 复制: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (await 别线公海只读(me, customerId)) return { ok: false, error: "这位客户不存在或当前账号无权查看，请刷新确认" };
    return await 读客户复制上一条(me, customerId, 内容);
  } catch (e) { return 不在了(e); }
}

/*
 * 结算的页面入口（金额第一刀·界面，1212A-67D）：只管登录、刷新；身份、开关、订单阶段、校验、留痕、提成固定 / 退回都在 packs/finance/lib/settle-write.ts（C 单）。
 * 财务是只读管理员，写库的拦已在 settle-write 里包好，这里不用再包。出错回服务端的原句（settle-words.ts），界面原样显示。
 * 放在这个文件里（不另开文件）：项目详情的 UI 用例都已经按这个文件自动补桩，不用逐个改。
 */
/** 填结算（存待确认）：返回 变了 = false 时界面不弹成功 */
export async function 填项目结算(projectId: string, 填: 结算填入) {
  try {
    const me = await requireUser();
    // 页面必须带「打开时看到的」：没带 = 当对不上（防旧页面、脚本绕过去盖掉别人刚改的），由 填结算 回「填数对不上话」
    const r = await 项目动作口.填结算({ ...me, name: me.name }, String(projectId ?? ""), { ...填, 看到的: 填?.看到的 ?? ({ 结算金额: Number.NaN } as never) });
    if (r.ok && r.变了) { 刷新项目(projectId, r.customerId); revalidatePath("/invoicing"); }
    return r.ok ? { ok: true as const, 变了: r.变了, 状态: r.状态, ...(r.汇率话 ? { 汇率话: r.汇率话 } : {}) } : r;
  } catch (e) { return 不在了(e); }
}

/** 确认之后改已开票金额（含清空；原因必填，进留痕；只动这一格，不动确认状态和提成）：看到的 = 页面此刻显示的已开票金额、结算金额，对不上就拒 */
export async function 改项目已开票金额(projectId: string, 新值: number | null, 看到的: { 已开票金额: number | null; 结算金额: number | null }, 原因: string) {
  try {
    const me = await requireUser();
    const r = await 项目动作口.改已开票金额({ ...me, name: me.name }, String(projectId ?? ""), typeof 新值 === "number" ? 新值 : 新值 === null ? null : Number.NaN, 看到的 ?? ({ 已开票金额: Number.NaN } as never), typeof 原因 === "string" ? 原因 : "");
    if (r.ok && r.变了) { 刷新项目(projectId, r.customerId); revalidatePath("/invoicing"); }
    return r.ok ? { ok: true as const, 变了: r.变了, 状态: r.状态 } : r;
  } catch (e) { return 不在了(e); }
}

/** 确认结算：并发第二次点回 变了 = false（不是错误），界面不弹成功。核对码 = 页面数据里 确认后提成.核对码 原样带回；没带（旧页面）按空串交，由 确认结算 判要不要拒 */
export async function 确认项目结算(projectId: string, 看到的: { 结算金额: number; 币种: string; 底价: number | null; 底价币种?: string | null; 核对码?: string }) {
  try {
    const me = await requireUser();
    // 页面上看到的结算金额和币种：入参来自客户端，服务端先校验类型和有限数；不合格按没传，由 确认结算 回「数对不上」
    const 看 = 项目动作口.清看到的(看到的);
    const r = await 项目动作口.确认结算({ ...me, name: me.name }, String(projectId ?? ""), 看 ?? ({} as { 结算金额: number; 币种: string; 底价: number | null }), undefined, { 核对码: typeof 看到的?.核对码 === "string" ? 看到的.核对码 : "" });
    if (r.ok && r.变了) { 刷新项目(projectId, r.customerId); revalidatePath("/invoicing"); }
    return r.ok ? { ok: true as const, 变了: r.变了, 状态: r.状态, 固定了提成: r.固定了提成, 没固定原因: r.没固定原因 } : r;
  } catch (e) { return 不在了(e); }
}

/** 撤销确认（只有系统管理员，原因必填）：因这次确认固定的提成一起退回。看到的确认时刻 = 页面上显示的确认时刻（毫秒），和库里不是同一次确认就拒（C 单 撤销确认结算 第四个参数） */
export async function 撤销项目结算确认(projectId: string, 原因: string, 看到的确认时刻: number) {
  try {
    const me = await requireUser();
    const r = await 项目动作口.撤销确认结算({ ...me, name: me.name }, String(projectId ?? ""), 原因, typeof 看到的确认时刻 === "number" ? 看到的确认时刻 : Number.NaN);
    if (r.ok && r.变了) { 刷新项目(projectId, r.customerId); revalidatePath("/invoicing"); }
    return r.ok ? { ok: true as const, 变了: r.变了, 状态: r.状态, 退回提成: r.退回提成, 付款阶段说明: r.付款阶段说明 } : r;
  } catch (e) { return 不在了(e); }
}
