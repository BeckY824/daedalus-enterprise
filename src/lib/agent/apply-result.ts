/** 确认一张 AI 建议卡的结果类型（从 dashboard/apply.ts 搬出，功能包只为类型时引这里） */
import type { 撞号露出 } from "@/lib/enterprise/dupe-ledger";
import type { 确认单位名 } from "@/lib/enterprise/customer-name-rule";

/**
 * 确认之后怎么撤回去。只给能**干净还原**的两种：记了一条跟进（删掉它）、改了一个状态（改回原值）。
 * 别的几种撤回会牵连别处——签约会顺手把客户改成「已签约」，排计划会顶掉原来那条计划，
 * 删掉新建的商机或线索前还可能已经被人接着改过——这些要各自想清楚再开，不在这里凑合。
 */
export type 撤销凭据 = { /** 出卡时我负责的签名（T-0824）：撤不了时凭它说清是转走了 */ 出卡负责?: string[] } & (
  | { kind: "add_followup"; customerId: string; id: string }
  /**
   * to = 改回去的原值；改成 = 卡片当时改成的值（2026-10-04 J-172）。
   * 撤销前拿它和库里现在的值比：不一样就是确认之后有人（同事或自己）又改过，撤销不能盖掉那次改动
   */
  | { kind: "set_status"; customerId: string; field: "followStatus" | "decisionStatus"; to: string; 改成: string; /** 确认那条留痕的号 */ 号?: string }
  /** 全页面 AI 记的一笔项目回款（删掉它）；记这笔时项目被自动推走了就不给（推不回去） */
  | { kind: "payment_add"; customerId: string; projectId: string; id: string }
  /** 补画像卡（D2）：各项旧值 / 新值在确认时记进 ai_apply 留痕，凭据只带那条的号；撤前核对现值仍是写进去的值。写了自动推进的不给 */
  | { kind: "project_profile"; customerId: string; projectId: string; 号: string }
  | { kind: "next_step"; customerId: string; projectId: string; 号: string });

/**
 * 新线索卡确认后，名片原图该挂到哪（企业版联系人附件）：只用项目时建的是客户 + 主要联系人 → 挂联系人；
 * 其余走 saveLead 建线索 → 挂线索，转客户时再补上联系人。只有企业版、只有新线索卡才带
 */
export type 附件去处 = { contactId: string } | { leadId: string };

/** 项目：企业版新线索卡建成的项目 id，卡上「查看」直接打开它（10-30 交互审核） */
/** 回收站号：只在回收站里撞上的号码（客户 11-05），卡上给「从回收站捞回」（customers/number-actions.ts 从回收站捞回） */
/**
 * 首条附件票（11-18 员工反馈「录入的时候添加不了截图」）：新线索卡上勾了把对话里带的截图存成附件，确认时交 首条附件，
 * 建成项目照建档向导同一套签一张首条附件票给录入人（lib/enterprise/first-follow-ticket.ts），浏览器凭票把截图传到这条首条沟通上
 */
export type 首条附件票 = { followUpId: string; 票: string };
/**
 * 记到客户：新线索卡的客户名撞上自己名下的客户（12-15 第三批 E 件），卡上点「记到这位客户上」再确认时交那位客户的 id：
 * 不新建客户，卡上的项目和首条沟通走 给客户建项目 挂到这位客户上（限定层、同事只读、公海先领取、只读角色都在那里判）；
 * 卡上的联系人和号码不带过去（要加到这位客户的联系人里，去客户页加）
 */
export type 确认选项 = { /** 建客户卡画出来时系统补的几格（T-1672 出卡留底） */ 初稿?: Record<string, unknown>; /** 出卡时服务端算的原话段号（T-1431），确认时原样交回 */ 段号?: string; 行纹?: string[]; 段批?: string; /** 点了「还是再记一条」（T-1674） */ 再记?: boolean; /** 对话键 + 卡片编号（T-1361）：同一张卡只落一次库；老卡不传 */ 卡号?: string; /** 回款卡：点过「照记」时带看过的那几笔的 id（packs/finance/lib/payment-dup.ts） */ 照记回款?: string[]; 首条附件?: boolean; /** 同一批（合并确认 / 飞书记待办）里前面已写进项目下一步的客户：这张 add_plan 同客户的退回写客户计划，不覆盖（只会降级、不放宽权限） */ 同批已占客户?: string[]; /** 飞书记待办：这几张待办出自记在哪个项目上的沟通（T-1360）；卡上没选项目时挂它 */ 来源项目?: string; /** 这一批里同一客户不止一张跟进计划卡：项目下一步只让更近的进（T-1364） */ 同批多张?: boolean; /** 同批前面那张写进的项目：这张没指明项目就沿用它（同 projectId 一样由服务端核） */ 同批项目?: string; /** 来源沟通是售后回访：它挂的那个交付结清项目，计划卡只进客户跟进计划（T-1381） */ 回访项目?: string; 记到客户?: string; /** 客户名看着像人名、人确认是单位的那个名字（T-0724） */ 确认单位名?: 确认单位名; /** 记到已有客户时几位联系人认不出来、人在卡上点的那一下（T-0727） */ 首联?: { 联系人Id?: string; 记进程?: boolean }; /** 浏览器自报的标记，只进审计记录、不当权限依据；第二步（自动填入）在服务端另判直写开关 / 写前确认 / 切换视图（paste-autofill.ts） */ 来源?: "粘贴直写" | "飞书直写" };
/**
 * 同事号：市场成员撞上同事名下的客户（重复咨询第一步 · 出口 C），卡上给「在 X 名下新建线索」（customers/repeat-inquiry-actions.ts）；
 * 交销售 = 负责人接不了指定分配，键写「请上级指定销售」（直属上级手动指定、客户不动）
 * 在推个数：市场成员撞上本机客户时这位客户在推的项目个数（含 0，只给个数），卡上错误下面写一行（ai-lead-dedupe.ts）
 * 后售：带了在推个数的（同一道可见条件）、撞上的本机客户名下有订单阶段在途或交付结清的项目（11-25，P-界面-63），卡上「当前进程」的潜客培育那一项写后售培育；存的照旧潜客培育（ai-lead-dedupe.ts）
 */
export type 同事号 = { 类型: string; 值: string; 负责人名: string; 交销售?: true };
/** 我名下客户：新线索卡的客户名撞上自己名下的客户（建档向导回的 撞号.我名下），卡上给「记到这位客户上」（确认选项.记到客户） */
export type 我名下客户 = { id: string; 名: string };
/** 提示：这条沟通不算有效沟通的那句（E-259，已去掉「已保存。」），卡上落印下面一行；推进那句另走 推进，这里不带 */
/** 推进：写进去时顺带按必填把项目推了一格，推到哪（卡上落印下面那一行，不悄悄推，11-20） */
export type ApplyResult = { ok: true; message: string; 撤销?: 撤销凭据; /** 这张卡新记了一条挂项目的沟通（T-1355）：卡上确认后凭它请补画像建议 */ 画像待补?: { 项目: string; 跟进: string }; /** 补画像：这次写入的每一项（回执里逐项退回用） */ 画像项?: { 键: string; 名: string; 旧文: string; 新文: string }[]; 附件去处?: 附件去处; 项目?: string; /** add_plan 写到项目时，项目那一句（飞书合并提示取它，不截 message） */ 项目话?: string; /** add_plan：同批里同客户已有一张写进项目下一步，这张退回写了客户跟进计划 */ 退回?: true; /** add_plan 退回时认不准是不是改期：现有那件和日子 */ 点名?: string; 首条附件票?: 首条附件票; 推进?: string; 提示?: string; /** 不算有效沟通的原因（弹窗用，T-0460） */ 未计入?: string; /** 这条真排了 AI 复核（弹窗说「AI 正在复核」） */ AI复核中?: true; /** 服务端回话里的真实结果（项目卡：已送市场复核 / 已判无效…），卡上「已写入」那行取它 */ 结果话?: string;
  /** 卡上「查看」去的项目：项目 id → 项目页会跳去的最终地址（只放跳客户页的，跳转优化 PR-A；ProposalCard 查看去处 用） */
  直达?: Record<string, string>;
  /** 粘贴直写第二步自动补进项目画像的（E-1084）：每项旧文 → 新文；可撤 = 操作记录里能逐项退回（带推进的退不了） */
  /** 原话对不上、没自动填的项：卡上单独一行，链到项目画像 */
  没填?: { 话: string; 项目: string };
  自动填入?: { 项目: string; 画像项: { 键: string; 名: string; 旧文: string; 新文: string }[]; 可撤: boolean; 撤销?: 撤销凭据 } } | { ok: false; error: string; /** 这一段聊天记过了（T-1674）：卡上问要不要再记一次 */ 记过?: boolean; 回收站号?: { 类型: string; 值: string }; 公海号?: { 类型: string; 值: string }; 公海销售号?: { 类型: string; 值: string; 客户id: string }; 公海去?: string; 无效号?: { 类型: string; 值: string }; 同事号?: 同事号; 在推个数?: number; 后售?: true; 我名下客户?: 我名下客户; 挂靠?: 撞号露出; 名称确认?: string; /** add_followup 没联系人被总闸拦下（T-0727） */ 缺联系人?: import("@/lib/biz-core/follow-contact-gate-words").缺联系人; /** add_plan 改期对不上：没写，卡换上这份新标记再确认一次（T-1373） */ 改下一步?: import("@/lib/agent/plan-to-project").改下一步标记; 同款?: import("@/lib/project-core/payment-dup-type").同款回款 };
