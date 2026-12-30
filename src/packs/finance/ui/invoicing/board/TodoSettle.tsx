"use client";
/** 待办面板里办结算（T-1283）：就是项目页那一块，摆在面板里；底价只在这里和项目页看得到 */
import type { ComponentProps } from "react";
import ProjectSettle from "@/packs/finance/ui/projects/id/ProjectSettle";

export default function TodoSettle(p: Pick<ComponentProps<typeof ProjectSettle>, "projectId" | "结算" | "发票只读" | "办完">) {
  return <div data-testid="ftd-settle"><ProjectSettle {...p} 无跳转 /></div>;
}
