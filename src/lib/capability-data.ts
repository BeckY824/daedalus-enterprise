/**
 * 能力注册表的纯数据（P2-L3j）：能力表、层级、轻量预设。
 * **不能 import prisma / capability-store / 任何带库的东西，也不能动态 import**：scene-packs.ts 只 import 这一份，
 * 好让设置页的客户端组件能安全 import 场景包预览而不把 prisma 拖进浏览器包（tests/capability.test.ts 有静态守卫）。
 * capability.ts 重新导出这里的名字，老的 import 路径照旧能用。
 */

/**
 * 能力 key 常量表。取自现有 `企业版()` 判断里能归类的 23 处功能（按所在目录 / 文件归类，
 * 只建表、不改调用）。key 的值就是授权文件 `启用功能` 里写的字符串，一旦发出去不要改名。
 */
export const 能力表 = {
  项目: "project", // src/lib/project/*、app/(app)/projects
  客户公海: "customer-pool", // customers/pool-actions.ts、enterprise/pool-link.ts
  客户导入: "customer-import", // customers/import-actions.ts、lib/enterprise-import
  客户合并: "customer-merge", // enterprise/merge-request.ts、customers/merge-actions.ts
  软删除: "soft-delete", // enterprise/soft-delete.ts（恒开，不进开关）
  回收站: "recycle-bin", // 回收站入口（底线层，试验田下可关；已接：SettingsBody + trash-actions）
  查重留痕: "dedup-trace", // 底线：重复客户判定与处理留痕（已接：dupe-ledger.ts 记撞号）
  审计: "audit-log", // 底线：操作审计（恒写，无入口：recordAudit 无开关，不接 能力()）
  线索: "lead", // app/(app)/leads、project/lead-verify.ts
  自动分配: "auto-assign", // enterprise/cust-auto-assign.ts、assign-*.ts
  批量转让: "bulk-transfer", // enterprise/paid-assign.ts：客户列表勾几位一起转（电脑、手机），T-0813；单条转让、离职交接是标准版，不看它
  每人限额: "lead-quota", // enterprise/paid-assign.ts：每人每月配额，T-0813；关着 = 不设上限
  渠道: "channel", // packs/channels
  提成: "commission", // project/commission-db.ts
  项目阻塞: "project-blocker", // project/blocker.ts
  逾期回复: "reply-overdue", // enterprise/reply-overdue.ts
  异议判断: "objection-judge", // enterprise/objection-judge.ts
  AI助手: "ai-assistant", // agent/tools.ts、enterprise/ai-fab.ts
  AI调研: "ai-research", // lib/research/*
  教练录音: "coach-recording", // enterprise/recording、asr
  教练话题: "coach-topic", // enterprise/coach-topic*.ts
  附件权限: "attachment-perm", // app/api/attachments/access.ts
  首页看板: "dashboard", // app/(app)/dashboard
  跟进权限: "follow-perm", // enterprise/follow-perm.ts
  释放上限: "release-cap", // enterprise/release-cap.ts
  复盘卡: "review-card", // project/review-card.ts（项目一键 AI 复盘卡 L1；新增，现状模式关）
  查重留痕卡: "dedup-trace-card", // 客户详情「查重留痕」只读卡（二阶段 4.4；新增，默认关，用 新功能开着() 判断）
  场景包: "scene-pack", // 设置 → 开关全览的场景包入口（P2-L3i；新增，现状模式关）
  飞书入站: "feishu-inbound", // 5.1 飞书机器人首通：/api/feishu/events 回调 + /feishu-inbox 待确认列表（新增，用 新功能开着()：没设 = 关）

  飞书提醒按钮: "feishu-notice-card", // T-0468 飞书跟进提醒卡片上的「完成 / 顺延」（enterprise/feishu-notice-card.ts；新增，默认关，用 新功能开着()：没设 = 关；还要名单里有这个登录账号才生效）

  录音加精: "recording-star", // 6.3 第三块：沟通录音提名 / 确认进话术库（新增，用 新功能开着()：没设 = 关；话术库也要开）
  话术库: "script-library", // 6.3 组织内教练·话术库：/script-library 页 + 增改删动作 + 左栏入口（新增，用 新功能开着()：没设 = 关，设置页功能开关卡拨）

  财务管理: "finance-mgmt", // 金额第一刀（1212A-67A）：订单阶段结算金额 / 结算底价 / 确认 / 已开票金额，由「财务名单」里的人填（新增，用 新功能开着()：没设 = 关，设置页功能开关卡拨；关着视同没有结算那几列，lib/project/order-amount.ts 的取数不看结算）
  发票识别: "invoice-ocr", // 1216 发票自动识别：新增发票时上传图片 / PDF 自动填（新增，用 新功能开着()：没设 = 关；还要财务管理开着才生效，见 lib/project-core/invoice-ocr-switch.ts）
  多合同: "multi-contract", // 金额第二刀 A 单：一个项目多份合同（主合同 + 补充协议），随「财务管理」（新增，用 新功能开着()，没设 = 关；还要财务管理开着才生效，见 lib/project-core/contracts-switch.ts）

  // 随「财务管理」的三项 + 附件占比、粘贴直写（T-0810 补登记）：原来只在开关里写、没进这张表，签发脚本不认，普通授权（不是 *）的客户开关打开也不生效。都用 新功能开着()：没设 = 关
  每人选结算口径: "settle-pick", // project/settle-pick-switch.ts（还要财务管理开着）
  藏底价: "settle-base-off", // 同上（每人选结算口径的子项，父没开不生效）
  回款汇率: "payment-fx", // project/payment-fx-switch.ts（还要财务管理开着）
  附件占比: "attach-usage", // enterprise/attach-usage.ts
  粘贴直写: "home-paste-direct-write", // agent/direct-write.ts（写入前确认直读开关值、不过授权，不登记）

  // 自动填入字段、自动推进（T-0814 付费）：二阶段前已有，没设 = 开、显式 false 才关；有授权文件但没含 = 关
  自动填入: "home-paste-autofill", // agent/paste-autofill.ts、project/profile-suggest.ts（手动记沟通的补画像卡也看授权）
  自动推进: "home-paste-autoadvance", // agent/paste-autofill.ts

  // 没有设置页界面的七项（T-0818 补登记，原因同上）：都用 新功能开着()，没设 = 关；开关由我方直接写库（引导助手、手机底栏 = ent-paid-switches，后两项 = ent-money-switches）
  首页引导助手: "guide-agent", // agent/usage-tool.ts、intents.ts、run.ts
  手机底栏: "mobile-bottom-nav", // enterprise/mobile-tabs.ts
  冷项目新口径: "cold-21-43", // enterprise/cold-days.ts（冷项目三选一挂在它下面）
  开票按金额: "invoice-by-amount", // project/invoice-by-amount-switch.ts（还要财务管理开着）
  到账截图: "receipt-ocr", // T-1182 到账截图认金额：project/receipt-ocr-switch.ts（新增，用 新功能开着()：没设 = 关；还要财务板块开着）
  财务板块: "finance-board", // T-1056 财务板块总开关：project-core/finance-board/switch.ts（新增，用 新功能开着()：没设 = 关；还要财务管理开着）
  合同识别: "contract-ocr", // 合同自动识别：project/contract-ocr-switch.ts（新增，用 新功能开着()：没设 = 关；还要财务板块开着）
  财务确认: "finance-proof", // project-core/proof-switch.ts（还要财务管理、开票按金额开着）
  原因填写: "reason-write", // T-1041 原因改手填 + AI 归类（enterprise/reason-text-db.ts）
  打法: "playbook", // T-0670 打法装进麦麦（packs/coach/lib/playbook-gate.ts；新增，默认关，还没有设置页界面）
  建议回复: "suggest-reply", // T-0660（lib/agent/reply-actions.ts；新增，默认关，买了本人还要自己打开）
  分错业务线: "line-fix", // T-0435 转让里的「分错业务线」（enterprise/line-fix.ts）：默认关；关着只是不收新申请，已有的照样能处理
  出卡留底: "ai-card-trace", // T-1672 麦麦出卡、确认、忽略留底（enterprise/ai-card-trace.ts；内部记录，没界面，新增，默认关）
  删除申请: "delete-request", // T-1025 删客户、删项目改成申请（enterprise/delete-request.ts）；关着 = 照旧直接删。关掉前请先处理完待处理的申请，关掉后没有页面能看

  豁免: "lead-exempt", // T-0737 豁免付费档（新增，E-1412 第 9 条、E-1413）：只当授权层用；开关仍是组织规则 enterprise.rule.lead_giveup 一个，enterprise.cap.lead-exempt 判断时不看（lead-giveup.ts 主动放弃开着）
  接收日历: "receive-calendar", // T-0423 接收设置付费档（E-1414 / E-1416 选 A）：接收日历、单日点亮、请假起止、夜间 / 周末 / 节假日三个时段开关；标准版只留「接收新线索」一个开关（新增，用 新功能开着()：没设 = 关；拓普付费功能都上，上线时写开关）

  战前速览: "prebrief", // agent/prebrief.ts、agent/prebrief-actions.ts（新增，授权含它才开；增强层，可关）
  见面提醒: "prebrief-push", // T-0738 见客户前 1 小时提醒：enterprise/prebrief-push.ts（付费，新增，用 新功能开着()：没设 = 关；还要战前速览开着）
  个人资产导出: "personal-export", // enterprise/personal-export.ts（新增，同上；无页面入口）
  主管工作台: "coach-desk", // 二阶段 6.3 主管工作台（packs/coach/lib/coach-desk-config.ts；新增，默认关，用 新功能开着()：没设 = 关；设置页开关写这一键）
  能力打分: "skill-score", // 二阶段 6.3 第四块 五项能力打分（packs/coach/lib/skill-score-db.ts；新增，默认关，用 新功能开着()：没设 = 关；与主管工作台 coach-desk、话术库各自一键）
  场景引导: "onboarding-guide", // 新成员场景引导浮层（二阶段 7.1，lib/enterprise/guide.ts；新增，现状模式关）
} as const;

export type 能力名 = keyof typeof 能力表;
export type 能力key = (typeof 能力表)[能力名];

export const 全部key: readonly 能力key[] = Object.values(能力表);

/** 二阶段之前就已有的功能 key（授权无效时照开关取值；签发脚本 license-issue.mjs 的默认启用清单也读这份）。不在这里的 key 必须标「新增」（tests/capability.test.ts 有守卫）。 */
export const 二阶段前已有: readonly string[] = Object.freeze([
  "project", "customer-pool", "customer-import", "customer-merge", "soft-delete", "recycle-bin", "dedup-trace", "audit-log",
  "lead", "auto-assign", "bulk-transfer", "lead-quota", "channel", "commission", "project-blocker", "reply-overdue", "objection-judge", "ai-assistant",
  "ai-research", "coach-recording", "coach-topic", "attachment-perm", "dashboard", "follow-perm", "release-cap", "home-paste-autofill", "home-paste-autoadvance",
]);

/** 三层：恒开（任何模式都开、不进开关）/ 底线（非试验田授权恒开、不可关）/ 增强（全可关）。 */
export type 能力层 = "恒开" | "底线" | "增强";
export const 恒开能力: readonly 能力key[] = Object.freeze(["soft-delete"] as 能力key[]);
export const 底线能力: readonly 能力key[] = Object.freeze(["dedup-trace", "recycle-bin", "audit-log"] as 能力key[]);
export function 能力层级(key: 能力key): 能力层 {
  if (恒开能力.includes(key)) return "恒开";
  return 底线能力.includes(key) ? "底线" : "增强";
}

/**
 * 新客户开通默认关掉的七项：E-771 第 1 条（Even 12-03 定）的五项（AI 助手、AI 调研、教练录音、教练话题、异议判断）
 * + E-1018 加的两项（战前速览、复盘卡）。CGM 现状不变（现状模式不读这份）。
 * 其余增强层全开；恒开 / 底线（soft-delete、dedup-trace、recycle-bin、audit-log）不受影响，恒 true。
 */
export const 新客户默认关: readonly 能力key[] = Object.freeze([
  能力表.AI助手,
  能力表.AI调研,
  能力表.教练录音,
  能力表.教练话题,
  能力表.异议判断,
  能力表.战前速览, // E-1018
  能力表.复盘卡, // E-1018
] as 能力key[]);

/** 没有设置页界面、开关由我方直接写库的（T-0818）：默认关、现状放行、开通脚本不替人开，也不进开关全览（那里的「开回」开不了它们） */
// 同样只能直接写库、但不是能力（不走授权、不进这张表）的设置键：enterprise.coachRec.keepOld（设 "1" 停用录音旧草稿清理，T-1150，lib/enterprise/recording/rec-housekeep.ts）
export const 没界面的能力: readonly 能力key[] = Object.freeze([能力表.首页引导助手, 能力表.手机底栏, 能力表.冷项目新口径, 能力表.开票按金额, 能力表.财务确认, 能力表.原因填写, 能力表.出卡留底, 能力表.删除申请, 能力表.分错业务线, 能力表.打法, 能力表.建议回复] as 能力key[]);

/** 二阶段新功能（用 新功能开着() 判断、没签字不开）：轻量预设也写 false，开通新客户时不会被预设成开。和 E-771 那五项分开列，不动原件 */
export const 新功能默认关: readonly 能力key[] = Object.freeze([能力表.查重留痕卡, 能力表.场景引导, 能力表.个人资产导出, 能力表.主管工作台, 能力表.能力打分, 能力表.话术库, 能力表.录音加精, 能力表.财务管理, 能力表.多合同, 能力表.发票识别, 能力表.接收日历, 能力表.豁免, 能力表.每人选结算口径, 能力表.藏底价, 能力表.财务板块, 能力表.到账截图, 能力表.合同识别, 能力表.回款汇率, 能力表.附件占比, 能力表.粘贴直写, 能力表.飞书提醒按钮, 能力表.见面提醒, ...没界面的能力] as 能力key[]);

/**
 * 「轻量预设」：新客户开通时写进开关的默认值（开通脚本用；c2 没有授权文件、处在「现状能力」，不读它）。
 * 恒开和底线恒 true；增强层除 新客户默认关 五项外全开。
 */
export const 轻量预设: Readonly<Record<能力key, boolean>> = Object.freeze(
  Object.fromEntries(全部key.map((k) => [k, 能力层级(k) !== "增强" || (!新客户默认关.includes(k) && !新功能默认关.includes(k))])) as Record<能力key, boolean>,
);

/**
 * 现状放行新增（用户 12-08「白名单放行」）：c2 没有授权文件（现状模式）时，来源为「新增」的能力一律关；
 * 列在这里的新增 key 例外——现状下照常看开关（默认关，显式 true 才开），c2 不用进授权体系。
 * 只许列「能力表里登记、来源为新增」的 key（tests/capability-status-quo-allow.test.ts 守卫）。
 * 授权模式（按授权 / 试验田）不看这张表。**每加一项都要发版**（改代码，不是配置）；各功能分支合 main 后把自己的 key 加进来。
 * 代码里判断的键都要登记（tests/capability-registered-guard.test.ts 守卫，不该登记的在那里写理由）。
 */
export const 现状放行新增: readonly 能力key[] = Object.freeze([
  能力表.场景包,
  能力表.战前速览,
  能力表.复盘卡,
  能力表.个人资产导出,
  能力表.场景引导,
  能力表.查重留痕卡,
  能力表.飞书入站,
  能力表.飞书提醒按钮,
  能力表.主管工作台,
  能力表.能力打分,
  能力表.话术库,
  能力表.录音加精,
  能力表.财务管理,
  能力表.多合同,
  能力表.发票识别,
  能力表.接收日历,
  能力表.豁免,
  能力表.每人选结算口径,
  能力表.藏底价,
  能力表.财务板块,
  能力表.到账截图,
  能力表.合同识别,
  能力表.回款汇率,
  能力表.附件占比,
  能力表.粘贴直写,
  能力表.见面提醒,
  ...没界面的能力,
] as 能力key[]);
