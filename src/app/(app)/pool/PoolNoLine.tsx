"use client";

import { Button, Result } from "antd";
import { useShellNavGo } from "@/lib/nav-pending";
import { 没设线看公海话 } from "@/lib/enterprise/pool-line-text";

/** 没设业务线的人点进公海客户 / 项目详情（搜索、链接）：按无权限处理，不给只读整页（E-494 r2） */
export default function PoolNoLine() {
  const 去页 = useShellNavGo();
  return (
    <Result
      status="info" title={没设线看公海话} subTitle="请先让系统管理员给你设上业务线，设好之后就能看和领本线的公海了。" data-testid="pool-no-line"
      extra={<Button type="primary" onClick={() => 去页.push("/")}>回首页</Button>}
    />
  );
}
