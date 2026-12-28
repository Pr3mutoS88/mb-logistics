import { useState, type ReactNode } from "react";
import { PlusSquare, Share } from "lucide-react";
import logo from "../mb-logistics-dark.webp";
import { EIGENSTAENDIG } from "../variante";
import { isIos } from "./inputZoom";

const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone === true;

/** Eigenständige App auf iPhone/iPad, aber nur im Browser geöffnet statt vom Home-Bildschirm. */
const needsInstall = () => EIGENSTAENDIG && isIos() && !isInstalled();

/**
 * iOS trennt die Daten der App auf dem Home-Bildschirm von denen im Browser, und der Browser löscht Daten von
 * Webseiten nach sieben Tagen ohne Besuch. Deshalb zuerst installieren, dann erst Artikel anlegen.
 */
export function InstallGuide({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(needsInstall);
  const [trial, setTrial] = useState(false);
  if (!show)
    return (
      <>
        {trial && (
          <div className="trial-banner" role="status">
            Nur zum Ausprobieren: Was du hier eingibst, kommt nicht mit auf den Home-Bildschirm.
            <button className="secondary" onClick={() => setShow(true)}>
              App installieren
            </button>
          </div>
        )}
        {children}
      </>
    );
  return (
    <main className="install-page">
      <section>
        <img src={logo} alt="MB Logistics" />
        <h1>Auf den Home-Bildschirm legen</h1>
        <p>
          Danach läuft MB Logistics wie eine App, auch ohne Internet und ohne PC. Deine Lagerdaten bleiben auf
          diesem Gerät.
        </p>
        <ol>
          <li>
            Tippe auf <b>Teilen</b> <Share size={18} aria-hidden />. Siehst du das Symbol nicht, tippe zuerst
            auf <b>…</b>
          </li>
          <li>
            Wähle <b>Zum Home-Bildschirm</b> <PlusSquare size={18} aria-hidden />. Gibt es den Schalter{" "}
            <b>Als Web-App öffnen</b>, lass ihn eingeschaltet.
          </li>
          <li>
            Tippe auf <b>Hinzufügen</b> und starte MB Logistics über das neue Symbol.
          </li>
        </ol>
        <p>
          <b>Schon installiert?</b> Dann öffne MB Logistics über das vorhandene Symbol. Jedes neu hinzugefügte Symbol
          beginnt mit einem leeren Lager, und beim Löschen der App wird ihr Lager mitgelöscht.
        </p>
        <button
          className="secondary"
          onClick={() => {
            setTrial(true);
            setShow(false);
          }}
        >
          Nur im Browser ausprobieren
        </button>
      </section>
    </main>
  );
}
