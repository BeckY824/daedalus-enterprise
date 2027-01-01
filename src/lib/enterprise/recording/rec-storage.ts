/**
 * 录音占的空间（PR6 起在 rec-db.ts，T-0519 单 2d 拆到这里）：量一次管两边，点评和沟通各算各的，不互相挤。
 * - 点评：录音目录里扣掉沟通那部分超过 5GB，或磁盘剩不到 3GB → 不让开始新录音、补段、传文件；磁盘剩不到 1GB 连片也不收（收一片 自己判）。
 * - 沟通：到了上限（跟声音保留天数走，沟通空间上限），或磁盘剩不到 6GB → 不让开始、接着录、传文件。
 *   只拦新的：正在录的照样收，已有文件一个不删，贴纪要不看这里。
 * - 沟通用到 80%、磁盘剩不到 6.5GB：各给系统管理员一条铃铛（沟通空间提醒，两种共用一套记法）。
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 录音目录上限字节, 磁盘至少剩字节, 存储满了话 } from "./rec";
import { 录音根, 录音目录, 目录字节, 磁盘剩字节 } from "./rec-store";
import { 读沟通音频保留天, 默认沟通音频保留天, 最长沟通音频保留天 } from "../follow-rec-keep";
import { notify } from "../notify";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织 } from "@/lib/biz-core/org";
import { 能改后台设置 } from "@/lib/biz-core/permissions";

const MB = 1024 ** 2, GB = 1024 ** 3;
/** 沟通录音要磁盘至少剩这么多（部署也要 6GB，ent-disk-check.sh） */
export const 沟通磁盘至少剩字节 = 6 * GB;
/** 比拦新录的线早半个 GB 提醒 */
export const 沟通磁盘提醒字节 = 6.5 * GB;
const 提醒比例 = 0.8;
/** 传文件这么久没动静（每收一片都顶 updatedAt）就不再按报的大小占名额：关了页面的草稿要放 7 天，不能一直堵着别人 */
const 在传算多久毫秒 = 60 * 60_000;

/** 沟通录音总共能占多少：7 天（及更短）1GB、180 天 15GB，中间按比例；保留天数读不出（null）按 1GB。只在这里算 */
export function 沟通空间上限(天: number | null): number {
  if (天 === null) return GB;
  const 比 = Math.min(1, Math.max(0, (天 - 默认沟通音频保留天) / (最长沟通音频保留天 - 默认沟通音频保留天)));
  return Math.round((1 + 14 * 比) * GB);
}

export type 存储情况 = {
  /** 点评占的（已扣掉沟通） */ 用了: number;
  /** 磁盘还剩；读不出 = null（不拦） */ 剩: number | null;
  /** 点评满了 */ 满了: boolean;
  /** 沟通占的 */ 沟通用了: number;
  沟通上限: number;
  /** 沟通现在不让新录、不让传的原因（给人看的一句）；能录 = null */
  沟通不能录: string | null;
};

type 量的 = { 总: number; 剩: number | null; 沟通每条: Map<string, number> };
let 存储缓存: { 到: number; 值: 量的 } | null = null;
let 磁盘缓存: { 到: number; 剩: number | null } | null = null;
let 上次读不出 = false;
/** 磁盘还剩多少，每分钟最多读一次；读不出 = null，刚开始读不出时记一条日志。收片每片都问，只用这个，不查库不量目录 */
export async function 读磁盘剩(刷新 = false): Promise<number | null> {
  if (!刷新 && 磁盘缓存 && 磁盘缓存.到 > Date.now()) return 磁盘缓存.剩;
  const 剩 = await 磁盘剩字节();
  if (剩 === null && !上次读不出) console.warn("[录音] 读不出磁盘还剩多少：先不按磁盘拦录音，也不提醒");
  上次读不出 = 剩 === null;
  磁盘缓存 = { 到: Date.now() + 60_000, 剩 };
  return 剩;
}
/** 每分钟最多量一次（目录大的时候走一遍也要点时间） */
async function 量(刷新: boolean): Promise<量的> {
  if (!刷新 && 存储缓存 && 存储缓存.到 > Date.now()) return 存储缓存.值;
  const 沟通们 = await defaultClient.entCoachRecording.findMany({ where: { purpose: "沟通", audioPurgedAt: null }, select: { id: true, createdAt: true } });
  const 沟通每条 = new Map<string, number>();
  for (const r of 沟通们) 沟通每条.set(r.id, await 目录字节(录音目录(r)));
  const [总, 剩] = await Promise.all([目录字节(录音根()), 读磁盘剩(刷新)]);
  const 值 = { 总, 剩, 沟通每条 };
  存储缓存 = { 到: Date.now() + 60_000, 值 };
  return 值;
}
/** 测试用：清掉缓存 */
export const 忘掉存储情况 = () => { 存储缓存 = null; 磁盘缓存 = null; };

/** 1GB、1.5GB、820MB */
const 大小字 = (字节: number) => (字节 >= GB ? `${Number((字节 / GB).toFixed(1))}GB` : `${Math.floor(字节 / MB)}MB`);

function 沟通不能录话(x: { 占: number; 上限: number; 剩: number | null }, 新字节: number): string | null {
  const 尾 = "请联系系统管理员；贴会议纪要照常能用";
  if (x.剩 !== null && x.剩 < 沟通磁盘至少剩字节) return `服务器磁盘空间不够了，沟通录音暂时不能录新的、也不能传文件，${尾}`;
  if (x.占 >= x.上限) return `沟通录音的空间满了（上限 ${大小字(x.上限)}），暂时不能录新的、也不能传文件，${尾}`;
  if (x.占 + 新字节 > x.上限) return `这个录音文件放不下：沟通录音的空间只剩 ${大小字(x.上限 - x.占)}（上限 ${大小字(x.上限)}）。换个小一点的，或者${尾}`;
  return null;
}

async function 算(刷新: boolean, 新字节: number): Promise<存储情况> {
  const { 总, 剩, 沟通每条 } = await 量(刷新);
  const 沟通用了 = [...沟通每条.values()].reduce((a, x) => a + x, 0);
  const 沟通上限 = 沟通空间上限(await 读沟通音频保留天());
  // 正在传的文件：报了多大、还没落盘的那部分先占着，几个人同时传不会一起冲过去太多。
  // 判断和建行不在一个事务里、用量最多晚 60 秒、网页录的不预占，所以同时开录可能略超上限，可以接受
  const 在传 = await defaultClient.entCoachRecording.findMany({ where: { purpose: "沟通", sourceKind: "上传", status: "上传中", deletedAt: null, updatedAt: { gte: new Date(Date.now() - 在传算多久毫秒) } }, select: { id: true, bytes: true } });
  const 待传 = 在传.reduce((a, r) => a + Math.max(0, (r.bytes ?? 0) - (沟通每条.get(r.id) ?? 0)), 0);
  const 用了 = Math.max(0, 总 - 沟通用了);
  return {
    用了, 剩, 满了: 用了 > 录音目录上限字节 || (剩 !== null && 剩 < 磁盘至少剩字节),
    沟通用了, 沟通上限, 沟通不能录: 沟通不能录话({ 占: 沟通用了 + 待传, 上限: 沟通上限, 剩 }, 新字节),
  };
}

/** 两边各用了多少、磁盘剩多少；刷新 = 不用缓存（设置页、清理、测试用） */
export const 读存储情况 = (刷新 = false): Promise<存储情况> => 算(刷新, 0);

/** 开始录、接着录之前问一句：不让 = 给人看的话，让 = null。新字节 = 传文件时报的大小 */
export async function 不让新录话(用途: string, 新字节 = 0): Promise<string | null> {
  const x = await 算(false, 新字节);
  if (用途 !== "沟通") return x.满了 ? 存储满了话 : null;
  if (提醒们.some((种) => 种.到线(x))) await 沟通空间提醒(true);
  return x.沟通不能录;
}

/* ── 铃铛：用到 80%、磁盘快不够 ── */
/** 第几轮到线的、现在在不在线上、这一轮的铃铛发到了没有 */
type 提醒记录 = { 轮: number; 高: boolean; 发了: boolean };
/** 到线 = null：量不出，不发，也不当成回到线上 */
type 提醒种 = { 记录键: string; 通知键: string; 到线: (x: 存储情况) => boolean | null; 话: (x: 存储情况) => { title: string; body: string } };
const 提醒们: 提醒种[] = [
  {
    记录键: "enterprise.followRec.spaceAlert",
    通知键: "follow-rec-space",
    到线: (x) => x.沟通用了 >= x.沟通上限 * 提醒比例,
    话: (x) => ({
      title: "沟通录音的空间用到 80% 了",
      body: `现在用了 ${大小字(x.沟通用了)}，上限 ${大小字(x.沟通上限)}（跟着声音保留天数走）。到上限后不能录新的、也不能传文件；已有的录音不会提前删，贴会议纪要照常能用`,
    }),
  },
  {
    记录键: "enterprise.followRec.diskAlert",
    通知键: "follow-rec-disk",
    到线: (x) => (x.剩 === null ? null : x.剩 < 沟通磁盘提醒字节),
    话: (x) => ({
      title: "服务器磁盘空间快不够了",
      body: `现在剩不到 ${大小字(沟通磁盘提醒字节)}${x.剩 !== null && x.剩 < 沟通磁盘至少剩字节 ? `，已经低于 ${大小字(沟通磁盘至少剩字节)}，沟通录音暂时不能录新的、也不能传文件` : `；低于 ${大小字(沟通磁盘至少剩字节)} 后，沟通录音不能录新的、也不能传文件`}。请清理服务器磁盘；已有的录音不会提前删，贴会议纪要照常能用`,
    }),
  },
];

async function 读提醒记录(键: string): Promise<{ 原: string; 值: 提醒记录 }> {
  const 空 = JSON.stringify({ 轮: 0, 高: false, 发了: false } satisfies 提醒记录);
  const { value: 原 } = await defaultClient.setting.upsert({ where: { key: 键 }, update: {}, create: { key: 键, value: 空 } });
  return { 原, 值: JSON.parse(原) as 提醒记录 };
}
/** 只有库里还是刚读到的那份才改（几个进程同时算到，只有一个改得动） */
const 换提醒记录 = (键: string, 原: string, 新: 提醒记录) => defaultClient.setting.updateMany({ where: { key: 键, value: 原 }, data: { value: JSON.stringify(新) } });

/**
 * 到线（用到 80%、磁盘剩不到 6.5GB）：给系统管理员一条铃铛，回到线外再到线才有下一条。通知键带第几轮，几个进程同时发也只记一行；没发到的下次补。
 * 只升 = 开始录时顺手查的：只管到线，回到线外由每小时的清理记。沟通开关关着时两处都不会调到这里。出错只记日志，不挡录音
 */
export async function 沟通空间提醒(只升 = false): Promise<void> {
  let x: 存储情况 | null = null; // 两种看同一次量的
  for (const 种 of 提醒们) {
    try {
      const 记 = await 读提醒记录(种.记录键);
      if (只升 && 记.值.高 && 记.值.发了) continue;
      await 提醒一种(种, 记, (x ??= await 读存储情况(true)), 只升);
    } catch (e) {
      console.warn(`[沟通录音] 空间提醒没发成：${e instanceof Error ? e.message.slice(0, 200) : e}`);
    }
  }
}

async function 提醒一种(种: 提醒种, 记: { 原: string; 值: 提醒记录 }, x: 存储情况, 只升: boolean): Promise<void> {
  const 到 = 种.到线(x);
  if (到 === null) return;
  if (!到) {
    if (!只升 && 记.值.高) await 换提醒记录(种.记录键, 记.原, { ...记.值, 高: false });
    return;
  }
  if (!记.值.高) {
    await 换提醒记录(种.记录键, 记.原, { 轮: 记.值.轮 + 1, 高: true, 发了: false });
    记 = await 读提醒记录(种.记录键); // 没改动 = 别的进程先记了，跟着它那一轮
  }
  if (!记.值.高 || 记.值.发了) return;
  const org = await 读组织();
  const 收 = [...org.成员.keys()].filter((id) => 能改后台设置({ id }, org));
  if (!收.length) return;
  const key = `${种.通知键}:${记.值.轮}`;
  await notify(收, { kind: "录音", ...种.话(x), link: "/settings?tab=ai", key });
  const 到了 = await 分段查(收, (段) => prisma.entNotice.findMany({ where: { dedupeKey: key, userId: { in: 段 } }, select: { id: true } }));
  if (到了.length === 收.length) await 换提醒记录(种.记录键, 记.原, { ...记.值, 发了: true });
}
