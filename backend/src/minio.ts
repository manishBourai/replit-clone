import "dotenv/config";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Client } from "minio";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const port = Number(process.env.MINIO_PORT ?? "9000");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("MINIO_PORT must be an integer between 1 and 65535");
}

export const minio = new Client({
  endPoint: requiredEnv("MINIO_ENDPOINT"),
  port,
  useSSL: process.env.MINIO_USE_SSL === "true",
  accessKey: requiredEnv("MINIO_ACCESS_KEY"),
  secretKey: requiredEnv("MINIO_SECRET_KEY"),
});

export const BUCKET = process.env.MINIO_BUCKET || "bourai-bucket";

async function listObjects(prefix: string) {
  const objects = [];
  for await (const object of minio.listObjectsV2(BUCKET, prefix, true)) {
    objects.push(object);
  }
  return objects;
}

export async function listProject(prefix: string, localDir: string) {
  const objects = await listObjects(prefix);

  for (const object of objects) {
    const relativePath = object.name.slice(prefix.length);
    const localFilePath = path.join(localDir, relativePath);
    mkdirSync(path.dirname(localFilePath), { recursive: true });
    await pipeline(
      await minio.getObject(BUCKET, object.name),
      createWriteStream(localFilePath),
    );
  }

  return objects.map(({ name }) => ({ Key: name }));
}

export async function saveFile(key: string, content: string) {
  const body = Buffer.from(content, "utf8");
  await minio.putObject(BUCKET, key, body, body.length, {
    "Content-Type": "text/plain",
  });
}

export async function getFile(key: string) {
  const stream = await minio.getObject(BUCKET, key);
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString("utf8");
}

export async function deleteFile(key: string) {
  await minio.removeObject(BUCKET, key);
}

export async function deleteFolder(prefix: string) {
  const objects = await listObjects(prefix);
  if (objects.length === 0) return;

  await minio.removeObjects(BUCKET, objects.map(({ name }) => name));
}

export async function copyObjects(source: string, destination: string) {
  const objects = await listObjects(source);

  for (const object of objects) {
    const newKey = `${destination}${object.name.slice(source.length)}`;
    await minio.copyObject(BUCKET, newKey, `/${BUCKET}/${object.name}`);
  }

  return objects.map(({ name }) => ({ Key: name }));
}
