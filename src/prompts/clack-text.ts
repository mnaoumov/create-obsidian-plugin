import type { TextOptions } from '@clack/core';
import type { Key } from 'node:readline';

import {
  settings,
  TextPrompt
} from '@clack/core';
import {
  S_BAR,
  S_BAR_END,
  symbol as $symbol
} from '@clack/prompts';
import { styleText } from 'node:util';

import {
  resetCancelFlag,
  setEscapeCancel,
  throwGoBackOnCancel
} from './clack-utils.ts';

interface TextParams {
  readonly defaultValue?: string | undefined;
  readonly message: string;
  readonly placeholder?: string | undefined;
  // eslint-disable-next-line typescript-dev-toolkit/no-undefined-return-type -- Mirrors clack's `TextOptions.validate`, which returns `undefined` for a valid value.
  readonly validate?: ((value: string | undefined) => Error | string | undefined) | undefined;
}

class TextPromptWithCompletion extends TextPrompt {
  private readonly completionValue: string;

  public constructor(options: TextOptions) {
    super(options);
    this.completionValue = options.defaultValue ?? options.placeholder ?? '';
  }

  protected override _isActionKey(char: string | undefined, key: Key): boolean {
    if (this.shouldComplete(key)) {
      this._clearUserInput();
      this._setUserInput(this.completionValue, true);
      return false;
    }
    return super._isActionKey(char, key);
  }

  private shouldComplete(key: Key): boolean {
    return !(this.userInput || !this.completionValue) && (key.name === 'tab' || key.name === 'right' || key.name === 'end');
  }
}

export async function text(params: TextParams): Promise<string> {
  const textOptions: TextOptions = {
    render() {
      const hasGuide = settings.withGuide;
      const header = `${hasGuide ? `${styleText('gray', S_BAR)}\n` : ''}${$symbol(this.state)}  ${params.message}\n`;
      const placeholderDisplay = params.placeholder
        ? styleText('inverse', params.placeholder[0] ?? '') + styleText('dim', params.placeholder.slice(1))
        : styleText(['inverse', 'hidden'], '_');
      const input = this.userInput ? this.userInputWithCursor : placeholderDisplay;
      const value = this.value ?? '';

      switch (this.state) {
        case 'cancel': {
          const strikeValue = value ? `  ${styleText(['strikethrough', 'dim'], value)}` : '';
          const bar = hasGuide ? styleText('gray', S_BAR) : '';
          return `${header}${bar}${strikeValue}${value.trim() ? `\n${bar}` : ''}`;
        }
        case 'error': {
          const errorMessage = this.error ? `  ${styleText('yellow', this.error)}` : '';
          const bar = hasGuide ? `${styleText('yellow', S_BAR)}  ` : '';
          const barEnd = hasGuide ? styleText('yellow', S_BAR_END) : '';
          return `${header.trim()}\n${bar}${input}\n${barEnd}${errorMessage}\n`;
        }
        case 'submit': {
          const dimValue = value ? `  ${styleText('dim', value)}` : '';
          const bar = hasGuide ? styleText('gray', S_BAR) : '';
          return `${header}${bar}${dimValue}`;
        }
        default: {
          const bar = hasGuide ? `${styleText('cyan', S_BAR)}  ` : '';
          const barEnd = hasGuide ? styleText('cyan', S_BAR_END) : '';
          return `${header}${bar}${input}\n${barEnd}\n`;
        }
      }
    },
    validate: params.validate
  };

  if (params.defaultValue !== undefined) {
    textOptions.defaultValue = params.defaultValue;
  }
  if (params.placeholder !== undefined) {
    textOptions.placeholder = params.placeholder;
  }

  const prompt = new TextPromptWithCompletion(textOptions);
  prompt.on('key', (_char, key) => {
    if (key.name === 'escape') {
      setEscapeCancel();
    }
  });
  resetCancelFlag();
  const result = await prompt.prompt();
  return throwGoBackOnCancel(result) ?? '';
}
