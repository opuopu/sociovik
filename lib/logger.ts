type LogLevel = 'error' | 'warn' | 'info' | 'debug';

const isProduction = process.env.NODE_ENV === 'production';
const isClient = typeof window !== 'undefined';

function format(level: LogLevel, scope: string, message: string, meta?: unknown): string {
  const ts = new Date().toISOString();
  const metaStr = meta != null ? ` ${JSON.stringify(meta)}` : '';
  return `[${ts}] [${level.toUpperCase()}] [${scope}] ${message}${metaStr}`;
}

export const logger = {
  error(scope: string, message: string, meta?: unknown) {
    if (!isProduction || !isClient) console.error(format('error', scope, message, meta));
  },
  warn(scope: string, message: string, meta?: unknown) {
    if (!isProduction) console.warn(format('warn', scope, message, meta));
  },
  info(scope: string, message: string, meta?: unknown) {
    if (!isProduction) console.info(format('info', scope, message, meta));
  },
  debug(scope: string, message: string, meta?: unknown) {
    if (!isProduction) console.debug(format('debug', scope, message, meta));
  },
};
