/**
 * 飞书测试应用的入站（5.1 第一阶段）：只收、只记、不写客户 / 沟通 / 项目。
 *
 * 和员工收通知那个应用分开：只读 FEISHU_BOT_*，不读 ENT_FEISHU_*，也不读设置里的飞书连接。
 * 没配 Verification Token，或者不是企业版：两个接口都 404。只配 Encrypt Key 也算没配。
 * 有 Encrypt Key 时：先解密，认出地址校验就不看签名头，只比对解密后的 token；
 * 普通事件仍用原始密文验 X-Lark-Signature（验签不过不入库），过了再比解密后的 header.token。
 * 没开加密时只对明文校验 Verification Token。
 * 解密是飞书文档那套 AES-256-CBC（key = SHA256(Encrypt Key)，密文前 16 字节是 IV）。仓库里没有现成的同一套，不另抄一份打码。
 * 读请求体用回显那套 读请求体：边读边数，超过 1MB 立刻取消。
 */
import { createDecipheriv, createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 超限, 读请求体 } from "@/lib/mic-test-echo";

const 体上限 = 1024 * 1024;
const 库存上限 = 64 * 1024;
const 截断标记 = "…截断";
const 时间偏差秒 = 5 * 60;
const 收到的消息 = "im.message.receive_v1";

export type 飞书机器人配置 = {
  appId: string;
  appSecret: string;
  encryptKey: string;
  verificationToken: string;
};

/** 没配 Verification Token 就回 null（只配 Encrypt Key 也算没配）。App ID / Secret 本阶段不调用飞书，不拿它们挡接口 */
export function 飞书机器人配置(): 飞书机器人配置 | null {
  const appId = (process.env.FEISHU_BOT_APP_ID ?? "").trim();
  const appSecret = (process.env.FEISHU_BOT_APP_SECRET ?? "").trim();
  const encryptKey = (process.env.FEISHU_BOT_ENCRYPT_KEY ?? "").trim();
  const verificationToken = (process.env.FEISHU_BOT_VERIFICATION_TOKEN ?? "").trim();
  if (!verificationToken) return null;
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
export function 飞书解密(encryptKey: string, encrypt: string): string {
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

/** 落库前删掉校验材料。解析失败就原样交回去，调用方传来的都是已经解析过的 JSON */
function 去掉密钥(原文: string): string {
  let 值: unknown;
  try {
    值 = JSON.parse(原文);
  } catch {
    return 原文;
  }
  if (!是对象(值)) return 原文;
  delete 值.token;
  delete 值.challenge;
  if (是对象(值.header)) delete 值.header.token;
  return JSON.stringify(值);
}

/** 这张表只做排查：超过 64KB 按字节截断，末尾加上标记。不把多字节字拆开 */
function 截库存(s: string): string {
  if (Buffer.byteLength(s) <= 库存上限) return s;
  const 预算 = 库存上限 - Buffer.byteLength(截断标记);
  let 出 = "";
  let 用 = 0;
  for (const ch of s) {
    const n = Buffer.byteLength(ch);
    if (用 + n > 预算) break;
    出 += ch;
    用 += n;
  }
  return 出 + 截断标记;
}

/** 只记一行。先删 token / challenge，再打码，再按 64KB 截断。日志只打类型和编号，再过一遍打码，不打原文 */
async function 记一次(eventId: string, eventType: string, 原文: string): Promise<void> {
  const rawBody = 截库存(通知文字打码(去掉密钥(原文)));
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
  let buf: Uint8Array;
  try {
    buf = await 读请求体(req.body, 体上限);
  } catch (e) {
    if (e instanceof 超限) return 回({ error: "请求体太大" }, 413);
    throw e;
  }
  const raw = Buffer.from(buf).toString("utf8");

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
    if (typeof 包.encrypt !== "string") return 回({ error: "校验没过" }, 401);
    let 明文: string;
    try {
      明文 = 飞书解密(配置.encryptKey, 包.encrypt);
    } catch {
      return 回({ error: "校验没过" }, 401);
    }
    // 加密分支里解不开、解开不是 JSON、不是对象都回同一个 401：不让外人分出「填充错」和「内容错」（防 CBC 填充预言）
    let 内: unknown;
    try {
      内 = JSON.parse(明文);
    } catch {
      return 回({ error: "校验没过" }, 401);
    }
    if (!是对象(内)) return 回({ error: "校验没过" }, 401);
    // 地址校验那一次飞书不带签名头：只比解密后的 token，回 challenge，不入库。
    if (是地址校验(内)) {
      const challenge = 内.challenge;
      if (typeof challenge !== "string" || challenge.length === 0 || challenge.length > 512) return 回({ error: "看不懂" }, 400);
      if (typeof 内.token !== "string" || !一样(内.token, 配置.verificationToken)) return 回({ error: "校验没过" }, 401);
      return 回({ challenge });
    }
    // 普通事件：签名盖的是原始密文。对不上就不入库，后面不再使用这份明文。
    if (!时间 || !随机 || !签名 || 时间过期(时间)) return 回({ error: "校验没过" }, 401);
    if (!一样(算签名(时间, 随机, 配置.encryptKey, raw), 签名.trim().toLowerCase())) return 回({ error: "校验没过" }, 401);
    const 内头 = 内.header;
    if (!是对象(内头) || typeof 内头.token !== "string" || !一样(内头.token, 配置.verificationToken)) return 回({ error: "校验没过" }, 401);
    原文 = 明文;
    包 = 内;
  } else {
    if ("encrypt" in 包) return 回({ error: "校验没过" }, 401);
    if (时间 && 时间过期(时间)) return 回({ error: "校验没过" }, 401);
  }
  if (!是对象(包)) return 回({ error: "看不懂" }, 400);

  if (是地址校验(包)) {
    const challenge = 包.challenge;
    if (typeof challenge !== "string" || challenge.length === 0 || challenge.length > 512) return 回({ error: "看不懂" }, 400);
    if (typeof 包.token !== "string" || !一样(包.token, 配置.verificationToken)) return 回({ error: "校验没过" }, 401);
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
