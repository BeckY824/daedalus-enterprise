/**
 * 沟通录音转写成了以后压小（T-0519 单 2c）：16k（电话录音 8k 的照旧）单声道 AAC，≤24 kbps。点评录音不碰。
 * 转写钟（rec-jobs.ts）每 5 秒拍一下，一次只压一条；有录音在排队转写、在整理就让路，压到一半来了新的要转也停下。
 *
 * 目录里的三个名字（都和 asr.* 错开）：
 *   asr-s.part  正在压的半截；开工先删、出错就删
 *   asr-s.m4a   压好的；验过时长、大小，落盘以后才改成这个名
 *   asr-s.json  记账 {源, 次, 定}：源 = 原件的名字、大小、改动时刻；次 = 试过几次（开压前先记，压到一半进程死了也算一次）；定 = 不用再压
 * 顺序：压 → 验 → 落盘改名 → 库里 audioPath 按「旧值没变、不在转写中、没删」换过去 → 换到了才删原件。断在哪一步，下一轮都接得上：
 *   改了名没换库 → 直接接着换，不重压；换了库没删原件 → 只留规整件（清理一轮）删；原件删了但库退回旧值（断电）→ 认压好的那份
 * 磁盘不够不压：压好的最大和原件一样大，写完会让磁盘剩不到 3GB 就留着原件，过 10 分钟再看；压到一半写满了也一样，都不算试过一次。读不出剩多少照压
 * 以删为准：不建目录；收尾总重读一遍库，行没了 / 删了 / 声音到期了就把目录再删一遍
 */
import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Prisma } from "@/generated/prisma";
import { defaultClient } from "@/lib/prisma";
import { 主题写 } from "@/lib/team-scope";
import { 探, 读时长, ffmpeg自检 } from "../asr/ffmpeg";
import { 开着的用途 } from "./rec-db";
import { 用途条件, 磁盘至少剩字节 } from "./rec";
import { 录音根, 录音目录, 认录音文件, 删录音文件, 写盘同步目录, 磁盘剩字节, 压缩件名 } from "./rec-store";
import { 包停了 } from "@/lib/packs-off";

const 半截名 = "asr-s.part";
const 记账名 = "asr-s.json";
/** 编码器给 22k：加上 mp4 的头和帧表，整个文件不超过 24 kbps */
const 编码码率 = "22k";
export const 目标码率 = 24_000;
export const 最多压几次 = 3;
const 时长差毫秒 = 1000;
const 出错等毫秒 = 10 * 60_000;
const 没活等毫秒 = 60_000;
/** 整理好（草稿）、保存（已保存的）以后先放这么久再换文件：这时候最可能正在试听，换了会断。两种时刻都记在 endedAt */
const 放多久才压毫秒 = 30 * 60_000;
const 压超时毫秒 = 30 * 60_000;
/** 还没转写成、或者正在转写的不碰 */
const 不压的 = { notIn: ["上传中", "待提交", "转写中", "已放弃"] };

type 行 = { id: string; createdAt: Date; audioPath: string | null };
type 账 = { 源: string; 次: number; 定?: boolean };
export type 压缩结果 = "没活" | "让路" | "压好" | "接上" | "不用压" | "没成" | "停下";
export type 压法 = (源: string, 出: string, 采样率: number, 停: AbortSignal) => Promise<void>;

type 内存 = { 在跑: boolean; 停?: AbortController; 完了: Map<string, string>; 等到: Map<string, number>; 下次看: number };
const g = globalThis as unknown as { __录音压缩?: 内存 };
const 存: 内存 = (g.__录音压缩 ??= { 在跑: false, 完了: new Map(), 等到: new Map(), 下次看: 0 });
/** 测试用：模拟进程重启 */
export function 清压缩内存(): void {
  Object.assign(存, { 在跑: false, 停: undefined, 下次看: 0 });
  存.完了.clear();
  存.等到.clear();
}

/** 有录音要规整、转写了：正在压的停下让出处理器（不算一次失败，过后重压） */
export function 压缩让路(): void {
  存.停?.abort();
}

const 真压: 压法 = (源, 出, 采样率, 停) => new Promise((ok, 不) => {
  const 子 = execFile(process.env.FFMPEG_PATH?.trim() || "ffmpeg",
    ["-hide_banner", "-nostdin", "-y", "-threads", "1", "-i", 源, "-vn", "-map_metadata", "-1", "-ac", "1", "-ar", String(采样率), "-c:a", "aac", "-b:a", 编码码率, "-f", "mp4", "-movflags", "+faststart", 出],
    { timeout: 压超时毫秒, maxBuffer: 16 * 1024 * 1024, windowsHide: true, signal: 停 },
    (e, _出, 错) => (e ? 不(Object.assign(new Error(`ffmpeg 出错：${String(错 || e.message).split("\n").filter(Boolean).slice(-2).join(" / ").slice(0, 200)}`), /No space left on device/i.test(String(错)) ? { code: "ENOSPC" } : {})) : ok()));
  try {
    if (子.pid) os.setPriority(子.pid, 19); // 最低优先级：别人要处理器时先给别人
  } catch { /* 调不了就照常跑 */ }
});

const 看文件 = (f: string) => fsp.stat(f).then((x) => (x.isFile() && x.size > 0 ? x : null), () => null);
const 删 = (f: string) => fsp.rm(f, { force: true });
const 读账 = async (f: string): Promise<账 | null> => {
  try {
    const x = JSON.parse(await fsp.readFile(f, "utf8")) as 账;
    return typeof x.源 === "string" && Number.isInteger(x.次) ? x : null;
  } catch {
    return null;
  }
};

/** 库里换成压好的那份。不顶 updatedAt（确认框按它判「在别处改过没有」），所以走裸 SQL */
async function 换库(r: 行, 新相对: string, 采样率: number | null): Promise<boolean> {
  if (!r.id || !r.audioPath) return false;
  return (await 主题写(() => defaultClient.$executeRaw(Prisma.sql`UPDATE "EntCoachRecording" SET "audioPath" = ${新相对}, "format" = 'm4a', "sampleRate" = ${采样率}
    WHERE "id" = ${r.id} AND "purpose" = '沟通' AND "audioPath" = ${r.audioPath} AND "transcript" IS NOT NULL AND "status" NOT IN (${Prisma.join(不压的.notIn)})
      AND "deletedAt" IS NULL AND "audioPurgedAt" IS NULL`))) === 1;
}

async function 压一条(r: 行, 压: 压法, 停: AbortSignal, 现在: number): Promise<压缩结果> {
  const dir = 录音目录(r);
  const 旧 = 认录音文件(r.audioPath);
  const [新, 半截, 账本] = [压缩件名, 半截名, 记账名].map((n) => path.join(dir, n));
  const 新相对 = path.relative(录音根(), 新);
  const 完 = (果: 压缩结果) => { 存.完了.set(r.id, r.audioPath ?? ""); return 果; };
  if (!旧 || path.dirname(旧) !== dir) return 完("不用压");
  await 删(半截);
  const 旧况 = await 看文件(旧);
  const 有新 = await 看文件(新);
  if (!旧况) {
    // 原件没了：只有「换了库、删了原件，断电后库退回旧值」这一种还有压好的那份，认它；都没了就是没声音了
    if (!有新) return 完("不用压");
    return (await 换库(r, 新相对, (await 探(新)).采样率)) ? 完("接上") : "没成";
  }
  const 源 = `${path.basename(旧)}:${旧况.size}:${旧况.mtimeMs}`;
  const 读到 = await 读账(账本);
  const 账: 账 = 读到?.源 === 源 ? 读到 : { 源, 次: 0 };
  const 记 = (x: Partial<账>) => fsp.writeFile(账本, JSON.stringify(Object.assign(账, x)), { mode: 0o600 });
  const 收 = async (果: "压好" | "接上"): Promise<压缩结果> => {
    // 压的这会儿原件被重做过（同名换了内容）：压好的对不上，作废
    const 再看 = await 看文件(旧);
    if (!再看 || 再看.size !== 旧况.size || 再看.mtimeMs !== 旧况.mtimeMs || !(await 换库(r, 新相对, (await 探(新)).采样率))) {
      const 现 = await defaultClient.entCoachRecording.findUnique({ where: { id: r.id }, select: { audioPath: true } });
      if (现?.audioPath !== 新相对) await 删(新);
      return "没成";
    }
    await 删(旧);
    await 删(账本);
    return 完(果);
  };
  if (有新) {
    if (读到?.源 === 源) return 收("接上"); // 改名之前已经验过
    await 删(新);
  }
  if (账.定 || 账.次 >= 最多压几次) return 完("不用压");
  const 剩 = await 磁盘剩字节();
  if (剩 !== null && 剩 - 旧况.size < 磁盘至少剩字节) {
    存.等到.set(r.id, 现在 + 出错等毫秒);
    return "没成";
  }
  const 次 = 账.次;
  await 记({ 次: 次 + 1 });
  try {
    const 原长 = await 读时长(旧);
    if (原长 === null) throw new Error("读不出原件有多长");
    if ((旧况.size * 8000) / 原长 <= 目标码率) {
      await 记({ 定: true });
      return 完("不用压");
    }
    const 率 = (await 探(旧)).采样率;
    await 压(旧, 半截, 率 !== null && 率 <= 8000 ? 率 : 16000, 停);
    if (停.aborted) throw new Error("让路");
    const 新况 = await 看文件(半截);
    const 新长 = 新况 ? await 读时长(半截) : null;
    if (!新况 || 新长 === null || Math.abs(新长 - 原长) > 时长差毫秒 || 新况.size >= 旧况.size) {
      console.warn(`[录音压缩] ${r.id} 压出来的不能用（时长 ${原长} → ${新长} 毫秒，大小 ${旧况.size} → ${新况?.size ?? 0}），留原件`);
      await 删(半截);
      await 记({ 定: true });
      return 完("不用压");
    }
    const h = await fsp.open(半截, "r+");
    await h.sync().finally(() => h.close());
    await fsp.rename(半截, 新);
    await 写盘同步目录(dir);
  } catch (e) {
    await 删(半截).catch(() => {});
    if (停.aborted) {
      await 记({ 次 }).catch(() => {});
      return "停下";
    }
    存.等到.set(r.id, 现在 + 出错等毫秒);
    if ((e as NodeJS.ErrnoException).code === "ENOSPC") await 记({ 次 }).catch(() => {}); // 磁盘写满不怪这条录音，不算一次
    console.warn(`[录音压缩] ${r.id} 第 ${次 + 1} 次没压成，留原件：${e instanceof Error ? e.message.slice(0, 200) : e}`);
    return "没成";
  }
  return 收("压好");
}

/** 跑一轮：最多压一条。测试直接调；压 不传 = 真 ffmpeg */
export async function 压缩一轮(opt: { 现在?: number; 压?: 压法 } = {}): Promise<压缩结果> {
  if (存.在跑) return "让路";
  存.在跑 = true;
  try {
    const 用途们 = await 开着的用途();
    if (!用途们.includes("沟通")) return "没活";
    // 排队等规整转写的、在整理的（哪种用途都算）先走；已经交给腾讯云、只等结果的不占处理器，不用让
    const 忙 = await defaultClient.entCoachRecording.count({ where: { ...用途条件(用途们), deletedAt: null, OR: [{ status: "整理中" }, { status: "转写中", asrSubmittedAt: null }] } });
    if (忙) return "让路";
    const 现在 = opt.现在 ?? Date.now();
    const 们 = await defaultClient.entCoachRecording.findMany({
      where: { purpose: "沟通", deletedAt: null, audioPurgedAt: null, transcript: { not: null }, status: 不压的, audioPath: { contains: "asr." }, endedAt: { lte: new Date(现在 - 放多久才压毫秒) } },
      orderBy: { createdAt: "asc" },
      select: { id: true, createdAt: true, audioPath: true },
    });
    const r = 们.find((x) => 存.完了.get(x.id) !== x.audioPath && (存.等到.get(x.id) ?? 0) <= 现在);
    if (!r) return "没活";
    if (!opt.压 && !(await ffmpeg自检()).ok) {
      console.warn("[录音压缩] ffmpeg 不可用，先不压，录音照常能听");
      return "没活";
    }
    const 停 = (存.停 = new AbortController());
    try {
      return await 压一条(r, opt.压 ?? 真压, 停.signal, 现在);
    } catch (e) {
      存.等到.set(r.id, 现在 + 出错等毫秒);
      console.warn(`[录音压缩] ${r.id} 出错，留原件：${e instanceof Error ? e.message.slice(0, 200) : e}`);
      return "没成";
    } finally {
      存.停 = undefined;
      // 以删为准：压的这会儿被删了、到期了，目录里要是又落下东西就再删一遍。系统收着的（heldStatus 非空，要能放回来）不删（T-1150）
      const 现 = await defaultClient.entCoachRecording.findUnique({ where: { id: r.id }, select: { deletedAt: true, audioPurgedAt: true, heldStatus: true } });
      if (!现 || (!现.heldStatus && (现.deletedAt || 现.audioPurgedAt))) await 删录音文件(r);
    }
  } finally {
    存.在跑 = false;
  }
}

/** 转写钟每 5 秒拍一下：没活、没成的隔一分钟再看，别的下一拍接着来 */
export function 拍压缩(): void {
  if (包停了("教练") || 存.在跑 || Date.now() < 存.下次看) return;
  压缩一轮()
    .then((果) => { if (果 === "没活" || 果 === "没成") 存.下次看 = Date.now() + 没活等毫秒; })
    .catch((e) => {
      存.下次看 = Date.now() + 没活等毫秒;
      console.warn(`[录音压缩] 这一轮出错：${e instanceof Error ? e.message.slice(0, 200) : e}`);
    });
}
