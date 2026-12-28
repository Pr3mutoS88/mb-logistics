import { codeFromSdp, parseCode, sdpFromCode } from "./peerCode";

// Direkte, verschlüsselte Verbindung zweier Geräte im selben WLAN (WebRTC-Datenkanal). Es ist kein Server beteiligt,
// auch keiner zum Vermitteln: Alles Nötige steht in den beiden QR-Codes.

const CHUNK = 16 * 1024;
const MAX_BUFFER = 512 * 1024;
const MAX_MESSAGE = 200 * 1024 * 1024;
const GATHER_MS = 4000;
const WAIT_MS = 45000;

export type LinkEvents = {
  onOpen: () => void;
  onMessage: (message: any) => void;
  /** Verbindung beendet oder gar nicht zustande gekommen (opened = false). */
  onClose: (opened: boolean) => void;
};

export const linkSupported = () => typeof RTCPeerConnection === "function";

export class PeerLink {
  private pc = new RTCPeerConnection();
  private channel: RTCDataChannel | null = null;
  private opened = false;
  private closed = false;
  private timer = 0;
  private outbox: Promise<void> = Promise.resolve();
  private incoming: { size: number; parts: Uint8Array[]; got: number } | null = null;

  constructor(private events: LinkEvents) {
    this.pc.onconnectionstatechange = () => {
      if (["failed", "closed"].includes(this.pc.connectionState)) this.finish();
    };
  }

  /** Erster Code: wird auf diesem Gerät angezeigt und vom anderen gescannt. */
  async offer(): Promise<string> {
    this.use(this.pc.createDataChannel("mb-logistics"));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await this.gathered();
    return codeFromSdp(this.pc.localDescription!.sdp);
  }

  /** Erster Code des anderen Geräts gescannt: ergibt den zweiten Code. */
  async accept(text: string): Promise<string> {
    const code = parseCode(text);
    if (code?.kind !== "offer") throw new Error("Dieser Code passt nicht.");
    this.pc.ondatachannel = (e) => this.use(e.channel);
    await this.pc.setRemoteDescription({ type: "offer", sdp: sdpFromCode(code) });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await this.gathered();
    return codeFromSdp(this.pc.localDescription!.sdp, code.ufrag);
  }

  /** Zweiten Code gescannt: Verbindung aufbauen. */
  async complete(text: string): Promise<void> {
    const code = parseCode(text);
    if (code?.kind !== "answer") throw new Error("Dieser Code passt nicht.");
    if (!this.pc.localDescription!.sdp.includes(`a=ice-ufrag:${code.offer}\r\n`))
      throw new Error("Dieser Code gehört zu einem früheren Versuch. Bitte auf beiden Geräten neu beginnen.");
    await this.pc.setRemoteDescription({ type: "answer", sdp: sdpFromCode(code) });
    this.timer = window.setTimeout(() => !this.opened && this.finish(), WAIT_MS);
  }

  /** Nachricht senden, in Stücken und nur so schnell, wie das andere Gerät sie abnimmt. */
  send(message: unknown): Promise<void> {
    this.outbox = this.outbox.then(async () => {
      const channel = this.channel;
      if (this.closed || !channel) return;
      const bytes = new TextEncoder().encode(JSON.stringify(message));
      try {
        channel.send(String(bytes.length));
        for (let at = 0; at < bytes.length; at += CHUNK) {
          if (channel.bufferedAmount > MAX_BUFFER) await this.drained(channel);
          if (this.closed) return;
          channel.send(bytes.slice(at, at + CHUNK));
        }
      } catch {
        this.finish();
      }
    });
    return this.outbox;
  }

  close() {
    this.closed = true;
    this.release();
  }

  private use(channel: RTCDataChannel) {
    this.channel = channel;
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = MAX_BUFFER / 4;
    channel.onopen = () => {
      if (this.closed) return;
      this.opened = true;
      this.events.onOpen();
    };
    channel.onclose = () => this.finish();
    channel.onmessage = (e) => this.receive(e.data);
  }

  private receive(data: string | ArrayBuffer) {
    if (typeof data === "string") {
      const size = Number(data);
      if (this.incoming || !Number.isInteger(size) || size < 2 || size > MAX_MESSAGE) return this.finish();
      this.incoming = { size, parts: [], got: 0 };
      return;
    }
    const box = this.incoming;
    if (!box) return this.finish();
    box.parts.push(new Uint8Array(data));
    box.got += data.byteLength;
    if (box.got < box.size) return;
    this.incoming = null;
    const all = new Uint8Array(box.got);
    let at = 0;
    for (const part of box.parts) {
      all.set(part, at);
      at += part.length;
    }
    try {
      this.events.onMessage(JSON.parse(new TextDecoder().decode(all)));
    } catch (error) {
      console.error("MB Logistics – unlesbare Nachricht des anderen Geräts", error);
      this.finish();
    }
  }

  private drained(channel: RTCDataChannel) {
    return new Promise<void>((resolve) => {
      const done = () => {
        channel.removeEventListener("bufferedamountlow", done);
        channel.removeEventListener("close", done);
        resolve();
      };
      channel.addEventListener("bufferedamountlow", done);
      channel.addEventListener("close", done);
    });
  }

  private gathered() {
    return new Promise<void>((resolve) => {
      if (this.pc.iceGatheringState === "complete") return resolve();
      this.pc.addEventListener("icegatheringstatechange", () => this.pc.iceGatheringState === "complete" && resolve());
      window.setTimeout(resolve, GATHER_MS);
    });
  }

  private finish() {
    if (this.closed) return;
    this.closed = true;
    this.release();
    this.events.onClose(this.opened);
  }

  private release() {
    window.clearTimeout(this.timer);
    try {
      this.channel?.close();
      this.pc.close();
    } catch {
      /* schon geschlossen */
    }
  }
}
