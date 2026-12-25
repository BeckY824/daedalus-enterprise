import type { ReactNode } from "react";
import { Tag, Tooltip } from "antd";

/** 客户列表名字格（T-1087）：有在途删除申请时名字后面带「已申请删除」，没有原样。服务端只给本人和能处理的人打标（delete-requests/setting.ts 带删除标） */
export default function DeletePendingName({ 待, children }: { 待?: boolean; children: ReactNode }) {
  if (!待) return children;
  return (
    <span className="cust-delreq">
      {children}
      <Tooltip title="已申请删除，等系统管理员处理">
        <Tag>已申请删除</Tag>
      </Tooltip>
    </span>
  );
}
