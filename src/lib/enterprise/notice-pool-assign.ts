/** 「公海分给你」通知的文案和去重键：发（notice-sources.ts）和撤销后改写、收回（notice-recall.ts）共用 */

/** 名字列到几条为止 */
export const 名单 = (名们: string[], 最多 = 10) => (名们.length > 最多 ? `${名们.slice(0, 最多).join("、")} 等 ${名们.length} 条` : 名们.join("、"));

/** 「公海分给你」的标题、正文、链接：发的时候和撤销一部分后改写（notice-recall.ts）同一份 */
export function 公海分给你文案(谁: string, 对象: "客户" | "项目", ids: readonly string[], 名们: string[], 跟来: number, 连客户: number) {
  const n = ids.length;
  const 页 = 对象 === "客户" ? "/customers" : "/projects";
  const 跟来话 = (连客户 ? (n === 1 && 连客户 === 1 ? "客户也一起给你了。" : `${连客户} 位客户也一起给你了。`) : "")
    + (跟来 ? `名下 ${跟来} 个公海里的项目也一起给你了。` : "");
  return {
    title: n === 1 ? `${谁} 把公海里的${对象}分给你：${名们[0]}` : `${谁} 把公海里 ${n} 个${对象}分给你`,
    body: n === 1 ? 跟来话 : `${名单(名们)}${跟来话 ? `。${跟来话}` : ""}`,
    link: n === 1 ? `${页}/${ids[0]}` : 页,
  };
}
/** 去重键去掉末尾分钟的那段 */
export const 公海分给你键头 = (对象: "客户" | "项目", ids: readonly string[], 给: string) =>
  `pool-assign:${对象 === "客户" ? "customer" : "project"}:${[...ids].sort().join(",").slice(0, 400)}:${给}:`;

/** 再点一次撤销只交没撤完的几个，键按那几个拼；这批里别的还在接手人名下的（移交没了结等）记在键尾，再点时接着列 */
const 还列着 = ":还列着=";
export type 键尾 = { 这批: string[]; 项目: string[]; 客户: string[] };
export const 拼键尾 = (x: 键尾) => 还列着 + [x.这批, x.项目, x.客户].map((v) => v.join(",")).join("|");
/** 键头之后那截拆成 分钟 和 键尾；没有键尾的（刚发出来的）三份都空 */
export function 拆键尾(尾: string): { 分钟: string } & 键尾 {
  const [分钟, 串 = ""] = 尾.split(还列着);
  const [这批 = [], 项目 = [], 客户 = []] = 串.split("|").map((v) => v.split(",").filter(Boolean));
  return { 分钟, 这批, 项目, 客户 };
}
