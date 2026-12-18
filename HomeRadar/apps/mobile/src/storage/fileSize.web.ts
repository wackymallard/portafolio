/** Size in bytes of a blob: or data: URL. */
export async function fileSize(uri: string): Promise<number> {
  return (await (await fetch(uri)).blob()).size;
}
