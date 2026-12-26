"use client";
/** 手机筛选底部面板（UI-1226 丑四）：一颗「筛选（N）」钮，点开从底下升起。列表页的筛选项经 useCustomFilters 的 手机钮 进这里，别处不另写 */
import { useState, type ReactNode } from "react";
import { Button, Drawer } from "antd";
import { FilterOutlined } from "@/components/icons";

/** 抽屉里最后一个能聚焦的控件（两头的收尾元素不算） */
const 末个 = (从: Element) => [...(从.closest(".filter-sheet")?.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]") ?? [])]
  .filter((x) => x.tabIndex >= 0 && !x.matches(":disabled, [data-edge]")).at(-1);

export default function FilterSheet({ 个数, children }: { 个数: number; children: ReactNode }) {
  const [开着, 设开着] = useState(false);
  return (
    <>
      <Button className="filter-sheet-btn" icon={<FilterOutlined />} autoInsertSpace={false} aria-label={个数 ? `筛选，已选 ${个数} 项` : "筛选"} aria-haspopup="dialog" onClick={() => 设开着(true)}>
        {个数 ? `筛选（${个数}）` : "筛选"}
      </Button>
      {/* 不锁焦点：下拉的搜索框弹在抽屉外面，抽屉锁焦点会把它抢回来、下拉一闪就关 */}
      <Drawer title="筛选" placement="bottom" open={开着} onClose={() => 设开着(false)} rootClassName="filter-sheet" size="auto" focusable={{ trap: false }}
        // 开头同样放一个：从关闭钮往回走（Shift+Tab）也会走到抽屉背后，送到最后一个能聚焦的控件
        drawerRender={(面) => <><span className="sr-only" data-edge tabIndex={0} onFocus={(e) => 末个(e.currentTarget)?.focus()} />{面}</>}>
        <div className="filter-sheet-body">{children}</div>
        {/* 不锁焦点的代价：Tab 走到末尾会跑到抽屉背后。走到这里就送回开头（关闭钮） */}
        <span className="sr-only" data-edge tabIndex={0} onFocus={(e) => e.currentTarget.closest(".filter-sheet")?.querySelector<HTMLElement>("button")?.focus()} />
      </Drawer>
    </>
  );
}
