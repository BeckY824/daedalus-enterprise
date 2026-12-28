/** T-1334 丁：保存成功后另问一次，不等它。答回来时人已经换了页面 / 客户就不说 */
import { notification } from "antd";
import { 该问AI } from "./refusal-ai";

const 在哪 = () => (typeof window === "undefined" ? "" : window.location.pathname + window.location.search);

export function 请拒绝提示(followUpId: string | null | undefined, 内容: string | null | undefined): void {
  if (!followUpId || !该问AI(内容)) return;
  const 起 = 在哪();
  // fetch 不是 Server Action：后面的待办保存、刷新不用等模型
  void fetch("/api/refusal-hint", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ followUpId }) })
    .then((res) => (res.ok ? (res.json() as Promise<{ 话?: string | null }>) : null))
    .then((r) => { if (r?.话 && 在哪() === 起) notification.info({ key: "refusal-hint", title: r.话, duration: 10 }); })
    .catch(() => {});
}
