import { Component, type ErrorInfo, type ReactNode } from "react";
import { saveBackupFile } from "../state/backupFile";

type State = { error: Error | null; backupMessage: string };

/**
 * Fängt unerwartete Programmfehler ab und zeigt eine bedienbare Fehlerseite statt einer weißen Seite.
 * Die Lagerdaten liegen in der Datenbank des Geräts und sind von einem solchen Fehler nicht betroffen.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null, backupMessage: "" };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("MB Logistics – unerwarteter Fehler", error, info.componentStack);
  }

  private async backup() {
    try {
      this.setState({ backupMessage: await saveBackupFile() });
    } catch (error) {
      this.setState({
        backupMessage: `Sicherung nicht möglich: ${error instanceof Error ? error.message : "unbekannter Fehler"}`,
      });
    }
  }

  override render() {
    const { error, backupMessage } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="crash-page" role="alert">
        <section className="crash-card">
          <h1>Da ist etwas schiefgelaufen</h1>
          <p>
            Die App hat einen unerwarteten Fehler festgestellt. <b>Deine Lagerdaten sind gespeichert</b> und
            von diesem Fehler nicht betroffen.
          </p>
          <p>Meist hilft es, die App neu zu laden. Wenn der Fehler wiederkommt, speichere zur Sicherheit eine Sicherung.</p>
          <div className="crash-actions">
            <button className="primary" onClick={() => window.location.reload()}>
              Neu laden
            </button>
            <button className="secondary" onClick={() => void this.backup()}>
              Sicherung speichern
            </button>
          </div>
          {backupMessage && <p className="crash-note">{backupMessage}</p>}
          <details>
            <summary>Technische Details (für die Fehlersuche)</summary>
            <pre>{`${error.name}: ${error.message}\n${error.stack || ""}`.slice(0, 4000)}</pre>
          </details>
        </section>
      </main>
    );
  }
}
