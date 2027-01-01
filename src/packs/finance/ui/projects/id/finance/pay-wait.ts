/** 到账等确认（T-1482）：只认已下发的回款和凭证数据；能不能确认同回款卡那个钮。「财务办理」的提示行和回款卡的落点共用 */
import { 待财务确认 } from "@/packs/finance/lib/payment-pct";
import { 到账落点, 回款凭证按钮, type 回款凭证数据 } from "@/lib/biz-core/proof-card";

export { 到账落点 };

export const 待我确认的回款 = <T extends { id: string; 财务看过?: boolean }>(回款们?: readonly T[] | null, 凭证?: 回款凭证数据): T[] =>
  凭证 ? (回款们 ?? []).filter((x) => 待财务确认(x) && 回款凭证按钮(凭证.各笔[x.id], 凭证).确认) : [];
