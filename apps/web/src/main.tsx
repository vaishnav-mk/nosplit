import { assert } from "@nosplit/protocol";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./styles.css";

const root = document.getElementById("root");

assert(root !== null, "index.html has #root");

createRoot(root).render(<StrictMode><App /></StrictMode>);
