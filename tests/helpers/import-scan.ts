/** 从源码里认出引用了 src/ 下的谁；块界线和层次守卫共用 */
import path from "node:path";

/** 词和引号之间可以隔空白、注释 */
const 隔 = String.raw`(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*`;
/** 第 1 组：引号；第 2 组：反引号（只认 import()、require()，带 ${} 的认不出） */
const 引用式 = new RegExp(String.raw`(?:\bfrom|\bimport(?:${隔}\()?|\brequire${隔}\()${隔}["']([^"']+)["']|\b(?:import|require)${隔}\(${隔}\x60([^\x60$]+)\x60`, "g");
export const 解 = (路径: string, 写的: string) => (写的.startsWith("@/") ? `src/${写的.slice(2)}` : 写的.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(路径), 写的)) : null);

/** 一处引用 = [引的文件, 被引的 src/ 路径（照写的，可能不带扩展名）, 行号] */
export function 引用(们: readonly { 路径: string; 正文: string }[]): [string, string, number][] {
  return 们.flatMap(({ 路径, 正文 }) =>
    [...正文.matchAll(引用式)].flatMap((m): [string, string, number][] => {
      const 到 = 解(路径, m[1] ?? m[2]);
      return 到?.startsWith("src/") ? [[路径, 到, 正文.slice(0, m.index + m[0].length).split("\n").length]] : [];
    }),
  );
}
