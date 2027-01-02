/**
 * 系统自检看板（二阶段 11.6 F）：纯整理函数，不碰库、不看时钟（现在由调用方传），给 settings/health-actions.ts 和单测用。
 * 三块数据都是已有记录，不新建表：
 *   1. 夜扫各任务：运行记录文件（lib/telemetry/job-error.ts 写的「夜扫完成」「夜扫任务出错」两种行）
 *      —— 「夜扫完成」只在起钟那遍 / 有项出错 / 整遍 ≥1 秒 / 离上次写满 10 分钟时写，所以「最近一次」= 最近一次有记录的那遍，不是每分钟的心跳
 *   2. 通知发送：EntNotice.feishuStatus（待推 / 已推 / 没推 / 失败）
 *   3. 服务端报错：运行记录里 src=server、k=err 的行
 * 没记录的项返回 null，界面显示「暂无记录」。
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { 一行 } from "@/lib/telemetry-fields";
import { 文件名式 } from "../telemetry/store";
import { 夜扫出错类, 夜扫完成类 } from "../telemetry/job-error";

const 天 = 86_400_000;
/** 夜扫钟每分钟一遍；超过这么久没看到任何记录，只提示「近期无记录」，不下「没跑」的结论 */
export const 看窗口天数 = 7;
const 每文件最多读字节 = 20 * 1024 * 1024;

export type 夜扫项 = {
  项: string;
  /** 最近一次出现在「夜扫完成」里的时刻（ISO）；没有 = null */
  最近记录: string | null;
  最近耗时毫秒: number | null;
  /** 最近一次记录的结果：成 / 败；只有出错记录没有完成记录时按出错时刻算 */
  最近结果: "成功" | "出错" | null;
  最近出错: string | null;
  /** 窗口内出错次数（夜扫任务出错行数） */
  出错次数: number;
  /** 最近一次出错行带的连续失败次数 */
  连败: number;
};

export type 夜扫概况 = {
  /** 窗口内最近一遍「夜扫完成」的时刻；null = 窗口内一条都没有 */
  最近一遍: string | null;
  最近一遍耗时毫秒: number | null;
  最近一遍有出错: boolean;
  项们: 夜扫项[];
};

export type 通知概况 = {
  天数: number;
  已推: number;
  失败: number;
  没推: number;
  待推: number;
  /** 失败 /（已推 + 失败）；分母 0 = null（暂无记录） */
  失败率: number | null;
  /** 最近几条失败原因的归类计数（飞书返回的原因，不含密钥；按前 40 字归并） */
  原因们: { 原因: string; 次数: number }[];
};

export type 报错概况 = {
  近24小时: number;
  近7天: number;
  /** 其中夜扫任务出错的条数（近 7 天） */
  夜扫出错近7天: number;
  最近一条: string | null;
  按类: { 类: string; 次数: number }[];
};

/** 逐行流式读时只留这些行：夜扫完成 / 夜扫任务出错，以及 k=err 且 src=server；先字符串粗筛，其余行不 parse */
function 粗筛要(l: string): boolean {
  return l.includes(夜扫完成类) || l.includes(夜扫出错类) || (l.includes('"err"') && l.includes('"server"'));
}
function 要留(r: 一行): boolean {
  return r.type === 夜扫完成类 || r.type === 夜扫出错类 || (r.k === "err" && r.src === "server");
}

/** 读运行记录目录里近 窗口 天的目标行（逐行流式，不整读文件）；目录不在 / 读不了返回 null（= 暂无记录，不是 0 条） */
export async function 读近期记录(目录: string, 现在: number, 窗口 = 看窗口天数): Promise<一行[] | null> {
  let 名们: string[];
  try {
    名们 = fs.readdirSync(目录);
  } catch {
    return null;
  }
  const 界 = new Date(现在 - (窗口 - 1) * 天).toISOString().slice(0, 10);
  const 行们: 一行[] = [];
  for (const 名 of 名们) {
    const m = 名.match(文件名式);
    if (!m || m[1] < 界) continue;
    const 全 = path.join(目录, 名);
    try {
      if (fs.statSync(全).size > 每文件最多读字节 + 1024) continue;
      const 流 = fs.createReadStream(全, { encoding: "utf8" });
      const rl = readline.createInterface({ input: 流, crlfDelay: Infinity });
      try {
        for await (const l of rl) {
          if (!l || !粗筛要(l)) continue;
          try {
            const r = JSON.parse(l) as 一行;
            if (r && typeof r.t === "string" && 要留(r)) 行们.push(r);
          } catch {
            /* 半行 / 坏行跳过 */
          }
        }
      } finally {
        rl.close();
        流.destroy();
      }
    } catch {
      /* 单个文件读不了跳过 */
    }
  }
  return 行们;
}

export function 整理夜扫(行们: 一行[], 现在: number, 窗口 = 看窗口天数): 夜扫概况 {
  const 起 = 现在 - 窗口 * 天;
  const 在窗内 = (r: 一行) => {
    const t = Date.parse(r.t);
    return Number.isFinite(t) && t >= 起 && t <= 现在 + 天;
  };
  const 完成们 = 行们.filter((r) => r.type === 夜扫完成类 && 在窗内(r)).sort((a, b) => a.t.localeCompare(b.t));
  const 出错们 = 行们.filter((r) => r.type === 夜扫出错类 && 在窗内(r)).sort((a, b) => a.t.localeCompare(b.t));
  const 项表 = new Map<string, 夜扫项>();
  const 取 = (项: string) => {
    let x = 项表.get(项);
    if (!x) 项表.set(项, (x = { 项, 最近记录: null, 最近耗时毫秒: null, 最近结果: null, 最近出错: null, 出错次数: 0, 连败: 0 }));
    return x;
  };
  for (const r of 完成们) {
    for (const it of r.items ?? []) {
      const x = 取(it.项);
      x.最近记录 = r.t;
      x.最近耗时毫秒 = it.ms;
      x.最近结果 = it.出错 ? "出错" : "成功";
    }
  }
  for (const r of 出错们) {
    const 项 = (r.route ?? "").startsWith("夜扫/") ? r.route!.slice(3) : "";
    if (!项) continue;
    const x = 取(项);
    x.出错次数++;
    x.最近出错 = r.t;
    x.连败 = r.n ?? 0;
    if (!x.最近记录 || x.最近记录 < r.t) {
      x.最近记录 = r.t;
      x.最近耗时毫秒 = r.ms ?? null;
      x.最近结果 = "出错";
    }
  }
  const 末 = 完成们[完成们.length - 1];
  return {
    最近一遍: 末?.t ?? null,
    最近一遍耗时毫秒: 末?.ms ?? null,
    最近一遍有出错: !!末?.items?.some((i) => i.出错),
    项们: [...项表.values()].sort((a, b) => (b.最近出错 ? 1 : 0) - (a.最近出错 ? 1 : 0) || a.项.localeCompare(b.项)),
  };
}

export function 整理报错(行们: 一行[], 现在: number): 报错概况 {
  const 服务端 = 行们.filter((r) => r.k === "err" && r.src === "server");
  const 数 = (天数: number) => 服务端.filter((r) => Date.parse(r.t) >= 现在 - 天数 * 天).length;
  const 近7 = 服务端.filter((r) => Date.parse(r.t) >= 现在 - 看窗口天数 * 天);
  const 类表 = new Map<string, number>();
  for (const r of 近7) 类表.set(r.type ?? "其他", (类表.get(r.type ?? "其他") ?? 0) + 1);
  return {
    近24小时: 数(1),
    近7天: 近7.length,
    夜扫出错近7天: 近7.filter((r) => r.type === 夜扫出错类).length,
    最近一条: 近7.map((r) => r.t).sort().pop() ?? null,
    按类: [...类表].map(([类, 次数]) => ({ 类, 次数 })).sort((a, b) => b.次数 - a.次数).slice(0, 5),
  };
}

export function 整理通知(
  各态: { feishuStatus: string; _count: { _all: number } }[],
  失败原因: (string | null)[],
  天数: number,
): 通知概况 {
  const 数 = (s: string) => 各态.find((x) => x.feishuStatus === s)?._count._all ?? 0;
  const 已推 = 数("已推");
  const 失败 = 数("失败");
  const 原因表 = new Map<string, number>();
  for (const e of 失败原因) {
    const k = (e ?? "").trim().slice(0, 40) || "（没写原因）";
    原因表.set(k, (原因表.get(k) ?? 0) + 1);
  }
  return {
    天数,
    已推,
    失败,
    没推: 数("没推"),
    待推: 数("待推"),
    失败率: 已推 + 失败 > 0 ? 失败 / (已推 + 失败) : null,
    原因们: [...原因表].map(([原因, 次数]) => ({ 原因, 次数 })).sort((a, b) => b.次数 - a.次数).slice(0, 3),
  };
}
