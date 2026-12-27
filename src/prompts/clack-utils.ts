import type { CANCEL_SYMBOL } from '@clack/prompts';

import {
  cancel,
  isCancel
} from '@clack/prompts';

const cancelState = { wasEscape: false };

export class GoBackError extends Error {
  public constructor() {
    super('Go back');
  }
}

export function assertNotCancelled<T>(value: T | typeof CANCEL_SYMBOL): asserts value is T {
  if (!isCancel(value)) {
    return;
  }

  cancel('Operation cancelled.');
  process.exit(0);
}

export function resetCancelFlag(): void {
  cancelState.wasEscape = false;
}

export function setEscapeCancel(): void {
  cancelState.wasEscape = true;
}

export function throwGoBackOnCancel<T>(value: T | typeof CANCEL_SYMBOL): T {
  if (isCancel(value)) {
    if (cancelState.wasEscape) {
      cancelState.wasEscape = false;
      throw new GoBackError();
    }
    cancel('Operation cancelled.');
    process.exit(0);
  }
  return value;
}
