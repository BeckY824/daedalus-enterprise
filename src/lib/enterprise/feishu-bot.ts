/**
 * 飞书「收消息机器人」（乙应用）的凭据（12-15）。
 *
 * 客户有两个飞书应用：甲 = 员工登录 + 收通知（Setting entConn.feishu / ENT_FEISHU_APP_ID）；乙 = 收微信聊天的机器人。
 * 飞书的 open_id 按应用区分，所以乙收到的事件、取消息 / 资源、发卡、回执都得用乙的凭据，不能用甲的。
 *
 * 环境变量（四项，值不进日志、不进报错）：
 *   ENT_FEISHU_BOT_APP_ID / ENT_FEISHU_BOT_APP_SECRET / ENT_FEISHU_BOT_ENCRYPT_KEY / ENT_FEISHU_BOT_VERIFICATION_TOKEN
 * 判定：有 APP_ID = 配了乙。配了但缺 SECRET、或 ENCRYPT_KEY 与 VERIFICATION_TOKEN 两项都缺 = 不全（回调 503，不落回甲）；
 * 没有 APP_ID = 没配乙，一切照旧走甲。
 */
export type 机器人凭据 = { appId: string; appSecret: string; encryptKey: string | null; verificationToken: string | null };
export type 机器人配置 = { 状态: "没配" } | { 状态: "不全" } | { 状态: "齐"; 凭据: 机器人凭据 };

const 取 = (v: string | undefined): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

export function 读机器人配置(env: Record<string, string | undefined> = process.env): 机器人配置 {
  const appId = 取(env.ENT_FEISHU_BOT_APP_ID);
  if (!appId) return { 状态: "没配" };
  const appSecret = 取(env.ENT_FEISHU_BOT_APP_SECRET);
  const encryptKey = 取(env.ENT_FEISHU_BOT_ENCRYPT_KEY);
  const verificationToken = 取(env.ENT_FEISHU_BOT_VERIFICATION_TOKEN);
  if (!appSecret || (!encryptKey && !verificationToken)) return { 状态: "不全" };
  return { 状态: "齐", 凭据: { appId, appSecret, encryptKey, verificationToken } };
}
