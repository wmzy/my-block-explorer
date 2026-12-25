import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { css, cx } from '@linaria/core';
import * as ff from 'fetch-fun';
import { get, post, longRunningApi } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import { describeSubmitError, type PanelResult } from './verifyShared';
import { t, tPlural, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';
import {
  noticeBoxError,
  noticeBoxOk,
  noticeBoxWarn,
  primaryActionButton,
  verifyActionsRow,
  verifyFeedbackDanger,
  verifySubmitLayout,
} from './styles';

type CompilerVersionEntry = {
  version?: string;
  longVersion?: string;
  prerelease?: boolean;
};

type CompilerListResponse = {
  versions?: CompilerVersionEntry[];
  degraded?: string;
};

type CompileVerifyResponse = {
  verified?: boolean;
  tier?: 'exact' | 'matches-metadata-only';
  contractName?: string;
  compilerVersion?: string;
  kind?: string;
  message?: string;
  errors?: string[];
  comparison?: {
    firstDiffByteOffset?: number;
    onChainBytes?: number;
    compiledBytes?: number;
    onChainAuxdata?: string;
    compiledAuxdata?: string;
  };
};

type CompilePanelResult = PanelResult<{
  tier: 'exact' | 'matches-metadata-only';
  contractName: string;
  compilerVersion: string;
  onChainAuxdata?: string;
  compiledAuxdata?: string;
}> | { kind: 'mismatch'; text: string } | { kind: 'compile-error'; errors: string[] };

const compileApi = longRunningApi.pipe(ff.timeout, 120_000);

const panelStyles = css`
  margin-bottom: 20px;
`;

const introStyles = css`
  margin: 0 0 12px 0;
  font-size: 14px;
  color: var(--haze-color-text-muted);
`;

const fieldLabelStyles = css`
  display: block;
  font-size: 12px;
  font-weight: 600;
  margin: 10px 0 4px 0;
`;

const versionSelectStyles = css`
  font-size: 13px;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  max-width: 100%;
`;

const inputStyles = css`
  width: 100%;
  box-sizing: border-box;
  font-size: 13px;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
`;

const textareaStyles = css`
  width: 100%;
  box-sizing: border-box;
  min-height: 160px;
  font-family: monospace;
  font-size: 12px;
  padding: 8px;
  border-radius: 6px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  resize: vertical;
`;

const hintStyles = css`
  margin: 6px 0 0 0;
  font-size: 12px;
  color: var(--haze-color-warning);
`;

const artifactBoxStyles = css`
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px dashed var(--haze-color-border);
  border-radius: 6px;
`;

const artifactBoxTitleStyles = css`
  margin: 0 0 4px 0;
  font-size: 13px;
  font-weight: 600;
`;

const artifactHintStyles = css`
  margin: 0;
  font-size: 12px;
  color: var(--haze-color-text-muted);
`;

const verifyFeedbackOkStyles = css`
  margin: 6px 0 0 0;
  font-size: 12px;
  color: var(--haze-color-success);
`;

const resultVerifiedStyles = css`
  margin-top: 14px;
  font-size: 14px;
`;

const resultMismatchStyles = css`
  margin-top: 14px;
  font-size: 14px;
`;

const resultErrorListStyles = css`
  margin-top: 14px;
  font-size: 12px;
  white-space: pre-wrap;
  font-family: monospace;
`;

const resultNoticeStyles = css`
  margin-top: 14px;
  font-size: 14px;
`;

const auxdataStyles = css`
  margin-top: 6px;
  font-family: monospace;
  font-size: 11px;
  word-break: break-all;
`;

const truncateHex = (hex: string | undefined, chars = 64): string => {
  if (hex === undefined) return t('contractVerify.compile.none');
  const body = hex.startsWith('0x') ? hex.slice(2) : hex;
  return body.length <= chars ? body : `${body.slice(0, chars)}…`;
};

type JsonFeedback =
  { ok: true; parsed: Record<string, unknown>; buildInfo: boolean } | { ok: false; reason: string };

const parseJsonFeedback = (raw: string): JsonFeedback | null => {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {
        ok: false,
        reason: t('contractVerify.compile.jsonMustBeObject'),
      };
    }
    const record = parsed as Record<string, unknown>;
    return { ok: true, parsed: record, buildInfo: record.input !== undefined };
  } catch {
    return {
      ok: false,
      reason: t('contractVerify.compile.jsonInvalid'),
    };
  }
};

type PickedFile = { file: File; path: string };

type FoundryArtifact = {
  contractName: string;
  compilerVersion: string;
  remappings: string[];
  settings: Record<string, unknown>;
  sourceKeys: string[];
};

type ArtifactDraft = { kind: 'foundry'; artifact: FoundryArtifact } | { kind: 'build-info' };

type ArtifactParse = { ok: true; draft: ArtifactDraft } | { ok: false; reason: string };

type SourceResolution = { matches: { key: string; file: File }[]; missing: string[] };

type JsonState = { text: string; auto: boolean };

type ArtifactAssembly =
  | { status: 'idle' }
  | { status: 'resolved'; matched: number; total: number }
  | { status: 'failed'; reason: string };

type RemappingRule = { prefix: string; target: string };

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

const normalizePath = (path: string): string => path.replace(/^\.\//, '');

const parseMetadata = (value: unknown): Record<string, unknown> | null => {
  const direct = asRecord(value);
  if (direct !== null) return direct;
  if (typeof value !== 'string') return null;
  try {
    return asRecord(JSON.parse(value));
  } catch {
    return null;
  }
};

const parseArtifactFile = (text: string): ArtifactParse => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: t('contractVerify.compile.artifactNotJson') };
  }
  const record = asRecord(parsed);
  if (record === null) return { ok: false, reason: t('contractVerify.compile.artifactNotJson') };
  if (
    asRecord(record.input) !== null &&
    (isText(record.solcLongVersion) || isText(record.solcVersion))
  ) {
    return { ok: true, draft: { kind: 'build-info' } };
  }
  const bytecode = asRecord(record.deployedBytecode)?.object ?? record.deployedBytecode;
  const metadata = parseMetadata(record.metadata);
  if (!Array.isArray(record.abi) || !isText(bytecode) || metadata === null) {
    return { ok: false, reason: t('contractVerify.compile.artifactNeither') };
  }
  const compilerVersion = asRecord(metadata.compiler)?.version;
  const settings = asRecord(metadata.settings);
  const sources = asRecord(metadata.sources);
  if (
    !isText(compilerVersion) ||
    settings === null ||
    sources === null ||
    Object.keys(sources).length === 0
  ) {
    return { ok: false, reason: t('contractVerify.compile.artifactIncomplete') };
  }
  const targetEntry = asRecord(settings.compilationTarget);
  const [targetFile, targetName] =
    targetEntry === null ? [] : (Object.entries(targetEntry)[0] ?? []);
  const contractName =
    isText(targetFile) && isText(targetName)
      ? `${targetFile}:${targetName}`
      : isText(record.sourceName) && isText(record.contractName)
        ? `${record.sourceName}:${record.contractName}`
        : '';
  return {
    ok: true,
    draft: {
      kind: 'foundry',
      artifact: {
        contractName,
        compilerVersion,
        remappings: Array.isArray(settings.remappings) ? settings.remappings.filter(isText) : [],
        settings: Object.fromEntries(
          Object.entries(settings).filter(([key]) => key !== 'compilationTarget'),
        ),
        sourceKeys: Object.keys(sources),
      },
    },
  };
};

const parseRemapping = (text: string): RemappingRule | null => {
  const eq = text.indexOf('=');
  if (eq <= 0 || eq === text.length - 1) return null;
  let prefix = text.slice(0, eq);
  const context = prefix.indexOf(':');
  if (context >= 0) prefix = prefix.slice(context + 1);
  return prefix === '' ? null : { prefix, target: text.slice(eq + 1) };
};

const guessedLibRemappings = (paths: string[]): RemappingRule[] => {
  const rules: RemappingRule[] = [];
  const seen = new Set<string>();
  for (const path of paths) {
    const match = /(?:^|\/)lib\/([^/]+)\/src\//.exec(path);
    if (match === null) continue;
    const name = match[1];
    if (name === undefined || seen.has(name)) continue;
    seen.add(name);
    rules.push({ prefix: `${name}/`, target: `lib/${name}/src/` });
    rules.push({ prefix: `${name}/`, target: `lib/${name}/` });
  }
  return rules;
};

const applyRemapping = (rule: RemappingRule, key: string): string | null => {
  if (!key.startsWith(rule.prefix)) return null;
  const rest = key.slice(rule.prefix.length);
  if (rest !== '' && !rest.startsWith('/') && !rule.prefix.endsWith('/')) return null;
  const target = rule.target.replace(/\/+$/, '');
  const tail = rest.replace(/^\/+/, '');
  return tail === '' ? target : `${target}/${tail}`;
};

const resolveSources = (
  sourceKeys: string[],
  picked: PickedFile[],
  remappings: string[],
): SourceResolution => {
  const paths = picked.map(entry => ({ file: entry.file, norm: normalizePath(entry.path) }));
  const rules = [
    ...remappings.map(parseRemapping).filter((rule): rule is RemappingRule => rule !== null),
    ...guessedLibRemappings(paths.map(entry => entry.norm)),
  ];
  const matches: { key: string; file: File }[] = [];
  const missing: string[] = [];
  for (const rawKey of sourceKeys) {
    const key = normalizePath(rawKey);
    const candidates = [key];
    for (const rule of rules) {
      const candidate = applyRemapping(rule, key);
      if (candidate !== null && !candidates.includes(candidate)) candidates.push(candidate);
    }
    let hit: File | null = null;
    for (const candidate of candidates) {
      const found = paths.find(
        entry => entry.norm === candidate || entry.norm.endsWith(`/${candidate}`),
      );
      if (found !== undefined) {
        hit = found.file;
        break;
      }
    }
    if (hit === null) missing.push(rawKey);
    else matches.push({ key: rawKey, file: hit });
  }
  return { matches, missing };
};

const buildStandardJson = (
  artifact: FoundryArtifact,
  sourceEntries: { key: string; content: string }[],
): Record<string, unknown> => ({
  language: 'Solidity',
  sources: Object.fromEntries(sourceEntries.map(entry => [entry.key, { content: entry.content }])),
  settings: artifact.settings,
});

const matchCompilerVersion = (versions: CompilerVersionEntry[], declared: string): string => {
  const normalized = declared.replace(/^v/, '');
  const match = versions.find(
    entry =>
      entry.longVersion === normalized ||
      (entry.longVersion?.startsWith(`${normalized}+`) ?? false) ||
      entry.version === normalized,
  );
  return match?.longVersion ?? '';
};

export function CompileVerifyPanel({
  chainId,
  address,
  onVerified,
}: {
  chainId: number;
  address: string;
  onVerified: () => void;
}) {
  useLocale();
  const [versions, setVersions] = useState<CompilerVersionEntry[] | null>(null);
  const [listNote, setListNote] = useState<string | null>(null);
  const [listUnavailable, setListUnavailable] = useState<string | null>(null);
  const [userVersion, setUserVersion] = useState('');
  const [jsonState, setJsonState] = useState<JsonState>({ text: '', auto: false });
  const [contractNameText, setContractNameText] = useState('');
  const [contractNameAuto, setContractNameAuto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CompilePanelResult | null>(null);
  const [artifactPick, setArtifactPick] = useState<{ file: File } | null>(null);
  const [draft, setDraft] = useState<ArtifactDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [pickedSources, setPickedSources] = useState<PickedFile[]>([]);
  const [assembly, setAssembly] = useState<ArtifactAssembly>({ status: 'idle' });

  useEffect(() => {
    let cancelled = false;
    get<CompilerListResponse>(`/api/chains/${chainId}/contracts/${address}/verify/compilers`)
      .then(data => {
        if (cancelled) return;
        setVersions(data.versions ?? []);
        setListNote(data.degraded ?? null);
      })
      .catch(error => {
        if (cancelled) return;
        setVersions([]);
        setListUnavailable(errorMessage(error, t('contractVerify.compile.compilerListUnavailable')));
      });
    return () => {
      cancelled = true;
    };
  }, [chainId, address]);

  const jsonText = jsonState.text;
  const jsonFeedback = useMemo(() => parseJsonFeedback(jsonText), [jsonText]);

  useEffect(() => {
    if (artifactPick === null) return;
    let cancelled = false;
    void artifactPick.file
      .text()
      .then(text => {
        if (cancelled) return;
        const parsed = parseArtifactFile(text);
        if (!parsed.ok) {
          setDraft(null);
          setDraftError(parsed.reason);
          setJsonState(current => (current.auto ? { text: '', auto: false } : current));
          return;
        }
        setDraftError(null);
        setDraft(parsed.draft);
        setUserVersion('');
        setResult(null);
        if (parsed.draft.kind === 'build-info') {
          setAssembly({ status: 'idle' });
          setJsonState({ text, auto: true });
        }
      })
      .catch(error => {
        if (cancelled) return;
        setDraft(null);
        setDraftError(
          t('contractVerify.compile.artifactReadFailed', {
            error: errorMessage(error, t('contractVerify.compile.unknownError')),
          }),
        );
        setJsonState(current => (current.auto ? { text: '', auto: false } : current));
      });
    return () => {
      cancelled = true;
    };
  }, [artifactPick]);

  const resolution = useMemo(
    () =>
      draft?.kind === 'foundry'
        ? resolveSources(draft.artifact.sourceKeys, pickedSources, draft.artifact.remappings)
        : null,
    [draft, pickedSources],
  );

  useEffect(() => {
    if (draft?.kind !== 'foundry' || resolution === null) return;
    if (resolution.missing.length > 0) {
      // The picked directory does not cover every metadata source — drop any previously
      // assembled input so a half-resolved assembly can never be submitted.
      setJsonState(current => (current.auto ? { text: '', auto: false } : current));
      return;
    }
    let cancelled = false;
    const artifact = draft.artifact;
    void Promise.all(
      resolution.matches.map(async match => ({
        key: match.key,
        content: await match.file.text(),
      })),
    )
      .then(sourceEntries => {
        if (cancelled) return;
        const standardJson = buildStandardJson(artifact, sourceEntries);
        setJsonState({ text: JSON.stringify(standardJson, null, 2), auto: true });
        if (artifact.contractName !== '') {
          setContractNameText(artifact.contractName);
          setContractNameAuto(true);
        }
        setAssembly({
          status: 'resolved',
          matched: sourceEntries.length,
          total: artifact.sourceKeys.length,
        });
        setResult(null);
      })
      .catch(error => {
        if (cancelled) return;
        setAssembly({
          status: 'failed',
          reason: t('contractVerify.compile.sourceReadFailed', {
            error: errorMessage(error, t('contractVerify.compile.unknownError')),
          }),
        });
        setJsonState(current => (current.auto ? { text: '', auto: false } : current));
      });
    return () => {
      cancelled = true;
    };
  }, [draft, resolution]);

  const derivedVersion = useMemo(() => {
    if (versions === null) return '';
    let declared: unknown;
    if (jsonFeedback?.ok === true && jsonFeedback.buildInfo) {
      declared = jsonFeedback.parsed.solcVersion;
    } else if (draft?.kind === 'foundry') {
      declared = draft.artifact.compilerVersion;
    } else if (jsonFeedback?.ok === true) {
      declared = jsonFeedback.parsed.solcVersion;
    }
    if (typeof declared !== 'string') return '';
    return matchCompilerVersion(versions, declared);
  }, [versions, jsonFeedback, draft]);

  const selectedVersion =
    userVersion !== '' ? userVersion : derivedVersion !== '' ? derivedVersion : '';
  const canSubmit =
    versions !== null &&
    versions.length > 0 &&
    selectedVersion !== '' &&
    jsonFeedback !== null &&
    jsonFeedback.ok &&
    !submitting &&
    address !== '';

  const handleSubmit = async () => {
    if (!canSubmit || !jsonFeedback?.ok) return;
    setSubmitting(true);
    setResult(null);
    try {
      const response = await post<CompileVerifyResponse>(
        `/api/chains/${chainId}/contracts/${address}/verify/compile`,
        {
          compilerVersion: selectedVersion,
          standardJsonInput: jsonFeedback.parsed,
          ...(contractNameText.trim() !== '' ? { contractName: contractNameText.trim() } : {}),
        },
        compileApi,
      );
      if (response.verified === true) {
        setResult({
          kind: 'verified',
          tier: response.tier === 'matches-metadata-only' ? 'matches-metadata-only' : 'exact',
          contractName: response.contractName ?? t('contractVerify.unknown'),
          compilerVersion: response.compilerVersion ?? selectedVersion,
          ...(response.comparison?.onChainAuxdata !== undefined
            ? { onChainAuxdata: response.comparison.onChainAuxdata }
            : {}),
          ...(response.comparison?.compiledAuxdata !== undefined
            ? { compiledAuxdata: response.comparison.compiledAuxdata }
            : {}),
        });
        onVerified();
      } else if (response.kind === 'compile_error') {
        setResult({ kind: 'compile-error', errors: response.errors ?? [] });
      } else if (response.kind === 'mismatch') {
        setResult({
          kind: 'mismatch',
          text: response.message ?? t('contractVerify.compile.bytecodeMismatch'),
        });
      } else {
        setResult({
          kind: 'notice',
          text:
            response.message ??
            t('contractVerify.compile.backendAnswered', {
              kind: response.kind ?? t('contractVerify.unknown'),
            }),
        });
      }
    } catch (error) {
      setResult({
        kind: 'error',
        text: describeSubmitError(error, {
          fallback: t('contractVerify.requestFailed'),
          statusText: apiError =>
            apiError.status === 504 ? t('contractVerify.compile.timeBudget') : null,
        }),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleArtifactChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    setDraft(null);
    setDraftError(null);
    setAssembly({ status: 'idle' });
    setResult(null);
    if (contractNameAuto) {
      setContractNameText('');
      setContractNameAuto(false);
    }
    setArtifactPick(file === null ? null : { file });
    if (file === null) {
      setJsonState(current => (current.auto ? { text: '', auto: false } : current));
    }
  };

  const handleSourcesChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    setPickedSources(
      files.map(file => ({
        file,
        path: file.webkitRelativePath !== '' ? file.webkitRelativePath : file.name,
      })),
    );
    setAssembly({ status: 'idle' });
    setResult(null);
  };

  type ArtifactNote = { tone: 'ok' | 'hint' | 'danger'; text: string };
  const sourceFilesLabel = (count: number): string =>
    tPlural('contractVerify.compile.sourceFiles', count, { count });
  const artifactNote = ((): ArtifactNote | null => {
    if (draftError !== null) return { tone: 'danger', text: draftError };
    if (draft === null) {
      if (pickedSources.length === 0) return null;
      return {
        tone: 'hint',
        text: t('contractVerify.compile.artifactSourcesPicked', {
          files: sourceFilesLabel(pickedSources.length),
        }),
      };
    }
    if (draft.kind === 'build-info') return null;
    const total = draft.artifact.sourceKeys.length;
    if (pickedSources.length === 0) {
      const contractLabel =
        draft.artifact.contractName !== ''
          ? draft.artifact.contractName
          : t('contractVerify.compile.unnamedContract');
      return {
        tone: 'hint',
        text: t('contractVerify.compile.artifactLoadedHint', {
          contract: contractLabel,
          version: draft.artifact.compilerVersion,
          files: sourceFilesLabel(total),
        }),
      };
    }
    if (resolution !== null && resolution.missing.length > 0) {
      return {
        tone: 'danger',
        text: t('contractVerify.compile.artifactMissing', {
          count: resolution.missing.length,
          files: sourceFilesLabel(total),
          missing: resolution.missing.join(', '),
        }),
      };
    }
    if (assembly.status === 'resolved') {
      return {
        tone: 'ok',
        text: t('contractVerify.compile.artifactResolved', {
          matched: assembly.matched,
          total: assembly.total,
        }),
      };
    }
    if (assembly.status === 'failed') return { tone: 'danger', text: assembly.reason };
    return {
      tone: 'hint',
      text: t('contractVerify.compile.readingSources', { files: sourceFilesLabel(total) }),
    };
  })();

  return (
    <div className={panelStyles}>
      <p className={introStyles}>{t('contractVerify.compile.intro')}</p>
      <label className={fieldLabelStyles} htmlFor="compile-verify-version">
        {t('contractVerify.compile.compilerVersionLabel')}
      </label>
      <select
        id="compile-verify-version"
        className={versionSelectStyles}
        value={selectedVersion}
        disabled={versions === null || versions.length === 0}
        onChange={e => {
          setUserVersion(e.target.value);
          setResult(null);
        }}
      >
        <option value="">
          {versions === null
            ? t('contractVerify.compile.compilerLoading')
            : versions.length === 0
              ? t('contractVerify.compile.compilerNone')
              : t('contractVerify.compile.compilerSelect')}
        </option>
        {(versions ?? []).map(entry => (
          <option key={entry.longVersion} value={entry.longVersion ?? ''}>
            {entry.longVersion ?? entry.version}
            {entry.prerelease === true
              ? ` (${t('contractVerify.compile.prerelease')})`
              : ''}
          </option>
        ))}
      </select>
      {derivedVersion !== '' && userVersion === '' && (
        <p className={hintStyles}>
          {t('contractVerify.compile.preselectedHint', { version: derivedVersion })}
        </p>
      )}
      {listNote !== null && <p className={hintStyles}>{listNote}</p>}
      {listUnavailable !== null && (
        <p className={hintStyles}>
          {t('contractVerify.compile.listUnavailableHint', { message: listUnavailable })}
        </p>
      )}
      <div className={artifactBoxStyles}>
        <p className={artifactBoxTitleStyles}>{t('contractVerify.compile.artifactBoxTitle')}</p>
        <p className={artifactHintStyles}>
          {richMessage('contractVerify.compile.artifactBoxHint', {
            artifact: <code>out/&lt;Contract&gt;.json</code>,
            toml: <code>foundry.toml</code>,
            buildInfo: <code>artifacts/build-info/*.json</code>,
          })}
        </p>
        <label className={fieldLabelStyles} htmlFor="compile-verify-artifact-file">
          {t('contractVerify.compile.artifactLabel')}
        </label>
        <input
          id="compile-verify-artifact-file"
          type="file"
          accept=".json,application/json"
          className={inputStyles}
          onChange={handleArtifactChange}
          data-testid="compile-verify-artifact-file"
        />
        <label className={fieldLabelStyles} htmlFor="compile-verify-sources-dir">
          {t('contractVerify.compile.sourcesDirLabel')}
        </label>
        <input
          id="compile-verify-sources-dir"
          type="file"
          multiple
          className={inputStyles}
          {...{ webkitdirectory: '' }}
          onChange={handleSourcesChange}
          data-testid="compile-verify-sources-dir"
        />
        {artifactNote !== null && artifactNote.tone === 'danger' && (
          <p
            role="alert"
            className={verifyFeedbackDanger}
            data-testid="compile-verify-artifact-note"
          >
            {artifactNote.text}
          </p>
        )}
        {artifactNote !== null && artifactNote.tone === 'ok' && (
          <p className={verifyFeedbackOkStyles} data-testid="compile-verify-artifact-note">
            {artifactNote.text}
          </p>
        )}
        {artifactNote !== null && artifactNote.tone === 'hint' && (
          <p className={hintStyles} data-testid="compile-verify-artifact-note">
            {artifactNote.text}
          </p>
        )}
      </div>
      <label className={fieldLabelStyles} htmlFor="compile-verify-input">
        {t('contractVerify.compile.inputLabel')}
      </label>
      <textarea
        id="compile-verify-input"
        className={textareaStyles}
        value={jsonText}
        placeholder='{"language":"Solidity","sources":{…},"settings":{…}}'
        onChange={e => {
          setJsonState({ text: e.target.value, auto: false });
          setResult(null);
        }}
      />
      {jsonFeedback !== null && !jsonFeedback.ok && (
        <p className={verifyFeedbackDanger}>{jsonFeedback.reason}</p>
      )}
      {jsonFeedback?.ok === true && jsonFeedback.buildInfo && (
        <p className={hintStyles}>
          {richMessage('contractVerify.compile.buildInfoDetected', {
            input: <code>input</code>,
          })}
        </p>
      )}
      <label className={fieldLabelStyles} htmlFor="compile-verify-contract">
        {t('contractVerify.compile.contractNameLabel')}
      </label>
      <input
        id="compile-verify-contract"
        className={inputStyles}
        value={contractNameText}
        placeholder={t('contractVerify.compile.contractNamePlaceholder')}
        onChange={e => {
          setContractNameText(e.target.value);
          setContractNameAuto(false);
        }}
      />
      <div className={verifyActionsRow}>
        <button
          type="button"
          className={cx(primaryActionButton, verifySubmitLayout)}
          disabled={!canSubmit}
          onClick={() => void handleSubmit()}
        >
          {submitting
            ? t('contractVerify.compile.submitting')
            : t('contractVerify.compile.submit')}
        </button>
      </div>
      {submitting && (
        <p className={hintStyles}>{t('contractVerify.compile.submittingHint')}</p>
      )}
      {result?.kind === 'verified' && result.tier === 'exact' && (
        <div role="status" className={cx(noticeBoxOk, resultVerifiedStyles)} data-testid="compile-verify-result">
          {t('contractVerify.compile.verifiedExact', {
            name: result.contractName,
            version: result.compilerVersion,
          })}
        </div>
      )}
      {result?.kind === 'verified' && result.tier === 'matches-metadata-only' && (
        <div role="status" className={cx(noticeBoxOk, resultVerifiedStyles)} data-testid="compile-verify-result">
          {t('contractVerify.compile.verifiedMetadataOnly', {
            name: result.contractName,
            version: result.compilerVersion,
          })}
          <div className={auxdataStyles}>
            {t('contractVerify.compile.auxOnChain', {
              value: truncateHex(result.onChainAuxdata),
            })}
          </div>
          <div className={auxdataStyles}>
            {t('contractVerify.compile.auxRecompiled', {
              value: truncateHex(result.compiledAuxdata),
            })}
          </div>
        </div>
      )}
      {result?.kind === 'mismatch' && (
        <div role="alert" className={cx(noticeBoxError, resultMismatchStyles)} data-testid="compile-verify-result">
          {t('contractVerify.compile.mismatchHint', { message: result.text })}
        </div>
      )}
      {result?.kind === 'compile-error' && (
        <div role="alert" className={cx(noticeBoxError, resultErrorListStyles)} data-testid="compile-verify-result">
          {result.errors.length > 0
            ? result.errors.join('\n')
            : t('contractVerify.compile.noErrorDetail')}
        </div>
      )}
      {result?.kind === 'notice' && (
        <div role="status" className={cx(noticeBoxWarn, resultNoticeStyles)} data-testid="compile-verify-result">
          {result.text}
        </div>
      )}
      {result?.kind === 'error' && (
        <div role="alert" className={cx(noticeBoxError, resultMismatchStyles)} data-testid="compile-verify-result">
          {result.text}
        </div>
      )}
    </div>
  );
}
