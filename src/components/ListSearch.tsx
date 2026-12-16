"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { 造组字筛 } from "@/lib/composition-search";

/** 打字停多久就筛。短了每个字都跑一趟服务端，长了人会以为没反应 */
const 停顿 = 300;

/**
 * 列表页的搜索框：打字停一下就筛，回车立刻筛，点小叉立刻回到全部。
 *
 * 原来五张列表页各抄一份（图标、清空、回车），而且都得按回车才筛。2026-09-28 拿教程录制脚本重跑时发现：
 * 配音说「输入公司名，马上就筛出来」，录出来的画面却一直是全量——录的人和看的人都以为输进去就会筛。
 * 外观走 globals.css .fp-search（ui-1207 胶囊，宽度由样式管，不再按页传宽）。
 * 渠道页是一次拿全、在本地筛的，本来就即时，不用它。
 *
 * onSearch 拿的是最新那一版（放在 ref 里）：页面的筛选条件是它闭包里的 state，
 * 停顿期间人改了别的下拉，用旧闭包会把那一下改动冲掉。
 */
export default function ListSearch({
  value,
  onChange,
  onSearch,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onSearch: (v: string) => void;
  placeholder: string;
  /** 页面级加宽 / 微调用（如开票页 inv-search），样式写在页面自己的 css 里 */
  className?: string;
}) {
  const 最新改 = useRef(onChange);

  /* 输入法组字（12-16）：逻辑在 lib/composition-search.ts。
   * 框里有人正在输入（组字中、停顿计时没到、或刚发出还没等到回包）时留本地草稿，不吃外部值：
   * 否则上一个词的回包会把已经打了一半的第二个词冲掉（setF(初始)）。
   * 外部主动改值（清筛选 / 重置 / 去掉其他筛选）不在「已发出」的词里，照样生效。 */
  const [筛] = useState(() => 造组字筛(onSearch, 停顿));
  useEffect(() => 筛.销毁, [筛]);
  useEffect(() => {
    筛.换去处(onSearch);
    最新改.current = onChange;
  });
  const [草稿, set草稿] = useState<string | null>(null);
  useEffect(() => {
    const g = 筛;
    if (草稿 === null) { if (!g.忙()) g.外部改(value); return; }
    if (value === 草稿) return;
    if (g.发过吗(value) || g.忙()) {
      // 上一个词的回包：框里的字不动，父页的值拉回草稿
      最新改.current(草稿);
    } else {
      // 外部主动改了值（清筛选 / 重置 / 去掉其他筛选 / 前进后退）：照它来
      g.外部改(value);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 外部值不是回声时放掉本地草稿，必须等事件之后才知道
      set草稿(null);
    }
  }, [value, 草稿, 筛]);
  const 显示 = 草稿 ?? value;

  return (
    <Input
      className={className ? `fp-search ${className}` : "fp-search"}
      placeholder={placeholder}
      prefix={<SearchOutlined aria-hidden />}
      value={显示}
      allowClear
      onChange={(e) => {
        const v = e.target.value;
        set草稿(v);
        onChange(v);
        筛.变(v, (e.nativeEvent as InputEvent).isComposing);
      }}
      onBlur={() => { 筛.失焦(); set草稿(null); }}
      onCompositionStart={() => 筛.开始()}
      onCompositionEnd={(e) => 筛.选好((e.target as HTMLInputElement).value)}
      onPressEnter={(e) => 筛.回车(显示, e.nativeEvent.isComposing, e.nativeEvent.keyCode)}
    />
  );
}
