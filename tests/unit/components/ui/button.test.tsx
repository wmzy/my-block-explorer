import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Button, spinnerBase } from '@/components/ui/Button';

const spansWithSpinnerBase = (button: HTMLElement): HTMLElement[] =>
  Array.from(button.querySelectorAll('span')).filter(el =>
    (el.getAttribute('class') ?? '').split(/\s+/).includes(spinnerBase),
  );

describe('Button loading spinner', () => {
  it('renders the shared border-spinner base next to the label while loading', () => {
    render(<Button loading>Confirm</Button>);

    const button = screen.getByRole('button', { name: /Confirm/ });
    expect(button).toBeDisabled();
    expect(spansWithSpinnerBase(button)).toHaveLength(1);
  });

  it('renders no spinner span when idle', () => {
    render(<Button>Confirm</Button>);

    const button = screen.getByRole('button', { name: /Confirm/ });
    expect(button).toBeEnabled();
    expect(spansWithSpinnerBase(button)).toHaveLength(0);
  });
});
