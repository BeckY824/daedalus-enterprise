/** 参考底价几句给人看的话。单放一份：浏览器里的组件也要用，不能带上查库的东西 */
export const 没设财务话 = "还没设财务，请系统管理员在设置里加";
export const 没人能打开话 = "没有能打开这单的财务";
export const 没发出去话 = "没发出去，再点一次";
export const 币种不同话 = "币种和参考底价不同，请先请财务按这个币种填参考底价";
export const 要附同意话 = "低于参考底价：先写原因、附上定价人同意的截图，才能继续";
export const 不能低于话 = "成交价不能低于参考底价，要改请找财务";
/** 接在比价拦话后面（price-advance.ts）：拦话原文不变，认原文的地方先去掉这一截 */
export const 平台单照比话 = "。平台单填过参考底价的也照样比";
export const 老单建议价提醒话 = "参考底价还没填。这个项目在财务功能开通前就到了方案敲定，不填也能往下走；参考底价由财务填写";
/** 项目页「参考底价」那一格的落点 id */
export const 建议价落点 = "project-price";
/** 折不到参考底价的币种时的拦话：成交币 = 这笔成交的币种，缺 = 还没有汇率的外币。读缺汇率话 要能认回 缺 */
export const 缺汇率话 = (成交币: readonly string[], 缺: readonly string[]) =>
  成交币.length === 1 ? `请财务按 ${成交币[0]} 填参考底价，或补 ${缺.join("、")} 的比价用汇率` : `请财务补 ${缺.join("、")} 的比价用汇率`;
export const 读缺汇率话 = (话: string | null | undefined): string[] | null =>
  /请财务(?:按 [A-Z]{3} 填参考底价，或)?补 ([A-Z]{3}(?:、[A-Z]{3})*) 的比价用汇率/.exec(话 ?? "")?.[1].split("、") ?? null;
/** 比价用汇率库里存的那一格 */
export function 读比价汇率(s: string | null | undefined): Record<string, number> {
  try { return JSON.parse(s || "{}") as Record<string, number>; } catch { return {}; }
}
/** 价卡链接，带上缺的币种（价卡照着先摆出那几行） */
export const 汇率链 = (projectId: string, 缺: readonly string[]) => `/projects/${encodeURIComponent(projectId)}?bj=${缺.join(",")}&card=${建议价落点}#${建议价落点}`;
