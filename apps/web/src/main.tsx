import { assert } from "@nosplit/protocol";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { loadSession, openClient } from "./ui/session.ts";
import "./styles.css";

const root = document.getElementById("root");

assert(root !== null, "index.html has #root");

// A refresh reconnects straight away; started here, once, so StrictMode's double render can't open two sockets.
const saved = loadSession();

createRoot(root).render(<StrictMode><App restored={saved && openClient({ nick: saved.nick, url: saved.url, sasl: null }, saved)} /></StrictMode>);
