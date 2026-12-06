import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, RequestHandler } from "express";
import type { Logger } from "pino";
import { logger } from "./logger.js";

const REQUEST_ID_HEADER = "x-request-id";
const MAX_REQUEST_ID_LENGTH = 128;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
const httpLog = logger.child({ module: "http-request" });

function getRequestId(value: string | undefined): string {
  if (
    value &&
    value.length <= MAX_REQUEST_ID_LENGTH &&
    /^[A-Za-z0-9._-]+$/.test(value)
  ) {
    return value;
  }

  return randomUUID();
}

function getEndpoint(req: Parameters<RequestHandler>[0]): string {
  const routePath = req.route?.path;
  const path = typeof routePath === "string" ? `${req.baseUrl}${routePath}` : "<unmatched>";
  return path.replace(CONTROL_CHARACTERS, "").slice(0, 200);
}

function requestContext(
  req: Parameters<RequestHandler>[0],
  res: Parameters<RequestHandler>[1],
) {
  return {
    requestId: res.locals.requestId as string,
    method: req.method,
    endpoint: getEndpoint(req),
    statusCode: res.statusCode,
    responseTimeMs: Number(process.hrtime.bigint() - res.locals.requestStartedAt) / 1e6,
  };
}

export function createRequestLoggingMiddleware(log: Logger = httpLog): RequestHandler {
  return (req, res, next) => {
    const requestId = getRequestId(req.get(REQUEST_ID_HEADER));
    res.locals.requestId = requestId;
    res.locals.requestStartedAt = process.hrtime.bigint();
    res.setHeader(REQUEST_ID_HEADER, requestId);

    res.on("finish", () => {
      const context = requestContext(req, res);
      if (res.statusCode >= 500) return;

      if (res.statusCode >= 400) {
        log.warn(context, "HTTP request completed");
      } else {
        log.info(context, "HTTP request completed");
      }
    });

    next();
  };
}

export function createErrorHandler(log: Logger = httpLog): ErrorRequestHandler {
  return (error, req, res, next) => {
    const candidateStatus =
      typeof error === "object" && error !== null && "status" in error
        ? error.status
        : undefined;
    const statusCode =
      typeof candidateStatus === "number" &&
      Number.isInteger(candidateStatus) &&
      candidateStatus >= 400 &&
      candidateStatus <= 599
        ? candidateStatus
        : 500;
    res.statusCode = statusCode;
    log.error(
      {
        ...requestContext(req, res),
        err: error,
      },
      "HTTP request failed",
    );

    if (res.headersSent) {
      next(error);
      return;
    }

    res.status(statusCode).json({
      error: statusCode >= 500 ? "Internal Server Error" : "Request failed",
      requestId: res.locals.requestId,
    });
  };
}

export const requestLoggingMiddleware: RequestHandler = createRequestLoggingMiddleware();
export const errorHandler: ErrorRequestHandler = createErrorHandler();
