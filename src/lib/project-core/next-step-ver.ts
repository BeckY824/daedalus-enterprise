/**
 * 「当时看到的下一步」在页面这头怎么拿（T-1472）。版由服务端算好（follow-next-step.ts 下一步版of），这里只管挑哪一份。
 * 自己刚存完、页面还没刷新回来就再记一条：手上那份是存之前的，拿它去比会把自己刚写的当成同事改的。
 * 存成了就记下「存之前的 → 存之后的」；页面给的还是存之前那份才换，别的（已经刷新、同事又改过）照页面给的。
 */
const 换过 = new Map<string, { 旧: string; 新: string }>();

export const 现看到的版 = (projectId: string, 页面的: string | null | undefined): string | undefined => {
  const x = 换过.get(projectId);
  return (x && x.旧 === 页面的 ? x.新 : 页面的) || undefined;
};

/** r = 记项目沟通Action 的返回；页面的 = 页面（须知）给的那份，不是 现看到的版 换过的 */
export function 存后换版(projectId: string, 页面的: string | null | undefined, r: object) {
  if (页面的 && "下一步版" in r && typeof r.下一步版 === "string") 换过.set(projectId, { 旧: 页面的, 新: r.下一步版 });
}
