/**
 * 搜索框的输入法组字处理（12-16）：拼音还在框里时不触发筛选，选好字后按原来的停顿筛；组字中回车是上屏、不筛；清空照旧立刻筛。
 * Chrome 先 compositionend 再 change，Safari 先 change（此时 isComposing 仍为真）再 compositionend：
 * 两种顺序都在「选好」那一下排一次筛，停顿内的重复排队合并成一次。
 * 纯逻辑、计时器注入，方便测试（不依赖真实时钟）；ListSearch 用真 setTimeout 接上。
 */
export type 计时器 = { 排: (fn: () => void, ms: number) => unknown; 撤: (h: unknown) => void };

export function 造组字筛(筛: (v: string) => void, 停顿: number, 计时: 计时器) {
  let 组字 = false;
  let 句柄: unknown;
  const 撤 = () => { if (句柄 !== undefined) 计时.撤(句柄); 句柄 = undefined; };
  const 现在 = (v: string) => { 撤(); 筛(v); };
  const 排 = (v: string) => {
    撤();
    if (!v) return 现在("");
    句柄 = 计时.排(() => { 句柄 = undefined; 筛(v); }, 停顿);
  };
  return {
    /** 框里的字变了；isComposing 取自 input 事件 */
    变(v: string, isComposing = false) {
      if (组字 || isComposing) { 撤(); if (!v) 现在(""); return; }
      排(v);
    },
    开始() { 组字 = true; 撤(); },
    选好(v: string) { 组字 = false; 排(v); },
    回车(当前: string, isComposing = false) {
      if (组字 || isComposing) return;
      现在(当前);
    },
    销毁: 撤,
  };
}
