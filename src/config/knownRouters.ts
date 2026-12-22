type KnownRouter = {
  address: `0x${string}`;
  protocol: string;
  label: string;
};

const V2_LABEL = 'Uniswap V2';
const V3_LABEL = 'Uniswap V3';
const UR_LABEL = 'Uniswap';

const MAINNET: readonly KnownRouter[] = [
  { address: '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D', protocol: 'uniswap', label: V2_LABEL },
  { address: '0xE592427A0AEce92De3Edee1F18E0157C05861564', protocol: 'uniswap', label: V3_LABEL },
  { address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', protocol: 'uniswap', label: V3_LABEL },
  { address: '0xEf1c6E67703c7BD7107eed8303Fbe6EC2554BF6B', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x4C82D1fBFe28C977cBB58D8C7FF8FCF9F70a2cCA', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85', protocol: 'uniswap', label: UR_LABEL },
];

const POLYGON: readonly KnownRouter[] = [
  { address: '0xedf6066a2b290C185783862C7F4776A2C8077AD1', protocol: 'uniswap', label: V2_LABEL },
  { address: '0xE592427A0AEce92De3Edee1F18E0157C05861564', protocol: 'uniswap', label: V3_LABEL },
  { address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', protocol: 'uniswap', label: V3_LABEL },
  { address: '0x4C60051384bd2d3C01bfc845Cf5F4b44bcbE9de5', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x643770E279d5D0733F21d6DC03A8efbABf3255B4', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xec7BE89e9d109e7e3Fec59c222CF297125FEFda2', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x1095692A6237d83C6a72F3F5eFEdb9A670C49223', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xDc264714F68d84CF29BC605589405E78bDBE7C9f', protocol: 'uniswap', label: UR_LABEL },
];

const BSC: readonly KnownRouter[] = [
  { address: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24', protocol: 'uniswap', label: V2_LABEL },
  { address: '0xB971eF87ede563556b2ED4b1C0b0019111Dd85d2', protocol: 'uniswap', label: V3_LABEL },
  { address: '0x5Dc88340E1c5c6366864Ee415d6034cadd1A9897', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xeC8B0F7Ffe3ae75d7FfAb09429e3675bb63503e4', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x4Dae2f939ACf50408e13d58534Ff8c2776d45265', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x1906c1d672b88cD1B9aC7593301cA990F94Eae07', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xDc264714F68d84CF29BC605589405E78bDBE7C9f', protocol: 'uniswap', label: UR_LABEL },
];

const ARBITRUM: readonly KnownRouter[] = [
  { address: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24', protocol: 'uniswap', label: V2_LABEL },
  { address: '0xE592427A0AEce92De3Edee1F18E0157C05861564', protocol: 'uniswap', label: V3_LABEL },
  { address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', protocol: 'uniswap', label: V3_LABEL },
  { address: '0x4C60051384bd2d3C01bfc845Cf5F4b44bcbE9de5', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xeC8B0F7Ffe3ae75d7FfAb09429e3675bb63503e4', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x5E325eDA8064b456f4781070C0738d849c824258', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xA51afAFe0263b40EdaEf0Df8781eA9aa03E381a3', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x2d01411773c8C24805306E89A41F7855C3c4Fe65', protocol: 'uniswap', label: UR_LABEL },
];

const BASE: readonly KnownRouter[] = [
  { address: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24', protocol: 'uniswap', label: V2_LABEL },
  { address: '0x2626664c2603336E57B271c5C0b26F421741e481', protocol: 'uniswap', label: V3_LABEL },
  { address: '0xeC8B0F7Ffe3ae75d7FfAb09429e3675bb63503e4', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x6fF5693b99212Da76ad316178A184AB56D299b43', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xFdf682F51FE81Aa4898F0AE2163d8A55c127fbC7', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xd6145b2D3F379919E8CdEda7B97e37c4b2Ca9c40', protocol: 'uniswap', label: UR_LABEL },
];

const OPTIMISM: readonly KnownRouter[] = [
  { address: '0x4A7b5Da61326A6379179b40d00F57E5bbDC962c2', protocol: 'uniswap', label: V2_LABEL },
  { address: '0xE592427A0AEce92De3Edee1F18E0157C05861564', protocol: 'uniswap', label: V3_LABEL },
  { address: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', protocol: 'uniswap', label: V3_LABEL },
  { address: '0xb555edF5dcF85f42cEeF1f3630a52A108E55A654', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xeC8B0F7Ffe3ae75d7FfAb09429e3675bb63503e4', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xCb1355ff08Ab38bBCE60111F1bb2B784bE25D7e8', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x851116D9223fabED8E56C0E6b8Ad0c31d98B3507', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xC09255D86DB563cBc11C2fCf4a0C512e160111B4', protocol: 'uniswap', label: UR_LABEL },
];

const AVALANCHE: readonly KnownRouter[] = [
  { address: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24', protocol: 'uniswap', label: V2_LABEL },
  { address: '0xbb00FF08d01D300023C629E8fFfFcb65A5a578cE', protocol: 'uniswap', label: V3_LABEL },
  { address: '0x82635AF6146972cD6601161c4472ffe97237D292', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x4Dae2f939ACf50408e13d58534Ff8c2776d45265', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x94b75331AE8d42C1b61065089B7d48FE14aA73b7', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x661E93cca42AfacB172121EF892830cA3b70F08d', protocol: 'uniswap', label: UR_LABEL },
];

const CELO: readonly KnownRouter[] = [
  { address: '0x5615CDAb10dc425a742d643d949a7F474C01abc4', protocol: 'uniswap', label: V3_LABEL },
  { address: '0xC73d61d192FB994157168Fb56730FdEc64C9Cb8F', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x643770E279d5D0733F21d6DC03A8efbABf3255B4', protocol: 'uniswap', label: UR_LABEL },
  { address: '0x8B844f885672f333Bc0042cB669255f93a4C1E6b', protocol: 'uniswap', label: UR_LABEL },
  { address: '0xe2023F3FA515cF070e07fD9d51c1d236e07843f4', protocol: 'uniswap', label: UR_LABEL },
];

const FANTOM: readonly KnownRouter[] = [];

const GNOSIS: readonly KnownRouter[] = [];

export const KNOWN_ROUTERS: Readonly<Record<number, readonly KnownRouter[]>> = {
  1: MAINNET,
  137: POLYGON,
  56: BSC,
  42161: ARBITRUM,
  8453: BASE,
  10: OPTIMISM,
  43114: AVALANCHE,
  42220: CELO,
  250: FANTOM,
  100: GNOSIS,
};

const ROUTER_INDEX: ReadonlyMap<
  number,
  ReadonlyMap<string, { protocol: string; label: string }>
> = new Map(
  Object.entries(KNOWN_ROUTERS).map(([chainId, routers]) => [
    Number(chainId),
    new Map(
      routers.map(router => [
        router.address.toLowerCase(),
        { protocol: router.protocol, label: router.label },
      ]),
    ),
  ]),
);

export function protocolRouterLabel(
  chainId: number,
  address: string | null | undefined,
): { protocol: string; label: string } | null {
  if (address == null || address === '') return null;
  const perChain = ROUTER_INDEX.get(chainId);
  if (perChain === undefined) return null;
  return perChain.get(address.toLowerCase()) ?? null;
}
