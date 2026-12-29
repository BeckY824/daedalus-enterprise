import type { 付足 } from "@/lib/project/finance-board/contract-paid";
import { 金额 } from "@/lib/currency";

export const 付足话 = (x: 付足, 币种: string) => `${x.还多 ? `其中 ${金额(x.额, 币种)} 是` : ""}合同已付足，不是客户多付`;
