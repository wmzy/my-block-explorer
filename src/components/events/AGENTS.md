# Event Components

React components for contract event display and indexing management.

## COMPONENTS

| File                     | Purpose                                                                                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EventTable.tsx           | Stateful table: fetch, pagination and sort state                                                                                                                           |
| eventTable/              | EventTable's modules: EventRow, header/frames, PaginationControls, SortControls, sort/normalize/filter/cell-formatter helpers, `styles/` (table chrome, controls, raw log) |
| EventFilterPanel.tsx     | ABI-driven filter panel (the one EventTable renders)                                                                                                                       |
| EventStatistics.tsx      | Indexing status display with progress bar                                                                                                                                  |
| IndexingRangeManager.tsx | Range-based indexing control (stateful component)                                                                                                                          |
| indexingRangeManager/    | Its types, range model, overlap/ETA helpers, quick-create (`quickCreate.ts` `quickCreateToast`) and styles                                                                 |

The former `DynamicEventFilterForm` + `components/forms/DynamicFormGenerator`
subsystem was deleted 2026-11-08 — it had zero importers (EventTable renders
`EventFilterPanel` for the same `abiEvents` prop).

## KEY PROPS

### EventTable (`eventTable/types.ts`)

```typescript
export type EventTableProps = {
  chainId: number;
  contractAddress: Address;
  initialEvents?: EventData[];
  className?: string;
  availableSortOptions?: SortOption[];
  defaultPageSize?: number;
  enableMultiSort?: boolean;
  enableCustomPageSize?: boolean;
  columnConfig?: ColumnConfig[];
  enableClientSideSort?: boolean;
  clientSideSortThreshold?: number;
  abiEvents?: AbiEvent[];
  enableDynamicFiltering?: boolean;
  onFiltersChange?: (filters: EventFilterState) => void;
  refreshKey?: number;
};
```

### EventStatistics

```typescript
type EventStatisticsProps = {
  chainId: number;
  contractAddress: Address;
  className?: string;
  onRefresh?: () => void;
  onEventsUpdated?: () => void;
};
```

### EventFilterPanel

```typescript
type EventFilterPanelProps = {
  abiEvents: AbiEvent[];
  initialFilters?: EventFilterState;
  onApply: (filters: EventFilterState) => void;
  onFiltersChange?: (filters: EventFilterState) => void;
  disabled?: boolean;
};
```

### IndexingRangeManager

```typescript
type Props = {
  chainId: number;
  contractAddress: `0x${string}`;
  creationBlock?: number | null;
  abi?: unknown[];
  onRefresh?: () => void;
};
```

## STYLING

Uses the Linaria `css` tag + `cx()` composition over haze-ui theme variables (no
fixed colors — dark theme comes from the `--haze-*` tokens):

```typescript
import { css, cx } from '@linaria/core';
const tableContainer = css`...`;
<div className={cx(tableContainer, className)}>
```

## SHARED UI (do not re-roll local copies)

- Error/empty states render the shared `@/components/ui/ErrorState`
  (`ErrorState` / `EmptyState`; adopted 2026-11-08 — the local error CSS is
  deleted).
- Copy buttons use `@/components/ui/CopyButton` (`EventRow`,
  `IndexingRangeManager`) instead of a local clipboard hook.
- Address/hash truncation uses `@/util/format` (`formatAddress` / `formatHash`;
  see `eventTable/cellFormatters.ts`).

## KEY FEATURES

### EventTable

- Client-side vs server-side sort detection
- Multi-column sorting with priority
- ABI-driven filtering (EventFilterPanel)
- Request-generation guard on polls (the shared `util/useGenerationGuard` hook —
  claim an id, never read a shared one; NOT needed for query-cache fetches,
  whose newest-run-wins is native to react-toolroom)
- Enhanced pagination (goto page, first/last)
- Expandable raw-log view per row (`styles/rawLog.ts`)

### EventStatistics

- Real-time indexing progress bar; overall status is `idle` / `indexing` /
  `error`, each range carries `pending` / `indexing` / `paused` / `completed` /
  `error` plus `forward` / `backward` direction
- Ranges data rides the SHARED query-cache poll (`services/eventsRanges.ts` —
  ONE 3s loop shared with IndexingRangeManager; the status half fetches
  alongside it, keep-last-good on outage)
- Event type breakdown (`computeIndexingCoverage` pure helper is exported)

### IndexingRangeManager

- Manual + quick range creation (modes `all` / `recent` / `first` / `continue` /
  `catchup`), overlap gate (`overlap.ts`), ETA estimate (`eta.ts`), the
  checkpointed status set (`rangeModel.ts`)

## TESTS

Tests live in the repo-wide `tests/unit/` tree, not co-located `__tests__/`
directories. Event and indexing suites:

- Components: `tests/unit/eventStatisticsCoverage.test.tsx`,
  `tests/unit/eventTableRaceAndMemo.test.tsx`,
  `tests/unit/eventTableRawLog.test.tsx`,
  `tests/unit/eventTableServerFilters.test.tsx`,
  `tests/unit/eventTableSort.test.tsx`,
  `tests/unit/eventTableTruncatedPage.test.tsx`,
  `tests/unit/eventsPollingRace.test.tsx`,
  `tests/unit/indexingRangeManager.test.tsx`
- Backend side (routes / indexing / export):
  `tests/unit/eventExportCsv.test.ts`, `tests/unit/eventIndexingRanges.test.ts`,
  `tests/unit/eventIndexingResumePoint.test.ts`,
  `tests/unit/eventsRangeIdParam.test.ts`,
  `tests/unit/eventsRoutesCatchupGating.test.ts`,
  `tests/unit/eventsRoutesErrorBodies.test.ts`,
  `tests/unit/eventsRoutesRawLogFields.test.ts`,
  `tests/unit/indexingStatusProgress.test.ts`

## NOTES

- Keep new code in the `eventTable/` and `indexingRangeManager/` modules, not in
  the two stateful components (`EventTable.tsx`, `IndexingRangeManager.tsx`).
- Component tests mock `@/util/http` via `vi.mock(...)` (see
  `tests/unit/eventTableSort.test.tsx`), not `global.fetch`.
- `EventTable`, `EventStatistics` and `IndexingRangeManager` default-export;
  `EventFilterPanel` is a named export.
