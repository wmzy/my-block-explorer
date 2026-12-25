import React from 'react';
import { css } from '@linaria/core';
import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';

type Props = {
  functionName: string;
  chainId: number;
  chainName: string;
  error: string;
  onConfigureRpc: () => void;
  onRetry?: () => void;
};

const errorBoxStyles = css`
  background: var(--haze-color-danger-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-danger) 25%, transparent);
  border-radius: 8px;
  padding: 16px;
  margin: 16px 0;

  .error-header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;

    .icon {
      font-size: 20px;
    }

    .title {
      font-weight: 600;
      color: var(--haze-color-danger);
      margin: 0;
    }
  }

  .error-content {
    color: var(--haze-color-danger);
    font-size: 14px;
    line-height: 1.5;
    margin-bottom: 16px;

    .function-name {
      font-weight: 500;
      font-family:
        'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
      background: color-mix(in srgb, var(--haze-color-danger) 15%, transparent);
      padding: 2px 6px;
      border-radius: 4px;
    }

    .chain-info {
      font-weight: 500;
    }
  }

  .error-details {
    background: var(--haze-color-bg);
    border: 1px solid color-mix(in srgb, var(--haze-color-danger) 15%, transparent);
    border-radius: 6px;
    padding: 12px;
    margin: 12px 0;
    font-size: 13px;
    color: var(--haze-color-danger);
    font-family:
      'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
  }

  .suggestions {
    background: var(--haze-color-bg);
    border: 1px solid color-mix(in srgb, var(--haze-color-danger) 15%, transparent);
    border-radius: 6px;
    padding: 12px;
    margin: 12px 0;

    .suggestion-title {
      font-weight: 600;
      color: var(--haze-color-danger);
      margin: 0 0 8px 0;
      font-size: 14px;
    }

    ul {
      margin: 0;
      padding-left: 20px;
      color: var(--haze-color-danger);
      font-size: 13px;

      li {
        margin-bottom: 4px;
      }
    }
  }

  .actions {
    display: flex;
    gap: 12px;
    margin-top: 16px;
  }
`;

const buttonStyles = css`
  padding: 8px 16px;
  border-radius: 6px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  border: none;
  transition: all 0.2s;

  &.primary {
    background: var(--haze-color-danger);
    color: var(--haze-color-text-inverse);

    &:hover {
      background: var(--haze-color-danger-hover);
    }
  }

  &.secondary {
    background: var(--haze-color-bg);
    color: var(--haze-color-danger);
    border: 1px solid color-mix(in srgb, var(--haze-color-danger) 25%, transparent);

    &:hover {
      background: var(--haze-color-danger-subtle);
    }
  }
`;

export default function RpcFunctionError({
  functionName,
  chainId,
  chainName,
  error,
  onConfigureRpc,
  onRetry,
}: Props) {
  useLocale();
  const getSuggestions = (functionName: string) => {
    switch (functionName) {
      case 'getContractCreationInfo':
        return [
          t('contract.rpcError.suggestion.creation.1'),
          t('contract.rpcError.suggestion.creation.2'),
          t('contract.rpcError.suggestion.creation.3'),
          t('contract.rpcError.suggestion.creation.4'),
        ];
      case 'getEvents':
        return [
          t('contract.rpcError.suggestion.events.1'),
          t('contract.rpcError.suggestion.events.2'),
          t('contract.rpcError.suggestion.events.3'),
          t('contract.rpcError.suggestion.events.4'),
        ];
      case 'getStorageAt':
        return [
          t('contract.rpcError.suggestion.storage.1'),
          t('contract.rpcError.suggestion.storage.2'),
          t('contract.rpcError.suggestion.storage.3'),
        ];
      default:
        return [
          t('contract.rpcError.suggestion.default.1'),
          t('contract.rpcError.suggestion.default.2'),
          t('contract.rpcError.suggestion.default.3'),
        ];
    }
  };

  const getFunctionDisplayName = (functionName: string) => {
    switch (functionName) {
      case 'getContractCreationInfo':
        return t('contract.rpcError.fn.getContractCreationInfo');
      case 'getEvents':
        return t('contract.rpcError.fn.getEvents');
      case 'getStorageAt':
        return t('contract.rpcError.fn.getStorageAt');
      default:
        return functionName;
    }
  };

  return (
    <div className={errorBoxStyles}>
      <div className="error-header">
        <span className="icon">⚠️</span>
        <h4 className="title">{t('contract.rpcError.title')}</h4>
      </div>

      <div className="error-content">
        <p>
          {richMessage('contract.rpcError.content', {
            fn: <span className="function-name">{getFunctionDisplayName(functionName)}</span>,
            chain: (
              <span className="chain-info">
                {t('contract.rpcError.chainInfo', { chain: chainName, id: chainId })}
              </span>
            ),
          })}
        </p>
      </div>

      <div className="error-details">
        {t('contract.rpcError.details')}
        {error}
      </div>

      <div className="suggestions">
        <div className="suggestion-title">{t('contract.rpcError.possibleSolutions')}</div>
        <ul>
          {getSuggestions(functionName).map((suggestion, index) => (
            <li key={index}>{suggestion}</li>
          ))}
        </ul>
      </div>

      <div className="actions">
        <button className={`${buttonStyles} primary`} onClick={onConfigureRpc}>
          {t('contract.rpcError.configureRpc', { chain: chainName })}
        </button>
        {onRetry && (
          <button className={`${buttonStyles} secondary`} onClick={onRetry}>
            {t('common.retry')}
          </button>
        )}
      </div>
    </div>
  );
}
