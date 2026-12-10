/**
 * E-1016（Even 12-08 选 A）：客户负责人本人在客户页项目区、「历史变更」弹窗里看到的同事项目一行行。
 * 单独一个小文件：弹窗（HistoryChanges）也用，不把整个项目区拖进去。纯文字，不画链接、金额、联系人
 */
/** 客户负责人看的同事项目一行（E-1016）：只看，没有链接、金额、联系人；时间已按「MM-DD」写好 */
export type 同事项目行 = { 名: string; 节点: string; 负责人: string; 时间: string; 在推: boolean };

/** E-1016：同事项目一行行（项目名、到哪一步、负责人、最近推进、在推 / 已结束），纯文字不带链接，每格一行省略号 */
export function 同事项目区({ 们, 共 }: { 们?: 同事项目行[]; 共?: number }) {
  if (!们?.length) return null;
  return (
    <div className="cd-cpj" data-testid="project-zone-colleague-list" role="list" aria-label="同事的项目，只看">
      <div className="cd-cpj-h">同事的项目 · 只看</div>
      {们.map((p, i) => (
        <div key={i} role="listitem" className="cd-cpj-r" data-testid="project-zone-colleague-row">
          <span className="cd-cpj-n">{p.名}</span>
          <span className="cd-cpj-s" data-tip={p.节点 ? `到哪一步 ${p.节点}` : undefined}>{p.节点 ? <><span className="sr-only">到哪一步 </span>{p.节点}</> : "—"}</span>
          <span className="cd-cpj-o" data-tip={`负责人 ${p.负责人}`}><span className="sr-only">负责人 </span>{p.负责人}</span>
          <span className="cd-cpj-t" data-tip={`最近推进 ${p.时间}`}><span className="sr-only">最近推进 </span>{p.时间}</span>
          <span className="cd-cpj-st" data-on={p.在推 ? "" : undefined}>{p.在推 ? "在推" : "已结束"}</span>
        </div>
      ))}
      {共 != null && 共 > 们.length && <div className="cd-cpj-more">等共 {共} 个</div>}
    </div>
  );
}

