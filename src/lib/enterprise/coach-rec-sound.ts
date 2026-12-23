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

/** mp4 / m4a / 3gp：顶层盒子里有没有装着东西的 mdat */
function mp4有声(b: Buffer): boolean | null {
  for (let 位 = 0; 位 + 8 <= b.length;) {
    const 名 = 字(b, 位 + 4, 4);
    if (!mp4盒.has(名)) return null;
    let 长 = b.readUInt32BE(位), 头 = 8;
    if (长 === 1) {
      if (位 + 16 > b.length) return false;
      长 = Number(b.readBigUInt64BE(位 + 8));
      头 = 16;
    } else if (长 === 0) 长 = b.length - 位; // 0 = 一直到文件末尾
    if (长 < 头) return null;
    if (名 === "mdat" && Math.min(长, b.length - 位) > 头) return true;
    位 += 长;
  }
  return false;
}

/** webm：Cluster 里有没有音频块（SimpleBlock / BlockGroup）；Segment、Cluster 只跨过头往里走 */
function webm有声(b: Buffer): boolean | null {
  for (let 位 = 0; 位 < b.length;) {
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
    if (号 === 0x18538067 || 号 === 0x1f43b675) continue;
    if (不定) return null;
    if ((号 === 0xa3 || 号 === 0xa0) && Math.min(长, b.length - 位) > 4) return true; // 前 4 个字节是轨号、时刻、标记
    位 += 长;
  }
  return false;
}

/** ogg：除了 OpusHead / OpusTags 这两样头，还有没有别的包 */
function ogg有声(b: Buffer): boolean | null {
  let 在标签里 = false;
  for (let 位 = 0; 位 + 27 <= b.length;) {
    if (字(b, 位, 4) !== "OggS") return null;
    const 格 = b[位 + 26], 体 = 位 + 27 + 格;
    if (体 > b.length) return false;
    const 长 = b.subarray(位 + 27, 体).reduce((a, x) => a + x, 0);
    const 头 = 字(b, 体, 8);
    if (头 === "OpusTags") 在标签里 = true;
    else if (头 !== "OpusHead" && !(在标签里 && b[位 + 5] & 1) && Math.min(长, b.length - 体) > 0) return true; // 标签很长时会接到下一页（续页标记）
    位 = 体 + 长;
  }
  return false;
}

/** true = 有音频数据；false = 只有文件头；null = 说不准 */
export function 有声音吗(x: Uint8Array): boolean | null {
  const b = Buffer.from(x.buffer, x.byteOffset, x.byteLength);
  if (字(b, 4, 4) === "ftyp") return mp4有声(b);
  if (字(b, 0, 4) === "\x1a\x45\xdf\xa3") return webm有声(b);
  return 字(b, 0, 4) === "OggS" ? ogg有声(b) : null;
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
    let 攒 = Buffer.alloc(0), 有: boolean | null = false;
    for (const x of 片们.filter((y) => y.段 === 段)) {
      const 片 = await fsp.readFile(path.join(dir, `seg-${String(段).padStart(2, "0")}`, `${String(x.片).padStart(4, "0")}.part`)).catch(() => null);
      if (!片) return null; // 录的那边刚好在这时拼完、片收走了：不拦，下面照现状回
      攒 = Buffer.concat([攒, 片]);
      有 = 有声音吗(攒);
      if (有 !== false) return null;
    }
    看过 = true;
  }
  if (!看过) return null;
  return r.segCount > 0 ? "新录的这一段还没有收到声音，稍等再试（前面录好的都在）" : "还没有收到声音，稍等再试；要是已经不录了，可以删掉这条";
}
