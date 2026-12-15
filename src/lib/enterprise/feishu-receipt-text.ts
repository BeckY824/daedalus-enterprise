/**
 * 飞书转发聊天 → 回给发送人的回执文案（集中放这里，以后只改这一处）。
 * 不含客户名以外的任何业务数据；客户名、项目名由调用方按发送人的可见 / 脱敏规则取好再传进来。
 */
export const 回执标题 = "CRM 回执";

export const 回执已写入 = (客户名: string, 项目名: string | null): string =>
  `已记到「${客户名}」的跟进${项目名 ? `（${项目名}）` : ""}。要撤销请到系统里该条跟进点撤销。`;

export const 回执待挑话 = "没能确定是哪位客户，已放进「飞书消息」页，请到系统里挑客户后写入。";

export const 回执未绑成员话 = "你的飞书号还没绑定系统账号，这条没有记录；绑定后请重新转发。";

/** 飞书消息页的站内路径（拼站点地址用 feishu-push 的 完整链接） */
export const 回执待挑页路径 = "/feishu-inbox";

export const 回执没取到文字话 = "没能取到消息文字，请重新转发这条消息。";

/** 认出了客户、规则不让写（线索待分配、没有写权限…）：照实说认出了谁、为什么没写。客户名由调用方按发送人的可见 / 公海打码规则取好 */
export const 回执认出没写话 = (客户名: string, 原因: string): string => `认出是「${客户名}」，但没写入：${原因}`;

/** 认出了客户，但「写入前确认」开着：不直写，等人到飞书消息页确认 */
export const 回执认出待确认话 = (客户名: string): string => `认出是「${客户名}」，按「写入前确认」的设置没有直接写入，请到「飞书消息」页确认后写入。`;

/** AI 这一步出错（网络 / 超时 / 服务出错）：什么都没写，让人别白等 */
export const 回执AI没跑完话 = "这次 AI 没跑完，没有写入，请到系统里挑客户或稍后重发";

/** 跟进写成了，同一次还拟了待办卡：待办不自动写，要说清，别让人以为也记上了 */
export const 回执另有待办话 = (n: number): string => `另有 ${n} 张待办卡没有自动写入，请到系统里补。`;

const 内部词 = /prisma|undefined|\bnull\b|\bsql\b|stack|exception|Error\b|\bkind\b|[a-z]+_[a-z_]+|\.tsx?:\d|不是合法取值/i;
/** 驼峰字段名（customerId 这类）：区分大小写，不误伤 -id 结尾的英文名 */
const 驼峰Id = /[a-z]+Id\b/;

/** applyProposal 给的原因本来是给人看的话；万一带了内部词（字段名、报错原文、取值代码）就换成通用说法，不原样发出去 */
export const 给人看的原因 = (原因: string | undefined | null): string => {
  const w = (原因 ?? "").replace(/\s+/g, " ").trim();
  if (!w || 内部词.test(w) || 驼峰Id.test(w) || !/[\u4e00-\u9fff]/.test(w)) return "按系统规则这次不能写入";
  return w.length > 80 ? `${w.slice(0, 80)}…` : w;
};
