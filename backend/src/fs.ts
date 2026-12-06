import fs from "fs"
import path from "path";
import { logger } from "./logger.js";

const log = logger.child({ module: "filesystem" });


type FileNode = {
  name: string;
  type: "file" | "folder";
  path: string
};

export function createFolder(data:string) {
        fs.mkdirSync(data, { recursive: true });
  
}

export function deleteFile(file: string) {
    fs.unlinkSync(file);
}

export function createFile(file: string) {
    fs.writeFileSync(file, "");
}
export function updateFile({file,data}:{file:string,data:string}) {
  try {
    fs.writeFileSync(file, data); 
  } catch (err) {
    log.error({ err, operation: "update-file" }, "Failed to update file");
    
  } 
}

export function getFileContent(file: string) {
   try {
     return fs.readFileSync(file, "utf-8");
   } catch (err) {
    log.error({ err, operation: "read-file" }, "Failed to read file");
   }
}

export function buildFileTree(dirPath: string): FileNode[] {
  try {
    const files = fs.readdirSync(dirPath);
    return files.map((file) => {
      const fullPath = path.join(dirPath, file);
      const stats = fs.statSync(fullPath);
      
      if (stats.isDirectory()) {
        return {
          name: file,
          type: "folder",
          path:`${dirPath}/${file}`
        };
      }
      return {
        name: file,
        type: "file",
        path:`${dirPath}/${file}`
      };
    });
  } catch (err) {
    log.error({ err, operation: "build-file-tree" }, "Failed to build file tree");
    return [];
  }
}
export function deleteFolder(path: string): boolean {
  try {
    fs.rmSync(path, { recursive: true, force: true });
    return true;
  } catch (err) {
    log.error({ err, operation: "delete-folder" }, "Failed to delete folder");
    return false;
  }
}
