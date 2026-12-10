"use client";

import type { CSSProperties } from "react";
import BusinessDatePicker from "@/components/BusinessDatePicker";
import { dayjs } from "@/lib/utils";
import { 是日期 } from "@/lib/custom-date-range";

/**
 * 公海「最后跟进」自定义起止日（E-679 阶段 3）：同 CreatedRangeFilter，只是地址栏写 followFrom / followTo；
 * 回出去的是 YYYY-MM-DD 两个北京日，服务端按 lib/enterprise/pool-follow-filter.ts 换成当天 00:00 到 23:59:59.999
 */
export default function FollowRangeFilter({ from, to, 改, style, className }: {
  from: string;
  to: string;
  改: (段: { followFrom: string; followTo: string; follow: string }) => void;
  style?: CSSProperties;
  className?: string;
}) {
  return (
    <BusinessDatePicker.RangePicker
      style={style}
      className={className}
      aria-label="最后跟进日期"
      placeholder={["跟进起", "跟进止"]}
      format="YYYY-MM-DD"
      allowEmpty={[true, true]}
      value={[是日期(from) ? dayjs(from) : null, 是日期(to) ? dayjs(to) : null]}
      disabledDate={(d) => !是日期(d.format("YYYY-MM-DD"))}
      onChange={(v) => {
        const [a, b] = v ?? [];
        // 选了日期就不再按快选档（两种写法不叠加）
        改({ followFrom: a ? a.format("YYYY-MM-DD") : "", followTo: b ? b.format("YYYY-MM-DD") : "", follow: "" });
      }}
    />
  );
}
