import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { recordOpen } from "./recordOpen";

// Once per page load, here rather than in an effect: StrictMode runs effects twice in development.
void recordOpen();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
