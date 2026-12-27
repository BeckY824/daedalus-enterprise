import { CheckOutlined } from "@/components/icons";
import { Tag, Tooltip } from "antd";

/** 分配结果写在行末那一格：分成了「已分给 X ✓」（悬停看为什么分给他），没分写原因（一行放不下省略、悬停看全） */
export function 分配果标({ 果 }: { 果: { ok: true; 接手人: string; 为什么?: string } | { ok: false; error: string } }) {
  return 果.ok
    ? <Tooltip title={果.为什么}><Tag color="success" className="assign-done">已分给 {果.接手人} <CheckOutlined aria-hidden /></Tag></Tooltip>
    : <Tooltip title={果.error}><span className="assign-fail">没分：{果.error}</span></Tooltip>;
}
