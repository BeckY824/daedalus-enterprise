"use client";

import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { 画像入口名 } from "@/lib/project/profile-undo-hint";

/** 项目画像卡的地址：有客户就走 /customers/<客户>?project=<项目>（现有写法），没有就 /projects/<项目>（会跳过去） */
export const 画像去处 = (projectId: string, 客户?: string): string => (客户 ? `/customers/${客户}?project=${projectId}` : `/projects/${projectId}`);

/**
 * 补画像撤不掉时的「下一步」灰字（回执、项目画像卡、操作日志展开共用，句子在 lib/project/profile-undo-hint.ts）：
 * 句子里第一个「项目画像」做成链接，其余原样；折行、不省略
 */
export default function ProfileUndoHint({ 话, projectId, 客户, testid, 行内 }: { 话: string; projectId: string; 客户?: string; testid?: string; 行内?: boolean }) {
  const i = 话.indexOf(画像入口名);
  return (
    <span className={行内 ? undefined : "prop-done-item-h"} data-testid={testid ?? "prof-undo-hint"}>
      {i < 0 ? 话 : (
        <>
          {话.slice(0, i)}
          <Link href={画像去处(projectId, 客户)} className="cli-link" prefetch={false}>{画像入口名}<LinkPending /></Link>
          {话.slice(i + 画像入口名.length)}
        </>
      )}
    </span>
  );
}
