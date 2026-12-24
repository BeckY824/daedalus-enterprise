"use client";

import { useContext, useState } from "react";
import { 抽屉里 } from "@/lib/drawer-return";
import { Button, Tag, Tooltip } from "antd";
import { ProjectOutlined } from "@ant-design/icons";
import { RowLink, UserCell } from "@/components/ui";
import { fmtDateTime } from "@/lib/utils";
import { 截止说法 } from "@/lib/deadline";
import { 下一步时刻, type 存下一步时间 } from "@/components/NextStepTimeButton";
import type { 项目下一步 } from "./PlansView";

const 标签样式 = { margin: 0 } as const;
const 图标样式 = { width: 24, display: "inline-flex", justifyContent: "center", color: "var(--text-muted)" } as const;
const 客户名样式 = { minWidth: 0, overflowWrap: "anywhere" } as const;

/** T-0615：一组「项目下一步」可到上千行：先摆前 100 行，点「再看」加一批。计数各组自己的；父级用 key 绑范围（scope），切「我的 / 全部成员」重挂复位 */
export default function PlansProjectGroup({ 名 = "", 项目, 看全部, 只有我, 存下一步 }: { 名?: string; 项目: 项目下一步[]; 看全部: boolean; 只有我: boolean; 存下一步?: 存下一步时间 }) {
  const 记 = useContext(抽屉里);
  const [显示, set显示] = useState(() => 记?.[名] ?? 100);
  const 再看 = () => set显示((n) => { if (记) 记[名] = n + 100; return n + 100; });
  return (
    <>
      {项目.slice(0, 显示).map((x) => (
        <div key={x.key} className="plan-row">
          <ProjectOutlined aria-hidden style={图标样式} />
          <span className="plan-row-m">
            <span className="plan-row-t">{x.下一步 || "下一步"}</span>
            <span className="plan-row-s">
              {x.进不了 ? <span style={客户名样式}>{x.项目名}</span> : <RowLink href={x.地址 ?? `/projects/${x.id}`} style={客户名样式}>{x.项目名}</RowLink>}
              <Tag style={标签样式}>来自项目</Tag>
            </span>
          </span>
          {!只有我 && 看全部 && <UserCell name={x.ownerName} size={22} />}
          {x.能改下一步 && 存下一步
            ? <下一步时刻 projectId={x.id} 墙钟={x.墙钟 ?? null} 能改 存={存下一步} className="plan-row-d" />
            : <Tooltip title={x.有效时刻 ? fmtDateTime(x.有效时刻) : undefined}><span className="plan-row-d">{截止说法(x.有效时刻 ?? x.时间)}</span></Tooltip>}
        </div>
      ))}
      {项目.length > 显示 && <Button block type="text" size="small" className="pipe-more" onClick={再看}>再看 {Math.min(100, 项目.length - 显示)} 个项目下一步<span className="pipe-n">还有 {项目.length - 显示}</span></Button>}
    </>
  );
}
