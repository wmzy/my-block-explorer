export type CachedContractSummary = {
  chainId: number;
  address: string;
  name: string | null;
  isVerified: boolean;
  verificationSource: string | null;
  updatedAt: string | null;
};

export type LocalContractHit = {
  chainId: number;
  address: string;
  name: string | null;
  isVerified: boolean;
};
