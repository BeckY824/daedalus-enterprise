/**
 * 企业版录音点评 · 录音的读写库 + 落盘（11-22，录音点评 PR2：录音存储与上传）。判定全在 rec.ts，文件在 rec-store.ts。
 *
 * - 开关：录音点评开着()——Setting「enterprise.coachRec.on」存 JSON true 才算开，默认关。关着时接口全拒（404）、页面和现在一样。
 *   设置页「语音转文字」那块在 PR4 才有；PR2 合进 main 后随别的修复上 c2，入口也不出。
 * - 写只走 主题写()（lib/team-scope.ts 主题表 含 EntCoachRecording）：销售教练是只读角色，也要能传录音；切换视图照样拦。
 * - 读：项目用 defaultClient 取（不过限定、不滤回收站，冻结要看 deletedAt），每个入口先判（rec.ts）。
 * - 留痕：开始、传完、放弃各一条；文件名里的号码在留痕里一律打码（文件名打码，连号码带日期的长串也认）。
 * - 传完同时只许一个（PR2 审查必修 1）：库里占位（上传中的行 endedAt 记上占位时刻，跨进程）+ 进程内按录音编号的锁；
 *   第二个请求不再拼一遍，直接回现状（拼好了回待提交，别的进程还在拼回 409「正在合成」）。占位期间不收新片。
 * - 不是沟通记录：不碰三态、冷项目、额度、下一步计划、节点（同主题，P-教练-10）。
 * - PR4（11-22）：提交整理 / 重试整理（待提交 / 整理失败 → 转写中，转写钟在 rec-jobs.ts）；录音可用 = 开关 + 密钥 + ffmpeg 自检；
 *   删掉文件以后记 audioPurgedAt；传完占位被别的请求接手时，原来那个请求不再删目录（重读一遍，真放弃了才删）。
 */
import { prisma, defaultClient } from "@/lib/prisma"; import { 页面停用清理 } from "./rec-keep-old";
import { 主题写 } from "@/lib/team-scope";
import { recordAudit } from "@/lib/audit";
import { getSetting } from "@/lib/settings";
import { 有规矩 } from "@/lib/house-rules";
import { 系统 } from "@/lib/project-core/timeout";
import { 读组织 } from "@/lib/biz-core/org";
import { 权限项目选, type 谁 } from "@/lib/biz-core/permissions";
import { 文件名打码, 打码还原, 还原超长话, 有对不上的码, 内容变了话, 版本变了 } from "@/lib/biz-core/notice-mask";
import { 正在切换视图 } from "@/lib/biz-core/view-as"; import { 收掉到期提醒 } from "./rec-notice";
import { 项目给看档 } from "@/lib/biz-core/pool-line-scope";
import {
  不能开始话, 不能传片话, 能看录音进度, 不能放弃话, 能听原声, 给人看的文件名, 给人看的文字, 规整文件名, 开始输入问题, 片们问题,
  认录音格式, 片上限字节, 文件上限字节, 每人未完成上限, 草稿状态, 是录音格式, 是录音编号, 拼合占位毫秒,
  能补段, 认打断, 读打断们, 认令牌, type 打断,
  type 录音状态, type 录音来源, 是停录因, 停录因, 草稿到期给人看, 坏段话, 自动删头, 自动删话, 收片磁盘至少剩字节, 没发出条件 } from "./rec";
import { 录音目录, 写片, 已收片, 删片, 删段片, 拼段, 段文件, 片段格式, 删录音文件, 读段令牌, 写段令牌, 片超限, 片读超时 } from "./rec-store";
import { 读磁盘剩, 不让新录话 } from "./rec-storage"; export { 读存储情况, 忘掉存储情况, type 存储情况 } from "./rec-storage"; // 容量闸（T-0519 拆出去）
import { 没声音话 } from "./rec-sound";
import { consumeUserAiQuota } from "@/lib/ai-quota";
import { 选通道 } from "../asr/channel";
import { 主题标题上限, 主题内容上限, type 主题项目 } from "@/lib/biz-core/rec-words";

/** 存草稿：主题、要点都能空（下次接着写），不超上限 */
function 草稿输入问题(x: { title?: unknown; body?: unknown }): string | null {
  if ((x.title !== undefined && x.title !== null && typeof x.title !== "string") || (x.body !== undefined && x.body !== null && typeof x.body !== "string")) return "主题、要点要是文字";
  if (String(x.title ?? "").trim().length > 主题标题上限) return `主题最多 ${主题标题上限} 字`;
  if (String(x.body ?? "").trim().length > 主题内容上限) return `要点最多 ${主题内容上限} 字`;
  return null;
}
import { ffmpeg自检 } from "../asr/ffmpeg"; import { 本人删收着的 } from "./rec-restore"; import { 不能录沟通话, 沟通录音开着, 沟通录音没开放话 } from "../follow-rec"; import { 是已存沟通录音, 看已存录音, 删已存录音, type 已存录音给界面 } from "../follow-rec-saved";
import { 没配好话 } from "@/lib/ai-tab-name";
import { 搬归属 } from "@/lib/packs-paused";
/** 开关的 Setting 键（PR4 设置页「语音转文字」拨的就是它；没有这一行 = 关） */
export const 录音点评开关键 = "enterprise.coachRec.on";
/** 开 / 关 / 不是企业版（F-071：开关关着时库里的草稿还能保存、删掉，所以要分开「关」和「不是企业版」） */
export async function 录音点评状态(): Promise<"开" | "关" | "无"> {
  if (!有规矩("教练")) return "无";
  return (await getSetting<boolean>(录音点评开关键)) === true ? "开" : "关";
}
export async function 录音点评开着(): Promise<boolean> {
  return (await 录音点评状态()) === "开";
}
export const 没开放话 = "录音点评还没开放"; const 用途开着 = (用途: string) => (用途 === "沟通" ? 沟通录音开着() : 录音点评开着()); /** 后台转写、整理、清理现在该管哪几种 */ export const 开着的用途 = async () => [...((await 录音点评开着()) ? ["点评"] : []), ...((await 沟通录音开着()) ? ["沟通"] : [])]; // 用途从库里那行读（T-0519）
/** 这条录音的用途没开放 = 拒；不是本人的按点评算，不露别人那条是什么 */
export const 关着 = async (r: { authorId: string; purpose: string } | null, me: 谁): Promise<错 | null> => { const 用途 = r?.authorId === me.id ? r.purpose : "点评"; return (await 用途开着(用途)) ? null : 不行(用途 === "沟通" ? 沟通录音没开放话 : 没开放话, 404); };
export const 不能录话 = async (用途: string, me: 谁, p: 主题项目 & { id: string }, org: Awaited<ReturnType<typeof 读组织>>) => (用途 === "沟通" ? 不能录沟通话(me, p.id, org) : 不能开始话(me, p, org));

/**
 * 录音点评能不能用（PR4，方案 PR4「放开条件 = 开关开 + 密钥在 + 自检过」）：开关开着、转写通道配好（密钥在，或者 3703 的假通道）、
 * ffmpeg 自检过（结果进程里记 10 分钟）。不能用时：客户页不出「传录音文件」、待提交卡的「提交整理」灰着，已有的草稿照样看得到、删得掉
 */
export async function 录音可用(用途 = "点评"): Promise<boolean> {
  if (!(await 用途开着(用途))) return false;
  if (!(await 选通道())) return false;
  return (await ffmpeg自检()).ok;
}

export type 人 = 谁 & { name: string };
export type 错 = { ok: false; error: string; 状态: number };
export type 结果<T = object> = ({ ok: true } & T) | 错;
export const 不行 = (error: string, 状态: number): 错 => ({ ok: false, error, 状态 });

const 项目选 = { id: true, name: true, ...权限项目选 } as const;
type 项目行 = { id: string; name: string; ownerId: string; creatorId: string | null; pooledAt: Date | null; bizLine: string | null; deletedAt: Date | null; result: string | null;
  phase: string; awaitAssignAt: Date | null; scheduledAssignAt: Date | null; members: { userId: string }[] };
export async function 读项目(projectId: unknown): Promise<(主题项目 & { id: string; name: string }) | null> {
  if (typeof projectId !== "string" || !/^[\w-]{1,64}$/.test(projectId)) return null;
  const p = (await defaultClient.project.findUnique({ where: { id: projectId }, select: 项目选 })) as 项目行 | null;
  return p ? { ...p, 已加入: p.members.map((m) => m.userId) } : null;
}

const 录音选 = { id: true, purpose: true, followUpId: true, projectId: true, authorId: true, status: true, sourceKind: true, fileName: true, format: true, bytes: true, chunks: true, segCount: true, audioPath: true, durationMs: true, error: true, deletedAt: true, audioPurgedAt: true, startedAt: true, endedAt: true, createdAt: true, updatedAt: true, remindedAt: true, recToken: true, heldStatus: true,
  transcript: true, draftTitle: true, draftBody: true, interrupts: true } as const;
type 录音库行 = { id: string; purpose: string; followUpId: string | null; projectId: string; authorId: string; status: string; sourceKind: string; fileName: string | null; format: string | null; bytes: number | null; chunks: number; segCount: number;
  audioPath: string | null; durationMs: number | null; error: string | null; deletedAt: Date | null; audioPurgedAt: Date | null; startedAt: Date; endedAt: Date | null; createdAt: Date; updatedAt: Date; remindedAt: Date | null; recToken: string | null; heldStatus: string | null;
  transcript: string | null; draftTitle: string | null; draftBody: string | null; interrupts: string | null };
export async function 读录音(id: unknown): Promise<录音库行 | null> {
  if (!是录音编号(id)) return null;
  return defaultClient.entCoachRecording.findUnique({ where: { id }, select: 录音选 });
}

/** 给界面的一条（只给录的人自己） */
export type 录音给界面 = {
  /** 沟通录音才有 */ 用途?: "沟通"; id: string; status: 录音状态; sourceKind: 录音来源; 文件名: string | null; 总字节: number | null; 已收字节: number;
  已收片: { 段: number; 片: number; 字节: number }[]; 格式: string | null; 开始于: string; 更新于: string; 能听: boolean;
  /** 服务端 ffprobe 算的时长（PR3 起录的传完就算；PR4 提交整理时再按规整后的文件算一遍） */
  时长毫秒: number | null;
  /** 拼好了几段（「再按住补一段」接在后面，PR3） */
  段数: number;
  /** 录着被打断的（第几段、在第几秒、什么原因）：卡上写「录音在 0:42 被打断（…），已录部分已保存」 */
  打断们: 打断[];
  /** 能「再按住补一段」 */
  能补: boolean;
  /** 当前这次录音的幂等号（只给录的人自己）：草稿条「接着传」带着它传片，服务端才认 */
  令牌?: string | null;
  /** 整理失败的原因（给人看的话）；待确认时是提示（没听清，请自己写） */
  错: string | null;
  /**
   * 确认框要的（PR5）：待确认、整理失败才有——AI 起草的主题、要点（「稍后再发」改过的也在这里），转写全文（转写失败的没有）。
   * 只给录的人自己；销售教练看到的号码打码（给人看的文字）
   */
  确认?: { 主题: string; 要点: string; 转写: string | null };
  /** 草稿哪天自动删（PR6：待提交、待确认、整理失败才有；ISO 时刻） */
  到期于?: string;
  /** 几段里有放不出声音、没转的（T-0871）：「第 2 段录音坏了……」 */
  坏段话?: string;
};
async function 给界面(me: 谁, r: 录音库行, 判: 主题项目 | null): Promise<录音给界面> {
  const org = await 读组织();
  const 片们 = r.status === "上传中" ? await 已收片(录音目录(r)) : [];
  const 到期 = !r.deletedAt && (r.status === "待提交" || r.status === "待确认" || r.status === "整理失败") ? 草稿到期给人看(r, Date.now()) : null;
  const 坏 = 坏段话(r.interrupts);
  const 已收字节 = r.status === "上传中" ? 片们.reduce((a, x) => a + x.字节, 0) : r.bytes ?? 0;
  return {
    ...(r.purpose === "沟通" ? { 用途: "沟通" as const } : {}), id: r.id, status: r.status as 录音状态, sourceKind: r.sourceKind as 录音来源, 文件名: 给人看的文件名(r.fileName, me, org, 判), 总字节: r.bytes, 已收字节,
    已收片: 片们, 格式: r.format, 开始于: r.startedAt.toISOString(), 更新于: r.updatedAt.toISOString(),
    能听: !!判 && !!r.audioPath && 能听原声(me, r, 判, org),
    时长毫秒: r.durationMs, 错: r.status === "整理失败" || r.status === "待确认" ? r.error : null,
    段数: r.segCount, 打断们: 读打断们(r.interrupts), 能补: r.authorId === me.id && 能补段(r), 令牌: r.authorId === me.id ? r.recToken : null,
    ...(r.status === "待确认" || r.status === "整理失败"
      ? { 确认: { 主题: 给人看的文字(r.draftTitle, me, org, 判) ?? "", 要点: 给人看的文字(r.draftBody, me, org, 判) ?? "", 转写: 给人看的文字(r.transcript, me, org, 判) } }
      : {}),
    ...(到期 && !(await 页面停用清理()) ? { 到期于: 到期.toISOString() } : {}), ...(坏 ? { 坏段话: 坏 } : {}),
  };
}

/** 开始一条（传文件：报文件名、大小；录音 PR3 起用）。填写人 = 当前登录的人，不收 authorId */
export async function 开始录音(me: 人, 输入: { 用途?: unknown; projectId?: unknown; sourceKind?: unknown; fileName?: unknown; bytes?: unknown; mime?: unknown; 令牌?: unknown }): Promise<结果<{ 录音: 录音给界面 }>> {
  const 用途 = 输入.用途 === undefined ? "点评" : 输入.用途; if (用途 !== "点评" && 用途 !== "沟通") return 不行("录音用途不对", 400);
  if (!(await 用途开着(用途))) return 不行(用途 === "沟通" ? 沟通录音没开放话 : 没开放话, 404);
  const p = await 读项目(输入.projectId);
  if (!p) return 不行("项目不在了，刷新看看", 404);
  const org = await 读组织();
  const 不能 = await 不能录话(用途, me, p, org);
  if (不能) return 不行(不能, 403);
  const 问题 = 开始输入问题(输入);
  if (问题) return 不行(问题, 400);
  // 同号再来（请求到了、回应丢了的重试）：回同一条，不多建
  const 令牌 = 认令牌(输入.令牌);
  if (令牌) {
    const 已有 = await defaultClient.entCoachRecording.findFirst({ where: { authorId: me.id, projectId: p.id, purpose: 用途, recToken: 令牌, deletedAt: null, status: "上传中" }, select: 录音选 });
    if (已有) return { ok: true, 录音: await 给界面(me, 已有, p) };
  }
  const 没完 = await defaultClient.entCoachRecording.count({ where: { authorId: me.id, status: "上传中", deletedAt: null } });
  if (没完 >= 每人未完成上限) return 不行(`你还有 ${没完} 条没传完的录音，先接着传完或删掉几条再开新的`, 429);
  const 上传 = 输入.sourceKind === "上传";
  const 满话 = await 不让新录话(用途, 上传 ? (输入.bytes as number) : 0);
  if (满话) return 不行(满话, 409);
  const fileName = 上传 ? 规整文件名(输入.fileName) : null;
  const mime = typeof 输入.mime === "string" ? 输入.mime.slice(0, 100) : null;
  const r = await 主题写(() => prisma.entCoachRecording.create({
    data: { purpose: 用途, projectId: p.id, authorId: me.id, status: "上传中", sourceKind: String(输入.sourceKind), fileName, mime, bytes: 上传 ? (输入.bytes as number) : null, recToken: 令牌 },
    select: 录音选,
  }));
  await recordAudit({ user: me, action: "create", entity: "EntCoachRecording", entityId: r.id, summary: `开始${上传 ? `传录音文件「${文件名打码(fileName ?? "")}」` : "录音"}（项目「${p.name}」）`, detail: { 来源: 输入.sourceKind, 字节: r.bytes } });
  return { ok: true, 录音: await 给界面(me, r, p) };
}

const 沟通停录话 = async (me: 谁, r: 录音库行, p: 主题项目 & { id: string }) => { const org = await 读组织(); return 不能传片话(me, r, p, org, !(await 不能录沟通话(me, p.id, org))); };
/** 判一条能不能接着传（传片、传完共用）：回录音行和项目 */
async function 认能传(me: 人, id: unknown, 关着也行 = false): Promise<结果<{ r: 录音库行; p: 主题项目 & { id: string; name: string } }>> {
  const r = await 读录音(id), 关 = 关着也行 ? null : await 关着(r, me); if (关) return 关;
  if (!r || r.authorId !== me.id) return 不行("找不到这条录音", 404); // 别人的录音：和不存在一个说法，不露编号是否存在
  const p = await 读项目(r.projectId);
  if (!p) return 不行("项目不在了，刷新看看", 404);
  const 原话 = r.purpose === "沟通" ? await 沟通停录话(me, r, p) : 不能传片话(me, r, p, await 读组织()); // 自己要回避的（项目打不开）：不告诉他进了公海、被删了，只说没有权限
  const 不能 = 是停录因(原话) && (await 项目给看档(me, [p.id])).get(p.id) === "回避" ? 停录因.没权限 : 原话;
  if (不能) return 不行(不能, r.status === "上传中" && !r.deletedAt ? 403 : 409);
  return { ok: true, r, p };
}

/** 这条正在被某个请求拼合（库里占位还没过期） */
const 拼合占着 = (r: { status: string; endedAt: Date | null }, 现在 = Date.now()) => r.status === "上传中" && !!r.endedAt && r.endedAt.getTime() > 现在 - 拼合占位毫秒;
const 正在合成话 = "正在合成录音文件，稍等几秒再看", 刚又收到话 = "刚又收到了一段，请刷新再选";
const 别的一次话 = "这条录音已经被另一次录音接着在用，先到草稿条接着传或保存";
export const 没传完话 = "这条还有一段没传完，先到草稿条接着传或保存";

/**
 * 收一片（PUT chunk/:seg/:seq）。每片都重判权限（开始以后丢了权限的就停）；同一片重复传按片号覆盖；正在拼合的不收。
 * 总量不超过 200MB（补段时连前面拼好的段 r.bytes 一起算，PR3 审查；传文件另不超过开始时报的大小）；每段第 0 片都认文件头，认不出的当场删、拒收；录音各段格式可以不一样（补录换了设备、浏览器，T-0871），拼段按各段自己的格式存、规整时统一；
 * 传文件的第一片就不是录音：这一条直接放弃，不留空的「上传中」占着每人 5 条的名额；录音的留着，本机那一段还能从草稿条另存（T-0871）；
 * 补段（前面已经有拼好的段）被拒的只拒这一片，整条留着（PR3 审查：不能把前面的段弄丢）
 */
export async function 收一片(me: 人, id: unknown, 段: number, 片: number, 体: ReadableStream<Uint8Array> | null, 声明字节: number | null, 令牌输入?: unknown): Promise<结果<{ 字节: number; 已收字节: number }>> {
  const 认 = await 认能传(me, id);
  if (!认.ok) return 认;
  const r = 认.r; // 这一条已有幂等号：片必须带同一个号（别的入口 / 别的标签页 / 迟到的旧请求写不进来）；老录音（没号）照旧
  const 令牌 = 认令牌(令牌输入);
  if (r.recToken && 令牌 !== r.recToken) return 不行(别的一次话, 409);
  if (拼合占着(r)) return 不行(正在合成话, 409);
  if (r.sourceKind === "上传" && 段 !== 1) return 不行("传文件只有一段", 400);
  if (段 <= r.segCount) return 不行("这一段已经传完了", 409); // 补段（PR3）：已经拼好的段不能再往里传
  const 盘 = await 读磁盘剩();
  if (盘 !== null && 盘 < 收片磁盘至少剩字节) return 不行("服务器磁盘快满了，这一段没存上，请联系系统管理员", 409);
  const dir = 录音目录(r);
  if (r.recToken) {
    // 这一段的片记着是哪一次写的：第 0 片换了号 = 新的一次接手，旧片整段清掉；不是第 0 片号又对不上就拒（旧的迟到片）
    const 记 = await 读段令牌(dir, 段);
    if (记 && 记 !== r.recToken) {
      if (片 !== 0) return 不行(别的一次话, 409);
      await 删段片(dir, 段);
    }
    // 有号的这一条，第 0 片到来时段目录里有片却没 .tok（没写完号就被打断 / 号文件丢了）= 来历不明的片，也整段清掉；没号的老录音不进这个分支
    if (!记 && 片 === 0 && (await 已收片(dir)).some((x) => x.段 === 段)) await 删段片(dir, 段);
    if (记 !== r.recToken) await 写段令牌(dir, 段, r.recToken);
  }
  const 别的片 = (await 已收片(dir)).filter((x) => !(x.段 === 段 && x.片 === 片));
  const 已拼字节 = r.sourceKind !== "上传" && r.segCount ? r.bytes ?? 0 : 0;
  const 别的字节 = 别的片.reduce((a, x) => a + x.字节, 0);
  const 总上限 = r.sourceKind === "上传" && r.bytes ? Math.min(r.bytes, 文件上限字节) : 文件上限字节;
  const 本片上限 = Math.min(片上限字节, 总上限 - 已拼字节 - 别的字节);
  if (声明字节 !== null && 声明字节 > 片上限字节) return 不行(`一片最多 ${片上限字节 / 1024 / 1024}MB`, 413);
  if (本片上限 <= 0 || (声明字节 !== null && 声明字节 > 本片上限)) return 不行(r.sourceKind === "上传" ? "传的比文件本身还多，请重新选文件" : `录音超过 ${文件上限字节 / 1024 / 1024}MB`, 413);
  // 每收一片都顶一下 updatedAt（T-0871）：补段的片只写盘、不改别的列，到期清理按 updatedAt 认「刚动过」。先顶再写盘：和清理谁先改到库算谁的，清理先放弃了的这里改不到、不收
  const 动 = await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, status: "上传中", deletedAt: null }, data: { updatedAt: new Date() } }));
  if (动.count !== 1) { const 再 = await 认能传(me, id); return 再.ok ? 不行("这条录音刚变了，刷新看看", 409) : 再; } // 这一刻项目刚进公海 / 被删：说真原因
  let 写: { 字节: number; 头: Uint8Array };
  try {
    写 = await 写片(dir, 段, 片, 体, 本片上限);
  } catch (e) {
    if (e instanceof 片超限) return 不行(本片上限 >= 片上限字节 ? `一片最多 ${片上限字节 / 1024 / 1024}MB` : r.sourceKind === "上传" ? "传的比文件本身还多，请重新选文件" : `录音超过 ${文件上限字节 / 1024 / 1024}MB`, 413);
    if (e instanceof 片读超时) return 不行("网络断了，这一片没传完", 408);
    throw e;
  }
  if (写.字节 === 0) {
    await 删片(dir, 段, 片);
    return 不行("这一片是空的", 400);
  }
  let 格式 = r.format;
  if (片 === 0) {
    const 上传 = r.sourceKind === "上传";
    const 认出 = 认录音格式(写.头);
    if (!认出 || (上传 && r.format && 认出 !== r.format)) {
      // 这一段一片都还没收（补段被拒最常见）：连这一段的片目录一起删，不留空的 seg-NN（11-22 实操：补段被拒后目录里剩 seg-02）
      if (别的片.some((x) => x.段 === 段)) await 删片(dir, 段, 片);
      else await 删段片(dir, 段);
      if (上传 && !别的片.length) await 弃掉空的(me, r);
      // 网页录、飞书录（跟进 11-22）：说录音的话，不说「文件」；传文件的照旧列能收的格式
      return 不行(认出 ? "这个文件和前面传的格式不一样，请重新选文件" : 上传 ? "认不出这个文件的格式：只收 m4a、mp3、wav、aac、amr、ogg、flac、mp4、3gp、webm 录音" : "这一段录音的格式认不出来", 415);
    }
    格式 = 段 === 1 ? 认出 : 格式 ?? 认出; // 库里记第 1 段的格式
  }
  const 片数 = 别的片.length + 1;
  // 补段（PR3）时 chunks 记的是前面拼好的片数，传完再加上这回的；这时不按收着的片数改它
  const 改 = { ...(r.segCount ? {} : { chunks: 片数 }), ...(格式 !== r.format ? { format: 格式 } : {}) };
  if (Object.keys(改).length) await 主题写(() => prisma.entCoachRecording.update({ where: { id: r.id }, data: 改 }));
  return { ok: true, 字节: 写.字节, 已收字节: 别的字节 + 写.字节 };
}

/** 第一片就不是录音、一片都没收：这一条直接放弃（同 放弃录音，留痕写明为什么） */
async function 弃掉空的(me: 人, r: 录音库行): Promise<void> {
  const 改 = await 主题写(() => prisma.entCoachRecording.updateMany({
    where: { id: r.id, status: "上传中", deletedAt: null },
    data: { status: "已放弃", deletedAt: new Date() },
  }));
  if (改.count !== 1) return;
  await 删录音文件(r);
  await 记音频已删(r.id);
  await recordAudit({ user: me, action: "delete", entity: "EntCoachRecording", entityId: r.id, summary: `${r.fileName ? `录音文件「${文件名打码(r.fileName)}」` : "录音"}认不出格式，没收、已放弃` });
}

/** 文件删掉以后记上 audioPurgedAt（PR4 修 PR2 审查遗留）：删成功才记；已经记过的不改 */
export async function 记音频已删(id: string): Promise<void> {
  await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id, audioPurgedAt: null }, data: { audioPurgedAt: new Date() } }));
}

/** 传完的第二个请求回现状：拼好了 = 待提交（当成功）；别的进程还在拼 = 409；已放弃 = 409 */
async function 传完现状(me: 人, id: string): Promise<结果<{ 录音: 录音给界面 }>> {
  const r = await 读录音(id);
  if (!r || r.authorId !== me.id) return 不行("找不到这条录音", 404);
  if (r.deletedAt || r.status === "已放弃") { const 再 = await 认能传(me, id, true); return 再.ok ? 不行("这条录音已经放弃了", 409) : 再; }
  if (r.status === "上传中") return 不行(拼合占着(r) ? 正在合成话 : "还没传完", 409);
  return { ok: true, 录音: await 给界面(me, r, await 读项目(r.projectId)) };
}

/** 进程内：正在拼合的录音编号 → 那次传完（同一进程里第二个请求等它做完再回现状，不再拼一遍） */
const 拼合中 = new Map<string, Promise<unknown>>();

/**
 * 传完（POST finish）：片齐了（传文件另核总字节），每段拼成一个文件、删片，进「待提交」。
 * 同时只许一个：先过进程内锁，再在库里占位（上传中、endedAt 空或占位已过期 → 记上占位时刻）；占不到 / 已经传完的回现状，不再拼
 */
export async function 传完(me: 人, id: unknown, 打断输入?: unknown, 令牌输入?: unknown): Promise<结果<{ 录音: 录音给界面 }>> {
  // 开关关着也认（12-08 F-071）：库里还在的草稿能「保存」（收尾拼合），只是不能再收新片、不能新录；企业版以外照旧拒
  if ((await 录音点评状态()) === "无") return 不行(没开放话, 404);
  const 令牌 = 认令牌(令牌输入);
  const 在拼 = 是录音编号(id) ? 拼合中.get(id) : undefined;
  if (在拼) {
    await 在拼.catch(() => {});
    return 传完现状(me, id as string);
  }
  const 先看 = await 读录音(id);
  if (先看 && 先看.authorId === me.id && !先看.deletedAt && 先看.status === "待提交") return 传完现状(me, 先看.id);
  const 认 = await 认能传(me, id, true);
  if (!认.ok) return 认;
  const { r, p } = 认;
  // 带了号、和这一条现在的号对不上 = 别的一次录音（或迟到的旧请求）：不拼、不动片。没带号（草稿条「保存已传的」，录的人自己点）按这一条现在的号拼
  if (令牌 && r.recToken && 令牌 !== r.recToken) return 不行(别的一次话, 409);
  const 没声 = 令牌 || r.sourceKind === "上传" ? null : await 没声音话(r); // 录的那边自己停的（带号）不拦
  if (没声) return 不行(没声, 409);
  if (拼合中.has(r.id)) return 传完(me, id, 打断输入, 令牌输入);
  const 做 = 拼合一条(me, r, p, r.sourceKind === "上传" ? null : 认打断(打断输入));
  拼合中.set(r.id, 做);
  try {
    return await 做;
  } finally {
    拼合中.delete(r.id);
  }
}

async function 拼合一条(me: 人, r: 录音库行, p: { name: string }, 打断: { 秒: number; 原因: 打断["原因"] } | null): Promise<结果<{ 录音: 录音给界面 }>> {
  const 占位 = new Date();
  const 占 = await 主题写(() => prisma.entCoachRecording.updateMany({
    where: { id: r.id, status: "上传中", deletedAt: null, OR: [{ endedAt: null }, { endedAt: { lt: new Date(占位.getTime() - 拼合占位毫秒) } }] },
    data: { endedAt: 占位 },
  }));
  if (占.count !== 1) return 传完现状(me, r.id);
  // 没拼成（片不齐、出错）：把占位还回去，好让人接着传、再点传完
  // 拼到一半被收起（T-0889）的行，状态记在 heldStatus 上，位也要还
  const 还位 = () => 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, OR: [{ status: "上传中" }, { heldStatus: "上传中" }], endedAt: 占位 }, data: { endedAt: null } }));
  try {
    const 新行 = (await 读录音(r.id))!;
    const dir = 录音目录(r);
    // 只拼这一次的片：号对不上的段（别的一次留下的旧片）不算，当场删掉；没有记号的是升级前的老片，照旧认
    if (新行.recToken) {
      for (const 段 of new Set((await 已收片(dir)).map((x) => x.段))) {
        if (段 <= 新行.segCount) continue;
        const 记 = await 读段令牌(dir, 段);
        if (记 && 记 !== 新行.recToken) await 删段片(dir, 段);
      }
    }
    const 片们 = await 已收片(dir);
    // 补段（PR3）：前面已经拼好的段（seg-01.<格式>…）不动，这回的片从下一段起
    const 已有段数 = 新行.segCount;
    const 问题 = 片们问题(片们, r.sourceKind, r.sourceKind === "上传" ? r.bytes : null, 已有段数);
    if (问题) {
      await 还位();
      return 不行(问题, 409);
    }
    const 段们 = [...new Set(片们.map((x) => x.段))];
    const 格式们 = await Promise.all(段们.map(async (s) => (r.sourceKind === "上传" ? null : await 片段格式(dir, s)) ?? 新行.format));
    if (!格式们.every(是录音格式)) {
      await 还位();
      return 不行(r.sourceKind === "上传" ? "认不出这个文件的格式" : "这条录音的格式认不出来", 415);
    }
    const 路径们: string[] = [];
    for (const [i, s] of 段们.entries()) 路径们.push(await 拼段(r, s, 格式们[i]));
    const 这回 = 片们.reduce((a, x) => a + x.字节, 0);
    const 总 = 已有段数 && r.sourceKind !== "上传" ? (新行.bytes ?? 0) + 这回 : 这回;
    const 段数 = 已有段数 + 段们.length;
    const 打断们 = 打断 ? [...读打断们(新行.interrupts), { 段: 段数, ...打断 }] : null;
    // 时长（PR3）：录的（不是传的文件）把各段读一遍加起来，给待提交卡写、前端按它管 10 分钟上限；读不出（没装 ffmpeg）就空着，PR4 规整时再算。
    // 补段（PR3 审查）：前面几段的合计已经在 durationMs 里，只读这回新拼的段再加上，不每次把全部段重新解码；前面没算出来（空）的才从头读
    const 时长 = r.sourceKind === "上传" ? null : await 各段时长(r, 已有段数 && 新行.durationMs !== null ? { 从段: 已有段数 + 1, 基: 新行.durationMs } : { 从段: 1, 基: 0 }, 段数);
    const 结果们 = {
      format: 新行.format ?? 格式们[0], chunks: (已有段数 ? 新行.chunks : 0) + 片们.length, segCount: 段数, bytes: 总,
      audioPath: 已有段数 && 新行.audioPath ? 新行.audioPath : 路径们[0], endedAt: new Date(), remindedAt: null,
      ...(打断们 ? { interrupts: JSON.stringify(打断们) } : {}), ...(时长 !== undefined ? { durationMs: 时长 } : {}),
    };
    const 写成 = () => 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, status: "上传中", deletedAt: null, endedAt: 占位 }, data: { status: "待提交", ...结果们 } }));
    const 记传完 = () => recordAudit({ user: me, action: "update", entity: "EntCoachRecording", entityId: r.id, summary: `传完${r.fileName ? `录音文件「${文件名打码(r.fileName)}」` : "录音"}（项目「${p.name}」，${Math.round(总 / 1024)}KB）`, detail: { 片: 片们.length, 段: 段们.length, 格式: [...new Set(格式们)].join("、") } });
    let 改 = await 写成();
    if (改.count !== 1) {
      // 拼的时候被收起了（T-0889）：片已经拼掉，结果记在收着的行上，放回来就是「待提交」
      const 记在收着的 = await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, heldStatus: "上传中", endedAt: 占位, audioPurgedAt: null }, data: { heldStatus: "待提交", ...结果们 } }));
      if (记在收着的.count === 1) {
        await 记传完();
        return 不行("这条录音先收起来了", 409);
      }
      改 = await 写成(); // 两句之间刚被撤销放回来了
    }
    if (改.count !== 1) {
      // 没改到：重读一遍再定（PR4 修 PR2 审查遗留）。真被放弃了（放弃删目录在先、拼好的文件可能在后落下）才再删一遍；
      // 占位过期被别的请求接手、已经拼好进了待提交的，那份文件是接手的请求写的，这里不能删，回现状
      const 现在 = await 读录音(r.id);
      if (现在?.heldStatus) return 不行("这条录音先收起来了", 409);
      if (!现在 || 现在.deletedAt || 现在.status === "已放弃") {
        await 删录音文件(r);
        if (现在) await 记音频已删(r.id);
        return 现在?.error ? 传完现状(me, r.id) : 不行("这条录音刚被放弃了", 409);
      }
      return 传完现状(me, r.id);
    }
    await 记传完();
    return 传完现状(me, r.id);
  } catch (e) {
    await 还位().catch(() => {});
    const 现在 = await 读录音(r.id);
    if (现在 && !现在.heldStatus && (现在.deletedAt || 现在.status === "已放弃")) {
      if (await 删录音文件(r).then(() => true, () => false)) await 记音频已删(r.id).catch(() => {});
      return 现在.error ? 传完现状(me, r.id) : 不行("这条录音刚被放弃了", 409);
    }
    throw e;
  }
}

/** 第 从段…段数 段（各段自己的格式）时长加到 基 上；有一段读不出 = null；ffmpeg 不可用 = undefined（不动库里的） */
async function 各段时长(r: 录音库行, 起: { 从段: number; 基: number }, 段数: number): Promise<number | null | undefined> {
  const { ffmpeg自检, 读时长 } = await import("../asr/ffmpeg");
  if (!(await ffmpeg自检()).ok) return undefined;
  let 合 = 起.基;
  for (let s = 起.从段; s <= 段数; s++) {
    const f = await 段文件(r, s);
    const 毫秒 = f ? await 读时长(f.文件).catch(() => null) : null;
    if (毫秒 === null) return null;
    合 += 毫秒;
  }
  return 合;
}

/**
 * 再按住补一段（POST :id/resume，PR3）：只有录的人；录的（不是传的文件）、待提交、段数没到上限 → 回到上传中，下一段从 段数 + 1 传。
 * 仍要能对这个项目发（开始以后丢了权限、项目进了公海的不能补）。已经是上传中（两个窗口、连点）当成功回现状
 */
export async function 接着录(me: 人, id: unknown, 令牌输入?: unknown): Promise<结果<{ 录音: 录音给界面 }>> {
  const r = await 读录音(id), 关 = await 关着(r, me); if (关) return 关;
  if (!r || r.authorId !== me.id || r.deletedAt) return 不行("找不到这条录音", 404);
  const p = await 读项目(r.projectId);
  if (!p) return 不行("项目不在了，刷新看看", 404);
  // 已经是上传中：只有同一次录音自己的重试（同号，请求到了、回应丢了）当成功；别的入口 / 别的标签页（异号、没带号）一律 409，不动片
  const 令牌 = 认令牌(令牌输入);
  if (r.status === "上传中" && r.sourceKind !== "上传") {
    if (令牌 && r.recToken === 令牌) return { ok: true, 录音: await 给界面(me, r, p) };
    return 不行(没传完话, 409);
  }
  if (!能补段(r)) return 不行(r.sourceKind === "上传" ? "传的文件不能补录" : r.status !== "待提交" ? "这条已经交了，不能再补" : "这条录音段数到上限了，提交以后另录一条", 409);
  const 不能 = await 不能录话(r.purpose, me, p, await 读组织());
  if (不能) return 不行(不能, 403);
  const 满话 = await 不让新录话(r.purpose);
  if (满话) return 不行(满话, 409);
  const 改 = await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, status: "待提交", deletedAt: null }, data: { status: "上传中", endedAt: null, remindedAt: null, recToken: 令牌 } }));
  if (改.count !== 1) return 不行("这条录音刚变了，刷新看看", 409);
  return { ok: true, 录音: await 给界面(me, (await 读录音(r.id))!, p) };
}

/**
 * 丢掉正在录的这一段（POST :id/drop，PR3：上滑取消、不到 1 秒）：只有录的人、上传中。
 * 前面已经拼好的段（补段的情况）留着、回到待提交；一段都没有的 = 整条放弃（同 放弃录音，已收的片当场删）
 */
export async function 丢掉这段(me: 人, id: unknown, 令牌输入?: unknown): Promise<结果<{ 录音: 录音给界面 | null }>> {
  if ((await 录音点评状态()) === "无") return 不行(没开放话, 404); // 开关关着也认：草稿条「保存」可能走这条（12-08 F-071）
  const r = await 读录音(id);
  if (!r || r.authorId !== me.id) return 不行("找不到这条录音", 404);
  if (r.deletedAt || r.status === "已放弃") { if (r.segCount < 1) await 本人删收着的(r, me); return { ok: true, 录音: null }; } // 一段都没拼好的：丢掉 = 删掉
  if (r.status !== "上传中") return { ok: true, 录音: await 给界面(me, r, await 读项目(r.projectId)) };
  // 带了号、和这一条现在的号对不上 = 别的一次录音的 drop（或迟到的旧 drop）：不许删这一次的片。没带号（草稿条，录的人自己点）照旧
  const 令牌 = 认令牌(令牌输入);
  if (令牌 && r.recToken && 令牌 !== r.recToken) return 不行(别的一次话, 409);
  // 这条有号、请求没带号、未拼的段已有片 = 别处（另一个窗口 / 设备）刚又传了一段：没带号的 drop 不许把它删掉，让草稿条刷新再选
  if (r.recToken && !令牌 && (await 已收片(录音目录(r))).some((x) => x.段 > r.segCount)) return 不行(刚又收到话, 409);
  if (r.segCount < 1) {
    const x = await 放弃录音(me, r.id);
    return x.ok ? { ok: true, 录音: null } : x;
  }
  if (拼合占着(r)) return 不行(正在合成话, 409);
  const 改 = await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, status: "上传中", deletedAt: null, segCount: r.segCount, recToken: r.recToken }, data: { status: "待提交", endedAt: new Date(), remindedAt: null } }));
  if (改.count !== 1) return 不行("这条录音刚变了，刷新看看", 409);
  const dir = 录音目录(r);
  for (const 段 of new Set((await 已收片(dir)).map((x) => x.段))) if (段 > r.segCount) await 删段片(dir, 段);
  return { ok: true, 录音: await 给界面(me, (await 读录音(r.id))!, await 读项目(r.projectId)) };
}
/** 放弃 / 删掉（POST abandon）：只有录的人；文件当场删、行打记号。已经放弃的当成功。只删草稿 = 从没保存的草稿那里点的，已挂上沟通的拒 */
export async function 放弃录音(me: 人, id: unknown, 只删草稿 = false): Promise<结果> {
  // 开关关着也能删自己的草稿（12-08 F-071：草稿条在开关关时只留「保存 / 删掉」）
  if ((await 录音点评状态()) === "无") return 不行(没开放话, 404);
  const r = await 读录音(id);
  if (是已存沟通录音(r) && !只删草稿) return 删已存录音(me, r); if (!r || r.authorId !== me.id) return 不行("找不到这条录音", 404);
  if (r.deletedAt || r.status === "已放弃") return 本人删收着的(r, me).then(() => ({ ok: true as const })); // 系统收着的：本人删了就不再放回
  const 不能 = 是已存沟通录音(r) ? "这条录音已经随沟通存好了，要删请到那条沟通上删" : 不能放弃话(me, r);
  if (不能) return 不行(不能, 409);
  const 改 = await 主题写(() => prisma.entCoachRecording.updateMany({
    where: { id: r.id, status: { in: [...草稿状态] }, deletedAt: null },
    data: { status: "已放弃", deletedAt: new Date() },
  }));
  if (改.count !== 1) { const 现 = await 读录音(r.id); if (!现?.deletedAt) return 不行("这条录音刚变了，刷新看看", 409); await 本人删收着的(现, me); return { ok: true }; } // 另一处刚保存 / 发出了：没删；刚被系统收起的照本人删记
  await 删录音文件(r);
  await 记音频已删(r.id);
  const p = await 读项目(r.projectId);
  await recordAudit({ user: me, action: "delete", entity: "EntCoachRecording", entityId: r.id, summary: `删掉${r.fileName ? `录音文件「${文件名打码(r.fileName)}」` : "录音"}${p ? `（项目「${p.name}」）` : ""}` });
  return { ok: true };
}

/** 看进度（GET :id/status，续传用）：只有录的人 */
export async function 录音进度(me: 人, id: unknown): Promise<结果<{ 录音: 录音给界面 | 已存录音给界面 }>> {
  // 开关关着也认（和 finish / drop / abandon 一样）：自己库里还在的草稿，本机的过期片要先问「它还在不在上传中」才清得掉；能看录音进度 仍只给录的人本人
  if ((await 录音点评状态()) === "无") return 不行(没开放话, 404);
  const r = await 读录音(id);
  if (是已存沟通录音(r)) return 看已存录音(me, r);
  // 收着的（T-0889）不说「找不到」：本机暂存靠这句判断清不清，撤销 / 恢复以后还要接着传
  if (r?.heldStatus && r.authorId === me.id) return 不行("这条录音先收起来了", 409);
  if (!r || !能看录音进度(me, r)) return 不行("找不到这条录音", 404);
  return { ok: true, 录音: await 给界面(me, r, await 读项目(r.projectId)) };
}

/**
 * 提交整理（POST :id/submit，PR4）：只有录的人；待提交 → 转写中（排队，转写钟 rec-jobs.ts 接着做）。
 * 还要录音点评能用（开关 + 密钥 + ffmpeg），而且现在仍能对这个项目发主题（开始以后丢了权限、项目进了公海的不能交）。
 * 已经交过（转写中、整理中）的当成功回现状（两个窗口、连点）
 */
export async function 提交整理(me: 人, id: unknown): Promise<结果<{ 录音: 录音给界面 }>> {
  const r = await 读录音(id), 关 = await 关着(r, me); if (关) return 关;
  if (!r || r.authorId !== me.id || r.deletedAt) return 不行("找不到这条录音", 404);
  if (r.status === "转写中" || r.status === "整理中") return { ok: true, 录音: await 给界面(me, r, await 读项目(r.projectId)) };
  if (r.status !== "待提交") return 不行(r.status === "已放弃" ? "这条录音已经放弃了" : r.status === "上传中" ? "还没传完" : r.status === "整理失败" ? "这条没整理成，点「重试整理」" : "这条录音已经交过了", 409);
  return 交去转写(me, r, "待提交");
}

/**
 * 重试整理（POST :id/retry，PR4；PR5 起也是确认框里的「按转写重新整理」）：只有录的人。
 *   - 整理失败、没有转写（转写那步没成）→ 转写中，从头再交一次（任务号、提交时刻清掉）
 *   - 整理失败但转写在（AI 那步没成）、待确认（按转写重新整理）→ 整理中，只再整理一次，不再转写（草稿会被新的盖掉）
 * 记 AI 用量限频（lib/ai-quota.ts，5 分钟 30 次，和别的 AI 动作同一个桶）
 */
export async function 重试整理(me: 人, id: unknown): Promise<结果<{ 录音: 录音给界面 }>> {
  const r = await 读录音(id), 关 = await 关着(r, me); if (关) return 关;
  if (!r || r.authorId !== me.id || r.deletedAt) return 不行("找不到这条录音", 404);
  if (r.status === "转写中" || r.status === "整理中") return { ok: true, 录音: await 给界面(me, r, await 读项目(r.projectId)) };
  const 再整理 = !!r.transcript && (r.status === "整理失败" || r.status === "待确认");
  if (r.status !== "整理失败" && !再整理) return 不行(r.status === "待提交" ? "这条还没交，点「提交整理」" : r.status === "待确认" ? "这条没有转写，不能重新整理" : "这条录音不用重试", 409);
  const 等 = consumeUserAiQuota(me);
  if (等 !== null) return 不行(`操作太频繁，${等} 秒后再试`, 429);
  return 再整理 ? 交去整理(me, r, r.status as "整理失败" | "待确认") : 交去转写(me, r, "整理失败");
}

/** 转写在、只再整理一次：整理失败 / 待确认 → 整理中（转写留着；整理一轮 接着做） */
async function 交去整理(me: 人, r: 录音库行, 从: "整理失败" | "待确认"): Promise<结果<{ 录音: 录音给界面 }>> {
  if (!(await 录音可用(r.purpose))) return 不行(没配好话, 409);
  const p = await 读项目(r.projectId);
  if (!p) return 不行("项目不在了，刷新看看", 404);
  const 不能 = await 不能录话(r.purpose, me, p, await 读组织());
  if (不能) return 不行(不能, 403);
  const 改 = await 主题写(() => prisma.entCoachRecording.updateMany({
    where: { id: r.id, status: 从, deletedAt: null },
    data: { status: "整理中", error: null },
  }));
  const 新 = (await 读录音(r.id))!;
  if (改.count === 1) {
    await recordAudit({ user: me, action: "update", entity: "EntCoachRecording", entityId: r.id, summary: `${从 === "待确认" ? "按转写重新整理" : "重试整理"}${r.fileName ? `录音文件「${文件名打码(r.fileName)}」` : "录音"}（项目「${p.name}」）` });
  } else if (新.status !== "整理中") {
    return 不行("这条录音刚变了，刷新看看", 409);
  }
  return { ok: true, 录音: await 给界面(me, 新, p) };
}

/**
 * 稍后再发（POST :id/draft，PR5）：只有录的人；待确认、整理失败的存下确认框里改过的主题、要点（空也行，下次接着写）。存成了 7 天从这次重算、旧到期提醒收掉（T-1201）。
 * 销售教练看到的是打过码的草稿：库里要存原文（PR5 审查），提交上来没改动的打码段按原文换回原号码（打码还原），教练自己改的照他写的存
 */
export async function 存录音草稿(me: 人, id: unknown, 输入: { title?: unknown; body?: unknown; 版本?: unknown }): Promise<结果<{ 录音: 录音给界面 }>> {
  const r = await 读录音(id), 关 = await 关着(r, me); if (关) return 关;
  if (!r || r.authorId !== me.id || r.deletedAt) return 不行("找不到这条录音", 404);
  if (r.status !== "待确认" && r.status !== "整理失败") return 不行(r.status === "已发出" ? "这条已经发出了" : "这条还没整理好", 409);
  const 问题 = 草稿输入问题(输入);
  if (问题) return 不行(问题, 400);
  const 原文们 = [r.draftTitle, r.draftBody, r.transcript];
  // 打码还原和对不上的码拒存不看身份：确认框打开到保存之间身份可能变（兼教练被加进组员 / 设为负责人），界面上的打码字不能原样落库（E-821）
  const title = 打码还原(String(输入.title ?? "").trim(), 原文们);
  const body = 打码还原(String(输入.body ?? "").trim(), 原文们);
  // 确认框开着时这条在别处重新整理过、原号码没了：打码段换不回去，别把「139****5678」存进库，整条拒存（3703 实操跟进）。
  // 版本 = 打开框时这条的 更新于；对得上的（没在别处动过）教练自己照着打码样子写的字照存
  if (版本变了(输入.版本, r.updatedAt) && (有对不上的码(title, 原文们) || 有对不上的码(body, 原文们))) return 不行(内容变了话, 412);
  const 超 = 还原超长话(输入.title ?? "", title, 主题标题上限, "主题") ?? 还原超长话(输入.body ?? "", body, 主题内容上限, "要点");
  if (超) return 不行(超, 400);
  // 带了版本的（确认框）：只在库里还是上面读到的那一版时写（#428 审查）。读完到写之间别处又整理了，还原用的原文已经不是这一版，
  // 照写可能把打码样子落库：一样回 412 让人重新打开。没带版本的（老页面）照旧只看状态
  const 带版本 = typeof 输入.版本 === "string";
  const 改 = await 主题写(() => prisma.$transaction(async (tx) => {
    const 果 = await tx.entCoachRecording.updateMany({
      where: { id: r.id, status: r.status, deletedAt: null, ...(带版本 ? { updatedAt: r.updatedAt } : {}) }, data: { draftTitle: title || null, draftBody: body || null, endedAt: new Date() },
    });
    if (果.count) await 收掉到期提醒(tx, r); return 果;
  }));
  if (带版本 && 改.count !== 1) return 不行(内容变了话, 412);
  return { ok: true, 录音: await 给界面(me, (await 读录音(r.id))!, await 读项目(r.projectId)) };
}

async function 交去转写(me: 人, r: 录音库行, 从: "待提交" | "整理失败"): Promise<结果<{ 录音: 录音给界面 }>> {
  if (!(await 录音可用(r.purpose))) return 不行(没配好话, 409);
  const p = await 读项目(r.projectId);
  if (!p) return 不行("项目不在了，刷新看看", 404);
  const 不能 = await 不能录话(r.purpose, me, p, await 读组织());
  if (不能) return 不行(不能, 403);
  const 改 = await 主题写(() => prisma.entCoachRecording.updateMany({
    where: { id: r.id, status: 从, deletedAt: null },
    data: { status: "转写中", asrTaskId: null, asrSubmittedAt: null, error: null, transcript: null, segments: null, speakers: null },
  }));
  const 新 = (await 读录音(r.id))!;
  if (改.count === 1) {
    await recordAudit({ user: me, action: "update", entity: "EntCoachRecording", entityId: r.id, summary: `${从 === "待提交" ? "提交整理" : "重试整理"}${r.fileName ? `录音文件「${文件名打码(r.fileName)}」` : "录音"}（项目「${p.name}」）` });
  } else if (新.status !== "转写中" && 新.status !== "整理中") {
    return 不行("这条录音刚变了，刷新看看", 409);
  }
  return { ok: true, 录音: await 给界面(me, 新, p) };
}

/**
 * 我在这个项目上的录音草稿（上传中 / 待提交……）：客户页、项目页的草稿条和待提交卡用。开关关着、不是企业版 = 空。
 * 切换视图（系统管理员看别人视角）时也是空：草稿只给录的人自己，旁人借视角也看不到对方的草稿和待提交卡（PR2 审查）
 */
export async function 我的录音草稿(me: 谁, projectId: string, 用途: "点评" | "沟通" = "点评"): Promise<录音给界面[]> {
  const 状 = (await 录音点评状态()) === "无" ? "无" : (await 用途开着(用途)) ? "开" : "关"; // 功能模块关着当开关关：以前的草稿照样给
  if (状 === "无") return [];
  // 开关关着：库里还在的草稿（点评：上传中 / 待提交；沟通：到点会删的四种都给）照样给；转写中、整理中的原样放着不给
  const 开着 = 状 === "开";
  if (await 正在切换视图()) return [];
  const 行们 = await defaultClient.entCoachRecording.findMany({
    where: { projectId, authorId: me.id, purpose: 用途, status: { in: 开着 ? [...草稿状态, "转写中", "整理中"] : 用途 === "沟通" ? [...草稿状态] : ["上传中", "待提交"] }, deletedAt: null },
    select: 录音选, orderBy: { startedAt: "desc" }, take: 20,
  });
  if (!行们.length) return [];
  const p = await 读项目(projectId);
  return Promise.all(行们.map((r) => 给界面(me, r, p)));
}

/** 停用清点（停用确认框）：这个人还有几条没发出的录音点评（停用时 停用成员录音 会放弃的那些，口径同一份）。不看开关 */
export async function 没发出的录音数(userId: string): Promise<number> {
  if (!有规矩("教练") || !userId) return 0;
  return defaultClient.entCoachRecording.count({ where: { authorId: userId, ...没发出条件 } });
}

/**
 * 成员停用（PR6，settings/actions.ts 离职原地不动 停完调）：TA 没发出的录音（草稿、转写中、整理中）一律放弃；
 * 文件留 1 天（重新启用能原样回来，T-0889），到点清理一轮删、留痕。不看开关（开关关着也有可能留着以前的草稿）。回放弃了几条
 */
export async function 停用成员录音(userId: string, 现在: Date = new Date()): Promise<number> {
  if (!有规矩("教练") || !userId) return 0;
  const 们 = await defaultClient.entCoachRecording.findMany({
    where: { authorId: userId, ...没发出条件 },
    select: { id: true, status: true, error: true },
  });
  let 数 = 0;
  for (const r of 们) {
    数 += (await 搬归属(() => 主题写(() => prisma.entCoachRecording.updateMany({
      where: { id: r.id, status: r.status, deletedAt: null },
      data: { status: "已放弃", deletedAt: 现在, error: `${自动删头}${自动删话.停用}`, heldStatus: r.status, heldError: r.error },
    })))).count;
  }
  return 数;
}

