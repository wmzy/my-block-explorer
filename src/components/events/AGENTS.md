# Event Components

React components for contract event display and indexing management.

## COMPONENTS

| File                     | Lines | Purpose                                               |
| ------------------------ | ----- | ----------------------------------------------------- |
| EventTable.tsx           | ~750  | Stateful table: fetch, pagination and sort state      |
| eventTable/              | —     | EventTable's modules: EventRow, header/frames, PaginationControls, SortControls, sort/normalize/filter helpers, styles/ |
| EventFilterPanel.tsx     | ~410  | ABI-driven filter panel (the one EventTable renders)  |
| EventStatistics.tsx      | ~380  | Indexing status display with progress bar             |
| IndexingRangeManager.tsx | ~1040 | Range-based indexing control (stateful component)     |
| indexingRangeManager/    | —     | Its types, range model, overlap/ETA helpers, quick-create and mutation-error helpers, styles |

The former `DynamicEventFilterForm` + `components/forms/DynamicFormGenerator`
subsystem was deleted 2026-11-08 — it had zero importers (EventTable renders
`EventFilterPanel` for the same `abiEvents` prop).

## KEY PROPS

### EventTable

```typescript
type EventTableProps = {
  chainId: number;
  contractAddress: string;
  abi: Abi;
  pageSize?: number;
  clientSideSortThreshold?: number; // Default: 1000
};
```

### EventStatistics

```typescript
type EventStatisticsProps = {
  chainId: number;
  contractAddress: string;
  refreshInterval?: number; // Default: 5000ms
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

- Error/empty states render the shared `ui/ErrorState` / `ui/EmptyState`
  (adopted 2026-11-08 — the local error CSS is deleted).
- Copy feedback runs through `util/useCopyFeedback`.
- Address/hash truncation uses `util/format truncateMiddle`.

## KEY FEATURES

### EventTable

- Client-side vs server-side sort detection
- Multi-column sorting with priority
- ABI-driven filtering (EventFilterPanel)
- Request-generation guard on polls (the shared `util/useGenerationGuard`
  hook — claim an id, never read a shared one; NOT needed for query-cache
  fetches, whose newest-run-wins is native to react-toolroom)
- Enhanced pagination (goto page, first/last)

### EventStatistics

- Real-time indexing progress bar
- Status badges: `idle | indexing | paused | error | completed`
- Ranges data rides the SHARED query-cache poll (`services/eventsRanges.ts`
  — ONE 3s loop shared with IndexingRangeManager; the status half fetches
  alongside it, keep-last-good on outage)
- Event type breakdown

## TESTS

Tests live in the repo-wide `tests/unit/` tree (`tests/unit/eventTable.test.tsx`
etc.), not co-located `__tests__/` directories.

## NOTES

- No component here exceeds ~1050 lines: EventTable's presentational parts live
  in `eventTable/`, the range manager's helpers and styles in
  `indexingRangeManager/`; keep new code in those modules, not in the two
  stateful components
- Uses `global.fetch = vi.fn()` pattern in tests
