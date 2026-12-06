import express from "express"
import { createServer } from "node:http"
import "dotenv/config"
import { httpInit } from "./http.js"
import socket from "./socket.js"
import cors from "cors"
import { errorHandler, requestLoggingMiddleware } from "./requestLogging.js"
import { logger } from "./logger.js"

const appLog = logger.child({ module: "application" });
const app = express()
app.use(requestLoggingMiddleware)
app.use(cors({ exposedHeaders: ["X-Request-ID"] }))
app.use(express.urlencoded({ extended: true }))
app.use(express.json())
const httpServer = createServer(app)

const io = socket(httpServer)
httpInit(app)
app.use(errorHandler)

const port = Number(process.env.PORT ?? "3000");
const environment = process.env.NODE_ENV ?? "development";
let shuttingDown = false;

const shutdown = (signal: string, exitCode = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;
  appLog.info({ signal }, "Application shutdown started");

  const forceExit = setTimeout(() => {
    appLog.fatal({ signal }, "Graceful shutdown timed out");
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  io.close(() => {
    clearTimeout(forceExit);
    appLog.info({ signal }, "Application shutdown complete");
    process.exitCode = exitCode;
    logger.flush();
  });
};

httpServer.on("error", (err) => {
  appLog.fatal({ err, port }, "HTTP server failed");
  shutdown("server-error", 1);
});

httpServer.listen(port, () => {
  appLog.info({ port, environment }, "HTTP server listening");
});

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("uncaughtException", (err) => {
  appLog.fatal({ err }, "Uncaught exception");
  shutdown("uncaughtException", 1);
});
process.on("unhandledRejection", (reason: unknown) => {
  appLog.fatal({ err: reason }, "Unhandled promise rejection");
  shutdown("unhandledRejection", 1);
});