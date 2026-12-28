/** 导入预览的两件小东西（T-1393 从 import-steps.tsx 抽出来）：「改成」列给不给下拉、短号提示 */
import { 第几行, type 核对项 } from "./import-steps";

/** 「改成」那一格：枚举给它自己的选项；「已停用」的来源渠道给能改选的渠道名（可搜）。其余原样返回（回 Excel 里改） */
export function 改成项(f: { kind: string; values?: readonly string[] } | undefined, r: { 字段: string; 标?: string }, 可选渠道: string[] | undefined) {
  if (r.字段 === "channelName" && r.标 === "已停用") return { kind: "enum", values: 可选渠道, 样: { showSearch: true, placeholder: "留空" } };
  return f && { kind: f.kind, values: f.values, 样: { showSearch: false, placeholder: "用默认值" } };
}

/** 不到 10 位的号（没带区号的座机等）没查重，照导但提一句（企业版） */
export function 短号项({ 几行, 行号们, 粘贴 = false }: { 几行: number; 行号们?: number[]; 粘贴?: boolean }): 核对项 | null {
  if (!几行) return null;
  const 列 = 行号们?.length ? `${行号们.map((n) => 第几行(n, 粘贴)).join("、")}${几行 > 行号们.length ? " 等" : ""}。` : "";
  return { key: "短号", testid: "import-short-phone", 标题: `有 ${几行} 行号码太短没查重，请看一眼`, 详情: `${列}不到 10 位的号（比如没带区号的座机）不和库里比，这几行照常导入。` };
}
