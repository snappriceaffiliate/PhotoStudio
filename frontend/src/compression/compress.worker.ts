import { compressFile, type CompressOptions, type ImageKind } from './compress';

export interface WorkerRequest {
  id: number;
  file: File;
  path: string;
  options: CompressOptions;
  kind: ImageKind;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, file, path, options, kind } = event.data;
  try {
    const result = await compressFile(file, path, options, kind);
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
