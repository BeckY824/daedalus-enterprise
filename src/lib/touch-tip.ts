/* 手指点出来的悬停提示自己收起（T-0020）：触屏没有「移开」，antd 的 Tooltip 点出来就一直盖着下面的内容。
   手指（或触控笔）点过之后 3 秒、或页面一滚动，对开着提示的那个元素补事件，走 antd 自己的收起
   （悬停类的在触屏上只认再碰一下 touchstart，「移开」会被它忽略；带点击的那类认「移开」，两个都补）；
   鼠标和键盘不动：上一次操作是它们时什么都不做。受控且没接 onOpenChange 的提示照调用方的 */
export const 触屏提示停留毫秒 = 3000;

export function 触屏提示自己收(doc: Document) {
  let 手指 = false;
  let 表: ReturnType<typeof setTimeout> | undefined;
  const 收 = () => {
    for (const el of doc.querySelectorAll(".ant-tooltip-open")) {
      el.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: doc.body }));
      // 带上空的 touches：名单下拉刷新之类的祖先监听会读 touches[0]
      el.dispatchEvent(Object.assign(new Event("touchstart", { bubbles: true }), { touches: [], targetTouches: [], changedTouches: [] }));
    }
  };
  const 停 = () => clearTimeout(表);
  doc.addEventListener("pointerdown", (e) => { 手指 = e.pointerType !== "mouse"; 停(); if (手指) 表 = setTimeout(收, 触屏提示停留毫秒); }, true);
  doc.addEventListener("keydown", () => { 手指 = false; 停(); }, true);
  // 捕获阶段听：表格、抽屉这些自己会滚的框里滚动也收
  doc.addEventListener("scroll", () => { if (手指) 收(); }, { capture: true, passive: true });
}
