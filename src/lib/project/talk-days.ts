import { dayjs } from "@/lib/utils";

/**
 * 复盘「沟通」时间线按天切段（前端改版逐块确认 ov.talk）：今天 / 昨天 / 今年别的日子「M 月 D 日」/ 往年「YYYY 年 M 月 D 日」（日子的写法和 沟通时刻 同一套，T-0911）。
 * 行已经按时间倒序（服务端排好），这里只按顺序切段、不重排；万一同一天被隔开也不合并，键带上序号保证唯一。
 */
export function 沟通按天<T extends { 时间: string }>(行: T[], 今天 = dayjs()): { 键: string; 叫法: string; 行: T[] }[] {
  const 组: { 键: string; 叫法: string; 行: T[] }[] = [];
  const 今 = 今天.startOf("day");
  for (const r of 行) {
    const d = dayjs(r.时间).startOf("day");
    const 日 = d.format("YYYY-MM-DD");
    const 末 = 组[组.length - 1];
    if (末 && 末.键.endsWith(日)) {
      末.行.push(r);
      continue;
    }
    const 差 = 今.diff(d, "day");
    const 叫法 = 差 === 0 ? "今天" : 差 === 1 ? "昨天" : d.year() === 今.year() ? d.format("M 月 D 日") : d.format("YYYY 年 M 月 D 日");
    组.push({ 键: `${组.length}:${日}`, 叫法, 行: [r] });
  }
  return 组;
}

/**
 * 复盘沟通 / 主题卡上的时刻（12-08 UI-1208f D3）：今天 / 昨天 HH:mm，今年别的日子「M 月 D 日 HH:mm」、往年前面加「YYYY 年」，业务钟；
 * 只记了日子的（YYYY-MM-DD）不写钟点；空 / 解析不了 = 「—」。今天由调用方注入，测试不依赖真实时间。
 */
export function 沟通时刻(时间: string | null | undefined, 今天 = dayjs()): string {
  if (!时间) return "—";
  const t = dayjs(时间);
  if (!t.isValid()) return "—";
  const 只日子 = /^\d{4}-\d{2}-\d{2}$/.test(时间);
  const 差 = 今天.startOf("day").diff(t.startOf("day"), "day");
  const 钟 = 只日子 ? "" : ` ${t.format("HH:mm")}`;
  if (差 === 0) return `今天${钟}`;
  if (差 === 1) return `昨天${钟}`;
  return `${t.format(t.year() === 今天.year() ? "M 月 D 日" : "YYYY 年 M 月 D 日")}${钟}`;
}

/** 卡片上一段文字有没有东西可写：空、纯空白、「—」都当没有（脏数据整段省略，不留「—」） */
export const 有字 = (v: string | null | undefined): v is string => !!v && v.trim() !== "" && v.trim() !== "—";
