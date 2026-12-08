/**
 * 飞书入站消息 → 纯文字（E-1083，方案第 9 节）：给「认客户 → 直写跟进」用。
 *
 * 四类：
 *   - 文本 / 富文本：直接取字；
 *   - 合并转发：用飞书消息接口取子消息，按「发送人：内容」逐行拼（子消息里的图片 / 文件再转，转不出写「[图片]」「[文件]」占位）；
 *   - 文件：txt / 日志 / csv / md 直接读；pdf / docx 仓里没有取文字的工具，这一版和压缩包、视频一样标「不支持」（不写、回执说明）；
 *   - 图片：服务器识字（和首页「截图先认成文字」同一个识别池 card-scan/server/pool），认不出字 = 不写。
 * 飞书接口走注入的 飞书接口（测试用假的）；真实实现用推送凭据换租户令牌。不看日期。
 */
import { 四边形转框 } from "@/lib/card-scan/parse";
import { 框们成文字 } from "@/lib/ask-image";
import { 文件字数上限 } from "@/lib/ask-files";
import { 推送凭据, 飞书租户令牌 } from "./feishu-push";

export type 飞书子消息 = { id: string; 类型: string; 内容: string; 发送人: string; 上级: string | null };
export type 飞书接口 = {
  /** 取一条消息；合并转发返回主消息 + 全部子消息（upper_message_id 指向主消息） */
  取消息(id: string): Promise<飞书子消息[]>;
  /** 下载消息里的图片 / 文件，失败返回 null */
  取资源(消息id: string, key: string, 类: "image" | "file"): Promise<Uint8Array | null>;
};
export type 识图函数 = (图: Uint8Array) => Promise<string | null>;
export type 取文字结果 = { ok: true; text: string } | { ok: false; 原因: string; 不支持?: true };

export const 不支持文件话 = "这个文件类型暂不支持（目前只能读 txt 文本），请把内容复制成文字发过来";
export const 没认出图话 = "图里没认出文字，请换一张清楚点的截图或直接发文字";
const 文本扩展 = /\.(txt|log|csv|md|text)$/i;
const 每段上限 = 200_000;

const 有值 = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const 解 = (s: string): Record<string, unknown> => {
  try {
    const j = JSON.parse(s) as unknown;
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** 富文本 post：{ title, content: [[{tag,text}…]…] }（也可能外面套一层语言键 zh_cn） */
export function 富文本取字(内容: Record<string, unknown>): string {
  const 体 = (内容.content ? 内容 : Object.values(内容).find((x) => x && typeof x === "object" && "content" in (x as object))) as { title?: unknown; content?: unknown } | undefined;
  if (!体) return "";
  const 行们: string[] = [];
  if (有值(体.title)) 行们.push(体.title.trim());
  if (Array.isArray(体.content)) {
    for (const 段 of 体.content) {
      if (!Array.isArray(段)) continue;
      const 字 = 段.map((e) => (e && typeof e === "object" && ["text", "a"].includes((e as { tag?: string }).tag ?? "") && 有值((e as { text?: unknown }).text) ? (e as { text: string }).text : "")).join("");
      if (字.trim()) 行们.push(字.trim());
    }
  }
  return 行们.join("\n");
}

type 环境 = { 接口: 飞书接口; 识图: 识图函数; 谁: (飞书号: string) => Promise<string> };

async function 单条取字(m: { id: string; 类型: string; 内容: string }, 环: 环境): Promise<取文字结果> {
  const c = 解(m.内容);
  switch (m.类型) {
    case "text":
      return 有值(c.text) ? { ok: true, text: c.text.trim() } : { ok: false, 原因: "消息里没有文字" };
    case "post": {
      const t = 富文本取字(c);
      return t ? { ok: true, text: t } : { ok: false, 原因: "消息里没有文字" };
    }
    case "image": {
      if (!有值(c.image_key)) return { ok: false, 原因: 没认出图话 };
      const 图 = await 环.接口.取资源(m.id, c.image_key, "image").catch(() => null);
      const 字 = 图 ? await 环.识图(图).catch(() => null) : null;
      return 字?.trim() ? { ok: true, text: 字.trim() } : { ok: false, 原因: 没认出图话 };
    }
    case "file": {
      const 名 = 有值(c.file_name) ? c.file_name : "";
      if (!有值(c.file_key) || !文本扩展.test(名)) return { ok: false, 原因: 不支持文件话, 不支持: true };
      const 数据 = await 环.接口.取资源(m.id, c.file_key, "file").catch(() => null);
      if (!数据) return { ok: false, 原因: "文件没取下来，请稍后再发一次" };
      const 全 = new TextDecoder("utf-8").decode(数据.subarray(0, 每段上限)).replace(/^﻿/, "");
      const 字 = 全.length > 文件字数上限 ? 全.slice(0, 文件字数上限) : 全;
      return 字.trim() ? { ok: true, text: 字.trim() } : { ok: false, 原因: "文件里没有文字" };
    }
    default:
      return { ok: false, 原因: 不支持文件话, 不支持: true };
  }
}

/** 合并转发：子消息按顺序拼「发送人：内容」，每条子消息里转不出的写占位 */
export async function 合并转发取字(主id: string, 环: 环境): Promise<取文字结果> {
  const 全 = await 环.接口.取消息(主id).catch(() => null);
  if (!全) return { ok: false, 原因: "合并转发的聊天记录没取下来，请稍后再发一次" };
  const 子们 = 全.filter((x) => x.id !== 主id && x.上级 === 主id);
  if (!子们.length) return { ok: false, 原因: "合并转发里没有可读的消息" };
  const 行们: string[] = [];
  for (const 子 of 子们) {
    const 名 = await 环.谁(子.发送人);
    if (子.类型 === "merge_forward") {
      // 嵌套转发：只拆一层，里面的写占位
      行们.push(`${名}：[合并转发]`);
      continue;
    }
    const r = await 单条取字(子, 环);
    const 占位 = 子.类型 === "image" ? "[图片]" : 子.类型 === "file" ? "[文件]" : "[消息]";
    // 文本里的换行并成空格，保证「一行一条」
    行们.push(`${名}：${r.ok ? r.text.replace(/\s*\n\s*/g, " ") : 占位}`);
  }
  return 行们.some((l) => !/：\[(图片|文件|消息|合并转发)\]$/.test(l)) ? { ok: true, text: 行们.join("\n") } : { ok: false, 原因: "合并转发里没有认出文字" };
}

/** 一条入站事件（原文 JSON）→ 文字。不是消息事件 / 没有可读内容都回 ok:false */
export async function 事件取文字(rawContent: string, 环: 环境): Promise<取文字结果> {
  const ev = 解(rawContent);
  const msg = (ev.event && typeof ev.event === "object" ? (ev.event as { message?: Record<string, unknown> }).message : undefined) ?? undefined;
  if (!msg) return { ok: false, 原因: "不是聊天消息" };
  const id = 有值(msg.message_id) ? msg.message_id : "";
  const 类型 = 有值(msg.message_type) ? msg.message_type : "";
  const 内容 = 有值(msg.content) ? msg.content : "{}";
  if (类型 === "merge_forward") return id ? 合并转发取字(id, 环) : { ok: false, 原因: "合并转发缺消息号" };
  return 单条取字({ id, 类型, 内容 }, 环);
}

/* ───────────────────────── 真实现 ───────────────────────── */

/** 服务器识图：压到宽 ≤1600 的 JPEG 交识别池（长图不切块，识别质量以首页浏览器路径为准，见交回说明） */
export const 服务器识图: 识图函数 = async (图) => {
  const [{ 取识别池 }, { 语言表 }, sharp] = await Promise.all([import("@/lib/card-scan/server/pool"), import("@/lib/card-scan/langs"), import("sharp").then((m) => m.default)]);
  const 压 = await sharp(图).rotate().resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const 项们 = await 取识别池().认(new Uint8Array(压), 语言表["中英"].模型);
  const 框们 = 项们.map((x) => 四边形转框(x.poly as { x: number; y: number }[] | number[][], x.text, x.score, 0));
  return 框们成文字(框们) || null;
};

export function 真飞书接口(): 飞书接口 {
  const 调 = async (路径: string): Promise<Response> => {
    const c = await 推送凭据();
    if (!c) throw new Error("没配飞书应用凭据");
    const 令牌 = await 飞书租户令牌(c);
    return fetch(`${c.基址}${路径}`, { headers: { Authorization: `Bearer ${令牌}` }, signal: AbortSignal.timeout(20_000) });
  };
  return {
    async 取消息(id) {
      const r = await 调(`/open-apis/im/v1/messages/${encodeURIComponent(id)}`);
      const j = (await r.json().catch(() => null)) as { code?: number; data?: { items?: Record<string, unknown>[] } } | null;
      if (!r.ok || j?.code !== 0) throw new Error(`取消息失败 HTTP ${r.status}`);
      return (j.data?.items ?? []).map((it) => {
        const body = it.body as { content?: unknown } | undefined;
        const sender = it.sender as { id?: unknown } | undefined;
        return {
          id: String(it.message_id ?? ""),
          类型: String(it.msg_type ?? ""),
          内容: typeof body?.content === "string" ? body.content : "{}",
          发送人: typeof sender?.id === "string" ? sender.id : "",
          上级: typeof it.upper_message_id === "string" && it.upper_message_id ? it.upper_message_id : null,
        };
      });
    },
    async 取资源(消息id, key, 类) {
      const r = await 调(`/open-apis/im/v1/messages/${encodeURIComponent(消息id)}/resources/${encodeURIComponent(key)}?type=${类}`);
      if (!r.ok) return null;
      return new Uint8Array(await r.arrayBuffer());
    },
  };
}
