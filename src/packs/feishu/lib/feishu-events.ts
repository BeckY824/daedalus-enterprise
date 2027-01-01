/**
 * 5.3 / 5.1 飞书事件订阅入站骨架（/api/feishu/events）。
 *
 * - 凭据复用 Setting `entConn.feishu`（读连接配置 自动解开 enc:v1: 密文），不读环境变量；两项都读不到时回 503
 * - 验签：配了 encryptKey 时校验 X-Lark-Signature = sha256(timestamp + nonce + encryptKey + rawBody)，
 *   支持 AES-256-CBC（key = sha256(encryptKey)，前 16 字节为 IV）解密 {"encrypt":"..."} 载荷；
 *   配了 verificationToken 时常量时间比对 header.token / token
 * - url_verification：原样返回 { challenge }，不写库
 * - 普通事件：收消息按消息号、其余按 event_id（v1 兜底 uuid）写入 InboundCommunicationIngest，只落库不处理；
 *   重复的由落入站消息（查重 + externalMessageId 唯一索引兜底）幂等消化；token 去敏不落库
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { decryptSecret, getSetting } from "@/lib/settings";
import { 包停了, 停用话 } from "@/lib/packs-off";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { 有规矩 } from "@/lib/house-rules";
import { 连接键 } from "@/lib/enterprise-import/adapter";
import { 读机器人配置 } from "@/packs/feishu/lib/feishu-bot";
import { 落入站消息 } from "@/lib/enterprise/inbound-ingest";

export type 飞书事件凭据 = {
  encryptKey: string | null;
  verificationToken: string | null;
  /** 配了乙（收消息机器人）时才有：事件 header.app_id 必须等于它；没配乙 = null，不校验（和以前一样） */
  appId?: string | null;
};

export class 飞书验签错 extends Error {}

const 有值 = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const 是对象 = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * 飞书事件回调能力：企业版（与 main 一致，开关全关时回调照旧落表）。
 */
export function 飞书入站能力开着(): boolean {
  return 有规矩("飞书");
}

/**
 * 飞书直写能力（key feishu-inbound）：回调能力开着 + 授权层放行 + 开关显式 true 才开，没设 = 关。
 * 只管「落表后要不要跑直写」和 /feishu-inbox 页面、列表、动作入口。
 */
export function 飞书直写开着(): boolean {
  return 飞书入站能力开着() && 新功能开着(能力表.飞书入站);
}

/** 进程内串行队列：同一时刻只处理 1 条入站消息（识图 / 取资源吃内存）；前一条失败不挡后一条 */
let 队尾: Promise<unknown> = Promise.resolve();
export function 入站串行队列<T>(任务: () => Promise<T>): Promise<T> {
  const 跑 = 队尾.then(任务, 任务);
  队尾 = 跑.catch(() => {});
  return 跑;
}

export class 飞书凭据解不开 extends Error {}

/** 库里有值：解不开就抛；库里没值就当没配（不读环境变量兜底） */
function 读凭据项(库值: unknown): string | null {
  if (!有值(库值)) return null;
  const s = 库值.trim();
  if (!s.startsWith("enc:v1:")) return s;
  const 明 = decryptSecret(s);
  if (!有值(明)) throw new 飞书凭据解不开("库里飞书事件凭据解不开");
  return 明.trim();
}

/**
 * 从现有飞书配置 Setting `entConn.feishu` 读取事件订阅凭据（不回落环境变量：库里没有飞书连接就当没配）。
 * 库里值解不开抛 飞书凭据解不开，调用方回 503。
 * encryptKey 与 verificationToken 两项都未配置时返回 null（调用方回 503）。
 */
export async function 读飞书事件凭据(): Promise<飞书事件凭据 | null> {
  // 配了乙（ENT_FEISHU_BOT_*）：验签解密只认乙的 key / token；配得不全 = 当没配（503），绝不落回甲的库里配置
  const 乙 = 读机器人配置();
  if (乙.状态 === "不全") return null;
  if (乙.状态 === "齐") {
    const { appId, encryptKey, verificationToken } = 乙.凭据;
    return { encryptKey, verificationToken, appId };
  }
  // 读原始配置（不走 读连接配置：它把解不开的密文字段直接删掉，分不出「没配」和「解不开」）
  const c = (await getSetting<Record<string, unknown>>(连接键("feishu"))) ?? {};
  const encryptKey = 读凭据项(c.encryptKey ?? c.encrypt_key);
  const verificationToken = 读凭据项(c.verificationToken ?? c.verification_token);
  if (!encryptKey && !verificationToken) return null;
  return { encryptKey, verificationToken };
}

function 安全相等(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** 飞书事件订阅请求头签名：sha256(timestamp + nonce + encryptKey + rawBody) 十六进制小写 */
export function 算飞书事件签名(timestamp: string, nonce: string, encryptKey: string, rawBody: string): string {
  return createHash("sha256").update(`${timestamp}${nonce}${encryptKey}${rawBody}`, "utf8").digest("hex");
}

/** 飞书事件 AES-256-CBC 解密：key = sha256(encryptKey)，密文前 16 字节为 IV */
export function 解密飞书事件(密文Base64: string, encryptKey: string): string {
  if (!有值(密文Base64)) throw new 飞书验签错("密文为空");
  const 净 = 密文Base64.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(净) || 净.length % 4 !== 0) {
    throw new 飞书验签错("密文格式错误");
  }
  const buf = Buffer.from(净, "base64");
  if (buf.length < 32 || buf.length % 16 !== 0) {
    throw new 飞书验签错("密文长度错误");
  }
  const key = createHash("sha256").update(encryptKey, "utf8").digest();
  const iv = buf.subarray(0, 16);
  const data = buf.subarray(16);
  try {
    const decipher = createDecipheriv("aes-256-cbc", key, iv);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    throw new 飞书验签错("解密失败");
  }
}

/** 本地单测构造假加密事件用：按飞书同样算法加密明文 JSON */
export function 加密飞书事件(明文: string, encryptKey: string, iv: Buffer = randomBytes(16)): string {
  if (iv.length !== 16) throw new Error("IV 必须为 16 字节");
  const key = createHash("sha256").update(encryptKey, "utf8").digest();
  const cipher = createCipheriv("aes-256-cbc", key, iv);
  return Buffer.concat([iv, cipher.update(明文, "utf8"), cipher.final()]).toString("base64");
}

function 提取发送人(事件: Record<string, unknown>): string {
  const ev = 是对象(事件.event) ? 事件.event : {};
  const sender = 是对象(ev.sender) ? ev.sender : {};
  const sid = 是对象(sender.sender_id) ? sender.sender_id : {};
  const op = 是对象(ev.operator) ? ev.operator : {};
  const oid = 是对象(op.operator_id) ? op.operator_id : {};
  for (const 候选 of [sid.open_id, sid.user_id, sid.union_id, ev.open_id, ev.user_id, oid.open_id]) {
    if (有值(候选)) return 候选.trim();
  }
  return "";
}

/** 落库前剥掉顶层与 header 里的 verification token，避免凭据进业务库 */
function 去敏事件原文(事件: Record<string, unknown>): string {
  const 拷: Record<string, unknown> = { ...事件 };
  delete 拷.token;
  if (是对象(拷.header)) {
    const 头 = { ...拷.header };
    delete 头.token;
    拷.header = 头;
  }
  return JSON.stringify(拷);
}

type 飞书附件项 = {
  messageId: string | null;
  messageType: string;
  imageKey?: string;
  fileKey?: string;
  audioKey?: string;
  mediaKey?: string;
  fileName?: string;
  duration?: number;
};

function 扫富文本媒体(块: unknown, messageId: string | null, 出: 飞书附件项[]) {
  if (Array.isArray(块)) {
    for (const x of 块) 扫富文本媒体(x, messageId, 出);
    return;
  }
  if (!是对象(块)) return;
  const imageKey = 有值(块.image_key) ? 块.image_key.trim() : undefined;
  const fileKey = 有值(块.file_key) ? 块.file_key.trim() : undefined;
  const mediaKey = 有值(块.media_key) ? 块.media_key.trim() : undefined;
  if (imageKey || fileKey || mediaKey) {
    出.push({
      messageId,
      messageType: "post",
      ...(imageKey ? { imageKey } : {}),
      ...(fileKey ? { fileKey } : {}),
      ...(mediaKey ? { mediaKey } : {}),
      ...(有值(块.file_name) ? { fileName: 块.file_name.trim() } : {}),
    });
  }
  for (const v of Object.values(块)) {
    if (Array.isArray(v) || 是对象(v)) 扫富文本媒体(v, messageId, 出);
  }
}

/** 收消息事件按消息号去重：飞书会用新的 event_id 重投同一条消息，只认 event_id 就会落两行、写出两条跟进。别的事件没有消息号，照旧认 event_id */
function 消息号of(事件: Record<string, unknown>, 头: Record<string, unknown> | null): string | null {
  if (头?.event_type !== "im.message.receive_v1") return null;
  const ev = 是对象(事件.event) ? 事件.event : null;
  const msg = ev && 是对象(ev.message) ? ev.message : null;
  return msg && 有值(msg.message_id) ? msg.message_id.trim() : null;
}

function 提取附件引用(事件: Record<string, unknown>): string | null {
  const ev = 是对象(事件.event) ? 事件.event : null;
  const msg = ev && 是对象(ev.message) ? ev.message : null;
  if (!msg) return null;
  const messageId = 有值(msg.message_id) ? msg.message_id.trim() : null;
  const messageType = 有值(msg.message_type) ? msg.message_type.trim() : "unknown";
  const 出: 飞书附件项[] = [];

  if (messageType === "merge_forward") {
    出.push({ messageId, messageType });
    return JSON.stringify(出);
  }

  if (有值(msg.content)) {
    try {
      const 内容 = JSON.parse(msg.content) as unknown;
      if (是对象(内容)) {
        const imageKey = 有值(内容.image_key) ? 内容.image_key.trim() : undefined;
        const fileKey = 有值(内容.file_key) ? 内容.file_key.trim() : undefined;
        const audioKey = 有值(内容.audio_key) ? 内容.audio_key.trim() : undefined;
        const mediaKey = 有值(内容.media_key) ? 内容.media_key.trim() : undefined;
        if (imageKey || fileKey || audioKey || mediaKey) {
          const 时长 = Number(内容.duration);
          出.push({
            messageId,
            messageType,
            ...(imageKey ? { imageKey } : {}),
            ...(fileKey ? { fileKey } : {}),
            ...(audioKey ? { audioKey } : {}),
            ...(mediaKey ? { mediaKey } : {}),
            ...(有值(内容.file_name) ? { fileName: 内容.file_name.trim() } : {}),
            ...(Number.isFinite(时长) && 时长 > 0 ? { duration: 时长 } : {}),
          });
        } else if (messageType === "post") {
          扫富文本媒体(内容, messageId, 出);
        }
      }
    } catch {
      // content 不是 JSON 时不阻断入站落库，原文已在 rawContent 完整保留
    }
  }

  return 出.length ? JSON.stringify(出) : null;
}

export type 飞书事件响应 = {
  status: number;
  body: Record<string, unknown>;
};

export const 飞书事件最大字节 = 1024 * 1024;
const 校验失败文案 = "飞书事件校验失败";
const 防重放窗口秒 = 300;

const 未配凭据响应: 飞书事件响应 = {
  status: 503,
  body: {
    error:
      "未配置飞书事件验签凭据（库里的飞书连接 encryptKey / verificationToken；或收消息机器人的配置不全）",
  },
};

/** 读 body 之前的预检：开关与凭据不满足直接给响应（404 / 503），满足回凭据 */
export async function 预检飞书事件(): Promise<{ 响应: 飞书事件响应 } | { 凭据: 飞书事件凭据 }> {
  if (!飞书入站能力开着()) {
    return { 响应: { status: 404, body: { error: "此版本未开放" } } };
  }
  let 凭据: 飞书事件凭据 | null;
  try {
    凭据 = await 读飞书事件凭据();
  } catch (e) {
    if (e instanceof 飞书凭据解不开) {
      console.error("[feishu-events] 凭据解不开，回 503");
      return { 响应: { status: 503, body: { error: "飞书事件凭据解不开，请重新保存飞书连接配置" } } };
    }
    throw e;
  }
  if (!凭据) return { 响应: 未配凭据响应 };
  return { 凭据 };
}

type 拒绝步骤 =
  | "未配加密钥却来了加密体"
  | "未配加密钥且非链接校验"
  | "旧版签名未配校验码"
  | "旧版签名未配加密钥"
  | "签名头不全"
  | "签名长度不识别"
  | "签名不符"
  | "时间戳解析失败"
  | "时间戳过期"
  | "没带签名头"
  | "解密失败"
  | "解出不是对象"
  | "旧版签名但不是卡片点击"
  | "未验签的非链接校验事件"
  | "应用号不符"
  | "校验码不符";

type 拒绝形状 = {
  有时间戳头: boolean;
  有随机串头: boolean;
  有签名头: boolean;
  时间戳形态: string;
  签名长度: number;
  有加密体: boolean;
  解开: boolean | null;
  事件类型: string | null;
  应用号: "未配" | "未比" | "事件里没有" | "对不上" | "对得上";
};

/** 只描述形状（纯数字几位 / 文本 / 没有），不记值 */
function 时间戳形态(ts: string): string {
  if (!ts) return "无";
  if (/^[0-9]+$/.test(ts)) return `纯数字${ts.length}位`;
  return 解析时间戳秒(ts) === null ? "文本解析不出" : "文本可解析";
}

/** 秒 / 毫秒纯数字、带日期的文本都认；解析不出回 null。算签名永远用头里的原文，这里只用来防重放 */
function 解析时间戳秒(ts: string): number | null {
  if (/^[0-9]+$/.test(ts)) {
    const n = Number(ts);
    if (!Number.isFinite(n)) return null;
    return ts.length >= 12 ? Math.floor(n / 1000) : n;
  }
  // Go 的 time.String() 形态「2006-01-02 15:04:05.999 +0800 CST m=+1.2」：去掉 m=+… 尾巴和时区缩写，只认数字时区
  const 干净 = ts.trim().replace(/\s+m=[+-]?[0-9.]+$/, "").replace(/\s+[A-Za-z]{2,5}$/, "");
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?\s*(Z|[+-]\d{2}:?\d{2})$/.exec(干净);
  if (!m) return null;
  const 偏 = m[8] === "Z" ? 0 : (m[8][0] === "-" ? -1 : 1) * (Number(m[8].slice(1, 3)) * 60 + Number(m[8].slice(-2)));
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])) - 偏 * 60000;
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

function 事件类型名(事件: Record<string, unknown>): string | null {
  const 头 = 是对象(事件.header) ? 事件.header : null;
  if (头 && 有值(头.event_type)) return 头.event_type.trim().slice(0, 64);
  if (有值(事件.type)) return 事件.type.trim().slice(0, 64);
  return null;
}

function 记拒绝(步骤: 拒绝步骤, 形: 拒绝形状) {
  // 只记步骤名和形状，不记任何值、不记 body
  console.error(`[feishu-events] 拒绝 步骤=${步骤} 形状=${JSON.stringify(形)}`);
}

/** 旧版卡片点击 body（平的，没有 header）转成新版 card.action.trigger 的形状；不是卡片点击回 null */
function 旧版卡片转新版(体: Record<string, unknown>, 稳定号: string): Record<string, unknown> | null {
  if (体.header !== undefined || !是对象(体.action)) return null;
  // body.token 是更新卡片用的凭证，不是校验码，不带进去比；旧版没有 event_id：用签名 + 原文哈希稳定生成（同一次点击重投号不变）
  const 头: Record<string, unknown> = { event_type: "card.action.trigger", event_id: 稳定号 };
  const 操作人: Record<string, unknown> = {};
  if (有值(体.open_id)) 操作人.open_id = 体.open_id;
  if (有值(体.user_id)) 操作人.user_id = 体.user_id;
  const 上下文: Record<string, unknown> = {};
  if (有值(体.open_message_id)) 上下文.open_message_id = 体.open_message_id;
  if (有值(体.open_chat_id)) 上下文.open_chat_id = 体.open_chat_id;
  return {
    schema: "2.0",
    header: 头,
    event: { operator: 操作人, token: 体.token, action: 体.action, context: 上下文 },
  };
}

/**
 * 验一个飞书回调请求：签名、时间戳（防重放）、解密、校验码、应用号，凭据由调用方给（收消息机器人、通知应用各用各的，T-0468）。
 * 过了回 { 事件 }（一定已验签，除非没配 encryptKey 的旧用法）；没过、或只是 url_verification，直接回响应。不落库。
 * 只收新版 = 不认旧版卡片点击（sha1 签名、body 里没有 app_id，核不了是哪个应用发的）。
 */
export function 验飞书请求(凭据: 飞书事件凭据, req: { rawBody: string; headers: Headers }, 选项: { 只收新版?: boolean } = {}): 飞书事件响应 | { 事件: Record<string, unknown> } {
  const 失败: 飞书事件响应 = { status: 401, body: { error: 校验失败文案 } };

  let 外层: unknown;
  try {
    外层 = JSON.parse(req.rawBody);
  } catch {
    return { status: 400, body: { error: "请求体不是合法 JSON 对象" } };
  }
  if (!是对象(外层)) {
    return { status: 400, body: { error: "请求体不是合法 JSON 对象" } };
  }

  const 有加密体 = typeof 外层.encrypt === "string";
  const ts = req.headers.get("x-lark-request-timestamp")?.trim() ?? "";
  const nonce = req.headers.get("x-lark-request-nonce")?.trim() ?? "";
  const sig = req.headers.get("x-lark-signature")?.trim() ?? "";
  const 带了签名头 = Boolean(ts || nonce || sig);
  const 形状: 拒绝形状 = {
    有时间戳头: Boolean(ts),
    有随机串头: Boolean(nonce),
    有签名头: Boolean(sig),
    时间戳形态: 时间戳形态(ts),
    签名长度: sig.length,
    有加密体,
    解开: null,
    事件类型: null,
    应用号: 凭据.appId ? "未比" : "未配",
  };
  const 拒 = (步骤: 拒绝步骤): 飞书事件响应 => {
    记拒绝(步骤, 形状);
    return 失败;
  };
  const 旧版签名 = sig.length === 40 && /^[0-9a-fA-F]{40}$/.test(sig);

  // 没配 encryptKey：只放行明文 url_verification，其余一律 401（encryptKey 必配）；旧版卡片点击（sha1 + 校验码）例外，下面单独验
  if (!凭据.encryptKey && !旧版签名 && (有加密体 || 外层.type !== "url_verification")) {
    return 拒(有加密体 ? "未配加密钥却来了加密体" : "未配加密钥且非链接校验");
  }

  let 已验签 = false;
  let 走旧版 = false;
  if (旧版签名 && 选项.只收新版) return 拒("签名长度不识别");
  if (旧版签名) {
    // 旧版 card.action.trigger_v1：sha1(timestamp + nonce + verification_token + 原始 body)；只许用于卡片点击，绝不用于收消息
    if (!凭据.verificationToken) return 拒("旧版签名未配校验码");
    if (!凭据.encryptKey) return 拒("旧版签名未配加密钥");
    if (!ts || !nonce) return 拒("签名头不全");
    const 算 = createHash("sha1").update(`${ts}${nonce}${凭据.verificationToken}${req.rawBody}`, "utf8").digest("hex");
    if (!安全相等(sig.toLowerCase(), 算)) return 拒("签名不符");
    const 秒 = 解析时间戳秒(ts);
    if (秒 === null) return 拒("时间戳解析失败");
    if (Math.abs(Math.floor(Date.now() / 1000) - 秒) > 防重放窗口秒) return 拒("时间戳过期");
    已验签 = true;
    走旧版 = true;
  } else if (凭据.encryptKey && 带了签名头) {
    if (!ts || !nonce || !sig) return 拒("签名头不全");
    if (!/^[0-9a-fA-F]{64}$/.test(sig)) return 拒("签名长度不识别");
    if (!安全相等(sig.toLowerCase(), 算飞书事件签名(ts, nonce, 凭据.encryptKey, req.rawBody))) return 拒("签名不符");
    const 秒 = 解析时间戳秒(ts);
    if (秒 === null) return 拒("时间戳解析失败");
    if (Math.abs(Math.floor(Date.now() / 1000) - 秒) > 防重放窗口秒) return 拒("时间戳过期");
    已验签 = true;
  } else if (凭据.encryptKey && !有加密体) {
    return 拒("没带签名头");
  }

  let 事件: Record<string, unknown> = 外层;
  if (有加密体) {
    let 解出: unknown;
    try {
      if (!凭据.encryptKey) return 拒("未配加密钥却来了加密体");
      解出 = JSON.parse(解密飞书事件(外层.encrypt as string, 凭据.encryptKey));
    } catch {
      形状.解开 = false;
      return 拒("解密失败");
    }
    if (!是对象(解出)) {
      形状.解开 = false;
      return 拒("解出不是对象");
    }
    形状.解开 = true;
    事件 = 解出;
  }
  形状.事件类型 = 事件类型名(事件);

  if (走旧版) {
    // 旧版只认卡片点击：平的 body、没有 header、有 action；转成和新版一样的形状再往下走
    const 转 = 旧版卡片转新版(事件, `legacy-${createHash("sha1").update(`${sig.toLowerCase()}\n${req.rawBody}`, "utf8").digest("hex")}`);
    if (!转) return 拒("旧版签名但不是卡片点击");
    事件 = 转;
    形状.事件类型 = "card.action.trigger";
  }

  // 未验签只能是 url_verification（回 challenge、不写库）；进落库分支前必须已验签
  if (凭据.encryptKey && !已验签 && 事件.type !== "url_verification") {
    return 拒("未验签的非链接校验事件");
  }

  // 旧版点击已按 sha1(时间戳 + 随机串 + 校验码 + 原文) 验过，body.token 是更新卡片的凭证，不再比
  if (凭据.verificationToken && !走旧版) {
    const 头 = 是对象(事件.header) ? 事件.header : null;
    const 传的Token = 头 && 有值(头.token) ? 头.token.trim() : 有值(事件.token) ? 事件.token.trim() : "";
    if (!传的Token || !安全相等(传的Token, 凭据.verificationToken)) {
      记拒绝("校验码不符", 形状);
      return { status: 401, body: { error: "飞书 Verification Token 校验失败" } };
    }
  }

  // 配了乙：事件必须是乙这个应用发来的（header.app_id 对不上 / 没带 = 拒；v1 的 url_verification 没有 header，放过）
  if (凭据.appId && 事件.type !== "url_verification" && !走旧版) {
    const 头A = 是对象(事件.header) ? 事件.header : null;
    if (!头A || !有值(头A.app_id)) {
      形状.应用号 = "事件里没有";
      return 拒("应用号不符");
    }
    if (!安全相等(头A.app_id.trim(), 凭据.appId)) {
      形状.应用号 = "对不上";
      return 拒("应用号不符");
    }
    形状.应用号 = "对得上";
  }

  if (事件.type === "url_verification") {
    if (typeof 事件.challenge !== "string") {
      return { status: 400, body: { error: "url_verification 缺少 challenge" } };
    }
    return { status: 200, body: { challenge: 事件.challenge } };
  }
  return { 事件 };
}

export async function 处理飞书事件请求(req: { rawBody: string; headers: Headers }): Promise<飞书事件响应> {
  const 预检 = await 预检飞书事件();
  if ("响应" in 预检) return 预检.响应;
  const 验 = 验飞书请求(预检.凭据, req);
  if (!("事件" in 验)) return 验;
  const { 事件 } = 验;

  const 头 = 是对象(事件.header) ? 事件.header : null;
  // 停付费（T-1813）：表写不进，回 500 飞书会一直重发。收下不落，点卡片的回停用原话
  if (包停了("飞书")) return { status: 200, body: 头?.event_type === "card.action.trigger" ? { toast: { type: "error", content: 停用话("飞书") } } : { code: 0, msg: "ignored" } };
  // 卡片点击回调（card.action.trigger）：3 秒内回 toast（HTTP 200），后台处理完再更新卡片；原消息事件行为不变
  if (头 && 头.event_type === "card.action.trigger") {
    try {
      const { 处理卡片回调 } = await import("@/packs/feishu/lib/feishu-card-action");
      const { 挂后台推 } = await import("@/lib/enterprise/notify");
      const r = await 处理卡片回调(事件);
      if (r.后台) 挂后台推(r.后台);
      return { status: 200, body: r.响应 };
    } catch (e) {
      console.error(`[feishu-events] 卡片回调出错 ${e instanceof Error ? e.message : ""}`);
      return { status: 200, body: { toast: { type: "error", content: "处理出错，请稍后再点" } } };
    }
  }
  const eventId = 头 && 有值(头.event_id) ? 头.event_id.trim() : 有值(事件.uuid) ? 事件.uuid.trim() : "";
  if (!eventId) {
    return { status: 400, body: { error: "缺少 event_id" } };
  }

  try {
    const 结果 = await 落入站消息({
      channel: "feishu",
      externalMessageId: 消息号of(事件, 头) ?? eventId,
      旧外部号: eventId,
      senderExternalId: 提取发送人(事件),
      rawContent: 去敏事件原文(事件),
      attachmentRef: 提取附件引用(事件),
      status: "pending",
    });
    // 新消息落表后在后台转文字、认客户、直写（飞书要求快速回 200；失败只标 failed，不影响回执）
    if (结果.新建 && 飞书直写开着()) {
      const { 挂后台推 } = await import("@/lib/enterprise/notify");
      const { 处理入站消息 } = await import("@/packs/feishu/lib/feishu-direct");
      const id = 结果.记录.id;
      挂后台推(入站串行队列(() => 处理入站消息(id)).then(() => {}));
    }
    return { status: 200, body: { code: 0, msg: "ok", duplicate: !结果.新建 } };
  } catch (e) {
    const 码 = typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : "unknown";
    console.error(`[feishu-events] 落库失败 eventId=${eventId} code=${码}`);
    return { status: 500, body: { error: "入站落库失败" } };
  }
}
