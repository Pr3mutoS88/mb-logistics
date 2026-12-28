import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { InstallGuide } from "./ui/InstallGuide";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <InstallGuide>
        <App />
      </InstallGuide>
    </ErrorBoundary>
  </React.StrictMode>,
);
