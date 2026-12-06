import { Server, Socket } from "socket.io";
import type { Server as HttpServer } from "node:http";
import Docker from "dockerode";
import { exec } from "child_process";
import {
  buildFileTree,
  createFile,
  createFolder,
  deleteFile,
  deleteFolder,
  getFileContent,
  updateFile,
} from "./fs.js";
import path from "path";
import fs from "fs";
import type { Logger } from "pino";
import { logger } from "./logger.js";

export default function socket(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"],
    },
  });
  const docker = new Docker();
  const rooms = new Map<string,  any>();

  io.on("connection", (socket: Socket) => {
    const socketLog = logger.child({ module: "socket", socketId: socket.id });
    void handleSocketConnection(socket, docker, rooms, socketLog).catch((err: unknown) => {
      socketLog.error({ err, operation: "initialize-socket" }, "Socket initialization failed");
      socket.disconnect(true);
    });
  });

  io.engine.on("connection_error", (err) => {
    logger.warn(
      { module: "socket", errorCode: err.code, errorMessage: err.message },
      "Socket connection rejected",
    );
  });

  return io;
}

async function handleSocketConnection(
  socket: Socket,
  docker: Docker,
  rooms: Map<string, any>,
  socketLog: Logger,
) {
    const replId = String(socket.handshake.query.roomId ?? "default");
    const workspacePath = path.join(process.cwd(), `./temp/code/${replId}`);
    fs.mkdirSync(workspacePath, { recursive: true });
    await ensureImage(docker, "node:20-alpine");

    let room = rooms.get(replId);
    let container = room?.container;

    
    

    if (!container) {
      const workspacePath = path.join(process.cwd(), `./temp/code/${replId}`);

      try {
        container = await docker.createContainer({
          Image: "node:20-alpine",
          Tty: true,
          AttachStdin: true,
          AttachStdout: true,
          AttachStderr: true,
          OpenStdin: true,
          Cmd: ["/bin/sh", "-i"],
          WorkingDir: `/${replId}`,
          HostConfig: {
            Binds: [`${workspacePath}:/${replId}`],
            Tmpfs: {
              "/tmp": "rw",
            },
            Memory: 256 * 1024 * 1024, // 256MB
            CpuShares: 512,
            //  NetworkMode: "bridge"
          },
          //  User: "node",
        });
        await container.start();
        socketLog.info({ event: "container.started" }, "Workspace container started");
        rooms.set(socket.id, container);
      } catch (error: any) {
        socketLog.error({ err: error, operation: "create-container" }, "Failed to start workspace container");
        return;
      }
    } else {
      try {
        const inspect = await container.inspect();
        if (!inspect.State.Running) {
          await container.start();
          socketLog.info({ event: "container.restarted" }, "Workspace container restarted");
        }
      } catch (error: any) {
        socketLog.error({ err: error, operation: "inspect-container" }, "Failed to inspect workspace container");
        return;
      }
    }

    async function ensureImage(docker: Docker, image: string) {
      try {
        await docker.getImage(image).inspect();
      } catch {
        socketLog.info({ image }, "Pulling container image");

        const stream = await docker.pull(image);

        await new Promise((resolve, reject) => {
          docker.modem.followProgress(stream, (err, res) => {
            if (err) reject(err);
            else resolve(res);
          });
        });
      }
    }

    const execs = await container.exec({
      Cmd: ["/bin/sh"],
      AttachStdin: true,
      AttachStdout: true,
      AttachStderr: true,
      Tty: true,
    });

    const stream = await execs.start({
      hijack: true,
      stdin: true,
    });

    stream.on("data", (chunk: any) => {
      const output = chunk.toString("utf-8");

      if (socket.connected) {
        socket.send(JSON.stringify(output));
      }
    });
    stream.on("error", (err: Error) => {
      socketLog.error({ err, operation: "container-stream" }, "Workspace container stream failed");
    });

    socket.on("message", (data) => {
      try {
        stream.write(data);
      } catch (error: any) {
        socketLog.error({ err: error, operation: "write-terminal-input" }, "Failed to send terminal input");
        socket.emit("output", "error: Failed to send terminal input");
      }
    });

    // socket.on("message",({data})=>{
    //     ptyProcess.write(data)
    // })
    //  ptyProcess.onData( (data:any) => {
    //     socket.send(JSON.stringify(data));
    //   });

    socket.on("getFileContent", async (name, callback) => {
      try {
        const response = getFileContent(name);
        callback(response);
      } catch (err) {
        socketLog.error({ err, operation: "read-file" }, "Failed to read workspace file");
      }
    });

    socket.on("file:tree", ({ data }) => {
      try {
        const tree = buildFileTree(`./temp/code/${replId}`);
        socket.emit("file:tree", tree);
      } catch (error: any) {
        socketLog.error({ err: error, operation: "build-file-tree" }, "Failed to build workspace file tree");
      }
    });

    socket.on("getFolder", (path: string, callback) => {
      const res = buildFileTree(path);
      callback(res);
    });
    socket.on("createFile", ({ path }, callback) => {
      try {
        createFile(path);
        socketLog.info({ operation: "create-file" }, "Workspace file created");
        const res = buildFileTree(`./temp/code/${replId}`);
        callback(res);
      } catch (err) {
        socketLog.error({ err, operation: "create-file" }, "Failed to create workspace file");
      }
    });
    socket.on("createFolder", ({ path }, callback) => {
      try {
        createFolder(path);
        socketLog.info({ operation: "create-folder" }, "Workspace folder created");
        const res = buildFileTree(`./temp/code/${replId}`);
        callback(res);
      } catch (err) {
        socketLog.error({ err, operation: "create-folder" }, "Failed to create workspace folder");
      }
    });
    socket.on(
      "updateFile",
      ({ file, data }: { file: string; data: string }) => {
        updateFile({ file, data });
      },
    );
    socket.on("delete", ({ path, type }, callback) => {
      try {
        let deleted = true;
        if (type === "folder") {
          deleted = deleteFolder(path);
        } else {
          deleteFile(path);
        }
        if (deleted) {
          socketLog.info(
            { operation: type === "folder" ? "delete-folder" : "delete-file" },
            "Workspace entry deleted",
          );
        }
        const res = buildFileTree(`./temp/code/${replId}`);
        callback(res);
      } catch (err) {
        socketLog.error(
          { err, operation: type === "folder" ? "delete-folder" : "delete-file" },
          "Failed to delete workspace entry",
        );
      }
    });

    socket.on("disconnect", async () => {
      try {
        const containerId = rooms.get(socket.id);
        if (!containerId) {
          socketLog.warn({ operation: "remove-container" }, "No workspace container found during disconnect");
          return;
        }

        setTimeout(() => {
          if (!socket.connected) {
            exec(`docker rm -f ${containerId.id}`, (err) => {
              if (err) {
                socketLog.error({ err, operation: "remove-container" }, "Failed to remove workspace container");
              } else {
                socketLog.info({ event: "container.removed" }, "Workspace container removed");
              }
            });
          }
          socketLog.info({ event: "socket.disconnected" }, "Socket disconnected");
        }, 10000);
      } catch (err) {
        socketLog.error({ err, operation: "disconnect" }, "Socket disconnect cleanup failed");
      }
      
    });
}
