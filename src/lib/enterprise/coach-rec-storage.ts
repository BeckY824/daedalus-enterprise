/**
 * 录音占的空间（PR6 起在 coach-rec-db.ts，T-0519 单 2d 拆到这里）：量一次管两边，点评和沟通各算各的，不互相挤。
 * - 点评：录音目录里扣掉沟通那部分超过 5GB，或磁盘剩不到 3GB → 不让开始新录音、补段、传文件；磁盘剩不到 1GB 连片也不收（收一片 自己判）。
 * - 沟通：到了上限（跟声音保留天数走，沟通空间上限），或磁盘剩不到 6GB → 不让开始、接着录、传文件。
 *   只拦新的：正在录的照样收，已有文件一个不删，贴纪要不看这里。
 * - 沟通用到 80%：给系统管理员一条铃铛（沟通空间提醒）。
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 录音目录上限字节, 磁盘至少剩字节, 存储满了话 } from "./coach-rec";
import { 录音根, 录音目录, 目录字节, 磁盘剩字节 } from "./coach-rec-store";
import { 读沟通音频保留天, 默认沟通音频保留天, 最长沟通音频保留天 } from "./follow-rec-keep";
import { notify } from "./notify";
import { 读组织 } from "./org";
import { 能改后台设置 } from "./permissions";

const MB = 1024 ** 2, GB = 1024 ** 3;
/** 沟通录音要磁盘至少剩这么多（部署也要 6GB，ent-disk-check.sh） */
export const 沟通磁盘至少剩字节 = 6 * GB;
const 提醒比例 = 0.8;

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
/** 每分钟最多量一次（目录大的时候走一遍也要点时间） */
async function 量(刷新: boolean): Promise<量的> {
  if (!刷新 && 存储缓存 && 存储缓存.到 > Date.now()) return 存储缓存.值;
  const 沟通们 = await defaultClient.entCoachRecording.findMany({ where: { purpose: "沟通", audioPurgedAt: null }, select: { id: true, createdAt: true } });
  const 沟通每条 = new Map<string, number>();
  for (const r of 沟通们) 沟通每条.set(r.id, await 目录字节(录音目录(r)));
  const [总, 剩] = await Promise.all([目录字节(录音根()), 磁盘剩字节()]);
  const 值 = { 总, 剩, 沟通每条 };
  存储缓存 = { 到: Date.now() + 60_000, 值 };
  return 值;
}
/** 测试用：清掉缓存 */
export const 忘掉存储情况 = () => { 存储缓存 = null; };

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
  // 正在传的文件：报了多大、还没落盘的那部分先占着，几个人同时传也不会一起冲过上限
  const 在传 = await defaultClient.entCoachRecording.findMany({ where: { purpose: "沟通", sourceKind: "上传", status: "上传中", deletedAt: null }, select: { id: true, bytes: true } });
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
  if (到提醒线(x)) await 沟通空间提醒(true);
  return x.沟通不能录;
}

/* ── 80% 铃铛 ── */
const 提醒记录键 = "enterprise.followRec.spaceAlert";
/** 第几轮涨上来的、现在在不在线上、这一轮的铃铛发到了没有 */
type 提醒记录 = { 轮: number; 高: boolean; 发了: boolean };
const 到提醒线 = (x: 存储情况) => x.沟通用了 >= x.沟通上限 * 提醒比例;

async function 读提醒记录(): Promise<{ 原: string; 值: 提醒记录 }> {
  const 空 = JSON.stringify({ 轮: 0, 高: false, 发了: false } satisfies 提醒记录);
  const { value: 原 } = await defaultClient.setting.upsert({ where: { key: 提醒记录键 }, update: {}, create: { key: 提醒记录键, value: 空 } });
  return { 原, 值: JSON.parse(原) as 提醒记录 };
}
/** 只有库里还是刚读到的那份才改（几个进程同时算到，只有一个改得动） */
const 换提醒记录 = (原: string, 新: 提醒记录) => defaultClient.setting.updateMany({ where: { key: 提醒记录键, value: 原 }, data: { value: JSON.stringify(新) } });

/**
 * 沟通用到 80%：给系统管理员一条铃铛，降到线下再涨回来才有下一条。通知键带第几轮，几个进程同时发也只记一行；没发到的下次补。
 * 只升 = 开始录时顺手查的：只管涨上来，降下去由每小时的清理记。出错只记日志，不挡录音
 */
export async function 沟通空间提醒(只升 = false): Promise<void> {
  try {
    let 记 = await 读提醒记录();
    if (只升 && 记.值.高 && 记.值.发了) return;
    const x = await 读存储情况(true);
    if (!到提醒线(x)) {
      if (!只升 && 记.值.高) await 换提醒记录(记.原, { ...记.值, 高: false });
      return;
    }
    if (!记.值.高) {
      await 换提醒记录(记.原, { 轮: 记.值.轮 + 1, 高: true, 发了: false });
      记 = await 读提醒记录(); // 没改动 = 别的进程先记了，跟着它那一轮
    }
    if (!记.值.高 || 记.值.发了) return;
    const org = await 读组织();
    const 收 = [...org.成员.keys()].filter((id) => 能改后台设置({ id }, org));
    if (!收.length) return;
    const key = `follow-rec-space:${记.值.轮}`;
    await notify(收, {
      kind: "录音",
      title: "沟通录音的空间用到 80% 了",
      body: `现在用了 ${大小字(x.沟通用了)}，上限 ${大小字(x.沟通上限)}（跟着声音保留天数走）。到上限后不能录新的、也不能传文件；已有的录音不会提前删，贴会议纪要照常能用`,
      link: "/settings",
      key,
    });
    if ((await prisma.entNotice.count({ where: { dedupeKey: key, userId: { in: 收 } } })) === 收.length) await 换提醒记录(记.原, { ...记.值, 发了: true });
  } catch (e) {
    console.warn(`[沟通录音] 空间提醒没发成：${e instanceof Error ? e.message.slice(0, 200) : e}`);
  }
}
