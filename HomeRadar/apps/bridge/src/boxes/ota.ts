import { createHash } from "node:crypto";
import { connect, type Socket } from "node:net";
import { deflateRawSync } from "node:zlib";
import { createHandshake, type CipherState } from "esphome-client";

/**
 * Sends a room box a new program over the network: ESPHome's own update
 * protocol (esphome/espota2.py), always encrypted with the box's key. A box
 * that doesn't offer encryption is refused rather than sent to in the open.
 *
 * The box writes the program beside the one it's running, checks it, and only
 * then switches: pulling the plug halfway leaves the old one in charge.
 */

export const OTA_PORT = 3232;

const MAGIC = Buffer.from([0x6c, 0x26, 0xf7, 0x5c, 0x45]);
const OK = 0x00;
const AUTH_OK = 0x41;
const PREPARE_OK = 0x42;
const MD5_OK = 0x43;
const RECEIVE_OK = 0x44;
const UPDATE_OK = 0x45;
const CHUNK_OK = 0x47;
const FEATURE_FLAGS = 0x48;
const CLIENT_FEATURES = 0x04 /* extended protocol */ | 0x08 /* encryption */ | 0x10; /* deflate */
const SERVER_NOISE = 0x04;
const SERVER_DEFLATE = 0x08;
const APP = 0x00;
const BLOCK = 8_192;
const FRAME_TEXT = 1_024;
const SETUP_TIMEOUT_MS = 20_000;
/** ESPHome's own tool waits this long: a box on bad Wi-Fi can stall for most of it. */
const DATA_TIMEOUT_MS = 160_000;

export type OtaProblem = "unreachable" | "wrong_key" | "not_encrypted" | "no_space" | "damaged" | "refused" | "lost";

export class OtaError extends Error {
  constructor(
    readonly code: OtaProblem,
    detail: string,
  ) {
    super(detail);
  }
}

/** The box's error bytes that mean something to a person. */
const REFUSALS: Record<number, OtaProblem> = { 0x89: "no_space", 0x8a: "no_space", 0x8b: "damaged", 0x94: "not_encrypted" };

export interface OtaTarget {
  host: string;
  port?: number;
  /** The box's key, base64. */
  key: string;
}

/** Resolves once the box has the whole program and has checked it: it restarts into it by itself. */
export async function sendProgram(target: OtaTarget, image: Buffer, onProgress: (percent: number) => void = () => {}): Promise<void> {
  const wire = await Wire.open(target.host, target.port ?? OTA_PORT);
  try {
    wire.write(MAGIC);
    const [ok, version] = await wire.read(2);
    if (ok !== OK || (version !== 1 && version !== 2)) throw new OtaError("refused", `unexpected greeting ${ok},${version}`);
    wire.write(Buffer.from([CLIENT_FEATURES]));
    const marker = (await wire.read(1))[0]!;
    if (marker !== FEATURE_FLAGS) throw refusal(marker, "not_encrypted");
    const features = (await wire.read(1))[0]!;
    if (!(features & SERVER_NOISE)) throw new OtaError("not_encrypted", "the box didn't offer encryption");

    // Both sides mix in every byte said so far, so nobody in between can have changed one.
    const prologue = Buffer.concat([Buffer.from("NoiseOTAInit"), MAGIC, Buffer.from([OK, version, CLIENT_FEATURES, FEATURE_FLAGS, features])]);
    const channel = await SecureChannel.open(wire, Buffer.from(target.key, "base64"), prologue);

    await channel.expect(AUTH_OK);
    wire.timeoutMs = DATA_TIMEOUT_MS;
    const deflate = (features & SERVER_DEFLATE) !== 0;
    const body = deflate ? deflateRawSync(image, { level: 9, windowBits: 12 }) : image;
    channel.write(Buffer.from([APP]));
    channel.write(size(body.length));
    if (deflate) channel.write(size(image.length));
    await channel.expect(PREPARE_OK);
    // The box checks what it wrote with this; the encryption is what keeps others out.
    channel.write(Buffer.from(createHash("md5").update(image).digest("hex"), "ascii"));
    await channel.expect(MD5_OK);

    for (let at = 0; at < body.length; at += BLOCK) {
      channel.write(body.subarray(at, at + BLOCK));
      if (version === 2) await channel.expect(CHUNK_OK);
      onProgress(Math.floor((Math.min(at + BLOCK, body.length) / body.length) * 100));
    }
    await channel.expect(RECEIVE_OK);
    await channel.expect(UPDATE_OK);
    channel.write(Buffer.from([OK]));
  } finally {
    wire.close();
  }
}

function size(n: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(n);
  return bytes;
}

function refusal(byte: number, fallback: OtaProblem = "refused"): OtaError {
  return new OtaError(REFUSALS[byte] ?? fallback, `the box answered 0x${byte.toString(16)}`);
}

/** A socket read a given number of bytes at a time. */
class Wire {
  timeoutMs = SETUP_TIMEOUT_MS;
  private buffer = Buffer.alloc(0);
  private ended: Error | null = null;
  private wake: (() => void) | null = null;

  private constructor(private readonly socket: Socket) {
    socket.setNoDelay(true);
    socket.on("data", (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.wake?.();
    });
    socket.on("error", (error) => this.end(error.message));
    socket.on("close", () => this.end("the box closed the connection"));
  }

  static open(host: string, port: number): Promise<Wire> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host, port });
      const fail = (detail: string) => {
        socket.destroy();
        reject(new OtaError("unreachable", detail));
      };
      socket.setTimeout(SETUP_TIMEOUT_MS, () => fail("no answer"));
      const onError = (error: Error) => fail(error.message);
      socket.once("error", onError);
      socket.once("connect", () => {
        socket.setTimeout(0);
        socket.off("error", onError);
        resolve(new Wire(socket));
      });
    });
  }

  write(bytes: Buffer): void {
    this.socket.write(bytes);
  }

  async read(length: number): Promise<Buffer> {
    while (this.buffer.length < length) {
      if (this.ended) throw this.ended;
      let timer: NodeJS.Timeout | undefined;
      await new Promise<void>((resolve, reject) => {
        this.wake = resolve;
        timer = setTimeout(() => reject(new OtaError("lost", "the box stopped answering")), this.timeoutMs);
      }).finally(() => {
        clearTimeout(timer);
        this.wake = null;
      });
    }
    const bytes = this.buffer.subarray(0, length);
    this.buffer = this.buffer.subarray(length);
    return bytes;
  }

  close(): void {
    // Lets the last answer out before closing.
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 2_000).unref();
  }

  private end(detail: string): void {
    this.ended ??= new OtaError("lost", detail);
    this.wake?.();
  }
}

/** ESPHome's frames: 0x01, two bytes of length, then the encrypted part. */
class SecureChannel {
  private constructor(
    private readonly wire: Wire,
    private readonly sender: CipherState,
    private readonly receiver: CipherState,
  ) {}

  static async open(wire: Wire, psk: Buffer, prologue: Buffer): Promise<SecureChannel> {
    const handshake = createHandshake({ role: "initiator", psk, prologue });
    wire.write(frame(Buffer.concat([Buffer.from([OK]), handshake.writeMessage()])));
    const answer = await readFrame(wire);
    if (answer[0] !== OK) {
      const reason = answer.subarray(1).toString("utf8");
      throw new OtaError(reason.includes("MAC failure") ? "wrong_key" : "refused", reason.slice(0, 80));
    }
    try {
      handshake.readMessage(answer.subarray(1));
    } catch (error) {
      throw new OtaError("wrong_key", (error as Error).message);
    }
    return new SecureChannel(wire, handshake.sendCipher!, handshake.receiveCipher!);
  }

  write(bytes: Buffer): void {
    for (let at = 0; at < bytes.length; at += FRAME_TEXT) {
      this.wire.write(frame(this.sender.EncryptWithAd(Buffer.alloc(0), bytes.subarray(at, at + FRAME_TEXT))));
    }
  }

  async expect(byte: number): Promise<void> {
    const sealed = await readFrame(this.wire);
    let plain: Buffer;
    try {
      plain = this.receiver.DecryptWithAd(Buffer.alloc(0), sealed);
    } catch {
      throw new OtaError("lost", "the box's answer was garbled");
    }
    if (plain.length !== 1 || plain[0] !== byte) throw refusal(plain[0] ?? 0xff);
  }
}

function frame(payload: Buffer): Buffer {
  return Buffer.concat([Buffer.from([0x01, payload.length >> 8, payload.length & 0xff]), payload]);
}

async function readFrame(wire: Wire): Promise<Buffer> {
  const header = await wire.read(3);
  const length = (header[1]! << 8) | header[2]!;
  if (header[0] !== 0x01 || length === 0) throw new OtaError("lost", "the box's answer was garbled");
  return wire.read(length);
}
