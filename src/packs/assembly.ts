/**
 * 装配层：底座和各包在这里接起来（解耦，T-1704）。只有这个文件能引各包给底座用；底座这边能引它的只有
 * lib/flows/nightly.ts（名单写死在 tests/block-boundary.test.ts）。
 * 登记表只许写死的 import 常量：Next 把 instrumentation 和页面打成不同的包，模块级变量不共用，启动时往数组里注册会对不上。
 */
import { 每天清飞书暂存 } from "@/packs/feishu/lib/feishu-card-flow";
import { 收拾卡住的推送 } from "@/packs/feishu/lib/feishu-push";
import { 处理重推请求 } from "@/packs/feishu/lib/feishu-repush";
import { 财务通知判 } from "@/packs/finance/lib/board/notice-judge";
import { 钟上财务提醒 } from "@/packs/finance/lib/board/due-remind";
import { 装着 } from "./installed";
import { 包停了 } from "@/lib/packs-off";
import type { 包名, 夜间任务, 夜间位置, 通知判 } from "@/lib/pack-slots";

export { 装着 };

/** 同一位置内按这里的先后跑 */
const 夜间任务表: readonly 夜间任务[] = [
  // 飞书转来的微信附件暂存：满 7 天没挑 / 已处理的清掉，一天一遍（沿用这个钟，不新造定时）
  { 名: "飞书暂存清理", 包: "飞书", 位置: "回收站清理前", 跑: (现在) => 每天清飞书暂存(现在), 出错话: "[飞书暂存] 清理出错，下一遍再试" },
  // 财务板块提醒（T-1056）：付款到期、催验收、没人处理；总开关关着什么都不查
  { 名: "财务提醒", 包: "财务", 位置: "到期提醒后", 跑: (现在) => 钟上财务提醒(现在), 出错话: "[财务提醒] 出错，下一遍再试" },
  // 飞书推送卡在「待推 / 推送中」的（进程重启、批次出错）记成失败，不重推（M-公海-33）；每 10 分钟最多一次。本轮的行 createdAt 不早于 tick 开始，原本就不会被收拾（E-496）
  { 名: "飞书推送", 包: "飞书", 位置: "一遍末尾", 跑: (现在) => 收拾卡住的推送(现在), 出错话: "[飞书推送] 收拾卡住的行出错，下一遍再试" },
  // 一次性运维口：Setting ent.feishuRepush
  { 名: "飞书补推", 包: "飞书", 位置: "一遍末尾", 跑: (现在) => 处理重推请求(现在), 出错话: "[飞书补推] 出错" },
];

/** 这个位置上装着、没停的那几件（停着的包跳过，不算失败；打开后下一轮照常） */
export function 夜间任务在(位置: 夜间位置, 装: (包: 包名) => boolean = 装着): 夜间任务[] {
  return 夜间任务表.filter((t) => t.位置 === 位置 && 装(t.包) && !包停了(t.包));
}

/** 各包的「这条通知还要不要办」（enterprise/notice-live.ts 取） */
export const 通知判表: readonly 通知判[] = [财务通知判];
