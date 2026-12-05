"use client";

import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { 画像入口名, 看板入口名, 异议页名, 异议页地址 } from "@/lib/project/profile-undo-hint";

/** 项目画像卡的地址：有客户就走 /customers/<客户>?project=<项目>（现有写法），没有就 /projects/<项目>（会跳过去） */
export const 画像去处 = (projectId: string, 客户?: string): string => (客户 ? `/customers/${客户}?project=${projectId}` : `/projects/${projectId}`);

/**
 * 补画像撤不掉时的「下一步」灰字（回执、项目画像卡、操作日志展开共用，句子在 lib/project/profile-undo-hint.ts）：
 * 句子里第一个「项目画像」、第一个「项目看板」做成链接，其余原样；折行、不省略。
 * 不链画像 = 看的人打不开这个项目（没权限 / 放回公海后原负责人看不到）：「项目画像」留纯文字
 */
export default function ProfileUndoHint({ 话, projectId, 客户, testid, 行内, 不链画像, 异议id, 待裁定 }: { 话: string; 异议id?: string; 待裁定?: boolean; projectId: string; 客户?: string; testid?: string; 行内?: boolean; 不链画像?: boolean }) {
  const 见过 = new Set<string>();
  const 段 = 话.split(new RegExp(`(${画像入口名}|${看板入口名}|${异议页名})`));
  const 异议去 = 异议页地址({ 异议id, 待裁定 });
  return (
    <span className={行内 ? "prop-done-item-hi" : "prop-done-item-h"} data-testid={testid ?? "prof-undo-hint"}>
      {段.map((x, i) => {
        const 链 = (x === 画像入口名 && !不链画像) || x === 看板入口名 || (x === 异议页名 && !!异议去);
        if (!链 || 见过.has(x)) return x;
        见过.add(x);
        if (x === 异议页名) return <Link key={i} href={异议去!} className="cli-link" prefetch={false} data-testid="prof-undo-objection-link">{x}<LinkPending /></Link>;
        return <Link key={i} href={x === 画像入口名 ? 画像去处(projectId, 客户) : "/projects"} className="cli-link" prefetch={false}>{x}<LinkPending /></Link>;
      })}
    </span>
  );
}
