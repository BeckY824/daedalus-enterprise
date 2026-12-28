"use client";

import { useSyncExternalStore } from "react";
import { Button, Modal } from "antd";
import { 无效原因话 } from "@/lib/enterprise/not-counted-words";
import { AI复核中话, 订未计入, 看未计入, 知道了, type 未计入条 } from "@/lib/not-counted-dialog";

/** 服务端快照要每次同一个引用：现场写 () => [] 会让 React 每页报「getServerSnapshot should be cached」 */
const 没有条: readonly 未计入条[] = [];
const 服务端条 = () => 没有条;

/**
 * 保存后「已存、但不算有效沟通」的弹窗（T-0460）：标题固定，正文写原因和真实后果（已保存、不重置超时计时），只有一个「知道了」；
 * 点遮罩、按 Esc、右上角叉都不关（不给叉），人必须看见。全站挂一份（根布局），各入口只往 lib/not-counted-dialog.ts 交条目。
 */
export default function NotCountedDialog() {
  const 条们 = useSyncExternalStore(订未计入, 看未计入, 服务端条);
  const 多 = 条们.length > 1;
  const 全AI = 条们.length > 0 && 条们.every((c) => c.AI复核中);
  return (
    <Modal
      open={条们.length > 0}
      title={全AI ? "已保存" : "这不是一次有效的跟进记录"}
      closable={false}
      mask={{ closable: false }}
      keyboard={false}
      centered
      footer={<Button type="primary" data-testid="not-counted-ok" onClick={知道了}>知道了</Button>}
      zIndex={2000}
    >
      <div data-testid="not-counted-dialog">
        {多 ? (
          <>
            <p>下面 {条们.length} 条已经保存{全AI ? "" : `，但不算有效沟通${条们.every((c) => c.不提超时) ? "" : "，也不会重置超时计时"}`}：</p>
            <ul>
              {条们.map((c, i) => <li key={i}>{c.名 ? `${c.名}：` : ""}{c.内容 ? `「${c.内容}」` : ""}{c.AI复核中 ? AI复核中话 : (c.原因话 ?? 无效原因话[c.原因])}</li>)}
            </ul>
          </>
        ) : (
          条们[0]?.AI复核中 ? <p>{条们[0].名 ? `（${条们[0].名}）` : ""}{条们[0].内容 ? `「${条们[0].内容}」` : ""}{AI复核中话}。</p>
          : 条们[0] && <p>{条们[0].原因话 ?? 无效原因话[条们[0].原因]}。{条们[0].名 ? `（${条们[0].名}）` : ""}{条们[0].内容 ? `「${条们[0].内容}」` : ""}这条已经保存，但不算有效沟通{条们[0].不提超时 ? "" : "，也不会重置超时计时"}。</p>
        )}
      </div>
    </Modal>
  );
}
