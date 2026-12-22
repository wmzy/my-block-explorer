import type { KeyboardEvent } from 'react';
import { css } from '@linaria/core';
import { useDebouncedQueryParam } from '@/util/useDebouncedQueryParam';
import { useSearch, useSetSearch } from '@native-router/react';
import { z } from 'zod';
import { Input } from 'haze-ui';

import TopNavigation from '@/components/TopNavigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { BackendOfflineState, EmptyState, ErrorState } from '@/components/ui/ErrorState';
import { TableSkeleton } from '@/components/ui/LoadingState';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { PageCoverageBadge } from '@/views/PageCoverageBadge';
import { useReconnectRefetch } from '@/util/useReconnectRefetch';
import { useSignatureLookup } from '@/services/signatures';
import type { ResolvedSignatures, SignatureLookup } from '@/services/signatures';
import { CopyButton } from '@/components/ui/CopyButton';
import { isBackendUnreachable } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import { useChainlessNav } from '@/views/chainNav';

export type SignatureQueryClassification =
  | { kind: 'selector'; normalized: string }
  | { kind: 'topic0'; normalized: string }
  | { kind: 'name'; normalized: string }
  | { kind: 'invalid'; reason: string };

const HEX_BODY_RE = /^[0-9a-f]+$/i;
const NAME_FRAGMENT_RE = /^[A-Za-z0-9_[\],()]+$/;

export function classifySignatureQuery(raw: string): SignatureQueryClassification {
  const query = raw.trim();
  if (query === '') {
    return {
      kind: 'invalid',
      reason:
        'Enter a 4-byte function selector (0x + 8 hex characters) or a 32-byte event topic0 (0x + 64 hex characters).',
    };
  }
  if (query.slice(0, 2).toLowerCase() === '0x') {
    const body = query.slice(2);
    if (!HEX_BODY_RE.test(body)) {
      return {
        kind: 'invalid',
        reason: `"${query}" has the 0x prefix but contains characters that are not hexadecimal.`,
      };
    }
    if (body.length === 8) {
      return { kind: 'selector', normalized: `0x${body.toLowerCase()}` };
    }
    if (body.length === 64) {
      return { kind: 'topic0', normalized: `0x${body.toLowerCase()}` };
    }
    return {
      kind: 'invalid',
      reason:
        `"${query}" is ${body.length} hex characters after 0x — a function selector is exactly 8 and an event topic0 exactly 64. ` +
        'Lengths are strict: zero-padding or truncating a value would name a different selector, so enter the exact-width form.',
    };
  }
  if (HEX_BODY_RE.test(query)) {
    return {
      kind: 'invalid',
      reason: `"${query}" looks like a hex value without its 0x prefix — add it (and mind the exact 8-or-64 length) to look the value up.`,
    };
  }
  if (NAME_FRAGMENT_RE.test(query)) {
    return { kind: 'name', normalized: query };
  }
  return {
    kind: 'invalid',
    reason: `"${query}" is neither a 0x-prefixed selector/topic0 nor signature syntax (letters, digits, _ [ ] , ( )).`,
  };
}

export const searchSchema = z.object({ q: z.string().optional() });

const toolbar = css`
  display: flex;
  gap: var(--haze-space-3);
  align-items: flex-start;
  flex-wrap: wrap;
  margin-bottom: var(--haze-space-3);
`;

const queryBox = css`
  flex: 1;
  min-width: 260px;
`;

const dataSourceNote = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
  margin: 0 0 var(--haze-space-5);
`;

const guidanceCard = css`
  background-color: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  padding: var(--haze-space-4);
  font-size: var(--haze-text-sm);
  margin: 0;
`;

const idleHint = css`
  color: var(--haze-color-text-secondary);
  font-size: var(--haze-text-sm);
  margin: 0;
`;

const resultsSection = css`
  margin-bottom: var(--haze-space-5);
`;

const sectionTitle = css`
  font-size: var(--haze-text-lg);
  font-weight: var(--haze-weight-semibold);
  margin: 0 0 var(--haze-space-3);
`;

const sectionNote = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
  margin: 0;
`;

const signatureList = css`
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
`;

const signatureRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  padding: var(--haze-space-3) var(--haze-space-4);

  & + & {
    border-top: 1px solid var(--haze-color-border);
  }
`;

const signatureText = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  word-break: break-all;
  flex: 1;
`;

const copyButton = css`
  background: none;
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  color: var(--haze-color-text-secondary);
  cursor: pointer;
  font-size: var(--haze-text-xs);
  padding: 2px var(--haze-space-2);
  white-space: nowrap;

  &:hover {
    color: var(--haze-color-text);
    border-color: var(--haze-color-text-muted);
  }
`;

const unavailableCard = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
  border: 1px solid var(--haze-color-warning);
  border-radius: var(--haze-radius-lg);
  background: var(--haze-color-warning-subtle);
  padding: var(--haze-space-4);
`;

const unavailableText = css`
  flex: 1;
  min-width: 220px;
  margin: 0;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
`;

const emptyNote = css`
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
  margin: var(--haze-space-2) 0 0;
`;

function FoundSignatureRows({ outcome }: { outcome: ResolvedSignatures }) {
  return (
    <ul className={signatureList}>
      {outcome.signatures.map(signature => (
        <li key={signature} className={signatureRow}>
          <code className={signatureText}>{signature}</code>
          <Badge variant="info" size="sm">
            {outcome.source}
          </Badge>
          <CopyButton text={signature} className={copyButton} />
        </li>
      ))}
    </ul>
  );
}

type LookupSectionProps = {
  title: string;
  applicable: boolean;
  inapplicableNote: string;
  lookup: SignatureLookup & { refetch: () => void | Promise<unknown> };
  onRetryConnection: () => void;
  retryConnectionPending: boolean;
};

function LookupSection({
  title,
  applicable,
  inapplicableNote,
  lookup,
  onRetryConnection,
  retryConnectionPending,
}: LookupSectionProps) {
  return (
    <section className={resultsSection} aria-label={`${title} signatures`}>
      <h2 className={sectionTitle}>{title}</h2>
      {!applicable ? (
        <p className={sectionNote}>{inapplicableNote}</p>
      ) : lookup.status === 'loading' ? (
        <TableSkeleton rows={2} cols={2} />
      ) : lookup.status === 'error' ? (
        isBackendUnreachable(lookup.error) ? (
          <BackendOfflineState
            onRetryConnection={onRetryConnection}
            retryConnectionPending={retryConnectionPending}
          />
        ) : (
          <ErrorState
            message={errorMessage(lookup.error, 'Signature lookup failed')}
            onRetry={() => void lookup.refetch()}
          />
        )
      ) : lookup.status === 'unavailable' ? (
        <div className={unavailableCard} role="status">
          <p className={unavailableText}>
            Lookup unavailable right now — the backend could not get an answer from the openchain
            registry. This is a temporary failure, not a “no match” result.
          </p>
          <Button variant="outline" size="sm" onClick={() => void lookup.refetch()}>
            Retry lookup
          </Button>
        </div>
      ) : lookup.status === 'miss' ? (
        <EmptyState message="No match in the openchain registry.">
          <p className={emptyNote}>
            The registry is a public submissions database — a miss here is not proof that no
            signature exists.
          </p>
        </EmptyState>
      ) : lookup.status === 'found' ? (
        <FoundSignatureRows outcome={lookup.outcome} />
      ) :
        null}
    </section>
  );
}

export default function SignaturesView() {
  const setSearch = useSetSearch(searchSchema);
  const { q: qParam } = useSearch(searchSchema);

  const { navChainId, handleNavChainChange } = useChainlessNav();

  const qFilter = useDebouncedQueryParam('q', qParam, setSearch);

  const trimmedQ = (qParam ?? '').trim();
  const classification = trimmedQ === '' ? null : classifySignatureQuery(trimmedQ);
  const lookupSelector =
    classification !== null &&
    (classification.kind === 'selector' || classification.kind === 'topic0')
      ? classification.normalized
      : undefined;
  const lookup = useSignatureLookup(lookupSelector);

  const inputClassification = classifySignatureQuery(qFilter.value);
  const canSubmit =
    inputClassification.kind === 'selector' || inputClassification.kind === 'topic0';

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      qFilter.commit(qFilter.value.trim());
    }
  };

  const { handleRetryConnection, retryingConnection } = useReconnectRefetch(() => void lookup.refetch());

  return (
    <>
      <TopNavigation currentChainId={navChainId} onChainChange={handleNavChainChange} />
      <PageContainer>
        <PageHeader
          title="Signatures"
          chainInfo="Function selectors and event topic0 hashes resolved against the openchain
            signature registry through this explorer's backend cache. Not chain-scoped — a
            selector hashes the same canonical text on every chain."
        />

        <PageCoverageBadge routePath="/signatures" />

        <div className={toolbar}>
          <div className={queryBox}>
            <Input
              placeholder="Function selector (0x + 8 hex) or event topic0 (0x + 64 hex)"
              value={qFilter.control}
              onKeyDown={handleInputKeyDown}
              spellCheck={false}
              aria-label="Signature lookup query"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => qFilter.commit(qFilter.value.trim())}
            disabled={!canSubmit}
          >
            Look up
          </Button>
        </div>

        <p className={dataSourceNote}>
          Sourced from the openchain signature registry (public submissions — a miss is not proof no
          signature exists). Lookups are not recorded in search history.
        </p>

        {classification === null && (
          <p className={idleHint}>
            Enter a function selector or an event topic0 to resolve it. The events table’s “Look up
            topic0” chips link here pre-filled.
          </p>
        )}

        {classification?.kind === 'invalid' && (
          <p className={guidanceCard}>{classification.reason}</p>
        )}

        {classification?.kind === 'name' && (
          <p className={guidanceCard}>
            Name search needs an exact signature — enter a 4-byte selector or 32-byte topic0. This
            explorer’s backend resolves exact selectors only; it cannot search the registry by name
            fragment.
          </p>
        )}

        {classification !== null && lookupSelector !== undefined && (
          <>
            <LookupSection
              title="Functions"
              applicable={classification.kind === 'selector'}
              inapplicableNote="This query is an event topic0 — function selectors (0x + 8 hex characters) resolve here."
              lookup={lookup}
              onRetryConnection={() => void handleRetryConnection()}
              retryConnectionPending={retryingConnection}
            />
            <LookupSection
              title="Events"
              applicable={classification.kind === 'topic0'}
              inapplicableNote="This query is a function selector — event topic0 hashes (0x + 64 hex characters) resolve here."
              lookup={lookup}
              onRetryConnection={() => void handleRetryConnection()}
              retryConnectionPending={retryingConnection}
            />
          </>
        )}
      </PageContainer>
    </>
  );
}
