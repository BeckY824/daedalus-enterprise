"use client";

/**
 * 「上传附件」里选了「发票」的文件，带去发票卡的「新增发票」录入（T-0498）：发票卡空着时一张一张取，
 * 取到就打开新增表单、走现有的上传识别（InvoiceOcr）；不另造存法。按项目分队，同页只有一个项目详情时也不串。
 */
import { useSyncExternalStore } from "react";

const 队: Record<string, File[]> = {};
const 听 = new Set<() => void>();
const 快照: Record<string, number> = {};
const 通知 = (projectId: string) => { 快照[projectId] = 队[projectId]?.length ?? 0; 听.forEach((f) => f()); };

export function 排进发票录入(projectId: string, 文件们: File[]) {
  队[projectId] = [...(队[projectId] ?? []), ...文件们];
  通知(projectId);
}
export function 取下一张发票(projectId: string): File | null {
  const f = 队[projectId]?.shift() ?? null;
  if (f) 通知(projectId);
  return f;
}
export function 清发票队(projectId: string) { 队[projectId] = []; 通知(projectId); }
/** 还在排队的张数（随队变，发票卡用它在空着时取下一张） */
export function useInvoiceQueue(projectId: string): number {
  return useSyncExternalStore((cb) => { 听.add(cb); return () => { 听.delete(cb); }; }, () => 队[projectId]?.length ?? 0, () => 0);
}
