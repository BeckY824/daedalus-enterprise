"use client";

import OrgSyncCard from "../OrgSyncCard";
import type { OrgCtx } from "./org-shared";

export default function OrgSyncSeg({ ctx }: { ctx: OrgCtx }) {
  const { 能改 } = ctx;

  return (
    <>
      {能改 && <OrgSyncCard />}
    </>
  );
}
