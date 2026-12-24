"use client";

/**
 * 日期快捷（明天 / 3 天后 / 1 周后，T-1095）：全站分段切换那套外观——灰槽里当前那个浮起白底、深色加粗。
 * 当前值不在这几天里就一个都不亮，所以用按下态按钮组，不用 SegTabs（它总有一个选中）。
 */
export default function QuickDays({ 选中, 点, className }: {
  选中: (天: number) => boolean;
  点: (天: number) => void;
  className?: string;
}) {
  return (
    <span className={`seg-pill quick-days${className ? ` ${className}` : ""}`} role="group" aria-label="快捷时间">
      {([["明天", 1], ["3 天后", 3], ["1 周后", 7]] as const).map(([叫, 天]) => (
        <button key={天} type="button" className="seg-pill-i" aria-pressed={选中(天)} onClick={() => 点(天)}>{叫}</button>
      ))}
    </span>
  );
}
