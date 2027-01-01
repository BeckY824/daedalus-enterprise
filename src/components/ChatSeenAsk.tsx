"use client";

/** 这段聊天记过了（T-1674 甲）：服务端没写，给两个选择。两种记沟通卡和卡上「记成进程」共用 */
import { Button, Space } from "antd";

export default function ChatSeenAsk({ 话, disabled, 不用, 再记 }: { 话: string; disabled?: boolean; 不用: () => void; 再记: () => void }) {
  return (
    <div role="alert" data-testid="chat-seen-ask" className="fca">
      <div className="prop-why">{话}</div>
      <Space wrap size={6}>
        <Button size="small" disabled={disabled} onClick={不用}>不用再记</Button>
        <Button size="small" disabled={disabled} onClick={再记}>还是再记一条</Button>
      </Space>
    </div>
  );
}
