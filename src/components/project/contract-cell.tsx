"use client";
import type { ReactNode } from "react";
import { Button } from "antd";
import { 定位到模块 } from "@/components/project/locate-block";

export const 合同卡落点 = "project-contracts-fold";

/** 项目上的「合同金额」那一格在有合同行时的样子：只读，金额是合计；点一下跳到合同卡（不许两处各改各的） */
export function 合同格(金额字: ReactNode, 份数: number) {
  return (
    <span className="pc-cell">
      <span className="num pc-amt">{金额字}</span>
      <Button type="link" size="small" className="pc-jump" data-testid="contract-cell-jump" aria-label={份数 ? `合同金额取自 ${份数} 份合同，去合同卡` : "这个项目的合同都作废了，去合同卡"} onClick={() => 定位到模块(合同卡落点)}>{份数 ? `${份数} 份合同` : "这个项目的合同都作废了"}</Button>
    </span>
  );
}
