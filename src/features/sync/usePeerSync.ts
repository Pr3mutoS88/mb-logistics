import { useEffect, useRef, useState } from "react";
import type { PeerRow } from "../../db";
import { cameraErrorText } from "../../scan/ScanDialog";
import { useInventory } from "../../state/InventoryContext";
import { PROTOCOL, type PeerInfo, type PeerMode, type PeerReply, type PeerRequest } from "../../sync/peerCore";
import { kindOfCode } from "../../sync/peerCode";
import { PeerLink } from "../../sync/peerLink";
import { HomeServerInUse, answer, deviceLabel, lastPeer, noteRejected, prepareRequest, readInfo, saveReply, type Answered } from "../../sync/peerStore";

/** Schritte im Fenster „Mit anderem Gerät abgleichen“. "" = Fenster geschlossen. */
export type PeerStep =
  | ""
  | "prepare"
  | "show-first"
  | "scan-second"
  | "scan-first"
  | "show-second"
  | "connect"
  | "sync"
  | "ask"
  | "asked"
  | "error";

type Message =
  | { type: "hello"; from: PeerInfo }
  | PeerRequest
  | PeerReply
  | { type: "saved"; rev: string; lineage: string }
  | { type: "changed" }
  | { type: "bye"; reason?: "homeserver" };

const REPLY_MS = 60000;
const NOT_CONNECTED =
  "Die Geräte haben sich nicht gefunden. Bitte prüfen:\n" +
  "• Sind beide im selben WLAN? Ein Gäste-WLAN trennt Geräte oft voneinander.\n" +
  "• Ist VPN ausgeschaltet?\n" +
  "• Darf die App auf das lokale Netzwerk zugreifen? (Einstellungen → Datenschutz & Sicherheit → Lokales Netzwerk)\n" +
  "• Beide Apps müssen offen bleiben, bis die Verbindung steht.";
const LOST = "Die Verbindung ist abgebrochen, bevor der Abgleich fertig war. Es ist nichts verloren gegangen. Bitte neu beginnen.";
const CANCELLED = "Abgleich abgebrochen. Auf beiden Geräten wurde nichts verändert.";

/** Verbindung und Ablauf des Abgleichs mit einem zweiten Gerät per QR-Code. `homeServer`: Gerät nutzt den Heimserver. */
export function usePeerSync(homeServer: boolean) {
  const inventory = useInventory();
  const { person, refresh, notifyOtherTabs, setNotice } = inventory;
  const { items, locations, movements, categories, inventoryChecks, shoppingList, receiptAliases } = inventory;
  const [step, setStepState] = useState<PeerStep>("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [peerName, setPeerName] = useState("");
  const [connected, setConnected] = useState(false);
  const [last, setLast] = useState<PeerRow>();
  /** Zählt Abgleiche mit nicht übernommenen Änderungen, damit die Liste neu gelesen wird. */
  const [conflictRound, setConflictRound] = useState(0);

  const stepRef = useRef<PeerStep>("");
  const setStep = (value: PeerStep) => {
    stepRef.current = value;
    setStepState(value);
  };
  const nameRef = useRef("");
  nameRef.current = deviceLabel(person);
  /** Alles, was zur laufenden Verbindung gehört. Ein neuer Versuch bekommt ein neues Objekt. */
  type Session = {
    link: PeerLink;
    asks: boolean;
    peer: PeerInfo | null;
    synced: boolean;
    busy: boolean;
    again: boolean;
    waiting: ((reply: PeerReply | null) => void) | null;
    confirm: Answered["confirm"] | null;
    choose: ((mode: PeerMode | "") => void) | null;
    seen: Set<string>;
    /** Auf diesem Gerät beendet: Das Ende der Verbindung ist dann keine Störung. */
    ending: boolean;
  };
  const session = useRef<Session | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const showLast = () => void lastPeer().then(setLast).catch(() => undefined);
  useEffect(showLast, []);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStream(null);
  }

  function drop() {
    const s = session.current;
    session.current = null;
    s?.link.close();
    s?.waiting?.(null);
    s?.choose?.("");
    stopCamera();
    setConnected(false);
    setCode("");
  }
  const dropRef = useRef(drop);
  dropRef.current = drop;
  useEffect(() => () => dropRef.current(), []);

  /** Dieses Gerät ist zum Heimserver gewechselt: Verbindung beenden und dem anderen Gerät den Grund nennen. */
  async function leaveForHomeServer() {
    const s = session.current;
    if (!s || s.ending) return;
    s.ending = true;
    await Promise.race([s.link.send({ type: "bye", reason: "homeserver" }), new Promise((r) => setTimeout(r, 300))]);
    await new Promise((r) => setTimeout(r, 200));
    if (session.current !== s) return;
    drop();
    setStep("");
  }
  useEffect(() => {
    if (homeServer) void leaveForHomeServer();
  }, [homeServer]);

  function failed(s: Session, e: unknown) {
    if (session.current !== s) return;
    if (e instanceof HomeServerInUse) void leaveForHomeServer();
    else fail(problem(e));
  }

  function fail(message: string) {
    drop();
    setError(message);
    setNotice(message.split("\n")[0]);
    setStep("error");
  }

  /**
   * Kamera schon vor dem Erzeugen des Codes starten: Nur dann nennt Safari im Code die Adresse des Geräts,
   * sonst einen verdeckten Namen, den nicht jedes WLAN auflösen kann.
   */
  async function startCamera(current: Session) {
    setCameraError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotFoundError");
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (session.current !== current) return media.getTracks().forEach((t) => t.stop());
      streamRef.current = media;
      setStream(media);
    } catch (e) {
      if (session.current === current) setCameraError(cameraErrorText(e));
    }
  }

  function begin(asks: boolean): Session {
    drop();
    setError("");
    const s: Session = {
      link: new PeerLink({
        onOpen: () => {
          if (session.current !== s) return;
          stopCamera();
          setCode("");
          setStep("sync");
          void readInfo(nameRef.current)
            .then((from) => s.link.send({ type: "hello", from }))
            .catch((e) => failed(s, e));
        },
        onMessage: (m) => {
          if (session.current === s) void receive(s, m as Message).catch((e) => failed(s, e));
        },
        onClose: (opened) => {
          if (session.current !== s || s.ending) return;
          if (!opened) return fail(NOT_CONNECTED);
          if (!s.synced || stepRef.current) return fail(LOST);
          drop();
          showLast();
          setNotice(`Verbindung zu „${s.peer?.name}“ beendet. Für den nächsten Abgleich beide Geräte neu scannen.`);
        },
      }),
      asks,
      peer: null,
      synced: false,
      busy: false,
      again: false,
      waiting: null,
      confirm: null,
      choose: null,
      seen: new Set(),
      ending: false,
    };
    session.current = s;
    return s;
  }

  /** Gerät 1: Code anzeigen. */
  async function showCode() {
    const s = begin(false);
    setStep("prepare");
    await startCamera(s);
    if (session.current !== s) return;
    try {
      const text = await s.link.offer();
      if (session.current !== s) return;
      setCode(text);
      setStep("show-first");
    } catch (e) {
      if (session.current === s) fail(problem(e));
    }
  }

  /** Gerät 2: Code scannen. */
  async function scanCode() {
    const s = begin(true);
    setStep("scan-first");
    await startCamera(s);
  }

  /** Gescannter oder eingefügter Code. Ergibt "", wenn er passt, sonst einen Hinweis. */
  function onCode(text: string): string {
    const s = session.current;
    if (!s) return "";
    const kind = kindOfCode(text.trim());
    const wanted = stepRef.current === "scan-first" ? "offer" : "answer";
    if (kind === "other-app")
      return "Dieser Code ist für die Android-App. Mit ihr klappt der Abgleich per QR-Code noch nicht.";
    if (kind === "unknown") return "Das ist kein Code für den Abgleich.";
    if (kind !== wanted)
      return wanted === "offer"
        ? "Das ist der zweite Code. Bitte auf dem anderen Gerät mit „Code anzeigen“ beginnen."
        : "Das ist der erste Code. Bitte auf dem anderen Gerät „Code scannen“ wählen und diesen Code hier scannen.";
    void (async () => {
      try {
        if (wanted === "offer") {
          setStep("prepare");
          const reply = await s.link.accept(text);
          if (session.current !== s) return;
          stopCamera();
          setCode(reply);
          setStep("show-second");
        } else {
          setStep("connect");
          stopCamera();
          await s.link.complete(text);
        }
      } catch (e) {
        if (session.current === s) fail(problem(e));
      }
    })();
    return "";
  }

  async function receive(s: Session, m: Message) {
    if (s.ending) return;
    switch (m.type) {
      case "hello":
        if (m.from?.v !== PROTOCOL)
          return fail("Die beiden Geräte haben verschiedene Versionen der App. Bitte beide aktualisieren und neu beginnen.");
        s.peer = m.from;
        setPeerName(m.from.name);
        setConnected(true);
        if (s.asks) await ask(s);
        return;
      case "sync": {
        const result = await answer(nameRef.current, m);
        s.peer = m.from;
        s.confirm = result.confirm;
        if (result.changed) {
          notifyOtherTabs();
          await refresh();
        }
        if (session.current !== s) return;
        if (result.reply.type === "conflict") setStep("asked");
        else if (stepRef.current === "asked") setStep("sync");
        await s.link.send(result.reply);
        return;
      }
      case "saved":
        await s.confirm?.(m);
        done(s);
        return;
      case "moved":
      case "conflict":
      case "state":
        s.waiting?.(m);
        return;
      case "changed":
        if (s.asks) await ask(s);
        return;
      case "bye":
        if (m.reason === "homeserver") {
          drop();
          setStep("");
          showLast();
          return setNotice(
            `${s.peer ? `„${s.peer.name}“` : "Das andere Gerät"} nutzt den Heimserver, der Abgleich per QR-Code ist damit beendet. Verbinde auch dieses Gerät mit dem Heimserver, damit beide denselben Stand behalten.`,
          );
        }
        if (s.synced && !stepRef.current) {
          drop();
          showLast();
          return setNotice(`„${s.peer?.name}“ hat die Verbindung beendet.`);
        }
        drop();
        setStep("");
        setNotice(CANCELLED);
    }
  }

  /** Erster Abgleich geschafft: Fenster schließen, Verbindung bleibt. */
  function done(s: Session) {
    showLast();
    if (s.synced) return;
    s.synced = true;
    setStep("");
    setNotice(`Mit „${s.peer?.name}“ abgeglichen. Solange beide Apps offen sind, gehen neue Änderungen sofort mit.`);
  }

  /** Gerät 2 fragt, Gerät 1 antwortet. Kommt währenddessen etwas dazu, folgt gleich ein weiterer Durchgang. */
  async function ask(s: Session) {
    if (s.busy) {
      s.again = true;
      return;
    }
    s.busy = true;
    try {
      let mode: PeerMode = "sync";
      let moves = 0;
      do {
        s.again = false;
        const prepared = await prepareRequest(nameRef.current, s.peer!, mode);
        const reply = await exchange(s, prepared.request);
        if (session.current !== s) return;
        if (!reply) return fail(LOST);
        s.peer = reply.from;
        if (reply.type === "moved") {
          if (++moves > 3) throw new Error("Auf dem anderen Gerät wird das Lager gerade ausgetauscht.");
          s.again = true;
          continue;
        }
        if (reply.type === "conflict") {
          setStep("ask");
          const choice = await new Promise<PeerMode | "">((resolve) => (s.choose = resolve));
          s.choose = null;
          if (session.current !== s) return;
          if (!choice) return void (await cancel());
          mode = choice;
          setStep("sync");
          s.again = true;
          continue;
        }
        const { received, ack } = await saveReply(prepared, reply);
        mode = "sync";
        if (noteRejected(prepared, reply, s.seen)) setConflictRound((n) => n + 1);
        void s.link.send(ack);
        if (received || reply.mode !== "sync") {
          notifyOtherTabs();
          await refresh();
        }
        done(s);
      } while (s.again && session.current === s);
    } finally {
      s.busy = false;
    }
  }

  function exchange(s: Session, request: PeerRequest) {
    return new Promise<PeerReply | null>((resolve) => {
      let timer = 0;
      const finish = (reply: PeerReply | null) => {
        window.clearTimeout(timer);
        s.waiting = null;
        resolve(reply);
      };
      s.waiting = finish;
      // Große Lager brauchen beim ersten Mal etwas; gewartet wird ab dem Moment, in dem alles gesendet ist.
      void s.link.send(request).then(() => {
        if (s.waiting === finish) timer = window.setTimeout(() => finish(null), REPLY_MS);
      });
    });
  }

  /** Fenster schließen oder Verbindung trennen. */
  async function cancel() {
    const s = session.current;
    const wasConnected = Boolean(s?.peer);
    const synced = Boolean(s?.synced);
    if (s) s.ending = true;
    if (s && wasConnected) await Promise.race([s.link.send({ type: "bye" }), new Promise((r) => setTimeout(r, 300))]);
    if (s && wasConnected) await new Promise((r) => setTimeout(r, 200));
    if (session.current !== s) return;
    drop();
    setStep("");
    showLast();
    if (wasConnected) setNotice(synced ? "Verbindung getrennt." : CANCELLED);
  }

  // Änderungen auf diesem Gerät gleich weitergeben, solange die Verbindung steht.
  useEffect(() => {
    if (!connected) return;
    const timer = window.setTimeout(() => {
      const s = session.current;
      if (!s?.synced || s.ending) return;
      if (s.asks) void ask(s).catch((e) => failed(s, e));
      else void s.link.send({ type: "changed" });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [items, locations, movements, categories, inventoryChecks, shoppingList, receiptAliases, connected]);

  // Der Bildschirm soll nicht ausgehen, während die Codes gescannt werden.
  const open = step !== "" && step !== "error";
  useEffect(() => {
    if (!open) return;
    let lock: { release: () => Promise<void> } | null = null;
    let ended = false;
    void (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<NonNullable<typeof lock>> } }).wakeLock
      ?.request("screen")
      .then((l) => (ended ? void l.release() : (lock = l)))
      .catch(() => undefined);
    return () => {
      ended = true;
      void lock?.release().catch(() => undefined);
    };
  }, [open]);

  return {
    step,
    setStep,
    code,
    error,
    cameraError,
    stream,
    peerName,
    connected: connected && step === "",
    last,
    conflictRound,
    showCode,
    scanCode,
    onCode,
    choose: (mode: PeerMode | "") => session.current?.choose?.(mode),
    cancel,
  };
}

function problem(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Der Abgleich hat nicht geklappt. Bitte neu beginnen.";
}
