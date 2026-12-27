import type { SelectOptions } from '@clack/core';
import type { Key } from 'node:readline';

import {
  SelectPrompt,
  settings
} from '@clack/core';
import {
  S_BAR,
  S_BAR_END,
  S_RADIO_ACTIVE,
  S_RADIO_INACTIVE,
  symbol as $symbol
} from '@clack/prompts';
import { styleText } from 'node:util';

import {
  resetCancelFlag,
  setEscapeCancel,
  throwGoBackOnCancel
} from './clack-utils.ts';

interface SelectOption {
  readonly hint?: string;
  readonly label: string;
  readonly value: string;
}

interface SelectParams {
  readonly initialValue?: string;
  readonly message: string;
  readonly options: SelectOption[];
}

export async function select(params: SelectParams): Promise<string> {
  const selectOptions: SelectOptions<SelectOption> = {
    options: params.options,
    render() {
      const hasGuide = settings.withGuide;
      const header = `${hasGuide ? `${styleText('gray', S_BAR)}\n` : ''}${$symbol(this.state)}  ${params.message}\n`;
      const selected = this.options[this.cursor];

      switch (this.state) {
        case 'cancel': {
          const bar = hasGuide ? `${styleText('gray', S_BAR)}  ` : '';
          const label = selected?.label ?? '';
          return `${header}${bar}${styleText(['strikethrough', 'dim'], label)}${hasGuide ? `\n${styleText('gray', S_BAR)}` : ''}`;
        }
        case 'submit': {
          const bar = hasGuide ? `${styleText('gray', S_BAR)}  ` : '';
          const label = selected?.label ?? '';
          return `${header}${bar}${styleText('dim', label)}`;
        }
        default: {
          const bar = hasGuide ? `${styleText('cyan', S_BAR)}  ` : '';
          const barEnd = hasGuide ? styleText('cyan', S_BAR_END) : '';
          const lines = this.options.map((opt, index) => {
            const o = opt;
            const isActive = index === this.cursor;
            const radio = isActive ? styleText('green', S_RADIO_ACTIVE) : styleText('dim', S_RADIO_INACTIVE);
            const label = isActive ? o.label : styleText('dim', o.label);
            const hint = o.hint && isActive ? ` ${styleText('dim', `(${o.hint})`)}` : '';
            return `${radio} ${label}${hint}`;
          });
          return `${header}${lines.map((line) => `${bar}${line}`).join('\n')}\n${barEnd}\n`;
        }
      }
    }
  };

  if (params.initialValue !== undefined) {
    selectOptions.initialValue = params.initialValue;
  }

  const prompt = new SelectPrompt(selectOptions);

  prompt.on('key', (_char: string | undefined, key: Key) => {
    if (key.name === 'escape') {
      setEscapeCancel();
    }
  });

  resetCancelFlag();
  const result = await prompt.prompt();
  return throwGoBackOnCancel(result) ?? '';
}
