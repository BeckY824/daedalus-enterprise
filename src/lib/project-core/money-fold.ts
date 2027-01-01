/**
 * 项目资料「合同与财务」那组默认收不收（评估 P2-3）：
 * 只折空的非必填项——钱格全空、本节点配的必填里也没有这几项才折；填了任何一格、或本节点要求填，就照常摊开。
 */
const 钱必填名 = ["定金金额", "合同金额", "居间费", "其他费用", "可开票金额"];

export function 折叠合同与财务(o: {
  定金: number | null | undefined;
  合同: number | null | undefined;
  居间费: number | null | undefined;
  其他费用: number | null | undefined;
  可开票手改: number | null | undefined;
  本节点必填: readonly string[];
}): boolean {
  const 空 = (v: number | null | undefined) => v == null;
  if (![o.定金, o.合同, o.居间费, o.其他费用, o.可开票手改].every(空)) return false;
  return !o.本节点必填.some((k) => 钱必填名.includes(k));
}
