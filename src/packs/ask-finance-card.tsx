"use client";
/** 装配层：「请财务填」那颗钮（解耦，T-1707）。它带着服务端动作，单独一份 */
import type { ComponentProps } from "react";
import { 装着 } from "./installed";
import 财务AskFinance from "@/packs/finance/ui/projects/id/finance/AskFinance";

export default function AskFinance(p: ComponentProps<typeof 财务AskFinance>) {
  return 装着("财务") ? <财务AskFinance {...p} /> : null;
}
