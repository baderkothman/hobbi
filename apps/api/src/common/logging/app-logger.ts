import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { redact } from './redact.js';

const LEVELS: LogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'];

/** Nest's built-in logger (JSON in hosted environments) with every message passed through redaction. */
export class AppLogger extends ConsoleLogger {
  constructor(options: { format: 'json' | 'pretty'; level: LogLevel }) {
    const json = options.format === 'json';
    super({
      json,
      colors: !json,
      logLevels: LEVELS.slice(0, LEVELS.indexOf(options.level) + 1),
    });
  }

  protected override printMessages(
    messages: unknown[],
    context?: string,
    logLevel?: LogLevel,
    writeStreamType?: 'stdout' | 'stderr',
    errorStack?: unknown,
    params?: Record<string, any>,
  ): void {
    super.printMessages(
      messages.map((message) => redact(message)),
      context,
      logLevel,
      writeStreamType,
      typeof errorStack === 'string' ? redact(errorStack) : errorStack,
      params ? (redact(params) as Record<string, any>) : params,
    );
  }
}
