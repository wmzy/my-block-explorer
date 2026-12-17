import { useRef, useState } from 'react';
import { ApiError } from '@/util/apiError';
import {
  deleteAddressLabel,
  labelMatchesTarget,
  saveAddressLabel,
  useAddressLabel,
} from '@/services/labels';
import { Button } from '@/components/ui/Button';
import { clearPrivateNote, readPrivateNote } from '@/util/privateNotes';
import {
  labelAddButton,
  labelBuiltinMark,
  labelChip,
  labelEditButton,
  labelEditor,
  labelEditorRow,
  labelHint,
  labelInput,
} from '@/views/Address/addressView/styles/overviewCard';

const LABEL_MAX_CHARS = 64;
const NOTE_MAX_CHARS = 500;

// The Label row's value cell. Read state: chip + note tooltip + ✎ edit
// (or the subtle "+ add label" affordance when nothing is saved). Editor
// state: label input + optional note + Save/Cancel (+ Remove over an
// existing label). Honesty rules: a 403 keeps the editor open with the
// admin-token hint (the fix is one settings panel away), a network failure
// keeps it open with the error shown, and the saved chip only renders for
// a result that matches THIS (chainId, address) — the query store keeps
// the previous settle across args switches.
export function AddressLabelRow({ chainId, address }: { chainId: number; address: string }) {
  const labelQuery = useAddressLabel(chainId, address);
  const saved = labelMatchesTarget(labelQuery.data, chainId, address) ? labelQuery.data : undefined;

  const [editing, setEditing] = useState(false);
  const [labelDraft, setLabelDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [saving, setSaving] = useState(false);
  // null = no complaint; 'admin-token' = 403 guidance; otherwise the
  // honest error message from the failed request.
  const [editorHint, setEditorHint] = useState<string | null>(null);

  // The Address route reuses this component instance across address and
  // chain changes (native-router composes matched elements without a key),
  // so per-address editor state must be rebuilt when the identity changes.
  // Without it an editor opened for address A stays open under address B,
  // and its Save writes to B's label key with A's draft. Render-phase sync
  // (no effect) so no draft can survive a single frame across identities.
  const labelIdentity = `${chainId}:${address}`;
  const labelIdentityRef = useRef(labelIdentity);
  if (labelIdentityRef.current !== labelIdentity) {
    labelIdentityRef.current = labelIdentity;
    setEditing(false);
    setLabelDraft('');
    setNoteDraft('');
    setEditorHint(null);
    setSaving(false);
  }

  const trimmedLabel = labelDraft.trim();
  const trimmedNote = noteDraft.trim();
  // One annotation record: a note-only row is valid, so emptiness is
  // "neither field", never "no label".
  const hasContent = trimmedLabel.length > 0 || trimmedNote.length > 0;
  const labelValid = trimmedLabel.length <= LABEL_MAX_CHARS;
  const noteValid = trimmedNote.length <= NOTE_MAX_CHARS;

  const startEditing = () => {
    setLabelDraft(saved?.label ?? '');
    setNoteDraft(saved?.note ?? '');
    setEditorHint(null);
    setEditing(true);
  };

  const cancelEditing = () => {
    setEditing(false);
    setEditorHint(null);
  };

  const classifySaveError = (error: unknown): string =>
    error instanceof ApiError && error.status === 403
      ? 'admin-token'
      : error instanceof Error
        ? error.message
        : 'Failed to save label';

  const save = async () => {
    setSaving(true);
    setEditorHint(null);
    try {
      await saveAddressLabel(
        chainId,
        address,
        trimmedLabel === '' ? null : trimmedLabel,
        trimmedNote === '' ? null : trimmedNote,
      );
      await labelQuery.refetch();
      setEditing(false);
    } catch (error) {
      setEditorHint(classifySaveError(error));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    setEditorHint(null);
    try {
      await deleteAddressLabel(chainId, address);
      await labelQuery.refetch();
      setEditing(false);
    } catch (error) {
      // A 404 on remove means the label is already gone — the goal state.
      if (error instanceof ApiError && error.status === 404) {
        await labelQuery.refetch();
        setEditing(false);
      } else {
        setEditorHint(classifySaveError(error));
      }
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    const saveDisabled = saving || !hasContent || !labelValid || !noteValid;
    let saveDisabledReason: string | undefined;
    if (!hasContent) saveDisabledReason = 'Enter a label or a note';
    else if (!labelValid) saveDisabledReason = `Label must be at most ${LABEL_MAX_CHARS} characters after trimming`;
    else if (!noteValid) saveDisabledReason = `Note must be at most ${NOTE_MAX_CHARS} characters`;
    else saveDisabledReason = undefined;
    return (
      <div className={labelEditor}>
        <div className={labelEditorRow}>
          <input
            className={labelInput}
            value={labelDraft}
            onChange={e => setLabelDraft(e.target.value)}
            placeholder="Label (optional)"
            aria-label="Address label"
            maxLength={LABEL_MAX_CHARS + 10}
            disabled={saving}
            data-testid="label-input"
          />
        </div>
        <div className={labelEditorRow}>
          <input
            className={labelInput}
            value={noteDraft}
            onChange={e => setNoteDraft(e.target.value)}
            placeholder="Note (optional)"
            aria-label="Address label note"
            maxLength={NOTE_MAX_CHARS + 10}
            disabled={saving}
            data-testid="label-note-input"
          />
        </div>
        {editorHint !== null && (
          <p className={labelHint} data-testid="label-editor-hint">
            {editorHint === 'admin-token'
              ? 'Set the admin token in ⚙ RPC settings to edit labels'
              : editorHint}
          </p>
        )}
        <div className={labelEditorRow}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void save()}
            loading={saving}
            disabled={saveDisabled}
            title={saveDisabled ? saveDisabledReason : 'Save the label'}
            data-testid="label-save"
          >
            Save
          </Button>
          <Button variant="ghost" size="sm" onClick={cancelEditing} disabled={saving}>
            Cancel
          </Button>
          {saved !== undefined && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void remove()}
              disabled={saving}
              title="Remove the saved annotation"
            >
              Remove
            </Button>
          )}
        </div>
      </div>
    );
  }

  // Read state. A label-channel failure renders a muted inline note — the
  // rest of the Overview keeps working (the same scoping as the indexed
  // fields' offline notice).
  if (labelQuery.error !== undefined) {
    return (
      <span className={labelHint} title={labelQuery.error.message} data-testid="label-unavailable">
        Label unavailable
      </span>
    );
  }

  if (saved === undefined) {
    // Still loading (or genuinely absent): while the first fetch is in
    // flight the affordance waits — an absent label and an unsettled one
    // must not flash between states.
    if (labelQuery.loading) return <span className={labelHint}>…</span>;
    // Legacy browser-only note (the pre-merge store): offer an explicit,
    // user-triggered move into this same annotation row. Never a silent
    // write, and the local copy is cleared only after the PUT succeeds.
    const legacyNote = readPrivateNote(chainId, address);
    return (
      <>
        <button
          type="button"
          className={labelAddButton}
          onClick={startEditing}
          data-testid="label-add"
        >
          + add label or note
        </button>
        {legacyNote !== null && (
          <button
            type="button"
            className={labelAddButton}
            data-testid="label-import-legacy-note"
            title="Move the browser-only note into this explorer's annotation row"
            disabled={saving}
            onClick={() => {
              setSaving(true);
              setEditorHint(null);
              void saveAddressLabel(chainId, address, null, legacyNote)
                .then(() => {
                  clearPrivateNote(chainId, address);
                  return labelQuery.refetch();
                })
                .catch((error: unknown) => {
                  setEditorHint(classifySaveError(error));
                })
                .finally(() => setSaving(false));
            }}
          >
            Move browser-only note here
          </button>
        )}
      </>
    );
  }

  return (
    <>
      <span className={labelChip} title={saved.note ?? undefined} data-testid="label-chip">
        {saved.label ?? (saved.note !== null ? saved.note.slice(0, 40) : '')}
        {saved.note !== null && <span aria-label="This annotation has a note">ⓘ</span>}
      </span>
      {saved.source === 'builtin' && (
        <span
          className={labelBuiltinMark}
          title="Bundled with the explorer — edit or delete to make it yours"
          data-testid="label-builtin-mark"
        >
          built-in
        </span>
      )}
      <button
        type="button"
        className={labelEditButton}
        onClick={startEditing}
        aria-label="Edit label"
        title="Edit label"
        data-testid="label-edit"
      >
        ✎
      </button>
    </>
  );
}
