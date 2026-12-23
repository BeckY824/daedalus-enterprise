/**
 * 录音点评 · 手上这些片里有没有真的声音（T-0905）。录着时服务端头一片可能只有文件头（mp4 分片录音声音滞后一片），
 * 这时在另一台设备点「保存已传的」会存出一条 0:00 的空草稿。
 * 只拆容器找音频数据，不比字节数、不起 ffmpeg；拆不明白的一律当「说不准」、不拦（坏录音照旧能存，由后面的规整去认）。
 */
import fsp from "node:fs/promises";
import path from "node:path";
import { 录音目录, 已收片, 读段令牌 } from "./coach-rec-store";

const mp4盒 = new Set(["ftyp", "styp", "moov", "moof", "mdat", "free", "skip", "wide", "sidx", "emsg", "uuid", "udta", "meta", "prft", "mfra"]);
const 字 = (b: Buffer, 从: number, 长: number) => b.toString("latin1", 从, 从 + 长);

/** 看到哪了：位 = 下一个要看的盒子 / 元素 / 页从哪开始（没收全的停在它开头，等多读一点再看），前面看过的不再看 */
type 看到 = { 位: number; 标签?: boolean };

/** mp4 / m4a / 3gp：顶层盒子里有没有装着东西的 mdat */
function mp4有声(b: Buffer, 从: 看到): boolean | null {
  while (从.位 + 8 <= b.length) {
    const 位 = 从.位, 名 = 字(b, 位 + 4, 4);
    if (!mp4盒.has(名)) return null;
    let 长 = b.readUInt32BE(位), 头 = 8;
    if (长 === 1) {
      if (位 + 16 > b.length) return false;
      长 = Number(b.readBigUInt64BE(位 + 8));
      头 = 16;
    } else if (长 === 0) 长 = Infinity; // 0 = 一直到文件末尾
    if (长 < 头) return null;
    if (名 === "mdat" && Math.min(长, b.length - 位) > 头) return true;
    if (位 + 长 > b.length) return false;
    从.位 = 位 + 长;
  }
  return false;
}

/** webm：Cluster 里有没有音频块（SimpleBlock / BlockGroup）；Segment、Cluster 只跨过头往里走 */
function webm有声(b: Buffer, 从: 看到): boolean | null {
  while (从.位 < b.length) {
    let 位 = 从.位;
    const 号长 = Math.clz32(b[位]) - 23;
    if (号长 > 4) return null;
    if (位 + 号长 >= b.length) return false;
    const 号 = b.readUIntBE(位, 号长);
    位 += 号长;
    const 数长 = Math.clz32(b[位]) - 23;
    if (数长 > 8) return null;
    if (位 + 数长 > b.length) return false;
    let 长 = b[位] & (0xff >> 数长), 不定 = 长 === 0xff >> 数长;
    for (let i = 1; i < 数长; i++) { 长 = 长 * 256 + b[位 + i]; 不定 &&= b[位 + i] === 0xff; }
    位 += 数长;
    if (号 === 0x18538067 || 号 === 0x1f43b675) { 从.位 = 位; continue; }
    if (不定) return null;
    if ((号 === 0xa3 || 号 === 0xa0) && Math.min(长, b.length - 位) > 4) return true; // 前 4 个字节是轨号、时刻、标记
    if (位 + 长 > b.length) return false;
    从.位 = 位 + 长;
  }
  return false;
}

/** ogg：除了 OpusHead / OpusTags 这两样头，还有没有别的包 */
function ogg有声(b: Buffer, 从: 看到): boolean | null {
  while (从.位 + 27 <= b.length) {
    const 位 = 从.位;
    if (字(b, 位, 4) !== "OggS") return null;
    const 格 = b[位 + 26], 体 = 位 + 27 + 格;
    if (体 > b.length) return false;
    const 长 = b.subarray(位 + 27, 体).reduce((a, x) => a + x, 0), 到了 = Math.min(长, b.length - 体);
    if (到了 < Math.min(长, 8)) return false; // 这一页是不是头还认不出，等多读一点
    const 头 = 字(b, 体, 8);
    if (头 === "OpusTags") 从.标签 = true;
    else if (头 !== "OpusHead" && !(从.标签 && b[位 + 5] & 1) && 到了 > 0) return true; // 标签很长时会接到下一页（续页标记）
    if (体 + 长 > b.length) return false;
    从.位 = 体 + 长;
  }
  return false;
}

/** true = 有音频数据；false = 只有文件头；null = 说不准。同一段多读了一点再问时把上回的 从 递回来，接着看 */
export function 有声音吗(x: Uint8Array, 从: 看到 = { 位: 0 }): boolean | null {
  const b = Buffer.from(x.buffer, x.byteOffset, x.byteLength);
  if (字(b, 4, 4) === "ftyp") return mp4有声(b, 从);
  if (字(b, 0, 4) === "\x1a\x45\xdf\xa3") return webm有声(b, 从);
  return 字(b, 0, 4) === "OggS" ? ogg有声(b, 从) : null;
}

/** 每段最多看开头这么多：正常录音头一两片就有声音；看满了还没有的算说不准、放行（特制的坏录音不许拖住服务器） */
const 看上限字节 = 2 * 1024 * 1024;

/** 把这个文件接着读进 b（从 已 起，读到文件完或 b 满），回 b 里现在有多少；文件没了 / 读不出回 null */
async function 接着读(文件: string, b: Buffer, 已: number): Promise<number | null> {
  const fh = await fsp.open(文件, "r").catch(() => null);
  if (!fh) return null;
  try {
    while (已 < b.length) {
      const { bytesRead } = await fh.read(b, 已, b.length - 已);
      if (!bytesRead) break;
      已 += bytesRead;
    }
    return 已;
  } catch {
    return null;
  } finally {
    await fh.close().catch(() => {});
  }
}

/** 录的那边这么久没再传片，就当不在录了（一片 15 秒） */
const 没动静毫秒 = 3 * 60 * 1000;

/**
 * 「保存已传的」（没带幂等号的传完）能不能存：这一回收到的段里一点声音都没有就回一句话，不能存；能存回 null。只读，不动片。
 * 补段的，前面有录好的段：录的那边已经没动静了就照旧让存——不然前面那几段既存不了也提交不了
 */
export async function 没声音话(r: { id: string; createdAt: Date; updatedAt: Date; segCount: number; recToken: string | null }): Promise<string | null> {
  if (r.segCount > 0 && Date.now() - r.updatedAt.getTime() > 没动静毫秒) return null;
  const dir = 录音目录(r);
  const 片们 = (await 已收片(dir)).filter((x) => x.段 > r.segCount);
  let 看过 = false;
  for (const 段 of new Set(片们.map((x) => x.段))) {
    const 记 = await 读段令牌(dir, 段);
    if (r.recToken && 记 && 记 !== r.recToken) continue; // 别的一次留下的旧片：拼的时候也不算
    const b = Buffer.allocUnsafe(看上限字节), 从: 看到 = { 位: 0 };
    let 已 = 0;
    for (const x of 片们.filter((y) => y.段 === 段)) {
      const 到 = await 接着读(path.join(dir, `seg-${String(段).padStart(2, "0")}`, `${String(x.片).padStart(4, "0")}.part`), b, 已);
      if (到 === null) return null; // 录的那边刚好在这时拼完、片收走了：不拦，下面照现状回
      已 = 到;
      if (有声音吗(b.subarray(0, 已), 从) !== false || 已 === b.length) return null;
    }
    看过 = true;
  }
  if (!看过) return null;
  return r.segCount > 0 ? "新录的这一段还没有收到声音，稍等再试（前面录好的都在）" : "还没有收到声音，稍等再试；要是已经不录了，先看看录音的那台设备上有没有没传完的，没有再删掉这条";
}
