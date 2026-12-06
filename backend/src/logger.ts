import "dotenv/config";
import { createRequire } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pino, { type Logger, type LoggerOptions } from "pino";

const redacted = "[REDACTED]";

function redactSensitiveText(value: string): string {
  return value
    .replace(
      /((?:authorization|cookie|set-cookie|pass(?:word|wd)|secret(?:[_-]?key)?|api[_-]?key|(?:access|refresh)?[_-]?token|access[_-]?key)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      `$1${redacted}`,
    )
    .replace(/(https?:\/\/)[^:/@\s]+:[^@\s]+@/gi, `$1${redacted}@`)
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, `$1${redacted}`);
}

function redactErrorPaths(value: string, paths: string[]): string {
  return paths.reduce(
    (text, path) => (path ? text.split(path).join("[PATH]") : text),
    redactSensitiveText(value),
  );
}

function serializeError(error: unknown) {
  if (!(error instanceof Error)) {
    return {
      type: typeof error,
      message: redactSensitiveText(String(error)),
    };
  }

  const serialized = pino.stdSerializers.err(error);
  const errorWithPaths = error as Error & { path?: unknown; dest?: unknown };
  const paths = [errorWithPaths.path, errorWithPaths.dest].filter(
    (value): value is string => typeof value === "string",
  );
  return {
    ...serialized,
    message: redactErrorPaths(serialized.message ?? error.message, paths),
    ...(serialized.stack
      ? { stack: redactErrorPaths(serialized.stack, paths) }
      : {}),
  };
}

const sensitiveFields = [
  "password",
  "passwd",
  "token",
  "secret",
  "secretKey",
  "secret_key",
  "secret-key",
  "apiKey",
  "api_key",
  "api-key",
  "accessToken",
  "access_token",
  "access-token",
  "refreshToken",
  "refresh_token",
  "refresh-token",
  "accessKey",
  "access_key",
  "access-key",
  "authorization",
  "cookie",
  "set-cookie",
];

const redactionPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['set-cookie']",
  "req.headers['x-api-key']",
  "req.headers['x-auth-token']",
  ...sensitiveFields,
  ...sensitiveFields.map((field) => `*.${field}`),
];

type RollingFileOptions = {
  file: string;
  size: string;
  limit: { count: number; removeOtherLogFiles: boolean };
  mkdir: boolean;
};

type RollingFileStream = pino.DestinationStream & {
  on(event: "error", listener: (error: unknown) => void): void;
};

const createRollingFileStream = createRequire(import.meta.url)("pino-roll") as (
  options: RollingFileOptions,
) => Promise<RollingFileStream>;

function getLoggerOptions(options: LoggerOptions = {}) {
  const environment = process.env.NODE_ENV ?? "development";
  const level =
    process.env.LOG_LEVEL?.toLowerCase() ??
    (environment === "production" ? "info" : "debug");
  const loggerOptions: LoggerOptions = {
    level,
    base: {
      service: "replit-clone-backend",
      environment,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: redactionPaths,
      censor: redacted,
    },
    serializers: {
      err: serializeError,
    },
    ...options,
  };

  return { environment, level, loggerOptions };
}

export function createLogger(
  options: LoggerOptions,
  destination: pino.DestinationStream,
): Logger {
  return pino(getLoggerOptions(options).loggerOptions, destination);
}

async function createAppLogger(): Promise<Logger> {
  const { environment, loggerOptions } = getLoggerOptions();
  const backendDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const logFile = relative(
    process.cwd(),
    resolve(backendDirectory, "logs", "app.log"),
  );
  const fileStream = await createRollingFileStream({
    file: logFile,
    size: "10m",
    limit: { count: 6, removeOtherLogFiles: true },
    mkdir: true,
  });
  let transportErrorReported = false;
  fileStream.on("error", (err: unknown) => {
    if (transportErrorReported) return;
    transportErrorReported = true;
    process.stderr.write(
      `Pino file logging error: ${JSON.stringify(serializeError(err))}\n`,
    );
  });

  const stdoutStream =
    environment === "production"
      ? process.stdout
      : pino.transport({
          target: "pino-pretty",
          options: {
            colorize: Boolean(process.stdout.isTTY),
            translateTime: "SYS:standard",
            ignore: "pid,hostname",
          },
        });

  return pino(
    loggerOptions,
    pino.multistream([{ stream: stdoutStream }, { stream: fileStream }]),
  );
}

export const logger = await createAppLogger();
