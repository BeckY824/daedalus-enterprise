"use client";

import { Button, Tooltip } from "antd";
import { UploadOutlined } from "@ant-design/icons";
import { WhyOff } from "@/components/SchemeC";
import { 视图外部话 } from "@/lib/enterprise/view-as-words";

/** 客户页头的「导入」：设了「只看某人」的灰着写原因（T-0929）；切换视图在看别人时灰着说视图那句 */
export default function ImportHeadButton({ 挡话, 视图中, 图标收了, 去导入 }: { 挡话?: string; 视图中: boolean; 图标收了: boolean; 去导入: () => void }) {
  if (挡话 && !视图中) return <WhyOff why={挡话}><Button className="cust-head-io" aria-label="导入" icon={<UploadOutlined />} disabled>导入</Button></WhyOff>;
  return (
    <Tooltip title={视图中 ? 视图外部话 : 图标收了 ? "导入" : undefined}>
      <Button className="cust-head-io" aria-label="导入" icon={<UploadOutlined />} disabled={视图中} onClick={去导入}>导入</Button>
    </Tooltip>
  );
}
