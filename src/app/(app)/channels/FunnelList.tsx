"use client";

/** 漏斗「商机」「订单」数字点开的名单（T-1096）：一行一个项目，行数 = 漏斗上那个数；取数和可见范围都在服务端（channel-funnel-list.ts） */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Modal } from "antd";
import { LinkPending } from "@/components/NavProgress";
import Skeleton from "@/components/Skeleton";
import { smartTime } from "@/lib/utils";
import type { 漏斗名单参数, 漏斗名单行 } from "@/lib/enterprise/channel-funnel-list";

export type 取漏斗名单 = (参: 漏斗名单参数) => Promise<漏斗名单行[]>;

export default function FunnelList({ 参, 取, 关 }: { 参: 漏斗名单参数 | null; 取?: 取漏斗名单; 关: () => void }) {
  // 带着是哪一次点的：换了一层再开，上一层的行不闪出来
  const [结, set结] = useState<{ 参: 漏斗名单参数; 行: 漏斗名单行[] | null } | null>(null);
  useEffect(() => {
    if (!参 || !取) return;
    let 在 = true;
    取(参).then(
      (行) => { if (在) set结({ 参, 行 }); },
      () => { if (在) set结({ 参, 行: null }); },
    );
    return () => { 在 = false; };
  }, [参, 取]);
  const 到 = 参 && 结?.参 === 参 ? 结 : null;
  return (
    <Modal open={!!参} onCancel={关} footer={null} width={520} destroyOnHidden title={`${参?.层 ?? ""}名单${到?.行 ? `（${到.行.length}）` : ""}`}>
      {!到 ? (
        <Skeleton 行={4} 高={20} 说法="正在取名单" />
      ) : !到.行 ? (
        <p className="chan-dash-none" role="alert">名单没取到，关掉再点一次</p>
      ) : 到.行.length === 0 ? (
        <p className="chan-dash-none">没有可看的项目</p>
      ) : (
        <ul className="chan-fun-list" data-testid="chan-fun-list">
          {到.行.map((r) => (
            <li key={r.id}>
              <Link href={`/projects/${r.id}`} className="link-strong chan-dash-ell" title={r.项目名}>{r.项目名}<LinkPending /></Link>
              <span className="chan-fun-list-time">{smartTime(r.到达)}</span>
              <span className="chan-dash-ell chan-fun-list-sub">{r.客户名 ?? "—"} · {r.阶段}{r.公海 ? " · 公海" : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
