/** 合并预览里号码两格的说明（MergeHost.tsx） */
import type { 预览合并 } from "@/actions/merge-actions";

type 预览 = Extract<Awaited<ReturnType<typeof 预览合并>>, { ok: true }>["预览"];

export default function 号两格说明({ 预, 对们 }: { 预: 预览; 对们: readonly { 留: string; 并: string }[] }) {
  /** 另记的号挂在谁名下：这位勾了「是同一个人」就是合成后的那位 */
  const 记 = 预.号两个都留?.[0];
  const 号记到 = 预.联系人们.留下.find((a) => a.id === 对们.find((x) => x.并 === 记?.记到id)?.留)?.name ?? 记?.记到;
  return (
    <>
      {(预.号格留下有值?.length ?? 0) > 0 && <p className="mrg-note" data-testid="merge-keep-keys">{预.号格留下有值.join("、")}两家都填了：留下这家的不动，并进来那家的随它进回收站（撤回时一起回来）。</p>}
      {(预.号两个都留?.length ?? 0) > 0 && <p className="mrg-note" data-testid="merge-both-keys">{预.号两个都留!.map((x) => x.格).join("、")}两家填得不一样：两个都留，并进来那家的记到联系人「{号记到}」名下。</p>}
    </>
  );
}
