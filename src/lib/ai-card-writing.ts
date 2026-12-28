/**
 * 建议卡「正在写入」记在页面进程里（T-1324）：写入中卡片重挂（切走再回来、关面板再开），新挂上的那张照这里接着显示
 * 「写入中」，写完跟着换成「已写入」。原来它只在挂上那一刻读一次结果，结果晚到就一直摆着「确认」键。
 * 单独成文件：界面用例常把 lib/ai-jobs 整个换成桩。
 */
const 表 = new Set<string>();
const 听着 = new Set<() => void>();
/** 卡卸掉之后才知道没写成、要对人说一句的话：新挂上的那张读来显示；再点确认就清掉 */
const 留话 = new Map<string, string>();

export const 留下没写话 = (记号: string, 话: string) => void 留话.set(记号, 话);
export const 读没写话 = (记号: string) => 留话.get(记号);

/** 每次卡的状态定下来都要叫一声（写完时结果已记进 ai-jobs，靠这一声让别的挂载点去读） */
export function 记下写入中(记号: string, 在写: boolean): void {
  if (在写) { 表.add(记号); 留话.delete(记号); }
  else 表.delete(记号);
  for (const l of 听着) l();
}

export const 在写入 = (记号: string) => 表.has(记号);

export function 订阅写入(l: () => void): () => void {
  听着.add(l);
  return () => void 听着.delete(l);
}
