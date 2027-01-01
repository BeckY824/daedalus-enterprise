/**
 * 权限矩阵的「合法入参表」（B2-8b）：空参数在参数校验就被挡（400），到不了权限判断，矩阵分不出角色。
 * 表里登记的动作，调用时改用这里的位置参数，并先种一组固定夹具（客户 / 联系人 / 待办 / 项目，负责人 = 销售），调完清掉；
 * 没登记的入口照旧给空表单，格值不变。夹具只在登记过的入口调用前后存在，不影响其他入口。
 * 键 = 动作键（和 matrix.generated.json 一致）。参数里不写日历日期。
 */
import { 规则 } from "@/lib/biz-core/rules";
import { 能力键前缀 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability-data";
import { 指纹 } from "@/lib/biz-core/ai-judge";
import { 回收上限key, 回收事件key, 回收解除key } from "@/lib/enterprise/recycle-cap";
export const 夹具 = { 客户: "c_perm", 联系人: "ct_perm", 待办: "tk_perm", 项目: "pj_perm", 进程: "pn_perm" } as const;
/** 关联客户用的另两家客户（不能关联项目自己的主客户）：客户2 = 没关联、给加关联用；客户3 = 已关联到 pj_perm、给解除关联用 */
export const 关联客户夹具 = { 加: "c_perm_rel_add", 解: "c_perm_rel_del" } as const;
/**
 * 线索验证类入口要「处于对应状态」的项目（B2-8c）：另造，不改共用夹具项目 pj_perm 的状态。
 * 都在 线索 / 线索验证 节点、没结果、没进公海；待 = EntLeadVerify.pending（null = 没在等哪步，也不建验证行）。
 * 验证人（verifiedById）= 销售，撤回验证才分得出「提交验证的人」。
 */
/** 放回公海要项目有联系方式：单独造一个挂了带号码联系人的项目（pj_perm 不动） */
export const 放回夹具 = { 项目: "pj_perm_pool", 联系人: "ct_perm_pool" } as const;
/** 创建人（缺省 = 销售 p_sales）：市场复核看「创建人是不是市场成员」，另造一个创建人是市场（p_mkt）的 */
export const 验证夹具: { id: string; 待: string | null; 创建人?: string }[] = [
  { id: "pj_perm_v0", 待: null },
  { id: "pj_perm_vrev", 待: "市场复核" },
  { id: "pj_perm_vrev_mkt", 待: "市场复核", 创建人: "p_mkt" },
  { id: "pj_perm_vack", 待: "销售终验" },
  { id: "pj_perm_vfin", 待: "总管理终判" },
  { id: "pj_perm_vclaim", 待: "销售认领" },
];
/** 字典项：放回公海要选「回收原因」、判无效 / 终止要选「无效原因」，入参里写的「测试」必须是字典里启用的一项 */
export const 字典夹具 = [{ kind: "recycle", name: "测试" }, { kind: "invalid", name: "测试" }] as const;
/**
 * 交接类入口要一笔「待确认」的转让交接（B2-8h）：原负责人 = 发起人 = 销售（p_sales），接手人 = 经理（p_mgr），带单独一位夹具客户（不用共用的 c_perm：它在转让交接中会让 deleteCustomers 变 403）。
 * 确认 / 拒收只有接手人能做，撤回只有发起人或总管理能做，改接手人只有发起的负责人本人能做；每个入口只登记这一组入参
 */
export const 交接夹具 = { id: "ho_perm", 客户: "c_perm_ho", 发起: "p_sales", 接手: "p_mgr", 改给: "p_boss" } as const;
/** 审核两个入口要一笔「待审核」的转让交接（T-1752）：原负责人 = 销售（p_sales），审核人 = 经理（p_mgr），接手人 = 老板（p_boss），单独一位客户；只在这两个入口前后种 / 清 */
export const 审核夹具 = { id: "ho_perm_rv", 客户: "c_perm_rv", 发起: "p_sales", 审核: "p_mgr", 接手: "p_boss" } as const;
/**
 * 离职交接两笔（同一入口多组入参，让每组都走到权限判断）：离职成员是停用的账号，手填直属上级决定谁能处理；接手人 = 销售（p_sales）。
 * 上级 = 离职人直属上级是经理（p_mgr）、经理发起；别线 = 离职人直属上级是市场（p_mkt）、市场发起，经理不管 TA。
 * 两位离职成员只在登记过的入口调用前后存在（种 / 清夹具），不进共用基线
 */
export const 离职交接夹具 = {
  上级: { id: "ho_perm_off_up", 离职人: "p_off_up", 上级: "p_mgr", 接手: "p_sales" },
  别线: { id: "ho_perm_off_other", 离职人: "p_off_other", 上级: "p_mkt", 接手: "p_sales" },
} as const;
/** 分配公海要一位在客户公海里的客户（CustomerPool 行 + 原负责人销售（Customer 必填负责人）），分给销售（B2-8i）；每个入口只登记这一组入参 */
export const 公海夹具 = { 客户: "c_perm_pool", 分给: "p_mgr" } as const;
/** 删除申请（T-1025）：待申请 = 给「申请删除」用的干净客户；申请 = 销售（p_sales）对另一位客户交的一条待处理申请。只在删除申请、原因类别两类入口前后种 / 清 */
export const 删除夹具 = { 待申请: "c_perm_del", 已申请: "c_perm_delreq", 申请: "dr_perm" } as const;
/** 分错业务线（T-0435）：销售名下两位内贸客户各 1 个项目，一位没报过、一位在等确认 */
export const 错线夹具 = { 没报: "c_perm_lfx", 已报: "c_perm_lfxreq", 申请: "lfx_perm" } as const;
/** 原因类别（T-1041）：两个判无效项目，各一条「待确认」的重复线索归类；写原因的人一个是销售、一个是管理员自己 */
export const 类别原文 = "测试无效原因：和已有项目是同一个需求";
export const 类别夹具 = [
  { name: "销售写的", 项目: "pj_perm_rc", 写的人: "p_sales" },
  { name: "管理员自己写的", 项目: "pj_perm_rc_admin", 写的人: "p_a_s" },
] as const;
const 项 = 夹具.项目;
const 客 = 夹具.客户;
const P = "动作 actions/project-actions.ts#";
const PV = "动作 actions/project-verify-actions.ts#";
const PM = "动作 actions/project-member-actions.ts#";
const C = "动作 actions/customer-actions.ts#";
const D = "动作 actions/customer-detail-actions.ts#";
const CM = "动作 packs/finance/ui/projects/commission-actions.ts#";
const H = "动作 actions/handover-actions.ts#";
const R = "动作 app/(app)/projects/relate-actions.ts#";
const M = "动作 actions/merge-actions.ts#";
const PL = "动作 app/(app)/customers/pool-actions.ts#";
const L = "动作 actions/lead-assign-actions.ts#";
const DR = "动作 actions/delete-request-actions.ts#";
const PN = "动作 actions/project-process-actions.ts#";
const RC = "动作 actions/reason-class-actions.ts#";
const LF = "动作 actions/line-fix-actions.ts#";
const 分错线开 = { [`${能力键前缀}${能力表.分错业务线}`]: true };
const 删除申请开 = { [`${能力键前缀}${能力表.删除申请}`]: true };
const 原因填写开 = { [`${能力键前缀}${能力表.原因填写}`]: true };
const 类别用例 = (...改成: string[]) => 类别夹具.map((c) => ({ name: c.name, args: [{ 来源: "判无效", sourceId: c.项目, hash: 指纹(类别原文) }, ...改成] }));

/** 财务板块的入口（T-1056）：开关全开才走得到权限判断；变更、申请各种一条（发起人 = 销售） */
export const 财务夹具 = { 变更: "cc_perm", 申请: "ir_perm", 发货: "sh_perm" } as const;
const 财务开 = Object.fromEntries(["finance-mgmt", "finance-board", "finance-proof", "multi-contract"].map((k) => [能力键前缀 + k, true]));
const 财 = (...args: unknown[]): 入参条目 => ({ args, settings: 财务开 });
const FC = "动作 packs/finance/ui/projects/id/finance/contract-change-actions.ts#";
const FI = "动作 packs/finance/ui/projects/id/finance/invoice-ask-actions.ts#";
const FP = "动作 packs/finance/ui/projects/id/finance/price-actions.ts#";
const FR = "动作 packs/finance/ui/projects/id/finance/refund-actions.ts#";
const FS = "动作 packs/finance/ui/projects/id/finance/shipment-actions.ts#";
const 单号 = 财务夹具.发货;
const 发货单 = { expectedDay: "不填", method: "叫车", content: "测试", receiverName: "测试", receiverPhone: "测试", address: "测试" };
const PF = "动作 packs/finance/ui/projects/id/finance/platform-actions.ts#";

/**
 * 解除回收暂停：被暂停的人要靠设置现造（上限 1 次 + 一条已发生的超时回收事件），谁能解除按直属上级判。
 * 时刻用 Unix 起点（不写日历日期、不随当前时间变，指纹稳定）；解除表每组清空，免得上一组放行后把人解除了。
 */
const 起点 = new Date(0).toISOString();
const 暂停设置 = (谁: string): Record<string, unknown> => ({
  [回收上限key]: { 超时: 1, 沉睡: null, 能自领公海: false, 启用于: 起点 },
  [回收事件key]: [{ userId: 谁, 种: "超时", 对象: `perm:${谁}`, at: new Date(1000).toISOString() }],
  [回收解除key]: {},
});

/**
 * 入口条目的三种写法（C-2 机制，老写法照旧）：
 *   [参数...]                                    旧：一组入参
 *   { args, settings }                           入参 + 跑这个入口前临时写的设置 { Setting.key: 值 }（调前写、调完还原，别的入口不受影响）
 *   { cases: [{ name, args, settings? }], settings? }  一个入口多组入参：expected.json 里该入口的格按 name 分（"用例": { name: { 身份: 格 } }），
 *                                                   生成文件同样按 name 分；entry 级 settings 对每个 case 生效，case 自己的 settings 同 key 覆盖
 * 400 格的「注」：只在 matrix.generated.json 里手写 "400注": { 身份: 文字 }（有用例的写在 "用例" 里该 case 下）；
 * 重新生成时保留已有的注（格子不再是 400 就丢掉），--check 不比注。
 * 设置值直接写 JS 值（会 JSON.stringify 存进 Setting）；键用 规则.xxx.key，别写死字符串。
 */
export type 入参用例 = { name: string; args: unknown[]; settings?: Record<string, unknown> };
export type 入参条目 = unknown[] | { args?: unknown[]; settings?: Record<string, unknown>; cases?: 入参用例[] };

export const 入参表: Record<string, 入参条目> = {
  // 待办右侧面板（只读）和改验收日期：财务开关开着才走得到权限判断；日期用固定的过去日
  "动作 packs/finance/ui/invoicing/board/todo-detail-actions.ts#读待办详情Action": 财("到账", "perm_none"),
  "动作 packs/finance/ui/invoicing/board/pending-judge-actions.ts#读老订单提成待定Action": 财(1),
  "动作 packs/finance/ui/invoicing/board/pending-judge-actions.ts#批量判项目提成待判定": 财(["perm_none"], "线下"),
  "动作 packs/finance/ui/projects/id/finance/accept-day-actions.ts#改验收日期Action": 财(项, "2000-01-03"),
  "动作 packs/finance/ui/shipping/stop-actions.ts#知道停下了动作": ["ntc_none"],
  [`${FS}需要发货动作`]: 财(项, 发货单),
  [`${FS}只存货动作`]: 财(项, { content: "测试", address: "测试" }),
  ["动作 packs/finance/ui/projects/id/finance/contract-extra-actions.ts#设无定金Action"]: 财(项, true),
  ["动作 packs/finance/ui/projects/id/finance/contract-extra-actions.ts#确认订单Action"]: 财(项, { amount: 1, currency: "CNY", 看到的: "" }),
  ["动作 packs/finance/ui/projects/id/finance/contract-extra-actions.ts#退回订单确认Action"]: 财(项, "测试", ""),
  ["动作 packs/finance/ui/projects/id/finance/contract-extra-actions.ts#请重传合同Action"]: 财(项, "测试"),
  [`${FR}发起退款Action`]: 财(项, { paymentId: "pay_perm", amount: 1, currency: "CNY", reason: "测试" }),
  [`${FR}退回退款Action`]: 财("rf_perm", "测试"),
  [`${FR}撤回退款Action`]: 财("rf_perm"),
  [`${FR}确认取消Action`]: 财(项, {}),
  [`${FR}改留下金额Action`]: 财(项, { keep: 1 }),
  ["动作 packs/finance/ui/projects/id/finance/stage-actions.ts#存付款阶段Action"]: 财(项, [{ name: "定金", percent: 100, triggerEvent: "发货" }]),
  ["动作 packs/finance/ui/projects/id/finance/stage-actions.ts#改冲抵Action"]: 财("pay_perm", []),
  ["动作 packs/finance/ui/invoicing/board/order-no-actions.ts#存销售订单号Action"]: 财(项, "测试单号", ""),
  [`${FS}改发货申请动作`]: 财(项, 单号, 发货单),
  [`${FS}再提发货动作`]: 财(项, 单号),
  [`${FS}改完再提动作`]: 财(项, 单号, 发货单),
  [`${FS}撤回发货动作`]: 财(项, 单号, "测试"),
  [`${FS}财务撤回放行动作`]: 财(项, 单号, "测试"),
  [`${FS}取消发货动作`]: 财(项, 单号, "测试"),
  [`${FS}请代办动作`]: 财(项, 单号),
  [`${FS}填自提时间动作`]: 财(项, 单号, { pickupAt: "不填" }),
  [`${FS}签收动作`]: 财(项, 单号),
  [`${FS}撤销已签收动作`]: 财(项, 单号, "编造原因"),
  [`${FS}货已备好动作`]: 财(单号, ""),
  [`${FS}改备货状态动作`]: 财(单号, "生产中"),
  [`${FS}撤销备好动作`]: 财(单号, ""),
  [`${FS}安排发车动作`]: 财(单号, { pickupAt: "不填" }),
  [`${FS}点已发货动作`]: 财(单号, {}),
  [`${FS}撤销已发货动作`]: 财(单号),
  [`${FS}客户退回动作`]: 财(项, 单号, "编造原因"),
  [`${FS}放行摆数动作`]: 财(项),
  [`${FS}放行发货动作`]: 财(项, 单号, { verdict: "同意" }),
  [`${FS}批量放行动作`]: 财([{ id: 单号, version: "" }]),
  [`${FS}开通前已发货动作`]: 财(项),
  [`${FS}批量开通前已发货动作`]: 财([项]),
  [`${FS}退回开通前已发货动作`]: 财(项, "测试"),
  [`${FC}发起变更Action`]: 财(项, { kind: "补充协议", amount: 1, currency: "CNY", reason: "测试" }),
  [`${FC}撤回变更Action`]: 财(项, 财务夹具.变更, "待审"),
  [`${FC}审变更Action`]: 财(项, 财务夹具.变更, { 同意: true, 看到的: "待审" }),
  [`${FI}存开票意向Action`]: 财(项, "要票"),
  [`${FI}提开票申请Action`]: 财(项, { title: "测试抬头", invoiceKind: "普票", amount: 1, currency: "CNY" }),
  [`${FI}撤回开票申请Action`]: 财(项, 财务夹具.申请),
  [`${FI}退回开票申请Action`]: 财(项, 财务夹具.申请, "测试"),
  ["动作 packs/finance/ui/projects/id/finance/pay-part-actions.ts#改回款归属"]: 财("无此回款", "新加的"),
  [`${PF}读平台单Action`]: 财(项),
  [`${PF}读平台总账Action`]: 财(),
  [`${PF}标平台单Action`]: { settings: 财务开, cases: [{ name: "标上", args: [项, true] }, { name: "取消标记", args: [项, false] }] },
  [`${PF}填订单金额Action`]: 财(项, { amount: 1, currency: "CNY" }),
  [`${PF}确认平台单取消Action`]: 财(项, { keep: null }),
  [`${PF}改平台单留下金额Action`]: 财(项, { keep: null }),
  [`${PF}建批次Action`]: 财({ platform: "测试平台", currency: "CNY", projectIds: [项] }),
  [`${PF}加订单Action`]: 财("无此批次", [项]),
  [`${PF}填开票Action`]: 财("无此批次", 1),
  [`${PF}填优惠Action`]: 财("无此批次", { amount: 1 }),
  [`${PF}确认优惠Action`]: 财("无此批次", 1),
  [`${PF}填退货Action`]: 财("无此批次", 项, 1),
  [`${PF}确认退货Action`]: 财("无此批次", 项, 1),
  // 到账日期只要认得出就行，用 Unix 起点那天（不写日历日期）
  [`${PF}登记到账Action`]: { settings: 财务开, args: ["无此批次", { amount: 1, currency: "CNY", paidAt: 起点.slice(0, 10) }] },
  [`${PF}确认到账Action`]: 财("无此到账"),
  [`${PF}作废到账Action`]: 财("无此到账", "测试"),
  [`${PF}结清批次Action`]: 财("无此批次"),
  [`${PF}作废批次Action`]: 财("无此批次", "测试"),
  ["动作 packs/finance/ui/projects/id/finance/surplus-actions.ts#转抵多收"]: 财(项, "CNY"),
  ["动作 packs/finance/ui/projects/id/finance/refund-actions.ts#确认退款"]: 财("夹具里没有这张单"),
  ["动作 packs/finance/ui/projects/id/finance/refund-actions.ts#作废退款单"]: 财("夹具里没有这张单", "不退了"),
  ["动作 packs/finance/ui/projects/id/finance/refund-actions.ts#撤销退款确认"]: 财("夹具里没有这张单", "记错了"),
  [`${FP}读建议价Action`]: 财(项),
  [`${FP}读请财务填Action`]: 财(项),
  [`${FP}请财务填Action`]: 财(项),
  [`${FP}存建议价Action`]: 财(项, { price: 100, currency: "CNY", quotedBy: "测试" }),
  [`${FP}存比价汇率Action`]: 财(项, [{ 币种: "USD", 率: 7, 原: null }]),
  "动作 packs/finance/ui/settings/finance-gate-actions.ts#设低价办法动作": 财("一律不能低于"),
  "动作 packs/finance/ui/settings/finance-gate-actions.ts#设提醒天数Action": 财("到期", 7),
  "动作 app/(app)/settings/tenure-actions.ts#改入职日期Action": ["perm_none", "2000-01-03"],
  "动作 app/(app)/settings/tenure-actions.ts#就用恢复那天Action": ["perm_none"],
  "动作 actions/finance-people-actions.ts#设指定人": 财("生产", []),
  /* 项目进程（T-0727）：记 = 谁能在这个项目记沟通；改 = 只给记的人（夹具那条是销售记的） */
  [`${PN}记项目进程Action`]: [夹具.项目, { kind: "下一步", content: "测试" }],
  [`${PN}改项目进程Action`]: [夹具.进程, "改过的结论"],
  /* 沟通须有联系人（T-0727）：AI 提议卡确认前问「会记成哪种」，只读 */
  ["动作 lib/enterprise/follow-contact-actions.ts#读联系人闸"]: [客, "PHONE"],
  /* 分配时回复时间那格的灰字（T-1145）：只读 */
  ["动作 lib/enterprise/assign-reply-hint-actions.ts#读分配回复提示"]: [{ ownerId: "p_sales" }],
  [`${P}放回项目公海`]: ["pj_perm_pool", "测试"],
  ["动作 app/(app)/projects/bulk-release-actions.ts#批量项目退回预告"]: [["pj_perm_pool"]],
  ["动作 app/(app)/projects/bulk-release-actions.ts#批量放回项目公海"]: [["pj_perm_pool"], "测试"],
  ["动作 app/(app)/projects/bulk-transfer-actions.ts#取批量接手置灰"]: [["pj_perm_pool"]],
  ["动作 app/(app)/projects/project-handover-actions.ts#发起项目移交"]: [["pj_perm_pool"], "u_perm_sales2", { pj_perm_pool: "u_perm_sales" }],
  ["动作 app/(app)/projects/bulk-transfer-actions.ts#批量转让项目"]: [["pj_perm_pool"], "u_perm_sales2"],
  "动作 app/(app)/projects/ai-level-actions.ts#改放权档Action": [项, "每步都问"],
  [`${P}终止项目进程`]: [项, { 无效原因: "测试" }],
  ["动作 actions/project-edit-actions.ts#编辑项目"]: [项, { name: "测试改名" }],
  [`${PM}加项目组员`]: [项, "p_mkt"],
  [`${PV}判MQLAction`]: ["pj_perm_v0", true],
  // 市场复核只登记一组入参：选「创建人是市场」那组（P-线索-03 真实场景，市场该放行）；创建人是销售的 pj_perm_vrev 留给撤回验证
  [`${PV}市场复核Action`]: ["pj_perm_vrev_mkt", true],
  [`${PV}销售终验Action`]: ["pj_perm_vack", true],
  [`${PV}总管理终判Action`]: ["pj_perm_vfin", true],
  [`${PV}销售认领Action`]: ["pj_perm_vclaim", true],
  [`${PV}撤回验证Action`]: ["pj_perm_vrev"],
  [`${CM}存项目底价`]: [项, 100],
  ["动作 packs/finance/ui/projects/commission-formula-actions.ts#存提成公式"]: [{}],
  ["动作 packs/finance/ui/projects/commission-formula-actions.ts#读公式试算"]: ["p_sales"],
  ["动作 packs/finance/ui/projects/commission-formula-actions.ts#公式没固定名单"]: ["p_sales"],
  [`${P}补填项目底价`]: [项, 100, "CNY"],
  [`${R}加关联客户Action`]: [项, 关联客户夹具.加, []],
  [`${R}解除关联客户Action`]: [项, 关联客户夹具.解],
  [`${C}deleteCustomers`]: [[客]],
  [`${LF}能报分错线Action`]: { args: [错线夹具.没报], settings: 分错线开 },
  [`${LF}提交分错线Action`]: { args: [错线夹具.没报, "客户主要做出口，应该归外贸来跟"], settings: 分错线开 },
  [`${LF}撤回分错线Action`]: { args: [错线夹具.申请], settings: 分错线开 },
  [`${LF}同意分错线Action`]: { args: [错线夹具.申请], settings: 分错线开 },
  [`${LF}退回分错线Action`]: { args: [错线夹具.申请, "测试退回"], settings: 分错线开 },
  // 删除申请（T-1025）：开关开着、库里有一条销售交的待处理申请（夹具见 删除夹具），同意 / 拒绝 / 撤回才分得出身份
  [`${DR}申请删除`]: { args: ["customer", [删除夹具.待申请], "测试客户重复建了两次需要删掉一个"], settings: 删除申请开 },
  [`${DR}撤回我的删除申请`]: { args: [删除夹具.申请], settings: 删除申请开 },
  [`${DR}同意删除`]: { args: [[删除夹具.申请]], settings: 删除申请开 },
  [`${DR}拒绝删除`]: { args: [[删除夹具.申请], "测试拒绝"], settings: 删除申请开 },
  // 手填原因的类别（T-1041）：写的人不能定自己的，系统管理员除外
  [`${RC}改原因类别`]: { cases: 类别用例("测试"), settings: 原因填写开 },
  [`${RC}确认重复线索`]: { cases: 类别用例(), settings: 原因填写开 },
  [`${C}patchCustomer`]: [客, "name", "测试改名"],
  [`${C}patchCustomerRegion`]: [客, { province: "测试省" }],
  // 确认交接只登记申请移交这一组：离职交接那两笔接手人（销售）真放行后进「离职确认」事务，测试库单连接下事务内读库卡到 30 秒回滚，5 秒超时；权限门（只有接手人）两种交接是同一句，不另补
  [`${H}确认交接`]: [交接夹具.id],
  [`动作 app/(app)/customers/handover-review-actions.ts#审核通过交接`]: [审核夹具.id, 审核夹具.接手],
  [`动作 app/(app)/customers/handover-review-actions.ts#审核驳回交接`]: [审核夹具.id, "测试原因", 审核夹具.接手],
  [`${H}拒收交接`]: {
    cases: [
      { name: "本人发起的申请移交", args: [交接夹具.id, "测试原因"] },
      { name: "离职交接直属上级发起", args: [离职交接夹具.上级.id, "测试原因"] },
      { name: "离职交接别线上级发起", args: [离职交接夹具.别线.id, "测试原因"] },
    ],
  },
  "动作 app/(app)/customers/handover-gone-actions.ts#最近移交结局": [],
  [`${H}撤回交接`]: {
    cases: [
      { name: "本人发起的申请移交", args: [交接夹具.id] },
      { name: "离职交接直属上级发起", args: [离职交接夹具.上级.id] },
      { name: "离职交接别线上级发起", args: [离职交接夹具.别线.id] },
    ],
  },
  [`${H}改接手人`]: {
    cases: [
      { name: "本人发起的申请移交", args: [交接夹具.id, 交接夹具.改给] },
      { name: "离职交接直属上级发起", args: [离职交接夹具.上级.id, 交接夹具.改给] },
      { name: "离职交接别线上级发起", args: [离职交接夹具.别线.id, 交接夹具.改给] },
    ],
  },
  // 给项目换客户：项目 pj_perm 从 c_perm 换到另一位同负责人的客户（销售本人名下两位客户之间换，P-转-01 的本人范围）
  [`${M}给项目换客户`]: [项, 关联客户夹具.加],
  // 第二个参数是勾选的客户编号（T-0842）：要字符串数组，塞空表单会先报「导出参数无效」，走不到权限以外的那一步
  "动作 app/(app)/customers/pick-actions.ts#取离职交接数": [[夹具.客户]],
  "动作 app/(app)/customers/export-action.ts#开始完整导出": [{}, [客]],
  [`${PL}分配公海`]: [[公海夹具.客户], 公海夹具.分给],
  // 离职交接跨线预看（T-1752）：传一位在职的人当「离职的人」，各角色都该挡，不露客户名
  "动作 app/(app)/projects/handover/cross-line-preview.ts#交接跨线预看": ["p_sales", "p_mgr", { 客户: 夹具.客户 }],
  "动作 app/(app)/projects/handover/cross-line-preview.ts#交接平均预看": ["p_sales", ["p_mgr"]],
  // 只读：不存在的沟通 id，过了登录门一律回 { 话: null }
  "动作 app/(app)/settings/exempt-actions.ts#设豁免次数": [2, 1],
  "动作 app/(app)/settings/no-reach-actions.ts#设顺延次数": [3, 2],
  "动作 app/(app)/settings/quiet-actions.ts#设免打扰时段": [{ 起: 23, 止: 7 }, { 起: 22, 止: 8.5 }],
  // 有直属上级（销售 p_sales 的上级 = 经理 p_mgr）：只有经理放行；没有直属上级（老板 p_boss）：只有系统管理员放行
  [`${L}解除回收暂停动作`]: {
    cases: [
      { name: "有直属上级的人被暂停", args: ["p_sales"], settings: 暂停设置("p_sales") },
      { name: "没有直属上级的人被暂停", args: ["p_boss"], settings: 暂停设置("p_boss") },
    ],
  },
  [`${D}deleteContact`]: [夹具.联系人],
  // 0400 补参（12-07）：原先空参数在参数校验 / 查不到行就 400，给了夹具里的联系人 / 客户才走到权限判断
  [`${D}detachContact`]: [夹具.联系人],
  [`${D}undoDetachContact`]: [夹具.联系人, false],
  [`${R}加关联联系人Action`]: [项, 夹具.联系人],
  [`${R}解除关联联系人Action`]: [项, 夹具.联系人],
  [`${R}改客户身份Action`]: [项, 关联客户夹具.解, ["业主方"]], // 原值是 null，传 null 会在 relate.ts:133 判「没变」提前成功（假放行）；换成字典里的真项目身份才走到权限门
  [`${D}deleteTask`]: [夹具.待办],
  "动作 actions/todo-project-actions.ts#待办项目选项": [客],
  "动作 actions/task-actions.ts#toggleTask": [夹具.待办, true],
  [`${D}saveContact`]: [{ name: "测试联系人", customerId: 客, isPrimary: false }],
  // 示范（C-2）：一个入口三组入参。新建 / 编辑待办是 cases；第三组还带 settings，临时关掉「按组织看客户」再新建，看关着时谁能存
  [`${D}saveTask`]: {
    cases: [
      { name: "新建待办", args: [{ customerId: 客, title: "测试待办" }] },
      { name: "编辑待办", args: [{ id: 夹具.待办, customerId: 客, title: "测试待办改" }] },
      { name: "关按组织看客户时新建", args: [{ customerId: 客, title: "测试待办" }], settings: { [规则.按组织看客户.key]: false } },
    ],
  },
  // 打法（T-0670）：开关默认关；夹具里没有打法，送审等几个走到「没有这一版」为止
  "动作 packs/coach/ui/playbook-actions.ts#存打法草稿": [{ 层: "教练", 标题: "测试打法", 业务线: null, 阶段: null, 信号: "", 怎么判断: "", 怎么说: "先问用量", 不许说: "" }],
  "动作 packs/coach/ui/playbook-actions.ts#送审打法": ["x"],
  "动作 packs/coach/ui/playbook-actions.ts#撤回打法": ["x"],
  "动作 packs/coach/ui/playbook-actions.ts#审过打法": ["x", "x"],
  "动作 packs/coach/ui/playbook-actions.ts#退回打法": ["x", "x", "改一下"],
  "动作 packs/coach/ui/playbook-actions.ts#打法打分": ["x", "x", "把关人", 95, ""],
  "动作 packs/coach/ui/playbook-actions.ts#打法退回到某版": ["x", 1],
  "动作 packs/coach/ui/playbook-actions.ts#列打法": [],
  "动作 packs/coach/ui/playbook-actions.ts#选教练打法": [""],
  "动作 app/(app)/projects/change-company-actions.ts#查能换公司": ["x", { 类型: "手机号", 值: "13800000001" }],
};
