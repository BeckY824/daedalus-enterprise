"use client";
/** 记沟通的框里粘进一段聊天后的那一行（T-1643）：只问不跑，点了才整理 */
import { Button } from "antd";
import AiCost from "./AiCost";

export default function PastedChatAsk({ 整理中, 出错, on整理, on不用 }: { 整理中?: boolean; 出错?: string; on整理: () => void; on不用: () => void }) {
  return (
    <div role={出错 ? "alert" : "status"} data-testid="pasted-chat-ask" className="pasted-chat-ask">
      <span className="pasted-chat-ask-t">{整理中 ? "正在整理…" : 出错 ? `没整理出来：${出错}` : "按聊天整理成一条沟通？"}</span>
      <Button size="small" type="primary" ghost loading={整理中} onClick={on整理}>整理<AiCost /></Button>
      {!整理中 && <Button size="small" type="text" onClick={on不用}>不用</Button>}
    </div>
  );
}
