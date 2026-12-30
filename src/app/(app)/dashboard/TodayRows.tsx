"use client";
/**
 * 欢迎态抽屉「今天」里的行（T-1690）：每种只一行「种类 · 几件」，不放操作钮、不再挂一份提醒组件（首页摘要条是唯一能办的那份）。
 * 类名单用 home-today-row：抽屉一直挂着，和首页提醒行（home-cth-todo）同名会让按类名找行的地方多数一份。
 * 有页面的去页面；只在摘要条上的关抽屉、摊开、滚到那一行。关抽屉在 TodoChip（认 a[href] 和 data-today-go）。
 */
import Link from "next/link";
import { Button } from "antd";
import { LinkPending } from "@/components/NavProgress";
import { RightOutlined } from "@/components/icons";
import type { 今天项 } from "./home-todo-text";

function 滚到(选择器: string) {
  window.dispatchEvent(new Event("home-remind-open"));
  setTimeout(() => {
    const 行 = document.querySelector<HTMLElement>(选择器);
    if (!行) return;
    // 待办汇总条收着（没有提醒摘要条时）：先点开
    if (!行.getClientRects().length) document.querySelector<HTMLElement>("[data-testid=home-todo-toggle]")?.click();
    requestAnimationFrame(() => 行.scrollIntoView({ block: "center" }));
  });
}

export default function TodayRows({ 项们 }: { 项们: readonly 今天项[] }) {
  return 项们.map((x) => (
    <div className="home-today-row" key={x.key} data-testid={`today-row-${x.key}`}>
      <span className="home-today-row-t">{x.名} · {x.数} 件</span>
      {x.去
        ? <Link className="link-strong home-today-row-a" href={x.去}>去处理 <RightOutlined aria-hidden /><LinkPending /></Link>
        : <Button type="link" size="small" className="home-today-row-a" data-today-go onClick={() => 滚到(x.滚!)}>去处理 <RightOutlined aria-hidden /></Button>}
    </div>
  ));
}
