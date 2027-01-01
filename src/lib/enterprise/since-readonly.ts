/**
 * 设置页只读展示 3 个库内起算时刻（短板清单 #5 / S-04）：服务端读一次、格式化成北京时间，客户端只显示、不拼。
 * 只读、不写库：读不出（没设、存坏了）一律 null = 页面写「未启用」。
 * 键在各自模块里定义（超时转生效key / 历史起算key / 验证时限生效key），这里只读不改
 */
import { getSetting } from "@/lib/settings";
import { 超时转生效key, 历史起算key } from "@/lib/enterprise/reply-overdue";
import { 验证时限生效key, 初判计时生效key, 九十拍生效key } from "@/lib/project-core/lead-verify-timeout";

export type 起算键 = "超时转" | "历史起算" | "验证时限" | "初判计时" | "九十拍";
export type 起算时刻们 = {
  /** 超时自动转：从这个时刻起算（开关从关拨到开时重记） */
  超时转: string | null;
  /** 超时自动转：历史数据从这个时刻起算（没设 = 不启用；设在将来的后面带「（未到）」） */
  历史起算: string | null;
  /** 重复咨询验证时限：实际起算 = max(验证时限自记时刻, 超时转起算时刻)；超时转读不出 = null */
  验证时限: string | null;
  /** 线索初判计时：从这个时刻起算（之后新进入初判这一步的线索才计时）；没记 = null */
  初判计时: string | null;
  /** 90 分钟找创建人：从这个时刻起算（之后新进入的才走 30/60/90 节拍和代判）；没记 = null */
  九十拍: string | null;
  /** 库里有值但读不出时刻的（和「没设 = 未启用」分开显示） */
  存坏: 起算键[];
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

/** 同 reply-overdue / lead-verify-timeout 的读法：字符串且解析得出 = 时刻，否则 null */
function 读时刻(v: unknown): Date | null {
  const t = typeof v === "string" ? new Date(v) : null;
  return t && !Number.isNaN(t.getTime()) ? t : null;
}

export async function 读起算时刻(现在: Date = new Date()): Promise<起算时刻们> {
  const [a, b, c, d, e] = await Promise.all([
    getSetting<unknown>(超时转生效key),
    getSetting<unknown>(历史起算key),
    getSetting<unknown>(验证时限生效key),
    getSetting<unknown>(初判计时生效key),
    getSetting<unknown>(九十拍生效key),
  ]);
  const ta = 读时刻(a), tb = 读时刻(b), tc = 读时刻(c), td = 读时刻(d), te = 读时刻(e);
  // 验证时限实际生效 = max(自己记的, 超时转的)；超时转读不出时模块每遍按「现在」算（一条都不计），这里显示 null
  const 验证 = ta && tc ? new Date(Math.max(ta.getTime(), tc.getTime())) : null;
  const 存坏: 起算键[] = [];
  if (a != null && !ta) 存坏.push("超时转");
  if (b != null && !tb) 存坏.push("历史起算");
  if ((c != null && !tc) || (a != null && !ta)) 存坏.push("验证时限");
  if (d != null && !td) 存坏.push("初判计时");
  if (e != null && !te) 存坏.push("九十拍");
  return {
    超时转: ta ? 北京时刻话(a) : null,
    历史起算: tb ? `${北京时刻话(b)}${tb.getTime() > 现在.getTime() ? "（未到）" : ""}` : null,
    验证时限: 验证 ? 北京时刻话(验证.toISOString()) : null,
    初判计时: td ? 北京时刻话(d) : null,
    九十拍: te ? 北京时刻话(e) : null,
    存坏,
  };
}
