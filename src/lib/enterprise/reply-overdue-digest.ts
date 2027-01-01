/** 超时未跟进的飞书汇总文（纯函数），从 reply-overdue.ts 搬出（文件行数上限）；那边照旧再导出 */
import { 截止钟点话 } from "@/lib/project-core/time-fields";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 本人记话, 收回话, 自动转上限 } from "./reply-overdue";

export const 汇总列几个 = 5;
/** 汇总里一个项目名最多几个字 */
const 汇总名字数 = 30;
/** 汇总里的项目名：去空白、打码、过长截断 */
function 名(s: string): string {
  const 字 = Array.from(通知文字打码(s.replace(/\s+/gu, " ").trim()));
  return 字.length > 汇总名字数 ? `${字.slice(0, 汇总名字数 - 1).join("")}…` : 字.join("");
}

/** 汇总飞书的标题和正文（纯函数，测试直接比）。N = 这一轮给他新记的超时提醒条数，列 汇总列几个 个最早超时的 */
export function 超时汇总文(条们: readonly { name: string; since: Date; 转: "转" | "再提醒" | "自留" | "满"; 次?: number; 约?: boolean }[], 转时: string): { 标题: string; 正文: string } {
  const N = 条们.length;
  const 早们 = [...条们].sort((a, b) => a.since.getTime() - b.since.getTime() || (a.name < b.name ? -1 : 1)).slice(0, 汇总列几个);
  const 转数 = 条们.filter((x) => x.转 === "转").length;
  const 再数 = 条们.filter((x) => x.转 === "再提醒").length;
  const 留数 = 条们.filter((x) => x.转 === "自留").length;
  const 满数 = 条们.filter((x) => x.转 === "满").length;
  const 约数 = 条们.filter((x) => x.约).length;
  const 尾 = [
    转数 ? `其中 ${转数} 条${转时 ? ` ${转时} 前` : ""}还没记有效沟通的，会自动收回、分给其他成员` : "",
    再数 ? `其中 ${再数} 条转出时间落在非工作时段，顺延到下一个工作日重新计时、再提醒一次` : "",
    留数 ? `其中 ${留数} 条是你自己留着跟的，不会自动转走` : "",
    满数 ? `其中 ${满数} 条已自动转满 ${自动转上限} 次，不会再自动转走` : "",
    约数 ? `其中 ${约数} 条是没联系上、多给的半小时也开始算了的` : "",
  ].filter(Boolean);
  return {
    标题: `超时未跟进：${N} 条`,
    正文: [
      `这一轮有 ${N} 条线索超时、还没记有效沟通（${本人记话}）。`,
      `最早超时的 ${早们.length} 个：`,
      ...早们.map((x, i) => `${i + 1}. ${名(x.name)}${x.转 === "满" ? `（已转满 ${自动转上限} 次）` : (x.转 === "转" || x.转 === "再提醒") && x.次 && x.次 <= 自动转上限 ? `（第 ${x.次} 次）` : ""}`),
      ...(N > 早们.length ? [`等 ${N} 条`] : []),
      ...(尾.length ? [`${尾.join("；")}。`] : []),
      "点开首页，在「待回复客户」待办里逐条处理（站内通知仍是逐条的，可在那里豁免）。",
    ].join("\n"),
  };
}

/** 汇总里「X 前还没记」的 X：只看会转走的那几条，取最早的截止，写法同单条（截止钟点话）；停着没有截止的不算，都没有 = ""；几条截止不同时写「最早 X」 */
export function 汇总转时(条们: readonly { 转: "转" | "再提醒" | "自留" | "满"; 截止: Date | null }[], 现在: Date): string {
  const 转的 = 条们.flatMap((x) => (x.转 === "转" && x.截止 ? [x.截止.getTime()] : []));
  if (!转的.length) return "";
  const 早 = Math.min(...转的);
  const 有停着的 = 条们.some((x) => x.转 === "转" && !x.截止);
  return `${有停着的 || 转的.some((t) => t !== 早) ? "最早 " : ""}${截止钟点话(new Date(早), 现在)}`;
}

/** 转出汇总飞书的标题和正文（纯函数，测试直接比）。收回 = 给原负责人，分到 = 给接手人；N = 这一轮条数，列最早超时的 汇总列几个 个 */
export function 转出汇总文(种: "收回" | "分到", 条们: readonly { name: string; since: Date; 约?: boolean }[]): { 标题: string; 正文: string } {
  const N = 条们.length;
  const 早们 = [...条们].sort((a, b) => a.since.getTime() - b.since.getTime() || (a.name < b.name ? -1 : 1)).slice(0, 汇总列几个);
  const 头 = 种 === "收回"
    ? `这一轮有 ${N} 条线索因超时一直没记有效沟通，系统已自动收回、分给了其他成员。`
    : `这一轮有 ${N} 条超时没人跟进的线索，系统自动收回后分给了你。`;
  const 约数 = 种 === "收回" ? 条们.filter((x) => x.约).length : 0;
  return {
    标题: 种 === "收回" ? `${收回话}：这一轮收回 ${N} 条` : `超时转来的线索：这一轮分到 ${N} 条`,
    正文: [
      头,
      `最早超时的 ${早们.length} 个：`,
      ...早们.map((x, i) => `${i + 1}. ${名(x.name)}`),
      ...(N > 早们.length ? [`等 ${N} 条`] : []),
      ...(约数 ? [`其中 ${约数} 条是没联系上、多给的半小时过了还没记有效沟通的。`] : []),
      种 === "收回" ? "站内通知里可逐条查看。" : "点开首页，在待办里逐条处理；站内通知仍是逐条的。",
    ].join("\n"),
  };
}
