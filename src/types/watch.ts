// Wire shapes shared by the watch service (backend), its SSE feed and the browser client.
export type WatchFeedEvent = {
  kind: 'log' | 'gap';
  chainId: number;
  address: string;
  blockNumber: string;
  txHash: string | null;
  logIndex: number | null;
  topic0: string | null;
  message: string | null;
  at: string;
};

export type WatchSubscriptionView = {
  chainId: number;
  address: string;
  label: string | null;
  lastProcessedBlock: string | null;
  webhookUrl: string | null;
  webhookStatus: string | null;
  webhookLastAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};
