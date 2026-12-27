"use client";
/**
 * 沟通存上了、截图 / 录音没传上（多半是传到一半断网）：留一条不自己收的提示，文件还在这一页上，点「再传一次」只补传附件（T-1262）。
 * 调用方：这时不要 router.refresh / 跳页——断着网一刷新，浏览器直接换成错误页，手里的文件就没了。传成了由 补上了 去刷新。
 * 项目页「新建沟通」和客户页记沟通（FollowUpForm）共用这一份
 */
import { useState } from "react";
import { App, Button } from "antd";
import { 传沟通附件 } from "@/components/FollowAttachments";

export function useFollowResend() {
  const { notification } = App.useApp();
  /** 没成 = 没传上的那几个文件；错们 = 它们各自的原因；传过别的 = 有几个传上了（关掉提示时补刷一次） */
  return (followUpId: string, 没成: File[], 错们: string[], 补上了: () => void, 传过别的: boolean) => {
    const key = `follow-resend-${followUpId}`;
    let 剩 = 没成, 传过 = 传过别的;
    const 出 = (因: string) => notification.error({
      key, duration: 0, placement: "topRight",
      title: `沟通存上了，${剩.length} ${剩.every((f) => f.type.startsWith("image/")) ? "张截图" : "个附件"}没传上`,
      // data-swap-busy：提示还在时后台换新、静默换版都不刷这一页（swap-guard）
      description: <span data-swap-busy>{因}。文件还留在这一页上，刷新或关掉页面就没了。</span>,
      actions: <Resend钮 做={async () => {
        const 又没成: File[] = [];
        const 错 = await 传沟通附件(followUpId, 剩, null, 又没成);
        传过 ||= 又没成.length < 剩.length;
        剩 = 又没成;
        if (剩.length) return 出(说原因(错));
        传过 = false;
        notification.destroy(key);
        补上了();
      }} />,
      onClose: () => { if (传过 && navigator.onLine) 补上了(); },
    });
    出(说原因(错们));
  };
}

/** fetch 断网时抛的是浏览器的英文原话，换成人话；服务端给的原因照说 */
const 说原因 = (错们: string[]) => (!navigator.onLine || /fetch|network|load failed/i.test(错们[0] ?? "") ? "没连上网，联网后再传" : (错们[0] ?? "").replace(/。$/, ""));

function Resend钮({ 做 }: { 做: () => Promise<void> }) {
  const [忙, set忙] = useState(false);
  return <Button size="small" type="primary" loading={忙} onClick={() => { set忙(true); void 做().finally(() => set忙(false)); }}>再传一次</Button>;
}
