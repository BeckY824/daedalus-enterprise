-- 231B / T-0513：飞书入站表按跟进 id 查（撤销、追溯、页上写后重算）加索引，飞书全员开放前补。只加索引、幂等。
CREATE INDEX IF NOT EXISTS "InboundCommunicationIngest_followUpId_idx" ON "InboundCommunicationIngest"("followUpId");
