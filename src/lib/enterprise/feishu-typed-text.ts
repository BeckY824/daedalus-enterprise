/** T-1576：飞书入站行里「人自己打的一段话」，和从这段话里认沟通方式（只认明说打了电话的） */
import { 像粘贴的聊天 } from "@/lib/agent/direct-write";

/** 纯文字消息、没附件、不是粘贴来的聊天记录才回文字；转发、图片、文件回 null */
export function 读自己打的字(rawContent: string, attachmentRef: string | null): string | null {
  if (attachmentRef) return null;
  try {
    const m = (JSON.parse(rawContent) as { event?: { message?: { message_type?: unknown; content?: unknown } } }).event?.message;
    if (m?.message_type !== "text" || typeof m.content !== "string") return null;
    const 文 = (JSON.parse(m.content) as { text?: unknown }).text;
    return typeof 文 === "string" && 文.trim() && !像粘贴的聊天(文) ? 文.trim() : null;
  } catch {
    return null;
  }
}

const 打了 = /(打|通)(了|过)(一|两|三|几|\d+)?(个|通|次)?电话|电话里/;
const 没通 = /没(有)?(打通|接通|接|人接)|未接|不接|打不通|无人接听/;
/** 还没打的、否认的：和「打了电话」在同一小句里才算 */
const 还没 = /没(有)?(打|通)|等会|待会|回头|稍后|打算|准备/;
const 当面 = /(拜访|见)(了|过|完)|见面(聊|谈|了|时)|当面|上门/;

/** 明说打过电话 = PHONE（手机通话）；其余（含拜访、见面）照旧 WECHAT，留着给人改 */
export function 兜底方式(文: string | null): "PHONE" | "WECHAT" {
  if (!文 || 没通.test(文) || 当面.test(文)) return "WECHAT";
  return 文.split(/[。！？!?；;，,\n]/).some((句) => 打了.test(句) && !还没.test(句)) ? "PHONE" : "WECHAT";
}
