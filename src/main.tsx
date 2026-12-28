import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { InstallGuide } from "./ui/InstallGuide";
import { preventInputZoom } from "./ui/inputZoom";
import "./styles.css";

preventInputZoom();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <InstallGuide>
        <App />
      </InstallGuide>
    </ErrorBoundary>
  </React.StrictMode>,
);
