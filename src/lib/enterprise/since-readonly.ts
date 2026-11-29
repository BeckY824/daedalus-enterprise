/**
 * 设置页只读展示 3 个库内起算时刻（短板清单 #5 / S-04）：服务端读一次、格式化成北京时间，客户端只显示、不拼。
 * 只读、不写库：读不出（没设、存坏了）一律 null = 页面写「未启用」。
 * 键在各自模块里定义（超时转生效key / 历史起算key / 验证时限生效key），这里只读不改
 */
import { getSetting } from "@/lib/settings";
import { 超时转生效key, 历史起算key } from "@/lib/enterprise/reply-overdue";
import { 验证时限生效key } from "@/lib/project/lead-verify-timeout";

export type 起算时刻们 = {
  /** 超时自动转：从这个时刻起算（开关从关拨到开时重记） */
  超时转: string | null;
  /** 超时自动转：历史数据从这个时刻起算（没设 = 不启用） */
  历史起算: string | null;
  /** 重复咨询验证时限：从这个时刻起算 */
  验证时限: string | null;
};

const 京偏 = 8 * 3_600_000;
const 补零 = (n: number) => String(n).padStart(2, "0");

/** ISO 时刻 → `YYYY-MM-DD HH:mm（北京）`；不是时刻 = null */
export function 北京时刻话(v: unknown): string | null {
  const t = typeof v === "string" ? new Date(v) : null;
  if (!t || Number.isNaN(t.getTime())) return null;
  const b = new Date(t.getTime() + 京偏);
  return `${b.getUTCFullYear()}-${补零(b.getUTCMonth() + 1)}-${补零(b.getUTCDate())} ${补零(b.getUTCHours())}:${补零(b.getUTCMinutes())}（北京）`;
}

export async function 读起算时刻(): Promise<起算时刻们> {
  const [a, b, c] = await Promise.all([
    getSetting<unknown>(超时转生效key),
    getSetting<unknown>(历史起算key),
    getSetting<unknown>(验证时限生效key),
  ]);
  return { 超时转: 北京时刻话(a), 历史起算: 北京时刻话(b), 验证时限: 北京时刻话(c) };
}
