/** 5.3 入站通道 / 状态常量（纯常量，无服务端依赖，客户端组件可直接引用）。 */
export const 阶段二入站通道们 = ["feishu", "web_voice", "mobile_voice"] as const;
export const 占位入站通道们 = ["wechat", "whatsapp", "oem_card"] as const;
export const 入站通道们 = [...阶段二入站通道们, ...占位入站通道们] as const;

export type 阶段二入站通道 = (typeof 阶段二入站通道们)[number];
export type 占位入站通道 = (typeof 占位入站通道们)[number];
export type 入站通道 = (typeof 入站通道们)[number];

export const 入站通道名: Record<入站通道, string> = {
  feishu: "飞书",
  web_voice: "网页语音",
  mobile_voice: "手机语音",
  wechat: "个人微信",
  whatsapp: "WhatsApp",
  oem_card: "录音卡",
};

export const 入站状态们 = ["pending", "processing", "draft", "confirmed", "discarded", "failed", "seen"] as const;
export type 入站状态 = (typeof 入站状态们)[number];

export const 入站状态名: Record<入站状态, string> = {
  pending: "待处理",
  processing: "处理中",
  draft: "待确认草稿",
  confirmed: "已确认写入",
  discarded: "已丢弃",
  failed: "处理失败",
  seen: "已看",
};

export const 是入站通道 = (v: unknown): v is 入站通道 =>
  typeof v === "string" && (入站通道们 as readonly string[]).includes(v);

export const 是已接入入站通道 = (v: unknown): v is 阶段二入站通道 =>
  typeof v === "string" && (阶段二入站通道们 as readonly string[]).includes(v);

export const 是入站状态 = (v: unknown): v is 入站状态 =>
  typeof v === "string" && (入站状态们 as readonly string[]).includes(v);

