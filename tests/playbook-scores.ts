/** 用例里要一版直接能审过的打法时用：给当前这次送审补两边各一行高分（时刻取送审时刻） */
import { defaultClient as raw } from "@/lib/prisma";

export async function 补两边分(versionId: string, 分 = 95) {
  const 版 = await raw.entPlaybookVersion.findUnique({ where: { id: versionId } });
  if (!版?.submittedAt) return;
  for (const side of ["把关人", "Claude"]) {
    await raw.entPlaybookScore.create({ data: { versionId, side, score: 分, note: "", byUserId: "造数", at: 版.submittedAt } });
  }
}
