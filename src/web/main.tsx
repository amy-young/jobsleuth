import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./jobsleuth.css";
import { recordOpen } from "./recordOpen";
import { applyTheme, systemPrefersDark } from "./theme";

// Before the first render, so the first paint already has the system's theme.
applyTheme(systemPrefersDark());

// Once per page load, here rather than in an effect: StrictMode runs effects twice in development.
void recordOpen();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
