"use client";

/** 这段聊天记过了（T-1674 甲）：服务端没写，给两个选择。两种记沟通卡和卡上「记成进程」共用 */
import { useRef, useState } from "react";
import { Button, Space } from "antd";

/** 服务端说这段记过、没写：留着这次的参数，点「还是再记一条」原样再交 */
export function useChatSeen() {
  const [记过问, set记过问] = useState<{ 话: string; 记到客户?: string; 首联?: { 联系人Id?: string; 记进程?: boolean } } | null>(null);
  const 再记Ref = useRef(false);
  return { 记过问, set记过问, 要再记: () => 再记Ref.current, 定再记: () => { 再记Ref.current = true; } };
}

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
