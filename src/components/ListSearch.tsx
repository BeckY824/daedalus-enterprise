"use client";

import { useEffect, useRef } from "react";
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
  const 计时 = useRef<ReturnType<typeof setTimeout>>(undefined);
  const 最新 = useRef(onSearch);
  useEffect(() => {
    最新.current = onSearch;
  });
  useEffect(() => () => { clearTimeout(计时.current); 筛.current?.销毁(); }, []);

  /* 输入法组字（12-16）：逻辑在 lib/composition-search.ts。value 始终是外面给的，不留内部拷贝，外部改回时不会带进残留拼音 */
  const 筛 = useRef<ReturnType<typeof 造组字筛>>(undefined);
  if (!筛.current) {
    筛.current = 造组字筛((v) => 最新.current(v), 停顿, {
      排: (fn, ms) => { 计时.current = setTimeout(fn, ms); return 计时.current; },
      撤: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    });
  }

  return (
    <Input
      className={className ? `fp-search ${className}` : "fp-search"}
      placeholder={placeholder}
      prefix={<SearchOutlined aria-hidden />}
      value={value}
      allowClear
      onChange={(e) => {
        const v = e.target.value;
        onChange(v);
        筛.current!.变(v, (e.nativeEvent as InputEvent).isComposing);
      }}
      onCompositionStart={() => 筛.current!.开始()}
      onCompositionEnd={(e) => 筛.current!.选好((e.target as HTMLInputElement).value)}
      onPressEnter={(e) => 筛.current!.回车(value, e.nativeEvent.isComposing)}
    />
  );
}
