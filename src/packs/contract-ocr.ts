"use client";
/** 装配层：录合同时传 PDF 认字（解耦，T-1707）。钩子照常调用；没装财务 = 没给识别，入口不出 */
import { 装着 } from "./installed";
import { useContractOcr as use财务识别 } from "@/packs/finance/ui/projects/id/finance/ContractOcr";

type 参<T extends Parameters<typeof use财务识别>[0]["新"] & object> = Parameters<typeof use财务识别<T>>[0];
export const useContractOcr = <T extends Parameters<typeof use财务识别>[0]["新"] & object>(x: 参<T>) => use财务识别<T>({ ...x, 识别: 装着("财务") ? x.识别 : undefined });
