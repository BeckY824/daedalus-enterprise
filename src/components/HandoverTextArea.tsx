"use client";

import { useImperativeHandle, useLayoutEffect, useRef, type ComponentProps, type RefObject } from "react";
import { Input, type GetRef } from "antd";

export type 光标 = { 起: number; 止: number } | null;

/**
 * 表单换样子时同一格会在另一处重新装上（跟进框：选了关联项目，等项目回话后换成项目那一套）。
 * 字在表单里不丢，光标会丢，人正打着的后半句就没进去（T-1660）。
 * 两处共用一个 caretRef：旧格拆掉那一刻，光标还在里面，新格装上就接着放回原处；只在同一次换样子里接，关了框再开不抢光标。
 */
export default function HandoverTextArea({ caretRef, ref, ...其余 }: ComponentProps<typeof Input.TextArea> & { caretRef: RefObject<光标> }) {
  const 框 = useRef<GetRef<typeof Input.TextArea>>(null);
  // 表单要靠这个引用认出这一格（把拒绝原因摆到格子下面、跳过去），不能被自己用的顶掉
  useImperativeHandle(ref, () => 框.current!, []);
  useLayoutEffect(() => {
    const 格 = 框.current?.resizableTextArea?.textArea;
    if (!格) return;
    if (caretRef.current) {
      格.focus({ preventScroll: true });
      格.setSelectionRange(caretRef.current.起, caretRef.current.止);
      caretRef.current = null;
    }
    return () => {
      if (document.activeElement !== 格) return;
      caretRef.current = { 起: 格.selectionStart, 止: 格.selectionEnd };
      queueMicrotask(() => { caretRef.current = null; });
    };
  }, [caretRef]);
  return <Input.TextArea {...其余} ref={框} />;
}
