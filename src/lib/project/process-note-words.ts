/** 项目进程（T-0727，E-1519）：客户端、服务端共用的词和小算法。这个文件不能引服务端的东西 */
import { dayjs } from "@/lib/utils";

export const 进程类型们 = ["内部会议", "准备", "调查", "下一步"] as const;
export type 进程类型 = (typeof 进程类型们)[number];
export const 默认进程类型: 进程类型 = "下一步";
export const 进程名 = "项目进程";
export const 记为进程钮 = "记为项目进程";
export const 沟通提示 = "和客户的往来：记完重新计时；内容有意义的才算有效跟进。";
export const 进程提示 = "项目进程：只留在项目里，不重新计时，也不算有效跟进。";
export const 本人可改分钟 = 30;

export type 进程行 = {
  id: string; kind: string; content: string; node: string; who: string; occurredAt: string;
  /** 记的人不是当前负责人（「隐藏接手前」一起收） */
  接手前: boolean;
  /** 本人还能改到什么时候；不给 = 不能改 */
  可改到?: string;
  已修改?: true;
  正文收起?: true;
};

/**
 * 记完那句：「已记为项目进程 · 下一步仍是 M 月 D 日（过期 N 天）」。下一步一个字不动，说出来是怕人以为已经跟过了。
 * 墙钟 = 项目上现在的下一步（YYYY-MM-DD 起头），按日历日数过期
 */
export function 记完那句(墙钟: string | null | undefined, 现在: Date = new Date()): string {
  if (!墙钟) return "已记为项目进程 · 下一步时间还没排";
  const 日 = dayjs(墙钟.slice(0, 10));
  const 过 = dayjs(现在).startOf("day").diff(日, "day");
  return `已记为项目进程 · 下一步仍是 ${日.format("M 月 D 日")}${过 > 0 ? `（过期 ${过} 天）` : 过 === 0 ? "（就是今天）" : ""}`;
}
