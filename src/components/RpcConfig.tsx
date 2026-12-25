import React, { useState, useEffect, useId, useRef, useCallback } from 'react';
import { css, cx } from '@linaria/core';
import { Dialog } from 'haze-ui';
import { TypedLink } from '@native-router/react';
import { useControl, type Control } from 'react-use-control';
import { toast } from 'haze-ui';
import { ApiError } from '../util/apiError';
import { get } from '../util/http';
import { clearAdminToken, hasAdminToken, setAdminToken } from '../util/adminAuth';
import {
  DEFAULT_IPFS_GATEWAY,
  getIpfsGateway,
  normalizeIpfsGateway,
  setIpfsGateway,
} from '@/services/nftMetadata';
import { getChainName } from '../config/chains';
import { parseStrictInteger } from '@/util/validation';
import { errorMessage } from '@/util/errorHandler';
import { getRpcPresets, type RpcPreset } from '../config/rpcPresets';
import {
  getRpcConfigs,
  saveRpcConfig,
  deleteRpcConfig,
  testRpcConnection,
  type RpcConfig,
  type RpcTestResult,
} from '../util/rpcConfigService';
import { parseBackup, planRestore, type RestorePlan } from '@/util/localBackup';
import { readStorageItem } from '@/util/storageAccess';
import { requestLocale, t, tPlural, useLocale, type Locale } from '@/i18n';
import { richMessage } from '@/i18n/rich';
import {
  collectBackupParts,
  executeRestore,
  exportBackupFile,
  type RestoreReport,
} from '@/services/backupRestore';

const dialogContent = css`
  width: 90%;
  max-width: 500px;
  max-height: 80vh;
  overflow-y: auto;
`;

const headerStyles = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--haze-color-border);

  h2 {
    margin: 0;
    color: var(--haze-color-text);
    font-size: 18px;
  }

  button {
    background: none;
    border: none;
    font-size: 24px;
    cursor: pointer;
    color: var(--haze-color-text-muted);
    padding: 0;
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;

    &:hover {
      background: var(--haze-color-bg-muted);
    }
  }
`;

const sectionStyles = css`
  margin-bottom: 24px;

  h3 {
    margin: 0 0 12px 0;
    font-size: 16px;
    color: var(--haze-color-text);
  }

  p {
    margin: 0 0 16px 0;
    color: var(--haze-color-text-muted);
    font-size: 14px;
    line-height: 1.5;
  }
`;

const currentConfigStyles = css`
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;

  .status {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;

    &.default {
      color: var(--haze-color-text-secondary);
    }

    &.custom {
      color: var(--haze-color-success);
    }
  }

  .url {
    font-family: monospace;
    font-size: 13px;
    color: var(--haze-color-text-secondary);
    background: var(--haze-color-bg);
    padding: 8px;
    border-radius: 4px;
    border: 1px solid var(--haze-color-border);
    margin-bottom: 8px;
  }

  .actions {
    display: flex;
    gap: 8px;
  }
`;

const presetStyles = css`
  .preset-item {
    border: 1px solid var(--haze-color-border);
    border-radius: 8px;
    padding: 16px;
    margin-bottom: 12px;
    cursor: pointer;
    transition: all 0.2s;

    &:hover {
      border-color: var(--haze-color-primary);
      background: var(--haze-color-primary-subtle);
    }

    .preset-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;

      .preset-name {
        font-weight: 500;
        color: var(--haze-color-text);
      }

      .preset-provider {
        font-size: 12px;
        color: var(--haze-color-text-secondary);
        background: var(--haze-color-bg-muted);
        padding: 2px 8px;
        border-radius: 12px;
      }
    }

    .preset-url {
      font-family: monospace;
      font-size: 13px;
      color: var(--haze-color-text-secondary);
      margin-bottom: 4px;
    }

    .preset-description {
      font-size: 12px;
      color: var(--haze-color-text-secondary);
    }
  }
`;

const customFormStyles = css`
  .form-group {
    margin-bottom: 16px;

    label {
      display: block;
      margin-bottom: 6px;
      font-weight: 500;
      color: var(--haze-color-text);
      font-size: 14px;
    }

    input,
    select {
      width: 100%;
      padding: 10px 12px;
      border: 1px solid var(--haze-color-border);
      border-radius: 6px;
      font-size: 14px;
      background: var(--haze-color-bg);
      color: var(--haze-color-text);

      &:focus {
        outline: none;
        border-color: var(--haze-color-primary);
        box-shadow: 0 0 0 2px var(--haze-color-focus-ring);
      }
    }
  }
`;

const buttonStyles = css`
  .btn {
    padding: 10px 16px;
    border: none;
    border-radius: 6px;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.2s;

    &.primary {
      background: var(--haze-color-primary);
      color: var(--haze-color-text-inverse);

      &:hover {
        background: var(--haze-color-primary-hover);
      }

      &:disabled {
        background: var(--haze-color-text-secondary);
        cursor: not-allowed;
      }
    }

    &.secondary {
      background: var(--haze-color-text-secondary);
      color: var(--haze-color-text-inverse);

      &:hover {
        background: var(--haze-color-text-muted);
      }
    }

    &.danger {
      background: var(--haze-color-danger);
      color: var(--haze-color-text-inverse);

      &:hover {
        background: var(--haze-color-danger-hover);
      }
    }

    &.small {
      padding: 6px 12px;
      font-size: 12px;
    }
  }

  .btn-group {
    display: flex;
    gap: 8px;
    margin-top: 16px;
  }
`;

const adminNoticeStyles = css`
  background: var(--haze-color-warning-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-warning) 25%, transparent);
  color: var(--haze-color-warning);
  border-radius: 6px;
  padding: 10px 12px;
  font-size: 13px;
  line-height: 1.5;
  margin-bottom: 12px;
`;

const globalEffectHintStyles = css`
  background: var(--haze-color-warning-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-warning) 25%, transparent);
  color: var(--haze-color-warning);
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.5;
  margin-top: 8px;
`;

const backupPanelStyles = css`
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 8px;
  padding: 12px 14px;
  margin-top: 12px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--haze-color-text-secondary);

  strong {
    display: block;
    margin-bottom: 6px;
    color: var(--haze-color-text);
  }

  ul {
    margin: 0;
    padding-left: 18px;
  }

  li {
    margin-bottom: 4px;
  }

  .note {
    margin-top: 6px;
    color: var(--haze-color-warning);
  }
`;

const coverageFooterStyles = css`
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--haze-color-border);
  text-align: center;
  font-size: 13px;

  a {
    color: var(--haze-color-text-secondary);

    &:hover {
      color: var(--haze-color-primary);
      text-decoration: underline;
    }
  }
`;

const configNameStyles = css`
  margin-bottom: 8px;
`;

const configNameLabelStyles = css`
  font-weight: 500;
  margin-bottom: 4px;
`;

const configRangeNoteStyles = css`
  font-size: 12px;
  color: var(--haze-color-text-secondary);
  margin-top: 4px;
`;

const testBannerStyles = css`
  padding: 12px;
  border-radius: 6px;
  margin-bottom: 16px;
  font-size: 14px;
`;

const testBannerOkStyles = css`
  background: var(--haze-color-success-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-success) 25%, transparent);
  color: var(--haze-color-success);
`;

const testBannerErrorStyles = css`
  background: var(--haze-color-danger-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-danger) 25%, transparent);
  color: var(--haze-color-danger);
`;

const testBannerTitleStyles = css`
  margin-bottom: 8px;
`;

const testBannerDetailStyles = css`
  font-size: 12px;
  line-height: 1.4;
`;

const testBannerErrorTextStyles = css`
  font-size: 12px;
  color: var(--haze-color-danger);
`;

const testBannerCmdStyles = css`
  font-size: 11px;
  margin-top: 8px;
  font-family: monospace;
  background: color-mix(in srgb, var(--haze-color-text) 8%, transparent);
  padding: 4px;
  border-radius: 3px;
`;

const fieldHintStyles = css`
  font-size: 12px;
  color: var(--haze-color-text-secondary);
  margin-top: 4px;
`;

type Props = {
  open?: Control<boolean>;
  onClose?: () => void;
  chainId: number;
  onConfigSaved?: () => void;
};

function describeStoragePlan(plan: RestorePlan): string {
  const summary = t('rpcConfig.backup.planStorage', { count: plan.storageWrites.length });
  const overwrites = plan.storageWrites.filter(write => write.overwrites).length;
  return overwrites > 0
    ? t('rpcConfig.backup.planStorageOverwrites', { plan: summary, overwrites })
    : summary;
}

function summarizeStorageRestore(report: RestoreReport): string {
  const { written, failures } = report.storage;
  const summary =
    failures.length > 0
      ? t('rpcConfig.backup.reportStorageWithFailures', { written, failed: failures.length })
      : t('rpcConfig.backup.reportStorage', { written });
  return written > 0 ? t('rpcConfig.backup.reportStorageWithReload', { summary }) : summary;
}

export default function RpcConfig({ open, onClose, chainId, onConfigSaved }: Props) {
  const [isOpen, setOpen, isOpenControl] = useControl(open, false);

  const handleClose = () => {
    setOpen(false);
    onClose?.();
  };

  const [currentConfig, setCurrentConfig] = useState<RpcConfig | null>(null);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customMaxEventRange, setCustomMaxEventRange] = useState('');
  const [loading, setLoading] = useState(false);
  const [testResult, setTestResult] = useState<RpcTestResult | null>(null);

  const [adminTokenInput, setAdminTokenInput] = useState('');
  const [adminTokenStored, setAdminTokenStored] = useState(() => hasAdminToken());
  const [saveForbidden, setSaveForbidden] = useState(false);

  const [ipfsGatewayInput, setIpfsGatewayInput] = useState(() => getIpfsGateway());
  const [ipfsGatewayStored, setIpfsGatewayStored] = useState(() => getIpfsGateway());

  const locale = useLocale();

  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<RestorePlan | null>(null);
  const [pendingRestoreNotes, setPendingRestoreNotes] = useState<string[]>([]);
  const [restoreReport, setRestoreReport] = useState<RestoreReport | null>(null);
  const [restoring, setRestoring] = useState(false);

  const chainName = getChainName(chainId);
  const presets = getRpcPresets(chainId);
  const adminTokenInputId = useId();
  const customFormId = useId();
  const ipfsGatewayInputId = useId();
  const languageSelectId = useId();

  const loadCurrentConfig = useCallback(async () => {
    try {
      const configs = await getRpcConfigs();
      const chainConfig = configs.find(c => c.chainId === chainId);
      setCurrentConfig(chainConfig ?? null);
    } catch (error) {
      console.error('Failed to load current config:', error);
      setCurrentConfig(null);
    }
  }, [chainId]);

  useEffect(() => {
    if (isOpen) {
      loadCurrentConfig();
    }
  }, [isOpen, loadCurrentConfig]);

  const handleSaveAdminToken = async () => {
    const token = adminTokenInput.trim();
    if (!token) return;

    setAdminToken(token);
    setAdminTokenStored(true);
    setAdminTokenInput('');
    setSaveForbidden(false);

    try {
      await get('/api/sql/tables');
      toast.success(t('rpcConfig.adminToken.toastSaved'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        toast.danger(t('rpcConfig.adminToken.toastRejected'));
      } else {
        toast.danger(
          error instanceof ApiError ? error.message : t('rpcConfig.adminToken.toastVerifyFailed'),
        );
      }
    }

    await loadCurrentConfig();
  };

  const handleClearAdminToken = async () => {
    clearAdminToken();
    setAdminTokenStored(false);
    setAdminTokenInput('');
    setSaveForbidden(false);
    toast.success(t('rpcConfig.adminToken.toastCleared'));
    await loadCurrentConfig();
  };

  const handleSaveIpfsGateway = () => {
    const gateway = normalizeIpfsGateway(ipfsGatewayInput);
    if (!gateway) return;
    setIpfsGateway(gateway);
    setIpfsGatewayInput(gateway);
    setIpfsGatewayStored(gateway);
    toast.success(t('rpcConfig.ipfs.toastSaved'));
  };

  const handleResetIpfsGateway = () => {
    setIpfsGateway('');
    setIpfsGatewayStored(DEFAULT_IPFS_GATEWAY);
    setIpfsGatewayInput(DEFAULT_IPFS_GATEWAY);
    toast.success(t('rpcConfig.ipfs.toastReset', { gateway: DEFAULT_IPFS_GATEWAY }));
  };

  const handleExportBackup = async () => {
    setBackupBusy(true);
    setBackupMessage(null);
    try {
      const parts = await collectBackupParts();
      exportBackupFile(parts);
      if (parts.notes && parts.notes.length > 0) {
        toast.success(
          t('rpcConfig.backup.toastExportedWithNotes', { notes: parts.notes.join('\n') }),
        );
      } else {
        toast.success(t('rpcConfig.backup.toastExported'));
      }
    } catch (error) {
      console.error('Backup export failed:', error);
      toast.danger(t('rpcConfig.backup.toastExportFailed'));
    } finally {
      setBackupBusy(false);
    }
  };

  const handleBackupFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files !== null ? input.files[0] : undefined;
    input.value = '';
    if (file === undefined) return;

    setBackupMessage(null);
    setPendingRestore(null);
    setPendingRestoreNotes([]);
    setRestoreReport(null);

    let text: string;
    try {
      text = await file.text();
    } catch {
      setBackupMessage(t('rpcConfig.backup.messageFileUnreadable'));
      return;
    }
    const parsed = parseBackup(text);
    if (!parsed.ok) {
      setBackupMessage(parsed.error.message);
      return;
    }
    setPendingRestoreNotes(parsed.file.notes ?? []);
    setPendingRestore(
      planRestore(parsed.file, key => readStorageItem(key)),
    );
  };

  const handleExecuteRestore = async () => {
    if (pendingRestore === null || restoring) return;
    setRestoring(true);
    try {
      const report = await executeRestore(pendingRestore);
      setRestoreReport(report);
      setPendingRestore(null);
      setPendingRestoreNotes([]);
    } catch (error) {
      console.error('Restore failed:', error);
      setBackupMessage(errorMessage(error, t('rpcConfig.backup.messageRestoreFailed')));
    } finally {
      setRestoring(false);
    }
  };

  const handlePresetSelect = async (preset: RpcPreset) => {
    if (preset.url.includes('YOUR_')) {
      setCustomName(preset.name);
      setCustomUrl(preset.url);
      setShowCustomForm(true);
      return;
    }

    await handleSaveConfig(preset.name, preset.url);
  };

  const handleSaveConfig = async (name: string, url: string, maxEventRange?: number) => {
    setLoading(true);
    setTestResult(null);

    try {
      const result = await testRpcConnection(url, chainId);
      setTestResult(result);

      if (result.status === 'failed') {
        toast.danger(t('rpcConfig.custom.toastTestFailed', { error: String(result.error), url }));
        return;
      }

      if (result.detectedChainId && result.detectedChainId !== chainId) {
        toast.danger(
          t('rpcConfig.custom.toastChainMismatch', {
            expected: chainId,
            actual: result.detectedChainId,
          }),
        );
        return;
      }

      if (!result.supportsHistory) {
        // eslint-disable-next-line no-alert
        const confirmContinue = window.confirm(t('rpcConfig.custom.confirmNoHistory'));
        if (!confirmContinue) {
          return;
        }
      }

      const finalMaxEventRange = maxEventRange ?? result.maxEventRange;
      if (finalMaxEventRange && finalMaxEventRange > 10000) {
        // eslint-disable-next-line no-alert
        const confirmRange = window.confirm(
          t('rpcConfig.custom.confirmLargeRange', { count: finalMaxEventRange }),
        );
        if (!confirmRange) {
          return;
        }
      }

      await saveRpcConfig({
        chainId,
        name,
        url,
        maxEventRange: finalMaxEventRange,
      });
      setSaveForbidden(false);

      await loadCurrentConfig();
      onConfigSaved?.();
      setShowCustomForm(false);
      setCustomName('');
      setCustomUrl('');
      setCustomMaxEventRange('');

      toast.success(t('rpcConfig.custom.toastSaved'));
    } catch (error) {
      console.error('Failed to save config:', error);
      if (error instanceof ApiError && error.status === 403) {
        setSaveForbidden(true);
      }
      if (error instanceof ApiError && error.status === 0) {
        toast.danger(error.message);
      } else {
        toast.danger(
          error instanceof ApiError && error.status === 403 && error.message
            ? error.message
            : t('rpcConfig.custom.toastSaveFailed'),
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveConfig = async () => {
    /* eslint-disable no-alert */
    const confirmed = window.confirm(t('rpcConfig.status.confirmRemove'));
    /* eslint-enable no-alert */
    if (!confirmed) {
      return;
    }

    try {
      await deleteRpcConfig(chainId);
      setSaveForbidden(false);
      await loadCurrentConfig();
      onConfigSaved?.();
      toast.success(t('rpcConfig.status.toastReverted'));
    } catch (error) {
      console.error('Failed to remove config:', error);
      if (error instanceof ApiError && error.status === 403) {
        setSaveForbidden(true);
      }
      toast.danger(
        error instanceof ApiError && error.status === 403 && error.message
          ? error.message
          : t('rpcConfig.status.toastRemoveFailed'),
      );
    }
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (customName.trim() && customUrl.trim()) {
      const trimmedRange = customMaxEventRange.trim();
      const maxEventRange =
        trimmedRange === '' ? undefined : (parseStrictInteger(trimmedRange) ?? undefined);
      handleSaveConfig(customName.trim(), customUrl.trim(), maxEventRange);
    }
  };

  if (!isOpen) return null;

  return (
    <Dialog open={isOpenControl} onClose={handleClose} className={dialogContent}>
      <div className={headerStyles}>
        <h2>{t('rpcConfig.title', { chainName })}</h2>
        <button onClick={handleClose}>×</button>
      </div>

      <div className={sectionStyles}>
        <h3>{t('rpcConfig.status.heading')}</h3>
        <div className={currentConfigStyles}>
          {currentConfig ? (
            <>
              <div className="status custom">{t('rpcConfig.status.usingCustom')}</div>
              <div className={configNameStyles}>
                <div className={configNameLabelStyles}>{currentConfig.name}</div>
                <div className="url">{currentConfig.url}</div>
                {currentConfig.maxEventRange && (
                  <div className={configRangeNoteStyles}>
                    {t('rpcConfig.status.eventRange', { count: currentConfig.maxEventRange })}
                  </div>
                )}
              </div>
              <div className="actions">
                <button className="btn danger small" onClick={handleRemoveConfig}>
                  {t('rpcConfig.status.revert')}
                </button>
              </div>
            </>
          ) : (
            <div className="status default">{t('rpcConfig.status.usingDefault')}</div>
          )}
        </div>
      </div>

      {!showCustomForm && (
        <>
          {presets.length > 0 && (
            <div className={sectionStyles}>
              <h3>{t('rpcConfig.recommended.heading')}</h3>
              <p>{t('rpcConfig.recommended.description')}</p>
              <div className={presetStyles}>
                {presets.map((preset, index) => (
                  <div
                    key={index}
                    className="preset-item"
                    onClick={() => handlePresetSelect(preset)}
                  >
                    <div className="preset-header">
                      <div className="preset-name">{preset.name}</div>
                      <div className="preset-provider">{preset.provider}</div>
                    </div>
                    <div className="preset-url">{preset.url}</div>
                    {preset.description && (
                      <div className="preset-description">{preset.description}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className={sectionStyles}>
            <h3>{t('rpcConfig.custom.heading')}</h3>
            <p>{t('rpcConfig.custom.description')}</p>
            <div className={buttonStyles}>
              <button className="btn secondary" onClick={() => setShowCustomForm(true)}>
                {t('rpcConfig.custom.add')}
              </button>
            </div>
            <div className={globalEffectHintStyles}>{t('rpcConfig.custom.globalEffectHint')}</div>
          </div>
        </>
      )}

      {showCustomForm && (
        <div className={sectionStyles}>
          <h3>{t('rpcConfig.custom.formHeading')}</h3>
          <div className={globalEffectHintStyles}>{t('rpcConfig.custom.globalEffectHint')}</div>
          <form onSubmit={handleCustomSubmit} className={customFormStyles}>
            <div className="form-group">
              <label htmlFor={`${customFormId}-name`}>{t('rpcConfig.custom.nameLabel')}</label>
              <input
                id={`${customFormId}-name`}
                type="text"
                value={customName}
                onChange={e => setCustomName(e.target.value)}
                placeholder={t('rpcConfig.custom.namePlaceholder')}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor={`${customFormId}-url`}>{t('rpcConfig.custom.urlLabel')}</label>
              <input
                id={`${customFormId}-url`}
                type="url"
                value={customUrl}
                onChange={e => setCustomUrl(e.target.value)}
                placeholder={t('rpcConfig.custom.urlPlaceholder')}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor={`${customFormId}-max-range`}>
                {t('rpcConfig.custom.maxRangeLabel')}
              </label>
              <input
                id={`${customFormId}-max-range`}
                type="number"
                value={customMaxEventRange}
                onChange={e => setCustomMaxEventRange(e.target.value)}
                placeholder={t('rpcConfig.custom.maxRangePlaceholder')}
                min="100"
                max="50000"
              />
              <div className={fieldHintStyles}>{t('rpcConfig.custom.maxRangeHint')}</div>
            </div>

            {testResult && (
              <div
                className={cx(
                  testBannerStyles,
                  testResult.status === 'success' ? testBannerOkStyles : testBannerErrorStyles,
                )}
              >
                {testResult.status === 'success' ? (
                  <div>
                    <div className={testBannerTitleStyles}>
                      {richMessage('rpcConfig.test.success', {
                        state: <strong>{t('rpcConfig.test.successState')}</strong>,
                        latency: testResult.latency,
                      })}
                    </div>
                    <div className={testBannerDetailStyles}>
                      {testResult.detectedChainId && (
                        <div>
                          {t('rpcConfig.test.chainId', {
                            id: testResult.detectedChainId,
                            mark: testResult.detectedChainId === chainId ? '✅' : '❌',
                          })}
                        </div>
                      )}
                      <div>
                        {t('rpcConfig.test.history', {
                          status: t(
                            testResult.supportsHistory
                              ? 'rpcConfig.test.historySupported'
                              : 'rpcConfig.test.historyUnsupported',
                          ),
                        })}
                      </div>
                      {testResult.maxEventRange && (
                        <div>
                          {t('rpcConfig.test.recommendedRange', {
                            count: testResult.maxEventRange,
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className={testBannerTitleStyles}>
                      ❌ <strong>{t('rpcConfig.test.failed')}</strong>
                    </div>
                    <div className={testBannerErrorTextStyles}>{testResult.error}</div>
                    <div className={testBannerCmdStyles}>
                      {richMessage('rpcConfig.test.verifyCommands', {
                        br: <br />,
                        url: customUrl,
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className={`${buttonStyles} btn-group`}>
              <button type="submit" className="btn primary" disabled={loading}>
                {loading ? t('rpcConfig.custom.submitting') : t('rpcConfig.custom.submit')}
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  setShowCustomForm(false);
                  setCustomName('');
                  setCustomUrl('');
                  setCustomMaxEventRange('');
                  setTestResult(null);
                }}
              >
                {t('rpcConfig.action.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}
      <div className={sectionStyles}>
        <h3>{t('rpcConfig.adminToken.heading')}</h3>
        {saveForbidden && (
          <div className={adminNoticeStyles}>{t('rpcConfig.adminToken.forbiddenNotice')}</div>
        )}
        <div className={customFormStyles}>
          <div className="form-group">
            <label htmlFor={adminTokenInputId}>{t('rpcConfig.adminToken.label')}</label>
            <input
              id={adminTokenInputId}
              type="password"
              value={adminTokenInput}
              onChange={e => setAdminTokenInput(e.target.value)}
              placeholder={t('rpcConfig.adminToken.placeholder')}
              autoComplete="off"
            />
          </div>
        </div>
        <div className={`${buttonStyles} btn-group`}>
          <button
            type="button"
            className="btn primary small"
            onClick={handleSaveAdminToken}
            disabled={!adminTokenInput.trim()}
          >
            {t('rpcConfig.adminToken.save')}
          </button>
          <button
            type="button"
            className="btn secondary small"
            onClick={handleClearAdminToken}
            disabled={!adminTokenStored}
          >
            {t('rpcConfig.adminToken.clear')}
          </button>
        </div>
      </div>
      <div className={sectionStyles}>
        <h3>{t('rpcConfig.ipfs.heading')}</h3>
        <p>{richMessage('rpcConfig.ipfs.description', { scheme: <code>ipfs://</code> })}</p>
        <div className={customFormStyles}>
          <div className="form-group">
            <label htmlFor={ipfsGatewayInputId}>{t('rpcConfig.ipfs.label')}</label>
            <input
              id={ipfsGatewayInputId}
              type="text"
              value={ipfsGatewayInput}
              onChange={e => setIpfsGatewayInput(e.target.value)}
              placeholder={DEFAULT_IPFS_GATEWAY}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        </div>
        <div className={`${buttonStyles} btn-group`}>
          <button
            type="button"
            className="btn primary small"
            onClick={handleSaveIpfsGateway}
            disabled={
              !ipfsGatewayInput.trim() ||
              normalizeIpfsGateway(ipfsGatewayInput) === ipfsGatewayStored
            }
          >
            {t('rpcConfig.ipfs.save')}
          </button>
          <button
            type="button"
            className="btn secondary small"
            onClick={handleResetIpfsGateway}
            disabled={ipfsGatewayStored === DEFAULT_IPFS_GATEWAY}
          >
            {t('rpcConfig.ipfs.reset')}
          </button>
        </div>
      </div>
      <div className={sectionStyles}>
        <h3>{t('settings.language.label')}</h3>
        <p>{t('settings.language.description')}</p>
        <div className={customFormStyles}>
          <div className="form-group">
            <label htmlFor={languageSelectId}>{t('settings.language.selectLabel')}</label>
            <select
              id={languageSelectId}
              data-testid="settings-language-select"
              value={locale}
              onChange={event => {
                void requestLocale(event.target.value as Locale).catch(() => {
                  toast.danger(t('settings.language.loadFailed'));
                });
              }}
            >
              <option value="en">{t('settings.language.en')}</option>
              <option value="zh-CN">{t('settings.language.zhCN')}</option>
            </select>
          </div>
        </div>
      </div>
      <div className={sectionStyles}>
        <h3>{t('rpcConfig.backup.heading')}</h3>
        <p>{t('rpcConfig.backup.description')}</p>
        <div className={`${buttonStyles} btn-group`}>
          <button
            type="button"
            className="btn primary small"
            onClick={handleExportBackup}
            disabled={backupBusy}
          >
            {backupBusy ? t('rpcConfig.backup.exporting') : t('rpcConfig.backup.export')}
          </button>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => backupFileInputRef.current?.click()}
            disabled={restoring}
          >
            {t('rpcConfig.backup.restoreFromFile')}
          </button>
        </div>
        <input
          ref={backupFileInputRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={handleBackupFileChosen}
        />
        {backupMessage !== null && (
          <div className={backupPanelStyles} data-testid="backup-message">
            <strong>{t('rpcConfig.backup.fileNotAccepted')}</strong>
            <div>{backupMessage}</div>
          </div>
        )}
        {pendingRestore !== null && (
          <div className={backupPanelStyles} data-testid="restore-confirm">
            <strong>{t('rpcConfig.backup.restoreTitle')}</strong>
            <ul>
              <li>{t('rpcConfig.backup.planLabels', { count: pendingRestore.labelPuts.length })}</li>
              <li>{t('rpcConfig.backup.planChains', { count: pendingRestore.chainPosts.length })}</li>
              <li>
                {t('rpcConfig.backup.planRpc', { count: pendingRestore.rpcConfigPosts.length })}
              </li>
              <li>{describeStoragePlan(pendingRestore)}</li>
            </ul>
            {pendingRestore.labelPuts.length === 0 &&
              pendingRestore.chainPosts.length === 0 &&
              pendingRestore.rpcConfigPosts.length === 0 &&
              pendingRestore.storageWrites.length === 0 && (
              <div className="note">{t('rpcConfig.backup.nothingToChange')}</div>
            )}
            {pendingRestoreNotes.map(noteLine => (
              <div className="note" key={noteLine}>
                ℹ️ {noteLine}
              </div>
            ))}
            <div className={`${buttonStyles} btn-group`}>
              <button
                type="button"
                className="btn primary small"
                onClick={handleExecuteRestore}
                disabled={
                  restoring ||
                  (pendingRestore.labelPuts.length === 0 &&
                    pendingRestore.chainPosts.length === 0 &&
                    pendingRestore.rpcConfigPosts.length === 0 &&
                    pendingRestore.storageWrites.length === 0)
                }
              >
                {restoring ? t('rpcConfig.backup.restoring') : t('rpcConfig.backup.restoreNow')}
              </button>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => {
                  setPendingRestore(null);
                  setPendingRestoreNotes([]);
                }}
                disabled={restoring}
              >
                {t('rpcConfig.action.cancel')}
              </button>
            </div>
          </div>
        )}
        {restoreReport !== null && (
          <div className={backupPanelStyles} data-testid="restore-report">
            <strong>{t('rpcConfig.backup.summaryTitle')}</strong>
            <ul>
              <li>{summarizeStorageRestore(restoreReport)}</li>
              {restoreReport.storage.failures.map(failure => (
                <li key={failure.key}>
                  ⚠️ {failure.key}: {failure.message}
                </li>
              ))}
              <li>
                {t('rpcConfig.backup.reportLabels', {
                  restored: restoreReport.labels.restored,
                  attempted: restoreReport.labels.attempted,
                })}
              </li>
              {restoreReport.labels.adminDenied && (
                <li>{t('rpcConfig.backup.reportLabelsAdminDenied')}</li>
              )}
              {restoreReport.labels.failures.map(failure => (
                <li key={failure.address}>
                  ⚠️ {failure.address}: {failure.message}
                </li>
              ))}
              {restoreReport.legacyWatchlistSkipped > 0 && (
                <li>
                  {tPlural(
                    'rpcConfig.backup.reportLegacyWatchlist',
                    restoreReport.legacyWatchlistSkipped,
                  )}
                </li>
              )}
              <li>
                {t('rpcConfig.backup.reportChains', {
                  registered: restoreReport.chains.registered,
                  attempted: restoreReport.chains.attempted,
                })}
              </li>
              {restoreReport.chains.adminDenied && (
                <li>{t('rpcConfig.backup.reportChainsAdminDenied')}</li>
              )}
              {restoreReport.chains.failures.map(failure => (
                <li key={failure.name}>
                  ⚠️ {failure.name}: {failure.message}
                </li>
              ))}
              <li>
                {t('rpcConfig.backup.reportRpc', {
                  restored: restoreReport.rpcConfigs.restored,
                  attempted: restoreReport.rpcConfigs.attempted,
                })}
              </li>
              {restoreReport.rpcConfigs.adminDenied && (
                <li>{t('rpcConfig.backup.reportRpcAdminDenied')}</li>
              )}
              {restoreReport.rpcConfigs.failures.map(failure => (
                <li key={failure.name}>
                  ⚠️ {failure.name}: {failure.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className={coverageFooterStyles}>
        <TypedLink to="/about/coverage" onClick={handleClose}>
          {t('rpcConfig.coverageLegendLink')}
        </TypedLink>
      </div>
    </Dialog>
  );
}
