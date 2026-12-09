import { Directory, File, Paths } from 'expo-file-system';

/**
 * Files the app keeps for good (a streamed post's cover still) live in its documents folder and are
 * saved as `local:<folder>/<name>`. On iOS that folder's full address changes whenever the app is
 * updated, so a saved full address would stop working after the next update.
 */
export const LOCAL = 'local:';

/** The file's address on this install, or null if it can't be had (web). */
export function localFileUri(path: string): string | null {
  if (!path.startsWith(LOCAL)) return null;
  try {
    return new File(Paths.document, path.slice(LOCAL.length)).uri;
  } catch {
    return null;
  }
}

/** Moves a temporary file (a still from the player) into the documents folder and returns how to save it. */
export async function keepFile(uri: string, folder: string, name: string): Promise<string> {
  const dir = new Directory(Paths.document, folder);
  dir.create({ intermediates: true, idempotent: true });
  await new File(uri).move(new File(dir, name), { overwrite: true });
  return `${LOCAL}${folder}/${name}`;
}

/** Downloads a picture (a TikTok cover) into the documents folder and returns how to save it. */
export async function keepDownload(url: string, folder: string, name: string): Promise<string> {
  const dir = new Directory(Paths.document, folder);
  dir.create({ intermediates: true, idempotent: true });
  await File.downloadFileAsync(url, new File(dir, name), { idempotent: true });
  return `${LOCAL}${folder}/${name}`;
}

/** Deletes a kept file; does nothing if it's gone already or isn't one of ours. */
export function dropFile(path: string | null | undefined): void {
  if (!path?.startsWith(LOCAL)) return;
  try {
    const file = new File(Paths.document, path.slice(LOCAL.length));
    if (file.exists) file.delete();
  } catch {
    // Already gone, or no files here (web): nothing to tidy.
  }
}
