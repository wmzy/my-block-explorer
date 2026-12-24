import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';
import { cx } from '@linaria/core';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { noticeBoxError, noticeBoxOk } from '@/views/Contract/styles';
import {
  cardHeader,
  cardHeading,
  cardSlot,
  feedback,
  field,
  fieldLabel,
  input,
  muted,
  stacked,
  textarea,
} from './styles';
import type { DevAction } from './useDevAction';

type DevCardProps = {
  testId: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
};

// One console card. The test id sits on the section because Card forwards only className.
export function DevCard({ testId, title, description, actions, children }: DevCardProps) {
  return (
    <section data-testid={testId} className={cardSlot}>
      <Card>
        <CardHeader className={cardHeader}>
          <div className={cardHeading}>
            <CardTitle as="h2">{title}</CardTitle>
            {description !== undefined && <CardDescription>{description}</CardDescription>}
          </div>
          {actions !== undefined && actions}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </section>
  );
}

type FieldProps = { label: string; hint?: string };

type DevFieldProps = FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'className'>;

export function DevField({ label, hint, ...inputProps }: DevFieldProps) {
  return (
    <label className={field}>
      <span className={fieldLabel}>{label}</span>
      <input type="text" {...inputProps} className={input} />
      {hint !== undefined && <span className={muted}>{hint}</span>}
    </label>
  );
}

type DevTextAreaProps = FieldProps & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'>;

export function DevTextArea({ label, hint, ...textareaProps }: DevTextAreaProps) {
  return (
    <label className={field}>
      <span className={fieldLabel}>{label}</span>
      <textarea {...textareaProps} className={textarea} />
      {hint !== undefined && <span className={muted}>{hint}</span>}
    </label>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <div role="alert" data-testid="dev-form-error" className={cx(noticeBoxError, feedback)}>
      {message}
    </div>
  );
}

type ActionFeedbackProps = {
  action: DevAction;
  resultTestId: string;
  errorTestId: string;
};

export function ActionFeedback({ action, resultTestId, errorTestId }: ActionFeedbackProps) {
  if (action.result === null && action.error === null) return null;
  return (
    <div className={stacked}>
      {action.result !== null && (
        <div role="status" data-testid={resultTestId} className={cx(noticeBoxOk, feedback)}>
          {action.result}
        </div>
      )}
      {action.error !== null && (
        <div role="alert" data-testid={errorTestId} className={cx(noticeBoxError, feedback)}>
          {action.error}
        </div>
      )}
    </div>
  );
}
