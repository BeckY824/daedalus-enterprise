/**
 * 沟通保存成功后请「补画像」建议卡出来（D2，M-Agent-01）。不 await、不抛：取不到静默；保存早就完成了。
 * 项目详情和客户页（选了项目的沟通）同一个出口，各自摆一个 ProfileSuggestHost 接（components/ProfileSuggestHost.tsx）。
 * 单独放一个没有依赖的小文件：表单只要发信号，不该把取建议的服务端动作一起拖进来。
 */
export const 画像建议事件名 = "ent-profile-suggest";

/** 仅自动填（T-1355 接上的入口用）：自动填入开关关着时服务端不请模型、不出建议卡 */
export function 请画像建议(projectId: string, followUpId: string | undefined, 仅自动填?: true) {
  if (typeof window === "undefined" || !projectId || !followUpId) return;
  window.dispatchEvent(new CustomEvent(画像建议事件名, { detail: { projectId, followUpId, 仅自动填 } }));
}

/** 销售要开「记沟通」时发：补画像卡收起（只清状态，不写「× 关掉」记号），不再靠按钮文字匹配 */
export const 画像建议收起事件名 = "ent-profile-suggest-hide";
export function 请收起画像建议() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(画像建议收起事件名));
}
