import { File } from "expo-file-system";

/** Size in bytes of a local file. */
export async function fileSize(uri: string): Promise<number> {
  return new File(uri).size ?? 0;
}
