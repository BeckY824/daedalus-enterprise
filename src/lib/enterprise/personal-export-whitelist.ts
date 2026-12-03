/**
 * 个人资产导出白名单（二阶段 2.3，写死）。
 *
 * 账号停用前，本人可导出「我的复盘笔记、AI 对话、能力卡」。不含客户、联系方式、沟通原文。
 * 规矩：
 * - 只有这里列出的表、列能导出；表里新加的列默认不导出，要导出得改这份并过审。
 * - 凡含客户名、手机号、联系方式、沟通原文的列一律不进（见下面「明确排除」，有守卫用例钉死）。
 * - 导出函数只按这里取列，不读 steps / refs（工具调用轨迹、涉及的记录，里面是客户记录）。
 */

export type 白名单表 = {
  /** 导出里的名字 */
  名称: string;
  /** Prisma 模型名；null = 库里还没有这张表 */
  模型: string | null;
  /** 没有表时的说明 */
  待建说明?: string;
  /** 可导出的列（只许本表自己的列） */
  列: readonly string[];
};

export const 个人资产白名单: Readonly<Record<"AI对话" | "AI消息" | "复盘笔记" | "能力卡", 白名单表>> = {
  AI对话: {
    名称: "AI对话",
    模型: "AiConversation",
    // ownerId 只用来筛「本人」，不导出；projectId 指向别的表，不导出
    列: ["id", "title", "scope", "pinnedAt", "archivedAt", "lastAskedAt", "createdAt"],
  },
  AI消息: {
    名称: "AI消息",
    模型: "AiMessage",
    // steps（工具调用轨迹）、refs（涉及的记录）不进：里面是客户记录
    列: ["id", "conversationId", "role", "text", "model", "createdAt"],
  },
  复盘笔记: {
    名称: "复盘笔记",
    模型: null,
    待建说明: "库里还没有「个人复盘笔记」这张表（EntCoachTopic 是教练对项目的点评，不是个人笔记，不进）；表建好后在这里补列并过审",
    列: [],
  },
  能力卡: {
    名称: "能力卡",
    模型: null,
    待建说明: "待 6.1 建（五项能力评估卡，得分按月存）；表建好后在这里补列并过审",
    列: [],
  },
} as const;

/** 明确排除的列（守卫用例断言它们不在白名单里） */
export const 明确排除的列: ReadonlyArray<{ 表: string; 列: string; 原因: string }> = [
  { 表: "AiConversation", 列: "ownerId", 原因: "只用来筛本人" },
  { 表: "AiConversation", 列: "projectId", 原因: "指向别的表" },
  { 表: "AiMessage", 列: "steps", 原因: "工具调用轨迹，含客户记录" },
  { 表: "AiMessage", 列: "refs", 原因: "涉及到的记录，含客户" },
  { 表: "EntCoachRecording", 列: "transcript", 原因: "沟通原文" },
  { 表: "FollowUp", 列: "content", 原因: "沟通原文" },
  { 表: "FollowUpSource", 列: "*", 原因: "粘贴的聊天记录原文" },
  { 表: "Customer", 列: "*", 原因: "客户" },
  { 表: "Contact", 列: "*", 原因: "联系人、联系方式" },
  { 表: "ContactMethod", 列: "*", 原因: "联系方式" },
];

/** 白名单里不许出现的列名片段（兜底，防以后有人把客户 / 联系方式列加进来） */
export const 禁用列名片段 = ["customer", "phone", "mobile", "email", "wechat", "contact", "steps", "refs", "transcript", "source", "content"] as const;

/** 敏感词里要剔除的占位词（库里 wechat / 联系方式值常填这些，不剔会把对话里所有普通词隐去）。比较时忽略大小写 */
export const 占位词 = ["暂无", "未知", "无", "没有", "未填", "未填写", "待补", "待定", "不详", "n/a", "na", "null", "none", "-", "--", "—", "——"] as const;
