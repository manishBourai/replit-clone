import assert from "node:assert/strict";
import { once } from "node:events";
import { Writable } from "node:stream";
import test from "node:test";
import express from "express";
import { createLogger } from "../dist/logger.js";
import {
  createErrorHandler,
  createRequestLoggingMiddleware,
} from "../dist/requestLogging.js";

function createCaptureLogger() {
  const entries = [];
  const output = new Writable({
    write(chunk, _encoding, callback) {
      entries.push(JSON.parse(chunk.toString("utf8")));
      callback();
    },
  });

  return {
    entries,
    logger: createLogger({ level: "debug" }, output),
  };
}

async function withServer(app, run) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address();
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("redacts credentials and bearer tokens from structured logs", () => {
  const { entries, logger } = createCaptureLogger();

  logger.info(
    {
      password: "password-value",
      api_key: "api-key-value",
      refresh_token: "refresh-token-value",
      req: {
        headers: {
          authorization: "Bearer authorization-value",
          cookie: "session=session-value",
          "x-api-key": "header-api-key-value",
        },
      },
    },
    "Credential-bearing event",
  );

  const output = JSON.stringify(entries);
  for (const secret of [
    "password-value",
    "api-key-value",
    "refresh-token-value",
    "authorization-value",
    "session-value",
    "header-api-key-value",
  ]) {
    assert.equal(output.includes(secret), false);
  }
  assert.equal(entries[0].level, 30);
  assert.match(output, /\[REDACTED\]/);
});

test("redacts file paths from system error messages and stacks", () => {
  const { entries, logger } = createCaptureLogger();
  const privatePath = "C:\\private\\customer-file.txt";
  const error = Object.assign(new Error(`Unable to open ${privatePath}`), {
    path: privatePath,
  });

  logger.error({ err: error }, "Filesystem operation failed");

  const output = JSON.stringify(entries);
  assert.equal(output.includes(privatePath), false);
  assert.match(entries[0].err.message, /\[PATH\]/);
  assert.match(entries[0].err.stack, /\[PATH\]/);
});

test("logs request metadata with a request ID and excludes query strings", async () => {
  const { entries, logger } = createCaptureLogger();
  const app = express();
  app.use(createRequestLoggingMiddleware(logger));
  app.get("/health", (_req, res) => res.status(200).json({ ok: true }));

  await withServer(app, async (url) => {
    const response = await fetch(`${url}/health?token=must-not-be-logged`, {
      headers: { "x-request-id": "test-request-123" },
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-request-id"), "test-request-123");
    await response.json();
  });

  assert.equal(entries.length, 1);
  assert.equal(entries[0].requestId, "test-request-123");
  assert.equal(entries[0].method, "GET");
  assert.equal(entries[0].endpoint, "/health");
  assert.equal(entries[0].statusCode, 200);
  assert.equal(JSON.stringify(entries).includes("must-not-be-logged"), false);
});

test("logs server errors once and returns a safe response", async () => {
  const { entries, logger } = createCaptureLogger();
  const app = express();
  app.use(createRequestLoggingMiddleware(logger));
  app.get("/failure", () => {
    throw new Error("Storage failed: password=must-not-be-logged");
  });
  app.use(createErrorHandler(logger));

  await withServer(app, async (url) => {
    const response = await fetch(`${url}/failure`);
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
      error: "Internal Server Error",
      requestId: response.headers.get("x-request-id"),
    });
  });

  assert.equal(entries.length, 1);
  assert.equal(entries[0].level, 50);
  assert.equal(entries[0].statusCode, 500);
  assert.equal(JSON.stringify(entries).includes("must-not-be-logged"), false);
  assert.match(entries[0].err.stack, /Error: Storage failed/);
});
