/**
 * 飞书测试应用的入站（5.1 第一阶段）：只收、只记、不写客户 / 沟通 / 项目。
 *
 * 和员工收通知那个应用分开：只读 FEISHU_BOT_*，不读 ENT_FEISHU_*，也不读设置里的飞书连接。
 * 没配 Encrypt Key、也没配 Verification Token，或者不是企业版：两个接口都 404。
 * 有 Encrypt Key 时按飞书事件订阅验 X-Lark-Signature 并解密；否则只对明文校验 Verification Token。
 * 解密是飞书文档那套 AES-256-CBC（key = SHA256(Encrypt Key)，密文前 16 字节是 IV）。仓库里没有现成的同一套，不另抄一份打码。
 */
import { createDecipheriv, createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";

const 体上限 = 1024 * 1024;
const 时间偏差秒 = 5 * 60;
const 收到的消息 = "im.message.receive_v1";

export type 飞书机器人配置 = {
  appId: string;
  appSecret: string;
  encryptKey: string;
  verificationToken: string;
};

/** 没配校验材料就回 null（App ID / Secret 本阶段不调用飞书，不拿它们挡接口） */
export function 飞书机器人配置(): 飞书机器人配置 | null {
  const appId = (process.env.FEISHU_BOT_APP_ID ?? "").trim();
  const appSecret = (process.env.FEISHU_BOT_APP_SECRET ?? "").trim();
  const encryptKey = (process.env.FEISHU_BOT_ENCRYPT_KEY ?? "").trim();
  const verificationToken = (process.env.FEISHU_BOT_VERIFICATION_TOKEN ?? "").trim();
  if (!encryptKey && !verificationToken) return null;
  return { appId, appSecret, encryptKey, verificationToken };
}

function 回(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function 一样(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** 飞书规范：SHA256(Encrypt Key) 作 key，base64 解码后前 16 字节是 IV，其余是 PKCS7 密文 */
function 飞书解密(encryptKey: string, encrypt: string): string {
  const key = createHash("sha256").update(encryptKey).digest();
  const buf = Buffer.from(encrypt, "base64");
  if (buf.length <= 16) throw new Error("短");
  const iv = buf.subarray(0, 16);
  const data = buf.subarray(16);
  const decipher = createDecipheriv("aes-256-cbc", key, iv);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

function 算签名(时间: string, 随机: string, encryptKey: string, body: string): string {
  return createHash("sha256").update(时间 + 随机 + encryptKey + body).digest("hex");
}

/** 偏差超过 5 分钟，或不是 10～13 位数字。13 位按毫秒收 */
function 时间过期(原始: string): boolean {
  if (!/^\d{10,13}$/.test(原始)) return true;
  const 秒 = 原始.length >= 13 ? Math.floor(Number(原始) / 1000) : Number(原始);
  return Math.abs(Math.floor(Date.now() / 1000) - 秒) > 时间偏差秒;
}

function 是对象(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function 取令牌(包: Record<string, unknown>): string | null {
  if (typeof 包.token === "string") return 包.token;
  const 头 = 包.header;
  if (是对象(头) && typeof 头.token === "string") return 头.token;
  return null;
}

function 事件头(包: Record<string, unknown>): { eventId: string; eventType: string } | null {
  const 头 = 包.header;
  if (!是对象(头) || typeof 头.event_id !== "string" || !头.event_id) return null;
  const eventType = typeof 头.event_type === "string" && 头.event_type ? 头.event_type : "card";
  return { eventId: 头.event_id, eventType };
}

function 是地址校验(包: Record<string, unknown>): boolean {
  return 包.type === "url_verification";
}

function 唯一冲突(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === "P2002" || /UNIQUE constraint failed/i.test(String((e as Error | null)?.message ?? e));
}

/** 只记一行。打码后再落库；日志只打类型和编号，再过一遍打码，不打原文 */
async function 记一次(eventId: string, eventType: string, 原文: string): Promise<void> {
  const rawBody = 通知文字打码(原文);
  try {
    await prisma.feishuBotEvent.create({
      data: {
        eventId: eventId,
        eventType: eventType,
        receivedAt: new Date(),
        rawBody: rawBody,
      },
    });
  } catch (e) {
    if (唯一冲突(e)) return;
    const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "ERR";
    console.error(`[feishu-bot] 入库失败 ${code}`);
    throw e;
  }
  console.info(`[feishu-bot] ${通知文字打码(`${eventType} ${eventId}`)}`);
}

/**
 * 事件回调和卡片回调共用。kind = event 时只把 im.message.receive_v1 入库；
 * kind = card 时带 event_id 的都入库。两边的 url_verification 都只回 challenge，不入库。
 */
export async function 处理飞书回调(req: NextRequest, kind: "event" | "card"): Promise<NextResponse> {
  if (!企业版()) return 回({ error: "未配置" }, 404);
  const 配置 = 飞书机器人配置();
  if (!配置) return 回({ error: "未配置" }, 404);

  const 声明 = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(声明) && 声明 > 体上限) return 回({ error: "请求体太大" }, 413);
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > 体上限) return 回({ error: "请求体太大" }, 413);
  const raw = buf.toString("utf8");

  let 包: unknown;
  try {
    包 = JSON.parse(raw);
  } catch {
    return 回({ error: "看不懂" }, 400);
  }
  if (!是对象(包)) return 回({ error: "看不懂" }, 400);

  const 时间 = req.headers.get("x-lark-request-timestamp");
  const 随机 = req.headers.get("x-lark-request-nonce");
  const 签名 = req.headers.get("x-lark-signature");

  let 原文 = raw;
  if (配置.encryptKey) {
    if (!时间 || !随机 || !签名 || 时间过期(时间)) return 回({ error: "校验没过" }, 401);
    if (!一样(算签名(时间, 随机, 配置.encryptKey, raw), 签名.trim().toLowerCase())) return 回({ error: "校验没过" }, 401);
    if (typeof 包.encrypt !== "string") return 回({ error: "校验没过" }, 401);
    try {
      原文 = 飞书解密(配置.encryptKey, 包.encrypt);
    } catch {
      return 回({ error: "校验没过" }, 401);
    }
    try {
      包 = JSON.parse(原文);
    } catch {
      return 回({ error: "看不懂" }, 400);
    }
    if (!是对象(包)) return 回({ error: "看不懂" }, 400);
  } else {
    if ("encrypt" in 包) return 回({ error: "校验没过" }, 401);
    if (时间 && 时间过期(时间)) return 回({ error: "校验没过" }, 401);
  }

  if (是地址校验(包)) {
    const challenge = 包.challenge;
    if (typeof challenge !== "string" || challenge.length === 0 || challenge.length > 512) return 回({ error: "看不懂" }, 400);
    if (!配置.encryptKey) {
      if (typeof 包.token !== "string" || !一样(包.token, 配置.verificationToken)) return 回({ error: "校验没过" }, 401);
    }
    return 回({ challenge });
  }

  if (!配置.encryptKey) {
    const token = 取令牌(包);
    if (!token || !一样(token, 配置.verificationToken)) return 回({ error: "校验没过" }, 401);
  }

  const 头 = 事件头(包);
  if (kind === "event") {
    if (头?.eventType === 收到的消息) await 记一次(头.eventId, 头.eventType, 原文);
    return 回({});
  }
  if (头) await 记一次(头.eventId, 头.eventType, 原文);
  return 回({});
}
