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

type NodeCardProps = {
  chainId: number;
  kind: DevNodeKind;
  clientVersion: string;
  head: number | null;
  automine: boolean | null;
  intervalMs: number | null;
  onChanged: () => Promise<void>;
};

const UNKNOWN = 'unknown — node does not report it';

export function NodeCard({
  chainId,
  kind,
  clientVersion,
  head,
  automine,
  intervalMs,
  onChanged,
}: NodeCardProps) {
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

  const automineText = automine === null ? UNKNOWN : automine ? 'enabled' : 'disabled';
  const intervalTextual =
    intervalMs === null ? UNKNOWN : intervalMs === 0 ? 'off' : `every ${intervalMs} ms`;

  const toggleAutomine = () => {
    setFormError(null);
    // Unknown reads as "not known to be on": the only unambiguous action is to turn it on.
    const next = automine !== true;
    void perform(
      () => setAutomine(chainId, kind, next),
      () => `Automine ${next ? 'enabled' : 'disabled'} on the node`,
    );
  };

  const mine = () => {
    const parsed = parseIntegerInput(mineCount, 'Block count', 1, DEV_MAX_MINE_BLOCKS);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    void perform(
      () => mineBlocks(chainId, kind, parsed.value),
      () => `Mined ${parsed.value} block${parsed.value === 1 ? '' : 's'}`,
    );
  };

  const applyInterval = () => {
    const parsed = parseIntegerInput(intervalText, 'Interval', 0);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    void perform(
      () => setIntervalMining(chainId, kind, parsed.value),
      () =>
        parsed.value === 0
          ? 'Interval mining set to 0 ms (off)'
          : `Interval mining set to every ${parsed.value} ms`,
    );
  };

  const stopInterval = () => {
    setFormError(null);
    void perform(
      () => setIntervalMining(chainId, kind, null),
      () => 'Interval mining turned off',
    );
  };

  const increaseTimeBy = () => {
    const parsed = parseIntegerInput(secondsText, 'Seconds', 1);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    void perform(
      () => increaseTime(chainId, parsed.value),
      returned => `Time moved forward by ${parsed.value} s — the node returned ${returned}`,
    );
  };

  const setNextTimestamp = () => {
    const parsed = parseIntegerInput(timestampText, 'Timestamp', 1);
    if (!parsed.ok) {
      setFormError(parsed.reason);
      return;
    }
    setFormError(null);
    void perform(
      () => setNextBlockTimestamp(chainId, parsed.value),
      () => `Next block timestamp set to ${parsed.value} (unix seconds)`,
    );
  };

  return (
    <DevCard
      testId="dev-node-card"
      title="Node"
      description="Mining, clock and automine controls — every action changes the node itself."
    >
      <InfoGrid>
        <InfoItem label="Kind">
          <span className={mono}>{kind}</span>
        </InfoItem>
        <InfoItem label="Client version">
          <span className={mono} data-testid="dev-client-version">
            {clientVersion}
          </span>
        </InfoItem>
        <InfoItem label="Head block">
          <span className={mono} data-testid="dev-head">
            {head === null ? 'not loaded' : `#${head}`}
          </span>
        </InfoItem>
        <InfoItem label="Automine">
          <span className={mono} data-testid="dev-automine-state">
            {automineText}
          </span>
        </InfoItem>
        <InfoItem label="Interval mining">
          <span className={mono} data-testid="dev-interval-state">
            {intervalTextual}
          </span>
        </InfoItem>
      </InfoGrid>

      <FormError message={formError} />

      <div className={section}>
        <h3 className={sectionTitle}>Mining</h3>
        <div className={formRow}>
          <Button
            data-testid="dev-automine-toggle"
            variant="secondary"
            disabled={action.busy}
            onClick={toggleAutomine}
          >
            {automine === true ? 'Disable automine' : 'Enable automine'}
          </Button>
        </div>
        <div className={formRow}>
          <DevField
            label="Blocks to mine"
            hint={`1–${DEV_MAX_MINE_BLOCKS}`}
            inputMode="numeric"
            value={mineCount}
            onChange={e => setMineCount(e.target.value)}
            data-testid="dev-mine-count"
          />
          <Button data-testid="dev-mine-button" disabled={action.busy} onClick={mine}>
            Mine
          </Button>
        </div>
        <div className={formRow}>
          <DevField
            label="Interval (ms)"
            hint="0 stops interval mining; Anvil rounds up to whole seconds"
            inputMode="numeric"
            value={intervalText}
            onChange={e => setIntervalText(e.target.value)}
            data-testid="dev-interval-ms"
          />
          <Button data-testid="dev-set-interval" disabled={action.busy} onClick={applyInterval}>
            Set interval
          </Button>
          <Button
            data-testid="dev-stop-interval"
            variant="secondary"
            disabled={action.busy}
            onClick={stopInterval}
          >
            Stop interval
          </Button>
        </div>
      </div>

      <div className={section}>
        <h3 className={sectionTitle}>Time</h3>
        <div className={formRow}>
          <DevField
            label="Seconds to add"
            hint="evm_increaseTime"
            inputMode="numeric"
            value={secondsText}
            onChange={e => setSecondsText(e.target.value)}
            data-testid="dev-increase-seconds"
          />
          <Button data-testid="dev-increase-time" disabled={action.busy} onClick={increaseTimeBy}>
            Increase time
          </Button>
        </div>
        <div className={formRow}>
          <DevField
            label="Next block timestamp (unix seconds)"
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
            Set timestamp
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
