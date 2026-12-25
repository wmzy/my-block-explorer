import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import {
  DEV_MAX_MINE_BLOCKS,
  increaseTime,
  mineBlocks,
  setAutomine,
  setIntervalMining,
  setNextBlockTimestamp,
  type DevNodeKind,
} from '@/services/devNode';
import { parseIntegerInput } from './devForm';
import { ActionFeedback, DevCard, DevField, FormError } from './parts';
import { formRow, mono, section, sectionTitle } from './styles';
import { useDevAction } from './useDevAction';
import { t, tPlural, useLocale } from '@/i18n';

type NodeCardProps = {
  chainId: number;
  kind: DevNodeKind;
  clientVersion: string;
  head: number | null;
  automine: boolean | null;
  intervalMs: number | null;
  onChanged: () => Promise<void>;
};

export function NodeCard({
  chainId,
  kind,
  clientVersion,
  head,
  automine,
  intervalMs,
  onChanged,
}: NodeCardProps) {
  useLocale();
  const action = useDevAction();
  const { run } = action;
  const [formError, setFormError] = useState<string | null>(null);
  const [mineCount, setMineCount] = useState('1');
  const [intervalText, setIntervalText] = useState('');
  const [secondsText, setSecondsText] = useState('');
  const [timestampText, setTimestampText] = useState('');

  async function perform<T>(task: () => Promise<T>, describe: (value: T) => string) {
    const accepted = await run(task, describe);
    if (accepted) await onChanged();
  }

  const automineText =
    automine === null
      ? t('dev.node.unknown')
      : automine
        ? t('dev.node.automine.enabled')
        : t('dev.node.automine.disabled');
  const intervalTextual =
    intervalMs === null
      ? t('dev.node.unknown')
      : intervalMs === 0
        ? t('dev.node.interval.off')
        : t('dev.node.interval.every', { ms: intervalMs });

  const toggleAutomine = () => {
    setFormError(null);
    // Unknown reads as "not known to be on": the only unambiguous action is to turn it on.
    const next = automine !== true;
    void perform(
      () => setAutomine(chainId, kind, next),
      () =>
        next
          ? t('dev.node.result.automineEnabled')
          : t('dev.node.result.automineDisabled'),
    );
  };

  const mine = () => {
    const parsed = parseIntegerInput(
      mineCount,
      t('dev.label.blockCount'),
      1,
      DEV_MAX_MINE_BLOCKS,
    );
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    void perform(
      () => mineBlocks(chainId, kind, parsed.value),
      () => tPlural('dev.node.result.mined', parsed.value),
    );
  };

  const applyInterval = () => {
    const parsed = parseIntegerInput(intervalText, t('dev.label.interval'), 0);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    void perform(
      () => setIntervalMining(chainId, kind, parsed.value),
      () =>
        parsed.value === 0
          ? t('dev.node.result.intervalOff')
          : t('dev.node.result.intervalSet', { ms: parsed.value }),
    );
  };

  const stopInterval = () => {
    setFormError(null);
    void perform(
      () => setIntervalMining(chainId, kind, null),
      () => t('dev.node.result.intervalStopped'),
    );
  };

  const increaseTimeBy = () => {
    const parsed = parseIntegerInput(secondsText, t('dev.label.seconds'), 1);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    void perform(
      () => increaseTime(chainId, parsed.value),
      returned =>
        t('dev.node.result.timeMoved', {
          seconds: parsed.value,
          returned,
        }),
    );
  };

  const setNextTimestamp = () => {
    const parsed = parseIntegerInput(timestampText, t('dev.label.timestamp'), 1);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    void perform(
      () => setNextBlockTimestamp(chainId, parsed.value),
      () => t('dev.node.result.timestampSet', { value: parsed.value }),
    );
  };

  return (
    <DevCard
      testId="dev-node-card"
      title={t('dev.node.title')}
      description={t('dev.node.description')}
    >
      <InfoGrid>
        <InfoItem label={t('dev.node.kind')}>
          <span className={mono}>{kind}</span>
        </InfoItem>
        <InfoItem label={t('dev.node.clientVersion')}>
          <span className={mono} data-testid="dev-client-version">
            {clientVersion}
          </span>
        </InfoItem>
        <InfoItem label={t('dev.node.headBlock')}>
          <span className={mono} data-testid="dev-head">
            {head === null ? t('dev.node.notLoaded') : `#${head}`}
          </span>
        </InfoItem>
        <InfoItem label={t('dev.node.automine')}>
          <span className={mono} data-testid="dev-automine-state">
            {automineText}
          </span>
        </InfoItem>
        <InfoItem label={t('dev.node.intervalMining')}>
          <span className={mono} data-testid="dev-interval-state">
            {intervalTextual}
          </span>
        </InfoItem>
      </InfoGrid>

      <FormError message={formError} />

      <div className={section}>
        <h3 className={sectionTitle}>{t('dev.node.section.mining')}</h3>
        <div className={formRow}>
          <Button
            data-testid="dev-automine-toggle"
            variant="secondary"
            disabled={action.busy}
            onClick={toggleAutomine}
          >
            {automine === true
              ? t('dev.node.disableAutomine')
              : t('dev.node.enableAutomine')}
          </Button>
        </div>
        <div className={formRow}>
          <DevField
            label={t('dev.node.blocksToMine')}
            hint={`1–${DEV_MAX_MINE_BLOCKS}`}
            inputMode="numeric"
            value={mineCount}
            onChange={e => setMineCount(e.target.value)}
            data-testid="dev-mine-count"
          />
          <Button data-testid="dev-mine-button" disabled={action.busy} onClick={mine}>
            {t('dev.node.mine')}
          </Button>
        </div>
        <div className={formRow}>
          <DevField
            label={t('dev.node.intervalMs')}
            hint={t('dev.node.intervalHint')}
            inputMode="numeric"
            value={intervalText}
            onChange={e => setIntervalText(e.target.value)}
            data-testid="dev-interval-ms"
          />
          <Button data-testid="dev-set-interval" disabled={action.busy} onClick={applyInterval}>
            {t('dev.node.setInterval')}
          </Button>
          <Button
            data-testid="dev-stop-interval"
            variant="secondary"
            disabled={action.busy}
            onClick={stopInterval}
          >
            {t('dev.node.stopInterval')}
          </Button>
        </div>
      </div>

      <div className={section}>
        <h3 className={sectionTitle}>{t('dev.node.section.time')}</h3>
        <div className={formRow}>
          <DevField
            label={t('dev.node.secondsToAdd')}
            hint="evm_increaseTime"
            inputMode="numeric"
            value={secondsText}
            onChange={e => setSecondsText(e.target.value)}
            data-testid="dev-increase-seconds"
          />
          <Button data-testid="dev-increase-time" disabled={action.busy} onClick={increaseTimeBy}>
            {t('dev.node.increaseTime')}
          </Button>
        </div>
        <div className={formRow}>
          <DevField
            label={t('dev.node.nextTimestampLabel')}
            hint="evm_setNextBlockTimestamp"
            inputMode="numeric"
            value={timestampText}
            onChange={e => setTimestampText(e.target.value)}
            data-testid="dev-next-timestamp"
          />
          <Button
            data-testid="dev-set-next-timestamp"
            disabled={action.busy}
            onClick={setNextTimestamp}
          >
            {t('dev.node.setTimestamp')}
          </Button>
        </div>
      </div>

      <ActionFeedback
        action={action}
        resultTestId="dev-node-result"
        errorTestId="dev-action-error"
      />
    </DevCard>
  );
}
