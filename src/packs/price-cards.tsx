"use client";
/** 装配层：因为参考底价被拦时旁边那颗钮（解耦，T-1707）。单独一份：就地改的格子、对话卡都用，别把财务的大卡带进来 */
import type { ComponentProps } from "react";
import { 装着 } from "./installed";
import { 去价卡 as 财务去价卡 } from "@/packs/finance/ui/projects/id/finance/PriceJump";
import { 去价链 as 财务去价链 } from "@/packs/finance/ui/projects/id/finance/PriceLink";

export function 去价卡(p: ComponentProps<typeof 财务去价卡>) {
  return 装着("财务") ? <财务去价卡 {...p} /> : null;
}
export function 去价链(p: ComponentProps<typeof 财务去价链>) {
  return 装着("财务") ? <财务去价链 {...p} /> : null;
}
