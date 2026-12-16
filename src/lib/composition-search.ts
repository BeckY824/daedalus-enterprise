/**
 * 搜索框的输入法组字处理（12-16）：拼音还在框里时不触发筛选，选好字后按原来的停顿筛；组字中回车是上屏、不筛；清空照旧立刻筛。
 * 事件顺序（以 Chrome 为准；Safari 的 change 与 compositionend 先后相反）：
 *   compositionstart → 每敲一键 input（isComposing=true）→ 选好字时 compositionend → 紧接着一次 input（isComposing=false）。
 *   Safari 则是 input（此时 isComposing 仍为真）在 compositionend 之前。
 * 两种顺序都在「选好」那一下排一次筛，停顿内的重复排队合并成一次。
 * 组字状态以事件自带的 isComposing 为准：外部把框改回（回包、⌘K 清空）时浏览器不会补发 compositionend，
 * 所以 input 收到 false 就把「组字」归零，失焦也归零，不然之后打字、回车都不筛。
 * 值和上次发出的一样就不再发（空框里拼音删光不发）。回车永远立刻发。
 * 纯逻辑、计时器注入，方便测试（不依赖真实时钟）；ListSearch 用真 setTimeout 接上。
 */
export type 计时器 = { 排: (fn: () => void, ms: number) => unknown; 撤: (h: unknown) => void };

/** 计时器默认用真的 setTimeout；测试注入固定时钟 */
const 真计时: 计时器 = { 排: (fn, ms) => setTimeout(fn, ms), 撤: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export function 造组字筛(初始筛: (v: string) => void, 停顿: number, 计时: 计时器 = 真计时, 初始已发 = "") {
  let 筛 = 初始筛;
  let 组字 = false;
  let 句柄: unknown;
  let 已发 = 初始已发;
  let 发过: string[] = [];
  const 撤 = () => { if (句柄 !== undefined) 计时.撤(句柄); 句柄 = undefined; };
  const 发 = (v: string) => { 已发 = v; 发过.push(v); 筛(v); };
  const 现在 = (v: string) => { 撤(); if (v !== 已发) 发(v); };
  const 排 = (v: string) => {
    撤();
    if (!v) return 现在("");
    if (v === 已发) return;
    句柄 = 计时.排(() => { 句柄 = undefined; 发(v); }, 停顿);
  };
  return {
    /** 框里的字变了；isComposing 取自 input 事件 */
    变(v: string, isComposing = false) {
      组字 = isComposing;
      if (组字) { 撤(); if (!v) 现在(""); return; }
      排(v);
    },
    开始() { 组字 = true; 撤(); },
    选好(v: string) { 组字 = false; 排(v); },
    /** keyCode 229 = 输入法占着键盘，上屏那下回车的 isComposing 可能已是 false */
    回车(当前: string, isComposing = false, keyCode = 0) {
      if (isComposing || keyCode === 229) return;
      组字 = false;
      撤();
      发(当前);
    },
    失焦() { 组字 = false; 发过 = []; },
    /** 这个值是不是这一轮输入里自己发出去过的（回包带回来的旧词） */
    发过吗(v: string) { return 发过.includes(v); },
    /** 外部把框里的值改了（清筛选 / 重置 / 地址变）：丢掉没发出的，把它当作已发 */
    外部改(v: string) { 撤(); 组字 = false; 已发 = v; 发过 = []; },
    /** 有人正在输入：组字中，或停顿计时还没到 */
    忙() { return 组字 || 句柄 !== undefined; },
    /** 页面的筛选函数每次渲染都是新闭包：换成最新那一版，停顿期间改了别的下拉不会被旧闭包冲掉 */
    换去处(f: (v: string) => void) { 筛 = f; },
    销毁: 撤,
  };
}
