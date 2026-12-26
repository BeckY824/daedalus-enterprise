"use client";

import { Popover } from "antd";
import { PaperClipOutlined } from "@/components/icons";

export type 凭证项 = { attachmentId: string; name: string };

/**
 * 无效记录上的「凭证 N 份」（E-637 阶段 2）：客户详情的无效标旁、项目详情线索验证的无效原因旁。
 * 点开列出文件名，点文件名走 /api/attachments/{attachmentId}（服务端 认凭证附件 认读权限）；没有凭证不显示
 */
export default function InvalidProofList({ 凭证们 }: { 凭证们: 凭证项[] }) {
  if (!凭证们.length) return null;
  return (
    <Popover
      trigger="click"
      placement="bottomLeft"
      content={
        <ul className="inv-proof-list" data-testid="invalid-proof-list">
          {凭证们.map((c) => (
            <li key={c.attachmentId}>
              <a href={`/api/attachments/${c.attachmentId}`} target="_blank" rel="noreferrer" title={c.name}>{c.name}</a>
            </li>
          ))}
        </ul>
      }
    >
      <button type="button" className="inv-proof-btn" data-testid="invalid-proof-btn" aria-label={`客户终止凭证 ${凭证们.length} 份`}>
        <PaperClipOutlined /> 凭证 {凭证们.length} 份
      </button>
    </Popover>
  );
}
