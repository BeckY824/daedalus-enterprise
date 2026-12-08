/**
 * 开关全览（P2-3.3 阶段一）：把「开关总览的 23 项」和「能力注册表」排成一张只读清单，每行带当前值和来源。
 * 纯函数、纯数据：调用方（settings/switch-overview-actions.ts）把库里读到的东西传进来；
 * 只 import 纯数据文件，客户端组件可以安全 import 类型。不写死任何天数 / 个数，数从传入的组织规则里读。
 *
 * 来源四种：默认（没人拨过）/ 场景包「X」（最近一次改它的就是场景包）/ 手动改过 / 授权未含 / 恒开；读不出的写「—」。
 */
import { 开关表, 开关组们, type 开关键 } from "@/lib/enterprise/switch-table";
import { 能力表, 能力层级, type 能力key } from "@/lib/capability-data";
import { 高危等级, type 包名, type 高危 } from "@/lib/scene-packs";

export type 来源种 = "默认" | "场景包" | "手动" | "授权未含" | "恒开" | "—";
export type 全览行 = {
  键: string;
  名: string;
  组: string;
  种: "开关" | "功能模块";
  /** 开关：true / false / 多选那一项；功能模块：true / false */
  值: boolean | string;
  /** 一句话的现状，如「开 · 每人 N 个」「开 · 表没改过」；没有额外话 = 开 / 关 / 那一项 */
  值话: string;
  来源: 来源种;
  /** 来源的完整一句，给 title */
  来源话: string;
  级: 高危;
};

/** 最近一次「应用场景包」的总留痕（调用方从操作日志取；没有 = null） */
export type 最近包 = { 包: 包名; at: string; 改了: readonly string[] } | null;
export type 上次改动 = Readonly<Partial<Record<开关键, { at: string } | { 比不出: true }>>>;

export type 全览入参 = {
  值: Readonly<Record<开关键, boolean | string>>;
  上次: 上次改动;
  最近包: 最近包;
  /** 组织规则里要摆的数：持有上限默认上限、节点推进范围、三态内贸 / 外贸天数 */
  持有上限: number;
  节点范围: "全部" | "新建";
  三态: { 内贸: { 沉睡: number; 待回收: number; 进公海: number }; 外贸: { 沉睡: number; 待回收: number; 进公海: number } };
  字段权限表改过: boolean;
  能力: Readonly<Partial<Record<能力key, { 有效: boolean; 授权允许: boolean; 库值: boolean | undefined }>>>;
};

/** 包留痕和单项留痕的时间差上限：单项先写、总留痕最后写，一次应用里差不了多久 */
const 同一次毫秒 = 5 * 60_000;

function 来源of(键: string, 上次at: string | null | "比不出", 值是默认: boolean, 包: 最近包): { 来源: 来源种; 话: string } {
  if (包 && 包.改了.includes(键)) {
    // 开关：最近一次改它的时刻不晚于包留痕、且就在这次应用里 = 场景包写的；功能模块没有单项时刻，包里改过就算
    const 在包里 = 上次at === null || 键.startsWith("cap:") ? true : 上次at !== "比不出" && Date.parse(上次at) <= Date.parse(包.at) && Date.parse(包.at) - Date.parse(上次at) <= 同一次毫秒;
    if (在包里) return { 来源: "场景包", 话: `场景包「${包.包}」写的` };
  }
  if (上次at === "比不出") return { 来源: "—", 话: "操作日志里比不出" };
  if (上次at !== null) return { 来源: "手动", 话: "有人手动改过" };
  return 值是默认 ? { 来源: "默认", 话: "没人拨过，是系统默认值" } : { 来源: "—", 话: "操作日志里没找到是谁改的" };
}

export function 值话of(k: 开关键, v: boolean | string, 入: Pick<全览入参, "值" | "持有上限" | "节点范围" | "三态" | "字段权限表改过">): string {
  if (typeof v === "string") return v;
  if (!v) return "关";
  const 定 = 开关表.find((s) => s.k === k);
  if (定?.parent && 入.值[定.parent] !== true) return "开 · 不起作用";
  if (k === "field_perm" && !入.字段权限表改过) return "开 · 表没改过";
  if (k === "hold_cap") return `开 · 每人 ${入.持有上限} 个`;
  if (k === "node_advance") return `开 · ${入.节点范围 === "新建" ? "开启之后新建的" : "全部项目"}`;
  if (k === "tri_state") return `开 · 内贸 ${入.三态.内贸.沉睡} / ${入.三态.内贸.待回收} / ${入.三态.内贸.进公海} 天；外贸 ${入.三态.外贸.沉睡} / ${入.三态.外贸.待回收} / ${入.三态.外贸.进公海} 天`;
  return "开";
}

export function 全览(入: 全览入参): 全览行[] {
  const 行们: 全览行[] = [];
  for (const s of 开关表) {
    const v = 入.值[s.k];
    if (v === undefined) continue;
    const 上 = 入.上次[s.k];
    const at = !上 ? null : "比不出" in 上 ? "比不出" : 上.at;
    const 组名 = 开关组们.find((g) => g.id === s.g)?.名 ?? "";
    const { 来源, 话 } = 来源of(s.k, at, v === s.默认, 入.最近包);
    行们.push({ 键: s.k, 名: s.名, 组: 组名, 种: "开关", 值: v, 值话: 值话of(s.k, v, 入), 来源, 来源话: 话, 级: 高危等级(s.k) });
  }
  const 名of = (k: string) => Object.entries(能力表).find(([, x]) => x === k)?.[0] ?? k;
  for (const k of Object.values(能力表)) {
    if (k === "scene-pack") continue; // 入口本身，不是被切的东西
    const c = 入.能力[k];
    if (!c) continue;
    const 层 = 能力层级(k);
    let 来源: 来源种, 话: string;
    if (层 !== "增强") ({ 来源, 话 } = { 来源: "恒开", 话: "底线功能，不可关" });
    else if (!c.授权允许) ({ 来源, 话 } = { 来源: "授权未含", 话: "授权文件没包含这个功能模块，开关不起作用" });
    else if (c.库值 === undefined) ({ 来源, 话 } = { 来源: "默认", 话: "没人拨过，按授权和默认" });
    else if (入.最近包?.改了.includes(`cap:${k}`)) ({ 来源, 话 } = { 来源: "场景包", 话: `场景包「${入.最近包.包}」写的` });
    else ({ 来源, 话 } = { 来源: "手动", 话: "有人手动改过" });
    行们.push({ 键: `cap:${k}`, 名: 名of(k), 组: "功能模块", 种: "功能模块", 值: c.有效, 值话: c.有效 ? "开" : "关", 来源, 来源话: 话, 级: "无" });
  }
  return 行们;
}
