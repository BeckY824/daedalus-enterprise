"use client";

import { useEffect, useRef, useState } from "react";
import { 去补手机号 } from "@/app/(app)/follow-method-actions";
import { 公海里的, 公海补号话, 缺手机号话, 是缺手机号 } from "@/lib/enterprise/wa-need-phone-text";

export type 缺号给的 = { 话: string | null | undefined; customerId?: string | null; projectId?: string | null; /** 不用问去处、直接写这句（建档：号就在同一张表里填；领公海客户：领到才能补） */ 补法?: string };

/** 「沟通方式」那格下的一句：外贸 WhatsApp 缺手机号。别的原因不出。能改联系人的给「去补手机号」（新标签页，这张表不动，补完回来接着存） */
export default function NeedPhoneHint(p: 缺号给的) {
  return 是缺手机号(p.话) ? <HintLine {...p} /> : null;
}

function HintLine({ customerId, projectId, 补法 }: 缺号给的) {
  const [去, set去] = useState<string | null | undefined>(undefined);
  const 条 = useRef<HTMLDivElement>(null);
  useEffect(() => { 条.current?.scrollIntoView?.({ block: "nearest" }); }, []);
  useEffect(() => {
    if (补法) return;
    let 作废 = false;
    去补手机号({ customerId, projectId }).then((r) => { if (!作废) set去(r); }, () => { if (!作废) set去(null); });
    return () => { 作废 = true; };
  }, [customerId, projectId, 补法]);
  return (
    <div ref={条} role="alert" className="fm-err" data-testid="need-phone" style={{ overflowWrap: "anywhere" }}>
      {缺手机号话}
      {补法 ? `（${补法}）` : 去 === 公海里的 ? `（${公海补号话}）` : 去 ? <>{" "}<a href={去} target="_blank" rel="noreferrer">去补手机号</a></> : 去 === null ? "（请负责人补）" : null}
    </div>
  );
}
