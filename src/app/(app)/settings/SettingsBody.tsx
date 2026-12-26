import { 名字打码器, 名字打码页, 认不出也打 } from "@/lib/enterprise/name-mask";
import { 设置页两道拦 } from "@/lib/project/finance-board/settings";
import { 到期提前天数键, 催验收天数键 } from "@/lib/project/finance-board/due-remind";
import { 发票识别开着 } from "@/lib/project/invoice-ocr-switch";
import { prisma } from "@/lib/prisma";
import { 无负责人占位邮箱, 非历史创建人账号 } from "@/lib/pool";
import { requireUser } from "@/lib/auth";
import SettingsView from "./SettingsView";
import { 系统管理员提供 } from "./ProfileTab";
import { 我的机器 } from "./actions";
import { describeLlmConfig } from "@/lib/llm";
import { getBusiness } from "@/lib/business";
import { 角色字典, 异常类别字典, 算持有 } from "@/lib/project/db";
import { 各人待认领数 } from "@/lib/project/pending-claim-db";
import { 成员表项目数条件 } from "@/lib/project/pending-claim";
import { 读组织规则 } from "@/lib/project/org-rules-store";
import { 读卡点默认, 读卡点角色开关, 原因字典, 卡点权限 } from "@/lib/project/blocker";
import { 企业版 } from "@/lib/enterprise/switch";
import { 冷项目新口径开着, 冷项目新口径说明 } from "@/lib/enterprise/cold-days";
import { 读本人接收 } from "@/lib/enterprise/receive-self";
import { 停表开着 } from "@/lib/enterprise/stop-clock-settings";
import { 接收日历开着 } from "@/lib/enterprise/receive-tier";
import { 不渲染设置项 } from "@/lib/enterprise/settings-not-rendered";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 免打扰key, 规整免打扰 } from "@/lib/enterprise/quiet-hours";
import { 我的回收暂停 } from "@/lib/enterprise/recycle-cap";
import { 不能当负责人 } from "@/lib/owners";
import { 市场判定开着 } from "@/lib/enterprise/market-judge";
import { 扫库检测开着 } from "@/lib/enterprise/scan-query";
import { 重复咨询沉睡开着 } from "@/lib/enterprise/repeat-sleep-switch";
import { 公海按线开着 } from "@/lib/enterprise/pool-by-line-switch";
import { 公海评级开着 } from "@/lib/enterprise/pool-rating-db";
import { 新建限角色开着 } from "@/lib/enterprise/create-roles-switch";
import { 教练范围开关key, 教练范围名单key, 解教练范围名单 } from "@/lib/enterprise/coach-scope";
import { 待认领提醒开着 } from "@/lib/enterprise/pending-claim-remind";
import { 新功能开着, 能力, 能力表, 授权允许 } from "@/lib/capability";
import { 认豁免次数, 豁免次数key } from "@/lib/enterprise/lead-giveup-core";
import { 生效能力of } from "@/lib/enterprise/settings-effective-caps";
import { 飞书登录凭据 } from "@/lib/enterprise/feishu-login";
import { 能管回收站 } from "@/lib/enterprise/soft-delete";
import { 能导入导出 } from "@/lib/enterprise/import-perm";
import { 读上一版 } from "@/lib/project/org-rules-revert";
import { 试算必填Action, 预览回退Action, 回退上一版Action } from "./revert-trial-actions";
import { 导出必填拦截Action } from "./required-block-actions";
import { 日志范围of } from "@/lib/enterprise/log-scope";
import { 读操作日志页, 读必填拦截记录 } from "@/lib/enterprise/log-read";
import { 查合并台账, 导出合并台账Action } from "./merge-ledger-actions";
import type { 粘贴开关键 } from "@/lib/enterprise/paste-switches";
import { 读库能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 直写功能键 } from "@/lib/agent/direct-write";
import { 粘贴开关们, 粘贴开关值of } from "@/lib/enterprise/paste-switches";
import { 查附件占比 } from "./attach-usage-actions";
import { 能看附件占比 } from "@/lib/enterprise/attach-usage";
import { 查功能使用 } from "./feature-usage-actions";
import { 能看功能使用 } from "@/lib/enterprise/use-count-report";
import { 全部企业字典, 读分配谁能用 } from "@/lib/enterprise/dict";
import { 是状态类, 系统用项, 项值 } from "@/lib/enterprise/status-dict";
import { aiUsageThisMonth } from "@/lib/ai-usage";
import { multiTenant } from "@/lib/tenant/context";
import { 规则开着, 规则名们 } from "@/lib/enterprise/rules";
import { 每人限额能用 } from "@/lib/enterprise/paid-assign";
import { 同名带邮箱 } from "@/lib/utils";
import { 结算开着 } from "@/lib/project/settle-switch";
import { 读费用设置 } from "@/lib/project/fee-settings";
import { 读组织, 直属上级of, 虚线上级of, 权限组织, 名单原文ids, 可标已开票键 } from "@/lib/enterprise/org";
import { 拆角色, 是系统管理员of } from "@/lib/enterprise/org-core";
import { 能进设置, 是总管理, 能进开票名单, 打开后不能新建的人们, 是系统管理员, 是教练, 只看的人, 财务的, 开票列表财务, 没设业务角色 } from "@/lib/enterprise/permissions";
import { 读指定人原文 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 设置范围of } from "@/lib/enterprise/settings-scope";
import { 规整字段配置, 字段权限key } from "@/lib/enterprise/field-perm";
import { 市场部门key, 市场成员key, 规整市场部门 } from "@/lib/enterprise/market";
import { getSetting } from "@/lib/settings";
import { 读列表默认列配置 } from "@/lib/enterprise/list-cols";
import { 读改权限, 能改设置, 谁能改的话, 能改时限的节点, type 设置项名 } from "@/lib/enterprise/edit-perm";
import type { 组织架构 } from "./OrgTab";
import { 计量开着 } from "@/lib/enterprise/credit-meter";
import { 读月上限们 } from "@/lib/enterprise/credit-cap";
import { 我的AI用量 } from "@/lib/enterprise/my-ai-usage";
import { 用量报表 } from "@/lib/enterprise/credit-usage-report";
import { 读起算时刻 } from "@/lib/enterprise/since-readonly";
import { 本月分配情况, 读不设配额, 读回收暂停区 } from "../leads/assign-actions";
import { 读提成比例, 读按人提成比例, 能改提成比例, 能配每人提成比例 } from "@/lib/project/commission-db";
import { 提成项目数 } from "@/lib/project/commission-tiers-db";
import { 结算口径开关 } from "@/lib/project/settle-pick-switch";
import { 遮日志底价 } from "@/lib/project/base-price-log-mask";
import { 提成范围of } from "@/lib/project/commission";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 读占位词 } from "@/lib/enterprise/tri-state-db";
import { 成员表有效沟通, 只算无效, 沟通没删 } from "@/lib/enterprise/meaningless-dup";
import { 读驻场暂缓, 暂缓概览 } from "@/lib/enterprise/tri-state-onsite";
import { beijingDay } from "@/lib/business-clock";
import type { 客户回收设置 } from "./RecycleTab";
import { 操作日志显示 } from "@/lib/project/lead-verify-words";
import { 读历史起算显示 } from "@/lib/enterprise/reply-overdue";
import { 读统计起算日 } from "@/lib/enterprise/stats-start";
import { 带缓存读授权 } from "@/lib/capability-license";
import { 整理授权信息 } from "@/lib/license-view";
import { 自动分配能用 } from "@/lib/enterprise/auto-assign-on";
import { 授权未含的 } from "@/lib/enterprise/switch-license";

/**
 * 设置的正文（服务端组件，负责取数）。/settings 整页用它（12-07 起设置不再有浮层）。
 */
/**
 * 首页粘贴聊天 4 项 + 飞书入站总入口现在开着没：读库，读法按各自默认（paste-switches.ts）。
 * 直写要过授权层才算真生效（同 main 原开关总览：新功能开着(直写功能键)）；库里开了、授权没含 → 显示关并标「授权未含」。
 */
async function 粘贴开关现值() {
  const 库 = await 读库能力开关();
  await 载入能力开关().catch(() => {}); // 进程缓存刷到最新，「直写实际生效」才和业务读法同一份
  const 值 = Object.fromEntries(粘贴开关们.map((x) => [x.k, 粘贴开关值of(x.k, 库)])) as Record<粘贴开关键, boolean>;
  const 授权未含们 = 授权未含的(值); // 其余登记过的（结算口径、隐藏底价……，T-0810）：同下面三项，显示关并标「授权未含」
  const 直写授权未含 = 值.paste_direct_write && !新功能开着(直写功能键);
  值.paste_direct_write = 新功能开着(直写功能键);
  // 接收日历（付费）同直写：按授权实际生效显示，库里开了授权没含 → 显示关并标「授权未含」
  const 接收日历授权未含 = 值.receive_calendar && !接收日历开着();
  值.receive_calendar = 接收日历开着();
  // 自动分配（付费，T-0577）同上
  const 自动分配授权未含 = 值.auto_assign && !自动分配能用();
  值.auto_assign = 自动分配能用();
  for (const k of 授权未含们) 值[k] = false;
  return { 值, 直写授权未含, 接收日历授权未含, 自动分配授权未含, 授权未含们 };
}

/** 财务板块那几行要的数：两道拦之外带上两个提醒天数（默认同 due-remind）和发票识别开没开 */
async function 设置页财务板块() {
  const 两 = await 设置页两道拦();
  if (!两.财务两道拦) return 两;
  const 天 = async (键: string, 默认: number) => { const v = await getSetting<unknown>(键); return typeof v === "number" ? v : 默认; };
  return { 财务两道拦: { ...两.财务两道拦, 天数: { 到期: await 天(到期提前天数键, 7), 验收: await 天(催验收天数键, 15) }, 识别开: 发票识别开着() } };
}

async function SettingsBody() {
  const me = await requireUser();

  /**
   * 机器那一栏：托管版里用这个账号登录过桌面端的机器。
   * 自部署版拿到的是 null，界面上那一栏整个不出现（见 actions.ts 的 我的控制面账号）。
   */
  /*
    1214A-03：下面这些取数互不依赖、也不依赖「谁能看什么」的判断（组织块、成员行等原来就是人人都取），一起发出去，不再一句等一句。
    凡要先过权限判断才取的（操作日志、导出记录、项目设置、企业选项、必填拦截记录），仍排在 范围 / 可进 / 日志范围 算出来之后（见下面第二批）。
  */
  const [[llm, business, aiUsage, 机器], users, 无效数们, [项目数, 待认领们], 成员行, 权限org, org结果] = await Promise.all([
    Promise.all([describeLlmConfig(), getBusiness(), aiUsageThisMonth(), 我的机器()]),
    prisma.user.findMany({
      // 占位账号（lib/pool.ts）不是成员：不进团队成员表，也就不会被人点「启用」
      where: { email: { not: 无负责人占位邮箱 }, ...非历史创建人账号 },
      orderBy: { createdAt: "asc" },
      include: {
        // 客户数不算公海里的、回收站里的（11-04：公海里的负责人是原负责人，不是他手上的）
        _count: { select: { salesCustomers: { where: { pool: { is: null }, deletedAt: null } }, followUps: { where: 成员表有效沟通 } } },
      },
    }),
    // 成员列表「跟进数」分列（P-沟通-16）：上面数的是有效沟通，无效的（不算有效沟通的标记）按人另数
    企业版()
      ? prisma.followUp.groupBy({ by: ["ownerId"], where: { ...沟通没删, ...只算无效 }, _count: { _all: true } })
          .then((rows) => new Map(rows.map((g) => [g.ownerId, g._count._all])))
      : null,
    // 企业版只用项目（10-27 用户「改成项目数」）：「商机数」换成在跟的项目数（没结局、不在公海——公海里的 ownerId 是放回的人），
    // 按三阶段分开数；别的版本照旧数老商机（lib/project/member-count.ts）
    (async () => {
      const 项目数 = (await 企业版只用项目())
        // 11-30（E-564）：照原口径（没结局、不在公海，三阶段含订单，弹层按阶段分）减掉仅记录用的和待认领，待认领单列一格（各人待认领数）。
        // 不用 算持有：它把订单阶段、待分配排掉了，弹层订单永远 0，和数据页按人对不上
        ? await prisma.project.groupBy({ by: ["ownerId", "phase"], where: 成员表项目数条件(), _count: { _all: true } })
        : null;
      return [项目数, 项目数 ? await 各人待认领数() : null] as const;
    })(),
    // 企业版「团队成员」的角色列摆业务角色（10-28 用户：「看所有人的角色都是销售？这个不应该吧」）。
    // 停用的人也要有，所以直接读 EntMember，不走只含在职的 读组织()。没设过的就是空——不按账号角色推（11-01：没设业务角色 = 没权限，界面上也别装作有）
    企业版() ? prisma.entMember.findMany({ select: { userId: true, bizRole: true, noSettings: true, line: true } }) : null,
    // 进设置页 / 改后台设置（11-01 #9）：企业版只认业务角色——系统管理员，勾了「不管设置」的不行；
    // 别的版本照旧账号 ADMIN。和服务端 settings/actions.ts 能改设置、org-actions.ts 能改的人 同一套
    企业版() ? 权限组织() : null,
    // 组织架构那一栏的底数据（原来就不看身份、人人都取）
    企业版()
      ? Promise.all([
          读组织(),
          Promise.all(规则名们.map(async (n) => [n, await 规则开着(n)] as const)).then((xs) => Object.fromEntries(xs) as Record<(typeof 规则名们)[number], boolean>),
          getSetting<unknown>(字段权限key).then(规整字段配置),
          // 「线索分配」规则关着时是 null，那一块不出现
          本月分配情况(),
          读改权限(),
          // 规则里的「不设配额」选项：规则关着是 null
          读不设配额(),
          // 市场部门（10-31）：null = 没设，按名字带「市场」的部门认
          getSetting<unknown>(市场部门key).then(规整市场部门),
          // 逐人设的市场成员（11-01）
          getSetting<unknown>(市场成员key).then(规整市场部门),
          // 回收次数上限设置块（E-926）：系统管理员可改、市场管理只读
          // 不依赖规则「线索分配和配额」：规则关着暂停照样生效
          读回收暂停区(),
          // 我的 AI 用量（T-0765，个人资料页）：人人都有，只取真实登录人自己的
          // 读失败只坏这一块，不拖垮设置页
          我的AI用量(me, new Date()).catch(() => "读不出" as const),
        ])
      : null,
  ]);
  const [org, 开关, 字段权限, 线索分配, 改权限, 不设配额, 市场部门, 市场单设, 回收区, 我的用量] = org结果 ?? [null, null, null, null, null, null, null, null, null, null];

  const 业务角色of = 成员行
    ? ((存) => (u: { id: string }) => 存.get(u.id) ?? [])(new Map(成员行.map((m) => [m.userId, 拆角色(m.bizRole)])))
    : null;
  const 不管设置们 = new Set((成员行 ?? []).filter((m) => m.noSettings).map((m) => m.userId));
  const 有线们 = new Set((成员行 ?? []).filter((m) => m.line === "内贸" || m.line === "外贸").map((m) => m.userId));
  const 阶段数of = (id: string) => Object.fromEntries((项目数 ?? []).filter((g) => g.ownerId === id).map((g) => [g.phase, g._count._all]));

  /*
    按登录身份（P-界面-46，lib/enterprise/settings-scope.ts）：系统管理员全看全改；别人（含只读管理员、条线总管理）只个人几项
    （加自己能改的，比如给下属设线索配额），P-全局-02 不放宽。原来「只读 = 可进 && !可改」而 可进 和 可改 是同一个判断，只读恒为 false（PR10b ④）：
    现在按真实权限算（只读管理员 = true），只在他能进的页签里起作用，不扩大可见范围。成员、组织架构、项目模式、操作日志在 只个人 时都不出、数据也不取
  */
  const 范围 = 设置范围of(me, 权限org, 企业版());
  const { 可看, 可改, 只读, 只个人 } = 范围;
  // 导入导出、导出记录、回收站这些栏的老判断（同 可看）
  const 可进 = 企业版() ? 能进设置(me, 权限org) : me.role === "ADMIN";
  /*
    操作日志、必填拦截记录（E-490 第 3 条、E-497 第 2 条）：系统管理员全部；企业版销售管理只看自己 + 下属，只看不导出（log-scope.ts）。
    操作日志只增不删，长期会很大，这里只取最近 200 条给人翻；范围外的人不取数
  */
  const 日志范围 = 企业版() ? 日志范围of(me, 权限org, 可进) : { 全部: true as const };
  const 销管看日志 = 企业版() && 只个人 && !!日志范围;
  const logs读 = 读操作日志页(日志范围, me);
  const 拦截记录读 = 销管看日志 ? 读必填拦截记录(日志范围) : null;

  // 项目模式（团队版 1a）开着才多一栏：组员角色字典、异常类别字典
  const 企业 = 企业版();
  const 项目设置底读 = business.projectMode && !只个人
    ? Promise.all([
        角色字典(),
        prisma.projectMember.groupBy({ by: ["roleId"], _count: { _all: true } }),
        异常类别字典(),
        prisma.project.groupBy({ by: ["exceptionCategoryId"], where: { exceptionCategoryId: { not: null } }, _count: { _all: true } }),
        // 组织规则只企业版有：别的版本不读、卡片不出
        企业 ? 读组织规则() : null,
        企业 ? 读卡点默认() : null,
        // 卡点（11-01 B6–B9）：阻碍原因字典、按业务角色的两个开关；只有总管理员（业务角色）能改
        企业 ? 原因字典() : null,
        企业 ? 读卡点角色开关() : null,
        企业 ? 卡点权限(me).then((x) => x.能管) : false,
        // 每人手上的线索 / 商机项目数，直接用 lib/project/db.ts 持有数 那份条件（算持有：排待分配、仅记录用的）
        !企业 ? [] : prisma.project.groupBy({ by: ["ownerId"], where: 算持有(), _count: { _all: true } }),
        // 提成比例 A / B 只企业版有：别的版本不读、卡片不出
        企业 ? 读提成比例() : null,
      ]).then(([角色, 用量, 类别, 类别用量, 组织规则, 卡点默认, 卡点原因, 卡点开关, 能改卡点, 持有, 提成比例]) => {
        const 用 = new Map(用量.map((x) => [x.roleId, x._count._all]));
        const 类别用 = new Map(类别用量.map((x) => [x.exceptionCategoryId, x._count._all]));
        return {
          角色们: 角色.map((r) => ({ id: r.id, name: r.name, active: r.active, 用的人: 用.get(r.id) ?? 0 })),
          类别们: 类别.map((c) => ({ id: c.id, name: c.name, active: c.active, 用的人: 类别用.get(c.id) ?? 0 })),
          组织规则,
          卡点默认,
          卡点原因,
          卡点开关,
          能改卡点,
          持有: Object.fromEntries(持有.map((x) => [x.ownerId, x._count._all])),
          提成比例,
          财务管理开: 结算开着(),
          能改提成比例: false,
        };
      })
    : null;

  // 导出记录（11-03）：只给系统管理员；单独取，不让「最近 200 条」操作日志把导出挤没了
  const 导出日志读 = 可进 ? prisma.auditLog.findMany({ where: { action: "export" }, orderBy: { at: "desc" }, take: 200 }).then((行) => 遮日志底价(me, 权限org, 行)) : null;
  // 企业版才多一栏「组织架构」：部门树、每个人的部门 / 角色 / 业务线 / 上级。老板和总管理员能改（字段权限、谁能改按「后台设置谁能改」）
  // E-1026：企业选项卡归「业务配置」栏，不再依赖项目模式开关，单独读（能进设置的人；不是企业版 全部企业字典 返回 null）
  const 企业选项读 = !只个人 ? 全部企业字典() : null;
  // 第二批（1214A-03）：上面几样都是过了权限判断才发的，互相不依赖，一起等；飞书登录凭据只在企业版读
  const [{ 行们: logs, 更早: 日志更早 }, 拦截记录, 项目设置底, 导出日志, 企业选项, 飞书开着] = await Promise.all([
    logs读, 拦截记录读, 项目设置底读, 导出日志读, 企业选项读,
    企业版() ? 飞书登录凭据().then((c) => c !== null || users.some((u) => !!u.feishuOpenId)) : false,
  ]);
  const 回收上限 = 回收区?.设置 ?? null;
  // 规则关着（线索分配 = null）时没有成员表，被暂停的人单独给
  const 规则关着的暂停们 = 线索分配 === null && 回收区 ? 回收区.暂停们 : null;
  // 规则开着：成员表只列能接线索的销售，别的角色被暂停了另列，不然没有地方确认恢复（T-0880）
  const 表外暂停们 = 线索分配 && 回收区 ? 回收区.暂停们.filter((m) => !线索分配.some((r) => r.userId === m.userId)) : [];
  /**
   * 每样后台设置这个人能不能改：null = 能改，否则是挡住的那句（卡片右上角显示，控件灰掉）。
   * 企业版按「后台设置谁能改」表（B2 第 6 条），别的版本照旧只有老板。和服务端 挡改设置 同一套。
   */
  const 挡 = (项: 设置项名): string | null =>
    org && 改权限 ? (能改设置(org, me, 项, 改权限) ? null : 谁能改的话(改权限, 项))
    : me.role === "ADMIN" ? null : "只有老板能改";
  /**
   * 按人单设提成比例（10-28）：列组织里（在职）的销售管理、销售，再加上已经单设过但现在不是销售的人（不列出来就改不掉了）；
   * 名字同名带邮箱，业务线给界面显示「留空跟哪一套」
   */
  const 按人提成数据 = async (o: NonNullable<typeof org>) => {
    const [比例, 项目数] = await Promise.all([读按人提成比例(o), 提成项目数()]);
    const 在内 = users.filter((u) => o.成员.has(u.id));
    const 名 = 同名带邮箱(在内);
    return {
      比例,
      开关: 结算口径开关(),
      项目数,
      人们: 在内
        .filter((u) => Object.hasOwn(比例, u.id) || o.成员.get(u.id)!.角色们.some((r) => r === "sales_mgr" || r === "sales"))
        .map((u) => ({ id: u.id, name: 名.get(u.id)!, 范围: 提成范围of(o.成员.get(u.id)!.line) })),
    };
  };
  // 企业版选项字典（分配方式、回收原因……）也放在项目模式这一栏。分配 / 回收 / 转让 / 判无效的记录里存的是当时的叫法（文字），
  // 改名、停用、删都不动旧记录，所以用的人记 0
  const 企业选项块 = 企业选项
    ? {
        各类: Object.fromEntries(Object.entries(企业选项).map(([k, xs]) => [k, xs.map((x) => ({ id: x.id, name: x.name, active: x.active, 用的人: 0, ...(是状态类(k) && 系统用项[k][项值(k, x)] ? { 系统用: 系统用项[k][项值(k, x)] } : {}) }))])),
        谁能用配置: await 读分配谁能用(),
        挡: 挡("字典"),
      }
    : null;
  const 项目设置 = 项目设置底 && {
    ...项目设置底,
    挡: { 字典: 挡("字典"), 持有上限: 挡("持有上限"), 节点时限: 挡("节点时限"), 必填字段: 挡("必填字段"), 阶段规则: 挡("阶段规则") },
    // 节点时限能改的话再按节点拆（销售管理只改潜客培育……），和服务端 挡时限改动 同一套
    时限节点: org && 改权限 ? 能改时限的节点(org, me, 改权限) : undefined,
    按人提成: 项目设置底.提成比例 && org ? await 按人提成数据(org) : null,
  };
  // 财务（只读管理员，进不了项目模式栏）：单给一栏「提成比例」，只放按人那张卡（T-0697）；业务线三套、金额、分配、更正不下发
  const 财务提成比例 = org && 只个人 && business.projectMode && 能配每人提成比例(me, org)
    ? await 按人提成数据(org)
    : null;
  // 这四样互不依赖，一起取（各自的条件不变）
  const [起算时刻, 历史起算, 粘贴现, 统计起算] = await Promise.all([
    企业版() && org && !只个人 ? 读起算时刻() : undefined,
    // 「历史数据起算日期」「生效时刻」（E-572）：只读两个 Setting，北京时间显示
    org ? 读历史起算显示() : null,
    // 四个单键开关（原「开关总览」里的入口，12-09 补回组织架构栏）：只给能改后台设置的系统管理员
    org && 可改 ? 粘贴开关现值() : null,
    org ? 读统计起算日() : undefined,
  ]);
  const 功能开关 = org && 可改 && 粘贴现
    ? { market_judge: await 市场判定开着(), scan_detect: await 扫库检测开着(), repeat_sleep_assign: await 重复咨询沉睡开着(), pending_claim_remind: await 待认领提醒开着(), pool_by_line: await 公海按线开着(), pool_rating: await 公海评级开着(), create_roles: await 新建限角色开着(), coach_scope: (await getSetting<boolean>(教练范围开关key)) === true, stop_clock: await 停表开着(), ...粘贴现.值 }
    : null;
  const 教练范围名单值 = 功能开关 ? Object.fromEntries(解教练范围名单(JSON.stringify(await getSetting<unknown>(教练范围名单key)))) : undefined;
  // 列表默认显示列（1214A）：设置缓存里读，不另查库；只在要出组织架构那一栏时读
  const 列表默认列 = org && 开关 && 字段权限 && 改权限 && !只个人 ? await 读列表默认列配置() : {};
  const 开票原文 = org && 开关 && 字段权限 && 改权限 && !只个人 ? 名单原文ids((await prisma.setting.findUnique({ where: { key: 可标已开票键 }, select: { value: true } }))?.value) : [];
  // 财务板块开着：三份名单的卡（T-1056，替掉「可标已开票」）
  const 财务指定人 = org && 开关 && 字段权限 && 改权限 && !只个人 && 财务板块开着() ? await (async () => {
    const 名单 = await 读指定人原文();
    const 在单 = new Set(Object.values(名单).flat());
    const 停用 = users.filter((u) => !u.active && 在单.has(u.id)).map((u) => ({ id: u.id, name: u.name }));
    // 账号已经删掉的编号不下发（不然下拉里显示成一串编号）
    const 认得 = (id: string) => org.成员.has(id) || 停用.some((u) => u.id === id);
    const 可进 = [...org.成员.keys()].filter((id) => !只看的人(org, id) && !是教练({ id }, org));
    const 财务候选 = 可进.filter((id) => 财务的(org, id) || 开票列表财务.has(id));
    return {
      名单: { 财务: 名单.财务.filter(认得), 生产: 名单.生产.filter(认得), 发运: 名单.发运.filter(认得) },
      停用,
      财务候选,
      可进,
      财务缺角色: [...new Set([...财务候选, ...名单.财务])].filter((id) => org.成员.has(id) && 没设业务角色(org, id)),
      岗位账号: [...new Set([...可进, ...在单])].filter((id) => org.成员.has(id) && 没设业务角色(org, id)),
      能改: 是系统管理员(me, org) && !只看的人(org, me.id),
    };
  })() : undefined;
  const 费用设置值 = org && 开关 && 字段权限 && 改权限 && !只个人 ? await 读费用设置() : undefined;
  const { 起: 免打扰起, 止: 免打扰止 } = 规整免打扰(await getSetting<unknown>(免打扰key));
  const 免打扰时段 = { 起: 免打扰起, 止: 免打扰止 };
  const 每月豁免次数 = 认豁免次数(org && !只个人 ? await getSetting<unknown>(豁免次数key) : undefined);
  const 组织架构: 组织架构 | null = org && 开关 && 字段权限 && 改权限 && !只个人
    ? await (async () => {
        // 同名的带邮箱：组织架构每人一行、上级下拉都靠这个分清两个王芳
        const 名 = 同名带邮箱(users.filter((u) => org.成员.has(u.id)));
        return {
          部门: [...org.部门.values()],
          成员: users.filter((u) => org.成员.has(u.id)).map((u) => {
            const m = org.成员.get(u.id)!;
            // 只认手填的直属上级（11-03 C10-1）：填的人停用了当没填
            const 指定 = 直属上级of(org, u.id);
            return {
              // m.bizRole 只是主角色；角色框是多选，要给全（逗号串）——给主角色的话兼的角色刷新就不见了，再改一次就被冲掉
              id: u.id, name: 名.get(u.id)!, deptId: m.deptId, bizRole: m.角色们.join(","), line: m.line,
              managerId: 指定, dottedManagerId: 虚线上级of(org, u.id),
            };
          }),
          // 组织架构、业务角色分配只有总管理（11-01）；能改的人就能授总管理 / 管理员
          能改: 可改,
          是老板: 可改,
          // 勾了「不管设置」的总管理：只看的提示要说这个，不能说「只有总管理能改」（D2-1）
          不管设置: 是总管理(me, 权限org) && !!权限org?.成员.get(me.id)?.不管设置,
          规则开着: 开关,
          起算时刻,
          字段权限,
          字段权限挡: 挡("字段权限"),
          列表默认列,
          改权限,
          线索分配: 线索分配?.length || 表外暂停们.length ? 线索分配 : null, 表外暂停们,
          回收上限,
          回收暂停们: 规则关着的暂停们,
          线索不设配额: 不设配额,
          没限额: !每人限额能用(),
          免打扰时段,
          豁免: { 可用: 授权允许(能力表.豁免), 次数: 每月豁免次数 },
          功能开关,
          新建限角色待拦ids: 功能开关 ? 打开后不能新建的人们(org) : undefined,
          教练范围名单: 功能开关 ? 教练范围名单值 : undefined,
          教练范围停用们: 功能开关 ? users.filter((u) => !u.active && !org.成员.has(u.id)).map((u) => ({ id: u.id, name: u.name, 角色们: [...(org.离职角色?.get(u.id) ?? [])] })) : undefined,
          直写授权未含: 粘贴现?.直写授权未含 ?? false,
          接收日历授权未含: 粘贴现?.接收日历授权未含 ?? false,
          自动分配授权未含: 粘贴现?.自动分配授权未含 ?? false,
          ...(功能开关 ? await 设置页财务板块() : {}),
          授权未含们: 粘贴现?.授权未含们,
          历史起算: 历史起算 ?? undefined,
          统计起算,
          市场部门: 市场部门 ?? null,
          市场单设: 市场单设 ?? [],
          只看某人: Object.fromEntries(org.只看某人 ?? []),
          // 停用目标的名字同样走同名带邮箱（和在职的一起数，两人同名时分得清）
          只看某人停用: (() => {
            const 停 = users.filter((u) => !u.active && [...(org.只看某人?.values() ?? [])].includes(u.id));
            const 名 = 同名带邮箱([...users.filter((u) => org.成员.has(u.id)), ...停]);
            return 停.map((u) => ({ id: u.id, name: 名.get(u.id)! }));
          })(),
          回收站副手: [...(org.回收站副手 ?? [])],
          无主线索复核人: org.无主线索复核人 ?? null,
          // 名单原文（含已停用的）：停用的人照留一项、标「已停用，请去掉」，不显示成编号、也不被保存悄悄剔掉
          财务指定人,
          可标已开票: 开票原文,
          可标已开票停用: users.filter((u) => !u.active && 开票原文.includes(u.id)).map((u) => ({ id: u.id, name: u.name })),
          // 下拉只列系统管理员和财务（职位或部门）的人（E-373 ②，同服务端 设可标已开票）
          可标已开票候选: [...(org?.成员.keys() ?? [])].filter((id) => 能进开票名单(id, org)),
          财务管理开: 结算开着(),
          费用设置: 费用设置值,
        };
      })()
    : null;
  /*
    「客户回收」一栏（客户三态的开关、天数、占位词，P-界面-19 ⑧ / 构想页 C16）：企业版项目模式、进得了设置的人才有。
    开关和天数谁能改同服务端 改组织规则 的三态那一块（各进程时限）；占位词表只给能改后台设置的人读（同 三态读占位词）
  */
  const 词表 = 项目设置底?.组织规则 && 企业版() && 可改 ? await 读占位词() : null;
  const 客户回收: 客户回收设置 | null = 项目设置底?.组织规则 && 企业版()
    ? { 免打扰时段, 三态: 项目设置底.组织规则.三态, 超时回收开: 项目设置底.组织规则.超时回收.开, 挡: 挡("节点时限"), ...(冷项目新口径开着() ? { 冷新口径: { 说: 冷项目新口径说明() } } : {}), 占位词: 词表 ? [...词表] : null, 敷衍词: 词表 ? [...(词表.敷衍 ?? [])] : null,
        // 驻场暂缓（E-671）：只有能改后台设置的系统管理员看得到、点得了（服务端另判）
        驻场暂缓: 可改 ? await (async () => {
          const 概览 = 暂缓概览(await 读驻场暂缓(), beijingDay(new Date()));
          const 名 = new Map(users.map((u) => [u.id, u.name]));
          return { 今天: beijingDay(new Date()), 概览, 名们: Object.fromEntries([...(org?.成员.keys() ?? [])].map((id) => [id, 名.get(id) ?? ""])), 候选: [...(org?.成员.keys() ?? [])].filter((id) => 名.has(id)).map((id) => ({ id, name: 名.get(id)! })) };
        })() : null }
    : null;
  /*
    线索配额（PR10b ③）：「后台设置谁能改」表里线索配额默认给直属上级、虚线上级（edit-perm-table.ts），
    可入口 LeadAssignCard 原来只在系统管理员才有的「组织架构」页签里，销售管理有权限却找不到。
    只个人的人手下有能设配额的人时，单给一栏「线索配额」；系统管理员照旧在组织架构里
  */
  /*
    市场管理（客户 11-21 选 A）：单给一栏「线索分配」，只能把销售在允许 / 暂停之间拨，别的后台设置照旧不开（只个人）。
    能不能拨只认服务端每行算好的 能改参与（lead-assign 参与可选）；这一栏里也有配额那一列，手下有能设配额的人时不再另摆「线索配额」
  */
  const 线索分配栏 = 只个人 && 线索分配?.some((r) => r.能改参与) ? { 行: 线索分配, 不限额: 不设配额 === true, 回收上限, 表外暂停们 } : null;
  // 直属上级要看得到被暂停下属那一行：只给确认恢复，不给配额编辑（E-926）
  const 线索配额 = 只个人 && !线索分配栏 && 线索分配 && (表外暂停们.length || 线索分配.some((r) => r.能设配额 || r.回收暂停?.能确认恢复)) ? { 行: 线索分配, 不限额: 不设配额 === true, 表外暂停们 } : null;
  // 规则关着时：直属上级 / 兜底的系统管理员（只个人那种）仍要有地方确认恢复，不然人会永久卡住
  const 仅回收暂停栏 = 只个人 && 规则关着的暂停们?.length ? { 暂停们: 规则关着的暂停们, 回收上限 } : null;
  // 谁能导入只认 import-perm.ts 一处（现在企业版是老板、总管理员），以后放宽只改那里
  const 能导入 = await 能导入导出(me);
  // 回收站：企业版的系统管理员、回收站副手（谁能看 / 恢复 / 彻底删除只认 lib/enterprise/soft-delete.ts）
  const 有回收站 = 能力("recycle-bin") && (await 能管回收站(me));

  // 改回上一版：项目模式开着（项目设置在）+ 能改必填字段的人（同服务端 挡改设置）才摆；读不出上一版时按钮置灰、写原因
  const 回退卡 = 项目设置 && 企业版() && !项目设置.挡.必填字段
    ? { 预览: 预览回退Action, 执行: 回退上一版Action, 不能回: await 读上一版().then((r) => (r.ok ? undefined : r.原因), () => undefined) }
    : undefined;

  const 打 = await 名字打码器(me.id); // 摘要、明细是整句话，整页打码认不出（T-1099）
  const 认人 = (l: (typeof logs)[number]) => (["Customer", "Project", "Contact"].includes(l.entity) ? l.entityId : null); // 别的编号认不出是哪位客户
  const 成日志行 = (l: (typeof logs)[number]) => ({
    id: l.id,
    at: l.at.toISOString(),
    userName: l.userName,
    action: l.action,
    entity: l.entity,
    summary: 认不出也打(打, 操作日志显示(l.summary), 认人(l)),
    detail: 认不出也打(打, l.detail, 认人(l)),
  });

  // 成员月上限（二阶段 8.2）：只有点数计量开着（授权写了点数，只有企业版会有授权）才下发，c2 现状（没授权）不出这一列
  const 月上限们 = 可看 && 计量开着() ? await 读月上限们().catch(() => ({} as Record<string, number>)) : null;

  // AI 用量「人 × 功能 × 天」（T-0208）：只有点数计量开着、且能进 AI 接入页签的人才查；天按北京日，时钟这里注入
  const 用量明细 = 企业版() && 计量开着() && 可看 ? await 用量报表(new Date()) : undefined;
  // 接收设置·本人开关（E-1141）：企业版里能当负责人的人才有这一栏；管理员暂停（回收次数满）另标出来，本人开关解不开
  const 接收设置 = 企业版() && !(await 不能当负责人(me.id))
    ? { ...(await 读本人接收(me.id)), 管理员暂停: !!(await 我的回收暂停(me.id)) }
    : null;
  const 接收档 = 接收设置 && (await 停表开着()) ? { 付费: 接收日历开着(), 今天: 北京日(接收现在()) } : null;
  const 不渲染项 = await 不渲染设置项(企业版(), 可看 && !只读);
  return (
    <系统管理员提供 值={范围.身份 === "系统管理员"}>
    <SettingsView
      接收设置={接收设置}
      接收档={接收档}
      不渲染项={不渲染项}
      财务提成比例={财务提成比例}
      项目设置={项目设置 && { ...项目设置, ...(财务板块开着() && { 财务板块开: true }), 能改提成比例: !!项目设置.提成比例 && 能改提成比例(me, org), 能配每人提成比例: !!项目设置.提成比例 && 能配每人提成比例(me, org), 导出拦截: 企业版() && 能导入 ? 导出必填拦截Action : undefined, 试算必填: 企业版() ? 试算必填Action : undefined, 回退: 回退卡 }}
      企业选项块={企业选项块}
      财务管理开={结算开着()}
      组织架构={组织架构}
      客户回收={客户回收}
      me={me}
      isAdmin={可看}
      /* 管理员（admin）能进来看、不能改（11-01）：AI 接入 / 业务设置那几栏控件全灰，团队成员不给编辑 */
      只读={只读}
      身份={范围.身份}
      我的角色={[...(权限org?.成员.get(me.id)?.角色们 ?? [])]}
      条线={!!权限org?.成员.get(me.id)?.line && !是总管理(me, 权限org)}
      /* 授权信息（2.2）：企业版（org 非空）的系统管理员和只读管理员（两者内容一样），其余身份不给；已用席位 = 在职成员数，只显示不拦 */
      授权信息={org && (可看 || 范围.身份 === "只读管理员") ? 整理授权信息(带缓存读授权(), users.filter((u) => u.active).length) : null}
      线索配额={线索配额}
      仅回收暂停栏={仅回收暂停栏}
      没限额={!每人限额能用()}
      线索分配栏={线索分配栏}
      /* 勾了「不管设置」的总管理进不了设置（C1）：导入、回收站这几栏也跟着「可进」走，不只看本人能不能导入（D2-1） */
      企业版导入={企业版() && 可进 && 能导入}
      /* 不能导入的人那栏永远是空的，不摆 */
      导入记录={能导入 && (!企业版() || 可进)}
      /* 回收站副手（V3.5.1）不是系统管理员、进不了后台设置，回收站这栏照样给；勾了「不管设置」的系统管理员仍跟着「可进」走 */
      回收站={有回收站 && (可进 || !是总管理(me, 权限org))}
      场景包={可进 && 新功能开着(能力表.场景包)}
      /* 设置搜索只给真渲染的卡：录音加精确认人要话术库 + 录音加精都开，能力打分的权重要打分开着 */
      生效能力={[...生效能力of()]}
      /* 托管版的登录标识是邮箱（控制面账号按邮箱认，找回密码也靠它）；
         自部署版是用户名，既有账号是 admin / zhangsan 这种，不能改 */
      用邮箱登录={multiTenant()}
      企业版={企业版()}
      只个人={只个人}
      llm={llm}
      business={business}
      aiUsage={可看 ? aiUsage : [] /* 全公司合计只发给看得到「AI 接入」的人（同 isAdmin） */}
      我的AI用量={我的用量}
      用量明细={用量明细}
      机器={机器}
      logs={logs.map(成日志行)}
      销管看日志={销管看日志}
      日志更早={日志更早}
      拦截记录={拦截记录}
      导出记录={导出日志 && 导出日志.map(成日志行)}
      /* 合并台账（12-02）：只给系统管理员（是总管理 = 是系统管理员），动作里再判一遍；勾了「不管设置」的跟着「可进」走 */
      合并台账={企业版() && 可进 && 是总管理(me, 权限org) ? { 查: 查合并台账, 导出: 导出合并台账Action } : null}
      /* 附件占比（二阶段 5.2）：开关显式开 + 系统管理员；动作里再判一遍 */
      附件占比={可进 && (await 能看附件占比(me, 权限org)) ? { 查: 查附件占比 } : null}
      /* 功能使用情况（T-0741）：只给系统管理员；动作里再判一遍，数是打开那一段时才去查的 */
      功能使用={(await 能看功能使用(me, 权限org)) ? { 查: 查功能使用 } : null}
      users={(只个人 ? [] : users).map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        title: u.title,
        role: u.role,
        active: u.active,
        customerCount: u._count.salesCustomers,
        // 老商机表企业版由启动清理清空（11-11 起不再数）；企业版这一列换成上面的项目阶段数
        oppCount: 0,
        ...(项目数 ? { 项目阶段: 阶段数of(u.id), 待认领: 待认领们?.[u.id] ?? 0 } : {}),
        ...(业务角色of ? { 业务角色: 业务角色of(u) } : {}),
        ...(成员行 && 不管设置们.has(u.id) ? { 不管设置: true } : {}),
        // 系统管理员开关（P-判定-06）：只摆给在职的总管理；停用的人不在 权限org 里，不摆
        ...(权限org?.成员.get(u.id)?.角色们.includes("director") ? { 系统管理员: { on: 是系统管理员of(权限org, u.id), 有线: 有线们.has(u.id) } } : {}),
        followCount: u._count.followUps,
        ...(月上限们 ? { 月上限: 月上限们[u.id] ?? null } : {}),
        // 只下发布尔（已绑 / 未绑），不下发 open_id；没接飞书的部署（没配飞书应用、也没人绑过）整列不下发，成员表不出「飞书」列
        ...(飞书开着 ? { 飞书已绑: !!u.feishuOpenId } : {}),
        ...(无效数们 ? { 无效跟进数: 无效数们.get(u.id) ?? 0 } : {}),
      }))}
    />
    </系统管理员提供>
  );
}

export default 名字打码页(SettingsBody);
