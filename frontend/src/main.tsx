import React from "react";
import { createRoot } from "react-dom/client";
import Alpine from "alpinejs";
import "./styles/tokens.css";
import { App } from "./App";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";

declare global {
  interface Window {
    Alpine: typeof Alpine;
  }
}

window.Alpine = Alpine;
Alpine.start();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="FREE-CODE encountered a display error">
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
