/**
 * 撞上时另记的跟进计划（T-1472）建好以后有没有被人动过。比内容不比 updatedAt：客户合并、撤回合并、项目换客户只挪 customerId，不算动过。
 * 指纹带服务端密钥，和「带出下一步」一样不把原文留在日志里；换过密钥就对不上，按动过算，计划留着。
 */
import { createHmac } from "node:crypto";
import { readSecretStrict } from "@/lib/secret";

/** 人能在计划上改的那几格 */
export const 计划内容列 = { subject: true, plannedAt: true, plannedOn: true, plannedHasTime: true, method: true, done: true, ownerId: true, tagProjectId: true } as const;
type 计划内容 = {
  subject: string; plannedAt: Date; plannedOn: string | null; plannedHasTime: boolean | null; method: string; done: boolean; ownerId: string; tagProjectId: string | null;
};

export const 计划版of = (id: string, x: 计划内容) =>
  createHmac("sha256", readSecretStrict())
    .update(`clash-plan:${JSON.stringify([id, x.subject, x.plannedAt.toISOString(), x.plannedOn, x.plannedHasTime, x.method, x.done, x.ownerId, x.tagProjectId])}`)
    .digest("hex");
