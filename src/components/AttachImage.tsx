"use client";

import { useState } from "react";
import { Image } from "antd";
import { FileImageOutlined } from "@/components/icons";

/** 沟通和附件里的缩略图（T-1107）：图取不到时换成灰底文件占位，不露破图图标。带名 = 占位下面自己摆一行文件名（外面已经有名字的别带） */
export default function AttachImage({ id, 名, 边, 带名 = false }: { id: string; 名: string; 边: number; 带名?: boolean }) {
  const [坏, set坏] = useState(false);
  if (!坏) return <Image src={`/api/attachments/${id}`} alt={名} width={边} height={边} onError={() => set坏(true)} />;
  return (
    <div className="att-broken" role="img" aria-label={`${名}（取不到）`} data-testid="attachment-broken">
      <span className="att-broken-box"><FileImageOutlined aria-hidden /></span>
      {带名 && <span className="att-broken-name">{名}</span>}
    </div>
  );
}
