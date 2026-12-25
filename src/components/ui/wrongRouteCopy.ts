import { t } from '@/i18n';

// Resolved at call time so a live locale switch re-renders the caveat.
export const noOnChainCodeCaveat = (): string => t('contract.notAContract.caveat');
