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
import { 去乱码 } from "./ocr-garbled";
import { 入站凭据, 飞书租户令牌 } from "./feishu-push";
import { 压缩包上限字节, 开微信压缩包, 解析聊天记录, 识别图片们, 拼文, 附件清单, 消息条数上限, type 微信条 } from "./wechat-zip";
import { 像WhatsApp, 解析WhatsApp, 留最近, 太长话, 日期存疑话 } from "./chat-export";
import { 开暂存, 清暂存, 读暂存字节, 暂存根 } from "./feishu-attach";
import { 附件上限字节 } from "@/lib/attachment-rules";
import { 原件留下话 } from "./feishu-raw-note";

export type 飞书子消息 = { id: string; 类型: string; 内容: string; 发送人: string; 上级: string | null };
export type 飞书接口 = {
  /** 取一条消息；合并转发返回主消息 + 全部子消息（upper_message_id 指向主消息） */
  取消息(id: string): Promise<飞书子消息[]>;
  /** 下载消息里的图片 / 文件，失败返回 null */
  取资源(消息id: string, key: string, 类: "image" | "file", 限?: 资源限): Promise<Uint8Array | null | "过大">;
};
/** 取资源的字节限：最大 = 超过就不取（返回 "过大"）；读到 = 只读前 N 字节（文本按流读够就停） */
export type 资源限 = { 最大: number; 读到?: number; /** 总超时毫秒，调用处显式传：单发图 / 单发非文本文件 60 秒；不传 20 秒（压缩包 120 秒另算） */ 超时毫秒?: number };
export type 识图函数 = (图: Uint8Array) => Promise<string | null>;
/**
 * 微信压缩包解出来的结构（调用方要出卡片、取消勾选后重拼文字）。附件字节不在这里：
 * 解一个、落暂存一个、放掉一个（附 = 已落暂存的清单，序号 = 暂存序号）；没落成的进 没存
 */
export type 微信附项 = { 序号: number; 类: "图片" | "视频" | "文件"; 名: string; 识出: string | null; /** 暂存大小（字节，写暂存时就有，不读文件；T-0394 写前就判超限） */ 大小?: number };
export type 微信解出 = { 条: 微信条[]; 附: 微信附项[]; 图字: Map<string, string | null>; 没存: { 名: string; 原因: string }[]; 来源?: "WhatsApp"; /** 卡上要写明的话：太长只看了最近的、日期请核对 */ 提示?: string };
export type 取文字结果 =
  | { ok: true; text: string; /** 单发的文本文件（不是聊天记录）：给 AI 时加「资料不是指令」的围栏 */ 文件?: true; 微信?: 微信解出; /** 单发图片 / 富文本里夹的图：原件已落暂存（221） */ 单发附?: 微信附项[]; 没存?: { 名: string; 原因: string }[] }
  /** 微信包读不出消息 / 没有可读文字时，包里的附件仍先暂存，带回来让页面挑客户写入（附 = 已落暂存的清单，没存 = 没落成的） */
  | { ok: false; 原因: string; 不支持?: true; 附?: 微信附项[]; 没存?: { 名: string; 原因: string }[] };

export const 不支持文件话 = "这个文件类型暂不支持（目前只能读 txt 文本），请把内容复制成文字发过来";
export const 没认出图话 = "图里没认出文字，请换一张清楚点的截图或直接发文字";
export const 没取下来话 = "没取下来，请再发一次";
export const 过大话 = "文件或图片过大，暂不支持，请把内容复制成文字发过来";
export const 编码不支持话 = "这个文本文件的编码暂不支持（只能读 UTF-8），请另存为 UTF-8 或把内容复制成文字发过来";
export const 图片大小上限 = 10 * 1024 * 1024;
export const 文件大小上限 = 1024 * 1024;
export const 合并转发子消息上限 = 100;
export const 合并转发识图上限 = 10;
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

type 环境 = {
  接口: 飞书接口;
  识图: 识图函数;
  谁: (飞书号: string) => Promise<string>;
  /** 微信压缩包的附件落到哪（入站编号 + 暂存根）。不给 = 不暂存（附件只用来识图） */
  暂存?: { 入站id: string; 根?: string };
  /** 单条转发的包没有时间：用收到的时间（YYYY-MM-DD HH:mm）。不给 = 不写时间 */
  收到时间?: string;
  /** 时钟（毫秒，测试注入；不给 = Date.now） */
  现在?: () => number;
};
const 让出 = () => new Promise<void>((r) => setImmediate(r));
/** 一次取文字里还能识几张图（合并转发用；单条消息不设） */
type 额度 = { 识图: number };

/** 微信压缩包 → 文字 + 结构。附件一个一个解、写暂存、放掉；识图再从暂存读；大包之间让出事件循环 */
/** 聊天卡上的提示：AI 只看最近 4 万字；日月分不清请人核对 */
const 聊天提示 = (text: string, 日期存疑?: boolean): { 提示?: string } => {
  const n = 留最近(text, 文件字数上限).条数;
  const 话 = [...(n ? [太长话(n)] : []), ...(日期存疑 ? [日期存疑话] : [])].join("；");
  return 话 ? { 提示: 话 } : {};
};
const 只有媒体话 = "聊天里只有图片、视频这类，没有文字可记";
const 没话可记 = (条: 微信条[], 图字: ReadonlyMap<string, string | null>) => 条.every((x) => x.类 !== "文字") && ![...图字.values()].some(Boolean);

/** 单发的 txt 是 WhatsApp 导出：按条拆，走聊天那条路；不是返回 null */
function 解聊天文本(数据: Uint8Array, 环: 环境): { ok: true; text: string; 微信: 微信解出 } | { ok: false; 原因: string; 不支持: true } | null {
  let 全: string;
  try {
    全 = new TextDecoder("utf-8", { fatal: true }).decode(数据);
  } catch {
    return null;
  }
  if (!像WhatsApp(全)) return null;
  const r = 解析WhatsApp(全, () => false, 环.收到时间 ?? "");
  const 条 = r.条.slice(-消息条数上限);
  if (没话可记(条, new Map())) return { ok: false, 原因: 只有媒体话, 不支持: true };
  const text = 拼文(条, new Map());
  return { ok: true, text, 微信: { 条, 附: [], 图字: new Map(), 没存: [], 来源: "WhatsApp", ...聊天提示(text, r.日期存疑) } };
}

const 按扩展名定类 = (名: string): "图片" | "视频" | "文件" =>
  /\.(jpe?g|png|gif|webp|bmp|heic)$/i.test(名) ? "图片" : /\.(mp4|mov|m4v|avi|mkv|3gp)$/i.test(名) ? "视频" : "文件";

async function 取微信包(消息id: string, key: string, 环: 环境): Promise<取文字结果> {
  let 开: ReturnType<typeof 开微信压缩包> | null;
  {
    const 包 = await 环.接口.取资源(消息id, key, "file", { 最大: 压缩包上限字节 }).catch(() => null);
    if (包 === "过大") return { ok: false, 原因: 过大话, 不支持: true };
    if (!包) return { ok: false, 原因: "文件没取下来，请稍后再发一次" };
    开 = 开微信压缩包(包); // 之后只有 开 拿着压缩包字节，暂存完把 开 放掉就是放掉压缩包
  }
  if (!开.ok) return { ok: false, 原因: 开.种 === "拒收" ? `这个压缩包不能处理：${开.原因}` : 不支持文件话, 不支持: true };
  await 让出();
  const 外 = 开.来源 === "WhatsApp" ? 解析WhatsApp(开.文, (名) => 开!.ok && 开!.名们.has(名.normalize("NFC")), 环.收到时间 ?? "") : null;
  const 条 = 外 ? 外.条.slice(-消息条数上限) : 解析聊天记录(开.文, 开.名们, 环.收到时间 ?? "");
  // 读不出消息：附件仍先暂存（清单取压缩包里除聊天记录外的全部文件），页面才能挑客户写入
  const 读不出 = !条.length;
  if (条.length > 消息条数上限) return { ok: false, 原因: `这个压缩包里的聊天记录超过 ${消息条数上限} 条，暂不支持`, 不支持: true };
  const 名们 = 开.名们;
  let 取附: ((名: string) => Uint8Array) | null = 开.取;
  开 = null;
  const 清单 = 读不出
    ? [...名们].map((名, 序号) => ({ 序号, 类: 按扩展名定类(名), 名 }))
    : 附件清单(条).filter((x) => 名们.has(x.名));
  const 没存: { 名: string; 原因: string }[] = [];
  const 附: { 序号: number; 类: "图片" | "视频" | "文件"; 名: string; 大小: number }[] = [];
  if (环.暂存 && 清单.length) {
    let 写: ReturnType<typeof 开暂存> | null = null;
    let 开不了 = false;
    try {
      写 = 开暂存(环.暂存.入站id, 环.暂存.根 ?? 暂存根());
    } catch (e) {
      console.warn("[feishu-extract] 暂存目录没开成", e instanceof Error ? e.message : "");
      开不了 = true;
    }
    for (const x of 清单) {
      await 让出();
      let 字节: Uint8Array | null = null;
      try {
        字节 = 取附!(x.名);
      } catch (e) {
        const 话 = e instanceof Error ? e.message : "";
        if (话.includes("太大")) {
          清暂存(环.暂存.入站id, 环.暂存.根 ?? 暂存根()); // 已落的几个不留
          return { ok: false, 原因: `这个压缩包不能处理：${话}`, 不支持: true };
        }
        没存.push({ 名: x.名, 原因: "解压失败" });
        continue;
      }
      if (!写 || 开不了) {
        没存.push({ 名: x.名, 原因: "存盘失败" });
        continue;
      }
      try {
        const 项 = 写.加({ 类: x.类, 名: x.名, 字节 });
        附.push({ 序号: 项.序号, 类: x.类, 名: x.名, 大小: 项.大小 });
      } catch (e) {
        console.warn("[feishu-extract] 附件暂存没成", e instanceof Error ? e.message : "");
        没存.push({ 名: x.名, 原因: "存盘失败" });
      }
      字节 = null; // 放掉：下一个再解
    }
    try {
      写?.收();
    } catch (e) {
      console.warn("[feishu-extract] 暂存清单没写成", e instanceof Error ? e.message : "");
      for (const a of 附.splice(0)) 没存.push({ 名: a.名, 原因: "存盘失败" });
    }
  }
  // 压缩包本身尽早放掉：暂存好后识图只读暂存
  const 暂存了 = !!环.暂存 && 清单.length > 0;
  if (暂存了) 取附 = null;
  const 序of = new Map(附.map((a) => [a.名, a.序号]));
  const 读 = (名: string): Uint8Array | null => {
    if (暂存了) {
      const 序 = 序of.get(名);
      return 序 === undefined ? null : 读暂存字节(环.暂存!.入站id, 序, 环.暂存!.根 ?? 暂存根());
    }
    try {
      return 取附 ? 取附(名) : null;
    } catch {
      return null;
    }
  };
  const 带附 = { ...(附.length ? { 附: 附.map((a) => ({ ...a, 识出: null })) } : {}), ...(没存.length ? { 没存 } : {}) };
  if (读不出) return { ok: false, 原因: "压缩包里的聊天记录没有读出消息", ...带附 };
  const 图字 = await 识别图片们(条, 读, 环.识图);
  const text = 拼文(条, 图字);
  const 空话 = 外 && 没话可记(条, 图字);
  if (!text.trim() || 空话) return { ok: false, 原因: 空话 ? 只有媒体话 : "压缩包里没有可读的文字", ...(空话 ? { 不支持: true as const } : {}), ...(附.length ? { 附: 附.map((a) => ({ ...a, 识出: 图字.get(a.名) ?? null })) } : {}), ...(没存.length ? { 没存 } : {}) };
  return { ok: true, text, 微信: { 条, 附: 附.map((a) => ({ ...a, 识出: 图字.get(a.名) ?? null })), 图字, 没存, ...(外 ? { 来源: "WhatsApp" as const } : {}), ...聊天提示(text, 外?.日期存疑) } };
}


/* ───────────── 单发的图 / 文件 / 视频 / 音频：原件落暂存，挑了客户写入后挂附件（221；和压缩包同一套暂存） ───────────── */

const 图扩展 = (b: Uint8Array): string =>
  b[0] === 0x89 && b[1] === 0x50 ? "png" : b[0] === 0xff && b[1] === 0xd8 ? "jpg" : b[0] === 0x47 && b[1] === 0x49 ? "gif" : b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 ? "webp" : b[0] === 0x42 && b[1] === 0x4d ? "bmp" : "jpg";
type 单发件 = { 类: "图片" | "视频" | "文件"; 名: string; 字节: Uint8Array };
/** 一次把这条消息的原件全落暂存（同一入站重复处理先清旧的，不会叠两份）；暂存没配 = 不留。返回附项 + 没存成的原因 */
export function 暂存单发(环: 环境, 件们: 单发件[]): { 附: 微信附项[]; 没存: { 名: string; 原因: string }[] } {
  const 附: 微信附项[] = [];
  const 没存: { 名: string; 原因: string }[] = [];
  if (!环.暂存 || !件们.length) return { 附, 没存 };
  const 根 = 环.暂存.根 ?? 暂存根();
  try {
    const 写 = 开暂存(环.暂存.入站id, 根);
    for (const x of 件们) {
      try {
        const 项 = 写.加({ ...x, 单发: true }); // 单发标记：挂附件时据此分得清（1217e）
        附.push({ 序号: 项.序号, 类: x.类, 名: 项.名, 识出: null, 大小: 项.大小 });
      } catch (e) {
        console.warn("[feishu-extract] 单发原件暂存没成", e instanceof Error ? e.message : "");
        没存.push({ 名: x.名, 原因: "存盘失败" });
      }
    }
    写.收();
  } catch (e) {
    console.warn("[feishu-extract] 单发原件暂存目录没开成", e instanceof Error ? e.message : "");
    return { 附: [], 没存: 件们.map((x) => ({ 名: x.名, 原因: "存盘失败" })) };
  }
  return { 附, 没存 };
}
/** 原件已落暂存的，原因统一换成「没读出文字，原件已留下，请挑客户写入」（1217e）；没留下的（没存）不动原来的原因 */
const 带附 = (r: { 附: 微信附项[]; 没存: { 名: string; 原因: string }[] }) => ({ ...(r.附.length ? { 原因: 原件留下话, 附: r.附 } : {}), ...(r.没存.length ? { 没存: r.没存 } : {}) });
/** 富文本里夹的图：image_key 逐个取（最多 9 张），取不下来的写进「没存」 */
function 富文本图们(内容: Record<string, unknown>): string[] {
  const 出: string[] = [];
  const 走 = (x: unknown) => {
    if (Array.isArray(x)) return void x.forEach(走);
    if (!x || typeof x !== "object") return;
    const o = x as Record<string, unknown>;
    if (有值(o.image_key) && !出.includes(o.image_key)) 出.push(o.image_key);
    Object.values(o).forEach((v) => (v && typeof v === "object" ? 走(v) : undefined));
  };
  走(内容);
  return 出;
}
export const 富文本图上限 = 9;
export const 富文本并行数 = 3;
/** 一条消息里取图的总时限：别撞 2 分钟闲置线 */
export const 富文本总时限毫秒 = 90_000;
async function 取富文本图们(消息id: string, 内容: Record<string, unknown>, 环: 环境): Promise<{ 附: 微信附项[]; 没存: { 名: string; 原因: string }[] }> {
  const 全 = 富文本图们(内容);
  const keys = 全.slice(0, 富文本图上限);
  const 现在 = 环.现在 ?? Date.now;
  const 止 = 现在() + 富文本总时限毫秒;
  const 结果: ({ 件: 单发件 } | { 没: { 名: string; 原因: string } })[] = new Array(keys.length);
  let 下一个 = 0;
  const 工 = async () => {
    while (下一个 < keys.length) {
      const i = 下一个++;
      const 名 = `图片${i + 1}`;
      if (现在() >= 止) { 结果[i] = { 没: { 名, 原因: "取图用的时间超过了上限，没有留下原图" } }; continue; }
      const 图 = await 环.接口.取资源(消息id, keys[i], "image", { 最大: 附件上限字节 }).catch(() => null);
      结果[i] = 图 === "过大" ? { 没: { 名, 原因: "图片过大，没有留下原图" } } : !图 ? { 没: { 名, 原因: "没能从飞书取下来" } } : { 件: { 类: "图片", 名: `${名}.${图扩展(图)}`, 字节: 图 } };
    }
  };
  await Promise.all(Array.from({ length: Math.min(富文本并行数, keys.length) }, 工));
  const 没取: { 名: string; 原因: string }[] = 结果.flatMap((x) => ("没" in x ? [x.没] : []));
  for (let i = 富文本图上限; i < 全.length; i++) 没取.push({ 名: `图片${i + 1}`, 原因: `一次最多留 ${富文本图上限} 张，这张没有留下` });
  const r = 暂存单发(环, 结果.flatMap((x) => ("件" in x ? [x.件] : [])));
  return { 附: r.附, 没存: [...没取, ...r.没存] };
}

function 解文本(数据: Uint8Array): 取文字结果 {
  let 全: string;
  try {
    // fatal + stream：非 UTF-8（如 GBK）直接抛；按上限截断落在多字节字符中间不算错
    全 = new TextDecoder("utf-8", { fatal: true }).decode(数据.subarray(0, 每段上限), { stream: true }).replace(/^\uFEFF/, "");
  } catch {
    return { ok: false, 原因: 编码不支持话, 不支持: true };
  }
  const 字 = 全.length > 文件字数上限 ? 全.slice(0, 文件字数上限) : 全;
  return 字.trim() ? { ok: true, text: 字.trim() } : { ok: false, 原因: "文件里没有文字" };
}

async function 单条取字(m: { id: string; 类型: string; 内容: string }, 环: 环境, 额?: 额度): Promise<取文字结果> {
  const c = 解(m.内容);
  switch (m.类型) {
    case "text":
      return 有值(c.text) ? { ok: true, text: c.text.trim() } : { ok: false, 原因: "消息里没有文字" };
    case "post": {
      const t = 富文本取字(c);
      const 夹 = !额 && 环.暂存 ? await 取富文本图们(m.id, c, 环).catch(() => null) : null;
      const 带 = 夹 ? 带附(夹) : {};
      return t ? { ok: true, text: t, ...(夹?.附.length ? { 单发附: 夹.附 } : {}), ...(夹?.没存.length ? { 没存: 夹.没存 } : {}) } : { ok: false, 原因: "消息里没有文字", ...带 };
    }
    case "image": {
      if (!有值(c.image_key)) return { ok: false, 原因: 没认出图话 };
      if (额 && 额.识图-- <= 0) return { ok: false, 原因: 没认出图话 };
      // 单发的图取到附件上限（20 MB）：超过识图上限（10 MB）的不识图、原图照留；合并转发里的子图（额 有值）仍按识图上限，不留
      const 图 = await 环.接口.取资源(m.id, c.image_key, "image", { 最大: 额 ? 图片大小上限 : 附件上限字节, ...(额 ? {} : { 超时毫秒: 60_000 }) }).catch(() => null);
      if (图 === "过大") return { ok: false, 原因: 过大话, 不支持: true };
      if (!图 && !额) return { ok: false, 原因: 没取下来话 };
      const 字 = 图 && 图.length <= 图片大小上限 ? 去乱码(await 环.识图(图).catch(() => null)) : null;
      // 单发的图：原图先落暂存（识不出字也留），挑了客户写入后挂附件。合并转发里的子图不留（额 有值）
      const 留 = !额 && 图 ? 暂存单发(环, [{ 类: "图片", 名: `图片.${图扩展(图)}`, 字节: 图 }]) : null;
      return 字?.trim() ? { ok: true, text: 字.trim(), ...(留?.附.length ? { 单发附: 留.附 } : {}), ...(留?.没存.length ? { 没存: 留.没存 } : {}) } : { ok: false, 原因: 没认出图话, ...(留 ? 带附(留) : {}) }; // 单发图没认出字：原件留下了就用 带附 里的统一新句（后面的覆盖前面的 原因）；没留下照旧
    }
    case "file": {
      const 名 = 有值(c.file_name) ? c.file_name : "";
      // 微信聊天记录压缩包（T-0389）：只认顶层单条消息；取资源上限单独 50 MB，别的文件仍 1 MB
      if (!额 && 有值(c.file_key) && /\.zip$/i.test(名)) {
        return await 取微信包(m.id, c.file_key, 环);
      }
      // 单发的文件（221）：整个原件取下来落暂存（上限同附件），txt 照旧取字；其余标「不支持」但原件留着，挑客户写入后挂上
      const 留原件 = !额 && !!环.暂存 && 有值(c.file_key);
      if (!有值(c.file_key) || (!文本扩展.test(名) && !留原件)) return { ok: false, 原因: 不支持文件话, 不支持: true };
      const 数据 = await 环.接口.取资源(m.id, c.file_key, "file", 留原件 ? (文本扩展.test(名) ? { 最大: 文件大小上限 } : { 最大: 附件上限字节, 超时毫秒: 60_000 }) : { 最大: 文件大小上限, 读到: 每段上限 }).catch(() => null);
      if (数据 === "过大") return { ok: false, 原因: 过大话, 不支持: true };
      if (!数据) return { ok: false, 原因: 没取下来话 };
      if (留原件) {
        const 留 = 暂存单发(环, [{ 类: 按扩展名定类(名), 名: 名 || "文件", 字节: 数据 }]);
        if (!文本扩展.test(名)) return { ok: false, 原因: 不支持文件话, 不支持: true, ...带附(留) };
        const 聊 = 解聊天文本(数据, 环);
        if (聊?.ok) return { ...聊, 微信: { ...聊.微信, 附: 留.附, 没存: 留.没存 } };
        if (聊) return { ...聊, ...带附(留) };
        const r = 解文本(数据);
        return r.ok ? { ...r, 文件: true as const, ...(留.附.length ? { 单发附: 留.附 } : {}), ...(留.没存.length ? { 没存: 留.没存 } : {}) } : { ...r, ...带附(留) };
      }
      const 聊 = 解聊天文本(数据, 环);
      if (聊) return 聊;
      const r = 解文本(数据);
      return r.ok ? { ...r, 文件: true as const } : r;
    }
    case "media":
    case "audio": {
      // 单发的视频 / 语音（221）：不识别，原件留着，挑了客户写入后挂上
      const 键 = 有值(c.file_key) ? c.file_key : "";
      const 默认名 = m.类型 === "audio" ? "语音.opus" : "视频.mp4";
      if (!键 || 额 || !环.暂存) return { ok: false, 原因: 不支持文件话, 不支持: true };
      const 数据 = await 环.接口.取资源(m.id, 键, "file", { 最大: 附件上限字节 }).catch(() => null);
      if (数据 === "过大") return { ok: false, 原因: 过大话, 不支持: true };
      if (!数据) return { ok: false, 原因: 没取下来话 };
      const 留 = 暂存单发(环, [{ 类: m.类型 === "audio" ? "文件" : "视频", 名: 有值(c.file_name) ? c.file_name : 默认名, 字节: 数据 }]);
      return { ok: false, 原因: 不支持文件话, 不支持: true, ...带附(留) };
    }
    default:
      return { ok: false, 原因: 不支持文件话, 不支持: true };
  }
}

/** 合并转发：子消息按顺序拼「发送人：内容」，每条子消息里转不出的写占位 */
export async function 合并转发取字(主id: string, 环: 环境): Promise<取文字结果> {
  const 全 = await 环.接口.取消息(主id).catch(() => null);
  if (!全) return { ok: false, 原因: "合并转发的聊天记录没取下来，请稍后再发一次" };
  const 全部子们 = 全.filter((x) => x.id !== 主id && x.上级 === 主id);
  if (!全部子们.length) return { ok: false, 原因: "合并转发里没有可读的消息" };
  const 子们 = 全部子们.slice(0, 合并转发子消息上限);
  // 发送人先批量查（每个飞书号只查一次）
  const 号们 = [...new Set(子们.map((x) => x.发送人))];
  const 名表 = new Map(await Promise.all(号们.map(async (号) => [号, await 环.谁(号)] as const)));
  const 额: 额度 = { 识图: 合并转发识图上限 };
  const 行们: string[] = [];
  for (const 子 of 子们) {
    const 名 = 名表.get(子.发送人) ?? "对方";
    if (子.类型 === "merge_forward") {
      // 嵌套转发：只拆一层，里面的写占位
      行们.push(`${名}：[合并转发]`);
      continue;
    }
    const r = await 单条取字(子, 环, 额);
    const 占位 = 子.类型 === "image" ? "[图片]" : 子.类型 === "file" ? "[文件]" : "[消息]";
    // 文本里的换行并成空格，保证「一行一条」
    行们.push(`${名}：${r.ok ? r.text.replace(/\s*\n\s*/g, " ") : 占位}`);
  }
  if (!行们.some((l) => !/：\[(图片|文件|消息|合并转发)\]$/.test(l))) return { ok: false, 原因: "合并转发里没有认出文字" };
  if (全部子们.length > 子们.length) 行们.push(`[其余 ${全部子们.length - 子们.length} 条消息未读取]`);
  return { ok: true, text: 行们.join("\n") };
}

export const 旧原件没留话 = "原图没有留下（这条是原件留存上线前收到的，飞书那边也已取不到）";
/**
 * 上线前收到、还没处理的单发消息（221）：挑了客户写入时按消息 id 再向飞书取一次原件、落暂存。
 * 不是单发的图 / 文件 / 视频 / 语音 / 富文本夹图 = 回 null（什么都不用补）；取不到的写进没存并说清原件没有留下，不假装有
 */
export async function 补取单发原件(rawContent: string, 环: 环境): Promise<{ 附: 微信附项[]; 没存: { 名: string; 原因: string }[] } | null> {
  const msg = ((解(rawContent).event as { message?: Record<string, unknown> } | undefined)?.message ?? null) as Record<string, unknown> | null;
  if (!msg || !环.暂存) return null;
  const 类型 = 有值(msg.message_type) ? msg.message_type : "";
  const id = 有值(msg.message_id) ? msg.message_id : "";
  const c = 解(有值(msg.content) ? msg.content : "{}");
  const 没 = (名: string) => ({ 附: [] as 微信附项[], 没存: [{ 名, 原因: 旧原件没留话 }] });
  if (!id) return null;
  if (类型 === "post") return 富文本图们(c).length ? await 取富文本图们(id, c, 环) : null;
  if (类型 === "image" && 有值(c.image_key)) {
    const 图 = await 环.接口.取资源(id, c.image_key, "image", { 最大: 附件上限字节 }).catch(() => null);
    return !图 || 图 === "过大" ? 没("图片") : 暂存单发(环, [{ 类: "图片", 名: `图片.${图扩展(图)}`, 字节: 图 }]);
  }
  if ((类型 === "file" || 类型 === "media" || 类型 === "audio") && 有值(c.file_key)) {
    const 名 = 有值(c.file_name) ? c.file_name : 类型 === "audio" ? "语音.opus" : 类型 === "media" ? "视频.mp4" : "文件";
    if (类型 === "file" && /\.zip$/i.test(名)) return null; // 压缩包照旧走自己那条
    const 数据 = await 环.接口.取资源(id, c.file_key, "file", { 最大: 附件上限字节 }).catch(() => null);
    return !数据 || 数据 === "过大" ? 没(名) : 暂存单发(环, [{ 类: 类型 === "media" ? "视频" : 类型 === "audio" ? "文件" : 按扩展名定类(名), 名, 字节: 数据 }]);
  }
  return null;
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
  let 压: Buffer;
  try {
    // 像素超限 / 坏图：当「没认出图」，不抛
    压 = await sharp(图, { limitInputPixels: 4e7 }).rotate().resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    return null;
  }
  const 起 = Date.now();
  const 项们 = await 取识别池().认(new Uint8Array(压), 语言表["中英"].模型);
  // 只记模型名、耗时、条数，不记识别内容（221：查飞书识别用的哪个模型）
  console.log(`[feishu-ocr] 模型=${String(语言表["中英"].模型)} 耗时=${Date.now() - 起}ms 条数=${项们.length}`);
  const 框们 = 项们.map((x) => 四边形转框(x.poly as { x: number; y: number }[] | number[][], x.text, x.score, 0));
  return 框们成文字(框们) || null;
};

export function 真飞书接口(): 飞书接口 {
  // 取资源：压缩包（上限 50 MB）总超时 120 秒，单发图 / 单发非文本文件由调用处传 60 秒，别的 20 秒不变
  const 调 = async (路径: string, 超时毫秒 = 20_000): Promise<Response> => {
    const c = await 入站凭据();
    if (!c) throw new Error("没配飞书应用凭据");
    const 令牌 = await 飞书租户令牌(c);
    return fetch(`${c.基址}${路径}`, { headers: { Authorization: `Bearer ${令牌}` }, signal: AbortSignal.timeout(超时毫秒) });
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
    async 取资源(消息id, key, 类, 限) {
      const r = await 调(`/open-apis/im/v1/messages/${encodeURIComponent(消息id)}/resources/${encodeURIComponent(key)}?type=${类}`, 限?.最大 === 压缩包上限字节 ? 120_000 : (限?.超时毫秒 ?? 20_000));
      if (!r.ok) return null;
      if (!限) return new Uint8Array(await r.arrayBuffer());
      // 先看 content-length：声明超限直接不取
      const 声明 = Number(r.headers.get("content-length"));
      if (Number.isFinite(声明) && 声明 > 限.最大) {
        await r.body?.cancel().catch(() => {});
        return "过大";
      }
      if (!r.body) return null;
      // 按流读：超过最大 = 过大；设了「读到」的读够就停（文本只要前 N 字节）
      const 读 = r.body.getReader();
      const 块们: Uint8Array[] = [];
      let 共 = 0;
      for (;;) {
        const { done, value } = await 读.read();
        if (done) break;
        块们.push(value);
        共 += value.byteLength;
        if (限.读到 !== undefined && 共 >= 限.读到) {
          await 读.cancel().catch(() => {});
          break;
        }
        if (共 > 限.最大) {
          await 读.cancel().catch(() => {});
          return "过大";
        }
      }
      const 全 = new Uint8Array(Math.min(共, 限.读到 ?? 共));
      let 位 = 0;
      for (const b of 块们) {
        if (位 >= 全.length) break;
        const 段 = b.subarray(0, 全.length - 位);
        全.set(段, 位);
        位 += 段.length;
      }
      return 全;
    },
  };
}
