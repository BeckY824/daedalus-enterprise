/** 同一条同一个原因的「没转成」日志只记一次（钟一分钟一遍，别刷屏） */
const 记过没转成 = new Map<string, string>();
export function 记没转成(projectId: string, 为什么: string) {
  if (记过没转成.get(projectId) === 为什么) return;
  记过没转成.set(projectId, 为什么);
  console.warn(`[超时自动转] ${projectId} 这次没转成，留在现负责人手上，下一遍再试：${为什么}`);
}
/** 转成了：下回再没转成，重新记 */
export const 忘掉没转成 = (projectId: string) => void 记过没转成.delete(projectId);
