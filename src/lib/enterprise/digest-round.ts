/**
 * 飞书「同一人同一轮一条汇总」的共用做法（E-496，P-全局-14）：钟上扫描类通知（指定回复提醒、交接预告 / 作废、扫库检测、线索验证时限、定时分配到点）用。
 *
 * 站内照旧逐条记（notify 传 不推飞书 + 新记ids），飞书这一轮扫完按人合成：这个人这一轮总共只有 1 条站内的，照旧发那条原文；
 * 多条合成 1 条（几种都有的正文分段，标题写总条数）。「一轮」= 同一次钟上 tick（nightly.ts 的 跑一遍 整个包进一轮，各任务并进它；同一分钟所有钟任务同一人 1 条：到期 / 逾期提醒、超时提醒和转出、超时回收、挂靠审批、合并申请的钟上推送都进这一轮；人手点的路径不变）/ 一次人手操作（批量分配）/ 单独调用（各自成轮）；中途抛错，已记的照发（finally）。
 *
 * 两种用法：
 *   - 扫描函数自己开一轮：`在一轮里(async (轮) => { … await 轮.记(…) … })`，函数里直接调 轮.记
 *   - 深层代码（分配通知、发待分配提醒）不好把轮一路传下去：`记或发(…)`——外层开着一轮就攒进去，没有就是原来的 notify（一次点击 / 单次人为操作 = 逐条，不变）
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { notify, 挂后台推, type 通知 } from "./notify";
import { 推通知们, 推汇总 } from "@/packs/push";
import { 推送先后 } from "./notice-kinds";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";

/** 汇总里最多列几项 */
export const 汇总列几项 = 5;
const 汇总名字数 = 30;

export type 汇总条 = { rowId: string; 名: string; /** 调用方自己的附带信息（站内行已记好、要进汇总文里用的字段） */ 附?: unknown };
export type 汇总文 = { 标题: string; 正文: string; 链接: string | null };
/** 一类汇总的写法：种 = 这一类的名字（同一人同一类合一段）；kind = 站内通知种类（飞书出队先后按它）；文 = 这一类 N 条（N≥2 才调；第二个参数 数 = 实际涉及条数，标题里的 N 用它，和几类合成时同口径）合成什么 */
export type 汇总种 = { 种: string; kind: string; 文: (条们: readonly 汇总条[], 数: number) => 汇总文; /** 几类合成一条时标题里的叫法（「N 条三态通知」）；这一轮各类叫法不一样就写「通知」 */ 称?: string;
  /** 几类合成一条时，正文里这一类单独一行的短称：「分给你 N 条」「快轮到 N 条」；不写就用 种 */
  类名?: string;
  /** 几类合成一条时这一类那一行要自己写（见面提醒：几点见谁不能只剩条数）；不写就是「类名 N 条」 */
  类行?: (条们: readonly 汇总条[], 数: number) => string;
  /** 几类合成一条时要顶到标题最前面的话（见面提醒：锁屏上得看得出几点有见面）；不写客户名 */
  题首?: (条们: readonly 汇总条[]) => string };

type 组 = { 人: string; 种: 汇总种; 条们: 汇总条[]; /** 这些条站内通知一共涉及几条（一条站内通知里可能含多条线索 / 客户）；不传按 1 */ 数: number };

/** 一类只要「标题 + 清单」的汇总写法（人手批量的各类通知用）：同类多条合成「类名 N 条」 */
export function 简种(种: string, 类名: string, kind: string, 链接: string | null, 称?: string): 汇总种 {
  return { 种, 类名, kind, ...(称 ? { 称 } : {}), 文: (条们, 数) => ({ 标题: `${类名} ${数} 条`, 正文: [`${类名}：`, ...列项(条们)].join("\n"), 链接 }) };
}

function 短名(x: string): string {
  const 字 = Array.from(通知文字打码(x.replace(/\s+/gu, " ").trim()));
  return 字.length > 汇总名字数 ? `${字.slice(0, 汇总名字数 - 1).join("")}…` : 字.join("");
}

/** 汇总正文里的清单：前 5 项编号，超出写「等 N 项」（N = 总条数） */
export function 列项(条们: readonly 汇总条[]): string[] {
  const 前 = 条们.slice(0, 汇总列几项);
  return [...前.map((x, i) => `${i + 1}. ${短名(x.名)}`), ...(条们.length > 前.length ? [`等 ${条们.length} 项`] : [])];
}

export class 一轮 {
  private 汇 = new Map<string, 组>();
  /** 已发过：之后晚到的 记 不再攒（没人会再发了），退回原 notify 单发 */
  private 已发 = false;
  /** 每条站内行当前算几家（rowId → 家数）：后面的批就地改了那一行时按它换算 */
  private 涉及of = new Map<string, number>();

  /** 给每个人各记一条站内（不推飞书），新记的行攒进这一轮；回新记了几条（重复键挡掉的不算，和 notify 一样） */
  async 记(人们: readonly (string | null | undefined)[], 种: 汇总种, 条名: string, n: 通知, 涉及 = 1, 附?: unknown): Promise<number> {
    if (this.已发) {
      console.warn(`[飞书汇总] 这一轮已发完，晚到的「${种.种}」通知退回单发`);
      return notify(人们, n);
    }
    // 调用方自己说了只记站内：只记，不进汇总、飞书不推
    if (n.不推飞书 || n.早上再推) return notify(人们, n); // 夜里先不推的不进这一轮汇总，早上补推
    let 数 = 0;
    for (const u of new Set(人们.filter((x): x is string => typeof x === "string" && x !== ""))) {
      const ids: string[] = [];
      数 += await notify([u], { ...n, 不推飞书: true, 新记ids: ids });
      if (!ids[0]) continue;
      const k = `${种.种}\n${u}`;
      const g = this.汇.get(k) ?? { 人: u, 种, 条们: [], 数: 0 };
      g.条们.push({ rowId: ids[0], 名: 条名, ...(附 === undefined ? {} : { 附 }) });
      g.数 += Math.max(1, Math.floor(涉及));
      this.涉及of.set(ids[0], Math.max(1, Math.floor(涉及)));
      this.汇.set(k, g);
    }
    return 数;
  }

  /** 站内行已经记好了（调用方自己 notify 传了 不推飞书 + 新记ids）：把这一行攒进这一轮；已发完回 false，调用方自己发 */
  攒(人: string, 种: 汇总种, 条: 汇总条, 涉及 = 1): boolean {
    if (this.已发) return false;
    const k = `${种.种}\n${人}`;
    const g = this.汇.get(k) ?? { 人, 种, 条们: [], 数: 0 };
    g.条们.push(条);
    g.数 += Math.max(1, Math.floor(涉及));
    this.涉及of.set(条.rowId, Math.max(1, Math.floor(涉及)));
    this.汇.set(k, g);
    return true;
  }

  /** 同一轮里后一批把前一批已攒的那行站内就地改了（家数变多）：把汇总里这一条的家数和名跟着改；这一轮没攒过这一行（前一批在别的轮）回 false */
  按rowId改家数和名(rowId: string, 涉及: number, 名: string): boolean {
    if (this.已发) return false;
    for (const g of this.汇.values()) {
      const 条 = g.条们.find((x) => x.rowId === rowId);
      if (!条) continue;
      const 新 = Math.max(1, Math.floor(涉及));
      g.数 += 新 - (this.涉及of.get(rowId) ?? 1);
      this.涉及of.set(rowId, 新);
      条.名 = 名;
      return true;
    }
    return false;
  }

  /** 这一轮攒完发飞书：同一人只 1 条。从不抛，站内早已记好 */
  发(): void {
    this.已发 = true;
    const 按人 = new Map<string, 组[]>();
    for (const g of this.汇.values()) 按人.set(g.人, [...(按人.get(g.人) ?? []), g]);
    this.汇.clear();
    for (const [人, 组们] of 按人) {
      try {
        const 全部 = 组们.flatMap((g) => g.条们);
        if (全部.length === 1) { 挂后台推(推通知们([全部[0].rowId])); continue; }
        组们.sort((a, b) => 推送先后(a.种.kind) - 推送先后(b.种.kind));
        const 段们 = 组们.map((g) => g.种.文(g.条们, g.数));
        const 称们 = new Set(组们.map((g) => g.种.称 ?? "通知"));
        const 总数 = 组们.reduce((a, g) => a + g.数, 0);
        const 首 = 段们.length > 1 ? 组们.find((g) => g.种.题首) : undefined;
        const 标题 = 段们.length === 1 ? 段们[0].标题 : 首 ? `${首.种.题首!(首.条们)}，另有 ${总数 - 首.数} 条通知` : `${总数} 条${称们.size === 1 ? [...称们][0] : "通知"}`;
        // 几类合成：每类单独一行「分给你 N 条」，不糊成一句（E-503）；只有一类照旧用那一类自己的正文
        const 正文 = 段们.length === 1 ? 段们[0].正文 : 组们.map((g) => g.种.类行?.(g.条们, g.数) ?? `${g.种.类名 ?? g.种.种} ${g.数} 条`).join("\n");
        挂后台推(推汇总(人, 全部.map((x) => x.rowId), { 标题, 正文, 链接: 段们.length === 1 ? 段们[0].链接 : (段们.map((d) => d.链接).find((x) => x) ?? "/dashboard") }, 组们[0].种.kind));
      } catch (e) {
        console.error(`[飞书汇总] 给 ${人} 的汇总飞书没发出，站内通知照旧在`, e);
      }
    }
  }
}

const 当前 = new AsyncLocalStorage<一轮>();

/** 开一轮：里面（含调到的深层代码）攒的站内行，出来时（含抛错）同一人合成 1 条飞书。已在外层一轮里就并进外层，由外层发 */
export async function 在一轮里<T>(干: (轮: 一轮) => Promise<T>): Promise<T> {
  const 外 = 当前.getStore();
  if (外) return 干(外);
  const 轮 = new 一轮();
  try {
    return await 当前.run(轮, () => 干(轮));
  } finally {
    轮.发();
  }
}

/** 站内行已记好（不推飞书）的一批：外层开着一轮就攒进去（回 true，飞书由外层发）；没有就回 false，调用方照旧自己发（手动触发 / 单独调用不变） */
export function 攒已记(人: string, 种: 汇总种, 条们: readonly 汇总条[], 涉及们?: readonly number[]): boolean {
  const 轮 = 当前.getStore();
  if (!轮) return false;
  return 条们.every((x, i) => 轮.攒(人, 种, x, 涉及们?.[i] ?? 1));
}

/** 外层开着一轮：攒进去（飞书由外层发）；没有：原来的 notify（逐条推飞书）。回新记了几条 */
export async function 记或发(人们: readonly (string | null | undefined)[], 种: 汇总种, 条名: string, n: 通知, 数 = 1, 附?: unknown): Promise<number> {
  const 轮 = 当前.getStore();
  return 轮 ? 轮.记(人们, 种, 条名, n, 数, 附) : notify(人们, n);
}

/** 外层开着一轮：把这一轮里已攒的那行（rowId）的家数和名改成新值（后一批就地改了站内那行时调，让飞书汇总的家数跟站内一致）；没开轮 / 没攒过回 false */
export function 按rowId改家数和名(rowId: string, 涉及: number, 名: string): boolean {
  return 当前.getStore()?.按rowId改家数和名(rowId, 涉及, 名) ?? false;
}
