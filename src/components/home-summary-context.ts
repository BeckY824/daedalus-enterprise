"use client";

import { createContext } from "react";

/** 首页「今日一句」里摆着（true = 平铺，不再各自收起）；首页和项目页的「待验证」都读它（T-1798 从 dashboard/HomeSummary 搬来） */
export const 摘要中 = createContext(false);
