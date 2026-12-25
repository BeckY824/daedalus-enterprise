/** 退回慢路径时每进程只打一次 warn（只带错误消息，不带数据），免得悄悄变慢又没人知道 */
const 已警告 = new Set<string>();
export function 只警告一次(哪处: string, e: unknown) {
  if (已警告.has(哪处)) return;
  已警告.add(哪处);
  console.warn(`[公海提速] ${哪处} 退回慢路径：${e instanceof Error ? e.message : String(e)}`);
}
