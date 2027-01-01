/**
 * 飞书转来的微信聊天记录里的附件（T-0389 B）：先按入站 id 暂存、挑了客户 / 写成跟进后再挂到那条跟进上。
 *
 *   - 暂存：数据目录下独立子目录 feishu-stage/<入站id>/（目录 0700、文件 0600，多进程共用同一份文件）；
 *     文件名只用序号、不用原名（原名只在清单 manifest.json 里当显示名）；7 天没挑的清掉（按行的 receivedAt、时钟注入）；忽略 / 写成时立即清。
 *   - 挂附件：走 attachments.ts 的 存附件 和现有规则（图片按图片收；视频 / 文件按「聊天记录」类型收，不放宽允许的类型）；
 *     单个超大小 / 类型不对 / 超条数 / 存盘失败的跳过并写明原因，不影响别的，也不影响跟进；
 *     权限：必须在「代发送人跑」里调，用 认父记录(…, true) 判（同网页上传那一条链）。
 *   - 撤掉附件：走 认附件父记录(…, "删") 同网页删附件的权限（上传本人 30 分钟内 / 系统管理员）。
 * 不看真实今天：现在由调用方传。
 */
import { 全进程一份 } from "@/lib/process-als";
import { 读附件, 读沟通原文 } from "@/lib/pack-read";
import fs from "node:fs";
import path from "node:path";
import { 附件目录 } from "@/lib/biz-core/attachments";
import { 附件上限字节, 每条最多, 不收说明, 超限说明, 是图片, 是音频, 猜音频类型, 规整文件名 } from "@/lib/attachment-rules";

export const 暂存保留毫秒 = 7 * 24 * 3600 * 1000;
/** 已写入 / 失败的暂存从开始挂附件起多留一天：入站先标 confirmed、再自动填入、最后才挂附件，撞上清理会丢附件 */
export const 已处理暂存保留毫秒 = 24 * 3600 * 1000;
const 是入站id = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{8,40}$/.test(s);

/** 单发 = 飞书单独发来的原件（1217e）：没有这个标记的（压缩包里的、合并转发里的、更新前已暂存的）一律照旧办法处理 */
export type 暂存项 = { 序号: number; 类: "图片" | "视频" | "文件"; 名: string; 大小: number; 单发?: true };
export type 暂存清单 = { 入站id: string; 项们: 暂存项[] };

export function 暂存根(数据根?: string): string {
  return path.join(数据根 ?? path.dirname(附件目录()), "feishu-stage");
}
const 目录of = (id: string, 根: string) => path.join(根, id);

export type 暂存写手 = { 加(项: { 类: "图片" | "视频" | "文件"; 名: string; 字节: Uint8Array; 单发?: boolean }): 暂存项; 收(): 暂存清单 };

/** 逐个暂存：开 → 一个一个加（写一个、调用方就能放掉那个字节）→ 收（写清单）。同一入站重复暂存先清旧的；序号只给存成功的 */
export function 开暂存(入站id: string, 根 = 暂存根()): 暂存写手 {
  if (!是入站id(入站id)) throw new Error("入站编号不对");
  const 目录 = 目录of(入站id, 根);
  fs.rmSync(目录, { recursive: true, force: true });
  fs.mkdirSync(目录, { recursive: true, mode: 0o700 });
  const 清单: 暂存项[] = [];
  return {
    加(x) {
      const 序号 = 清单.length;
      const 终 = path.join(目录, String(序号));
      const 临 = `${终}.tmp`;
      try {
        fs.writeFileSync(临, x.字节, { mode: 0o600 });
        fs.renameSync(临, 终);
      } catch (e) {
        fs.rmSync(临, { force: true });
        throw e;
      }
      const 项: 暂存项 = { 序号, 类: x.类, 名: 规整文件名(x.名), 大小: x.字节.byteLength, ...(x.单发 ? { 单发: true as const } : {}) };
      清单.push(项);
      return 项;
    },
    收() {
      fs.writeFileSync(path.join(目录, "manifest.json"), JSON.stringify(清单), { mode: 0o600 });
      return { 入站id, 项们: 清单 };
    },
  };
}

/** 暂存：写临时文件再改名，0600；同一入站重复暂存先清旧的 */
export function 暂存附件们(入站id: string, 项们: { 类: "图片" | "视频" | "文件"; 名: string; 字节: Uint8Array }[], 根 = 暂存根()): 暂存清单 {
  if (!是入站id(入站id)) throw new Error("入站编号不对");
  if (!项们.length) {
    fs.rmSync(目录of(入站id, 根), { recursive: true, force: true });
    return { 入站id, 项们: [] };
  }
  const 写 = 开暂存(入站id, 根);
  for (const x of 项们) 写.加(x);
  return 写.收();
}

export function 读暂存清单(入站id: string, 根 = 暂存根()): 暂存项[] {
  if (!是入站id(入站id)) return [];
  try {
    const j = JSON.parse(fs.readFileSync(path.join(目录of(入站id, 根), "manifest.json"), "utf8")) as unknown;
    return Array.isArray(j) ? (j as 暂存项[]).filter((x) => Number.isInteger(x?.序号) && typeof x.名 === "string") : [];
  } catch {
    return [];
  }
}

export function 读暂存字节(入站id: string, 序号: number, 根 = 暂存根()): Uint8Array | null {
  if (!是入站id(入站id) || !Number.isInteger(序号) || 序号 < 0) return null;
  try {
    return new Uint8Array(fs.readFileSync(path.join(目录of(入站id, 根), String(序号))));
  } catch {
    return null;
  }
}

/** 「开始挂附件」的时刻标记（清理的 1 天从这里算，不从收到时间算：隔几天才挑客户的别被清掉） */
const 挂开始文件 = "挂开始.txt";
function 写挂开始(入站id: string, 毫秒: number, 根: string): void {
  if (!是入站id(入站id)) return;
  try {
    fs.writeFileSync(path.join(目录of(入站id, 根), 挂开始文件), String(Math.trunc(毫秒)), { mode: 0o600 });
  } catch {
    /* 写不了就当没有标记：只按 7 天兜底清 */
  }
}
function 读挂开始(入站id: string, 根: string): number | null {
  try {
    const n = Number(fs.readFileSync(path.join(目录of(入站id, 根), 挂开始文件), "utf8"));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function 清暂存(入站id: string, 根 = 暂存根()): void {
  if (!是入站id(入站id)) return;
  fs.rmSync(目录of(入站id, 根), { recursive: true, force: true });
}

/**
 * 清过期 / 没人要的暂存：行不在、已忽略的，已写入 / 失败的、开始挂附件满 1 天（别在挂附件的路上删；没开始挂的不按这条），或收到满 7 天还没挑的。
 * 查行的方式注入（测试不用库）：返回 { status, receivedAt } 或 null
 */
export async function 清过期暂存(
  查行: (id: string) => Promise<{ status: string; receivedAt: Date } | null>,
  现在: Date,
  根 = 暂存根(),
): Promise<number> {
  let 删 = 0;
  let 名们: string[];
  try {
    名们 = fs.readdirSync(根);
  } catch {
    return 0;
  }
  for (const 名 of 名们) {
    if (!是入站id(名)) continue;
    const 行 = await 查行(名).catch(() => "出错" as const);
    if (行 === "出错") continue;
    const 过了 = (毫秒: number) => !!行 && 现在.getTime() - 行.receivedAt.getTime() >= 毫秒;
    // 已写入 / 失败的「满 1 天」从开始挂附件时算（没有标记 = 还没开始挂，只按 7 天兜底）
    const 挂起 = 读挂开始(名, 根);
    const 挂满 = 挂起 !== null && 现在.getTime() - 挂起 >= 已处理暂存保留毫秒;
    const 没人要 = !行 || 行.status === "discarded" || (["confirmed", "failed"].includes(行.status) && 挂满) || 过了(暂存保留毫秒);
    if (没人要) {
      清暂存(名, 根);
      删++;
    }
  }
  return 删;
}

/* ───────────────────────── 挂到跟进 ───────────────────────── */

const 图片魔数: [string, (b: Uint8Array) => boolean][] = [
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8],
  ["image/png", (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ["image/gif", (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46],
  ["image/webp", (b) => b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45],
  ["image/bmp", (b) => b[0] === 0x42 && b[1] === 0x4d],
];
const 扩展类型: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", mp4: "video/mp4", mov: "video/quicktime", pdf: "application/pdf" };

/**
 * 定存什么类型：图片必须扩展名和内容魔数都对得上才按图片收；其余（含 html / svg 等）一律按下载文件，类型写 octet-stream，
 * 取文件那头只对图片、录音按原类型放出去，别的都是 attachment + sandbox，不会在本站直接打开执行
 */
export function 定类型(名: string, 字节: Uint8Array, 单发 = false): { mime: string; tag: "聊天记录" | null } {
  const 扩 = (名.toLowerCase().split(".").pop() ?? "").trim();
  const 猜 = 扩展类型[扩];
  if (猜 && 是图片(猜) && 图片魔数.some(([m, 对]) => m === 猜 && 对(字节))) return { mime: 猜, tag: null };
  if (猜 && 是音频(猜)) return { mime: 猜, tag: null };
  if (!单发) return { mime: "application/octet-stream", tag: "聊天记录" };
  // 飞书单独发来的原件（1217e）：录音按扩展名认（.opus 还要文件开头是 OggS）；.txt 照旧「聊天记录」；pdf、视频、别的文件 = 普通附件
  if (扩 === "opus") return 字节[0] === 0x4f && 字节[1] === 0x67 && 字节[2] === 0x67 && 字节[3] === 0x53 ? { mime: "audio/ogg", tag: null } : { mime: "application/octet-stream", tag: null };
  const 音 = 猜音频类型(名);
  if (音) return { mime: 音, tag: null };
  return { mime: "application/octet-stream", tag: 扩 === "txt" ? "聊天记录" : null };
}

export type 挂结果 = { 序号: number; 名: string; 附件id: string }[];
export type 没存 = { 序号: number; 名: string; 原因: string };

export type 挂依赖 = {
  /** 当前（发送人）能不能往这条跟进传附件：默认 认父记录 */
  认权: (followUpId: string) => Promise<string | null>;
  /** 已有几个 */
  已有: (followUpId: string) => Promise<number>;
  存: (x: { followUpId: string; name: string; mime: string; 字节: Uint8Array; tag: string | null }) => Promise<{ id: string }>;
  /** 跨进程占位（231A）：占到返回释放函数，别处占着返回 null；不给 = 只有进程内排队 */
  占挂位?: (入站id: string, 现在: number) => Promise<(() => Promise<void>) | null>;
};

/** 把暂存里选中的序号挂到跟进上。认权失败 = 全部没存（原因同一句）。单个失败跳过 */
/** 同一入站同时只挂一次（连点 / 第二次落在「跟进已写、还没标已写入」之间）：同进程排队，已挂成的序号记下附件 id，第二次直接认 */
const 挂队 = 全进程一份("挂队@feishu-attach.ts", () => new Map<string, Promise<unknown>>());
const 已挂记 = 全进程一份("已挂记@feishu-attach.ts", () => new Map<string, { 时: number; 序们: Map<number, string> }>());
const 已挂记上限 = 500;
export async function 挂附件们(followUpId: string, 要挂: number[], 入站id: string, 依赖: 挂依赖, 根 = 暂存根(), 现在: () => number = Date.now): Promise<{ 存了: 挂结果; 没存: 没存[] }> {
  const 键 = `${根}\0${入站id}\0${followUpId}`;
  const 前 = 挂队.get(键) ?? Promise.resolve();
  const 本 = 前.catch(() => null).then(() => 挂附件们内(followUpId, 要挂, 入站id, 依赖, 根, 现在, 键));
  挂队.set(键, 本);
  try {
    return await 本;
  } finally {
    if (挂队.get(键) === 本) 挂队.delete(键);
  }
}
async function 挂附件们内(followUpId: string, 要挂: number[], 入站id: string, 依赖: 挂依赖, 根: string, 现在: () => number, 键: string): Promise<{ 存了: 挂结果; 没存: 没存[] }> {
  const 清单 = new Map(读暂存清单(入站id, 根).map((x) => [x.序号, x]));
  const 存了: 挂结果 = [];
  const 没存: 没存[] = [];
  const 序们 = [...new Set(要挂)];
  if (!序们.length) return { 存了, 没存 };
  const 放 = 依赖.占挂位 ? await 依赖.占挂位(入站id, 现在()).catch(() => null) : undefined;
  if (放 === null) return { 存了, 没存: 序们.map((序) => ({ 序号: 序, 名: 清单.get(序)?.名 ?? "", 原因: "另一处正在挂这条的附件，稍后在跟进里看" })) };
  try {
    return await 挂序们(followUpId, 序们, 入站id, 依赖, 根, 现在, 键, 清单, 存了, 没存);
  } finally {
    await 放?.().catch(() => null);
  }
}
async function 挂序们(followUpId: string, 序们: number[], 入站id: string, 依赖: 挂依赖, 根: string, 现在: () => number, 键: string, 清单: Map<number, { 名: string; 序号: number; 单发?: true }>, 存了: 挂结果, 没存: 没存[]): Promise<{ 存了: 挂结果; 没存: 没存[] }> {
  写挂开始(入站id, 现在(), 根);
  const 拒 = await 依赖.认权(followUpId).catch(() => "没有权限往这条跟进传附件");
  let 已有 = 拒 ? 0 : await 依赖.已有(followUpId).catch(() => 每条最多);
  for (const 序 of 序们) {
    const x = 清单.get(序);
    const 已 = 已挂记.get(键)?.序们.get(序);
    if (已) { 存了.push({ 序号: 序, 名: x?.名 ?? "", 附件id: 已 }); continue; }
    // 清单里没有这一号（暂存没了 / 没写成）：照实记，不静默滤掉。名字由调用方按序号补
    if (拒) { 没存.push({ 序号: 序, 名: x?.名 ?? "", 原因: 拒 }); continue; }
    if (!x) { 没存.push({ 序号: 序, 名: "", 原因: "文件已经不在了" }); continue; }
    const 字节 = 读暂存字节(入站id, 序, 根);
    if (!字节 || !字节.byteLength) { 没存.push({ 序号: 序, 名: x.名, 原因: "文件已经不在了" }); continue; }
    const 超 = 超限说明(x.名, 字节.byteLength, 附件上限字节);
    if (超) { 没存.push({ 序号: 序, 名: x.名, 原因: 超 }); continue; }
    if (已有 >= 每条最多) { 没存.push({ 序号: 序, 名: x.名, 原因: `一条最多挂 ${每条最多} 个附件` }); continue; }
    const { mime, tag } = 定类型(x.名, 字节, x.单发 === true);
    const 不收 = x.单发 ? null : 不收说明(x.名, mime, { followUpId }, tag); // 飞书单独发来的原件放行（普通附件）；网页上传的规矩不变
    if (不收) { 没存.push({ 序号: 序, 名: x.名, 原因: 不收 }); continue; }
    try {
      const a = await 依赖.存({ followUpId, name: x.名, mime, 字节, tag });
      存了.push({ 序号: 序, 名: x.名, 附件id: a.id });
      记已挂(键, 序, a.id, 现在());
      已有++;
    } catch {
      没存.push({ 序号: 序, 名: x.名, 原因: "存盘失败" });
    }
  }
  return { 存了, 没存 };
}

function 记已挂(键: string, 序: number, 附件id: string, 时: number): void {
  const 记 = 已挂记.get(键) ?? { 时, 序们: new Map<number, string>() };
  记.序们.set(序, 附件id);
  已挂记.set(键, 记);
  if (已挂记.size > 已挂记上限) for (const [k, v] of [...已挂记].sort((a, b) => a[1].时 - b[1].时).slice(0, 已挂记.size - 已挂记上限)) if (k !== 键) 已挂记.delete(k);
}

/** 真实依赖（必须在 代某人跑(发送人) 里调）：权限走网页上传同一条链，落库后重算停表 / 无效标记 / 三态同网页上传 */
export async function 真挂依赖(我: { id: string; name: string; email?: string | null; role?: string | null; title?: string | null; avatar?: string | null }): Promise<挂依赖> {
  const [{ 包库 }, { 存附件 }, { recordAudit }, { 认父记录 }] = await Promise.all([
    import("@/lib/pack-db"),
    import("@/lib/biz-core/attachments"),
    import("@/lib/audit"),
    import("@/lib/biz-core/attach-parent-enroll"),
  ]);
  const prisma = 包库("飞书");
  return {
    async 认权(followUpId) {
      const 父 = await 认父记录({ followUpId }, true);
      return "错" in 父 ? 父.错 : null;
    },
    已有: (followUpId) => 读附件("飞书").attachment.count({ where: { followUpId } }),
    占挂位: async (id, 现在) => (await import("@/packs/feishu/lib/feishu-write-mark")).占挂位(id, 现在),
    async 存(x) {
      const a = await 存附件(prisma, { 挂在: { followUpId: x.followUpId }, name: x.name, mime: x.mime, 字节: x.字节, userId: 我.id, tag: x.tag });
      await recordAudit({ user: 我 as never, action: "create", entity: "Attachment", entityId: a.id, summary: `飞书转来的聊天记录：给沟通记录加了${x.tag ? `${x.tag}` : 是图片(x.mime) ? "图片" : 是音频(x.mime) ? "录音" : "文件"}「${x.name}」`, detail: { followUpId: x.followUpId, 名字: x.name, 大小: a.size, 来源: "飞书" } }).catch(() => null);
      return a;
    },
  };
}

/** 挂完后收尾：重算停表、无效标记、三态（和网页上传同三件，出错吞掉） */
export async function 挂后收尾(followUpId: string): Promise<void> {
  try {
    const [{ 包库, 整库 }, { 附件落库后重算停表 }, { 记无效标记 }, { 存沟通后重算三态, 补记首次有效 }] = await Promise.all([
      import("@/lib/pack-db"),
      import("@/lib/enterprise/reply-overdue"),
      import("@/lib/enterprise/meaningless-dup"),
      import("@/lib/enterprise/tri-state-db"),
    ]);
    const prisma = 包库("飞书");
    await 附件落库后重算停表(followUpId);
    await 记无效标记(整库("飞书"), followUpId).catch(() => null);
    // 248：附件是写完跟进才挂的，写的时候纪要短被判无效 → 挂完按原文再算一次首次有效（拨钟在下面的重算三态里一起补）
    const { 看全部 } = await import("@/lib/team-scope");
    await 看全部(() => 补记首次有效(整库("飞书"), followUpId)).catch(() => null); // 只负责项目的人限定读读不到这条（T-0808）
    const f = await 看全部(() => 读沟通原文("飞书").followUp.findUnique({ where: { id: followUpId }, select: { customerId: true } })); // 只负责项目的人看不到客户（T-0806）
    await 存沟通后重算三态(f?.customerId);
  } catch (e) {
    console.warn("[feishu-attach] 挂附件后重算没跑完", e instanceof Error ? e.message : "");
  }
}

/** 撤掉一个已挂的附件：权限同网页删附件（认附件父记录 "删"）；返回 null = 删了，否则原因 */
export async function 撤附件(附件id: string, 我: { id: string; name: string }, 限定跟进id: string): Promise<string | null> {
  const [{ 包库 }, { 删附件 }, { recordAudit }, { 认附件父记录 }, { 读大小 }] = await Promise.all([
    import("@/lib/pack-db"),
    import("@/lib/biz-core/attachments"),
    import("@/lib/audit"),
    import("@/lib/biz-core/attach-parent-enroll"),
    import("@/lib/attachment-rules"),
  ]);
  const prisma = 包库("飞书");
  // 只删挂在这条跟进上的（附件 id 来自库里的清单，这里再核一次）
  const a = await 读附件("飞书").attachment.findFirst({ where: { id: 附件id, followUpId: 限定跟进id } });
  if (!a) return null;
  const 父 = await 认附件父记录(a, "删");
  if ("错" in 父) return 父.错;
  await 删附件(prisma, a.id);
  await recordAudit({ user: 我 as never, action: "delete", entity: "Attachment", entityId: a.id, summary: `飞书卡片取消勾选，删了${父.叫法}的附件「${a.name}」（${读大小(a.size)}）`, detail: { 名字: a.name, 大小: a.size, 来源: "飞书" } }).catch(() => null);
  return null;
}

/** 聊天原文存成附件「聊天原文.txt」（E-1374：正文只放总结；不受勾选影响，默认必挂）。
 *  已有同名附件 / 正文本身就是原文（没配 AI）/ 压缩包里的聊天 txt 已挂上 = 不重复存。失败返回原因（调用方写进卡片），入站行里原文仍在 */
export const 原文附件名 = "聊天原文.txt";
export async function 挂聊天原文(x: { followUpId: string; 原文: string; 正文: string; 已挂名们: string[]; 已有同名: boolean }, 依赖: 挂依赖): Promise<{ 结果: "挂了" | "不用挂" } | { 结果: "没挂"; 原因: string }> {
  const 原 = x.原文.trim();
  if (!原 || x.正文.trim() === 原 || x.已有同名) return { 结果: "不用挂" };
  // 只有压缩包自带的聊天文本才算「已带原文」；别的无关 .txt（报价单、需求清单……）在场，原文照挂
  if (x.已挂名们.some((n) => /^(聊天记录|微信聊天[^/]*)\.txt$/i.test(n.trim()))) return { 结果: "不用挂" };
  try {
    const 拒 = await 依赖.认权(x.followUpId);
    if (拒) return { 结果: "没挂", 原因: 拒 };
    await 依赖.存({ followUpId: x.followUpId, name: 原文附件名, mime: "application/octet-stream", 字节: new TextEncoder().encode(x.原文), tag: "聊天记录" });
    return { 结果: "挂了" };
  } catch {
    return { 结果: "没挂", 原因: "存盘失败" };
  }
}
