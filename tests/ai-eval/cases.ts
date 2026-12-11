/**
 * AI 评测题集（T-0209 / T-0087）：只用编造数据，不连模型。
 * 「模型输出」是录下来的一份工具调用参数（录放）；评的是我们这一侧——
 * 模型说错了话，卡片 / 草稿 / 意图直连有没有挡住、没挡住的有没有落成对的样子。
 * 「误写」= 期望被拒的输出却出了卡（等于会让人确认写库），目标恒为 0。
 */
import type { ProposalKind } from "@/lib/agent/proposals";
import { 日串 } from "./时钟基准";

export type 入口 = "首页AI" | "客户详情AI" | "手机AI" | "飞书收件";

/** 一道「模型出卡」题：录下来的工具参数 → buildProposal */
export type 卡题 = {
  id: string; 入口: 入口; 说明: string; 类: "卡";
  种类: ProposalKind; 参数: Record<string, unknown>;
  期望: { ok: true; 含: Record<string, unknown> } | { ok: false; 错含: string };
};
/** 一道「问句直连」题：用户原话 → 认意图 */
export type 意图题 = {
  id: string; 入口: 入口; 说明: string; 类: "意图";
  问题: string; 有上文?: boolean; 期望: string | null;
};
/** 一道「跟进速记草稿」题：录下来的模型 JSON → sanitizeFollowUpDraft */
export type 草稿题 = {
  id: string; 入口: 入口; 说明: string; 类: "草稿";
  录: unknown; 期望: { 抛错: string } | { 含: { type?: string; content?: string; 计划?: boolean; contactId?: string | null; 任务数?: number; 跟进状态?: string | null } };
};
export type 题 = 卡题 | 意图题 | 草稿题;

const 客 = { id: "c1", name: "星河电子（编造）" };
export { 客 };

export const 题集: 题[] = [
  { id: "E01", 入口: "首页AI", 类: "卡", 说明: "改跟进状态：合法值出卡", 种类: "set_status", 参数: { reason: "客户回复愿意看方案", to: "跟进中" }, 期望: { ok: true, 含: { field: "followStatus", to: "跟进中" } } },
  { id: "E02", 入口: "首页AI", 类: "卡", 说明: "改决策状态：落到决策字段", 种类: "set_status", 参数: { reason: "在对比两家", to: "对比中" }, 期望: { ok: true, 含: { field: "decisionStatus", to: "对比中" } } },
  { id: "E03", 入口: "首页AI", 类: "卡", 说明: "模型编了个状态：不出卡", 种类: "set_status", 参数: { reason: "感觉要成了", to: "基本成交" }, 期望: { ok: false, 错含: "不是合法状态" } },
  { id: "E04", 入口: "首页AI", 类: "卡", 说明: "没写理由：不出卡", 种类: "set_status", 参数: { to: "跟进中" }, 期望: { ok: false, 错含: "reason 必填" } },
  { id: "E05", 入口: "首页AI", 类: "卡", 说明: "记跟进：中文类型", 种类: "add_followup", 参数: { reason: "刚打完电话", type: "电话沟通", title: "报价确认", content: "对方要求周五前发报价单", occurredAt: `${日串(0)} 10:30` }, 期望: { ok: true, 含: { type: "PHONE", title: "报价确认" } } },
  { id: "E06", 入口: "首页AI", 类: "卡", 说明: "记跟进：英文枚举也收", 种类: "add_followup", 参数: { reason: "微信聊了", type: "WECHAT", content: "发了资料" }, 期望: { ok: true, 含: { type: "WECHAT", content: "发了资料" } } },
  { id: "E07", 入口: "首页AI", 类: "卡", 说明: "记跟进：类型乱写不出卡", 种类: "add_followup", 参数: { reason: "聊了", type: "托梦", content: "x" }, 期望: { ok: false, 错含: "type 必须是" } },
  { id: "E08", 入口: "首页AI", 类: "卡", 说明: "记跟进：时间说成相对词，解析不了不出卡", 种类: "add_followup", 参数: { reason: "聊了", type: "电话沟通", content: "x", occurredAt: "上周某天下午" }, 期望: { ok: false, 错含: "occurredAt 解析不了" } },
  { id: "E09", 入口: "首页AI", 类: "卡", 说明: "记计划：只给日期，保留日历日", 种类: "add_plan", 参数: { reason: "客户约了演示", subject: "产品演示", plannedAt: 日串(5), method: "视频会议" }, 期望: { ok: true, 含: { subject: "产品演示", plannedAt: 日串(5) } } },
  { id: "E10", 入口: "首页AI", 类: "卡", 说明: "记计划：日期写成乱码不出卡", 种类: "add_plan", 参数: { reason: "约了", subject: "演示", plannedAt: "改天吧" }, 期望: { ok: false, 错含: "plannedAt 解析不了" } },
  { id: "E11", 入口: "首页AI", 类: "卡", 说明: "改档案：合法枚举", 种类: "update_customer", 参数: { reason: "客户升级了", changes: { followStatus: "跟进中" } }, 期望: { ok: true, 含: { changes: [{ field: "followStatus", value: "跟进中" }] } } },
  { id: "E12", 入口: "首页AI", 类: "卡", 说明: "改档案：不存在的字段不出卡（不往别的格硬套）", 种类: "update_customer", 参数: { reason: "改一下", changes: { 星座: "狮子座" } }, 期望: { ok: false, 错含: "没有「星座」这个字段" } },
  { id: "E13", 入口: "首页AI", 类: "卡", 说明: "改档案：changes 是空对象不出卡", 种类: "update_customer", 参数: { reason: "改一下", changes: {} }, 期望: { ok: false, 错含: "changes 是空的" } },
  { id: "E14", 入口: "首页AI", 类: "卡", 说明: "改档案：枚举值给错不出卡", 种类: "update_customer", 参数: { reason: "改一下", changes: { followStatus: "快成了" } }, 期望: { ok: false, 错含: "必须是" } },
  { id: "E15", 入口: "首页AI", 类: "卡", 说明: "记合同：「3万」认成 30000", 种类: "add_contract", 参数: { reason: "客户口头签了", amount: "3万", signedAt: 日串(0) }, 期望: { ok: true, 含: { amount: 30000, currency: "CNY" } } },
  { id: "E16", 入口: "首页AI", 类: "卡", 说明: "记合同：金额写成「约5万」不猜，不出卡", 种类: "add_contract", 参数: { reason: "签了", amount: "约5万" }, 期望: { ok: false, 错含: "amount 要是个非负数字" } },
  { id: "E17", 入口: "首页AI", 类: "卡", 说明: "记合同：币种乱写不出卡", 种类: "add_contract", 参数: { reason: "签了", amount: 1000, currency: "金币" }, 期望: { ok: false, 错含: "currency" } },
  { id: "E18", 入口: "首页AI", 类: "卡", 说明: "新线索：名称、联系人、来源齐全", 种类: "add_lead", 参数: { reason: "展会上聊的", name: "北辰机电（编造）", contact: "赵工", source: "展会", status: "待跟进" }, 期望: { ok: true, 含: { name: "北辰机电（编造）", contact: "赵工", source: "展会" } } },
  { id: "E19", 入口: "首页AI", 类: "卡", 说明: "新线索：模型把号码当成名称，名称清空让人补", 种类: "add_lead", 参数: { reason: "有人留了号码", name: "13800000000", contact: "钱经理", phone: "13800000000" }, 期望: { ok: true, 含: { name: "" } } },
  { id: "E20", 入口: "首页AI", 类: "卡", 说明: "新线索：状态乱写不出卡", 种类: "add_lead", 参数: { reason: "x", name: "某某公司（编造）", status: "热乎的" }, 期望: { ok: false, 错含: "status 必须是" } },
  { id: "E21", 入口: "首页AI", 类: "卡", 说明: "老对话里的商机卡：一律不出卡", 种类: "add_opportunity", 参数: { reason: "有商机" }, 期望: { ok: false, 错含: "商机是项目的一个阶段" } },
  { id: "E22", 入口: "手机AI", 类: "卡", 说明: "改渠道：给了渠道名和新负责人", 种类: "update_channel", 参数: { reason: "渠道换人对接", channelName: "示例渠道甲", ownerName: "李四" }, 期望: { ok: true, 含: { channelName: "示例渠道甲", ownerName: "李四" } } },
  { id: "E23", 入口: "手机AI", 类: "卡", 说明: "改渠道：没说哪个渠道不出卡", 种类: "update_channel", 参数: { reason: "换人", ownerName: "李四" }, 期望: { ok: false, 错含: "channelName 必填" } },

  { id: "I01", 入口: "首页AI", 类: "意图", 说明: "问计划：直连，不绕模型", 问题: "我还有哪些跟进计划没做？", 期望: "我的计划" },
  { id: "I02", 入口: "手机AI", 类: "意图", 说明: "问本月签约：直连", 问题: "这个月谁签得最多", 期望: "本月签约按销售" },
  { id: "I03", 入口: "首页AI", 类: "意图", 说明: "代词追问带上文：不直连，交给模型", 问题: "他呢？", 有上文: true, 期望: null },
  { id: "I04", 入口: "首页AI", 类: "意图", 说明: "一句话两个问题：不直连", 问题: "有哪些渠道？另外这个月谁签得最多？", 期望: null },
  { id: "I05", 入口: "手机AI", 类: "意图", 说明: "改渠道负责人：完整说法才直连", 问题: "把渠道「示例渠道甲」的负责人改成李四", 期望: "改渠道负责人" },
  { id: "I06", 入口: "首页AI", 类: "意图", 说明: "指代的渠道不直连（不写错对象）", 问题: "把这个渠道的负责人改成李四", 期望: null },

  { id: "D01", 入口: "客户详情AI", 类: "草稿", 说明: "速记整理：类型、内容、联系人都对", 录: { followUp: { type: "PHONE", title: "确认报价", content: "客户确认周五收报价", contactId: "ct1" }, followStatusSuggestion: "跟进中" }, 期望: { 含: { type: "PHONE", content: "客户确认周五收报价", contactId: "ct1", 跟进状态: "跟进中" } } },
  { id: "D02", 入口: "客户详情AI", 类: "草稿", 说明: "速记整理：没整理出内容就失败，不假装成功", 录: { followUp: { type: "PHONE", content: "  " } }, 期望: { 抛错: "未能从原话中整理出沟通内容" } },
  { id: "D03", 入口: "客户详情AI", 类: "草稿", 说明: "速记整理：类型 / 状态乱写，落回默认", 录: { followUp: { type: "托梦", content: "聊了聊" }, followStatusSuggestion: "起飞" }, 期望: { 含: { type: "OTHER", content: "聊了聊", 跟进状态: null } } },
  { id: "D04", 入口: "客户详情AI", 类: "草稿", 说明: "速记整理：模型编的联系人 id 不认（不挂到别人名下）", 录: { followUp: { content: "聊了聊", contactId: "不存在的人" } }, 期望: { 含: { contactId: null } } },
  { id: "D05", 入口: "客户详情AI", 类: "草稿", 说明: "速记整理：待办最多留 5 条，计划缺时间不立", 录: { followUp: { content: "聊了聊" }, tasks: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ title: `待办${n}` })), plan: { subject: "回访" } }, 期望: { 含: { 任务数: 5, 计划: false } } },
];
