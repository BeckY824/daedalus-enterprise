/**
 * 沟通保存成功后请「补画像」建议卡出来（D2，M-Agent-01）。不 await、不抛：取不到静默；保存早就完成了。
 * 项目详情和客户页（选了项目的沟通）同一个出口，各自摆一个 ProfileSuggestHost 接（components/ProfileSuggestHost.tsx）。
 * 单独放一个没有依赖的小文件：表单只要发信号，不该把取建议的服务端动作一起拖进来。
 */
export const 画像建议事件名 = "ent-profile-suggest";

export function 请画像建议(projectId: string, followUpId: string | undefined) {
  if (typeof window === "undefined" || !projectId || !followUpId) return;
  window.dispatchEvent(new CustomEvent(画像建议事件名, { detail: { projectId, followUpId } }));
}
