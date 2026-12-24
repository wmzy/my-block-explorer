import { useRef, useState } from 'react';
import { ApiError } from '@/util/apiError';
import {
  deleteAddressLabel,
  labelMatchesTarget,
  saveAddressLabel,
  useAddressLabel,
} from '@/services/labels';
import { t, useLocale } from '@/i18n';
import { Button } from '@/components/ui/Button';
import { clearPrivateNote, readPrivateNote } from '@/util/privateNotes';
import { formatDateTime } from '@/util/format';
import {
  labelAddButton,
  labelBuiltinMark,
  labelChip,
  labelEditButton,
  labelEditor,
  labelEditorRow,
  labelHint,
  labelInput,
  labelPackMark,
  labelUpdated,
} from '@/views/Address/addressView/styles/overviewCard';

const LABEL_MAX_CHARS = 64;
const NOTE_MAX_CHARS = 500;

export function AddressLabelRow({ chainId, address }: { chainId: number; address: string }) {
  useLocale();
  const labelQuery = useAddressLabel(chainId, address);
  const saved = labelMatchesTarget(labelQuery.data, chainId, address) ? labelQuery.data : undefined;

  const [editing, setEditing] = useState(false);
  const [labelDraft, setLabelDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [editorHint, setEditorHint] = useState<string | null>(null);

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
        : t('address.label.saveErrorFallback');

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
    if (!hasContent) saveDisabledReason = t('address.label.reason.empty');
    else if (!labelValid)
      saveDisabledReason = t('address.label.reason.labelTooLong', { max: LABEL_MAX_CHARS });
    else if (!noteValid)
      saveDisabledReason = t('address.label.reason.noteTooLong', { max: NOTE_MAX_CHARS });
    else saveDisabledReason = undefined;
    return (
      <div className={labelEditor}>
        <div className={labelEditorRow}>
          <input
            className={labelInput}
            value={labelDraft}
            onChange={e => setLabelDraft(e.target.value)}
            placeholder={t('address.label.placeholder.label')}
            aria-label={t('address.label.inputAria')}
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
            placeholder={t('address.label.placeholder.note')}
            aria-label={t('address.label.noteInputAria')}
            maxLength={NOTE_MAX_CHARS + 10}
            disabled={saving}
            data-testid="label-note-input"
          />
        </div>
        {editorHint !== null && (
          <p className={labelHint} data-testid="label-editor-hint">
            {editorHint === 'admin-token' ? t('address.label.adminTokenHint') : editorHint}
          </p>
        )}
        <div className={labelEditorRow}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void save()}
            loading={saving}
            disabled={saveDisabled}
            title={saveDisabled ? saveDisabledReason : t('address.label.saveTitle')}
            data-testid="label-save"
          >
            {t('address.label.action.save')}
          </Button>
          <Button variant="ghost" size="sm" onClick={cancelEditing} disabled={saving}>
            {t('address.label.action.cancel')}
          </Button>
          {saved !== undefined && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void remove()}
              disabled={saving}
              title={t('address.label.removeTitle')}
            >
              {t('address.label.action.remove')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (labelQuery.error !== undefined) {
    return (
      <span className={labelHint} title={labelQuery.error.message} data-testid="label-unavailable">
        {t('address.label.unavailable')}
      </span>
    );
  }

  if (saved === undefined) {
    if (labelQuery.loading) return <span className={labelHint}>…</span>;
    const legacyNote = readPrivateNote(chainId, address);
    return (
      <>
        <button
          type="button"
          className={labelAddButton}
          onClick={startEditing}
          data-testid="label-add"
        >
          {t('address.label.addAction')}
        </button>
        {legacyNote !== null && (
          <button
            type="button"
            className={labelAddButton}
            data-testid="label-import-legacy-note"
            title={t('address.label.moveLegacyTitle')}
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
            {t('address.label.moveLegacyAction')}
          </button>
        )}
      </>
    );
  }

  return (
    <>
      <span className={labelChip} title={saved.note ?? undefined} data-testid="label-chip">
        {saved.label ?? (saved.note !== null ? saved.note.slice(0, 40) : '')}
        {saved.note !== null && <span aria-label={t('address.label.noteAria')}>ⓘ</span>}
      </span>
      {saved.source === 'builtin' && (
        <span
          className={labelBuiltinMark}
          title={t('address.label.builtinTitle')}
          data-testid="label-builtin-mark"
        >
          {t('address.label.builtin')}
        </span>
      )}
      {saved.source === 'pack' && (
        <span
          className={labelPackMark}
          title={t('address.label.packTitle')}
          data-testid="label-pack-mark"
        >
          {t('address.label.pack')}
        </span>
      )}
      {saved.updatedAt != null && saved.updatedAt !== '' && (
        <span className={labelUpdated} title={saved.updatedAt} data-testid="label-updated">
          {t('address.label.updated', { time: formatDateTime(saved.updatedAt) })}
        </span>
      )}
      <button
        type="button"
        className={labelEditButton}
        onClick={startEditing}
        aria-label={t('address.label.editAria')}
        title={t('address.label.editAria')}
        data-testid="label-edit"
      >
        ✎
      </button>
    </>
  );
}
